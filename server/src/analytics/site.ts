// Whole-site analytics that extend the customer problem statements beyond the AHUs:
// P01 all motors · P03 chiller tube scaling · P06 energy for every unit · P07 CO₂
// sensor health · P08 VRV after-hours running · P09 whole-HVAC carbon, water and
// refrigerant · P10 UV coverage · P11 refrigerant risk by zone · P12 glare forecast.
import { ahus, ahuList, rooms, panels, feedPanel } from '../model.js';
import { SITE, THRESHOLDS } from '../config.js';
import { MIN, HOUR, DAY, T0, local, localMidnight, fmtDay, fmtClock, fmtSince } from '../sim/time.js';
import { avg, clamp } from '../sim/noise.js';
import { ahuSample } from '../sim/ahu.js';
import { oat, weather, cloud, scheduledOn, sunPosition, facadeSun } from '../sim/env.js';
import { plantSample, tfas, tfaSample, vrvs, vrvSample, hotWater, heatPumps, plantScenario } from '../sim/plant.js';
import { plantMotors, plantMotorSample, PlantMotor, chillerSample, towerWater, refrigerantSystems, GWP, siteScenario } from '../sim/site.js';
import { roomSeries } from '../sim/spaces.js';
import { glareZones } from '../sim/scenarios.js';
import { memo, once } from './cache.js';
import { motorHealth } from './equipment.js';
import { dayEnergy, fleetEnergy } from './energy.js';

// Wire non-AHU loads onto their feeders.
for (const m of plantMotors) feedPanel(m.panel, m.id);
for (const v of vrvs) feedPanel('DB-RF', v.id);
for (const h of heatPumps) feedPanel('DB-RF', h.id);

const plantAt = (t: number) => once(`plantAt:${Math.round(t / MIN)}`, () => plantSample(t));

// ---------------------------------------------------------------- P01 all motors
export interface FleetMotor {
  id: string; type: string; floor: string; unit: string; status: 'ok' | 'watch' | 'alert' | 'danger' | 'off'; score: number;
  kwNow: number; kwCurve: number; residualPct: number; vib: number; vibZone: 'A/B' | 'C' | 'D'; bearingC: number; runHours: number;
  diagnosis: string; action: string; trend: { day: string; residualPct: number | null; vib: number | null }[];
}

function judge(type: string, residualPct: number, vib: number, bearingC: number) {
  const vibZone: FleetMotor['vibZone'] = vib > THRESHOLDS.vibrationDangerMmS ? 'D' : vib > THRESHOLDS.vibrationAlertMmS ? 'C' : 'A/B';
  const score = Math.round(clamp(100 - Math.max(0, Math.abs(residualPct) - 3) * 2.2 - Math.max(0, vib - 2) * 9 - Math.max(0, bearingC - 55) * 1.5, 0, 100));
  const status: FleetMotor['status'] = vibZone === 'D' ? 'danger' : vibZone === 'C' || Math.abs(residualPct) >= THRESHOLDS.motorResidualWarnPct ? 'alert' : score < 85 ? 'watch' : 'ok';
  let diagnosis = 'On its curve with normal vibration.', action = 'No action.';
  const pump = /pump/.test(type);
  if (residualPct <= -THRESHOLDS.motorResidualWarnPct && pump) { diagnosis = `Drawing ${Math.abs(residualPct).toFixed(0)} % less power than its curve at this speed with vibration in zone ${vibZone}: the pump is moving less water. Typical of impeller wear or cavitation.`; action = 'Check suction pressure and strainer; inspect the impeller at the next shutdown.'; }
  else if (residualPct >= THRESHOLDS.motorResidualWarnPct && vib > THRESHOLDS.vibrationAlertMmS) { diagnosis = `Drawing ${residualPct.toFixed(0)} % above curve with vibration in zone ${vibZone} and bearing at ${bearingC.toFixed(0)} °C: bearing or gearbox wear, or misalignment.`; action = type === 'Cooling-tower fan' ? 'Check gearbox oil level and condition; vibration spectrum on gearbox and motor bearings.' : 'Vibration spectrum and bearing inspection within 2 weeks; check alignment.'; }
  else if (vib > THRESHOLDS.vibrationAlertMmS && bearingC > 60) { diagnosis = `Vibration in zone ${vibZone} with the bearing at ${bearingC.toFixed(0)} °C and power ${residualPct >= 0 ? '+' : ''}${residualPct.toFixed(0)} % vs curve: ${type === 'Cooling-tower fan' ? 'gearbox or fan-shaft bearing wear' : 'bearing wear'}.`; action = type === 'Cooling-tower fan' ? 'Check gearbox oil level and condition; vibration spectrum on gearbox and motor bearings.' : 'Bearing inspection and lubrication.'; }
  else if (vib > THRESHOLDS.vibrationAlertMmS) { diagnosis = `Vibration in zone ${vibZone} without a power change: imbalance or looseness.`; action = 'Check mounting, coupling and fan/impeller balance.'; }
  else if (residualPct <= -THRESHOLDS.motorResidualWarnPct) { diagnosis = `Drawing ${Math.abs(residualPct).toFixed(0)} % below curve: moving less air. Typical of belt slip.`; action = 'Check belt tension and wear.'; }
  return { vibZone, score, status, diagnosis, action };
}

