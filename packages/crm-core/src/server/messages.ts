/**
 * Messages on a record between the customer and the firm, and who has read what. A read marker is a person's own: only they write
 * it, so a support session reads a thread without marking it read for anyone.
 */
import type { CrmRecord, ServiceRecordMessage } from '../records';
import { assertCrmPermission, readerKeyOf, writesPersonalState, type Actor } from './actor';
import type { CrmDatabase } from './db';
import { assertSees, keyedId, nowOf, randomId, type CoreContext } from './engine';
import { crmError } from './errors';
import { corePaths } from './paths';

async function readRecord(db: CrmDatabase, actor: Actor, recordId: string): Promise<CrmRecord> {
  const snap = await db.doc(corePaths.record(actor.cspUid, recordId)).get();
  if (!snap.exists) throw crmError('not_found', 'record_missing');
  const rec = snap.data() as CrmRecord;
  assertSees(actor, rec);
  return rec;
}

export async function postRecordMessageCore(
  db: CrmDatabase, actor: Actor, input: { recordId: string; text: string; idempotencyKey?: string }, ctx?: CoreContext,
): Promise<ServiceRecordMessage> {
  if (actor.side === 'staff') assertCrmPermission(actor, 'crm.edit');
  const text = input.text.trim();
  if (!text || text.length > 4000) throw crmError('invalid_argument', 'text_length', 'A message of 1 to 4000 characters');
  const rec = await readRecord(db, actor, input.recordId);
  const at = nowOf(ctx);
  const id = input.idempotencyKey ? keyedId('msg', actor.cspUid, `${actor.actorUid}|${input.idempotencyKey}`) : randomId('msg');
  const ref = db.doc(corePaths.message(actor.cspUid, id));
  const prior = await ref.get();
  if (prior.exists) return prior.data() as ServiceRecordMessage;
  const msg: ServiceRecordMessage = {
    id, recordId: rec.id, customerId: rec.customerId, author: actor.side === 'staff' ? 'staff' : actor.side === 'customer' ? 'customer' : 'system',
    byUid: actor.actorUid, text, atIso: at.toISOString(),
  };
  await ref.set(msg);
  return msg;
}

export async function listRecordMessagesCore(db: CrmDatabase, actor: Actor, recordId: string): Promise<ServiceRecordMessage[]> {
  if (actor.side === 'staff') assertCrmPermission(actor, 'crm.view');
  await readRecord(db, actor, recordId);
  const snap = await db.collection(corePaths.messages(actor.cspUid)).where('recordId', '==', recordId).get();
  return snap.docs.map((d) => d.data() as ServiceRecordMessage).sort((a, b) => a.atIso.localeCompare(b.atIso) || a.id.localeCompare(b.id));
}

type ReadMarkers = { readerKey: string; byRecord: Record<string, string>; updatedAtIso: string };

/** Mark a record's thread read for the person acting. Returns false when the session writes no personal state. */
export async function markRecordReadCore(db: CrmDatabase, actor: Actor, input: { recordId: string }, ctx?: CoreContext): Promise<{ written: boolean }> {
  if (actor.side === 'staff') assertCrmPermission(actor, 'crm.view');
  await readRecord(db, actor, input.recordId);
  if (!writesPersonalState(actor)) return { written: false };
  const at = nowOf(ctx).toISOString();
  const key = readerKeyOf(actor);
  await db.doc(corePaths.reads(actor.cspUid, key)).set({ readerKey: key, byRecord: { [input.recordId]: at }, updatedAtIso: at }, { merge: true });
  return { written: true };
}

export async function readMarkersOf(db: CrmDatabase, actor: Actor): Promise<Record<string, string>> {
  const snap = await db.doc(corePaths.reads(actor.cspUid, readerKeyOf(actor))).get();
  return snap.exists ? ((snap.data() as ReadMarkers).byRecord ?? {}) : {};
}

/** Unread messages per record for the person acting: messages from the other side after their marker. */
export function unreadByRecord(actor: Actor, messages: ServiceRecordMessage[], markers: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of messages) {
    const fromOtherSide = actor.side === 'customer' ? m.author !== 'customer' : m.author === 'customer';
    if (!fromOtherSide) continue;
    const seen = markers[m.recordId];
    if (seen && m.atIso <= seen) continue;
    out[m.recordId] = (out[m.recordId] ?? 0) + 1;
  }
  return out;
}
