/** What the hooks have in common: what a screen shows of a read, and one write lane a screen with its own busy and error. */
import { useCallback, useRef } from 'react';
import { crmKeys } from './keys';
import { useWriteLane } from './lane';
import { crmRefusalReason } from './logic';

export type Uid = string | null | undefined;

/** An action that failed: which one, and the server's reason when it gave one (else null = "try again"). */
export interface CrmActionError { action: string; reason: string | null }

/** A fresh idempotency key (the server makes the same request once, however often it is sent). */
function freshKey(): string {
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** The server said no (no access, gone, signed out) — not a connection that failed. */
function isRefusal(e: unknown): boolean {
  return crmRefusalReason(e) !== null || /permission-denied|unauthenticated|not-found|forbidden|not_found/.test(String((e as { code?: unknown } | null)?.code ?? ''));
}
/**
 * What a screen shows of a read: what it held before stays on screen while the server is asked again, and through a failed
 * connection; a refusal takes it off — someone removed from the team keeps nothing.
 */
export function crmReadState<T>(q: { data: T | undefined; isLoading: boolean; isError: boolean; error: unknown }): { data: T | null; loading: boolean; loadFailed: boolean } {
  const data = q.isError && isRefusal(q.error) ? null : q.data ?? null;
  return { data, loading: q.isLoading, loadFailed: q.isError && data === null };
}

/**
 * One write lane per screen: the writes are the server's to decide (a step moves only if its rules allow), so nothing is
 * shown ahead — the lane is the office's whole prefix and settling re-reads every view (a refusal too: `stale_revision`
 * then shows the newer state). The in-flight action and the last failure come from the mutation itself. Keys for create-type
 * commands survive a failed try (a retry sends the same key, so a request that did land is not made twice) and reset on success.
 */
export function useCrmRunner(uid: Uid) {
  const keys = useRef(new Map<string, string>());
  const keyFor = useCallback((action: string) => {
    let k = keys.current.get(action);
    if (!k) { k = freshKey(); keys.current.set(action, k); }
    return k;
  }, []);
  const m = useWriteLane(crmKeys.all(uid), 'reread');
  // Something only asked for (a file's link, a paper, a message read): nothing changed, so no view is read again.
  const asked = useWriteLane([...crmKeys.all(uid), 'asked'], 'keep');
  const inFlight = m.isPending ? m : asked.isPending ? asked : null;
  const busy = inFlight?.variables?.action ?? null;
  const failed = m.isError ? m : asked.isError ? asked : null;
  const error: CrmActionError | null = failed?.variables ? { action: failed.variables.action, reason: crmRefusalReason(failed.error) } : null;
  /** Run `call` as `action`: its result, or null when it failed (the error is then `error`). */
  const run = <T,>(action: string, call: () => Promise<T>): Promise<T | null> => {
    asked.reset();
    return m.mutateAsync({ action, call }).then((out) => { keys.current.delete(action); return out as T; }, () => null);
  };
  const ask = <T,>(action: string, call: () => Promise<T>): Promise<T | null> => {
    if (!m.isPending) m.reset();
    return asked.mutateAsync({ action, call }).then((out) => out as T, () => null);
  };
  return { busy, error, run, ask, keyFor, clearError: () => { m.reset(); asked.reset(); } };
}
