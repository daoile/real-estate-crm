'use client';
/**
 * The record page's dialogs: send back with a reason, cancel, request documents, assign, choose for the customer. Each keeps
 * only its own fields; the decision and the call are the record hook's. Every submit button shows its in-flight label and
 * the error sits under the fields.
 */
import * as React from 'react';
import { useState } from 'react';
import type { CrmStaffLabel, LocalizedText } from '@snapledger/crm-core';
import { crmT, localized, type CrmActionError, type DocumentItemInput } from '..';
import { Button, Field, Icon, Input, Select, Textarea } from './ui';
import { useOffice } from './context';
import { ActionError, OfficeDialog } from './parts';

export interface DialogBase { open: boolean; onClose: () => void; busy: string | null; error: CrmActionError | null }

/** Run `reset` as a dialog opens — during render, so the fields never paint stale. */
export function useOpening(open: boolean, reset: () => void): void {
  const [was, setWas] = useState(open);
  if (open !== was) {
    setWas(open);
    if (open) reset();
  }
}

export function useSubmitLabel() {
  const { t } = useOffice();
  return (busy: boolean, label: string) => (busy ? crmT(t, 'working') : label);
}

/** Send back (a reason the customer reads). */
export function RejectDialog({ open, onClose, busy, error, onSubmit }: DialogBase & { onSubmit: (reason: string) => Promise<unknown> }) {
  const { t } = useOffice();
  const label = useSubmitLabel();
  const [reason, setReason] = useState('');
  const working = busy === 'reject';
  return (
    <OfficeDialog open={open} onClose={onClose} title={crmT(t, 'dialogs.rejectTitle')} testId="crm-reject-dialog"
      footer={(
        <Button size="sm" disabled={working || !reason.trim()} data-testid="crm-reject-submit"
          onClick={async () => { const ok = await onSubmit(reason.trim()); if (ok !== null) { setReason(''); onClose(); } }}>
          {label(working, crmT(t, 'actions.reject'))}
        </Button>
      )}>
      <Field id="crm-reject-reason" label={crmT(t, 'dialogs.reasonLabel')}>
        <Textarea id="crm-reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={4} data-testid="crm-reject-reason" />
      </Field>
      <ActionError error={error} actions="reject" />
    </OfficeDialog>
  );
}

/** Cancel the application (irreversible; requests close with it). */
export function CancelDialog({ open, onClose, busy, error, onSubmit }: DialogBase & { onSubmit: (reason: string) => Promise<unknown> }) {
  const { t } = useOffice();
  const label = useSubmitLabel();
  const [reason, setReason] = useState('');
  const working = busy === 'cancel';
  return (
    <OfficeDialog open={open} onClose={() => { if (!working) onClose(); }} title={crmT(t, 'dialogs.cancelTitle')} testId="crm-cancel-dialog"
      footer={(
        <>
          <Button variant="quiet" size="sm" disabled={working} onClick={onClose}>{crmT(t, 'dialogs.keep')}</Button>
          <Button variant="danger" size="sm" disabled={working} data-testid="crm-cancel-submit"
            onClick={async () => { const ok = await onSubmit(reason); if (ok !== null) onClose(); }}>
            {label(working, crmT(t, 'dialogs.cancelConfirm'))}
          </Button>
        </>
      )}>
      <p className="pt-small">{crmT(t, 'dialogs.cancelBody')}</p>
      <Field id="crm-cancel-reason" label={crmT(t, 'dialogs.cancelReason')}>
        <Textarea id="crm-cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={3} />
      </Field>
      <ActionError error={error} actions="cancel" />
    </OfficeDialog>
  );
}

const ANY_PERSON = '__company__';

/** What the request starts from: papers to ask for, for the people they are of; others one click away. */
export interface SuggestedPapers {
  people: ReadonlyArray<{ id: string; fullName: string }>;
  required: DocumentItemInput[];
  optional: Array<{ docType: string; name: string; items: DocumentItemInput[] }>;
}
export const NO_SUGGESTED_PAPERS: SuggestedPapers = { people: [], required: [], optional: [] };

