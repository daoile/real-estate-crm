/**
 * Asking a customer for papers: staff list the items, the customer puts a file on each and submits them together, staff approve or
 * send back each. The request's status follows from its items, and the record carries its requests still in play.
 */
import type { CoreClientDocument, CrmRecord, DocumentRequest, DocumentRequestItem } from '../records';
import { canMoveDocumentItem, documentRequestStatusOf, type CoreRecordEventKind, type DocumentRequestItemState } from '../vocab';
import { assertCrmPermission, type Actor } from './actor';
import type { CrmDatabase, CrmTransaction } from './db';
import { keyedId, mutateRecord, nowOf, randomId, stripUndefined, type CoreContext, type EventDraft } from './engine';
import { crmError } from './errors';
import { corePaths } from './paths';

export interface CreateDocumentRequestInput {
  recordId: string;
  note?: string;
  items: Array<{ name: string; note?: string; personId?: string; docType?: string }>;
  dueIso?: string;
  idempotencyKey?: string;
}

function moveItem(item: DocumentRequestItem, to: DocumentRequestItemState): void {
  if (!canMoveDocumentItem(item.state, to)) throw crmError('failed_precondition', 'item_state', `item '${item.name}' is ${item.state} and cannot become ${to}`);
  item.state = to;
}

/** Keep the record's summary in step with the request (in the same transaction). */
export function syncSummary(rec: CrmRecord, req: DocumentRequest): void {
  const rest = rec.openDocumentRequests.filter((r) => r.id !== req.id);
  rec.openDocumentRequests = req.status === 'open' || req.status === 'submitted' ? [...rest, { id: req.id, status: req.status }] : rest;
}

export async function createDocumentRequestCore(db: CrmDatabase, actor: Actor, input: CreateDocumentRequestInput, ctx?: CoreContext): Promise<DocumentRequest> {
  assertCrmPermission(actor, 'crm.edit');
  if (input.items.length < 1 || input.items.length > 20) throw crmError('invalid_argument', 'items_count', 'Ask for 1 to 20 items');
  for (const it of input.items) if (!it.name?.trim() || it.name.length > 200 || (it.note ?? '').length > 1000) throw crmError('invalid_argument', 'item_invalid');
  const at = nowOf(ctx);
  const id = input.idempotencyKey ? keyedId('dreq', actor.cspUid, `${input.recordId}|${input.idempotencyKey}`) : randomId('dreq');
  const ref = db.doc(corePaths.documentRequest(actor.cspUid, id));
  let created: DocumentRequest | null = null;
  await mutateRecord(db, actor, input.recordId, { at }, async (rec, tx) => {
    const prior = await tx.get(ref);
    if (prior.exists) { created = prior.data() as DocumentRequest; return { events: [] }; }
    if (rec.status === 'completed' || rec.status === 'cancelled') throw crmError('failed_precondition', 'record_closed');
    const req: DocumentRequest = {
      id, recordId: rec.id, customerId: rec.customerId, items: input.items.map((it, i) => stripUndefined({
        id: `item_${i + 1}`, name: it.name.trim(), note: it.note?.trim() || undefined, state: 'awaiting' as const, documentIds: [], personId: it.personId, docType: it.docType,
      })),
      status: 'open', createdByUid: actor.actorUid, createdAtIso: at.toISOString(),
    };
    if (input.note?.trim()) req.note = input.note.trim().slice(0, 2000);
    if (input.dueIso) req.dueIso = input.dueIso;
    syncSummary(rec, req);
    created = req;
    return { events: [{ kind: 'documents_requested', detail: { requestId: id, items: req.items.length } }], writes: [{ path: corePaths.documentRequest(actor.cspUid, id), data: req as unknown as Record<string, unknown> }] };
  });
  return created!;
}

/** Run a change on one request inside its record's transaction. */
async function mutateRequest(
  db: CrmDatabase, actor: Actor, requestId: string, at: Date,
  fn: (req: DocumentRequest, rec: CrmRecord, tx: CrmTransaction) => Promise<EventDraft<CoreRecordEventKind>[]> | EventDraft<CoreRecordEventKind>[],
): Promise<DocumentRequest> {
  const reqRef = db.doc(corePaths.documentRequest(actor.cspUid, requestId));
  const pre = await reqRef.get();
  if (!pre.exists) throw crmError('not_found', 'request_missing');
  const recordId = (pre.data() as DocumentRequest).recordId;
  let out: DocumentRequest | null = null;
  await mutateRecord(db, actor, recordId, { at }, async (rec, tx) => {
    const snap = await tx.get(reqRef);
    const req = structuredClone(snap.data() as DocumentRequest);
    if (actor.side === 'customer' && req.customerId !== actor.customerId) throw crmError('not_found', 'request_missing');
    if (req.status === 'cancelled' || req.status === 'completed') throw crmError('failed_precondition', 'request_closed');
    const events = await fn(req, rec, tx);
    req.status = documentRequestStatusOf(req.items);
    syncSummary(rec, req);
    out = req;
    return { events, writes: [{ path: corePaths.documentRequest(actor.cspUid, requestId), data: req as unknown as Record<string, unknown> }] };
  });
  return out!;
}

