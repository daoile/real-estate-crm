// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** The office's pages as the agency uses them: the core's own, with the homes they are about. */
import { useState, type ReactNode } from 'react';
import type { CrmEnquiry, WorkbenchRow } from '@snapledger/crm-core';
import { localized, useCrmAppointments, useCrmCatalogue } from '@snapledger/crm-ui-core';
import {
  AppointmentDialog, AppointmentsPage, Button, CustomersPage, EnquiriesPage, Link, NewRecordPage, RecordPage, TodayPage, WorkbenchPage, useOfficeHost, type AppointmentStart, type ItemChoice,
} from '@snapledger/crm-ui-core/office';
import { fill } from '@/lib/i18n';
import { said } from '@/lib/home';
import type { DealView } from '@/lib/office';
import { Commission, DealHome } from './Deal';
import { money } from './homeRow';
import { useAgency } from './Shell';

const usePaths = () => { const { href } = useOfficeHost(); return { listing: (ref: string) => href(`/office/listings/${ref}`), deals: href('/office/deals'), viewings: href('/office/viewings'), customers: href('/office/customers'), enquiries: href('/office/enquiries') }; };

/** The homes by reference, and as choices for a viewing (closed ones left out). */
export function useHomes(): { titleOf: (ref: string) => string; choices: ItemChoice[] } {
  const { adapter, uid, locale } = useAgency();
  const { items } = useCrmCatalogue({ uid, adapter });
  return {
    titleOf: (ref) => { const x = items.find((y) => y.ref === ref); return x ? said(x.title, locale) : ref; },
    choices: items.filter((x) => x.status !== 'closed').map((x) => ({ ref: x.ref, title: `${x.ref} · ${said(x.title, locale)}` })),
  };
}

export function Today() {
  const p = usePaths();
  const { titleOf } = useHomes();
  const { locale, w } = useAgency();
  const work = (r: WorkbenchRow) => (<>
    <span className="office-row-name">{r.customerName}</span>
    <small>{r.items?.length ? r.items.map(titleOf).join(', ') : w.office.work.noHome} · {localized(r.stepNames, locale) || localized(r.serviceNames, locale)} · {r.stepIndex}/{r.stepCount}</small>
  </>);
  const note = (rows: readonly WorkbenchRow[]): ReactNode => {
    const currency = rows.find((r) => r.currency)?.currency;
    return currency ? fill(w.office.work.sum, { n: rows.length, total: money(rows.reduce((n, r) => n + (r.currency === currency ? r.feesCents ?? 0 : 0), 0), currency, locale) }) : null;
  };
  return <TodayPage work={work} workNote={note} itemHref={p.listing} workHref={p.deals} appointmentsHref={p.viewings} />;
}

export function Deals() {
  const { w } = useAgency();
  return <WorkbenchPage title={w.office.menu.deals} />;
}

export function Viewings() {
  const { listing } = usePaths();
  const { choices } = useHomes();
  return <AppointmentsPage items={choices} itemHref={listing} />;
}

function PeopleTabs({ at }: { at: 'customers' | 'enquiries' }) {
  const p = usePaths();
  const o = useAgency().w.office.people;
  return <nav className="office-sub">{(['customers', 'enquiries'] as const).map((k) => <Link key={k} href={p[k]} aria-current={k === at ? 'page' : undefined} data-testid={`people-${k}`}>{o[k]}</Link>)}</nav>;
}
export const Customers = () => <><PeopleTabs at="customers" /><CustomersPage /></>;

export function Enquiries() {
  const { adapter, uid, w } = useAgency();
  const a = useCrmAppointments({ uid, adapter });
  const { choices } = useHomes();
  const o = w.office.item;
  const [booking, setBooking] = useState<AppointmentStart | null>(null);
  const extra = (e: CrmEnquiry) => <Button size="sm" variant="outline" data-testid={`enquiry-book-${e.id}`} onClick={() => setBooking({ enquiryId: e.id, personName: e.name, ...(e.items?.[0] ? { itemRef: e.items[0] } : {}) })}>{o.addViewing}</Button>;
  return <><PeopleTabs at="enquiries" /><EnquiriesPage extra={extra} /><AppointmentDialog s={a} from={booking} items={choices} onClose={() => setBooking(null)} /></>;
}

export const Deal = ({ recordId }: { recordId: string }) => (
  <RecordPage recordId={recordId} slots={{ top: (r, v) => <DealHome r={r} v={v as DealView} />, side: (_r, v) => <Commission key={v.record.revision} v={v as DealView} /> }} />
);

/** A person who left only a phone number is a customer too; what the agency earns is written on the deal itself. */
export const NewDeal = (p: { enquiryId?: string; customerId?: string }) => <NewRecordPage {...p} phoneIsEnough={!useAgency().snapledger} />;
export { CustomerPage } from '@snapledger/crm-ui-core/office';
