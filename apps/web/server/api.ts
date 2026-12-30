// SPDX-License-Identifier: AGPL-3.0-or-later
/** Every address the CRM answers under /api, /photo, /files and /brand, as plain request → response, so tests ask the same. */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CATALOGUE_PHOTO_MAX_BYTES, CRM_PERMISSIONS } from '@snapledger/crm-core';
import { assertCrmPermission, cataloguePhotoAddCore, cataloguePhotoStartCore, crmError, dayIn, readItem, registerClientDocumentCore, type StaffActor } from '@snapledger/crm-core/server';
import { COMMISSION_COLUMNS, commissionCsv, type Agency, type CommissionRow } from '@daoile/property';
import { AGENCY_PATH, FIRM, followUpOf, LOGO_PATH, readAgency } from './agency';
import { commandRequest, officeCommand } from './commands';
import { startUpload, submitEnquiry } from './crm';
import { commissionRegister } from './deals';
import { answering, assertNotMoreThan, assertNotTooOften, assertOwnPage, bodyOf, bytesOf, seatFor, siteUrlOf } from './http';
import { readFileLink } from './links';
import { choosePassword, joinTeam, lookAtInvite, registerOwner } from './people';
import type { Crm } from './runtime';
import { readOwner } from './seat';
import { homes, openHome } from './site';
import { assertNotMoving, isThere, readLink, setLink } from './snapledger/link';
import { movesHere, moveStep, planMove, sendPhoto, staying, stayingCsv, stopMove, switchOver } from './snapledger/move';
import { commandThere, ownerThere, uploadThere, viewThere } from './snapledger/office';
import { endSession, noCookie, sessionOf, startSession, type Caller } from './snapledger/session';
import { enquiryThere, forgetListings, photoThere } from './snapledger/site';
import { officeView, viewRequest } from './views';

const HOUR = 3_600_000;
const noStore = { 'cache-control': 'private, no-store' };
const json = (v: unknown) => Response.json(v ?? null, { headers: noStore });
const person = { name: z.string().trim().min(1).max(120), password: z.string().min(10).max(128) };
const email = z.string().trim().toLowerCase().max(200).pipe(z.email());
const withCookies = (from: Headers) => { const h = new Headers(noStore); for (const c of from.getSetCookie()) h.append('set-cookie', c); return Response.json({ ok: true }, { headers: h }); };

/** The library answers these four and nothing else: a login is made by setup or by an invitation only. */
const AUTH = new Set(['/api/auth/sign-in/email', '/api/auth/sign-out', '/api/auth/get-session', '/api/auth/change-password']);

const linkRequest = z.discriminatedUnion('do', [
  z.object({ do: z.literal('state') }), z.object({ do: z.literal('plan') }), z.object({ do: z.literal('switch') }), z.object({ do: z.literal('stop') }), z.object({ do: z.literal('back') }), z.object({ do: z.literal('open') }), z.object({ do: z.literal('signOut') }),
  z.object({ do: z.literal('signIn'), email: z.string().max(200), password: z.string().max(200).optional(), pending: z.string().max(8000).optional(), code: z.string().max(12).optional() }),
  z.object({ do: z.literal('step'), at: z.number().int().min(0).max(1_000_000) }),
]);
/** This server's own things (its name, its look) once SnapLedger has said the person is the owner. */
const OWNER: StaffActor = { side: 'staff', cspUid: FIRM, actorUid: FIRM, loginUid: FIRM, seat: 'owner', permissions: CRM_PERMISSIONS };

