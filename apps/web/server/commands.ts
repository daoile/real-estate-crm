// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the office does: one command a press. The person's right to it is checked inside each. */
import { z } from 'zod';
import {
  APPOINTMENT_STATUSES, CATALOGUE_ITEM_STATUSES, CONTACT_WAYS, CRM_ASSIGNABLE_ROLES, ENQUIRY_LOST_REASONS, ENQUIRY_STAGES, FEE_LINE_KINDS, type CatalogueText,
} from '@snapledger/crm-core';
import {
  appointmentSetStatusCore, assertCrmPermission, cancelDocumentRequestCore, cataloguePhotosCore, closeDocumentItemCore, corePaths, createDocumentRequestCore, crmError, enquiryAddCore, enquiryCloseCore,
  linkItemsCore, markRecordReadCore, postRecordMessageCore, reviewDocumentItemCore, teamDeclineCore, teamInviteCancelCore, teamInviteResendCore, type StaffActor,
} from '@snapledger/crm-core/server';
import type { Agency } from '@daoile/property';
import { AGENCY_PATH, FIRM, firmSettings, followUpOf, readAgency } from './agency';
import { appointments, catalogue, followUps, records, teamWith } from './crm';
import { markCommission, openDeal, setCommission } from './deals';
import { assertNotSuspended, letBackIn, passwordLink, suspendPerson } from './people';
import type { Crm } from './runtime';
import { removeSamples } from './seed';

const id = z.string().min(1).max(200).regex(/^[^/]+$/);
const text = (max: number) => z.string().max(max);
const ymd = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const money = z.number().int().min(0).max(1e15);
const bps = z.number().int().min(0).max(10_000);
const revision = z.number().int().min(0).optional();
const words = z.object({ en: text(8000) }).catchall(text(8000)) as unknown as z.ZodType<CatalogueText>;
const answers = z.record(text(100), z.unknown());
const key = text(200).min(1).optional();
const role = z.enum(CRM_ASSIGNABLE_ROLES);
const c = <N extends string, S extends z.ZodRawShape>(command: N, shape: S) => z.object({ command: z.literal(command), ...shape });
const step = { recordId: id, stepId: id };
const agencyText = z.object({ en: text(4000).optional(), ar: text(4000).optional(), ru: text(4000).optional(), zh: text(4000).optional() }).optional();

