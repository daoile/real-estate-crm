// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the website reads: the listings a visitor may see and the agency's public side. Nothing else leaves by this door. */
import { CrmError, type CrmDatabase } from '@snapledger/crm-core/server';
import { HOMES_CATALOGUE_ID, publicAgency, type PublicAgency } from '@daoile/property';
import { homeOf, type Home } from '../lib/home';
import { FIRM, readAgency } from './agency';
import { catalogue } from './crm';
import type { Crm } from './runtime';
import { isThere } from './snapledger/link';
import { listingsThere } from './snapledger/site';
import { photoSigner, photoUrl } from './views';

export const siteAgency = async (db: CrmDatabase): Promise<PublicAgency> => publicAgency(await readAgency(db));

/** Live now, newest first: published, complete, its permit still valid today at the agency's place. */
export async function liveListings(db: CrmDatabase, nowMs = Date.now()): Promise<Home[]> {
  const agency = await readAgency(db);
  const { items } = await catalogue.publicCatalogueCore(db, { profileUid: FIRM, name: agency.name }, { catalogue: HOMES_CATALOGUE_ID }, { nowMs, signFile: photoSigner });
  return items.flatMap((x) => homeOf(x, agency.sampleRefs) ?? []);
}
/** One of them by its reference, however it is cased; null: not on the website. */
export async function liveListing(db: CrmDatabase, ref: string, nowMs = Date.now()): Promise<Home | null> {
  const agency = await readAgency(db);
  for (const r of new Set([ref, ref.toUpperCase()])) {
    if (!r || r.includes('/')) continue;
    try {
      const h = homeOf(await catalogue.publicCatalogueItemCore(db, { profileUid: FIRM, name: agency.name }, { ref: r }, { nowMs, signFile: photoSigner }), agency.sampleRefs);
      if (h) return h;
    } catch (e) { if (!(e instanceof CrmError)) throw e; }
  }
  return null;
}

/** The website's listings, wherever they are kept. */
export async function homes(crm: Pick<Crm, 'db' | 'snapledger'>): Promise<Home[]> {
  if (!(await isThere(crm))) return liveListings(crm.db);
  return (await listingsThere(crm)).flatMap((x) => homeOf({ ...x, photos: x.photos.map((p) => ({ ...p, url: photoUrl(x.ref, p.id) })) }) ?? []);
}
export async function openHome(crm: Pick<Crm, 'db' | 'snapledger'>, ref: string): Promise<Home | null> {
  return (await isThere(crm)) ? (await homes(crm)).find((h) => h.ref === ref.toUpperCase()) ?? null : liveListing(crm.db, ref);
}
