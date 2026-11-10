import { useApi } from '../../api';
import { C, f0, f1, f2, pct, money } from '../../lib/format';
import { Panel, Loading, PTag, SevPill, Callout } from '../../components/ui';
import { LineChart, PairBars, REF } from '../../components/charts';
import type { MotorHealth, CoilHealth, DuctLeak, UnitEnergy } from '../types';

export function Analyse({ id }: { id: string }) {
  const d = useApi<{ motor: MotorHealth; coil: CoilHealth; duct: DuctLeak; energy: UnitEnergy; currency: string }>(`/ahu/${id}/analyse`, 120_000);
  if (!d.data) return <Loading what="RUNNING ANALYTICS" />;
  const { motor: m, coil: c, duct: u, energy: e, currency } = d.data;
  const idx = (n: number) => Array.from({ length: n }, (_, i) => i);
  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="grid g2">
        <MotorPanel m={m} />
        <Panel title={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Energy · actual vs expected <PTag p="P06" /></span>} right={<span className="mono t3" style={{ fontSize: 10 }}>baseline {e.baselineFrom}–{e.baselineTo} · R² {f2(e.r2)}</span>}>
          <div style={{ display: 'flex', gap: 24, marginBottom: 8, flexWrap: 'wrap' }}>
            <Fig l="Today so far" v={f0(e.today.actual) + ' kWh'} s={`expected ${f0(e.today.expected)}`} />
            <Fig l="Last 7 days" v={pct(e.devPct)} s={`fan ${pct(e.fanDevPct)} · cooling ${pct(e.coolDevPct)}`} c={e.flag === 'high' ? C.am : e.flag === 'low' ? C.dq : C.t1} />
            <Fig l="Now" v={f1(e.nowKw) + ' kW'} s={`fan ${f1(e.fanKw)} · plant ${f1(e.coolKw)}`} />
            <Fig l="Cost today" v={money(e.costToday, currency)} s={`${f0(e.co2TodayKg)} kgCO₂e`} />
          </div>
          <PairBars labels={e.week.map(w => w.day)} a={e.week.map(w => w.actual)} b={e.week.map(w => w.expected)} aName="Actual kWh" bName="Expected (model)" unit="kWh" height={150} highlight={e.week.length - 1} />
          <div className="label" style={{ marginTop: 10 }}>Next 7 days · forecast from weather and schedule</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginTop: 4 }}>
            {e.forecast.map(f => <div key={f.day} style={{ border: '1px solid var(--line)', padding: '4px 6px' }}><div className="mono t3" style={{ fontSize: 9.5 }}>{f.day}</div><div className="mono" style={{ fontSize: 12.5 }}>{f0(f.expected)}</div><div className="mono t3" style={{ fontSize: 9.5 }}>{f1(f.oatMax)} °C max</div></div>)}
          </div>
        </Panel>
        <Panel title={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Coil condition · air side <PTag p="P02" /></span>} right={<SevPill sev={c.airSide === 'clean' ? 'info' : 'warn'} label={c.airSide.toUpperCase()} />}>
          <div style={{ display: 'flex', gap: 24, marginBottom: 8, flexWrap: 'wrap' }}>
            <Fig l="Coil ΔP now" v={f0(c.dpNow) + ' Pa'} s={`normalised ${f0(c.dpNorm)} Pa`} />
            <Fig l="vs clean" v={f2(c.dpRatio) + '×'} s={`clean ${f0(c.dpRef)} Pa at design flow`} c={c.dpRatio >= 1.5 ? C.am : C.t1} />
            <Fig l="Approach" v={Number.isFinite(c.approachK) ? f1(c.approachK) + ' K' : '—'} s="SAT − CHWS" />
            <Fig l="Drain pan" v={c.drainPan ? 'HIGH' : 'NORMAL'} s={`${c.drainEventsToday} events today`} c={c.drainPan ? C.am : C.t1} />
          </div>
          <LineChart x={idx(c.dpTrend.length)} xFmt={i => c.dpTrend[Math.round(i)]?.day ?? ''} height={130} unit="×" digits={2}
            series={[{ name: 'Coil ΔP vs clean (normalised for airflow)', values: c.dpTrend.map(x => x.ratio) }]} thresholds={[{ y: 1.5, label: 'fouling 1.5×', color: C.am }]} />
          {c.diagnosis.map((x, i) => <div key={i} style={{ fontSize: 12, marginTop: 6 }}>{x}</div>)}
        </Panel>
        <Panel title={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>CHW-side scaling · heat transfer <PTag p="P03" /></span>} right={<SevPill sev={c.waterSide === 'scaling' ? 'warn' : c.waterSide === 'unknown' ? 'data' : 'info'} label={c.waterSide.toUpperCase()} />}>
          {c.evQuality !== 'good' ? (
            <Callout color={C.dq}>Energy-valve points are {c.evQuality === 'stuck' ? 'frozen at 0.0' : 'not mapped'}, so UA cannot be calculated for this unit. Fix the data-quality issue to enable scaling detection.</Callout>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 24, marginBottom: 8, flexWrap: 'wrap' }}>
                <Fig l="UA now" v={f1(c.uaNow) + ' kW/K'} s={`reference ${f1(c.uaRef)} kW/K`} />
                <Fig l="UA loss" v={c.uaLossPct == null ? '—' : f0(c.uaLossPct) + ' %'} s="15 % = descale" c={(c.uaLossPct ?? 0) >= 15 ? C.am : C.t1} />
                <Fig l="Fouling factor" v={c.foulingKperKw == null ? '—' : (c.foulingKperKw * 1000).toFixed(1)} s="K/MW added resistance" />
                <Fig l="CHW ΔT" v={f1(c.chwDt) + ' K'} s={`design ${f1(c.chwDtDesign)} K`} c={c.chwDt < 3.5 ? C.am : C.t1} />
              </div>
              <LineChart x={idx(c.uaTrend.length)} xFmt={i => c.uaTrend[Math.round(i)]?.day ?? ''} height={130} unit="kW/K"
                series={[{ name: 'UA (normalised for load)', values: c.uaTrend.map(x => x.ua) }, { name: 'Reference', values: c.uaTrend.map(() => c.uaRef), dash: true, color: REF }]}
                thresholds={c.uaRef ? [{ y: c.uaRef * 0.85, label: '−15 %', color: C.am }] : []} />
              <div style={{ fontSize: 12, marginTop: 6 }}>{c.waterSide === 'scaling' ? c.diagnosis.find(x => x.includes('UA')) : 'Heat-transfer coefficient is stable against its reference: no sign of water-side scale.'}</div>
            </>
          )}
        </Panel>
        <Panel title={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Duct air leakage <PTag p="P04" /></span>} right={<SevPill sev={u.status === 'leak' ? 'warn' : 'info'} label={u.status === 'leak' ? 'LEAKING' : 'TIGHT'} />}>
          <div style={{ display: 'flex', gap: 24, marginBottom: 8, flexWrap: 'wrap' }}>
            <Fig l="Supply airflow" v={f0(u.supplyLs) + ' L/s'} s="AHU flow station" />
            <Fig l="Σ VAV airflow" v={f0(u.vavSumLs) + ' L/s'} s={`${f0(u.branches.length)} branches`} />
            <Fig l="Lost" v={f1(u.leakPct) + ' %'} s="tolerance ±10 %" c={u.status === 'leak' ? C.am : C.t1} />
            <Fig l="Fan penalty" v={f1(u.fanPenaltyKw) + ' kW'} s={`${money(u.penaltyCostYear, currency)} / yr`} />
          </div>
          <div className="grid g2" style={{ gap: 12 }}>
            <LineChart x={idx(u.trend.length)} xFmt={i => u.trend[Math.round(i)]?.day ?? ''} height={120} unit="%"
              series={[{ name: 'Air lost between AHU and VAVs', values: u.trend.map(x => x.leakPct) }]} thresholds={[{ y: 10, label: '10 %', color: C.am }]} yMin={-2} />
            <table className="t">
              <thead><tr><th>Branch</th><th className="r">Expected</th><th className="r">Measured</th><th className="r">Gap</th></tr></thead>
              <tbody>{u.branches.map(b => <tr key={b.id}><td>{b.label}{b.suspect && <span className="am mono" style={{ fontSize: 10 }}> ← SUSPECT</span>}</td><td className="r num">{f0(b.expectedLs)}</td><td className="r num">{f0(b.measuredLs)}</td><td className="r num" style={{ color: b.gapPct > 10 ? C.am : C.t2 }}>{f0(b.gapPct)} %</td></tr>)}</tbody>
            </table>
          </div>
          <div style={{ fontSize: 12, marginTop: 6 }}>{u.diagnosis}</div>
        </Panel>
      </div>
    </div>
  );
}

