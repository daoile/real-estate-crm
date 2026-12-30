// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * OS-2 — who may do what: a broker cannot change the team, finance cannot change a listing, on the page and past it; somebody
 * suspended is out with their next click, and back in when the owner lets them.
 */
import { expect, test } from '@playwright/test';
import { asOwner, command, joinAs, shot, signIn } from './people';

const BROKER = { name: 'Bilal Noor', email: 'bilal@example.com', role: 'case_officer' as const };
const FINANCE = { name: 'Farah Stone', email: 'farah@example.com', role: 'finance' as const };

test('OS-2 · the owner, a broker and finance', async ({ page, browser }) => {
  await asOwner(page);
  const broker = await joinAs(browser, page, BROKER);
  const finance = await joinAs(browser, page, FINANCE);
  await page.reload();
  await expect(page.getByTestId(`member-${BROKER.email}`)).toContainText(BROKER.name);
  await shot(page, 'os2-team');

  await broker.goto('/en/office/settings');
  await expect(broker.getByTestId('my-password')).toBeVisible();
  await expect(broker.getByTestId('team')).toHaveCount(0);
  await expect(broker.getByTestId('office-nav-commissions')).toHaveCount(0);
  expect((await command(broker, { command: 'teamInvite', email: 'friend@example.com', role: 'manager' })).status).toBe(403);
  expect(await broker.evaluate(() => fetch('/api/office/commissions.csv').then((r) => r.status))).toBe(403);

  await finance.goto('/en/office/listings');
  await expect(finance.getByTestId('listings')).toBeVisible();
  await expect(finance.getByTestId('listing-new')).toHaveCount(0);
  expect((await command(finance, { command: 'catalogueSetStatus', ref: 'MR-101', status: 'closed' })).status).toBe(403);
  await finance.goto('/en/office/commissions');
  await expect(finance.getByTestId('commissions')).toBeVisible();

  const row = page.getByTestId(`member-${BROKER.email}`);
  await row.getByTestId('member-suspend').click();
  await page.getByTestId('team-sure-yes').click();
  await expect(row).toHaveAttribute('data-suspended', 'true');
  expect([401, 403]).toContain((await command(broker, { command: 'enquiryAdd', name: 'X', phone: '0500000000' })).status);
  await broker.getByTestId('office-nav-listings').click();
  await broker.waitForURL(/\/sign-in/);
  await signIn(broker, BROKER.email);
  await expect(broker.getByTestId('office-gone')).toBeVisible();
  await shot(broker, 'os2-suspended');

  await row.getByTestId('member-back').click();
  await expect(row).not.toHaveAttribute('data-suspended', 'true');
  await broker.goto('/en/office');
  await expect(broker.getByTestId('office-bar')).toBeVisible();
});

test('OS-2 · without the page\'s script a form sends nothing: no password in an address', async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  for (const at of ['/en/sign-in', '/en/contact']) {
    await page.goto(at);
    await expect(page.locator('main form')).toHaveAttribute('method', 'post');
    await expect(page.locator('main form button[type=submit]')).toBeDisabled();
  }
});
