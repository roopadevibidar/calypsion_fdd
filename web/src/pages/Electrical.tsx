import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { C, f0, f1, clock } from '../lib/format';
import { Panel, Kpi, Loading, PTag, Callout, SevPill } from '../components/ui';
import { LineChart } from '../components/charts';
import type { FleetMotor } from './Equipment';

interface Elec {
  events: { id: string; ahu: string; floor: string; panel: string; at: number; code: string; text: string; resetAt?: number; manualReset: boolean; stillTripped: boolean; downMin: number }[];
  clusters: { id: string; at: number; label: string; units: string[]; panels: string[]; commonPanel: string | null; parent: string | null; verdict: string; code: string; text: string; stillTripped: string[]; recurrence: number }[];
  trippedNow: { id: string; since: number; code: string; manualReset: boolean }[];
  cams: { id: string; spots: { label: string; tempC: number; hot: boolean }[] }[];
  hot: { cam: string; label: string; tempC: number }[];
  findings: string[]; actions: string[];
  voltage: { panel: string; points: { t: number; v: number }[] };
  panels: { id: string; name: string; parent: string; feeds: string[]; trippedNow: string[] }[];
  motors: FleetMotor[];
}
const unit = (id: string) => id.replace('-AHU0', ' AHU 0');

export function ElectricalPage() {
  const d = useApi<Elec>('/electrical', 30_000);
  const nav = useNavigate();
  if (!d.data) return <Loading />;
  const E = d.data;
  const common = E.clusters.filter(c => c.verdict === 'common-cause');
  return (
    <div className="page">
      <div className="page-head"><div><h1>Electrical · power trips <PTag p="P05" /></h1><p>Trips across the whole site: AHU drives, cooling-tower fans, pumps and VRV systems, from the BMS event log and the VRV gateway. Trips on several units within seconds are grouped; when they share a feeder, the cause is upstream of the units rather than in the motors.</p></div></div>
      <div className="grid g4">
        <Kpi label="Units tripped now" value={E.trippedNow.length} sub={E.trippedNow.map(t => unit(t.id)).join(', ') || 'none'} color={E.trippedNow.length ? C.cr : C.t1} />
        <Kpi label="Trip events · 30 days" value={E.events.length} sub={`${E.clusters.length} incidents`} />
        <Kpi label="Common-cause incidents" value={common.length} sub={common[0] ? `${common[0].commonPanel ?? common[0].parent} · ${common[0].code}` : '—'} color={common.length ? C.am : C.t1} />
        <Kpi label="Panel hot spots" value={E.hot.length} sub={E.hot[0] ? `${E.hot[0].label} ${f0(E.hot[0].tempC)} °C` : 'all below 70 °C'} color={E.hot.length ? C.am : C.t1} />
      </div>
      <div className="grid g-2-1">
        <Panel title="Diagnosis">
          {E.findings.map((f, i) => <p key={i} style={{ margin: '0 0 8px', fontSize: 13 }}>{f}</p>)}
          {E.actions.length > 0 && <>
            <div className="label" style={{ margin: '10px 0 4px' }}>Actions</div>
            <ol style={{ margin: 0, paddingLeft: 18 }}>{E.actions.map((a, i) => <li key={i} style={{ fontSize: 12.5, marginBottom: 4 }}>{a}</li>)}</ol>
          </>}
        </Panel>
        <Panel title={`Feeder voltage · ${E.voltage.panel}`} note="Sag at the moment the drives tripped (DC-bus undervoltage typically below ~85 %).">
          <LineChart x={E.voltage.points.map(p => p.t)} xFmt={t => { const d = new Date(t); return clock(t) + ':' + String(d.getUTCSeconds()).padStart(2, '0'); }} height={150} unit="%" series={[{ name: 'Voltage', values: E.voltage.points.map(p => p.v) }]} thresholds={[{ y: 85, label: 'VFD undervoltage ≈ 85 %', color: C.cr }]} yMin={70} yMax={105} />
        </Panel>
      </div>
      <Panel title="Trip incidents · last 30 days" pad={false}>
        <table className="t">
          <thead><tr><th>When</th><th>Units</th><th>Feeder</th><th>Fault code</th><th>Verdict</th><th className="r">Recurrence</th><th>Still tripped</th></tr></thead>
          <tbody>{E.clusters.map(c => (
            <tr key={c.id}>
              <td className="mono">{c.label}</td>
              <td>{c.units.map(u => <Link key={u} to={/^\d+F-AHU/.test(u) ? `/ahu/${u}/diagnose` : /^VRV/.test(u) ? '/plant#vrv' : '/equipment#motors'} style={{ marginRight: 8 }}>{unit(u)}</Link>)}</td>
              <td className="mono">{c.commonPanel ?? c.panels.join(', ')}</td>
              <td className="mono">{c.code} <span className="t2">{c.text}</span></td>
              <td>{c.verdict === 'common-cause' ? <SevPill sev="warn" label="COMMON CAUSE" /> : <SevPill sev="data" label="SINGLE UNIT" />}</td>
              <td className="r num">{c.recurrence}×</td>
              <td className="mono" style={{ color: c.stillTripped.length ? C.cr : C.t3 }}>{c.stillTripped.length ? c.stillTripped.map(unit).join(', ') : 'reset'}</td>
            </tr>))}</tbody>
        </table>
      </Panel>
      <div className="grid g2">
        <Panel title="Feeders and the units they supply" pad={false}>
          {E.panels.map(p => (
            <div key={p.id} className="list-row">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="mono">{p.id}</b><span className="mono t3" style={{ fontSize: 10.5 }}>from {p.parent}</span></div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{p.feeds.map(f => <span key={f} className="mono" style={{ fontSize: 10.5, padding: '1px 5px', border: '1px solid', borderColor: p.trippedNow.includes(f) ? C.cr : '#22385A', color: p.trippedNow.includes(f) ? C.cr : C.t2 }}>{unit(f)}</span>)}</div>
            </div>
          ))}
        </Panel>
        <Panel title={<span>Panel thermography <PTag p="P13" /></span>} note="Fixed thermal cameras on the MCCs. The same partner integration that watches for rodents (Safety) reports electrical hot spots.">
          {E.cams.map(c => (
            <div key={c.id} style={{ marginBottom: 10 }}>
              <div className="label">{c.id}</div>
              {c.spots.map(s => (
                <div key={s.label} style={{ display: 'grid', gridTemplateColumns: '1fr 70px 120px', gap: 8, alignItems: 'center', padding: '4px 0', borderBottom: '1px solid var(--line-soft)' }}>
                  <span style={{ fontSize: 12 }}>{s.label}</span>
                  <span className="mono r" style={{ color: s.hot ? C.cr : C.t1, textAlign: 'right' }}>{f1(s.tempC)} °C</span>
                  <div className="bar"><i style={{ width: Math.min(100, (s.tempC / 100) * 100) + '%', background: s.hot ? C.cr : s.tempC > 55 ? C.am : C.cy }} /></div>
                </div>
              ))}
            </div>
          ))}
          {E.hot.length > 0 && <Callout color={C.cr}>{E.hot[0].label} is above the 70 °C limit. Inspect and re-torque at the next shutdown window; this is the likely source of the feeder voltage dips.</Callout>}
        </Panel>
      </div>
      <Panel title={<span>Motors that tripped or need attention <PTag p="P01" /></span>} pad={false} right={<Link to="/equipment#motors" className="mono" style={{ fontSize: 10.5 }}>ALL MOTORS →</Link>} note="Single-unit trips (overcurrent) point at the motor or drive. Check motor health before resetting repeatedly.">
        <table className="t">
          <thead><tr><th>Motor</th><th className="r">Health</th><th className="r">Power</th><th className="r">Power vs curve</th><th className="r">Vibration</th><th>Diagnosis</th></tr></thead>
          <tbody>{E.motors.filter(m => E.events.some(e => e.ahu === m.unit || e.ahu === m.id) || m.status === 'alert' || m.status === 'danger').map(m => (
            <tr key={m.id} className="click" onClick={() => nav(m.type === 'AHU fan' ? `/ahu/${m.unit}/analyse` : '/equipment#motors')}>
              <td><b>{m.id.replace('-AHU0', ' AHU 0')}</b> <span className="t3" style={{ fontSize: 11 }}>{m.type}</span></td><td className="r num">{m.status === 'off' ? '—' : m.score}</td><td className="r num">{f1(m.kwNow)} kW</td>
              <td className="r num">{m.residualPct >= 0 ? '+' : ''}{f0(m.residualPct)} %</td><td className="r num">{f1(m.vib)} mm/s</td>
              <td className="t2" style={{ fontSize: 12 }}>{m.diagnosis}</td>
            </tr>))}</tbody>
        </table>
      </Panel>
    </div>
  );
}
