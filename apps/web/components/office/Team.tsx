// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** Who works here. The owner hands every link over themself: this CRM sends no e-mail. */
import { useState } from 'react';
import { CRM_ASSIGNABLE_ROLES, type CrmAssignableRole } from '@snapledger/crm-core';
import { crmDay, staffRoleHelp, staffRoleLabel, useCrmRunner, useCrmTeam } from '@snapledger/crm-ui-core';
import { ActionError, Badge, Button, Field, Input, OfficeDialog, OfficeLoadFailed, OfficeLoading, Section, Select } from '@snapledger/crm-ui-core/office';
import { fill } from '@/lib/i18n';
import type { AgencyTeam } from '@/lib/office';
import type { OwnCommand } from '@/server/commands';
import { useAgency } from './Shell';

interface Handed { text: string; url: string }
function CopyLink({ link }: { link: Handed }) {
  const o = useAgency().w.office.team;
  const [copied, setCopied] = useState(false);
  return (
    <div data-testid="team-link"><p className="pt-small" style={{ margin: 0 }}>{link.text}</p>
      <div className="re-link"><Input readOnly dir="ltr" value={link.url} aria-label={o.copy} data-testid="team-link-url" onFocus={(e) => e.target.select()} />
        <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true), () => undefined)}>{copied ? o.copied : o.copy}</Button></div></div>
  );
}

export function Team() {
  const { adapter, uid, t, locale, w } = useAgency();
  const o = w.office.team;
  const s = useCrmTeam<AgencyTeam>({ uid, adapter });
  const own = useCrmRunner(uid);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<CrmAssignableRole>('case_officer');
  const [link, setLink] = useState<Handed | null>(null);
  const [sure, setSure] = useState<{ what: 'suspend' | 'remove'; uid: string; name: string } | null>(null);
  if (s.loading) return <OfficeLoading />;
  if (s.loadFailed || !s.view) return <OfficeLoadFailed onRetry={() => void s.refresh()} />;
  const team = s.view;
  const busy = !!s.busy || !!own.busy;
  const invited = (sent: { url: string } | null, to: string) => { if (sent) setLink({ url: sent.url, text: fill(o.linkReady, { email: to }) }); return !!sent; };
  const mine = (command: Extract<OwnCommand, { loginUid: string }>['command'], loginUid: string) => own.run(`${command}:${loginUid}`, () => adapter.own<{ url?: string }>({ command, loginUid }));
  const roles = CRM_ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{staffRoleLabel(t, r)}</option>);
  const confirm = async () => {
    if (!sure) return;
    const done = sure.what === 'suspend' ? await mine('teamSuspend', sure.uid) : await s.remove(sure.uid);
    if (done !== null) setSure(null);
  };
  return (
    <Section title={o.title} testId="team">
      <p className="pt-small" style={{ marginTop: 0 }}>{o.lead}</p>
      <ul className="re-people">
        {team.members.map((m) => {
          const name = m.role === 'owner' ? team.ownerName : m.label || m.email || m.uid;
          return (
            <li key={m.uid} data-testid={`member-${m.email ?? 'owner'}`} data-suspended={m.suspended ? 'true' : undefined}>
              <span className="who"><b>{name}</b>{m.email && m.email !== name ? <small dir="ltr">{m.email}</small> : null}</span>
              {m.role === 'owner' ? <Badge tone="plain">{staffRoleLabel(t, 'owner')}</Badge> : (<>
                {m.suspended ? <><Badge tone="bad">{o.suspended}</Badge><Button size="sm" variant="outline" disabled={busy} data-testid="member-back" onClick={() => void mine('teamLetBackIn', m.uid)}>{o.letBackIn}</Button></> : (<>
                  <Select aria-label={o.role} style={{ width: 'auto' }} value={m.role} disabled={busy} data-testid="member-role" onChange={(e) => void s.setRole(m.uid, e.target.value as CrmAssignableRole)}>{roles}</Select>
                  <Button size="sm" variant="quiet" disabled={busy} data-testid="member-password" onClick={async () => { const x = await mine('teamPasswordLink', m.uid); if (x?.url) setLink({ url: x.url, text: fill(o.passwordReady, { name }) }); }}>{o.passwordLink}</Button>
                  <Button size="sm" variant="quiet" disabled={busy} data-testid="member-suspend" onClick={() => setSure({ what: 'suspend', uid: m.uid, name })}>{o.suspend}</Button>
                </>)}
                <Button size="sm" variant="quiet" disabled={busy} data-testid="member-remove" onClick={() => setSure({ what: 'remove', uid: m.uid, name })}>{o.remove}</Button>
              </>)}
            </li>
          );
        })}
        {team.invites.map((i) => (
          <li key={i.id} data-testid={`invite-${i.email}`}>
            <span className="who"><b dir="ltr">{i.email}</b><small>{staffRoleLabel(t, i.role)} · {i.expired ? o.over : fill(o.until, { date: crmDay(i.expiresAtIso, locale) })}</small></span><Badge tone="review">{o.waiting}</Badge>
            <Button size="sm" variant="quiet" disabled={busy} onClick={async () => { invited(await s.resend(i.id), i.email); }}>{o.again}</Button>
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => void s.cancelInvite(i.id)}>{o.withdraw}</Button>
          </li>
        ))}
      </ul>
      <form className="pt-stack tight" style={{ marginTop: 18 }} noValidate data-testid="team-invite" onSubmit={async (e) => { e.preventDefault(); const to = email.trim(); if (invited(await s.invite(to, role, locale), to)) setEmail(''); }}>
        <p className="pt-card-title" style={{ margin: 0 }}>{o.invite}</p>
        <div className="pt-two">
          <Field id="team-email" label={o.email}><Input id="team-email" type="email" dir="ltr" value={email} data-testid="team-email" onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field id="team-role" label={o.role} hint={staffRoleHelp(t, role)}><Select id="team-role" value={role} data-testid="team-role" onChange={(e) => setRole(e.target.value as CrmAssignableRole)}>{roles}</Select></Field>
        </div>
        <div className="office-actions"><Button type="submit" size="sm" disabled={busy || !email.trim()} data-testid="team-invite-send">{o.make}</Button></div>
      </form>
      {link ? <CopyLink key={link.url} link={link} /> : null}
      {sure ? null : <><ActionError error={s.error} actions={s.error ? [s.error.action] : []} /><ActionError error={own.error} actions={own.error ? [own.error.action] : []} /></>}
      <OfficeDialog open={!!sure} onClose={() => setSure(null)} title={sure ? (sure.what === 'suspend' ? o.suspend : o.remove) : ''} testId="team-sure"
        footer={<><Button size="sm" variant="danger" disabled={busy} data-testid="team-sure-yes" onClick={() => void confirm()}>{sure?.what === 'suspend' ? o.suspend : o.remove}</Button><Button size="sm" variant="quiet" onClick={() => setSure(null)}>{w.office.item.cancel}</Button></>}>
        {sure ? <p>{fill(sure.what === 'suspend' ? o.sureSuspend : o.sureRemove, { name: sure.name })}</p> : null}
        <ActionError error={s.error ?? own.error} actions={[(s.error ?? own.error)?.action ?? '']} />
      </OfficeDialog>
    </Section>
  );
}
