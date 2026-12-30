// SPDX-License-Identifier: AGPL-3.0-or-later
import type { MetadataRoute } from 'next';
import { crm } from '@/server/runtime';
import { siteAgency } from '@/server/site';

export const dynamic = 'force-dynamic';
/** The office and the ways into it are nobody's search result; the made-up sample agency is none at all. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const { sample } = await siteAgency((await crm()).db);
  return { rules: sample ? { userAgent: '*', disallow: '/' } : { userAgent: '*', allow: '/', disallow: ['/api/', '/files/', '/*/office', '/*/sign-in', '/*/setup', '/*/join', '/*/new-password'] } };
}
