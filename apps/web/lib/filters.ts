// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a visitor narrows the listings by. The areas and the price steps come from the agency's own listings. */
import { minorUnitFactor, type CatalogueText } from '@snapledger/crm-core';
import type { ListingKind } from '@daoile/property';
import { areaKey, KINDS, type Home } from './home';

export const BEDS = ['0', '1', '2', '3', '4'] as const;
/** `max` is in whole units of the agency's currency. */
export interface Filters { area?: string; beds?: (typeof BEDS)[number]; max?: number; kind?: ListingKind }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** What the address asks for; anything it cannot mean is left out. */
export function readFilters(q: Record<string, string | string[] | undefined>): Filters {
  const area = one(q.area)?.slice(0, 80);
  const beds = BEDS.find((b) => b === one(q.beds));
  const kind = KINDS.find((k) => k === one(q.kind));
  const max = Number(one(q.max));
  return { ...(area ? { area } : {}), ...(beds ? { beds } : {}), ...(kind ? { kind } : {}), ...(Number.isFinite(max) && max > 0 ? { max } : {}) };
}
export const matching = (all: readonly Home[], f: Filters): Home[] => all.filter((x) =>
  (!f.area || areaKey(x.area) === f.area) && (!f.kind || x.kind === f.kind) && (!f.max || x.priceCents <= f.max * minorUnitFactor(x.currency))
  && (!f.beds || (x.bedrooms !== null && (f.beds === '4' ? x.bedrooms >= 4 : x.bedrooms === Number(f.beds)))));

export interface AreaChoice { key: string; name: CatalogueText }
export function areasOf(all: readonly Home[]): AreaChoice[] {
  const by = new Map<string, CatalogueText>();
  for (const h of all) { const k = areaKey(h.area); if (k && !by.has(k)) by.set(k, h.area); }
  return [...by].map(([key, name]) => ({ key, name })).sort((a, b) => a.key.localeCompare(b.key));
}
/** Four round steps between the cheapest and the dearest: 1, 1.5, 2, 3, 5 or 7 times a power of ten. */
export function priceSteps(all: readonly Home[]): number[] {
  const prices = all.map((h) => h.priceCents / minorUnitFactor(h.currency)).sort((a, b) => a - b);
  if (prices.length < 2) return [];
  const round = (n: number) => { const p = 10 ** Math.floor(Math.log10(n)); return [1, 1.5, 2, 3, 5, 7, 10].find((m) => m * p >= n)! * p; };
  return [...new Set([0.2, 0.4, 0.6, 0.8].map((q) => round(prices[Math.floor(q * (prices.length - 1))]!)))];
}
