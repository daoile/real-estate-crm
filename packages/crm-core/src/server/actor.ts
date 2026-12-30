/** Who is acting. Signing in is the host's; it hands the core one of these. `cspUid` is the firm whose CRM it is. */
import type { CrmPermission, CrmSeat } from '../vocab';
import { crmError } from './errors';

export interface StaffActor {
  side: 'staff';
  cspUid: string;
  /** The person as the CRM names them. The owner is always the firm itself. */
  actorUid: string;
  /** The login at the keyboard, when it differs. */
  loginUid?: string;
  seat: CrmSeat;
  permissions: readonly CrmPermission[];
}
export interface CustomerActor {
  side: 'customer';
  cspUid: string;
  actorUid: string;
  customerId: string;
}
/** The CRM acting by itself; the timeline names it by `actorUid`. */
export interface SystemActor {
  side: 'system';
  cspUid: string;
  actorUid: string;
}
export type Actor = StaffActor | CustomerActor | SystemActor;

export function hasCrmPermission(actor: Actor, permission: CrmPermission): boolean {
  return actor.side === 'staff' && actor.permissions.includes(permission);
}
export function assertCrmPermission<A extends Actor>(actor: A, permission: CrmPermission): asserts actor is Extract<A, { side: 'staff' }> {
  if (!hasCrmPermission(actor, permission)) throw crmError('forbidden', `no_access:${permission}`);
}
/** What someone has read is written only by the person themself, never by a support session. */
export function writesPersonalState(actor: Actor): boolean {
  if (actor.side === 'customer') return true;
  return actor.side === 'staff' && actor.seat !== 'support';
}
export function readerKeyOf(actor: Actor): string {
  return `${actor.side}_${actor.actorUid}`;
}