export function apiOf(crm: Crm) {
  const { db, files, logins, secret } = crm;
  const post = (fn: (r: Request) => Promise<Response>) => answering(async (r: Request) => { assertOwnPage(r, crm); return fn(r); });
  /** Whoever is signed in to SnapLedger; asked for once the office works there. */
  const callerFor = async (r: Request): Promise<Caller> => { const x = await sessionOf(crm, r.headers); if (!x) throw crmError('unauthenticated', 'signed_out'); return x; };
  const secure = (r: Request) => siteUrlOf(r, crm).startsWith('https:');
  return {
    auth: answering(async (r: Request) => {
      if (!AUTH.has(new URL(r.url).pathname)) throw crmError('not_found', 'no_such_page');
      if (r.method === 'GET') return logins.handler(r);
      assertOwnPage(r, crm);
      if (!r.url.includes('/sign-in/')) return logins.handler(r);
      const body = await bodyOf(r, z.object({ email: z.string().max(200), password: z.string().max(200) }));
      const who = body.email.trim().toLowerCase();
      assertNotTooOften('sign-in', r, crm, 10, 60_000);
      assertNotMoreThan(20, 10 * 60_000, `sign-in as ${who}`);
      return logins.handler(new Request(r.url, { method: 'POST', headers: r.headers, body: JSON.stringify({ ...body, email: who }) }));
    }),
    setup: post(async (r) => {
      assertNotTooOften('setup', r, crm, 10, HOUR);
      return withCookies(await registerOwner(db, logins, await bodyOf(r, z.object({ ...person, email })), r.headers));
    }),
    lookAtInvite: post(async (r) => {
      assertNotTooOften('join', r, crm, 60, HOUR);
      return json(await lookAtInvite(db, (await bodyOf(r, z.object({ token: z.string().min(10).max(200) }))).token));
    }),
    join: post(async (r) => {
      assertNotTooOften('join', r, crm, 60, HOUR);
      return withCookies(await joinTeam(db, logins, await bodyOf(r, z.object({ ...person, token: z.string().min(10).max(200) })), r.headers));
    }),
    newPassword: post(async (r) => {
      assertNotTooOften('password', r, crm, 20, HOUR);
      await choosePassword(db, logins, crm.settings.dataDir, await bodyOf(r, z.object({ token: z.string().min(10).max(200), password: person.password })));
      return json({ ok: true });
    }),
    enquiry: post(async (r) => {
      assertNotTooOften('enquiry', r, crm, 10, HOUR);
      const text = (n: number) => z.string().trim().max(n).optional();
      const input = await bodyOf(r, z.object({
        name: z.string().max(200), email: text(200), phone: text(60), message: z.string().max(4000), item: text(60), page: text(300), locale: text(5), website: text(200), elapsedMs: z.number(),
      }));
      const { item, email: mail, phone, ...rest } = input;
      if (await isThere(crm)) return json(await enquiryThere(crm, input));
      const agency = await readAgency(db);
      return json(await submitEnquiry(db, { profileUid: FIRM, name: agency.name }, { ...rest, ...(mail ? { email: mail } : {}), ...(phone ? { phone } : {}), interests: [], ...(item ? { items: [item] } : {}) }, { nowMs: Date.now(), followUp: followUpOf }));
    }),

    view: post(async (r) => {
      if (await isThere(crm)) { const caller = await callerFor(r); return json(await viewThere(crm, caller, await bodyOf(r, viewRequest))); }
      return json(await officeView(crm, await seatFor(r, crm), await bodyOf(r, viewRequest), siteUrlOf(r, crm)));
    }),
    command: post(async (r) => {
      if (await isThere(crm)) {
        const caller = await callerFor(r);
        const c = await bodyOf(r, commandRequest);
        return json(await commandThere(crm, caller, c, () => officeCommand(crm, OWNER, c, siteUrlOf(r, crm))));
      }
      const seat = await seatFor(r, crm);
      const c = await bodyOf(r, commandRequest);
      await assertNotMoving(db);
      return json(await officeCommand(crm, seat.actor, c, siteUrlOf(r, crm)));
    }),
    photo: post(async (r) => {
      const ref = new URL(r.url).searchParams.get('ref') ?? '';
      if (await isThere(crm)) {
        const caller = await callerFor(r);
        const item = await sendPhoto(crm, caller, ref, await bytesOf(r, CATALOGUE_PHOTO_MAX_BYTES), r.headers.get('content-type') ?? '');
        forgetListings(crm);
        return json(item);
      }
      const { actor } = await seatFor(r, crm);
      await assertNotMoving(db);
      const at = await cataloguePhotoStartCore(db, files, actor, { ref });
      await files.put(at.uploadPath, await bytesOf(r, CATALOGUE_PHOTO_MAX_BYTES), r.headers.get('content-type') ?? 'application/octet-stream');
      return json(await cataloguePhotoAddCore(db, files, actor, { ref, photoId: at.photoId }));
    }),
    upload: post(async (r) => {
      const there = (await isThere(crm)) ? await callerFor(r) : null;
      const q = Object.fromEntries(new URL(r.url).searchParams);
      const input = z.object({ customerId: z.string().max(200), recordId: z.string().max(200).optional(), docType: z.string().max(60), fileName: z.string().max(200) }).parse(q);
      if (there) return json(await uploadThere(crm, there, input, await bytesOf(r, 25 * 1024 * 1024), r.headers.get('content-type') ?? ''));
      const { actor } = await seatFor(r, crm);
      assertCrmPermission(actor, 'crm.edit');
      await assertNotMoving(db);
      const bytes = await bytesOf(r, 25 * 1024 * 1024);
      const at = await startUpload(db, files, actor, { ...input, contentType: r.headers.get('content-type') ?? '', sizeBytes: bytes.length });
      await files.put(at.uploadPath, bytes, r.headers.get('content-type') ?? '');
      return json(await registerClientDocumentCore(db, files, actor, { fileId: at.fileId, sha256: createHash('sha256').update(bytes).digest('hex') }));
    }),
    logo: post(async (r) => {
      if (await isThere(crm)) await ownerThere(await callerFor(r)); else assertCrmPermission((await seatFor(r, crm)).actor, 'crm.settings');
      const bytes = await bytesOf(r, 1024 * 1024);
      const contentType = pictureTypeOf(bytes);
      if (!contentType) throw crmError('invalid_argument', 'logo_type');
      await files.put(LOGO_PATH, bytes, contentType);
      await db.doc(AGENCY_PATH).set({ logo: { contentType, version: Date.now() } } satisfies Partial<Agency>, { merge: true });
      return json({ ok: true });
    }),
    commissionsCsv: answering(async (r: Request) => {
      const { timeZone } = await readAgency(db);
      const rows = (await isThere(crm))
        ? ((await viewThere(crm, await callerFor(r), { view: 'commissions' })) as { rows: CommissionRow[] }).rows
        : await commissionRegister(db, (await seatFor(r, crm)).actor, (await readOwner(db))?.name ?? '');
      return new Response(commissionCsv(rows, HEADS), { headers: { ...noStore, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="commissions-${dayIn({ timeZone }, new Date())}.csv"` } });
    }),

    // ── SnapLedger, when the agency asked for it ──────────────────────────────────────────────────────────────────────
    snapledger: post(async (r) => {
      const c = await bodyOf(r, linkRequest);
      const link = await readLink(db);
      const there = !!crm.snapledger && link?.state === 'there';
      // Before the switch this is the owner's business alone; afterwards everybody signs in here.
      const seat = there ? null : await seatFor(r, crm);
      if (seat && seat.actor.seat !== 'owner') throw crmError('forbidden', 'owner_only');
      if (c.do === 'state') {
        const caller = crm.snapledger ? await sessionOf(crm, r.headers) : null;
        const left = there ? await staying(crm) : null;
        return json({ open: !!crm.snapledger, there, ...(caller ? { signedInAs: caller.email } : {}), ...(there ? { movedAtIso: link!.movedAtIso, counts: link!.counts, left: left!.enquiries.length + left!.viewings.length } : {}) });
      }
      if (c.do === 'stop') { await stopMove(crm); return json({ ok: true }); }
      if (!crm.snapledger) throw crmError('failed_precondition', 'not_connected', 'The connection is opened by hand');
      if (c.do === 'signIn') {
        assertNotTooOften('sign-in', r, crm, 10, 60_000);
        const who = c.email.trim().toLowerCase();
        assertNotMoreThan(20, 10 * 60_000, `snapledger sign-in as ${who}`);
        const answer = c.pending && c.code ? await crm.snapledger.finishSignIn(who, c.pending, c.code) : await crm.snapledger.signIn(who, c.password ?? '');
        if ('pending' in answer) return json({ pending: answer.pending });
        const s = await startSession(crm, answer, secure(r));
        try { const place = await s.caller.place(); if (seat) movesHere(seat.actor, place); } catch (e) { await endSession(crm, s.caller.id); throw e; }
        return Response.json({ ok: true }, { headers: { ...noStore, 'set-cookie': s.cookie } });
      }
      if (c.do === 'signOut') { const s = await sessionOf(crm, r.headers); if (s) await endSession(crm, s.id); return Response.json({ ok: true }, { headers: { ...noStore, 'set-cookie': noCookie(secure(r)) } }); }
      const caller = await callerFor(r);
      if (c.do === 'open') return json(await caller.post('/back-office', {}));
      const place = await caller.place();
      if (c.do === 'back') {
        if (place.relation !== 'owner') throw crmError('forbidden', 'owner_there');
        await setLink(db, { state: 'here' });
        return json({ ok: true });
      }
      if (!seat) throw crmError('failed_precondition', 'moved_already');
      movesHere(seat.actor, place);
      if (c.do === 'plan') return json(await planMove(crm, caller, place));
      if (c.do === 'step') return json(await moveStep(crm, caller, c.at));
      const out = await switchOver(crm, caller);
      if (out.switched) forgetListings(crm);
      return json(out);
    }),
    stayingCsv: answering(async (r: Request) => {
      if (await isThere(crm)) await ownerThere(await callerFor(r)); else assertCrmPermission((await seatFor(r, crm)).actor, 'crm.settings');
      return new Response(await stayingCsv(crm), { headers: { ...noStore, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="kept-on-this-server.csv"' } });
    }),

    // ── Files ─────────────────────────────────────────────────────────────────────────────────────────────────────────
    /** A listing's photo: anybody's while the listing is on the website, the team's at any time. */
    listingPhoto: answering(async (r: Request, ref: string, photoId: string) => {
      const picture = { 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=300' };
      if (await isThere(crm)) { const b = await photoThere(crm, ref, photoId); return new Response(new Uint8Array(b), { headers: { ...picture, 'content-type': pictureTypeOf(b) ?? 'application/octet-stream' } }); }
      const open = await openHome(crm, ref);
      if (!open) await seatFor(r, crm);
      const p = (await readItem(db, FIRM, ref))?.photos.find((x) => x.id === photoId);
      if (!p) throw crmError('not_found', 'no_such_page');
      return new Response(new Uint8Array(await files.download(p.storagePath)), { headers: { 'content-type': p.contentType, 'x-content-type-options': 'nosniff', 'cache-control': open ? 'public, max-age=300' : 'private, no-store' } });
    }),
    file: answering(async (_r: Request, token: string) => {
      const f = readFileLink(token, secret, Date.now());
      if (!f) throw crmError('not_found', 'link_over');
      const inline = /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type);
      return new Response(new Uint8Array(await files.download(f.path)), { headers: {
        ...noStore, 'content-type': inline ? f.type : 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox",
        'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      } });
    }),
    logoFile: answering(async () => {
      const { logo } = await readAgency(db);
      if (!logo) throw crmError('not_found', 'no_such_page');
      return new Response(new Uint8Array(await files.download(LOGO_PATH)), { headers: { 'content-type': logo.contentType, 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=300' } });
    }),
  };
}
export type Api = ReturnType<typeof apiOf>;

const HEADS = COMMISSION_COLUMNS.map((c, i) => (c === 'broker' && i > 5 ? 'broker_amount' : c === 'agency' ? 'agency_amount' : c));
function pictureTypeOf(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const s = Buffer.from(b.subarray(0, 12)).toString('latin1');
  return s.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png' : s.startsWith('\xff\xd8\xff') ? 'image/jpeg' : s.startsWith('RIFF') && s.slice(8) === 'WEBP' ? 'image/webp' : null;
}
