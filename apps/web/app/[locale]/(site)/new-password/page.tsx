// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import { NewPassword } from '@/components/Door';
import { pageOf } from '@/lib/page';

type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.door.newTitle, robots: { index: false } }; }
export default async function NewPasswordPage({ params }: Props) {
  const { locale, w } = await pageOf(params);
  return <div className="wrap page door"><h1>{w.door.newTitle}</h1><NewPassword w={w.door} form={w.form} locale={locale} /></div>;
}
