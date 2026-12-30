/**
 * Times agreed to see something, or to meet: who comes, who of the team is there, what they come to see. The hour belongs to
 * the firm's place: it is kept with that time zone.
 */
import type { CatalogueText, CrmAppointment } from '../catalogue';
import { staffLabelsOf, type CrmEnquiry, type CrmRecord } from '../records';
import type { AppointmentStatus } from '../vocab';
import type { AppointmentsPage } from '../pages';
import { assertCrmPermission, type StaffActor } from './actor';
import { readItem } from './catalogue';
import type { CrmDatabase } from './db';
import { nowOf, randomId, stripUndefined, type CoreContext } from './engine';
import { crmError } from './errors';
import { answered, withChange } from './followUp';
import { corePaths } from './paths';
import { dayIn, type PlaceOf } from './place';
import { readSettings } from './settings';

export interface AppointmentSaveInput {
  appointmentId?: string;
  startIso: string;
  minutes: number;
  staffUid: string;
  customerId?: string;
  recordId?: string;
  enquiryId?: string;
  personName?: string;
  itemRef?: string;
  note?: string;
}
export async function appointmentSetStatusCore(db: CrmDatabase, actor: StaffActor, input: { appointmentId: string; status: AppointmentStatus }, ctx?: CoreContext): Promise<CrmAppointment> {
  assertCrmPermission(actor, 'crm.edit');
  const ref = db.doc(corePaths.appointment(actor.cspUid, input.appointmentId));
  const s = await ref.get();
  if (!s.exists) throw crmError('not_found', 'appointment_missing');
  const next: CrmAppointment = { ...(s.data() as CrmAppointment), status: input.status, updatedAtIso: nowOf(ctx).toISOString() };
  await ref.set({ status: next.status, updatedAtIso: next.updatedAtIso }, { merge: true });
  return next;
}

const DAY_MS = 86_400_000;

export function appointmentCommands<D extends CrmDatabase>(placeOf: PlaceOf<D>) {
  async function appointmentSaveCore(db: D, actor: StaffActor, input: AppointmentSaveInput, ctx?: CoreContext): Promise<CrmAppointment> {
    assertCrmPermission(actor, 'crm.edit');
    const csp = actor.cspUid;
    const read = async <T>(path: string, missing: string): Promise<T> => {
      const s = await db.doc(path).get();
      if (!s.exists) throw crmError('not_found', missing);
      return s.data() as T;
    };
    const settings = await readSettings(db, csp);
    if (input.staffUid !== csp && !settings.staff.some((s) => s.uid === input.staffUid)) throw crmError('invalid_argument', 'assignee_unknown', 'Choose the owner or a member of the team');
    const was = input.appointmentId ? await read<CrmAppointment>(corePaths.appointment(csp, input.appointmentId), 'appointment_missing') : null;
    const [record, enquiry] = await Promise.all([
      input.recordId ? read<CrmRecord>(corePaths.record(csp, input.recordId), 'record_missing') : null,
      input.enquiryId ? read<CrmEnquiry>(corePaths.enquiry(csp, input.enquiryId), 'enquiry_unknown') : null,
    ]);
    if (record && input.customerId && record.customerId !== input.customerId) throw crmError('invalid_argument', 'record_other_customer', "That record is another customer's");
    const customerId = input.customerId ?? record?.customerId ?? enquiry?.customerId;
    const customer = customerId ? await read<{ contactPerson?: string; displayName: string; legalName: string }>(corePaths.customer(csp, customerId), 'customer_missing') : null;
    const personName = input.personName ?? (customer ? customer.contactPerson || customer.displayName || customer.legalName : enquiry?.name);
    if (!personName) throw crmError('invalid_argument', 'appointment_who', 'Say who is coming');
    const itemRef = input.itemRef ?? record?.items?.[0] ?? enquiry?.items?.[0];
    if (itemRef && !(await readItem(db, csp, itemRef))) throw crmError('invalid_argument', 'catalogue_item_missing', itemRef);
    const { timeZone } = await placeOf(db, settings);
    const at = nowOf(ctx).toISOString();
    const start = new Date(input.startIso);
    const next: CrmAppointment = stripUndefined({
      id: was?.id ?? randomId('apt'), status: was?.status ?? ('booked' as const),
      startIso: start.toISOString(), endIso: new Date(start.getTime() + input.minutes * 60_000).toISOString(), timeZone,
      staffUid: input.staffUid, customerId, personName, recordId: input.recordId, enquiryId: input.enquiryId, itemRef, note: input.note || undefined,
      createdAtIso: was?.createdAtIso ?? at, updatedAtIso: at,
    });
    await db.doc(corePaths.appointment(csp, next.id)).set(next as unknown as Record<string, unknown>);
    // The enquiry it came from: they were spoken to, and that day they are spoken to again.
    if (!was && enquiry?.stage && enquiry.state === 'open') {
      const day = dayIn({ timeZone }, start);
      const stage = enquiry.stage === 'new' || enquiry.stage === 'talking' ? 'meeting' as const : enquiry.stage;
      await db.doc(corePaths.enquiry(csp, enquiry.id)).set(withChange({ ...answered(enquiry, at), stage, nextContactYmd: day }, { atIso: at, byUid: actor.actorUid, kind: 'meeting_booked', stage, nextContactYmd: day }));
    }
    return next;
  }

  /** One record's appointments, or a period's: by default from a week ago on. */
  async function appointmentsViewCore(db: D, actor: StaffActor, input: { fromIso?: string; toIso?: string; recordId?: string }, nowMs: number): Promise<AppointmentsPage> {
    assertCrmPermission(actor, 'crm.view');
    const csp = actor.cspUid;
    const settings = await readSettings(db, csp);
    const place = await placeOf(db, settings);
    const all = db.collection(corePaths.appointments(csp));
    const from = new Date(input.fromIso ?? nowMs - 7 * DAY_MS).toISOString();
    const to = input.toIso ? new Date(input.toIso).toISOString() : null;
    const found = (await (input.recordId ? all.where('recordId', '==', input.recordId) : all.where('startIso', '>=', from)).get()).docs
      .map((d) => d.data() as CrmAppointment)
      .filter((a) => input.recordId || !to || a.startIso < to)
      .sort((a, b) => a.startIso.localeCompare(b.startIso) || a.id.localeCompare(b.id));
    const items: Record<string, CatalogueText> = {};
    await Promise.all([...new Set(found.map((a) => a.itemRef).filter((r): r is string => !!r))].map(async (r) => {
      const i = await readItem(db, csp, r);
      if (i) items[r] = i.title;
    }));
    return { appointments: found, items, staff: staffLabelsOf(csp, settings), timeZone: place.timeZone, today: dayIn(place, new Date(nowMs)) };
  }

  return { appointmentSaveCore, appointmentsViewCore };
}
