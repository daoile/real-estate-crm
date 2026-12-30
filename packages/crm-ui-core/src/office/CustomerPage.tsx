'use client';
/**
 * One customer: their records (every status, newest first, and "New" from the services the firm sells) and files. What a host
 * keeps besides (people, a portal invitation, a duplicate to settle) comes as `parts`. Logic: `useCustomerBase`.
 */
import * as React from 'react';
import { useRef, useState, type ReactNode } from 'react';
import { CRM_UPLOAD_TYPES, type CoreClientDocument, type CrmRecord, type CrmServiceOffer } from '@snapledger/crm-core';
import { crmDay, crmPaperName, crmT, flagLabel, localized, paymentStatusLabel, statusLabel, useCustomerBase, waitingLabel, type CustomerView } from '..';
import { Badge, Button, Empty, Field, Input, Select, Spinner } from './ui';
import { useOffice } from './context';
import { Link, useOfficeRouter } from './host';
import { BackLink, ActionError, OfficeDialog, OfficeHead, OfficeLoadFailed, OfficeLoading, fileBytes } from './parts';

/** The customer hook, whatever a host's own adds to it. */
export type CoreCustomerPage<V extends CustomerView = CustomerView> = Omit<ReturnType<typeof useCustomerBase<V, CoreClientDocument, CrmRecord>>, 'runner'>;
type ViewOf<C> = C extends { view: infer V } ? NonNullable<V> : never;

export interface CustomerParts {
  /** Buttons before "New"; what stands under the head; callouts above the tabs; dialogs. */
  actions?: ReactNode;
  underHead?: ReactNode;
  notices?: ReactNode;
  dialogs?: ReactNode;
  /** Between the records and the files. */
  tabs?: ReadonlyArray<{ id: string; label: string; count: number; testId?: string; content: ReactNode }>;
  /** What a new record needs besides its service (a place), and how it is then opened. */
  newRecord?: { fields: (o: CrmServiceOffer) => ReactNode; ready: (o: CrmServiceOffer) => boolean; reset: () => void; create: (o: CrmServiceOffer) => Promise<{ id: string } | null> };
}
const NOTHING: CustomerParts = {};

export function CustomerPage({ customerId }: { customerId: string }) {
  const { adapter, uid } = useOffice();
  return <CustomerScreen c={useCustomerBase<CustomerView, CoreClientDocument, CrmRecord>({ uid, adapter, customerId })} />;
}

