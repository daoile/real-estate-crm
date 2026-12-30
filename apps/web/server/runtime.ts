// SPDX-License-Identifier: AGPL-3.0-or-later
/** The one running CRM: its database, its files, its logins, opened once and shared by every page and call. */
import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CrmDatabase } from '@snapledger/crm-core/server';
import { DOCUMENTS_TABLE, documentDatabase } from './db/documents';
import { openBuiltIn, openPostgres, type SqlPool } from './db/sql';
import { folderStore, s3Store, type FileStore } from './files';
import { openLogins, type Logins } from './logins';
import { prepare } from './seed';
import { settingsFrom, type ServerSettings } from './settings';
import { snapLedger, type SnapLedger } from './snapledger/client';
import { readLink } from './snapledger/link';

export interface Crm { db: CrmDatabase; pool: SqlPool; files: FileStore; logins: Logins; secret: string; settings: ServerSettings; /** Only with a connection code. */ snapledger?: SnapLedger; close(): Promise<void> }

/** The signing secret: given from outside, or made at the first start and kept beside the data, readable by its owner only. */
async function secretOf(s: ServerSettings): Promise<string> {
  if (s.secret) return s.secret;
  const at = path.join(s.dataDir, 'secret');
  const kept = await readFile(at, 'utf8').catch(() => '');
  if (kept.trim()) return kept.trim();
  // Two starting at once: the first to write it decides.
  await writeFile(at, randomBytes(48).toString('base64url'), { mode: 0o600, flag: 'wx' }).catch(() => undefined);
  return (await readFile(at, 'utf8')).trim();
}

/** The built-in database is one process's: a second one on the same folder would spoil it, so it is refused. */
async function holdFolder(dataDir: string): Promise<() => Promise<void>> {
  const at = path.join(dataDir, 'in-use');
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };
  for (let n = 0; n < 2; n += 1) {
    try {
      const f = await open(at, 'wx');
      await f.writeFile(String(process.pid));
      await f.close();
      process.once('exit', () => { try { process.getBuiltinModule('node:fs').rmSync(at, { force: true }); } catch { /* it is going anyway */ } });
      return () => rm(at, { force: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const pid = Number(await readFile(at, 'utf8').catch(() => ''));
      if (pid === process.pid) return () => rm(at, { force: true });
      if (pid && alive(pid)) throw new Error(`The CRM is running already (process ${pid}) with the data in ${dataDir}. Stop it first, or set DATA_DIR to another folder.`);
      await rm(at, { force: true });
    }
  }
  throw new Error(`Cannot take hold of ${dataDir}`);
}

export async function openCrm(settings: ServerSettings, photosFolder: string, ask?: typeof fetch): Promise<Crm> {
  await mkdir(settings.dataDir, { recursive: true });
  const letGo = settings.databaseUrl ? async () => undefined : await holdFolder(settings.dataDir);
  const pool = settings.databaseUrl ? await openPostgres(settings.databaseUrl) : await openBuiltIn(path.join(settings.dataDir, 'database'));
  for (const q of DOCUMENTS_TABLE.split(';').map((x) => x.trim()).filter(Boolean)) await pool.query(q);
  const db = documentDatabase(pool);
  const files = settings.s3 ? await s3Store(settings.s3) : folderStore(path.join(settings.dataDir, 'files'));
  const secret = await secretOf(settings);
  const logins = await openLogins({ pool, secret, siteUrl: settings.siteUrl });
  await prepare(db, files, { samples: settings.sampleData, photosFolder });
  const close = async () => { await pool.end(); await letGo(); };
  // Going on with the old data here as if nothing had moved would split the agency's work in two.
  if (!settings.snapledger && (await readLink(db))?.state === 'there') {
    await close();
    throw new Error('This agency works in SnapLedger, and SNAPLEDGER_CONNECTION is not set. Put the code back, or set it to `off` to use the data kept on this server.');
  }
  const far = settings.snapledger && settings.snapledger !== 'off' ? { snapledger: snapLedger(settings.snapledger, ask) } : {};
  return { db, pool, files, logins, secret, settings, ...far, close };
}

const held = globalThis as { __realEstateCrm?: Promise<Crm> };
/** Opened by the first who asks; one that failed to open is tried again by the next. */
export function crm(): Promise<Crm> {
  held.__realEstateCrm ??= (async () => {
    const home = process.env.CRM_HOME ?? path.resolve(process.cwd(), '../..');
    return openCrm(settingsFrom(process.env), path.join(home, 'packages/property/sample-photos'));
  })().catch((e: unknown) => { held.__realEstateCrm = undefined; throw e; });
  return held.__realEstateCrm;
}
