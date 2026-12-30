/**
 * The hooks behind the office's pages, the same on web and phone. The calls come from the injected adapter and every hook
 * gives back that adapter's own views. Every action keeps its own in-flight key and its own error (the feedback sits on the
 * control that was pressed).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CRM_WORKBENCH_FILTERS,
  type AppointmentStatus, type CatalogueItem, type CatalogueItemStatus, type CataloguePhotoType, type ContactWay, type CoreClientDocument, type CrmAppointment, type CrmAssignableRole, type CrmDocumentLink, type CrmRecord, type CrmWorkbenchFilter,
} from '@snapledger/crm-core';
import { enquiriesToDo } from './enquiries';
import { crmKeys } from './keys';
import { activeStep, matchesWorkbenchFilter, thenReread } from './logic';
import { crmReadState, useCrmRunner, type CrmActionError, type Uid } from './runner';
import type {
  AppointmentInput, AppointmentsView, CatalogueItemView, CatalogueView, CustomersView, CustomerView, DocumentItemInput, EnquiriesView, ItemInput, OfficeCommand, OfficeLocale, OfficeUpload, RecordView, TeamView, WorkbenchView,
} from './views';

interface Host<A> { readonly uid: Uid; readonly adapter: A }
interface Commands { command<T = unknown>(command: OfficeCommand): Promise<T> }
interface Files<F extends CoreClientDocument> { documentLink(documentId: string): Promise<CrmDocumentLink>; upload?(file: OfficeUpload): Promise<F> }

/** Read a record or a customer's page before it is opened (the pointer on its link, the finger on its row). */
export function useCrmPrefetch({ uid, adapter }: Host<{ record(id: string): Promise<unknown>; customer(id: string): Promise<unknown> }>) {
  const qc = useQueryClient();
  return useMemo(() => ({
    record: (id: string) => { if (uid) void qc.prefetchQuery({ queryKey: crmKeys.record(uid, id), queryFn: () => adapter.record(id), staleTime: 30_000, retry: false }); },
    customer: (id: string) => { if (uid) void qc.prefetchQuery({ queryKey: crmKeys.customer(uid, id), queryFn: () => adapter.customer(id), staleTime: 30_000, retry: false }); },
  }), [qc, uid, adapter]);
}

// ── Workbench ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const CRM_WORKBENCH_REFRESH_MS = 60_000;

export function useCrmWorkbench<V extends WorkbenchView>({ uid, adapter }: Host<{ workbench(filter?: CrmWorkbenchFilter): Promise<V> }>) {
  const q = useQuery({
    queryKey: crmKeys.workbench(uid, 'all'),
    queryFn: () => adapter.workbench('all'),
    enabled: !!uid,
    staleTime: 15_000,
    refetchInterval: CRM_WORKBENCH_REFRESH_MS,
  });
  const [filter, setFilter] = useState<CrmWorkbenchFilter>('all');
  const { data, loadFailed } = crmReadState<V>(q);
  const counts = useMemo(() => {
    const out = Object.fromEntries(CRM_WORKBENCH_FILTERS.map((f) => [f, 0])) as Record<CrmWorkbenchFilter, number>;
    if (!data) return out;
    for (const f of CRM_WORKBENCH_FILTERS) out[f] = data.rows.filter((r) => matchesWorkbenchFilter(r, f, data.viewer, uid)).length;
    return out;
  }, [data, uid]);
  const rows = useMemo<V['rows']>(() => (data ? data.rows.filter((r) => matchesWorkbenchFilter(r, filter, data.viewer, uid)) : []), [data, filter, uid]);
  return {
    loading: q.isLoading,
    loadFailed,
    configured: data?.configured ?? null,
    viewer: (data?.viewer ?? null) as V['viewer'] | null,
    staff: data?.staff ?? [],
    filter, setFilter, counts, rows,
    canSettings: !!data?.viewer.permissions.includes('crm.settings'),
    refresh: () => q.refetch(),
  };
}

