// SPDX-License-Identifier: AGPL-3.0-or-later
/** The agency itself: its name, its look, where it works. Everything here is typed on the settings page, never in code. */
import type { CatalogueText } from '@snapledger/crm-core';
import { DEFAULT_BROKER_SHARE_BPS } from './commission';

export interface Agency {
  name: string;
  /** One colour for buttons and links, `#rrggbb`. */
  colour: string;
  /** Uploaded, with a number that changes with it. */
  logo?: { contentType: 'image/png' | 'image/jpeg' | 'image/webp'; version: number };
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  /** The front page's big line and the one under it, and the About page, by language. Left empty, the website's own words stand there. */
  headline?: CatalogueText;
  intro?: CatalogueText;
  about?: CatalogueText;
  /** What prices are in, where its day begins, and the country a local phone number belongs to ("971"). */
  currency: string;
  timeZone: string;
  callingCode: string;
  brokerShareBps: number;
  /** The fictional agency the CRM comes with; goes away with the first change of name. */
  sample?: true;
  /** The listings it comes with, by reference. */
  sampleRefs?: string[];
  updatedAtIso: string;
}
export const SAMPLE_AGENCY: Omit<Agency, 'updatedAtIso'> = {
  name: 'Marlow & Reef', colour: '#c93f24', currency: 'AED', timeZone: 'Asia/Dubai', callingCode: '971', brokerShareBps: DEFAULT_BROKER_SHARE_BPS, sample: true,
};
/** As much of it as anybody may see: the website and the sign-in page read this. */
export type PublicAgency = Omit<Agency, 'brokerShareBps' | 'updatedAtIso'>;
export function publicAgency({ brokerShareBps: _b, updatedAtIso: _u, ...open }: Agency): PublicAgency { return open; }

/** One number however it was typed: +971501234567; null when it is not a phone number. */
export function phoneKeyOf(raw: string, callingCode: string): string | null {
  const typed = raw.trim();
  const digits = typed.replace(/\D/g, '');
  const full = typed.startsWith('+') ? digits : digits.startsWith('00') ? digits.slice(2) : digits.startsWith('0') ? callingCode + digits.slice(1) : digits.length > 9 ? digits : callingCode + digits;
  return digits.length >= 7 && full.length >= 8 && full.length <= 15 ? `+${full}` : null;
}
