// P05 power-trip identification. Trip events come from the BMS event log
// (SF_TRIP change-of-value + VFD fault code). Events on different units within
// a few seconds are clustered; clusters sharing an upstream feeder point to a
// common electrical cause rather than a motor fault.
import { ahus, ahuList, panels } from '../model.js';
import { scenarios } from '../sim/scenarios.js';
import { activeTrip } from '../sim/ahu.js';
import { DAY, MIN, HOUR, fmtClock, fmtDay, localMidnight } from '../sim/time.js';
import { scheduledOn } from '../sim/env.js';
import { hotspots } from '../sim/spaces.js';
import { THRESHOLDS } from '../config.js';
import { memo } from './cache.js';
import { smooth } from '../sim/noise.js';
import { plantTripEvents, plantMotors } from '../sim/site.js';
import { motorFleet } from './site.js';
import { plantScenario } from '../sim/plant.js';

export interface TripEvent { id: string; ahu: string; floor: string; panel: string; at: number; code: string; text: string; resetAt?: number; manualReset: boolean; stillTripped: boolean; downMin: number }
export interface TripCluster {
  id: string; at: number; label: string; units: string[]; panels: string[]; commonPanel: string | null; parent: string | null;
  verdict: 'common-cause' | 'single-unit'; code: string; text: string; stillTripped: string[]; recurrence: number;
}

export function tripEvents(t: number, days = 30): TripEvent[] {
  const from = t - days * DAY, out: TripEvent[] = [];
  for (const a of ahuList()) for (const tr of scenarios[a.id]?.trips ?? []) {
    if (tr.at < from || tr.at > t) continue;
    const still = !!activeTrip(a.id, t) && activeTrip(a.id, t)!.at === tr.at;
    const end = tr.resetAt != null && tr.resetAt <= t ? tr.resetAt : t;
    out.push({ id: a.id + '@' + tr.at, ahu: a.id, floor: a.floor, panel: a.panel, at: tr.at, code: tr.code, text: tr.text, resetAt: tr.resetAt != null && tr.resetAt <= t ? tr.resetAt : undefined, manualReset: tr.manualReset, stillTripped: still, downMin: Math.round((end - tr.at) / MIN) });
  }
  for (const p of plantTripEvents(t, days)) {
    const end = p.stillTripped ? t : p.resetAt;
    out.push({ id: p.unit + '@' + p.at, ahu: p.unit, floor: plantMotors.find(m => m.id === p.unit)?.floor ?? 'RF', panel: p.panel, at: p.at, code: p.code, text: p.text, resetAt: p.stillTripped ? undefined : p.resetAt, manualReset: p.manualReset, stillTripped: p.stillTripped, downMin: Math.round((end - p.at) / MIN) });
  }
  for (const v of plantScenario.vrvFaults) if (v.trip && v.from <= t && v.from >= from)
    out.push({ id: v.id + '@' + v.from, ahu: v.id, floor: 'RF', panel: 'DB-RF', at: v.from, code: v.code, text: v.text, manualReset: true, stillTripped: true, downMin: Math.round((t - v.from) / MIN) });
  return out.sort((x, y) => y.at - x.at);
}
const unitName = (id: string) => (ahus[id] ? ahus[id].floor + ' ' + ahus[id].name : id);

/** Feeder voltage (% of nominal) — dips at cluster times. */
export function feederVoltage(panel: string, t: number) {
  let v = 100 + 0.6 * smooth(t / MIN, panel.length * 7);
  for (const a of ahuList()) if (a.panel === panel) for (const tr of scenarios[a.id]?.trips ?? []) {
    if (tr.code !== 'F0003') continue;
    const dt = (t - tr.at) / 1000;
    if (dt > -20 && dt < 40) v -= 21 * Math.exp(-((dt / 6) ** 2));
  }
  return v;
}

