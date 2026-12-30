/**
 * Opening a record: the customer (or a new one), the service and which of its offers, what was agreed, the quote, who has
 * it. From an enquiry, the customer and the message start filled. A trade that needs more (a place, a language) keeps it in
 * its own part of the draft and sends it with the rest (`input`).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { CrmEnquiry } from '@snapledger/crm-core';
import { crmKeys } from './keys';
import { crmBrings, serviceOffersOf } from './logic';
import { crmReadState, useCrmRunner, type Uid } from './runner';
import type { NewRecordView, OfficeCommand, QuoteLine } from './views';

export interface NewRecordDraft {
  /** An existing customer, or a new one by name and e-mail. */
  customerId: string | null;
  newCustomer: { name: string; email: string; phone: string; companyName: string };
  offerId: string | null;
  /** What was agreed, by the template's field ids (text; a ranked list is one line each). */
  answers: Record<string, string>;
  /** The quote, when it differs from the price list (null: the offer's price). A line from the offer keeps its languages. */
  feeLines: QuoteLine[] | null;
  assigneeUid: string | null;
}

/** What the draft still needs before it can be sent (a key per problem). */
export function newRecordProblems(d: NewRecordDraft, { phoneIsEnough = false }: { phoneIsEnough?: boolean } = {}): string[] {
  const out: string[] = [];
  if (!d.customerId) {
    if (!d.newCustomer.name.trim()) out.push('name_missing');
    const email = d.newCustomer.email.trim();
    if (!(phoneIsEnough && !email && d.newCustomer.phone.trim()) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) out.push('email_invalid');
  }
  if (!d.offerId) out.push('service_missing');
  if (d.feeLines && d.feeLines.some((l) => !l.label.trim() || !Number.isInteger(l.amountCents) || l.amountCents < 0)) out.push('fee_invalid');
  return out;
}

/**
 * What an enquiry already says, on the service's own fields. A trade without a client portal writes the record itself:
 * its first text field is what the customer asked for (the home, the piece), its first text area the notes, so the
 * enquiry's topics and its message start there; what they set on the website (a size, a timber) goes to the field it names.
 * With a portal the customer answers there: nothing here.
 */
export function answersFromEnquiry(
  data: Pick<NewRecordView, 'prefillFields' | 'viewer'>, serviceTypeId: string, e: Pick<CrmEnquiry, 'interests' | 'message' | 'answers'> | undefined,
): Record<string, string> {
  if (!e || crmBrings(data.viewer, 'client_portal')) return {};
  const fields = data.prefillFields[serviceTypeId] ?? [];
  const asked = fields[0]?.kind === 'text' ? fields[0].id : undefined;
  const notes = fields.find((f) => f.kind === 'textarea')?.id;
  const topics = (e.interests ?? []).join(', ');
  const message = (e.message ?? '').trim();
  const set = Object.fromEntries(Object.entries(e.answers ?? {}).filter(([id]) => fields.some((f) => f.id === id)).map(([id, v]) => [id, String(v)]));
  return { ...(asked && topics ? { [asked]: topics } : {}), ...(notes && message ? { [notes]: message } : {}), ...set };
}

export function firstDraft(data: NewRecordView, e: NewRecordView['enquiry']): NewRecordDraft {
  // One service on sale: it is chosen, on its first offer (its entry offer).
  const types = [...new Set(data.offers.filter((o) => o.active).map((o) => o.serviceType))];
  const only = types.length === 1 ? serviceOffersOf(data.offers, types[0])[0] : undefined;
  return {
    customerId: null,
    newCustomer: { name: e?.name ?? '', email: e?.email ?? '', phone: e?.phone ?? '', companyName: e?.company ?? '' },
    offerId: only?.id ?? null,
    answers: only ? answersFromEnquiry(data, only.serviceType, e) : {},
    feeLines: null,
    assigneeUid: null,
  };
}

/** What a trade's own part of the draft starts with, and what of it starts again when another service is chosen. */
export interface DraftMore<V, M> { start: (data: V, enquiry: NewRecordView['enquiry']) => M; anotherService: Partial<M> }

