/**
 * One write lane: the calls of a lane reach the server in the order they were made, the lane's reads in flight are dropped
 * before a write and read again after it — a refusal too, so the screen shows the newer state. Nothing is shown ahead of the
 * server: a record moves only if its rules allow. `keep`: something was only asked for, nothing changed.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

const tails = new Map<string, Promise<unknown>>();
function inOrder<T>(key: readonly unknown[], call: () => Promise<T>): Promise<T> {
  const hash = JSON.stringify(key);
  const run = (tails.get(hash) ?? Promise.resolve()).then(call);
  const tail = run.then(() => undefined, () => undefined);
  tails.set(hash, tail);
  void tail.then(() => { if (tails.get(hash) === tail) tails.delete(hash); });
  return run;
}

export interface CrmWrite { action: string; call: () => Promise<unknown> }
export function useWriteLane(key: readonly unknown[], settle: 'reread' | 'keep') {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (w: CrmWrite) => inOrder(key, () => w.call()),
    onMutate: () => qc.cancelQueries({ queryKey: key }),
    // Not waited for: the button is free once the server answered, not once everything is read again.
    onSettled: () => { if (settle === 'reread') void qc.invalidateQueries({ queryKey: key }); },
  });
}
