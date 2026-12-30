'use client';
/**
 * The office's two lists on the device: opening the office shows the workbench and the customers as they were and reads them
 * again behind. Only those two (`isCrmDiskKey`): a record, a customer's page, a passport never reach the disk. Sealed with
 * AES-GCM under a key the browser keeps and no script can read out; without IndexedDB or WebCrypto nothing is kept. Erased
 * on sign-out and when the person is no longer on the firm's team.
 */
import type { QueryClient } from '@tanstack/react-query';
import { isCrmDiskKey } from '../keys';

const DB = 'firm-office';
const STORE = 'kv';
const KEY_ID = '__key_v1__';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const FORMAT = 1;

/** The two relations that work in the office. */
export type TeamRelation = 'owner' | 'staff';
export interface OfficeEntry { key: readonly unknown[]; data: unknown }
export interface OfficeSnapshot { format: number; atMs: number; teamAdmin: boolean; relation: TeamRelation; entries: OfficeEntry[] }
export interface OfficeStore { get(id: string): Promise<string | null>; put(id: string, value: string): Promise<void>; clear(): Promise<void> }

const done = <T,>(q: IDBRequest<T>): Promise<T> => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
let opened: Promise<{ db: IDBDatabase; key: CryptoKey } | null> | null = null;
function open(): Promise<{ db: IDBDatabase; key: CryptoKey } | null> {
  opened ??= (async () => {
    if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) return null;
    try {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => { q.result.createObjectStore(STORE); };
      const db = await done(q);
      let key = await done<CryptoKey | undefined>(db.transaction(STORE).objectStore(STORE).get(KEY_ID));
      if (!key) {
        key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        await done(db.transaction(STORE, 'readwrite').objectStore(STORE).put(key, KEY_ID));
      }
      return { db, key };
    } catch { return null; }
  })();
  return opened;
}

export const deviceStore: OfficeStore = {
  async get(id) {
    const c = await open();
    if (!c) return null;
    try {
      const sealed = await done<{ iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer } | undefined>(c.db.transaction(STORE).objectStore(STORE).get(id));
      return sealed ? new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, c.key, sealed.ct)) : null;
    } catch { return null; }
  },
  async put(id, value) {
    const c = await open();
    if (!c) return;
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, c.key, new TextEncoder().encode(value));
      await done(c.db.transaction(STORE, 'readwrite').objectStore(STORE).put({ iv, ct }, id));
    } catch { /* a cache: never in the way */ }
  },
  /** Every firm's and login's lists on this browser, the key too. */
  async clear() {
    const c = await open();
    if (!c) return;
    try { await done(c.db.transaction(STORE, 'readwrite').objectStore(STORE).clear()); opened = null; } catch { /* as above */ }
  },
};

const idOf = (uid: string) => `office:${uid}`;
const isList = (e: unknown): e is OfficeEntry => {
  const x = e as OfficeEntry | null;
  const d = x?.data as { rows?: unknown; customers?: unknown; viewer?: { permissions?: unknown } } | undefined;
  return Array.isArray(x?.key) && isCrmDiskKey(x.key) && !!d && Array.isArray(x.key[2] === 'workbench' ? d.rows : d.customers) && Array.isArray(d.viewer?.permissions);
};

/** What was kept for this login at this firm; null when there is nothing, it is old, or it has another shape. */
export async function readOffice(uid: string, nowMs: number, store: OfficeStore = deviceStore): Promise<OfficeSnapshot | null> {
  const raw = await store.get(idOf(uid));
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as OfficeSnapshot;
    if (s.format !== FORMAT || nowMs - s.atMs > MAX_AGE_MS || (s.relation !== 'owner' && s.relation !== 'staff')) return null;
    return { ...s, entries: (Array.isArray(s.entries) ? s.entries : []).filter((e) => isList(e) && e.key[1] === uid) };
  } catch { return null; }
}

/** Into the page's cache as something to show, never as the truth: already old, so it is read again at once. */
export function showOffice(qc: QueryClient, snapshot: OfficeSnapshot): void {
  for (const e of snapshot.entries) if (qc.getQueryData(e.key) === undefined) qc.setQueryData(e.key, e.data, { updatedAt: 1 });
}

/** The two lists as this page holds them now — read well, and nothing known to have changed since. */
export function officeEntries(qc: QueryClient, uid: string): OfficeEntry[] {
  return qc.getQueryCache().getAll()
    .filter((q) => isCrmDiskKey(q.queryKey) && q.queryKey[1] === uid && !q.state.error && !q.state.isInvalidated && q.state.data !== undefined)
    .map((q) => ({ key: q.queryKey, data: q.state.data }));
}

/** Keep them as they change (once a second at most); returns the stop. */
export function keepOffice(qc: QueryClient, uid: string, who: Pick<OfficeSnapshot, 'relation' | 'teamAdmin'>, store: OfficeStore = deviceStore, waitMs = 1000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const save = () => {
    timer = null;
    void store.put(idOf(uid), JSON.stringify({ format: FORMAT, atMs: Date.now(), ...who, entries: officeEntries(qc, uid) } satisfies OfficeSnapshot));
  };
  const stop = qc.getQueryCache().subscribe((e) => { if (e.type === 'updated' && isCrmDiskKey(e.query.queryKey)) timer ??= setTimeout(save, waitMs); });
  timer = setTimeout(save, waitMs);
  return () => { stop(); if (timer) clearTimeout(timer); };
}
