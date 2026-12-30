// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import { Join } from '@/components/Door';
import { fill } from '@/lib/i18n';
import { pageOf } from '@/lib/page';

type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.door.join, robots: { index: false } }; }
export default async function JoinPage({ params }: Props) {
  const { locale, w, agency } = await pageOf(params);
  return <div className="wrap page door"><Join w={w.door} form={w.form} locale={locale} title={fill(w.door.joinTitle, { agency: agency.name })} /></div>;
}
