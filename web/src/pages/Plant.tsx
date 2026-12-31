import { Link } from 'react-router-dom';
import { useApi } from '../api';
import { C, SEV_C, f0, f1, f2, hexA, clock } from '../lib/format';
import { Panel, Kpi, Loading, PTag, SevPill, SevDot, Bar } from '../components/ui';
import { LineChart, SERIES } from '../components/charts';
import { WeatherPanel } from '../components/Weather';
import { Roof3D, Group } from '../components/Roof3D';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Chillers, FleetMotor } from './Equipment';

interface Tower { id: string; on: boolean; approach: number; cws: number; cwr: number; range: number; fanHz: number; fanKw: number; makeupLps: number; basinPct: number; overflow: boolean }
interface HW { hp: string; tank: string; serves: string; litres: number; running: boolean; lwt: number; cop: number; kwTh: number; kwE: number; top: number; bottom: number; lastCycleLabel: string; daysSinceCycle: number; disinfecting: boolean }
interface Vrv { id: string; serves: string; hp: number; on: boolean; sched: boolean; comp: number; kw: number; dischargeSh: number; roomT: number; error: { code: string; text: string; sinceLabel: string; trip: boolean } | null }
interface Tfa { id: string; serves: string; on: boolean; oaT: number; oaDp: number; valveCmd: number; valveFb: number; sat: number; supplyDp: number; dpTarget: number; flow: number; filterDp: number }
interface Fan { id: string; kind: string; serves: string; testEveryDays: number; lastLabel: string; ageDays: number; overdue: boolean; pressurePa: number; doorForceN: number }
interface Finding { id: string; problem: string; sev: string; title: string; line: string; detail: string; next: string; anchor: string; equip: string }
interface PlantView {
  plant: { loadTr: number; chRun: number; ctRun: number; towers: Tower[]; cws: number; kwPerTr: number; chillerKw: number; chws: number; w: { wb: number } };
  ctSeries: { t: number; wb: number; approach: (number | null)[] }[]; ctIds: string[];
  hotWater: HW[]; hwSeries: { t: number; top: number[]; bottom: number[] }[];
  vrv: Vrv[]; tfa: Tfa[]; fans: Fan[]; findings: Finding[];
  chillers: Chillers; motors: FleetMotor[];
  plantEnergy: { chillerKwh: number; pumpKwh: number; towerFanKwh: number; totalKwh: number; trh: number; kwPerTr: number; note: string };
}

