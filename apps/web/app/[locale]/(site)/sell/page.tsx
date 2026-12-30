// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import { EnquiryForm } from '@/components/EnquiryForm';
import { pageOf } from '@/lib/page';

type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.nav.sell }; }
export default async function Sell({ params }: Props) {
  const { locale, w } = await pageOf(params);
  return (
    <div className="wrap page split">
      <div><h1>{w.sell.title}</h1><p className="lead">{w.sell.lead}</p><ol className="steps">{w.sell.steps.map(([t, b]) => <li key={t}><b>{t}</b><span>{b}</span></li>)}</ol></div>
      <aside><EnquiryForm locale={locale} w={w.form} kind="sell" /></aside>
    </div>
  );
}
