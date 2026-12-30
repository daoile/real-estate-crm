'use client';
/** The office's frame: its page, and the bar with the firm, the trade's menu and whoever is signed in. */
import * as React from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { crmWord, crmT, type TFn } from '..';
import { useOffice, type OfficeContextValue } from './context';
import { Link, useOfficeHost } from './host';

export interface OfficeMenuItem {
  id: string;
  /** Under `/office`; '' is its first page. */
  path: string;
  label: string;
  /** Other paths that belong to it (`/records`). */
  also?: readonly string[];
}
export type OfficeMenu = (t: TFn, who: Pick<OfficeContextValue, 'owner' | 'role'>) => readonly OfficeMenuItem[];
export type OfficeLanguages = ReadonlyArray<{ locale: string; name: string; href: string }>;

export const OfficeFrame = ({ style, children }: { style?: CSSProperties; children: ReactNode }) => <div className="pt office" style={style}>{children}</div>;
export const OfficePage = ({ children }: { children: ReactNode }) => <div className="pt-page plain"><div className="wrap">{children}</div></div>;

/** `more`: the host's own entries at the head of the person's menu. */
export function OfficeBar({ logo, menu, languages, onSignOut, person, more }: { logo: ReactNode; menu: readonly OfficeMenuItem[]; languages: OfficeLanguages; onSignOut: () => void; person: string; more?: ReactNode }) {
  const { t, role } = useOffice();
  const { href, pathname, locale } = useOfficeHost();
  const at = (p: string) => href(`/office${p}`);
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  const here = (i: OfficeMenuItem) => (i.path === '' ? pathname === at('') : under(at(i.path))) || (i.also ?? []).some((p) => under(at(p)));
  const roleName = role ? crmWord(t, `roles.${role}`) : '';
  return (
    <header className="office-bar" data-testid="office-bar">
      <div className="wrap">
        <Link href={at('')} className="office-logo">{logo}</Link>
        <nav aria-label={crmT(t, 'site.label')} data-testid="office-nav">
          {menu.map((i) => <Link key={i.id} href={at(i.path)} aria-current={here(i) ? 'page' : undefined} data-testid={`office-nav-${i.id}`}>{i.label}</Link>)}
        </nav>
        <details className="office-me" key={pathname}>
          <summary data-testid="office-me"><bdi>{person}</bdi>{roleName ? <small>{roleName}</small> : null}</summary>
          <div className="office-me-menu">
            {more}
            <Link href={href('/')}>{crmT(t, 'site.toWebsite')}</Link>
            <div className="office-langs">
              {languages.map((l) => <a key={l.locale} href={l.href} lang={l.locale} hrefLang={l.locale} aria-current={l.locale === locale ? 'true' : undefined}>{l.name}</a>)}
            </div>
            <button type="button" data-testid="office-sign-out" onClick={onSignOut}>{crmT(t, 'site.signOut')}</button>
          </div>
        </details>
      </div>
    </header>
  );
}
