// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The way to SnapLedger, for an agency that asked for it. The code SnapLedger hands over says where it is and which company
 * this is; every call carries the signed-in person's own token, so SnapLedger decides what each of them may do. No password is
 * kept, and nothing is called at all while the code is not set.
 */
import { z } from 'zod';
import { CRM_ERROR_CODES, crmError, type CrmErrorCode } from '@snapledger/crm-core/server';

export interface Connection { /** The address of its interface. */ api: string; /** This company's name there. */ site: string; /** The public key its sign-in asks for. */ key: string }
const shape = z.object({
  api: z.url().refine((u) => /^https:\/\//.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(u)).transform((u) => u.replace(/\/+$/, '')),
  site: z.string().regex(/^[a-z0-9-]{1,80}$/), key: z.string().min(1).max(200),
});
export function connectionFrom(code: string): Connection {
  try { return shape.parse(JSON.parse(Buffer.from(code, 'base64url').toString('utf8'))); } catch { throw new Error('SNAPLEDGER_CONNECTION is not a code SnapLedger gave out: copy the whole of it, or take the line away'); }
}

export interface SignedIn { uid: string; email: string; idToken: string; refresh: string; untilMs: number }
/** The password was right and a code from their phone is asked for: `pending` comes back with it. */
export interface CodeAsked { pending: string }
export interface SnapLedger {
  signIn(email: string, password: string): Promise<SignedIn | CodeAsked>;
  finishSignIn(email: string, pending: string, code: string): Promise<SignedIn>;
  refresh(token: string): Promise<{ idToken: string; refresh: string; untilMs: number }>;
  /** `path` within this company's part of the interface. */
  call<T>(method: 'GET' | 'POST', path: string, token: string | null, body?: object): Promise<T>;
  put(url: string, headers: Record<string, string>, bytes: Uint8Array): Promise<void>;
  bytes(url: string): Promise<Uint8Array>;
}

type Fetch = typeof fetch;
const away = () => crmError('failed_precondition', 'snapledger_away', 'SnapLedger does not answer');
/** What it calls a place that is gone, in the words the office knows. */
const REASONS: Record<string, string> = { not_staff: 'not_on_team', seat_inactive: 'person_suspended', id_token_invalid: 'signed_out', sign_in_required: 'signed_out' };
const said = (idToken: string): { sub?: string; email?: string } => { try { return JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub?: string }; } catch { return {}; } };

export function snapLedger({ api, site, key }: Connection, ask: Fetch = fetch): SnapLedger {
  const send = async (url: string, init: RequestInit, ms = 60_000): Promise<Response> => {
    try { return await ask(url, { ...init, signal: AbortSignal.timeout(ms) }); } catch (e) { console.error('[snapledger] no answer:', (e as Error).message); throw away(); }
  };
  /** SnapLedger signs people in with Google's identity service. */
  const identity = async (at: string, body: object | URLSearchParams): Promise<Record<string, any>> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const form = body instanceof URLSearchParams;
    const res = await send(`https://${at}?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' }, body: form ? body : JSON.stringify(body) }, 20_000);
    const answer = (await res.json().catch(() => ({}))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (res.ok) return answer;
    const why = String(answer.error?.message ?? res.status);
    if (/TOO_MANY/.test(why)) throw crmError('rate_limited', 'too_many');
    if (/INVALID_LOGIN|INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_EMAIL|USER_DISABLED/.test(why)) throw crmError('unauthenticated', 'wrong');
    if (/INVALID_CODE|INVALID_MFA|SESSION_EXPIRED/.test(why)) throw crmError('unauthenticated', 'wrong_code');
    if (/TOKEN_EXPIRED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN/.test(why)) throw crmError('unauthenticated', 'signed_out');
    console.error('[snapledger] sign-in answered:', why);
    throw away();
  };
  const signedIn = (a: Record<string, any>, email: string): SignedIn => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const who = said(String(a.idToken));
    return { uid: String(a.localId ?? who.sub ?? ''), email: who.email ?? email, idToken: String(a.idToken), refresh: String(a.refreshToken), untilMs: Date.now() + (Number(a.expiresIn) || 3600) * 1000 };
  };
  return {
    async signIn(email, password) {
      const a = await identity('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', { email, password, returnSecureToken: true });
      if (a.idToken) return signedIn(a, email);
      const factor = (a.mfaInfo as Array<{ mfaEnrollmentId?: string; totpInfo?: object }> | undefined)?.find((f) => f.totpInfo);
      if (!a.mfaPendingCredential || !factor?.mfaEnrollmentId) throw crmError('failed_precondition', 'second_step_unknown', 'Only a code from an authenticator app can be given here');
      return { pending: Buffer.from(JSON.stringify([a.mfaPendingCredential, factor.mfaEnrollmentId])).toString('base64url') };
    },
    async finishSignIn(email, pending, code) {
      let two: unknown;
      try { two = JSON.parse(Buffer.from(pending, 'base64url').toString('utf8')); } catch { /* told below */ }
      if (!Array.isArray(two)) throw crmError('unauthenticated', 'wrong_code');
      return signedIn(await identity('identitytoolkit.googleapis.com/v2/accounts/mfaSignIn:finalize', { mfaPendingCredential: String(two[0]), mfaEnrollmentId: String(two[1]), totpVerificationInfo: { verificationCode: code } }), email);
    },
    async refresh(token) {
      const a = await identity('securetoken.googleapis.com/v1/token', new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token }));
      return { idToken: String(a.id_token), refresh: String(a.refresh_token ?? token), untilMs: Date.now() + (Number(a.expires_in) || 3600) * 1000 };
    },
    async call<T>(method: 'GET' | 'POST', path: string, token: string | null, body?: object): Promise<T> {
      const res = await send(`${api}/platform/v1/sites/${encodeURIComponent(site)}${path}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const answer = (await res.json().catch(() => null)) as { error?: { code?: string; reason?: string } } | null;
      if (res.ok) return answer as T;
      const { code, reason } = answer?.error ?? {};
      if (!code || res.status >= 500) { console.error('[snapledger]', method, path, res.status, code ?? ''); throw away(); }
      const known = (CRM_ERROR_CODES as readonly string[]).includes(code) ? (code as CrmErrorCode) : 'failed_precondition';
      throw crmError(known, known === 'rate_limited' ? 'too_many' : REASONS[reason ?? ''] ?? reason ?? code);
    },
    async put(url, headers, bytes) { if (!(await send(url, { method: 'PUT', headers, body: bytes as Uint8Array<ArrayBuffer> }, 120_000)).ok) throw crmError('failed_precondition', 'file_not_taken'); },
    async bytes(url) { const r = await send(url, {}); if (!r.ok) throw crmError('not_found', 'no_such_page'); return new Uint8Array(await r.arrayBuffer()); },
  };
}
