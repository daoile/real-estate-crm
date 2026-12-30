// SPDX-License-Identifier: AGPL-3.0-or-later
import Image from 'next/image';
import Link from 'next/link';
import { areasOf, BEDS, priceSteps, type Filters } from '@/lib/filters';
import { homePath, KINDS, said, type Home } from '@/lib/home';
import { bedroomsLabel, fill, num, priceLabel, words, type Locale } from '@/lib/i18n';

export function HomeCard({ x, locale, wide }: { x: Home; locale: Locale; wide?: boolean }) {
  const w = words(locale);
  return (
    <Link className={wide ? 'card wide' : 'card'} href={homePath(locale, x.ref)} data-testid={`home-${x.ref}`}>
      <span className="card-photo">{x.photos[0] ? <Image src={x.photos[0]} alt="" fill sizes={wide ? '(max-width: 800px) 100vw, 60vw' : '(max-width: 640px) 100vw, (max-width: 1000px) 50vw, 33vw'} /> : null}</span>
      <b><bdi>{priceLabel(w, x)}</bdi></b>
      <span className="card-title" dir="auto">{said(x.title, locale)}</span>
      <span className="card-meta">{[said(x.area, locale), x.kind === 'commercial' ? w.kinds.commercial : bedroomsLabel(w, x.bedrooms), fill(w.listing.sqft, { n: num(x.sqft) })].join(' · ')}</span>
      {x.sample ? <small>{w.home.sample}</small> : null}
    </Link>
  );
}

/** The search: an ordinary GET form, so an address holds what was asked for and it works before any script runs. */
export function Finder({ locale, all, f = {}, bar }: { locale: Locale; all: readonly Home[]; f?: Filters; bar?: boolean }) {
  const w = words(locale);
  const steps = priceSteps(all.filter((h) => (f.kind === 'rent') === (h.kind === 'rent')));
  const currency = all[0]?.currency ?? '';
  return (
    <form className={bar ? 'find bar' : 'find'} action={`/${locale}/homes`} data-testid="finder">
      <label><span>{w.find.area}</span><select name="area" defaultValue={f.area ?? ''}><option value="">{w.find.any}</option>{areasOf(all).map((a) => <option key={a.key} value={a.key}>{said(a.name, locale)}</option>)}</select></label>
      <label><span>{w.find.bedrooms}</span><select name="beds" defaultValue={f.beds ?? ''}><option value="">{w.find.any}</option>{BEDS.map((b) => <option key={b} value={b}>{b === '0' ? w.home.studio : b === '4' ? fill(w.find.more, { n: 4 }) : b}</option>)}</select></label>
      <label><span>{w.find.upTo}</span><select name="max" defaultValue={f.max ?? ''}><option value="">{w.find.noLimit}</option>{[...new Set([...steps, ...(f.max ? [f.max] : [])])].sort((a, b) => a - b).map((p) => <option key={p} value={p}>{currency} {num(p)}</option>)}</select></label>
      <label><span>{w.find.kind}</span><select name="kind" defaultValue={f.kind ?? ''}><option value="">{w.find.any}</option>{KINDS.map((k) => <option key={k} value={k}>{w.kinds[k]}</option>)}</select></label>
      <button type="submit">{w.find.go}</button>
    </form>
  );
}
