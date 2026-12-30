// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { PublicAgency } from '@daoile/property';
import type { Words } from '@/lib/i18n';
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES, type Locale } from '@/lib/locales';
import { Brand } from './Brand';

export const rememberLocale = (l: Locale): void => { document.cookie = `${LOCALE_COOKIE}=${l};path=/;max-age=31536000;samesite=lax`; };

export function Header({ locale, w, agency }: { locale: Locale; w: Words['nav']; agency: Pick<PublicAgency, 'name' | 'logo'> }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const rest = path.replace(/^\/[a-z]{2}(?=\/|$)/, '');
  const items = [[w.buy, '/homes?kind=ready'], [w.rent, '/homes?kind=rent'], [w.offPlan, '/homes?kind=off_plan'], [w.sell, '/sell'], [w.about, '/about'], [w.contact, '/contact']] as const;
  return (
    <header className="head">
      <div className="wrap head-row">
        <Link className="logo" href={`/${locale}`}><Brand agency={agency} /></Link>
        <button type="button" className="head-menu" aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}>{open ? w.close : w.menu}</button>
        <nav id="nav" className={open ? 'nav on' : 'nav'}>
          {items.map(([label, href]) => <Link key={href} href={`/${locale}${href}`}>{label}</Link>)}
          <details className="lang" key={path}>
            <summary aria-label={w.language}>{LOCALE_NAMES[locale]}</summary>
            <ul>{LOCALES.filter((l) => l !== locale).map((l) => <li key={l}><a href={`/${l}${rest}`} hrefLang={l} lang={l} onClick={() => rememberLocale(l)}>{LOCALE_NAMES[l]}</a></li>)}</ul>
          </details>
          <Link className="btn line" href={`/${locale}/office`} data-testid="nav-sign-in">{w.signIn}</Link>
        </nav>
      </div>
    </header>
  );
}
