// SPDX-License-Identifier: AGPL-3.0-or-later
/** Stands in for SnapLedger: the same core behind the addresses this CRM calls, a move-in of its own, and invoices with 5% VAT. */
import { feeLineOfOfferLine } from '@snapledger/crm-core';
import { cataloguePhotoAddCore, cataloguePhotoStartCore, corePaths, crmError, editFeesCore, mutateRecord, readItem, type StaffActor } from '@snapledger/crm-core/server';
import type { DealRecord } from '@daoile/property';
import { FIRM } from '../server/agency';
import { commandRequest, officeCommand } from '../server/commands';
import { catalogue, records, submitEnquiry } from '../server/crm';
import { followUpOf } from '../server/agency';
import { CrmError } from '@snapledger/crm-core/server';
import { seatOf, type Seat } from '../server/seat';
import { officeView, viewRequest } from '../server/views';
import { world } from './world';

export const CODE = { api: 'https://snapledger.example/api', site: 'test-agency', key: 'public-key' };
interface Asked { id: string; recordId: string; feeLineIds: string[]; amountCents: number; vatCents: number; currency: string; status: string; paidCents: number; paidAtIso?: string; invoiceStatus: string; invoiceNumber?: string; invoiceFailure?: { reason: string } }

export async function fakeSnapLedger() {
  const w = await world({ samples: false });
  await w.register();
  const { crm } = w;
  const { db } = crm;
  const seats = new Map<string, () => Promise<Seat>>();
  const logins = new Map<string, { password: string; uid: string; code?: string }>();
  const ownerLogin = await crm.logins.who(new Headers({ cookie: w.owner.cookie }));
  logins.set('owner@firm.example', { password: 'far-owner-pass', uid: 'far_owner' });
  seats.set('far_owner', () => seatOf(db, ownerLogin));
  const asked: Asked[] = [];
  const far = {
    crm, asked, calls: [] as Array<{ method: string; path: string; token: string | null; body: any }>, // eslint-disable-line @typescript-eslint/no-explicit-any
    away: false, open: true, loseCustomer: '', invoiceFails: false, logins,
    async colleague(role: string, name: string, email: string) {
      const p = await w.colleague(role, name);
      const login = await crm.logins.who(new Headers({ cookie: p.cookie }));
      await db.doc(corePaths.settings(FIRM)).set({ staff: ((await db.doc(corePaths.settings(FIRM)).get()).data() as { staff: Array<{ uid: string; email: string }> }).staff.map((s) => (s.uid === login!.id ? { ...s, email } : s)) }, { merge: true });
      logins.set(email, { password: `far-${name}-pass`, uid: login!.id });
      seats.set(login!.id, () => seatOf(db, login));
      return login!.id;
    },
    pay(recordId: string) { const r = asked.find((x) => x.recordId === recordId)!; Object.assign(r, { status: 'paid', paidCents: r.amountCents, paidAtIso: '2026-03-04T08:00:00.000Z' }); },
    ask: (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input));
      if (far.away) throw new TypeError('fetch failed');
      if (url.host === 'files.example') {
        if (init.method === 'PUT') { await crm.files.put(url.pathname.slice(1), new Uint8Array(init.body as Uint8Array<ArrayBuffer>), 'image/jpeg'); return new Response(null); }
        return new Response(new Uint8Array(await crm.files.download(url.pathname.slice(1))));
      }
      if (url.host === 'identitytoolkit.googleapis.com') return identity(url, JSON.parse(String(init.body)) as Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any
      const path = url.href.replace(`${CODE.api}/platform/v1/sites/${CODE.site}`, '');
      const token = new Headers(init.headers).get('authorization')?.replace('Bearer ', '') ?? null;
      const body = init.body ? JSON.parse(String(init.body)) as Record<string, any> : null; // eslint-disable-line @typescript-eslint/no-explicit-any
      far.calls.push({ method: init.method ?? 'GET', path, token, body });
      try { return Response.json(await answer(path, token, body)); } catch (e) {
        if (e instanceof CrmError) return Response.json({ error: { code: e.code, reason: e.reason, message: e.message } }, { status: 409 });
        console.error(e);
        return Response.json({ error: { code: 'internal' } }, { status: 500 });
      }
    }) as typeof fetch,
    close: () => w.close(),
  };
  const passOf = (uid: string) => ['h', Buffer.from(JSON.stringify({ sub: uid })).toString('base64url'), 's'].join('.');
  function identity(url: URL, b: Record<string, any>): Response { // eslint-disable-line @typescript-eslint/no-explicit-any
    const no = (message: string) => Response.json({ error: { message } }, { status: 400 });
    const good = (uid: string) => Response.json({ idToken: passOf(uid), refreshToken: `r-${uid}`, expiresIn: '3600', localId: uid });
    if (url.pathname.endsWith('mfaSignIn:finalize')) { const l = [...logins.values()].find((x) => x.uid === b.mfaPendingCredential)!; return b.totpVerificationInfo.verificationCode === l.code ? good(l.uid) : no('INVALID_CODE'); }
    const l = logins.get(b.email);
    if (!l || l.password !== b.password) return no('INVALID_LOGIN_CREDENTIALS');
    return l.code ? Response.json({ mfaPendingCredential: l.uid, mfaInfo: [{ mfaEnrollmentId: 'e1', totpInfo: {} }] }) : good(l.uid);
  }
  async function answer(path: string, token: string | null, body: any): Promise<unknown> { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (path === '/catalogue?catalogue=homes') return catalogue.publicCatalogueCore(db, { profileUid: FIRM, name: 'Far' }, { catalogue: 'homes' }, { nowMs: Date.now(), signFile: async ({ storagePath }) => `https://files.example/${storagePath}?signed` });
    if (path === '/enquiries') { if (!body.interests.length) throw crmError('invalid_argument', 'interests'); return submitEnquiry(db, { profileUid: FIRM, name: 'Far' }, body, { nowMs: Date.now(), followUp: followUpOf }); }
    const uid = token ? (JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub : '';
    const seat = await seats.get(uid)?.().catch(() => null);
    if (path === '/me') return seat ? { relation: seat.actor.seat, staffRole: seat.role, firmName: 'Far Homes LLC', ownerName: 'Olga Owner' } : { relation: 'none', firmName: 'Far Homes LLC' };
    if (!seat) throw crmError('forbidden', 'not_staff');
    if (path === '/back-office') return { url: 'https://snapledger.example/in' };
    const { actor } = seat;
    if (path === '/office/view') {
      if (Object.values(body).includes(undefined)) throw crmError('invalid_argument', 'invalid_request');
      if (body.view === 'payments') return { payments: asked.map((a) => ({ ...a, requestId: a.id })), viewer: { permissions: actor.permissions } };
      const v = await officeView(crm, seat, viewRequest.parse(body), '') as Record<string, unknown>;
      return body.view === 'record' ? { ...v, paymentRequests: asked.filter((a) => a.recordId === body.recordId) } : v;
    }
    switch (body.command) {
      case 'moveIn': return moveIn(actor, body);
      case 'cataloguePhotoStart': { const r = await cataloguePhotoStartCore(db, crm.files, actor, body); return { ...r, uploadUrl: `https://files.example/${r.uploadPath}`, uploadHeaders: {} }; }
      case 'cataloguePhotoAdd': return cataloguePhotoAddCore(db, crm.files, actor, body);
      case 'editFees': return editFeesCore(db, actor, body);
      case 'issueRequestInvoice': { const r = asked.find((a) => a.id === body.requestId)!; return Object.assign(r, { invoiceStatus: 'issued', invoiceNumber: 'INV-0002', invoiceFailure: undefined }); }
      case 'requestPayment': {
        const id = `preq_${body.recordId}_${body.idempotencyKey}`;
        const was = asked.find((a) => a.id === id);
        if (was) return was;
        let net = 0;
        await mutateRecord<DealRecord>(db, actor, body.recordId, { at: new Date() }, (r) => { for (const l of r.feeLines) if (body.feeLineIds.includes(l.id)) { l.requestId = id; net += l.amountCents; } return { events: [] }; });
        const vatCents = Math.round(net * 0.05);
        asked.push({ id, recordId: body.recordId, feeLineIds: body.feeLineIds, amountCents: net + vatCents, vatCents, currency: 'AED', status: 'open', paidCents: 0, ...(far.invoiceFails ? { invoiceStatus: 'failed', invoiceFailure: { reason: 'vat_number_missing' } } : { invoiceStatus: 'issued', invoiceNumber: 'INV-0001' }) });
        return asked.at(-1);
      }
      default: return officeCommand(crm, actor, commandRequest.parse(body), '');
    }
  }
  async function moveIn(actor: StaffActor, m: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (actor.seat !== 'owner') throw crmError('forbidden', 'owner_only');
    if (!far.open) throw crmError('failed_precondition', 'own_server_not_open');
    if (m.customers.length > 50 || m.listings.length > 25 || m.deals.length > 10) throw crmError('invalid_argument', 'invalid_request');
    const here = (id: string, more = {}) => ({ state: 'here', id, ...more });
    const out = { check: m.check, customers: [] as object[], listings: [] as object[], deals: [] as object[] };
    for (const c of m.customers) {
      const ref = db.doc(corePaths.customer(FIRM, `cus_${c.key}`));
      if ((await ref.get()).exists) out.customers.push({ key: c.key, ...here(ref.id) });
      else { if (!m.check && c.key !== far.loseCustomer) await ref.set({ id: ref.id, displayName: c.companyName ?? c.name, email: c.email, phone: c.phone, status: 'active', createdAtIso: c.createdAtIso }); out.customers.push({ key: c.key, state: 'new' }); }
    }
    for (const l of m.listings) {
      const was = await readItem(db, FIRM, l.ref);
      if (was) out.listings.push({ key: l.ref, ...here(l.ref, { status: was.status, photos: was.photos.length }) });
      else if (l.values.area?.en === 'Nowhere') out.listings.push({ key: l.ref, state: 'refused', reason: 'catalogue_choice_unknown', detail: 'Area: Nowhere' });
      else {
        if (!m.check) { await catalogue.catalogueSaveCore(db, actor, l, { now: () => new Date(l.createdAtIso) }); if (l.status) await catalogue.catalogueSetStatusCore(db, actor, l); }
        out.listings.push({ key: l.ref, state: 'new' });
      }
    }
    for (const d of m.deals) {
      const mark = db.doc(`moved/${d.key}`);
      const was = (await mark.get<{ id: string }>()).data();
      if (was) { out.deals.push({ key: d.key, ...here(was.id) }); continue; }
      if (m.check) { out.deals.push({ key: d.key, state: 'new' }); continue; }
      const rec = await records.createServiceRecordCore(db, actor, { customerId: `cus_${d.customer.key}`, serviceType: d.serviceType, answers: d.answers, idempotencyKey: `${m.from}|${d.key}`, ...(d.items ? { items: d.items } : {}), ...(d.assigneeUid ? { assigneeUid: d.assigneeUid } : {}) }, undefined, { unpriced: { currency: 'AED' } });
      if (d.commission) await mutateRecord<DealRecord>(db, actor, rec.id, { at: new Date() }, (r) => { r.feeLines = [feeLineOfOfferLine({ kind: 'service_fee', label: d.commission.label, amountCents: 0, basis: { amountCents: d.commission.priceCents, rateBps: d.commission.rateBps } }, 'fl_1', 'AED')]; return { events: [] }; });
      for (const s of d.steps) await records.completeStepCore(db, actor, { recordId: rec.id, stepId: s.stepId });
      await mark.set({ id: rec.id });
      out.deals.push({ key: d.key, state: 'new', id: rec.id });
    }
    return out;
  }
  return far;
}
