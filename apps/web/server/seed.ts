// SPDX-License-Identifier: AGPL-3.0-or-later
/** The first start: the trade's template, the three kinds of deal, and a fictional agency with its sample listings. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { CatalogueItem, CatalogueText, CrmServiceOffer } from '@snapledger/crm-core';
import { CRM_PERMISSIONS, toMinorUnits } from '@snapledger/crm-core';
import { corePaths, dayIn, publishTemplateCore, type CrmDatabase, type StaffActor } from '@snapledger/crm-core/server';
import { HOMES_CATALOGUE_ID, REAL_ESTATE_TEMPLATE, SAMPLE_AGENCY, SAMPLE_AREAS, SAMPLE_LISTINGS, type Agency, type SampleListing } from '@daoile/property';
import { AGENCY_PATH, cataloguePhotoPath, FIRM } from './agency';
import { catalogue } from './crm';
import type { FileStore } from './files';

const SYSTEM: StaffActor = { side: 'staff', cspUid: FIRM, actorUid: FIRM, seat: 'owner', permissions: CRM_PERMISSIONS };
export const offersIn = (currency: string): CrmServiceOffer[] => REAL_ESTATE_TEMPLATE.serviceTypes.map((s) => ({ id: s.id, serviceType: s.id, names: s.names, feeLines: [], currency, active: true }));

const lines = ({ en, ...more }: SampleListing['points']): CatalogueText => ({ en: en.join('\n'), ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, v.join('\n')])) });
function sampleValues(l: SampleListing, permitUntil: string, n: number): CatalogueItem['values'] {
  return {
    kind: l.kind, area: { ...SAMPLE_AREAS[l.area] }, ...(l.bedrooms === null ? {} : { bedrooms: l.bedrooms }), bathrooms: l.bathrooms, sqft: l.sqft, parking: l.parking,
    ...(l.serviceCharge ? { service_charge: l.serviceCharge } : {}), ...(l.handover ? { handover: l.handover } : {}), points: lines(l.points),
    permit: `SAMPLE-${1000 + n}`, permit_until: permitUntil, unit: `Sample building, unit ${100 + n}`, owner: `Sample owner ${n}`, lowest_price: toMinorUnits(Math.round(l.price * 0.95), SAMPLE_AGENCY.currency),
  };
}

/** Writes what is missing; run at every start, it changes nothing that is there. */
export async function prepare(db: CrmDatabase, files: FileStore, o: { samples: boolean; photosFolder: string; now?: Date }): Promise<void> {
  const now = o.now ?? new Date();
  const nowIso = now.toISOString();
  await publishTemplateCore(db, REAL_ESTATE_TEMPLATE, { nowIso, publishedBy: FIRM });
  const settings = db.doc(corePaths.settings(FIRM));
  if (!(await settings.get()).exists) {
    await settings.set({ template: { id: REAL_ESTATE_TEMPLATE.id, version: REAL_ESTATE_TEMPLATE.version }, staff: [], disabledSteps: {}, stepNames: {}, services: offersIn(SAMPLE_AGENCY.currency), twoPersonReview: false, updatedAtIso: nowIso });
  }
  const agency = db.doc(AGENCY_PATH);
  if ((await agency.get()).exists) return;
  await agency.set({ ...SAMPLE_AGENCY, updatedAtIso: nowIso } satisfies Agency);
  if (!o.samples) return;
  const permitUntil = dayIn({ timeZone: SAMPLE_AGENCY.timeZone }, new Date(now.getTime() + 300 * 86_400_000));
  // The first of the list is the newest on the website.
  for (const [i, l] of [...SAMPLE_LISTINGS.entries()].reverse()) {
    const ctx = { now: () => new Date(now.getTime() - i * 60_000), securityNow: () => now };
    const item = await catalogue.catalogueSaveCore(db, SYSTEM, { catalogueId: HOMES_CATALOGUE_ID, ref: l.ref, title: { ...l.title }, description: { ...l.lead }, priceCents: toMinorUnits(l.price, SAMPLE_AGENCY.currency), values: sampleValues(l, permitUntil, i + 1) }, ctx);
    const photo = { id: `pho_sample${String(i + 1).padStart(6, '0')}`, bucket: files.buckets.default, contentType: 'image/jpeg' as const };
    const storagePath = cataloguePhotoPath(FIRM, item.ref, photo.id);
    await files.put(storagePath, await readFile(path.join(o.photosFolder, `${l.photo}.jpg`)), photo.contentType);
    await db.doc(corePaths.catalogueItem(FIRM, item.ref)).set({ photos: [{ ...photo, storagePath }] }, { merge: true });
    await catalogue.catalogueSetStatusCore(db, SYSTEM, { ref: item.ref, status: 'published' }, ctx);
  }
  await agency.set({ sampleRefs: SAMPLE_LISTINGS.map((l) => l.ref) }, { merge: true });
}

/** Takes the sample listings away, the ones somebody already works with too: they were never real. */
export async function removeSamples(db: CrmDatabase, files: FileStore): Promise<{ removed: number }> {
  const agency = db.doc(AGENCY_PATH);
  const refs = (await agency.get<Agency>()).data()?.sampleRefs ?? [];
  for (const ref of refs) {
    const at = db.doc(corePaths.catalogueItem(FIRM, ref));
    const item = (await at.get<CatalogueItem>()).data();
    await at.delete();
    for (const p of item?.photos ?? []) await files.delete(p.storagePath);
  }
  await agency.set({ sampleRefs: [] }, { merge: true });
  return { removed: refs.length };
}
