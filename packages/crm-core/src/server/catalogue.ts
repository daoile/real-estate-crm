/**
 * What a firm offers on its website. One item, two readers: staff get all of it, the website only what `publicItem`
 * leaves — published, nothing blocking it on the firm's own day, the firm's own fields taken out here, before anything
 * outside sees them. So a new price is on the website with the save, and a date that ran out takes the item off by itself.
 */
import {
  CATALOGUE_PHOTO_MAX_BYTES, CATALOGUE_PHOTOS_MAX, catalogueBlocks, catalogueTextIn,
  type CatalogueField, type CatalogueItem, type CataloguePhoto, type CataloguePhotoReservation, type CataloguePhotoType,
  type CatalogueText, type CatalogueValue, type CrmAppointment, type CrmCatalogueRow, type PublicCatalogueItem, type TemplateCatalogue,
} from '../catalogue';
import { staffLabelsOf, type CrmEnquiry, type CrmRecord, type CrmStaffLabel } from '../records';
import type { CoreTemplate } from '../template';
import { CATALOGUE_REF_RE, type CatalogueItemStatus } from '../vocab';
import type { CatalogueItemPage } from '../pages';
import { assertCrmPermission, type StaffActor } from './actor';
import type { CrmDatabase } from './db';
import { mutateRecord, nowOf, randomId, securityNowOf, stripUndefined, type CoreContext } from './engine';
import { crmError } from './errors';
import { cataloguePhotoPath, corePaths } from './paths';
import { dayIn, type FirmPlace, type FirmSite, type PlaceOf } from './place';
import { serviceTypeOf } from './records';
import { readSettings } from './settings';
import type { CrmStorage, SignFile } from './storage';

const PHOTO_LINK_MS = 60 * 60 * 1000;

/** The whole item as it should stand; no `revision`: a new one, and no `ref`: the next number. */
export interface CatalogueSaveInput {
  catalogueId: string;
  ref?: string;
  revision?: number;
  title: CatalogueText;
  description?: CatalogueText;
  priceCents: number;
  values: Record<string, CatalogueValue>;
  assigneeUid?: string;
}
function catalogueOf(template: CoreTemplate, id: string): TemplateCatalogue {
  const def = template.catalogues?.find((c) => c.id === id);
  if (!def) throw crmError('invalid_argument', 'catalogue_unknown', 'This solution keeps no such list');
  return def;
}
export async function readItem(db: CrmDatabase, csp: string, ref: string): Promise<CatalogueItem | null> {
  const s = await db.doc(corePaths.catalogueItem(csp, ref)).get();
  return s.exists ? (s.data() as CatalogueItem) : null;
}
const allItems = async (db: CrmDatabase, csp: string): Promise<CatalogueItem[]> =>
  (await db.collection(corePaths.catalogueItems(csp)).get()).docs.map((d) => d.data() as CatalogueItem);

// ── The values ───────────────────────────────────────────────────────────────────────────────────────────────────────

function valueFits(f: CatalogueField, v: CatalogueValue): boolean {
  switch (f.kind) {
    case 'text': case 'textarea': return f.translated ? typeof v === 'object' && !Array.isArray(v) : typeof v === 'string';
    case 'number': return typeof v === 'number';
    case 'money': return typeof v === 'number' && Number.isInteger(v) && v >= 0;
    case 'yesno': return typeof v === 'boolean';
    case 'date': return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
    case 'select': return typeof v === 'string' && !!f.options?.some((o) => o.id === v);
    case 'multiselect': return Array.isArray(v) && v.every((x) => f.options?.some((o) => o.id === x));
  }
}

/** The fields as the template declares them; an empty one is simply not kept. */
export function checkedValues(def: TemplateCatalogue, values: Record<string, CatalogueValue>): Record<string, CatalogueValue> {
  const out: Record<string, CatalogueValue> = {};
  for (const [id, v] of Object.entries(values)) {
    const f = def.fields.find((x) => x.id === id);
    if (!f) throw crmError('invalid_argument', 'catalogue_field_unknown', id);
    if (v === '' || (Array.isArray(v) && v.length === 0)) continue;
    if (!valueFits(f, v)) throw crmError('invalid_argument', 'catalogue_field_invalid', f.names.en);
    out[id] = v;
  }
  return out;
}