function plantMotorHealth(m: PlantMotor, t: number): FleetMotor {
  const trend: FleetMotor['trend'] = [];
  for (let k = 29; k >= 0; k--) {
    const x = localMidnight(t, -k) + 14 * HOUR;
    if (x > t) { trend.push({ day: fmtDay(x), residualPct: null, vib: null }); continue; }
    const s = once(`pm:${m.id}:${x}`, () => plantMotorSample(m, x, plantAt(x)));
    trend.push({ day: fmtDay(x), residualPct: s.on && s.kwCurve > 0.5 ? (s.kw / s.kwCurve - 1) * 100 : null, vib: s.on ? s.vib : null });
  }
  const now = plantMotorSample(m, t, plantAt(t));
  const ref = now.on ? now : (() => { const last = [...trend].reverse().find(x => x.residualPct != null); return last ? { ...now, kw: 0, vib: last.vib ?? 0, bearingC: 40, on: false } : now; })();
  const residualPct = now.on && now.kwCurve > 0.5 ? (now.kw / now.kwCurve - 1) * 100 : avg(trend.slice(-3).map(x => x.residualPct ?? 0));
  const vib = now.on ? now.vib : ([...trend].reverse().find(x => x.vib != null)?.vib ?? 0);
  const j = judge(m.type, residualPct, vib, ref.bearingC);
  return { id: m.id, type: m.type, floor: m.floor, unit: m.unit, ...j, status: !now.on && !trend.some(x => x.vib != null) ? 'off' : j.status, kwNow: now.kw, kwCurve: now.kwCurve, residualPct, vib, bearingC: ref.bearingC, runHours: now.runHours, trend };
}

export function motorFleet(t: number): FleetMotor[] {
  return memo('motorFleet', t, 5 * MIN, () => [
    ...ahuList().map(a => { const m = motorHealth(a.id, t); return { id: a.id + ' fan', type: 'AHU fan', floor: a.floor, unit: a.id, status: m.status, score: m.score, kwNow: m.kwNow, kwCurve: m.kwExpected, residualPct: m.residualPct, vib: m.vib, vibZone: m.vibZone, bearingC: m.bearingC, runHours: m.runHours, diagnosis: m.diagnosis, action: m.action, trend: m.trend } as FleetMotor; }),
    ...plantMotors.map(m => plantMotorHealth(m, t)),
  ]);
}

// ---------------------------------------------------------------- P03 chillers & tower water
export function chillersView(t: number) {
  return memo('chillersView', t, 5 * MIN, () => {
    const now = chillerSample(t, plantAt(t));
    const trend: { day: string; approach: (number | null)[]; kwPerTr: (number | null)[]; conductivity: number }[] = [];
    for (let k = 149; k >= 0; k -= 3) {
      const x = localMidnight(t, -k) + 14 * HOUR;
      if (x > t) continue;
      const c = once(`ch:${x}`, () => chillerSample(x, plantAt(x)));
      trend.push({ day: fmtDay(x), approach: c.map(z => (z.on ? +z.condApproach.toFixed(2) : null)), kwPerTr: c.map(z => (z.on ? +z.kwPerTr.toFixed(3) : null)), conductivity: Math.round(towerWater(x).conductivity) });
    }
    return { now, trend, water: towerWater(t), foulingAllowance: 0.044 };
  });
}

