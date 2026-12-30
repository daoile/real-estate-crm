// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/onest/wght.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '../globals.css';
import { dirOf } from '@/lib/i18n';
import { pageOf } from '@/lib/page';

// Every page reads what is there now: a listing whose permit ran out this morning is gone this morning.
export const dynamic = 'force-dynamic';
export const viewport: Viewport = { themeColor: '#ffffff' };

type Props = { children: React.ReactNode; params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { w, agency } = await pageOf(params);
  return {
    title: { default: agency.name, template: `%s · ${agency.name}` }, description: w.meta.description, icons: { icon: agency.logo ? `/brand/logo?v=${agency.logo.version}` : '/icon.svg' },
    // Made-up homes stay out of the search engines.
    ...(agency.sample ? { robots: { index: false, follow: false } } : {}),
  };
}
export default async function Layout({ children, params }: Props) {
  const { locale, agency } = await pageOf(params);
  return (
    <html lang={locale} dir={dirOf(locale)} data-scroll-behavior="smooth" style={{ '--brand': agency.colour } as React.CSSProperties}>
      <body>{children}</body>
    </html>
  );
}
