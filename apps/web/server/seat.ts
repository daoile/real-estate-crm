// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who is at the keyboard, as the CRM knows them. Asked on every call: a role changed or a person suspended counts from the next one. */
import { CRM_PERMISSIONS, staffEntryPermissions, type CrmStaffRole } from '@snapledger/crm-core';
import { crmError, type CrmDatabase, type StaffActor } from '@snapledger/crm-core/server';
import { FIRM, firmSettings, isSuspended } from './agency';
import type { Login } from './logins';

export const OWNER_PATH = 'agency/owner';
export interface OwnerDoc { loginId: string; email: string; name: string; atIso: string; /** Being made: a sign-up in progress holds the place for two minutes. */ pending?: true }

export const readOwner = async (db: CrmDatabase): Promise<OwnerDoc | null> => (await db.doc(OWNER_PATH).get<OwnerDoc>()).data() ?? null;

export interface Seat { actor: StaffActor; role: CrmStaffRole; name: string; email: string }
/** The person's place, or a refusal: `unauthenticated` nobody signed in, `not_on_team`, `person_suspended`. */
export async function seatOf(db: CrmDatabase, login: Login | null): Promise<Seat> {
  if (!login) throw crmError('unauthenticated', 'signed_out');
  const [owner, settings] = await Promise.all([readOwner(db), firmSettings(db)]);
  const who = { name: login.name, email: login.email };
  if (owner && !owner.pending && owner.loginId === login.id) {
    return { ...who, role: 'owner', actor: { side: 'staff', cspUid: FIRM, actorUid: FIRM, loginUid: login.id, seat: 'owner', permissions: CRM_PERMISSIONS } };
  }
  const entry = settings.staff.find((s) => s.uid === login.id);
  if (!entry) throw crmError('forbidden', 'not_on_team');
  if (isSuspended(entry) || !entry.role) throw crmError('forbidden', 'person_suspended');
  return { ...who, role: entry.role, actor: { side: 'staff', cspUid: FIRM, actorUid: login.id, loginUid: login.id, seat: 'staff', permissions: staffEntryPermissions(entry) } };
}