// ── Staff write ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** One above the highest number in use, in the newest item's own style (MR-110 → MR-111). */
export function nextRef(items: ReadonlyArray<Pick<CatalogueItem, 'ref' | 'createdAtIso'>>): string {
  const numbered = items.map((i) => ({ i, m: /^(.*?)(\d{1,8})$/.exec(i.ref) })).filter((x) => x.m).sort((a, b) => b.i.createdAtIso.localeCompare(a.i.createdAtIso));
  const prefix = numbered[0]?.m![1] ?? 'A-';
  const top = Math.max(100, ...numbered.filter((x) => x.m![1] === prefix).map((x) => Number(x.m![2])));
  return `${prefix}${top + 1}`;
}

async function changeItem(db: CrmDatabase, actor: StaffActor, ref: string, ctx: CoreContext | undefined, change: (i: CatalogueItem, atIso: string) => void): Promise<CatalogueItem> {
  assertCrmPermission(actor, 'crm.edit');
  const atIso = nowOf(ctx).toISOString();
  const docRef = db.doc(corePaths.catalogueItem(actor.cspUid, ref));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) throw crmError('not_found', 'catalogue_item_missing');
    const item = structuredClone(snap.data() as CatalogueItem);
    change(item, atIso);
    item.updatedAtIso = atIso;
    item.revision += 1;
    tx.set(docRef, item as unknown as Record<string, unknown>);
    return item;
  });
}

// ── Photos ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const PHOTO_ID_RE = /^pho_[A-Za-z0-9_-]{12}$/;

/** What a file is by its first bytes, whatever it was called. */
function photoTypeOf(b: Buffer): CataloguePhotoType | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : null;
}

export async function cataloguePhotoStartCore(db: CrmDatabase, storage: CrmStorage, actor: StaffActor, input: { ref: string }, ctx?: CoreContext): Promise<CataloguePhotoReservation> {
  assertCrmPermission(actor, 'crm.edit');
  const item = await readItem(db, actor.cspUid, input.ref);
  if (!item) throw crmError('not_found', 'catalogue_item_missing');
  if (item.photos.length >= CATALOGUE_PHOTOS_MAX) throw crmError('failed_precondition', 'photos_full', `Up to ${CATALOGUE_PHOTOS_MAX} photos`);
  const photoId = randomId('pho');
  return { photoId, uploadPath: cataloguePhotoPath(actor.cspUid, item.ref, photoId), bucket: storage.buckets.default, expiresAtIso: new Date(securityNowOf(ctx).getTime() + PHOTO_LINK_MS).toISOString() };
}

export async function cataloguePhotoAddCore(db: CrmDatabase, storage: CrmStorage, actor: StaffActor, input: { ref: string; photoId: string }, ctx?: CoreContext): Promise<CatalogueItem> {
  assertCrmPermission(actor, 'crm.edit');
  if (!PHOTO_ID_RE.test(input.photoId)) throw crmError('invalid_argument', 'photo_unknown');
  const bucket = storage.buckets.default;
  const path = cataloguePhotoPath(actor.cspUid, input.ref, input.photoId);
  const bytes = await storage.download(path, { bucket }).catch(() => { throw crmError('failed_precondition', 'file_not_uploaded', 'The photo has not arrived yet'); });
  const contentType = photoTypeOf(bytes);
  if (!contentType || bytes.length > CATALOGUE_PHOTO_MAX_BYTES) {
    await storage.delete(path, { bucket }).catch(() => undefined);
    throw crmError('invalid_argument', contentType ? 'file_size' : 'file_type', 'A JPEG, PNG or WebP photo');
  }
  return changeItem(db, actor, input.ref, ctx, (item) => {
    if (item.photos.some((p) => p.id === input.photoId)) return;
    if (item.photos.length >= CATALOGUE_PHOTOS_MAX) throw crmError('failed_precondition', 'photos_full', `Up to ${CATALOGUE_PHOTOS_MAX} photos`);
    item.photos.push({ id: input.photoId, storagePath: path, bucket, contentType });
  });
}

export async function cataloguePhotosCore(db: CrmDatabase, storage: CrmStorage, actor: StaffActor, input: { ref: string; photoIds: string[] }, ctx?: CoreContext): Promise<CatalogueItem> {
  let gone: CataloguePhoto[] = [];
  const item = await changeItem(db, actor, input.ref, ctx, (i) => {
    const kept = [...new Set(input.photoIds)].map((id) => i.photos.find((p) => p.id === id)).filter((p): p is CataloguePhoto => !!p);
    if (kept.length !== input.photoIds.length) throw crmError('invalid_argument', 'photo_unknown');
    gone = i.photos.filter((p) => !kept.includes(p));
    i.photos = kept;
  });
  await Promise.all(gone.map((p) => storage.delete(p.storagePath, { bucket: p.bucket }).catch((e: Error) => console.warn('[crm.catalogue] a photo taken away is still stored', e.message))));
  return item;
}

