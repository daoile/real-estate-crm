/**
 * What the office's screens decide, pure: what a record offers this person now, where its steps stand, which list a row
 * belongs to, what an amount typed by a person comes to. The server checks every rule again — these only keep a screen from
 * offering what it would refuse.
 */
import {
  activeOffersOfType, CRM_LOCALES, offerLineLabelIn, toMinorUnits,
  type CrmLocale, type CrmOfferLine, type CrmPermission, type CrmRecord, type CrmServiceOffer, type CrmStaffLabel, type CrmWorkbenchFilter, type DocumentRequestItem, type FeeLine, type LocalizedText, type ServiceRecordStep, type WorkbenchRow,
} from '@snapledger/crm-core';
import type { OfficeViewer } from './views';

/** The text in `locale` (its language part), else English, else any. */
export function localized(text: Partial<LocalizedText> | null | undefined, locale: string): string {
  if (!text) return '';
  const lang = (locale || 'en').slice(0, 2).toLowerCase() as keyof LocalizedText;
  return text[lang] || text.en || text.ar || text.fr || text.zh || '';
}

/** A step's name: the firm's own over the template's. */
export function stepName(view: { service: { steps: ReadonlyArray<{ id: string; names: LocalizedText }> }; stepNames: Record<string, Partial<LocalizedText>> }, stepId: string, locale: string): string {
  const own = localized(view.stepNames[stepId], locale);
  if (own) return own;
  return localized(view.service.steps.find((s) => s.id === stepId)?.names, locale) || stepId;
}

/** The reason a refusal carries (`details.reason`), or null. */
export function crmRefusalReason(e: unknown): string | null {
  const details = (e as { details?: unknown } | null)?.details;
  const reason = details && typeof details === 'object' ? (details as { reason?: unknown }).reason : undefined;
  return typeof reason === 'string' && reason.length > 0 ? reason : null;
}

export function activeStep<S extends Pick<ServiceRecordStep, 'state'>>(record: { steps: readonly S[] }): S | undefined {
  return record.steps.find((s) => s.state === 'active');
}
export function templateStep<S extends { id: string }>(service: { steps: readonly S[] }, stepId: string | null | undefined): S | undefined {
  return stepId ? service.steps.find((s) => s.id === stepId) : undefined;
}
export function stepHasAction(step: { actions: ReadonlyArray<{ kind: string }> } | undefined, kind: string): boolean {
  return !!step?.actions.some((a) => a.kind === kind);
}

/** "3 of 6" — the step in progress, 1-based (0 before it starts, the count when all are done). */
export function stepProgress(record: Pick<CrmRecord, 'steps' | 'status'>): { at: number; of: number } {
  const i = record.steps.findIndex((s) => s.state === 'active');
  const of = record.steps.length;
  if (i >= 0) return { at: i + 1, of };
  return { at: record.status === 'completed' ? of : 0, of };
}

/** Where a review stands on the step in progress: how many approvals of how many, and whether this person gave one. */
export function reviewState(record: Pick<CrmRecord, 'steps'>, viewer: Pick<OfficeViewer, 'actorUid'>): { needed: number; given: number; byMe: boolean } | null {
  const step = activeStep(record);
  if (!step?.requiresReview) return null;
  return { needed: step.reviewersRequired, given: step.approvals.length, byMe: step.approvals.includes(viewer.actorUid) };
}

const may = (viewer: Pick<OfficeViewer, 'permissions'>, p: CrmPermission) => viewer.permissions.includes(p);
export const isLive = (r: Pick<CrmRecord, 'status'>) => r.status === 'open' || r.status === 'in_progress';

/** Does the firm's trade bring this tool? The server says so on every view; one that says nothing brings all. */
export function crmBrings(viewer: Pick<OfficeViewer, 'tools'> | null | undefined, tool: string): boolean {
  return !viewer?.tools || viewer.tools.includes(tool);
}

export const CORE_RECORD_ACTIONS = ['complete', 'approve', 'reject', 'skip', 'choose', 'confirmExternal', 'requestDocuments', 'assign', 'cancel', 'message'] as const;
export type CoreRecordAction = (typeof CORE_RECORD_ACTIONS)[number];
interface ActionsView {
  record: Pick<CrmRecord, 'steps' | 'status' | 'rejection'>;
  service: { steps: ReadonlyArray<{ id: string; actions: ReadonlyArray<{ kind: string }>; rejectable?: boolean; customerChoice?: readonly unknown[] }> };
  viewer: OfficeViewer;
}
/**
 * The record's actions this person may take now, in the order the action bar shows them. `ownFinish`: the step in progress
 * is finished in a way of its own, never by a plain "complete". `money`: what the money side offers, in its place.
 */
