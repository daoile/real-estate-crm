// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Metadata } from 'next';
import '@snapledger/crm-ui-core/office.css';
import './office.css';
import { Office } from '@/components/office/Shell';
import { pageOf } from '@/lib/page';
import { needsOwner } from '@/lib/seat';

export const metadata: Metadata = { robots: { index: false } };
export default async function OfficeLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale, crm, agency } = await pageOf(params);
  await needsOwner(crm, locale);
  return <Office locale={locale} agency={{ name: agency.name, currency: agency.currency, ...(agency.logo ? { logo: agency.logo } : {}) }}>{children}</Office>;
}
