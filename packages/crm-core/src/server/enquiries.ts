/**
 * Enquiries: what arrives on its own — the website's contact form, a chat handed to a person. Staff answer one (by e-mail),
 * turn it into a record, or close it. Optional: a record never has to start here.
 */
import { randomBytes } from 'node:crypto';
import type { CatalogueText } from '../catalogue';
import { enquiryAttention } from '../followUp';
import { staffLabelsOf, type CoreSettings, type CrmEnquiry, type EnquiryChange } from '../records';
import type { EnquiryRow, FollowUpPage } from '../pages';
import { assertCrmPermission, type Actor } from './actor';
import { itemLine } from './catalogue';
import type { CrmDatabase } from './db';
import { answered, contactKeysOf, enquiriesOfSamePerson, mayOwn, ownerForNew, seesAllEnquiries, seesEnquiry, teamUidOf, withChange, type FollowUp, type FollowUpOf } from './followUp';
import { stripUndefined } from './engine';
import { crmError } from './errors';
import { corePaths } from './paths';
import { dayIn, type FirmSite } from './place';
import { readSettings } from './settings';

/** A form sent faster than this is a script, not a person. */
export const ENQUIRY_MIN_FILL_MS = 3000;

export interface WebsiteEnquiryInput {
  name: string;
  /** An e-mail or a phone number: one of them. */
  email?: string;
  company?: string;
  phone?: string;
  interests: string[];
  /** Items of the firm's catalogue it asks about. */
  items?: string[];
  /** What the visitor set, by the service's field ids. */
  answers?: CrmEnquiry['answers'];
  message: string;
  page?: string;
  locale?: string;
  website?: string;
  elapsedMs: number;
}

export interface EnquiryAlert {
  to: string[];
  firmName: string;
  enquiry: CrmEnquiry;
  /** Where staff open it (the CRM's enquiries page). */
  crmUrl: string | null;
  /** Who has it, where the firm follows enquiries up. */
  ownerLabel?: string;
}

export interface EnquiryDeps {
  nowMs: number;
  sendAlert?: (a: EnquiryAlert) => Promise<void>;
  /** Where staff open the enquiries (the alert links there). */
  crmUrl?: string | null;
  /** The owner's own address: the alert goes there when the settings list nobody. */
  ownerEmail?: (cspUid: string) => Promise<string>;
  /** How the firm follows enquiries up; absent: it does not. */
  followUp?: FollowUpOf<CrmDatabase>;
  rand?: (n: number) => Buffer;
}

