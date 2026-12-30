// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignIn } from '@/components/Door';
import { SignInThere } from '@/components/SignInThere';
import { fill } from '@/lib/i18n';
import { pageOf } from '@/lib/page';
import { needsOwner, seatNow } from '@/lib/seat';
import { isThere } from '@/server/snapledger/link';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string | string[] }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.door.signIn, robots: { index: false } }; }
export default async function SignInPage({ params, searchParams }: Props) {
  const { locale, w, crm, agency } = await pageOf(params);
  await needsOwner(crm, locale);
  const { next } = await searchParams;
  // Back to a page of the office, and to nowhere else.
  const to = typeof next === 'string' && /^\/[a-z]{2}\/office(\/[\w%.-]+)*(\?[\w%.&=-]*)?$/.test(next) ? next : `/${locale}/office`;
  if (await seatNow(crm)) redirect(to);
  return <div className="wrap page door"><h1>{fill(w.door.signInTitle, { agency: agency.name })}</h1>{(await isThere(crm)) ? <><p className="lead">{w.link.signInTeam}</p><SignInThere w={w.link} form={w.form} next={to} /></> : <><p className="lead">{w.door.signInLead}</p><SignIn w={w.door} form={w.form} locale={locale} next={to} /></>}</div>;
}
