/**
 * One transaction per change, a revision on every record, an append-only timeline.
 *
 * `mutateRecord` reads the record, checks that the actor may see it and that the revision is the live one, lets the command
 * change a copy and name what happened, settles the derived fields, and writes the record with the next revision and one
 * document per event. Generic over the record: a trade's own fields pass through untouched.
 */
import { createHash, randomBytes } from 'node:crypto';
import { feeLineDueCents } from '../fees';
import type { CrmRecord, ServiceRecordEvent, ServiceRecordStep } from '../records';
import { canMoveRecord, canMoveStep, paymentStatusOf, type CoreRecordEventKind, type ServiceRecordFlag, type ServiceRecordStatus, type ServiceStepState, type WaitingOn } from '../vocab';
import type { Actor } from './actor';
import type { CrmDatabase, CrmTransaction } from './db';
import { crmError } from './errors';
import { corePaths } from './paths';

export interface CoreContext {
  /** The time things are stamped with. */
  now?: () => Date;
  /** The real clock, for what expires; the host may stamp with another. */
  securityNow?: () => Date;
}
export const nowOf = (ctx?: CoreContext): Date => (ctx?.now ? ctx.now() : new Date());
export const securityNowOf = (ctx?: CoreContext): Date => (ctx?.securityNow ? ctx.securityNow() : new Date());

export function randomId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}
/** From a client's idempotency key: the same key names the same document. */
export function keyedId(prefix: string, cspUid: string, key: string): string {
  return `${prefix}_${createHash('sha256').update(`${cspUid}|${prefix}|${key}`).digest('base64url').slice(0, 20)}`;
}
let eventSeq = 0;
/** Sorts as things happened: the time, a counter for one change's several events, a random tail so two servers never collide. */
export function eventId(at: Date): string {
  eventSeq = (eventSeq + 1) % 1_000_000;
  return `${String(at.getTime()).padStart(13, '0')}_${String(eventSeq).padStart(6, '0')}_${randomBytes(4).toString('hex')}`;
}

export type EventDraft<K extends string = string> = { kind: K; stepId?: string; detail?: Record<string, unknown> };

export function eventFrom<K extends string>(rec: Pick<CrmRecord, 'id' | 'customerId'>, actor: Actor, at: Date, d: EventDraft<K>): ServiceRecordEvent<K> {
  const e: ServiceRecordEvent<K> = { id: eventId(at), recordId: rec.id, customerId: rec.customerId, kind: d.kind, by: actor.actorUid, atIso: at.toISOString() };
  if (d.stepId) e.stepId = d.stepId;
  if (d.detail) e.detail = d.detail;
  return e;
}

// ── What follows from the record, never set by hand ─────────────────────────────────────────────────────────────────

export function totalFeesCents(rec: Pick<CrmRecord, 'feeLines'>): number {
  return rec.feeLines.reduce((n, l) => n + feeLineDueCents(l), 0);
}

export function settle(rec: CrmRecord): void {
  const active = rec.steps.find((s) => s.state === 'active');
  rec.currentStepId = rec.status === 'in_progress' ? active?.stepId ?? null : null;
  const flags = new Set<ServiceRecordFlag>(rec.flags.filter((f) => f !== 'documents_requested' && f !== 'rejected'));
  if (rec.openDocumentRequests.length > 0) flags.add('documents_requested');
  if (rec.rejection) flags.add('rejected');
  rec.flags = [...flags];
  rec.paymentStatus = paymentStatusOf(totalFeesCents(rec), rec.paidCents);
  rec.waitingOn = waitingOnOf(rec, active?.waitingOn ?? null);
}

function waitingOnOf(rec: CrmRecord, stepWaitingOn: WaitingOn | null): WaitingOn | null {
  if (rec.status === 'completed' || rec.status === 'cancelled') return null;
  if (!rec.submittedToCsp) return 'customer';
  if (rec.rejection) return 'customer';
  if (rec.openDocumentRequests.some((r) => r.status === 'open')) return 'customer';
  if (rec.openDocumentRequests.some((r) => r.status === 'submitted')) return 'staff';
  return stepWaitingOn;
}

// ── Moving on ───────────────────────────────────────────────────────────────────────────────────────────────────────

