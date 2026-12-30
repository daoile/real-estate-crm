// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The move to SnapLedger: counted first, sent in small parcels, counted again, and only then does the office work there. Every
 * row goes with the id it has here, so a parcel sent twice makes nothing twice; nothing here is changed or deleted. Listings,
 * customers, deals in progress and photos go. Finished deals, open enquiries, viewings to come and clients' files stay, and the
 * owner is told how many.
 */
import { customerNameOf, enquiryStageOf, type CatalogueItem, type CoreCustomer, type CrmAppointment, type CrmCatalogueRow, type CrmEnquiry, type TemplateCatalogue } from '@snapledger/crm-core';
import { corePaths, crmError, type StaffActor } from '@snapledger/crm-core/server';
import { commissionLine, HOMES_CATALOGUE_ID, type DealRecord } from '@daoile/property';
import { FIRM, firmSettings, readAgency } from '../agency';
import type { Crm } from '../runtime';
import { liveListings } from '../site';
import { ownLink, readLink, setLink, type Counts } from './link';
import type { Caller, There } from './session';
import { termsPath, type TermsDoc } from './terms';
import { choicesOf } from './values';

const MAX = { customers: 50, listings: 25, deals: 10 } as const;
type Kind = keyof typeof MAX;
interface Row { key: string; state: 'new' | 'here' | 'refused'; id?: string; reason?: string; detail?: string; status?: string; photos?: number }
type Answer = Record<Kind, Row[]>;
export interface Problem { kind: Kind; key: string; name: string; reason: string; detail?: string }
export interface Plan {
  firmName: string; signedInAs: string; counts: Counts;
  /** Rows SnapLedger has from an earlier move. */
  already: number;
  problems: Problem[];
  /** People with work of theirs in the move and no login in SnapLedger: it arrives with nobody's name on it. */
  strangers: string[];
  stays: { enquiries: number; viewings: number; deals: number; files: number };
}

const partsOf = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);
const inProgress = (r: DealRecord) => r.status === 'open' || r.status === 'in_progress';

