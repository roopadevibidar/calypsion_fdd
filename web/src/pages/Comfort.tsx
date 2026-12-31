import { useState } from 'react';
import { toast } from '../lib/toast';
import { useApi, post } from '../api';
import { C, f0, f1, money, kwh, hexA } from '../lib/format';
import { Panel, Kpi, Loading, PTag, SevPill, Callout } from '../components/ui';
import { LineChart, REF } from '../components/charts';

interface Room { id: string; floor: string; ahu: string; seats: number; vavMinLs: number; co2Now: number; peopleNow: number; inMeeting: boolean; peak: number; minsOver: number; status: string; overCapacity: boolean; maxPeople: number; bookings: { start: number; end: number; attendees: number; label: string }[]; series: { t: number; co2: number; people: number }[]; whatIf: { t: number; co2: number }[]; whatIfPeak: number; needLs: number; oaNeedLs: number; cause: string | null; recommendation: string | null; playbook: { id: string } | null }
interface OccFloor { floor: string; seats: number; avgOccPct: number; peakTodayPct: number; runH: number; emptyRunH: number; emptyKwh: number; emptySharePct: number; hourly: { h: number; occPct: number; ahusOn: number }[]; opts: { kind: string; title: string; text: string; kwhYear: number; costYear: number; tco2eYear: number; active: boolean; playbookId: string | null }[]; flag: string }
interface Complaints { complaints: { id: string; when: string; where: string; type: string; cond: { lux: number; co2: number; temp: number; rh: number; tvoc: number }; factors: string[] }[]; factors: { factor: string; label: string; complaints: number; sharePct: number; basePct: number; lift: number }[]; clusters: { where: string; count: number; types: Record<string, number>; topFactor: string | null; topFactorShare: number; window: string }[]; recs: { factor: string; title: string; text: string; integration: string }[] }
interface Glare { hours: { t: number; elevation: number; azimuth: number; cloud: number; west: number; east: number; south: number }[]; windows: { side: string; label: string | null }[]; sunNow: { elevation: number; azimuth: number }; note: string }
interface Comfort { rooms: Room[]; occupancy: { floors: OccFloor[]; totalEmptyKwhWeek: number; tariff: number; currency: string; sources: string[] }; complaints: Complaints;
  co2Health: { id: string; nightMin: number; offset: number; drift: string }[]; vrvAfterHours: { id: string; serves: string; hours: number; kwh: number; kwhYear: number; costYear: number; flag: boolean }[]; glare: Glare }

