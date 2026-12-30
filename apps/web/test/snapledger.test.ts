// SPDX-License-Identifier: AGPL-3.0-or-later
/** Connecting SnapLedger: opened by hand, counted, moved once, compared; then the office works there under each person's own name. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { toMinorUnits } from '@snapledger/crm-core';
import { corePaths } from '@snapledger/crm-core/server';
import { FIRM } from '../server/agency';
import { openCrm } from '../server/runtime';
import { homes } from '../server/site';
import { connectionFrom } from '../server/snapledger/client';
import { forgetListings } from '../server/snapledger/site';
import { CODE, fakeSnapLedger } from './fakeSnapledger';
import { SITE, world, type Person, type World } from './world';

const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const link = (p: Person, what: string, more: object = {}) => p.send('snapledger', { do: what, ...more });
const signIn = (p: Person, email: string, password: string) => link(p, 'signIn', { email, password });

describe('without a connection code', () => {
  let w: World;
  before(async () => { w = await world({ samples: false }); await w.register(); });
  after(() => w.close());
  it('nothing about SnapLedger works, and nothing else misses it', async () => {
    assert.deepEqual((await link(w.owner, 'state')).body, { open: false, there: false });
    for (const what of ['plan', 'switch', 'open', 'back']) assert.equal((await link(w.owner, what)).reason, 'not_connected', what);
    assert.equal((await signIn(w.owner, 'a@b.example', 'x')).reason, 'not_connected');
    assert.equal((await w.owner.do('invoiceCommission', { recordId: 'r' })).reason, 'not_connected');
    assert.equal((await w.owner.get('me')).body.snapledger, undefined);
  });
  it('a code is read whole or refused in words', () => {
    const code = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    assert.deepEqual(connectionFrom(code(CODE)), CODE);
    for (const bad of ['nonsense', code({ ...CODE, api: 'http://snapledger.example' }), code({ ...CODE, site: '../x' }), code({ api: CODE.api })]) assert.throws(() => connectionFrom(bad), /SNAPLEDGER_CONNECTION/);
  });
});

describe('the move', () => {
  let far: Awaited<ReturnType<typeof fakeSnapLedger>>; let w: World; let ben: Person; let deal: string; let farBen: string;
  const all = async () => { for (let i = 0, total = 1; i < total; i += 1) { const s = await link(w.owner, 'step', { at: i }); assert.equal(s.status, 200, s.reason); total = s.body.total; } };
  const listing = (ref: string, more: object = {}) => ({ ref, catalogueId: 'homes', title: { en: `Home ${ref}` }, priceCents: toMinorUnits(2_000_000, 'AED'), values: { kind: 'ready', area: { en: 'Marina', ar: 'المارينا' }, sqft: 900, permit: '71', permit_until: '2099-01-01', owner: 'Private Person', ...more } });
  const photo = async (p: Person, ref: string) => { const r = await w.api.photo(new Request(`${SITE}/api/office/photo?ref=${ref}`, { method: 'POST', body: JPEG, headers: { origin: SITE, cookie: p.cookie, 'content-type': 'image/jpeg' } })); assert.equal(r.status, 200); };
  before(async () => {
    far = await fakeSnapLedger();
    w = await world({ samples: true, snapledger: CODE, ask: far.ask });
    await w.register();
    ben = await w.colleague('case_officer', 'Ben');
    await w.colleague('case_officer', 'Nora');
    farBen = await far.colleague('case_officer', 'Benny', 'ben@example.com');
    const uidOf = async (n: string) => (await w.owner.get('team')).body.members.find((m: { label: string }) => m.label === n).uid as string;
    for (const [ref, who] of [['A-1', await uidOf('Ben')], ['A-2', await uidOf('Nora')], ['A-3', undefined]] as const) assert.equal((await w.owner.do('catalogueSave', { ...listing(ref), ...(who ? { assigneeUid: who } : {}) })).status, 200);
    for (const ref of ['A-1', 'A-1', 'A-2']) await photo(w.owner, ref);
    await w.owner.do('catalogueSetStatus', { ref: 'A-1', status: 'published' });
    await w.owner.do('catalogueSetStatus', { ref: 'A-3', status: 'reserved' });
    const opened = await w.owner.do('openRecord', { newCustomer: { name: 'Ava Buyer', email: 'ava@example.com' }, serviceType: 'sale', assigneeUid: await uidOf('Ben'), idempotencyKey: 'k1' });
    deal = opened.body.recordId;
    await w.owner.do('linkItems', { recordId: deal, items: ['A-1'] });
    assert.equal((await w.owner.do('setCommission', { recordId: deal, priceCents: 200_000_000, rateBps: 200, shareBps: 6000, dueYmd: '2027-01-15' })).status, 200);
    await w.visitor.send('enquiry', { name: 'Zed', phone: '0501234567', message: '=cmd', item: 'A-1', elapsedMs: 9000 });
  });
  after(async () => { await w.close(); await far.close(); });

  it('only the owner here, signed in as the owner there; a wrong password is said, and none is kept', async () => {
    assert.equal((await signIn(ben, 'owner@firm.example', 'far-owner-pass')).reason, 'owner_only');
    assert.equal((await signIn(w.owner, 'owner@firm.example', 'nope')).reason, 'wrong');
    assert.equal((await signIn(w.owner, 'ben@example.com', 'far-Benny-pass')).reason, 'owner_there');
    assert.equal((await link(w.owner, 'plan')).reason, 'signed_out');
    far.logins.get('owner@firm.example')!.code = '123456';
    const { pending } = (await signIn(w.owner, 'owner@firm.example', 'far-owner-pass')).body;
    assert.equal((await link(w.owner, 'signIn', { email: 'owner@firm.example', pending, code: '000000' })).reason, 'wrong_code');
    assert.equal((await link(w.owner, 'signIn', { email: 'owner@firm.example', pending, code: '123456' })).status, 200);
    const kept = JSON.stringify((await w.crm.pool.query('select * from crm_documents')).rows);
    for (const secret of ['far-owner-pass', 'r-far_owner']) assert.ok(!kept.includes(secret), secret);
  });
  it('not opened by hand there: said so, and nothing goes', async () => {
    far.open = false;
    assert.equal((await link(w.owner, 'plan')).reason, 'own_server_not_open');
    far.open = true;
  });
  it('counted before anything is written; the samples stay out', async () => {
    const p = (await link(w.owner, 'plan')).body;
    assert.deepEqual(p.counts, { customers: 1, listings: 3, photos: 3, live: 1, deals: 1 });
    assert.deepEqual([p.firmName, p.problems, p.strangers, p.already], ['Far Homes LLC', [], ['Nora'], 0]);
    assert.deepEqual(p.stays, { enquiries: 1, viewings: 0, deals: 0, files: 0 });
    assert.ok(far.calls.filter((c) => c.body?.command).every((c) => c.body.command === 'moveIn' && c.body.check === true));
  });
  it('a listing SnapLedger cannot take is named before the move', async () => {
    const { revision } = (await w.owner.do('catalogueSave', listing('A-9', { area: { en: 'Nowhere' } }))).body;
    const [no] = (await link(w.owner, 'plan')).body.problems;
    assert.deepEqual([no.key, no.reason], ['A-9', 'catalogue_choice_unknown']);
    assert.equal((await w.owner.do('catalogueSave', { ...listing('A-9'), revision })).status, 200);
  });
  it('something missing there: the office stays here and it is named', async () => {
    far.loseCustomer = (await w.owner.get('customers')).body.customers[0].id;
    const s = await link(w.owner, 'step', { at: 0 });
    assert.equal(s.status, 200);
    assert.equal((await w.owner.do('enquiryAdd', { name: 'Late', phone: '0501111111' })).reason, 'moving_now', 'nothing changes under the move');
    const out = (await link(w.owner, 'switch')).body;
    assert.equal(out.switched, false);
    assert.ok(out.problems.some((p: { name: string; reason: string }) => p.name === 'Ava Buyer' && p.reason === 'not_there'));
    assert.equal((await w.owner.get('me')).body.snapledger, undefined);
    far.loseCustomer = '';
  });
  it('moved, compared, switched; the same parcels again make nothing twice', async () => {
    await all(); await all();
    const out = (await link(w.owner, 'switch')).body;
    assert.deepEqual([out.switched, out.problems], [true, []]);
    assert.deepEqual(out.there, out.here);
    const count = async (p: string) => (await far.crm.db.collection(p).get()).size;
    assert.deepEqual([await count(corePaths.customers(FIRM)), await count(corePaths.catalogueItems(FIRM)), await count(corePaths.records(FIRM))], [1, 4, 1]);
    assert.equal((await w.crm.db.collection(corePaths.records(FIRM)).get()).size, 1, 'and it is all still here');
  });
  it('from now on everybody signs in there, and sees and does what they may there', async () => {
    assert.equal((await ben.get('workbench')).reason, 'signed_out');
    assert.equal((await signIn(ben, 'ben@example.com', 'far-Benny-pass')).status, 200);
    const me = (await ben.get('me')).body;
    assert.deepEqual([me.role, me.loginUid, me.snapledger], ['case_officer', farBen, true]);
    far.calls.length = 0;
    const [item] = (await ben.get('catalogue')).body.items.filter((i: { ref: string }) => i.ref === 'A-1');
    assert.deepEqual([item.live, item.photos.length, item.assigneeUid], [true, 1, farBen]);
    assert.ok(far.calls.every((c) => c.token && Buffer.from(c.token.split('.')[1]!, 'base64url').toString().includes(farBen)), 'under his own name');
    assert.equal((await ben.get('commissions')).status, 403);
    assert.equal((await ben.get('agency')).status, 403);
    assert.equal((await ben.do('saveAgency', { name: 'X', colour: '#000000', currency: 'AED', timeZone: 'Asia/Dubai', callingCode: '971', brokerShareBps: 1 })).status, 403);
    assert.equal((await ben.do('teamInvite', { email: 'x@example.com', role: 'viewer' })).reason, 'in_snapledger');
  });
  it('the website reads the list there: no private fact, photos from here, the last good list when it does not answer', async () => {
    const [h, ...more] = await homes(w.crm);
    assert.deepEqual([h!.ref, more.length, h!.photos.length], ['A-1', 0, 2]);
    assert.ok(!JSON.stringify(h).includes('Private Person'));
    const [, , ref, id] = h!.photos[0]!.split('/');
    const open = await w.api.listingPhoto(new Request(`${SITE}${h!.photos[0]}`), ref!, id!);
    assert.deepEqual([open.status, open.headers.get('content-type'), Buffer.from(await open.arrayBuffer()).equals(JPEG)], [200, 'image/jpeg', true]);
    assert.equal((await w.api.listingPhoto(new Request(`${SITE}/photo/A-2/x`), 'A-2', 'x')).status, 404);
    far.away = true; forgetListings(w.crm);
    assert.equal((await homes(w.crm)).length, 1);
    assert.equal((await w.owner.get('workbench')).reason, 'snapledger_away');
    far.away = false;
    assert.deepEqual((await w.visitor.send('enquiry', { name: 'Kim', email: 'kim@example.com', message: 'Hello', item: 'A-1', elapsedMs: 9000 })).body, { ok: true });
    assert.deepEqual((await ben.get('enquiries')).body.enquiries.map((e: { name: string }) => e.name), ['Kim']);
  });
  it('the commission: its share and due day kept, invoiced from the deal, once, with VAT, and paid when SnapLedger says so', async () => {
    const id = (await w.owner.get('workbench')).body.rows[0].recordId as string;
    assert.notEqual(id, deal);
    const [row] = (await w.owner.get('commissions')).body.rows;
    assert.deepEqual([row.commissionCents, row.brokerCents, row.dueYmd, row.broker, row.items], [4_000_000, 2_400_000, '2027-01-15', 'Benny', ['A-1']]);
    assert.equal((await ben.do('setCommission', { recordId: id, priceCents: 1, rateBps: 1 })).status, 403);
    assert.equal((await w.owner.do('setCommission', { recordId: id, priceCents: 210_000_000, rateBps: 200, shareBps: 5000, dueYmd: null })).status, 200);
    far.invoiceFails = true;
    await w.owner.do('invoiceCommission', { recordId: id });
    assert.deepEqual([(await w.owner.get('record', { recordId: id })).body.invoice.state], ['failed']);
    far.invoiceFails = false;
    await w.owner.do('invoiceCommission', { recordId: id }); await w.owner.do('invoiceCommission', { recordId: id });
    assert.equal(far.asked.length, 1);
    const v = (await w.owner.get('record', { recordId: id })).body;
    assert.deepEqual([v.invoice.number, v.invoice.vatCents, v.invoice.totalCents, v.invoice.paid, v.record.commission.received], ['INV-0002', 210_000, 4_410_000, false, undefined]);
    assert.equal((await w.owner.do('setCommission', { recordId: id, priceCents: 1000, rateBps: 100 })).reason, 'commission_invoiced');
    assert.equal((await w.owner.do('markCommission', { recordId: id, received: true })).reason, 'commission_invoiced');
    far.pay(id);
    const [paid] = (await w.owner.get('commissions')).body.rows;
    assert.deepEqual([paid.receivedYmd, paid.brokerCents, paid.dueYmd], ['2026-03-04', 2_100_000, undefined]);
    const csv = await (await w.api.commissionsCsv(new Request(`${SITE}/api/office/commissions.csv`, { headers: { cookie: w.owner.cookie } }))).text();
    assert.ok(csv.includes('42000.00') && csv.includes('2026-03-04'));
  });
  it('what stayed here can be taken along as a file, and only by the owner', async () => {
    const get = (cookie: string) => w.api.stayingCsv(new Request(`${SITE}/api/office/kept-here.csv`, { headers: { cookie } }));
    assert.equal((await get(ben.cookie)).status, 403);
    const text = await (await get(w.owner.cookie)).text();
    assert.ok(text.includes('"Zed"') && text.includes(`"'=cmd"`), text);
  });
  it('a start without the code is refused with a way out; the owner may come back to this server', async () => {
    const { settings } = w.crm;
    const { snapledger: _s, ...without } = settings;
    await w.crm.close();
    await assert.rejects(openCrm(without, ''), /SNAPLEDGER_CONNECTION is not set/);
    const again = await openCrm({ ...settings, snapledger: 'off' }, '');
    assert.equal((await homes(again)).filter((h) => !h.sample).length, 1);
    await again.close();
    Object.assign(w.crm, await openCrm(settings, '', far.ask));
    const { apiOf } = await import('../server/api');
    Object.assign(w.api, apiOf(w.crm));
    assert.equal((await link(ben, 'back')).reason, 'owner_there');
    assert.equal((await link(w.owner, 'back')).status, 200);
    assert.equal((await w.owner.get('workbench')).body.rows[0].recordId, deal);
  });
});
