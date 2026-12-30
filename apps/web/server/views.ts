// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the office reads: every page asks here, with the person's place in hand. */
import { z } from 'zod';
import { CRM_WORKBENCH_FILTERS, customerNameOf, staffLabelsOf, type CoreCustomer, type FormField } from '@snapledger/crm-core';
import {
  assertCrmPermission, corePaths, customerPageCore, customersCore, documentLinkCore, enquiriesViewCore, hasCrmPermission, readEnquiryFor, readItem, recordPageCore, workbenchCore, type SignFile,
} from '@snapledger/crm-core/server';
import type { CommissionRow, DealRecord } from '@daoile/property';
import { firmSettings, followUpOf, loadTemplate, readAgency, templateOf } from './agency';
import { appointments, catalogue, records } from './crm';
import { commissionRegister } from './deals';
import { fileLink } from './links';
import { teamPage } from './people';
import type { Crm } from './runtime';
import { readOwner, type Seat } from './seat';

const id = z.string().min(1).max(200).regex(/^[^/]+$/);
const iso = z.string().max(40);
export const viewRequest = z.discriminatedUnion('view', [
  z.object({ view: z.literal('me') }),
  z.object({ view: z.literal('workbench'), filter: z.enum(CRM_WORKBENCH_FILTERS).optional() }),
  z.object({ view: z.literal('record'), recordId: id }),
  z.object({ view: z.literal('customer'), customerId: id }),
  z.object({ view: z.literal('customers') }),
  z.object({ view: z.literal('enquiries') }),
  z.object({ view: z.literal('newApplication'), enquiryId: id.optional() }),
  z.object({ view: z.literal('catalogue') }),
  z.object({ view: z.literal('catalogueItem'), ref: id }),
  z.object({ view: z.literal('appointments'), fromIso: iso.optional(), toIso: iso.optional(), recordId: id.optional() }),
  z.object({ view: z.literal('team') }),
  z.object({ view: z.literal('documentLink'), documentId: id }),
  z.object({ view: z.literal('commissions') }),
  z.object({ view: z.literal('agency') }),
]);
export type ViewRequest = z.infer<typeof viewRequest>;

export const photoUrl = (ref: string, photoId: string): string => `/photo/${encodeURIComponent(ref)}/${photoId}`;
/** A listing's photo has an address of its own on this server; every other file gets a link that ends. */
export const photoSigner: SignFile = async ({ storagePath }) => { const [ref, photoId] = storagePath.split('/').slice(-2); return photoUrl(ref!, photoId!); };

const PREFILL: ReadonlySet<FormField['kind']> = new Set<FormField['kind']>(['text', 'textarea', 'number']);
const viewerOf = ({ actor }: Seat) => ({ seat: actor.seat, actorUid: actor.actorUid, permissions: actor.permissions, tools: [] as string[] });

