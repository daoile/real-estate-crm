// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import Link from 'next/link';
import { said } from '@/lib/home';
import { fill } from '@/lib/i18n';
import { pageOf } from '@/lib/page';

type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.nav.about }; }
export default async function About({ params }: Props) {
  const { locale, w, agency } = await pageOf(params);
  const own = said(agency.about ?? {}, locale);
  return (
    <div className="wrap page">
      <h1>{fill(w.about.title, { agency: agency.name })}</h1>
      {own ? <div className="lead" dir="auto">{own.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</div> : <><p className="lead">{w.about.lead}</p><ol className="steps across">{w.about.parts.map(([t, b]) => <li key={t}><b>{t}</b><span>{b}</span></li>)}</ol></>}
      <p className="acts"><Link className="btn" href={`/${locale}/contact`}>{w.home.langGo}</Link></p>
    </div>
  );
}
