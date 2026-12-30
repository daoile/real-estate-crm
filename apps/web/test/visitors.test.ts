// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a visitor gets, and what never leaves the server for one. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { liveListings, siteAgency } from '../server/site';
import { SITE, world, type World } from './world';

describe('visitors', () => {
  let w: World;
  before(async () => { w = await world(); await w.register(); });
  after(() => w.close());
  const photo = (ref: string, id: string, cookie = '') => w.api.listingPhoto(new Request(`${SITE}/photo/${ref}/${id}`, { headers: { cookie } }), ref, id);

  it('ten sample listings, said to be samples; nothing private among them', async () => {
    const all = await liveListings(w.crm.db);
    assert.equal(all.length, 10);
    assert.ok(all.every((h) => h.sample && h.photos.length === 1));
    const text = JSON.stringify([all, await siteAgency(w.crm.db)]);
    for (const secret of ['Sample owner', 'Sample building', 'lowest', 'brokerShare', 'storagePath']) assert.ok(!text.includes(secret), secret);
    const inside = (await w.owner.get('catalogueItem', { ref: 'MR-101' })).body.item.values;
    assert.deepEqual([inside.owner, inside.unit], ['Sample owner 1', 'Sample building, unit 101'], 'the team has them');
  });
  it('a photo goes with its listing: taken off the website, a visitor cannot open it, the team can', async () => {
    const [h] = await liveListings(w.crm.db);
    const [, , ref, id] = h!.photos[0]!.split('/');
    assert.equal((await photo(ref!, id!)).status, 200);
    await w.owner.do('catalogueSetStatus', { ref, status: 'draft' });
    assert.equal((await photo(ref!, id!)).status, 401);
    assert.equal((await photo(ref!, id!, w.owner.cookie)).status, 200);
    assert.equal((await photo('..', '..')).status, 401);
  });
  it('an enquiry needs a name and a way back, and a client file its signed link', async () => {
    const ask = { name: 'Ava', email: 'ava@example.com', message: 'Is it free?', item: 'MR-102', elapsedMs: 8000 };
    assert.equal((await w.visitor.send('enquiry', { ...ask, email: undefined })).reason, 'enquiry_contact');
    assert.deepEqual((await w.visitor.send('enquiry', ask)).body, { ok: true });
    const [e] = (await w.owner.get('enquiries')).body.enquiries;
    assert.deepEqual([e.name, e.items.length], ['Ava', 1]);
    const { customerId, recordId } = (await w.owner.do('openRecord', { enquiryId: e.id, newCustomer: { name: 'Ava', email: 'ava@example.com' }, serviceType: 'sale', idempotencyKey: 'a' })).body;
    const at = (cookie: string) => new Request(`${SITE}/api/office/upload?customerId=${customerId}&recordId=${recordId}&docType=passport&fileName=${encodeURIComponent('جواز.pdf')}`, { method: 'POST', body: '%PDF-1.4 test', headers: { origin: SITE, cookie, 'content-type': 'application/pdf' } });
    assert.equal((await w.api.upload(at(''))).status, 401);
    const doc = await (await w.api.upload(at(w.owner.cookie))).json() as { id: string };
    const link = (await w.owner.get('documentLink', { documentId: doc.id })).body.url as string;
    const open = (token: string) => w.api.file(new Request(`${SITE}/files/x`), token);
    const token = link.split('/files/')[1]!;
    const ok = await open(token);
    assert.deepEqual([ok.status, await ok.text(), ok.headers.get('x-content-type-options')], [200, '%PDF-1.4 test', 'nosniff']);
    const forged = Buffer.from(JSON.stringify({ path: 'secret', name: 'x', type: 'application/pdf', until: Date.now() + 1e6 })).toString('base64url');
    assert.equal((await open(`${forged}.${token.split('.')[1]}`)).status, 404);
  });
  it('the currency changes while nothing is priced in it; the samples go in one step', async () => {
    const agency = { name: 'Harbour Homes', colour: '#0a5c8f', currency: 'BHD', timeZone: 'Asia/Bahrain', callingCode: '973', brokerShareBps: 4000, about: { en: 'Us', ar: '' } };
    assert.equal((await w.owner.do('saveAgency', agency)).reason, 'currency_in_use');
    assert.deepEqual((await w.owner.do('removeSamples')).body, { removed: 10 });
    assert.equal((await liveListings(w.crm.db)).length, 0);
    assert.equal((await w.owner.do('saveAgency', agency)).reason, 'currency_in_use', 'a deal is open');
    assert.equal((await w.owner.do('saveAgency', { ...agency, currency: 'AED' })).status, 200);
    const now = await siteAgency(w.crm.db);
    assert.deepEqual([now.name, now.sample, now.about], ['Harbour Homes', undefined, { en: 'Us' }]);
    assert.equal((await w.owner.do('saveAgency', { ...agency, currency: 'AED', timeZone: 'Mars/Base' })).reason, 'time_zone');
  });
  it('a logo is a picture', async () => {
    const send = (body: BodyInit) => w.api.logo(new Request(`${SITE}/api/office/logo`, { method: 'POST', body, headers: { origin: SITE, cookie: w.owner.cookie } }));
    assert.equal((await send('<svg onload="x"/>')).status, 400);
    assert.equal((await w.api.logoFile()).status, 404);
    assert.equal((await send(Buffer.from('\x89PNG\r\n\x1a\n0000', 'latin1'))).status, 200);
    assert.equal((await w.api.logoFile()).headers.get('content-type'), 'image/png');
  });
});
