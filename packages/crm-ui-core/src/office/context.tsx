'use client';
/** Who and where an office page is: the adapter, the words, the login, the addresses. */
import { createContext, useContext } from 'react';
import type { OfficeAdapter, TFn } from '..';

export interface OfficeHrefs {
  workbench: string;
  customers: string;
  enquiries: string;
  /** The office's own settings page, when it has one. */
  settings?: string;
  record: (recordId: string) => string;
  customer: (customerId: string) => string;
  newApplication: (from?: { enquiryId?: string; customerId?: string }) => string;
}

export interface OfficeContextValue {
  adapter: OfficeAdapter;
  t: TFn;
  locale: string;
  /** The query namespace of this firm and this login (a sign-in change never reads another's cache). */
  uid: string;
  /** The signed-in person themself, as records name them. */
  loginUid: string;
  owner: boolean;
  role: string | null;
  hrefs: OfficeHrefs;
  /** The words for a refusal's reason (`refusalText`, or the host's with reasons of its own). */
  refusalText: (t: TFn, reason: string | null | undefined) => string;
  /** Who a support session's changes are signed as on a timeline. */
  supportName?: string;
}

const OfficeContext = createContext<OfficeContextValue | null>(null);
export const OfficeContextProvider = OfficeContext.Provider;
export function useOffice(): OfficeContextValue {
  const v = useContext(OfficeContext);
  if (!v) throw new Error('useOffice outside the office');
  return v;
}

/** The owner's uid in a view's staff list (its first entry, labelled ''). */
export function ownerUidOf(staff: ReadonlyArray<{ uid: string; label: string }>): string | null {
  return staff.find((s) => s.label === '')?.uid ?? null;
}

/** The office's addresses, under the site's `/office`. */
export function officeHrefs(href: (path: string) => string, { workPath = '/office', settingsPath }: { workPath?: string; settingsPath?: string } = {}): OfficeHrefs {
  return {
    workbench: href(workPath),
    customers: href('/office/customers'),
    enquiries: href('/office/enquiries'),
    ...(settingsPath ? { settings: href(settingsPath) } : {}),
    record: (id) => href(`/office/records/${encodeURIComponent(id)}`),
    customer: (id) => href(`/office/customers/${encodeURIComponent(id)}`),
    newApplication: (from) => {
      const q = new URLSearchParams();
      if (from?.enquiryId) q.set('enquiry', from.enquiryId);
      if (from?.customerId) q.set('customer', from.customerId);
      const s = q.toString();
      return href(`/office/new${s ? `?${s}` : ''}`);
    },
  };
}
