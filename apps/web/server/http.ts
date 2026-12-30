// SPDX-License-Identifier: AGPL-3.0-or-later
/** Between a web request and the CRM: where it came from, who sent it, how a refusal is told. */
import { z } from 'zod';
import { CrmError, crmError, type CrmErrorCode } from '@snapledger/crm-core/server';
import type { Crm } from './runtime';
import { seatOf, type Seat } from './seat';

const STATUS: Record<CrmErrorCode, number> = { invalid_argument: 400, unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, failed_precondition: 409, rate_limited: 429, unsupported_sdk: 400, internal: 500 };
export function refusal(e: unknown): Response {
  if (e instanceof CrmError) return Response.json({ error: { code: e.code, reason: e.reason } }, { status: STATUS[e.code] });
  if (e instanceof z.ZodError) return Response.json({ error: { code: 'invalid_argument', reason: 'bad_request' } }, { status: 400 });
  // What went wrong inside is for the server's log, not for the caller.
  console.error('[crm]', e);
  return Response.json({ error: { code: 'internal', reason: 'internal' } }, { status: 500 });
}
/** A handler whose refusals are answers. */
export const answering = <A extends unknown[]>(fn: (...a: A) => Promise<Response>) => async (...a: A): Promise<Response> => { try { return await fn(...a); } catch (e) { return refusal(e); } };

/** The address people reach this CRM at: as set, else as the browser says it. */
export function siteUrlOf(r: Request, crm: Pick<Crm, 'settings'>): string {
  if (crm.settings.siteUrl) return crm.settings.siteUrl;
  const host = r.headers.get('host') ?? new URL(r.url).host;
  const proto = crm.settings.trustedProxies ? r.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() : undefined;
  return `${proto === 'https' ? 'https' : new URL(r.url).protocol.replace(':', '')}://${host}`;
}
/** Something that changes data comes from this site's own pages: another site's page is refused, signed in or not. */
export function assertOwnPage(r: Request, crm: Pick<Crm, 'settings'>): void {
  const origin = r.headers.get('origin');
  const site = r.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') throw crmError('forbidden', 'other_site');
  const host = (u: string) => { try { return new URL(u).host; } catch { return ''; } };
  if (!origin ? !site : host(origin) !== host(siteUrlOf(r, crm))) {
    // Its own page, opened at another address than the one in the settings: the person is told which setting it is.
    const own = !!crm.settings.siteUrl && !!origin && host(origin) === (r.headers.get('host') ?? '');
    throw crmError('forbidden', own ? 'other_address' : 'other_site');
  }
}
export async function bodyOf<T>(r: Request, shape: z.ZodType<T>, maxBytes = 256 * 1024): Promise<T> {
  return shape.parse(JSON.parse(new TextDecoder().decode(await bytesOf(r, maxBytes))) as unknown);
}
/** The body, never more of it than allowed, whatever its header says. */
export async function bytesOf(r: Request, maxBytes: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = r.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw crmError('invalid_argument', 'file_size'); }
    parts.push(value);
  }
  return Buffer.concat(parts);
}
export const seatFor = async (r: Request, crm: Pick<Crm, 'db' | 'logins'>): Promise<Seat> => seatOf(crm.db, await crm.logins.who(r.headers));

// ── How often ───────────────────────────────────────────────────────────────────────────────────────────────────────

const times = new Map<string, number[]>();
/** So many a while, whoever asks; kept in this server's memory. */
export function assertNotMoreThan(max: number, windowMs: number, key: string, nowMs = Date.now()): void {
  const recent = (times.get(key) ?? []).filter((t) => t > nowMs - windowMs);
  if (recent.length >= max) throw crmError('rate_limited', 'too_many');
  recent.push(nowMs);
  times.set(key, recent);
  if (times.size > 5000) for (const [k, t] of times) if (!t.some((x) => x > nowMs - windowMs)) times.delete(k);
}
/** So many a while from one address. Without a proxy of yours nobody's word is taken for the address: everybody counts together, with more room. */
export function assertNotTooOften(what: string, r: Request, crm: Pick<Crm, 'settings'>, max: number, windowMs: number): void {
  const n = crm.settings.trustedProxies;
  const passed = (r.headers.get('x-forwarded-for') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  assertNotMoreThan(n ? max : max * 10, windowMs, `${what} ${n ? passed[passed.length - n] ?? 'unknown' : 'all'}`);
}
