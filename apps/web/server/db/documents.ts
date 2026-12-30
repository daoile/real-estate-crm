// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The CRM's documents in PostgreSQL: one table, a row a document, its content as JSON. A path is `collection/id/collection/id`;
 * a query asks within one collection.
 *
 * In a transaction a document is read under a lock of its own (one that is not there yet too), so two people's changes to it
 * never overwrite each other; the writes go out together at the end.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { CrmDatabase, CrmDocRef, CrmDocSnapshot, CrmQuery, CrmTransaction } from '@snapledger/crm-core/server';
import { crmError } from '@snapledger/crm-core/server';
import type { SqlPool, SqlRunner } from './sql';

export const DOCUMENTS_TABLE = `
create table if not exists crm_documents (
  collection text not null,
  id text not null,
  data jsonb not null,
  primary key (collection, id)
);
create index if not exists crm_documents_data on crm_documents using gin (data jsonb_path_ops);
`;

type Data = Record<string, unknown>;
const isMap = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v);
/** A patch laid over what is there: maps are merged, everything else is replaced. */
export function mergeInto(base: Data, patch: Data): Data {
  const out: Data = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = isMap(v) && isMap(out[k]) ? mergeInto(out[k], v) : v;
  }
  return out;
}
/** `a.b.c` set to a value, the rest as it was. */
export function setPath(base: Data, path: string, value: unknown): Data {
  const [head, ...rest] = path.split('.');
  const out: Data = { ...base };
  if (!rest.length) { if (value !== undefined) out[head!] = value; return out; }
  out[head!] = setPath(isMap(out[head!]) ? (out[head!] as Data) : {}, rest.join('.'), value);
  return out;
}

/** A path's collection and id. */
export function placeOfPath(path: string): { collection: string; id: string } {
  const parts = path.split('/');
  if (parts.length < 2 || parts.length % 2 || parts.some((p) => !p)) throw new Error(`Not a document's path: ${path}`);
  return { collection: parts.slice(0, -1).join('/'), id: parts[parts.length - 1]! };
}
const snapshot = <T>(id: string, data: T | undefined): CrmDocSnapshot<T> => ({ exists: data !== undefined, id, data: () => data });

interface Filter { field: string; op: string; value: unknown }
class Query<T> implements CrmQuery<T> {
  constructor(private readonly run: () => SqlRunner, private readonly collection: string, private readonly filters: readonly Filter[] = [], private readonly order?: { field: string; dir: 'asc' | 'desc' }, private readonly max?: number) {}
  where(field: string, op: string, value: unknown): CrmQuery<T> { return new Query<T>(this.run, this.collection, [...this.filters, { field, op, value }], this.order, this.max); }
  orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): CrmQuery<T> { return new Query<T>(this.run, this.collection, this.filters, { field, dir }, this.max); }
  limit(n: number): CrmQuery<T> { return new Query<T>(this.run, this.collection, this.filters, this.order, n); }

  async get(): Promise<{ docs: CrmDocSnapshot<T>[]; empty: boolean; size: number }> {
    const params: unknown[] = [this.collection];
    const p = (v: unknown) => `$${params.push(v)}`;
    const at = (field: string) => `(data #> ${p(field.split('.'))}::text[])`;
    const where = ['collection = $1', ...this.filters.map((f): string => {
      switch (f.op) {
        case '==': return isMap(f.value) || Array.isArray(f.value) ? `${at(f.field)} = ${p(JSON.stringify(f.value))}::jsonb` : `data @> ${p(JSON.stringify(setPath({}, f.field, f.value)))}::jsonb`;
        case 'in': return `${at(f.field)} in (select value from jsonb_array_elements(${p(JSON.stringify(f.value))}::jsonb))`;
        case 'array-contains': return `data @> ${p(JSON.stringify(setPath({}, f.field, [f.value])))}::jsonb`;
        case 'array-contains-any': return `exists (select 1 from jsonb_array_elements(${p(JSON.stringify(f.value))}::jsonb) x where ${at(f.field)} @> jsonb_build_array(x.value))`;
        case '<': case '<=': case '>': case '>=': {
          const v = at(f.field);
          return typeof f.value === 'number'
            ? `case when jsonb_typeof(${v}) = 'number' then (${v} #>> '{}')::numeric ${f.op} ${p(f.value)}::numeric else false end`
            : `jsonb_typeof(${v}) = 'string' and (${v} #>> '{}') collate "C" ${f.op} ${p(String(f.value))}::text`;
        }
        default: throw new Error(`The database does not know the comparison ${f.op}`);
      }
    })];
    let order = 'id collate "C"';
    if (this.order) {
      const v = at(this.order.field);
      where.push(`${v} is not null`);
      order = `case when jsonb_typeof(${v}) = 'number' then (${v} #>> '{}')::numeric end ${this.order.dir}, (${v} #>> '{}') collate "C" ${this.order.dir}, id collate "C" ${this.order.dir}`;
    }
    const r = await this.run().query<{ id: string; data: T }>(`select id, data from crm_documents where ${where.join(' and ')} order by ${order}${this.max === undefined ? '' : ` limit ${Math.max(0, Math.floor(this.max))}`}`, params);
    const docs = r.rows.map((x) => snapshot(x.id, x.data));
    return { docs, empty: docs.length === 0, size: docs.length };
  }
}