/**
 * Ask for documents: one or more items, each optionally for one person; a note and a due day. It opens with the step's
 * required documents filled in for the people they are for and its other documents one click
 * away; any item can still be written freely.
 */
export function RequestDocumentsDialog({ open, onClose, busy, error, suggested, onSubmit }: DialogBase & {
  suggested: SuggestedPapers;
  onSubmit: (items: DocumentItemInput[], note: string, dueIso?: string) => Promise<unknown>;
}) {
  const { t } = useOffice();
  const label = useSubmitLabel();
  const { people } = suggested;
  const start = (): DocumentItemInput[] => (suggested.required.length ? suggested.required.map((i) => ({ ...i })) : [{ name: '' }]);
  const [items, setItems] = useState<DocumentItemInput[]>(start);
  const [note, setNote] = useState('');
  const [due, setDue] = useState('');
  // Each opening starts from the step as it stands now.
  useOpening(open, () => setItems(start()));
  const addable = suggested.optional.filter((o) => !items.some((i) => i.docType === o.docType));
  const working = busy === 'requestDocuments';
  const ready = items.length > 0 && items.every((i) => i.name.trim());
  const set = (i: number, patch: Partial<DocumentItemInput>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <OfficeDialog open={open} onClose={onClose} title={crmT(t, 'dialogs.docsTitle')} testId="crm-docs-dialog"
      footer={(
        <Button size="sm" disabled={working || !ready} data-testid="crm-docs-submit"
          onClick={async () => {
            const ok = await onSubmit(items.map((x) => ({ ...x, name: x.name.trim() })), note, due || undefined);
            if (ok !== null) { setNote(''); setDue(''); onClose(); }
          }}>
          {label(working, crmT(t, 'dialogs.docsSend'))}
        </Button>
      )}>
      {items.map((it, i) => (
        <div key={i} className="office-rec-box pt-stack tight">
          <div className="office-rec-item-row">
            <Field id={`crm-doc-item-${i}`} label={crmT(t, 'dialogs.docsItem')} className="office-rec-grow">
              <Input id={`crm-doc-item-${i}`} value={it.name} maxLength={200} onChange={(e) => set(i, { name: e.target.value })} data-testid={`crm-doc-item-${i}`} />
            </Field>
            {items.length > 1 ? (
              <Button variant="quiet" size="sm" aria-label={crmT(t, 'dialogs.docsRemoveItem')} title={crmT(t, 'dialogs.docsRemoveItem')}
                onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}>
                <Icon name="x" />
              </Button>
            ) : null}
          </div>
          {people.length > 0 ? (
            <Field id={`crm-doc-person-${i}`} label={crmT(t, 'dialogs.docsPerson')}>
              <Select id={`crm-doc-person-${i}`} value={it.personId ?? ANY_PERSON}
                onChange={(e) => set(i, { personId: e.target.value === ANY_PERSON ? undefined : e.target.value })}>
                <option value={ANY_PERSON}>{crmT(t, 'dialogs.docsPersonAny')}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
              </Select>
            </Field>
          ) : null}
          <Input placeholder={crmT(t, 'dialogs.docsItemNote')} aria-label={crmT(t, 'dialogs.docsItemNote')} value={it.note ?? ''} maxLength={1000}
            onChange={(e) => set(i, { note: e.target.value || undefined })} />
        </div>
      ))}
      {items.length < 20 ? (
        <div className="pt-row office-rec-wrap">
          {addable.map((o) => (
            <Button key={o.docType} variant="outline" size="sm" data-testid={`crm-doc-add-${o.docType}`}
              onClick={() => setItems((xs) => [...xs.filter((x) => x.name.trim() || x.docType), ...o.items].slice(0, 20))}>
              <span aria-hidden="true">+</span> {o.name}
            </Button>
          ))}
          <Button variant="outline" size="sm" onClick={() => setItems((xs) => [...xs, { name: '' }])} data-testid="crm-doc-add-item">
            <span aria-hidden="true">+</span> {crmT(t, 'dialogs.docsAddItem')}
          </Button>
        </div>
      ) : null}
      <Field id="crm-docs-note" label={crmT(t, 'dialogs.docsNote')}>
        <Textarea id="crm-docs-note" value={note} maxLength={2000} rows={3} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field id="crm-docs-due" label={crmT(t, 'dialogs.due')}>
        <Input id="crm-docs-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} className="office-rec-date" />
      </Field>
      <ActionError error={error} actions="requestDocuments" />
    </OfficeDialog>
  );
}

