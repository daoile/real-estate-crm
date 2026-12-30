/**
 * Records: open, move through the template's steps, review, send back, choose, confirm, answer, assign, cancel. Steps only move
 * forward; a reviewed step needs one approval, or two different people's; a record keeps its template's version for life.
 *
 * What only a trade or the money side knows plugs in at five places (`Trade`): opening a record, changing its answers, before the
 * customer hands it over, finishing a step, cancelling. A trade that needs none of them gives its templates and nothing else.
 */
import { activeOffersOfType, feeLineOfOfferLine, type CrmServiceOffer } from '../fees';
import type { Answers, CoreSettings, CrmRecord, ServiceRecordStep, StepSigning } from '../records';
import { effectiveSteps, type CoreServiceType, type CoreTemplate, type CoreTemplateStep, type FormField } from '../template';
import type { CoreRecordEventKind } from '../vocab';
import { assertCrmPermission, type Actor, type CustomerActor } from './actor';
import { mergeAnswers, missingRequired } from './answers';
import type { CrmDatabase, CrmTransaction } from './db';
import {
  activateNext, assertActiveStep, eventFrom, keyedId, moveRecord, moveStep, mutateRecord, nowOf, randomId, settle, startRecord, stripUndefined, type CoreContext, type EventDraft, type Mutation,
} from './engine';
import { crmError } from './errors';
import { corePaths } from './paths';
import { readSettings } from './settings';

export interface OpenRecordInput {
  customerId?: string;
  serviceType: string;
  /** The offer chosen; absent: the service's first on sale. */
  offerId?: string;
  answers?: Answers;
  /** Items of the catalogue it is about. */
  items?: string[];
  assigneeUid?: string;
  idempotencyKey?: string;
}
export interface OpenRecordOptions {
  /** Staff prepare it for the customer, who completes and sends it: it does not start yet. */
  prepared?: boolean;
  /** No offer's price: the caller brings the fees, in this currency. Staff only. */
  unpriced?: { currency: string };
}

/** The shapes a trade works with, each at least the core's. */
export interface TradeTypes {
  db: CrmDatabase;
  record: CrmRecord;
  service: CoreServiceType;
  template: CoreTemplate;
  settings: CoreSettings;
  open: OpenRecordInput;
}
export type Merged = { answers: Answers; changed: string[] };

export interface Trade<T extends TradeTypes = TradeTypes> {
  /** A published template version. */
  loadTemplate(db: T['db'], id: string, version: string): Promise<T['template']>;
  /** What a record without a priced offer counts in. */
  currency: string;
  /** Checks an answer of a kind the core does not know. */
  checkAnswer?(o: { field: FormField; value: unknown; service: T['service']; template: T['template'] }): unknown;
  /** Opening: the answers it starts with (else what was given), which of them the firm already knew, the trade's own fields. */
  open?(o: {
    db: T['db']; actor: Actor; customerId: string; service: T['service']; template: T['template']; settings: T['settings']; input: T['open']; merge(stored: Answers, patch: Answers): Merged;
  }): Promise<{ answers: Answers; carried?: string[]; fields?: Partial<T['record']> }>;
  /** After its answers changed: the trade's fields that follow from them. */
  answersChanged?(rec: T['record']): void;
  /**
   * Before the customer hands it over. Reads what it needs, then hands back `check` (refuses by throwing) and `started`: what goes
   * with a first hand-over, in the same transaction.
   */
  submit?(o: { db: T['db']; actor: CustomerActor; settings: T['settings']; recordId: string; locale?: string }): Promise<{
    check(rec: T['record'], service: T['service']): void;
    started?(rec: T['record'], service: T['service'], at: Date): Mutation<CoreRecordEventKind>;
  }>;
  /** A step that finishes another way refuses here. */
  finishStep?(o: { record: T['record']; step: T['service']['steps'][number] }): void;
  /** Cancelling: what else is called off with it, in the same transaction (reads first). */
  cancel?(o: { db: T['db']; tx: CrmTransaction; actor: Actor; record: T['record'] }): Promise<NonNullable<Mutation['writes']>>;
}