// ---------------------------------------------------------------- P06 energy for every unit
type Kind = 'TFA' | 'VRV' | 'Heat pump';
interface UnitDef { id: string; kind: Kind; serves: string; kw: (t: number) => { kw: number; on: boolean } }
const unitDefs: UnitDef[] = [
  ...tfas.map(u => ({ id: u.id, kind: 'TFA' as const, serves: u.serves, kw: (t: number) => {
    const s = tfaSample(u.id, t); if (!s.on) return { kw: 0, on: false };
    const fan = (u.designLs > 5000 ? 11 : 7.5) * (44 / 50) ** 3;
    const coilKw = 1.2 * s.flow / 1000 * 1.006 * Math.max(0, s.oaT - s.sat) * 1.35;
    return { kw: fan + coilKw / 3.517 * SITE.plantKwPerTr, on: true };
  } })),
  ...vrvs.map(v => ({ id: v.id, kind: 'VRV' as const, serves: v.serves, kw: (t: number) => { const s = vrvSample(v, t); return { kw: s.kw, on: s.on }; } })),
  ...heatPumps.map((h, i) => ({ id: h.id, kind: 'Heat pump' as const, serves: 'Hot water · ' + h.tank, kw: (t: number) => { const s = hotWater(t)[i]; return { kw: s.kwE, on: s.running }; } })),
];

function unitDay(u: UnitDef, day: number, upto: number) {
  const f = () => { let kwh = 0, runH = 0, degH = 0; for (let x = day; x < Math.min(day + DAY, upto); x += 30 * MIN) { const r = u.kw(x); kwh += r.kw * 0.5; if (r.on) { runH += 0.5; degH += Math.max(0, oat(x) - 18) * 0.5; } } return { kwh, runH, degH }; };
  return day + DAY <= upto ? once(`ud:${u.id}:${day}`, f) : f();
}
function fit(rows: { kwh: number; runH: number; degH: number }[]) {
  // kWh = a·runH + b·degH (least squares, no intercept: zero run hours means zero energy)
  let s11 = 0, s12 = 0, s22 = 0, y1 = 0, y2 = 0;
  for (const r of rows) { s11 += r.runH ** 2; s12 += r.runH * r.degH; s22 += r.degH ** 2; y1 += r.runH * r.kwh; y2 += r.degH * r.kwh; }
  const det = s11 * s22 - s12 * s12 || 1;
  return { a: (y1 * s22 - y2 * s12) / det, b: (s11 * y2 - s12 * y1) / det };
}
const featuresFor = (u: UnitDef, day: number, upto = Infinity) => {
  // Expected run pattern from the unit's normal schedule. Used for past days too, so extra run hours show up as a deviation.
  let runH = 0, degH = 0;
  for (let x = day; x < Math.min(day + DAY, upto); x += HOUR) {
    const l = local(x);
    const sched = u.kind === 'Heat pump' ? l.dow !== 0 : u.kind === 'TFA' ? [1, 2, 3, 4, 5, 6].includes(l.dow) && l.hour >= 6.5 && l.hour < 19.5
      : /Server|UPS|IDF|MDF|IOC|Security/.test(u.serves) || ([1, 2, 3, 4, 5, 6].includes(l.dow) && l.hour >= 7.5 && l.hour < 19.5);
    if (sched) { runH++; degH += Math.max(0, oat(x) - 18); }
  }
  return { runH, degH };
};

export interface OtherUnitEnergy { id: string; kind: Kind; serves: string; nowKw: number; todayKwh: number; todayExpected: number; week: { day: string; actual: number; expected: number }[]; forecast: { day: string; expected: number }[]; devPct: number; flag: 'high' | 'low' | 'ok'; r2: number }

