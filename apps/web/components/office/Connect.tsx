// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
/** Where the data is, and the way to SnapLedger: opened by hand, counted first, moved, counted again. Without a connection code it says whom to ask. */
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { crmDay } from '@snapledger/crm-ui-core';
import { Badge, Button, OfficeDialog, Section } from '@snapledger/crm-ui-core/office';
import { SnapLedgerSignIn, whyNot } from '@/components/SnapLedgerSignIn';
import { fill } from '@/lib/i18n';
import { PRODUCT } from '@/lib/product';
import { askLink, openSnapLedger, type Counts, type LinkState, type Outcome, type Plan, type Progress } from '@/lib/snapledger';
import { useAgency } from './Shell';

const KINDS = ['listings', 'photos', 'live', 'customers', 'deals'] as const;
const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });

export function Kept() {
  const { w, locale } = useAgency();
  const o = w.office.settings; const l = w.link;
  const q = useQuery({ queryKey: ['snapledger', 'state'], queryFn: () => askLink<LinkState>({ do: 'state' }), retry: 1 });
  const [how, setHow] = useState(false);
  const [before, after] = o.connectHow.split('{email}');
  const s = q.data;
  return (
    <Section title={o.kept} testId="kept"><div className="re-kept">
      <div><p><b>{o.here}</b></p>{s?.there ? <span /> : <Badge tone="done">{o.inUse}</Badge>}<p className="pt-small">{s?.there ? l.asItWas : o.hereBody}</p>
        {s?.there && s.left ? <p style={{ gridColumn: '1 / -1' }}><a className="pt-link" href="/api/office/kept-here.csv" download data-testid="kept-here">{fill(l.leftHere, { n: s.left })}</a></p> : null}</div>
      <div><p><b>SnapLedger</b></p>{s?.there ? <Badge tone="done">{o.inUse}</Badge> : <Button size="sm" variant="outline" aria-expanded={how} data-testid="connect" onClick={() => setHow(!how)}>{o.connect}</Button>}
        <p className="pt-small">{s?.there && s.movedAtIso ? fill(l.since, { date: crmDay(s.movedAtIso, locale) }) : o.snapledger}</p>
        <div style={{ gridColumn: '1 / -1' }}>
          {s?.there ? <There onBack={() => void q.refetch()} /> : !how ? null
            : !s?.open ? <p data-testid="connect-how">{before}<a className="pt-link" href={`mailto:${PRODUCT.contact}`} dir="ltr">{PRODUCT.contact}</a>{after}</p>
            : !s.signedInAs ? <><p>{l.signInLead}</p><SnapLedgerSignIn w={l} form={w.form} office onDone={() => void q.refetch()} /></>
            : <Move signedInAs={s.signedInAs} onSignedOut={() => void q.refetch()} />}
        </div></div>
    </div></Section>
  );
}

function Table({ here, there }: { here: Counts; there?: Counts }) {
  const l = useAgency().w.link;
  return (
    <table className="re-table" data-testid="move-counts"><thead><tr><th /><th className="n">{l.here}</th>{there ? <th className="n">{l.there}</th> : null}</tr></thead>
      <tbody>{KINDS.map((k) => <tr key={k} data-testid={`move-${k}`}><td>{l.kinds[k]}</td><td className="n">{here[k]}</td>{there ? <td className="n"><b>{there[k]}</b></td> : null}</tr>)}</tbody></table>
  );
}
function Problems({ list, title }: { list: Plan['problems']; title: string }) {
  const { w, t } = useAgency();
  const why = (p: Plan['problems'][number]) => (w.link.refused as Record<string, string>)[p.reason] ?? (t(`crm.refusal.${p.reason}`, { defaultValue: '' }) || p.detail || p.reason);
  return list.length ? <div role="alert" data-testid="move-problems"><p className="pt-field-error">{title}</p><ul className="re-people">{list.map((p, i) => <li key={`${p.kind}${p.key}${i}`}><span className="who">{p.name}<small>{why(p)}{p.detail && p.reason !== p.detail ? ` (${p.detail})` : ''}</small></span></li>)}</ul></div> : null;
}

