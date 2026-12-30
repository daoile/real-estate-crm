// SPDX-License-Identifier: AGPL-3.0-or-later
/** An address without a language gets the reader's own; what follows a # travels along by itself. */
import { NextResponse, type NextRequest } from 'next/server';
import { isLocale, LOCALE_COOKIE, LOCALES } from './lib/locales';

export function proxy(r: NextRequest): NextResponse {
  const { pathname } = r.nextUrl;
  if (isLocale(pathname.split('/')[1] ?? '')) return NextResponse.next();
  const chosen = r.cookies.get(LOCALE_COOKIE)?.value ?? '';
  const asked = (r.headers.get('accept-language') ?? '').split(',').map((x) => x.trim().slice(0, 2).toLowerCase());
  const to = r.nextUrl.clone();
  to.pathname = `/${isLocale(chosen) ? chosen : asked.find(isLocale) ?? LOCALES[0]}${pathname === '/' ? '' : pathname}`;
  return NextResponse.redirect(to);
}
export const config = { matcher: ['/((?!api/|_next/|photo/|photos/|files/|brand/|icon\\.svg|robots\\.txt|sitemap\\.xml).*)'] };
