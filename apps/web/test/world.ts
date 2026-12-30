// SPDX-License-Identifier: AGPL-3.0-or-later
/** A CRM to test against: a real one in a folder of its own, asked through its web addresses the way a browser does. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CrmDatabase } from '@snapledger/crm-core/server';
import { apiOf } from '../server/api';
import { DOCUMENTS_TABLE, documentDatabase } from '../server/db/documents';
import { openBuiltIn } from '../server/db/sql';
import { openCrm, type Crm } from '../server/runtime';
import type { Connection } from '../server/snapledger/client';
import { memoryDatabase } from './memory';

const PHOTOS = fileURLToPath(new URL('../../../packages/property/sample-photos', import.meta.url));
export const SITE = 'http://localhost:3000';

/** The same tests on both databases. */
export const databases: Array<{ name: string; open: () => Promise<{ db: CrmDatabase; close: () => Promise<void> }> }> = [
  { name: 'in memory', open: async () => ({ db: memoryDatabase(), close: async () => undefined }) },
  { name: 'built-in PostgreSQL', open: async () => {
    const pool = await openBuiltIn();
    for (const q of DOCUMENTS_TABLE.split(';').map((x) => x.trim()).filter(Boolean)) await pool.query(q);
    return { db: documentDatabase(pool), close: () => pool.end() };
  } },
];

export interface Person { cookie: string; get(what: string, more?: object): Promise<Answer>; do(command: string, more?: object): Promise<Answer>; send(to: Door, body: unknown, headers?: Record<string, string>): Promise<Answer>; raw(to: Door, r: Request): Promise<Response> }
export interface Answer { status: number; body: any; reason?: string } // eslint-disable-line @typescript-eslint/no-explicit-any
type Door = 'setup' | 'join' | 'lookAtInvite' | 'newPassword' | 'enquiry' | 'view' | 'command' | 'auth' | 'commissionsCsv' | 'logo' | 'photo' | 'upload' | 'snapledger';

export async function world(o: { samples?: boolean; siteUrl?: string; snapledger?: Connection; ask?: typeof fetch } = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'real-estate-crm-'));
  const crm: Crm = await openCrm({ dataDir, sampleData: o.samples ?? true, trustedProxies: 0, secret: 'a-secret-for-tests-only-0123456789abcdef', ...(o.siteUrl ? { siteUrl: o.siteUrl } : {}), ...(o.snapledger ? { snapledger: o.snapledger } : {}) }, PHOTOS, o.ask);
  const api = apiOf(crm);
  const person = (cookie = ''): Person => {
    const me: Person = {
      cookie,
      raw: (to, r) => (api[to] as (r: Request) => Promise<Response>)(r),
      send: async (to, body, headers = {}) => {
        const at = to === 'auth' ? headers.at! : `/api/${to}`;
        const { at: _a, ...rest } = headers;
        const r = await me.raw(to, new Request(SITE + at, { method: 'POST', body: JSON.stringify(body), headers: { origin: SITE, 'content-type': 'application/json', ...(me.cookie ? { cookie: me.cookie } : {}), ...rest } }));
        const jar = new Map(me.cookie.split('; ').filter(Boolean).map((c) => [c.split('=')[0]!, c]));
        for (const c of r.headers.getSetCookie().map((x) => x.split(';')[0]!)) { if (c.endsWith('=')) jar.delete(c.slice(0, -1)); else jar.set(c.split('=')[0]!, c); }
        me.cookie = [...jar.values()].join('; ');
        const data = await r.json().catch(() => null) as { error?: { reason: string } } | null;
        return { status: r.status, body: data, ...(data?.error ? { reason: data.error.reason } : {}) };
      },
      get: (view, more = {}) => me.send('view', { view, ...more }),
      do: (command, more = {}) => me.send('command', { command, ...more }),
    };
    return me;
  };
  const owner = person();
  return {
    crm, api, person, owner, visitor: person(),
    register: () => owner.send('setup', { name: 'Olga Owner', email: 'owner@example.com', password: 'owner-password-1' }),
    /** Invited by the owner and joined. */
    async colleague(role: string, name: string): Promise<Person> {
      const mail = `${name.toLowerCase()}@example.com`;
      const invited = await owner.do('teamInvite', { email: mail, role });
      const token = String(invited.body.url).split('invitation=')[1];
      const p = person();
      const joined = await p.send('join', { token, name, password: `${name}-password-1` });
      if (joined.status !== 200) throw new Error(`${name} could not join: ${joined.reason}`);
      return p;
    },
    async close() { await crm.close(); await rm(dataDir, { recursive: true, force: true }); },
  };
}
export type World = Awaited<ReturnType<typeof world>>;
