import { useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { C, f0, f1, f2, pct, money } from '../lib/format';
import { Panel, Kpi, Loading, PTag, Bar } from '../components/ui';
import type { MotorHealth, CoilHealth, DuctLeak } from './types';

export function EquipmentPage() {
  const d = useApi<{ motors: MotorHealth[]; coils: CoilHealth[]; ducts: DuctLeak[] }>('/equipment', 120_000);
  const nav = useNavigate();
  if (!d.data) return <Loading what="ANALYSING 27 UNITS" />;
  const { motors, coils, ducts } = d.data;
  const go = (id: string) => nav(`/ahu/${id}/analyse`);
  const ms = [...motors].sort((a, b) => a.score - b.score);
  const cs = [...coils].sort((a, b) => (b.uaLossPct ?? 0) + b.dpRatio * 10 - (a.uaLossPct ?? 0) - a.dpRatio * 10);
  const ds = [...ducts].sort((a, b) => b.leakPct - a.leakPct);
  const flagged = (x: boolean) => (x ? { color: C.am } : undefined);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Equipment condition</h1><p>Fleet view of fan motors, coils and ductwork across all 27 air handlers. Each check is normalised for load (fan affinity laws, airflow, coil duty), so a busy day doesn't look like a fault.</p></div></div>
      <div className="grid g4">
        <Kpi label="Motors needing attention" value={motors.filter(m => m.status !== 'ok').length} unit={`/ ${motors.length}`} sub="power above curve or vibration zone C/D" color={C.am} />
        <Kpi label="Coils fouled (air side)" value={coils.filter(c => c.airSide !== 'clean').length} unit={`/ ${coils.length}`} sub="ΔP ≥ 1.5× clean" />
        <Kpi label="Coils scaling (water side)" value={coils.filter(c => c.waterSide === 'scaling').length} unit={`/ ${coils.filter(c => c.waterSide !== 'unknown').length}`} sub={`${coils.filter(c => c.waterSide === 'unknown').length} unit(s) without trustworthy CHW data`} />
        <Kpi label="Duct systems leaking" value={ducts.filter(x => x.status === 'leak').length} unit={`/ ${ducts.length}`} sub={money(ducts.reduce((p, x) => p + (x.status === 'leak' ? x.penaltyCostYear : 0), 0)) + ' / yr fan penalty'} />
      </div>
      <Panel id="motors" title={<span>Fan motor health <PTag p="P01" /></span>} pad={false} note="Power vs affinity curve: measured kW divided by the kW the fan curve predicts at this speed (fitted on a clean reference month, corrected for filter ΔP). Vibration zones per ISO 10816-3.">
        <div className="tablewrap" style={{ maxHeight: 360 }}>
          <table className="t">
            <thead><tr><th>Unit</th><th>Health</th><th className="r">kW now</th><th className="r">vs curve</th><th className="r">Vibration</th><th>Zone</th><th className="r">Bearing</th><th className="r">Run hours</th><th>Diagnosis</th></tr></thead>
            <tbody>{ms.map(m => (
              <tr key={m.id} className="click" onClick={() => go(m.id)}>
                <td><b>{m.floor} {m.name}</b></td>
                <td style={{ width: 120 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="mono" style={{ width: 24 }}>{m.score}</span><div style={{ flex: 1 }}><Bar value={m.score} color={m.score < 60 ? C.am : C.cy} /></div></div></td>
                <td className="r num">{f1(m.kwNow)}</td>
                <td className="r num" style={flagged(m.residualPct >= 10)}>{pct(m.residualPct)}</td>
                <td className="r num" style={flagged(m.vib > 2.8)}>{f1(m.vib)} mm/s</td>
                <td className="mono" style={flagged(m.vibZone !== 'A/B')}>{m.vibZone}</td>
                <td className="r num">{f0(m.bearingC)} °C</td>
                <td className="r num t2">{f0(m.runHours)}</td>
                <td className="t2" style={{ fontSize: 12, maxWidth: 380 }}>{m.status === 'ok' ? '—' : m.diagnosis}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Panel>
      <Panel id="coils" title={<span>Coil condition · air side and water side <PTag p="P02" /> <PTag p="P03" /></span>} pad={false} note="Air side: coil ΔP normalised to design airflow vs its clean reference. Water side: UA (kW/K) from coil duty and LMTD, normalised for part load, vs the unit's own reference six months ago. Falling UA with low CHW ΔT means scale on the tubes.">
        <span id="scaling" className="anchor" />
        <div className="tablewrap" style={{ maxHeight: 360 }}>
          <table className="t">
            <thead><tr><th>Unit</th><th className="r">Coil ΔP vs clean</th><th>Air side</th><th className="r">UA loss</th><th className="r">CHW ΔT</th><th>Water side</th><th>Drain pan</th><th>Action</th></tr></thead>
            <tbody>{cs.map(c => (
              <tr key={c.id} className="click" onClick={() => go(c.id)}>
                <td><b>{c.floor} {c.name}</b></td>
                <td className="r num" style={flagged(c.dpRatio >= 1.5)}>{f2(c.dpRatio)}×</td>
                <td className="mono" style={{ fontSize: 10.5, ...flagged(c.airSide !== 'clean') }}>{c.airSide.toUpperCase()}</td>
                <td className="r num" style={flagged((c.uaLossPct ?? 0) >= 15)}>{c.uaLossPct == null ? '—' : f0(c.uaLossPct) + ' %'}</td>
                <td className="r num" style={flagged(c.chwDt < 3.5 && c.waterSide !== 'unknown')}>{c.waterSide === 'unknown' ? '—' : f1(c.chwDt) + ' K'}</td>
                <td className="mono" style={{ fontSize: 10.5, color: c.waterSide === 'scaling' ? C.am : c.waterSide === 'unknown' ? C.dq : C.t3 }}>{c.waterSide === 'unknown' ? 'NO DATA' : c.waterSide.toUpperCase()}</td>
                <td className="mono" style={{ fontSize: 10.5, color: c.drainPan ? C.am : c.drainEventsToday ? C.t2 : C.t3 }}>{c.drainPan ? 'HIGH' : c.drainEventsToday ? `${c.drainEventsToday} today` : 'OK'}</td>
                <td className="t2" style={{ fontSize: 12, maxWidth: 360 }}>{c.actions[0] ?? '—'}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Panel>
      <Panel id="ducts" title={<span>Duct air leakage <PTag p="P04" /></span>} pad={false} note="Air lost = 1 − Σ VAV airflow / AHU supply airflow. The branch that delivers least against its design share, with the lowest static, is the suspect. Fan penalty is the extra fan power spent pushing air that leaks.">
        <div className="tablewrap" style={{ maxHeight: 360 }}>
          <table className="t">
            <thead><tr><th>Unit</th><th className="r">Supply</th><th className="r">Σ VAV</th><th className="r">Lost</th><th>Suspect branch</th><th className="r">Fan penalty</th><th className="r">Cost / yr</th></tr></thead>
            <tbody>{ds.map(x => (
              <tr key={x.id} className="click" onClick={() => go(x.id)}>
                <td><b>{x.floor} {x.name}</b></td>
                <td className="r num">{f0(x.supplyLs)} L/s</td>
                <td className="r num">{f0(x.vavSumLs)} L/s</td>
                <td className="r num" style={flagged(x.status === 'leak')}>{f1(x.leakPct)} %</td>
                <td style={flagged(x.status === 'leak')}>{x.branches.find(b => b.suspect)?.label ?? '—'}</td>
                <td className="r num">{f1(x.fanPenaltyKw)} kW</td>
                <td className="r num t2">{money(x.penaltyCostYear)}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
