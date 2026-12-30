// SPDX-License-Identifier: AGPL-3.0-or-later
import { notFound } from 'next/navigation';
import { crm } from '@/server/runtime';
import { siteAgency } from '@/server/site';
import { isLocale, words } from './i18n';

/** The page's language, its words, the running CRM and the agency's public side. */
export async function pageOf(params: Promise<{ locale: string }>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const c = await crm();
  return { locale, w: words(locale), crm: c, agency: await siteAgency(c.db) };
}