const oneLine = (v: string | undefined) => (v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** Automated: the hidden field was filled or the form was sent too fast. Dropped quietly (the answer is the same). */
export function looksAutomated(input: Pick<WebsiteEnquiryInput, 'website' | 'elapsedMs'>): boolean {
  return !!(input.website && input.website.trim()) || !(input.elapsedMs >= ENQUIRY_MIN_FILL_MS);
}

type NewEnquiry = Omit<CrmEnquiry, 'id' | 'state' | 'replies' | 'createdAtIso' | 'updatedAtIso'>;

/** Who is told: the person who has it and whoever the settings list; nobody at all: the owner. */
async function alertRecipients(cspUid: string, settings: CoreSettings, uids: readonly string[], deps: EnquiryDeps): Promise<string[]> {
  const firm = async () => (await deps.ownerEmail?.(cspUid)) ?? '';
  const theirs = await Promise.all(uids.map(async (u) => (u === cspUid ? firm() : settings.staff.find((s) => s.uid === u)?.email ?? '')));
  const to = [...new Set([...theirs, ...(settings.enquiries?.alertEmails ?? [])].filter(Boolean))];
  return to.length ? to : [await firm()].filter(Boolean);
}

/** The same person asked again while it was open: one enquiry, with everything they asked, waiting for its person again. */
async function askAgain(db: CrmDatabase, cspUid: string, id: string, e: NewEnquiry, nowIso: string): Promise<CrmEnquiry | null> {
  const ref = db.doc(corePaths.enquiry(cspUid, id));
  return db.runTransaction(async (tx) => {
    const was = (await tx.get(ref)).data() as CrmEnquiry | undefined;
    if (!was || was.state !== 'open') return null;
    const next = stripUndefined(withChange({
      ...was, email: was.email ?? e.email, phone: was.phone ?? e.phone, company: was.company ?? e.company,
      contactKeys: [...new Set([...(was.contactKeys ?? []), ...(e.contactKeys ?? [])])],
      items: [...new Set([...(was.items ?? []), ...(e.items ?? [])])].slice(0, 20), interests: [...new Set([...(was.interests ?? []), ...(e.interests ?? [])])].slice(0, 20),
      waitingSinceIso: was.waitingSinceIso ?? nowIso,
      asks: [...(was.asks ?? []), { atIso: nowIso, source: e.source, message: e.message, interests: e.interests, items: e.items, page: e.page }].slice(-50),
    }, { atIso: nowIso, kind: 'asked_again' }));
    tx.set(ref, next);
    return next;
  });
}

async function createEnquiry(db: CrmDatabase, cspUid: string, e: NewEnquiry, deps: EnquiryDeps, firmName: string): Promise<CrmEnquiry> {
  const nowIso = new Date(deps.nowMs).toISOString();
  const settings = await readSettings(db, cspUid);
  const rules = (await deps.followUp?.(db, cspUid, settings)) ?? null;
  const tell: string[] = [];
  let enquiry: CrmEnquiry | null = null;
  if (rules) {
    e = { ...e, contactKeys: contactKeysOf(e, rules) };
    const earlier = await enquiriesOfSamePerson(db, cspUid, e.contactKeys!);
    const open = earlier.filter((x) => x.state === 'open').sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))[0];
    if (open) enquiry = await askAgain(db, cspUid, open.id, e, nowIso);
    const owner = await ownerForNew(db, cspUid, settings, rules, e, enquiry ? [enquiry] : earlier);
    if (owner?.tellUid) tell.push(owner.tellUid);
    if (!enquiry) e = { ...e, stage: 'new', waitingSinceIso: nowIso, ...(owner ? { ownerUid: owner.uid, ownerBy: owner.by } : {}), history: [stripUndefined<EnquiryChange>({ atIso: nowIso, kind: 'received', toUid: owner?.uid })] };
  }
  if (!enquiry) {
    const id = `enq_${nowIso.slice(0, 10).replace(/-/g, '')}_${(deps.rand ?? randomBytes)(6).toString('hex')}`;
    enquiry = stripUndefined({ ...e, id, state: 'open' as const, replies: [], createdAtIso: nowIso, updatedAtIso: nowIso });
    await db.doc(corePaths.enquiry(cspUid, id)).set(enquiry);
  }
  if (deps.sendAlert) {
    try {
      const to = await alertRecipients(cspUid, settings, [...(enquiry.ownerUid ? [enquiry.ownerUid] : []), ...tell], deps);
      const ownerLabel = enquiry.ownerUid ? staffLabelsOf(cspUid, settings).find((s) => s.uid === enquiry!.ownerUid)?.label : undefined;
      if (to.length) await deps.sendAlert({ to, firmName, enquiry, crmUrl: deps.crmUrl ?? null, ...(ownerLabel ? { ownerLabel } : {}) });
    } catch (err) {
      console.warn('[crm.enquiries] alert not sent', (err as Error).message);
    }
  }
  return enquiry;
}

/** The firm's front desk hands a conversation to a person: its summary and where it came from. */
export async function frontDeskEnquiryCore(
  db: CrmDatabase,
  cspUid: string,
  input: { summary: string; name?: string; contact?: string; channel?: string; conversationId?: string; locale?: string },
  deps: EnquiryDeps & { firmName: string },
): Promise<CrmEnquiry> {
  const contact = oneLine(input.contact);
  const isEmail = /@/.test(contact);
  return createEnquiry(db, cspUid, {
    source: 'front_desk',
    name: oneLine(input.name) || contact || 'Front Desk',
    ...(isEmail ? { email: contact.toLowerCase() } : contact ? { phone: contact } : {}),
    message: input.summary.trim().slice(0, 3000),
    locale: input.locale,
    frontDesk: stripUndefined({ summary: input.summary.trim().slice(0, 3000), conversationId: input.conversationId, channel: input.channel, contact: contact || undefined }),
  }, deps, deps.firmName);
}

/** What the page needs to follow enquiries up; null: this firm does not. */
/** Every open enquiry and the last 300, the open ones first, newest first. */
export async function enquiriesViewCore(db: CrmDatabase, actor: Actor, follow?: { of: FollowUpOf<CrmDatabase>; nowMs: number }): Promise<{ enquiries: EnquiryRow[]; followUp?: FollowUpPage }> {
  assertCrmPermission(actor, 'crm.view');
  const at = db.collection(corePaths.enquiries(actor.cspUid));
  const settings = follow ? await readSettings(db, actor.cspUid) : null;
  const [open, last, rules] = await Promise.all([
    at.where('state', '==', 'open').limit(1000).get(), at.orderBy('createdAtIso', 'desc').limit(300).get(), follow ? follow.of(db, actor.cspUid, settings!) : null,
  ]);
  const all = [...new Map([...last.docs, ...open.docs].map((d) => [d.id, d.data() as CrmEnquiry])).values()].filter((e) => seesEnquiry(actor, rules, e));
  const rank = (e: CrmEnquiry) => (e.state === 'open' ? 0 : 1);
  all.sort((a, b) => rank(a) - rank(b) || b.createdAtIso.localeCompare(a.createdAtIso));
  if (!rules) return { enquiries: all };
  const today = dayIn(rules, new Date(follow!.nowMs));
  return {
    enquiries: all.map((e) => { const attention = enquiryAttention(e, rules, today, follow!.nowMs); return attention ? { ...e, attention } : e; }),
    followUp: {
      stages: rules.stages, seesAll: seesAllEnquiries(actor, rules), today, answerWithinMinutes: rules.answerWithinMinutes,
      team: staffLabelsOf(actor.cspUid, settings!).filter((s) => mayOwn(settings!, actor.cspUid, s.uid)),
    },
  };
}

