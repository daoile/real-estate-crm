// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** The ways in: sign in, set the CRM up, join by invitation, choose a new password. One form, one refusal line. */
import { useEffect, useState } from 'react';
import { officeWords } from '@daoile/property/words';
import { fill, type Locale, type Words } from '@/lib/i18n';

type W = Words['door'];
interface Fields { name?: boolean; email?: boolean; password: 'current' | 'new' }

/** The answer's own reason; `failed` when there is none. */
async function send(path: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const said = (await res.json().catch(() => null)) as { error?: { reason?: string } } | null;
    return said?.error?.reason ?? (res.status === 401 ? 'wrong' : 'failed');
  } catch { return 'failed'; }
}
const told = (w: W, reason: string): string => (reason === 'wrong' ? w.wrong : (w.refused as Record<string, string>)[reason] ?? w.refused.failed);
/** The secret of a link stands behind its #, so that it reaches no server's log. */
const secretOf = (name: string): string => new URLSearchParams(window.location.hash.slice(1)).get(name) ?? '';

function Form({ w, form, fields, action, onSend, testId }: { w: W; form: Words['form']; fields: Fields; action: string; onSend: (v: Record<string, string>) => Promise<string | null>; testId: string }) {
  // Before the page can take the answer itself nothing is sent: a browser would put the fields, the password too, in the address.
  const [busy, setBusy] = useState(true);
  useEffect(() => setBusy(false), []);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const v = Object.fromEntries([...d.entries()].map(([k, x]) => [k, k === 'password' ? String(x) : String(x).trim()]));
    const bad: Record<string, string> = {};
    if (fields.name && !v.name) bad.name = form.missing;
    if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email ?? '')) bad.email = form.badEmail;
    if (!v.password) bad.password = form.missing; else if (fields.password === 'new' && v.password.length < 10) bad.password = w.passwordHint;
    setWrong(bad); setProblem('');
    const first = Object.keys(bad)[0];
    if (first) { (e.currentTarget.elements.namedItem(first) as HTMLElement | null)?.focus(); return; }
    setBusy(true);
    const reason = await onSend(v);
    if (reason) { setProblem(told(w, reason)); setBusy(false); }
  }
  const input = (name: string, label: string, type: string, auto: string, hint?: string) => (
    <p className="field"><label htmlFor={`d-${name}`}>{label}</label>
      <input id={`d-${name}`} name={name} type={type} autoComplete={auto} maxLength={200} aria-invalid={!!wrong[name]} aria-describedby={wrong[name] ? `de-${name}` : undefined} data-testid={`door-${name}`} />
      {wrong[name] ? <span className="err" id={`de-${name}`}>{wrong[name]}</span> : hint ? <span className="note">{hint}</span> : null}</p>
  );
  return (
    <form className="form" method="post" onSubmit={submit} noValidate data-testid={testId}>
      {fields.name ? input('name', form.name, 'text', 'name') : null}
      {fields.email ? input('email', form.email, 'email', 'username') : null}
      {input('password', w.password, 'password', fields.password === 'new' ? 'new-password' : 'current-password', fields.password === 'new' ? w.passwordHint : undefined)}
      {problem ? <p className="err" role="alert" data-testid="door-problem">{problem}</p> : null}
      <button type="submit" className="btn" disabled={busy} data-testid="door-send">{action}</button>
    </form>
  );
}
interface Props { w: W; form: Words['form']; locale: Locale }

/** `next`: a page of the office, checked by the page that draws this. */
export function SignIn({ w, form, next }: Props & { next: string }) {
  return (<>
    <Form w={w} form={form} fields={{ email: true, password: 'current' }} action={w.signIn} testId="sign-in"
      onSend={async (v) => { const no = await send('/api/auth/sign-in/email', { email: v.email, password: v.password }); if (!no) window.location.assign(next); return no; }} />
    <p className="note">{w.forgot}</p>
  </>);
}
export const Setup = ({ w, form, locale }: Props) => (
  <Form w={w} form={form} fields={{ name: true, email: true, password: 'new' }} action={w.setup} testId="setup"
    onSend={async (v) => { const no = await send('/api/setup', v); if (!no) window.location.assign(`/${locale}/office/settings`); return no; }} />
);

export function Join({ w, form, locale, title }: Props & { title: string }) {
  const [at, setAt] = useState<{ email: string; role: string; token: string } | { no: string } | null>(null);
  useEffect(() => {
    const token = secretOf('invitation');
    if (token.length < 10) { setAt({ no: 'invitation_unknown' }); return; }
    void fetch('/api/join/look', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) }).then(async (res) => {
      const said = (await res.json().catch(() => null)) as { email?: string; role?: string; error?: { reason?: string } } | null;
      const t = await officeWords(locale);
      setAt(res.ok && said?.email ? { email: said.email, role: t(`roles.${said.role}`), token } : { no: said?.error?.reason ?? 'failed' });
    }).catch(() => setAt({ no: 'failed' }));
  }, [locale]);
  return (<>
    <h1>{title}</h1>
    {!at ? null : 'no' in at ? <p className="lead" role="alert" data-testid="join-refused">{told(w, at.no)}</p> : (<>
      <p className="lead" data-testid="join-lead">{fill(w.joinLead, { role: at.role, email: at.email })}</p>
      <Form w={w} form={form} fields={{ name: true, password: 'new' }} action={w.join} testId="join"
        onSend={async (v) => { const no = await send('/api/join', { ...v, token: at.token }); if (!no) window.location.assign(`/${locale}/office`); return no; }} />
    </>)}
  </>);
}
export function NewPassword({ w, form, locale }: Props) {
  const [done, setDone] = useState(false);
  if (done) return <p className="lead" role="status" data-testid="password-saved">{w.newDone} <a href={`/${locale}/sign-in`}>{w.signIn}</a></p>;
  return <Form w={w} form={form} fields={{ password: 'new' }} action={w.newSave} testId="new-password"
    onSend={async (v) => { const no = await send('/api/new-password', { password: v.password, token: secretOf('token') || 'no-such-link' }); if (!no) setDone(true); return no; }} />;
}
