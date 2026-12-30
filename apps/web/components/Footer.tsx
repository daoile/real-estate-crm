// SPDX-License-Identifier: AGPL-3.0-or-later
import Link from 'next/link';
import type { PublicAgency } from '@daoile/property';
import { fill, words, type Locale } from '@/lib/i18n';
import { PRODUCT } from '@/lib/product';
import { Brand } from './Brand';

export function Footer({ locale, agency }: { locale: Locale; agency: PublicAgency }) {
  const w = words(locale);
  return (
    <footer className="foot">
      <div className="wrap foot-row">
        <div><p className="logo"><Brand agency={agency} /></p>{agency.sample ? <p>{fill(w.footer.fictional, { agency: agency.name })}</p> : agency.address ? <p dir="auto">{agency.address}</p> : null}</div>
        <nav><Link href={`/${locale}/homes`}>{w.find.title}</Link><Link href={`/${locale}/sell`}>{w.nav.sell}</Link><Link href={`/${locale}/about`}>{w.nav.about}</Link><Link href={`/${locale}/contact`}>{w.nav.contact}</Link></nav>
        <p>{w.footer.built}<br /><a href={PRODUCT.source} target="_blank" rel="noopener">{w.footer.source}</a></p>
      </div>
    </footer>
  );
}
