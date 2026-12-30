// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * OS-1 — a new agency's first deal: the owner registers, lists a home (one whose permit ran out is not shown), a visitor asks,
 * a viewing is booked, the deal is opened with its commission and the broker's share, and the register is exported.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { asOwner, shot } from './people';

const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
const PHOTO = path.resolve(import.meta.dirname, '../../../packages/property/sample-photos/creek.jpg');

test.setTimeout(120_000);
test('OS-1 · from the first registration to the commission register', async ({ page, browser }) => {
  await asOwner(page);
  await shot(page, 'os1-settings');

  await page.goto('/en/office/listings/new');
  await page.getByTestId('listing-title').fill('Two bedrooms on the quiet side of the creek');
  await page.getByTestId('listing-price').fill('2,150,000');
  await page.getByTestId('listing-kind').selectOption('ready');
  await page.getByTestId('listing-area').fill('Creek Harbour');
  await page.getByTestId('listing-bedrooms').fill('2');
  await page.getByTestId('listing-sqft').fill('1100');
  await page.getByTestId('listing-permit').fill('7100001');
  await page.getByTestId('listing-permit_until').fill(day(-1));
  await page.getByTestId('listing-owner').fill('Owner known to the agency only');
  await page.getByTestId('listing-save').click();
  await page.waitForURL(/\/listings\/(?!new)[^/]+$/);
  const ref = decodeURIComponent(page.url().split('/').pop()!);
  await page.getByTestId('listing-photo-add').setInputFiles(PHOTO);
  await expect(page.getByTestId('listing-photos').locator('img')).toHaveCount(1);

  // The permit ran out yesterday: the website does not show it.
  await page.getByTestId('listing-to-published').click();
  await expect(page.getByTestId('listing-blocks')).toBeVisible();
  const visitor = await (await browser.newContext()).newPage();
  expect((await visitor.goto(`/en/homes/${ref.toLowerCase()}`))!.status()).toBe(404);

  await page.getByTestId('listing-edit').click();
  await page.getByTestId('listing-permit_until').fill(day(90));
  await page.getByTestId('listing-save').click();
  await expect(page.getByTestId('listing-blocks')).toHaveCount(0);
  await page.getByTestId('listing-to-published').click();
  await expect(page.getByTestId('listing-status')).toHaveAttribute('data-status', 'live');
  await shot(page, 'os1-listing');

  // A visitor asks about it, and sees nothing that is the agency's own.
  await visitor.goto(`/en/homes/${ref.toLowerCase()}`);
  await expect(visitor.getByTestId('price')).toContainText('2,150,000');
  expect(await visitor.content()).not.toContain('Owner known to the agency only');
  await shot(visitor, 'os1-website-listing');
  await visitor.locator('#f-name').fill('Omar Lind');
  await visitor.locator('#f-phone').fill('050 123 4567');
  await visitor.waitForTimeout(4000);
  await visitor.getByTestId('enquiry-form').locator('button[type=submit]').click();
  await expect(visitor.getByTestId('enquiry-sent')).toBeVisible();

  await page.goto('/en/office/enquiries');
  await expect(page.getByText('Omar Lind').first()).toBeVisible();
  await shot(page, 'os1-enquiries');
  await page.locator('[data-testid^="enquiry-book-"]').first().click();
  await expect(page.getByTestId('office-appt-person')).toHaveValue('Omar Lind');
  await expect(page.getByTestId('office-appt-item')).toHaveValue(ref);
  await page.getByTestId('office-appt-day').fill(day(2));
  await page.getByTestId('office-appt-save').click();
  await expect(page.getByTestId('office-appt-person')).toHaveCount(0);

  // With a viewing booked nobody is waiting: the enquiry is among the open ones.
  await page.getByTestId('crm-enquiries-tab-open').click();
  await page.locator('[data-testid^="crm-enquiry-to-application-"]').first().click();
  await shot(page, 'os1-new-deal');
  await page.getByTestId('crm-new-application-offer').selectOption({ label: 'Ready property sale' });
  await page.getByTestId('crm-new-application-send').click();
  await page.waitForURL(/\/office\/records\//);
  await expect(page.getByTestId('deal-home')).toContainText(ref);

  // 2% of the price agreed; the broker has 40% of it.
  await page.getByTestId('deal-price').fill('2,100,000');
  await expect(page.getByTestId('deal-rate')).toHaveValue('2');
  await page.getByTestId('deal-share').fill('40');
  await page.getByTestId('deal-due').fill(day(30));
  await page.getByTestId('deal-commission-save').click();
  await expect(page.getByTestId('deal-received')).toBeVisible();
  await expect(page.getByTestId('deal-total')).toContainText('42,000.00');
  await expect(page.getByTestId('deal-broker')).toContainText('16,800.00');
  await expect(page.getByTestId('deal-agency')).toContainText('25,200.00');
  await shot(page, 'os1-deal');

  await page.goto('/en/office/commissions');
  await expect(page.getByText('Omar Lind')).toBeVisible();
  await shot(page, 'os1-commissions');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('commissions-export').click()]);
  const csv = await readFile((await file.path())!, 'utf8');
  expect(csv.split('\r\n').filter(Boolean)).toHaveLength(2);
  for (const x of ['Omar Lind', ref, '2100000.00', '42000.00', '16800.00', '25200.00']) expect(csv).toContain(x);
  await page.goto('/en/office');
  await shot(page, 'os1-today');
});
