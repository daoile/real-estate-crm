/**
 * What staff read: the workbench (every open record, filtered), one record, one customer, the customers. Read through the
 * server, so the permissions apply. What a trade and the money side show beside it they load in the same breath (`also`).
 */
import { staffLabelsOf, type CoreClientDocument, type CoreSettings, type CrmRecord, type CrmStaffLabel, type DocumentRequest, type ServiceRecordEvent, type ServiceRecordMessage } from '../records';
import type { CoreServiceType, CoreTemplate } from '../template';
import { customerNameOf, type CoreCustomer, type CrmCustomerListRow, type CustomerRecordRow, type StepProgress, type WorkbenchRow } from '../views';
import type { CrmWorkbenchFilter } from '../vocab';
import type { RecordPage } from '../pages';
import { assertCrmPermission, type StaffActor } from './actor';
import type { CrmDatabase } from './db';
import { nowOf, type CoreContext } from './engine';
import { crmError } from './errors';
import { readMarkersOf, unreadByRecord } from './messages';
import { corePaths } from './paths';
import { readSettings } from './settings';

const DAY = 24 * 60 * 60 * 1000;

/** The template a record started on, and its service there. */
export type ServiceOf<D extends CrmDatabase, R extends CrmRecord, S extends CoreServiceType> = (db: D, rec: R) => Promise<S>;

export async function customerName(db: CrmDatabase, cspUid: string, customerId: string): Promise<string> {
  return customerNameOf((await db.doc(corePaths.customer(cspUid, customerId)).get()).data() as CoreCustomer | undefined, customerId);
}

export function stepProgress(r: Pick<CrmRecord, 'steps'>, svc: Pick<CoreServiceType, 'steps'> | null): StepProgress {
  const active = r.steps.find((s) => s.state === 'active');
  const tStep = active && svc ? svc.steps.find((s) => s.id === active.stepId) : undefined;
  return {
    stepIndex: active ? r.steps.findIndex((s) => s.stepId === active.stepId) + 1 : 0,
    stepCount: r.steps.length,
    stepNames: tStep?.names ?? null,
  };
}

/** Oldest first; two of the same moment by their ids. */
export const byTime = <T extends { atIso?: string; createdAtIso?: string; id: string }>(xs: T[]): T[] =>
  xs.sort((a, b) => (a.atIso ?? a.createdAtIso ?? '').localeCompare(b.atIso ?? b.createdAtIso ?? '') || a.id.localeCompare(b.id));

/**
 * The records the lists show: sent by the customer, or prepared by staff for the customer. A customer's own unsent draft
 * is theirs alone — until they write to the firm on it: then the workbench shows it, or nobody would read the message.
 */
export const staffListsRecord = (r: Pick<CrmRecord, 'submittedToCsp' | 'preparedByUid'>): boolean => r.submittedToCsp || !!r.preparedByUid;