// ── Staff read ───────────────────────────────────────────────────────────────────────────────────────────────────────

const photosSigned = (ref: string, photos: readonly CataloguePhoto[], sign: SignFile, now: Date) => Promise.all(photos.map(async (p) => ({
  id: p.id, url: await sign({ bucket: p.bucket, storagePath: p.storagePath, fileName: `${ref}.${p.contentType.slice(6)}` }, new Date(now.getTime() + PHOTO_LINK_MS)),
})));

export interface CatalogueReadDeps { nowMs: number; signFile: SignFile }

async function rowOf(def: TemplateCatalogue | undefined, item: CatalogueItem, today: string, asked: number, d: CatalogueReadDeps, cover: boolean): Promise<CrmCatalogueRow> {
  const blocks = def ? catalogueBlocks(def, item, today) : [];
  return { ...item, photos: await photosSigned(item.ref, cover ? item.photos.slice(0, 1) : item.photos, d.signFile, new Date(d.nowMs)), blocks, live: !!def && item.status === 'published' && blocks.length === 0, asked };
}

/** How many people want it: an enquiry that became a record counts once. */
const askedAbout = (ref: string, enquiries: readonly CrmEnquiry[], records: readonly CrmRecord[]): number =>
  enquiries.filter((e) => e.state !== 'converted' && e.items?.includes(ref)).length + records.filter((r) => r.status !== 'cancelled' && r.items?.includes(ref)).length;

// ── What the website may show ────────────────────────────────────────────────────────────────────────────────────────

/** An item as the website may show it on this day, or null. The firm's own fields are not in it. */
function publicItem(template: CoreTemplate, item: CatalogueItem, today: string): Omit<PublicCatalogueItem, 'photos'> | null {
  const def = template.catalogues?.find((c) => c.id === item.catalogueId);
  if (!def || item.status !== 'published' || catalogueBlocks(def, item, today).length) return null;
  const open = new Set(def.fields.filter((f) => !f.internal).map((f) => f.id));
  return {
    ref: item.ref, catalogueId: item.catalogueId, title: item.title, ...(item.description ? { description: item.description } : {}), priceCents: item.priceCents, currency: item.currency,
    values: Object.fromEntries(Object.entries(item.values).filter(([id]) => open.has(id))), publishedAtIso: item.publishedAtIso ?? item.updatedAtIso, updatedAtIso: item.updatedAtIso,
  };
}

// ── What an enquiry or a record is about ─────────────────────────────────────────────────────────────────────────────

/** References staff put on a record: each must be an item of the firm (published or not). */
export async function knownItems(db: CrmDatabase, csp: string, refs: readonly string[]): Promise<string[]> {
  const wanted = [...new Set(refs)];
  const found = await Promise.all(wanted.map(async (r) => CATALOGUE_REF_RE.test(r) && !!(await readItem(db, csp, r))));
  const unknown = wanted.filter((_, i) => !found[i]);
  if (unknown.length) throw crmError('invalid_argument', 'catalogue_item_missing', unknown.join(', '));
  return wanted;
}

export async function linkItemsCore<R extends CrmRecord = CrmRecord>(db: CrmDatabase, actor: StaffActor, input: { recordId: string; items: string[] }, ctx?: CoreContext): Promise<R> {
  assertCrmPermission(actor, 'crm.edit');
  const items = await knownItems(db, actor.cspUid, input.items);
  return mutateRecord<R>(db, actor, input.recordId, { at: nowOf(ctx) }, (rec) => {
    if (JSON.stringify(rec.items ?? []) === JSON.stringify(items)) return { events: [] };
    rec.items = items;
    return { events: [{ kind: 'answers_updated', detail: { fields: ['items'] } }] };
  });
}

/** How an item is named in a line of text: "MR-101 · Two bedrooms with a canal view". */
export const itemLine = (i: { ref: string; title: CatalogueText }): string => `${i.ref} · ${catalogueTextIn(i.title, 'en')}`.slice(0, 80);

// ── With the firm's template and place ───────────────────────────────────────────────────────────────────────────────