export function otherUnitsEnergy(t: number): OtherUnitEnergy[] {
  return memo('otherUnits', t, 2 * MIN, () => unitDefs.map(u => {
    const to = localMidnight(t, -43), from = to - 28 * DAY;
    const rows: { kwh: number; runH: number; degH: number }[] = []; for (let dd = from; dd < to; dd += DAY) { const r = unitDay(u, dd, t); if (r.runH > 0) rows.push(r); }
    const c = once(`fitU:${u.id}:${from}`, () => fit(rows));
    const pred = (r: { runH: number; degH: number }) => Math.max(0, c.a * r.runH + c.b * r.degH);
    const ym = avg(rows.map(r => r.kwh)), sst = rows.reduce((p, r) => p + (r.kwh - ym) ** 2, 0) || 1, ssr = rows.reduce((p, r) => p + (r.kwh - pred(r)) ** 2, 0);
    const week = []; let wa = 0, we = 0;
    for (let k = 7; k >= 0; k--) { const dd = localMidnight(t, -k), r = unitDay(u, dd, t), e = u.kind === 'Heat pump' ? pred(r) : pred(featuresFor(u, dd, t)); week.push({ day: k ? fmtDay(dd + 12 * HOUR) : 'Today', actual: r.kwh, expected: e }); wa += r.kwh; we += e; }
    // Heat pumps follow hot-water demand, not a schedule: forecast from the typical day of the same kind.
    const typical = (dd: number) => avg(rows.filter((_, i) => (local(from + i * DAY + 12 * HOUR).dow === 0) === (local(dd + 12 * HOUR).dow === 0)).map(r => r.kwh));
    const forecast = []; for (let k = 1; k <= 7; k++) { const dd = localMidnight(t, k); forecast.push({ day: fmtDay(dd + 12 * HOUR), expected: u.kind === 'Heat pump' ? typical(dd) || 0 : pred(featuresFor(u, dd)) }); }
    const devPct = we > 1 ? (wa / we - 1) * 100 : 0;
    return { id: u.id, kind: u.kind, serves: u.serves, nowKw: u.kw(t).kw, todayKwh: week[7].actual, todayExpected: week[7].expected, week, forecast, devPct, flag: devPct >= THRESHOLDS.energyDeviationWarnPct ? 'high' : devPct <= -THRESHOLDS.energyDeviationWarnPct ? 'low' : 'ok', r2: 1 - ssr / sst } as OtherUnitEnergy;
  }));
}

/** Central plant electricity today vs the chilled water it delivered (allocation basis for AHU/TFA cooling energy). */
export function plantEnergyToday(t: number) {
  return memo('plantEnergyToday', t, 5 * MIN, () => {
    let chKwh = 0, pumpKwh = 0, ctKwh = 0, trh = 0;
    for (let x = localMidnight(t); x <= t; x += 30 * MIN) {
      const p = plantAt(x), ch = chillerSample(x, p);
      chKwh += ch.reduce((s, c) => s + c.kw, 0) * 0.5; trh += p.loadTr * 0.5;
      for (const m of plantMotors) if (m.type !== 'TFA fan') { const s = plantMotorSample(m, x, p); if (m.type === 'Cooling-tower fan') ctKwh += s.kw * 0.5; else pumpKwh += s.kw * 0.5; }
    }
    const total = chKwh + pumpKwh + ctKwh;
    return { chillerKwh: chKwh, pumpKwh, towerFanKwh: ctKwh, totalKwh: total, trh, kwPerTr: trh ? total / trh : 0, note: 'Plant energy is shared out to AHUs and TFAs in proportion to the chilled water each one draws through its energy valve.' };
  });
}