const NOBODY = '__nobody__';

/** Give the application to the owner or a member of the CRM team. */
export function AssignDialog({ open, onClose, busy, error, staff, current, nameOf, onSubmit }: DialogBase & {
  staff: CrmStaffLabel[];
  current: string | undefined;
  nameOf: (uid: string) => string;
  onSubmit: (uid: string | null) => Promise<unknown>;
}) {
  const { t } = useOffice();
  const label = useSubmitLabel();
  const [pick, setPick] = useState<string>(current ?? NOBODY);
  useOpening(open, () => setPick(current ?? NOBODY));
  const working = busy === 'assign';
  return (
    <OfficeDialog open={open} onClose={onClose} title={crmT(t, 'dialogs.assignTitle')} testId="crm-assign-dialog"
      footer={(
        <Button size="sm" disabled={working} data-testid="crm-assign-submit"
          onClick={async () => { const ok = await onSubmit(pick === NOBODY ? null : pick); if (ok !== null) onClose(); }}>
          {label(working, crmT(t, 'dialogs.assignSave'))}
        </Button>
      )}>
      <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={crmT(t, 'dialogs.assignTitle')} data-testid="crm-assign-select">
        <option value={NOBODY}>{crmT(t, 'dialogs.assignNone')}</option>
        {staff.map((s) => <option key={s.uid} value={s.uid}>{nameOf(s.uid)}</option>)}
      </Select>
      <ActionError error={error} actions="assign" />
    </OfficeDialog>
  );
}

/** Pick one of a choice step's options for the customer. */
export function ChooseDialog({ open, onClose, busy, error, choices, current, onSubmit }: DialogBase & {
  choices: ReadonlyArray<{ id: string; names: LocalizedText }>;
  current: string | undefined;
  onSubmit: (choiceId: string) => Promise<unknown>;
}) {
  const { t, locale } = useOffice();
  const label = useSubmitLabel();
  const [pick, setPick] = useState<string>(current ?? '');
  useOpening(open, () => setPick(current ?? ''));
  const working = busy === 'choose';
  return (
    <OfficeDialog open={open} onClose={onClose} title={crmT(t, 'dialogs.chooseTitle')} testId="crm-choose-dialog"
      footer={(
        <Button size="sm" disabled={working || !pick} data-testid="crm-choose-submit"
          onClick={async () => { const ok = await onSubmit(pick); if (ok !== null) onClose(); }}>
          {label(working, crmT(t, 'actions.choose'))}
        </Button>
      )}>
      <div className="pt-choice" role="radiogroup" aria-label={crmT(t, 'dialogs.chooseTitle')}>
        {choices.map((c) => (
          <label key={c.id} htmlFor={`crm-choice-${c.id}`}>
            <input id={`crm-choice-${c.id}`} type="radio" name="crm-choice" value={c.id} checked={pick === c.id} onChange={() => setPick(c.id)}
              data-testid={`crm-choice-${c.id}`} data-state={pick === c.id ? 'checked' : 'unchecked'} />
            <span>{localized(c.names, locale)}</span>
          </label>
        ))}
      </div>
      <ActionError error={error} actions="choose" />
    </OfficeDialog>
  );
}