export function PlantPage() {
  const d = useApi<PlantView>('/plant', 60_000);
  const [qs] = useSearchParams();
  const [focus, setFocus] = useState<Group>((qs.get('focus') as Group) ?? 'all');
  const show = (g: Group) => { setFocus(g); document.getElementById('roof3d')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  if (!d.data) return <Loading what="READING PLANT" />;
  const { plant: P, hotWater: HWs, vrv, tfa, fans, findings } = d.data;
  const byAnchor = (a: string) => findings.filter(f => f.anchor === a);
  const vrvFaults = vrv.filter(v => v.error).length;
  return (
    <div className="page">
      <div className="page-head"><div><h1>Plant · roof and central</h1><p>The equipment from the site walk: chillers, pumps and cooling towers, heat pumps with hot-water tanks, VRV systems, treated-fresh-air units and stair-pressurisation fans. Each is checked against the weather station, so a hot or humid afternoon is not mistaken for a fault.</p></div></div>
      <div className="grid g4">
        <Kpi label="Cooling load now" value={f0(P.loadTr)} unit="TR" sub={`${P.chRun} of 3 chillers · ${P.kwPerTr ? f2(P.kwPerTr) + ' kW/TR' : 'off'} · CHWS ${f1(P.chws)} °C`} />
        <Kpi label="Condenser water" value={Number.isFinite(P.cws) ? f1(P.cws) : '—'} unit="°C" sub={`${P.ctRun} of 4 towers · wet bulb ${f1(P.w.wb)} °C`} color={P.towers.some(t => t.on && t.approach > 5.5) ? C.am : C.t1} />
        <Kpi label="Hot-water tanks" value={HWs.map(h => f0(h.bottom)).join(' / ')} unit="°C bottom" sub={HWs.some(h => h.daysSinceCycle > 7.5) ? 'disinfection cycle overdue' : 'weekly 60 °C cycle on schedule'} color={HWs.some(h => h.daysSinceCycle > 7.5) ? C.cr : C.t1} />
        <Kpi label="VRV systems" value={`${vrv.filter(v => v.on).length}/${vrv.length}`} unit="running" sub={`${vrvFaults} with fault codes`} color={vrvFaults ? C.am : C.t1} />
      </div>
      <section id="roof3d" className="anchor" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}><b>Roof plant · 3D</b><span className="t3" style={{ fontSize: 12 }}>Modelled from the site-walk photos. Click a unit for its live data and findings.</span></div>
        <Roof3D data={d.data} focus={focus} onFocus={setFocus} />
      </section>
      <div className="grid g-1-2">
        <Panel title="Weather station · roof"><WeatherPanel /><div className='t3' style={{ fontSize: 11.5, marginTop: 10 }}>Same station as the BMS page. Calypsion adds wet bulb, dew point and enthalpy and uses them in the tower, coil and fresh-air checks.</div></Panel>
        <Panel title={`Plant findings · ${findings.filter(f => f.anchor !== 'leaks').length}`} pad={false} note={<span>Water-leak and condensation findings are on <Link to="/safety#leaks">Safety · Water leaks</Link>.</span>}>
          {findings.filter(f => f.anchor !== 'leaks').map(f => (
            <a key={f.id} href={'#' + f.anchor} className="list-row click" style={{ color: 'inherit' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><SevDot sev={f.sev} /><b style={{ color: SEV_C[f.sev] }}>{f.title}</b><PTag p={f.problem} /></div>
              <span className="t2" style={{ fontSize: 12, paddingLeft: 16 }}>{f.line}</span>
            </a>
          ))}
        </Panel>
      </div>

      <Panel id="towers" title={<span>Cooling towers & condenser water <PTag p="S03" /></span>} note="Approach = condenser water leaving the tower minus outdoor wet bulb. Design 3.5 K at full load; it should fall at part load. A cell well above its neighbours at similar fan speed has fouled fill or blocked nozzles.">
        <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 14 }}>
          <div>
            <TowerSchematic towers={P.towers} wb={P.w.wb} chRun={P.chRun} kwPerTr={P.kwPerTr} />
            <LineChart x={d.data.ctSeries.map(p => p.t)} height={150} unit="K" digits={1}
              series={d.data.ctIds.map((id, i) => ({ name: id + ' approach', values: d.data!.ctSeries.map(p => p.approach[i]), color: id === 'CT-03' ? '#C0841A' : i === 0 ? SERIES[0] : i === 1 ? '#9670E0' : '#A9BACD', dash: i === 3 }))}
              thresholds={[{ y: 5.5, label: 'design + 2 K', color: C.am }]} yMin={0} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {byAnchor('towers').map(f => <FindingCard key={f.id} f={f} />)}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => show('towers')}>View in 3D ↑</button>
            
          </div>
        </div>
      </Panel>

      <Panel id="chillers" title={<span>Chillers, pumps and fans <PTag p="P03" /> <PTag p="P01" /></span>} note={d.data.plantEnergy.note}>
        <div className="grid g3" style={{ gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="label">Chillers now</span>
            {d.data.chillers.now.map(c => {
              const bad = c.on && c.foulingM2KperKw > d.data!.chillers.foulingAllowance * 1.5;
              return (
                <div key={c.id} style={{ border: `1px solid ${bad ? hexA(C.am, 0.6) : 'var(--line)'}`, background: '#0A1220', padding: '7px 10px', display: 'grid', gridTemplateColumns: '60px 1fr', gap: 8 }}>
                  <b className="mono">{c.id}</b>
                  <span className="mono" style={{ fontSize: 11.5, color: c.on ? C.t1 : C.t3 }}>{c.on ? <>{f0(c.tr)} TR · {f2(c.kwPerTr)} kW/TR · cond approach <span style={{ color: bad ? C.am : C.t1 }}>{f1(c.condApproach)} K</span></> : 'standby'}</span>
                </div>
              );
            })}
            <span className="mono t2" style={{ fontSize: 11 }}>Tower water {f0(d.data.chillers.water.conductivity)} µS/cm · {f1(d.data.chillers.water.cycles)} cycles {d.data.chillers.water.blowdownOk ? '' : '· blow-down stopped'}</span>
            <Link to="/equipment#chillers" className="mono" style={{ fontSize: 10.5 }}>SCALING TREND →</Link>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="label">Plant energy today</span>
            {[['Chillers', d.data.plantEnergy.chillerKwh], ['CHW + CW pumps', d.data.plantEnergy.pumpKwh], ['Tower fans', d.data.plantEnergy.towerFanKwh]].map(([l, v]) => (
              <div key={l as string} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 80px', gap: 8, alignItems: 'center' }}><span style={{ fontSize: 12 }}>{l}</span><Bar value={v as number} max={d.data!.plantEnergy.totalKwh} color={SERIES[0]} /><span className="mono" style={{ fontSize: 11.5, textAlign: 'right' }}>{f0(v as number)} kWh</span></div>
            ))}
            <span className="mono" style={{ fontSize: 12 }}>{f0(d.data.plantEnergy.trh)} TR·h delivered · whole plant {f2(d.data.plantEnergy.kwPerTr)} kW/TR</span>
          </div>
          <div id="motors" className="anchor" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="label">Plant motors · {d.data.motors.length}</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 4 }}>
              {d.data.motors.map(m => {
                const bad = m.status === 'alert' || m.status === 'danger';
                return <Link key={m.id} to="/equipment#motors" title={m.diagnosis} className="mono" style={{ fontSize: 10.5, padding: '3px 6px', border: `1px solid ${bad ? C.am : 'var(--line)'}`, color: bad ? C.am : m.status === 'off' ? C.t3 : C.t2, display: 'flex', justifyContent: 'space-between' }}><span>{m.id}</span><span>{m.status === 'off' ? 'off' : `${f1(m.vib)} mm/s`}</span></Link>;
              })}
            </div>
          </div>
        </div>
      </Panel>

      <Panel id="hotwater" title={<span>Hot water · heat pumps and storage tanks <PTag p="S04" /></span>} note="Legionella grows between 25 and 45 °C. Stored water should stay above 50 °C everywhere in the tank and be taken to 60 °C weekly; a cold tank bottom (stratification) is the usual blind spot.">
        <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 14 }}>
          <div>
            <div className="grid g2" style={{ gap: 10, marginBottom: 10 }}>
              {HWs.map(h => {
                const bad = h.daysSinceCycle > 7.5;
                return (
                  <div key={h.tank} style={{ border: `1px solid ${bad ? hexA(C.cr, 0.6) : 'var(--line)'}`, background: '#0A1220', padding: 10, display: 'grid', gridTemplateColumns: '90px 1fr', gap: 12 }}>
                    <TankGlyph top={h.top} bottom={h.bottom} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <b>{h.tank} <span className="mono t3" style={{ fontSize: 10.5 }}>← {h.hp} · {f0(h.litres)} L</span></b>
                      <span className="t3" style={{ fontSize: 11.5 }}>{h.serves}</span>
                      <span className="mono" style={{ fontSize: 12 }}>top {f1(h.top)} °C · bottom <span style={{ color: h.bottom < 46 ? C.cr : C.t1 }}>{f1(h.bottom)} °C</span></span>
                      <span className="mono t2" style={{ fontSize: 11 }}>{h.hp} {h.running ? `ON · COP ${f1(h.cop)} · ${f1(h.kwE)} kW` : 'standby'} · LWT {f1(h.lwt)} °C</span>
                      <span className="mono" style={{ fontSize: 11, color: bad ? C.cr : C.t3 }}>60 °C cycle: {h.lastCycleLabel} ({f0(h.daysSinceCycle)} d ago)</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <LineChart x={d.data.hwSeries.map(p => p.t)} xFmt={t => new Date(t).toISOString().slice(8, 10) + ' ' + clock(t)} height={150} unit="°C"
              series={HWs.map((h, i) => ({ name: h.tank + ' bottom', values: d.data!.hwSeries.map(p => p.bottom[i]), color: i ? '#C0841A' : SERIES[0] }))}
              thresholds={[{ y: 45, label: 'growth band 25–45 °C', color: C.cr }, { y: 60, label: 'disinfection 60 °C', color: '#A9BACD' }]} yMin={35} yMax={64} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {byAnchor('hotwater').map(f => <FindingCard key={f.id} f={f} />)}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => show('hotwater')}>View in 3D ↑</button>
            
          </div>
        </div>
      </Panel>

      <Panel id="vrv" title={<span>VRV systems <PTag p="S05" /></span>} note="Read from the VRV gateway: run status, error code, compressor load, discharge superheat. Rooms that run 24/7 (server, UPS, IDF/MDF) are listed first in the risk order.">
        <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8, alignContent: 'start' }}>
            {vrv.map(v => {
              const col = v.error ? (v.error.trip ? C.cr : v.error.code === 'U4' ? C.dq : C.am) : v.on ? C.cy : C.t3;
              return (
                <div key={v.id} title={v.error ? `${v.error.code} ${v.error.text} since ${v.error.sinceLabel}` : ''} style={{ border: `1px solid ${v.error ? col : 'var(--line)'}`, background: v.error ? hexA(col, 0.07) : '#0A1220', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="mono">{v.id}</b><span className="mono" style={{ fontSize: 11, color: col, fontWeight: 600 }}>{v.error ? v.error.code : v.on ? 'RUN' : 'OFF'}</span></div>
                  <span className="t2 ellip" style={{ fontSize: 11.5 }}>{v.serves}</span>
                  <Bar value={v.comp} color={v.comp > 95 ? C.am : SERIES[0]} />
                  <span className="mono t3" style={{ fontSize: 10 }}>comp {f0(v.comp)} % · {f1(v.kw)} kW{Number.isFinite(v.roomT) ? ` · room ${f1(v.roomT)} °C` : ''}</span>
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {byAnchor('vrv').map(f => <FindingCard key={f.id} f={f} />)}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => show('vrv')}>View in 3D ↑</button>
          </div>
        </div>
      </Panel>

      <div className="grid g2">
        <Panel id="tfa" title={<span>Treated fresh-air units <PTag p="S06" /></span>} pad={false} note="A TFA must deliver dry air (dew point ≤ 13 °C) so floor AHUs and cold pipes stay dry. Humid mornings show a weak or stuck coil valve first.">
          <table className="t">
            <thead><tr><th>Unit</th><th>Serves</th><th className="r">Outdoor dp</th><th className="r">Supply dp</th><th className="r">Valve cmd / fb</th><th className="r">Airflow</th></tr></thead>
            <tbody>{tfa.map(u => (
              <tr key={u.id}><td><b className="mono">{u.id}</b></td><td className="t2">{u.serves}</td><td className="r num">{f1(u.oaDp)} °C</td>
                <td className="r num" style={{ color: u.supplyDp > u.dpTarget + 2 ? C.am : C.t1 }}>{u.on ? f1(u.supplyDp) + ' °C' : 'off'}</td>
                <td className="r num" style={{ color: Math.abs(u.valveCmd - u.valveFb) > 10 && u.on ? C.am : C.t2 }}>{f0(u.valveCmd)} / {f0(u.valveFb)} %</td><td className="r num t2">{f0(u.flow)} L/s</td></tr>
            ))}</tbody>
          </table>
          <div style={{ padding: '10px 14px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {byAnchor('tfa').map(f => <div key={f.id} style={{ gridColumn: '1 / -1' }}><FindingCard f={f} /></div>)}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => show('tfa')}>View in 3D ↑</button>
            
          </div>
        </Panel>
        <Panel id="fans" title={<span>Life-safety fans · weekly tests <PTag p="S07" /></span>} pad={false} note="Results come from the fire panel's auto-test log. Calypsion reports overdue or failed tests; it never starts a life-safety fan.">
          <table className="t">
            <thead><tr><th>Fan</th><th>Serves</th><th>Last test</th><th className="r">Stair pressure</th><th className="r">Door force</th><th>Status</th></tr></thead>
            <tbody>{fans.map(f => (
              <tr key={f.id}><td><b className="mono">{f.id}</b> <span className="t3" style={{ fontSize: 11 }}>{f.kind}</span></td><td className="t2">{f.serves}</td><td className="mono">{f.lastLabel} · {f0(f.ageDays)} d</td>
                <td className="r num">{f0(f.pressurePa)} Pa</td><td className="r num">{f0(f.doorForceN)} N</td>
                <td>{f.overdue ? <SevPill sev="warn" label="OVERDUE" /> : <span className="mono t3" style={{ fontSize: 10 }}>OK</span>}</td></tr>
            ))}</tbody>
          </table>
          <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {byAnchor('fans').map(f => <FindingCard key={f.id} f={f} />)}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => show('fans')}>View in 3D ↑</button>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function FindingCard({ f }: { f: Finding }) {
  return (
    <div style={{ border: `1px solid ${hexA(SEV_C[f.sev], 0.5)}`, background: hexA(SEV_C[f.sev], 0.06), padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><SevPill sev={f.sev} /><b style={{ fontSize: 12.5 }}>{f.title}</b></div>
      <span style={{ fontSize: 12 }}>{f.detail}</span>
      <span className="t2" style={{ fontSize: 12 }}>→ {f.next}</span>
    </div>
  );
}

function TankGlyph({ top, bottom }: { top: number; bottom: number }) {
  const col = (T: number) => (T < 46 ? C.cr : T < 50 ? C.am : '#C0841A');
  return (
    <svg viewBox="0 0 90 120" style={{ width: 90, height: 120 }}>
      <defs><linearGradient id={'g' + top + bottom} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={col(top)} stopOpacity=".55" /><stop offset="1" stopColor={col(bottom)} stopOpacity=".55" /></linearGradient></defs>
      <rect x="15" y="8" width="60" height="104" rx="10" fill={`url(#${'g' + top + bottom})`} stroke="#A9BACD" />
      <text x="45" y="30" textAnchor="middle" fill="#E6EDF5" style={{ font: '600 12px var(--mono)' }}>{f0(top)}°</text>
      <text x="45" y="100" textAnchor="middle" fill="#E6EDF5" style={{ font: '600 12px var(--mono)' }}>{f0(bottom)}°</text>
    </svg>
  );
}

function TowerSchematic({ towers, wb, chRun, kwPerTr }: { towers: Tower[]; wb: number; chRun: number; kwPerTr: number }) {
  return (
    <svg viewBox="0 0 900 250" style={{ width: '100%', display: 'block', background: '#0A1220', border: '1px solid var(--line)', marginBottom: 10 }}>
      <text x="16" y="20" fill="#A9BACD" style={{ font: '500 11px var(--mono)' }}>WET BULB {f1(wb)} °C · {chRun} CHILLERS RUNNING · {kwPerTr ? f2(kwPerTr) + ' kW/TR' : 'plant off'}</text>
      <path d="M30 206H870" stroke="#18A0B6" strokeWidth="6" opacity=".7" />
      <path d="M30 230H870" stroke="#C0841A" strokeWidth="6" opacity=".7" />
      <text x="36" y="200" fill="#A9BACD" style={{ font: '500 10px var(--mono)' }}>CONDENSER WATER SUPPLY → CHILLERS (B1)</text>
      <text x="36" y="246" fill="#A9BACD" style={{ font: '500 10px var(--mono)' }}>← RETURN FROM CHILLERS</text>
      {towers.map((c, i) => {
        const x = 40 + i * 210, bad = (c.on && c.approach > 5.5) || c.overflow, col = bad ? C.am : c.on ? C.cy : C.t3;
        return (
          <g key={c.id}>
            <path d={`M${x + 24} 58H${x + 156}L${x + 170} 170H${x + 10}Z`} fill={hexA(col, 0.08)} stroke={col} strokeWidth={bad ? 1.6 : 1} />
            <circle cx={x + 90} cy={44} r={12} fill="#0A1220" stroke={col} />
            {c.on && <g style={{ transformOrigin: `${x + 90}px 44px`, animation: `spin ${Math.max(0.4, (50 / Math.max(c.fanHz, 1)) * 0.6)}s linear infinite` }}><path d={`M${x + 80} 44H${x + 100}M${x + 90} 34V54`} stroke={col} strokeWidth="1.5" /></g>}
            <text x={x + 90} y={84} textAnchor="middle" fill="#E6EDF5" style={{ font: '600 13px var(--mono)' }}>{c.id}</text>
            <text x={x + 90} y={104} textAnchor="middle" fill={bad && c.approach > 5.5 ? C.am : '#A9BACD'} style={{ font: '500 11px var(--mono)' }}>{c.on ? `approach ${f1(c.approach)} K` : 'OFF'}</text>
            <text x={x + 90} y={121} textAnchor="middle" fill="#A9BACD" style={{ font: '400 10.5px var(--mono)' }}>{c.on ? `CWS ${f1(c.cws)} °C` : ''}</text>
            <text x={x + 90} y={136} textAnchor="middle" fill="#6F86A3" style={{ font: '400 10px var(--mono)' }}>{c.on ? `fan ${f0(c.fanHz)} Hz · ${f1(c.fanKw)} kW` : ''}</text>
            <rect x={x + 50} y={146} width={80} height={6} fill="#16263D" /><rect x={x + 50} y={146} width={0.8 * c.basinPct} height={6} fill={c.overflow ? C.am : '#18A0B6'} />
            <text x={x + 90} y={164} textAnchor="middle" fill={c.overflow ? C.am : '#6F86A3'} style={{ font: '400 9.5px var(--mono)' }}>basin {f0(c.basinPct)} %{c.overflow ? ' · OVERFLOW' : ''}</text>
            <path d={`M${x + 70} 170V206M${x + 110} 170V230`} stroke={col} strokeDasharray={c.on ? undefined : '3 3'} />
          </g>
        );
      })}
      <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
    </svg>
  );
}
