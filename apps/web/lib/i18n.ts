// SPDX-License-Identifier: AGPL-3.0-or-later
import { formatMoneyAmount, minorUnitDigits } from '@snapledger/crm-core';
import type { Home } from './home';
import type { Locale } from './locales';
import ar from './words/ar.json';
import en from './words/en.json';
import ru from './words/ru.json';
import zh from './words/zh.json';

export * from './locales';
export type Words = typeof en;
const WORDS: Record<Locale, Words> = { en, ar, ru, zh };
export const words = (l: Locale): Words => WORDS[l];

/** "AED 2,390,000": an asking price is a round number and reads without its zero cents. */
export function priceText(cents: number, currency: string): string {
  const text = formatMoneyAmount(cents, currency, 'en-US', { style: 'decimal' }).replace(new RegExp(`\\.0{${minorUnitDigits(currency)}}$`), '');
  return `${currency} ${text}`;
}
export const num = (n: number): string => n.toLocaleString('en-US');
export const fill = (s: string, v: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

export function bedroomsLabel(w: Words, n: number | null): string {
  if (n === null) return w.home.office;
  if (n === 0) return w.home.studio;
  // Russian counts 1 / 2–4 / 5+; the other languages have one or many.
  return fill(n === 1 ? w.home.bed1 : n < 5 ? w.home.bedFew : w.home.bedMany, { n });
}
/** "2028 Q3" in the reader's words; anything else as it was written. */
export function handoverText(w: Words, handover: string): string {
  const [, y, q] = /^(\d{4}) Q([1-4])$/.exec(handover) ?? [];
  return y && q ? fill(w.listing.quarter, { q, y }) : handover;
}
export const priceLabel = (w: Words, x: Pick<Home, 'kind' | 'priceCents' | 'currency'>): string => {
  const price = priceText(x.priceCents, x.currency);
  return x.kind === 'rent' ? fill(w.home.perYear, { price }) : price;
};
