'use client';
/**
 * One record: the step dots and where it stands, the actions this person may take now, the trade's own parts (`slots`), then
 * Steps · Documents · Messages · Timeline. What a host adds (people, a money side) comes as `parts`: more actions with their
 * dialogs, facts in the head, tabs, the side column. The hook decides, the page draws. On a phone the side column stacks under
 * the main one and every row of buttons wraps.
 */
import * as React from 'react';
import { Fragment, useState, type ReactNode } from 'react';
import { CRM_UPLOAD_TYPES, type CoreClientDocument, type DocumentRequest, type LocalizedText } from '@snapledger/crm-core';
import {
  authorLabel, coreRecordActions, crmBrings, crmDay, crmMoment, crmPaperName, crmT, crmWord, flagLabel, itemActionLabel, itemActions, itemStateLabel, localized,
  requestStatusLabel, reviewState, staffName, statusLabel, stepName, templateStep, useRecordBase, waitingLabel, type RecordView,
} from '..';
import { Button, Callout, Empty, Field, Icon, Input, Spinner, Textarea, cn } from './ui';
import { ownerUidOf, useOffice } from './context';
import { Link } from './host';
import { ActionError, fileBytes, OfficeLoadFailed, OfficeLoading, Section, StepDots } from './parts';
import { AssignDialog, CancelDialog, ChooseDialog, NO_SUGGESTED_PAPERS, RejectDialog, RequestDocumentsDialog, type SuggestedPapers } from './RecordDialogs';
import { ToneBadge } from './bits';

/** The actions that open a dialog of the page's own; a host's are in `parts.dialogs`; the rest run straight away. */
const CORE_DIALOGS: ReadonlySet<string> = new Set(['reject', 'cancel', 'requestDocuments', 'assign', 'choose']);

/** A link the server minted (a client file): a new tab. */
export const openUrl = (url: string): void => { window.open(url, '_blank', 'noopener'); };

/** The record hook, whatever a host's own adds to it. */
export type CoreRecord<V extends RecordView = RecordView> = Omit<ReturnType<typeof useRecordBase<V, CoreClientDocument>>, 'runner' | 'runOnRecord' | 'revision' | 'stepId'>;
type ViewOf<R> = R extends { view: infer V } ? NonNullable<V> : never;

/** What a trade adds to a record: across the top (the home's photo, the drawing), in the main column (the materials), at the
 *  head of the side one (the commission). */
export interface RecordSlots<R, V> {
  /** The trade's own button for finishing the step in progress; it stands where "Complete" would. Null: "Complete" itself. */
  finish?: (r: R, v: V) => ReactNode;
  top?: (r: R, v: V) => ReactNode;
  main?: (r: R, v: V) => ReactNode;
  side?: (r: R, v: V) => ReactNode;
}
export interface RecordTab { key: string; label: string; testId?: string; /** The tab it stands behind. */ after: 'steps' | 'documents'; content: ReactNode }
export interface RecordParts {
  /** The actions offered, in their order (none said: the core's own). */
  actions?: readonly string[];
  dialogs?: Readonly<Record<string, (at: { open: boolean; onClose: () => void }) => ReactNode>>;
  /** Entries of the head's list of facts. */
  facts?: ReactNode;
  /** Callouts above the trade's main part. */
  notes?: ReactNode;
  tabs?: readonly RecordTab[];
  /** Under the trade's part of the side column. */
  aside?: ReactNode;
  /** What the template calls the papers, and those to ask for on the step in progress. */
  papers?: ReadonlyArray<{ id: string; names: LocalizedText }>;
  suggested?: SuggestedPapers;
  personName?: (id: string | undefined) => string;
}
const NOTHING: RecordParts = {};

/** A record of a firm with nothing added but its trade's own parts. */
export function RecordPage({ recordId, slots }: { recordId: string; slots?: RecordSlots<CoreRecord, RecordView> }) {
  const { adapter, uid } = useOffice();
  return <RecordScreen r={useRecordBase<RecordView, CoreClientDocument>({ uid, adapter, recordId })} slots={slots} />;
}

