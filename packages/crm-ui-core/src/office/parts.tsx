'use client';
/** Small pieces the office's pages share: a dialog, the error beside the control that failed, the step dots, the loading and failed states. */
import * as React from 'react';
import { useEffect, useRef, type ReactNode } from 'react';
import { crmT, type CrmActionError } from '..';
import type { ServiceRecordStep } from '@snapledger/crm-core';
import { Button, Callout, cn, Icon, Loading } from './ui';
import { useOffice } from './context';
import { Link } from './host';

/** A modal dialog (the browser's <dialog>): open while `open`, closed by Escape or ✕. */
export function OfficeDialog({ open, onClose, title, children, footer, testId }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const { t } = useOffice();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="pt-dialog" onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }} data-testid={testId} aria-label={title}>
      {open ? (
        <div className="pt-dialog-body">
          <div className="pt-dialog-head">
            <h2>{title}</h2>
            <button type="button" className="pt-btn quiet sm" aria-label={crmT(t, 'site.cancel')} onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
          <div className="pt-stack tight">{children}</div>
          {footer ? <div className="pt-row office-dialog-foot">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/** The error line beside the control that failed — only when `error` belongs to one of `actions`. */
export function ActionError({ error, actions }: { error: CrmActionError | null; actions: string | string[] }) {
  const { t, refusalText } = useOffice();
  const list = Array.isArray(actions) ? actions : [actions];
  if (!error || !list.includes(error.action)) return null;
  return (
    <p className="pt-field-error office-action-error" role="alert" data-testid={`crm-error-${error.action}`}>
      {refusalText(t, error.reason)}
    </p>
  );
}

/** ●──●──○ — one dot per step: done / skipped / in progress / not started. */
export function StepDots({ steps, label }: { steps: ReadonlyArray<Pick<ServiceRecordStep, 'stepId' | 'state'>>; label: (stepId: string) => string }) {
  return (
    <ol className="office-dots" aria-label="steps">
      {steps.map((s) => (
        <li key={s.stepId} title={label(s.stepId)} data-state={s.state} data-testid={`crm-step-dot-${s.stepId}`}>
          <span className={cn('office-dot', s.state)} />
        </li>
      ))}
    </ol>
  );
}

export function OfficeLoading() {
  const { t } = useOffice();
  return <div data-testid="crm-loading"><Loading label={crmT(t, 'site.loading')} /></div>;
}

/** A view that could not be read: the server's reason when it gave one (no solution, not on the team…), and retry. */
export function OfficeLoadFailed({ onRetry, reason }: { onRetry: () => void; reason?: string | null }) {
  const { t, refusalText } = useOffice();
  return (
    <Callout tone="bad" data-testid="crm-load-failed">
      <p>{reason ? refusalText(t, reason) : crmT(t, 'loadFailed')}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>{crmT(t, 'retry')}</Button>
    </Callout>
  );
}

/** A page's head in the office: the title, the lead, an action at its end. */
export function OfficeHead({ title, lead, action, testId }: { title: string; lead?: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <div className="pt-pagehead office-head" data-testid={testId}>
      <div>
        <h1>{title}</h1>
        {lead ? <p className="pt-lead">{lead}</p> : null}
      </div>
      {action ?? null}
    </div>
  );
}

/** A section card with its small title. */
export function Section({ title, action, children, testId, id }: { title: string; action?: ReactNode; children: ReactNode; testId?: string; id?: string }) {
  return (
    <section className="pt-card flat" data-testid={testId} id={id}>
      <div className="pt-card-head">
        <p className="pt-card-title">{title}</p>
        {action ?? null}
      </div>
      {children}
    </section>
  );
}

/** Read a picked file into what the hooks' upload takes. */
export async function fileBytes(file: File): Promise<{ fileName: string; contentType: string; bytes: Uint8Array }> {
  return { fileName: file.name, contentType: file.type || 'application/octet-stream', bytes: new Uint8Array(await file.arrayBuffer()) };
}

/** Back, icon only. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="office-back" aria-label={label} data-testid="office-back">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
    </Link>
  );
}