// ── One record ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A record with everything the core does to it. `send` / `runOnRecord` / `runner` are for what a trade or a money side adds. */
export function useRecordBase<V extends RecordView, F extends CoreClientDocument = CoreClientDocument>({ uid, adapter, recordId }: Host<Commands & Files<F> & { record(id: string): Promise<V> }> & { readonly recordId: string }) {
  const q = useQuery({
    queryKey: crmKeys.record(uid, recordId),
    queryFn: () => adapter.record(recordId),
    enabled: !!uid && !!recordId,
    staleTime: 10_000,
  });
  const r = useCrmRunner(uid);
  const { data: view, loadFailed } = crmReadState<V>(q);
  const record: V['record'] | null = view?.record ?? null;
  const step = record ? activeStep<V['record']['steps'][number]>(record) : undefined;

  // Opening the record reads its messages: mark them read (support sessions never write read markers — the server
  // answers `written: false`, so asking is harmless).
  const marked = useRef<string | null>(null);
  useEffect(() => {
    // lane-ok: a write (the read marker), not a read — the view it follows is on the office's lane.
    if (!view || view.unread === 0 || view.viewer.seat === 'support') return;
    const mark = `${view.record.id}:${view.messages.length}`;
    if (marked.current === mark) return;
    marked.current = mark;
    void adapter.command({ command: 'markRead', recordId: view.record.id }).catch(() => { marked.current = null; });
  }, [view, adapter]);

  // The page holds the record's revision for the next action: every write on the record (a command, an upload, an
  // upload then a command) answers once the record is read again.
  // Kept in a ref as well: an action that follows another in ONE press (an order moved on, then its step marked done)
  // runs before the page is drawn again, and must carry the revision its own first half left behind.
  const revision = useRef<number | undefined>(undefined);
  revision.current = record?.revision;
  const refetch = q.refetch;
  const reread = useCallback(async () => {
    const fresh = await refetch();
    if (fresh.data) revision.current = fresh.data.record.revision;
  }, [refetch]);
  const runOnRecord = useCallback(<T,>(action: string, call: () => Promise<T>) => r.run(action, () => thenReread(call(), reread)), [r, reread]);
  const send = useCallback(<T = unknown>(action: string, command: OfficeCommand) => runOnRecord(action, () => adapter.command<T>(command)), [runOnRecord, adapter]);
  const stepId = step?.stepId ?? '';

  return {
    runner: r, runOnRecord, revision, stepId,
    loading: q.isLoading,
    loadFailed,
    view, record, step,
    busy: r.busy, error: r.error, clearError: r.clearError,
    refresh: () => q.refetch(),
    complete: () => send('complete', { command: 'completeStep', recordId, stepId, revision: revision.current }),
    approve: () => send('approve', { command: 'reviewStep', recordId, stepId, decision: 'approve', revision: revision.current }),
    reject: (reason: string) => send('reject', { command: 'reviewStep', recordId, stepId, decision: 'reject', reason, revision: revision.current }),
    skip: () => send('skip', { command: 'skipStep', recordId, stepId, revision: revision.current }),
    choose: (choiceId: string) => send('choose', { command: 'chooseOption', recordId, stepId, choiceId }),
    confirmExternal: () => send('confirmExternal', { command: 'confirmExternal', recordId, stepId }),
    /** Staff fill in or correct what the record says, for the customer. */
    updateAnswers: (answers: Record<string, unknown>) => send('updateAnswers', { command: 'updateAnswers', recordId, answers, revision: revision.current }),
    assign: (assigneeUid: string | null) => send('assign', { command: 'assign', recordId, assigneeUid }),
    /** What it is about: the firm's items (a home, a unit). */
    linkItems: (items: string[]) => send('linkItems', { command: 'linkItems', recordId, items }),
    cancel: (reason: string) => send('cancel', { command: 'cancelRecord', recordId, reason: reason.trim() || undefined, revision: revision.current }),
    requestDocuments: (items: DocumentItemInput[], note?: string, dueIso?: string) =>
      send('requestDocuments', { command: 'requestDocuments', recordId, items, note: note?.trim() || undefined, dueIso, idempotencyKey: r.keyFor('requestDocuments') }),
    message: (text: string) => send('message', { command: 'postMessage', recordId, text, idempotencyKey: r.keyFor('message') }),
    reviewItem: (requestId: string, itemId: string, decision: 'approved' | 'rejected', reason?: string) =>
      send(`item:${requestId}:${itemId}`, { command: 'reviewDocumentItem', requestId, itemId, decision, reason }),
    closeItem: (requestId: string, itemId: string) => send(`item:${requestId}:${itemId}`, { command: 'closeDocumentItem', requestId, itemId }),
    cancelRequest: (requestId: string) => send(`request:${requestId}`, { command: 'cancelDocumentRequest', requestId }),
    /** A short-lived link to one file (null when it could not be made — the page says so next to the file). */
    openDocument: (documentId: string) => r.ask(`doc:${documentId}`, async () => (await adapter.documentLink(documentId)).url),
    canUpload: !!adapter.upload,
    upload: (file: Omit<OfficeUpload, 'customerId' | 'recordId'>) =>
      adapter.upload && record ? runOnRecord('upload', () => adapter.upload!({ ...file, customerId: record.customerId, recordId: record.id })) : Promise.resolve(null),
  };
}

