import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { C, f0, f1, f2, pct, money, kwh } from '../lib/format';
import { Panel, Kpi, Loading, PTag, Seg, Callout } from '../components/ui';
import { PairBars, Spark } from '../components/charts';
import type { UnitEnergy } from './types';

interface Fleet { nowKw: number; todayActual: number; todayExpected: number; daily: { day: string; actual: number; expected: number }[]; forecast: { day: string; expected: number; oatMax: number }[]; units: UnitEnergy[]; tariff: number; currency: string; ef: number }
interface Carbon { months: { key: string; label: string; kwh: number; fanKwh: number; coolKwh: number; tco2e: number; days: number }[]; totalKwh: number; totalTco2e: number; intensityKwhM2: number; gfaM2: number; ef: number; atRisk: { id: string; excessKwhDay: number; tco2eYear: number; costYear: number }[]; scope: string; refrigerant: { gas: string; gwp: number; note: string } }

export function EnergyPage() {
  const fe = useApi<Fleet>('/energy', 120_000);
  const cb = useApi<Carbon>('/sustainability', 600_000);
  const [sort, setSort] = useState<'dev' | 'kwh' | 'id'>('dev');
  const nav = useNavigate();
  if (!fe.data) return <Loading what="FITTING ENERGY MODELS" />;
  const F = fe.data, cur = F.currency;
  const units = [...F.units].sort((a, b) => sort === 'dev' ? Math.abs(b.devPct) + Math.abs(b.fanDevPct) / 3 - Math.abs(a.devPct) - Math.abs(a.fanDevPct) / 3 : sort === 'kwh' ? b.today.actual - a.today.actual : a.id.localeCompare(b.id, undefined, { numeric: true }));
  const C12 = cb.data;
  return (
    <div className="page">
      <div className="page-head"><div><h1>Energy & Carbon <PTag p="P06" /> <PTag p="P09" /></h1><p>Every air handler has its own baseline model trained on weather, schedule and occupancy. Actual use is compared with what the model expects, and the same model forecasts the week ahead. Monthly energy converts to emissions for ESG reporting.</p></div></div>
      <div className="grid g4">
        <Kpi label="HVAC demand now" value={f0(F.nowKw)} unit="kW" sub="27 AHU fans + attributed chiller plant" />
        <Kpi label="Today vs expected" value={pct((F.todayActual / F.todayExpected - 1) * 100)} sub={`${kwh(F.todayActual)} of ${kwh(F.todayExpected)} expected so far`} color={Math.abs(F.todayActual / F.todayExpected - 1) > 0.08 ? C.am : C.t1} />
        <Kpi label="Last 12 months" value={C12 ? f0(C12.totalTco2e) : '…'} unit="tCO₂e" sub={C12 ? `${kwh(C12.totalKwh)} · grid factor ${C12.ef} kg/kWh` : 'computing'} />
        <Kpi label="Energy intensity" value={C12 ? f1(C12.intensityKwhM2) : '…'} unit="kWh/m²·yr" sub={C12 ? `HVAC only · ${f0(C12.gfaM2)} m² GFA` : ''} />
      </div>
      <div className="grid g-2-1">
        <Panel title="Building HVAC energy · actual vs model" right={<span className="mono t3" style={{ fontSize: 10 }}>kWh per day</span>}>
          <PairBars labels={F.daily.map(d => d.day)} a={F.daily.map(d => d.actual)} b={F.daily.map(d => d.expected)} aName="Actual" bName="Expected (model)" unit="kWh" height={190} highlight={F.daily.length - 1} />
        </Panel>
        <Panel title="Forecast · next 7 days" note="From the weather forecast and the occupancy schedule. Use it to plan chiller staging and budget.">
          <table className="t"><thead><tr><th>Day</th><th className="r">Max OAT</th><th className="r">Expected</th><th className="r">Cost</th></tr></thead>
            <tbody>{F.forecast.map(f => <tr key={f.day}><td className="mono">{f.day}</td><td className="r num">{f1(f.oatMax)} °C</td><td className="r num">{kwh(f.expected)}</td><td className="r num t2">{money(f.expected * F.tariff, cur)}</td></tr>)}</tbody>
          </table>
        </Panel>
      </div>
      <Panel title="Per-unit energy · last 7 days vs model" pad={false} right={<Seg value={sort} onChange={setSort} options={[['dev', 'BY DEVIATION'], ['kwh', 'BY USE'], ['id', 'BY UNIT']]} />}
        note="Deviation is split into fan and cooling energy so the cause is visible: fan-only deviation points to airflow or drive problems; cooling-only to coil or plant problems. Click a row to open the unit.">
        <div className="tablewrap" style={{ maxHeight: 480 }}>
          <table className="t">
            <thead><tr><th>Unit</th><th className="r">Now kW</th><th className="r">Today kWh</th><th className="r">Expected</th><th>7 days</th><th className="r">Total</th><th className="r">Fan</th><th className="r">Cooling</th><th className="r">Model R²</th><th>Flag</th></tr></thead>
            <tbody>
              {units.map(u => (
                <tr key={u.id} className="click" onClick={() => nav(`/ahu/${u.id}/analyse`)}>
                  <td><b>{u.floor} {u.name}</b></td>
                  <td className="r num">{f1(u.nowKw)}</td>
                  <td className="r num">{f0(u.today.actual)}</td>
                  <td className="r num t2">{f0(u.today.expected)}</td>
                  <td><Spark values={u.week.map(w => (w.expected > 1 ? w.actual / w.expected : null))} baseline={1} width={90} height={22} /></td>
                  <td className="r num" style={{ color: u.flag === 'high' ? C.am : u.flag === 'low' ? C.dq : C.t1 }}>{pct(u.devPct)}</td>
                  <td className="r num" style={{ color: Math.abs(u.fanDevPct) > 15 ? C.am : C.t2 }}>{pct(u.fanDevPct)}</td>
                  <td className="r num" style={{ color: Math.abs(u.coolDevPct) > 15 ? C.am : C.t2 }}>{pct(u.coolDevPct)}</td>
                  <td className="r num t3">{f2(u.r2)}</td>
                  <td className="mono" style={{ fontSize: 10.5, color: u.flag === 'high' ? C.am : u.flag === 'low' ? C.dq : C.t3 }}>{u.flag === 'high' ? 'ABOVE MODEL' : u.flag === 'low' ? 'BELOW MODEL' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="grid g-2-1" id="carbon">
        <Panel title={<span>Sustainability · monthly HVAC energy and emissions <PTag p="P09" /></span>} right={<a className="btn sm" href="/api/sustainability.csv">Export ESG CSV</a>} note={C12?.scope}>
          {C12 ? <MonthBars months={C12.months} /> : <Loading what="INTEGRATING 12 MONTHS" />}
        </Panel>
        <div className="grid" style={{ alignContent: 'start' }}>
          <Panel title="Carbon at risk from open faults" pad={false} note="Excess energy above the model on units flagged high, projected over a year if not fixed.">
            {C12?.atRisk.length ? C12.atRisk.map(r => (
              <div key={r.id} className="list-row click" onClick={() => nav(`/ahu/${r.id}/analyse`)}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{r.id.replace('-', ' ')}</b><span className="mono am">{f1(r.tco2eYear)} tCO₂e/yr</span></div>
                <span className="mono t2" style={{ fontSize: 11 }}>+{f0(r.excessKwhDay)} kWh/day · {money(r.costYear, cur)}/yr</span>
              </div>
            )) : <div className="empty">No units above their model</div>}
          </Panel>
          {C12 && <Callout color={C.dq}><b>Refrigerant ({C12.refrigerant.gas}, GWP {C12.refrigerant.gwp})</b><div className="t2" style={{ fontSize: 12, marginTop: 4 }}>{C12.refrigerant.note} An active refrigerant alarm is open on Safety.</div></Callout>}
        </div>
      </div>
    </div>
  );
}

function MonthBars({ months }: { months: Carbon['months'] }) {
  const max = Math.max(...months.map(m => m.tco2e / m.days * 30));
  return (
    <div>
      <div style={{ display: 'flex', gap: 14, marginBottom: 6, font: '400 11px var(--mono)', color: 'var(--t2)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i style={{ width: 10, height: 10, background: '#18A0B6', display: 'block' }} />Cooling (plant)</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i style={{ width: 10, height: 10, background: '#9670E0', display: 'block' }} />Fans</span>
        <span className="t3">tCO₂e per month (partial months scaled to 30 days)</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 180, borderBottom: '1px solid var(--line)' }}>
        {months.map(m => {
          const scale = 30 / m.days, tot = m.tco2e * scale, h = (tot / max) * 170, fanShare = m.fanKwh / m.kwh;
          return (
            <div key={m.key} title={`${m.label}: ${f1(m.tco2e)} tCO₂e · ${f0(m.kwh)} kWh over ${m.days} days`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 2 }}>
              <span className="mono t2" style={{ fontSize: 9.5, textAlign: 'center' }}>{f0(m.tco2e)}</span>
              <div style={{ height: h * fanShare, background: '#9670E0', borderRadius: '3px 3px 0 0' }} />
              <div style={{ height: h * (1 - fanShare) - 2, background: '#18A0B6', opacity: m.days < 28 ? 0.55 : 1 }} />
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>{months.map(m => <span key={m.key} className="mono t3" style={{ flex: 1, fontSize: 9.5, textAlign: 'center' }}>{m.label}</span>)}</div>
    </div>
  );
}
