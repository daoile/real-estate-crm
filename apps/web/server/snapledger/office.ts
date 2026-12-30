// SPDX-License-Identifier: AGPL-3.0-or-later
/** The office's views and commands while its data is in SnapLedger: passed on under the person's own name, and SnapLedger decides what they may. */
import { createHash } from 'node:crypto';
import type { CatalogueItem, CrmCatalogueRow, TemplateCatalogue } from '@snapledger/crm-core';
import { crmError } from '@snapledger/crm-core/server';
import type { CommissionRow } from '@daoile/property';
import { readAgency } from '../agency';
import type { CommandRequest } from '../commands';
import type { Crm } from '../runtime';
import type { ViewRequest } from '../views';
import { readLink, setLink, type Choices } from './link';
import type { Caller } from './session';
import { forgetListings } from './site';
import { dealThere, invoiceCommission, markCommissionThere, registerThere, setCommissionThere, type FarDeal } from './terms';
import { asChosen, choicesOf, inWords, OUR_CATALOGUES } from './values';

/** What is not there is left out: SnapLedger refuses a field it does not know. */
const said = (o: object): Record<string, unknown> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const choices = async (crm: Pick<Crm, 'db'>): Promise<Choices> => (await readLink(crm.db))?.choices ?? {};
async function learn(crm: Pick<Crm, 'db'>, there: readonly TemplateCatalogue[]): Promise<Choices> {
  const now = choicesOf(there);
  if (JSON.stringify(now) !== JSON.stringify(await choices(crm))) await setLink(crm.db, { choices: now });
  return now;
}
const row = <T extends Pick<CatalogueItem, 'values'>>(x: T, c: Choices): T => ({ ...x, values: inWords(x.values, c) });

export async function viewThere(crm: Crm, caller: Caller, v: ViewRequest): Promise<unknown> {
  switch (v.view) {
    case 'me': {
      const p = await caller.place();
      return { role: p.role, name: p.name, email: caller.email, loginUid: caller.uid, snapledger: true, viewer: { seat: p.relation, actorUid: caller.uid, permissions: p.permissions, tools: [] } };
    }
    case 'record': {
      const d = await dealThere(crm, await caller.view<FarDeal>(said(v)));
      const refs = d.record.items ?? [];
      // What the listing asks is where a commission starts; once a price is agreed nobody needs it.
      const items = refs.length && !d.record.feeLines.some((l) => l.basis) ? (await caller.view<{ items: CrmCatalogueRow[] }>({ view: 'catalogue' })).items.filter((i) => refs.includes(i.ref)) : [];
      return { ...d, asking: items.map((i) => ({ ref: i.ref, title: i.title, priceCents: i.priceCents, currency: i.currency })) };
    }
    case 'catalogue': {
      const c = await caller.view<{ catalogues: TemplateCatalogue[]; items: CrmCatalogueRow[] }>(said(v));
      const by = await learn(crm, c.catalogues);
      return { ...c, catalogues: OUR_CATALOGUES, items: c.items.filter((i) => i.catalogueId === OUR_CATALOGUES[0]!.id).map((i) => row(i, by)) };
    }
    case 'catalogueItem': {
      const c = await caller.view<{ catalogue: TemplateCatalogue; item: CrmCatalogueRow }>(said(v));
      return { ...c, catalogue: OUR_CATALOGUES[0], item: row(c.item, await learn(crm, [c.catalogue])) };
    }
    case 'commissions': {
      const [r, agency] = await Promise.all([registerThere(crm, caller), readAgency(crm.db)]);
      return { ...r, rows: inOrder(r.rows), timeZone: agency.timeZone };
    }
    case 'agency': {
      await ownerThere(caller);
      return { agency: await readAgency(crm.db), viewer: { seat: 'owner', actorUid: caller.uid, permissions: (await caller.place()).permissions, tools: [] } };
    }
    default: return caller.view(said(v));
  }
}
/** The ones still to come in first, the earliest due on top. */
export const inOrder = (rows: CommissionRow[]): CommissionRow[] => rows.sort((a, b) => Number(!!a.receivedYmd) - Number(!!b.receivedYmd) || (a.dueYmd ?? '9').localeCompare(b.dueYmd ?? '9') || (b.receivedYmd ?? '').localeCompare(a.receivedYmd ?? '') || a.recordId.localeCompare(b.recordId));

/** The agency's name and look stay on this server; they are the owner's to change there as here. */
export async function ownerThere(caller: Caller): Promise<void> { if ((await caller.place()).relation !== 'owner') throw crmError('forbidden', 'no_access:crm.settings'); }

/** `own`: a command about this server's own things, run here once the person is known to be the owner. */
export async function commandThere(crm: Crm, caller: Caller, c: CommandRequest, own: () => Promise<unknown>): Promise<unknown> {
  switch (c.command) {
    case 'saveAgency': case 'removeLogo': await ownerThere(caller); return own();
    case 'setCommission': return setCommissionThere(crm, caller, c);
    case 'markCommission': return markCommissionThere(crm, caller, c);
    case 'invoiceCommission': return invoiceCommission(crm, caller, c);
    case 'teamSuspend': case 'teamLetBackIn': case 'teamPasswordLink': case 'teamInvite': case 'teamInviteResend': case 'teamInviteCancel': case 'teamApprove': case 'teamDecline': case 'teamSetRole': case 'teamRemove': case 'removeSamples':
      throw crmError('failed_precondition', 'in_snapledger', 'This is done in SnapLedger now');
    // There an empty day and a number below zero take the old one away.
    case 'enquiryFollowUp': return caller.command(said({ ...c, ...(c.nextContactYmd === null ? { nextContactYmd: '' } : {}), ...(c.quoteCents === null ? { quoteCents: -1 } : {}) }));
    case 'openRecord': return caller.command(said({ ...c, ...(c.newCustomer ? { newCustomer: Object.fromEntries(Object.entries(c.newCustomer).filter(([, v]) => v)) } : {}) }));
    case 'catalogueSave': { const by = await choices(crm); const out = await caller.command<CatalogueItem>(said({ ...c, values: asChosen(c.values, by) })); forgetListings(crm); return row(out, by); }
    case 'catalogueSetStatus': case 'cataloguePhotos': { const out = await caller.command<CatalogueItem>(said(c)); forgetListings(crm); return row(out, await choices(crm)); }
    default: return caller.command(said(c));
  }
}

export async function uploadThere(crm: Crm, caller: Caller, input: { customerId: string; recordId?: string; docType: string; fileName: string }, bytes: Uint8Array, contentType: string): Promise<unknown> {
  const at = await caller.command<{ fileId: string; uploadUrl?: string; uploadHeaders?: Record<string, string> }>(said({ command: 'startUpload', ...input, contentType, sizeBytes: bytes.length }));
  if (!at.uploadUrl) throw crmError('failed_precondition', 'file_not_taken');
  await crm.snapledger!.put(at.uploadUrl, at.uploadHeaders ?? { 'content-type': contentType }, bytes);
  return caller.command({ command: 'registerDocument', fileId: at.fileId, sha256: createHash('sha256').update(bytes).digest('hex') });
}
