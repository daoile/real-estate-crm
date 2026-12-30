/** Priced lines, in integer minor units. English is a line's `label`; the other languages sit beside it. */
import type { FeeLineKind } from './vocab';

/** A text people read. English, Arabic, French and Chinese always; Russian where it was written (English otherwise). */
export interface LocalizedText { en: string; ar: string; fr: string; zh: string; ru?: string }
export const CRM_LOCALES = ['en', 'ar', 'fr', 'zh'] as const;
export type CrmLocale = (typeof CRM_LOCALES)[number];
export type CrmOtherLocale = Exclude<CrmLocale, 'en'>;
export const CRM_OTHER_LOCALES: readonly CrmOtherLocale[] = Object.freeze(CRM_LOCALES.filter((l): l is CrmOtherLocale => l !== 'en'));
export type CrmOfferLineLabels = Partial<Record<CrmOtherLocale, string>>;
export const CRM_OFFER_LINE_LABEL_MAX = 120;

export interface CrmOfferLine {
  kind: FeeLineKind;
  label: string;
  labels?: CrmOfferLineLabels;
  amountCents: number;
}

/** A line's words in a language: that language's when the firm wrote them, else the English. */
export function offerLineLabelIn(l: Pick<CrmOfferLine, 'label' | 'labels'>, locale: string): string {
  const own = (CRM_OTHER_LOCALES as readonly string[]).includes(locale) ? l.labels?.[locale as CrmOtherLocale]?.trim() : undefined;
  return own || l.label;
}
/** Only the languages written; none written: undefined. */
export function offerLineLabelsOf(labels: CrmOfferLineLabels | null | undefined): CrmOfferLineLabels | undefined {
  if (!labels) return undefined;
  const out: CrmOfferLineLabels = {};
  for (const l of CRM_OTHER_LOCALES) {
    const words = labels[l]?.trim();
    if (words) out[l] = words;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A percentage fee: this share (in basis points) of this amount, rounded once. */
export interface FeeBasis { amountCents: number; rateBps: number }
export function basisFeeCents(b: FeeBasis): number {
  return Math.round((b.amountCents * b.rateBps) / 10_000);
}

export interface FeeLine {
  id: string;
  kind: FeeLineKind;
  label: string;
  labels?: CrmOfferLineLabels;
  amountCents: number;
  currency: string;
  basis?: FeeBasis;
  /** Set once the line was asked for: from then on it no longer changes here. */
  requestId?: string;
  /** The VAT on this line, when it is charged on top of the price. */
  vatCents?: number;
}
export function feeLineDueCents(l: Pick<FeeLine, 'amountCents' | 'vatCents'>): number {
  return l.amountCents + (l.vatCents ?? 0);
}

/** One service the firm offers, with its own prices. */
export interface CrmServiceOffer {
  id: string;
  serviceType: string;
  names?: Partial<LocalizedText>;
  feeLines: CrmOfferLine[];
  /** What a customer's choice adds: `key` ties the line to the choice. */
  extras?: Array<CrmOfferLine & { key: string }>;
  currency: string;
  active: boolean;
}
/** A service's offers on sale, in the firm's own order. */
export function activeOffersOfType(offers: readonly CrmServiceOffer[], serviceType: string): CrmServiceOffer[] {
  return offers.filter((o) => o.serviceType === serviceType && o.active);
}
/** The one place an offer's line becomes a record's line. */
export function feeLineOfOfferLine(l: Pick<CrmOfferLine, 'kind' | 'label' | 'labels' | 'amountCents'> & { basis?: FeeBasis }, id: string, currency: string): FeeLine {
  const labels = offerLineLabelsOf(l.labels);
  return { id, kind: l.kind, label: l.label, ...(labels ? { labels } : {}), amountCents: l.basis ? basisFeeCents(l.basis) : l.amountCents, ...(l.basis ? { basis: l.basis } : {}), currency };
}
/** The next free `fl_<n>`: above every number in use, `taken` included, so a line never takes another's id. */
export function nextFeeLineId(lines: ReadonlyArray<Pick<FeeLine, 'id'>>, taken: ReadonlySet<string> = new Set()): string {
  let n = 0;
  for (const l of lines) { const m = /^fl_(\d+)$/.exec(l.id); if (m) n = Math.max(n, Number(m[1])); }
  for (const id of taken) { const m = /^fl_(\d+)$/.exec(id); if (m) n = Math.max(n, Number(m[1])); }
  return `fl_${n + 1}`;
}
