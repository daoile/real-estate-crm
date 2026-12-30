// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Signing in: e-mail and password, kept by Better Auth in the CRM's own database. Nobody makes a login by themself: the first
 * person becomes the owner, everybody else comes by the owner's invitation. Both go through `make` here; the library's own
 * sign-up address is closed (app/api/auth lets four of its calls through).
 */
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { crmError } from '@snapledger/crm-core/server';
import type { SqlPool } from './db/sql';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export interface Login { id: string; email: string; name: string }
export interface LoginsSettings { pool: SqlPool; secret: string; siteUrl?: string }

export async function openLogins({ pool, secret, siteUrl }: LoginsSettings) {
  const options = {
    appName: 'Real Estate CRM',
    // The library takes a `pg` pool; the built-in database answers to the same shape.
    database: pool as never,
    secret,
    // Without SITE_URL the CRM answers at whatever address it was opened: that the page asking is its own is checked before a
    // call gets here (http.ts), and the library, which would guess one address and refuse the others, is told so.
    ...(siteUrl ? { baseURL: siteUrl } : { trustedOrigins: async (r?: Request) => [r?.headers.get('origin')].filter((o): o is string => !!o) }),
    basePath: '/api/auth',
    emailAndPassword: { enabled: true, minPasswordLength: PASSWORD_MIN, maxPasswordLength: PASSWORD_MAX, autoSignIn: true },
    user: { modelName: 'crm_users' }, session: { modelName: 'crm_sessions', expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 }, account: { modelName: 'crm_accounts' }, verification: { modelName: 'crm_verifications' },
    // How often somebody may try is counted before a call gets here (api.ts): by address and by e-mail.
    rateLimit: { enabled: false },
    logger: { level: 'error' },
    advanced: { cookiePrefix: 'crm', useSecureCookies: !!siteUrl?.startsWith('https:') },
    telemetry: { enabled: false },
  } as const;
  const { runMigrations } = await getMigrations(options);
  await runMigrations();
  const auth = betterAuth(options);
  const inner = async () => (await auth.$context).internalAdapter;

  return {
    handler: (r: Request) => auth.handler(r),
    /** Who is signed in; null: nobody. Read from the database every time, so a session taken away ends at once. */
    async who(headers: Headers): Promise<Login | null> {
      const s = await auth.api.getSession({ headers });
      return s ? { id: s.user.id, email: s.user.email, name: s.user.name } : null;
    },
    /** A new login, signed in: `headers` carries its cookie. */
    async make(input: { email: string; password: string; name: string }, headers: Headers): Promise<{ login: Login; headers: Headers }> {
      if (await (await inner()).findUserByEmail(input.email)) throw crmError('conflict', 'person_exists', 'This e-mail address has a login already');
      const r = await auth.api.signUpEmail({ body: input, headers, returnHeaders: true });
      await (await inner()).updateUser(r.response.user.id, { emailVerified: true });
      return { login: { id: r.response.user.id, email: r.response.user.email, name: r.response.user.name }, headers: r.headers };
    },
    async setPassword(loginId: string, password: string): Promise<void> {
      if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) throw crmError('invalid_argument', 'password_length');
      const ctx = await auth.$context;
      await ctx.internalAdapter.updatePassword(loginId, await ctx.password.hash(password));
      await ctx.internalAdapter.deleteUserSessions(loginId);
    },
    signOutEverywhere: async (loginId: string): Promise<void> => { await (await inner()).deleteUserSessions(loginId); },
    async remove(loginId: string): Promise<void> {
      const a = await inner();
      await a.deleteUserSessions(loginId);
      await a.deleteUser(loginId);
    },
  };
}
export type Logins = Awaited<ReturnType<typeof openLogins>>;
