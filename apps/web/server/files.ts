// SPDX-License-Identifier: AGPL-3.0-or-later
/** Where the files are: a folder, or an S3-compatible store by setting. Bytes by path; nobody reads one but through the server. */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CrmStorage } from '@snapledger/crm-core/server';

export interface FileStore extends CrmStorage { put(at: string, bytes: Uint8Array, contentType: string): Promise<void> }

/** Paths are made by the server; one that would leave the folder is refused all the same. */
export function folderStore(folder: string): FileStore {
  const root = path.resolve(folder);
  const at = (p: string): string => {
    const full = path.resolve(root, p);
    if (!full.startsWith(root + path.sep)) throw new Error('Not a path of this store');
    return full;
  };
  const put = async (p: string, bytes: Uint8Array) => { await mkdir(path.dirname(at(p)), { recursive: true }); await writeFile(at(p), bytes); };
  return {
    buckets: { default: 'files' },
    put,
    download: (p) => readFile(at(p)),
    delete: (p) => rm(at(p), { force: true }),
    move: async (from, to) => { await mkdir(path.dirname(at(to)), { recursive: true }); await rename(at(from), at(to)); },
  };
}

export interface S3Settings { bucket: string; region: string; endpoint?: string; accessKeyId: string; secretAccessKey: string }
export async function s3Store(s: S3Settings): Promise<FileStore> {
  const { AwsClient } = await import('aws4fetch');
  const client = new AwsClient({ accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey, region: s.region, service: 's3' });
  const base = s.endpoint ? `${s.endpoint.replace(/\/+$/, '')}/${s.bucket}` : `https://${s.bucket}.s3.${s.region}.amazonaws.com`;
  const ask = async (p: string, init: RequestInit): Promise<Response> => {
    const r = await client.fetch(`${base}/${p.split('/').map(encodeURIComponent).join('/')}`, init);
    if (!r.ok && !(init.method === 'DELETE' && r.status === 404)) throw new Error(`The file store answered ${r.status}`);
    return r;
  };
  const put = async (p: string, bytes: Uint8Array, contentType: string) => { await ask(p, { method: 'PUT', body: bytes as BodyInit, headers: { 'content-type': contentType } }); };
  const download = async (p: string) => Buffer.from(await (await ask(p, { method: 'GET' })).arrayBuffer());
  const remove = async (p: string) => { await ask(p, { method: 'DELETE' }); };
  return { buckets: { default: s.bucket }, put, download, delete: remove, move: async (from, to) => { await put(to, await download(from), 'application/octet-stream'); await remove(from); } };
}
