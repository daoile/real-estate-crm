// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** One form for a viewing, a question, a valuation and a plain message. Posts to /api/enquiry → the agency's CRM. */
import { useEffect, useRef, useState } from 'react';
import type { Locale, Words } from '@/lib/i18n';

/** What a message without a listing is about, as the brokers read it. */
const TOPICS = { sell: 'Selling a property', let: 'Letting a property' } as const;

type Field = 'name' | 'email' | 'message' | 'address';

export function EnquiryForm({ locale, w, kind, homeRef, currency }: { locale: Locale; w: Words['form']; kind: 'home' | 'sell' | 'general'; homeRef?: string; currency?: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [wrong, setWrong] = useState<Partial<Record<Field, string>>>({});
  const [problem, setProblem] = useState('');
  const shown = useRef(0);
  const done = useRef<HTMLDivElement>(null);
  // Before the page can take the answer itself nothing is sent: a browser would put the fields in the address.
  const [ready, setReady] = useState(false);
  useEffect(() => { shown.current = Date.now(); setReady(true); }, []);
  useEffect(() => { if (state === 'sent') done.current?.focus(); }, [state]);

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const v = (k: string) => String(d.get(k) ?? '').trim();
    const bad: Partial<Record<Field, string>> = {};
    if (!v('name')) bad.name = w.missing;
    if (!v('email') && !v('phone')) bad.email = w.needContact; else if (v('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email'))) bad.email = w.badEmail;
    if (kind === 'sell' ? !v('address') : !v('message')) bad[kind === 'sell' ? 'address' : 'message'] = w.missing;
    setWrong(bad);
    setProblem('');
    const first = Object.keys(bad)[0];
    if (first) { (e.currentTarget.elements.namedItem(first) as HTMLElement | null)?.focus(); return; }
    // The details the brokers read, one to a line under the message.
    const details = [[w.address, v('address')], [w.day, v('day')], [currency ? `${w.budget} (${currency})` : w.budget, v('budget')]].filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`);
    const topic = kind === 'sell' ? TOPICS[v('want') === 'let' ? 'let' : 'sell'] : '';
    setState('sending');
    try {
      const res = await fetch('/api/enquiry', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: v('name'), email: v('email'), phone: v('phone'), ...(homeRef ? { item: homeRef } : {}), message: [topic, v('message'), ...details].filter(Boolean).join('\n'),
          page: window.location.pathname, locale, website: v('website'), elapsedMs: Date.now() - shown.current,
        }),
      });
      if (res.ok) { setState('sent'); return; }
      setProblem(res.status === 429 ? w.rate : w.failed);
    } catch { setProblem(w.failed); }
    setState('idle');
  }

  if (state === 'sent') {
    return (
      <div className="sent" ref={done} tabIndex={-1} role="status" data-testid="enquiry-sent">
        <h3>{w.sentTitle}</h3><p>{w.sentBody}</p>
        <p className="acts"><button type="button" className="btn line" onClick={() => { shown.current = Date.now(); setState('idle'); }}>{w.again}</button></p>
      </div>
    );
  }
  const input = (name: string, label: string, o: { type?: string; optional?: boolean; auto?: string; area?: boolean; value?: string } = {}) => {
    const err = wrong[name as Field];
    const props = { name, id: `f-${name}`, 'aria-invalid': !!err, 'aria-describedby': err ? `e-${name}` : undefined, autoComplete: o.auto, defaultValue: o.value };
    return (
      <p className="field"><label htmlFor={`f-${name}`}>{label}{o.optional ? <i> ({w.optional})</i> : null}</label>
        {o.area ? <textarea rows={4} maxLength={2000} {...props} /> : <input type={o.type ?? 'text'} maxLength={200} {...props} />}
        {err ? <span className="err" id={`e-${name}`}>{err}</span> : null}</p>
    );
  };
  return (
    <form className="form" method="post" onSubmit={send} noValidate data-testid="enquiry-form">
      {input('name', w.name, { auto: 'name' })}
      {input('email', w.email, { type: 'email', auto: 'email' })}
      {input('phone', w.phone, { type: 'tel', auto: 'tel' })}
      <p className="note">{w.either}</p>
      {kind === 'sell' ? (<>
        <fieldset><legend>{w.want}</legend><label><input type="radio" name="want" value="sell" defaultChecked /> {w.sell}</label><label><input type="radio" name="want" value="let" /> {w.let}</label></fieldset>
        {input('address', w.address)}
      </>) : null}
      {kind === 'home' ? (<>{input('day', w.day, { type: 'date', optional: true })}{input('budget', currency ? `${w.budget} (${currency})` : w.budget, { optional: true })}</>) : null}
      {input('message', w.message, { area: true, optional: kind === 'sell', value: homeRef ? w.viewMessage.replace('{ref}', homeRef) : undefined })}
      <p className="hp" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></p>
      <p className="note">{w.privacy}</p>
      {problem ? <p className="err" role="alert">{problem}</p> : null}
      <button type="submit" className="btn" disabled={!ready || state === 'sending'}>{state === 'sending' ? w.sending : w.send}</button>
    </form>
  );
}
