// SPDX-License-Identifier: AGPL-3.0-or-later
/** The office's words, by language: the core's own with this trade's laid over them ("Deal" for a record). */
import { crmTranslatorOf, type TFn } from '@snapledger/crm-ui-core';

type Table = Record<string, unknown>;
export const OFFICE_LANGUAGES = ['en', 'ar', 'ru', 'zh'] as const;
export type OfficeLanguage = (typeof OFFICE_LANGUAGES)[number];
const TABLES: Record<OfficeLanguage, () => Promise<[Table, Table]>> = {
  en: async () => [(await import('@snapledger/crm-ui-core/words/en')).default, (await import('./crm.en.json')).default],
  ar: async () => [(await import('@snapledger/crm-ui-core/words/ar')).default, (await import('./crm.ar.json')).default],
  ru: async () => [(await import('@snapledger/crm-ui-core/words/ru')).default, (await import('./crm.ru.json')).default],
  zh: async () => [(await import('@snapledger/crm-ui-core/words/zh')).default, (await import('./crm.zh.json')).default],
};
const isTable = (v: unknown): v is Table => !!v && typeof v === 'object';
const over = (base: Table, own: Table): Table => {
  const out: Table = { ...base };
  for (const [k, v] of Object.entries(own)) out[k] = isTable(v) && isTable(base[k]) ? over(base[k], v) : v;
  return out;
};
export async function officeWords(language: OfficeLanguage): Promise<TFn> {
  const [core, own] = await TABLES[language]();
  return crmTranslatorOf(language, over(core, own));
}