export function MotorPanel({ m }: { m: MotorHealth }) {
  const idx = Array.from({ length: m.trend.length }, (_, i) => i);
  return (
    <Panel title={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Fan motor health · {m.floor} {m.name} <PTag p="P01" /></span>} right={<SevPill sev={m.status === 'ok' ? 'info' : m.status === 'watch' ? 'data' : m.status === 'danger' ? 'crit' : 'warn'} label={m.status.toUpperCase() + ' · ' + m.score} />}>
      <div style={{ display: 'flex', gap: 24, marginBottom: 8, flexWrap: 'wrap' }}>
        <Fig l="Power vs fan curve" v={pct(m.residualPct)} s={`${f1(m.kwNow)} kW vs ${f1(m.kwExpected)} expected`} c={m.residualPct >= 10 ? C.am : C.t1} />
        <Fig l="Vibration" v={f1(m.vib) + ' mm/s'} s={`ISO 10816 zone ${m.vibZone}`} c={m.vibZone !== 'A/B' ? C.am : C.t1} />
        <Fig l="Bearing" v={f0(m.bearingC) + ' °C'} s={`${f0(m.ampsNow)} A now`} />
        <Fig l="Run hours" v={f0(m.runHours)} s="since commissioning" />
      </div>
      <div className="grid g2" style={{ gap: 12 }}>
        <LineChart x={idx} xFmt={i => m.trend[Math.round(i)]?.day ?? ''} height={120} unit="%" series={[{ name: 'Power above affinity curve', values: m.trend.map(t => t.residualPct) }]} thresholds={[{ y: 10, label: '+10 %', color: C.am }]} />
        <LineChart x={idx} xFmt={i => m.trend[Math.round(i)]?.day ?? ''} height={120} unit="mm/s" series={[{ name: 'Vibration', values: m.trend.map(t => t.vib), color: '#9670E0' }]} thresholds={[{ y: 2.8, label: 'zone C 2.8', color: C.am }, { y: 7.1, label: 'zone D 7.1', color: C.cr }]} yMin={0} />
      </div>
      <div style={{ fontSize: 12, marginTop: 6 }}>{m.diagnosis}</div>
      <div className="t2" style={{ fontSize: 12 }}>→ {m.action}</div>
    </Panel>
  );
}

export const Fig = ({ l, v, s, c }: { l: string; v: string; s?: string; c?: string }) => (
  <div style={{ display: 'flex', flexDirection: 'column', minWidth: 110 }}><span className="label">{l}</span><span className="mono" style={{ fontSize: 18, color: c }}>{v}</span>{s && <span className="mono t3" style={{ fontSize: 10 }}>{s}</span>}</div>
);
