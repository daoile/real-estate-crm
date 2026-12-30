// SPDX-License-Identifier: AGPL-3.0-or-later
/** The agency's settings, and what the core asks about a firm: its template, its currency, its place, how it follows enquiries up. */
import { cataloguePhotoPath, crmError, readSettings, templateLoader, type CrmDatabase, type FirmPlace, type FollowUp } from '@snapledger/crm-core/server';
import type { CoreSettings, CoreTemplate } from '@snapledger/crm-core';
import { phoneKeyOf, REAL_ESTATE_TEMPLATE, type Agency } from '@daoile/property';

/** One agency a server: everything is kept under this name. The owner is it. */
export const FIRM = 'agency';
export const AGENCY_PATH = 'agency/settings';
export const LOGO_PATH = `crmFiles/${FIRM}/brand/logo`;

export async function readAgency(db: CrmDatabase): Promise<Agency> {
  const s = await db.doc(AGENCY_PATH).get<Agency>();
  if (!s.exists) throw crmError('failed_precondition', 'crm_not_set_up');
  return s.data()!;
}

/** Templates are published by this server only, from its own code: what comes back needs no second check. */
export const loadTemplate = templateLoader<CoreTemplate>((json) => json as CoreTemplate);
export const templateOf = async (db: CrmDatabase, settings: CoreSettings): Promise<CoreTemplate> =>
  (settings.template ? loadTemplate(db, settings.template.id, settings.template.version) : REAL_ESTATE_TEMPLATE);

export const placeOf = async (db: CrmDatabase, settings: CoreSettings): Promise<FirmPlace> => {
  const [template, agency] = await Promise.all([templateOf(db, settings), readAgency(db)]);
  return { template, currency: agency.currency, timeZone: agency.timeZone };
};
export async function followUpOf(db: CrmDatabase, _firm: string, settings: CoreSettings): Promise<FollowUp | null> {
  const [template, agency] = await Promise.all([templateOf(db, settings), readAgency(db)]);
  return template.followUp ? { ...template.followUp, timeZone: agency.timeZone, phoneKey: (raw) => phoneKeyOf(raw, agency.callingCode) } : null;
}
export const firmSettings = (db: CrmDatabase) => readSettings<OfficeSettings>(db, FIRM);

/** A person on the team; suspended: their role is kept aside and they may do nothing until they are let back in. */
export interface StaffEntry { uid: string; label?: string; email?: string; role?: CoreSettings['staff'][number]['role']; permissions: CoreSettings['staff'][number]['permissions']; sinceIso?: string; suspendedRole?: CoreSettings['staff'][number]['role']; suspendedAtIso?: string }
export interface OfficeSettings extends CoreSettings { staff: StaffEntry[] }
export const isSuspended = (s: Pick<StaffEntry, 'role' | 'suspendedRole'>): boolean => !s.role && !!s.suspendedRole;
export { cataloguePhotoPath };
