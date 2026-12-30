'use client';
/** The firm's customers: each with their open records and the last change. Logic: `useCrmCustomers`. */
import * as React from 'react';
import { useMemo, useState } from 'react';
import { crmDay, crmT, useCrmCustomers, useCrmPrefetch } from '..';
import { Empty, Input, LinkButton } from './ui';
import { useOffice } from './context';
import { Link } from './host';
import { OfficeHead, OfficeLoadFailed, OfficeLoading } from './parts';

export function CustomersPage() {
  const { adapter, uid, t, locale, hrefs } = useOffice();
  const c = useCrmCustomers({ uid, adapter });
  const ahead = useCrmPrefetch({ uid, adapter });
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return c.customers;
    return c.customers.filter((x) => [x.name, x.email, x.phone].some((v) => v?.toLowerCase().includes(q)));
  }, [c.customers, query]);
  const canNew = !!c.viewer?.permissions.includes('crm.edit');

  return (
    <div className="pt-stack" data-testid="office-customers">
      <OfficeHead
        title={crmT(t, 'site.customers')}
        lead={crmT(t, 'site.customersLead')}
        action={canNew ? <LinkButton href={hrefs.newApplication()} size="sm">{crmT(t, 'nav.newApplication')}</LinkButton> : undefined}
      />
      {c.loading ? <OfficeLoading /> : c.loadFailed ? <OfficeLoadFailed onRetry={() => void c.refresh()} /> : c.customers.length === 0 ? (
        <Empty big title={crmT(t, 'site.customersEmpty')} />
      ) : (
        <div className="pt-card flat pt-stack tight">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={crmT(t, 'site.customersSearch')}
            aria-label={crmT(t, 'site.customersSearch')}
            data-testid="office-customers-search"
          />
          {shown.length === 0 ? <Empty title={crmT(t, 'site.customersNoMatch')} /> : (
            <table className="pt-table office-table">
              <thead>
                <tr>
                  <th>{crmT(t, 'site.colName')}</th>
                  <th>{crmT(t, 'site.colContact')}</th>
                  <th className="r">{crmT(t, 'site.colOpen')}</th>
                  <th className="r">{crmT(t, 'site.colActivity')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.id} data-testid={`office-customer-${x.id}`}>
                    <td><Link href={hrefs.customer(x.id)} onPointerEnter={() => ahead.customer(x.id)}>{x.name}</Link></td>
                    <td data-label={crmT(t, 'site.colContact')}>
                      {x.email ? <span>{x.email}</span> : null}
                      {x.email && x.phone ? <br /> : null}
                      {x.phone ? <span className="muted">{x.phone}</span> : null}
                      {!x.email && !x.phone ? '—' : null}
                    </td>
                    <td data-label={crmT(t, 'site.colOpen')} className="r pt-num">{x.openRecords}</td>
                    <td data-label={crmT(t, 'site.colActivity')} className="r">{x.lastActivityIso ? crmDay(x.lastActivityIso, locale) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
