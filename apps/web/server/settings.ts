// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the installation is told from outside: environment variables, every one with a default that works on a laptop. */
import path from 'node:path';
import { connectionFrom, type Connection } from './snapledger/client';

export interface ServerSettings {
  dataDir: string;
  siteUrl?: string;
  databaseUrl?: string;
  s3?: { bucket: string; region: string; endpoint?: string; accessKeyId: string; secretAccessKey: string };
  secret?: string;
  sampleData: boolean;
  /** How many proxies of yours stand in front: a caller's address is read past them. */
  trustedProxies: number;
  /** Where SnapLedger is, for an agency that asked for it; `off`: the data kept here is used, whatever was moved. */
  snapledger?: Connection | 'off';
}
type Env = Record<string, string | undefined>;
export function settingsFrom(env: Env): ServerSettings {
  const v = (k: string) => env[k]?.trim() || undefined;
  const need = (k: string) => { const x = v(k); if (!x) throw new Error(`${k} is missing: with S3_BUCKET set, the file store needs it`); return x; };
  const siteUrl = v('SITE_URL')?.replace(/\/+$/, '');
  if (siteUrl && !/^https?:\/\/[^/]+$/.test(siteUrl)) throw new Error('SITE_URL is an address without a path, like https://homes.example.com');
  const secret = v('AUTH_SECRET');
  if (secret && secret.length < 32) throw new Error('AUTH_SECRET needs 32 characters or more');
  return {
    // `start` says where the repository is; run from anywhere else, the folder is `data` beside where you stand.
    dataDir: path.resolve(v('DATA_DIR') ?? path.join(v('CRM_HOME') ?? process.cwd(), 'data')),
    ...(siteUrl ? { siteUrl } : {}),
    ...(v('DATABASE_URL') ? { databaseUrl: v('DATABASE_URL')! } : {}),
    ...(v('S3_BUCKET') ? { s3: { bucket: v('S3_BUCKET')!, region: v('S3_REGION') ?? 'auto', ...(v('S3_ENDPOINT') ? { endpoint: v('S3_ENDPOINT')! } : {}), accessKeyId: need('S3_ACCESS_KEY_ID'), secretAccessKey: need('S3_SECRET_ACCESS_KEY') } } : {}),
    ...(secret ? { secret } : {}),
    sampleData: v('SAMPLE_DATA') !== 'off',
    ...(v('SNAPLEDGER_CONNECTION') ? { snapledger: v('SNAPLEDGER_CONNECTION') === 'off' ? 'off' as const : connectionFrom(v('SNAPLEDGER_CONNECTION')!) } : {}),
    trustedProxies: Math.max(0, Number(v('TRUSTED_PROXIES') ?? 0) || 0),
  };
}