// ---------------------------------------------------------------- P09 whole-HVAC carbon, water, refrigerant
export function sustainabilityExtra(t: number) {
  return memo('sustExtra', t, 30 * MIN, () => {
    const months: { key: string; label: string; ahuKwh: number; tfaKwh: number; vrvKwh: number; hpKwh: number; makeupM3: number; days: number }[] = [];
    for (let dd = localMidnight(t, -364); dd <= t; dd += DAY) {
      const lt = new Date(dd + 12 * HOUR + SITE.utcOffsetMin * MIN), key = lt.toISOString().slice(0, 7);
      let m = months.find(x => x.key === key);
      if (!m) { m = { key, label: lt.toLocaleString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }), ahuKwh: 0, tfaKwh: 0, vrvKwh: 0, hpKwh: 0, makeupM3: 0, days: 0 }; months.push(m); }
      m.days++;
      let coolKwh = 0;
      for (const a of ahuList()) { const e = dayEnergy(a.id, dd, t, 30); m.ahuKwh += e.kwh; coolKwh += e.coolKwh; }
      for (const u of unitDefs) { const k = unitDay(u, dd, t).kwh; if (u.kind === 'TFA') m.tfaKwh += k; else if (u.kind === 'VRV') m.vrvKwh += k; else m.hpKwh += k; }
      // Cooling-tower make-up ≈ 10.5 L per TR·h rejected (evaporation + blow-down at ~4 cycles), plus the passing valve.
      const trh = coolKwh / SITE.plantKwPerTr;
      m.makeupM3 += (trh * 10.5) / 1000 + (dd >= localMidnight(plantScenario.ctMakeupPassing.from) ? 0.35 * 86.4 : 0);
    }
    const ef = SITE.gridEfKgPerKwh;
    const rows = months.map(m => { const kwh = m.ahuKwh + m.tfaKwh + m.vrvKwh + m.hpKwh; return { ...m, kwh, tco2e: (kwh * ef) / 1000 }; });
    const totalKwh = rows.reduce((p, m) => p + m.kwh, 0), totalWater = rows.reduce((p, m) => p + m.makeupM3, 0);
    const vrv03 = refrigerantSystems.find(r => r.id === 'VRV-03')!;
    const scope1 = [
      { source: 'VRV-03 · refrigerant shortage (U0)', gas: vrv03.gas, kg: +(vrv03.chargeKg * 0.2).toFixed(1), basis: 'Estimated: ~20 % of charge lost, from compressor load and discharge superheat. Confirm at recharge.' },
      { source: 'Chiller room · R-134a alarm at B1-GD-02', gas: 'R-134a', kg: null as number | null, basis: 'Leak confirmed by detector; quantity known only after the service top-up. Log it to complete Scope 1.' },
    ].map(s => ({ ...s, tco2e: s.kg != null ? (s.kg * GWP[s.gas as keyof typeof GWP]) / 1000 : null }));
    return {
      months: rows, totalKwh, totalTco2e: (totalKwh * ef) / 1000, intensityKwhM2: totalKwh / SITE.gfaM2,
      byKind: { ahu: rows.reduce((p, m) => p + m.ahuKwh, 0), tfa: rows.reduce((p, m) => p + m.tfaKwh, 0), vrv: rows.reduce((p, m) => p + m.vrvKwh, 0), hp: rows.reduce((p, m) => p + m.hpKwh, 0) },
      water: { totalM3: totalWater, passingValveM3Day: 0.35 * 86.4, leakNote: 'WLD 02 continuous leak: flow not metered; fit a sub-meter or estimate from the floor drain.' },
      scope1, scope: 'All HVAC: AHUs (fans + chilled-water share), TFAs, VRV systems and hot-water heat pumps; central plant allocated by chilled water drawn.',
    };
  });
}

