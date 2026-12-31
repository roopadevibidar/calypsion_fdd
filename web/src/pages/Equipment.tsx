import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { C, f0, f1, f2, pct, money } from '../lib/format';
import { Panel, Kpi, Loading, PTag, Bar, Seg, SevPill } from '../components/ui';
import { LineChart, Spark } from '../components/charts';
import type { CoilHealth, DuctLeak } from './types';

export interface FleetMotor { id: string; type: string; floor: string; unit: string; status: string; score: number; kwNow: number; kwCurve: number; residualPct: number; vib: number; vibZone: string; bearingC: number; runHours: number; diagnosis: string; action: string; trend?: { day: string; residualPct: number | null; vib: number | null }[] }
export interface Chillers { now: { id: string; on: boolean; tr: number; load: number; condApproach: number; evapApproach: number; lift: number; kwPerTr: number; kw: number; foulingM2KperKw: number }[]; trend: { day: string; approach: (number | null)[]; kwPerTr: (number | null)[]; conductivity: number }[]; water: { conductivity: number; cycles: number; target: number; blowdownOk: boolean }; foulingAllowance: number }
type MotorFilter = 'all' | 'ahu' | 'plant' | 'flagged';

export function EquipmentPage() {
  const d = useApi<{ fleet: FleetMotor[]; chillers: Chillers; coils: CoilHealth[]; ducts: DuctLeak[] }>('/equipment', 120_000);
  const [mf, setMf] = useState<MotorFilter>('flagged');
  const nav = useNavigate();
  if (!d.data) return <Loading what="ANALYSING SITE EQUIPMENT" />;
  const { fleet, chillers, coils, ducts } = d.data;
  const goUnit = (m: FleetMotor) => (m.type === 'AHU fan' ? nav(`/ahu/${m.unit}/analyse`) : nav('/plant#motors'));
  const flaggedMotor = (m: FleetMotor) => m.status === 'alert' || m.status === 'danger';
  const ms = fleet.filter(m => mf === 'all' || (mf === 'ahu' ? m.type === 'AHU fan' : mf === 'plant' ? m.type !== 'AHU fan' : flaggedMotor(m) || m.status === 'watch')).sort((a, b) => a.score - b.score);
  const cs = [...coils].sort((a, b) => (b.uaLossPct ?? 0) + b.dpRatio * 10 - (a.uaLossPct ?? 0) - a.dpRatio * 10);
  const ds = [...ducts].sort((a, b) => b.leakPct - a.leakPct);
  const flagged = (x: boolean) => (x ? { color: C.am } : undefined);
  const scaledCh = chillers.now.filter(c => c.on && c.foulingM2KperKw > chillers.foulingAllowance * 1.5);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Equipment condition</h1><p>Every motor on site (AHU and TFA fans, cooling-tower fans, chilled- and condenser-water pumps), every coil, the chiller tube bundles and the ductwork. Each check is normalised for load (fan and pump affinity laws, airflow, duty), so a busy day doesn't look like a fault.</p></div></div>
      <div className="grid g4">
        <Kpi label="Motors needing attention" value={fleet.filter(flaggedMotor).length} unit={`/ ${fleet.length}`} sub={fleet.filter(flaggedMotor).map(m => m.id).join(' · ') || 'none'} color={C.am} />
        <Kpi label="Coils fouled (air side)" value={coils.filter(c => c.airSide !== 'clean').length} unit={`/ ${coils.length}`} sub="ΔP ≥ 1.5× clean" />
        <Kpi label="Scaling (coils + chillers)" value={coils.filter(c => c.waterSide === 'scaling').length + scaledCh.length} sub={[...coils.filter(c => c.waterSide === 'scaling').map(c => c.id), ...scaledCh.map(c => c.id + ' condenser')].join(' · ')} color={C.am} />
        <Kpi label="Duct systems leaking" value={ducts.filter(x => x.status === 'leak').length} unit={`/ ${ducts.length}`} sub={money(ducts.reduce((p, x) => p + (x.status === 'leak' ? x.penaltyCostYear : 0), 0)) + ' / yr fan penalty'} />
      </div>
      <Panel id="motors" title={<span>Motor health · {fleet.length} motors <PTag p="P01" /></span>} pad={false} right={<Seg value={mf} onChange={setMf} options={[['flagged', 'NEEDS ATTENTION'], ['plant', 'PLANT'], ['ahu', 'AHU FANS'], ['all', 'ALL']]} />}
        note="Power vs curve: measured kW against what the fan or pump curve predicts at this speed (AHU fans fitted per unit on a clean month and corrected for filter ΔP). Low power on a pump means less water moved. Vibration zones per ISO 10816-3.">
        <div className="tablewrap" style={{ maxHeight: 420 }}>
          <table className="t">
            <thead><tr><th>Motor</th><th>Type</th><th>Health</th><th className="r">kW now</th><th className="r">vs curve</th><th>30 days</th><th className="r">Vibration</th><th>Zone</th><th className="r">Bearing</th><th>Diagnosis</th></tr></thead>
            <tbody>{ms.map(m => (
              <tr key={m.id} className="click" onClick={() => goUnit(m)}>
                <td><b>{m.id.replace('-AHU0', ' AHU 0')}</b></td>
                <td className="t2">{m.type}</td>
                <td style={{ width: 110 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="mono" style={{ width: 24 }}>{m.status === 'off' ? '—' : m.score}</span><div style={{ flex: 1 }}><Bar value={m.score} color={m.score < 60 ? C.am : C.cy} /></div></div></td>
                <td className="r num">{f1(m.kwNow)}</td>
                <td className="r num" style={flagged(Math.abs(m.residualPct) >= 10)}>{pct(m.residualPct)}</td>
                <td>{m.trend ? <Spark values={m.trend.map(x => x.vib)} width={80} height={20} baseline={2.8} color={flaggedMotor(m) ? C.am : '#18A0B6'} /> : <span className="t3 mono" style={{ fontSize: 10 }}>stable</span>}</td>
                <td className="r num" style={flagged(m.vib > 2.8)}>{f1(m.vib)} mm/s</td>
                <td className="mono" style={flagged(m.vibZone !== 'A/B')}>{m.vibZone}</td>
                <td className="r num">{f0(m.bearingC)} °C</td>
                <td className="t2" style={{ fontSize: 12, maxWidth: 380 }}>{m.status === 'ok' || m.status === 'off' ? '—' : m.diagnosis}</td>
              </tr>))}
              {!ms.length && <tr><td colSpan={10} className="empty">No motors in this filter</td></tr>}</tbody>
          </table>
        </div>
      </Panel>
      <Panel id="coils" title={<span>Coil condition · air side and water side <PTag p="P02" /> <PTag p="P03" /></span>} pad={false} note="Air side: coil ΔP normalised to design airflow vs its clean reference. Water side: UA (kW/K) from coil duty and LMTD (energy-valve flow and temperatures), normalised for part load, vs the unit's own reference six months ago. Falling UA with low CHW ΔT means scale on the tubes.">
        <span id="scaling" className="anchor" />
        <div className="tablewrap" style={{ maxHeight: 360 }}>
          <table className="t">
            <thead><tr><th>Unit</th><th className="r">Coil ΔP vs clean</th><th>Air side</th><th className="r">UA loss</th><th className="r">CHW ΔT</th><th>Water side</th><th>Drain / pipework</th><th>Action</th></tr></thead>
            <tbody>{cs.map(c => (
              <tr key={c.id} className="click" onClick={() => nav(`/ahu/${c.id}/analyse`)}>
                <td><b>{c.floor} {c.name}</b></td>
                <td className="r num" style={flagged(c.dpRatio >= 1.5)}>{f2(c.dpRatio)}×</td>
                <td className="mono" style={{ fontSize: 10.5, ...flagged(c.airSide !== 'clean') }}>{c.airSide.toUpperCase()}</td>
                <td className="r num" style={flagged((c.uaLossPct ?? 0) >= 15)}>{c.uaLossPct == null ? '—' : f0(c.uaLossPct) + ' %'}</td>
                <td className="r num" style={flagged(c.chwDt < 3.5 && c.waterSide !== 'unknown')}>{c.waterSide === 'unknown' ? '—' : f1(c.chwDt) + ' K'}</td>
                <td className="mono" style={{ fontSize: 10.5, color: c.waterSide === 'scaling' ? C.am : c.waterSide === 'unknown' ? C.dq : C.t3 }}>{c.waterSide === 'unknown' ? 'NO DATA' : c.waterSide.toUpperCase()}</td>
                <td className="mono" style={{ fontSize: 10.5, color: c.drainPan || c.diagnosis.some(x => x.includes('sweating')) ? C.am : c.drainEventsToday ? C.t2 : C.t3 }}>{c.drainPan ? 'DRAIN HIGH' : c.diagnosis.some(x => x.includes('sweating')) ? 'PIPE SWEATING' : c.drainEventsToday ? `${c.drainEventsToday} today` : 'OK'}</td>
                <td className="t2" style={{ fontSize: 12, maxWidth: 360 }}>{c.actions[0] ?? '—'}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Panel>
      <Panel id="chillers" title={<span>Chiller tube scaling · condenser approach <PTag p="P03" /></span>}
        note={`Condenser approach = condensing temperature − leaving condenser water. Clean tubes run 1.1–1.7 K; scale raises it and the chiller's kW/TR. Fouling factor is A·(1/UA − 1/UA clean); the usual design allowance is ${chillers.foulingAllowance} m²K/kW.`}>
        <div className="grid g-2-1" style={{ gap: 14 }}>
          <LineChart x={chillers.trend.map((_, i) => i)} xFmt={i => chillers.trend[Math.round(i)]?.day ?? ''} height={170} unit="K" digits={2}
            series={chillers.now.map((c, i) => ({ name: c.id + ' condenser approach', values: chillers.trend.map(p => p.approach[i]), color: c.id === 'CH-02' ? '#C0841A' : i ? '#9670E0' : '#18A0B6' }))}
            thresholds={[{ y: 2.5, label: 'clean ≤ 1.7 K · act above 2.5 K', color: C.am }]} yMin={0} />
          <table className="t">
            <thead><tr><th>Chiller</th><th className="r">Approach</th><th className="r">kW/TR</th><th className="r">Fouling</th></tr></thead>
            <tbody>{chillers.now.map(c => (
              <tr key={c.id}><td><b>{c.id}</b> {!c.on && <span className="t3 mono" style={{ fontSize: 10 }}>OFF</span>}</td>
                <td className="r num" style={flagged(c.on && c.condApproach > 2.5)}>{c.on ? f1(c.condApproach) + ' K' : '—'}</td>
                <td className="r num">{c.on ? f2(c.kwPerTr) : '—'}</td>
                <td className="r num" style={flagged(c.on && c.foulingM2KperKw > chillers.foulingAllowance * 1.5)}>{c.on ? c.foulingM2KperKw.toFixed(3) : '—'}</td></tr>))}</tbody>
          </table>
        </div>
        <div style={{ marginTop: 8, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {!chillers.water.blowdownOk && <SevPill sev="warn" label="ROOT CAUSE" />}
          <span style={{ fontSize: 12.5 }}>Cooling-tower water: <b className="mono">{f0(chillers.water.conductivity)} µS/cm</b> · {f1(chillers.water.cycles)} cycles of concentration (target &lt; {chillers.water.target} µS/cm). {chillers.water.blowdownOk ? 'Blow-down working.' : 'Blow-down has stopped, so dissolved solids deposit as scale in the condensers.'}</span>
        </div>
      </Panel>
      <Panel id="ducts" title={<span>Duct air leakage <PTag p="P04" /></span>} pad={false} note="Air lost = 1 − Σ VAV airflow / AHU supply airflow. The branch that delivers least against its design share, with the lowest static, is the suspect. Fan penalty is the extra fan power spent pushing air that leaks.">
        <div className="tablewrap" style={{ maxHeight: 360 }}>
          <table className="t">
            <thead><tr><th>Unit</th><th className="r">Supply</th><th className="r">Σ VAV</th><th className="r">Lost</th><th>60 days</th><th>Suspect branch</th><th className="r">Fan penalty</th><th className="r">Cost / yr</th></tr></thead>
            <tbody>{ds.map(x => (
              <tr key={x.id} className="click" onClick={() => nav(`/ahu/${x.id}/analyse`)}>
                <td><b>{x.floor} {x.name}</b></td>
                <td className="r num">{f0(x.supplyLs)} L/s</td>
                <td className="r num">{f0(x.vavSumLs)} L/s</td>
                <td className="r num" style={flagged(x.status === 'leak')}>{f1(x.leakPct)} %</td>
                <td>{x.trend ? <Spark values={x.trend.map(p => p.leakPct)} width={80} height={20} baseline={10} color={x.status === 'leak' ? C.am : '#18A0B6'} /> : null}</td>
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
