// SPDX-License-Identifier: AGPL-3.0-or-later
/** The database contract in memory, for tests: the plainest reading of it, to hold the PostgreSQL one against. */
import { crmError, type CrmDatabase, type CrmDocRef, type CrmDocSnapshot, type CrmQuery, type CrmTransaction } from '@snapledger/crm-core/server';
import { mergeInto, placeOfPath, setPath } from '../server/db/documents';

type Data = Record<string, unknown>;
const copy = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);
const at = (d: Data, field: string): unknown => field.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Data)[k] : undefined), d);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function test(v: unknown, op: string, w: unknown): boolean {
  switch (op) {
    case '==': return same(v, w);
    case 'in': return (w as unknown[]).some((x) => same(v, x));
    case 'array-contains': return Array.isArray(v) && v.some((x) => same(x, w));
    case 'array-contains-any': return Array.isArray(v) && (w as unknown[]).some((x) => v.some((y) => same(x, y)));
    default: {
      if (typeof v !== typeof w || (typeof v !== 'string' && typeof v !== 'number')) return false;
      const [a, b] = [v, w as typeof v];
      return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
    }
  }
}
export function memoryDatabase(): CrmDatabase {
  const rows = new Map<string, Data>();
  let turn: Promise<unknown> = Promise.resolve();
  const snap = <T>(path: string): CrmDocSnapshot<T> => { const d = copy(rows.get(path)); return { exists: d !== undefined, id: placeOfPath(path).id, data: () => d as T | undefined }; };
  const write = (path: string, d: Data) => { rows.set(path, copy(d)); };
  const update = (path: string, patch: Data) => { const was = rows.get(path); if (!was) throw crmError('not_found', 'document_unknown'); write(path, Object.entries(patch).reduce((d, [k, v]) => setPath(d, k, v), was)); };
  const doc = (path: string): CrmDocRef => ({
    path, id: placeOfPath(path).id, get: async <T>() => snap<T>(path),
    set: async (d: Data, o?: { merge?: boolean }) => write(path, o?.merge ? mergeInto(rows.get(path) ?? {}, d) : d),
    create: async (d: Data) => { if (rows.has(path)) throw crmError('conflict', 'document_exists'); write(path, d); },
    update: async (d: Data) => update(path, d), delete: async () => { rows.delete(path); },
  });
  const query = <T>(c: string, f: Array<[string, string, unknown]> = [], o?: [string, 'asc' | 'desc'], n?: number): CrmQuery<T> => ({
    where: (a, b, v) => query<T>(c, [...f, [a, b, v]], o, n), orderBy: (a, d = 'asc') => query<T>(c, f, [a, d], n), limit: (m) => query<T>(c, f, o, m),
    get: async () => {
      const id = (p: string) => placeOfPath(p).id;
      let hits = [...rows].filter(([p, d]) => placeOfPath(p).collection === c && f.every(([a, b, v]) => test(at(d, a), b, v))).sort(([a], [b]) => (id(a) < id(b) ? -1 : 1));
      if (o) hits = hits.filter(([, d]) => at(d, o[0]) !== undefined).sort(([p, a], [q, b]) => { const [x, y] = [at(a, o[0]) as string, at(b, o[0]) as string]; return (x < y ? -1 : x > y ? 1 : id(p) < id(q) ? -1 : 1) * (o[1] === 'desc' ? -1 : 1); });
      const docs = hits.slice(0, n).map(([p]) => snap<T>(p));
      return { docs, empty: !docs.length, size: docs.length };
    },
  });
  return {
    doc, collection: <T>(c: string) => query<T>(c),
    runTransaction: <T>(fn: (tx: CrmTransaction) => Promise<T>): Promise<T> => {
      const run = turn.then(async () => {
        const writes: Array<() => void> = [];
        const out = await fn({
          get: async <D>(r: CrmDocRef) => snap<D>(r.path), set: (r, d: Data, o) => { writes.push(() => write(r.path, o?.merge ? mergeInto(rows.get(r.path) ?? {}, d) : d)); },
          update: (r, d: Data) => { writes.push(() => update(r.path, d)); }, delete: (r) => { writes.push(() => { rows.delete(r.path); }); },
        });
        const before = new Map(rows);
        try { for (const w of writes) w(); } catch (e) { rows.clear(); for (const [k, v] of before) rows.set(k, v); throw e; }
        return out;
      });
      turn = run.catch(() => undefined);
      return run;
    },
  };
}