/** Everything that would go, in one order that does not change while nothing here does. */
async function goods(crm: Crm, caller: Caller) {
  const { db } = crm;
  const read = async <T>(path: string) => (await db.collection<T>(path).get()).docs.map((d) => d.data()!);
  const [agency, settings, team, items, people, records, live] = await Promise.all([
    readAgency(db), firmSettings(db), caller.view<{ members?: Array<{ uid: string; email?: string }>; viewer: { actorUid: string } }>({ view: 'team' }),
    read<CatalogueItem>(corePaths.catalogueItems(FIRM)), read<CoreCustomer & { contactPerson?: string; createdAtIso?: string }>(corePaths.customers(FIRM)), read<DealRecord>(corePaths.records(FIRM)), liveListings(db),
  ]);
  const uidThere = new Map((team.members ?? []).flatMap((m) => (m.email ? [[m.email.toLowerCase(), m.uid]] : [])));
  const strangers = new Set<string>();
  const person = (uid: string | undefined): { assigneeUid?: string } => {
    if (!uid) return {};
    if (uid === FIRM) return { assigneeUid: team.viewer.actorUid };
    const s = settings.staff.find((x) => x.uid === uid);
    const there = s?.email ? uidThere.get(s.email.toLowerCase()) : undefined;
    if (!there) strangers.add(s?.label || s?.email || uid);
    return there ? { assigneeUid: there } : {};
  };
  const samples = new Set(agency.sampleRefs ?? []);
  const listings = items.filter((i) => i.catalogueId === HOMES_CATALOGUE_ID && !samples.has(i.ref)).sort((a, b) => a.ref.localeCompare(b.ref));
  const refs = new Set(listings.map((i) => i.ref));
  const deals = records.filter(inProgress).sort(byId);
  const wanted = new Set(deals.map((d) => d.customerId));
  const customers = people.filter((c) => c.status !== 'inactive' || wanted.has(c.id)).sort(byId);
  const emailOf = new Map(customers.map((c) => [c.id, c.email]));
  const liveRefs = new Set(live.map((h) => h.ref));
  return {
    agency, listings, deals, live: liveRefs, strangers, finished: records.filter((r) => r.status === 'completed').length,
    names: new Map<string, string>([...customers.map((c) => [c.id, customerNameOf(c, c.id)] as const), ...listings.map((i) => [i.ref, `${i.ref} · ${i.title.en}`] as const), ...deals.map((d) => [d.id, [customerNameOf(people.find((c) => c.id === d.customerId), d.customerId), ...(d.items ?? [])].join(' · ')] as const)]),
    rows: {
      customers: customers.map((c) => {
        const name = customerNameOf(c, c.id);
        const contact = c.contactPerson?.trim() || name;
        return { key: c.id, name: contact, ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}), ...(contact !== name ? { companyName: name } : {}), createdAtIso: c.createdAtIso ?? agency.updatedAtIso };
      }),
      listings: listings.map((i) => ({
        ref: i.ref, catalogueId: i.catalogueId, title: i.title, ...(i.description ? { description: i.description } : {}), priceCents: i.priceCents, values: i.values,
        ...(i.status === 'reserved' || i.status === 'closed' ? { status: i.status } : {}), ...person(i.assigneeUid), createdAtIso: i.createdAtIso,
      })),
      deals: deals.map((d) => {
        const line = commissionLine(d);
        const about = (d.items ?? []).filter((r) => refs.has(r));
        const email = emailOf.get(d.customerId);
        return {
          key: d.id, customer: { key: d.customerId, ...(email ? { email } : {}) }, serviceType: d.serviceType, ...(about.length ? { items: about } : {}), ...(Object.keys(d.answers).length ? { answers: d.answers } : {}), ...person(d.assigneeUid),
          openedAtIso: d.createdAtIso, steps: d.steps.filter((s) => s.state === 'done' || s.state === 'skipped').map((s) => ({ stepId: s.stepId, ...(s.state === 'skipped' ? { skipped: true } : {}), atIso: s.doneAtIso ?? d.updatedAtIso })),
          ...(line?.basis ? { commission: { label: line.label, priceCents: line.basis.amountCents, rateBps: line.basis.rateBps } } : {}),
        };
      }),
    } as Record<Kind, object[]>,
  };
}
type Goods = Awaited<ReturnType<typeof goods>>;
const countsOf = (g: Goods): Counts => ({ customers: g.rows.customers.length, listings: g.listings.length, photos: g.listings.reduce((n, i) => n + i.photos.length, 0), live: g.live.size - [...g.live].filter((r) => !g.listings.some((i) => i.ref === r)).length, deals: g.deals.length });

const send = (caller: Caller, from: string, currency: string, check: boolean, rows: Partial<Record<Kind, object[]>>) =>
  caller.command<Answer>({ command: 'moveIn', from, check, currency, customers: [], listings: [], deals: [], ...rows });
async function checkAll(caller: Caller, from: string, g: Goods): Promise<Answer> {
  const all: Answer = { customers: [], listings: [], deals: [] };
  for (const kind of Object.keys(MAX) as Kind[]) for (const part of partsOf(g.rows[kind], MAX[kind])) all[kind].push(...(await send(caller, from, g.agency.currency, true, { [kind]: part }))[kind]);
  return all;
}
const problemsIn = (g: Goods, a: Answer): Problem[] => (Object.keys(MAX) as Kind[]).flatMap((kind) => a[kind].filter((r) => r.state === 'refused')
  .map((r) => ({ kind, key: r.key, name: g.names.get(r.key) ?? r.key, reason: r.reason ?? 'row_invalid', ...(r.detail ? { detail: r.detail } : {}) })));

export const movesHere = (actor: StaffActor, place: There): void => {
  if (actor.seat !== 'owner') throw crmError('forbidden', 'owner_only', 'Only the owner moves the agency');
  if (place.relation !== 'owner') throw crmError('forbidden', 'owner_there', 'Sign in as the owner of the company in SnapLedger');
};

/** What is on this server and does not go. */
export async function staying(crm: Pick<Crm, 'db'>, nowMs = Date.now()): Promise<{ enquiries: CrmEnquiry[]; viewings: CrmAppointment[] }> {
  const [enquiries, viewings] = await Promise.all([crm.db.collection<CrmEnquiry>(corePaths.enquiries(FIRM)).where('state', '==', 'open').get(), crm.db.collection<CrmAppointment>(corePaths.appointments(FIRM)).get()]);
  const now = new Date(nowMs).toISOString();
  return {
    enquiries: enquiries.docs.map((d) => d.data()!).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    viewings: viewings.docs.map((d) => d.data()!).filter((a) => a.status === 'booked' && a.endIso > now).sort((a, b) => a.startIso.localeCompare(b.startIso)),
  };
}