export async function officeView({ db, logins, secret }: Pick<Crm, 'db' | 'logins' | 'secret'>, seat: Seat, v: ViewRequest, siteUrl: string, nowMs = Date.now()): Promise<unknown> {
  const { actor } = seat;
  const viewer = viewerOf(seat);
  const ownerName = async () => (await readOwner(db))?.name ?? '';
  /** The owner has no name of their own in the team's settings. */
  const named = async <T extends { uid: string; label: string }>(staff: T[]): Promise<T[]> => { const n = await ownerName(); return staff.map((s) => (s.uid === actor.cspUid && !s.label ? { ...s, label: n } : s)); };
  /** Somebody suspended has nothing new given to them. */
  const present = async <T extends { uid: string }>(staff: T[]): Promise<T[]> => { const away = new Set((await firmSettings(db)).staff.filter((s) => !s.role).map((s) => s.uid)); return staff.filter((s) => !away.has(s.uid)); };
  switch (v.view) {
    case 'me': return { role: seat.role, name: seat.name, email: seat.email, loginUid: actor.loginUid, viewer };
    case 'workbench': { const w = await workbenchCore(db, actor, { filter: v.filter }, { serviceOf: records.serviceOf }); return { ...w, staff: await named(w.staff), viewer }; }
    case 'record': {
      const { page } = await recordPageCore(db, actor, v, { serviceOf: records.serviceOf, also: async () => undefined });
      const [agency, items] = await Promise.all([readAgency(db), Promise.all(((page.record as DealRecord).items ?? []).map((r) => readItem(db, actor.cspUid, r)))]);
      return {
        ...page, staff: await named(page.staff), viewer, brokerShareBps: agency.brokerShareBps,
        /** What each listing asks: the price a commission is first counted from. */
        asking: items.flatMap((i) => (i ? [{ ref: i.ref, title: i.title, priceCents: i.priceCents, currency: i.currency }] : [])),
      };
    }
    case 'customer': {
      const p = await customerPageCore(db, actor, v, { serviceOf: records.serviceOf, loadTemplate, also: async () => undefined });
      const types = p.template?.serviceTypes ?? [];
      return {
        configured: p.configured, customer: { ...p.customer, id: p.customer.id, name: p.name }, records: p.records, documents: p.documents, offers: p.offers,
        serviceTypes: types.map(({ id: type, names }) => ({ id: type, names })), viewer,
      };
    }
    case 'customers': return { customers: await customersCore(db, actor), viewer };
    case 'enquiries': {
      const [e, agency] = await Promise.all([enquiriesViewCore(db, actor, { of: followUpOf, nowMs }), readAgency(db)]);
      return { ...e, ...(e.followUp ? { followUp: { ...e.followUp, team: await present(await named(e.followUp.team)), currency: agency.currency } } : {}), viewer };
    }
    case 'newApplication': {
      assertCrmPermission(actor, 'crm.edit');
      const settings = await firmSettings(db);
      const template = await templateOf(db, settings);
      const people = await db.collection<CoreCustomer>(corePaths.customers(actor.cspUid)).limit(500).get();
      return {
        customers: people.docs.map((d) => d.data()!).filter((c) => c.status !== 'inactive')
          .map((c) => ({ id: c.id, name: customerNameOf(c, c.id), ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}) })).sort((a, b) => a.name.localeCompare(b.name)),
        offers: settings.services.filter((s) => s.active), serviceTypes: template.serviceTypes.map(({ id: type, names }) => ({ id: type, names })),
        prefillFields: Object.fromEntries(template.serviceTypes.map((t) => [t.id, t.wizard.filter((s) => s.kind === 'form').flatMap((s) => s.fields).filter((f) => PREFILL.has(f.kind)).map(({ id: f, kind, names }) => ({ id: f, kind, names }))])),
        staff: await present(await named(staffLabelsOf(actor.cspUid, settings))),
        ...(v.enquiryId ? { enquiry: await readEnquiryFor(db, actor, v.enquiryId, followUpOf) } : {}), viewer,
      };
    }
    case 'catalogue': { const c = await catalogue.catalogueViewCore(db, actor, { nowMs, signFile: photoSigner }); return { ...c, staff: await named(c.staff), viewer }; }
    case 'catalogueItem': { const c = await catalogue.catalogueItemViewCore(db, actor, v, { nowMs, signFile: photoSigner }); return { ...c, staff: await named(c.staff), viewer }; }
    case 'appointments': { const a = await appointments.appointmentsViewCore(db, actor, v, nowMs); return { ...a, staff: await named(a.staff), viewer }; }
    case 'team': return { ...(await teamPage(db, logins, actor, siteUrl, nowMs)), ownerName: await ownerName(), viewer };
    case 'documentLink': return documentLinkCore(db, actor, v, async (d, until) => fileLink({ path: d.storagePath, name: d.fileName, type: d.contentType, until: until.getTime() }, secret));
    case 'commissions': return { rows: await commissionRegister(db, actor, await ownerName()), timeZone: (await readAgency(db)).timeZone, viewer } satisfies { rows: CommissionRow[]; timeZone: string; viewer: unknown };
    case 'agency': {
      assertCrmPermission(actor, 'crm.settings');
      return { agency: await readAgency(db), viewer };
    }
  }
}
export { hasCrmPermission };
