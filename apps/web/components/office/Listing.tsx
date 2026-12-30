// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** One home: what the website shows of it, what only the team sees, who asked, the viewings and the deals. */
import { useState } from 'react';
import type { CatalogueItemStatus, CatalogueValue, CatalogueField, CrmCatalogueRow } from '@snapledger/crm-core';
import { toMinorUnits } from '@snapledger/crm-core';
import { crmDay, crmMoment, crmT, localized, staffName, useCrmAppointments, useCrmCatalogue, useCrmCatalogueItem, type ItemInput } from '@snapledger/crm-ui-core';
import {
  ActionError, AppointmentDialog, AppointmentRow, BackLink, Badge, Button, Callout, Empty, Field, Input, Link, LinkButton, OfficeHead, OfficeLoadFailed, OfficeLoading, ownerUidOf, Section, useOfficeHost,
  type AppointmentStart,
} from '@snapledger/crm-ui-core/office';
import { fill } from '@/lib/i18n';
import { homePath, said } from '@/lib/home';
import { smallerPhoto } from '@/lib/smallerPhoto';
import { daysTo, inShort, money, price, shownAs } from './homeRow';
import { ListingForm, readNumber } from './ListingForm';
import { useAgency } from './Shell';

const SOON_DAYS = 14;

export function NewListing() {
  const { adapter, uid, w, currency } = useAgency();
  const { href, push } = useOfficeHost();
  const o = w.office.item;
  const s = useCrmCatalogue({ uid, adapter });
  const catalogue = s.view?.catalogues[0];
  return (
    <div className="pt-stack">
      <BackLink href={href('/office/listings')} label={o.back} />
      <OfficeHead title={o.newTitle} lead={o.newLead} />
      {s.loading ? <OfficeLoading /> : s.loadFailed || !catalogue ? <OfficeLoadFailed onRetry={() => void s.refresh()} /> : (
        <ListingForm catalogue={catalogue} currency={currency} staff={s.view!.staff} me={s.view!.viewer.actorUid} busy={s.busy === 'item:new'} error={s.error} onCancel={() => push(href('/office/listings'))}
          onSave={async (x) => { const made = await s.add(x); if (made) push(href(`/office/listings/${made.ref}`)); }} />
      )}
    </div>
  );
}