/** Counted, and looked at by SnapLedger; nothing is written anywhere but this server's own name for itself. */
export async function planMove(crm: Crm, caller: Caller, place: There): Promise<Plan> {
  const { from } = await ownLink(crm.db);
  const g = await goods(crm, caller);
  const [seen, left, files] = await Promise.all([checkAll(caller, from, g), staying(crm), crm.db.collection(corePaths.documents(FIRM)).get()]);
  return {
    firmName: place.firmName, signedInAs: caller.email, counts: countsOf(g), already: (Object.keys(MAX) as Kind[]).reduce((n, k) => n + seen[k].filter((r) => r.state === 'here').length, 0),
    problems: problemsIn(g, seen), strangers: [...g.strangers].sort(), stays: { enquiries: left.enquiries.length, viewings: left.viewings.length, deals: g.finished, files: files.size },
  };
}

export interface Progress { done: number; total: number; problems: Problem[] }
/** Parcel number `at`. The browser asks for one after the other; a broken line is mended by asking for the same one again. */
export async function moveStep(crm: Crm, caller: Caller, at: number): Promise<Progress> {
  const { from } = await ownLink(crm.db);
  await setLink(crm.db, { state: 'moving', beatMs: Date.now() });
  const g = await goods(crm, caller);
  const { currency } = g.agency;
  const parcels: Array<() => Promise<Problem[]>> = [
    ...partsOf(g.rows.customers, MAX.customers).map((part) => async () => problemsIn(g, await send(caller, from, currency, false, { customers: part }))),
    ...partsOf(g.rows.listings, MAX.listings).map((part) => async () => problemsIn(g, await send(caller, from, currency, false, { listings: part }))),
    ...g.listings.map((item, i) => () => finishListing(crm, caller, from, g, item, g.rows.listings[i]!)),
    ...partsOf(g.deals, MAX.deals).map((part, i) => async () => {
      const a = await send(caller, from, currency, false, { deals: g.rows.deals.slice(i * MAX.deals, (i + 1) * MAX.deals) });
      for (const r of a.deals) if (r.id) await keepTerms(crm, r.id, part.find((d) => d.id === r.key));
      return problemsIn(g, a);
    }),
  ];
  const problems = (await parcels[at]?.()) ?? [];
  return { done: Math.min(at + 1, parcels.length), total: parcels.length, problems };
}
/** Its photos, the ones not there yet, in their order; then on the website if it is on the website here. */
async function finishListing(crm: Crm, caller: Caller, from: string, g: Goods, item: CatalogueItem, row: object): Promise<Problem[]> {
  const [there] = (await send(caller, from, g.agency.currency, true, { listings: [row] })).listings;
  if (there?.state !== 'here') return [];
  for (const p of item.photos.slice(there.photos ?? 0)) await sendPhoto(crm, caller, item.ref, await crm.files.download(p.storagePath), p.contentType);
  if (g.live.has(item.ref) && there.status === 'draft') {
    try { await caller.command({ command: 'catalogueSetStatus', ref: item.ref, status: 'published' }); } catch (e) {
      const { code, reason } = e as { code?: string; reason?: string };
      if (code !== 'failed_precondition' || reason === 'snapledger_away') throw e;
      return [{ kind: 'listings', key: item.ref, name: g.names.get(item.ref)!, reason: reason ?? 'catalogue_not_ready' }];
    }
  }
  return [];
}
export async function sendPhoto(crm: Pick<Crm, 'snapledger'>, caller: Caller, ref: string, bytes: Uint8Array, contentType: string): Promise<CatalogueItem> {
  const place = await caller.command<{ photoId: string; uploadUrl?: string; uploadHeaders?: Record<string, string> }>({ command: 'cataloguePhotoStart', ref, contentType, sizeBytes: bytes.length });
  if (!place.uploadUrl) throw crmError('failed_precondition', 'file_not_taken');
  await crm.snapledger!.put(place.uploadUrl, place.uploadHeaders ?? { 'content-type': contentType }, bytes);
  return caller.command({ command: 'cataloguePhotoAdd', ref, photoId: place.photoId });
}
/** The broker's share, the day it is due and whether it came in have no place in SnapLedger's deal: they stay here, under its id there. */
async function keepTerms(crm: Pick<Crm, 'db'>, recordId: string, d: DealRecord | undefined): Promise<void> {
  const at = crm.db.doc(termsPath(recordId));
  if (!d?.commission || (await at.get()).exists) return;
  const { shareBps, dueYmd, received } = d.commission;
  await at.set({ shareBps, ...(dueYmd ? { dueYmd } : {}), ...(received ? { received: { ymd: received.ymd } } : {}) } satisfies TermsDoc);
}

