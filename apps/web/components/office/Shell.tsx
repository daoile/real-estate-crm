// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** Around every page of the office: who is here, the bar, the words, and the line at the foot. */
import NextLink from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { PublicAgency } from '@daoile/property';
import { officeWords } from '@daoile/property/words';
import { crmRefusalReason, crmT, refusalText, type TFn } from '@snapledger/crm-ui-core';
import {
  deviceStore, Loading, OfficeBar, OfficeContextProvider, OfficeFrame, OfficeHostProvider, officeHrefs, OfficePage, useOffice, type OfficeHost, type OfficeLinkProps, type OfficeMenuItem,
} from '@snapledger/crm-ui-core/office';
import { Brand } from '@/components/Brand';
import { fill, words } from '@/lib/i18n';
import { isLocale, LOCALE_NAMES, LOCALES, type Locale } from '@/lib/locales';
import { agencyAdapter, SEAT_LOST, type AgencyAdapter } from '@/lib/office';
import { PRODUCT } from '@/lib/product';

type Shown = Pick<PublicAgency, 'name' | 'logo' | 'currency'>;
const Here = createContext({ currency: '', snapledger: false });
const SiteLink = ({ href, children, ...rest }: OfficeLinkProps) => <NextLink href={href} {...rest}>{children}</NextLink>;

export function Office({ locale, agency, children }: { locale: Locale; agency: Shown; children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  const [t, setT] = useState<TFn | null>(null);
  useEffect(() => { let gone = false; void officeWords(locale).then((x) => { if (!gone) setT(() => x); }); return () => { gone = true; }; }, [locale]);
  const { push, replace } = useRouter();
  const pathname = usePathname();
  const host = useMemo<OfficeHost>(() => ({ locale, pathname, href: (p) => `/${locale}${p === '/' ? '' : p}`, push, replace, Link: SiteLink }), [locale, pathname, push, replace]);
  return (
    <QueryClientProvider client={client}><OfficeHostProvider value={host}><OfficeFrame>
      {t ? <Inside t={t} locale={locale} agency={agency} client={client}>{children}</Inside> : <OfficePage><Loading label="" /></OfficePage>}
    </OfficeFrame></OfficeHostProvider></QueryClientProvider>
  );
}

function Inside({ t, locale, agency, client, children }: { t: TFn; locale: Locale; agency: Shown; client: QueryClient; children: ReactNode }) {
  const w = words(locale).office;
  const pathname = usePathname();
  const again = useRef<() => void>(() => undefined);
  const adapter = useMemo(() => agencyAdapter(() => again.current()), []);
  const me = useQuery({ queryKey: ['me'], queryFn: () => adapter.me(), retry: (n, e) => n < 1 && !SEAT_LOST.has(crmRefusalReason(e) ?? ''), refetchInterval: 60_000 });
  // Another call was refused because the place is gone: ask who is here once more, and say so.
  again.current = () => { if (!me.isFetching && !me.isError) void me.refetch(); };
  const lost = me.isError ? crmRefusalReason(me.error) : null;
  const gone = !!lost && SEAT_LOST.has(lost);
  useEffect(() => {
    if (!gone) return;
    client.removeQueries({ queryKey: ['crm'] });
    void deviceStore.clear();
    if (lost === 'signed_out') window.location.replace(`/${locale}/sign-in?next=${encodeURIComponent(pathname)}`);
  }, [gone, lost, client, locale, pathname]);
  const signOut = async () => {
    if (me.data?.snapledger) await fetch('/api/snapledger', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"do":"signOut"}' }).catch(() => undefined);
    await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => undefined);
    client.clear();
    await deviceStore.clear();
    window.location.assign(`/${locale}`);
  };
  const hrefs = useMemo(() => officeHrefs((p) => `/${locale}${p}`, { workPath: '/office/deals', settingsPath: '/office/settings' }), [locale]);
  if (gone && lost !== 'signed_out') {
    return <OfficePage><div className="pt-card" style={{ maxWidth: 640 }} data-testid="office-gone"><p>{lost === 'person_suspended' ? w.suspended : w.away}</p><button type="button" className="button" onClick={() => void signOut()}>{crmT(t, 'site.signOut')}</button></div></OfficePage>;
  }
  if (!me.data || gone) return <OfficePage>{me.isError && !gone ? <button type="button" className="button" onClick={() => void me.refetch()}>{crmT(t, 'retry')}</button> : <Loading label={crmT(t, 'site.loading')} />}</OfficePage>;
  const { role, name, email, loginUid, viewer } = me.data;
  const menu: OfficeMenuItem[] = [
    { id: 'today', path: '', label: w.menu.today },
    { id: 'listings', path: '/listings', label: w.menu.listings },
    { id: 'buyers', path: '/customers', label: w.menu.buyers, also: ['/enquiries'] },
    { id: 'viewings', path: '/viewings', label: w.menu.viewings },
    { id: 'deals', path: '/deals', label: w.menu.deals, also: ['/records', '/new'] },
    ...(viewer.permissions.includes('crm.payments') ? [{ id: 'commissions', path: '/commissions', label: w.menu.commissions }] : []),
    { id: 'settings', path: '/settings', label: w.menu.settings },
  ];
  const rest = pathname.replace(/^\/[a-z]{2}(?=\/|$)/, '');
  return (
    <OfficeContextProvider value={{ adapter, t, locale, uid: loginUid, loginUid, owner: role === 'owner', role, hrefs, refusalText }}>
      <OfficeBar logo={<Brand agency={agency} />} menu={menu} languages={LOCALES.map((l) => ({ locale: l, name: LOCALE_NAMES[l], href: `/${l}${rest}` }))} onSignOut={() => void signOut()} person={name || email} />
      <OfficePage><Here value={{ currency: agency.currency, snapledger: !!me.data.snapledger }}>{children}</Here><footer className="office-foot" data-testid="office-foot"><a href={PRODUCT.source} target="_blank" rel="noopener">{fill(w.foot, { product: PRODUCT.name, version: PRODUCT.version })}{me.data.snapledger ? ` · ${words(locale).link.finance}` : ''}</a></footer></OfficePage>
    </OfficeContextProvider>
  );
}

/** The office's context, with this agency's own calls and words. */
export function useAgency() {
  const o = useOffice();
  const locale: Locale = isLocale(o.locale) ? o.locale : 'en';
  return { ...o, adapter: o.adapter as AgencyAdapter, locale, w: words(locale), ...useContext(Here) };
}
