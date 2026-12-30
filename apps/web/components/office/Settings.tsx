// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** The agency's name and look, its words and money, its team, where its data is, and everybody's own password. */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { Agency } from '@daoile/property';
import type { CatalogueText } from '@snapledger/crm-core';
import { crmKeys, crmReadState, useCrmRunner } from '@snapledger/crm-ui-core';
import { ActionError, Button, Field, Input, OfficeDialog, OfficeHead, OfficeLoadFailed, OfficeLoading, Section, Textarea } from '@snapledger/crm-ui-core/office';
import { fill, LOCALE_NAMES, LOCALES, type Locale } from '@/lib/i18n';
import { Kept, OpenButton } from './Connect';
import { readNumber } from './ListingForm';
import { useAgency } from './Shell';
import { Team } from './Team';

export function Settings() {
  const { adapter, uid, owner, role, w, snapledger } = useAgency();
  const manages = owner || role === 'owner';
  const q = useQuery({ queryKey: [...crmKeys.all(uid), 'agency'], queryFn: () => adapter.agency(), enabled: manages });
  const { data, loading, loadFailed } = crmReadState(q);
  return (
    <div className="pt-stack" data-testid="settings">
      <OfficeHead title={w.office.settings.title} />
      {manages ? (loading ? <OfficeLoading /> : loadFailed || !data ? <OfficeLoadFailed onRetry={() => void q.refetch()} /> : (<>
        <AgencyForm key={data.agency.updatedAtIso} agency={data.agency} />
        <Logo agency={data.agency} />
        {data.agency.sampleRefs?.length && !snapledger ? <Samples n={data.agency.sampleRefs.length} /> : null}
        {snapledger ? <Section title={w.office.team.title} testId="team-there"><p>{w.link.team}</p><OpenButton label={w.link.open} /></Section> : <Team />}
        <Kept />
      </>)) : null}
      {snapledger ? null : <MyPassword />}
    </div>
  );
}

const TEXTS = ['headline', 'intro', 'about'] as const;
function AgencyForm({ agency }: { agency: Agency }) {
  const { adapter, uid, w } = useAgency();
  const o = w.office.settings;
  const router = useRouter();
  const run = useCrmRunner(uid);
  const [f, setF] = useState({
    name: agency.name, colour: agency.colour, phone: agency.phone ?? '', whatsapp: agency.whatsapp ?? '', email: agency.email ?? '', address: agency.address ?? '',
    currency: agency.currency, timeZone: agency.timeZone, callingCode: agency.callingCode, share: String(agency.brokerShareBps / 100),
  });
  const [texts, setTexts] = useState<Record<(typeof TEXTS)[number], Partial<CatalogueText>>>({ headline: agency.headline ?? {}, intro: agency.intro ?? {}, about: agency.about ?? {} });
  const [lang, setLang] = useState<Locale>('en');
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setSaved(false); setF({ ...f, [k]: e.target.value }); };
  const share = readNumber(f.share);
  const badShare = share === null || share > 100;
  const save = async () => {
    if (badShare || !f.name.trim()) return;
    const { share: _s, ...rest } = f;
    const done = await run.run('agency', () => adapter.own({ command: 'saveAgency', ...rest, currency: f.currency.trim().toUpperCase(), ...texts, brokerShareBps: Math.round(share! * 100) }));
    // The name and the colour are the page's own: it is drawn again.
    if (done !== null) { setSaved(true); router.refresh(); }
  };
  const box = (k: keyof typeof f, label: string, more: React.ComponentProps<typeof Input> & { hint?: string; error?: string } = {}) => {
    const { hint, error, ...rest } = more;
    return <Field id={`a-${k}`} label={label} hint={hint} error={error}><Input id={`a-${k}`} value={f[k]} invalid={!!error} data-testid={`agency-${k}`} onChange={set(k)} {...rest} /></Field>;
  };
  return (
    <form className="pt-stack" noValidate data-testid="agency-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Section title={o.agency}><div className="re-form">
        {box('name', o.name, { maxLength: 120, error: f.name.trim() ? undefined : w.office.item.required })}
        {box('colour', o.colour, { type: 'color', className: 're-colour' })}
        {box('phone', o.phone, { type: 'tel', dir: 'ltr' })}{box('whatsapp', o.whatsapp, { type: 'tel', dir: 'ltr' })}
        {box('email', o.email, { type: 'email', dir: 'ltr' })}
        <Field id="a-address" label={o.address}><Textarea id="a-address" rows={2} maxLength={400} dir="auto" value={f.address} onChange={set('address')} /></Field>
      </div></Section>
      <Section title={o.words}>
        <div className="pt-seg office-seg" role="group">{LOCALES.map((l) => <button key={l} type="button" lang={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{LOCALE_NAMES[l]}</button>)}</div>
        <p className="pt-small">{o.wordsHint}</p>
        <div className="re-form">{TEXTS.map((k) => (
          <Field key={k} id={`a-${k}`} label={`${o[k]} · ${LOCALE_NAMES[lang]}`} className="full"><Textarea id={`a-${k}`} rows={k === 'about' ? 6 : 2} maxLength={4000} dir="auto" lang={lang} value={texts[k][lang] ?? ''} data-testid={`agency-${k}`}
            onChange={(e) => { setSaved(false); setTexts({ ...texts, [k]: { ...texts[k], [lang]: e.target.value } }); }} /></Field>
        ))}</div>
      </Section>
      <Section title={o.money}><div className="re-form">
        {box('currency', o.currency, { dir: 'ltr', maxLength: 3, hint: o.currencyHint })}
        <Field id="a-timeZone" label={o.timeZone}><Input id="a-timeZone" dir="ltr" list="time-zones" value={f.timeZone} onChange={set('timeZone')} /><datalist id="time-zones">{Intl.supportedValuesOf('timeZone').map((z) => <option key={z} value={z} />)}</datalist></Field>
        {box('callingCode', o.callingCode, { dir: 'ltr', inputMode: 'numeric', maxLength: 4 })}
        {box('share', o.share, { inputMode: 'decimal', error: badShare ? w.office.item.badNumber : undefined })}
      </div></Section>
      <ActionError error={run.error} actions="agency" />
      <div className="office-actions"><Button type="submit" disabled={!!run.busy} data-testid="agency-save">{run.busy ? w.office.item.saving : o.save}</Button>{saved ? <span className="pt-small" role="status">{o.saved}</span> : null}</div>
    </form>
  );
}

