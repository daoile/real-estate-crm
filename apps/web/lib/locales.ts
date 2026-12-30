// SPDX-License-Identifier: AGPL-3.0-or-later
export const LOCALES = ['en', 'ar', 'ru', 'zh'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = 'crm_lang';
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ar: 'العربية', ru: 'Русский', zh: '中文' };
export const isLocale = (x: string): x is Locale => (LOCALES as readonly string[]).includes(x);
export const dirOf = (l: Locale) => (l === 'ar' ? 'rtl' : 'ltr');