// ---------------------------------------------------------------- P11 refrigerant risk by zone
export function refrigerantRisk(t: number) {
  return memo('refrigerantRisk', t, 5 * MIN, () => refrigerantSystems.map(r => {
    const conc = Number.isFinite(r.roomM3) ? r.chargeKg / r.roomM3 : 0;
    const v = vrvs.find(x => x.id === r.id);
    const leak = (v && vrvSample(v, t).error?.code === 'U0') || r.id === 'CH-02';
    const over = conc > r.limit;
    return { ...r, roomM3: Number.isFinite(r.roomM3) ? r.roomM3 : null, concentration: conc, ratio: conc / r.limit, over, leakSuspected: leak, gwp: GWP[r.gas], tco2eCharge: (r.chargeKg * GWP[r.gas]) / 1000,
      sev: (over && !r.detector ? 'warn' : leak ? 'warn' : 'ok') as 'warn' | 'ok',
      note: over && !r.detector ? `A full leak into the ${r.room} (${r.roomM3} m³) would reach ${conc.toFixed(2)} kg/m³, above the ${r.limit} kg/m³ practical limit for ${r.gas}. Fit a refrigerant detector with alarm and ventilation, or reduce the charge per circuit.`
        : leak ? (r.id === 'CH-02' ? 'Gas detector B1-GD-02 next to this chiller is in alarm.' : 'Refrigerant shortage reported by the unit: leak in progress.') : '' };
  }));
}

// ---------------------------------------------------------------- P07 CO₂ sensor health
export function co2SensorHealth(t: number) {
  return memo('co2Health', t, 30 * MIN, () => Object.values(rooms).map(r => {
    const nights: number[] = [];
    for (let k = 3; k >= 1; k--) { const day = localMidnight(t, -k + 1); const s = roomSeries(r.id, day, day + 5 * HOUR, 30).filter(p => local(p.t).hour >= 2 && local(p.t).hour < 5); if (s.length) nights.push(Math.min(...s.map(p => p.co2))); }
    const floor = nights.length ? Math.min(...nights) : NaN;
    const offset = floor - 450;
    return { id: r.id, floor: r.floor, nightMin: floor, offset, drift: offset > 120 ? 'high' : offset < -80 ? 'low' : 'ok' };
  }));
}

// ---------------------------------------------------------------- P08 VRV after-hours
export function vrvAfterHours(t: number) {
  return memo('vrvAfter', t, 10 * MIN, () => vrvs.map(v => {
    let hours = 0, kwh = 0;
    for (let x = localMidnight(t, -6); x <= t; x += 30 * MIN) {
      const l = local(x), normal = [1, 2, 3, 4, 5, 6].includes(l.dow) && l.hour >= 7.5 && l.hour < 19.5;
      const s = vrvSample(v, x);
      if (s.on && !normal && !s.allDay) { hours += 0.5; kwh += s.kw * 0.5; }
    }
    return { id: v.id, serves: v.serves, hours, kwh, kwhYear: kwh * 52, costYear: kwh * 52 * SITE.tariffPerKwh, flag: hours > 10 };
  }).filter(x => x.hours > 0 || /Billiards|Nap|Display|Wellness|Café/.test(x.serves)));
}

// ---------------------------------------------------------------- P10 UV coverage
export function uvCoverage(t: number) {
  return memo('uvCov', t, 10 * MIN, () => ahuList().filter(a => a.uv).map(a => {
    let fanH = 0, fullH = 0;
    for (let x = t - 7 * DAY; x <= t; x += HOUR) { const s = ahuSample(a, x); if (s.on) { fanH++; if (s.uvBanks.every(Boolean)) fullH++; } }
    return { id: a.id, coveragePct: fanH ? (fullH / fanH) * 100 : 100, fanH, fullH };
  }));
}

