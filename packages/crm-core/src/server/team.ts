/**
 * The firm's team. A person asks to join; the owner approves them as a role, or declines. An invitation decides the role
 * before the person signs up; an open team (a demonstration) takes everybody at once. Removing somebody takes their place
 * away; they may ask again. Only the owner decides (`crm.settings`, which no other role holds), and every change is kept.
 *
 * Signing in and what a place opens outside the CRM are the host's (`TeamSeats`).
 */
import { createHash, randomBytes } from 'node:crypto';
import { staffEntryPermissions, type CoreSettings, type CoreStaffEntry } from '../records';
import type { CrmTeamEvent, CrmTeamInvite, CrmTeamMember, CrmTeamRequest } from '../team';
import { CRM_TEAM_INVITE_DAYS, CRM_TEAM_SEAT_LIMIT, permissionsOfRole, type CrmAssignableRole } from '../vocab';
import type { TeamPage } from '../pages';
import { assertCrmPermission, type Actor, type StaffActor } from './actor';
import type { CrmDatabase } from './db';
import { stripUndefined } from './engine';
import { crmError } from './errors';
import { corePaths } from './paths';
import type { FirmSite } from './place';
import { readSettings } from './settings';

const MS_PER_DAY = 86_400_000;
export const SYSTEM_ACTOR = 'system';
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** A person's login, as the host keeps it. */
export interface TeamSeats<D extends CrmDatabase = CrmDatabase, E extends CoreStaffEntry = CoreStaffEntry> {
  isOwner(db: D, cspUid: string, loginUid: string): Promise<boolean>;
  owner(db: D, cspUid: string): Promise<{ displayName?: string; email?: string }>;
  /** Let the login in; what it returns is kept on the person's entry. `already`: they are on the team (a role change, a retry). */
  open(db: D, w: { cspUid: string; loginUid: string; byUid: string; nowIso: string; already?: E }): Promise<Partial<E>>;
  /** Take back what `open` gave. */
  close(db: D, w: { cspUid: string; entry: E; nowIso: string }): Promise<void>;
  /** The addresses invited another way whose invitation is still open. */
  alsoInvited?(db: D, cspUid: string, nowMs: number): Promise<string[]>;
  joinedOpenTeam?(db: D, w: { slug: string; loginUid: string; nowIso: string }): Promise<void>;
}

export interface TeamRequestInput {
  /** `openTeamRole`: everybody joins at once, as this. */
  site: FirmSite & { slug: string; openTeamRole?: CrmAssignableRole };
  loginUid: string;
  email?: string;
  emailVerified: boolean;
  displayName?: string;
  /** An owner's team invitation (the token in the link). */
  invitation?: string;
  nowMs: number;
}
export interface TeamDeps {
  nowMs: number;
  /** The firm's website address: invitation links are made from it. */
  siteUrl: string | null;
  /** Send the invitation e-mail (best effort: a failed send never undoes the invitation). */
  sendInvite?: (m: { to: string; role: CrmAssignableRole; url: string; expiresAtIso: string; locale?: string }) => Promise<void>;
  rand?: (n: number) => Buffer;
}
// ── What is written ─────────────────────────────────────────────────────────────────────────────────────────────────

export async function recordTeamEvent(db: CrmDatabase, cspUid: string, e: Omit<CrmTeamEvent, 'id'>): Promise<void> {
  const id = `${e.atIso.replace(/[^0-9]/g, '')}_${randomBytes(4).toString('hex')}`;
  await db.doc(corePaths.teamEvent(cspUid, id)).set(stripUndefined({ id, ...e }));
}

/** The staff entry list with `entry` put in (by uid). */
function withEntry<S extends CoreStaffEntry>(staff: readonly S[], entry: S): S[] {
  return [...staff.filter((s) => s.uid !== entry.uid), entry];
}

async function saveStaff(db: CrmDatabase, cspUid: string, staff: CoreStaffEntry[], nowIso: string): Promise<void> {
  await db.doc(corePaths.settings(cspUid)).set({ staff: staff.map((s) => stripUndefined(s)), updatedAtIso: nowIso }, { merge: true });
}

