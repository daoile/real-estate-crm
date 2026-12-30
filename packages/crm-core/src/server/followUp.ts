/** Following enquiries up: who answers for one, what came of it, when to call again, and who is reminded. */
import { ENQUIRY_HISTORY_MAX, enquiryAttention, enquiryStageOf, isWorkingTime, type TemplateFollowUp } from '../followUp';
import type { CatalogueItem } from '../catalogue';
import { staffEntryPermissions, type CoreSettings, type CoreStaffEntry, type CrmEnquiry, type EnquiryChange } from '../records';
import type { ContactWay, EnquiryLostReason, EnquiryOwnerBy, EnquiryStage, FollowUpAlertKind } from '../vocab';
import { assertCrmPermission, hasCrmPermission, type Actor } from './actor';
import type { CrmDatabase } from './db';
import { nowOf, stripUndefined, type CoreContext } from './engine';
import { crmError } from './errors';
import { corePaths } from './paths';
import { dayIn } from './place';
import { readSettings } from './settings';

/** A firm's rules, with its clock and the way its country writes a phone number. */
export interface FollowUp extends TemplateFollowUp {
  timeZone: string;
  /** One number however it was typed (+971501234567); null: not a number. */
  phoneKey: (raw: string) => string | null;
}
/** The firm's rules; null: it follows nothing up. */
export type FollowUpOf<D extends CrmDatabase> = (db: D, cspUid: string, settings: CoreSettings) => Promise<FollowUp | null>;

/** What makes two enquiries the same person: the phone number, the e-mail. */
export function contactKeysOf(e: Pick<CrmEnquiry, 'email' | 'phone'>, rules: Pick<FollowUp, 'phoneKey'>): string[] {
  const phone = e.phone ? rules.phoneKey(e.phone) : null;
  const email = e.email?.trim().toLowerCase();
  return [...(phone ? [`tel:${phone}`] : []), ...(email ? [`mail:${email}`] : [])];
}

/** Who this person is on the team; an operator or a support session is nobody there. */
export const teamUidOf = (actor: Actor): string | undefined => (actor.side !== 'staff' ? undefined : actor.seat === 'owner' ? actor.cspUid : actor.seat === 'staff' ? actor.actorUid : undefined);

/** May see everybody's: the owner and whoever may review; and everybody, where the firm shares them. */
export const seesAllEnquiries = (actor: Actor, rules: Pick<FollowUp, 'ownOnly'> | null): boolean =>
  !rules?.ownOnly || hasCrmPermission(actor, 'crm.review') || hasCrmPermission(actor, 'crm.settings');
export const seesEnquiry = (actor: Actor, rules: Pick<FollowUp, 'ownOnly'> | null, e: Pick<CrmEnquiry, 'ownerUid'>): boolean =>
  seesAllEnquiries(actor, rules) || !e.ownerUid || e.ownerUid === teamUidOf(actor);

export function withChange(e: CrmEnquiry, change: EnquiryChange): CrmEnquiry {
  return { ...e, history: [...(e.history ?? []), stripUndefined(change)].slice(-ENQUIRY_HISTORY_MAX), updatedAtIso: change.atIso };
}
/** Somebody spoke to them: they no longer wait. */
export function answered(e: CrmEnquiry, atIso: string): CrmEnquiry {
  const { waitingSinceIso: _w, ...rest } = e;
  return { ...rest, firstContactAtIso: e.firstContactAtIso ?? atIso, ...(enquiryStageOf(e) === 'new' ? { stage: 'talking' as const } : {}) };
}

/** Who sells here: the team's sales people (they edit, and review nobody). */
const sellers = (staff: readonly CoreStaffEntry[]): CoreStaffEntry[] => staff.filter((s) => { const p = staffEntryPermissions(s); return p.includes('crm.edit') && !p.includes('crm.review'); });
/** Still on the team (or the owner), and may answer. */
export const mayOwn = (settings: Pick<CoreSettings, 'staff'>, cspUid: string, uid: string | undefined): uid is string =>
  !!uid && (uid === cspUid || settings.staff.some((s) => s.uid === uid && staffEntryPermissions(s).includes('crm.edit')));

export interface Owner { uid: string; by: EnquiryOwnerBy; /** The item's own person, when it is somebody else's customer. */ tellUid?: string }

/**
 * Whose a new enquiry is. Somebody who asked before stays with the person who knows them, whatever they ask about now — and
 * the item's own person is told. Then the item's person; then whoever has waited longest for one.
 */
