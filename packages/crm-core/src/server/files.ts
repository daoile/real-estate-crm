/**
 * Client files. The server reserves a path (`crmUploads/{fileId}`) and the browser puts the file there; registering it reads
 * the bytes back, checks their size and SHA-256 against what the client said, and only then writes the client document. A
 * customer's files arrive in their own inbox and are moved in. Nobody reads them but through a link staff ask for.
 */
import { createHash } from 'node:crypto';
import { CRM_UPLOAD_MAX_BYTES, CRM_UPLOAD_TYPES, type CoreClientDocument, type CrmDocumentLink } from '../records';
import { assertCrmPermission, type Actor } from './actor';
import type { CrmDatabase } from './db';
import { eventFrom, nowOf, randomId, securityNowOf, stripUndefined, type CoreContext } from './engine';
import { crmError } from './errors';
import { corePaths, crmFilePath, crmInboxUploadPath } from './paths';
import type { CrmStorage } from './storage';

const UPLOAD_TTL_MS = 60 * 60 * 1000;

export const sha256Hex = (b: Buffer | Uint8Array) => createHash('sha256').update(b).digest('hex');

interface UploadReservation {
  fileId: string;
  customerId: string;
  recordId?: string;
  personId?: string;
  personName?: string;
  docType: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** Where the browser PUTs it. */
  uploadPath: string;
  /** Where it lives once registered. */
  finalPath: string;
  uploaderSide: 'staff' | 'customer';
  uploaderUid: string;
  /** The bucket the browser uploads to and the server reads from. */
  bucket: string;
  expiresAtIso: string;
}

export interface StartUploadInput {
  customerId?: string;
  recordId?: string;
  personId?: string;
  docType: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/** The name behind a person id now: whose people they are is the trade's. */
export type PersonNameOf<D extends CrmDatabase> = (db: D, who: { cspUid: string; customerId: string; recordId?: string; personId: string }) => Promise<string | undefined>;

export function uploadCommand<D extends CrmDatabase>(personNameOf: PersonNameOf<D>) {
  return async function startClientUploadCore(db: D, storage: CrmStorage, actor: Actor, input: StartUploadInput, ctx?: CoreContext): Promise<{ fileId: string; uploadPath: string; bucket: string; expiresAtIso: string }> {
    if (actor.side === 'system') throw crmError('forbidden', 'system_cannot_upload');
    if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
    const customerId = actor.side === 'customer' ? actor.customerId : input.customerId;
    if (!customerId) throw crmError('invalid_argument', 'customer_required');
    if (!CRM_UPLOAD_TYPES.includes(input.contentType)) throw crmError('invalid_argument', 'file_type', 'PDF, a photo or a Word document');
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > CRM_UPLOAD_MAX_BYTES) throw crmError('invalid_argument', 'file_size', 'Up to 25 MB');
    if (!/^[a-z0-9_.-]{1,60}$/i.test(input.docType)) throw crmError('invalid_argument', 'doc_type');
    const customer = await db.doc(corePaths.customer(actor.cspUid, customerId)).get();
    if (!customer.exists) throw crmError('not_found', 'customer_missing');
    if (input.recordId) {
      const rec = await db.doc(corePaths.record(actor.cspUid, input.recordId)).get();
      if (!rec.exists || (rec.data() as { customerId: string }).customerId !== customerId) throw crmError('not_found', 'record_missing');
    }
    // The reservation's life is a security timer (its signed upload link expires with it): the real clock.
    const at = securityNowOf(ctx);
    const fileId = randomId('file');
    const finalPath = crmFilePath(actor.cspUid, customerId, fileId, input.fileName);
    const r: UploadReservation = {
      fileId, customerId, docType: input.docType, fileName: input.fileName.slice(0, 200), contentType: input.contentType, sizeBytes: input.sizeBytes,
      uploadPath: actor.side === 'customer' ? crmInboxUploadPath(actor.actorUid, fileId, input.fileName) : finalPath, finalPath,
      uploaderSide: actor.side, uploaderUid: actor.actorUid, bucket: storage.buckets.default, expiresAtIso: new Date(at.getTime() + UPLOAD_TTL_MS).toISOString(),
    };
    if (input.recordId) r.recordId = input.recordId;
    if (input.personId) {
      r.personId = input.personId;
      const name = await personNameOf(db, { cspUid: actor.cspUid, customerId, recordId: input.recordId, personId: input.personId });
      if (name) r.personName = name;
    }
    await db.doc(corePaths.upload(actor.cspUid, fileId)).set(r);
    return { fileId, uploadPath: r.uploadPath, bucket: r.bucket, expiresAtIso: r.expiresAtIso };
  };
}

