'use client';
/**
 * The times agreed with customers — a property agency's viewings, a workshop's visits: day by day in the firm's own time
 * zone, whoever looks. Logic: `useCrmAppointments`.
 */
import * as React from 'react';
import { useState, type ReactNode } from 'react';
import { crmT, dayInZone, hourInZone, instantInZone, localized, staffName, useAppointmentDays, useCrmAppointments } from '..';
import type { CrmAppointment } from '@snapledger/crm-core';
import { Badge, Button, Empty, Field, Input, Select, Textarea } from './ui';
import { ownerUidOf, useOffice } from './context';
import { Link } from './host';
import { ActionError, OfficeDialog, OfficeHead, OfficeLoadFailed, OfficeLoading } from './parts';

type Appointments = ReturnType<typeof useCrmAppointments>;
export interface AppointmentStart { recordId?: string; customerId?: string; enquiryId?: string; personName?: string; itemRef?: string }
export interface ItemChoice { ref: string; title: string }

/** "Tuesday 30 December" of a calendar day, which has no time zone of its own. */
export const dayWords = (ymd: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${ymd}T12:00:00Z`));

/** One appointment: the hour, who, what they come to see, with whom — and, for whoever may, what became of it. */
export function AppointmentRow({ a, s, itemHref, onEdit }: { a: CrmAppointment; s: Appointments; itemHref?: (ref: string) => string; onEdit?: (a: CrmAppointment) => void }) {
  const { t, locale, hrefs } = useOffice();
  const staff = s.view?.staff ?? [];
  const title = a.itemRef ? localized(s.view?.items[a.itemRef], locale) || a.itemRef : null;
  const busy = s.busy === `appointment:${a.id}`;
  return (
    <li data-testid={`office-appointment-${a.id}`} data-status={a.status}>
      <time className="office-hour pt-num" dateTime={a.startIso}>{hourInZone(a.startIso, a.timeZone)}</time>
      <div className="grow">
        <b>{a.recordId ? <Link href={hrefs.record(a.recordId)}>{a.personName}</Link> : a.customerId ? <Link href={hrefs.customer(a.customerId)}>{a.personName}</Link> : a.personName}</b>
        <small>
          {title ? <>{itemHref ? <Link href={itemHref(a.itemRef!)}>{title}</Link> : title} · </> : null}
          {staffName(staff, a.staffUid, ownerUidOf(staff), crmT(t, 'owner'))}
          {a.note ? ` · ${a.note}` : ''}
        </small>
        <ActionError error={s.error} actions={`appointment:${a.id}`} />
      </div>
      {a.status !== 'booked' ? <Badge tone={a.status === 'done' ? 'done' : 'draft'}>{crmT(t, `site.appointments.status.${a.status}`)}</Badge> : s.canEdit ? (
        <div className="office-actions">
          {onEdit ? <Button size="sm" variant="quiet" disabled={busy} onClick={() => onEdit(a)}>{crmT(t, 'people.edit')}</Button> : null}
          <Button size="sm" variant="quiet" disabled={busy} data-testid={`office-appointment-cancel-${a.id}`} onClick={() => void s.setStatus(a.id, 'cancelled')}>{crmT(t, 'site.appointments.cancelled')}</Button>
          <Button size="sm" variant="outline" disabled={busy} data-testid={`office-appointment-done-${a.id}`} onClick={() => void s.setStatus(a.id, 'done')}>{busy ? crmT(t, 'working') : crmT(t, 'site.appointments.done')}</Button>
        </div>
      ) : null}
    </li>
  );
}

/** A new appointment, or a booked one changed. What the page knows already (the deal, the property) comes filled in. */
export function AppointmentDialog({ s, from, onClose, items }: { s: Appointments; from: AppointmentStart | CrmAppointment | null; onClose: () => void; items?: readonly ItemChoice[] }) {
  const { t } = useOffice();
  return (
    <OfficeDialog open={!!from} onClose={onClose} testId="office-appointment-dialog" title={crmT(t, from && 'id' in from ? 'site.appointments.edit' : 'site.appointments.add')}>
      {from && s.view ? <AppointmentForm key={'id' in from ? from.id : 'new'} s={s} from={from} onDone={onClose} items={items} /> : null}
    </OfficeDialog>
  );
}

function AppointmentForm({ s, from, onDone, items }: { s: Appointments; from: AppointmentStart | CrmAppointment; onDone: () => void; items?: readonly ItemChoice[] }) {
  const { t } = useOffice();
  const v = s.view!;
  const old = 'id' in from ? from : null;
  const zone = old?.timeZone ?? v.timeZone;
  const [person, setPerson] = useState(from.personName ?? '');
  const [day, setDay] = useState(old ? dayInZone(old.startIso, zone) : v.today);
  const [hour, setHour] = useState(old ? hourInZone(old.startIso, zone) : '10:00');
  const [minutes, setMinutes] = useState(old ? String(Math.round((Date.parse(old.endIso) - Date.parse(old.startIso)) / 60_000)) : '60');
  const [staffUid, setStaff] = useState(old?.staffUid ?? (v.staff.some((x) => x.uid === v.viewer.actorUid) ? v.viewer.actorUid : v.staff[0]?.uid ?? ''));
  const [itemRef, setItem] = useState(from.itemRef ?? '');
  const [note, setNote] = useState(old?.note ?? '');
  const length = Number(minutes);
  const ready = !!person.trim() && !!day && !!hour && !!staffUid && Number.isInteger(length) && length >= 5 && length <= 1440;
  const owner = ownerUidOf(v.staff);
  return (
    <form className="pt-stack tight" onSubmit={async (e) => {
      e.preventDefault();
      if (!ready) return;
      const ok = await s.save({
        ...(old ? { appointmentId: old.id } : {}), startIso: instantInZone(day, hour, zone), minutes: length, staffUid, personName: person.trim(),
        customerId: from.customerId, recordId: from.recordId, enquiryId: from.enquiryId, itemRef: itemRef || undefined, note: note.trim() || undefined,
      });
      if (ok !== null) onDone();
    }}>
      <Field id="office-appt-person" label={crmT(t, 'site.appointments.person')}><Input id="office-appt-person" value={person} maxLength={120} dir="auto" required data-testid="office-appt-person" onChange={(e) => setPerson(e.target.value)} /></Field>
      {items ? (
        <Field id="office-appt-item" label={crmT(t, 'site.appointments.item')}>
          <Select id="office-appt-item" value={itemRef} data-testid="office-appt-item" onChange={(e) => setItem(e.target.value)}>
            <option value="">{crmT(t, 'site.appointments.noItem')}</option>
            {items.map((i) => <option key={i.ref} value={i.ref}>{i.title}</option>)}
          </Select>
        </Field>
      ) : null}
      <div className="office-three">
        <Field id="office-appt-day" label={crmT(t, 'site.appointments.day')}><Input id="office-appt-day" type="date" min={old ? undefined : v.today} value={day} required data-testid="office-appt-day" onChange={(e) => setDay(e.target.value)} /></Field>
        <Field id="office-appt-hour" label={crmT(t, 'site.appointments.hour')}><Input id="office-appt-hour" type="time" value={hour} required data-testid="office-appt-hour" onChange={(e) => setHour(e.target.value)} /></Field>
        <Field id="office-appt-minutes" label={crmT(t, 'site.appointments.minutes')}><Input id="office-appt-minutes" type="number" min={5} max={1440} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
      </div>
      <Field id="office-appt-staff" label={crmT(t, 'site.appointments.staff')}>
        <Select id="office-appt-staff" value={staffUid} data-testid="office-appt-staff" onChange={(e) => setStaff(e.target.value)}>
          {v.staff.map((m) => <option key={m.uid} value={m.uid}>{staffName(v.staff, m.uid, owner, crmT(t, 'owner'))}</option>)}
        </Select>
      </Field>
      <Field id="office-appt-note" label={crmT(t, 'site.appointments.note')}><Textarea id="office-appt-note" rows={2} value={note} maxLength={1000} dir="auto" onChange={(e) => setNote(e.target.value)} /></Field>
      <ActionError error={s.error} actions="appointment" />
      <div className="office-actions end"><Button type="submit" disabled={!ready || s.busy === 'appointment'} data-testid="office-appt-save">{s.busy === 'appointment' ? crmT(t, 'working') : crmT(t, 'site.save')}</Button></div>
    </form>
  );
}

export function AppointmentsPage({ items, itemHref, lead }: { items?: readonly ItemChoice[]; itemHref?: (ref: string) => string; lead?: ReactNode }) {
  const { adapter, uid, t, locale } = useOffice();
  const s = useCrmAppointments({ uid, adapter });
  const [form, setForm] = useState<AppointmentStart | CrmAppointment | null>(null);
  const today = s.view?.today;
  const { days, before } = useAppointmentDays(s.appointments, today);
  const tomorrow = today ? new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : ''; // utc-safe: a calendar day plus one
  const name = (d: string) => (d === today ? `${crmT(t, 'site.appointments.today')} · ` : d === tomorrow ? `${crmT(t, 'site.appointments.tomorrow')} · ` : '') + dayWords(d, locale);
  const list = (rows: readonly CrmAppointment[]) => <ul className="pt-list office-appts">{rows.map((a) => <AppointmentRow key={a.id} a={a} s={s} itemHref={itemHref} onEdit={setForm} />)}</ul>;
  return (
    <div className="pt-stack" data-testid="office-appointments">
      <OfficeHead title={crmT(t, 'site.appointments.title')} lead={lead}
        action={s.canEdit ? <Button size="sm" data-testid="office-appointment-new" onClick={() => { s.clearError(); setForm({}); }}>{crmT(t, 'site.appointments.add')}</Button> : undefined} />
      {s.loading ? <OfficeLoading /> : s.loadFailed ? <OfficeLoadFailed onRetry={() => void s.refresh()} /> : (
        <>
          {days.length === 0 ? <div className="pt-card flat"><Empty title={crmT(t, 'site.appointments.empty')} /></div> : days.map(([d, rows]) => (
            <section key={d} className="pt-card flat" data-day={d}><p className="pt-card-title">{name(d)}</p>{list(rows)}</section>
          ))}
          {before.length ? (
            <details className="office-earlier">
              <summary>{crmT(t, 'site.appointments.earlier')} ({before.length})</summary>
              <ul className="pt-list office-appts">{before.slice(0, 100).map((a) => (
                <li key={a.id} className="office-before"><span className="pt-small">{dayWords(dayInZone(a.startIso, a.timeZone), locale)}</span><ul className="pt-list office-appts"><AppointmentRow a={a} s={s} itemHref={itemHref} /></ul></li>
              ))}</ul>
            </details>
          ) : null}
        </>
      )}
      <AppointmentDialog s={s} from={form} onClose={() => setForm(null)} items={items} />
    </div>
  );
}
