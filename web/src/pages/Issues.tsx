import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApi, post, Fault } from '../api';
import { SEV_C } from '../lib/format';
import { toast } from '../lib/toast';
import { Panel, Loading, PTag, SevDot, Seg } from '../components/ui';

const SEVS = ['crit', 'warn', 'data', 'info'] as const;
const SEV_NAME: Record<string, string> = { crit: 'Critical', warn: 'Warning', data: 'Data quality', info: 'Opportunity' };
type Group = 'sev' | 'category' | 'floor';

/** One triage list for every open issue across the site. */
export function IssuesPage() {
  const d = useApi<Fault[]>('/issues', 30_000);
  const [qs, setQs] = useSearchParams();
  const [q, setQ] = useState(qs.get('q') ?? '');
  const [sevs, setSevs] = useState<Set<string>>(new Set(qs.get('sev')?.split(',') ?? ['crit', 'warn', 'data']));
  const [cat, setCat] = useState(qs.get('category') ?? '');
  const [ask, setAsk] = useState(qs.get('ask') ?? '');
  const [group, setGroup] = useState<Group>('sev');
  const [raised, setRaised] = useState<Set<string>>(new Set());
  const nav = useNavigate();
  const all = d.data ?? [];
  const cats = useMemo(() => [...new Set(all.map(i => i.category))].sort(), [all]);
  const asks = useMemo(() => [...new Set(all.map(i => i.problem).filter(Boolean) as string[])].sort(), [all]);
  const shown = all.filter(i => sevs.has(i.sev) && (!cat || i.category === cat) && (!ask || i.problem === ask) &&
    (!q || (i.title + ' ' + i.line + ' ' + i.equipLabel + ' ' + (i.problem ?? '') + ' ' + i.floor).toLowerCase().includes(q.toLowerCase())));
  const keyOf = (i: Fault) => (group === 'sev' ? SEV_NAME[i.sev] : group === 'category' ? i.category : i.floor);
  const groups = [...new Map(shown.map(i => [keyOf(i), [] as Fault[]])).keys()].map(k => ({ k, items: shown.filter(i => keyOf(i) === k) }));
  const toggleSev = (s: string) => { const n = new Set(sevs); n.has(s) ? n.delete(s) : n.add(s); setSevs(n); setQs(p => { p.set('sev', [...n].join(',')); return p; }, { replace: true }); };
  const raise = async (f: Fault, e: React.MouseEvent) => {
    e.stopPropagation();
    const w = await post<{ id: string }>('/workorders', { faultId: f.id });
    setRaised(r => new Set(r).add(f.id));
    toast(`Work order ${w.id} drafted for ${f.equipLabel}`);
  };
  if (!d.data) return <Loading what="Loading issues" />;
  return (
    <div className="page">
      <div className="page-head"><div><h1>Issues</h1><p>Every open finding across the site, from equipment faults to safety alarms and energy opportunities. Open one to see its evidence, or raise a work order from here.</p></div></div>
      <div className="filters">
        <input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder="Search by unit, floor or symptom" aria-label="Search issues" />
        <div className="sev-toggles" role="group" aria-label="Severity">
          {SEVS.map(s => (
            <button key={s} aria-pressed={sevs.has(s)} className={'sev-toggle' + (sevs.has(s) ? ' on' : '')} style={{ ['--c' as string]: SEV_C[s] }} onClick={() => toggleSev(s)}>
              <SevDot sev={s} />{SEV_NAME[s]}<span className="num t3">{all.filter(i => i.sev === s).length}</span>
            </button>
          ))}
        </div>
        <select className="input" value={cat} onChange={e => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}</select>
        <select className="input" value={ask} onChange={e => setAsk(e.target.value)} aria-label="Customer ask"><option value="">All asks</option>{asks.map(a => <option key={a}>{a}</option>)}</select>
        <span style={{ flex: 1 }} />
        <span className="t3" style={{ fontSize: 12 }}>Group by</span>
        <Seg value={group} onChange={setGroup} options={[['sev', 'Severity'], ['category', 'Category'], ['floor', 'Floor']]} />
      </div>
      {!shown.length && <Panel><div className="empty">No issues match these filters. Clear the search or turn on more severities.</div></Panel>}
      {groups.map(g => (
        <Panel key={g.k} title={<>{g.k} <span className="t3 num" style={{ fontWeight: 400 }}>{g.items.length}</span></>} pad={false}>
          <div className="tablewrap">
            <table className="t issues-table">
              <thead><tr><th style={{ width: 22 }}></th><th>Issue</th><th>Equipment</th><th>Detail</th><th>Since</th><th>Next action</th><th></th></tr></thead>
              <tbody>{g.items.map(i => (
                <tr key={i.id} className="click" tabIndex={0} onClick={() => nav(i.link)} onKeyDown={e => e.key === 'Enter' && nav(i.link)}>
                  <td><SevDot sev={i.sev} /></td>
                  <td style={{ minWidth: 200 }}><span style={{ fontWeight: 600, color: SEV_C[i.sev] }}>{i.title}</span> <PTag p={i.problem} /><div className="t3" style={{ fontSize: 11.5 }}>{i.category}</div></td>
                  <td className="num" data-l="Equipment" style={{ whiteSpace: 'nowrap' }}>{i.equipLabel}</td>
                  <td className="t2" data-l="Detail" style={{ maxWidth: 440 }}>{i.line}</td>
                  <td className="num t2" data-l="Since" style={{ whiteSpace: 'nowrap' }}>{i.sinceLabel}</td>
                  <td className="t2" data-l="Next" style={{ maxWidth: 300 }}>{i.next}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{i.sev !== 'info' && <button className="btn sm" disabled={raised.has(i.id)} onClick={e => raise(i, e)}>{raised.has(i.id) ? 'Drafted' : 'Work order'}</button>}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </Panel>
      ))}
    </div>
  );
}