export function Listing({ itemRef }: { itemRef: string }) {
  const { adapter, uid, t, hrefs, locale, w } = useAgency();
  const { href } = useOfficeHost();
  const o = w.office.item;
  const s = useCrmCatalogueItem({ uid, adapter, itemRef });
  const a = useCrmAppointments({ uid, adapter });
  const [editing, setEditing] = useState(false);
  const [booking, setBooking] = useState<AppointmentStart | null>(null);
  const shell = (body: React.ReactNode) => <div className="pt-stack" data-testid="listing"><BackLink href={href('/office/listings')} label={o.back} />{body}</div>;
  if (s.loading) return shell(<OfficeLoading />);
  if (s.loadFailed) return shell(<OfficeLoadFailed onRetry={() => void s.refresh()} />);
  if (!s.view || !s.item) return shell(<Empty big title={o.notFound} />);

  const { view: v, item: x } = s;
  const as = shownAs(x);
  const name = (f: string) => localized(v.catalogue.fields.find((y) => y.id === f)?.names, locale) || f;
  const title = said(x.title, locale);
  const put = (status: CatalogueItemStatus) => s.setStatus(status);
  const say = (f: CatalogueField, value: CatalogueValue | undefined): string => {
    if (value === undefined || value === '') return '—';
    if (f.id === 'kind') return w.kinds[value as keyof typeof w.kinds] ?? String(value);
    if (f.kind === 'money' && typeof value === 'number') return money(value, x.currency, locale);
    if (f.kind === 'date') return crmDay(String(value), locale);
    if (f.kind === 'select') return localized(f.options?.find((y) => y.id === value)?.names, locale) || String(value);
    if (typeof value === 'boolean') return value ? o.yes : o.no;
    return typeof value === 'number' ? value.toLocaleString(locale) : typeof value === 'object' && !Array.isArray(value) ? said(value, locale) : String(value);
  };
  if (editing) {
    return shell(<>
      <OfficeHead title={title} lead={x.ref} />
      <ListingForm catalogue={v.catalogue} item={x} currency={x.currency} staff={v.staff} busy={s.busy === 'save'} error={s.error} onCancel={() => { s.clearError(); setEditing(false); }}
        onSave={async (next) => { if (await s.save(next)) setEditing(false); }} />
    </>);
  }
  const facts = (internal: boolean) => (
    <dl className="re-facts">{v.catalogue.fields.filter((f) => !!f.internal === internal).map((f) => <div key={f.id}><dt>{localized(f.names, locale)}</dt><dd dir="auto">{say(f, x.values[f.id])}</dd></div>)}</dl>
  );
  const permit = typeof x.values.permit_until === 'string' ? x.values.permit_until : null;
  const today = a.view?.today;
  const soon = x.live && permit && today && daysTo(permit, today) <= SOON_DAYS;
  const working = (k: string, label: string) => (s.busy === k ? o.working : label);
  const change = (status: CatalogueItemStatus, label: string, main = false) => (
    <Button size="sm" variant={main ? 'primary' : 'outline'} disabled={!!s.busy} data-testid={`listing-to-${status}`} onClick={() => void put(status)}>{working(`status:${status}`, label)}</Button>
  );
  const owner = ownerUidOf(v.staff);
  return shell(<>
    <OfficeHead title={title} lead={inShort(w, locale, x)} action={s.canEdit ? (
      <div className="office-actions">
        {x.status === 'published' ? null : change('published', o.publish, x.status === 'draft')}
        {x.status === 'published' ? <>{change('draft', o.takeDown)}{change('reserved', o.reserve)}</> : null}
        {x.status === 'reserved' ? change('closed', o.close) : null}
        {x.status === 'closed' ? change('draft', o.reopen) : null}
        <Button size="sm" variant="outline" data-testid="listing-edit" onClick={() => { s.clearError(); setEditing(true); }}>{o.edit}</Button>
      </div>
    ) : undefined} />
    <div className="office-actions"><span data-testid="listing-status" data-status={as.id}><Badge tone={as.tone}>{w.office.status[as.id]}</Badge></span>
      {x.live ? <a className="pt-link" href={homePath(locale, x.ref)} target="_blank" rel="noopener" data-testid="listing-website">{o.website} ↗</a> : null}</div>
    <ActionError error={s.error} actions={['status:published', 'status:draft', 'status:reserved', 'status:closed']} />
    {x.blocks.length && (x.status === 'published' || x.status === 'draft') ? (
      <Callout tone="warn" data-testid="listing-blocks"><b>{w.office.blocks.title}</b>{x.blocks.map((b, i) => <p key={i} style={{ margin: 0 }}>{b.reason === 'photos_missing' ? w.office.blocks.photos_missing : fill(w.office.blocks[b.reason], { field: name(b.fieldId) })}</p>)}</Callout>
    ) : soon ? <Callout tone="warn" data-testid="listing-permit-soon">{fill(w.office.blocks.soon, { date: crmDay(permit, locale) })}</Callout> : null}
    <div className="pt-grid">
      <div className="pt-stack">
        <Photos s={s} x={x} />
        <Section title={o.facts}>{x.description ? <p dir="auto">{said(x.description, locale)}</p> : null}{facts(false)}</Section>
        <Section title={o.internal} testId="listing-internal">{facts(true)}</Section>
      </div>
      <aside className="pt-stack">
        <Price s={s} x={x} />
        <Section title={o.viewings} action={a.canEdit ? <Button size="sm" variant="quiet" data-testid="listing-book" onClick={() => setBooking({ itemRef: x.ref })}>{o.addViewing}</Button> : undefined} testId="listing-viewings">
          {v.appointments.length ? <ul className="pt-list office-appts">{v.appointments.map((y) => <AppointmentRow key={y.id} a={y} s={a} />)}</ul> : <p className="pt-small">{o.noViewings}</p>}
        </Section>
        <Section title={o.enquiries} testId="listing-enquiries">
          {v.enquiries.length ? <ul className="pt-list">{v.enquiries.map((e) => <li key={e.id}><Link className="office-row-link" href={hrefs.enquiries}><span className="office-row-name">{e.name}</span><small dir="auto" className="office-one-line">{e.message}</small></Link><small>{crmMoment(e.createdAtIso, locale)}</small></li>)}</ul> : <p className="pt-small">{o.noEnquiries}</p>}
        </Section>
        <Section title={o.deals} testId="listing-deals">
          {v.records.length ? <ul className="pt-list">{v.records.map((r) => <li key={r.recordId}><Link className="office-row-link" href={hrefs.record(r.recordId)}><span className="office-row-name">{r.customerName}</span><small>{localized(r.serviceNames, locale)}{r.stepNames ? ` · ${localized(r.stepNames, locale)}` : ''}</small></Link></li>)}</ul> : <p className="pt-small">{o.noDeals}</p>}
        </Section>
        <p className="pt-small">{o.broker}: {x.assigneeUid ? staffName(v.staff, x.assigneeUid, owner, crmT(t, 'owner')) : '—'}</p>
      </aside>
    </div>
    <AppointmentDialog s={a} from={booking} onClose={() => { setBooking(null); void s.refresh(); }} />
  </>);
}

