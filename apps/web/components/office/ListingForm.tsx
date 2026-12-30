// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** A home's particulars: the texts in the website's languages and the fields its trade's template asks for. */
import { useState } from 'react';
import type { CatalogueField, CatalogueValue, CrmCatalogueRow, CrmStaffLabel, TemplateCatalogue } from '@snapledger/crm-core';
import { fromMinorUnits, toMinorUnits } from '@snapledger/crm-core';
import { localized, staffName, crmT, type CrmActionError, type ItemInput } from '@snapledger/crm-ui-core';
import { ActionError, Button, Field, Input, ownerUidOf, Select, Textarea } from '@snapledger/crm-ui-core/office';
import { LOCALE_NAMES, LOCALES, type Locale } from '@/lib/i18n';
import { useAgency } from './Shell';

type Texts = Record<string, string>;
const asText = (v: CatalogueValue | undefined, f: CatalogueField, currency: string): string =>
  (v === undefined ? '' : f.kind === 'money' && typeof v === 'number' ? String(fromMinorUnits(v, currency)) : typeof v === 'object' ? '' : String(v));
const asTexts = (v: unknown): Texts => (v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as Texts) } : typeof v === 'string' ? { en: v } : {});
const written = (t: Texts): Texts => Object.fromEntries(Object.entries(t).map(([l, x]) => [l, x.trim()]).filter(([, x]) => x));
/** "2,390,000" or "17.5" → a number; null when it is not one. */
export const readNumber = (s: string): number | null => { const x = s.replace(/[,\s]/g, ''); return /^\d+(\.\d+)?$/.test(x) ? Number(x) : null; };