// ── One customer, and all of them ────────────────────────────────────────────────────────────────────────────────────

export function useCustomerBase<V extends CustomerView, F extends CoreClientDocument = CoreClientDocument, N extends { id: string } = CrmRecord>({ uid, adapter, customerId }: Host<Commands & Files<F> & { customer(id: string): Promise<V> }> & { readonly customerId: string }) {
  const q = useQuery({
    queryKey: crmKeys.customer(uid, customerId),
    queryFn: () => adapter.customer(customerId),
    enabled: !!uid && !!customerId,
    staleTime: 10_000,
  });
  const r = useCrmRunner(uid);
  const s = crmReadState<V>(q);
  return {
    runner: r,
    loading: q.isLoading,
    loadFailed: s.loadFailed,
    view: s.data,
    busy: r.busy, error: r.error, clearError: r.clearError,
    refresh: () => q.refetch(),
    /** Open a record for this customer on the offer chosen (its price; none: the type's first offer); null on failure. */
    createRecord: (input: { serviceType: string; offerId?: string; assigneeUid?: string }) =>
      r.run('createRecord', () => adapter.command<N>({ command: 'createRecord', customerId, ...input, idempotencyKey: r.keyFor('createRecord') })),
    openDocument: (documentId: string) => r.ask(`doc:${documentId}`, async () => (await adapter.documentLink(documentId)).url),
    canUpload: !!adapter.upload,
    upload: (file: Omit<OfficeUpload, 'customerId'>) =>
      adapter.upload ? r.run('upload', () => adapter.upload!({ ...file, customerId })) : Promise.resolve(null),
  };
}

/** The firm's customers, each with their open records and last activity, newest first. An adapter without `customers` reads nothing. */
export function useCrmCustomers<V extends CustomersView>({ uid, adapter }: Host<{ customers?(): Promise<V> }>) {
  const q = useQuery({
    queryKey: crmKeys.customers(uid),
    queryFn: () => adapter.customers!(),
    enabled: !!uid && !!adapter.customers,
    staleTime: 15_000,
  });
  const { data, loadFailed } = crmReadState<V>(q);
  return {
    loading: q.isLoading,
    loadFailed,
    customers: data?.customers ?? [],
    viewer: (data?.viewer ?? null) as V['viewer'] | null,
    refresh: () => q.refetch(),
  };
}

// ── Team ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A team invitation just made or sent again: the link (to copy) and whether the e-mail went. */
export interface CrmTeamInviteSent { url: string; inviteId: string; emailed: boolean }

/**
 * The owner's team page: who asks to join (approve as a role / decline), the team (change a role, remove), invitations
 * by e-mail with the role decided (resend, withdraw). Every change is the owner's and is kept.
 */
