// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a property agency does with a deal beyond the core: opened from an enquiry, and what it earns. */
import { customerNameOf, feeLineOfOfferLine, nextFeeLineId, type CoreCustomer, type CrmRecord, type FeeLineKind } from '@snapledger/crm-core';
import {
  assertCrmPermission, corePaths, crmError, dayIn, hasCrmPermission, keyedId, markEnquiryConverted, mutateRecord, readEnquiryFor, readItem, type CoreContext, type CrmDatabase, type StaffActor,
} from '@snapledger/crm-core/server';
import { commissionLine, commissionSums, dealCommission, type CommissionRow, type DealRecord } from '@daoile/property';
import { firmSettings, followUpOf, placeOf, readAgency } from './agency';
import { records } from './crm';

const now = (ctx?: CoreContext): Date => ctx?.now?.() ?? new Date();

/** The person as a customer: the one with this e-mail or this number, or a new one. */
async function customerFor(db: CrmDatabase, firm: string, p: { name: string; email?: string; phone?: string; companyName?: string }, atIso: string): Promise<string> {
  const email = p.email?.trim().toLowerCase() || undefined;
  const phone = p.phone?.trim() || undefined;
  if (!email && !phone) throw crmError('invalid_argument', 'enquiry_contact', 'A phone number or an e-mail address');
  const rules = await followUpOf(db, firm, await firmSettings(db));
  const phoneKey = phone ? rules?.phoneKey(phone) ?? null : null;
  const find = async (field: string, value: string) => (await db.collection<CoreCustomer>(corePaths.customers(firm)).where(field, '==', value).limit(1).get()).docs[0]?.id;
  const known = (email && (await find('email', email))) || (phoneKey && (await find('phoneKey', phoneKey)));
  if (known) return known;
  const id = keyedId('cus', firm, email ?? phoneKey ?? phone!);
  const row = { id, displayName: p.companyName?.trim() || p.name.trim(), legalName: p.companyName?.trim() || p.name.trim(), contactPerson: p.name.trim(), ...(email ? { email } : {}), ...(phone ? { phone } : {}), ...(phoneKey ? { phoneKey } : {}), status: 'active', createdAtIso: atIso };
  await db.runTransaction(async (tx) => { const ref = db.doc(corePaths.customer(firm, id)); if (!(await tx.get(ref)).exists) tx.set(ref, row); });
  return id;
}

export interface OpenDealInput {
  customerId?: string;
  newCustomer?: { name: string; email?: string; phone?: string; companyName?: string };
  serviceType: string; offerId?: string; answers?: Record<string, unknown>; assigneeUid?: string; enquiryId?: string; idempotencyKey?: string;
  feeLines?: Array<{ kind: FeeLineKind; label: string; amountCents: number }>;
}
/** A deal, from an enquiry or on its own: whoever has the enquiry has the deal, and it is about the same listings. */
export async function openDeal(db: CrmDatabase, actor: StaffActor, input: OpenDealInput, ctx?: CoreContext): Promise<{ recordId: string; customerId: string }> {
  assertCrmPermission(actor, 'crm.edit');
  const at = now(ctx);
  const enquiry = input.enquiryId ? await readEnquiryFor(db, actor, input.enquiryId, followUpOf) : null;
  // Pressed twice: the deal it became.
  if (enquiry?.state === 'converted' && enquiry.recordId && enquiry.customerId) return { recordId: enquiry.recordId, customerId: enquiry.customerId };
  const customerId = input.customerId ?? (input.newCustomer ? await customerFor(db, actor.cspUid, input.newCustomer, at.toISOString()) : undefined);
  if (!customerId) throw crmError('invalid_argument', 'customer_required');
  const settings = await firmSettings(db);
  const items = (await Promise.all((enquiry?.items ?? []).slice(0, 5).map((r) => readItem(db, actor.cspUid, r)))).flatMap((i) => (i ? [i] : []));
  const mayHave = (uid?: string) => (uid && (uid === actor.cspUid || settings.staff.some((s) => s.uid === uid && s.role)) ? uid : undefined);
  const assigneeUid = input.assigneeUid ?? mayHave(enquiry?.ownerUid) ?? mayHave(items[0]?.assigneeUid) ?? (actor.seat === 'staff' ? actor.actorUid : undefined);
  const rec = await records.createServiceRecordCore(db, actor, {
    customerId, serviceType: input.serviceType, offerId: input.offerId, answers: input.answers, idempotencyKey: input.idempotencyKey,
    ...(items.length ? { items: items.map((i) => i.ref) } : {}), ...(assigneeUid ? { assigneeUid } : {}),
  }, ctx, { unpriced: { currency: (await readAgency(db)).currency } });
  if (input.feeLines?.length && !rec.feeLines.length) {
    await mutateRecord<DealRecord>(db, actor, rec.id, { at }, (r) => { r.feeLines = input.feeLines!.map((l, i) => feeLineOfOfferLine(l, `fl_${i + 1}`, r.currency)); return { events: [] }; });
  }
  if (enquiry) await markEnquiryConverted(db, actor.cspUid, enquiry.id, rec.id, customerId, at.getTime());
  return { recordId: rec.id, customerId };
}