export function ListingForm({ catalogue, item, currency, staff, me, busy, error, onSave, onCancel }: {
  catalogue: TemplateCatalogue; item?: CrmCatalogueRow; currency: string; staff: readonly CrmStaffLabel[]; me?: string; busy: boolean; error: CrmActionError | null;
  onSave: (x: ItemInput & { ref?: string }) => Promise<unknown>; onCancel: () => void;
}) {
  const { t, locale, w } = useAgency();
  const o = w.office.item;
  const [lang, setLang] = useState<Locale>('en');
  const [ref, setRef] = useState('');
  const [title, setTitle] = useState<Texts>(asTexts(item?.title));
  const [description, setDescription] = useState<Texts>(asTexts(item?.description));
  const [price, setPrice] = useState(item ? String(fromMinorUnits(item.priceCents, currency)) : '');
  const [broker, setBroker] = useState(item?.assigneeUid ?? (item ? '' : me ?? ''));
  const [plain, setPlain] = useState<Texts>(() => Object.fromEntries(catalogue.fields.filter((f) => !f.translated).map((f) => [f.id, asText(item?.values[f.id], f, currency)])));
  const [many, setMany] = useState<Record<string, Texts>>(() => Object.fromEntries(catalogue.fields.filter((f) => f.translated).map((f) => [f.id, asTexts(item?.values[f.id])])));
  const [tried, setTried] = useState(false);

  const wrong: Record<string, string> = {};
  if (!title.en?.trim()) wrong.title = o.required;
  if (readNumber(price) === null) wrong.price = price.trim() ? o.badNumber : o.required;
  for (const f of catalogue.fields) if ((f.kind === 'number' || f.kind === 'money') && plain[f.id]?.trim() && readNumber(plain[f.id]!) === null) wrong[f.id] = o.badNumber;
  const problem = (id: string) => (tried ? wrong[id] : undefined);

  const save = async () => {
    setTried(true);
    if (Object.keys(wrong).length) { if (wrong.title) setLang('en'); return; }
    // What this form does not know stays as it is.
    const values: Record<string, CatalogueValue> = { ...item?.values };
    for (const f of catalogue.fields) {
      delete values[f.id];
      if (f.translated) { const x = written(many[f.id] ?? {}); if (x.en) values[f.id] = x as CatalogueValue; continue; }
      const x = plain[f.id]?.trim() ?? '';
      if (!x) continue;
      values[f.id] = f.kind === 'number' ? readNumber(x)! : f.kind === 'money' ? toMinorUnits(readNumber(x)!, currency) : f.kind === 'yesno' ? x === 'true' : x;
    }
    const words = written(description);
    await onSave({
      catalogueId: catalogue.id, title: written(title) as ItemInput['title'], ...(words.en ? { description: words as ItemInput['title'] } : {}),
      priceCents: toMinorUnits(readNumber(price)!, currency), values, ...(broker ? { assigneeUid: broker } : {}), ...(ref.trim() ? { ref: ref.trim().toUpperCase() } : {}),
    });
  };
  const byLanguage = (id: string, label: string, value: Texts, set: (x: Texts) => void, rows: number, err?: string) => (
    <Field id={`h-${id}`} label={`${label} · ${LOCALE_NAMES[lang]}`} className="full" error={err}>
      {rows > 1 ? <Textarea id={`h-${id}`} rows={rows} maxLength={4000} dir="auto" lang={lang} value={value[lang] ?? ''} data-testid={`listing-${id}`} onChange={(e) => set({ ...value, [lang]: e.target.value })} />
        : <Input id={`h-${id}`} maxLength={200} dir="auto" lang={lang} invalid={!!err} value={value[lang] ?? ''} data-testid={`listing-${id}`} onChange={(e) => set({ ...value, [lang]: e.target.value })} />}
    </Field>
  );
  const input = (f: CatalogueField) => {
    const id = `h-${f.id}`; const value = plain[f.id] ?? ''; const set = (x: string) => setPlain({ ...plain, [f.id]: x });
    const err = problem(f.id);
    return (
      <Field key={f.id} id={id} label={`${localized(f.names, locale)}${f.kind === 'money' ? ` (${currency})` : ''}`} hint={f.help ? localized(f.help, locale) : undefined} error={err}>
        {f.kind === 'select' || f.kind === 'yesno' ? (
          <Select id={id} value={value} data-testid={`listing-${f.id}`} onChange={(e) => set(e.target.value)}>
            <option value="">{o.choose}</option>
            {f.kind === 'yesno' ? [['true', o.yes], ['false', o.no]].map(([v, l]) => <option key={v} value={v}>{l}</option>)
              : (f.options ?? []).map((x) => <option key={x.id} value={x.id}>{f.id === 'kind' ? w.kinds[x.id as keyof typeof w.kinds] : localized(x.names, locale)}</option>)}
          </Select>
        ) : f.kind === 'textarea' ? <Textarea id={id} rows={3} dir="auto" value={value} data-testid={`listing-${f.id}`} onChange={(e) => set(e.target.value)} />
          : <Input id={id} type={f.kind === 'date' ? 'date' : 'text'} inputMode={f.kind === 'number' || f.kind === 'money' ? 'decimal' : undefined} dir="auto" invalid={!!err} value={value} data-testid={`listing-${f.id}`} onChange={(e) => set(e.target.value)} />}
      </Field>
    );
  };
  const many_ = catalogue.fields.filter((f) => f.translated);
  return (
    <form className="pt-stack" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} data-testid="listing-form">
      <section className="pt-card flat pt-stack tight">
        <div className="pt-seg office-seg" role="group">{LOCALES.map((l) => <button key={l} type="button" lang={l} aria-pressed={lang === l} data-testid={`listing-lang-${l}`} onClick={() => setLang(l)}>{LOCALE_NAMES[l]}</button>)}</div>
        <p className="pt-small">{o.titleHint}</p>
        <div className="re-form">
          {byLanguage('title', o.title, title, setTitle, 1, problem('title'))}
          {byLanguage('description', o.description, description, setDescription, 3)}
          {many_.map((f) => <div key={f.id} className="full">{byLanguage(f.id, localized(f.names, locale), many[f.id] ?? {}, (x) => setMany({ ...many, [f.id]: x }), f.kind === 'textarea' ? 4 : 1)}</div>)}
        </div>
      </section>
      <section className="pt-card flat"><div className="re-form">
        <Field id="h-price" label={`${o.price} (${currency})`} error={problem('price')}><Input id="h-price" inputMode="decimal" invalid={!!problem('price')} value={price} data-testid="listing-price" onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field id="h-broker" label={o.broker}><Select id="h-broker" value={broker} data-testid="listing-broker" onChange={(e) => setBroker(e.target.value)}><option value="">—</option>{staff.map((m) => <option key={m.uid} value={m.uid}>{staffName([...staff], m.uid, ownerUidOf(staff), crmT(t, 'owner'))}</option>)}</Select></Field>
        {item ? null : <Field id="h-ref" label={o.ref} hint={o.refHint}><Input id="h-ref" dir="ltr" maxLength={24} value={ref} data-testid="listing-ref" onChange={(e) => setRef(e.target.value)} /></Field>}
        {catalogue.fields.filter((f) => !f.translated && !f.internal).map(input)}
      </div></section>
      <section className="pt-card flat"><p className="pt-card-title">{o.internal}</p><div className="re-form">{catalogue.fields.filter((f) => f.internal).map(input)}</div></section>
      <ActionError error={error} actions={['save', 'item:new']} />
      <div className="office-actions"><Button type="submit" disabled={busy} data-testid="listing-save">{busy ? o.saving : o.save}</Button><Button variant="quiet" disabled={busy} onClick={onCancel}>{o.cancel}</Button></div>
    </form>
  );
}