type Item = ReturnType<typeof useCrmCatalogueItem>;

/** The price, changed on the spot; every price it has had stays on record. */
function Price({ s, x }: { s: Item; x: CrmCatalogueRow }) {
  const { locale, w } = useAgency();
  const o = w.office.item;
  const [next, setNext] = useState<string | null>(null);
  const amount = next === null ? null : readNumber(next);
  const save = async () => {
    if (!amount) return;
    const input: ItemInput = { catalogueId: x.catalogueId, title: x.title, ...(x.description ? { description: x.description } : {}), values: x.values, ...(x.assigneeUid ? { assigneeUid: x.assigneeUid } : {}), priceCents: toMinorUnits(amount, x.currency) };
    if (await s.save(input)) setNext(null);
  };
  return (
    <Section title={o.price} testId="listing-price-card" action={s.canEdit && next === null ? <Button size="sm" variant="quiet" data-testid="listing-price-change" onClick={() => setNext('')}>{o.changePrice}</Button> : undefined}>
      <p className="re-price" style={{ margin: 0 }} data-testid="listing-price-now"><bdi>{price(x.priceCents, x.currency, locale)}</bdi></p>
      {next !== null ? (
        <form className="pt-stack tight" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Field id="price-next" label={`${o.newPrice} (${x.currency})`} hint={x.live ? o.priceNote : undefined} error={next && !amount ? o.badNumber : undefined}><Input id="price-next" inputMode="decimal" autoFocus value={next} data-testid="listing-price-next" onChange={(e) => setNext(e.target.value)} /></Field>
          <ActionError error={s.error} actions="save" />
          <div className="office-actions"><Button type="submit" size="sm" disabled={!amount || s.busy === 'save'} data-testid="listing-price-save">{s.busy === 'save' ? o.saving : o.save}</Button><Button size="sm" variant="quiet" onClick={() => { s.clearError(); setNext(null); }}>{o.cancel}</Button></div>
        </form>
      ) : null}
      {x.priceHistory.length > 1 ? <details style={{ marginTop: 12 }}><summary className="pt-small">{o.history}</summary><ul className="pt-list" data-testid="listing-price-history">{[...x.priceHistory].reverse().map((p) => <li key={p.atIso}><span className="grow"><bdi>{price(p.amountCents, p.currency, locale)}</bdi></span><small>{crmDay(p.atIso, locale)}</small></li>)}</ul></details> : null}
    </Section>
  );
}

/** The photos, the cover first. */
function Photos({ s, x }: { s: Item; x: CrmCatalogueRow }) {
  const o = useAgency().w.office.item;
  const [bad, setBad] = useState(false);
  const [reading, setReading] = useState(false);
  const busy = reading || s.busy === 'photos';
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBad(false); setReading(true);
    try {
      const photos = await Promise.all([...files].map(smallerPhoto));
      await s.addPhotos(photos);
    } catch { setBad(true); } finally { setReading(false); }
  };
  const stand = (order: string[]) => s.setPhotos(order);
  const ids = x.photos.map((p) => p.id);
  return (
    <Section title={o.photos} testId="listing-photos" action={s.canEdit && s.canUpload ? (
      <label className="pt-btn sm">{busy ? o.working : o.addPhotos}<input className="re-file" type="file" accept="image/*" multiple disabled={busy} data-testid="listing-photo-add" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} /></label>
    ) : undefined}>
      {bad ? <p className="pt-field-error" role="alert">{o.badPhoto}</p> : null}
      <ActionError error={s.error} actions="photos" />
      {x.photos.length ? <div className="re-shots">{x.photos.map((p, i) => (
        <figure key={p.id}><span className="re-photo"><img src={p.url} alt="" /></span>
          <figcaption>{i === 0 ? <span>{o.cover}</span> : s.canEdit ? <button type="button" className="pt-linkbtn" disabled={busy} onClick={() => void stand([p.id, ...ids.filter((y) => y !== p.id)])}>{o.makeCover}</button> : null}
            {s.canEdit ? <button type="button" className="pt-linkbtn" disabled={busy} onClick={() => void stand(ids.filter((y) => y !== p.id))}>{o.removePhoto}</button> : null}</figcaption></figure>
      ))}</div> : <span className="re-photo" style={{ aspectRatio: '16 / 6' }}>—</span>}
    </Section>
  );
}
