// SPDX-License-Identifier: AGPL-3.0-or-later
/** The agency's work on the core, the same on both databases: a listing, an enquiry, a deal, what it earns. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { CRM_PERMISSIONS, permissionsOfRole, toMinorUnits, type CrmStaffRole } from '@snapledger/crm-core';
import { corePaths, enquiriesViewCore, workbenchCore, type CrmDatabase, type StaffActor } from '@snapledger/crm-core/server';
import { commissionCsv, commissionSums, COMMISSION_COLUMNS, totalsOf, type DealRecord } from '@daoile/property';
import { AGENCY_PATH, FIRM, followUpOf } from '../server/agency';
import { appointments, catalogue, followUps, records, submitEnquiry } from '../server/crm';
import { commissionRegister, markCommission, openDeal, setCommission } from '../server/deals';
import { folderStore } from '../server/files';
import { prepare } from '../server/seed';
import { liveListing, liveListings } from '../server/site';
import { databases } from './world';

const T0 = Date.UTC(2026, 0, 12, 8);
const ctx = (ms = T0) => ({ now: () => new Date(ms), securityNow: () => new Date(ms) });
const owner: StaffActor = { side: 'staff', cspUid: FIRM, actorUid: FIRM, loginUid: 'login_owner', seat: 'owner', permissions: CRM_PERMISSIONS };
const staff = (uid: string, role: CrmStaffRole): StaffActor => ({ side: 'staff', cspUid: FIRM, actorUid: uid, loginUid: uid, seat: 'staff', permissions: permissionsOfRole(role) });
const [ben, dina, finn] = [staff('u_ben', 'case_officer'), staff('u_dina', 'case_officer'), staff('u_finn', 'finance')];
const refused = (reason: string) => (e: unknown) => (e as { reason?: string }).reason === reason;

for (const { name, open } of databases) {
  describe(`an agency, ${name}`, () => {
    let db: CrmDatabase; let close: () => Promise<void>;
    const home = (more: object = {}) => ({ catalogueId: 'homes', title: { en: 'A home' }, priceCents: 225_000_000, values: { kind: 'ready', area: { en: 'Downtown Dubai' }, sqft: 900, permit: '71', permit_until: '2026-02-01', owner: 'Mr Private +971500000001', unit: 'Tower 7, 1204', lowest_price: 210_000_000 }, ...more });
    const onWebsite = async (ref: string) => { await db.doc(corePaths.catalogueItem(FIRM, ref)).set({ photos: [{ id: 'pho_000000000001', storagePath: `crmFiles/agency/catalogue/${ref}/pho_000000000001`, bucket: 'files', contentType: 'image/jpeg' }] }, { merge: true }); return catalogue.catalogueSetStatusCore(db, owner, { ref, status: 'published' }, ctx()); };
    before(async () => {
      ({ db, close } = await open());
      await prepare(db, folderStore('/nowhere'), { samples: false, photosFolder: '', now: new Date(T0) });
      await db.doc(corePaths.settings(FIRM)).set({ staff: [ben, dina, finn].map((a) => ({ uid: a.actorUid, label: a.actorUid.slice(2), email: `${a.actorUid}@example.com`, role: a === finn ? 'finance' : 'case_officer', permissions: [...a.permissions] })) }, { merge: true });
    });
    after(() => close());

    it('a listing without a permit, or with one that ran out, is not on the website', async () => {
      const bare = home(); const { permit: _p, ...values } = bare.values;
      const a = await catalogue.catalogueSaveCore(db, owner, { ...bare, ref: 'A-1', values }, ctx());
      await assert.rejects(onWebsite(a.ref), refused('catalogue_not_ready'));
      await catalogue.catalogueSaveCore(db, owner, { ...home(), ref: 'A-2', values: { ...bare.values, permit_until: '2026-01-11' } }, ctx());
      await assert.rejects(onWebsite('A-2'), refused('catalogue_not_ready'), 'yesterday');
      await catalogue.catalogueSaveCore(db, owner, { ...home(), ref: 'A-3', assigneeUid: 'u_ben' }, ctx());
      await onWebsite('A-3');
      assert.deepEqual((await liveListings(db, T0)).map((h) => h.ref), ['A-3']);
      const lastDay = Date.UTC(2026, 1, 1, 19, 59);
      assert.equal((await liveListing(db, 'a-3', lastDay))?.ref, 'A-3', 'still there on its last day in Dubai');
      assert.equal(await liveListing(db, 'A-3', lastDay + 2 * 60_000), null, 'gone at midnight, nobody pressed anything');
      assert.deepEqual(await liveListings(db, lastDay + 2 * 60_000), []);
    });
    it('what a visitor gets never holds the owner, the unit or the lowest price', async () => {
      const seen = JSON.stringify([await liveListings(db, T0), await liveListing(db, 'A-3', T0)]);
      for (const secret of ['Private', '971500000001', 'Tower 7', '1204', '210000000', 'u_ben', 'lowest']) assert.ok(!seen.includes(secret), secret);
    });
    let enquiryId = '';
    it('an enquiry goes to the listing’s broker; a colleague does not see it; a machine leaves none', async () => {
      const ask = (more: object) => submitEnquiry(db, { profileUid: FIRM, name: 'X' }, { name: 'Ava', phone: '050 123 4567', interests: [], items: ['A-3'], message: 'May I see it?', elapsedMs: 9000, ...more }, { nowMs: T0, followUp: followUpOf });
      await ask({});
      await ask({ website: 'http://spam.example' });
      const mine = await enquiriesViewCore(db, ben, { of: followUpOf, nowMs: T0 });
      assert.equal(mine.enquiries.length, 1);
      enquiryId = mine.enquiries[0]!.id;
      assert.equal(mine.enquiries[0]!.ownerUid, 'u_ben');
      assert.equal((await enquiriesViewCore(db, dina, { of: followUpOf, nowMs: T0 })).enquiries.length, 0);
      await assert.rejects(followUps.enquiryFollowUpCore(db, dina, { enquiryId, contacted: 'call' }, ctx()), refused('enquiry_unknown'));
      const e = await followUps.enquiryFollowUpCore(db, ben, { enquiryId, contacted: 'call', stage: 'talking', nextContactYmd: '2026-01-13' }, ctx());
      assert.equal(e.nextContactYmd, '2026-01-13');
      const v = await appointments.appointmentSaveCore(db, ben, { startIso: '2026-01-14T10:00:00.000Z', minutes: 45, staffUid: 'u_ben', enquiryId, itemRef: 'A-3' }, ctx());
      assert.equal(v.status, 'booked');
    });
    let deal: DealRecord;
    it('the deal takes the person, the listing and the broker from the enquiry, once', async () => {
      const input = { enquiryId, newCustomer: { name: 'Ava', phone: '050 123 4567' }, serviceType: 'sale', idempotencyKey: 'k1' };
      const a = await openDeal(db, ben, input, ctx());
      assert.deepEqual(await openDeal(db, ben, { ...input, idempotencyKey: 'k2' }, ctx()), a, 'pressed twice');
      deal = (await db.doc(corePaths.record(FIRM, a.recordId)).get<DealRecord>()).data()!;
      assert.deepEqual([deal.items, deal.assigneeUid, deal.currency, deal.status, deal.feeLines], [['A-3'], 'u_ben', 'AED', 'in_progress', []]);
      const again = await openDeal(db, ben, { newCustomer: { name: 'Ava K', phone: '+971 50 123 4567' }, serviceType: 'rental', idempotencyKey: 'k3' }, ctx());
      assert.equal(again.customerId, a.customerId, 'the same number, however it is typed');
      assert.equal((await workbenchCore(db, ben, {}, { serviceOf: records.serviceOf })).rows.length, 2);
    });
    it('2% of 2,250,000 is 45,000, half of it the broker’s; finance marks it received; then it stands', async () => {
      await assert.rejects(setCommission(db, staff('u_v', 'viewer'), { recordId: deal.id, priceCents: 1, rateBps: 1 }, ctx()), refused('no_access:crm.edit'));
      await setCommission(db, ben, { recordId: deal.id, priceCents: 225_000_000, rateBps: 200, dueYmd: '2026-02-10' }, ctx());
      await assert.rejects(setCommission(db, ben, { recordId: deal.id, priceCents: 225_000_000, rateBps: 200, shareBps: 9000 }, ctx()), refused('no_access:crm.payments'), 'a broker does not set their own share');
      await assert.rejects(markCommission(db, ben, { recordId: deal.id, received: true }, ctx()), refused('no_access:crm.payments'));
      const [row] = await commissionRegister(db, finn, 'Olga');
      assert.deepEqual([row!.commissionCents, row!.brokerCents, row!.agencyCents, row!.broker, row!.customerName, row!.dueYmd, row!.receivedYmd], [4_500_000, 2_250_000, 2_250_000, 'ben', 'Ava', '2026-02-10', undefined]);
      const paid = await markCommission(db, finn, { recordId: deal.id, received: true, ymd: '2026-02-09' }, ctx());
      assert.deepEqual([paid.paymentStatus, paid.paidCents], ['paid', 4_500_000]);
      await assert.rejects(setCommission(db, owner, { recordId: deal.id, priceCents: 1000, rateBps: 100 }, ctx()), refused('commission_received'));
      assert.equal((await markCommission(db, finn, { recordId: deal.id, received: false }, ctx())).paymentStatus, 'unpaid');
      await assert.rejects(commissionRegister(db, ben, ''), refused('no_access:crm.payments'));
    });
    it('a dinar has a thousand parts', async () => {
      await db.doc(AGENCY_PATH).set({ currency: 'KWD' }, { merge: true });
      const { recordId } = await openDeal(db, owner, { newCustomer: { name: '=SUM(A1)', email: 'K@Example.com' }, serviceType: 'sale', idempotencyKey: 'kw' }, ctx());
      await setCommission(db, owner, { recordId, priceCents: toMinorUnits(185_250.125, 'KWD'), rateBps: 125 }, ctx());
      const row = (await commissionRegister(db, owner, 'Olga')).find((r) => r.currency === 'KWD')!;
      assert.deepEqual([row.priceCents, row.commissionCents, row.brokerCents + row.agencyCents], [185_250_125, 2_315_627, 2_315_627]);
      const csv = commissionCsv(await commissionRegister(db, owner, 'Olga'), COMMISSION_COLUMNS);
      assert.match(csv, /"KWD",185250\.125,1\.25,2315\.627,/);
      assert.match(csv, /"'=SUM\(A1\)"/, 'a name is no formula');
      assert.deepEqual(totalsOf(await commissionRegister(db, owner, '')).map((t) => [t.currency, t.commissionCents]), [['AED', 4_500_000], ['KWD', 2_315_627]]);
    });
  });
}
it('the two shares always add up', () => {
  for (const [p, r, s] of [[1, 1, 5000], [99_999, 333, 3333], [225_000_001, 200, 5000], [7, 10_000, 1]] as const) { const x = commissionSums(p, r, s); assert.equal(x.brokerCents + x.agencyCents, x.commissionCents); assert.ok(x.agencyCents >= 0); }
});