const itemOf = (req: DocumentRequest, itemId: string) => {
  const it = req.items.find((i) => i.id === itemId);
  if (!it) throw crmError('not_found', 'item_missing');
  return it;
};

/**
 * Put an uploaded file on an item. A customer's file waits for their "send"; a file staff put there for the customer is sent by
 * that act and goes to review, or a customer who never signs in would leave it waiting for good.
 */
export async function attachToItemCore(db: CrmDatabase, actor: Actor, input: { requestId: string; itemId: string; documentId: string }, ctx?: CoreContext): Promise<DocumentRequest> {
  if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
  if (actor.side === 'system') throw crmError('forbidden', 'system_cannot_upload');
  const at = nowOf(ctx);
  return mutateRequest(db, actor, input.requestId, at, async (req, _rec, tx) => {
    const doc = await tx.get(db.doc(corePaths.document(actor.cspUid, input.documentId)));
    if (!doc.exists || (doc.data() as { customerId: string }).customerId !== req.customerId) throw crmError('not_found', 'document_missing');
    const item = itemOf(req, input.itemId);
    if (actor.side === 'staff' && item.state === 'submitted') {
      // Another file on an item already sent: it joins the item under review.
      item.documentIds = [...item.documentIds, input.documentId];
      return [];
    }
    moveItem(item, 'ready_to_submit');
    item.documentIds = [...item.documentIds, input.documentId];
    delete item.rejectionReason;
    if (actor.side !== 'staff') return [];
    moveItem(item, 'submitted');
    if (!req.items.some((i) => i.state === 'awaiting' || i.state === 'ready_to_submit' || i.state === 'rejected')) req.submittedAtIso = at.toISOString();
    return [{ kind: 'documents_submitted', detail: { requestId: req.id, items: 1, filedBy: 'staff' } }];
  });
}

/** Take a file off an item before submitting. */
export async function detachFromItemCore(db: CrmDatabase, actor: Actor, input: { requestId: string; itemId: string }, ctx?: CoreContext): Promise<DocumentRequest> {
  if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
  return mutateRequest(db, actor, input.requestId, nowOf(ctx), (req) => {
    const item = itemOf(req, input.itemId);
    moveItem(item, 'awaiting');
    item.documentIds = [];
    return [];
  });
}

/** The customer submits every item at once — none may still be waiting for a file or carry an unanswered rejection. */
export async function submitDocumentRequestCore(db: CrmDatabase, actor: Actor, input: { requestId: string }, ctx?: CoreContext): Promise<DocumentRequest> {
  if (actor.side !== 'customer') throw crmError('forbidden', 'customer_only');
  const at = nowOf(ctx);
  return mutateRequest(db, actor, input.requestId, at, (req) => {
    const missing = req.items.filter((i) => i.state === 'awaiting' || i.state === 'rejected');
    if (missing.length) throw crmError('failed_precondition', 'items_missing', missing.map((i) => i.name).join(', '));
    const ready = req.items.filter((i) => i.state === 'ready_to_submit');
    if (!ready.length) throw crmError('failed_precondition', 'nothing_to_submit');
    for (const i of ready) moveItem(i, 'submitted');
    req.submittedAtIso = at.toISOString();
    return [{ kind: 'documents_submitted', detail: { requestId: req.id, items: ready.length } }];
  });
}

/** Staff approve or reject a submitted item; a rejection says why. Reviewed items are read-only. */
export async function reviewDocumentItemCore(
  db: CrmDatabase, actor: Actor, input: { requestId: string; itemId: string; decision: 'approved' | 'rejected'; reason?: string }, ctx?: CoreContext,
): Promise<DocumentRequest> {
  assertCrmPermission(actor, 'crm.edit');
  return mutateRequest(db, actor, input.requestId, nowOf(ctx), (req) => {
    const item = itemOf(req, input.itemId);
    const reason = (input.reason ?? '').trim();
    if (input.decision === 'rejected' && (!reason || reason.length > 1000)) throw crmError('invalid_argument', 'reason_required');
    moveItem(item, input.decision);
    if (input.decision === 'rejected') item.rejectionReason = reason;
    return [{ kind: 'document_item_reviewed', detail: { requestId: req.id, itemId: item.id, decision: input.decision, reason: reason || undefined } }];
  });
}