function entryFor(loginUid: string, role: CrmAssignableRole, nowIso: string, who: { email?: string; displayName?: string }): CoreStaffEntry {
  return stripUndefined({
    uid: loginUid,
    label: who.displayName?.trim() || who.email || undefined,
    email: who.email,
    role,
    permissions: [...permissionsOfRole(role)],
    sinceIso: nowIso,
  });
}

function ownerOnly(actor: Actor): asserts actor is StaffActor {
  assertCrmPermission(actor, 'crm.settings');
}

// ── Places and invitations ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * Whether the team has a place for `email`: not on it already, not invited already, and its people plus its open
 * invitations under the limit. `alsoInvited`: the open invitations the host sent another way.
 */
export async function assertTeamPlaceOpen(
  db: CrmDatabase, cspUid: string, email: string, nowMs: number, alsoInvited: readonly string[] = [],
): Promise<void> {
  const settings = await readSettings(db, cspUid);
  if (settings.staff.some((s) => s.email?.toLowerCase() === email)) throw crmError('failed_precondition', 'already_in_team', `${email} is already in the team`);
  const nowIso = new Date(nowMs).toISOString();
  const open = (await db.collection(corePaths.teamInvites(cspUid)).limit(200).get()).docs
    .map((d) => d.data() as CrmTeamInvite).filter((i) => !i.usedByUid && !i.cancelledAtIso && i.expiresAtIso >= nowIso);
  if (open.some((i) => i.email === email)) throw crmError('failed_precondition', 'already_invited', `${email} is already invited — resend it`);
  if (alsoInvited.includes(email)) throw crmError('failed_precondition', 'already_invited', `${email} is already invited — resend it`);
  if (settings.staff.length + open.length + alsoInvited.length >= CRM_TEAM_SEAT_LIMIT) {
    throw crmError('failed_precondition', 'team_full', `The team holds ${CRM_TEAM_SEAT_LIMIT} people`);
  }
}

/** A team invitation of this firm by its token (the token itself is never stored). */
export async function findTeamInvite(db: CrmDatabase, cspUid: string, token: string): Promise<CrmTeamInvite | null> {
  const snap = await db.collection(corePaths.teamInvites(cspUid)).where('tokenSha256', '==', sha256(token)).limit(1).get();
  return snap.empty ? null : (snap.docs[0].data() as CrmTeamInvite);
}

async function pendingRequest(db: CrmDatabase, cspUid: string, loginUid: string): Promise<CrmTeamRequest> {
  const snap = await db.doc(corePaths.teamRequest(cspUid, loginUid)).get();
  if (!snap.exists) throw crmError('not_found', 'team_request_unknown');
  return snap.data() as CrmTeamRequest;
}

function inviteUrl(siteUrl: string | null, token: string): string {
  if (!siteUrl) throw crmError('failed_precondition', 'portal_site_missing', 'Your website is not set up yet');
  return `${siteUrl.replace(/\/+$/, '')}/join#invitation=${token}`;
}

async function sendAndRecord(
  db: CrmDatabase, cspUid: string, inv: CrmTeamInvite, token: string, deps: TeamDeps, locale?: string,
): Promise<{ url: string; emailed: boolean }> {
  const url = inviteUrl(deps.siteUrl, token);
  let emailed = false;
  if (deps.sendInvite) {
    try {
      await deps.sendInvite({ to: inv.email, role: inv.role, url, expiresAtIso: inv.expiresAtIso, ...(locale ? { locale } : {}) });
      emailed = true;
    } catch (e) {
      console.warn('[crm.team] invitation e-mail not sent', (e as Error).message);
    }
  }
  return { url, emailed };
}

export async function teamDeclineCore(db: CrmDatabase, actor: Actor, input: { loginUid: string }, deps: Pick<TeamDeps, 'nowMs'>): Promise<{ ok: true }> {
  ownerOnly(actor);
  const req = await pendingRequest(db, actor.cspUid, input.loginUid);
  if (req.state !== 'pending') throw crmError('failed_precondition', 'team_request_decided', 'This request was already decided');
  const nowIso = new Date(deps.nowMs).toISOString();
  await db.doc(corePaths.teamRequest(actor.cspUid, input.loginUid)).set({ state: 'declined', decidedAtIso: nowIso, decidedByUid: actor.actorUid }, { merge: true });
  await recordTeamEvent(db, actor.cspUid, { kind: 'declined', loginUid: input.loginUid, email: req.email, byUid: actor.actorUid, atIso: nowIso });
  return { ok: true };
}

