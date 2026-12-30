// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isLocale, words } from '@/lib/i18n';

export default function NotFound() {
  const first = usePathname().split('/')[1] ?? '';
  const locale = isLocale(first) ? first : 'en';
  const w = words(locale);
  return <div className="wrap page narrow"><h1>{w.notFound.title}</h1><p><Link className="btn" href={`/${locale}/homes`}>{w.notFound.go}</Link></p></div>;
}