function Move({ signedInAs, onSignedOut }: { signedInAs: string; onSignedOut: () => void }) {
  const { w } = useAgency();
  const l = w.link;
  const router = useRouter();
  const client = useQueryClient();
  const plan = useQuery({ queryKey: ['snapledger', 'plan'], queryFn: () => askLink<Plan>({ do: 'plan' }), retry: false, gcTime: 0, staleTime: Infinity });
  const [at, setAt] = useState<{ done: number; total: number } | null>(null);
  const [out, setOut] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState('');
  const p = plan.data;
  const patient = async <T,>(call: () => Promise<T>): Promise<T> => {
    for (let n = 0; ; n += 1) {
      // Too many calls in a minute, or a line that broke: the same parcel once more, a little later.
      try { return await call(); } catch (e) { if (n > 8 || !['too_many', 'snapledger_away', 'failed'].includes((e as Error).message)) throw e; await wait((e as Error).message === 'too_many' ? 20_000 : 3_000); }
    }
  };
  const go = async () => {
    setProblem(''); setOut(null); setAt({ done: 0, total: 1 });
    try {
      for (let i = 0, total = 1; i < total; i += 1) { const s = await patient(() => askLink<Progress>({ do: 'step', at: i })); total = s.total; setAt({ done: s.done, total }); }
      const end = await patient(() => askLink<Outcome>({ do: 'switch' }));
      setOut(end);
      if (end.switched) { client.removeQueries({ queryKey: ['crm'] }); await client.invalidateQueries(); router.refresh(); } else void plan.refetch();
    } catch (e) { setProblem(whyNot(l, (e as Error).message)); await askLink({ do: 'stop' }).catch(() => undefined); }
    setAt(null);
  };
  const signOut = <button type="button" className="pt-linkbtn pt-small" onClick={() => void askLink({ do: 'signOut' }).then(onSignedOut, onSignedOut)}>{l.otherLogin}</button>;
  if (plan.isError) return <div className="pt-stack tight"><p className="pt-field-error" role="alert" data-testid="move-refused">{whyNot(l, (plan.error as Error).message)}</p><p style={{ margin: 0 }}><Button size="sm" variant="outline" disabled={plan.isFetching} onClick={() => void plan.refetch()}>{l.again}</Button> {signOut}</p></div>;
  if (!p) return <p role="status">{l.counting}</p>;
  const stays = ([['enquiries', p.stays.enquiries], ['viewings', p.stays.viewings], ['deals', p.stays.deals], ['files', p.stays.files]] as const).filter(([, n]) => n);
  return (
    <div className="pt-stack tight" data-testid="move">
      <p style={{ margin: 0 }}>{fill(l.into, { firm: p.firmName, email: signedInAs })} {signOut}</p>
      <Table here={out?.here ?? p.counts} there={out?.there} />
      <Problems list={out ? out.problems : p.problems} title={out ? l.notEqual : l.cannotGo} />
      {p.strangers.length ? <p className="pt-small" data-testid="move-strangers">{fill(l.strangers, { names: p.strangers.join(', ') })}</p> : null}
      {stays.length ? <p className="pt-small" data-testid="move-stays">{l.stays} {stays.map(([k, n]) => `${l.stay[k]}: ${n}`).join(' · ')}</p> : null}
      <p className="pt-small">{l.promise}</p>
      {problem ? <p className="pt-field-error" role="alert">{problem}</p> : null}
      {at ? <p role="status" data-testid="move-progress"><progress max={at.total} value={at.done} /> {fill(l.moving, at)}</p>
        : <div className="office-actions"><Button size="sm" disabled={!!p.problems.length || plan.isFetching} data-testid="move-go" onClick={() => void go()}>{l.go}</Button><Button size="sm" variant="quiet" disabled={plan.isFetching} onClick={() => { setOut(null); void plan.refetch(); }}>{l.recount}</Button></div>}
    </div>
  );
}

export function OpenButton({ label }: { label: string }) {
  const l = useAgency().w.link;
  const [problem, setProblem] = useState('');
  return <><Button size="sm" variant="outline" data-testid="open-snapledger" onClick={() => { setProblem(''); void openSnapLedger().catch((e: Error) => setProblem(whyNot(l, e.message))); }}>{label}</Button>{problem ? <p className="pt-field-error" role="alert">{problem}</p> : null}</>;
}
function There({ onBack }: { onBack: () => void }) {
  const { w } = useAgency();
  const l = w.link;
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState('');
  const back = () => askLink({ do: 'back' }).then(() => { onBack(); window.location.reload(); }, (e: Error) => setProblem(whyNot(l, e.message)));
  return (
    <div className="office-actions"><OpenButton label={l.open} /><Button size="sm" variant="quiet" data-testid="move-back" onClick={() => setSure(true)}>{l.back}</Button>
      <OfficeDialog open={sure} onClose={() => setSure(false)} title={l.back} testId="move-back-sure" footer={<><Button size="sm" variant="danger" data-testid="move-back-yes" onClick={() => void back()}>{l.back}</Button><Button size="sm" variant="quiet" onClick={() => setSure(false)}>{w.office.item.cancel}</Button></>}>
        <p>{l.backSure}</p>{problem ? <p className="pt-field-error" role="alert">{problem}</p> : null}</OfficeDialog></div>
  );
}
