// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import Link from 'next/link';
import { Finder, HomeCard } from '@/components/Homes';
import { matching, readFilters } from '@/lib/filters';
import { fill } from '@/lib/i18n';
import { pageOf } from '@/lib/page';
import { homes } from '@/server/site';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.find.title }; }

export default async function Homes({ params, searchParams }: Props) {
  const { locale, w, crm } = await pageOf(params);
  const f = readFilters(await searchParams);
  const all = await homes(crm);
  const found = matching(all, f);
  const n = found.length;
  return (
    <div className="wrap page">
      <h1>{w.find.title}</h1>
      <Finder locale={locale} all={all} f={f} bar key={JSON.stringify(f)} />
      <p className="count" role="status" data-testid="count">{n ? fill(n === 1 ? w.find.count1 : n < 5 ? w.find.countFew : w.find.countMany, { n }) : w.find.none}{Object.keys(f).length ? <> <Link href={`/${locale}/homes`}>{w.find.clear}</Link></> : null}</p>
      <div className="grid">{found.map((x) => <HomeCard key={x.ref} x={x} locale={locale} />)}</div>
    </div>
  );
}