export function serviceTypeOf<S extends CoreServiceType>(t: CoreTemplate<S>, serviceType: string): S {
  const svc = t.serviceTypes.find((s) => s.id === serviceType);
  if (!svc) throw crmError('invalid_argument', 'service_type_unknown', `${t.id}@${t.version} has no service type '${serviceType}'`);
  return svc;
}
export function templateStepOf<St extends CoreTemplateStep>(svc: { steps: St[] }, stepId: string): St {
  const st = svc.steps.find((s) => s.id === stepId);
  if (!st) throw crmError('internal', 'template_step_missing', `step '${stepId}' is not in the template`);
  return st;
}
export const stepHasAction = (st: Pick<CoreTemplateStep, 'actions'>, kind: string): boolean => st.actions.some((a) => a.kind === kind);

/** The offer a new record is opened on. Named, it must be this service's and on sale: never quietly swapped for another price. */
export function offerForNewRecord(offers: readonly CrmServiceOffer[], serviceType: string, offerId?: string): CrmServiceOffer | undefined {
  if (offerId === undefined) return activeOffersOfType(offers, serviceType)[0];
  const o = offers.find((x) => x.id === offerId);
  if (!o || o.serviceType !== serviceType || !o.active) throw crmError('invalid_argument', 'offer_unknown', 'That price is not on sale for this service');
  return o;
}
/** The offer whose extras price a record's choices: the one it was opened on, on sale still or not (deleted: no extra is priced). */
export function offerOfRecord(offers: readonly CrmServiceOffer[], rec: Pick<CrmRecord, 'offerId' | 'serviceType'>): CrmServiceOffer | undefined {
  return rec.offerId ? offers.find((o) => o.id === rec.offerId) : offers.find((o) => o.serviceType === rec.serviceType);
}

function assertAssignable(staff: ReadonlyArray<{ uid: string }>, cspUid: string, uid: string): void {
  if (uid === '' || uid === cspUid || staff.some((s) => s.uid === uid)) return;
  throw crmError('invalid_argument', 'assignee_unknown', 'Assign the record to the owner or a member of the CRM team');
}

/** A listed step is confirmed exactly while every line is signed; a list taken away leaves the step as it was. */
function followSignings(step: ServiceRecordStep, at: Date): EventDraft<CoreRecordEventKind>[] {
  if (!step.signings?.length) return [];
  if (step.signings.every((s) => s.signedAtIso)) {
    if (step.confirmedAtIso) return [];
    step.confirmedAtIso = at.toISOString();
    step.waitingOn = 'staff';
    return [{ kind: 'customer_confirmed', stepId: step.stepId }];
  }
  delete step.confirmedAtIso;
  step.waitingOn = 'customer';
  return [];
}

