// Analytics for the plant seen on the site walk (S01–S07):
// condensation and water leaks, cooling towers, hot water / Legionella,
// VRV fault codes, TFA dehumidification and stair-pressurisation fan testing.
import { zones, floors, ahus } from '../model.js';
import { SITE } from '../config.js';
import { MIN, HOUR, DAY, fmtClock, fmtDay, fmtSince, local, localMidnight } from '../sim/time.js';
import { weather } from '../sim/env.js';
import { ahuSample } from '../sim/ahu.js';
import { zoneSample } from '../sim/spaces.js';
import { dewPoint } from '../sim/env.js';
import {
  plantSample, hotWater, vrvs, vrvSample, tfas, tfaSample, lifeSafetyFans, spfTests, wlds, wldState, coolingTowers, Wld,
} from '../sim/plant.js';
import { memo } from './cache.js';

export type PlantSev = 'crit' | 'warn' | 'data' | 'info' | 'ok';
export interface PlantFinding { id: string; problem: string; sev: PlantSev; title: string; line: string; detail: string; next: string; since: number; floor: string; equip: string; anchor: string }

// ---------------------------------------------------------------- weather
export function weatherView(t: number) {
  return memo('weatherView', t, MIN, () => {
    const now = weather(t);
    const series: { t: number; db: number; wb: number; dp: number; rh: number }[] = [];
    for (let x = t - DAY; x <= t; x += 15 * MIN) { const w = weather(x); series.push({ t: x, db: +w.db.toFixed(2), wb: +w.wb.toFixed(2), dp: +w.dp.toFixed(2), rh: +w.rh.toFixed(1) }); }
    return { now, series, altitudeM: Math.round((1 - (now.pressure / 1013.25) ** 0.190284) * 44307.7) };
  });
}

// ---------------------------------------------------------------- plant overview
export function plantView(t: number) {
  return memo('plantView', t, MIN, () => {
    const p = plantSample(t);
    const ctSeries: { t: number; wb: number; approach: (number | null)[] }[] = [];
    for (let x = t - DAY; x <= t; x += 20 * MIN) {
      const s = plantSample(x);
      ctSeries.push({ t: x, wb: +s.w.wb.toFixed(2), approach: s.towers.map(c => (c.on ? +c.approach.toFixed(2) : null)) });
    }
    const hw = hotWater(t);
    const hwSeries: { t: number; top: number[]; bottom: number[] }[] = [];
    for (let x = t - 2 * DAY; x <= t; x += 30 * MIN) { const h = hotWater(x); hwSeries.push({ t: x, top: h.map(z => +z.top.toFixed(1)), bottom: h.map(z => +z.bottom.toFixed(1)) }); }
    return {
      t, weather: weather(t), plant: p, ctSeries, ctIds: coolingTowers.map(c => c.id),
      hotWater: hw.map(h => ({ ...h, lastCycleLabel: fmtDay(h.lastCycle) + ' ' + fmtClock(h.lastCycle), daysSinceCycle: (t - h.lastCycle) / DAY })), hwSeries,
      vrv: vrvs.map(v => { const s = vrvSample(v, t); return { ...s, error: s.error ? { ...s.error, sinceLabel: fmtSince(s.error.since, t) } : null }; }),
      tfa: tfas.map(u => tfaSample(u.id, t)),
      fans: lifeSafetyFans.map(f => { const s = spfTests(f.id, t); return { ...f, ...s, lastLabel: fmtDay(s.last), overdue: s.ageDays > f.testEveryDays }; }),
      findings: plantFindings(t),
    };
  });
}

// ---------------------------------------------------------------- leaks (S01, S02)
type Cause = 'condensation' | 'continuous' | 'usage' | 'cable' | 'none';
const CAUSE_TEXT: Record<Cause, string> = {
  condensation: 'Condensation from chilled-water pipework',
  continuous: 'Continuous leak: pipe, joint or valve',
  usage: 'Wet only during use: sink, dishwasher or drain overflow',
  cable: 'Sensor cable broken: area not monitored',
  none: '—',
};