export async function workbenchCore<D extends CrmDatabase, R extends CrmRecord, S extends CoreServiceType, X extends object = object>(
  db: D, actor: StaffActor, input: { filter?: CrmWorkbenchFilter },
  trade: { serviceOf: ServiceOf<D, R, S>; also?: (r: R, svc: S | null) => Promise<X> | X }, ctx?: CoreContext,
): Promise<{ configured: boolean; rows: Array<WorkbenchRow & X>; staff: CrmStaffLabel[] }> {
  assertCrmPermission(actor, 'crm.view');
  const settings = await readSettings(db, actor.cspUid);
  const now = nowOf(ctx).getTime();
  const snap = await db.collection(corePaths.records(actor.cspUid)).where('status', 'in', ['open', 'in_progress']).get();
  const all = snap.docs.map((d) => d.data() as R);
  const customerIds = [...new Set(all.map((r) => r.customerId))];
  const customers = new Map<string, string>();
  // Everything the rows need at once: one customer after another took longer with every customer.
  const [markers, msgs] = await Promise.all([
    readMarkersOf(db, actor),
    Promise.all(customerIds.map(async (cid) => (await db.collection(corePaths.messages(actor.cspUid)).where('customerId', '==', cid).get()).docs.map((d) => d.data() as ServiceRecordMessage))).then((x) => x.flat()),
    Promise.all(customerIds.map(async (cid) => { customers.set(cid, await customerName(db, actor.cspUid, cid)); })),
    // Each template version once (it stays in memory), before the rows ask for it side by side.
    Promise.all([...new Map(all.map((r) => [`${r.templateId}@${r.templateVersion}`, r])).values()].map((r) => trade.serviceOf(db, r).catch(() => null))),
  ]);
  const wrote = new Set(msgs.filter((m) => m.author === 'customer').map((m) => m.recordId));
  const recs = all.filter((r) => staffListsRecord(r) || wrote.has(r.id));
  const unread = unreadByRecord(actor, msgs, markers);
  const rows = await Promise.all(recs.map(async (r): Promise<WorkbenchRow & X> => {
    const svc = await trade.serviceOf(db, r).catch(() => null);
    const active = r.steps.find((s) => s.state === 'active');
    const since = Date.parse(active?.startedAtIso ?? r.createdAtIso);
    const row: WorkbenchRow = {
      recordId: r.id, customerId: r.customerId, customerName: customers.get(r.customerId) ?? r.customerId, serviceType: r.serviceType,
      serviceNames: svc?.names ?? null, stepId: r.currentStepId, ...stepProgress(r, svc),
      waitingOn: r.waitingOn, flags: r.flags, days: Math.max(0, Math.floor((now - since) / DAY)),
      needsReview: !!active?.requiresReview && r.waitingOn === 'staff', unread: unread[r.id] ?? 0, updatedAtIso: r.updatedAtIso,
    };
    if (r.assigneeUid) row.assigneeUid = r.assigneeUid;
    if (r.items?.length) row.items = r.items;
    const listed = (svc?.listedAnswers ?? []).filter((k) => r.answers?.[k] !== undefined);
    if (listed.length) row.answers = Object.fromEntries(listed.map((k) => [k, r.answers[k]]));
    if (r.feeLines.length) { row.feesCents = r.feeLines.reduce((n, l) => n + l.amountCents, 0); row.currency = r.currency; }
    if (!r.submittedToCsp) { if (r.preparedByUid) row.prepared = true; else row.asked = true; }
    return { ...row, ...((await trade.also?.(r, svc)) as X) };
  }));
  const f = input.filter ?? 'all';
  const kept = rows.filter((x) =>
    f === 'all' ? true : f === 'mine' ? (x.assigneeUid === actor.actorUid || (actor.seat === 'owner' && x.assigneeUid === actor.cspUid)) : f === 'review' ? x.needsReview : x.waitingOn === f);
  kept.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  return { configured: !!settings.template, rows: kept, staff: staffLabelsOf(actor.cspUid, settings) };
}

/** One record as staff read it: its steps, its timeline, its messages and its files. */
export async function recordPageCore<
  D extends CrmDatabase, R extends CrmRecord, S extends CoreServiceType, C extends CoreSettings = CoreSettings,
  E extends ServiceRecordEvent = ServiceRecordEvent, F extends CoreClientDocument = CoreClientDocument, X = undefined,
>(
  db: D, actor: StaffActor, input: { recordId: string }, trade: { serviceOf: ServiceOf<D, R, S>; also: (record: R) => Promise<X> },
): Promise<{ page: RecordPage<R, S, E, F>; settings: C; customer: CoreCustomer | undefined; also: X }> {
  assertCrmPermission(actor, 'crm.view');
  const snap = await db.doc(corePaths.record(actor.cspUid, input.recordId)).get();
  if (!snap.exists) throw crmError('not_found', 'record_missing');
  const record = snap.data() as R;
  const csp = actor.cspUid;
  const byRecord = async <T>(path: string) => (await db.collection(path).where('recordId', '==', record.id).get()).docs.map((d) => d.data() as T);
  const [service, settings, events, messages, documentRequests, documents, customerDoc, markers, also] = await Promise.all([
    trade.serviceOf(db, record), readSettings<C>(db, csp),
    byRecord<E>(corePaths.events(csp)), byRecord<ServiceRecordMessage>(corePaths.messages(csp)),
    byRecord<DocumentRequest>(corePaths.documentRequests(csp)), byRecord<F>(corePaths.documents(csp)),
    db.doc(corePaths.customer(csp, record.customerId)).get(), readMarkersOf(db, actor), trade.also(record),
  ]);
  const customer = customerDoc.data() as CoreCustomer | undefined;
  return {
    page: {
      record, customer: { id: record.customerId, name: customerNameOf(customer, record.customerId) }, service,
      stepNames: settings.stepNames[record.serviceType] ?? {},
      events: byTime(events), messages: byTime(messages), unread: unreadByRecord(actor, messages, markers)[record.id] ?? 0,
      documentRequests: byTime(documentRequests), documents: byTime(documents), staff: staffLabelsOf(csp, settings),
    },
    settings, customer, also,
  };
}

