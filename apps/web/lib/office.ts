// SPDX-License-Identifier: AGPL-3.0-or-later
/** The office's calls to this CRM's own server. A refusal carries its reason, as the screens read it. */
import type { Agency, CommissionRow, DealInvoice, DealRecord } from '@daoile/property';
import type { CatalogueText, CrmStaffRole } from '@snapledger/crm-core';
import type { OfficeAdapter, OfficeViewer, RecordView, TeamView } from '@snapledger/crm-ui-core';
import type { OwnCommand } from '@/server/commands';

export interface Me { role: CrmStaffRole; name: string; email: string; loginUid: string; viewer: OfficeViewer; /** The office works with SnapLedger's data. */ snapledger?: true }
export type DealView = Omit<RecordView, 'record'> & { record: DealRecord; brokerShareBps: number; invoice?: DealInvoice; asking: Array<{ ref: string; title: CatalogueText; priceCents: number; currency: string }> };
export type AgencyTeam = Omit<TeamView, 'members'> & { ownerName: string; members: Array<TeamView['members'][number] & { suspended?: true }> };
export interface RegisterView { rows: CommissionRow[]; timeZone: string; viewer: OfficeViewer }
export interface AgencyView { agency: Agency; viewer: OfficeViewer }

export interface AgencyAdapter extends OfficeAdapter {
  team(): Promise<AgencyTeam>;
  me(): Promise<Me>;
  commissions(): Promise<RegisterView>;
  agency(): Promise<AgencyView>;
  own<T = unknown>(command: OwnCommand): Promise<T>;
  uploadLogo(file: File): Promise<unknown>;
}
/** Nobody signed in, or no place on the team any more. */
export const SEAT_LOST: ReadonlySet<string> = new Set(['signed_out', 'not_on_team', 'person_suspended']);

export function agencyAdapter(onSeatLost: (reason: string) => void): AgencyAdapter {
  const ask = async <T>(path: string, init: RequestInit): Promise<T> => {
    const res = await fetch(`/api/office/${path}`, { method: 'POST', ...init });
    if (res.ok) return (await res.json()) as T;
    const { code, reason } = ((await res.json().catch(() => null)) as { error?: { code?: string; reason?: string } } | null)?.error ?? {};
    if (reason && SEAT_LOST.has(reason)) onSeatLost(reason);
    throw Object.assign(new Error(reason ?? `HTTP ${res.status}`), { code, details: { reason } });
  };
  const json = <T>(path: string, body: unknown) => ask<T>(path, { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const view = <T>(name: string, more: object = {}) => json<T>('view', { view: name, ...more });
  const file = <T>(path: string, q: Record<string, string | undefined>, contentType: string, body: Blob) =>
    ask<T>(`${path}?${new URLSearchParams(Object.entries(q).filter((x): x is [string, string] => !!x[1])).toString()}`, { headers: { 'content-type': contentType }, body });
  const blob = (bytes: Uint8Array, type: string) => new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
  return {
    me: () => view('me'), workbench: (filter) => view('workbench', { filter }), record: (recordId) => view('record', { recordId }), customer: (customerId) => view('customer', { customerId }),
    customers: () => view('customers'), enquiries: () => view('enquiries'), newApplication: (enquiryId) => view('newApplication', { enquiryId }), catalogue: () => view('catalogue'),
    catalogueItem: (ref) => view('catalogueItem', { ref }), appointments: (about) => view('appointments', about), team: () => view('team'), documentLink: (documentId) => view('documentLink', { documentId }),
    commissions: () => view('commissions'), agency: () => view('agency'),
    uploadCataloguePhoto: (ref, p) => file('photo', { ref }, p.contentType, blob(p.bytes, p.contentType)),
    upload: ({ bytes, contentType, customerId, recordId, docType, fileName }) => file('upload', { customerId, recordId, docType, fileName }, contentType, blob(bytes, contentType)),
    uploadLogo: (f) => file('logo', {}, f.type, f),
    command: (c) => json('command', c), own: (c) => json('command', c),
  };
}
