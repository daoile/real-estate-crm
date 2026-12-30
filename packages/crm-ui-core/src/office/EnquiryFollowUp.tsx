'use client';
/**
 * One enquiry as the person who has it works it, made for a phone first: who it is, reach
 * them in one press, say what came of it in one more. Everything here is optional but the press itself.
 */
import * as React from 'react';
import { useState, type ReactNode } from 'react';
import {
  contactWayLabel, crmDay, crmMoment, crmT, enquiryAttentionLabel, enquiryLostLabel, enquiryPhone, enquirySourceLabel, enquiryStageLabel, followUpCommandOf, followUpDraft, nextContactDays,
  staffName, stagesByHand, type EnquiryRow, type FollowUpDraft, type FollowUpView, type TFn, type useCrmEnquiries,
} from '..';
import { enquiryStageOf, formatMoneyAmount, fromMinorUnits, CONTACT_WAYS, ENQUIRY_LOST_REASONS, ENQUIRY_NOTE_MAX } from '@snapledger/crm-core';
import { Badge, Button, cn, Field, Input, LinkButton, Select, Textarea, type BadgeTone } from './ui';
import { ownerUidOf, useOffice } from './context';
import { ActionError, OfficeDialog } from './parts';

type Enquiries = ReturnType<typeof useCrmEnquiries>;
type Change = NonNullable<EnquiryRow['history']>[number];
const TONE: Record<NonNullable<EnquiryRow['attention']>, BadgeTone> = { late: 'bad', overdue: 'bad', waiting: 'action', due: 'action' };

/** One of a few, in one press. */
function Choice<T extends string>({ label, options, value, onPick, testId, name }: { label: string; options: ReadonlyArray<{ id: T; name: string }>; value: T | null; onPick: (v: T) => void; testId: string; name?: string }) {
  return (
    <div className="pt-field" role="group" aria-label={label}>
      <span className="pt-field-label">{label}</span>
      <div className="office-choice" data-testid={testId}>
        {options.map((o) => <button key={o.id} type="button" className={cn('office-chip', value === o.id && 'is-on')} aria-pressed={value === o.id} data-testid={`${testId}-${o.id || 'none'}`} data-name={name} onClick={() => onPick(o.id)}>{o.name}</button>)}
      </div>
    </div>
  );
}