/** One customer: every record the lists show, newest first, their files, and what the firm sells now. */
export async function customerPageCore<
  D extends CrmDatabase, R extends CrmRecord, S extends CoreServiceType, T extends CoreTemplate<S>, C extends CoreSettings = CoreSettings,
  F extends CoreClientDocument = CoreClientDocument, X = undefined,
>(
  db: D, actor: StaffActor, input: { customerId: string },
  trade: { serviceOf: ServiceOf<D, R, S>; loadTemplate: (db: D, id: string, version: string) => Promise<T>; also: () => Promise<X> },
) {
  assertCrmPermission(actor, 'crm.view');
  const csp = actor.cspUid;
  const snap = await db.doc(corePaths.customer(csp, input.customerId)).get();
  if (!snap.exists) throw crmError('not_found', 'customer_missing');
  const customer = snap.data() as CoreCustomer;
  const [settings, recSnap, docSnap, also] = await Promise.all([
    readSettings<C>(db, csp),
    db.collection(corePaths.records(csp)).where('customerId', '==', input.customerId).get(),
    db.collection(corePaths.documents(csp)).where('customerId', '==', input.customerId).get(),
    trade.also(),
  ]);
  const allRecords = recSnap.docs.map((d) => d.data() as R);
  const records: CustomerRecordRow[] = [];
  for (const r of allRecords.filter(staffListsRecord)) {
    const svc = await trade.serviceOf(db, r).catch(() => null);
    records.push({
      recordId: r.id, serviceType: r.serviceType, serviceNames: svc?.names ?? null, status: r.status, ...stepProgress(r, svc),
      waitingOn: r.waitingOn, flags: r.flags, paymentStatus: r.paymentStatus, createdAtIso: r.createdAtIso, updatedAtIso: r.updatedAtIso,
    });
  }
  records.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  const template = settings.template ? await trade.loadTemplate(db, settings.template.id, settings.template.version).catch(() => null) : null;
  return {
    configured: !!settings.template, settings, template, customer, name: customerNameOf(customer, input.customerId), records,
    /** Their unsent drafts too: what a file belongs to is looked up in it. */
    allRecords,
    documents: docSnap.docs.map((d) => d.data() as F).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    offers: settings.services.filter((s) => s.active), also,
  };
}

/** The firm's active customers, each with how many of their records are open and the newest change. */
export async function customersCore(db: CrmDatabase, actor: StaffActor): Promise<CrmCustomerListRow[]> {
  assertCrmPermission(actor, 'crm.view');
  const csp = actor.cspUid;
  const [custSnap, recSnap] = await Promise.all([
    db.collection(corePaths.customers(csp)).limit(1000).get(),
    db.collection(corePaths.records(csp)).get(),
  ]);
  const open = new Map<string, number>();
  const last = new Map<string, string>();
  for (const r of recSnap.docs.map((d) => d.data() as CrmRecord).filter(staffListsRecord)) {
    if (!r.customerId) continue;
    if (r.status === 'open' || r.status === 'in_progress') open.set(r.customerId, (open.get(r.customerId) ?? 0) + 1);
    if (r.updatedAtIso && (last.get(r.customerId) ?? '') < r.updatedAtIso) last.set(r.customerId, r.updatedAtIso);
  }
  return custSnap.docs
    .map((d) => d.data() as CoreCustomer)
    .filter((c) => c.status !== 'inactive')
    .map((c): CrmCustomerListRow => ({
      id: c.id, name: customerNameOf(c, c.id), ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}),
      openRecords: open.get(c.id) ?? 0, ...(last.has(c.id) ? { lastActivityIso: last.get(c.id) } : {}),
    }))
    .sort((a, b) => (b.lastActivityIso ?? '').localeCompare(a.lastActivityIso ?? '') || a.name.localeCompare(b.name));
}
