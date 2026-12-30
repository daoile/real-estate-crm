// SPDX-License-Identifier: AGPL-3.0-or-later
/** Whether this CRM keeps its data here or in SnapLedger, and what it remembers of the move. */
import { randomBytes } from 'node:crypto';
import type { LocalizedText } from '@snapledger/crm-core';
import { crmError, type CrmDatabase } from '@snapledger/crm-core/server';
import type { Crm } from '../runtime';

export const LINK_PATH = 'agency/snapledger';
/** A field that is plain words here and a list of choices there: field → choice → its names. */
export type Choices = Record<string, Record<string, Partial<LocalizedText>>>;
export interface Counts { customers: number; listings: number; photos: number; live: number; deals: number }
export interface LinkDoc {
  /** What this server calls itself there, made once: the same rows sent again are known by it. */
  from: string;
  state: 'here' | 'moving' | 'there';
  /** The last sign of life of a move: a browser closed half-way does not hold the office up for ever. */
  beatMs?: number;
  movedAtIso?: string; counts?: Counts; choices?: Choices;
}
const HOLD_MS = 10 * 60_000;

export const readLink = async (db: CrmDatabase): Promise<LinkDoc | null> => (await db.doc(LINK_PATH).get<LinkDoc>()).data() ?? null;
export async function ownLink(db: CrmDatabase): Promise<LinkDoc> {
  const fresh: LinkDoc = { from: `crm_${randomBytes(18).toString('base64url')}`, state: 'here' };
  return db.runTransaction(async (tx) => {
    const ref = db.doc(LINK_PATH);
    const was = (await tx.get<LinkDoc>(ref)).data();
    if (!was) tx.set(ref, fresh);
    return was ?? fresh;
  });
}
export const setLink = (db: CrmDatabase, more: Partial<LinkDoc>): Promise<void> => db.doc(LINK_PATH).set(more, { merge: true });
/** The office works with SnapLedger's data. */
export const isThere = async (crm: Pick<Crm, 'db' | 'snapledger'>): Promise<boolean> => !!crm.snapledger && (await readLink(crm.db))?.state === 'there';
/** Nothing is changed here while it is being carried over. */
export async function assertNotMoving(db: CrmDatabase, nowMs = Date.now()): Promise<void> {
  const l = await readLink(db);
  if (l?.state === 'moving' && (l.beatMs ?? 0) > nowMs - HOLD_MS) throw crmError('failed_precondition', 'moving_now', 'The data is being moved to SnapLedger');
}