function Logo({ agency }: { agency: Agency }) {
  const { adapter, uid, w } = useAgency();
  const o = w.office.settings;
  const router = useRouter();
  const run = useCrmRunner(uid);
  const act = async (call: () => Promise<unknown>) => { if (await run.run('logo', call) !== null) router.refresh(); };
  return (
    <Section title={o.logo} testId="agency-logo">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small file of the agency's own */}
      {agency.logo ? <img className="re-logo" src={`/brand/logo?v=${agency.logo.version}`} alt={agency.name} /> : null}
      <p className="pt-small">{o.logoHint}</p>
      <div className="office-actions">
        <label className="pt-btn sm outline">{run.busy ? w.office.item.working : o.choose}<input className="re-file" type="file" accept="image/png,image/jpeg,image/webp" disabled={!!run.busy} data-testid="logo-file" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) void act(() => adapter.uploadLogo(x)); }} /></label>
        {agency.logo ? <Button size="sm" variant="quiet" disabled={!!run.busy} onClick={() => void act(() => adapter.own({ command: 'removeLogo' }))}>{o.removeLogo}</Button> : null}
      </div>
      <ActionError error={run.error} actions="logo" />
    </Section>
  );
}

function Samples({ n }: { n: number }) {
  const { adapter, uid, w } = useAgency();
  const o = w.office.settings;
  const run = useCrmRunner(uid);
  const [sure, setSure] = useState(false);
  return (
    <Section title={o.samples} testId="samples">
      <p>{fill(o.samplesBody, { n })}</p>
      <Button size="sm" variant="outline" data-testid="samples-remove" onClick={() => setSure(true)}>{o.samplesRemove}</Button>
      <OfficeDialog open={sure} onClose={() => setSure(false)} title={o.samplesRemove} testId="samples-sure"
        footer={<><Button size="sm" variant="danger" disabled={!!run.busy} data-testid="samples-sure-yes" onClick={() => void run.run('samples', () => adapter.own({ command: 'removeSamples' })).then((x) => { if (x !== null) setSure(false); })}>{run.busy ? w.office.item.working : o.samplesRemove}</Button><Button size="sm" variant="quiet" onClick={() => setSure(false)}>{w.office.item.cancel}</Button></>}>
        <p>{o.samplesSure}</p><ActionError error={run.error} actions="samples" />
      </OfficeDialog>
    </Section>
  );
}

function MyPassword() {
  const { w } = useAgency();
  const o = w.office.settings;
  const [f, setF] = useState({ now: '', next: '' });
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'wrong' | 'failed'>('idle');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setState('idle'); setF({ ...f, [k]: e.target.value }); };
  const save = async () => {
    setState('busy');
    const res = await fetch('/api/auth/change-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ currentPassword: f.now, newPassword: f.next, revokeOtherSessions: true }) }).catch(() => null);
    if (res?.ok) { setF({ now: '', next: '' }); setState('saved'); } else setState(res?.status === 400 || res?.status === 401 ? 'wrong' : 'failed');
  };
  return (
    <Section title={o.myPassword} testId="my-password">
      <form className="pt-stack tight" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="pt-two">
          <Field id="p-now" label={o.oldPassword}><Input id="p-now" type="password" autoComplete="current-password" value={f.now} onChange={set('now')} /></Field>
          <Field id="p-next" label={o.newPassword} hint={w.door.passwordHint}><Input id="p-next" type="password" autoComplete="new-password" value={f.next} onChange={set('next')} /></Field>
        </div>
        {state === 'wrong' || state === 'failed' ? <p className="pt-field-error" role="alert">{state === 'wrong' ? w.door.passwordWrong : w.door.refused.failed}</p> : null}
        <div className="office-actions"><Button type="submit" size="sm" variant="outline" disabled={state === 'busy' || !f.now || f.next.length < 10}>{o.changePassword}</Button>{state === 'saved' ? <span className="pt-small" role="status">{o.saved}</span> : null}</div>
      </form>
    </Section>
  );
}