export function leaksView(t: number) {
  return memo('leaksView', t, MIN, () => {
    const sensors = wlds.map(w => {
      const state = wldState(w, t);
      const hist: { t: number; wet: boolean; chw: number | null }[] = [];
      for (let x = t - 2 * DAY; x <= t; x += 10 * MIN) {
        const st = wldState(w, x);
        hist.push({ t: x, wet: st === 'leak', chw: w.nearAhu ? +ahuSample(ahus[w.nearAhu], x).chwFlow.toFixed(2) : null });
      }
      return { ...w, state, ...classify(w, hist, t), hist: state !== 'normal' || hist.some(h => h.wet) ? hist : [] };
    });
    const byFloor = floors.filter(f => sensors.some(s => s.floor === f.id)).map(f => ({ floor: f.id, bmsFloor: sensors.find(s => s.floor === f.id)!.bmsFloor, sensors: sensors.filter(s => s.floor === f.id).map(({ hist, ...s }) => s) }));
    return { sensors, byFloor, alarms: sensors.filter(s => s.state !== 'normal' || s.wetPct > 0).map(({ hist, ...s }) => s) };
  });
}

function classify(w: Wld, hist: { t: number; wet: boolean; chw: number | null }[], t: number) {
  const wet = hist.filter(h => h.wet), wetPct = (wet.length / hist.length) * 100;
  const state = wldState(w, t);
  let cause: Cause = 'none';
  const evidence: string[] = [];
  let dpMargin: number | null = null;
  if (state === 'cable-break') { cause = 'cable'; evidence.push('Sensor reports cable break instead of a leak state; it cannot detect water until repaired.'); }
  else if (wet.length) {
    const flowing = hist.filter(h => (h.chw ?? 0) > 1.5);
    const wetWhenFlow = flowing.length ? flowing.filter(h => h.wet).length / flowing.length : 0;
    const wetWhenNoFlow = hist.length - flowing.length ? hist.filter(h => (h.chw ?? 0) <= 1.5 && h.wet).length / (hist.length - flowing.length) : 0;
    const l = (x: number) => local(x).hour;
    const inUse = (x: number) => (l(x) >= 12.5 && l(x) < 14.2) || (l(x) >= 8.8 && l(x) < 9.8);
    const usageShare = wet.filter(h => inUse(h.t)).length / wet.length;
    const fromFirst = hist.slice(hist.findIndex(h => h.wet));
    const contPct = (fromFirst.filter(h => h.wet).length / fromFirst.length) * 100;
    if (contPct > 90) { cause = 'continuous'; evidence.push(`Wet without a break since ${fmtSince(fromFirst[0].t, t)} (${contPct.toFixed(0)} % of readings since then), day and night, with no link to occupancy or chilled-water flow.`); }
    else if (w.nearAhu && wetWhenFlow > 0.6 && wetWhenNoFlow < 0.1) {
      cause = 'condensation';
      const z = zoneSample(zones[w.nearAhu.replace(/-AHU0\d/, '-Z' + (w.nearAhu.endsWith('1') ? '0' : '3'))], t);
      const dp = dewPoint(z.temp, z.rh), chws = ahuSample(ahus[w.nearAhu], t).chws;
      dpMargin = dp - chws;
      evidence.push(`Wet ${(wetWhenFlow * 100).toFixed(0)} % of the time chilled water flows through ${w.nearAhu.replace('-', ' ')}'s coil, ${(wetWhenNoFlow * 100).toFixed(0)} % when it doesn't.`);
      evidence.push(`Room dew point ${dp.toFixed(1)} °C is ${dpMargin.toFixed(1)} K above the ${chws.toFixed(1)} °C chilled-water supply: any gap in the pipe insulation will sweat.`);
      evidence.push('Most likely point: the energy valve and flanges, where insulation is often cut back for access.');
    } else if (usageShare > 0.7) { cause = 'usage'; evidence.push(`${(usageShare * 100).toFixed(0)} % of wet readings fall in breakfast and lunch hours; dry overnight and at weekends.`); }
    else { cause = 'continuous'; evidence.push(`Intermittent wet readings (${wetPct.toFixed(0)} % of 48 h) with no clear pattern.`); }
  }
  const firstWet = hist.find(h => h.wet)?.t ?? null;
  return { wetPct, cause, causeText: CAUSE_TEXT[cause], evidence, dpMargin, firstWet, firstWetLabel: firstWet ? fmtSince(firstWet, t) : null };
}