export async function readEnquiry(db: CrmDatabase, cspUid: string, enquiryId: string): Promise<CrmEnquiry> {
  const snap = await db.doc(corePaths.enquiry(cspUid, enquiryId)).get();
  if (!snap.exists) throw crmError('not_found', 'enquiry_unknown');
  return snap.data() as CrmEnquiry;
}
/** One this person may see: a colleague's is not found, where the firm keeps them apart. */
export async function readEnquiryFor(db: CrmDatabase, actor: Actor, enquiryId: string, followUp?: FollowUpOf<CrmDatabase>): Promise<CrmEnquiry> {
  const e = await readEnquiry(db, actor.cspUid, enquiryId);
  if (followUp && e.ownerUid && !seesEnquiry(actor, await followUp(db, actor.cspUid, await readSettings(db, actor.cspUid)), e)) throw crmError('not_found', 'enquiry_unknown');
  return e;
}

/** Somebody called or came by: staff write it down. It is not waiting: they were spoken to. */
export async function enquiryAddCore(
  db: CrmDatabase, actor: Actor,
  input: { name: string; phone?: string; email?: string; company?: string; message?: string; items?: string[]; ownerUid?: string },
  deps: { nowMs: number; followUp: FollowUpOf<CrmDatabase>; rand?: (n: number) => Buffer },
): Promise<CrmEnquiry> {
  assertCrmPermission(actor, 'crm.edit');
  const settings = await readSettings(db, actor.cspUid);
  const rules: FollowUp | null = await deps.followUp(db, actor.cspUid, settings);
  if (!rules) throw crmError('failed_precondition', 'follow_up_off', 'This firm does not follow enquiries up here');
  const name = oneLine(input.name).slice(0, 120);
  const phone = oneLine(input.phone).slice(0, 40) || undefined;
  const email = oneLine(input.email).toLowerCase().slice(0, 200) || undefined;
  if (!name) throw crmError('invalid_argument', 'enquiry_name');
  if (!phone && !email) throw crmError('invalid_argument', 'enquiry_contact', 'A phone number or an e-mail address');
  if (input.ownerUid && !mayOwn(settings, actor.cspUid, input.ownerUid)) throw crmError('invalid_argument', 'assignee_unknown', 'Choose somebody who may answer customers');
  const e: NewEnquiry = {
    source: 'staff', name, phone, email, company: oneLine(input.company) || undefined, message: (input.message ?? '').trim().slice(0, 3000), items: input.items?.length ? input.items : undefined,
    contactKeys: contactKeysOf({ phone, email }, rules),
  };
  const nowIso = new Date(deps.nowMs).toISOString();
  const earlier = await enquiriesOfSamePerson(db, actor.cspUid, e.contactKeys!);
  const theirs = earlier.find((x) => x.state === 'open');
  // Somebody else is already talking to them: say so, instead of a second one.
  if (theirs) throw crmError('conflict', 'enquiry_exists', seesEnquiry(actor, rules, theirs) ? theirs.id : 'A colleague is already talking to this person');
  const owner = input.ownerUid ? { uid: input.ownerUid, by: 'staff' as const } : seesAllEnquiries(actor, rules) ? await ownerForNew(db, actor.cspUid, settings, rules, e, earlier) : { uid: teamUidOf(actor)!, by: 'staff' as const };
  const id = `enq_${nowIso.slice(0, 10).replace(/-/g, '')}_${(deps.rand ?? randomBytes)(6).toString('hex')}`;
  const enquiry: CrmEnquiry = stripUndefined({
    ...e, id, state: 'open' as const, stage: 'talking' as const, replies: [], firstContactAtIso: nowIso, ownerUid: owner?.uid, ownerBy: owner?.by, createdAtIso: nowIso, updatedAtIso: nowIso,
    history: [stripUndefined<EnquiryChange>({ atIso: nowIso, byUid: actor.actorUid, kind: 'received', toUid: owner?.uid })],
  });
  await db.doc(corePaths.enquiry(actor.cspUid, id)).set(enquiry);
  return enquiry;
}