/** The commands that need to know the firm's lists, its currency and its day. */
export function catalogueCommands<D extends CrmDatabase>(placeOf: PlaceOf<D>) {
  const firmPlace = async (db: D, csp: string): Promise<FirmPlace> => placeOf(db, await readSettings(db, csp));

  async function catalogueSaveCore(db: D, actor: StaffActor, input: CatalogueSaveInput, ctx?: CoreContext): Promise<CatalogueItem> {
    assertCrmPermission(actor, 'crm.edit');
    const csp = actor.cspUid;
    const settings = await readSettings(db, csp);
    const place = await placeOf(db, settings);
    const def = catalogueOf(place.template, input.catalogueId);
    const values = checkedValues(def, input.values);
    if (input.assigneeUid && input.assigneeUid !== csp && !settings.staff.some((s) => s.uid === input.assigneeUid)) throw crmError('invalid_argument', 'assignee_unknown', 'Choose the owner or a member of the team');
    const atIso = nowOf(ctx).toISOString();
    const adding = input.revision === undefined;
    if (!adding && !input.ref) throw crmError('invalid_argument', 'catalogue_ref_required');
    const ref = input.ref ?? nextRef(await allItems(db, csp));
    const docRef = db.doc(corePaths.catalogueItem(csp, ref));
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const was = snap.exists ? (snap.data() as CatalogueItem) : null;
      if (adding && was) throw crmError('conflict', 'catalogue_ref_taken', `${ref} is already in use`);
      if (!adding && !was) throw crmError('not_found', 'catalogue_item_missing');
      if (was && was.revision !== input.revision) throw crmError('conflict', 'stale_revision', 'Someone changed this just now — open it again');
      if (was && was.catalogueId !== def.id) throw crmError('invalid_argument', 'catalogue_unknown');
      const currency = was?.currency ?? place.currency;
      const next: CatalogueItem = stripUndefined({
        ...(was ?? { ref, status: 'draft' as const, photos: [], priceHistory: [], createdAtIso: atIso, revision: 0 }),
        catalogueId: def.id, currency, title: input.title, description: input.description, priceCents: input.priceCents, values, assigneeUid: input.assigneeUid || undefined,
        updatedAtIso: atIso,
      });
      next.revision += 1;
      if (!was || was.priceCents !== next.priceCents) next.priceHistory = [...next.priceHistory, { amountCents: next.priceCents, currency, atIso, byUid: actor.actorUid }];
      tx.set(docRef, next as unknown as Record<string, unknown>);
      return next;
    });
  }

  async function catalogueSetStatusCore(db: D, actor: StaffActor, input: { ref: string; status: CatalogueItemStatus }, ctx?: CoreContext): Promise<CatalogueItem> {
    const place = await firmPlace(db, actor.cspUid);
    const today = dayIn(place, nowOf(ctx));
    return changeItem(db, actor, input.ref, ctx, (item, atIso) => {
      if (input.status === 'published') {
        const def = catalogueOf(place.template, item.catalogueId);
        const blocks = catalogueBlocks(def, item, today);
        if (blocks.length) {
          const said = blocks.map((b) => (b.reason === 'photos_missing' ? `${b.needed} photo` : `${def.fields.find((f) => f.id === b.fieldId)?.names.en ?? b.fieldId}${b.reason === 'field_expired' ? ' (expired)' : ''}`));
          throw crmError('failed_precondition', 'catalogue_not_ready', `Needed before it goes on the website: ${said.join(', ')}`);
        }
        item.publishedAtIso = item.publishedAtIso ?? atIso;
      }
      item.status = input.status;
    });
  }

  /** The list: each item with its cover photo only (the item's own page brings the rest). */
  async function catalogueViewCore(db: D, actor: StaffActor, d: CatalogueReadDeps): Promise<{ catalogues: TemplateCatalogue[]; items: CrmCatalogueRow[]; staff: CrmStaffLabel[] }> {
    assertCrmPermission(actor, 'crm.view');
    const csp = actor.cspUid;
    const settings = await readSettings(db, csp);
    const place = await placeOf(db, settings);
    const { template } = place;
    const [items, enquiries, records] = await Promise.all([
      allItems(db, csp),
      db.collection(corePaths.enquiries(csp)).get().then((s) => s.docs.map((x) => x.data() as CrmEnquiry)),
      db.collection(corePaths.records(csp)).get().then((s) => s.docs.map((x) => x.data() as CrmRecord)),
    ]);
    const today = dayIn(place, new Date(d.nowMs));
    items.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso) || a.ref.localeCompare(b.ref));
    return {
      catalogues: template.catalogues ?? [],
      items: await Promise.all(items.map((i) => rowOf(template.catalogues?.find((c) => c.id === i.catalogueId), i, today, askedAbout(i.ref, enquiries, records), d, true))),
      staff: staffLabelsOf(csp, settings),
    };
  }

  async function catalogueItemViewCore(db: D, actor: StaffActor, input: { ref: string }, d: CatalogueReadDeps): Promise<CatalogueItemPage> {
    assertCrmPermission(actor, 'crm.view');
    const csp = actor.cspUid;
    const item = await readItem(db, csp, input.ref);
    if (!item) throw crmError('not_found', 'catalogue_item_missing');
    const settings = await readSettings(db, csp);
    const place = await placeOf(db, settings);
    const { template } = place;
    const def = catalogueOf(template, item.catalogueId);
    const naming = async <T>(path: string) => (await db.collection(path).where('items', 'array-contains', item.ref).get()).docs.map((x) => x.data() as T);
    const [enquiries, records, appointments] = await Promise.all([
      naming<CrmEnquiry>(corePaths.enquiries(csp)), naming<CrmRecord>(corePaths.records(csp)),
      db.collection(corePaths.appointments(csp)).where('itemRef', '==', item.ref).get().then((s) => s.docs.map((x) => x.data() as CrmAppointment)),
    ]);
    const customers = new Map(await Promise.all([...new Set(records.map((r) => r.customerId))].map(async (id) => {
      const c = (await db.doc(corePaths.customer(csp, id)).get()).data() as { displayName?: string; legalName?: string } | undefined;
      return [id, c?.displayName || c?.legalName || id] as const;
    })));
    const newest = <T extends { createdAtIso: string }>(xs: T[]) => xs.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    return {
      catalogue: def,
      item: await rowOf(def, item, dayIn(place, new Date(d.nowMs)), askedAbout(item.ref, enquiries, records), d, false),
      enquiries: newest(enquiries),
      records: newest(records).map((r) => {
        const svc = template.serviceTypes.some((s) => s.id === r.serviceType) ? serviceTypeOf(template, r.serviceType) : null;
        return {
          recordId: r.id, customerId: r.customerId, customerName: customers.get(r.customerId) ?? r.customerId, serviceNames: svc?.names ?? null,
          stepNames: svc?.steps.find((s) => s.id === r.currentStepId)?.names ?? null, status: r.status, ...(r.assigneeUid ? { assigneeUid: r.assigneeUid } : {}),
        };
      }),
      appointments: appointments.sort((a, b) => a.startIso.localeCompare(b.startIso)),
      staff: staffLabelsOf(csp, settings),
    };
  }

  async function publicCatalogueCore(db: D, site: FirmSite, input: { catalogue?: string }, d: CatalogueReadDeps): Promise<{ items: PublicCatalogueItem[] }> {
    const place = await firmPlace(db, site.profileUid);
    const { template } = place;
    if (!template.catalogues) return { items: [] };
    const today = dayIn(place, new Date(d.nowMs));
    const published = (await db.collection(corePaths.catalogueItems(site.profileUid)).where('status', '==', 'published').get()).docs.map((x) => x.data() as CatalogueItem)
      .filter((i) => !input.catalogue || i.catalogueId === input.catalogue)
      .sort((a, b) => (b.publishedAtIso ?? '').localeCompare(a.publishedAtIso ?? '') || a.ref.localeCompare(b.ref));
    const items = await Promise.all(published.map(async (i) => {
      const open = publicItem(template, i, today);
      return open && { ...open, photos: await photosSigned(i.ref, i.photos, d.signFile, new Date(d.nowMs)) };
    }));
    return { items: items.filter((i): i is PublicCatalogueItem => !!i) };
  }

  async function publicCatalogueItemCore(db: D, site: FirmSite, input: { ref: string }, d: CatalogueReadDeps): Promise<PublicCatalogueItem> {
    const [place, item] = await Promise.all([firmPlace(db, site.profileUid), readItem(db, site.profileUid, input.ref)]);
    const open = item && publicItem(place.template, item, dayIn(place, new Date(d.nowMs)));
    if (!open) throw crmError('not_found', 'catalogue_item_missing');
    return { ...open, photos: await photosSigned(item.ref, item.photos, d.signFile, new Date(d.nowMs)) };
  }

  /** The items a visitor may ask about: those the website shows them. */
  async function askableItems(db: D, csp: string, refs: readonly string[], nowMs: number): Promise<Array<{ ref: string; title: CatalogueText }>> {
    if (!refs.length) return [];
    const place = await firmPlace(db, csp);
    const today = dayIn(place, new Date(nowMs));
    const items = await Promise.all([...new Set(refs)].map((r) => readItem(db, csp, r)));
    return items.filter((i): i is CatalogueItem => !!i && !!publicItem(place.template, i, today)).map((i) => ({ ref: i.ref, title: i.title }));
  }

  return { catalogueSaveCore, catalogueSetStatusCore, catalogueViewCore, catalogueItemViewCore, publicCatalogueCore, publicCatalogueItemCore, askableItems };
}
