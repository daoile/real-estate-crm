// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import { EnquiryForm } from '@/components/EnquiryForm';
import { pageOf } from '@/lib/page';

type Props = { params: Promise<{ locale: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await pageOf(params)).w.nav.contact }; }
export default async function Contact({ params }: Props) {
  const { locale, w, agency } = await pageOf(params);
  const digits = (x: string) => x.replace(/[^\d+]/g, '');
  const ways = [
    agency.phone ? [w.contact.phone, <a key="p" href={`tel:${digits(agency.phone)}`} dir="ltr">{agency.phone}</a>] as const : null,
    agency.whatsapp ? ['WhatsApp', <a key="w" href={`https://wa.me/${digits(agency.whatsapp).replace('+', '')}`} target="_blank" rel="noopener" dir="ltr">{agency.whatsapp}</a>] as const : null,
    agency.email ? [w.contact.email, <a key="e" href={`mailto:${agency.email}`} dir="ltr">{agency.email}</a>] as const : null,
    agency.address ? [w.contact.address, <span key="a" className="address" dir="auto">{agency.address}</span>] as const : null,
  ].flatMap((x) => (x ? [x] : []));
  return (
    <div className="wrap page split">
      <div><h1>{w.contact.title}</h1><p className="lead">{w.contact.lead}</p>
        {ways.length ? <ul className="people">{ways.map(([label, way]) => <li key={label}><b>{label}</b>{way}</li>)}</ul> : null}</div>
      <aside><EnquiryForm locale={locale} w={w.form} kind="general" /></aside>
    </div>
  );
}