// ---------------------------------------------------------------- findings
export function plantFindings(t: number): PlantFinding[] {
  return memo('plantFindings', t, MIN, () => {
    const out: PlantFinding[] = [];
    const F = (f: PlantFinding) => out.push(f);
    const p = plantSample(t);

    // S01 / S02 leaks
    const lv = leaksView(t);
    for (const s of lv.sensors) {
      if (s.cause === 'none') continue;
      const loc = `${s.id} · ${s.location}`;
      if (s.cause === 'condensation') F({ id: 'leak:' + s.id, problem: 'S01', sev: 'warn', title: 'Condensation dripping from chilled-water pipe', line: `${loc}: wet whenever ${s.nearAhu!.replace('-', ' ')} draws chilled water`, detail: s.evidence.join(' '), next: 'Re-insulate the energy valve and flanges with closed-cell insulation and vapour barrier; dry and inspect the ceiling below', since: s.firstWet ?? t, floor: s.floor, equip: s.nearAhu!, anchor: 'leaks' });
      else if (s.cause === 'continuous') F({ id: 'leak:' + s.id, problem: 'S02', sev: 'crit', title: 'Continuous water leak', line: `${loc}: wet since ${s.firstWetLabel}, day and night`, detail: s.evidence.join(' '), next: 'Isolate the local water supply and inspect pipes, joints and valves at the water point', since: s.firstWet ?? t, floor: s.floor, equip: s.id, anchor: 'leaks' });
      else if (s.cause === 'usage') F({ id: 'leak:' + s.id, problem: 'S02', sev: 'warn', title: 'Water on floor during use', line: `${loc}: wet at breakfast and lunch, dry overnight`, detail: s.evidence.join(' '), next: 'Check sink and dishwasher drain for blockage or overflow; check trap seals', since: s.firstWet ?? t, floor: s.floor, equip: s.id, anchor: 'leaks' });
      else if (s.cause === 'cable') F({ id: 'leak:' + s.id, problem: 'S02', sev: 'data', title: 'Leak sensor cable broken', line: `${loc}: area not monitored`, detail: s.evidence.join(' '), next: 'Replace or re-terminate the sensing cable', since: t - 2 * DAY, floor: s.floor, equip: s.id, anchor: 'leaks' });
    }

    // S03 cooling towers
    for (const c of p.towers) {
      if (c.on && c.approach > coolingTowers[0].approachDesign + 2) {
        const cwsPenalty = (c.approach - coolingTowers[0].approachDesign) * 2.5;
        F({ id: 'ct:' + c.id, problem: 'S03', sev: 'warn', title: 'Cooling tower approach high', line: `${c.id}: approach ${c.approach.toFixed(1)} K to wet bulb (design 3.5 K) with fan at ${c.fanHz.toFixed(0)} Hz`, detail: `Condenser water leaves ${c.id} at ${c.cws.toFixed(1)} °C against a ${p.w.wb.toFixed(1)} °C wet bulb. Each extra kelvin costs chillers about 2.5 % energy, roughly ${cwsPenalty.toFixed(0)} % on this cell's share of the load. Typical cause: fouled fill or blocked distribution nozzles.`, next: 'Inspect and clean fill and nozzles; check water treatment and blow-down', since: t - 20 * DAY, floor: 'RF', equip: c.id, anchor: 'towers' });
      }
      if (c.overflow) F({ id: 'ctmk:' + c.id, problem: 'S03', sev: 'warn', title: 'Cooling tower make-up valve passing', line: `${c.id}: basin at overflow level (${c.basinPct.toFixed(0)} %), make-up flowing ${(c.makeupLps * 3.6).toFixed(1)} m³/h around the clock`, detail: `Water overflows to drain: about ${(0.35 * 86.4).toFixed(0)} m³ a day wasted. Puddling around the tower base is consistent with this.`, next: 'Repair or replace the float/make-up valve; reset overflow level', since: t - 9 * DAY, floor: 'RF', equip: c.id, anchor: 'towers' });
    }

    // S04 hot water / Legionella
    for (const h of hotWater(t)) {
      const days = (t - h.lastCycle) / DAY;
      if (days > 7.5) F({ id: 'hw:' + h.tank, problem: 'S04', sev: h.bottom < 46 ? 'crit' : 'warn', title: 'Hot-water tank: Legionella risk', line: `${h.tank}: weekly 60 °C cycle missed for ${days.toFixed(0)} days; tank bottom at ${h.bottom.toFixed(0)} °C`, detail: `Legionella grows between 25 and 45 °C. The top of the tank is at ${h.top.toFixed(0)} °C but the bottom sits in the growth band, and the weekly thermal-disinfection cycle last ran ${fmtDay(h.lastCycle)}. Serves ${h.serves}.`, next: `Run a 60 °C disinfection cycle on ${h.tank} now; check the ${h.hp} schedule and the tank destratification pump`, since: h.lastCycle + 7 * DAY, floor: 'RF', equip: h.tank, anchor: 'hotwater' });
    }

    // S05 VRV
    for (const v of vrvs) {
      const s = vrvSample(v, t);
      if (!s.error) continue;
      const e = s.error;
      F({ id: 'vrv:' + v.id, problem: 'S05', sev: e.trip ? 'crit' : e.code === 'U4' ? 'data' : 'warn', title: `VRV fault ${e.code}`, line: `${v.id} (${v.serves}): ${e.text}${e.trip ? ' · unit stopped' : ''}`,
        detail: e.code === 'E3' ? `High-pressure trip: condenser not rejecting heat. Check for blocked coil, failed fan motor or overcharge. ${v.serves} is warming: ${s.roomT.toFixed(1)} °C.` : e.code === 'U0' ? `Compressor at ${s.comp.toFixed(0)} % with discharge superheat ${s.dischargeSh.toFixed(0)} K (normal ~18 K) and rooms ${s.roomT.toFixed(1)} °C: consistent with a refrigerant leak. Critical for ${v.serves}.` : 'No data from the indoor units on this system; check the transmission wiring F1/F2.',
        next: e.code === 'E3' ? 'Inspect condenser coil and fan; reset after fixing' : e.code === 'U0' ? 'Leak test and recharge; check brazed joints and flare nuts' : 'Check F1/F2 wiring and the gateway', since: e.since, floor: 'RF', equip: v.id, anchor: 'vrv' });
    }

    // S06 TFA dehumidification
    for (const u of tfas) {
      const s = tfaSample(u.id, t);
      // Humid mornings are when a weak coil shows: look back over the last 24 h.
      let overH = 0, peak = 0, peakT = t;
      for (let x = t - DAY; x <= t; x += 20 * MIN) { const q = tfaSample(u.id, x); if (q.on && q.supplyDp > q.dpTarget + 2) { overH += 1 / 3; if (q.supplyDp > peak) { peak = q.supplyDp; peakT = x; } } }
      const mismatch = s.on && Math.abs(s.valveCmd - s.valveFb) > 10;
      if (overH >= 1 && mismatch) F({ id: 'tfa:' + u.id, problem: 'S06', sev: 'warn', title: 'Fresh air not dehumidified', line: `${u.id}: supply dew point above ${s.dpTarget + 2} °C for ${overH.toFixed(1)} h in the last 24 h (peak ${peak.toFixed(1)} °C at ${fmtClock(peakT)}); CHW valve commanded ${s.valveCmd.toFixed(0)} % but reads ${s.valveFb.toFixed(0)} %`, detail: `Humid outdoor air reaches ${u.serves}. That raises room dew point, so cold pipes and diffusers sweat more and AHU coils carry extra latent load.`, next: 'Free or replace the TFA chilled-water valve actuator', since: t - 6 * DAY, floor: 'RF', equip: u.id, anchor: 'tfa' });
    }

    // S07 stair pressurisation fan tests
    for (const f of lifeSafetyFans) {
      const s = spfTests(f.id, t);
      if (s.ageDays > f.testEveryDays) F({ id: 'spf:' + f.id, problem: 'S07', sev: 'warn', title: 'Stair pressurisation test overdue', line: `${f.id} (${f.serves}): last weekly test ${fmtDay(s.last)}, ${s.ageDays.toFixed(0)} days ago`, detail: 'Life-safety fan tests are a compliance item. Calypsion reads the test result from the fire panel; it does not run the test.', next: 'Run the weekly test from the fire panel and record the result', since: s.last + f.testEveryDays * DAY, floor: 'RF', equip: f.id, anchor: 'fans' });
    }
    return out;
  });
}

export const _x = { HOUR, SITE, localMidnight };
