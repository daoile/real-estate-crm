// SPDX-License-Identifier: AGPL-3.0-or-later
/** A listing's facts, there and here. A field that is plain words here ("Area") may be a list of choices there: said in its words here, sent as its choice. */
import { crmError } from '@snapledger/crm-core/server';
import type { CatalogueItem, CatalogueText, CatalogueValue, TemplateCatalogue } from '@snapledger/crm-core';
import { HOMES_CATALOGUE_ID, REAL_ESTATE_TEMPLATE } from '@daoile/property';
import type { Choices } from './link';

type Values = CatalogueItem['values'];
const OURS = REAL_ESTATE_TEMPLATE.catalogues!.find((c) => c.id === HOMES_CATALOGUE_ID)!;

export function choicesOf(there: readonly TemplateCatalogue[]): Choices {
  const def = there.find((c) => c.id === HOMES_CATALOGUE_ID);
  return Object.fromEntries((def?.fields ?? []).filter((f) => f.kind === 'select' && OURS.fields.some((x) => x.id === f.id && x.translated))
    .map((f) => [f.id, Object.fromEntries((f.options ?? []).map((o) => [o.id, o.names]))]));
}
export const inWords = (values: Values, choices: Choices): Values => Object.fromEntries(Object.entries(values).map(([id, v]): [string, CatalogueValue] => {
  const names = typeof v === 'string' ? choices[id]?.[v] : undefined;
  return [id, names ? ({ ...names } as CatalogueText) : v];
}));
export const asChosen = (values: Values, choices: Choices): Values => Object.fromEntries(Object.entries(values).map(([id, v]): [string, CatalogueValue] => {
  const options = choices[id];
  if (!options || (typeof v === 'string' && options[v])) return [id, v];
  const words = (typeof v === 'string' ? [v] : typeof v === 'object' && !Array.isArray(v) ? Object.values(v) : []).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const hit = Object.entries(options).find(([, names]) => Object.values(names).some((n) => words.includes(String(n).trim().toLowerCase())));
  if (!hit) throw crmError('invalid_argument', 'area_not_listed', words[0] ?? '');
  return [id, hit[0]];
}));
/** The pages draw their form by this CRM's own list of facts. */
export const OUR_CATALOGUES: readonly TemplateCatalogue[] = [OURS];