function ResultForm({ e, rules, s, contacted, onDone }: { e: EnquiryRow; rules: FollowUpView; s: Enquiries; contacted: FollowUpDraft['contacted']; onDone: () => void }) {
  const { t, locale } = useOffice();
  const [d, setDraft] = useState(() => followUpDraft(e, contacted, rules, (c) => String(fromMinorUnits(c, rules.currency))));
  const [tried, setTried] = useState(false);
  const edit = (p: Partial<FollowUpDraft>) => setDraft((x) => ({ ...x, ...p }));
  const out = followUpCommandOf(e, d, rules);
  const problem = tried && 'problem' in out ? out.problem : null;
  const days = nextContactDays(rules.today);
  const f = 'enquiries.follow' as const;
  const id = `follow-${e.id}`;
  return (
    <form className="office-note pt-stack tight" data-testid={`crm-enquiry-result-${e.id}`} onSubmit={async (ev) => {
      ev.preventDefault();
      setTried(true);
      if (!('command' in out)) return;
      if ((await s.follow(out.command)) !== null) onDone();
    }}>
      {contacted ? null : <Choice label={crmT(t, `${f}.spoke`)} testId="follow-way" value={d.contacted} onPick={(v) => edit({ contacted: d.contacted === v ? null : v })} options={CONTACT_WAYS.map((w) => ({ id: w, name: contactWayLabel(t, w) }))} />}
      <Choice label={crmT(t, `${f}.where`)} testId="follow-stage" value={d.stage} onPick={(stage) => edit({ stage })} options={stagesByHand(rules).map((x) => ({ id: x, name: enquiryStageLabel(t, x, rules.stages, locale) }))} />
      {d.stage === 'lost' ? (
        <>
          <Choice label={crmT(t, `${f}.why`)} testId="follow-lost" value={d.lostReason} onPick={(lostReason) => edit({ lostReason })} options={ENQUIRY_LOST_REASONS.map((r) => ({ id: r, name: enquiryLostLabel(t, r) }))} />
          {problem === 'lostReason' ? <span className="pt-field-error" role="alert">{crmT(t, 'refusal.enquiry_lost_reason')}</span> : null}
        </>
      ) : (
        <>
          <Choice label={crmT(t, `${f}.next`)} testId="follow-day" value={d.day} onPick={(day) => edit({ day })} options={[...days.map((x) => ({ id: x.ymd, name: crmT(t, `${f}.${x.id}`) })), { id: '', name: crmT(t, `${f}.noDay`) }]} />
          <Input type="date" className="office-day" min={rules.today} value={d.day} invalid={problem === 'day'} aria-label={crmT(t, `${f}.next`)} data-testid="follow-day-other" onChange={(ev) => edit({ day: ev.target.value })} />
        </>
      )}
      {rules.stages.quoted && d.stage === 'quoted' ? (
        <Field id={`${id}-offer`} label={crmT(t, `${f}.offer`, { currency: rules.currency })} invalid={problem === 'offer'}>
          <Input id={`${id}-offer`} inputMode="decimal" dir="ltr" value={d.offer} invalid={problem === 'offer'} data-testid="follow-offer" onChange={(ev) => edit({ offer: ev.target.value })} />
        </Field>
      ) : null}
      <Field id={`${id}-note`} label={crmT(t, `${f}.note`)}>
        <Textarea id={`${id}-note`} rows={2} maxLength={ENQUIRY_NOTE_MAX} dir="auto" value={d.note} data-testid="follow-note" onChange={(ev) => edit({ note: ev.target.value })} />
      </Field>
      <ActionError error={s.error} actions={`follow:${e.id}`} />
      <div className="office-actions end">
        <Button size="sm" variant="quiet" onClick={onDone}>{crmT(t, 'site.cancel')}</Button>
        <Button size="sm" type="submit" disabled={s.busy === `follow:${e.id}`} data-testid={`crm-enquiry-result-save-${e.id}`}>{s.busy === `follow:${e.id}` ? crmT(t, 'working') : crmT(t, 'site.save')}</Button>
      </div>
    </form>
  );
}

/** One line of what happened, in words. */
export function changeText(t: TFn, h: Change, rules: FollowUpView, nameOf: (uid: string) => string, locale: string): string {
  const f = 'enquiries.follow' as const;
  const spoke = h.kind === 'followed_up' && (h.way || h.stage);
  const what = h.kind === 'given' ? (h.toUid ? crmT(t, `${f}.change.given`, { name: nameOf(h.toUid) }) : crmT(t, `${f}.change.released`))
    : h.kind === 'followed_up' && !spoke ? crmT(t, `${f}.change.noted`) : crmT(t, `${f}.change.${h.kind}`);
  return [
    what, h.way && h.kind === 'followed_up' ? contactWayLabel(t, h.way) : '', h.stage ? enquiryStageLabel(t, h.stage, rules.stages, locale) : '', h.lostReason ? enquiryLostLabel(t, h.lostReason) : '',
    h.quoteCents !== undefined ? formatMoneyAmount(h.quoteCents, rules.currency, locale) : '', h.nextContactYmd ? crmT(t, `${f}.nextOn`, { date: crmDay(h.nextContactYmd, locale) }) : '', h.note ?? '',
  ].filter(Boolean).join(' · ');
}