export function ComfortPage() {
  const d = useApi<Comfort>('/comfort', 60_000);
  const [room, setRoom] = useState<string | null>(null);
  const [floor, setFloor] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!d.data) return <Loading what="CORRELATING ZONE DATA" />;
  const { rooms, occupancy: O, complaints: K, co2Health, vrvAfterHours, glare } = d.data;
  const drift = (id: string) => co2Health.find(h => h.id === id && h.drift !== 'ok');
  const R = rooms.find(r => r.id === room) ?? rooms[0];
  const OF = O.floors.find(f => f.floor === floor) ?? [...O.floors].sort((a, b) => a.peakTodayPct - b.peakTodayPct)[0];
  const flagged = rooms.filter(r => r.status !== 'ok');
  const req = async (kind: string, target: string) => { const a = await post<{ id: string }>('/playbooks', { kind, target }); setMsg(`${a.id}: playbook queued for O&M approval (see Approvals).`); toast(`${a.id} sent for approval`); };
  const sum = O.floors.reduce((p, f) => p + f.opts.reduce((q, o) => q + o.costYear, 0), 0);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Comfort & IAQ</h1><p>Meeting-room CO₂ against bookings, occupancy-driven operation, and occupant complaints correlated with what the sensors saw at that time and place.</p></div></div>
      {msg && <Callout color={C.am}><span className="mono" style={{ fontSize: 11.5 }}>{msg}</span></Callout>}
      <div className="grid g4">
        <Kpi label="Rooms above 1,000 ppm today" value={flagged.length} unit={`/ ${rooms.length}`} sub={rooms[0] ? `worst ${rooms[0].id} · ${f0(rooms[0].peak)} ppm` : ''} color={flagged.length ? C.am : C.t1} />
        <Kpi label="Conditioning empty space" value={kwh(O.totalEmptyKwhWeek)} sub="this week, while floor occupancy < 15 %" />
        <Kpi label="Playbook savings available" value={money(sum, O.currency)} unit="/ yr" sub="setback · optimal start · CO₂ reset" />
        <Kpi label="Complaints · 14 days" value={K.complaints.length} sub={K.factors[0] ? `top factor: ${K.factors[0].label}` : ''} />
      </div>

      <div id="co2" className="grid g-1-2 anchor">
        <Panel title={<span>Meeting rooms · CO₂ today <PTag p="P07" /></span>} pad={false}>
          <div className="tablewrap" style={{ maxHeight: 430 }}>
            <table className="t">
              <thead><tr><th>Room</th><th className="r">Now</th><th className="r">Peak</th><th className="r">Min &gt; 1k</th><th className="r">People</th></tr></thead>
              <tbody>{rooms.map(r => (
                <tr key={r.id} className={'click' + (r.id === R.id ? ' sel' : '')} onClick={() => setRoom(r.id)}>
                  <td><b>{r.id}</b> {r.playbook && <span className="mono cy" style={{ fontSize: 9.5 }}>DCV</span>} {drift(r.id) && <span className="mono dq" style={{ fontSize: 9.5 }} title="Sensor reads high in an empty room at night">SENSOR +{f0(drift(r.id)!.offset)}</span>}</td>
                  <td className="r num">{f0(r.co2Now)}</td>
                  <td className="r num" style={{ color: r.peak > 1400 ? C.cr : r.peak > 1000 ? C.am : C.t2 }}>{f0(r.peak)}</td>
                  <td className="r num t2">{r.minsOver}</td>
                  <td className="r num" style={{ color: r.overCapacity ? C.am : C.t2 }}>{r.maxPeople}/{r.seats}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </Panel>
        <Panel title={`${R.id} · ${R.floor} · ${R.seats} seats`} right={R.status !== 'ok' ? <SevPill sev={R.status === 'crit' ? 'crit' : 'warn'} label={`PEAK ${f0(R.peak)} PPM`} /> : <SevPill sev="info" label="OK" />}>
          <LineChart x={R.whatIf.length ? R.whatIf.map(p => p.t) : R.series.map(p => p.t)} height={200} unit="ppm" digits={0}
            series={[
              { name: 'CO₂ measured', values: (R.whatIf.length ? R.whatIf : R.series).map(p => R.series.find(s => s.t === p.t)?.co2 ?? null) },
              ...(R.whatIf.length ? [{ name: 'With booking-linked ventilation (simulated)', values: R.whatIf.map(p => p.co2), dash: true, color: '#9670E0' }] : []),
            ]}
            bands={R.bookings.map(b => ({ from: b.start, to: b.end, color: hexA(C.cy, 0.07) }))}
            thresholds={[{ y: 1000, label: '1,000 ppm', color: C.am }]} yMin={400} />
          <div className="mono t3" style={{ fontSize: 10.5, marginTop: 4 }}>Shaded = booked: {R.bookings.map(b => `${b.label} (${b.attendees})`).join(' · ') || 'no bookings'}</div>
          {drift(R.id) && <div style={{ marginTop: 8 }}><Callout color={C.dq}><b>Sensor drift:</b> this sensor reads {f0(drift(R.id)!.nightMin)} ppm in the empty room at night, about +{f0(drift(R.id)!.offset)} ppm high. Corrected peak today ≈ {f0(R.peak - drift(R.id)!.offset)} ppm. Recalibrate before trusting its alarms or using it for DCV.</Callout></div>}
          {R.cause && <div style={{ fontSize: 12.5, marginTop: 8 }}><b>Cause:</b> {R.cause}.</div>}
          {R.recommendation && <div style={{ fontSize: 12.5, marginTop: 4 }}>{R.recommendation}</div>}
          {R.status !== 'ok' && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
              <button className="btn primary" disabled={!!R.playbook} onClick={() => req('room-dcv', R.id)}>{R.playbook ? 'Booking-linked ventilation active ✓' : 'Enable booking-linked ventilation'}</button>
              <span className="mono t3" style={{ fontSize: 10.5 }}>Simulated peak with it: {f0(R.whatIfPeak)} ppm · needs {R.oaNeedLs} L/s outdoor air ({R.needLs} L/s supply)</span>
            </div>
          )}
        </Panel>
      </div>

      <div id="occupancy" className="grid g-1-2 anchor">
        <Panel title={<span>Occupancy vs operation · this week <PTag p="P08" /></span>} pad={false} note={'Occupancy sources: ' + O.sources.join(' · ')}>
          <div className="tablewrap" style={{ maxHeight: 430 }}>
            <table className="t">
              <thead><tr><th>Floor</th><th className="r">Peak today</th><th className="r">Avg occ.</th><th className="r">Empty-run h</th><th className="r">kWh</th></tr></thead>
              <tbody>{O.floors.map(f => (
                <tr key={f.floor} className={'click' + (f.floor === OF.floor ? ' sel' : '')} onClick={() => setFloor(f.floor)}>
                  <td><b>{f.floor}</b> {f.flag !== 'ok' && <span className="mono am" style={{ fontSize: 9.5 }}>{f.flag.toUpperCase()}</span>}</td>
                  <td className="r num" style={{ color: f.peakTodayPct < 25 ? C.am : C.t1 }}>{f0(f.peakTodayPct)} %</td>
                  <td className="r num t2">{f0(f.avgOccPct)} %</td>
                  <td className="r num">{f.emptyRunH}</td>
                  <td className="r num t2">{f0(f.emptyKwh)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </Panel>
        <Panel title={`${OF.floor} · today: people vs units running`}>
          <LineChart x={OF.hourly.map(h => h.h)} xFmt={h => String(Math.round(h)).padStart(2, '0') + ':00'} height={170} unit="%" digits={0}
            series={[{ name: 'Occupancy (% of seats)', values: OF.hourly.map(h => h.occPct), area: true }, { name: 'Units running (% of floor)', values: OF.hourly.map(h => h.ahusOn * 50), dash: true, color: REF }]} yMin={0} yMax={100} />
          <div className="label" style={{ margin: '10px 0 6px' }}>Scenario playbooks for {OF.floor}</div>
          <div className="grid g3" style={{ gap: 8 }}>
            {OF.opts.map(o => (
              <div key={o.kind} style={{ border: '1px solid var(--line)', padding: 10, display: 'flex', flexDirection: 'column', gap: 6, background: o.active ? hexA(C.cy, 0.06) : '#0A1220' }}>
                <b>{o.title}</b>
                <span className="t2" style={{ fontSize: 12 }}>{o.text}</span>
                <span className="mono" style={{ fontSize: 12 }}>{kwh(o.kwhYear)}/yr · <span className="cy">{money(o.costYear, O.currency)}</span> · {f1(o.tco2eYear)} tCO₂e</span>
                <button className="btn sm" style={{ marginTop: 'auto' }} disabled={o.active} onClick={() => req(o.kind, OF.floor)}>{o.active ? 'ACTIVE ✓' : 'Request playbook'}</button>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel title={<span>VRV systems running out of hours <PTag p="P08" /></span>} pad={false} note="Amenity and meeting areas on VRV are empty at night and on Sundays. 24/7 rooms (server, UPS, IDF/MDF, security) are excluded.">
        <table className="t">
          <thead><tr><th>System</th><th>Serves</th><th className="r">Hours this week out of 07:30–19:30</th><th className="r">kWh</th><th className="r">Saving / yr</th></tr></thead>
          <tbody>{vrvAfterHours.sort((a, b) => b.hours - a.hours).map(v => (
            <tr key={v.id}><td><b className="mono">{v.id}</b></td><td className="t2">{v.serves}</td><td className="r num" style={{ color: v.flag ? C.am : C.t2 }}>{f0(v.hours)} h</td><td className="r num">{f0(v.kwh)}</td><td className="r num">{v.flag ? money(v.costYear, O.currency) : '—'}</td></tr>))}</tbody>
        </table>
      </Panel>

      <Panel id="glare" title={<span>Glare forecast today · sun position <PTag p="P12" /></span>} note={glare.note}>
        <div className="grid g-2-1" style={{ gap: 14 }}>
          <LineChart x={glare.hours.map(h => h.t)} height={160} unit="" digits={2} yMin={0} yMax={1}
            series={[{ name: 'West façade glare risk', values: glare.hours.map(h => h.west), color: '#C0841A', area: true }, { name: 'East façade', values: glare.hours.map(h => h.east), color: '#9670E0' }, { name: 'South façade', values: glare.hours.map(h => h.south), color: '#18A0B6', dash: true }]}
            thresholds={[{ y: 0.25, label: 'close blinds above 0.25', color: C.am }]} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="label">Blind schedule to send</span>
            {glare.windows.map(w => <div key={w.side} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--line-soft)', padding: '4px 0' }}><span style={{ textTransform: 'capitalize' }}>{w.side} façade</span><span className="mono" style={{ color: w.label ? C.am : C.t3 }}>{w.label ?? 'no glare today'}</span></div>)}
            <span className="mono t3" style={{ fontSize: 10.5 }}>Sun now: elevation {f0(glare.sunNow.elevation)}°, azimuth {f0(glare.sunNow.azimuth)}°</span>
            <span className="t2" style={{ fontSize: 12 }}>9F west (VAV 01–12) has the most complaints: its blinds are manual and usually left up. With KNX/DALI blind control this schedule runs automatically.</span>
          </div>
        </div>
      </Panel>

      <div id="complaints" className="grid g-1-2 anchor">
        <Panel title={<span>What's behind the complaints <PTag p="P12" /></span>} pad={false} note="Share of complaints where the condition was present at that time and place, against how often it occurs in random occupied moments (baseline). Lift > 2 means the condition is strongly linked.">
          <table className="t">
            <thead><tr><th>Condition</th><th className="r">In complaints</th><th className="r">Baseline</th><th className="r">Lift</th></tr></thead>
            <tbody>{K.factors.map(f => (
              <tr key={f.factor}><td>{f.label}</td><td className="r num">{f0(f.sharePct)} %</td><td className="r num t2">{f0(f.basePct)} %</td><td className="r num" style={{ color: f.lift >= 2 ? C.am : C.t2 }}>{f.lift >= 99 ? '>10' : f1(f.lift)}×</td></tr>))}</tbody>
          </table>
          <div className="label" style={{ padding: '12px 14px 4px' }}>Hot spots</div>
          {K.clusters.slice(0, 5).map(c => (
            <div key={c.where} className="list-row">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{c.where}</b><span className="mono t2">{c.count}</span></div>
              <span className="mono t3" style={{ fontSize: 10.5 }}>{Object.entries(c.types).map(([k, v]) => `${k} ×${v}`).join(' · ')} · {c.window}{c.topFactor ? ` · ${f0(c.topFactorShare)} % with ${c.topFactor}` : ''}</span>
            </div>
          ))}
        </Panel>
        <div className="grid" style={{ alignContent: 'start' }}>
          <Panel title="Recommendations and integrations" pad={false}>
            {K.recs.map(r => (
              <div key={r.title} className="list-row">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{r.title}</b><span className="mono cy" style={{ fontSize: 10 }}>{r.integration}</span></div>
                <span className="t2" style={{ fontSize: 12 }}>{r.text}</span>
              </div>
            ))}
          </Panel>
          <Panel title="Complaint log · with conditions at the time" pad={false}>
            <div className="tablewrap" style={{ maxHeight: 300 }}>
              <table className="t">
                <thead><tr><th>When</th><th>Where</th><th>Type</th><th className="r">Lux</th><th className="r">CO₂</th><th className="r">Temp</th><th>Linked to</th></tr></thead>
                <tbody>{K.complaints.slice(0, 40).map(c => (
                  <tr key={c.id}><td className="mono" style={{ fontSize: 11 }}>{c.when}</td><td>{c.where}</td><td>{c.type}</td>
                    <td className="r num" style={{ color: c.cond.lux > 2000 ? C.am : C.t2 }}>{f0(c.cond.lux)}</td>
                    <td className="r num" style={{ color: c.cond.co2 > 1000 ? C.am : C.t2 }}>{f0(c.cond.co2)}</td>
                    <td className="r num" style={{ color: c.cond.temp > 26 || c.cond.temp < 21 ? C.am : C.t2 }}>{f1(c.cond.temp)}</td>
                    <td className="mono" style={{ fontSize: 10.5 }}>{c.factors.join(', ') || <span className="t3">—</span>}</td></tr>))}</tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
