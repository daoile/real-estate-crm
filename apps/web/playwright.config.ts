// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The two journeys in a real browser, against a CRM of their own with an empty data folder. `E2E_URL` points them at one that
 * runs already; it must be new: the first person to register there is the journeys' owner. `E2E_CHANNEL=chrome` uses the Chrome
 * installed on this computer in place of Playwright's own browser.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = 3100;
const url = process.env.E2E_URL ?? `http://localhost:${PORT}`;
export default defineConfig({
  testDir: './e2e', workers: 1, fullyParallel: false, timeout: 180_000, expect: { timeout: 20_000 }, forbidOnly: true, reporter: 'list',
  use: { baseURL: url, viewport: { width: 1366, height: 900 }, locale: 'en-GB', screenshot: 'only-on-failure', trace: 'retain-on-failure', ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}) },
  ...(process.env.E2E_URL ? {} : {
    webServer: {
      command: `node ../../scripts/start.mjs${process.env.E2E_DEV ? ' --dev' : ''}`, url: `${url}/icon.svg`, timeout: 900_000,
      env: { PORT: String(PORT), DATA_DIR: mkdtempSync(path.join(tmpdir(), 'real-estate-crm-e2e-')) },
    },
  }),
});
