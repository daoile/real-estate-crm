// SPDX-License-Identifier: AGPL-3.0-or-later
/** The first owner, the people they invite, and the passwords of both. */
import { createHash, randomBytes } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { permissionsOfRole, type CrmAssignableRole } from '@snapledger/crm-core';
import { assertCrmPermission, corePaths, crmError, findTeamInvite, recordTeamEvent, type CrmDatabase, type StaffActor, type TeamPage } from '@snapledger/crm-core/server';
import { FIRM, firmSettings, isSuspended, readAgency, type StaffEntry } from './agency';
import { teamWith } from './crm';
import type { Logins } from './logins';
import { OWNER_PATH, readOwner, type OwnerDoc } from './seat';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const HOLD_MS = 2 * 60 * 1000;
const PASSWORD_LINK_MS = 60 * 60 * 1000;
interface Newcomer { name: string; password: string }

/** Whether somebody owns this CRM already. */
export const isOwned = async (db: CrmDatabase): Promise<boolean> => { const o = await readOwner(db); return !!o && !o.pending; };

/** The first person to register owns the CRM. Two at the same moment: one of them. */
export async function registerOwner(db: CrmDatabase, logins: Logins, input: Newcomer & { email: string }, headers: Headers, nowMs = Date.now()): Promise<Headers> {
  const ref = db.doc(OWNER_PATH);
  const held: OwnerDoc = { loginId: '', email: input.email, name: input.name, atIso: new Date(nowMs).toISOString(), pending: true };
  await db.runTransaction(async (tx) => {
    const was = (await tx.get<OwnerDoc>(ref)).data();
    if (was && !(was.pending && nowMs - Date.parse(was.atIso) > HOLD_MS)) throw crmError('conflict', 'owner_exists', 'This CRM has its owner: ask them for an invitation');
    tx.set(ref, held);
  });
  try {
    const made = await logins.make(input, headers);
    const { pending: _p, ...owner } = held;
    await ref.set({ ...owner, loginId: made.login.id });
    return made.headers;
  } catch (e) {
    await ref.delete();
    throw e;
  }
}

/** Who an invitation is for; refused when it is used, withdrawn or over. */
export async function lookAtInvite(db: CrmDatabase, token: string, nowMs = Date.now()): Promise<{ email: string; role: CrmAssignableRole; agency: string }> {
  const inv = await findTeamInvite(db, FIRM, token);
  if (!inv) throw crmError('not_found', 'invitation_unknown');
  if (inv.cancelledAtIso) throw crmError('failed_precondition', 'invitation_cancelled');
  if (inv.usedByUid) throw crmError('failed_precondition', 'invitation_used');
  if (Date.parse(inv.expiresAtIso) < nowMs) throw crmError('failed_precondition', 'invitation_expired');
  return { email: inv.email, role: inv.role, agency: (await readAgency(db)).name };
}
export async function joinTeam(db: CrmDatabase, logins: Logins, input: Newcomer & { token: string }, headers: Headers, nowMs = Date.now()): Promise<Headers> {
  const inv = await lookAtInvite(db, input.token, nowMs);
  const made = await logins.make({ email: inv.email, name: input.name, password: input.password }, headers);
  try {
    await teamWith(logins).requestTeamJoinCore(db, { site: { profileUid: FIRM, name: inv.agency, slug: FIRM }, loginUid: made.login.id, email: inv.email, emailVerified: true, displayName: input.name, invitation: input.token, nowMs });
  } catch (e) {
    await logins.remove(made.login.id);
    throw e;
  }
  return made.headers;
}

// ── Suspended and let back in ───────────────────────────────────────────────────────────────────────────────────────

export type TeamMemberRow = TeamPage['members'][number] & { suspended?: true };
/** The core's team page; a suspended person is said to be, with the role they come back to. */
export async function teamPage(db: CrmDatabase, logins: Logins, actor: StaffActor, siteUrl: string, nowMs: number): Promise<Omit<TeamPage, 'members'> & { members: TeamMemberRow[] }> {
  const [page, settings] = await Promise.all([teamWith(logins).teamViewCore(db, actor, { nowMs, siteUrl }), firmSettings(db)]);
  const away = new Map(settings.staff.filter(isSuspended).map((s) => [s.uid, s.suspendedRole!]));
  return { ...page, members: page.members.map(({ legacy: _l, ...m }) => (away.has(m.uid) ? { ...m, role: away.get(m.uid)!, suspended: true as const } : m)) };
}