/** Register an uploaded file: the bytes must be there, within the size, and hash to the SHA-256 the client named. */
export async function registerClientDocumentCore(
  db: CrmDatabase, storage: CrmStorage, actor: Actor, input: { fileId: string; sha256: string }, ctx?: CoreContext,
): Promise<CoreClientDocument> {
  if (actor.side === 'system') throw crmError('forbidden', 'system_cannot_upload');
  if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
  const resRef = db.doc(corePaths.upload(actor.cspUid, input.fileId));
  const resSnap = await resRef.get();
  const docRef = db.doc(corePaths.document(actor.cspUid, input.fileId));
  if (!resSnap.exists) {
    const done = await docRef.get();
    if (done.exists && (done.data() as CoreClientDocument).uploadedByUid === actor.actorUid) return done.data() as CoreClientDocument;
    throw crmError('not_found', 'upload_missing');
  }
  const r = resSnap.data() as UploadReservation;
  if (r.uploaderUid !== actor.actorUid) throw crmError('not_found', 'upload_missing');
  const at = nowOf(ctx);
  if (r.expiresAtIso < securityNowOf(ctx).toISOString()) throw crmError('failed_precondition', 'upload_expired');
  let bytes: Buffer;
  const b = { bucket: r.bucket };
  try { bytes = await storage.download(r.uploadPath, b); } catch { throw crmError('failed_precondition', 'file_not_uploaded', 'The file has not arrived yet'); }
  if (bytes.length > CRM_UPLOAD_MAX_BYTES) { await storage.delete(r.uploadPath, b).catch(() => undefined); throw crmError('invalid_argument', 'file_size'); }
  const sha = sha256Hex(bytes);
  if (sha !== input.sha256.toLowerCase()) {
    await storage.delete(r.uploadPath, b).catch(() => undefined);
    await resRef.delete();
    throw crmError('invalid_argument', 'sha256_mismatch', 'The file that arrived is not the one sent — upload it again');
  }
  if (r.uploadPath !== r.finalPath) await storage.move(r.uploadPath, r.finalPath, { srcBucket: r.bucket, destBucket: r.bucket });
  const doc: CoreClientDocument = {
    id: input.fileId, customerId: r.customerId, docType: r.docType, fileName: r.fileName, contentType: r.contentType, sizeBytes: bytes.length,
    sha256: sha, storagePath: r.finalPath, bucket: r.bucket, uploadedBy: r.uploaderSide, uploadedByUid: r.uploaderUid, createdAtIso: at.toISOString(),
  };
  if (r.recordId) doc.recordId = r.recordId;
  if (r.personId) doc.personId = r.personId;
  if (r.personName) doc.personName = r.personName;
  await db.runTransaction(async (tx) => {
    tx.set(docRef, doc);
    tx.delete(resRef);
    if (r.recordId) {
      const e = eventFrom({ id: r.recordId, customerId: r.customerId }, actor, at, { kind: 'document_uploaded', detail: { documentId: doc.id, docType: doc.docType } });
      tx.set(db.doc(corePaths.event(actor.cspUid, e.id)), stripUndefined(e as unknown as Record<string, unknown>));
    }
  });
  return doc;
}

/** How long a client-file link stays open: long enough to view or save it, short enough that a forwarded link dies. */
export const CRM_DOCUMENT_LINK_MINUTES = 15;

/**
 * A short-lived link to one client file, for staff who may read the CRM. The bytes stay unreadable from the browser;
 * the host signs the link (`sign`) — never a public one.
 */
export async function documentLinkCore(
  db: CrmDatabase, actor: Actor, input: { documentId: string },
  sign: (doc: CoreClientDocument, expiresAt: Date) => Promise<string>, ctx?: CoreContext,
): Promise<CrmDocumentLink> {
  assertCrmPermission(actor, 'crm.view');
  const snap = await db.doc(corePaths.document(actor.cspUid, input.documentId)).get();
  if (!snap.exists) throw crmError('not_found', 'document_missing');
  const doc = snap.data() as CoreClientDocument;
  const expiresAt = new Date(securityNowOf(ctx).getTime() + CRM_DOCUMENT_LINK_MINUTES * 60_000);
  return { url: await sign(doc, expiresAt), fileName: doc.fileName, contentType: doc.contentType, expiresAtIso: expiresAt.toISOString() };
}
