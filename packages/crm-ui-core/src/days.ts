/** Days and hours in the firm's own time zone, whoever looks; and whose work a person's first page shows. */
import { useMemo } from 'react';
import type { CrmAppointment, WorkbenchRow } from '@snapledger/crm-core';

/** `2026-12-29` of an instant in the firm's zone. */
export const dayInZone = (iso: string, timeZone: string): string => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso));
/** `16:30` of an instant in the firm's zone. */
export const hourInZone = (iso: string, timeZone: string): string => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** The instant of a wall-clock time typed for the firm's place (`2026-12-30`, `16:30`), whatever the device's own zone. */
export function instantInZone(day: string, hour: string, timeZone: string): string {
  const asUtc = Date.parse(`${day}T${hour}:00Z`);
  const shown = (ms: number) => Date.parse(`${dayInZone(new Date(ms).toISOString(), timeZone)}T${hourInZone(new Date(ms).toISOString(), timeZone)}:00Z`);
  // Once for the offset, once more where the clock changes between the two.
  const first = asUtc - (shown(asUtc) - asUtc);
  return new Date(first - (shown(first) - asUtc)).toISOString();
}

/** The appointments still to come, day by day in the firm's zone; what is past or settled is `before`. */
export function useAppointmentDays(appointments: readonly CrmAppointment[], today: string | undefined) {
  return useMemo(() => {
    const days = new Map<string, CrmAppointment[]>();
    const before: CrmAppointment[] = [];
    for (const a of appointments) {
      const day = dayInZone(a.startIso, a.timeZone);
      if (a.status !== 'booked' || (today && day < today)) before.push(a);
      else days.set(day, [...(days.get(day) ?? []), a]);
    }
    return { days: [...days], before: before.reverse() };
  }, [appointments, today]);
}

/**
 * Whose work a person's first page shows: a broker or a designer their own; whoever runs the team, and finance,
 * everyone's. The team's whole list stays one tap away for whoever may see it.
 */
export function ownWorkOnly(viewer: { readonly permissions: readonly string[] } | null | undefined): boolean {
  return !!viewer && viewer.permissions.includes('crm.edit') && !viewer.permissions.includes('crm.review');
}
export const isMine = (row: Pick<WorkbenchRow, 'assigneeUid'>, actorUid: string | undefined): boolean => !!actorUid && row.assigneeUid === actorUid;
