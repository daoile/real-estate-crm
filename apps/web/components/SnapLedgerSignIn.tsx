// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** Signing in with a SnapLedger login: the password, and the code from the person's phone when SnapLedger asks for one. */
import { useEffect, useState } from 'react';
import type { Words } from '@/lib/i18n';
import { askLink } from '@/lib/snapledger';

export function SnapLedgerSignIn({ w, form, office, onDone }: { w: Words['link']; form: Words['form']; office?: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(true);
  useEffect(() => setBusy(false), []);
  const [v, setV] = useState({ email: '', password: '', code: '' });
  const [pending, setPending] = useState('');
  const [problem, setProblem] = useState('');
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) { setProblem(form.badEmail); return; }
    setBusy(true); setProblem('');
    try {
      const a = await askLink<{ pending?: string }>({ do: 'signIn', email: v.email, ...(pending ? { pending, code: v.code.trim() } : { password: v.password }) });
      if (a.pending) { setPending(a.pending); setBusy(false); return; }
      onDone();
    } catch (x) { setProblem(whyNot(w, (x as Error).message)); setBusy(false); }
  };
  const box = (k: keyof typeof v, label: string, type: string, auto: string) => (
    <p className={office ? 'pt-field' : 'field'}><label htmlFor={`sl-${k}`}>{label}</label><input id={`sl-${k}`} className={office ? 'pt-input' : undefined} dir="ltr" type={type} autoComplete={auto} maxLength={200} required value={v[k]} data-testid={`link-${k}`} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></p>
  );
  return (
    <form className={office ? 'pt-stack tight' : 'form'} method="post" noValidate onSubmit={(e) => void send(e)} data-testid="link-sign-in">
      {pending ? box('code', w.code, 'text', 'one-time-code') : <>{box('email', form.email, 'email', 'username')}{box('password', w.password, 'password', 'current-password')}</>}
      {problem ? <p className={office ? 'pt-field-error' : 'err'} role="alert" data-testid="link-problem">{problem}</p> : null}
      <p style={{ margin: 0 }}><button type="submit" className={office ? 'pt-btn sm' : 'btn'} disabled={busy || (pending ? !v.code.trim() : !v.email.trim() || !v.password)} data-testid="link-send">{w.signIn}</button></p>
      <p className={office ? 'pt-small' : 'note'}>{w.signInNote}</p>
    </form>
  );
}
export const whyNot = (w: Words['link'], reason: string): string => (w.refused as Record<string, string>)[reason] ?? w.refused.failed;
