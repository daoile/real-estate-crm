// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the office says about a listing, from the row the server gives. */
import type { CrmCatalogueRow } from '@snapledger/crm-core';
import type { BadgeTone } from '@snapledger/crm-ui-core/office';
import { formatMoneyAmount, fromMinorUnits } from '@snapledger/crm-core';
import { bedroomsLabel, fill, num, type Words } from '@/lib/i18n';
import { said } from '@/lib/home';

/** An asking price is a round number; it reads without its zero cents. */
export const price = (cents: number, currency: string, locale: string): string => money(cents, currency, locale).replace(/[.,٫](?:00|٠٠)(?!\d)/, '');
export const money = (cents: number, currency: string, locale: string): string => formatMoneyAmount(cents, currency, locale);
export const plain = (cents: number, currency: string): number => fromMinorUnits(cents, currency);
/** `published` says what the agency wants, `live` what the website does. */
export function shownAs(x: Pick<CrmCatalogueRow, 'status' | 'live'>): { id: keyof Words['office']['status']; tone: BadgeTone } {
  if (x.status === 'published') return x.live ? { id: 'live', tone: 'done' } : { id: 'hidden', tone: 'bad' };
  return x.status === 'reserved' ? { id: 'reserved', tone: 'review' } : x.status === 'closed' ? { id: 'closed', tone: 'draft' } : { id: 'draft', tone: 'action' };
}
/** "MR-101 · Business Bay · 2 bedrooms · 1,240 sq ft" */
export function inShort(w: Words, locale: string, x: Pick<CrmCatalogueRow, 'ref' | 'values'>): string {
  const v = x.values;
  return [x.ref, areaOf(x, locale) || null, v.kind === 'commercial' ? w.home.office : typeof v.bedrooms === 'number' ? bedroomsLabel(w, v.bedrooms) : null,
    typeof v.sqft === 'number' ? fill(w.listing.sqft, { n: num(v.sqft) }) : null].filter(Boolean).join(' · ');
}
/** Where it is, in the page's language. */
export const areaOf = (x: Pick<CrmCatalogueRow, 'values'>, locale: string): string => { const a = x.values.area; return typeof a === 'string' ? a : a && typeof a === 'object' && !Array.isArray(a) ? said(a, locale) : ''; };
/** Days until a calendar day, from another. */
export const daysTo = (day: string, today: string): number => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
