// SPDX-License-Identifier: AGPL-3.0-or-later
/** The core's commands with this trade put in: a property agency, one firm on this server. */
import { appointmentCommands, catalogueCommands, followUpCommands, recordCommands, teamCommands, uploadCommand, websiteEnquiryCommand, type CrmDatabase, type TradeTypes } from '@snapledger/crm-core/server';
import type { DealRecord } from '@daoile/property';
import { FIRM, followUpOf, loadTemplate, placeOf, type StaffEntry } from './agency';
import type { Logins } from './logins';
import { readOwner } from './seat';

interface PropertyTrade extends TradeTypes { record: DealRecord }

export const records = recordCommands<PropertyTrade>({ loadTemplate, currency: 'AED' });
export const catalogue = catalogueCommands(placeOf);
export const appointments = appointmentCommands(placeOf);
export const followUps = followUpCommands(followUpOf);
export const submitEnquiry = websiteEnquiryCommand(catalogue.askableItems);
/** A deal has no people of its own. */
export const startUpload = uploadCommand(async () => undefined);

/** The team, its logins kept by `logins`: taking somebody off the team ends their sessions and their login with them. */
export const teamWith = (logins: Pick<Logins, 'remove'>) => teamCommands<CrmDatabase, StaffEntry>({
  isOwner: async (db, _firm, loginUid) => loginUid === FIRM || (await readOwner(db))?.loginId === loginUid,
  owner: async (db) => { const o = await readOwner(db); return { displayName: o?.name, email: o?.email }; },
  open: async () => ({}),
  close: async (_db, { entry }) => { await logins.remove(entry.uid); },
});