// ---------------------------------------------------------------- P12 glare forecast from sun position
const FACADES = [{ side: 'west', normal: 270 }, { side: 'east', normal: 90 }, { side: 'south', normal: 180 }] as const;
export function glareForecast(t: number) {
  return memo('glareFc', t, 15 * MIN, () => {
    const day = localMidnight(t);
    const hours: { t: number; elevation: number; azimuth: number; cloud: number; west: number; east: number; south: number }[] = [];
    for (let m = 6 * 60; m <= 19 * 60; m += 15) {
      const x = day + m * MIN, sp = sunPosition(x), cl = cloud(x);
      // Low sun shining into the façade: incidence-based, discounted by cloud; high sun is kept out by the slab edge.
      const risk = FACADES.map(f => ({ side: f.side, risk: sp.elevation < 40 ? clamp(((facadeSun(f.side, x) - 0.2) / 0.6) * (1 - 0.8 * cl), 0, 1) : 0 }));
      hours.push({ t: x, elevation: sp.elevation, azimuth: sp.azimuth, cloud: cl, west: risk[0].risk, east: risk[1].risk, south: risk[2].risk });
    }
    const windows = FACADES.map(f => {
      // Contiguous periods above the blind threshold (a façade can have a morning and an afternoon window).
      const segs: [number, number][] = [];
      for (const h of hours) {
        if ((h as unknown as Record<string, number>)[f.side] <= 0.25) continue;
        const last = segs.at(-1);
        if (last && h.t - last[1] <= 15 * MIN) last[1] = h.t; else segs.push([h.t, h.t]);
      }
      return { side: f.side, from: segs[0]?.[0] ?? null, to: segs.at(-1) ? segs.at(-1)![1] + 15 * MIN : null, segs, label: segs.length ? segs.map(([a, b]) => `${fmtClock(a)}–${fmtClock(b + 15 * MIN)}`).join(' & ') : null };
    });
    const affected = [...glareZones].map(z => ({ zone: z, side: 'west' }));
    return { hours, windows, affected, sunNow: sunPosition(t), note: 'Sun position for the site latitude and longitude, façade orientation and cloud cover. Close blinds on the listed façades during the window; this is the schedule to send to the blind controller.' };
  });
}

// ---------------------------------------------------------------- findings for the issue list
export interface SiteFinding { id: string; problem: string; sev: 'crit' | 'warn' | 'data' | 'info'; category: 'Equipment' | 'Energy' | 'Comfort & IAQ' | 'Safety' | 'Plant'; title: string; line: string; detail: string; next: string; since: number; floor: string; equip: string; link: string }