export function electrical(t: number) {
  return memo('electrical', t, MIN, () => {
    const ev = tripEvents(t);
    const clusters: TripCluster[] = [];
    for (const e of [...ev].sort((x, y) => x.at - y.at)) {
      const c = clusters.find(c => Math.abs(c.at - e.at) < 10_000);
      if (c) { c.units.push(e.ahu); if (!c.panels.includes(e.panel)) c.panels.push(e.panel); if (e.stillTripped) c.stillTripped.push(e.ahu); }
      else clusters.push({ id: 'TC' + e.at, at: e.at, label: fmtDay(e.at) + ' ' + fmtClock(e.at), units: [e.ahu], panels: [e.panel], commonPanel: null, parent: null, verdict: 'single-unit', code: e.code, text: e.text, stillTripped: e.stillTripped ? [e.ahu] : [], recurrence: 1 });
    }
    for (const c of clusters) {
      if (c.units.length > 1) {
        c.verdict = 'common-cause';
        const ps = c.panels.map(p => panels.find(x => x.id === p)!);
        c.commonPanel = c.panels.length === 1 ? c.panels[0] : null;
        c.parent = new Set(ps.map(p => p.parent)).size === 1 ? ps[0].parent : null;
      }
    }
    for (const c of clusters) c.recurrence = clusters.filter(o => o.verdict === c.verdict && o.commonPanel === c.commonPanel && o.code === c.code && (c.units.length > 1 ? o.units.length > 1 : o.units[0] === c.units[0])).length;
    clusters.sort((x, y) => y.at - x.at);
    const cams = ['TC-B1-10', 'TC-B1-11'].map(id => ({ id, spots: hotspots(id, t).map(h => ({ ...h, hot: h.tempC >= THRESHOLDS.busbarHotC })) }));
    const hot = cams.flatMap(c => c.spots.filter(s => s.hot).map(s => ({ cam: c.id, ...s })));
    const latestCommon = clusters.find(c => c.verdict === 'common-cause');
    const findings: string[] = [];
    if (latestCommon) {
      findings.push(`${latestCommon.units.length} drives tripped within ${(Math.max(...latestCommon.units.map(u => ev.find(e => e.ahu === u && Math.abs(e.at - latestCommon.at) < 10_000)!.at)) - latestCommon.at) / 1000 | 0} s on ${latestCommon.label}, all with ${latestCommon.code} ${latestCommon.text}. They share feeder ${latestCommon.commonPanel ?? latestCommon.parent}, so the cause is upstream of the units, not the motors.`);
      if (latestCommon.recurrence > 1) findings.push(`The same feeder has dropped ${latestCommon.recurrence} times in 30 days with the same fault code.`);
      if (hot.length) findings.push(`Thermal camera ${hot[0].cam} sees ${hot[0].label} at ${hot[0].tempC.toFixed(0)} °C (limit ${THRESHOLDS.busbarHotC} °C), rising over 3 weeks. A loose or degraded connection would explain voltage dips under load.`);
    }
    const singles = clusters.filter(c => c.verdict === 'single-unit');
    for (const sgl of singles.slice(0, 3)) findings.push(`${unitName(sgl.units[0])} tripped alone on ${sgl.label} (${sgl.code} ${sgl.text}). ${/^VRV/.test(sgl.units[0]) ? 'A VRV high-pressure trip is a refrigerant-side fault, not supply.' : (() => { const m = motorFleet(t).find(x => x.id === sgl.units[0] || x.unit === sgl.units[0]); return m && (m.status === 'alert' || m.status === 'danger') ? `Its motor is already flagged (vibration ${m.vib.toFixed(1)} mm/s, zone ${m.vibZone}): the overcurrent trip is most likely mechanical. Fix the motor before resetting again.` : 'Single-unit trips point to the motor or drive; compare with its motor health.'; })()}`);
    const now = [
      ...ahuList().filter(a => activeTrip(a.id, t) && scheduledOn(a.id, a.floor, t)).map(a => ({ id: a.id, since: activeTrip(a.id, t)!.at, code: activeTrip(a.id, t)!.code, manualReset: activeTrip(a.id, t)!.manualReset })),
      ...ev.filter(e => e.stillTripped && !ahus[e.ahu]).map(e => ({ id: e.ahu, since: e.at, code: e.code, manualReset: e.manualReset })),
    ];
    const vPanel = latestCommon?.commonPanel ?? 'MCC-1/F1';
    const vFrom = (latestCommon?.at ?? t) - 2 * MIN, vTo = Math.min(t, (latestCommon?.at ?? t) + 3 * MIN);
    const voltage: { t: number; v: number }[] = [];
    for (let x = vFrom; x <= vTo; x += 2000) voltage.push({ t: x, v: feederVoltage(vPanel, x) });
    return {
      events: ev, clusters, trippedNow: now, cams, hot, findings, voltage: { panel: vPanel, points: voltage },
      panels: panels.map(p => ({ ...p, trippedNow: p.feeds.filter(f => now.some(n => n.id === f)) })),
      actions: latestCommon ? [
        `Reset ${latestCommon.stillTripped.length ? latestCommon.stillTripped.map(unitName).join(' and ') : 'tripped drives'} at the drive (manual-reset fault).`,
        `Thermographic inspection and re-torque of ${vPanel} connections (lugs at ${hot[0]?.tempC.toFixed(0) ?? '—'} °C).`,
        'Enable kinetic buffering / flying restart on VFDs on this feeder so short dips do not trip the fans.',
        'Fit a power-quality meter on the feeder for 2 weeks to confirm sags.',
      ] : [],
    };
  });
}

export const _h = HOUR; export const _ld = localMidnight;
