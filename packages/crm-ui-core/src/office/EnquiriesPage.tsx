'use client';
/**
 * Enquiries: what people ask on the firm's website and what the team wrote down. Answer by e-mail, open a record from it, or
 * close it — each needs crm.edit; a record never needs an enquiry. A trade whose template says how follows them up here too
 * (`EnquiryFollowUp`): what to do first, whose it is, what came of it. Logic: `useCrmEnquiries`.
 */
import * as React from 'react';
import { useState, type ReactNode } from 'react';
import { crmDay, crmMoment, crmT, enquirySourceLabel, enquiryStateLabel, useCrmEnquiries } from '..';
import type { CrmEnquiry } from '@snapledger/crm-core';
import { Badge, Button, Empty, LinkButton, Textarea } from './ui';
import { useOffice } from './context';
import { AddEnquiryDialog, EnquiryFollowUpCard, EnquiryPeople } from './EnquiryFollowUp';
import { ActionError, OfficeHead, OfficeLoadFailed, OfficeLoading } from './parts';

type Enquiries = ReturnType<typeof useCrmEnquiries>;

/** `extra`: what the trade does with an open enquiry besides answering it (book a viewing). */
export function EnquiriesPage({ extra }: { extra?: (e: CrmEnquiry) => ReactNode } = {}) {
  const { adapter, uid, t, hrefs } = useOffice();
  const s = useCrmEnquiries({ uid, adapter });
  const rules = s.followUp;
  const [picked, setTab] = useState<'todo' | 'open' | 'done' | null>(null);
  const [who, setWho] = useState('');
  const [adding, setAdding] = useState(false);
  const tab = picked ?? (rules ? 'todo' : 'open');
  const of = (rows: Enquiries['open']) => (who ? rows.filter((e) => (who === 'none' ? !e.ownerUid : e.ownerUid === who)) : rows);
  const [todo, open, done] = [of(s.todo), of(s.open), of(s.done)];
  const list = tab === 'todo' ? todo : tab === 'open' ? open : done;

  return (
    <div className="pt-stack" data-testid="crm-enquiries">
      <OfficeHead
        title={crmT(t, 'enquiries.title')}
        lead={crmT(t, rules ? 'enquiries.follow.subtitle' : 'enquiries.subtitle')}
        action={s.canEdit ? (
          <div className="office-actions">
            {rules ? <Button size="sm" variant="outline" data-testid="crm-enquiry-add" onClick={() => { s.clearError(); setAdding(true); }}>{crmT(t, 'enquiries.follow.add')}</Button> : null}
            <LinkButton href={hrefs.newApplication()} size="sm" data-testid="crm-new-application">{crmT(t, 'nav.newApplication')}</LinkButton>
          </div>
        ) : undefined}
      />

      {s.loading ? <OfficeLoading /> : s.loadFailed ? <OfficeLoadFailed onRetry={() => void s.refresh()} /> : (
        <div>
          {rules?.seesAll ? <EnquiryPeople s={s} rules={rules} who={who} onWho={setWho} /> : null}
          <div className="office-filters" role="tablist">
            {rules ? (
              <button type="button" role="tab" aria-selected={tab === 'todo'} data-testid="crm-enquiries-tab-todo" onClick={() => setTab('todo')}>
                {crmT(t, 'enquiries.follow.todo')} <span className="n">{todo.length}</span>
              </button>
            ) : null}
            <button type="button" role="tab" aria-selected={tab === 'open'} data-testid="crm-enquiries-tab-open" onClick={() => setTab('open')}>
              {crmT(t, 'enquiries.open')} <span className="n">{open.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={tab === 'done'} data-testid="crm-enquiries-tab-done" onClick={() => setTab('done')}>
              {crmT(t, 'enquiries.done')} <span className="n">{done.length}</span>
            </button>
          </div>
          {list.length === 0 ? (
            <div className="pt-card flat" data-testid="crm-enquiries-empty"><Empty title={crmT(t, tab === 'todo' ? 'enquiries.follow.nobody' : 'enquiries.empty')} /></div>
          ) : (
            <div className="pt-stack tight" role="tabpanel">
              {list.map((e) => (rules ? <EnquiryFollowUpCard key={e.id} e={e} s={s} rules={rules} extra={extra} /> : <EnquiryCard key={e.id} e={e} s={s} extra={extra} />))}
            </div>
          )}
        </div>
      )}
      {rules ? <AddEnquiryDialog s={s} open={adding} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function EnquiryCard({ e, s, extra }: { e: CrmEnquiry; s: Enquiries; extra?: (e: CrmEnquiry) => ReactNode }) {
  const { t, locale, hrefs } = useOffice();
  const [reply, setReply] = useState('');
  const open = e.state === 'open';
  const contact = [e.email, e.phone, e.frontDesk?.contact].filter(Boolean).join(' · ');
  return (
    <article className="pt-card flat pt-stack tight" data-testid={`crm-enquiry-${e.id}`}>
      <div>
        <div className="office-enquiry-head">
          <h3>{e.name}{e.company ? <span className="pt-muted"> · {e.company}</span> : null}</h3>
          <div className="office-actions">
            <Badge tone="draft">{enquirySourceLabel(t, e.source)}</Badge>
            {!open ? <Badge tone="plain">{enquiryStateLabel(t, e.state)}</Badge> : null}
          </div>
        </div>
        <p className="pt-small" style={{ margin: 0 }}>
          {crmT(t, 'enquiries.received', { date: crmDay(e.createdAtIso, locale) })}
          {contact ? <span className="office-contact" dir="ltr"> · {contact}</span> : null}
        </p>
      </div>
      {e.interests?.length ? (
        <div className="office-actions">
          <span className="pt-small">{crmT(t, 'enquiries.interests')}</span>
          {e.interests.map((i) => <Badge key={i} tone="plain">{i}</Badge>)}
        </div>
      ) : null}
      <p className="office-enquiry-message" dir="auto">{e.message}</p>
      {e.frontDesk ? (
        <div className="office-note">
          <p className="pt-card-title">{crmT(t, 'enquiries.frontDesk')}</p>
          <p dir="auto">{e.frontDesk.summary}</p>
        </div>
      ) : null}
      {e.page ? <p className="pt-small" style={{ margin: 0 }} dir="ltr">{crmT(t, 'enquiries.page', { page: e.page })}</p> : null}
      {e.replies.length ? (
        <div className="office-replies">
          <p className="pt-card-title">{crmT(t, 'enquiries.replies')}</p>
          {e.replies.map((r) => (
            <div key={r.id}>
              <p className="pt-small">{crmMoment(r.atIso, locale)}</p>
              <p dir="auto">{r.text}</p>
            </div>
          ))}
        </div>
      ) : null}
      {open && s.canEdit ? (
        <div className="pt-stack tight">
          {e.email ? (
            <Textarea rows={3} value={reply} placeholder={crmT(t, 'enquiries.replyPlaceholder', { email: e.email })} dir="auto"
              aria-label={crmT(t, 'enquiries.replySend')} data-testid={`crm-enquiry-reply-${e.id}`} onChange={(x) => setReply(x.target.value)} />
          ) : contact ? <p className="pt-small" style={{ margin: 0 }}>{crmT(t, 'enquiries.noEmail', { contact })}</p> : null}
          <ActionError error={s.error} actions={[`reply:${e.id}`, `close:${e.id}`]} />
          <div className="office-actions">
            {e.email ? (
              <Button size="sm" disabled={!reply.trim() || s.busy === `reply:${e.id}`} data-testid={`crm-enquiry-send-${e.id}`}
                onClick={async () => { const ok = await s.reply(e.id, reply.trim()); if (ok !== null) setReply(''); }}>
                {s.busy === `reply:${e.id}` ? crmT(t, 'working') : crmT(t, 'enquiries.replySend')}
              </Button>
            ) : null}
            <LinkButton href={hrefs.newApplication({ enquiryId: e.id })} size="sm" variant="outline" data-testid={`crm-enquiry-to-application-${e.id}`}>
              {crmT(t, 'enquiries.toApplication')}
            </LinkButton>
            {extra?.(e)}
            <Button size="sm" variant="quiet" disabled={s.busy === `close:${e.id}`} data-testid={`crm-enquiry-close-${e.id}`} onClick={() => void s.close(e.id)}>
              {crmT(t, 'enquiries.close')}
            </Button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
