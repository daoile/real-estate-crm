/** The office's reads, by whose they are: every one starts with `crm` and the login, so one sign-in never reads another's. */
type Uid = string | null | undefined;
export const crmKeys = {
  all: (uid: Uid) => ['crm', uid] as const,
  workbench: (uid: Uid, filter: string) => ['crm', uid, 'workbench', filter] as const,
  record: (uid: Uid, recordId: string) => ['crm', uid, 'record', recordId] as const,
  customer: (uid: Uid, customerId: string) => ['crm', uid, 'customer', customerId] as const,
  customers: (uid: Uid) => ['crm', uid, 'customers'] as const,
  catalogue: (uid: Uid) => ['crm', uid, 'catalogue'] as const,
  catalogueItem: (uid: Uid, ref: string) => ['crm', uid, 'catalogueItem', ref] as const,
  appointments: (uid: Uid, about: string) => ['crm', uid, 'appointments', about] as const,
  team: (uid: Uid) => ['crm', uid, 'team'] as const,
  enquiries: (uid: Uid) => ['crm', uid, 'enquiries'] as const,
  newApplication: (uid: Uid, enquiryId: string | null) => ['crm', uid, 'newApplication', enquiryId ?? ''] as const,
} as const;

/** The two lists a device may keep (never a record or a person). */
const DISK_SLOTS: readonly unknown[] = ['workbench', 'customers'];
export const isCrmDiskKey = (key: readonly unknown[]): boolean => key[0] === 'crm' && DISK_SLOTS.includes(key[2]);
