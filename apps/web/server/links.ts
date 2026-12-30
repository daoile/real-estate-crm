// SPDX-License-Identifier: AGPL-3.0-or-later
/** A link to one client file that opens it until a time: what it opens and until when are in it, signed with the server's secret. */
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface FileLink { path: string; name: string; type: string; until: number }
const sign = (body: string, secret: string) => createHmac('sha256', `file-links:${secret}`).update(body).digest('base64url');
export function fileLink(f: FileLink, secret: string): string {
  const body = Buffer.from(JSON.stringify(f)).toString('base64url');
  return `/files/${body}.${sign(body, secret)}`;
}
/** Null: not one of ours, changed, or over. */
export function readFileLink(token: string, secret: string, nowMs: number): FileLink | null {
  const [body, mark, ...more] = token.split('.');
  if (!body || !mark || more.length) return null;
  const [a, b] = [Buffer.from(mark), Buffer.from(sign(body, secret))];
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const f = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as FileLink;
  return f.until > nowMs ? f : null;
}
