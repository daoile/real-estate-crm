// SPDX-License-Identifier: AGPL-3.0-or-later
import path from 'node:path';
import type { NextConfig } from 'next';

const headers = [
  { key: 'x-content-type-options', value: 'nosniff' },
  { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' },
  { key: 'x-frame-options', value: 'DENY' },
  { key: 'content-security-policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
];
const config: NextConfig = {
  poweredByHeader: false,
  // The database runs beside the pages, not inside their bundle.
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'better-auth'],
  transpilePackages: ['@daoile/property', '@snapledger/crm-core', '@snapledger/crm-ui-core'],
  outputFileTracingRoot: path.resolve(import.meta.dirname, '../..'),
  turbopack: { root: path.resolve(import.meta.dirname, '../..') },
  images: { localPatterns: [{ pathname: '/photo/**' }, { pathname: '/photos/**' }], minimumCacheTTL: 300 },
  headers: async () => [{ source: '/((?!files/).*)', headers }],
};
export default config;