export function useCrmTeam<V extends TeamView>({ uid, adapter }: Host<Commands & { team?(): Promise<V> }>) {
  const q = useQuery({
    queryKey: crmKeys.team(uid),
    queryFn: () => adapter.team!(),
    enabled: !!uid && !!adapter.team,
    staleTime: 15_000,
  });
  const r = useCrmRunner(uid);
  const { data, loadFailed } = crmReadState<V>(q);
  const [lastInvite, setLastInvite] = useState<CrmTeamInviteSent | null>(null);
  const after = async <T,>(out: T | null) => { if (out !== null) await q.refetch(); return out; };
  return {
    loading: q.isLoading,
    loadFailed,
    view: data,
    pending: data?.requests.filter((x) => x.state === 'pending') ?? [],
    declined: data?.requests.filter((x) => x.state === 'declined') ?? [],
    canManage: !!data?.viewer.permissions.includes('crm.settings'),
    seatsLeft: data ? Math.max(0, data.seatLimit - data.members.filter((m) => m.role !== 'owner').length) : 0,
    busy: r.busy, error: r.error, clearError: r.clearError,
    lastInvite, clearLastInvite: () => setLastInvite(null),
    refresh: () => q.refetch(),
    approve: (loginUid: string, role: CrmAssignableRole) => r.run(`approve:${loginUid}`, () => adapter.command({ command: 'teamApprove', loginUid, role })).then(after),
    decline: (loginUid: string) => r.run(`decline:${loginUid}`, () => adapter.command({ command: 'teamDecline', loginUid })).then(after),
    setRole: (loginUid: string, role: CrmAssignableRole) => r.run(`role:${loginUid}`, () => adapter.command({ command: 'teamSetRole', loginUid, role })).then(after),
    remove: (loginUid: string) => r.run(`remove:${loginUid}`, () => adapter.command({ command: 'teamRemove', loginUid })).then(after),
    invite: async (email: string, role: CrmAssignableRole, locale?: OfficeLocale) => {
      const out = await r.run('invite', () => adapter.command<CrmTeamInviteSent>({ command: 'teamInvite', email, role, ...(locale ? { locale } : {}) }));
      if (out) { setLastInvite(out); await q.refetch(); }
      return out;
    },
    resend: async (inviteId: string) => {
      const out = await r.run(`resend:${inviteId}`, () => adapter.command<CrmTeamInviteSent>({ command: 'teamInviteResend', inviteId }));
      if (out) { setLastInvite(out); await q.refetch(); }
      return out;
    },
    cancelInvite: (inviteId: string) => r.run(`cancel:${inviteId}`, () => adapter.command({ command: 'teamInviteCancel', inviteId })).then(after),
  };
}

// ── Enquiries ────────────────────────────────────────────────────────────────────────────────────────────────────────

export function useCrmEnquiries<V extends EnquiriesView>({ uid, adapter }: Host<Commands & { enquiries?(): Promise<V> }>) {
  const q = useQuery({
    queryKey: crmKeys.enquiries(uid),
    queryFn: () => adapter.enquiries!(),
    enabled: !!uid && !!adapter.enquiries,
    staleTime: 15_000,
    refetchInterval: CRM_WORKBENCH_REFRESH_MS,
  });
  const r = useCrmRunner(uid);
  const { data, loadFailed } = crmReadState<V>(q);
  const after = async <T,>(out: T | null) => { if (out !== null) await q.refetch(); return out; };
  return {
    loading: q.isLoading,
    loadFailed,
    view: data,
    open: data?.enquiries.filter((e) => e.state === 'open') ?? [],
    done: data?.enquiries.filter((e) => e.state !== 'open') ?? [],
    canEdit: !!data?.viewer.permissions.includes('crm.edit'),
    busy: r.busy, error: r.error, clearError: r.clearError,
    refresh: () => q.refetch(),
    /** Answer by e-mail (the reply goes from the firm, the person replies to the owner). */
    reply: (enquiryId: string, text: string) => r.run(`reply:${enquiryId}`, () => adapter.command({ command: 'enquiryReply', enquiryId, text })).then(after),
    close: (enquiryId: string) => r.run(`close:${enquiryId}`, () => adapter.command({ command: 'enquiryClose', enquiryId })).then(after),
    // Following them up; absent `followUp`: this firm answers and closes, nothing else.
    followUp: data?.followUp,
    todo: enquiriesToDo(data?.enquiries ?? []),
    canGiveOut: !!data?.viewer.permissions.includes('crm.review'),
    /** They pressed WhatsApp or the phone: the wait stops; what came of it is asked next. */
    contacted: (enquiryId: string, way: ContactWay) => r.run(`follow:${enquiryId}`, () => adapter.command({ command: 'enquiryFollowUp', enquiryId, contacted: way })).then(after),
    follow: (command: Extract<OfficeCommand, { command: 'enquiryFollowUp' }>) => r.run(`follow:${command.enquiryId}`, () => adapter.command(command)).then(after),
    give: (enquiryId: string, ownerUid: string | null) => r.run(`give:${enquiryId}`, () => adapter.command({ command: 'enquiryAssign', enquiryId, ownerUid })).then(after),
    handOver: (fromUid: string, toUid: string) => r.run('handOver', () => adapter.command({ command: 'enquiriesHandOver', fromUid, toUid })).then(after),
    add: (i: { name: string; phone?: string; email?: string; message?: string }) => r.run('add', () => adapter.command({ command: 'enquiryAdd', ...i })).then(after),
  };
}

// ── What the firm offers on its website, and the times agreed ────────────────────────────────────────────────────────

