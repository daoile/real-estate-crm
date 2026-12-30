// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EnquiryForm } from '@/components/EnquiryForm';
import { HomeCard } from '@/components/Homes';
import { said } from '@/lib/home';
import { bedroomsLabel, fill, handoverText, num, priceLabel, priceText } from '@/lib/i18n';
import { pageOf } from '@/lib/page';
import { minorUnitFactor } from '@snapledger/crm-core';
import { openHome, homes } from '@/server/site';

type Props = { params: Promise<{ locale: string; slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, crm } = await pageOf(params);
  const x = await openHome(crm, decodeURIComponent((await params).slug));
  return x ? { title: said(x.title, locale), description: said(x.lead, locale) } : {};
}

export default async function Home({ params }: Props) {
  const { locale, w, crm } = await pageOf(params);
  const x = await openHome(crm, decodeURIComponent((await params).slug));
  if (!x) notFound();
  const l = w.listing;
  const near = (y: typeof x) => Math.abs(y.priceCents - x.priceCents);
  const similar = (await homes(crm)).filter((y) => y.ref !== x.ref).sort((a, b) => Number(b.kind === x.kind) - Number(a.kind === x.kind) || near(a) - near(b)).slice(0, 3);
  const charge = Math.round(x.serviceCharge * minorUnitFactor(x.currency));
  const facts: Array<[string, string, string?]> = [
    [l.size, fill(l.sqft, { n: num(x.sqft) })],
    ...(x.serviceCharge ? [[l.charge, fill(l.chargeValue, { price: priceText(charge, x.currency) }), fill(l.chargeYear, { total: priceText(charge * x.sqft, x.currency) })] as [string, string, string]] : []),
    ...(x.bathrooms ? [[l.bathrooms, String(x.bathrooms)] as [string, string]] : []), ...(x.parking ? [[l.parking, String(x.parking)] as [string, string]] : []),
    ...(x.handover ? [[l.handover, handoverText(w, x.handover)] as [string, string]] : []),
    [l.ref, x.ref], [l.permit, x.permit],
  ];
  return (
    <div className="wrap page home">
      <p className="crumb"><Link href={`/${locale}/homes`}>{l.back}</Link></p>
      <div className="home-photo">{x.photos[0] ? <Image src={x.photos[0]} alt="" fill priority sizes="(max-width: 1240px) 100vw, 1200px" /> : null}{x.sample ? <small>{w.home.sample}</small> : null}</div>
      {x.photos.length > 1 ? <div className="home-more">{x.photos.slice(1).map((p) => <a key={p} href={p}><Image src={p} alt="" fill sizes="(max-width: 600px) 50vw, 25vw" /></a>)}</div> : null}
      <div className="home-cols">
        <div>
          <p className="home-area">{said(x.area, locale)} · {w.kinds[x.kind]}{x.kind === 'commercial' ? '' : ` · ${bedroomsLabel(w, x.bedrooms)}`}</p>
          <h1 dir="auto">{said(x.title, locale)}</h1>
          <p className="home-price" data-testid="price"><bdi>{priceLabel(w, x)}</bdi></p>
          <p className="home-lead" dir="auto">{said(x.lead, locale)}</p>
          <ul className="points">{said(x.points, locale).split('\n').filter(Boolean).map((p) => <li key={p} dir="auto">{p}</li>)}</ul>
          <dl className="facts">{facts.map(([k, v, more]) => <div key={k}><dt>{k}</dt><dd><bdi>{v}</bdi>{more ? <small>{more}</small> : null}</dd></div>)}</dl>
          {x.sample ? <p className="note">{l.sampleNote}</p> : null}
        </div>
        <aside id="viewing"><h2>{w.form.viewTitle}</h2><EnquiryForm locale={locale} w={w.form} kind="home" homeRef={x.ref} currency={x.currency} /></aside>
      </div>
      {similar.length ? <section className="band"><h2>{l.similar}</h2><div className="grid">{similar.map((y) => <HomeCard key={y.ref} x={y} locale={locale} />)}</div></section> : null}
    </div>
  );
}
