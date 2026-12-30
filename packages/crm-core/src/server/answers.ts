/**
 * A customer's answers to a service's questions. Keys: a field's id and its value; a per-person page's id and one entry per person.
 * An unknown key is refused, never quietly stored; computed fields are worked out here.
 */
import type { Answers } from '../records';
import { shownFields, type CoreServiceType, type FormField } from '../template';
import { crmError } from './errors';

type Form = Pick<CoreServiceType, 'questionnaire' | 'wizard'>;
const MAX_TEXT = 2000;
const MAX_PEOPLE = 20;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()-]{6,20}$/;
const COUNTRY = /^[A-Z]{2}$/;

export function badAnswer(fieldId: string, why: string): never {
  throw crmError('invalid_argument', 'answer_invalid', `${fieldId}: ${why}`);
}

/** Checks a value of a kind only the trade knows; `undefined`: it does not know it either. */
export type CheckOther = (f: FormField, v: unknown) => unknown;

/** One value, checked against its field; null / '' clear it. */
export function checkFieldValue(f: FormField, v: unknown, other?: CheckOther): unknown {
  if (v === null || v === undefined || v === '') return null;
  switch (f.kind) {
    case 'text': case 'textarea':
      if (typeof v !== 'string' || v.length > MAX_TEXT) badAnswer(f.id, 'text up to 2000 characters');
      return v.trim();
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) badAnswer(f.id, 'a number');
      return v;
    case 'date':
      if (typeof v !== 'string' || !ISO_DATE.test(v)) badAnswer(f.id, 'a date YYYY-MM-DD');
      return v;
    case 'email':
      if (typeof v !== 'string' || !EMAIL.test(v.trim())) badAnswer(f.id, 'an e-mail address');
      return v.trim().toLowerCase();
    case 'phone':
      if (typeof v !== 'string' || !PHONE.test(v.trim())) badAnswer(f.id, 'a phone number');
      return v.trim();
    case 'country':
      if (typeof v !== 'string' || !COUNTRY.test(v)) badAnswer(f.id, 'an ISO country code');
      return v;
    case 'select':
      if (typeof v !== 'string' || !(f.options ?? []).some((o) => o.id === v)) badAnswer(f.id, 'one of its options');
      return v;
    case 'multiselect':
      if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !(f.options ?? []).some((o) => o.id === x))) badAnswer(f.id, 'some of its options');
      return [...new Set(v as string[])];
    case 'yesno':
      if (typeof v !== 'boolean') badAnswer(f.id, 'yes or no');
      return v;
    case 'ranked_names': {
      const n = f.count ?? 3;
      if (!Array.isArray(v) || v.length > n || v.some((x) => typeof x !== 'string' || x.length > 200)) badAnswer(f.id, `up to ${n} names`);
      return (v as string[]).map((x) => x.trim());
    }
  }
  return other?.(f, v) ?? badAnswer(f.id, 'unknown kind');
}

interface FieldIndex { flat: Map<string, FormField>; perPerson: Map<string, Map<string, FormField>> }
function indexFields(svc: Form): FieldIndex {
  const flat = new Map<string, FormField>();
  const perPerson = new Map<string, Map<string, FormField>>();
  for (const f of svc.questionnaire) flat.set(f.id, f);
  for (const w of svc.wizard) {
    if (w.kind === 'per_person') perPerson.set(w.id, new Map(w.fields.map((f) => [f.id, f])));
    else for (const f of w.fields) flat.set(f.id, f);
  }
  return { flat, perPerson };
}