export function moveRecord(rec: CrmRecord, to: ServiceRecordStatus): void {
  if (!canMoveRecord(rec.status, to)) throw crmError('failed_precondition', 'record_state', `a record that is ${rec.status} cannot become ${to}`);
  rec.status = to;
}

export function moveStep(rec: CrmRecord, stepId: string, to: ServiceStepState, at: Date): void {
  const step = rec.steps.find((s) => s.stepId === stepId);
  if (!step) throw crmError('not_found', 'step_missing', `no step '${stepId}' on this record`);
  if (!canMoveStep(step.state, to)) throw crmError('failed_precondition', 'step_state', `step '${stepId}' is ${step.state} and cannot become ${to}`);
  step.state = to;
  if (to === 'active') step.startedAtIso = at.toISOString();
  if (to === 'done' || to === 'skipped') step.doneAtIso = at.toISOString();
}

/** The first pending step starts; none left: the record is completed. */
export function activateNext(rec: CrmRecord, at: Date): EventDraft<CoreRecordEventKind>[] {
  const next = rec.steps.find((s) => s.state === 'pending');
  if (next) {
    moveStep(rec, next.stepId, 'active', at);
    return [{ kind: 'step_started', stepId: next.stepId }];
  }
  moveRecord(rec, 'completed');
  return [{ kind: 'completed' }];
}

/** Handed to the firm: the first step starts. */
export function startRecord(rec: CrmRecord, at: Date): EventDraft<CoreRecordEventKind>[] {
  rec.submittedToCsp = true;
  if (rec.status === 'open') moveRecord(rec, 'in_progress');
  if (rec.steps.some((s) => s.state === 'active')) return [];
  return activateNext(rec, at);
}

export function activeStep(rec: CrmRecord): ServiceRecordStep {
  const s = rec.steps.find((x) => x.state === 'active');
  if (!s || rec.status !== 'in_progress') throw crmError('failed_precondition', 'no_active_step', 'This record has no step in progress');
  return s;
}
export function assertActiveStep(rec: CrmRecord, stepId: string): ServiceRecordStep {
  const s = activeStep(rec);
  if (s.stepId !== stepId) throw crmError('failed_precondition', 'step_not_active', `step '${stepId}' is not the step in progress ('${s.stepId}' is)`);
  return s;
}

// ── The transaction ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface Mutation<K extends string = string> {
  events: EventDraft<K>[];
  /** Other documents written in the same transaction. */
  writes?: Array<{ path: string; data: Record<string, unknown>; merge?: boolean }>;
}

/** A customer sees their own records only. What each command needs, the command checks. */
export function assertSees(actor: Actor, rec: Pick<CrmRecord, 'customerId'>): void {
  if (actor.side === 'customer' && rec.customerId !== actor.customerId) throw crmError('not_found', 'record_missing');
}

export async function mutateRecord<R extends CrmRecord = CrmRecord, K extends string = string>(
  db: CrmDatabase,
  actor: Actor,
  recordId: string,
  opts: { revision?: number; at: Date },
  fn: (rec: R, tx: CrmTransaction) => Promise<Mutation<K>> | Mutation<K>,
): Promise<R> {
  const ref = db.doc(corePaths.record(actor.cspUid, recordId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw crmError('not_found', 'record_missing');
    const rec = structuredClone(snap.data() as R);
    assertSees(actor, rec);
    if (opts.revision !== undefined && opts.revision !== rec.revision) {
      throw crmError('conflict', 'stale_revision', 'This record changed since you opened it — reload it');
    }
    const m = await fn(rec, tx);
    settle(rec);
    rec.revision += 1;
    rec.updatedAtIso = opts.at.toISOString();
    tx.set(ref, stripUndefined(rec));
    for (const w of m.writes ?? []) tx.set(db.doc(w.path), stripUndefined(w.data), w.merge ? { merge: true } : undefined);
    for (const d of m.events) {
      const e = eventFrom(rec, actor, opts.at, d);
      tx.set(db.doc(corePaths.event(actor.cspUid, e.id)), stripUndefined(e as unknown as Record<string, unknown>));
    }
    return rec;
  });
}

/** An optional field that is not set is not stored. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripUndefined) as unknown as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (v !== undefined) out[k] = stripUndefined(v);
    return out as T;
  }
  return value;
}