export function EnquiryFollowUpCard({ e, s, rules, extra }: { e: EnquiryRow; s: Enquiries; rules: FollowUpView; extra?: (e: EnquiryRow) => ReactNode }) {
  const { t, locale, hrefs } = useOffice();
  const [asking, setAsking] = useState<{ contacted: FollowUpDraft['contacted'] } | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const f = 'enquiries.follow' as const;
  const open = e.state === 'open';
  const stage = enquiryStageOf(e);
  const phone = enquiryPhone(e);
  const firm = ownerUidOf(rules.team);
  const nameOf = (uid: string) => staffName(rules.team, uid, firm, crmT(t, 'owner'));
  const me = s.view?.viewer.actorUid;
  const mine = e.ownerUid === me;
  const contacts = [e.phone, e.email, e.frontDesk?.contact].filter((x, i, all) => x && all.indexOf(x) === i);
  // Reached: the wait stops at once, and what came of it is asked while they are still on the page.
  const reach = (way: 'whatsapp' | 'call') => { setAsking({ contacted: way }); void s.contacted(e.id, way); };
  const canTake = !e.ownerUid && !!me && rules.team.some((x) => x.uid === me);
  const canGive = s.canGiveOut || mine;
  const giving = s.busy === `give:${e.id}`;
  return (
    <article className="pt-card flat pt-stack tight" data-testid={`crm-enquiry-${e.id}`} data-stage={stage} data-attention={e.attention}>
      <div>
        <div className="office-enquiry-head">
          <h3>{e.name}{e.company ? <span className="pt-muted"> · {e.company}</span> : null}</h3>
          <div className="office-actions">
            {e.attention ? <Badge tone={TONE[e.attention]}>{enquiryAttentionLabel(t, e.attention)}</Badge> : null}
            <Badge tone={stage === 'won' ? 'done' : stage === 'lost' ? 'draft' : 'review'}>{enquiryStageLabel(t, stage, rules.stages, locale)}</Badge>
          </div>
        </div>
        <p className="pt-small" style={{ margin: 0 }}>
          {enquirySourceLabel(t, e.source)} · {crmMoment(e.createdAtIso, locale)}
          {contacts.map((c) => <React.Fragment key={c}> · <bdi className="office-contact" dir="ltr">{c}</bdi></React.Fragment>)}
        </p>
        <p className="pt-small" style={{ margin: 0 }}>
          <span data-testid={`crm-enquiry-owner-${e.id}`}>{e.ownerUid ? crmT(t, `${f}.with`, { name: nameOf(e.ownerUid) }) : crmT(t, `${f}.unowned`)}</span>
          {open && e.nextContactYmd ? <> · {crmT(t, `${f}.nextOn`, { date: crmDay(e.nextContactYmd, locale) })}</> : null}
          {e.quoteCents !== undefined ? <> · {crmT(t, `${f}.offered`, { amount: formatMoneyAmount(e.quoteCents, rules.currency, locale) })}</> : null}
          {e.lostReason ? <> · {enquiryLostLabel(t, e.lostReason)}</> : null}
        </p>
      </div>
      {e.interests?.length ? <div className="office-actions">{e.interests.map((i) => <Badge key={i} tone="plain">{i}</Badge>)}</div> : null}
      {e.message ? <p className="office-enquiry-message" dir="auto">{e.message}</p> : null}
      {e.asks?.map((a) => (
        <div key={a.atIso} className="office-replies"><div>
          <p className="pt-small">{crmT(t, `${f}.again`, { date: crmMoment(a.atIso, locale) })}</p>
          <p dir="auto">{[...(a.interests ?? []), a.message].join(' · ')}</p>
        </div></div>
      ))}
      {e.frontDesk ? <div className="office-note"><p className="pt-card-title">{crmT(t, 'enquiries.frontDesk')}</p><p dir="auto">{e.frontDesk.summary}</p></div> : null}
      {e.replies.length ? (
        <div className="office-replies">
          <p className="pt-card-title">{crmT(t, 'enquiries.replies')}</p>
          {e.replies.map((r) => <div key={r.id}><p className="pt-small">{crmMoment(r.atIso, locale)}</p><p dir="auto">{r.text}</p></div>)}
        </div>
      ) : null}
      {s.canEdit && e.state !== 'converted' ? (
        <>
          {asking ? <ResultForm key={asking.contacted ?? 'none'} e={e} rules={rules} s={s} contacted={asking.contacted} onDone={() => setAsking(null)} /> : (
            <div className="office-actions office-reach">
              {phone?.whatsapp ? <a className="button sm" href={phone.whatsapp} target="_blank" rel="noopener noreferrer" data-testid={`crm-enquiry-whatsapp-${e.id}`} onClick={() => reach('whatsapp')}>{contactWayLabel(t, 'whatsapp')}</a> : null}
              {phone ? <a className="pt-btn sm" href={phone.tel} data-testid={`crm-enquiry-call-${e.id}`} onClick={() => reach('call')}>{contactWayLabel(t, 'call')}</a> : null}
              {e.email && open ? <Button size="sm" variant="outline" aria-expanded={reply !== null} data-testid={`crm-enquiry-email-${e.id}`} onClick={() => setReply(reply === null ? '' : null)}>{contactWayLabel(t, 'email')}</Button> : null}
              {open ? extra?.(e) : null}
              <Button size="sm" variant="outline" data-testid={`crm-enquiry-result-open-${e.id}`} onClick={() => { s.clearError(); setAsking({ contacted: null }); }}>{crmT(t, `${f}.result`)}</Button>
              {open ? <LinkButton href={hrefs.newApplication({ enquiryId: e.id })} size="sm" variant="outline" data-testid={`crm-enquiry-to-application-${e.id}`}>{crmT(t, 'enquiries.toApplication')}</LinkButton> : null}
            </div>
          )}
          {reply !== null && e.email && open ? (
            <div className="pt-stack tight">
              <Textarea rows={3} value={reply} dir="auto" placeholder={crmT(t, 'enquiries.replyPlaceholder', { email: e.email })} aria-label={crmT(t, 'enquiries.replySend')} data-testid={`crm-enquiry-reply-${e.id}`} onChange={(x) => setReply(x.target.value)} />
              <ActionError error={s.error} actions={`reply:${e.id}`} />
              <div className="office-actions"><Button size="sm" disabled={!reply.trim() || s.busy === `reply:${e.id}`} data-testid={`crm-enquiry-send-${e.id}`} onClick={async () => { if ((await s.reply(e.id, reply.trim())) !== null) setReply(null); }}>{s.busy === `reply:${e.id}` ? crmT(t, 'working') : crmT(t, 'enquiries.replySend')}</Button></div>
            </div>
          ) : null}
          {open && !asking && (canTake || canGive) ? (
            <div className="office-actions">
              {canTake ? <Button size="sm" variant="quiet" disabled={giving} data-testid={`crm-enquiry-take-${e.id}`} onClick={() => void s.give(e.id, me!)}>{crmT(t, `${f}.take`)}</Button> : null}
              {canGive ? (
                <Select className="office-give" value={e.ownerUid ?? ''} disabled={giving} aria-label={crmT(t, `${f}.give`)} data-testid={`crm-enquiry-give-${e.id}`} onChange={(x) => void s.give(e.id, x.target.value || null)}>
                  {s.canGiveOut || !e.ownerUid ? <option value="">{crmT(t, `${f}.noOne`)}</option> : null}
                  {rules.team.map((m) => <option key={m.uid} value={m.uid}>{nameOf(m.uid)}</option>)}
                </Select>
              ) : null}
            </div>
          ) : null}
          <ActionError error={s.error} actions={asking ? [`give:${e.id}`] : [`give:${e.id}`, `follow:${e.id}`]} />
        </>
      ) : null}
      {e.history && e.history.length > 1 ? (
        <details className="office-earlier">
          <summary>{crmT(t, `${f}.history`)}</summary>
          <ul className="pt-list">{[...e.history].reverse().map((h, i) => <li key={`${h.atIso}-${i}`}><span className="grow" dir="auto">{changeText(t, h, rules, nameOf, locale)}{h.byUid ? <small className="pt-muted"> · {nameOf(h.byUid)}</small> : null}</span><small>{crmMoment(h.atIso, locale)}</small></li>)}</ul>
        </details>
      ) : null}
    </article>
  );
}

