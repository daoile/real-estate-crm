// SPDX-License-Identifier: AGPL-3.0-or-later
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { pageOf } from '@/lib/page';

/** The public website: the header and the footer. The team's office has its own bar. */
export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale, w, agency } = await pageOf(params);
  return (<>
    <a className="skip" href="#main">{w.nav.skip}</a>
    <Header locale={locale} w={w.nav} agency={agency} />
    <main id="main">{children}</main>
    <Footer locale={locale} agency={agency} />
  </>);
}
