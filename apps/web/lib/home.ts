// SPDX-License-Identifier: AGPL-3.0-or-later
/** A listing as the website shows it: what the server lets a visitor see, in the shapes the pages use. */
import type { CatalogueText, PublicCatalogueItem } from '@snapledger/crm-core';
import type { ListingKind } from '@daoile/property';

export interface Home {
  ref: string; kind: ListingKind; area: CatalogueText; /** 0 = a studio; null = not a home. */ bedrooms: number | null; bathrooms: number; sqft: number;
  priceCents: number; currency: string; serviceCharge: number; parking: number; handover?: string; photos: string[]; title: CatalogueText; lead: CatalogueText; points: CatalogueText;
  permit: string; permitUntil?: string; /** One of the fictional listings the CRM comes with. */ sample: boolean;
}
export const KINDS: readonly ListingKind[] = ['ready', 'off_plan', 'rent', 'commercial'];
const number = (v: unknown): number => (typeof v === 'number' ? v : 0);
const texts = (v: unknown): CatalogueText => (v && typeof v === 'object' && !Array.isArray(v) ? (v as CatalogueText) : { en: typeof v === 'string' ? v : '' });

/** Null for an item whose type this website does not know. */
export function homeOf(x: PublicCatalogueItem, sampleRefs: readonly string[] = []): Home | null {
  const v = x.values;
  const kind = KINDS.find((k) => k === v.kind);
  if (!kind) return null;
  return {
    ref: x.ref, kind, area: texts(v.area), bedrooms: typeof v.bedrooms === 'number' ? v.bedrooms : null, bathrooms: number(v.bathrooms), sqft: number(v.sqft),
    priceCents: x.priceCents, currency: x.currency, serviceCharge: number(v.service_charge), parking: number(v.parking), ...(typeof v.handover === 'string' && v.handover ? { handover: v.handover } : {}),
    photos: x.photos.map((p) => p.url), title: x.title, lead: texts(x.description), points: texts(v.points),
    permit: typeof v.permit === 'string' ? v.permit : '', ...(typeof v.permit_until === 'string' ? { permitUntil: v.permit_until } : {}), sample: sampleRefs.includes(x.ref),
  };
}
/** A text in the page's language, else English. */
export const said = (t: Partial<Record<string, string>>, locale: string): string => t[locale] || t.en || '';
export const homePath = (locale: string, ref: string): string => `/${locale}/homes/${encodeURIComponent(ref.toLowerCase())}`;
/** An area's name in an address: "Downtown Dubai" → downtown-dubai; a name in another script stays as it is. */
export const areaKey = (area: CatalogueText): string => (area.en || Object.values(area)[0] || '').trim().toLowerCase().replace(/[\s/?#&]+/g, '-');