/** Two transactions that wait for each other: the database ends one, and it is tried again. */
const TRY_AGAIN = new Set(['40P01', '40001']);
const TRIES = 6;

export function documentDatabase(pool: SqlPool): CrmDatabase {
  // Whatever is read inside a transaction goes through the transaction's own connection.
  const inside = new AsyncLocalStorage<SqlRunner>();
  const sql = (): SqlRunner => inside.getStore() ?? pool;

  const put = (run: SqlRunner, path: string, data: Data) => {
    const { collection, id } = placeOfPath(path);
    return run.query('insert into crm_documents (collection, id, data) values ($1, $2, $3::jsonb) on conflict (collection, id) do update set data = excluded.data', [collection, id, JSON.stringify(data)]);
  };
  const read = async (run: SqlRunner, path: string, lock = false): Promise<Data | undefined> => {
    const { collection, id } = placeOfPath(path);
    if (lock) await run.query('select pg_advisory_xact_lock(hashtextextended($1::text, 0))', [path]);
    return (await run.query<{ data: Data }>('select data from crm_documents where collection = $1 and id = $2', [collection, id])).rows[0]?.data;
  };

  async function transact<T>(fn: (run: SqlRunner) => Promise<T>): Promise<T> {
    const already = inside.getStore();
    if (already) return fn(already);
    for (let n = 1; ; n += 1) {
      const c = await pool.connect();
      let broken: unknown;
      try {
        await c.query('begin');
        const out = await inside.run(c, () => fn(c));
        await c.query('commit');
        return out;
      } catch (e) {
        await c.query('rollback').catch((x: unknown) => { broken = x; });
        if (n >= TRIES || !TRY_AGAIN.has(String((e as { code?: unknown }).code))) throw e;
      } finally {
        c.release(broken);
      }
      await new Promise((r) => setTimeout(r, 5 * 2 ** n * Math.random()));
    }
  }

  const change = (path: string, by: (was: Data | undefined) => Data) => transact(async (run) => { await put(run, path, by(await read(run, path, true))); });
  const updated = (path: string, was: Data | undefined, patch: Data): Data => {
    if (!was) throw crmError('not_found', 'document_unknown', `Nothing at ${path}`);
    return Object.entries(patch).reduce((d, [k, v]) => setPath(d, k, v), was);
  };

  function doc(path: string): CrmDocRef {
    const { id } = placeOfPath(path);
    return {
      id, path,
      get: async <T>() => snapshot<T>(id, (await read(sql(), path)) as T | undefined),
      set: async (data: Data, opts?: { merge?: boolean }) => { await (opts?.merge ? change(path, (was) => mergeInto(was ?? {}, data)) : put(sql(), path, data)); },
      create: async (data: Data) => {
        const { collection, id: key } = placeOfPath(path);
        const r = await sql().query<{ id: string }>('insert into crm_documents (collection, id, data) values ($1, $2, $3::jsonb) on conflict (collection, id) do nothing returning id', [collection, key, JSON.stringify(data)]);
        if (!r.rows.length) throw crmError('conflict', 'document_exists', `Something is at ${path} already`);
      },
      update: async (data: Data) => { await change(path, (was) => updated(path, was, data)); },
      delete: async () => { const x = placeOfPath(path); await sql().query('delete from crm_documents where collection = $1 and id = $2', [x.collection, x.id]); },
    };
  }

  return {
    doc,
    collection: <T>(path: string): CrmQuery<T> => new Query<T>(sql, path),
    runTransaction: <T>(fn: (tx: CrmTransaction) => Promise<T>): Promise<T> => transact(async (run) => {
      const writes: Array<() => Promise<unknown>> = [];
      const out = await fn({
        get: async <D>(ref: CrmDocRef) => snapshot<D>(ref.id, (await read(run, ref.path, true)) as D | undefined),
        set: (ref, data: Data, opts) => { writes.push(async () => put(run, ref.path, opts?.merge ? mergeInto((await read(run, ref.path, true)) ?? {}, data) : data)); },
        update: (ref, data: Data) => { writes.push(async () => put(run, ref.path, updated(ref.path, await read(run, ref.path, true), data))); },
        delete: (ref) => { writes.push(() => doc(ref.path).delete()); },
      });
      for (const w of writes) await w();
      return out;
    }),
  };
}
