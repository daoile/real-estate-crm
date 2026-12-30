/** The firm's team: who asks to join, who is invited, and what happened to each — kept. */
import type { CrmAssignableRole, CrmPermission, CrmStaffRole, CrmTeamEventKind, CrmTeamRequestState, CrmTeamRequestVia } from './vocab';

/** One per person and firm. */
export interface CrmTeamRequest {
  loginUid: string;
  slug: string;
  email?: string;
  displayName?: string;
  state: CrmTeamRequestState;
  via: CrmTeamRequestVia;
  requestedAtIso: string;
  decidedAtIso?: string;
  /** The owner who decided (or `system` where the team is open). */
  decidedByUid?: string;
  /** The role it was approved as. */
  role?: CrmAssignableRole;
}

/** The owner invites a person by e-mail, the role decided: 7 days, used once. */
export interface CrmTeamInvite {
  id: string;
  email: string;
  role: CrmAssignableRole;
  /** SHA-256 of the token in the link (the token itself is never stored). */
  tokenSha256: string;
  invitedByUid: string;
  createdAtIso: string;
  expiresAtIso: string;
  lastSentAtIso: string;
  sentCount: number;
  usedByUid?: string;
  usedAtIso?: string;
  cancelledAtIso?: string;
}

/** Never changed once written. */
export interface CrmTeamEvent {
  id: string;
  kind: CrmTeamEventKind;
  /** The person it is about (their login), when they have one yet. */
  loginUid?: string;
  email?: string;
  role?: CrmAssignableRole;
  fromRole?: CrmAssignableRole;
  /** Who did it: the owner's or a staff login, `system` where the team is open. */
  byUid: string;
  atIso: string;
}

export interface CrmTeamMember {
  uid: string;
  label: string;
  email?: string;
  role: CrmStaffRole;
  /** A seat from before roles: no role yet (the owner gives one), the permissions it was ticked. */
  legacy?: boolean;
  permissions: readonly CrmPermission[];
  sinceIso?: string;
}
