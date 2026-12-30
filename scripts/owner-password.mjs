#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
/** The owner forgot the password: `pnpm owner-password`, on the server itself, prints a link to choose a new one. Once, within the hour. */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const data = path.resolve(root, process.env.DATA_DIR?.trim() || 'data');
if (!existsSync(data)) { console.error(`There is no CRM in ${data} yet. Start it once, or set DATA_DIR.`); process.exit(1); }
const token = randomBytes(24).toString('base64url');
const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
writeFileSync(path.join(data, 'owner-password-link'), `${createHash('sha256').update(token).digest('hex')} ${until}`, { mode: 0o600 });
const site = (process.env.SITE_URL?.trim() || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
console.log(`Open this link and choose a new password. It works once, until ${until}:\n\n  ${site}/new-password#token=${token}\n`);