export interface Outcome { switched: boolean; here: Counts; there: Counts; problems: Problem[] }
/** Both sides counted. The same: the office works in SnapLedger from now on. Not the same: it stays here, and what is missing is named. */
export async function switchOver(crm: Crm, caller: Caller, nowMs = Date.now()): Promise<Outcome> {
  const { from } = await ownLink(crm.db);
  const [g, catalogue] = await Promise.all([goods(crm, caller), caller.view<{ catalogues: TemplateCatalogue[]; items: CrmCatalogueRow[] }>({ view: 'catalogue' })]);
  const seen = await checkAll(caller, from, g);
  const arrived = (k: Kind) => seen[k].filter((r) => r.state === 'here');
  const photosOf = new Map(arrived('listings').map((r) => [r.key, r.photos ?? 0]));
  const statusOf = new Map(arrived('listings').map((r) => [r.key, r.status]));
  const liveThere = new Set(catalogue.items.filter((i) => i.live).map((i) => i.ref));
  const problems: Problem[] = [
    ...problemsIn(g, seen),
    ...(Object.keys(MAX) as Kind[]).flatMap((kind) => seen[kind].filter((r) => r.state === 'new').map((r) => ({ kind, key: r.key, name: g.names.get(r.key) ?? r.key, reason: 'not_there' }))),
    ...g.listings.filter((i) => (photosOf.get(i.ref) ?? i.photos.length) < i.photos.length).map((i) => ({ kind: 'listings' as const, key: i.ref, name: g.names.get(i.ref)!, reason: 'photos_missing' })),
    // Taken, closed or changed there since is somebody's decision; still a draft there is not.
    ...g.listings.filter((i) => g.live.has(i.ref) && !liveThere.has(i.ref) && ['draft', 'published'].includes(statusOf.get(i.ref) ?? '')).map((i) => ({ kind: 'listings' as const, key: i.ref, name: g.names.get(i.ref)!, reason: 'not_on_website' })),
  ];
  const here = countsOf(g);
  const there: Counts = {
    customers: arrived('customers').length, listings: arrived('listings').length, deals: arrived('deals').length, live: g.listings.filter((i) => g.live.has(i.ref) && liveThere.has(i.ref)).length,
    photos: g.listings.reduce((n, i) => n + Math.min(i.photos.length, photosOf.get(i.ref) ?? 0), 0),
  };
  if (problems.length) { await setLink(crm.db, { state: 'here' }); return { switched: false, here, there, problems }; }
  await setLink(crm.db, { state: 'there', movedAtIso: new Date(nowMs).toISOString(), counts: there, choices: choicesOf(catalogue.catalogues) });
  return { switched: true, here, there, problems };
}
/** A move given up: the office may work here again at once. */
export async function stopMove(crm: Pick<Crm, 'db'>): Promise<void> { if ((await readLink(crm.db))?.state === 'moving') await setLink(crm.db, { state: 'here' }); }

const cell = (v: string | undefined): string => { const x = v ?? ''; return `"${(/^[=+\-@\t\r]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"`; };
/** The open enquiries and the viewings to come that are on this server, as a file. */
export async function stayingCsv(crm: Pick<Crm, 'db'>, nowMs = Date.now()): Promise<string> {
  const { enquiries, viewings } = await staying(crm, nowMs);
  const rows = [
    ...enquiries.map((e) => ['enquiry', e.createdAtIso, e.name, e.phone, e.email, (e.items ?? []).join(', '), enquiryStageOf(e), e.message]),
    ...viewings.map((a) => ['viewing', a.startIso, a.personName, '', '', a.itemRef, a.status, a.note]),
  ];
  return `﻿${[['kind', 'when', 'name', 'phone', 'email', 'listing', 'status', 'note'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
