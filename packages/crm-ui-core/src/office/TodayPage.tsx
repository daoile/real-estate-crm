'use client';
/**
 * The first page of a trade's office: who waits for an answer, who comes
 * today, what is in progress. A broker or a designer sees their own; whoever runs the team, and finance, everyone's
 * (`ownWorkOnly`). The trade says how one piece of work reads (`work`) and may add a block of its own (`children`).
 */
import * as React from 'react';
import type { ReactNode } from 'react';
import { crmMoment, crmT, dayInZone, enquiryAttentionLabel, isMine, localized, ownWorkOnly, useCrmAppointments, useCrmEnquiries, useCrmPrefetch, useCrmWorkbench } from '..';
import type { WorkbenchRow } from '@snapledger/crm-core';
import { Badge, Empty } from './ui';
import { useOffice } from './context';
import { Link } from './host';
import { AppointmentRow, dayWords } from './AppointmentsPage';
import { OfficeHead, OfficeLoadFailed, OfficeLoading, Section } from './parts';

const FEW = 6;

export function TodayPage<W extends WorkbenchRow = WorkbenchRow>({ work, workNote, itemHref, workHref, appointmentsHref, action, children }: {
  work?: (row: W) => ReactNode;
  /** A line above the work shown (how many, what they bring in). */
  workNote?: (rows: readonly W[]) => ReactNode;
  itemHref?: (ref: string) => string;
  /** The trade's page of all its work, and of its appointments. */
  workHref: string;
  appointmentsHref?: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { adapter, uid, t, locale, hrefs } = useOffice();
  const w = useCrmWorkbench({ uid, adapter });
  const e = useCrmEnquiries({ uid, adapter });
  const a = useCrmAppointments({ uid, adapter });
  const ahead = useCrmPrefetch({ uid, adapter });
  const viewer = w.viewer;
  const mineOnly = ownWorkOnly(viewer);
  // A firm that follows enquiries up: what asks for this person now; otherwise every open one.
  const asking = e.followUp ? e.todo : e.open;
  // The host's adapter answers its own rows.
  const rows = (mineOnly ? w.rows.filter((r) => isMine(r, viewer?.actorUid)) : w.rows) as W[];
  const today = a.view?.today;
  const visits = a.appointments.filter((x) => x.status === 'booked' && dayInZone(x.startIso, x.timeZone) === today && (!mineOnly || x.staffUid === viewer?.actorUid));
  const more = (href: string) => <Link className="pt-link" href={href}>{crmT(t, 'site.today.seeAll')}</Link>;
  const failed = w.loadFailed || e.loadFailed || a.loadFailed;
  return (
    <div className="pt-stack" data-testid="office-today">
      <OfficeHead title={crmT(t, 'site.today.title')} lead={today ? dayWords(today, locale) : undefined} action={action} />
      {failed ? <OfficeLoadFailed onRetry={() => { void w.refresh(); void e.refresh(); void a.refresh(); }} /> : (
        <div className="office-today">
          <Section title={`${crmT(t, 'site.today.waiting')}${asking.length ? ` · ${asking.length}` : ''}`} action={more(hrefs.enquiries)} testId="office-today-enquiries">
            {e.loading ? <OfficeLoading /> : asking.length === 0 ? <Empty title={crmT(t, 'site.today.nobodyWaiting')} /> : (
              <ul className="pt-list">{asking.slice(0, FEW).map((x) => (
                <li key={x.id}><Link href={hrefs.enquiries} className="office-row-link"><span className="office-row-name">{x.name}</span><small dir="auto" className="office-one-line">{x.message}</small></Link>{x.attention === 'late' || x.attention === 'overdue' ? <Badge tone="bad">{enquiryAttentionLabel(t, x.attention)}</Badge> : <small>{x.attention === 'due' ? enquiryAttentionLabel(t, x.attention) : crmMoment(x.waitingSinceIso ?? x.createdAtIso, locale)}</small>}</li>
              ))}</ul>
            )}
          </Section>
          <Section title={crmT(t, 'site.today.appointments')} action={appointmentsHref ? more(appointmentsHref) : undefined} testId="office-today-appointments">
            {a.loading ? <OfficeLoading /> : visits.length === 0 ? <Empty title={crmT(t, 'site.today.noAppointments')} /> : <ul className="pt-list office-appts">{visits.map((x) => <AppointmentRow key={x.id} a={x} s={a} itemHref={itemHref} />)}</ul>}
          </Section>
          <Section title={crmT(t, mineOnly ? 'site.today.mine' : 'site.today.everyones')} action={more(workHref)} testId="office-today-work">
            {rows.length && workNote ? <p className="pt-small" data-testid="office-work-note">{workNote(rows)}</p> : null}
            {w.loading ? <OfficeLoading /> : rows.length === 0 ? <Empty title={crmT(t, 'site.today.noWork')} /> : (
              <ul className="pt-list">{rows.slice(0, FEW).map((r) => (
                <li key={r.recordId} data-testid={`office-work-${r.recordId}`}>
                  <Link href={hrefs.record(r.recordId)} className="office-row-link" onPointerEnter={() => ahead.record(r.recordId)}>
                    {work ? work(r) : <><span className="office-row-name">{r.customerName}</span><small>{localized(r.serviceNames, locale)} · {localized(r.stepNames, locale) || '—'}</small></>}
                  </Link>
                </li>
              ))}</ul>
            )}
          </Section>
          {children}
        </div>
      )}
    </div>
  );
}