/** Merge a patch into the stored answers: each value checked, cleared ones dropped, computed fields recomputed. */
export function mergeAnswers(svc: Form, stored: Answers, patch: Answers, other?: CheckOther): { answers: Answers; changed: string[] } {
  const idx = indexFields(svc);
  const out: Answers = { ...stored };
  const changed: string[] = [];
  for (const [key, raw] of Object.entries(patch)) {
    const f = idx.flat.get(key);
    const pp = idx.perPerson.get(key);
    if (f) {
      const v = checkFieldValue(f, raw, other);
      if (v === null) delete out[key]; else out[key] = v;
    } else if (pp) {
      if (raw === null) { delete out[key]; changed.push(key); continue; }
      if (!Array.isArray(raw) || raw.length > MAX_PEOPLE) badAnswer(key, `a list of up to ${MAX_PEOPLE} people`);
      out[key] = (raw as unknown[]).map((entry, i) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) badAnswer(`${key}[${i}]`, 'an object');
        const person: Answers = {};
        for (const [fk, fv] of Object.entries(entry as Answers)) {
          const pf = pp.get(fk);
          if (!pf) badAnswer(`${key}[${i}].${fk}`, 'not a field of this step');
          const v = checkFieldValue(pf, fv, other);
          if (v !== null) person[fk] = v;
        }
        return person;
      });
    } else {
      badAnswer(key, 'not a field of this service');
    }
    changed.push(key);
  }
  dropUnasked(svc, out);
  applyComputed(svc, out);
  return { answers: out, changed };
}

/** The flat fields (questionnaire, then the forms) asked with these answers. */
function flatShown(svc: Form, answers: Answers): Set<string> {
  const flat = [...svc.questionnaire, ...svc.wizard.filter((w) => w.kind !== 'per_person').flatMap((w) => w.fields)];
  return new Set(shownFields(flat, answers).map((f) => f.id));
}

/** An answer to a question no longer asked is gone. */
function dropUnasked(svc: Form, answers: Answers): void {
  const on = flatShown(svc, answers);
  for (const f of [...svc.questionnaire, ...svc.wizard.filter((w) => w.kind !== 'per_person').flatMap((w) => w.fields)]) if (!on.has(f.id)) delete answers[f.id];
  for (const w of svc.wizard) {
    if (w.kind !== 'per_person' || !Array.isArray(answers[w.id])) continue;
    answers[w.id] = (answers[w.id] as Answers[]).map((e) => {
      const own = new Set(shownFields(w.fields, e).map((f) => f.id));
      return Object.fromEntries(Object.entries(e).filter(([k]) => own.has(k)));
    });
  }
}

export function applyComputed(svc: Form, answers: Answers): void {
  for (const w of svc.wizard) {
    for (const c of w.computed ?? []) {
      const xs = c.from.map((id) => answers[id]);
      if (!xs.every((x) => typeof x === 'number' && Number.isFinite(x))) { delete answers[c.field]; continue; }
      const nums = xs as number[];
      let v: number | null = null;
      if (c.op === 'sum') v = nums.reduce((a, b) => a + b, 0);
      if (c.op === 'multiply') v = nums.reduce((a, b) => a * b, 1);
      if (c.op === 'divide') v = nums.slice(1).every((d) => d !== 0) ? nums.slice(1).reduce((a, b) => a / b, nums[0]) : null;
      if (v === null || !Number.isFinite(v)) delete answers[c.field];
      else answers[c.field] = Math.round(v * 1e6) / 1e6;
    }
  }
}

/** What is still required before the customer can hand the application over. */
export function missingRequired(svc: Form, answers: Answers): string[] {
  const missing: string[] = [];
  const present = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
  const on = flatShown(svc, answers);
  for (const f of svc.questionnaire) if (on.has(f.id) && f.required && !present(answers[f.id])) missing.push(f.id);
  for (const w of svc.wizard) {
    if (w.kind === 'per_person') {
      const people = answers[w.id];
      if (!Array.isArray(people) || people.length === 0) { missing.push(w.id); continue; }
      people.forEach((p, i) => {
        for (const f of shownFields(w.fields, p as Answers)) if (f.required && !present((p as Answers)[f.id])) missing.push(`${w.id}[${i}].${f.id}`);
      });
    } else {
      for (const f of w.fields) if (on.has(f.id) && f.required && !present(answers[f.id])) missing.push(f.id);
    }
  }
  return missing;
}