export const commandRequest = z.discriminatedUnion('command', [
  c('createRecord', { customerId: id, serviceType: id, offerId: id.optional(), assigneeUid: id.optional(), idempotencyKey: key }),
  c('openRecord', {
    customerId: id.optional(), newCustomer: z.object({ name: text(200).trim().min(1), email: text(200).optional(), phone: text(60).optional(), companyName: text(200).optional() }).optional(),
    serviceType: id, offerId: id.optional(), answers: answers.optional(), assigneeUid: id.optional(), enquiryId: id.optional(), idempotencyKey: key,
    feeLines: z.array(z.object({ kind: z.enum(FEE_LINE_KINDS), label: text(200).min(1), amountCents: money })).max(20).optional(),
  }),
  c('updateAnswers', { recordId: id, answers, revision }),
  c('completeStep', { ...step, revision }), c('skipStep', { ...step, revision }),
  c('reviewStep', { ...step, decision: z.enum(['approve', 'reject']), reason: text(1000).optional(), revision }),
  c('chooseOption', { ...step, choiceId: id }), c('confirmExternal', step),
  c('assign', { recordId: id, assigneeUid: id.nullable() }),
  c('linkItems', { recordId: id, items: z.array(id).max(20) }),
  c('cancelRecord', { recordId: id, reason: text(1000).optional(), revision }),
  c('requestDocuments', { recordId: id, items: z.array(z.object({ name: text(200), note: text(1000).optional(), docType: text(60).optional() })).max(20), note: text(2000).optional(), dueIso: text(40).optional(), idempotencyKey: key }),
  c('reviewDocumentItem', { requestId: id, itemId: id, decision: z.enum(['approved', 'rejected']), reason: text(1000).optional() }),
  c('closeDocumentItem', { requestId: id, itemId: id }), c('cancelDocumentRequest', { requestId: id }),
  c('postMessage', { recordId: id, text: text(4000), idempotencyKey: key }), c('markRead', { recordId: id }),
  c('enquiryReply', { enquiryId: id, text: text(4000) }), c('enquiryClose', { enquiryId: id }),
  c('enquiryFollowUp', { enquiryId: id, contacted: z.enum(CONTACT_WAYS).optional(), stage: z.enum(ENQUIRY_STAGES).optional(), lostReason: z.enum(ENQUIRY_LOST_REASONS).optional(), nextContactYmd: ymd.nullish(), quoteCents: money.nullish(), note: text(2000).optional() }),
  c('enquiryAssign', { enquiryId: id, ownerUid: id.nullable() }), c('enquiriesHandOver', { fromUid: id, toUid: id }),
  c('enquiryAdd', { name: text(200), phone: text(60).optional(), email: text(200).optional(), message: text(4000).optional() }),
  c('catalogueSave', { ref: id.optional(), revision, catalogueId: id, title: words, description: words.optional(), priceCents: money, values: z.record(text(60), z.union([text(8000), z.number(), z.boolean(), z.array(text(60)).max(50), words])), assigneeUid: id.optional() }),
  c('catalogueSetStatus', { ref: id, status: z.enum(CATALOGUE_ITEM_STATUSES) }), c('cataloguePhotos', { ref: id, photoIds: z.array(id).max(20) }),
  c('appointmentSave', { appointmentId: id.optional(), startIso: text(40), minutes: z.number().int(), staffUid: id, customerId: id.optional(), recordId: id.optional(), enquiryId: id.optional(), personName: text(200).optional(), itemRef: id.optional(), note: text(2000).optional() }),
  c('appointmentSetStatus', { appointmentId: id, status: z.enum(APPOINTMENT_STATUSES) }),
  c('teamApprove', { loginUid: id, role }), c('teamSetRole', { loginUid: id, role }), c('teamDecline', { loginUid: id }), c('teamRemove', { loginUid: id }),
  c('teamInvite', { email: text(200), role, locale: text(5).optional() }), c('teamInviteResend', { inviteId: id }), c('teamInviteCancel', { inviteId: id }),
  // This CRM's own, beside the core's.
  c('teamSuspend', { loginUid: id }), c('teamLetBackIn', { loginUid: id }), c('teamPasswordLink', { loginUid: id }),
  c('setCommission', { recordId: id, priceCents: money, rateBps: bps, shareBps: bps.optional(), dueYmd: ymd.nullish(), revision }),
  c('markCommission', { recordId: id, received: z.boolean(), ymd: ymd.optional(), revision }),
  c('invoiceCommission', { recordId: id }),
  c('saveAgency', {
    name: text(120).trim().min(1), colour: z.string().regex(/^#[0-9a-f]{6}$/i), phone: text(60).optional(), whatsapp: text(60).optional(), email: text(200).optional(), address: text(400).optional(),
    headline: agencyText, intro: agencyText, about: agencyText, currency: text(3), timeZone: text(60), callingCode: z.string().regex(/^\d{1,4}$/), brokerShareBps: bps,
  }),
  c('removeLogo', {}), c('removeSamples', {}),
]);
export type CommandRequest = z.infer<typeof commandRequest>;
export type OwnCommand = Extract<CommandRequest, { command: 'teamSuspend' | 'teamLetBackIn' | 'teamPasswordLink' | 'setCommission' | 'markCommission' | 'invoiceCommission' | 'saveAgency' | 'removeLogo' | 'removeSamples' }>;

const filled = <T extends Record<string, unknown>>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
async function saveAgency(crm: Pick<Crm, 'db'>, actor: StaffActor, input: Omit<Extract<CommandRequest, { command: 'saveAgency' }>, 'command'>, nowMs: number): Promise<{ ok: true }> {
  assertCrmPermission(actor, 'crm.settings');
  const { db } = crm;
  const was = await readAgency(db);
  if (!/^[A-Z]{3}$/.test(input.currency)) throw crmError('invalid_argument', 'agency_currency');
  try { new Intl.DateTimeFormat('en', { timeZone: input.timeZone }); } catch { throw crmError('invalid_argument', 'time_zone'); }
  const settings = await firmSettings(db);
  if (input.currency !== was.currency) {
    // Prices already written are in the old currency; a number is never read as another one.
    const [item, deal] = await Promise.all([corePaths.catalogueItems(FIRM), corePaths.records(FIRM)].map((p) => db.collection(p).limit(1).get()));
    if (!item!.empty || !deal!.empty) throw crmError('failed_precondition', 'currency_in_use');
  }
  const { sample: _s, sampleRefs, logo } = was;
  const nowIso = new Date(nowMs).toISOString();
  const text4 = (t: Partial<Record<string, string>> | undefined) => (t && Object.values(t).some((v) => v?.trim()) ? filled({ ...t, en: t.en ?? '' }) as CatalogueText : undefined);
  const next: Agency = filled({
    ...input, headline: text4(input.headline), intro: text4(input.intro), about: text4(input.about), logo, sampleRefs, updatedAtIso: nowIso,
    ...(was.sample && input.name === was.name ? { sample: true as const } : {}),
  });
  await db.doc(AGENCY_PATH).set(next as unknown as Record<string, unknown>);
  if (input.currency !== was.currency) await db.doc(corePaths.settings(FIRM)).set({ services: settings.services.map((s) => ({ ...s, currency: input.currency })), updatedAtIso: nowIso }, { merge: true });
  return { ok: true };
}

export async function officeCommand(crm: Pick<Crm, 'db' | 'files' | 'logins'>, actor: StaffActor, request: CommandRequest, siteUrl: string, nowMs = Date.now()): Promise<unknown> {
  const { db, files, logins } = crm;
  const ctx = { now: () => new Date(nowMs) };
  const { command: _c, ...rest } = request;
  const team = teamWith(logins);
  const myself = (loginUid: string) => { if (loginUid === actor.loginUid) throw crmError('invalid_argument', 'own_role'); };
  switch (request.command) {
    case 'createRecord': case 'openRecord': return openDeal(db, actor, rest as Parameters<typeof openDeal>[2], ctx);
    case 'updateAnswers': return records.updateAnswersCore(db, actor, request, ctx);
    case 'completeStep': return records.completeStepCore(db, actor, request, ctx);
    case 'skipStep': return records.skipStepCore(db, actor, request, ctx);
    case 'reviewStep': return records.reviewStepCore(db, actor, request, ctx);
    case 'chooseOption': return records.chooseOptionCore(db, actor, request, ctx);
    case 'confirmExternal': return records.confirmExternalCore(db, actor, request, ctx);
    case 'assign': if (request.assigneeUid) await assertNotSuspended(db, request.assigneeUid); return records.assignRecordCore(db, actor, request, ctx);
    case 'linkItems': return linkItemsCore(db, actor, request, ctx);
    case 'cancelRecord': return records.cancelRecordCore(db, actor, request, ctx);
    case 'requestDocuments': return createDocumentRequestCore(db, actor, request, ctx);
    case 'reviewDocumentItem': return reviewDocumentItemCore(db, actor, request, ctx);
    case 'closeDocumentItem': return closeDocumentItemCore(db, actor, request, ctx);
    case 'cancelDocumentRequest': return cancelDocumentRequestCore(db, actor, request, ctx);
    case 'postMessage': return postRecordMessageCore(db, actor, request, ctx);
    case 'markRead': return markRecordReadCore(db, actor, request, ctx);
    // Nothing is said to have been sent that was not.
    case 'enquiryReply': throw crmError('failed_precondition', 'mail_off', 'This CRM sends no e-mail');
    case 'enquiryClose': return enquiryCloseCore(db, actor, request, nowMs, followUpOf);
    case 'enquiryFollowUp': return followUps.enquiryFollowUpCore(db, actor, request, ctx);
    case 'enquiryAssign': return followUps.enquiryAssignCore(db, actor, request, ctx);
    case 'enquiriesHandOver': return followUps.enquiriesHandOverCore(db, actor, request, ctx);
    case 'enquiryAdd': return enquiryAddCore(db, actor, request, { nowMs, followUp: followUpOf });
    case 'catalogueSave': return catalogue.catalogueSaveCore(db, actor, request, ctx);
    case 'catalogueSetStatus': return catalogue.catalogueSetStatusCore(db, actor, request, ctx);
    case 'cataloguePhotos': return cataloguePhotosCore(db, files, actor, request, ctx);
    case 'appointmentSave': return appointments.appointmentSaveCore(db, actor, request, ctx);
    case 'appointmentSetStatus': return appointmentSetStatusCore(db, actor, request, ctx);
    case 'teamApprove': return team.teamApproveCore(db, actor, request, { nowMs });
    case 'teamSetRole': myself(request.loginUid); assertCrmPermission(actor, 'crm.settings'); await assertNotSuspended(db, request.loginUid); return team.teamSetRoleCore(db, actor, request, { nowMs });
    case 'teamDecline': return teamDeclineCore(db, actor, request, { nowMs });
    case 'teamRemove': myself(request.loginUid); return team.teamRemoveCore(db, actor, request, { nowMs });
    case 'teamInvite': return team.teamInviteCore(db, actor, request, { nowMs, siteUrl });
    case 'teamInviteResend': return teamInviteResendCore(db, actor, request, { nowMs, siteUrl });
    case 'teamInviteCancel': return teamInviteCancelCore(db, actor, request, { nowMs });
    case 'teamSuspend': myself(request.loginUid); return suspendPerson(db, logins, actor, request.loginUid, nowMs);
    case 'teamLetBackIn': return letBackIn(db, actor, request.loginUid, nowMs);
    case 'teamPasswordLink': return passwordLink(db, actor, request.loginUid, siteUrl, nowMs);
    case 'setCommission': return setCommission(db, actor, request, ctx);
    case 'markCommission': return markCommission(db, actor, request, ctx);
    case 'invoiceCommission': throw crmError('failed_precondition', 'not_connected', 'Invoices are made in SnapLedger');
    case 'saveAgency': return saveAgency(crm, actor, rest as Parameters<typeof saveAgency>[2], nowMs);
    case 'removeLogo': {
      assertCrmPermission(actor, 'crm.settings');
      const { logo: _l, ...agency } = await readAgency(db);
      await db.doc(AGENCY_PATH).set(agency as unknown as Record<string, unknown>);
      return { ok: true };
    }
    case 'removeSamples': assertCrmPermission(actor, 'crm.settings'); return removeSamples(db, files);
  }
}
