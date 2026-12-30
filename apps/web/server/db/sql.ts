// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The database connection: the built-in PostgreSQL in a folder (PGlite), or a PostgreSQL server by its address. Both answer to
 * the shape of `pg`'s Pool, which is what the sign-in library takes too, so both share one database.
 */
import { mkdir } from 'node:fs/promises';

export interface SqlResult<T = Record<string, unknown>> { rows: T[]; rowCount: number | null; command: string }
export interface SqlRunner { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<SqlResult<T>> }
export interface SqlClient extends SqlRunner { release(broken?: unknown): void }
export interface SqlPool extends SqlRunner { connect(): Promise<SqlClient>; end(): Promise<void> }

/** The built-in database has one connection: whoever holds it has it alone, the others wait their turn. */
export async function openBuiltIn(folder?: string): Promise<SqlPool> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (folder) await mkdir(folder, { recursive: true });
  const db = await (folder ? PGlite.create(folder) : PGlite.create());
  let turn: Promise<void> = Promise.resolve();
  const wait = (): Promise<() => void> => {
    let done!: () => void;
    const mine = new Promise<void>((r) => { done = r; });
    const before = turn;
    turn = before.then(() => mine);
    return before.then(() => done);
  };
  const run = async <T>(text: string, params?: unknown[]): Promise<SqlResult<T>> => {
    const r = await db.query<T>(text, params);
    return { rows: r.rows, rowCount: r.affectedRows || r.rows.length, command: /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase() ?? '' };
  };
  const connect = async (): Promise<SqlClient> => {
    const done = await wait();
    let held = true;
    return { query: run, release: () => { if (held) { held = false; done(); } } };
  };
  return {
    connect,
    query: async (text, params) => { const c = await connect(); try { return await c.query(text, params); } finally { c.release(); } },
    end: () => db.close(),
  };
}

export async function openPostgres(address: string): Promise<SqlPool> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: address, max: 10 });
  // A connection lost while it rests is replaced with the next question; without a listener it would end the server.
  pool.on('error', (e) => console.warn('[database] a resting connection was lost:', e.message));
  return pool as unknown as SqlPool;
}