/** Somebody called or came by. */
export function AddEnquiryDialog({ s, open, onClose }: { s: Enquiries; open: boolean; onClose: () => void }) {
  const { t } = useOffice();
  return <OfficeDialog open={open} onClose={onClose} testId="crm-enquiry-add-dialog" title={crmT(t, 'enquiries.follow.add')}><AddForm s={s} onDone={onClose} /></OfficeDialog>;
}
function AddForm({ s, onDone }: { s: Enquiries; onDone: () => void }) {
  const { t } = useOffice();
  const [d, setD] = useState({ name: '', phone: '', email: '', message: '' });
  const f = 'enquiries.follow' as const;
  const ready = !!d.name.trim() && !!(d.phone.trim() || d.email.trim());
  const field = (k: 'name' | 'phone' | 'email', label: string, type: string) => (
    <Field id={`enquiry-add-${k}`} label={label}><Input id={`enquiry-add-${k}`} type={type} value={d[k]} maxLength={k === 'phone' ? 40 : 120} dir={k === 'name' ? 'auto' : 'ltr'} required={k === 'name'} data-testid={`crm-enquiry-add-${k}`} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></Field>
  );
  return (
    <form className="pt-stack tight" onSubmit={async (e) => {
      e.preventDefault();
      if (!ready) return;
      const out = await s.add({ name: d.name.trim(), ...(d.phone.trim() ? { phone: d.phone.trim() } : {}), ...(d.email.trim() ? { email: d.email.trim() } : {}), ...(d.message.trim() ? { message: d.message.trim() } : {}) });
      if (out !== null) onDone();
    }}>
      <p className="pt-small" style={{ margin: 0 }}>{crmT(t, `${f}.addHint`)}</p>
      {field('name', crmT(t, `${f}.name`), 'text')}
      {field('phone', crmT(t, `${f}.phone`), 'tel')}
      {field('email', crmT(t, `${f}.email`), 'email')}
      <Field id="enquiry-add-message" label={crmT(t, `${f}.asked`)}><Textarea id="enquiry-add-message" rows={3} maxLength={3000} dir="auto" value={d.message} data-testid="crm-enquiry-add-message" onChange={(e) => setD({ ...d, message: e.target.value })} /></Field>
      <ActionError error={s.error} actions="add" />
      <div className="office-actions end"><Button type="submit" disabled={!ready || s.busy === 'add'} data-testid="crm-enquiry-add-save">{s.busy === 'add' ? crmT(t, 'working') : crmT(t, 'site.save')}</Button></div>
    </form>
  );
}