export function coreRecordActions<M extends string = never>({ record, service, viewer }: ActionsView, o: { ownFinish?: boolean; money?: readonly M[] } = {}): Array<CoreRecordAction | M> {
  const out: Array<CoreRecordAction | M> = [];
  const step = activeStep(record);
  const tStep = templateStep(service, step?.stepId);
  const edit = may(viewer, 'crm.edit');
  if (step && record.status === 'in_progress') {
    if (step.requiresReview) {
      if (may(viewer, 'crm.review') && !record.rejection && !step.approvals.includes(viewer.actorUid)) out.push('approve');
      if (may(viewer, 'crm.review') && !record.rejection) out.push('reject');
    } else {
      const choicePending = stepHasAction(tStep, 'portal.choose_option') && !step.choice;
      if (edit && !record.rejection && !choicePending && !o.ownFinish) out.push('complete');
      if (edit && tStep?.rejectable && !record.rejection) out.push('reject');
    }
    if (edit && tStep?.customerChoice?.length) out.push('choose');
    if (edit && stepHasAction(tStep, 'portal.confirm_external') && !step.confirmedAtIso) out.push('confirmExternal');
    if (edit) out.push('skip');
  }
  if (isLive(record) && edit) out.push('requestDocuments');
  out.push(...(o.money ?? []));
  if (isLive(record) && edit) out.push('assign');
  if (edit && crmBrings(viewer, 'client_portal')) out.push('message');
  if (isLive(record) && edit) out.push('cancel');
  return out;
}

/** Whom a record can be given to: the owner and the CRM team (reviewers only, for a step that needs review). */
export function assignees(staff: readonly CrmStaffLabel[], forReview: boolean): CrmStaffLabel[] {
  return staff.filter((s) => !forReview || s.canReview);
}

/** The lines no payment request asks for yet (a line is asked for once). */
export function unrequestedFeeLines(record: Pick<CrmRecord, 'feeLines'>): FeeLine[] {
  return record.feeLines.filter((l) => !l.requestId);
}

export type CrmItemAction = 'approve' | 'reject' | 'close';

/** What staff may do with one requested item (DOCUMENT_REQUEST_ITEM_TRANSITIONS, from the staff side). */
export function itemActions(item: DocumentRequestItem, viewer: Pick<OfficeViewer, 'permissions'>): CrmItemAction[] {
  if (!may(viewer, 'crm.edit')) return [];
  if (item.state === 'submitted') return ['approve', 'reject'];
  if (item.state === 'awaiting' || item.state === 'ready_to_submit' || item.state === 'rejected') return ['close'];
  return [];
}

/** The workbench tab a row belongs to — the server's filter, run here too so switching tabs needs no round trip. */
export function matchesWorkbenchFilter(row: Pick<WorkbenchRow, 'assigneeUid' | 'needsReview' | 'waitingOn'>, filter: CrmWorkbenchFilter, viewer: Pick<OfficeViewer, 'actorUid' | 'seat'>, profileUid: string | null | undefined): boolean {
  switch (filter) {
    case 'all': return true;
    case 'mine': return row.assigneeUid === viewer.actorUid || (viewer.seat === 'owner' && !!profileUid && row.assigneeUid === profileUid);
    case 'review': return row.needsReview;
    case 'customer':
    case 'authority': return row.waitingOn === filter;
  }
}

/** The name the CRM shows for a uid: the owner's word for the owner, the seat's label, else a short id. */
export function staffName(staff: readonly CrmStaffLabel[], uid: string | null | undefined, profileUid: string | null | undefined, ownerWord: string): string {
  if (!uid) return '';
  if (uid === profileUid) return ownerWord;
  const s = staff.find((x) => x.uid === uid);
  return s?.label || `${uid.slice(0, 6)}…`;
}

/** The language a CRM screen reads (its language part): one of the four, else English. */
export function crmLocaleOf(locale: string | null | undefined): CrmLocale {
  const lang = (locale || 'en').slice(0, 2).toLowerCase();
  return (CRM_LOCALES as readonly string[]).includes(lang) ? (lang as CrmLocale) : 'en';
}

/** A record's fee line (or an offer's line) in the reader's language when the firm wrote it, else the English (D4). */
export function feeLineLabelIn(l: Pick<CrmOfferLine, 'label' | 'labels'>, locale: string | null | undefined): string {
  return offerLineLabelIn(l, crmLocaleOf(locale));
}

/** A service type's offers on sale, in the firm's order (its entry offer first) — a second one shows the offer choice. */
export function serviceOffersOf(offers: readonly CrmServiceOffer[], serviceType: string | null | undefined): CrmServiceOffer[] {
  return serviceType ? activeOffersOfType(offers, serviceType) : [];
}

/**
 * A command, answered only once the record has been read again. The next action on the page carries the record's revision; a
 * read behind the scenes can land after a quick second click, and the server then refuses one's OWN change as "someone else
 * changed this". A failed command is not re-read; a failed re-read does not fail the command.
 */
export async function thenReread<T>(command: Promise<T>, reread: () => Promise<unknown>): Promise<T> {
  const out = await command;
  await reread().catch(() => undefined);
  return out;
}

/** A typed amount ("1,250.50") → minor units of `currency`, or null when it is not a number ≥ 0. */
export function parseAmountInput(text: string, currency: string): number | null {
  const clean = text.replace(/[\s,\u066C]/g, '').replace(/\u066B/g, '.');
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? toMinorUnits(n, currency) : null;
}