export async function enquiryReplyCore(
  db: CrmDatabase,
  actor: Actor,
  input: { enquiryId: string; text: string },
  deps: { nowMs: number; firmName: string; followUp?: FollowUpOf<CrmDatabase>; sendReply: (m: { to: string; firmName: string; text: string; enquiry: CrmEnquiry }) => Promise<void>; rand?: (n: number) => Buffer },
): Promise<CrmEnquiry> {
  assertCrmPermission(actor, 'crm.edit');
  const e = await readEnquiryFor(db, actor, input.enquiryId, deps.followUp);
  if (!e.email) throw crmError('failed_precondition', 'enquiry_no_email', 'This enquiry left no e-mail — answer on WhatsApp or by phone');
  await deps.sendReply({ to: e.email, firmName: deps.firmName, text: input.text, enquiry: e });
  const nowIso = new Date(deps.nowMs).toISOString();
  const reply = { id: (deps.rand ?? randomBytes)(6).toString('hex'), text: input.text, byUid: actor.actorUid, atIso: nowIso };
  const next: CrmEnquiry = { ...e, replies: [...e.replies, reply], updatedAtIso: nowIso };
  const kept = e.stage ? withChange(answered(next, nowIso), { atIso: nowIso, byUid: actor.actorUid, kind: 'replied', way: 'email' }) : next;
  await db.doc(corePaths.enquiry(actor.cspUid, e.id)).set(kept);
  return kept;
}

export async function enquiryCloseCore(db: CrmDatabase, actor: Actor, input: { enquiryId: string }, nowMs: number, followUp?: FollowUpOf<CrmDatabase>): Promise<CrmEnquiry> {
  assertCrmPermission(actor, 'crm.edit');
  const e = await readEnquiryFor(db, actor, input.enquiryId, followUp);
  if (e.state !== 'open') return e;
  const nowIso = new Date(nowMs).toISOString();
  const next: CrmEnquiry = { ...e, state: 'closed', closedByUid: actor.actorUid, updatedAtIso: nowIso };
  const kept = e.stage ? withChange(next, { atIso: nowIso, byUid: actor.actorUid, kind: 'closed' }) : next;
  await db.doc(corePaths.enquiry(actor.cspUid, e.id)).set(kept);
  return kept;
}

/** The enquiry became a record. */
export async function markEnquiryConverted(db: CrmDatabase, cspUid: string, enquiryId: string, recordId: string, customerId: string, nowMs: number): Promise<void> {
  const ref = db.doc(corePaths.enquiry(cspUid, enquiryId));
  const atIso = new Date(nowMs).toISOString();
  const was = (await ref.get()).data() as CrmEnquiry | undefined;
  await ref.set({ state: 'converted', recordId, customerId, updatedAtIso: atIso, ...(was?.stage ? { stage: 'won', history: withChange(was, { atIso, kind: 'won' }).history } : {}) }, { merge: true });
}

/** The items a visitor may ask about, of those they named (`catalogueCommands().askableItems`). */
export type AskableItems<D extends CrmDatabase> = (db: D, csp: string, refs: readonly string[], nowMs: number) => Promise<Array<{ ref: string; title: CatalogueText }>>;

export function websiteEnquiryCommand<D extends CrmDatabase>(askable: AskableItems<D>) {
  /** The website's contact form (public: the host limits how often). */
  return async function submitWebsiteEnquiryCore(db: D, site: FirmSite, input: WebsiteEnquiryInput, deps: EnquiryDeps): Promise<{ ok: true }> {
    if (looksAutomated(input)) return { ok: true };
    if (!oneLine(input.email) && !oneLine(input.phone)) throw crmError('invalid_argument', 'enquiry_contact', 'A phone number or an e-mail address');
    // An item the website shows (one taken off since is not asked about); its name goes with what they ticked, so the list,
    // the e-mail and a CRM that knows no catalogue all say it.
    const items = await askable(db, site.profileUid, input.items ?? [], deps.nowMs);
    await createEnquiry(db, site.profileUid, {
      source: 'website',
      name: oneLine(input.name).slice(0, 120),
      email: oneLine(input.email).toLowerCase() || undefined,
      company: oneLine(input.company) || undefined,
      phone: oneLine(input.phone) || undefined,
      interests: [...new Set([...items.map(itemLine), ...input.interests.map((i) => oneLine(i)).filter((i) => i && !items.some((x) => i.startsWith(x.ref)))])].slice(0, 8),
      items: items.length ? items.map((i) => i.ref) : undefined,
      answers: input.answers && Object.keys(input.answers).length ? input.answers : undefined,
      message: input.message.replace(/\r\n?/g, '\n').trim().slice(0, 3000),
      page: oneLine(input.page).slice(0, 300) || undefined,
      locale: input.locale,
    }, deps, site.name);
    return { ok: true };
  };
}
