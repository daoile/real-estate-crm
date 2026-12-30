/**
 * Staff change a record's fees: the lines NOT asked for yet may be changed, added or removed. A line a payment request asks
 * for is the request's: it is refused (`fee_line_requested`) until the request is cancelled. The timeline keeps one entry:
 * who changed the fees, from what total to what. Amounts are integer minor units in the record's currency.
 */
import { basisFeeCents, feeLineDueCents, nextFeeLineId, offerLineLabelsOf, type CrmOfferLineLabels, type FeeBasis, type FeeLine } from '../fees';
import type { CrmRecord } from '../records';
import type { FeeLineKind } from '../vocab';
import { assertCrmPermission, type Actor } from './actor';
import type { CrmDatabase } from './db';
import { mutateRecord, nowOf, type CoreContext } from './engine';
import { crmError } from './errors';

/** One line as staff want it: an `id` of a line not asked for yet keeps that line; none adds one. */
export interface EditedFeeLine {
  id?: string;
  kind: FeeLineKind;
  label: string;
  labels?: CrmOfferLineLabels;
  amountCents: number;
  /** A percentage: the amount is worked out from it here. */
  basis?: FeeBasis;
}

const sameLine = (a: FeeLine, b: FeeLine): boolean =>
  a.kind === b.kind && a.label === b.label && a.amountCents === b.amountCents && JSON.stringify(a.labels ?? null) === JSON.stringify(b.labels ?? null)
  && a.basis?.amountCents === b.basis?.amountCents && a.basis?.rateBps === b.basis?.rateBps;

/** Σ what the record's lines are due (a requested line with its VAT) — the total staff and the customer both see. */
const totalOf = (lines: readonly FeeLine[]): number => lines.reduce((n, l) => n + feeLineDueCents(l), 0);

/**
 * The record's fee lines after the edit: the requested lines as they were (in their place), then the unrequested ones as
 * `wanted` lists them. Pure; throws the command's refusals.
 */
export function editedFeeLines(rec: Pick<CrmRecord, 'feeLines' | 'currency'>, wanted: readonly EditedFeeLine[]): FeeLine[] {
  const byId = new Map(rec.feeLines.map((l) => [l.id, l]));
  const seen = new Set<string>();
  for (const w of wanted) {
    if (w.id === undefined) continue;
    const l = byId.get(w.id);
    if (!l) throw crmError('invalid_argument', 'fee_line_unknown', w.id);
    if (l.requestId) throw crmError('failed_precondition', 'fee_line_requested', `${l.label} is already asked for — cancel the request first`);
    if (seen.has(w.id)) throw crmError('invalid_argument', 'fee_line_duplicate', w.id);
    seen.add(w.id);
  }
  for (const w of wanted) {
    if (!Number.isInteger(w.amountCents) || w.amountCents < 0) throw crmError('invalid_argument', 'amount_invalid', 'A whole amount in minor units, zero or more');
  }
  const kept = rec.feeLines.filter((l) => !!l.requestId);
  const handed = new Set<string>();
  const edited = wanted.map((w): FeeLine => {
    const id = w.id ?? nextFeeLineId(rec.feeLines, handed);
    handed.add(id);
    const labels = offerLineLabelsOf(w.labels);
    return { id, kind: w.kind, label: w.label.trim(), ...(labels ? { labels } : {}), amountCents: w.basis ? basisFeeCents(w.basis) : w.amountCents, ...(w.basis ? { basis: w.basis } : {}), currency: rec.currency };
  });
  return [...kept, ...edited];
}

/** Staff with the payments permission, on an application still open. */
export async function editFeesCore<R extends CrmRecord = CrmRecord>(
  db: CrmDatabase, actor: Actor, input: { recordId: string; feeLines: EditedFeeLine[]; revision?: number }, ctx?: CoreContext,
): Promise<R> {
  if (actor.side !== 'staff') throw crmError('forbidden', 'staff_only');
  assertCrmPermission(actor, 'crm.payments');
  if (input.feeLines.length > 20) throw crmError('invalid_argument', 'fee_lines_too_many', 'Up to 20 fee lines');
  const at = nowOf(ctx);
  return mutateRecord<R>(db, actor, input.recordId, { revision: input.revision, at }, (rec) => {
    if (rec.status === 'completed' || rec.status === 'cancelled') throw crmError('failed_precondition', 'record_closed');
    const before = rec.feeLines;
    const after = editedFeeLines(rec, input.feeLines);
    const beforeOpen = before.filter((l) => !l.requestId);
    const afterOpen = after.filter((l) => !l.requestId);
    const removed = beforeOpen.filter((l) => !afterOpen.some((x) => x.id === l.id)).length;
    const added = afterOpen.filter((l) => !beforeOpen.some((x) => x.id === l.id)).length;
    const changed = afterOpen.filter((l) => { const b = beforeOpen.find((x) => x.id === l.id); return !!b && !sameLine(b, l); }).length;
    const moved = afterOpen.map((l) => l.id).join() !== beforeOpen.map((l) => l.id).join();
    if (!removed && !added && !changed && !moved) return { events: [] };
    rec.feeLines = after;
    return {
      events: [{
        kind: 'fees_edited',
        detail: { fromCents: totalOf(before), toCents: totalOf(after), currency: rec.currency, added, removed, changed },
      }],
    };
  });
}
