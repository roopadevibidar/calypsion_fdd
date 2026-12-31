import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../api';
import { C, SEV_C, f0, f1, clock } from '../lib/format';
import { Panel, Kpi, Loading, PTag, SevPill, Callout, Bar } from '../components/ui';
import { LineChart, Spark } from '../components/charts';
import { LeaksSection } from './Leaks';

interface Det { id: string; floor: string; location: string; gas: string; unit: string; l1: number; l2: number; value: number; level: string; trend: { t: number; v: number }[]; events: { from: number; to?: number; peak: number; level: string; label: string }[]; responses: { action: string; point: string; ok: boolean; at: number }[]; responseVerdict: string | null; sev: string }
interface Uv { id: string; floor: string; name: string; fanOn: boolean; banks: boolean[]; intensity: number; outputPct: number; hours: number; lifePct: number; hoursLeft: number; doorOpen: boolean; doorEvents: { label: string; interlockOk: boolean }[]; issues: string[]; sev: string }
interface Cam { id: string; floor: string; location: string; partner: string; nights: { day: string; count: number }[]; lastNight: number; isNew: boolean; avgRecent: number; sev: string; text: string }
interface Refr { id: string; gas: string; chargeKg: number; room: string; roomM3: number | null; limit: number; detector: boolean; concentration: number; ratio: number; over: boolean; leakSuspected: boolean; gwp: number; tco2eCharge: number; sev: string; note: string }
interface Safety { refrigerant: Refr[]; uvCoverage: { id: string; coveragePct: number }[]; gas: { detectors: Det[]; note: string; scope1: { id: string; text: string }[] }; uv: { units: Uv[]; note: string; replaceSoon: string[] }; pest: { cams: Cam[]; elec: { id: string; location: string; spots: { label: string; tempC: number; hot: boolean }[] }[]; note: string } }

