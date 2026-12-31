#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every package this CRM is installed with, and its licence: each has to be one that goes together with the AGPL. `--write` puts
 * the list into THIRD_PARTY_LICENCES.md; without it the check fails when that list is out of date.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const GOOD = new Set(['MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'BlueOak-1.0.0', 'Unlicense', 'CC0-1.0', 'CC-BY-4.0', 'OFL-1.1', 'MPL-2.0', 'LGPL-3.0-or-later', 'PostgreSQL', 'Python-2.0', 'Zlib']);
/** "(MIT OR GPL)" is good when one side is, "MIT AND X" when both are. */
const good = (l) => l.replace(/[()]/g, '').split(/\s+OR\s+/).some((x) => x.split(/\s+AND\s+/).every((y) => GOOD.has(y.trim())));
// The parts made for one kind of computer differ from machine to machine: one line stands for them all.
const family = (n) => n.replace(/-(darwin|linux|linuxmusl|win32|android|freebsd|wasm32|sunos|openbsd|netbsd|openharmony|aix)(-[\w-]+)?$/, '-*').replace(/^@esbuild\/.*/, '@esbuild/*');

const store = path.join(root, 'node_modules/.pnpm');
if (!existsSync(store)) { console.error('Run pnpm install first.'); process.exit(1); }
const seen = new Map();
const look = (dir) => {
  const file = path.join(dir, 'package.json');
  if (!existsSync(file)) return;
  const p = JSON.parse(readFileSync(file, 'utf8'));
  const said = p.license ?? p.licenses;
  const licence = typeof said === 'string' ? said : Array.isArray(said) ? said.map((x) => x.type ?? x).join(' OR ') : said?.type ?? 'not said';
  const name = family(p.name);
  const key = `${name} ${licence}`;
  if (!seen.has(key)) seen.set(key, { name, licence, versions: new Set() });
  seen.get(key).versions.add(p.version);
};
for (const entry of readdirSync(store)) {
  const at = path.join(store, entry, 'node_modules');
  if (entry === 'node_modules' || !existsSync(at)) continue;
  // The package an entry is for; the others beside it are links to entries of their own.
  const name = entry.replace(/^(@[^+]+)\+/, '$1/').replace(/(.)@.*$/, '$1');
  look(path.join(at, name));
}
const all = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.licence.localeCompare(b.licence, 'en'));
const bad = all.filter((x) => !good(x.licence));
if (bad.length) { console.error(`These licences are not on the list of those that go with the AGPL:\n  ${bad.map((x) => `${x.name} ${[...x.versions].join(', ')}: ${x.licence}`).join('\n  ')}`); process.exit(1); }
const text = `# Third-party packages

The packages this CRM is installed with, from \`pnpm-lock.yaml\`, and the licence each one names. They keep their own licences; the full
texts come with the packages in \`node_modules\`. Made by \`node scripts/check-licences.mjs --write\`.

| Package | Version | Licence |
|---|---|---|
${all.map((x) => `| ${x.name} | ${[...x.versions].sort().join(', ')} | ${x.licence} |`).join('\n')}
`;
const file = path.join(root, 'THIRD_PARTY_LICENCES.md');
if (process.argv.includes('--write')) { writeFileSync(file, text); console.log(`${all.length} packages written to THIRD_PARTY_LICENCES.md.`); }
else {
  // Some packages are installed on one kind of computer only, so a line may be more than this machine has; never less.
  const listed = new Map((existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').filter((l) => l.startsWith('| ')).map((l) => l.split(' | ')).map(([n, v, li]) => [`${n.slice(2)} ${li?.replace(/ \|$/, '')}`, v.split(', ')]));
  const missing = all.filter((x) => [...x.versions].some((v) => !listed.get(`${x.name} ${x.licence}`)?.includes(v)));
  if (missing.length) { console.error(`THIRD_PARTY_LICENCES.md is out of date: node scripts/check-licences.mjs --write\n  ${missing.map((x) => `${x.name} ${[...x.versions].join(', ')}: ${x.licence}`).join('\n  ')}`); process.exit(1); }
  console.log(`${all.length} packages, every licence goes with the AGPL.`);
}