// ── What it earns ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface CommissionInput { recordId: string; priceCents: number; rateBps: number; shareBps?: number; dueYmd?: string | null; revision?: number }
/** The price agreed, the rate, the day it is due: whoever works on the deal. The broker's share: whoever handles payments. */
export async function setCommission(db: CrmDatabase, actor: StaffActor, input: CommissionInput, ctx?: CoreContext): Promise<DealRecord> {
  if (!hasCrmPermission(actor, 'crm.payments')) assertCrmPermission(actor, 'crm.edit');
  const at = now(ctx);
  const agency = await readAgency(db);
  if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) throw crmError('invalid_argument', 'amount_invalid');
  if (!Number.isInteger(input.rateBps) || input.rateBps < 1 || input.rateBps > 10_000) throw crmError('invalid_argument', 'rate_invalid');
  if (input.shareBps !== undefined && (!Number.isInteger(input.shareBps) || input.shareBps < 0 || input.shareBps > 10_000)) throw crmError('invalid_argument', 'rate_invalid');
  return mutateRecord<DealRecord>(db, actor, input.recordId, { revision: input.revision, at }, (rec) => {
    if (rec.status === 'cancelled') throw crmError('failed_precondition', 'record_closed');
    if (rec.commission?.received) throw crmError('failed_precondition', 'commission_received', 'It came in already');
    const shareBps = input.shareBps ?? rec.commission?.shareBps ?? agency.brokerShareBps;
    if (shareBps !== (rec.commission?.shareBps ?? agency.brokerShareBps)) assertCrmPermission(actor, 'crm.payments');
    const was = commissionLine(rec);
    const line = feeLineOfOfferLine({ kind: 'service_fee', label: `Commission${rec.items?.[0] ? `, ${rec.items[0]}` : ''}`, amountCents: 0, basis: { amountCents: input.priceCents, rateBps: input.rateBps } }, was?.id ?? nextFeeLineId(rec.feeLines), rec.currency);
    rec.feeLines = was ? rec.feeLines.map((l) => (l.id === was.id ? line : l)) : [line, ...rec.feeLines];
    const dueYmd = input.dueYmd === undefined ? rec.commission?.dueYmd : input.dueYmd ?? undefined;
    rec.commission = { shareBps, ...(dueYmd ? { dueYmd } : {}) };
    const s = commissionSums(input.priceCents, input.rateBps, shareBps);
    return { events: [{ kind: 'commission_set', detail: { priceCents: s.priceCents, rateBps: s.rateBps, commissionCents: s.commissionCents, currency: rec.currency } }] };
  });
}

/** Money seen on the agency's account: marked by hand, and taken back if that was a mistake. */
export async function markCommission(db: CrmDatabase, actor: StaffActor, input: { recordId: string; received: boolean; ymd?: string; revision?: number }, ctx?: CoreContext): Promise<DealRecord> {
  assertCrmPermission(actor, 'crm.payments');
  const at = now(ctx);
  const place = await placeOf(db, await firmSettings(db));
  return mutateRecord<DealRecord>(db, actor, input.recordId, { revision: input.revision, at }, (rec) => {
    const s = dealCommission(rec);
    if (!s || !rec.commission) throw crmError('failed_precondition', 'commission_missing', 'Set the price and the rate first');
    if (rec.status === 'cancelled') throw crmError('failed_precondition', 'record_closed');
    if (!!rec.commission.received === input.received) return { events: [] };
    const { received: _was, ...rest } = rec.commission;
    rec.commission = input.received ? { ...rest, received: { ymd: input.ymd ?? dayIn(place, at), amountCents: s.commissionCents, byUid: actor.actorUid, atIso: at.toISOString() } } : rest;
    rec.paidCents = input.received ? s.commissionCents : 0;
    return { events: [{ kind: input.received ? 'commission_received' : 'commission_reopened', detail: { amountCents: s.commissionCents, currency: rec.currency } }] };
  });
}

/** Every deal whose price is agreed, the ones still to come in first. */
export async function commissionRegister(db: CrmDatabase, actor: StaffActor, ownerName: string): Promise<CommissionRow[]> {
  assertCrmPermission(actor, 'crm.payments');
  const [settings, agency, recs, people] = await Promise.all([
    firmSettings(db), readAgency(db),
    db.collection<DealRecord>(corePaths.records(actor.cspUid)).get(), db.collection<CoreCustomer>(corePaths.customers(actor.cspUid)).get(),
  ]);
  const names = new Map(people.docs.map((d) => [d.id, customerNameOf(d.data(), d.id)]));
  const broker = (uid?: string) => (!uid ? '' : uid === actor.cspUid ? ownerName : settings.staff.find((s) => s.uid === uid)?.label ?? '');
  return recs.docs.flatMap((d): CommissionRow[] => {
    const r = d.data()!;
    const s = r.status === 'cancelled' ? null : dealCommission(r, agency.brokerShareBps);
    return s ? [{
      ...s, recordId: r.id, customerName: names.get(r.customerId) ?? r.customerId, items: r.items ?? [], serviceType: r.serviceType, broker: broker(r.assigneeUid), currency: r.currency,
      ...(r.assigneeUid ? { brokerUid: r.assigneeUid } : {}), ...(r.commission?.dueYmd ? { dueYmd: r.commission.dueYmd } : {}), ...(r.commission?.received ? { receivedYmd: r.commission.received.ymd } : {}),
    }] : [];
  }).sort((a, b) => Number(!!a.receivedYmd) - Number(!!b.receivedYmd) || (a.dueYmd ?? '9').localeCompare(b.dueYmd ?? '9') || (b.receivedYmd ?? '').localeCompare(a.receivedYmd ?? '') || a.recordId.localeCompare(b.recordId));
}
export type { CrmRecord };
