'use client';
/**
 * Opening a record: the customer (or a new one), the service, what was agreed, the price, who handles it. From an enquiry, the
 * person starts filled in. A trade's own questions stand in their places (`place`, `language`). Logic: `useNewRecord`.
 */
import * as React from 'react';
import { useMemo, useState, type ReactNode } from 'react';
import { FEE_LINE_KINDS, formatMoneyAmount, fromMinorUnits, type FeeLineKind } from '@snapledger/crm-core';
import { crmT, crmWord, feeKindLabel, localized, parseAmountInput, staffName, useNewRecord, type NewRecordDraft, type QuoteLine } from '..';
import { Button, Callout, Field, Input, Select, Textarea } from './ui';
import { ownerUidOf, useOffice } from './context';
import { useOfficeRouter } from './host';
import { BackLink, ActionError, OfficeHead, OfficeLoadFailed, OfficeLoading, Section } from './parts';

/** The draft and what is done with it (`useNewRecord`, or a host's own around `useNewRecordBase`). */
export type NewRecordState = ReturnType<typeof useNewRecord>;

export interface NewRecordScreenProps {
  s: NewRecordScreenState;
  /** Where it was opened from. */
  enquiryId?: string | null;
  customerId?: string | null;
  /** The trade's question after the service (a place); beside whoever handles it (a language). */
  place?: ReactNode;
  language?: ReactNode;
  /** False: the trade agrees its price later, on the record; no quote is asked for here. */
  quote?: boolean;
  /** Sent: what stands instead of the form. */
  sent?: ReactNode;
  onOpened: (recordId: string) => void;
}
/** Of the state, what the page reads and does. */
export type NewRecordScreenState = Pick<NewRecordState, 'loading' | 'loadFailed' | 'view' | 'offer' | 'serviceType' | 'fields' | 'problems' | 'reading' | 'busy' | 'error' | 'refresh' | 'chooseService' | 'chooseOffer'> & {
  draft: NewRecordDraft | null;
  edit: (fn: (d: NewRecordDraft) => NewRecordDraft) => void;
  /** The record's id when it opened; null when it did not (or something else now stands on the page). */
  send: () => Promise<{ recordId: string } | null>;
};

/** A record opened by the firm itself. */
export function NewRecordPage({ enquiryId, customerId, quote, phoneIsEnough }: { enquiryId?: string | null; customerId?: string | null; quote?: boolean; phoneIsEnough?: boolean }) {
  const { adapter, uid, hrefs } = useOffice();
  const router = useOfficeRouter();
  const { edit, ...s } = useNewRecord({ uid, adapter, enquiryId, customerId, phoneIsEnough });
  return <NewRecordScreen s={{ ...s, edit }} enquiryId={enquiryId} customerId={customerId} quote={quote} onOpened={(id) => router.push(hrefs.record(id))} />;
}

