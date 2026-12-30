// SPDX-License-Identifier: AGPL-3.0-or-later
/** The website while the listings are in SnapLedger: read from its public list, kept a minute, and the last good one while it does not answer. */
import type { PublicCatalogueItem } from '@snapledger/crm-core';
import { crmError } from '@snapledger/crm-core/server';
import { HOMES_CATALOGUE_ID } from '@daoile/property';
import type { Crm } from '../runtime';
import { readLink } from './link';
import { inWords } from './values';

type Here = Pick<Crm, 'db' | 'snapledger'>;
interface Kept { items: PublicCatalogueItem[]; atMs: number; asking?: Promise<PublicCatalogueItem[]> }
const kept = new WeakMap<object, Kept>();
const MINUTE = 60_000;

export const forgetListings = (crm: Here): void => { const k = kept.get(crm.db); if (k) k.atMs = 0; };
export async function listingsThere(crm: Here, maxAgeMs = MINUTE): Promise<PublicCatalogueItem[]> {
  const k = kept.get(crm.db);
  if (k && k.atMs > Date.now() - maxAgeMs) return k.items;
  if (k?.asking) return k.asking;
  const asking = (async () => {
    try {
      const [{ items }, link] = await Promise.all([crm.snapledger!.call<{ items: PublicCatalogueItem[] }>('GET', `/catalogue?catalogue=${HOMES_CATALOGUE_ID}`, null), readLink(crm.db)]);
      const now = items.map((i) => ({ ...i, values: inWords(i.values, link?.choices ?? {}), photos: i.photos.map((p) => ({ ...p })) }));
      kept.set(crm.db, { items: now, atMs: Date.now() });
      return now;
    } catch (e) {
      if (!k?.items.length) { kept.delete(crm.db); throw e; }
      // Asked again in a quarter of a minute, not by every visitor.
      kept.set(crm.db, { items: k.items, atMs: Date.now() - MINUTE + 15_000 });
      return k.items;
    }
  })();
  kept.set(crm.db, { items: k?.items ?? [], atMs: 0, asking });
  return asking;
}
/** The bytes of a photo that is on the website. Its address there ends within the hour, so an old list is not trusted for it. */
export async function photoThere(crm: Here, ref: string, photoId: string): Promise<Uint8Array> {
  const p = (await listingsThere(crm, 20 * MINUTE)).find((i) => i.ref === ref)?.photos.find((x) => x.id === photoId);
  if (!p) throw crmError('not_found', 'no_such_page');
  return crm.snapledger!.bytes(p.url);
}
export async function enquiryThere(crm: Here, e: { name: string; email?: string; phone?: string; item?: string; message: string; page?: string; locale?: string; website?: string; elapsedMs: number }): Promise<{ ok: true }> {
  if (!e.email && !e.phone) throw crmError('invalid_argument', 'enquiry_contact');
  const { item, elapsedMs, message, ...rest } = e;
  await crm.snapledger!.call('POST', '/enquiries', null, {
    ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v)), interests: ['Enquiry'], ...(item ? { items: [item] } : {}), message: message.slice(0, 3000) || '-', elapsedMs: Math.min(86_400_000, Math.max(0, Math.round(elapsedMs))),
  });
  return { ok: true };
}
