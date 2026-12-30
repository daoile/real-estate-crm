// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** What a deal is about, and what the agency earns on it. */
import { useState } from 'react';
import { dealCommission, commissionLine, commissionSums, usualRateBps } from '@daoile/property';
import { fromMinorUnits, toMinorUnits } from '@snapledger/crm-core';
import { crmDay, useCrmCatalogue, useCrmRunner } from '@snapledger/crm-ui-core';
import { ActionError, Badge, Button, Field, Input, Link, Section, Select, useOfficeHost, type CoreRecord } from '@snapledger/crm-ui-core/office';
import { fill } from '@/lib/i18n';
import { said } from '@/lib/home';
import type { DealView } from '@/lib/office';
import { OpenButton } from './Connect';
import { inShort, money, price, shownAs } from './homeRow';
import { readNumber } from './ListingForm';
import { useAgency } from './Shell';

const canEdit = (v: DealView) => v.viewer.permissions.includes('crm.edit') && v.record.status !== 'cancelled';

export function DealHome({ r, v }: { r: CoreRecord; v: DealView }) {
  const { adapter, uid, locale, w } = useAgency();
  const { href } = useOfficeHost();
  const o = w.office.deal;
  const { items } = useCrmCatalogue({ uid, adapter });
  const [choosing, setChoosing] = useState(false);
  const x = items.find((y) => y.ref === v.record.items?.[0]);
  const agreed = commissionLine(v.record)?.basis;
  if (!items.length) return null;
  if (!x || choosing) {
    return canEdit(v) ? (
      <section className="pt-card flat" data-testid="deal-choose-home">
        <Field id="deal-home" label={o.choose}><Select id="deal-home" value={x?.ref ?? ''} disabled={r.busy === 'linkItems'} data-testid="deal-home-pick"
          onChange={async (e) => { if (await r.linkItems(e.target.value ? [e.target.value] : [])) setChoosing(false); }}>
          <option value="">—</option>{items.map((y) => <option key={y.ref} value={y.ref}>{y.ref} · {said(y.title, locale)}</option>)}</Select></Field>
        <ActionError error={r.error} actions="linkItems" />
      </section>
    ) : null;
  }
  const as = shownAs(x);
  return (
    <section className="pt-card flat re-deal" data-testid="deal-home">
      <Link className="re-photo" href={href(`/office/listings/${x.ref}`)} aria-label={o.open}>{x.photos[0] ? <img src={x.photos[0].url} alt="" /> : null}</Link>
      <div>
        <p className="office-rec-p"><Link className="pt-strong" href={href(`/office/listings/${x.ref}`)}>{said(x.title, locale)}</Link> <Badge tone={as.tone}>{w.office.status[as.id]}</Badge></p>
        <p className="pt-small" style={{ margin: '4px 0' }}>{inShort(w, locale, x)}</p>
        <p className="office-rec-p"><bdi>{fill(o.listed, { price: price(x.priceCents, x.currency, locale) })}</bdi>{agreed ? <> · <b><bdi>{fill(o.agreed, { price: price(agreed.amountCents, x.currency, locale) })}</bdi></b></> : null}</p>
        {canEdit(v) ? <button type="button" className="pt-linkbtn pt-small" onClick={() => setChoosing(true)}>{o.change}</button> : null}
      </div>
    </section>
  );
}

/**
 * The commission: a share of the price agreed, part of it the broker's, due on a day, received or not. Whoever works on the deal
 * writes the price and the rate; the broker's share and "received" belong to whoever handles payments.
 */
