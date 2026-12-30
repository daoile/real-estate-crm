// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** What the agency earns: a line for every deal whose price is agreed, and the same as a file. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { totalsOf, type CommissionRow } from '@daoile/property';
import { crmDay, crmKeys, crmReadState, dayInZone } from '@snapledger/crm-ui-core';
import { Badge, Empty, Link, OfficeHead, OfficeLoadFailed, OfficeLoading } from '@snapledger/crm-ui-core/office';
import { fill } from '@/lib/i18n';
import { money } from './homeRow';
import { useAgency } from './Shell';

const KEEP: Record<'all' | 'open' | 'in', (r: CommissionRow) => boolean> = { all: () => true, open: (r) => !r.receivedYmd, in: (r) => !!r.receivedYmd };

export function Register() {
  const { adapter, uid, locale, w, hrefs } = useAgency();
  const o = w.office.register; const d = w.office.deal;
  const q = useQuery({ queryKey: [...crmKeys.all(uid), 'commissions'], queryFn: () => adapter.commissions() });
  const { data, loading, loadFailed } = crmReadState(q);
  const [at, setAt] = useState<keyof typeof KEEP>('all');
  const all = data?.rows ?? [];
  const rows = all.filter(KEEP[at]);
  const today = data ? dayInZone(new Date().toISOString(), data.timeZone) : '';
  return (
    <div className="pt-stack" data-testid="commissions">
      <OfficeHead title={o.title} lead={o.lead} action={all.length ? <a className="pt-btn sm outline" href="/api/office/commissions.csv" download data-testid="commissions-export">{o.export}</a> : undefined} />
      {loading ? <OfficeLoading /> : loadFailed ? <OfficeLoadFailed onRetry={() => void q.refetch()} /> : all.length === 0 ? <div className="pt-card flat"><Empty big title={o.empty} /></div> : (
        <div>
          <div className="office-filters" role="tablist">{(['all', 'open', 'in'] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={at === k} data-testid={`commissions-${k}`} onClick={() => setAt(k)}>{o[k]} <span className="n">{all.filter(KEEP[k]).length}</span></button>)}</div>
          <div className="re-scroll"><table className="re-table">
            <thead><tr><th>{o.deal}</th><th className="n">{o.price}</th><th className="n">{o.rate}</th><th className="n">{d.commission}</th><th className="n">{d.broker}</th><th className="n">{d.agency}</th><th>{d.due}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.recordId} data-testid={`commission-${r.recordId}`}>
                <td><Link className="pt-strong" href={hrefs.record(r.recordId)}>{r.customerName}</Link><small><bdi>{r.items.join(', ')}</bdi></small></td>
                <td className="n"><bdi>{money(r.priceCents, r.currency, locale)}</bdi></td><td className="n">{r.rateBps / 100}%</td>
                <td className="n"><b><bdi>{money(r.commissionCents, r.currency, locale)}</bdi></b></td>
                <td className="n"><bdi>{money(r.brokerCents, r.currency, locale)}</bdi><small>{r.broker}</small></td><td className="n"><bdi>{money(r.agencyCents, r.currency, locale)}</bdi></td>
                <td>{r.receivedYmd ? <Badge tone="done">{fill(d.receivedOn, { date: crmDay(r.receivedYmd, locale) })}</Badge> : r.dueYmd && r.dueYmd < today ? <Badge tone="bad">{o.overdue} · {crmDay(r.dueYmd, locale)}</Badge> : r.dueYmd ? crmDay(r.dueYmd, locale) : '—'}</td>
              </tr>
            ))}</tbody>
            <tfoot>{totalsOf(rows).map((t) => (
              <tr key={t.currency} data-testid={`commissions-total-${t.currency}`}><td colSpan={3}>{fill(o.total, { currency: t.currency })}</td><td className="n"><b><bdi>{money(t.commissionCents, t.currency, locale)}</bdi></b></td>
                <td className="n"><bdi>{money(t.brokerCents, t.currency, locale)}</bdi></td><td className="n"><bdi>{money(t.agencyCents, t.currency, locale)}</bdi></td>
                <td>{fill(o.of, { received: money(t.receivedCents, t.currency, locale), total: money(t.commissionCents, t.currency, locale) })}</td></tr>
            ))}</tfoot>
          </table></div>
        </div>
      )}
    </div>
  );
}
