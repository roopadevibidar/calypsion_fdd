import { useState } from 'react';
import { toast } from '../../lib/toast';
import { useApi, post, Fault } from '../../api';
import { C, SEV_C, f0, pct } from '../../lib/format';
import { Panel, Loading, PTag } from '../../components/ui';

interface Ins {
  headline: string; happened: string; means: string; todo: string;
  issues: (Fault & { n: number; energy: string })[];
  energy: { devPct: number; todayKwh: number; expectedKwh: number };
  dataCoverage: { live: number; stuck: number; missing: number; total: number };
  workOrders: { id: string; title: string; status: string }[];
}

export function Insights({ id, onHighlight }: { id: string; onHighlight: (c: string[], col: string, id: string) => void }) {
  const d = useApi<Ins>(`/ahu/${id}/insights`, 60_000);
  const [shared, setShared] = useState(false);
  if (!d.data) return <Loading />;
  const I = d.data, dc = I.dataCoverage;
  const share = async () => { for (const f of I.issues) await post('/workorders', { faultId: f.id }); setShared(true); toast(`${I.issues.length} work orders sent to O&M`); };
  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="grid g-2-1">
        <Panel title={<span><span className="label">Weekly unit report · for the facility manager</span><br />{I.headline}</span>}
          right={<><button className="btn primary" onClick={share} disabled={shared || !I.issues.length}>{shared ? 'Sent to O&M ✓' : 'Raise work orders'}</button><button className="btn" onClick={() => window.print()}>Print / PDF</button></>} pad={false}>
          <div className="grid g3" style={{ gap: 0 }}>
            {[['What happened', I.happened], ['What it means', I.means], ['What to do', I.todo]].map(([h, t], i) => (
              <div key={h} style={{ padding: '12px 14px', borderLeft: i ? '1px solid var(--line)' : undefined }}><div className="label cy" style={{ marginBottom: 6 }}>{h}</div><div style={{ fontSize: 13 }}>{t}</div></div>
            ))}
          </div>
          <table className="t" style={{ borderTop: '1px solid var(--line)' }}>
            <thead><tr><th>#</th><th>Issue</th><th>Operational impact</th><th>Energy</th><th>Next action</th></tr></thead>
            <tbody>
              {I.issues.map(f => (
                <tr key={f.id} className="click" onClick={() => onHighlight(f.comps, SEV_C[f.sev], f.id)}>
                  <td className="mono" style={{ color: SEV_C[f.sev], fontWeight: 600 }}>{f.n}</td>
                  <td><div style={{ color: SEV_C[f.sev], fontWeight: 600 }}>{f.title} <PTag p={f.problem} /></div><div className="mono t3" style={{ fontSize: 10 }}>{f.points.join(' · ')}</div></td>
                  <td style={{ maxWidth: 420 }}>{f.impact ?? f.line}</td>
                  <td className="mono dq" style={{ fontSize: 11 }}>{f.energy}</td>
                  <td className="t2">{f.next}</td>
                </tr>
              ))}
              {!I.issues.length && <tr><td colSpan={5} className="empty">No open issues this week</td></tr>}
            </tbody>
          </table>
        </Panel>
        <div className="grid" style={{ alignContent: 'start' }}>
          <Panel title={<span>Energy this week <PTag p="P06" /></span>}>
            <div className="mono" style={{ fontSize: 24, color: Math.abs(I.energy.devPct) > 12 ? C.am : C.t1 }}>{pct(I.energy.devPct)}</div>
            <div className="t2">vs the unit's weather- and occupancy-normalised model. Today {f0(I.energy.todayKwh)} kWh (expected {f0(I.energy.expectedKwh)}).</div>
          </Panel>
          <Panel title={`Data coverage · ${dc.total} points`}>
            <div style={{ display: 'flex', height: 8, gap: 2 }}>
              <i style={{ flex: dc.live, background: C.cy }} /><i style={{ flex: dc.stuck || 0.0001, background: C.dq }} /><i style={{ flex: dc.missing || 0.0001, background: C.cr }} />
            </div>
            <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: 6 }}>
              <span className="cy">{dc.live} live</span><span className="dq">{dc.stuck} stuck</span><span className="cr">{dc.missing} missing</span>
            </div>
          </Panel>
          <Panel title="Work orders" pad={false}>
            {I.workOrders.length ? I.workOrders.map(w => <div key={w.id} className="list-row"><div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="mono">{w.id}</b><span className="mono t3" style={{ fontSize: 10 }}>{w.status.toUpperCase()}</span></div><span className="t2">{w.title}</span></div>) : <div className="empty">None raised yet</div>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