export function Commission({ v }: { v: DealView }) {
  const { adapter, uid, locale, w, snapledger } = useAgency();
  const l = w.link;
  const { invoice } = v;
  const o = w.office.deal;
  const run = useCrmRunner(uid);
  const rec = v.record;
  const { currency, commission } = rec;
  const may = v.viewer.permissions;
  const pays = may.includes('crm.payments');
  const received = commission?.received;
  const editable = rec.status !== 'cancelled' && !received && !invoice && (pays || (may.includes('crm.edit') && !snapledger)) && !(snapledger && rec.status === 'completed');
  const was = commissionLine(rec)?.basis;
  const plain = (cents: number) => String(fromMinorUnits(cents, currency));
  const [f, setF] = useState(() => {
    const start = was?.amountCents ?? v.asking.find((x) => x.currency === currency)?.priceCents;
    return { price: start === undefined ? '' : plain(start), rate: String((was?.rateBps ?? usualRateBps(rec.serviceType)) / 100), share: String((commission?.shareBps ?? v.brokerShareBps) / 100), due: commission?.dueYmd ?? '' };
  });
  const [ymd, setYmd] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const price = readNumber(f.price); const rate = readNumber(f.rate); const share = readNumber(f.share);
  const good = !!price && !!rate && rate >= 0.01 && rate <= 100 && share !== null && share <= 100;
  const next = good ? { priceCents: toMinorUnits(price, currency), rateBps: Math.round(rate * 100), shareBps: Math.round(share * 100) } : null;
  const saved = !!was && !!next && next.priceCents === was.amountCents && next.rateBps === was.rateBps && next.shareBps === (commission?.shareBps ?? v.brokerShareBps) && f.due === (commission?.dueYmd ?? '');
  const sums = editable ? (next ? commissionSums(next.priceCents, next.rateBps, next.shareBps) : null) : dealCommission(rec, v.brokerShareBps);
  if (!editable && !sums) return null;
  const broker = v.staff.find((s) => s.uid === rec.assigneeUid)?.label || o.broker;
  const at = { recordId: rec.id, revision: rec.revision };
  const save = () => next && run.run('commission', () => adapter.own({
    command: 'setCommission', ...at, priceCents: next.priceCents, rateBps: next.rateBps, ...(pays ? { shareBps: next.shareBps } : {}), dueYmd: f.due || null,
  }));
  const mark = (yes: boolean) => run.run('received', () => adapter.own({ command: 'markCommission', ...at, received: yes, ...(yes && ymd ? { ymd } : {}) }));
  const makeInvoice = () => run.run('invoice', () => adapter.own({ command: 'invoiceCommission', recordId: rec.id }));
  const box = (k: keyof typeof f, label: string, type = 'text') => <Field id={`deal-${k}`} label={label}><Input id={`deal-${k}`} type={type} inputMode={type === 'text' ? 'decimal' : undefined} value={f[k]} data-testid={`deal-${k}`} onChange={set(k)} /></Field>;
  return (
    <Section title={o.commission} testId="deal-commission" action={received ? <Badge tone="done">{o.received}</Badge> : was ? <Badge tone="action">{o.notReceived}</Badge> : undefined}>
      <div className="pt-stack tight">
        {editable ? (<>
          {box('price', `${o.agreedPrice} (${currency})`)}
          <div className="pt-two">{box('rate', o.rate)}{pays ? box('share', o.share) : null}</div>
          {box('due', o.due, 'date')}
        </>) : null}
        {sums ? (
          <dl className="re-sums">
            {editable ? null : <div><dt>{o.agreedPrice}</dt><dd><bdi>{money(sums.priceCents, currency, locale)}</bdi></dd></div>}
            <div className="total"><dt>{fill(o.commissionLine, { rate: sums.rateBps / 100 })}</dt><dd data-testid="deal-total"><bdi>{money(sums.commissionCents, currency, locale)}</bdi></dd></div>
            <div><dt>{fill(o.brokerLine, { name: broker, share: sums.shareBps / 100 })}</dt><dd data-testid="deal-broker"><bdi>{money(sums.brokerCents, currency, locale)}</bdi></dd></div>
            <div><dt>{o.agency}</dt><dd data-testid="deal-agency"><bdi>{money(sums.agencyCents, currency, locale)}</bdi></dd></div>
          </dl>
        ) : <p className="pt-field-error">{o.bad}</p>}
        {editable && !saved ? <Button size="sm" variant="outline" disabled={!next || !!run.busy} data-testid="deal-commission-save" onClick={() => void save()}>{run.busy === 'commission' ? w.office.item.saving : o.save}</Button> : null}
        {editable && saved && pays && snapledger ? <Button size="sm" wide disabled={!!run.busy} data-testid="deal-invoice-make" onClick={() => void makeInvoice()}>{run.busy === 'invoice' ? w.office.item.working : l.makeInvoice}</Button> : null}
        {editable && saved && pays ? (
          <div className="pt-stack tight">
            <Field id="deal-ymd" label={fill(o.receivedOn, { date: '' }).trim()}><Input id="deal-ymd" type="date" value={ymd} data-testid="deal-received-day" onChange={(e) => setYmd(e.target.value)} /></Field>
            <Button size="sm" wide disabled={!!run.busy} data-testid="deal-received" onClick={() => void mark(true)}>{run.busy === 'received' ? w.office.item.working : o.mark}</Button>
          </div>
        ) : null}
        {invoice ? (
          <dl className="re-sums" data-testid="deal-invoice">
            <div><dt>{invoice.number ? fill(l.invoice, { number: invoice.number }) : l.invoiceNoNumber}</dt><dd><Badge tone={invoice.paid ? 'done' : invoice.state === 'failed' ? 'bad' : 'action'}>{invoice.paid ? l.paid : invoice.state === 'failed' ? l.invoiceFailed : l.unpaid}</Badge></dd></div>
            <div><dt>{l.vat}</dt><dd data-testid="deal-invoice-vat"><bdi>{money(invoice.vatCents, currency, locale)}</bdi></dd></div>
            <div className="total"><dt>{l.total}</dt><dd data-testid="deal-invoice-total"><bdi>{money(invoice.totalCents, currency, locale)}</bdi></dd></div>
          </dl>
        ) : null}
        {invoice?.state === 'failed' && pays ? <Button size="sm" variant="outline" disabled={!!run.busy} data-testid="deal-invoice-retry" onClick={() => void makeInvoice()}>{l.again}</Button> : null}
        {invoice && pays ? <OpenButton label={l.open} /> : null}
        {received ? <p className="pt-small" style={{ margin: 0 }} data-testid="deal-received-on">{fill(o.receivedOn, { date: crmDay(received.ymd, locale) })}{pays && rec.status !== 'cancelled' && !invoice ? <> · <button type="button" className="pt-linkbtn" disabled={!!run.busy} onClick={() => void mark(false)}>{o.unmark}</button></> : null}</p> : null}
        <ActionError error={run.error} actions={['commission', 'received', 'invoice']} />
        {was && pays && !snapledger ? <p className="pt-small" style={{ margin: 0 }} data-testid="deal-connect">{o.connect}</p> : null}
      </div>
    </Section>
  );
}
