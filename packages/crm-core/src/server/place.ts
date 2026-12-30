/** What the host says about a firm: its template, and the place it works in. */
import type { CoreSettings } from '../records';
import type { CoreTemplate } from '../template';
import type { CrmDatabase } from './db';

export interface FirmPlace<T extends CoreTemplate = CoreTemplate> {
  template: T;
  /** What a new price is in. */
  currency: string;
  /** The hours and the days of the firm are said in it. */
  timeZone: string;
}
export type PlaceOf<D extends CrmDatabase = CrmDatabase, T extends CoreTemplate = CoreTemplate> = (db: D, settings: CoreSettings) => Promise<FirmPlace<T>>;

/** A firm's website, as far as the core needs it: whose it is and what it is called. */
export interface FirmSite { profileUid: string; name: string }

/** The day it is there (YYYY-MM-DD). */
export function dayIn(place: Pick<FirmPlace, 'timeZone'>, at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: place.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