async function changeEntry(db: CrmDatabase, loginUid: string, by: (e: StaffEntry) => StaffEntry): Promise<StaffEntry> {
  const ref = db.doc(corePaths.settings(FIRM));
  return db.runTransaction(async (tx) => {
    const staff = ((await tx.get<{ staff: StaffEntry[] }>(ref)).data()?.staff ?? []);
    const entry = staff.find((s) => s.uid === loginUid);
    if (!entry) throw crmError('not_found', 'team_member_unknown');
    const next = by(entry);
    tx.set(ref, { staff: staff.map((s) => (s.uid === loginUid ? next : s)) }, { merge: true });
    return next;
  });
}
/** Out at once: every session they have ends, and the next call of any page is refused. Their work stays. */
export async function suspendPerson(db: CrmDatabase, logins: Logins, actor: StaffActor, loginUid: string, nowMs: number): Promise<{ ok: true }> {
  assertCrmPermission(actor, 'crm.settings');
  const atIso = new Date(nowMs).toISOString();
  const was = { role: undefined as StaffEntry['role'] };
  const e = await changeEntry(db, loginUid, ({ role, ...rest }) => { was.role = role; return role ? { ...rest, permissions: [], suspendedRole: role, suspendedAtIso: atIso } : { ...rest }; });
  await logins.signOutEverywhere(loginUid);
  if (was.role) await recordTeamEvent(db, FIRM, { kind: 'role_changed', loginUid, email: e.email, fromRole: was.role, byUid: actor.actorUid, atIso });
  return { ok: true };
}
export async function letBackIn(db: CrmDatabase, actor: StaffActor, loginUid: string, nowMs: number): Promise<{ ok: true }> {
  assertCrmPermission(actor, 'crm.settings');
  const e = await changeEntry(db, loginUid, ({ suspendedRole, suspendedAtIso: _at, ...rest }) => (suspendedRole ? { ...rest, role: suspendedRole, permissions: [...permissionsOfRole(suspendedRole)] } : rest));
  await recordTeamEvent(db, FIRM, { kind: 'role_changed', loginUid, email: e.email, role: e.role, byUid: actor.actorUid, atIso: new Date(nowMs).toISOString() });
  return { ok: true };
}
/** A suspended person's role is changed once they are back. */
export async function assertNotSuspended(db: CrmDatabase, loginUid: string): Promise<void> {
  const e = (await firmSettings(db)).staff.find((s) => s.uid === loginUid);
  if (e && isSuspended(e)) throw crmError('failed_precondition', 'person_suspended');
}

// ── A forgotten password ────────────────────────────────────────────────────────────────────────────────────────────

const linkPath = (token: string) => `agency/passwords/links/${sha256(token)}`;
/** The owner hands a colleague a link to choose a new password with: once, within the hour. */
export async function passwordLink(db: CrmDatabase, actor: StaffActor, loginUid: string, siteUrl: string, nowMs: number): Promise<{ url: string; expiresAtIso: string }> {
  assertCrmPermission(actor, 'crm.settings');
  if (!(await firmSettings(db)).staff.some((s) => s.uid === loginUid)) throw crmError('not_found', 'team_member_unknown');
  const token = randomBytes(24).toString('base64url');
  const expiresAtIso = new Date(nowMs + PASSWORD_LINK_MS).toISOString();
  await db.doc(linkPath(token)).set({ loginUid, expiresAtIso });
  return { url: `${siteUrl}/new-password#token=${token}`, expiresAtIso };
}
export const OWNER_LINK_FILE = 'owner-password-link';
/** The owner's own link is made at the server itself (`pnpm owner-password`), which leaves its mark in the data folder. */
async function ownerLink(dataDir: string, token: string): Promise<string | null> {
  const mark = await readFile(path.join(dataDir, OWNER_LINK_FILE), 'utf8').catch(() => '');
  const [hash, until] = mark.trim().split(' ');
  return hash === sha256(token) ? until ?? '' : null;
}
export async function choosePassword(db: CrmDatabase, logins: Logins, dataDir: string, input: { token: string; password: string }, nowMs = Date.now()): Promise<void> {
  const owners = await ownerLink(dataDir, input.token);
  const ref = db.doc(linkPath(input.token));
  const link = owners === null ? (await ref.get<{ loginUid: string; expiresAtIso: string }>()).data() : { loginUid: (await readOwner(db))?.loginId ?? '', expiresAtIso: owners };
  if (!link?.loginUid || !(Date.parse(link.expiresAtIso) > nowMs)) throw crmError('failed_precondition', 'password_link_over', 'This link is used or over: ask for a new one');
  await logins.setPassword(link.loginUid, input.password);
  await (owners === null ? ref.delete() : rm(path.join(dataDir, OWNER_LINK_FILE), { force: true }));
}
