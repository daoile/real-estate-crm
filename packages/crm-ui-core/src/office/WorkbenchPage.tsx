'use client';
/**
 * The workbench: every record in progress with its step, who it waits on, who has it and for how long; All · Mine · To
 * review · Waiting on the customer · Waiting on an authority. Logic: `useCrmWorkbench`.
 */
import * as React from 'react';
import type { ReactNode } from 'react';
import { crmT, filterLabel, flagLabel, localized, staffName, useCrmPrefetch, useCrmWorkbench, waitingLabel } from '..';
import type { CrmWorkbenchFilter, WorkbenchRow } from '@snapledger/crm-core';
import { Badge, Empty, LinkButton } from './ui';
import { ownerUidOf, useOffice } from './context';
import { Link } from './host';
import { OfficeHead, OfficeLoadFailed, OfficeLoading } from './parts';

export interface WorkbenchPageProps<W extends WorkbenchRow> {
  /** The firm's own word for its work ("Deals"). */
  title?: string;
  /** A column of the trade's own after the service; it shows only when a row has something in it. */
  column?: { head: string; of: (row: W) => string | undefined; testId?: string };
  /** The trade's own badges beside the step. */
  badges?: (row: W) => ReactNode;
  /** Where the owner sets the CRM up, when the office has no settings page of its own. */
  setUp?: ReactNode;
}
export function WorkbenchPage<W extends WorkbenchRow = WorkbenchRow>({ title, column, badges, setUp }: WorkbenchPageProps<W> = {}) {
  const { adapter, uid, t, locale, hrefs } = useOffice();
  const w = useCrmWorkbench({ uid, adapter });
  const ahead = useCrmPrefetch({ uid, adapter });
  const owner = crmT(t, 'owner');
  const ownerUid = ownerUidOf(w.staff);
  const filters = Object.keys(w.counts) as CrmWorkbenchFilter[];
  // The host's adapter answers its own rows.
  const rows = w.rows as W[];
  const own = column && rows.some((r) => column.of(r)) ? column : null;
  const canNew = !!w.viewer?.permissions.includes('crm.edit');

  return (
    <div className="pt-stack" data-testid="crm-workbench">
      <OfficeHead
        title={title ?? crmT(t, 'workbench.title')}
        lead={crmT(t, 'workbench.subtitle')}
        action={canNew ? <LinkButton href={hrefs.newApplication()} size="sm" data-testid="crm-new-application">{crmT(t, 'nav.newApplication')}</LinkButton> : undefined}
      />
      {w.loading ? <OfficeLoading /> : w.loadFailed ? <OfficeLoadFailed onRetry={() => void w.refresh()} /> : w.configured === false ? (
        <div className="pt-card flat" data-testid="crm-not-set-up">
          <h3>{crmT(t, 'workbench.notSetUp')}</h3>
          <p className="pt-small">{w.canSettings ? crmT(t, 'workbench.notSetUpOwner') : crmT(t, 'workbench.notSetUpStaff')}</p>
          {!w.canSettings ? null : hrefs.settings ? <LinkButton href={hrefs.settings} size="sm">{crmT(t, 'workbench.settings')}</LinkButton> : setUp}
        </div>
      ) : (
        <div>
          <div className="office-filters" role="tablist">
            {filters.map((f) => (
              <button key={f} type="button" role="tab" aria-selected={w.filter === f} data-testid={`crm-filter-${f}`} onClick={() => w.setFilter(f)}>
                {filterLabel(t, f)} <span className="n">{w.counts[f]}</span>
              </button>
            ))}
          </div>
          {rows.length === 0 ? (
            <div data-testid="crm-workbench-empty">
              <Empty big title={w.counts.all === 0 ? crmT(t, 'workbench.empty') : crmT(t, 'workbench.emptyFiltered')} />
            </div>
          ) : (
            <div className="pt-card flat">
              <table className="pt-table office-table">
                <thead>
                  <tr>
                    <th>{crmT(t, 'workbench.columns.customer')}</th>
                    <th>{crmT(t, 'workbench.columns.service')}</th>
                    {own ? <th>{own.head}</th> : null}
                    <th>{crmT(t, 'workbench.columns.step')}</th>
                    <th>{crmT(t, 'workbench.columns.waiting')}</th>
                    <th>{crmT(t, 'workbench.columns.assignee')}</th>
                    <th className="r">{crmT(t, 'workbench.columns.days')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.recordId} data-testid={`crm-row-${r.recordId}`}>
                      <td><Link href={hrefs.customer(r.customerId)} onPointerEnter={() => ahead.customer(r.customerId)}>{r.customerName}</Link></td>
                      <td data-label={crmT(t, 'workbench.columns.service')}>
                        <Link href={hrefs.record(r.recordId)} onPointerEnter={() => ahead.record(r.recordId)} data-testid={`crm-open-${r.recordId}`}>{localized(r.serviceNames, locale) || r.serviceType}</Link>
                      </td>
                      {own ? <td data-label={own.head} data-testid={own.testId ? `${own.testId}-${r.recordId}` : undefined}>{own.of(r) ?? '—'}</td> : null}
                      <td data-label={crmT(t, 'workbench.columns.step')}>
                        <div className="pt-row" style={{ gap: 8 }}>
                          {r.asked ? <span className="muted">{crmT(t, 'workbench.asked')}</span> : r.prepared ? (
                            <span className="muted">{crmT(t, 'workbench.prepared')}</span>
                          ) : (
                            <>
                              <span>{localized(r.stepNames, locale) || '—'}</span>
                              <span className="muted">{crmT(t, 'workbench.stepOf', { at: r.stepIndex, of: r.stepCount })}</span>
                            </>
                          )}
                          {badges?.(r)}
                          {r.flags.map((f) => <Badge key={f} tone="action">{flagLabel(t, f)}</Badge>)}
                          {r.unread > 0 ? <Badge tone="review">{crmT(t, 'workbench.unread', { count: r.unread })}</Badge> : null}
                        </div>
                      </td>
                      <td data-label={crmT(t, 'workbench.columns.waiting')}>{waitingLabel(t, r.waitingOn)}</td>
                      <td data-label={crmT(t, 'workbench.columns.assignee')}>{staffName(w.staff, r.assigneeUid, ownerUid, owner) || '—'}</td>
                      <td data-label={crmT(t, 'workbench.columns.days')} className="r pt-num">{r.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
