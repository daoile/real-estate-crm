// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, type Browser, type Page } from '@playwright/test';

/** Made for these journeys and used nowhere else: their CRM is thrown away after them. */
const PASSWORD = 'only-for-the-journeys';
export const OWNER = { name: 'Rana Aziz', email: 'rana@example.com' };
export const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png`, fullPage: true });

/** The owner in the office: registered the first time, signed in after that. */
export async function asOwner(page: Page): Promise<void> {
  await page.goto('/en/office');
  await expect(page.getByTestId('door-send').or(page.getByTestId('office-bar'))).toBeVisible();
  if (page.url().includes('/setup')) {
    await page.getByTestId('door-name').fill(OWNER.name);
    await page.getByTestId('door-email').fill(OWNER.email);
    await page.getByTestId('door-password').fill(PASSWORD);
    await page.getByTestId('door-send').click();
  } else if (page.url().includes('/sign-in')) await signIn(page, OWNER.email);
  await expect(page.getByTestId('office-bar')).toBeVisible();
}
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/en/sign-in');
  await page.getByTestId('door-email').fill(email);
  await page.getByTestId('door-password').fill(PASSWORD);
  await page.getByTestId('door-send').click();
}
/** The owner makes the invitation; the person opens it in a browser of their own. */
export async function joinAs(browser: Browser, owner: Page, p: { name: string; email: string; role: 'manager' | 'case_officer' | 'finance' | 'viewer' }): Promise<Page> {
  await owner.goto('/en/office/settings');
  await owner.getByTestId('team-email').fill(p.email);
  await owner.getByTestId('team-role').selectOption(p.role);
  await owner.getByTestId('team-invite-send').click();
  const link = await owner.getByTestId('team-link-url').inputValue();
  const page = await (await browser.newContext()).newPage();
  await page.goto(link);
  await expect(page.getByTestId('join-lead')).toContainText(p.email);
  await page.getByTestId('door-name').fill(p.name);
  await page.getByTestId('door-password').fill(PASSWORD);
  await page.getByTestId('door-send').click();
  await expect(page.getByTestId('office-bar')).toBeVisible();
  return page;
}
/** A command straight to the server, past every button. */
export const command = (page: Page, body: Record<string, unknown>) => page.evaluate(async (x) => {
  const res = await fetch('/api/office/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(x) });
  return { status: res.status, reason: ((await res.json()) as { error?: { reason?: string } } | null)?.error?.reason };
}, body);
