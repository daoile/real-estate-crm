// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the agency earns, while its deals are in SnapLedger. The price and the rate are on the deal there, the invoice and its
 * payment too; the broker's share, the day it is due and a payment marked by hand are this CRM's own and stay here, with the
 * register's line for the deal as it was last read.
 */
import type { CrmStaffLabel, FeeLine, WorkbenchRow } from '@snapledger/crm-core';
import { crmError, dayIn, stripUndefined } from '@snapledger/crm-core/server';
import { commissionLine, commissionSums, type CommissionRow, type DealInvoice, type DealRecord } from '@daoile/property';
import { readAgency } from '../agency';
import type { Crm } from '../runtime';
import type { Caller } from './session';

export const TERMS = 'agency/snapledger/deals';
export const termsPath = (recordId: string) => `${TERMS}/${recordId}`;
export interface TermsDoc {
  shareBps?: number; dueYmd?: string; received?: { ymd: string };
  /** The register's line, and the deal's total it was read with. */
  row?: CommissionRow | null; feesCents?: number; closed?: boolean;
}
interface Asked { id: string; feeLineIds: string[]; amountCents: number; vatCents?: number; currency: string; status: string; paidCents: number; paidAtIso?: string; dueIso?: string; invoiceStatus?: DealInvoice['state']; invoiceNumber?: string; invoiceFailure?: { reason: string } }
export interface FarDeal { record: DealRecord; customer: { id: string; name: string }; staff: CrmStaffLabel[]; paymentRequests?: Asked[]; viewer: { permissions: readonly string[]; actorUid: string } }

const invoiceOf = (v: FarDeal, line: FeeLine | undefined): DealInvoice | undefined => {
  const r = line && v.paymentRequests?.find((x) => x.status !== 'cancelled' && x.feeLineIds.includes(line.id));
  return r ? stripUndefined({ requestId: r.id, state: r.invoiceStatus, number: r.invoiceNumber, totalCents: r.amountCents, vatCents: r.vatCents ?? 0, paidCents: r.paidCents, paid: r.status === 'paid', failure: r.invoiceStatus === 'failed' ? r.invoiceFailure?.reason : undefined }) : undefined;
};
const sumOf = (r: DealRecord) => r.feeLines.reduce((n, l) => n + l.amountCents, 0);

/** The deal as this CRM shows it, and its line of the register written down. */
export async function dealThere<T extends FarDeal>(crm: Pick<Crm, 'db'>, v: T): Promise<T & { brokerShareBps: number; invoice?: DealInvoice }> {
  const at = crm.db.doc(termsPath(v.record.id));
  const [snap, agency] = await Promise.all([at.get<TermsDoc>(), readAgency(crm.db)]);
  const terms = snap.data() ?? {};
  const { record: r } = v;
  const line = commissionLine(r);
  const invoice = invoiceOf(v, line);
  const asked = invoice && v.paymentRequests!.find((x) => x.id === invoice.requestId)!;
  const paidYmd = asked && invoice.paid ? dayIn(agency, new Date(asked.paidAtIso ?? r.updatedAtIso)) : undefined;
  const received = invoice ? paidYmd : terms.received?.ymd;
  const shareBps = terms.shareBps ?? agency.brokerShareBps;
  const dueYmd = terms.dueYmd ?? asked?.dueIso?.slice(0, 10);
  const sums = line?.basis && r.status !== 'cancelled' ? commissionSums(line.basis.amountCents, line.basis.rateBps, shareBps) : null;
  const row: CommissionRow | null = sums && stripUndefined({
    ...sums, recordId: r.id, customerName: v.customer.name, items: r.items ?? [], serviceType: r.serviceType, brokerUid: r.assigneeUid, broker: v.staff.find((s) => s.uid === r.assigneeUid)?.label ?? '', currency: r.currency, dueYmd, receivedYmd: received,
  });
  const next: TermsDoc = { ...terms, row, feesCents: sumOf(r), closed: r.status === 'completed' || r.status === 'cancelled' };
  if (JSON.stringify([terms.row, terms.feesCents, terms.closed]) !== JSON.stringify([next.row, next.feesCents, next.closed])) await at.set({ ...next });
  const commission = { shareBps, ...(dueYmd ? { dueYmd } : {}), ...(received ? { received: { ymd: received, amountCents: sums?.commissionCents ?? 0, byUid: '', atIso: '' } } : {}) };
  return { ...v, record: { ...r, commission }, brokerShareBps: agency.brokerShareBps, ...(invoice ? { invoice } : {}) };
}
export const readDeal = async (crm: Pick<Crm, 'db'>, caller: Caller, recordId: string) => dealThere(crm, await caller.view<FarDeal>({ view: 'record', recordId }));