export async function ownerForNew(
  db: CrmDatabase, cspUid: string, settings: CoreSettings, rules: FollowUp, e: Pick<CrmEnquiry, 'items'>, earlier: readonly CrmEnquiry[],
): Promise<Owner | null> {
  const ref = e.items?.[0];
  const item = ref ? ((await db.doc(corePaths.catalogueItem(cspUid, ref)).get()).data() as CatalogueItem | undefined) : undefined;
  const itemUid = mayOwn(settings, cspUid, item?.assigneeUid) ? item!.assigneeUid : undefined;
  const known = [...earlier].sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso)).find((x) => mayOwn(settings, cspUid, x.ownerUid))?.ownerUid;
  if (known) return { uid: known, by: 'returning', ...(itemUid && itemUid !== known ? { tellUid: itemUid } : {}) };
  if (rules.assign === 'item_then_turn' && itemUid) return { uid: itemUid, by: 'item' };
  if (rules.assign === 'nobody') return null;
  const team = sellers(settings.staff);
  if (!team.length) return null;
  const recent = (await db.collection(corePaths.enquiries(cspUid)).orderBy('createdAtIso', 'desc').limit(300).get()).docs.map((d) => d.data() as CrmEnquiry);
  const last = (uid: string) => recent.filter((x) => x.ownerUid === uid).reduce((m, x) => (x.createdAtIso > m ? x.createdAtIso : m), '');
  const next = [...team].sort((a, b) => last(a.uid).localeCompare(last(b.uid)) || (a.sinceIso ?? '').localeCompare(b.sinceIso ?? '') || a.uid.localeCompare(b.uid))[0];
  return { uid: next.uid, by: 'turn' };
}

/** Everything the same person sent, by any of their keys. */
export async function enquiriesOfSamePerson(db: CrmDatabase, cspUid: string, keys: readonly string[]): Promise<CrmEnquiry[]> {
  if (!keys.length) return [];
  return (await db.collection(corePaths.enquiries(cspUid)).where('contactKeys', 'array-contains-any', [...keys]).limit(50).get()).docs.map((d) => d.data() as CrmEnquiry);
}

export interface FollowUpInput {
  enquiryId: string;
  /** They were spoken to, and how. */
  contacted?: ContactWay;
  stage?: EnquiryStage;
  /** Why it came to nothing (with `stage: 'lost'`). */
  lostReason?: EnquiryLostReason;
  /** The day to call again; null takes it away. */
  nextContactYmd?: string | null;
  /** What was offered, in the firm's currency, minor units; null takes it away. */
  quoteCents?: number | null;
  note?: string;
}
export interface FollowUpAlert {
  to: string;
  kind: FollowUpAlertKind;
  enquiries: CrmEnquiry[];
}

const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const emailOf = (settings: Pick<CoreSettings, 'staff'>, uid: string): string | undefined => settings.staff.find((s) => s.uid === uid)?.email;