export function SafetyPage() {
  const d = useApi<Safety>('/safety', 30_000);
  const [sel, setSel] = useState<string | null>(null);
  if (!d.data) return <Loading />;
  const { gas: G, uv: U, pest: P } = d.data;
  const dets = [...G.detectors].sort((a, b) => rank(b.sev) - rank(a.sev));
  const D = dets.find(x => x.id === sel) ?? dets[0];
  const alarms = G.detectors.filter(x => x.level !== 'normal');
  return (
    <div className="page">
      <div className="page-head"><div><h1>Safety & building health</h1><p>Water leaks, gas detection, UV-C lamps and pest activity, shown by zone next to the HVAC data. Calypsion reads the certified systems and partner sensors and checks that the building responded. It does not replace them.</p></div></div>
      <div className="grid g4">
        <Kpi label="Gas alarms now" value={alarms.length} sub={alarms.map(a => `${a.id} ${a.gas} ${a.level}`).join(' · ') || 'all normal'} color={alarms.length ? C.cr : C.t1} />
        <Kpi label="Failed alarm responses" value={G.detectors.filter(x => x.responseVerdict === 'failed').length} sub="programmed actions that did not happen" color={G.detectors.some(x => x.responseVerdict === 'failed') ? C.cr : C.t1} />
        <Kpi label="UV-C units needing service" value={U.units.filter(u => u.sev === 'warn').length} unit={`/ ${U.units.length}`} sub="bank failed or output < 70 %" />
        <Kpi label="Pest alerts" value={P.cams.filter(c => c.sev === 'warn').length} sub={P.cams.filter(c => c.isNew).map(c => 'new: ' + c.location).join(' · ') || '—'} />
      </div>

      <LeaksSection />

      <div id="gas" className="grid g-1-2 anchor">
        <Panel title={<span>Gas detectors by zone <PTag p="P11" /></span>} pad={false} note={G.note}>
          {dets.map(x => (
            <div key={x.id} className="list-row click" onClick={() => setSel(x.id)} style={{ background: x.id === D.id ? '#38D0E80d' : undefined }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="sev" style={{ background: SEV_C[x.sev] }} /><b className="mono">{x.id}</b><span className="t2" style={{ fontSize: 12, flex: 1 }}>{x.location}</span>
                <span className="mono" style={{ color: x.level === 'normal' ? C.t1 : SEV_C[x.sev] }}>{x.unit === '%LEL' ? f1(x.value) : f0(x.value)} {x.unit}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 16 }}>
                <span className="mono t3" style={{ fontSize: 10.5, flex: 1 }}>{x.gas} · L1 {x.l1} · L2 {x.l2}{x.events.length ? ` · ${x.events.length} event today` : ''}</span>
                <Spark values={x.trend.map(p => p.v)} width={110} height={20} baseline={x.l1} color={x.level !== 'normal' ? C.cr : '#18A0B6'} />
              </div>
            </div>
          ))}
        </Panel>
        <Panel title={`${D.id} · ${D.location}`} right={<SevPill sev={D.sev === 'ok' ? 'info' : D.sev} label={D.level === 'normal' ? (D.events.length ? 'CLEARED' : 'NORMAL') : D.level + ' ALARM'} />}>
          <LineChart x={D.trend.map(p => p.t)} height={170} unit={D.unit} digits={D.unit === '%LEL' ? 1 : 0} series={[{ name: D.gas, values: D.trend.map(p => p.v) }]}
            thresholds={[{ y: D.l1, label: `L1 ${D.l1}`, color: C.am }, ...(Math.max(...D.trend.map(p => p.v)) > D.l1 * 0.6 ? [{ y: D.l2, label: `L2 ${D.l2}`, color: C.cr }] : [])]} yMin={0} />
          {D.events.length > 0 ? (
            <>
              <div className="label" style={{ margin: '10px 0 4px' }}>Alarm events · last 24 h</div>
              {D.events.map((e, i) => <div key={i} className="mono" style={{ fontSize: 11.5 }}>{e.level} · {e.label} · peak {f0(e.peak)} {D.unit}</div>)}
              <div className="label" style={{ margin: '10px 0 4px' }}>Response verification</div>
              {D.responses.map(r => (
                <div key={r.point} style={{ display: 'grid', gridTemplateColumns: '56px 1fr auto', gap: 10, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--line-soft)' }}>
                  <span className="mono" style={{ fontSize: 9.5, fontWeight: 600, textAlign: 'center', border: '1px solid', color: r.ok ? C.cy : C.cr }}>{r.ok ? 'DONE' : 'FAILED'}</span>
                  <span style={{ fontSize: 12.5 }}>{r.action}</span><span className="mono t3" style={{ fontSize: 10 }}>{r.point} · expected {clock(r.at)}</span>
                </div>
              ))}
              {D.responseVerdict === 'failed' && <div style={{ marginTop: 10 }}><Callout color={C.cr}>A programmed response did not happen. Start the failed equipment manually, keep people out of the zone until levels fall, and raise an urgent work order on the interlock.</Callout></div>}
            </>
          ) : <div className="t2" style={{ marginTop: 8 }}>No alarms in the last 24 hours.</div>}
          {G.scope1.filter(s => s.id === D.id).map(s => <div key={s.id} style={{ marginTop: 8 }}><Callout color={C.dq}>{s.text} <Link to="/energy#carbon">Sustainability →</Link></Callout></div>)}
        </Panel>
      </div>

      <Panel id="refrigerant" title={<span>Refrigerant by zone · leak risk <PTag p="P11" /></span>} pad={false}
        note="Concentration if the whole charge leaked into the smallest room the system serves, against the practical limit (EN 378 / ISO 5149: R-410A 0.44 kg/m³, R-134a 0.25 kg/m³). Above the limit, the room needs a refrigerant detector with alarm and ventilation.">
        <div className="tablewrap" style={{ maxHeight: 360 }}>
          <table className="t">
            <thead><tr><th>System</th><th>Gas</th><th className="r">Charge</th><th>Smallest room</th><th className="r">Full-leak conc.</th><th>vs limit</th><th>Detector</th><th>Status</th></tr></thead>
            <tbody>{[...d.data.refrigerant].sort((a, b) => b.ratio - a.ratio).map(r => (
              <tr key={r.id} title={r.note}>
                <td><b className="mono">{r.id}</b></td><td className="mono t2">{r.gas}</td><td className="r num">{f1(r.chargeKg)} kg</td>
                <td className="t2">{r.room}{r.roomM3 ? ` · ${f0(r.roomM3)} m³` : ''}</td>
                <td className="r num" style={{ color: r.over ? C.am : C.t1 }}>{r.roomM3 ? r.concentration.toFixed(2) + ' kg/m³' : 'outdoor'}</td>
                <td style={{ width: 130 }}>{r.roomM3 ? <Bar value={Math.min(r.ratio, 1.5)} max={1.5} color={r.over ? C.am : '#18A0B6'} /> : null}</td>
                <td className="mono" style={{ fontSize: 10.5, color: r.detector ? C.cy : r.over ? C.am : C.t3 }}>{r.detector ? 'YES' : r.over ? 'NEEDED' : 'no'}</td>
                <td>{r.leakSuspected ? <SevPill sev="warn" label="LEAK" /> : r.over && !r.detector ? <SevPill sev="warn" label="OVER LIMIT" /> : <span className="mono t3" style={{ fontSize: 10 }}>OK</span>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Panel>

      <Panel id="uv" title={<span>UV-C lamps in air handlers <PTag p="P10" /></span>} pad={false} note={U.note}>
        <div className="tablewrap">
          <table className="t">
            <thead><tr><th>Unit</th><th>Banks</th><th className="r">Intensity now</th><th>Lamp output vs new</th><th className="r">Hours used</th><th className="r">Hours left</th><th>Door interlock</th><th className="r">Coverage 7 d</th><th>Status</th></tr></thead>
            <tbody>{U.units.map(u => (
              <tr key={u.id}>
                <td><Link to={`/ahu/${u.id}/monitor`}><b>{u.floor} {u.name}</b></Link></td>
                <td>{u.banks.length ? u.banks.map((b, i) => <span key={i} className="mono" style={{ fontSize: 10, marginRight: 4, padding: '0 4px', border: '1px solid', color: b ? '#B98CF5' : u.fanOn ? C.am : C.t3 }}>{i + 1} {b ? 'ON' : 'OFF'}</span>) : '—'}</td>
                <td className="r num">{u.fanOn ? f0(u.intensity) + ' %' : 'fan off'}</td>
                <td style={{ width: 160 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="mono" style={{ width: 34, color: u.outputPct < 70 ? C.am : C.t1 }}>{f0(u.outputPct)}%</span><div style={{ flex: 1 }}><Bar value={u.outputPct} color={u.outputPct < 70 ? C.am : '#9670E0'} /></div></div></td>
                <td className="r num">{f0(u.hours)}</td>
                <td className="r num" style={{ color: u.hoursLeft < 1000 ? C.am : C.t2 }}>{f0(u.hoursLeft)}</td>
                <td className="mono" style={{ fontSize: 10.5 }}>{u.doorEvents.length ? u.doorEvents.map(e => `${e.label} ✓ lamps cut`).join(' · ') : u.doorOpen ? 'OPEN' : 'closed'}</td>
                <td className="r num" style={{ color: (d.data!.uvCoverage.find(c => c.id === u.id)?.coveragePct ?? 100) < 90 ? C.am : C.t2 }}>{f0(d.data!.uvCoverage.find(c => c.id === u.id)?.coveragePct ?? 100)} %</td>
                <td>{u.sev === 'ok' ? <span className="mono t3" style={{ fontSize: 10 }}>OK</span> : <span title={u.issues.join(' ')}><SevPill sev={u.sev} label={u.sev === 'warn' ? (u.banks.some(b => !b) && u.fanOn ? 'BANK OFF' : 'REPLACE') : 'EVENT'} /></span>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </Panel>

      <div id="pest" className="grid g2 anchor">
        <Panel title={<span>Rodent activity · partner thermal cameras <PTag p="P13" /></span>} pad={false} note={P.note}>
          {P.cams.map(c => (
            <div key={c.id} className="list-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="sev" style={{ background: SEV_C[c.sev] }} /><b>{c.location}</b><span className="mono t3" style={{ fontSize: 10.5 }}>{c.floor} · {c.id}</span><span style={{ flex: 1 }} />{c.isNew && <SevPill sev="warn" label="NEW LOCATION" />}</div>
              <div style={{ display: 'flex', gap: 2, alignItems: 'flex-end', height: 30, paddingLeft: 16 }}>
                {c.nights.map(n => <div key={n.day} title={`${n.day}: ${n.count}`} style={{ flex: 1, height: Math.max(2, n.count * 3.2), background: n.count ? (c.isNew ? C.am : '#18A0B6') : '#16263D', borderRadius: '2px 2px 0 0' }} />)}
              </div>
              <span className="t2" style={{ fontSize: 12, paddingLeft: 16 }}>{c.text} <span className="mono t3" style={{ fontSize: 10 }}>14 nights · last night {c.lastNight}</span></span>
            </div>
          ))}
        </Panel>
        <Panel title="Electrical hot spots · same thermal integration" pad={false} right={<Link to="/electrical" className="mono" style={{ fontSize: 10.5 }}>ELECTRICAL →</Link>}>
          {P.elec.map(e => (
            <div key={e.id} className="list-row">
              <b>{e.location}</b>
              {e.spots.map(s => <div key={s.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}><span className="t2">{s.label}</span><span className="mono" style={{ color: s.hot ? C.cr : C.t1 }}>{f1(s.tempC)} °C{s.hot ? ' · over 70 °C' : ''}</span></div>)}
            </div>
          ))}
        </Panel>
      </div>
    </div>
  );
}
const rank = (s: string) => ({ crit: 4, warn: 3, info: 1, ok: 0 } as Record<string, number>)[s] ?? 0;