export function useNewRecordBase<V extends NewRecordView, M extends object = object>({ uid, adapter, enquiryId, customerId, more }: {
  readonly uid: Uid; readonly adapter: { newApplication?(enquiryId?: string): Promise<V> }; readonly enquiryId?: string | null;
  /** Start with this customer chosen (the customer page's "New"). */
  readonly customerId?: string | null;
  readonly more: DraftMore<V, M>;
}) {
  type Draft = NewRecordDraft & M;
  const q = useQuery({
    queryKey: crmKeys.newApplication(uid, enquiryId ?? null),
    queryFn: () => adapter.newApplication!(enquiryId ?? undefined),
    enabled: !!uid && !!adapter.newApplication,
    staleTime: 30_000,
  });
  const r = useCrmRunner(uid);
  const { data, loadFailed } = crmReadState<V>(q);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!data || draft) return;
    const from = fresh ? undefined : data.enquiry;
    const start: Draft = { ...firstDraft(data, from), ...more.start(data, from) };
    if (!fresh && customerId && data.customers.some((c) => c.id === customerId)) start.customerId = customerId;
    setDraft(start);
  }, [data, draft, fresh, customerId, more]);
  const offer = useMemo(() => (data && draft?.offerId ? data.offers.find((o) => o.id === draft.offerId) ?? null : null), [data, draft?.offerId]);
  const serviceType = useMemo<V['serviceTypes'][number] | null>(() => (data && offer ? data.serviceTypes.find((t) => t.id === offer.serviceType) ?? null : null), [data, offer]);
  /** The chosen service's offers on sale, its entry offer first — two or more: the offer choice shows. */
  const serviceOffers = useMemo(() => (data && offer ? serviceOffersOf(data.offers, offer.serviceType) : []), [data, offer]);
  const fields = useMemo(() => (data && serviceType ? data.prefillFields[serviceType.id] ?? [] : []), [data, serviceType]);
  const edit = useCallback((fn: (d: Draft) => Draft) => setDraft((d) => (d ? fn(d) : d)), []);
  return {
    runner: r,
    loading: q.isLoading,
    loadFailed,
    view: data, draft, offer, serviceType, serviceOffers, fields,
    busy: r.busy, error: r.error, clearError: r.clearError,
    refresh: () => q.refetch(),
    edit,
    /** Choose the service: its first offer on sale (the entry offer); the trade's part, the answers and a quote start again. */
    chooseService: (serviceTypeId: string) => {
      const first = data ? serviceOffersOf(data.offers, serviceTypeId)[0] : undefined;
      if (first) edit((d) => ({ ...d, ...more.anotherService, offerId: first.id, answers: data ? answersFromEnquiry(data, serviceTypeId, fresh ? undefined : data.enquiry) : {}, feeLines: null }));
    },
    /** Choose another offer of the same service: the answers stay; a quote starts again from its price. */
    chooseOffer: (offerId: string) => edit((d) => ({ ...d, offerId, feeLines: null })),
    /** What the draft says, as the command takes it (an enquiry it came from goes with it). */
    input: (): Omit<Extract<OfficeCommand, { command: 'openRecord' }>, 'command'> | null => {
      if (!draft || !offer) return null;
      const answers: Record<string, unknown> = {};
      for (const f of fields) {
        const v = (draft.answers[f.id] ?? '').trim();
        if (!v) continue;
        if (f.kind === 'ranked_names') answers[f.id] = v.split('\n').map((x) => x.trim()).filter(Boolean);
        else if (f.kind === 'number') { const n = Number(v.replace(/,/g, '')); if (Number.isFinite(n)) answers[f.id] = n; }
        else answers[f.id] = v;
      }
      return {
        ...(draft.customerId ? { customerId: draft.customerId } : {
          newCustomer: {
            name: draft.newCustomer.name.trim(), email: draft.newCustomer.email.trim(),
            ...(draft.newCustomer.phone.trim() ? { phone: draft.newCustomer.phone.trim() } : {}),
            ...(draft.newCustomer.companyName.trim() ? { companyName: draft.newCustomer.companyName.trim() } : {}),
          },
        }),
        // The offer chosen: the record opens on its price, never the type's first.
        serviceType: offer.serviceType, offerId: offer.id,
        ...(Object.keys(answers).length ? { answers } : {}),
        ...(draft.feeLines ? { feeLines: draft.feeLines } : {}),
        ...(draft.assigneeUid ? { assigneeUid: draft.assigneeUid } : {}),
        ...(enquiryId && !fresh ? { enquiryId } : {}),
        idempotencyKey: r.keyFor('send'),
      };
    },
    /** Another one: a blank draft (the enquiry, if any, is done with). */
    again: () => { setFresh(true); setDraft(null); },
  };
}

const NOTHING_MORE: DraftMore<NewRecordView, object> = { start: () => ({}), anotherService: {} };

/** A record opened by the firm itself. */
export function useNewRecord({ uid, adapter, enquiryId, customerId, phoneIsEnough }: {
  readonly uid: Uid; readonly adapter: { newApplication?(enquiryId?: string): Promise<NewRecordView>; command<T = unknown>(c: OfficeCommand): Promise<T> }; readonly enquiryId?: string | null; readonly customerId?: string | null;
  /** A new customer may leave a phone number and no e-mail. */
  readonly phoneIsEnough?: boolean;
}) {
  const b = useNewRecordBase({ uid, adapter, enquiryId, customerId, more: NOTHING_MORE });
  const problems = b.draft ? newRecordProblems(b.draft, { phoneIsEnough }) : ['loading'];
  return {
    ...b, problems, reading: false,
    send: async (): Promise<{ recordId: string; customerId: string } | null> => {
      const input = b.input();
      if (!input || problems.length) return null;
      return b.runner.run('send', () => adapter.command<{ recordId: string; customerId: string }>({ command: 'openRecord', ...input }));
    },
  };
}
