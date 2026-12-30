// SPDX-License-Identifier: AGPL-3.0-or-later
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { isOwned } from '@/server/people';
import type { Crm } from '@/server/runtime';
import { seatOf } from '@/server/seat';
import { isThere } from '@/server/snapledger/link';
import { sessionOf } from '@/server/snapledger/session';
import type { Locale } from './locales';

/** Somebody with a place in the office now; false for a visitor, or somebody whose place is gone. */
export async function seatNow(crm: Crm): Promise<boolean> {
  const h = await headers();
  const asked = (await isThere(crm)) ? sessionOf(crm, h).then((c) => c?.place()) : seatOf(crm.db, await crm.logins.who(h));
  return !!(await asked.catch(() => null));
}
/** A CRM nobody owns yet has one page for its team: becoming the owner. */
export async function needsOwner(crm: Crm, locale: Locale): Promise<void> { if (!(await isOwned(crm.db))) redirect(`/${locale}/setup`); }
