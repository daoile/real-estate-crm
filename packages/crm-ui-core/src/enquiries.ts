/**
 * Following an enquiry up on a screen: what waits, the ways to reach the person, the days
 * offered, and the one press that says what came of it. Pure; the server decides every write again.
 */
import {
  enquiryStageOf,
  type ContactWay, type EnquiryLostReason, type EnquiryStage,
} from '@snapledger/crm-core';
import type { EnquiryRow, FollowUpView, OfficeCommand } from './views';
import { parseAmountInput } from './logic';

const URGENCY = { late: 0, overdue: 1, waiting: 2, due: 3 } as const;
/** What asks for somebody now, the most pressing first; the longest wait before the shorter. */
export function enquiriesToDo(rows: readonly EnquiryRow[]): EnquiryRow[] {
  const since = (e: EnquiryRow) => (e.attention === 'waiting' || e.attention === 'late' ? e.waitingSinceIso : e.nextContactYmd) ?? '';
  return rows.filter((e) => e.attention).sort((a, b) => URGENCY[a.attention!] - URGENCY[b.attention!] || since(a).localeCompare(since(b)));
}

/** WhatsApp and the phone, on the number however it was typed; none: no number was left. */
export function enquiryPhone(e: Pick<EnquiryRow, 'phone' | 'contactKeys' | 'frontDesk'>): { whatsapp: string; tel: string } | null {
  const known = e.contactKeys?.find((k) => k.startsWith('tel:+'))?.slice(4);
  const typed = known ?? e.phone ?? '';
  const digits = typed.replace(/\D/g, '');
  if (digits.length < 7) return null;
  // wa.me takes a full international number only; a local one can still be called.
  return { whatsapp: known || typed.trim().startsWith('+') ? `https://wa.me/${digits}` : '', tel: `tel:${typed.replace(/[^\d+]/g, '')}` };
}

const plusDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10); // utc-safe: a calendar day plus some
/** The days one press offers, from the firm's own today. */
export const nextContactDays = (today: string): ReadonlyArray<{ id: 'tomorrow' | 'threeDays' | 'nextWeek'; ymd: string }> =>
  [{ id: 'tomorrow', ymd: plusDays(today, 1) }, { id: 'threeDays', ymd: plusDays(today, 3) }, { id: 'nextWeek', ymd: plusDays(today, 7) }];

/** The stages a person may say by hand, in order: a deal is won by opening it. */
export const stagesByHand = (rules: Pick<FollowUpView, 'stages'>): EnquiryStage[] =>
  (['talking', 'meeting', 'quoted', 'lost'] as const).filter((s) => s === 'talking' || s === 'lost' || !!rules.stages[s]);

export interface FollowUpDraft {
  contacted: ContactWay | null;
  stage: EnquiryStage;
  lostReason: EnquiryLostReason | null;
  /** '' = no day. */
  day: string;
  offer: string;
  note: string;
}
export function followUpDraft(e: EnquiryRow, contacted: ContactWay | null, rules: Pick<FollowUpView, 'today' | 'currency'>, amountText: (cents: number) => string): FollowUpDraft {
  const stage = enquiryStageOf(e);
  return {
    contacted, stage: stage === 'new' || stage === 'lost' ? 'talking' : stage, lostReason: null,
    day: e.nextContactYmd && e.nextContactYmd > rules.today ? e.nextContactYmd : '', offer: e.quoteCents === undefined ? '' : amountText(e.quoteCents), note: '',
  };
}
export type FollowUpProblem = 'lostReason' | 'day' | 'offer';
/** The press, or what is still missing. */
export function followUpCommandOf(e: EnquiryRow, d: FollowUpDraft, rules: Pick<FollowUpView, 'today' | 'currency'>): { command: Extract<OfficeCommand, { command: 'enquiryFollowUp' }> } | { problem: FollowUpProblem } {
  const lost = d.stage === 'lost';
  if (lost && !d.lostReason) return { problem: 'lostReason' };
  if (!lost && d.day && d.day < rules.today) return { problem: 'day' };
  const offer = d.offer.trim() ? parseAmountInput(d.offer, rules.currency) : -1;
  if (offer === null) return { problem: 'offer' };
  const changedOffer = offer !== (e.quoteCents ?? -1);
  return {
    command: {
      command: 'enquiryFollowUp', enquiryId: e.id, stage: d.stage,
      ...(d.contacted ? { contacted: d.contacted } : {}), ...(lost ? { lostReason: d.lostReason! } : { nextContactYmd: d.day }),
      ...(changedOffer ? { quoteCents: offer } : {}), ...(d.note.trim() ? { note: d.note.trim() } : {}),
    },
  };
}
