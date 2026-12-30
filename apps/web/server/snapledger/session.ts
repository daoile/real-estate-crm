// SPDX-License-Identifier: AGPL-3.0-or-later
/** Somebody signed in to SnapLedger from here. The browser holds a random name; what opens SnapLedger stays on this server, sealed. */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { CRM_PERMISSIONS, permissionsOfRole, type CrmPermission, type CrmStaffRole } from '@snapledger/crm-core';
import { crmError } from '@snapledger/crm-core/server';
import type { Crm } from '../runtime';
import type { SignedIn } from './client';

const COOKIE = 'snapledger-session';
const DAYS = 14;
const at = (id: string) => `agency/snapledger/sessions/${id}`;
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
interface SessionDoc { uid: string; email: string; refresh: string; untilMs: number }

const keyOf = (secret: string) => Buffer.from(hkdfSync('sha256', secret, '', 'snapledger session', 32));
function seal(secret: string, text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}
function open(secret: string, sealed: string): string {
  const b = Buffer.from(sealed, 'base64url');
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export interface There { relation: 'owner' | 'staff'; role: CrmStaffRole; permissions: readonly CrmPermission[]; firmName: string; name: string }
/** The person, as SnapLedger knows them. */
export interface Caller {
  id: string; uid: string; email: string;
  view<T>(body: object): Promise<T>;
  command<T>(body: object): Promise<T>;
  post<T>(path: string, body: object): Promise<T>;
  /** Their place on the team, asked now. */
  place(): Promise<There>;
}
interface Ticket { idToken: string; untilMs: number }
/** The hour's passes, in memory only. */
const tickets = new Map<string, Ticket>();

const cookie = (value: string, seconds: number, secure: boolean) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
export const noCookie = (secure: boolean) => cookie('', 0, secure);

export async function startSession(crm: Crm, who: SignedIn, secure: boolean, nowMs = Date.now()): Promise<{ cookie: string; caller: Caller }> {
  const token = randomBytes(32).toString('base64url');
  const id = hashOf(token);
  const doc: SessionDoc = { uid: who.uid, email: who.email, refresh: seal(crm.secret, who.refresh), untilMs: nowMs + DAYS * 86_400_000 };
  await crm.db.doc(at(id)).set(doc);
  tickets.set(id, { idToken: who.idToken, untilMs: who.untilMs });
  return { cookie: cookie(token, DAYS * 86_400, secure), caller: callerOf(crm, id, doc) };
}
const tokenIn = (headers: Headers) => /(?:^|;\s*)snapledger-session=([\w-]{20,})/.exec(headers.get('cookie') ?? '')?.[1];
export async function sessionOf(crm: Crm, headers: Headers, nowMs = Date.now()): Promise<Caller | null> {
  const token = tokenIn(headers);
  if (!token || !crm.snapledger) return null;
  const id = hashOf(token);
  const doc = (await crm.db.doc(at(id)).get<SessionDoc>()).data();
  if (!doc) return null;
  if (doc.untilMs < nowMs) { await endSession(crm, id); return null; }
  return callerOf(crm, id, doc);
}
export async function endSession(crm: Pick<Crm, 'db'>, id: string): Promise<void> { tickets.delete(id); await crm.db.doc(at(id)).delete(); }

function callerOf(crm: Crm, id: string, doc: SessionDoc): Caller {
  const far = crm.snapledger!;
  const pass = async (): Promise<string> => {
    const have = tickets.get(id);
    if (have && have.untilMs > Date.now() + 60_000) return have.idToken;
    let refresh: string;
    try { refresh = open(crm.secret, doc.refresh); } catch { await endSession(crm, id); throw crmError('unauthenticated', 'signed_out'); }
    const next = await far.refresh(refresh);
    if (next.refresh !== refresh) await crm.db.doc(at(id)).set({ refresh: seal(crm.secret, next.refresh) }, { merge: true });
    tickets.set(id, { idToken: next.idToken, untilMs: next.untilMs });
    return next.idToken;
  };
  const post = async <T>(path: string, body: object): Promise<T> => far.call<T>('POST', path, await pass(), body);
  return {
    id, uid: doc.uid, email: doc.email, post,
    view: (body) => post('/office/view', body), command: (body) => post('/office/command', body),
    async place() {
      const me = await far.call<{ relation: string; staffRole?: CrmStaffRole; firmName?: string; ownerName?: string }>('GET', '/me', await pass());
      if (me.relation !== 'owner' && me.relation !== 'staff') throw crmError('forbidden', 'not_on_team');
      const role: CrmStaffRole = me.relation === 'owner' ? 'owner' : me.staffRole ?? 'viewer';
      return { relation: me.relation, role, permissions: role === 'owner' ? CRM_PERMISSIONS : permissionsOfRole(role), firmName: me.firmName ?? '', name: me.relation === 'owner' ? me.ownerName || doc.email : doc.email };
    },
  };
}