export function siteFindings(t: number): SiteFinding[] {
  return memo('siteFindings', t, MIN, () => {
    const out: SiteFinding[] = [];
    for (const m of motorFleet(t)) {
      if (m.type === 'AHU fan' || (m.status !== 'alert' && m.status !== 'danger')) continue;
      out.push({ id: 'motor:' + m.id, problem: 'P01', sev: m.status === 'danger' ? 'crit' : 'warn', category: 'Equipment', title: `${m.type} condition`, line: `${m.id}: ${m.residualPct >= 0 ? '+' : '−'}${Math.abs(m.residualPct).toFixed(0)} % vs curve · vibration ${m.vib.toFixed(1)} mm/s (zone ${m.vibZone})`, detail: m.diagnosis, next: m.action, since: t - 10 * DAY, floor: m.floor, equip: m.id, link: '/equipment#motors' });
    }
    const ch = chillersView(t);
    for (const c of ch.now) if (c.on && c.foulingM2KperKw > ch.foulingAllowance * 1.5) {
      out.push({ id: 'chscale:' + c.id, problem: 'P03', sev: 'warn', category: 'Plant', title: 'Chiller condenser scaling', line: `${c.id}: condenser approach ${c.condApproach.toFixed(1)} K (clean ≈ ${(1.1 + 0.6 * c.load).toFixed(1)} K) · fouling ${c.foulingM2KperKw.toFixed(3)} m²K/kW vs ${ch.foulingAllowance} allowance`, detail: `Scale on the condenser tubes raises condensing temperature, costing about ${((c.condApproach - 1.1 - 0.6 * c.load) * 2.8).toFixed(0)} % extra chiller power (${c.kwPerTr.toFixed(2)} kW/TR). Cooling-tower water is at ${ch.water.conductivity.toFixed(0)} µS/cm (${ch.water.cycles.toFixed(1)} cycles, target < ${ch.water.target}): the blow-down controller has stopped, which is what drives scale.`, next: 'Brush or chemically clean CH-02 condenser tubes; repair the blow-down controller and reset cycles of concentration', since: t - 60 * DAY, floor: 'B1', equip: c.id, link: '/plant#chillers' });
    }
    if (!ch.water.blowdownOk && ch.water.conductivity > ch.water.target) out.push({ id: 'water:ct', problem: 'P03', sev: 'warn', category: 'Plant', title: 'Cooling-tower water treatment', line: `Basin conductivity ${ch.water.conductivity.toFixed(0)} µS/cm (${ch.water.cycles.toFixed(1)} cycles of concentration, target < ${ch.water.target})`, detail: 'Blow-down is not happening, so dissolved solids build up and deposit as scale in chiller condensers.', next: 'Check the conductivity controller and blow-down solenoid; dose scale inhibitor', since: t - 100 * DAY, floor: 'RF', equip: 'CT basin', link: '/plant#chillers' });
    for (const u of otherUnitsEnergy(t)) if (u.flag !== 'ok') out.push({ id: 'energy:' + u.id, problem: 'P06', sev: 'info', category: 'Energy', title: u.flag === 'high' ? 'Energy above expected' : 'Energy below expected', line: `${u.id} (${u.kind}, ${u.serves}): last 7 days ${u.devPct >= 0 ? '+' : ''}${u.devPct.toFixed(0)} % vs model`, detail: '', next: 'See the unit on Energy', since: t - 7 * DAY, floor: 'RF', equip: u.id, link: '/energy' });
    for (const s of co2SensorHealth(t)) if (s.drift !== 'ok') out.push({ id: 'co2drift:' + s.id, problem: 'P07', sev: 'data', category: 'Comfort & IAQ', title: 'CO₂ sensor drift', line: `${s.id}: reads ${s.nightMin.toFixed(0)} ppm in an empty room at night (outdoor ≈ 420): about ${s.offset > 0 ? '+' : ''}${s.offset.toFixed(0)} ppm offset`, detail: 'A drifted sensor raises false CO₂ alarms and makes DCV over-ventilate. Its daytime readings are corrected by the offset in the meeting-room view until it is recalibrated.', next: 'Recalibrate or replace the room CO₂ sensor', since: t - 30 * DAY, floor: rooms[s.id].floor, equip: s.id, link: '/comfort#co2' });
    for (const v of vrvAfterHours(t)) if (v.flag) out.push({ id: 'vrvah:' + v.id, problem: 'P08', sev: 'info', category: 'Energy', title: 'VRV running out of hours', line: `${v.id} (${v.serves}): ${v.hours.toFixed(0)} h this week outside 07:30–19:30, ${v.kwh.toFixed(0)} kWh`, detail: 'Amenity rooms are empty at night and on Sundays.', next: 'Restore the normal VRV schedule; add an occupancy sensor interlock', since: t - 7 * DAY, floor: 'RF', equip: v.id, link: '/comfort#occupancy' });
    for (const r of refrigerantRisk(t)) if (r.over && !r.detector) out.push({ id: 'refr:' + r.id, problem: 'P11', sev: 'warn', category: 'Safety', title: 'Refrigerant charge too large for room', line: `${r.id} → ${r.room}: full leak would reach ${r.concentration.toFixed(2)} kg/m³ (limit ${r.limit} for ${r.gas}), no detector`, detail: r.note, next: 'Fit a refrigerant detector with alarm and ventilation interlock', since: T0 - 365 * DAY, floor: 'RF', equip: r.id, link: '/safety#refrigerant' });
    const gf = glareForecast(t), w = gf.windows.find(x => x.side === 'west');
    if (w?.label) out.push({ id: 'glarefc', problem: 'P12', sev: 'info', category: 'Comfort & IAQ', title: 'Glare forecast today', line: `West façade: low sun ${w.label}; 9F west blinds are manual and usually left up`, detail: gf.note, next: `Close west blinds ${w.label} (send to blind controller)`, since: t, floor: '9F', equip: '9F west', link: '/comfort#glare' });
    for (const u of uvCoverage(t)) if (u.coveragePct < 90) out.push({ id: 'uvcov:' + u.id, problem: 'P10', sev: 'info', category: 'Safety', title: 'UV-C coverage below 90 %', line: `${u.id}: full UV-C output for ${u.coveragePct.toFixed(0)} % of fan run hours this week`, detail: '', next: 'Replace the failed lamp bank', since: t - 7 * DAY, floor: ahus[u.id].floor, equip: u.id, link: '/safety#uv' });
    return out;
  });
}

export const _z = { weather, scheduledOn, fmtSince, panels, siteScenario, fleetEnergy };
