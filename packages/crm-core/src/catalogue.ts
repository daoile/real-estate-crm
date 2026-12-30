/**
 * What a firm offers on its website, item by item, and the times agreed to see it. One record, read twice: staff see all of
 * it, the website what is published, without the firm's own fields. A trade declares its fields in its template; nothing
 * here knows a trade.
 */
import type { LocalizedText } from './fees';
import type { AppointmentStatus, CatalogueFieldKind, CatalogueItemStatus } from './vocab';

export interface CatalogueField {
  id: string;
  kind: CatalogueFieldKind;
  names: LocalizedText;
  help?: LocalizedText;
  options?: Array<{ id: string; names: LocalizedText }>;
  /** Written per website language (a text by locale), not once. */
  translated?: true;
  /** Kept for the firm's own staff (the owner's name, the lowest price they take): never on the website, never told to an assistant. */
  internal?: true;
}
/** One list of a trade: homes, for a property agency. Every item has a reference, a title, a description, a price and photos; `fields` are the trade's own. */
export interface TemplateCatalogue {
  id: string;
  names: LocalizedText;
  fields: CatalogueField[];
  /** What an item needs before the website shows it. */
  publish: {
    requires: string[];
    /** Date fields that must not have passed: the day after, the website stops showing the item. */
    notExpired: string[];
    minPhotos: number;
  };
}

/** A text by website language: English always, the others as written. Any language, so a new one needs no change here. */
export type CatalogueText = { en: string } & { [locale: string]: string };
export function catalogueTextIn(t: CatalogueText | undefined, locale: string): string {
  return t?.[locale] || t?.en || '';
}
export type CatalogueValue = string | number | boolean | string[] | CatalogueText;

export const CATALOGUE_PHOTOS_MAX = 20;
/** The screen makes a photo smaller before it goes up (no longer side above 2,000 px), so a file above this is not one of ours. */
export const CATALOGUE_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const CATALOGUE_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type CataloguePhotoType = (typeof CATALOGUE_PHOTO_TYPES)[number];

export interface CataloguePhoto { id: string; storagePath: string; bucket: string; contentType: CataloguePhotoType }
export interface CataloguePriceChange { amountCents: number; currency: string; atIso: string; byUid: string }

export interface CatalogueItem {
  ref: string;
  catalogueId: string;
  status: CatalogueItemStatus;
  title: CatalogueText;
  description?: CatalogueText;
  priceCents: number;
  currency: string;
  /** The trade's fields, by id. */
  values: Record<string, CatalogueValue>;
  photos: CataloguePhoto[];
  /** Whose item it is on the team. */
  assigneeUid?: string;
  /** Every price it has had, the first included, oldest first. */
  priceHistory: CataloguePriceChange[];
  publishedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
  revision: number;
}

/** Why the website does not, or would not, show an item. */
export type CatalogueBlock = { reason: 'field_missing' | 'field_expired'; fieldId: string } | { reason: 'photos_missing'; needed: number };

const isEmpty = (v: CatalogueValue | undefined): boolean =>
  v === undefined || v === '' || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' && !v.en);

/** What an item still needs before the website may show it. ONE rule: publishing asks it, and so does every public read. `today` = the firm's own day. */
export function catalogueBlocks(def: TemplateCatalogue, item: Pick<CatalogueItem, 'values' | 'photos'>, today: string): CatalogueBlock[] {
  const missing = [...new Set([...def.publish.requires, ...def.publish.notExpired])].filter((f) => isEmpty(item.values[f]));
  return [
    ...missing.map((fieldId): CatalogueBlock => ({ reason: 'field_missing', fieldId })),
    ...def.publish.notExpired.filter((f) => !missing.includes(f) && String(item.values[f]) < today).map((fieldId): CatalogueBlock => ({ reason: 'field_expired', fieldId })),
    ...(item.photos.length < def.publish.minPhotos ? [{ reason: 'photos_missing', needed: def.publish.minPhotos } as const] : []),
  ];
}

/** An item as the website reads it. */
export interface PublicCatalogueItem {
  ref: string;
  catalogueId: string;
  title: CatalogueText;
  description?: CatalogueText;
  priceCents: number;
  currency: string;
  values: Record<string, CatalogueValue>;
  photos: Array<{ id: string; url: string }>;
  publishedAtIso: string;
  updatedAtIso: string;
}

export interface CrmAppointment {
  id: string;
  status: AppointmentStatus;
  startIso: string;
  endIso: string;
  /** The place's time zone: the hour is said in it, whoever looks. */
  timeZone: string;
  staffUid: string;
  /** Who comes: a customer of the book, or the name on an enquiry. */
  customerId?: string;
  personName: string;
  recordId?: string;
  enquiryId?: string;
  /** What they come to see. */
  itemRef?: string;
  note?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

/** An item for staff: its photos can be opened, and what keeps it off the website is said. */
export interface CrmCatalogueRow extends Omit<CatalogueItem, 'photos'> {
  photos: Array<{ id: string; url: string }>;
  blocks: CatalogueBlock[];
  /** On the website now: published and nothing blocks it. */
  live: boolean;
  /** Enquiries that name it, and records that are about it. */
  asked: number;
}
/** `cataloguePhotoStart`'s answer; on the website it carries the address to put the file to. */
export interface CataloguePhotoReservation { photoId: string; uploadPath: string; bucket: string; expiresAtIso: string; uploadUrl?: string; uploadHeaders?: Record<string, string> }