export function followUpCommands<D extends CrmDatabase>(followUpOf: FollowUpOf<D>) {
  async function rulesOf(db: D, cspUid: string): Promise<{ settings: CoreSettings; rules: FollowUp }> {
    const settings = await readSettings(db, cspUid);
    const rules = await followUpOf(db, cspUid, settings);
    if (!rules) throw crmError('failed_precondition', 'follow_up_off', 'This firm does not follow enquiries up here');
    return { settings, rules };
  }
  /** One change to one enquiry, read and written together. */
  async function change(db: D, actor: Actor, rules: FollowUp, enquiryId: string, fn: (e: CrmEnquiry) => CrmEnquiry): Promise<CrmEnquiry> {
    const ref = db.doc(corePaths.enquiry(actor.cspUid, enquiryId));
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const e = snap.exists ? (snap.data() as CrmEnquiry) : null;
      if (!e || !seesEnquiry(actor, rules, e)) throw crmError('not_found', 'enquiry_unknown');
      const next = stripUndefined(fn(e));
      tx.set(ref, next);
      return next;
    });
  }

  /** What came of it: one click after the call. */
  async function enquiryFollowUpCore(db: D, actor: Actor, input: FollowUpInput, ctx?: CoreContext): Promise<CrmEnquiry> {
    assertCrmPermission(actor, 'crm.edit');
    const { rules } = await rulesOf(db, actor.cspUid);
    const { stage, lostReason, nextContactYmd: ymd, quoteCents: quote } = input;
    if (stage === 'won') throw crmError('invalid_argument', 'enquiry_won_by_record', 'It is won when a record is opened from it');
    if (stage === 'new') throw crmError('invalid_argument', 'enquiry_stage');
    if ((stage === 'meeting' || stage === 'quoted') && !rules.stages[stage]) throw crmError('invalid_argument', 'enquiry_stage');
    if ((stage === 'lost') !== !!lostReason) throw crmError('invalid_argument', 'enquiry_lost_reason', 'Say why it came to nothing');
    if (ymd && !YMD.test(ymd)) throw crmError('invalid_argument', 'next_contact_day');
    if (ymd && ymd < dayIn(rules, nowOf(ctx))) throw crmError('invalid_argument', 'next_contact_past', 'Choose today or a later day');
    if (quote !== undefined && quote !== null && (!Number.isInteger(quote) || quote < 0)) throw crmError('invalid_argument', 'amount_invalid', 'A whole amount in minor units, zero or more');
    const atIso = nowOf(ctx).toISOString();
    const today = dayIn(rules, nowOf(ctx));
    // A note alone is no answer: they still wait.
    const spoke = !!input.contacted || !!stage;
    return change(db, actor, rules, input.enquiryId, (was) => {
      if (was.state === 'converted') throw crmError('failed_precondition', 'enquiry_converted', 'It became a record: go on there');
      const { nextContactYmd: _day, quoteCents: _quote, lostReason: _why, closedByUid: _by, reminded: _r, ...rest } = spoke ? answered(was, atIso) : was;
      const e: CrmEnquiry = { ...rest, state: stage === 'lost' ? 'closed' : 'open' };
      if (stage) e.stage = stage;
      else if (was.state === 'closed') e.stage = 'talking';
      if (stage === 'lost') { e.lostReason = lostReason; e.closedByUid = actor.actorUid; }
      // The day agreed is used up by speaking to them on it (or after); a later one stands.
      const kept = was.nextContactYmd && (!spoke || was.nextContactYmd > today) ? was.nextContactYmd : undefined;
      const day = stage === 'lost' ? undefined : ymd === undefined ? kept : ymd;
      if (!spoke && was.reminded && day === was.nextContactYmd) e.reminded = was.reminded;
      if (day) e.nextContactYmd = day;
      const offered = quote === undefined ? was.quoteCents : quote;
      if (offered !== null && offered !== undefined) e.quoteCents = offered;
      // Whoever first speaks to somebody nobody has, has them.
      const me = teamUidOf(actor);
      if (!e.ownerUid && me) { e.ownerUid = me; e.ownerBy = 'staff'; }
      return withChange(e, { atIso, byUid: actor.actorUid, kind: 'followed_up', way: input.contacted, stage: stage && stage !== enquiryStageOf(was) ? stage : undefined, lostReason, nextContactYmd: ymd || undefined, quoteCents: quote ?? undefined, note: input.note?.trim() || undefined });
    });
  }

  /** Give it to somebody. A sales person takes one nobody has, or hands on their own; the rest is for whoever may review. */
  async function enquiryAssignCore(db: D, actor: Actor, input: { enquiryId: string; ownerUid: string | null; reason?: string }, ctx?: CoreContext): Promise<CrmEnquiry> {
    assertCrmPermission(actor, 'crm.edit');
    const { settings, rules } = await rulesOf(db, actor.cspUid);
    if (input.ownerUid) {
      if (!mayOwn(settings, actor.cspUid, input.ownerUid)) throw crmError('invalid_argument', 'assignee_unknown', 'Choose somebody who may answer customers');
    }
    const all = hasCrmPermission(actor, 'crm.review');
    if (!input.ownerUid && !all) throw crmError('forbidden', 'no_access:crm.review');
    const atIso = nowOf(ctx).toISOString();
    return change(db, actor, rules, input.enquiryId, (was) => {
      if (!all && was.ownerUid && was.ownerUid !== teamUidOf(actor)) throw crmError('conflict', 'enquiry_taken', 'A colleague has it already');
      if (was.ownerUid === (input.ownerUid ?? undefined)) return was;
      const { ownerUid: _o, ownerBy: _b, reminded: _r, ...rest } = was;
      const e: CrmEnquiry = input.ownerUid ? { ...rest, ownerUid: input.ownerUid, ownerBy: 'staff' } : rest;
      return withChange(e, { atIso, byUid: actor.actorUid, kind: 'given', fromUid: was.ownerUid, toUid: input.ownerUid ?? undefined, note: input.reason?.trim() || undefined });
    });
  }

  /** Somebody left the team: everything open that was theirs goes to one colleague. */
  async function enquiriesHandOverCore(db: D, actor: Actor, input: { fromUid: string; toUid: string; reason?: string }, ctx?: CoreContext): Promise<{ moved: number }> {
    assertCrmPermission(actor, 'crm.review');
    const open = (await db.collection(corePaths.enquiries(actor.cspUid)).where('ownerUid', '==', input.fromUid).get()).docs.map((d) => d.data() as CrmEnquiry).filter((e) => e.state === 'open');
    for (const e of open) await enquiryAssignCore(db, actor, { enquiryId: e.id, ownerUid: input.toUid, reason: input.reason }, ctx);
    return { moved: open.length };
  }

  /**
   * Remind, in working hours only: the person who has it, once per wait and once per day agreed; then, when as much time
   * again went by (the day after, for a day agreed), whoever manages. Nothing is taken from anybody.
   */
  async function followUpRemindersCore(db: D, cspUid: string, deps: { nowMs: number; ownerEmail: (cspUid: string) => Promise<string>; send: (a: FollowUpAlert) => Promise<void> }): Promise<{ sent: number }> {
    const settings = await readSettings(db, cspUid);
    const rules = await followUpOf(db, cspUid, settings);
    if (!rules || !isWorkingTime(rules.hours, rules.timeZone, deps.nowMs)) return { sent: 0 };
    const today = dayIn(rules, new Date(deps.nowMs));
    const open = (await db.collection(corePaths.enquiries(cspUid)).where('state', '==', 'open').get()).docs.map((d) => d.data() as CrmEnquiry);
    const firmEmail = await deps.ownerEmail(cspUid);
    const managers = settings.staff.filter((s) => staffEntryPermissions(s).includes('crm.review') && s.email).map((s) => s.email!);
    const above = managers.length ? managers : firmEmail ? [firmEmail] : [];
    const due = new Map<string, FollowUpAlert>();
    const add = (to: string, kind: FollowUpAlert['kind'], e: CrmEnquiry) => {
      const k = `${kind} ${to}`;
      due.set(k, { to, kind, enquiries: [...(due.get(k)?.enquiries ?? []), e] });
    };
    const mark: Array<{ e: CrmEnquiry; key: string; level: 1 | 2 }> = [];
    for (const e of open) {
      const need = enquiryAttention(e, rules, today, deps.nowMs);
      if (need !== 'late' && need !== 'due' && need !== 'overdue') continue;
      // One wait, or one day agreed: each is reminded of once at each level.
      const key = need === 'late' ? e.waitingSinceIso! : e.nextContactYmd!;
      const done = e.reminded?.key === key ? e.reminded.level : 0;
      const own = e.ownerUid === cspUid ? firmEmail : e.ownerUid ? emailOf(settings, e.ownerUid) : undefined;
      const twice = (need === 'overdue' && (e.reminded?.onYmd ?? '') < today) || (need === 'late' && enquiryAttention(e, { ...rules, answerWithinMinutes: rules.answerWithinMinutes * 2 }, today, deps.nowMs) === 'late');
      // Nobody has it, or nobody can be written to: whoever manages, at once.
      const level = !own || (twice && done >= 1) ? 2 : 1;
      if (level <= done) continue;
      const to = level === 1 ? [own!] : above.filter((a) => a !== own);
      if (!to.length) continue;
      for (const a of to) add(a, level === 1 ? 'owner' : 'manager', e);
      mark.push({ e, key, level });
    }
    let sent = 0;
    const failed = new Set<string>();
    for (const a of due.values()) {
      try { await deps.send(a); sent += 1; } catch (err) { console.warn('[crm.followUp] reminder not sent', (err as Error).message); for (const e of a.enquiries) failed.add(e.id); }
    }
    // Not sent: the next run tries again.
    for (const m of mark) if (!failed.has(m.e.id)) await db.doc(corePaths.enquiry(cspUid, m.e.id)).set({ reminded: { key: m.key, level: m.level, onYmd: today } }, { merge: true });
    return { sent };
  }

  return { enquiryFollowUpCore, enquiryAssignCore, enquiriesHandOverCore, followUpRemindersCore };
}
