import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi, Fault } from '../api';
import { C, SEV_C, f0, f1, kwh, pct } from '../lib/format';
import { Panel, Kpi, Loading, PTag, SevDot, Seg, Bar } from '../components/ui';
import { PairBars } from '../components/charts';

interface Rep {
  generated: string; scope: string; faults: Fault[]; byCategory: Record<string, number>; counts: Record<string, number>;
  health: { id: string; floor: string; name: string; score: number; faults: number; runHours: number; motorScore: number }[];
  energy: { todayKwh: number; todayExpected: number; week: { day: string; actual: number; expected: number }[]; yearKwh: number; yearTco2e: number; intensity: number };
  workOrders: { id: string; title: string; equip: string; status: string }[];
}
type Kind = 'exec' | 'faults' | 'health';

export function ReportsPage() {
  const [qs, setQs] = useSearchParams();
  const scope = qs.get('scope') ?? 'building';
  const [kind, setKind] = useState<Kind>(scope === 'building' ? 'exec' : 'faults');
  const d = useApi<Rep>('/reports?scope=' + scope, 60_000);
  const units = useApi<{ id: string; floor: string; name: string }[]>('/ahu', 0);
  if (!d.data) return <Loading what="BUILDING REPORT" />;
  const R = d.data;
  const crit = R.faults.filter(f => f.sev === 'crit');
  const wk = R.energy.week.reduce((p, w) => p + w.actual, 0), wkE = R.energy.week.reduce((p, w) => p + w.expected, 0);
  return (
    <div className="page">
      <div className="page-head">
        <div style={{ flex: 1 }}><h1>Reports · {scope === 'building' ? 'Tower A' : scope.replace('-', ' ')}</h1><p>Generated {R.generated} from live fault, equipment and energy data. Export to CSV or print to PDF.</p></div>
        <select className="btn" value={scope} onChange={e => setQs({ scope: e.target.value })} style={{ background: 'var(--bg)' }}>
          <option value="building">Whole building</option>
          {units.data?.map(u => <option key={u.id} value={u.id}>{u.floor} {u.name}</option>)}
        </select>
        <Seg value={kind} onChange={setKind} options={[['exec', 'EXECUTIVE SUMMARY'], ['faults', 'FAULT SUMMARY'], ['health', 'EQUIPMENT HEALTH']]} />
        <a className="btn" href="/api/reports/faults.csv">Faults CSV</a>
        <button className="btn" onClick={() => window.print()}>Print / PDF</button>
      </div>
      {kind === 'exec' && (
        <>
          <div className="grid g4">
            <Kpi label="Critical issues" value={R.counts.crit} sub={[...new Set(crit.map(c => c.title))].slice(0, 3).join(' · ')} color={R.counts.crit ? C.cr : C.t1} />
            <Kpi label="Warnings" value={R.counts.warn} sub={`${R.counts.data} data-quality · ${R.counts.info} opportunities`} color={C.am} />
            <Kpi label="HVAC energy · 7 days" value={kwh(wk)} sub={`${pct((wk / wkE - 1) * 100)} vs model`} />
            <Kpi label="Emissions · 12 months" value={f0(R.energy.yearTco2e)} unit="tCO₂e" sub={`${f1(R.energy.intensity)} kWh/m² HVAC intensity`} />
          </div>
          <div className="grid g-2-1">
            <Panel title="What needs a decision this week" pad={false}>
              {R.faults.filter(f => f.sev === 'crit' || (f.sev === 'warn' && f.problem)).slice(0, 8).map((f, i) => (
                <Link key={f.id} to={f.link} className="list-row click" style={{ color: 'inherit' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="mono" style={{ color: SEV_C[f.sev], width: 18 }}>{i + 1}</span><b style={{ color: SEV_C[f.sev] }}>{f.title}</b><PTag p={f.problem} /><span className="mono t3" style={{ fontSize: 10.5 }}>{f.equipLabel}</span></div>
                  <span className="t2" style={{ paddingLeft: 26, fontSize: 12 }}>{f.line}{f.next ? ` → ${f.next}` : ''}</span>
                </Link>
              ))}
            </Panel>
            <div className="grid" style={{ alignContent: 'start' }}>
              <Panel title="Issues by category">
                {Object.entries(R.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                  <div key={k} style={{ display: 'grid', gridTemplateColumns: '120px 1fr 30px', gap: 8, alignItems: 'center', padding: '4px 0' }}><span style={{ fontSize: 12 }}>{k}</span><Bar value={v} max={Math.max(...Object.values(R.byCategory))} color="#18A0B6" /><span className="mono r" style={{ textAlign: 'right' }}>{v}</span></div>
                ))}
              </Panel>
              <Panel title="Energy · last 7 days"><PairBars labels={R.energy.week.map(w => w.day)} a={R.energy.week.map(w => w.actual)} b={R.energy.week.map(w => w.expected)} aName="Actual" bName="Model" unit="kWh" height={140} highlight={R.energy.week.length - 1} /></Panel>
            </div>
          </div>
        </>
      )}
      {kind === 'faults' && (
        <Panel title={`Fault summary · ${R.faults.length} open`} pad={false}>
          <div className="tablewrap">
            <table className="t">
              <thead><tr><th></th><th>Issue</th><th>Ask</th><th>Category</th><th>Equipment</th><th>Detail</th><th>Since</th><th>Next action</th></tr></thead>
              <tbody>{R.faults.map(f => (
                <tr key={f.id}><td><SevDot sev={f.sev} /></td><td><Link to={f.link} style={{ color: SEV_C[f.sev], fontWeight: 600 }}>{f.title}</Link></td><td><PTag p={f.problem} /></td><td className="t2">{f.category}</td><td className="mono" style={{ fontSize: 11 }}>{f.equipLabel}</td><td className="t2" style={{ maxWidth: 420 }}>{f.line}</td><td className="mono">{f.sinceLabel}</td><td className="t2">{f.next}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
      )}
      {kind === 'health' && (
        <Panel title="Equipment health and runtime" pad={false} note="Health = motor condition score reduced by open faults (critical −25, warning −10, data −4).">
          <table className="t">
            <thead><tr><th>Unit</th><th>Health</th><th className="r">Motor</th><th className="r">Open issues</th><th className="r">Fan run hours</th></tr></thead>
            <tbody>{[...R.health].sort((a, b) => a.score - b.score).map(h => (
              <tr key={h.id}><td><Link to={`/ahu/${h.id}`}><b>{h.floor} {h.name}</b></Link></td>
                <td style={{ width: 220 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="mono" style={{ width: 26 }}>{h.score}</span><div style={{ flex: 1 }}><Bar value={h.score} color={h.score < 50 ? C.cr : h.score < 80 ? C.am : '#18A0B6'} /></div></div></td>
                <td className="r num">{h.motorScore}</td><td className="r num">{h.faults}</td><td className="r num t2">{f0(h.runHours)}</td></tr>
            ))}</tbody>
          </table>
        </Panel>
      )}
      {R.workOrders.length > 0 && (
        <Panel title="Work orders raised" pad={false}>
          {R.workOrders.map(w => <div key={w.id} className="list-row"><div style={{ display: 'flex', gap: 10 }}><b className="mono">{w.id}</b><span>{w.title}</span><span className="mono t3" style={{ marginLeft: 'auto', fontSize: 10 }}>{w.equip} · {w.status.toUpperCase()}</span></div></div>)}
        </Panel>
      )}
    </div>
  );
}