export function useCrmCatalogue<V extends CatalogueView>({ uid, adapter }: Host<Commands & { catalogue?(): Promise<V> }>) {
  const q = useQuery({ queryKey: crmKeys.catalogue(uid), queryFn: () => adapter.catalogue!(), enabled: !!uid && !!adapter.catalogue, staleTime: 15_000 });
  const r = useCrmRunner(uid);
  const s = crmReadState<V>(q);
  return {
    loading: s.loading, loadFailed: s.loadFailed, view: s.data, items: (s.data?.items ?? []) as V['items'],
    canEdit: !!s.data?.viewer.permissions.includes('crm.edit'),
    busy: r.busy, error: r.error satisfies CrmActionError | null, clearError: r.clearError, refresh: () => q.refetch(),
    /** Add an item; it gets the next number unless one is said. */
    add: (item: ItemInput & { ref?: string }) => r.run('item:new', () => adapter.command<CatalogueItem>({ command: 'catalogueSave', ...item })),
  };
}

export function useCrmCatalogueItem<V extends CatalogueItemView>({ uid, adapter, itemRef }: Host<Commands & { catalogueItem?(ref: string): Promise<V>; uploadCataloguePhoto?(ref: string, photo: { contentType: CataloguePhotoType; bytes: Uint8Array }): Promise<CatalogueItem> }> & { readonly itemRef: string }) {
  const q = useQuery({ queryKey: crmKeys.catalogueItem(uid, itemRef), queryFn: () => adapter.catalogueItem!(itemRef), enabled: !!uid && !!itemRef && !!adapter.catalogueItem, staleTime: 10_000 });
  const r = useCrmRunner(uid);
  const s = crmReadState<V>(q);
  const item: V['item'] | null = s.data?.item ?? null;
  return {
    loading: s.loading, loadFailed: s.loadFailed, view: s.data, item,
    canEdit: !!s.data?.viewer.permissions.includes('crm.edit'),
    busy: r.busy, error: r.error satisfies CrmActionError | null, clearError: r.clearError, refresh: () => q.refetch(),
    /** The whole item as it should stand, against the version on screen (a price changed meanwhile is never lost). */
    save: (next: ItemInput) => r.run('save', () => adapter.command<CatalogueItem>({ command: 'catalogueSave', ref: itemRef, revision: item?.revision, ...next })),
    setStatus: (status: CatalogueItemStatus) => r.run(`status:${status}`, () => adapter.command<CatalogueItem>({ command: 'catalogueSetStatus', ref: itemRef, status })),
    canUpload: !!adapter.uploadCataloguePhoto,
    addPhotos: (photos: Array<{ contentType: CataloguePhotoType; bytes: Uint8Array }>) => r.run('photos', async () => {
      for (const p of photos) await adapter.uploadCataloguePhoto!(itemRef, p);
      return photos.length;
    }),
    /** The photos as they should stand, the cover first; one left out is taken away. */
    setPhotos: (photoIds: string[]) => r.run('photos', () => adapter.command<CatalogueItem>({ command: 'cataloguePhotos', ref: itemRef, photoIds })),
  };
}

export function useCrmAppointments<V extends AppointmentsView>({ uid, adapter, recordId }: Host<Commands & { appointments?(about?: { recordId?: string; fromIso?: string; toIso?: string }): Promise<V> }> & { readonly recordId?: string }) {
  const q = useQuery({
    queryKey: crmKeys.appointments(uid, recordId ?? ''), queryFn: () => adapter.appointments!(recordId ? { recordId } : {}),
    enabled: !!uid && !!adapter.appointments, staleTime: 15_000, refetchInterval: CRM_WORKBENCH_REFRESH_MS,
  });
  const r = useCrmRunner(uid);
  const s = crmReadState<V>(q);
  return {
    loading: s.loading, loadFailed: s.loadFailed, view: s.data, appointments: s.data?.appointments ?? [],
    canEdit: !!s.data?.viewer.permissions.includes('crm.edit'),
    busy: r.busy, error: r.error satisfies CrmActionError | null, clearError: r.clearError, refresh: () => q.refetch(),
    save: (a: AppointmentInput) => r.run('appointment', () => adapter.command<CrmAppointment>({ command: 'appointmentSave', ...a })),
    setStatus: (appointmentId: string, status: AppointmentStatus) => r.run(`appointment:${appointmentId}`, () => adapter.command<CrmAppointment>({ command: 'appointmentSetStatus', appointmentId, status })),
  };
}
