// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** Every home the agency has, as the website shows it or not yet: photo, price, status, who asked. */
import { useMemo, useState } from 'react';
import { useCrmCatalogue } from '@snapledger/crm-ui-core';
import { Badge, Empty, Field, Input, Link, LinkButton, OfficeHead, OfficeLoadFailed, OfficeLoading, Select, useOfficeHost } from '@snapledger/crm-ui-core/office';
import { fill } from '@/lib/i18n';
import { areaKey, KINDS, said } from '@/lib/home';
import { areaOf, inShort, plain, price, shownAs } from './homeRow';
import { useAgency } from './Shell';

const STATUSES = ['live', 'hidden', 'draft', 'reserved', 'closed'] as const;

export function Listings() {
  const { adapter, uid, locale, w } = useAgency();
  const { href } = useOfficeHost();
  const o = w.office.list;
  const s = useCrmCatalogue({ uid, adapter });
  const [kind, setKind] = useState('');
  const [f, setF] = useState({ area: '', beds: '', max: '', status: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const wanted = useMemo(() => s.items.filter((x) => (!f.area || areaKey({ en: areaOf(x, 'en') }) === f.area) && (!f.status || shownAs(x).id === f.status) && (!Number(f.max) || plain(x.priceCents, x.currency) <= Number(f.max))
    && (!f.beds || (typeof x.values.bedrooms === 'number' && (f.beds === '4' ? x.values.bedrooms >= 4 : x.values.bedrooms === Number(f.beds)))))
    .sort((a, b) => b.ref.localeCompare(a.ref)), [s.items, f]);
  const areas = useMemo(() => [...new Map(s.items.map((x) => [areaKey({ en: areaOf(x, 'en') }), areaOf(x, locale)] as const).filter(([k]) => k))].sort((a, b) => a[1].localeCompare(b[1], locale)), [s.items, locale]);
  const of = (k: string) => (k ? wanted.filter((x) => x.values.kind === k) : wanted);
  const rows = of(kind);
  return (
    <div className="pt-stack" data-testid="listings">
      <OfficeHead title={o.title} lead={o.lead} action={s.canEdit ? <LinkButton size="sm" href={href('/office/listings/new')} data-testid="listing-new">{o.add}</LinkButton> : undefined} />
      {s.loading ? <OfficeLoading /> : s.loadFailed ? <OfficeLoadFailed onRetry={() => void s.refresh()} /> : s.items.length === 0 ? <div className="pt-card flat"><Empty big title={o.empty} /></div> : (
        <div>
          <div className="office-filters" role="tablist">{['', ...KINDS].map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} data-testid={`listings-${k || 'all'}`} onClick={() => setKind(k)}>{k ? w.kinds[k as keyof typeof w.kinds] : o.all} <span className="n">{of(k).length}</span></button>
          ))}</div>
          <div className="re-find">
            <Field id="l-area" label={o.area}><Select id="l-area" value={f.area} onChange={set('area')}><option value="">{o.anyArea}</option>{areas.map(([k, name]) => <option key={k} value={k}>{name}</option>)}</Select></Field>
            <Field id="l-beds" label={o.beds}><Select id="l-beds" value={f.beds} onChange={set('beds')}><option value="">{o.anyBeds}</option><option value="0">{w.home.studio}</option>{['1', '2', '3'].map((n) => <option key={n}>{n}</option>)}<option value="4">{fill(w.find.more, { n: 4 })}</option></Select></Field>
            <Field id="l-max" label={o.upTo}><Input id="l-max" inputMode="numeric" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value.replace(/[^\d]/g, '') })} /></Field>
            <Field id="l-status" label={o.status}><Select id="l-status" value={f.status} data-testid="listings-status" onChange={set('status')}><option value="">{o.anyStatus}</option>{STATUSES.map((x) => <option key={x} value={x}>{w.office.status[x]}</option>)}</Select></Field>
          </div>
          {rows.length === 0 ? <Empty title={o.none} /> : (
            <div className="re-cards">{rows.map((x) => {
              const as = shownAs(x);
              return (
                <Link key={x.ref} className="re-card" href={href(`/office/listings/${x.ref}`)} data-testid={`listing-${x.ref}`} data-status={as.id}>
                  <span className="re-photo">{x.photos[0] ? <img src={x.photos[0].url} alt="" loading="lazy" /> : null}<Badge tone={as.tone}>{w.office.status[as.id]}</Badge></span>
                  <b><bdi>{price(x.priceCents, x.currency, locale)}</bdi></b>
                  <span className="re-name">{said(x.title, locale)}</span>
                  <span className="pt-small">{inShort(w, locale, x)}{x.asked ? ` · ${fill(o.asked, { n: x.asked })}` : ''}</span>
                </Link>
              );
            })}</div>
          )}
        </div>
      )}
    </div>
  );
}
