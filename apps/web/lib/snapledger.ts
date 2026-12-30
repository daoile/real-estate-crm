// SPDX-License-Identifier: AGPL-3.0-or-later
/** The Settings page's calls about SnapLedger. */
import type { Counts } from '@/server/snapledger/link';
import type { Outcome, Plan, Progress } from '@/server/snapledger/move';

export type { Counts, Outcome, Plan, Progress };
export interface LinkState { /** A connection code is set on this server. */ open: boolean; there: boolean; signedInAs?: string; movedAtIso?: string; counts?: Counts; left?: number }
/** The answer, or an error whose message is the reason. */
export async function askLink<T>(body: { do: string } & Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/snapledger', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const said = (await res?.json().catch(() => null)) as (T & { error?: { reason?: string } }) | null;
  if (res?.ok) return said as T;
  throw new Error(said?.error?.reason ?? 'failed');
}
/** Into SnapLedger, signed in, in a window of its own (opened by the press, or the browser would stop it). */
export async function openSnapLedger(): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  try { const { url } = await askLink<{ url: string }>({ do: 'open' }); if (tab) { tab.opener = null; tab.location.replace(url); } else window.location.assign(url); } catch (e) { tab?.close(); throw e; }
}
