/**
 * What the core reads of a service template: the questions it asks and the steps it goes through. A template is data, published as
 * a version that never changes; a record keeps the version it started on. A trade's templates say more than this.
 */
import type { ComputedFieldOp, FeeLineKind, WaitingOn, WizardStepKind } from './vocab';
import type { TemplateCatalogue } from './catalogue';
import type { LocalizedText } from './fees';
import type { TemplateFollowUp } from './followUp';

/** The kinds of question the core checks itself; a trade may add its own. */
export const CORE_FIELD_KINDS = ['text', 'textarea', 'number', 'date', 'email', 'phone', 'country', 'select', 'multiselect', 'yesno', 'ranked_names'] as const;
export type CoreFieldKind = (typeof CORE_FIELD_KINDS)[number];

/** Asked only after a certain answer: `field` holds one of `in`. */
export interface ShowWhen { field: string; in: Array<string | boolean> }
export interface FormField {
  id: string;
  kind: string;
  names: LocalizedText;
  required: boolean;
  options?: Array<{ id: string; names: LocalizedText }>;
  /** ranked_names: how many. */
  count?: number;
  showWhen?: ShowWhen;
}
/** A page of the form; `per_person` is filled once per person and its answer is a list. */
export interface FormPage {
  id: string;
  kind: WizardStepKind;
  names: LocalizedText;
  fields: FormField[];
  /** Fields worked out from others; what a client sends for them is never trusted. */
  computed?: Array<{ field: string; op: ComputedFieldOp; from: string[] }>;
}
export interface TemplateChoice { id: string; names: LocalizedText; feeLine?: { kind: FeeLineKind; key: string; names?: LocalizedText } }
export interface CoreTemplateStep {
  id: string;
  names: LocalizedText;
  waitingOn: WaitingOn;
  requiresReview?: boolean;
  rejectable?: boolean;
  customerChoice?: TemplateChoice[];
  actions: Array<{ kind: string }>;
}
export interface CoreServiceType {
  id: string;
  names: LocalizedText;
  questionnaire: FormField[];
  wizard: FormPage[];
  steps: CoreTemplateStep[];
  /** Answers the lists show with each record: ids of its form fields. */
  listedAnswers?: string[];
}
export interface CoreTemplate<S extends CoreServiceType = CoreServiceType> {
  id: string;
  version: string;
  serviceTypes: S[];
  /** The lists it keeps for the website. */
  catalogues?: TemplateCatalogue[];
  /** How its firms follow enquiries up; absent: they answer them and nobody is chased. */
  followUp?: TemplateFollowUp;
}

/** Is the field asked, given the answers beside it? */
export function fieldShown(f: Pick<FormField, 'showWhen'>, values: Record<string, unknown>): boolean {
  if (!f.showWhen) return true;
  const v = values[f.showWhen.field];
  return f.showWhen.in.some((x) => (Array.isArray(v) ? v.includes(x) : v === x));
}
/** The fields asked, in order: one that depends on a field not asked is not asked either. */
export function shownFields<F extends Pick<FormField, 'id' | 'showWhen'>>(fields: readonly F[], values: Record<string, unknown>): F[] {
  const left: Record<string, unknown> = { ...values };
  return fields.filter((f) => {
    const on = fieldShown(f, left);
    if (!on) delete left[f.id];
    return on;
  });
}
/** The steps a record starts with: those the firm switched off left out, but never all of them. */
export function effectiveSteps<St extends { id: string }>(service: { steps: St[] }, disabledStepIds: readonly string[] = []): St[] {
  const kept = service.steps.filter((s) => !disabledStepIds.includes(s.id));
  return kept.length > 0 ? kept : service.steps;
}

// ── Published versions ──────────────────────────────────────────────────────────────────────────────────────────────

/** The registry document id of a template version. */
export function templateRegistryId(templateId: string, version: string): string {
  return `${templateId}@${version}`;
}

/** Compare two MAJOR.MINOR.PATCH versions (−1, 0, 1). */
export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  return 0;
}

/**
 * The canonical text of a JSON value — keys sorted at every depth — so "the same version with different content" is
 * a byte comparison (the server hashes it; the registry refuses a second, different body under one version).
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
}