export function CustomerScreen<C extends CoreCustomerPage>({ c, parts }: { c: C; parts?: (c: C, v: ViewOf<C>) => CustomerParts }) {
  const { t, locale, hrefs } = useOffice();
  const router = useOfficeRouter();
  const [tab, setTab] = useState('records');
  const [newOpen, setNewOpen] = useState(false);
  const [offerId, setOfferId] = useState('');
  const [docType, setDocType] = useState('');
  const fileInput = useRef<HTMLInputElement | null>(null);

  const shell = (body: ReactNode) => (
    <div className="pt-stack" data-testid="crm-customer">
      <BackLink href={hrefs.customers} label={crmT(t, 'site.back')} />
      {body}
    </div>
  );
  if (c.loading) return shell(<OfficeLoading />);
  if (c.loadFailed || !c.view) return shell(<OfficeLoadFailed onRetry={() => void c.refresh()} />);
  const v = c.view as ViewOf<C> & CustomerView;
  const p = parts?.(c, v) ?? NOTHING;
  const edit = v.viewer.permissions.includes('crm.edit');
  const offer = v.offers.find((o) => o.id === offerId);
  const tabs: Array<{ id: string; label: string; count: number; testId?: string }> = [
    { id: 'records', label: crmT(t, 'customer.tabs.records'), count: v.records.length },
    ...(p.tabs ?? []),
    { id: 'documents', label: crmT(t, 'customer.tabs.documents'), count: v.documents.length },
  ];

  const offerName = (o: CrmServiceOffer) =>
    localized(o.names, locale) || localized(v.serviceTypes.find((s) => s.id === o.serviceType)?.names, locale) || o.serviceType;

  return shell(
    <>
      <div>
        <OfficeHead
          title={v.customer.name}
          action={edit ? (
            <div className="office-actions">
              {p.actions}
              {v.configured ? (
                <Button size="sm" data-testid="crm-new-record"
                  onClick={() => { c.clearError(); setOfferId(v.offers[0]?.id ?? ''); p.newRecord?.reset(); setNewOpen(true); }}>
                  {crmT(t, 'customer.newRecord')}
                </Button>
              ) : null}
            </div>
          ) : undefined}
        />
        {p.underHead}
      </div>

      {p.notices}

      <div>
        <div className="office-filters" role="tablist">
          {tabs.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} data-testid={x.testId} onClick={() => setTab(x.id)}>
              {x.label} <span className="n">{x.count}</span>
            </button>
          ))}
        </div>

        {tab === 'records' ? (
          <div className="pt-card flat" role="tabpanel">
            {v.records.length === 0 ? <Empty title={crmT(t, 'customer.none')} /> : (
              <ul className="pt-list">
                {v.records.map((r) => (
                  <li key={r.recordId}>
                    <Link href={hrefs.record(r.recordId)} className="office-row-link">
                      <span className="office-row-title">
                        <span className="office-row-name">{localized(r.serviceNames, locale) || r.serviceType}</span>
                        <Badge tone={r.status === 'completed' ? 'done' : 'draft'}>{statusLabel(t, r.status)}</Badge>
                        {r.flags.map((f) => <Badge key={f} tone="action">{flagLabel(t, f)}</Badge>)}
                      </span>
                      <small>
                        {localized(r.stepNames, locale) || '—'} ({r.stepIndex}/{r.stepCount}) · {waitingLabel(t, r.waitingOn)} · {paymentStatusLabel(t, r.paymentStatus)} · {crmDay(r.createdAtIso, locale)}
                      </small>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {p.tabs?.find((x) => x.id === tab)?.content}

        {tab === 'documents' ? (
          <div className="pt-card flat office-tabpanel" role="tabpanel">
            {v.documents.length === 0 ? <Empty title={crmT(t, 'documents.none')} /> : (
              <ul className="pt-list">
                {v.documents.map((d) => (
                  <li key={d.id} className="office-doc">
                    <div className="grow">
                      <button type="button" className="pt-linkbtn" disabled={c.busy === `doc:${d.id}`}
                        onClick={async () => { const url = await c.openDocument(d.id); if (url) window.open(url, '_blank', 'noopener'); }}>
                        {c.busy === `doc:${d.id}` ? <Spinner /> : null}
                        {d.fileName}
                      </button>
                      <small>{crmPaperName(t, d.docType, v.papers ?? [], locale)} · {crmDay(d.createdAtIso, locale)}</small>
                      <ActionError error={c.error} actions={`doc:${d.id}`} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {c.canUpload && edit ? (
              <div className="office-upload">
                <Field id="crm-cust-upload-type" label={crmT(t, 'documents.docType')}>
                  <Input id="crm-cust-upload-type" value={docType} maxLength={60} onChange={(e) => setDocType(e.target.value)} />
                </Field>
                <input ref={fileInput} id="crm-cust-upload-file" type="file" hidden accept={CRM_UPLOAD_TYPES.join(',')} disabled={c.busy === 'upload'}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const ok = await c.upload({ docType: docType.trim() || 'other', ...(await fileBytes(f)) });
                    if (ok) setDocType('');
                  }} />
                <Button size="sm" variant="outline" disabled={c.busy === 'upload'} onClick={() => fileInput.current?.click()}>
                  {c.busy === 'upload' ? <Spinner /> : null}
                  {c.busy === 'upload' ? crmT(t, 'documents.uploading') : crmT(t, 'documents.upload')}
                </Button>
                <ActionError error={c.error} actions="upload" />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <OfficeDialog
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title={crmT(t, 'customer.newRecord')}
        testId="crm-new-record-dialog"
        footer={(
          <Button size="sm" disabled={!offer || c.busy === 'createRecord' || (offer && p.newRecord?.ready(offer) === false)} data-testid="crm-new-record-submit"
            onClick={async () => {
              if (!offer) return;
              const rec = await (p.newRecord?.create(offer) ?? c.createRecord({ serviceType: offer.serviceType, offerId: offer.id }));
              if (rec) { setNewOpen(false); router.push(hrefs.record(rec.id)); }
            }}>
            {c.busy === 'createRecord' ? crmT(t, 'working') : crmT(t, 'customer.create')}
          </Button>
        )}
      >
        {v.offers.length === 0 ? <p className="pt-small">{crmT(t, 'customer.noOffers')}</p> : (
          <>
            <Field id="crm-new-record-service" label={crmT(t, 'customer.service')}>
              <Select id="crm-new-record-service" data-testid="crm-new-record-service" value={offerId}
                onChange={(e) => { setOfferId(e.target.value); p.newRecord?.reset(); }}>
                {v.offers.map((o) => <option key={o.id} value={o.id}>{offerName(o)}</option>)}
              </Select>
            </Field>
            {offer ? p.newRecord?.fields(offer) : null}
          </>
        )}
        <ActionError error={c.error} actions="createRecord" />
      </OfficeDialog>

      {p.dialogs}
    </>,
  );
}