export async function teamInviteResendCore(
  db: CrmDatabase, actor: Actor, input: { inviteId: string }, deps: TeamDeps,
): Promise<{ inviteId: string; url: string; expiresAtIso: string; emailed: boolean }> {
  ownerOnly(actor);
  const ref = db.doc(corePaths.teamInvite(actor.cspUid, input.inviteId));
  const snap = await ref.get();
  if (!snap.exists) throw crmError('not_found', 'invitation_unknown');
  const inv = snap.data() as CrmTeamInvite;
  if (inv.usedByUid || inv.cancelledAtIso) throw crmError('failed_precondition', 'invitation_closed', 'This invitation is no longer open');
  // A new link: the one sent before stops working.
  const token = (deps.rand ?? randomBytes)(24).toString('base64url');
  const nowIso = new Date(deps.nowMs).toISOString();
  const next: CrmTeamInvite = {
    ...inv, tokenSha256: sha256(token), expiresAtIso: new Date(deps.nowMs + CRM_TEAM_INVITE_DAYS * MS_PER_DAY).toISOString(),
    lastSentAtIso: nowIso, sentCount: inv.sentCount + 1,
  };
  await ref.set(next);
  await recordTeamEvent(db, actor.cspUid, { kind: 'invite_resent', email: inv.email, role: inv.role, byUid: actor.actorUid, atIso: nowIso });
  const { url, emailed } = await sendAndRecord(db, actor.cspUid, next, token, deps);
  return { inviteId: inv.id, url, expiresAtIso: next.expiresAtIso, emailed };
}

export async function teamInviteCancelCore(db: CrmDatabase, actor: Actor, input: { inviteId: string }, deps: Pick<TeamDeps, 'nowMs'>): Promise<{ ok: true }> {
  ownerOnly(actor);
  const ref = db.doc(corePaths.teamInvite(actor.cspUid, input.inviteId));
  const snap = await ref.get();
  if (!snap.exists) throw crmError('not_found', 'invitation_unknown');
  const inv = snap.data() as CrmTeamInvite;
  if (inv.usedByUid) throw crmError('failed_precondition', 'invitation_closed', 'Already used — remove the person instead');
  const nowIso = new Date(deps.nowMs).toISOString();
  await ref.set({ cancelledAtIso: nowIso }, { merge: true });
  await recordTeamEvent(db, actor.cspUid, { kind: 'invite_cancelled', email: inv.email, role: inv.role, byUid: actor.actorUid, atIso: nowIso });
  return { ok: true };
}

// ── With the host's logins ──────────────────────────────────────────────────────────────────────────────────────────

interface TeamSettings<E extends CoreStaffEntry> extends CoreSettings { staff: E[] }