export function RecordScreen<R extends CoreRecord>({ r, slots, parts }: { r: R; slots?: RecordSlots<R, ViewOf<R>>; parts?: (r: R, v: ViewOf<R>) => RecordParts }) {
  const { t, locale, hrefs, supportName } = useOffice();
  const [dialog, setDialog] = useState<string | null>(null);
  const [tab, setTab] = useState('steps');
  const [text, setText] = useState('');
  const [itemReason, setItemReason] = useState<Record<string, string>>({});
  const [docType, setDocType] = useState('');
  const owner = crmT(t, 'owner');

  const shell = (body: ReactNode) => (
    <div className="pt-stack office-rec" data-testid="crm-record">
      <div>
        <Link href={hrefs.workbench} className="pt-btn quiet sm office-rec-back" data-testid="crm-back">
          <span aria-hidden="true" className="office-rec-back-arrow">←</span> {crmT(t, 'site.back')}
        </Link>
      </div>
      {body}
    </div>
  );
  if (r.loading) return shell(<OfficeLoading />);
  if (r.loadFailed || !r.view || !r.record) {
    return shell(r.loadFailed ? <OfficeLoadFailed onRetry={() => void r.refresh()} /> : <Empty big title={crmT(t, 'record.notFound')} />);
  }

  const v = r.view as ViewOf<R> & RecordView;
  const rec = v.record;
  const step = r.step;
  const p = parts?.(r, v) ?? NOTHING;
  const tStep = templateStep(v.service, step?.stepId);
  const label = (stepId: string) => stepName(v, stepId, locale);
  const ownerUid = ownerUidOf(v.staff);
  const nameOf = (u: string) => staffName(v.staff, u, ownerUid, owner);
  const actions: readonly string[] = p.actions ?? coreRecordActions(v);
  const review = reviewState(rec, v.viewer);
  const choiceName = step?.choice ? localized(tStep?.customerChoice?.find((c) => c.id === step.choice)?.names, locale) : '';
  const personName = (id?: string) => (id ? p.personName?.(id) ?? '' : '');
  const docName = (id: string) => v.documents.find((d) => d.id === id)?.fileName ?? id;
  const canEdit = v.viewer.permissions.includes('crm.edit');

  const runDirect = (a: string) => {
    if (a === 'complete') return r.complete();
    if (a === 'approve') return r.approve();
    if (a === 'skip') return r.skip();
    if (a === 'confirmExternal') return r.confirmExternal();
    return null;
  };
  const barActions = actions.filter((a) => a !== 'message');

  const fileLink = (id: string) => (
    <button key={id} type="button" className="pt-linkbtn office-rec-file" disabled={r.busy === `doc:${id}`}
      onClick={async () => { const url = await r.openDocument(id); if (url) openUrl(url); }} data-testid={`crm-doc-open-${id}`}>
      {r.busy === `doc:${id}` ? <Spinner /> : <Icon name="doc" />}
      <span>{docName(id)}</span>
    </button>
  );

  const requestCard = (q: DocumentRequest) => (
    <div key={q.id} className="office-rec-box pt-stack tight" data-testid={`crm-request-${q.id}`}>
      <div className="office-rec-split">
        <div>
          <p className="office-rec-p office-rec-strong">{requestStatusLabel(t, q.status)}</p>
          <p className="pt-small office-rec-p">{crmDay(q.createdAtIso, locale)}{q.dueIso ? ` · ${crmT(t, 'requests.due', { date: crmDay(q.dueIso, locale) })}` : ''}</p>
          {q.note ? <p className="office-rec-p office-rec-pre">{q.note}</p> : null}
        </div>
        {(q.status === 'open' || q.status === 'submitted') && canEdit ? (
          <Button variant="quiet" size="sm" disabled={r.busy === `request:${q.id}`} onClick={() => void r.cancelRequest(q.id)} data-testid={`crm-request-cancel-${q.id}`}>
            {r.busy === `request:${q.id}` ? crmT(t, 'working') : crmT(t, 'requests.cancel')}
          </Button>
        ) : null}
      </div>
      <ActionError error={r.error} actions={`request:${q.id}`} />
      {q.items.map((it) => {
        const key = `item:${q.id}:${it.id}`;
        const acts = itemActions(it, v.viewer);
        const reason = itemReason[key] ?? '';
        return (
          <div key={it.id} className="office-rec-item pt-stack tight" data-testid={`crm-item-${it.id}`}>
            <div className="office-rec-split">
              <div>
                <span className="office-rec-strong">{it.name}</span>
                {it.personId ? <span className="pt-small office-rec-person">{personName(it.personId)}</span> : null}
                {it.note ? <p className="pt-small office-rec-p">{it.note}</p> : null}
              </div>
              <ToneBadge tone={it.state === 'approved' ? 'success' : it.state === 'rejected' ? 'destructive' : it.state === 'submitted' ? 'warning' : 'secondary'} state={it.state}>
                {itemStateLabel(t, it.state)}
              </ToneBadge>
            </div>
            {it.documentIds.length ? <div className="pt-row office-rec-wrap">{it.documentIds.map(fileLink)}</div> : null}
            {it.rejectionReason ? <p className="office-rec-p office-rec-bad">{it.rejectionReason}</p> : null}
            {acts.length ? (
              <div className="pt-row office-rec-wrap">
                {acts.includes('reject') ? (
                  <Input className="office-rec-reason" placeholder={crmT(t, 'requests.rejectReason')} aria-label={crmT(t, 'requests.rejectReason')} value={reason} maxLength={1000}
                    onChange={(e) => { const x = e.target.value; setItemReason((m) => ({ ...m, [key]: x })); }} data-testid={`crm-item-reason-${it.id}`} />
                ) : null}
                {acts.map((a) => (
                  <Button key={a} size="sm" variant={a === 'approve' ? 'primary' : 'outline'} disabled={r.busy === key || (a === 'reject' && !reason.trim())}
                    data-testid={`crm-item-${a}-${it.id}`}
                    onClick={() => void (a === 'close' ? r.closeItem(q.id, it.id) : r.reviewItem(q.id, it.id, a === 'approve' ? 'approved' : 'rejected', itemReason[key]))}>
                    {r.busy === key ? crmT(t, 'working') : itemActionLabel(t, a)}
                  </Button>
                ))}
              </div>
            ) : null}
            <ActionError error={r.error} actions={key} />
          </div>
        );
      })}
    </div>
  );

  // The customer's own page and what they write there come with the trades that have a client portal.
  const portal = crmBrings(v.viewer, 'client_portal');
  const more = (after: RecordTab['after']) => (p.tabs ?? []).filter((x) => x.after === after);
  const tabs: Array<{ key: string; label: string; testId?: string }> = [
    { key: 'steps', label: crmT(t, 'record.tabs.steps') },
    ...more('steps'),
    { key: 'documents', label: `${crmT(t, 'record.tabs.documents')} (${v.documents.length})`, testId: 'crm-tab-documents' },
    ...more('documents'),
    ...(portal ? [{ key: 'messages', label: `${crmT(t, 'record.tabs.messages')} (${v.messages.length})`, testId: 'crm-tab-messages' }] : []),
    { key: 'timeline', label: crmT(t, 'record.tabs.timeline') },
  ];

  return shell(
    <>
      <header className="office-rec-head pt-stack tight">
        <div className="pt-row office-rec-wrap">
          <h1 className="office-rec-h1">
            <Link href={hrefs.customer(v.customer.id)}>{v.customer.name}</Link>
            <span className="pt-muted"> · {localized(v.service.names, locale)}</span>
          </h1>
          <ToneBadge tone={rec.status === 'completed' ? 'success' : rec.status === 'cancelled' ? 'secondary' : 'default'} testId="crm-record-status">{statusLabel(t, rec.status)}</ToneBadge>
          {rec.flags.map((f) => <ToneBadge key={f} tone="warning">{flagLabel(t, f)}</ToneBadge>)}
        </div>
        <StepDots steps={rec.steps} label={label} />
        <p className="pt-small office-rec-p">{rec.steps.map((s) => label(s.stepId)).join(' · ')}</p>
        <dl className="office-rec-facts">
          <div><dt>{crmT(t, 'record.currentStep')}</dt><dd data-testid="crm-current-step">{step ? label(step.stepId) : rec.status === 'completed' ? crmT(t, 'record.allDone') : '—'}</dd></div>
          <div><dt>{crmT(t, 'record.waitingFor')}</dt><dd data-testid="crm-waiting-on">{waitingLabel(t, rec.waitingOn)}</dd></div>
          <div><dt>{crmT(t, 'record.assignee')}</dt><dd>{rec.assigneeUid ? nameOf(rec.assigneeUid) : crmT(t, 'record.unassigned')}</dd></div>
          {p.facts}
        </dl>
      </header>

      {slots?.top?.(r, v)}
      {rec.rejection ? <Callout tone="warn" data-testid="crm-rejected">{crmT(t, 'record.rejected', { reason: rec.rejection.reason })}</Callout> : null}
      {review ? (
        <Callout tone="info" data-testid="crm-review-state">
          {crmT(t, 'record.review', { given: review.given, needed: review.needed })}
          {review.byMe ? ` — ${crmT(t, 'record.reviewByMe')}` : ''}
        </Callout>
      ) : null}
      {tStep?.customerChoice?.length ? <p className="office-rec-p">{step?.choice ? crmT(t, 'record.choice', { choice: choiceName }) : crmT(t, 'record.choicePending')}</p> : null}

      <div className="pt-grid office-rec-grid">
        <div className="pt-stack">
          {barActions.length ? (
            <Section title={crmT(t, 'record.actions')} testId="crm-record-actions">
              <div className="pt-row office-rec-wrap">
                {barActions.map((a) => {
                  const own = a === 'complete' ? slots?.finish?.(r, v) : null;
                  if (own) return <Fragment key={a}>{own}</Fragment>;
                  const d = CORE_DIALOGS.has(a) || p.dialogs?.[a];
                  const working = r.busy === a;
                  return (
                    <Button key={a} size="sm" variant={a === 'complete' || a === 'approve' ? 'primary' : a === 'cancel' ? 'quiet' : 'outline'}
                      disabled={!!r.busy && !d} data-testid={`crm-action-${a}`}
                      onClick={() => { r.clearError(); if (d) setDialog(a); else void runDirect(a); }}>
                      {working ? <Spinner /> : null}
                      {working ? crmT(t, 'working') : crmWord(t, `actions.${a}`)}
                    </Button>
                  );
                })}
              </div>
              <ActionError error={r.error} actions={['complete', 'approve', 'skip', 'confirmExternal']} />
            </Section>
          ) : null}

          {p.notes}

          {slots?.main?.(r, v)}

          <section className="pt-card flat office-rec-card office-rec-tabs">
            <div className="pt-tabs" role="tablist">
              {tabs.map((x) => (
                <button key={x.key} type="button" role="tab" id={`crm-tab-${x.key}`} aria-selected={tab === x.key} aria-controls={`crm-panel-${x.key}`}
                  data-state={tab === x.key ? 'active' : 'inactive'} data-testid={x.testId} onClick={() => setTab(x.key)}>
                  {x.label}
                </button>
              ))}
            </div>

            <div role="tabpanel" id={`crm-panel-${tab}`} aria-labelledby={`crm-tab-${tab}`} className="pt-stack tight">
              {tab === 'steps' ? (
                <ol className="pt-list">
                  {rec.steps.map((s, i) => (
                    <li key={s.stepId} data-testid={`crm-step-${s.stepId}`}>
                      <span className="grow">{i + 1}. {label(s.stepId)}</span>
                      <span className="pt-small">
                        {crmT(t, `stepState.${s.state}`)}{s.doneAtIso ? ` · ${crmDay(s.doneAtIso, locale)}` : s.startedAtIso ? ` · ${crmDay(s.startedAtIso, locale)}` : ''}
                      </span>
                    </li>
                  ))}
                </ol>
              ) : null}

              {tab === 'documents' ? (
                <>
                  <div className="pt-stack tight">
                    <h3 className="office-rec-h3">{crmT(t, 'requests.title')}</h3>
                    {v.documentRequests.length === 0 ? <p className="pt-small office-rec-p">{crmT(t, 'requests.none')}</p> : v.documentRequests.map(requestCard)}
                  </div>
                  <div className="pt-stack tight">
                    <h3 className="office-rec-h3">{crmT(t, 'documents.title')}</h3>
                    {v.documents.length === 0 ? <p className="pt-small office-rec-p">{crmT(t, 'documents.none')}</p> : (
                      <ul className="office-rec-plain pt-stack tight">
                        {v.documents.map((d) => (
                          <li key={d.id} className="pt-row office-rec-wrap office-rec-doc">
                            {fileLink(d.id)}
                            <span className="pt-small">{crmPaperName(t, d.docType, p.papers ?? [], locale)} · {crmT(t, `documents.uploadedBy.${d.uploadedBy}`)} · {crmDay(d.createdAtIso, locale)}</span>
                            <ActionError error={r.error} actions={`doc:${d.id}`} />
                          </li>
                        ))}
                      </ul>
                    )}
                    {r.canUpload && canEdit ? (
                      <div className="office-rec-upload">
                        <Field id="crm-upload-type" label={crmT(t, 'documents.docType')}>
                          <Input id="crm-upload-type" value={docType} maxLength={60} onChange={(e) => setDocType(e.target.value)} />
                        </Field>
                        <Field id="crm-upload-file" label={r.busy === 'upload' ? crmT(t, 'documents.uploading') : crmT(t, 'documents.upload')}>
                          <Input id="crm-upload-file" type="file" accept={CRM_UPLOAD_TYPES.join(',')} disabled={r.busy === 'upload'} data-testid="crm-upload-file"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (!f) return;
                              const ok = await r.upload({ docType: docType.trim() || 'other', ...(await fileBytes(f)) });
                              if (ok) setDocType('');
                            }} />
                        </Field>
                        {r.busy === 'upload' ? <Spinner /> : null}
                        <ActionError error={r.error} actions="upload" />
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}

              {tab === 'messages' ? (
                <>
                  {v.messages.length === 0 ? <p className="pt-small office-rec-p">{crmT(t, 'messages.none')}</p> : (
                    <ul className="pt-msgs">
                      {v.messages.map((m) => (
                        <li key={m.id} className={cn('office-rec-msg', m.author !== 'customer' && 'mine')} data-testid={`crm-message-${m.id}`}>
                          <div className="pt-msg-who">{authorLabel(t, m.author)} · {crmMoment(m.atIso, locale)}</div>
                          <div className="pt-bubble">{m.text}</div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {actions.includes('message') ? (
                    <div className="pt-stack tight">
                      <Textarea value={text} maxLength={4000} rows={3} placeholder={crmT(t, 'messages.placeholder')} aria-label={crmT(t, 'messages.placeholder')}
                        onChange={(e) => setText(e.target.value)} data-testid="crm-message-text" />
                      <div className="pt-row office-rec-wrap">
                        <Button size="sm" disabled={r.busy === 'message' || !text.trim()} data-testid="crm-message-send"
                          onClick={async () => { const ok = await r.message(text.trim()); if (ok !== null) setText(''); }}>
                          {r.busy === 'message' ? <Spinner /> : <Icon name="mail" />}
                          {r.busy === 'message' ? crmT(t, 'working') : crmT(t, 'actions.message')}
                        </Button>
                        <ActionError error={r.error} actions="message" />
                      </div>
                    </div>
                  ) : null}
                </>
              ) : null}

              {tab === 'timeline' ? (
                <ol className="pt-events">
                  {[...v.events].reverse().map((e) => (
                    <li key={e.id} data-testid={`crm-event-${e.kind}`}>
                      <time className="pt-num" dateTime={e.atIso}>{crmMoment(e.atIso, locale)}</time>
                      <div>
                        {crmWord(t, `timeline.events.${e.kind}`)}{e.stepId ? ` — ${label(e.stepId)}` : ''}
                        {e.by && e.by !== 'system' ? (
                          <small>{crmT(t, 'timeline.by', { name: e.by.startsWith('support:') ? supportName ?? authorLabel(t, 'staff') : nameOf(e.by) || authorLabel(t, 'customer') })}</small>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : null}
              {p.tabs?.find((x) => x.key === tab)?.content}
            </div>
          </section>
        </div>

        <aside className="pt-stack">
          {slots?.side?.(r, v)}
          {p.aside}
        </aside>
      </div>

      <RejectDialog open={dialog === 'reject'} onClose={() => setDialog(null)} busy={r.busy} error={r.error} onSubmit={r.reject} />
      <CancelDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} busy={r.busy} error={r.error} onSubmit={r.cancel} />
      <RequestDocumentsDialog open={dialog === 'requestDocuments'} onClose={() => setDialog(null)} busy={r.busy} error={r.error} suggested={p.suggested ?? NO_SUGGESTED_PAPERS} onSubmit={r.requestDocuments} />
      <AssignDialog open={dialog === 'assign'} onClose={() => setDialog(null)} busy={r.busy} error={r.error}
        staff={v.staff} current={rec.assigneeUid} nameOf={nameOf} onSubmit={r.assign} />
      <ChooseDialog open={dialog === 'choose'} onClose={() => setDialog(null)} busy={r.busy} error={r.error}
        choices={tStep?.customerChoice ?? []} current={step?.choice} onSubmit={r.choose} />
      {Object.entries(p.dialogs ?? {}).map(([key, draw]) => <Fragment key={key}>{draw({ open: dialog === key, onClose: () => setDialog(null) })}</Fragment>)}
    </>,
  );
}
