// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the agency earns on a deal: a share of the price agreed, part of it the broker's. The price and the rate sit on the
 * deal's fee line (`basis`); the broker's share, the day it is due and whether it came in sit beside it. All amounts are whole
 * minor units of the deal's currency; a share is rounded once, and the agency has the rest, so the two always add up.
 */
import { basisFeeCents, minorUnitsToFixed, type CrmRecord, type FeeLine } from '@snapledger/crm-core';

export interface DealCommission {
  /** The broker's part of the commission, in basis points. */
  shareBps: number;
  /** YYYY-MM-DD, on the agency's calendar. */
  dueYmd?: string;
  received?: { ymd: string; amountCents: number; byUid: string; atIso: string };
}
export type DealRecord = CrmRecord & { commission?: DealCommission };

export const DEFAULT_BROKER_SHARE_BPS = 5000;
/** What a new commission starts with, until somebody writes another rate. */
export const usualRateBps = (serviceType: string): number => (serviceType === 'rental' ? 500 : 200);

export const commissionLine = (r: Pick<CrmRecord, 'feeLines'>): FeeLine | undefined => r.feeLines.find((l) => l.basis);

export interface CommissionSums { priceCents: number; rateBps: number; commissionCents: number; brokerCents: number; agencyCents: number; shareBps: number }
export function commissionSums(priceCents: number, rateBps: number, shareBps: number): CommissionSums {
  const commissionCents = basisFeeCents({ amountCents: priceCents, rateBps });
  const brokerCents = basisFeeCents({ amountCents: commissionCents, rateBps: shareBps });
  return { priceCents, rateBps, commissionCents, brokerCents, agencyCents: commissionCents - brokerCents, shareBps };
}
/** A deal's commission; null before the price is agreed. */
export function dealCommission(r: DealRecord, usualShareBps = DEFAULT_BROKER_SHARE_BPS): CommissionSums | null {
  const basis = commissionLine(r)?.basis;
  return basis ? commissionSums(basis.amountCents, basis.rateBps, r.commission?.shareBps ?? usualShareBps) : null;
}

/** The commission's invoice, once the deals are kept in SnapLedger: made, posted and paid there. */
export interface DealInvoice { requestId: string; state?: 'pending' | 'issued' | 'failed'; number?: string; /** With its VAT. */ totalCents: number; vatCents: number; paidCents: number; paid: boolean; /** Why it could not be made. */ failure?: string }

/** One line of the register. */
export interface CommissionRow extends CommissionSums {
  recordId: string;
  customerName: string;
  items: string[];
  serviceType: string;
  brokerUid?: string;
  broker: string;
  currency: string;
  dueYmd?: string;
  receivedYmd?: string;
}
export interface CommissionTotals { currency: string; deals: number; commissionCents: number; brokerCents: number; agencyCents: number; receivedCents: number }
/** The sums of the rows, a line for every currency: amounts of two currencies are never added up. */
export function totalsOf(rows: readonly CommissionRow[]): CommissionTotals[] {
  const by = new Map<string, CommissionTotals>();
  for (const r of rows) {
    const t = by.get(r.currency) ?? { currency: r.currency, deals: 0, commissionCents: 0, brokerCents: 0, agencyCents: 0, receivedCents: 0 };
    t.deals += 1; t.commissionCents += r.commissionCents; t.brokerCents += r.brokerCents; t.agencyCents += r.agencyCents;
    if (r.receivedYmd) t.receivedCents += r.commissionCents;
    by.set(r.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/** A cell a spreadsheet reads as text: quoted, and one that starts like a formula cannot run as one. */
const cell = (v: string): string => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
export const COMMISSION_COLUMNS = ['deal', 'customer', 'listing', 'service', 'broker', 'currency', 'price', 'rate_percent', 'commission', 'broker_share_percent', 'broker', 'agency', 'due', 'received'] as const;
/** The register as a CSV file (UTF-8 with its mark, so that a spreadsheet reads every language). */
export function commissionCsv(rows: readonly CommissionRow[], heads: readonly string[]): string {
  const lines = rows.map((r) => {
    const m = (cents: number) => minorUnitsToFixed(cents, r.currency);
    return [
      cell(r.recordId), cell(r.customerName), cell(r.items.join(', ')), cell(r.serviceType), cell(r.broker), cell(r.currency), m(r.priceCents), String(r.rateBps / 100), m(r.commissionCents),
      String(r.shareBps / 100), m(r.brokerCents), m(r.agencyCents), r.dueYmd ?? '', r.receivedYmd ?? '',
    ].join(',');
  });
  return `﻿${[heads.map(cell).join(','), ...lines].join('\r\n')}\r\n`;
}