export function teamCommands<D extends CrmDatabase, E extends CoreStaffEntry>(seats: TeamSeats<D, E>) {
  const settingsOf = (db: D, cspUid: string) => readSettings<TeamSettings<E>>(db, cspUid);

  /** Seat the person and write their entry: the one way anybody joins a team (request, invitation or an open team). */
  async function seatMember(db: D, cspUid: string, loginUid: string, role: CrmAssignableRole, who: { email?: string; displayName?: string }, byUid: string, nowIso: string): Promise<void> {
    if (await seats.isOwner(db, cspUid, loginUid)) throw crmError('failed_precondition', 'owner_is_not_staff', 'The firm\'s own account is its owner');
    const already = (await settingsOf(db, cspUid)).staff.find((s) => s.uid === loginUid);
    const kept = await seats.open(db, { cspUid, loginUid, byUid, nowIso, already });
    const settings = await settingsOf(db, cspUid);
    await saveStaff(db, cspUid, withEntry(settings.staff, { ...entryFor(loginUid, role, nowIso, who), ...kept } as E), nowIso);
  }

  /**
   * A person asks to join the firm's team. A verified e-mail only (an unverified one could be anybody's). An invitation
   * for that e-mail joins at once as its role; an open team is joined at once; otherwise the request waits
   * for the owner. Asking again answers the same request (a declined one stays declined — the owner decided).
   */
  async function requestTeamJoinCore(db: D, input: TeamRequestInput): Promise<{ state: CrmTeamRequest['state']; role?: CrmAssignableRole }> {
    const { site, loginUid } = input;
    const cspUid = site.profileUid;
    if (await seats.isOwner(db, cspUid, loginUid)) throw crmError('failed_precondition', 'owner_is_not_staff', 'You are this firm\'s owner');
    if (!input.emailVerified) throw crmError('failed_precondition', 'email_not_verified', 'Confirm your e-mail address first');
    const nowIso = new Date(input.nowMs).toISOString();
    const settings = await settingsOf(db, cspUid);
    const seated = settings.staff.find((s) => s.uid === loginUid);
    const reqRef = db.doc(corePaths.teamRequest(cspUid, loginUid));
    const who = { email: input.email?.toLowerCase(), displayName: input.displayName };

    if (input.invitation) {
      const inv = await findTeamInvite(db, cspUid, input.invitation);
      if (!inv) throw crmError('not_found', 'invitation_unknown');
      if (inv.cancelledAtIso) throw crmError('failed_precondition', 'invitation_cancelled', 'This invitation was withdrawn');
      if (inv.usedByUid && inv.usedByUid !== loginUid) throw crmError('failed_precondition', 'invitation_used', 'This invitation was already used');
      if (!inv.usedByUid && inv.expiresAtIso < nowIso) throw crmError('failed_precondition', 'invitation_expired', 'This invitation has expired — ask for a new one');
      if (!who.email || who.email !== inv.email.toLowerCase()) throw crmError('forbidden', 'invitation_other_email', `This invitation is for ${inv.email}`);
      if (!inv.usedByUid) {
        await seatMember(db, cspUid, loginUid, inv.role, who, inv.invitedByUid, nowIso);
        await db.doc(corePaths.teamInvite(cspUid, inv.id)).set({ usedByUid: loginUid, usedAtIso: nowIso }, { merge: true });
        await reqRef.set(stripUndefined<CrmTeamRequest>({
          loginUid, slug: site.slug, email: who.email, displayName: who.displayName, state: 'approved', via: 'invitation',
          requestedAtIso: nowIso, decidedAtIso: nowIso, decidedByUid: inv.invitedByUid, role: inv.role,
        }));
        await recordTeamEvent(db, cspUid, { kind: 'invite_used', loginUid, email: who.email, role: inv.role, byUid: loginUid, atIso: nowIso });
      }
      return { state: 'approved', role: inv.role };
    }

    if (seated) return { state: 'approved', ...(seated.role ? { role: seated.role } : {}) };

    if (site.openTeamRole) {
      const role = site.openTeamRole;
      await seatMember(db, cspUid, loginUid, role, who, SYSTEM_ACTOR, nowIso);
      await reqRef.set(stripUndefined<CrmTeamRequest>({
        loginUid, slug: site.slug, email: who.email, displayName: who.displayName, state: 'approved', via: 'demo',
        requestedAtIso: nowIso, decidedAtIso: nowIso, decidedByUid: SYSTEM_ACTOR, role,
      }));
      await recordTeamEvent(db, cspUid, { kind: 'approved', loginUid, email: who.email, role, byUid: SYSTEM_ACTOR, atIso: nowIso });
      await seats.joinedOpenTeam?.(db, { slug: site.slug, loginUid, nowIso });
      return { state: 'approved', role };
    }

    const existing = await reqRef.get();
    // An approval whose seat is gone (the seat was taken away by another door) is no answer any more: a new request.
    if (existing.exists && (existing.data() as CrmTeamRequest).state !== 'approved') {
      const r = existing.data() as CrmTeamRequest;
      return { state: r.state, ...(r.role ? { role: r.role } : {}) };
    }
    await reqRef.set(stripUndefined<CrmTeamRequest>({
      loginUid, slug: site.slug, email: who.email, displayName: who.displayName, state: 'pending', via: 'site', requestedAtIso: nowIso,
    }));
    await recordTeamEvent(db, cspUid, { kind: 'requested', loginUid, email: who.email, byUid: loginUid, atIso: nowIso });
    return { state: 'pending' };
  }

  /** Invited another way and in: the person joins as that role, the invitation used. */
  async function joinInvitedTeamCore(db: D, input: { cspUid: string; loginUid: string; role: CrmAssignableRole; email: string; byUid: string; nowIso: string }): Promise<void> {
    await seatMember(db, input.cspUid, input.loginUid, input.role, { email: input.email }, input.byUid, input.nowIso);
    await recordTeamEvent(db, input.cspUid, { kind: 'invite_used', loginUid: input.loginUid, email: input.email, role: input.role, byUid: input.loginUid, atIso: input.nowIso });
  }

  /** Where the person stands with the firm's team (the website's `me`). */
  async function teamStandingOf(db: D, cspUid: string, loginUid: string): Promise<{
    staff?: E; request?: CrmTeamRequest;
  }> {
    const settings = await settingsOf(db, cspUid);
    const staff = settings.staff.find((s) => s.uid === loginUid);
    const req = await db.doc(corePaths.teamRequest(cspUid, loginUid)).get();
    return { ...(staff ? { staff } : {}), ...(req.exists ? { request: req.data() as CrmTeamRequest } : {}) };
  }

  async function teamViewCore(db: D, actor: Actor, deps: Pick<TeamDeps, 'nowMs' | 'siteUrl'>): Promise<TeamPage> {
    ownerOnly(actor);
    const cspUid = actor.cspUid;
    const settings = await readSettings(db, cspUid);
    const owner = await seats.owner(db, cspUid);
    const members: CrmTeamMember[] = [
      stripUndefined({ uid: cspUid, label: owner.displayName || owner.email || 'Owner', email: owner.email || undefined, role: 'owner' as const, permissions: permissionsOfRole('owner') }),
      ...settings.staff.map((s) => stripUndefined({
        uid: s.uid, label: s.label || s.email || s.uid, email: s.email, role: s.role ?? ('viewer' as const), legacy: s.role ? undefined : true,
        permissions: staffEntryPermissions(s), sinceIso: s.sinceIso,
      })),
    ];
    const reqSnap = await db.collection(corePaths.teamRequests(cspUid)).limit(200).get();
    const reqs = reqSnap.docs.map((d) => d.data() as CrmTeamRequest);
    const requests = [
      ...reqs.filter((r) => r.state === 'pending').sort((a, b) => b.requestedAtIso.localeCompare(a.requestedAtIso)),
      ...reqs.filter((r) => r.state === 'declined').sort((a, b) => (b.decidedAtIso ?? '').localeCompare(a.decidedAtIso ?? '')).slice(0, 10),
    ];
    const nowIso = new Date(deps.nowMs).toISOString();
    const invSnap = await db.collection(corePaths.teamInvites(cspUid)).limit(200).get();
    const invites = invSnap.docs
      .map((d) => d.data() as CrmTeamInvite)
      .filter((i) => !i.usedByUid && !i.cancelledAtIso)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .map(({ tokenSha256: _t, ...rest }) => ({ ...rest, expired: rest.expiresAtIso < nowIso }));
    return stripUndefined({
      members, requests, invites, seatLimit: CRM_TEAM_SEAT_LIMIT, siteUrl: deps.siteUrl ?? undefined,
    });
  }

  async function teamApproveCore(db: D, actor: Actor, input: { loginUid: string; role: CrmAssignableRole }, deps: Pick<TeamDeps, 'nowMs'>): Promise<{ ok: true }> {
    ownerOnly(actor);
    const req = await pendingRequest(db, actor.cspUid, input.loginUid);
    if (req.state === 'approved') throw crmError('failed_precondition', 'team_request_decided', 'Already in the team');
    const nowIso = new Date(deps.nowMs).toISOString();
    await seatMember(db, actor.cspUid, input.loginUid, input.role, { email: req.email, displayName: req.displayName }, actor.actorUid, nowIso);
    await db.doc(corePaths.teamRequest(actor.cspUid, input.loginUid)).set({ state: 'approved', role: input.role, decidedAtIso: nowIso, decidedByUid: actor.actorUid }, { merge: true });
    await recordTeamEvent(db, actor.cspUid, { kind: 'approved', loginUid: input.loginUid, email: req.email, role: input.role, byUid: actor.actorUid, atIso: nowIso });
    return { ok: true };
  }

  async function teamSetRoleCore(db: D, actor: Actor, input: { loginUid: string; role: CrmAssignableRole }, deps: Pick<TeamDeps, 'nowMs'>): Promise<{ ok: true }> {
    ownerOnly(actor);
    const settings = await settingsOf(db, actor.cspUid);
    const entry = settings.staff.find((s) => s.uid === input.loginUid);
    if (!entry) throw crmError('not_found', 'team_member_unknown');
    const nowIso = new Date(deps.nowMs).toISOString();
    const next: E = stripUndefined({ ...entry, role: input.role, permissions: [...permissionsOfRole(input.role)] } as E);
    await saveStaff(db, actor.cspUid, withEntry(settings.staff, next), nowIso);
    await recordTeamEvent(db, actor.cspUid, stripUndefined({ kind: 'role_changed' as const, loginUid: input.loginUid, email: entry.email, role: input.role, fromRole: entry.role, byUid: actor.actorUid, atIso: nowIso }));
    return { ok: true };
  }

  async function teamRemoveCore(db: D, actor: Actor, input: { loginUid: string }, deps: Pick<TeamDeps, 'nowMs'>): Promise<{ ok: true }> {
    ownerOnly(actor);
    const settings = await settingsOf(db, actor.cspUid);
    const entry = settings.staff.find((s) => s.uid === input.loginUid);
    if (!entry) throw crmError('not_found', 'team_member_unknown');
    const nowIso = new Date(deps.nowMs).toISOString();
    await seats.close(db, { cspUid: actor.cspUid, entry, nowIso });
    await saveStaff(db, actor.cspUid, settings.staff.filter((s) => s.uid !== input.loginUid), nowIso);
    // They may ask again later (a new request the owner decides).
    await db.doc(corePaths.teamRequest(actor.cspUid, input.loginUid)).delete();
    await recordTeamEvent(db, actor.cspUid, stripUndefined({ kind: 'removed' as const, loginUid: input.loginUid, email: entry.email, fromRole: entry.role, byUid: actor.actorUid, atIso: nowIso }));
    return { ok: true };
  }

  async function teamInviteCore(
    db: D, actor: Actor, input: { email: string; role: CrmAssignableRole; locale?: string }, deps: TeamDeps,
  ): Promise<{ inviteId: string; url: string; expiresAtIso: string; emailed: boolean }> {
    ownerOnly(actor);
    const email = input.email.trim().toLowerCase();
    await assertTeamPlaceOpen(db, actor.cspUid, email, deps.nowMs, await seats.alsoInvited?.(db, actor.cspUid, deps.nowMs));
    const nowIso = new Date(deps.nowMs).toISOString();
    const token = (deps.rand ?? randomBytes)(24).toString('base64url');
    const id = (deps.rand ?? randomBytes)(8).toString('hex');
    const expiresAtIso = new Date(deps.nowMs + CRM_TEAM_INVITE_DAYS * MS_PER_DAY).toISOString();
    const inv: CrmTeamInvite = {
      id, email, role: input.role, tokenSha256: sha256(token), invitedByUid: actor.actorUid, createdAtIso: nowIso, expiresAtIso,
      lastSentAtIso: nowIso, sentCount: 1,
    };
    await db.doc(corePaths.teamInvite(actor.cspUid, id)).set(inv);
    await recordTeamEvent(db, actor.cspUid, { kind: 'invited', email, role: input.role, byUid: actor.actorUid, atIso: nowIso });
    const { url, emailed } = await sendAndRecord(db, actor.cspUid, inv, token, deps, input.locale);
    return { inviteId: id, url, expiresAtIso, emailed };
  }

  return { requestTeamJoinCore, joinInvitedTeamCore, teamStandingOf, teamViewCore, teamApproveCore, teamSetRoleCore, teamRemoveCore, teamInviteCore };
}