/** Every deal whose price is agreed. A deal is read again only when its total, its state or its payment is not as it was last seen. */
export async function registerThere(crm: Pick<Crm, 'db'>, caller: Caller): Promise<{ rows: CommissionRow[]; viewer: { permissions: readonly string[] } }> {
  const [work, asked, kept] = await Promise.all([
    caller.view<{ rows: WorkbenchRow[]; staff: CrmStaffLabel[] }>({ view: 'workbench', filter: 'all' }),
    caller.view<{ payments: Array<{ recordId: string; status: string }>; viewer: { permissions: readonly string[] } }>({ view: 'payments' }),
    crm.db.collection<TermsDoc>(TERMS).get(),
  ]);
  if (!asked.viewer.permissions.includes('crm.payments')) throw crmError('forbidden', 'no_access:crm.payments');
  const open = new Map(work.rows.map((r) => [r.recordId, r]));
  const requests = new Map<string, string>();
  for (const p of asked.payments) if (p.status !== 'cancelled') requests.set(p.recordId, p.status);
  const terms = new Map(kept.docs.map((d) => [d.id, d.data()!]));
  const old = [...new Set([...open.keys(), ...terms.keys()])].filter((id) => {
    const t = terms.get(id);
    const w = open.get(id);
    if (!t || t.row === undefined) return !!w?.feesCents || !!t;
    return (w ? (w.feesCents ?? 0) !== t.feesCents : !t.closed) || (!!t.row && requests.get(id) === 'paid' && !t.row.receivedYmd);
  });
  // One after the other, so that the person's allowance of calls lasts; what was read stays read when it does not.
  for (const id of old) {
    const { record } = await readDeal(crm, caller, id);
    terms.set(record.id, (await crm.db.doc(termsPath(id)).get<TermsDoc>()).data()!);
  }
  const label = new Map(work.staff.map((s) => [s.uid, s.label]));
  const rows = [...terms.entries()].flatMap(([id, { row }]) => {
    const w = open.get(id);
    return row ? [{ ...row, ...(w ? { customerName: w.customerName, items: w.items ?? [], broker: w.assigneeUid ? label.get(w.assigneeUid) ?? '' : '' } : {}) }] : [];
  });
  return { rows, viewer: asked.viewer };
}

export async function setCommissionThere(crm: Pick<Crm, 'db'>, caller: Caller, input: { recordId: string; priceCents: number; rateBps: number; shareBps?: number; dueYmd?: string | null; revision?: number }): Promise<{ ok: true }> {
  const v = await readDeal(crm, caller, input.recordId);
  if (!v.viewer.permissions.includes('crm.payments')) throw crmError('forbidden', 'no_access:crm.payments');
  if (input.priceCents <= 0) throw crmError('invalid_argument', 'amount_invalid');
  if (input.rateBps < 1) throw crmError('invalid_argument', 'rate_invalid');
  const was = commissionLine(v.record);
  if (was?.basis?.amountCents !== input.priceCents || was.basis.rateBps !== input.rateBps) {
    if (was?.requestId) throw crmError('failed_precondition', 'commission_invoiced', 'Its invoice is out');
    const mine = { ...(was ? { id: was.id } : {}), kind: 'service_fee', label: was?.label ?? `Commission${v.record.items?.[0] ? `, ${v.record.items[0]}` : ''}`, amountCents: 0, basis: { amountCents: input.priceCents, rateBps: input.rateBps } };
    const others = v.record.feeLines.filter((l) => !l.requestId && l.id !== was?.id).map(({ id, kind, label, labels, amountCents, basis }) => stripUndefined({ id, kind, label, labels, amountCents, basis }));
    await caller.command({ command: 'editFees', recordId: input.recordId, feeLines: [mine, ...others], ...(input.revision === undefined ? {} : { revision: input.revision }) });
  }
  await keep(crm, input.recordId, (t) => {
    if (input.shareBps !== undefined) t.shareBps = input.shareBps;
    if (input.dueYmd) t.dueYmd = input.dueYmd; else if (input.dueYmd === null) delete t.dueYmd;
  });
  await readDeal(crm, caller, input.recordId);
  return { ok: true };
}
async function keep(crm: Pick<Crm, 'db'>, recordId: string, change: (t: TermsDoc) => void): Promise<void> {
  const ref = crm.db.doc(termsPath(recordId));
  await crm.db.runTransaction(async (tx) => { const t = { ...((await tx.get<TermsDoc>(ref)).data() ?? {}) }; change(t); tx.set(ref, t); });
}
/** Without an invoice in SnapLedger a payment is still marked by hand; with one, SnapLedger's books say when it came in. */
export async function markCommissionThere(crm: Pick<Crm, 'db'>, caller: Caller, input: { recordId: string; received: boolean; ymd?: string }): Promise<{ ok: true }> {
  const v = await readDeal(crm, caller, input.recordId);
  if (!v.viewer.permissions.includes('crm.payments')) throw crmError('forbidden', 'no_access:crm.payments');
  if (!commissionLine(v.record)) throw crmError('failed_precondition', 'commission_missing');
  if (v.invoice) throw crmError('failed_precondition', 'commission_invoiced');
  const ymd = input.ymd ?? dayIn(await readAgency(crm.db), new Date());
  await keep(crm, input.recordId, (t) => { if (input.received) t.received = { ymd }; else delete t.received; });
  await readDeal(crm, caller, input.recordId);
  return { ok: true };
}
/** The commission's invoice, made and posted in SnapLedger. Pressed twice: the one that is there. */
export async function invoiceCommission(crm: Pick<Crm, 'db'>, caller: Caller, input: { recordId: string }): Promise<{ ok: true }> {
  const v = await readDeal(crm, caller, input.recordId);
  const line = commissionLine(v.record);
  if (!line) throw crmError('failed_precondition', 'commission_missing');
  if (v.invoice?.state === 'failed') await caller.command({ command: 'issueRequestInvoice', requestId: v.invoice.requestId });
  else if (!v.invoice) {
    const before = v.paymentRequests?.filter((r) => r.feeLineIds.includes(line.id)).length ?? 0;
    await caller.command({ command: 'requestPayment', recordId: input.recordId, feeLineIds: [line.id], idempotencyKey: `commission-${line.id}-${before}`, ...(v.record.commission?.dueYmd ? { dueIso: v.record.commission.dueYmd } : {}) });
  }
  await readDeal(crm, caller, input.recordId);
  return { ok: true };
}
