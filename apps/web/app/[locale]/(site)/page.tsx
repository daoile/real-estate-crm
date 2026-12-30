// SPDX-License-Identifier: AGPL-3.0-or-later
import Image from 'next/image';
import Link from 'next/link';
import { Finder, HomeCard } from '@/components/Homes';
import { said } from '@/lib/home';
import { pageOf } from '@/lib/page';
import { homes } from '@/server/site';

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, w, crm, agency } = await pageOf(params);
  const all = await homes(crm);
  const [first, ...others] = all.slice(0, 5);
  return (<>
    <section className="hero">
      <div className="hero-text"><h1>{said(agency.headline ?? {}, locale) || w.home.title}</h1><p>{said(agency.intro ?? {}, locale) || w.home.lead}</p><Finder locale={locale} all={all} /></div>
      <div className="hero-photo"><Image src="/photos/hero.jpg" alt="" fill priority sizes="(max-width: 860px) 100vw, 55vw" /></div>
    </section>
    {first ? <section className="wrap band">
      <div className="band-head"><h2>{w.home.latest}</h2><Link href={`/${locale}/homes`}>{w.home.all}</Link></div>
      <div className="featured"><HomeCard x={first} locale={locale} wide />{others.map((x) => <HomeCard key={x.ref} x={x} locale={locale} />)}</div>
    </section> : null}
    <section className="sellband"><div className="wrap">
      <h2>{w.home.sellTitle}</h2><div><p>{w.home.sellBody}</p><Link className="btn light" href={`/${locale}/sell`}>{w.home.sellGo}</Link></div>
    </div></section>
    <section className="wrap band langs">
      <p className="hello" aria-hidden="true"><span lang="en">Hello</span><span lang="ar">مرحبًا</span><span lang="ru">Здравствуйте</span><span lang="zh">你好</span></p>
      <div><h2>{w.home.langTitle}</h2><p>{w.home.langBody}</p><Link href={`/${locale}/contact`}>{w.home.langGo}</Link></div>
    </section>
  </>);
}