/** Whoever sees everybody's: whose to look at — and, when somebody left, everything open of theirs to a colleague. */
export function EnquiryPeople({ s, rules, who, onWho }: { s: Enquiries; rules: FollowUpView; who: string; onWho: (uid: string) => void }) {
  const { t } = useOffice();
  const [to, setTo] = useState('');
  const f = 'enquiries.follow' as const;
  const firm = ownerUidOf(rules.team);
  const nameOf = (uid: string) => staffName(rules.team, uid, firm, crmT(t, 'owner'));
  // Somebody who left the team still has theirs until they are given on.
  const gone = [...new Set(s.open.map((e) => e.ownerUid).filter((u): u is string => !!u && !rules.team.some((m) => m.uid === u)))];
  const has = who && who !== 'none' && s.open.some((e) => e.ownerUid === who);
  return (
    <div className="pt-stack tight">
      <Select className="office-give who" value={who} aria-label={crmT(t, `${f}.everyone`)} data-testid="crm-enquiries-who" onChange={(e) => { setTo(''); onWho(e.target.value); }}>
        <option value="">{crmT(t, `${f}.everyone`)}</option>
        <option value="none">{crmT(t, `${f}.noOne`)}</option>
        {[...rules.team.map((m) => m.uid), ...gone].map((u) => <option key={u} value={u}>{nameOf(u)}</option>)}
      </Select>
      {has && s.canGiveOut ? (
        <div className="office-actions">
          <label className="pt-small" htmlFor="enquiries-hand-over">{crmT(t, `${f}.handOverAll`, { name: nameOf(who) })}</label>
          <Select id="enquiries-hand-over" className="office-give" value={to} data-testid="crm-enquiries-handover-to" onChange={(e) => setTo(e.target.value)}>
            <option value="" />
            {rules.team.filter((m) => m.uid !== who).map((m) => <option key={m.uid} value={m.uid}>{nameOf(m.uid)}</option>)}
          </Select>
          <Button size="sm" variant="outline" disabled={!to || s.busy === 'handOver'} data-testid="crm-enquiries-handover" onClick={async () => { if ((await s.handOver(who, to)) !== null) { setTo(''); onWho(''); } }}>{crmT(t, `${f}.handOverDo`)}</Button>
          <ActionError error={s.error} actions="handOver" />
        </div>
      ) : null}
    </div>
  );
}
