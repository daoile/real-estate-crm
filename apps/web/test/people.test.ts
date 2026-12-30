// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who may do what, asked at the web addresses: the owner's sign-up, invitations, roles, a suspension, a forgotten password. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { SITE, world, type Person, type World } from './world';

describe('people', () => {
  let w: World; let broker: Person; let finance: Person;
  before(async () => { w = await world(); });
  after(() => w.close());

  it('nobody is let in before there is an owner; the first to register is it, of two at the same moment one', async () => {
    assert.deepEqual([(await w.visitor.get('workbench')).status, (await w.visitor.do('removeSamples')).status], [401, 401]);
    assert.equal((await w.owner.send('setup', { name: 'O', email: 'o@example.com', password: 'short' })).status, 400);
    const rival = w.person();
    const both = await Promise.all([w.register(), rival.send('setup', { name: 'Rival', email: 'rival@example.com', password: 'rival-password-1' })]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    // Whoever won is the owner from here on.
    if (both[0]!.status !== 200) Object.assign(w.owner, { cookie: rival.cookie });
    assert.equal((await w.owner.get('me')).body.role, 'owner');
    assert.equal((await w.visitor.send('setup', { name: 'Late', email: 'late@example.com', password: 'late-password-1' })).reason, 'owner_exists');
  });
  it('the sign-in library makes no login by itself, and answers nothing we did not open', async () => {
    const body = { name: 'X', email: 'x@example.com', password: 'x-password-123' };
    for (const at of ['/api/auth/sign-up/email', '/api/auth/update-user', '/api/auth/delete-user', '/api/auth/list-sessions', '/api/auth/request-password-reset']) assert.equal((await w.owner.send('auth', body, { at })).status, 404, at);
    assert.equal((await w.visitor.send('auth', { email: 'x@example.com', password: 'x-password-123' }, { at: '/api/auth/sign-in/email' })).status, 401);
  });
  it('a page of another site can send nothing', async () => {
    for (const headers of [{ origin: 'https://evil.example' }, { 'sec-fetch-site': 'cross-site' }, { origin: 'null' }] as Record<string, string>[]) assert.equal((await w.owner.send('command', { command: 'removeSamples' }, headers)).reason, 'other_site');
    const bare = new Request(`${SITE}/api/command`, { method: 'POST', body: '{"command":"removeSamples"}', headers: { cookie: w.owner.cookie } });
    assert.equal((await w.api.command(bare)).status, 403, 'nor one that does not say where it is from');
  });
  it('a colleague comes by invitation, with its e-mail and its role, once', async () => {
    const inv = await w.owner.do('teamInvite', { email: 'Ben@Example.com', role: 'case_officer' });
    assert.match(inv.body.url, new RegExp(`^${SITE}/join#invitation=`));
    const token = inv.body.url.split('=')[1];
    assert.deepEqual((await w.visitor.send('lookAtInvite', { token })).body.email, 'ben@example.com');
    broker = w.person();
    assert.equal((await broker.send('join', { token, name: 'Ben', password: 'ben-password-1' })).status, 200);
    const me = (await broker.get('me')).body;
    assert.deepEqual([me.role, me.email], ['case_officer', 'ben@example.com']);
    assert.equal((await w.person().send('join', { token, name: 'Again', password: 'again-password-1' })).reason, 'invitation_used');
    assert.equal((await w.person().send('join', { token: 'made-up-token-000', name: 'M', password: 'made-up-pass-1' })).reason, 'invitation_unknown');
    finance = await w.colleague('finance', 'Finn');
  });
  it('a broker works on listings and deals and touches neither the team, the money nor the settings', async () => {
    const listing = (await broker.get('catalogueItem', { ref: 'MR-101' })).body.item;
    const saved = await broker.do('catalogueSave', { ref: 'MR-101', revision: listing.revision, catalogueId: 'homes', title: listing.title, priceCents: 1_000_00, values: listing.values });
    assert.equal(saved.status, 200);
    const me = (await broker.get('me')).body.loginUid;
    for (const [command, more] of [
      ['teamInvite', { email: 'z@example.com', role: 'manager' }], ['teamSetRole', { loginUid: 'x', role: 'manager' }], ['teamSuspend', { loginUid: 'x' }], ['teamLetBackIn', { loginUid: me }], ['teamPasswordLink', { loginUid: me }], ['teamRemove', { loginUid: 'x' }],
      ['removeSamples', {}], ['removeLogo', {}], ['markCommission', { recordId: 'r', received: true }],
      ['saveAgency', { name: 'Mine', colour: '#000000', currency: 'AED', timeZone: 'Asia/Dubai', callingCode: '971', brokerShareBps: 10_000 }],
    ] as const) assert.equal((await broker.do(command, more)).status, 403, command);
    for (const view of ['commissions', 'agency']) assert.equal((await broker.get(view)).status, 403, view);
    assert.ok(!JSON.stringify((await broker.get('team')).body ?? '').includes('invitation='), 'no invitation to take');
  });
  it('finance handles the money and changes no listing', async () => {
    assert.equal((await finance.get('commissions')).status, 200);
    const csv = await w.api.commissionsCsv(new Request(`${SITE}/api/office/commissions.csv`, { headers: { cookie: finance.cookie } }));
    assert.match(csv.headers.get('content-disposition')!, /commissions-\d{4}-\d\d-\d\d\.csv/);
    assert.equal((await w.api.commissionsCsv(new Request(`${SITE}/api/office/commissions.csv`, { headers: { cookie: broker.cookie } }))).status, 403);
    assert.equal((await finance.do('catalogueSetStatus', { ref: 'MR-101', status: 'draft' })).status, 403);
    const listing = (await finance.get('catalogueItem', { ref: 'MR-102' })).body.item;
    assert.equal((await finance.do('catalogueSave', { ref: 'MR-102', revision: listing.revision, catalogueId: 'homes', title: listing.title, priceCents: 1, values: listing.values })).status, 403);
    const up = new Request(`${SITE}/api/office/photo?ref=MR-101`, { method: 'POST', body: new Uint8Array([0xff, 0xd8, 0xff, 0]), headers: { origin: SITE, cookie: finance.cookie, 'content-type': 'image/jpeg' } });
    assert.equal((await w.api.photo(up)).status, 403);
  });
  it('a suspended person is out at once, on the page they have open too, and back with the same role', async () => {
    const uid = (await broker.get('me')).body.loginUid;
    assert.equal((await w.owner.do('teamSuspend', { loginUid: uid })).status, 200);
    assert.equal((await broker.get('workbench')).status, 401);
    const back = await broker.send('auth', { email: 'ben@example.com', password: 'ben-password-1' }, { at: '/api/auth/sign-in/email' });
    assert.equal(back.status, 200, 'the password is right');
    assert.equal((await broker.get('workbench')).reason, 'person_suspended', 'and it opens nothing');
    const row = (await w.owner.get('team')).body.members.find((m: { uid: string }) => m.uid === uid);
    assert.deepEqual([row.suspended, row.role], [true, 'case_officer']);
    assert.equal((await w.owner.do('teamSetRole', { loginUid: uid, role: 'manager' })).reason, 'person_suspended');
    assert.ok(!(await w.owner.get('newApplication')).body.staff.some((s: { uid: string }) => s.uid === uid), 'nothing new is given to them');
    await w.owner.do('teamLetBackIn', { loginUid: uid });
    assert.equal((await broker.get('me')).body.role, 'case_officer');
  });
  it('a password forgotten: the owner hands over a link that works once', async () => {
    const uid = (await broker.get('me')).body.loginUid;
    const { url } = (await w.owner.do('teamPasswordLink', { loginUid: uid })).body;
    const token = url.split('#token=')[1];
    assert.equal((await w.visitor.send('newPassword', { token, password: 'a-new-password' })).status, 200);
    assert.equal((await w.visitor.send('newPassword', { token, password: 'another-password' })).reason, 'password_link_over');
    assert.equal((await broker.get('me')).status, 401, 'signed out everywhere');
    assert.equal((await broker.send('auth', { email: 'ben@example.com', password: 'ben-password-1' }, { at: '/api/auth/sign-in/email' })).status, 401);
    assert.equal((await broker.send('auth', { email: 'ben@example.com', password: 'a-new-password' }, { at: '/api/auth/sign-in/email' })).status, 200);
  });
  it('somebody taken off the team has no login left; the owner takes nobody’s place and stays', async () => {
    const [me, uid] = [(await w.owner.get('me')).body.loginUid, (await broker.get('me')).body.loginUid];
    assert.equal((await w.owner.do('teamRemove', { loginUid: me })).reason, 'own_role');
    assert.equal((await w.owner.do('teamRemove', { loginUid: uid })).status, 200);
    assert.equal((await broker.get('me')).status, 401);
    assert.equal((await broker.send('auth', { email: 'ben@example.com', password: 'a-new-password' }, { at: '/api/auth/sign-in/email' })).status, 401);
    assert.equal((await w.colleague('viewer', 'Ben')).cookie.length > 0, true, 'and may be invited again');
  });
  it('guessing a password stops after twenty tries', async () => {
    const guess = () => w.visitor.send('auth', { email: 'Finn@example.com', password: 'a-wrong-password' }, { at: '/api/auth/sign-in/email' });
    for (let i = 0; i < 20; i += 1) assert.equal((await guess()).status, 401);
    assert.equal((await guess()).reason, 'too_many');
  });
  it('opened at another address of the same server it works as well; set to one address, it says which setting that is', async () => {
    const at = (url: string, headers: object = {}) => new Request(`${url}/api/auth/sign-in/email`, { method: 'POST', headers: { origin: 'http://127.0.0.1:3210', host: '127.0.0.1:3210', 'content-type': 'application/json', ...headers }, body: JSON.stringify({ email: 'owner@example.com', password: 'owner-password-1' }) });
    const free = await world({ samples: false });
    const set = await world({ samples: false, siteUrl: 'https://homes.example.com' });
    try {
      await free.register();
      // The web server names itself localhost, whatever was typed.
      assert.equal((await free.api.auth(at('http://localhost:3210'))).status, 200);
      assert.equal((await free.api.auth(at('http://localhost:3210', { origin: 'https://elsewhere.example' }))).status, 403);
      const no = await set.api.auth(at('http://localhost:3210'));
      assert.deepEqual([no.status, ((await no.json()) as { error: { reason: string } }).error.reason], [403, 'other_address']);
    } finally { await free.close(); await set.close(); }
  });
});
