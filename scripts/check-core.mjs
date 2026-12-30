#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The core (packages/crm-core, packages/crm-ui-core) is a copy of one named version, unchanged: every file's hash is in
 * packages/core-manifest.json. A change belongs in the core itself, which SnapLedger runs too; see CONTRIBUTING.md.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { version, files } = JSON.parse(readFileSync(path.join(root, 'packages/core-manifest.json'), 'utf8'));
const skip = new Set(['node_modules', 'dist', '.DS_Store']);
const found = [];
const walk = (dir) => { for (const n of readdirSync(dir)) { if (skip.has(n) || n.endsWith('.tsbuildinfo')) continue; const at = path.join(dir, n); if (statSync(at).isDirectory()) walk(at); else found.push(path.relative(root, at).split(path.sep).join('/')); } };
for (const p of ['packages/crm-core', 'packages/crm-ui-core']) walk(path.join(root, p));
const wrong = [
  ...Object.entries(files).flatMap(([f, sum]) => (!found.includes(f) ? [`missing: ${f}`] : createHash('sha256').update(readFileSync(path.join(root, f))).digest('hex') === sum ? [] : [`changed: ${f}`])),
  ...found.filter((f) => !(f in files)).map((f) => `not in the core: ${f}`),
];
if (wrong.length) { console.error(`The core is not version ${version} any more:\n  ${wrong.join('\n  ')}`); process.exit(1); }
console.log(`The core is version ${version}, unchanged (${found.length} files).`);
