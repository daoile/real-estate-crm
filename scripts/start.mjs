#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Start the CRM: `pnpm start`. The first time, and after a change of the code, the pages are built first (a few minutes).
 * `--dev` for working on the code, `--build-only` to build and stop. Settings come from the environment or a `.env` file here.
 */
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const web = path.join(root, 'apps/web');
const dev = process.argv.includes('--dev');
const buildOnly = process.argv.includes('--build-only');

if (Number(process.versions.node.split('.')[0]) < 22) { console.error(`Node.js 22 or newer is needed; this is ${process.version}.`); process.exit(1); }
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const env = { ...process.env, CRM_HOME: root, NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? '1' };
// A folder named without a leading slash is counted from here, for the server and for `pnpm owner-password` alike.
if (process.env.DATA_DIR?.trim()) env.DATA_DIR = path.resolve(root, process.env.DATA_DIR.trim());
const port = process.env.PORT || '3000';
const bin = (at, name) => path.join(at, 'node_modules/.bin', process.platform === 'win32' ? `${name}.cmd` : name);
const run = (cmd, args, cwd, more = {}) => {
  const { status } = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: { ...env, ...more }, shell: process.platform === 'win32' });
  if (status !== 0) process.exit(status ?? 1);
};

/** What the built pages were made from: every source file, by content. */
function sources() {
  const hash = createHash('sha256');
  const skip = new Set(['node_modules', '.next', 'dist', 'test', 'e2e', 'test-results', 'playwright-report', 'next-env.d.ts', 'AGENTS.md', 'CLAUDE.md']);
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (skip.has(name) || name.endsWith('.tsbuildinfo') || name === '.DS_Store') continue;
      const at = path.join(dir, name);
      if (statSync(at).isDirectory()) walk(at); else hash.update(path.relative(root, at)).update('\0').update(readFileSync(at)).update('\0');
    }
  };
  walk(path.join(root, 'apps/web'));
  walk(path.join(root, 'packages'));
  return hash.update(readFileSync(path.join(root, 'pnpm-lock.yaml'))).update(process.version).digest('hex');
}

const buildCore = () => run(bin(path.join(root, 'packages/crm-core'), 'tsc'), ['-p', 'tsconfig.json'], path.join(root, 'packages/crm-core'));
if (dev) buildCore();
else {
  const mark = path.join(web, '.next/built-from');
  const now = sources();
  const was = existsSync(mark) ? readFileSync(mark, 'utf8') : '';
  if (was !== now) {
    console.log('Building the pages. This takes a few minutes the first time.');
    buildCore();
    run(bin(web, 'next'), ['build'], web, { NODE_ENV: 'production' });
    writeFileSync(mark, now);
  }
  if (buildOnly) process.exit(0);
}

console.log(`\nThe website:  http://localhost:${port}\nThe office:   http://localhost:${port}/office\nThe first person to register in the office is its owner. Do that before you put this on the internet.\n`);
const child = spawn(bin(web, 'next'), [dev ? 'dev' : 'start', '-p', port, ...(process.env.HOST ? ['-H', process.env.HOST] : [])], { cwd: web, stdio: 'inherit', env: { ...env, NODE_ENV: dev ? 'development' : 'production' }, shell: process.platform === 'win32' });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
child.on('exit', (code) => process.exit(code ?? 0));
