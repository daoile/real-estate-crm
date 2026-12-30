/**
 * The office's words. `t` is the host's translate function over the whole table of its language (keys `crm.<path>`); the
 * English here is the default for a word it has not got. The tables under `words/` are generated, never written by hand.
 */
import type {
  ContactWay, CrmEnquirySource, CrmEnquiryState, CrmPermission, CrmStaffRole, CrmWorkbenchFilter, DocumentRequestItemState, DocumentRequestStatus, EnquiryAttention, EnquiryLostReason, EnquiryStage, FeeLineKind,
  LocalizedText, PaymentStatus, RecordMessageAuthor, ServiceRecordFlag, ServiceRecordStatus, TemplateFollowUp, WaitingOn,
} from '@snapledger/crm-core';
import type { CrmItemAction } from './logic';
import { localized } from './logic';
import english from './words/en';

export type TFn = (key: string, opts?: Record<string, string | number>) => string;
type Paths<T, P extends string = ''> = T extends string ? P : { [K in keyof T & string]: Paths<T[K], P extends '' ? K : `${P}.${K}`> }[keyof T & string];
/** Every key of the table, as a dotted path (`workbench.filters.all`). */
export type CoreCopyKey = Paths<typeof english>;

function englishOf(path: string): string {
  let at: unknown = english;
  for (const part of path.split('.')) at = (at as Record<string, unknown> | undefined)?.[part];
  return typeof at === 'string' ? at : path;
}

/** A word in the reader's language (the English of record as the default). */
export function crmT(t: TFn, key: CoreCopyKey, params?: Record<string, string | number>): string {
  return t(`crm.${key}`, { defaultValue: englishOf(key), ...(params ?? {}) });
}
/** The same for a word a trade or a money side added to the table (its action, its event). */
export function crmWord(t: TFn, path: string, params?: Record<string, string | number>): string {
  return t(`crm.${path}`, { defaultValue: englishOf(path), ...(params ?? {}) });
}

/**
 * What a file is, as people call it: the template's name for the paper, else what the uploader typed — a code
 * (`bank_letter`) read as words.
 */
export function crmPaperName(t: TFn, docType: string, papers: ReadonlyArray<{ id: string; names: LocalizedText }>, locale: string): string {
  const names = papers.find((d) => d.id === docType)?.names;
  if (names) return localized(names, locale) || docType;
  if (docType === 'signed_application') return crmT(t, 'documents.signedApplication');
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(docType) ? docType.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : docType;
}

// ── One place maps each value to its words ───────────────────────────────────────────────────────────────────────────

export const filterLabel = (t: TFn, f: CrmWorkbenchFilter) => crmT(t, `workbench.filters.${f}`);
export const waitingLabel = (t: TFn, w: WaitingOn | null | undefined) => (w ? crmT(t, `waiting.${w}`) : '—');
export const statusLabel = (t: TFn, s: ServiceRecordStatus) => crmT(t, `status.${s}`);
export const flagLabel = (t: TFn, f: ServiceRecordFlag) => crmT(t, `flags.${f}`);
export const paymentStatusLabel = (t: TFn, s: PaymentStatus) => crmT(t, `paymentStatus.${s}`);
export const feeKindLabel = (t: TFn, k: FeeLineKind) => crmT(t, `feeKind.${k}`);
export const requestStatusLabel = (t: TFn, s: DocumentRequestStatus) => crmT(t, `requests.status.${s}`);
export const itemStateLabel = (t: TFn, s: DocumentRequestItemState) => crmT(t, `requests.item.${s}`);
export const itemActionLabel = (t: TFn, a: CrmItemAction) => crmT(t, `requests.itemAction.${a}`);
export const authorLabel = (t: TFn, a: RecordMessageAuthor) => crmT(t, `messages.from.${a}`);
export const permissionLabel = (t: TFn, p: CrmPermission) => crmT(t, `settings.permission.${p.replace('crm.', '') as 'view'}`);
export const staffRoleLabel = (t: TFn, r: CrmStaffRole) => crmT(t, `roles.${r}`);
export const staffRoleHelp = (t: TFn, r: CrmStaffRole) => crmT(t, `roleHelp.${r}`);
export const enquirySourceLabel = (t: TFn, s: CrmEnquirySource) => crmT(t, `enquiries.source.${s}`);
export const enquiryStateLabel = (t: TFn, s: CrmEnquiryState) => crmT(t, `enquiries.state.${s}`);
/** Where an enquiry stands, in the trade's own word when its template has one. */
export const enquiryStageLabel = (t: TFn, s: EnquiryStage, stages: TemplateFollowUp['stages'] | undefined, locale: string) =>
  ((s === 'meeting' || s === 'quoted') && localized(stages?.[s], locale)) || crmT(t, `enquiries.follow.stage.${s}`);
export const enquiryAttentionLabel = (t: TFn, a: EnquiryAttention) => crmT(t, `enquiries.follow.attention.${a}`);
export const enquiryLostLabel = (t: TFn, r: EnquiryLostReason) => crmT(t, `enquiries.follow.lost.${r}`);
export const contactWayLabel = (t: TFn, w: ContactWay) => crmT(t, `enquiries.follow.way.${w}`);

/** The words for a server refusal (its reason), else the generic "try again". */
export function refusalText(t: TFn, reason: string | null | undefined): string {
  const generic = crmT(t, 'refusal.generic');
  if (!reason) return generic;
  return t(`crm.refusal.${reason.startsWith('no_access') ? 'no_access' : reason}`, { defaultValue: generic });
}

/**
 * A day as the office prints it (the locale's medium date). A calendar day (`YYYY-MM-DD` — a due date, an expiry) is that
 * day wherever the reader is: read and printed in UTC (in the reader's zone, UTC midnight is the day before west of UTC).
 * A moment (a full ISO time) prints as the reader's own day.
 */
export function crmDay(iso: string | null | undefined, locale: string): string {
  if (!iso) return '';
  const calendarDay = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const d = new Date(calendarDay ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...(calendarDay ? { timeZone: 'UTC' } : {}) }).format(d);
}

/** A moment as the timeline prints it. */
export function crmMoment(iso: string, locale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

// ── A translate function over one language's table ───────────────────────────────────────────────────────────────────

function wordAt(data: Record<string, unknown>, key: string): string | null {
  let at: unknown = data;
  for (const part of key.split('.')) {
    if (at && typeof at === 'object' && part in (at as Record<string, unknown>)) at = (at as Record<string, unknown>)[part];
    else { at = undefined; break; }
  }
  if (typeof at === 'string') return at;
  const flat = data[key];
  return typeof flat === 'string' ? flat : null;
}

function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{\{?(\w+)\}\}?/g, (m, k: string) => (params[k] !== undefined ? String(params[k]) : m));
}

/**
 * A translate function over one language's table (keys as `crmT` asks: `crm.<path>`), with plurals (`_one`, `_other` …).
 * `more` adds other namespaces of the same language.
 */
export function crmTranslatorOf(locale: string, table: Record<string, unknown>, more: Readonly<Record<string, Record<string, unknown>>> = {}): TFn {
  const data: Record<string, unknown> = { ...more, crm: table };
  const plurals = new Intl.PluralRules(locale);
  return (key, opts) => {
    const { defaultValue, ...params } = (opts ?? {}) as Record<string, string | number>;
    let word: string | null = null;
    if (typeof params.count === 'number') word = wordAt(data, `${key}_${plurals.select(params.count)}`) ?? wordAt(data, `${key}_other`);
    word ??= wordAt(data, key);
    return fill(word ?? (typeof defaultValue === 'string' ? defaultValue : key), params);
  };
}