/**
 * Send back a file that did not come through a request: the customer is asked for it again, the file and the reason on the item.
 * One already under review on a request is sent back there.
 */
export async function returnDocumentCore(
  db: CrmDatabase, actor: Actor, input: { recordId: string; documentId: string; name: string; reason: string; idempotencyKey?: string }, ctx?: CoreContext,
): Promise<DocumentRequest> {
  assertCrmPermission(actor, 'crm.edit');
  const at = nowOf(ctx);
  const open = (await db.collection(corePaths.documentRequests(actor.cspUid)).where('recordId', '==', input.recordId).get()).docs.map((d) => d.data() as DocumentRequest).filter((q) => q.status !== 'cancelled' && q.status !== 'completed');
  for (const q of open) {
    const item = q.items.find((i) => i.state === 'submitted' && i.documentIds.includes(input.documentId));
    if (item) return reviewDocumentItemCore(db, actor, { requestId: q.id, itemId: item.id, decision: 'rejected', reason: input.reason }, ctx);
  }
  const id = input.idempotencyKey ? keyedId('dreq', actor.cspUid, `${input.recordId}|${input.idempotencyKey}`) : randomId('dreq');
  const ref = db.doc(corePaths.documentRequest(actor.cspUid, id));
  let created: DocumentRequest | null = null;
  await mutateRecord(db, actor, input.recordId, { at }, async (rec, tx) => {
    const [prior, docSnap] = await Promise.all([tx.get(ref), tx.get(db.doc(corePaths.document(actor.cspUid, input.documentId)))]);
    if (prior.exists) { created = prior.data() as DocumentRequest; return { events: [] }; }
    if (rec.status === 'completed' || rec.status === 'cancelled') throw crmError('failed_precondition', 'record_closed');
    const doc = docSnap.exists ? (docSnap.data() as CoreClientDocument) : null;
    if (!doc || doc.recordId !== rec.id) throw crmError('not_found', 'document_missing');
    const req: DocumentRequest = {
      id, recordId: rec.id, customerId: rec.customerId, status: 'open', createdByUid: actor.actorUid, createdAtIso: at.toISOString(),
      items: [stripUndefined({ id: 'item_1', name: input.name.trim(), state: 'rejected' as const, rejectionReason: input.reason.trim(), documentIds: [doc.id], personId: doc.personId, docType: doc.docType })],
    };
    syncSummary(rec, req);
    created = req;
    return {
      events: [{ kind: 'document_item_reviewed', detail: { requestId: id, itemId: 'item_1', documentId: doc.id, decision: 'rejected', reason: input.reason.trim() } }],
      writes: [{ path: corePaths.documentRequest(actor.cspUid, id), data: req as unknown as Record<string, unknown> }],
    };
  });
  return created!;
}

/** Staff close an item they no longer need (never one submitted and waiting for review). */
export async function closeDocumentItemCore(db: CrmDatabase, actor: Actor, input: { requestId: string; itemId: string }, ctx?: CoreContext): Promise<DocumentRequest> {
  assertCrmPermission(actor, 'crm.edit');
  return mutateRequest(db, actor, input.requestId, nowOf(ctx), (req) => {
    moveItem(itemOf(req, input.itemId), 'closed');
    return [];
  });
}

export async function cancelDocumentRequestCore(db: CrmDatabase, actor: Actor, input: { requestId: string }, ctx?: CoreContext): Promise<DocumentRequest> {
  assertCrmPermission(actor, 'crm.edit');
  const at = nowOf(ctx);
  const reqRef = db.doc(corePaths.documentRequest(actor.cspUid, input.requestId));
  const pre = await reqRef.get();
  if (!pre.exists) throw crmError('not_found', 'request_missing');
  let out: DocumentRequest | null = null;
  await mutateRecord(db, actor, (pre.data() as DocumentRequest).recordId, { at }, async (rec, tx) => {
    const req = structuredClone((await tx.get(reqRef)).data() as DocumentRequest);
    if (req.status === 'cancelled' || req.status === 'completed') throw crmError('failed_precondition', 'request_closed');
    req.status = 'cancelled';
    syncSummary(rec, req);
    out = req;
    return { events: [{ kind: 'documents_cancelled', detail: { requestId: req.id } }], writes: [{ path: corePaths.documentRequest(actor.cspUid, req.id), data: req as unknown as Record<string, unknown> }] };
  });
  return out!;
}