export function NewRecordScreen({ s, enquiryId, customerId, place, language, quote = true, sent, onOpened }: NewRecordScreenProps) {
  const { t, locale, hrefs } = useOffice();
  const v = s.view;
  const d = s.draft;
  const [mode, setMode] = useState<'existing' | 'new'>(customerId ? 'existing' : 'new');
  const [amounts, setAmounts] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const currency = s.offer?.currency ?? v?.offers[0]?.currency ?? '';
  const activeOffers = useMemo(() => (v ? v.offers.filter((o) => o.active) : []), [v]);
  const offerName = (id: string) => {
    const o = v?.offers.find((x) => x.id === id);
    return o ? localized(o.names, locale) || localized(v?.serviceTypes.find((x) => x.id === o.serviceType)?.names, locale) || o.serviceType : id;
  };
  const lines = d?.feeLines ?? null;
  const total = (lines ?? s.offer?.feeLines ?? []).reduce((n, l) => n + l.amountCents, 0);
  const ownerUid = v ? ownerUidOf(v.staff) : null;

  const setLines = (next: QuoteLine[] | null, text?: string[]) => {
    s.edit((x) => ({ ...x, feeLines: next }));
    if (text) setAmounts(text);
  };
  const pickMode = (m: 'existing' | 'new') => {
    setMode(m);
    if (m === 'new') s.edit((y) => ({ ...y, customerId: null }));
  };
  const pickQuote = (q: 'list' | 'custom') => {
    if (q === (lines ? 'custom' : 'list') || !s.offer) return;
    if (q === 'list') return setLines(null, []);
    const from = s.offer.feeLines.map((l) => ({ ...l }));
    setLines(from, from.map((l) => String(fromMinorUnits(l.amountCents, currency))));
  };

  return (
    <div className="pt-stack" data-testid="crm-new-application-page">
      <BackLink href={enquiryId ? hrefs.enquiries : hrefs.workbench} label={crmT(t, 'site.back')} />
      <OfficeHead title={crmT(t, 'newApplication.title')} lead={crmT(t, 'newApplication.subtitle')} />

      {s.loading || (!d && !s.loadFailed) ? <OfficeLoading /> : s.loadFailed || !v || !d ? <OfficeLoadFailed onRetry={() => void s.refresh()} /> : sent ? sent : (
        <>
          {v.enquiry && d.newCustomer.name === v.enquiry.name ? (
            <Callout>{crmT(t, 'newApplication.fromEnquiry', { name: v.enquiry.name })}</Callout>
          ) : null}

          <Section title={crmT(t, 'newApplication.customer')} testId="crm-new-application-customer">
            <div className="pt-stack tight">
              <div className="pt-seg office-seg" role="group" aria-label={crmT(t, 'newApplication.customer')}>
                <button type="button" aria-pressed={mode === 'new'} data-testid="crm-new-application-mode-new" onClick={() => pickMode('new')}>
                  {crmT(t, 'newApplication.newCustomer')}
                </button>
                <button type="button" aria-pressed={mode === 'existing'} data-testid="crm-new-application-mode-existing" onClick={() => pickMode('existing')}>
                  {crmT(t, 'newApplication.existing')}
                </button>
              </div>
              {mode === 'existing' ? (
                v.customers.length === 0 ? <p className="pt-small">{crmT(t, 'newApplication.noCustomers')}</p> : (
                  <Select value={d.customerId ?? ''} aria-label={crmT(t, 'newApplication.chooseCustomer')} data-testid="crm-new-application-customer-select"
                    onChange={(e) => { const id = e.target.value; s.edit((y) => ({ ...y, customerId: id || null })); }}>
                    <option value="" disabled>{crmT(t, 'newApplication.chooseCustomer')}</option>
                    {v.customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.email ? ` · ${c.email}` : ''}</option>)}
                  </Select>
                )
              ) : (
                <div className="pt-two">
                  {([
                    ['name', 'newApplication.name', 'text', 'auto'],
                    ['email', 'newApplication.email', 'email', 'ltr'],
                    ['phone', 'newApplication.phone', 'tel', 'ltr'],
                    ['companyName', 'newApplication.company', 'text', 'auto'],
                  ] as const).map(([k, label, type, dir]) => (
                    <Field key={k} id={`crm-na-${k}`} label={crmT(t, label)}>
                      <Input id={`crm-na-${k}`} type={type} dir={dir} value={d.newCustomer[k]} data-testid={`crm-new-application-${k}`}
                        onChange={(e) => { const val = e.target.value; s.edit((y) => ({ ...y, newCustomer: { ...y.newCustomer, [k]: val } })); }} />
                    </Field>
                  ))}
                </div>
              )}
            </div>
          </Section>

          <Section title={crmT(t, 'newApplication.service')} testId="crm-new-application-service">
            <div className="pt-stack tight">
              {activeOffers.length === 0 ? <p className="pt-small">{crmT(t, 'newApplication.noServices')}</p> : (
                <Select value={d.offerId ?? ''} aria-label={crmT(t, 'newApplication.chooseService')} data-testid="crm-new-application-offer"
                  onChange={(e) => {
                    const id = e.target.value; setAmounts([]);
                    // Another service starts again from what the enquiry says; another offer of the same one keeps what is typed.
                    const service = activeOffers.find((o) => o.id === id)?.serviceType;
                    if (service && service !== s.serviceType?.id) s.chooseService(service);
                    s.chooseOffer(id);
                  }}>
                  <option value="" disabled>{crmT(t, 'newApplication.chooseService')}</option>
                  {activeOffers.map((o) => <option key={o.id} value={o.id}>{offerName(o.id)}</option>)}
                </Select>
              )}

              {place}

              {s.offer && s.fields.length > 0 ? (
                <div className="pt-stack tight">
                  <div>
                    <p className="pt-strong" style={{ margin: 0 }}>{crmT(t, 'newApplication.agreed')}</p>
                    <p className="pt-small" style={{ margin: 0 }}>{crmT(t, 'newApplication.agreedHint')}</p>
                  </div>
                  {s.fields.map((f) => (
                    <Field key={f.id} id={`crm-na-f-${f.id}`} label={localized(f.names, locale) || f.id}
                      hint={f.kind === 'ranked_names' ? crmT(t, 'newApplication.rankedHint') : undefined}>
                      {f.kind === 'textarea' || f.kind === 'ranked_names' ? (
                        <Textarea id={`crm-na-f-${f.id}`} rows={f.kind === 'ranked_names' ? Math.min(f.count ?? 3, 6) : 3} dir="auto"
                          value={d.answers[f.id] ?? ''} data-testid={`crm-new-application-field-${f.id}`}
                          onChange={(e) => { const val = e.target.value; s.edit((y) => ({ ...y, answers: { ...y.answers, [f.id]: val } })); }} />
                      ) : (
                        <Input id={`crm-na-f-${f.id}`} inputMode={f.kind === 'number' ? 'decimal' : undefined} dir="auto"
                          value={d.answers[f.id] ?? ''} data-testid={`crm-new-application-field-${f.id}`}
                          onChange={(e) => { const val = e.target.value; s.edit((y) => ({ ...y, answers: { ...y.answers, [f.id]: val } })); }} />
                      )}
                    </Field>
                  ))}
                </div>
              ) : null}
            </div>
          </Section>

          {s.offer && quote ? (
            <Section title={crmT(t, 'newApplication.quote')} testId="crm-new-application-quote">
              <div className="pt-stack tight">
                <div className="pt-seg office-seg" role="group" aria-label={crmT(t, 'newApplication.quote')}>
                  <button type="button" aria-pressed={!lines} data-testid="crm-new-application-price-list" onClick={() => pickQuote('list')}>
                    {crmT(t, 'newApplication.quotePriceList')}
                  </button>
                  <button type="button" aria-pressed={!!lines} data-testid="crm-new-application-price-custom" onClick={() => pickQuote('custom')}>
                    {crmT(t, 'newApplication.quoteCustom')}
                  </button>
                </div>
                {!lines ? (
                  <dl className="pt-fees office-fees">
                    {s.offer.feeLines.map((l, i) => (
                      <div key={i}>
                        <dt>{l.label} <small>· {feeKindLabel(t, l.kind)}</small></dt>
                        <dd>{formatMoneyAmount(l.amountCents, currency, locale)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <div className="office-fee-lines">
                    {lines.map((l, i) => (
                      <div key={i} className="office-fee-line" data-testid={`crm-new-application-line-${i}`}>
                        <Input aria-label={crmT(t, 'newApplication.lineLabel')} value={l.label} dir="auto"
                          onChange={(e) => { const val = e.target.value; setLines(lines.map((x, j) => (j === i ? { ...x, label: val } : x))); }} />
                        <Input aria-label={crmT(t, 'newApplication.lineAmount')} inputMode="decimal" dir="ltr" value={amounts[i] ?? ''}
                          onChange={(e) => {
                            const text = e.target.value;
                            const minor = parseAmountInput(text, currency);
                            setLines(lines.map((x, j) => (j === i ? { ...x, amountCents: minor ?? -1 } : x)), amounts.map((a, j) => (j === i ? text : a)));
                          }} />
                        <Select value={l.kind}
                          onChange={(e) => { const k = e.target.value as FeeLineKind; setLines(lines.map((x, j) => (j === i ? { ...x, kind: k } : x))); }}>
                          {FEE_LINE_KINDS.map((k) => <option key={k} value={k}>{feeKindLabel(t, k)}</option>)}
                        </Select>
                        <Button size="sm" variant="quiet" onClick={() => setLines(lines.filter((_, j) => j !== i), amounts.filter((_, j) => j !== i))}>
                          {crmT(t, 'newApplication.removeLine')}
                        </Button>
                      </div>
                    ))}
                    <div>
                      <Button size="sm" variant="outline" onClick={() => setLines([...lines, { kind: 'service_fee', label: '', amountCents: -1 }], [...amounts, ''])}>
                        {crmT(t, 'newApplication.addLine')}
                      </Button>
                    </div>
                  </div>
                )}
                <dl className="pt-fees office-fees">
                  <div className="total">
                    <dt>{crmT(t, 'newApplication.total')}</dt>
                    <dd data-testid="crm-new-application-total">{formatMoneyAmount(Math.max(0, total), currency, locale)}</dd>
                  </div>
                </dl>
              </div>
            </Section>
          ) : null}

          <div className="pt-card flat">
            <div className="pt-two">
              <Field id="crm-na-assignee" label={crmT(t, 'newApplication.assignee')}>
                <Select id="crm-na-assignee" value={d.assigneeUid ?? ''} data-testid="crm-new-application-assignee"
                  onChange={(e) => { const x = e.target.value; s.edit((y) => ({ ...y, assigneeUid: x || null })); }}>
                  <option value="">{crmT(t, 'newApplication.unassigned')}</option>
                  {v.staff.map((m) => <option key={m.uid} value={m.uid}>{staffName(v.staff, m.uid, ownerUid, crmT(t, 'owner'))}</option>)}
                </Select>
              </Field>
              {language}
            </div>
          </div>

          {tried && s.problems.length ? (
            <Callout tone="warn" data-testid="crm-new-application-problems">
              <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                {s.problems.map((p) => <li key={p}>{crmWord(t, `newApplication.problems.${p}`)}</li>)}
              </ul>
            </Callout>
          ) : null}
          <div>
            <ActionError error={s.error} actions="send" />
            <div className="office-actions end">
              <Button disabled={s.busy === 'send' || s.reading} data-testid="crm-new-application-send"
                onClick={async () => {
                  setTried(true);
                  if (s.problems.length) return;
                  const out = await s.send();
                  if (out) onOpened(out.recordId);
                }}>
                {s.busy === 'send' ? crmT(t, 'working') : crmT(t, 'newApplication.send')}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