export function recordCommands<T extends TradeTypes = TradeTypes>(trade: Trade<T>) {
  const mutate = mutateRecord<T['record'], CoreRecordEventKind>;
  const loaded = async (db: T['db'], rec: CrmRecord): Promise<{ template: T['template']; service: T['service'] }> => {
    const template = await trade.loadTemplate(db, rec.templateId, rec.templateVersion);
    return { template, service: serviceTypeOf(template, rec.serviceType) };
  };
  const serviceOf = async (db: T['db'], rec: CrmRecord): Promise<T['service']> => (await loaded(db, rec)).service;
  const merge = (service: T['service'], template: T['template'], stored: Answers, patch: Answers): Merged =>
    mergeAnswers(service, stored, patch, (field, value) => trade.checkAnswer?.({ field, value, service, template }));

  /**
   * Staff open a record for a customer (it starts at once); a customer starts a draft (it starts when they hand it over); staff
   * preparing one for the customer make that draft for them. The offer's lines become the record's fee lines.
   */
  async function createServiceRecordCore(db: T['db'], actor: Actor, input: T['open'], ctx?: CoreContext, opts: OpenRecordOptions = {}): Promise<T['record']> {
    if (actor.side === 'system') throw crmError('forbidden', 'system_cannot_open');
    if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
    const customerId = actor.side === 'customer' ? actor.customerId : input.customerId;
    if (!customerId) throw crmError('invalid_argument', 'customer_required');
    const at = nowOf(ctx);
    const settings = await readSettings<T['settings']>(db, actor.cspUid);
    if (!settings.template) throw crmError('failed_precondition', 'crm_not_set_up', 'Choose an industry template in CRM settings first');
    const template = await trade.loadTemplate(db, settings.template.id, settings.template.version);
    const svc: T['service'] = serviceTypeOf(template, input.serviceType);
    const unpriced = actor.side === 'staff' ? opts.unpriced : undefined;
    const offer = unpriced ? undefined : offerForNewRecord(settings.services, svc.id, input.offerId);
    if (actor.side === 'customer' && !offer) throw crmError('failed_precondition', 'service_not_offered');
    const customer = await db.doc(corePaths.customer(actor.cspUid, customerId)).get();
    if (!customer.exists) throw crmError('not_found', 'customer_missing');

    const mergeHere = (stored: Answers, patch: Answers) => merge(svc, template, stored, patch);
    const opening: { answers: Answers; carried?: string[]; fields?: Partial<T['record']> } = trade.open
      ? await trade.open({ db, actor, customerId, service: svc, template, settings, input, merge: mergeHere })
      : { answers: mergeHere({}, input.answers ?? {}).answers };

    const steps: ServiceRecordStep[] = effectiveSteps(svc, settings.disabledSteps[svc.id] ?? []).map((st) => ({
      stepId: st.id, state: 'pending', waitingOn: st.waitingOn, requiresReview: !!st.requiresReview, approvals: [],
      reviewersRequired: st.requiresReview && settings.twoPersonReview ? 2 : 1,
    }));
    const currency = unpriced?.currency ?? offer?.currency ?? trade.currency;
    const feeLines = (offer?.feeLines ?? []).map((l, i) => feeLineOfOfferLine(l, `fl_${i + 1}`, currency));
    if (input.assigneeUid !== undefined && actor.side === 'staff') assertAssignable(settings.staff, actor.cspUid, input.assigneeUid);

    const id = input.idempotencyKey ? keyedId('rec', actor.cspUid, `${actor.actorUid}|${input.idempotencyKey}`) : randomId('rec');
    const ref = db.doc(corePaths.record(actor.cspUid, id));
    return db.runTransaction(async (tx) => {
      const prior = await tx.get(ref);
      if (prior.exists) return prior.data() as T['record'];
      const rec: CrmRecord = {
        ...(opening.fields as Partial<CrmRecord> | undefined),
        id, customerId, serviceType: svc.id, templateId: template.id, templateVersion: template.version,
        status: 'open', flags: [], steps, currentStepId: null, waitingOn: null, answers: opening.answers, feeLines, paidCents: 0,
        paymentStatus: 'unpaid', currency, submittedToCsp: false, openDocumentRequests: [],
        createdAtIso: at.toISOString(), updatedAtIso: at.toISOString(), revision: 1,
      };
      if (input.items?.length) rec.items = input.items;
      if (opening.carried?.length) rec.carried = opening.carried;
      if (input.offerId !== undefined && offer) rec.offerId = offer.id;
      if (actor.side === 'customer') rec.portalUid = actor.actorUid;
      if (actor.side === 'staff' && input.assigneeUid) rec.assigneeUid = input.assigneeUid;
      const prepared = actor.side === 'staff' && !!opts.prepared;
      if (prepared) rec.preparedByUid = actor.actorUid;
      const events: EventDraft<CoreRecordEventKind>[] = [{ kind: 'created', detail: { serviceType: svc.id, templateVersion: template.version, ...(prepared ? { prepared: true } : {}) } }];
      if (actor.side === 'staff' && !prepared) events.push(...startRecord(rec, at));
      settle(rec);
      tx.set(ref, stripUndefined(rec));
      for (const d of events) {
        const e = eventFrom(rec, actor, at, d);
        tx.set(db.doc(corePaths.event(actor.cspUid, e.id)), stripUndefined(e as unknown as Record<string, unknown>));
      }
      return rec as T['record'];
    });
  }

  /** The customer changes their answers while it is a draft, or after the firm sent it back. Staff may any time. */
  async function updateAnswersCore(db: T['db'], actor: Actor, input: { recordId: string; answers: Answers; revision?: number }, ctx?: CoreContext): Promise<T['record']> {
    if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
    if (actor.side === 'system') throw crmError('forbidden', 'system_cannot_answer');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { revision: input.revision, at }, async (rec) => {
      if (rec.status === 'completed' || rec.status === 'cancelled') throw crmError('failed_precondition', 'record_closed');
      if (actor.side === 'customer' && rec.submittedToCsp && !rec.rejection) throw crmError('failed_precondition', 'with_the_csp', 'The application is with the CSP — send them a message to change it');
      const { template, service } = await loaded(db, rec);
      const { answers, changed } = merge(service, template, rec.answers, input.answers);
      rec.answers = answers;
      trade.answersChanged?.(rec);
      return { events: rec.submittedToCsp ? [{ kind: 'answers_updated', detail: { fields: changed } }] : [] };
    });
  }

  /** The customer hands it to the firm, or sends it back after changes. A first hand-over needs every required answer. */
  async function submitToCspCore(db: T['db'], actor: Actor, input: { recordId: string; locale?: string }, ctx?: CoreContext): Promise<T['record']> {
    if (actor.side !== 'customer') throw crmError('forbidden', 'customer_only');
    const at = nowOf(ctx);
    const settings = await readSettings<T['settings']>(db, actor.cspUid);
    const own = await trade.submit?.({ db, actor, settings, recordId: input.recordId, locale: input.locale });
    return mutate(db, actor, input.recordId, { at }, async (rec) => {
      if (rec.status === 'completed' || rec.status === 'cancelled') throw crmError('failed_precondition', 'record_closed');
      if (rec.submittedToCsp && !rec.rejection) throw crmError('failed_precondition', 'already_submitted');
      const svc = await serviceOf(db, rec);
      const missing = missingRequired(svc, rec.answers);
      if (missing.length) throw crmError('failed_precondition', 'answers_missing', missing.join(', '));
      own?.check(rec, svc);
      if (rec.rejection) {
        const stepId = rec.rejection.stepId;
        delete rec.rejection;
        const st = rec.steps.find((s) => s.stepId === stepId);
        if (st) st.approvals = [];
        return { events: [{ kind: 'submitted_to_csp', stepId, detail: { resubmission: true } }] };
      }
      const events: EventDraft<CoreRecordEventKind>[] = [{ kind: 'submitted_to_csp' }, ...startRecord(rec, at)];
      const more = own?.started?.(rec, svc, at);
      return { events: [...events, ...(more?.events ?? [])], writes: more?.writes };
    });
  }

  /** Staff finish the step in progress. A reviewed step finishes through its review, a choice step after the choice. */
  async function completeStepCore(db: T['db'], actor: Actor, input: { recordId: string; stepId: string; revision?: number }, ctx?: CoreContext): Promise<T['record']> {
    assertCrmPermission(actor, 'crm.edit');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { revision: input.revision, at }, async (rec) => {
      const step = assertActiveStep(rec, input.stepId);
      if (step.requiresReview) throw crmError('failed_precondition', 'review_required', 'This step finishes when it is reviewed');
      if (rec.rejection) throw crmError('failed_precondition', 'rejected_waiting_customer', 'Sent back to the customer — wait for their changes');
      const st = templateStepOf(await serviceOf(db, rec), step.stepId);
      if (stepHasAction(st, 'portal.choose_option') && !step.choice) throw crmError('failed_precondition', 'choice_required', 'The customer has not chosen yet');
      trade.finishStep?.({ record: rec, step: st });
      moveStep(rec, step.stepId, 'done', at);
      return { events: [{ kind: 'step_done', stepId: step.stepId }, ...activateNext(rec, at)] };
    });
  }

  /** Staff skip a step not yet done (pending or in progress); skipping the step in progress moves on. */
  async function skipStepCore(db: T['db'], actor: Actor, input: { recordId: string; stepId: string; revision?: number }, ctx?: CoreContext): Promise<T['record']> {
    assertCrmPermission(actor, 'crm.edit');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { revision: input.revision, at }, (rec) => {
      if (rec.status !== 'in_progress') throw crmError('failed_precondition', 'record_state');
      const step = rec.steps.find((s) => s.stepId === input.stepId);
      if (!step) throw crmError('not_found', 'step_missing');
      const wasActive = step.state === 'active';
      moveStep(rec, step.stepId, 'skipped', at);
      const events: EventDraft<CoreRecordEventKind>[] = [{ kind: 'step_skipped', stepId: step.stepId }];
      if (wasActive) {
        if (rec.rejection?.stepId === step.stepId) delete rec.rejection;
        events.push(...activateNext(rec, at));
      }
      return { events };
    });
  }

  /**
   * Review the step in progress. Approve: one approval, or two from different people under two-person review — then the
   * step is done. Reject (a reviewed or rejectable step): the reason goes to the customer, the record waits on them.
   */
  async function reviewStepCore(
    db: T['db'], actor: Actor,
    input: { recordId: string; stepId: string; decision: 'approve' | 'reject'; reason?: string; revision?: number }, ctx?: CoreContext,
  ): Promise<T['record']> {
    if (actor.side !== 'staff') throw crmError('forbidden', 'staff_only');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { revision: input.revision, at }, async (rec) => {
      const step = assertActiveStep(rec, input.stepId);
      const st = templateStepOf(await serviceOf(db, rec), step.stepId);
      if (input.decision === 'approve') {
        if (!step.requiresReview) throw crmError('failed_precondition', 'not_a_review_step');
        assertCrmPermission(actor, 'crm.review');
        if (rec.rejection) throw crmError('failed_precondition', 'rejected_waiting_customer');
        if (step.approvals.includes(actor.actorUid)) throw crmError('failed_precondition', 'second_reviewer_must_differ', 'The second review must be by someone else');
        step.approvals.push(actor.actorUid);
        const events: EventDraft<CoreRecordEventKind>[] = [{ kind: 'review_approved', stepId: step.stepId, detail: { approvals: step.approvals.length, of: step.reviewersRequired } }];
        if (step.approvals.length >= step.reviewersRequired) {
          moveStep(rec, step.stepId, 'done', at);
          events.push({ kind: 'step_done', stepId: step.stepId }, ...activateNext(rec, at));
        }
        return { events };
      }
      if (!step.requiresReview && !st.rejectable) throw crmError('failed_precondition', 'not_rejectable');
      assertCrmPermission(actor, step.requiresReview ? 'crm.review' : 'crm.edit');
      const reason = (input.reason ?? '').trim();
      if (!reason || reason.length > 1000) throw crmError('invalid_argument', 'reason_required', 'Say why, so the customer can fix it');
      rec.rejection = { reason, atIso: at.toISOString(), byUid: actor.actorUid, stepId: step.stepId };
      step.approvals = [];
      return { events: [{ kind: 'review_rejected', stepId: step.stepId, detail: { reason } }] };
    });
  }

  /** The customer (or staff for them) picks one of a choice step's options; an option the CSP does adds its priced extra. */
  async function chooseOptionCore(db: T['db'], actor: Actor, input: { recordId: string; stepId: string; choiceId: string }, ctx?: CoreContext): Promise<T['record']> {
    if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
    if (actor.side === 'system') throw crmError('forbidden', 'system_cannot_choose');
    const at = nowOf(ctx);
    const settings = await readSettings<T['settings']>(db, actor.cspUid);
    return mutate(db, actor, input.recordId, { at }, async (rec) => {
      const step = assertActiveStep(rec, input.stepId);
      const st = templateStepOf(await serviceOf(db, rec), step.stepId);
      const choice = (st.customerChoice ?? []).find((c) => c.id === input.choiceId);
      if (!stepHasAction(st, 'portal.choose_option') || !choice) throw crmError('invalid_argument', 'choice_unknown');
      if (step.choice && actor.side === 'customer') throw crmError('failed_precondition', 'already_chosen', 'Ask the CSP to change your choice');
      rec.feeLines = rec.feeLines.filter((l) => !(l.id === `fl_${step.stepId}` && !l.requestId));
      step.choice = choice.id;
      if (choice.feeLine) {
        step.waitingOn = 'staff';
        const extra = offerOfRecord(settings.services, rec)?.extras?.find((x) => x.key === choice.feeLine?.key);
        if (extra && !rec.feeLines.some((l) => l.id === `fl_${step.stepId}`)) {
          rec.feeLines.push(feeLineOfOfferLine(extra, `fl_${step.stepId}`, rec.currency));
        }
      } else {
        // Chosen: the firm acts next (completes the step, or asks for what the option needs) — unless the customer still
        // owes this step a confirmation.
        step.waitingOn = stepHasAction(st, 'portal.confirm_external') && !step.confirmedAtIso ? 'customer' : 'staff';
      }
      return { events: [{ kind: 'customer_chose', stepId: step.stepId, detail: { choice: choice.id } }] };
    });
  }

  /** The customer says they did the outside action; staff then check and finish the step. */
  async function confirmExternalCore(db: T['db'], actor: Actor, input: { recordId: string; stepId: string }, ctx?: CoreContext): Promise<T['record']> {
    if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
    if (actor.side === 'system') throw crmError('forbidden', 'system_cannot_confirm');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { at }, async (rec) => {
      const step = assertActiveStep(rec, input.stepId);
      const st = templateStepOf(await serviceOf(db, rec), step.stepId);
      if (!stepHasAction(st, 'portal.confirm_external')) throw crmError('failed_precondition', 'not_a_confirmation_step');
      if (step.confirmedAtIso) return { events: [] };
      // "All done" said once covers every line of the list.
      for (const s of step.signings ?? []) s.signedAtIso ??= at.toISOString();
      step.confirmedAtIso = at.toISOString();
      step.waitingOn = 'staff';
      return { events: [{ kind: 'customer_confirmed', stepId: step.stepId }] };
    });
  }

  /** Staff list who signs which document on the step. A line kept by its id keeps its signature; a new one waits. */
  async function setSigningsCore(
    db: T['db'], actor: Actor,
    input: { recordId: string; stepId: string; signings: Array<{ id?: string; personId?: string; personName: string; documentName: string }> }, ctx?: CoreContext,
  ): Promise<T['record']> {
    assertCrmPermission(actor, 'crm.edit');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { at }, async (rec) => {
      const step = assertActiveStep(rec, input.stepId);
      const st = templateStepOf(await serviceOf(db, rec), step.stepId);
      if (!stepHasAction(st, 'portal.confirm_external')) throw crmError('failed_precondition', 'not_a_confirmation_step');
      const kept = new Map((step.signings ?? []).map((s) => [s.id, s]));
      const seen = new Set<string>();
      const next: StepSigning[] = input.signings.map((s) => {
        const old = s.id ? kept.get(s.id) : undefined;
        if (s.id && (!old || seen.has(s.id))) throw crmError('invalid_argument', 'signing_unknown', 'The list changed meanwhile — reload it');
        const id = old?.id ?? randomId('sg');
        seen.add(id);
        return { id, personName: s.personName, documentName: s.documentName, ...(s.personId ? { personId: s.personId } : {}), ...(old?.signedAtIso ? { signedAtIso: old.signedAtIso } : {}) };
      });
      if (next.length) step.signings = next; else delete step.signings;
      return { events: [{ kind: 'signing_listed', stepId: step.stepId, detail: { count: next.length } }, ...followSignings(step, at)] };
    });
  }

  /** One line signed — by the customer in the portal, or by staff for them; only staff take a signature back. */
  async function markSignedCore(db: T['db'], actor: Actor, input: { recordId: string; stepId: string; signingId: string; signed: boolean }, ctx?: CoreContext): Promise<T['record']> {
    if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
    else if (actor.side === 'system' || !input.signed) throw crmError('forbidden', 'staff_only');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { at }, (rec) => {
      const step = assertActiveStep(rec, input.stepId);
      const line = step.signings?.find((s) => s.id === input.signingId);
      if (!line) throw crmError('not_found', 'signing_unknown', 'The list changed meanwhile — reload it');
      if (!!line.signedAtIso === input.signed) return { events: [] };
      if (input.signed) line.signedAtIso = at.toISOString(); else delete line.signedAtIso;
      return { events: [{ kind: 'signing_marked', stepId: step.stepId, detail: { person: line.personName, document: line.documentName, signed: input.signed } }, ...followSignings(step, at)] };
    });
  }

  async function assignRecordCore(db: T['db'], actor: Actor, input: { recordId: string; assigneeUid: string | null }, ctx?: CoreContext): Promise<T['record']> {
    assertCrmPermission(actor, 'crm.edit');
    const at = nowOf(ctx);
    const settings = await readSettings<T['settings']>(db, actor.cspUid);
    if (input.assigneeUid) assertAssignable(settings.staff, actor.cspUid, input.assigneeUid);
    return mutate(db, actor, input.recordId, { at }, (rec) => {
      if (input.assigneeUid) rec.assigneeUid = input.assigneeUid; else delete rec.assigneeUid;
      return { events: [{ kind: 'assigned', detail: { assigneeUid: input.assigneeUid ?? null } }] };
    });
  }

  /** Cancel a record; its open document requests are cancelled with it. */
  async function cancelRecordCore(db: T['db'], actor: Actor, input: { recordId: string; reason?: string; revision?: number }, ctx?: CoreContext): Promise<T['record']> {
    assertCrmPermission(actor, 'crm.edit');
    const at = nowOf(ctx);
    return mutate(db, actor, input.recordId, { revision: input.revision, at }, async (rec, tx) => {
      const reqs = await Promise.all(rec.openDocumentRequests.map((r) => tx.get(db.doc(corePaths.documentRequest(actor.cspUid, r.id)))));
      const more = await trade.cancel?.({ db, tx, actor, record: rec });
      moveRecord(rec, 'cancelled');
      rec.openDocumentRequests = [];
      return {
        events: [{ kind: 'cancelled', detail: input.reason ? { reason: input.reason.slice(0, 1000) } : undefined }],
        writes: [
          ...reqs.filter((s) => s.exists).map((s) => ({ path: corePaths.documentRequest(actor.cspUid, (s.data() as { id: string }).id), data: { ...(s.data() as Record<string, unknown>), status: 'cancelled' } })),
          ...(more ?? []),
        ],
      };
    });
  }

  return {
    serviceOf, createServiceRecordCore, updateAnswersCore, submitToCspCore, completeStepCore, skipStepCore, reviewStepCore, chooseOptionCore, confirmExternalCore, setSigningsCore, markSignedCore, assignRecordCore, cancelRecordCore,
  };
}
