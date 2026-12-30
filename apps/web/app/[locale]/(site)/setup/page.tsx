// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Setup } from '@/components/Door';
import { pageOf } from '@/lib/page';
import { isOwned } from '@/server/people';

type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.door.setup, robots: { index: false } }; }
export default async function SetupPage({ params }: Props) {
  const { locale, w, crm } = await pageOf(params);
  if (await isOwned(crm.db)) redirect(`/${locale}/office`);
  return <div className="wrap page door"><h1>{w.door.setupTitle}</h1><p className="lead">{w.door.setupLead}</p><Setup w={w.door} form={w.form} locale={locale} /></div>;
}
