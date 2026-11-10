// P06 per-unit energy prediction and P09 sustainability reporting.
// Each AHU gets a regression baseline (fan and attributed cooling energy,
// separately) trained on a clean reference period, then the model predicts
// expected energy for any day from weather, schedule and occupancy.
import { ahus, ahuList } from '../model.js';
import { SITE, THRESHOLDS } from '../config.js';
import { ahuSample } from '../sim/ahu.js';
import { MIN, DAY, HOUR, localMidnight, fmtDay, local } from '../sim/time.js';
import { memo, once } from './cache.js';
import { oat, floorOcc, scheduledOn } from '../sim/env.js';

export interface DayEnergy { day: number; fanKwh: number; coolKwh: number; kwh: number; runH: number; degH: number; occH: number }

/** Integrate a unit's energy over [day, min(day+1d, upto)) at `stepMin`. */
function integrate(id: string, day: number, upto: number, stepMin: number): DayEnergy {
  const a = ahus[id];
  let fan = 0, cool = 0, runH = 0, degH = 0, occH = 0;
  const end = Math.min(day + DAY, upto), h = stepMin / 60;
  for (let t = day; t < end; t += stepMin * MIN) {
    const s = ahuSample(a, t);
    fan += s.fanKw * h; cool += s.coolKwE * h;
    if (s.on) { runH += h; degH += Math.max(0, s.oat - 18) * h; occH += s.occ * h; }
  }
  return { day, fanKwh: fan, coolKwh: cool, kwh: fan + cool, runH, degH, occH };
}

/** Features only (no energy) — used for forecasting future days. */
function features(id: string, day: number, upto = day + DAY, stepMin = 30) {
  const a = ahus[id];
  let runH = 0, degH = 0, occH = 0;
  const h = stepMin / 60;
  for (let t = day; t < Math.min(day + DAY, upto); t += stepMin * MIN) {
    if (!scheduledOn(id, a.floor, t)) continue;
    runH += h; degH += Math.max(0, oat(t) - 18) * h; occH += floorOcc(a.floor, t) * h;
  }
  return { runH, degH, occH };
}

export function dayEnergy(id: string, day: number, t: number, stepMin = 15): DayEnergy {
  if (day + DAY <= t) return once(`de:${id}:${day}:${stepMin}`, () => integrate(id, day, day + DAY, stepMin));
  return memo(`de:${id}:${day}:${stepMin}`, t, 5 * MIN, () => integrate(id, day, t, stepMin));
}

// ---------------------------------------------------------------- regression
type Coef = number[];
function ols(X: number[][], y: number[]): Coef {
  const k = X[0].length;
  const A = Array.from({ length: k }, () => new Array(k + 1).fill(0));
  X.forEach((r, i) => { for (let a = 0; a < k; a++) { for (let b = 0; b < k; b++) A[a][b] += r[a] * r[b]; A[a][k] += r[a] * y[i]; } });
  for (let a = 0; a < k; a++) A[a][a] += 1e-6; // ridge for stability
  for (let c = 0; c < k; c++) {
    let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j]; }
  }
  return A.map((r, i) => r[k] / r[i]);
}
const xRow = (f: { runH: number; degH: number; occH: number }) => [1, f.runH, f.degH, f.occH];
const predict = (c: Coef, f: { runH: number; degH: number; occH: number }) => (f.runH <= 0 ? 0 : Math.max(0, xRow(f).reduce((p, x, i) => p + x * c[i], 0)));

export interface Baseline { fan: Coef; cool: Coef; r2: number; from: number; to: number; days: number }

/** Reference period: 28 days ending 43 days ago (before the demo's developing faults). */
export function baseline(id: string, t: number): Baseline {
  const to = localMidnight(t, -43), from = to - 28 * DAY;
  return once(`bl:${id}:${from}`, () => {
    const rows: DayEnergy[] = [];
    for (let d = from; d < to; d += DAY) { const e = dayEnergy(id, d, t, 30); if (e.runH > 0) rows.push(e); }
    const X = rows.map(xRow);
    const fan = ols(X, rows.map(r => r.fanKwh)), cool = ols(X, rows.map(r => r.coolKwh));
    const y = rows.map(r => r.kwh), yh = rows.map(r => predict(fan, r) + predict(cool, r));
    const ym = y.reduce((p, c) => p + c, 0) / y.length;
    const ssr = y.reduce((p, c, i) => p + (c - yh[i]) ** 2, 0), sst = y.reduce((p, c) => p + (c - ym) ** 2, 0) || 1;
    return { fan, cool, r2: 1 - ssr / sst, from, to, days: rows.length };
  });
}

export interface UnitEnergy {
  id: string; floor: string; name: string;
  nowKw: number; fanKw: number; coolKw: number;
  today: { actual: number; expected: number; fanA: number; fanE: number; coolA: number; coolE: number };
  week: { day: string; actual: number; expected: number }[];
  forecast: { day: string; expected: number; oatMax: number }[];
  devPct: number; fanDevPct: number; coolDevPct: number; flag: 'high' | 'low' | 'ok';
  r2: number; baselineFrom: string; baselineTo: string;
  costToday: number; co2TodayKg: number;
}

export function unitEnergy(id: string, t: number): UnitEnergy {
  return memo(`ue:${id}`, t, 2 * MIN, () => {
    const a = ahus[id], bl = baseline(id, t), s = ahuSample(a, t);
    const d0 = localMidnight(t);
    const td = dayEnergy(id, d0, t, 15), tf = features(id, d0, t, 15);
    const fanE = predict(bl.fan, tf), coolE = predict(bl.cool, tf);
    const week = [];
    let wa = 0, we = 0, wfa = 0, wfe = 0, wca = 0, wce = 0;
    for (let k = 7; k >= 1; k--) {
      const d = localMidnight(t, -k), e = dayEnergy(id, d, t, 30);
      const fe = predict(bl.fan, e), ce = predict(bl.cool, e);
      week.push({ day: fmtDay(d + 12 * HOUR), actual: e.kwh, expected: fe + ce });
      wa += e.kwh; we += fe + ce; wfa += e.fanKwh; wfe += fe; wca += e.coolKwh; wce += ce;
    }
    week.push({ day: 'Today', actual: td.kwh, expected: fanE + coolE });
    wa += td.kwh; we += fanE + coolE; wfa += td.fanKwh; wfe += fanE; wca += td.coolKwh; wce += coolE;
    const forecast = [];
    for (let k = 1; k <= 7; k++) {
      const d = localMidnight(t, k), f = features(id, d);
      let mx = -99; for (let h = 9; h <= 17; h++) mx = Math.max(mx, oat(d + h * HOUR));
      forecast.push({ day: fmtDay(d + 12 * HOUR), expected: predict(bl.fan, f) + predict(bl.cool, f), oatMax: mx });
    }
    const pct = (x: number, y: number) => (y > 1 ? (x / y - 1) * 100 : 0);
    const devPct = pct(wa, we), fanDevPct = pct(wfa, wfe), coolDevPct = pct(wca, wce);
    const T = THRESHOLDS.energyDeviationWarnPct;
    const flag: UnitEnergy['flag'] = devPct >= T || fanDevPct >= 2.5 * T ? 'high' : devPct <= -T ? 'low' : 'ok';
    return {
      id, floor: a.floor, name: a.name,
      nowKw: s.totalKw, fanKw: s.fanKw, coolKw: s.coolKwE,
      today: { actual: td.kwh, expected: fanE + coolE, fanA: td.fanKwh, fanE, coolA: td.coolKwh, coolE },
      week, forecast, devPct, fanDevPct, coolDevPct, flag,
      r2: bl.r2, baselineFrom: fmtDay(bl.from), baselineTo: fmtDay(bl.to - DAY),
      costToday: td.kwh * SITE.tariffPerKwh, co2TodayKg: td.kwh * SITE.gridEfKgPerKwh,
    };
  });
}

export function fleetEnergy(t: number) {
  return memo('fleetEnergy', t, 2 * MIN, () => {
    const units = ahuList().map(a => unitEnergy(a.id, t));
    const sum = (f: (u: UnitEnergy) => number) => units.reduce((p, u) => p + f(u), 0);
    const daily = units[0].week.map((w, i) => ({ day: w.day, actual: sum(u => u.week[i].actual), expected: sum(u => u.week[i].expected) }));
    const forecast = units[0].forecast.map((f, i) => ({ day: f.day, expected: sum(u => u.forecast[i].expected), oatMax: f.oatMax }));
    return {
      nowKw: sum(u => u.nowKw), todayActual: sum(u => u.today.actual), todayExpected: sum(u => u.today.expected),
      daily, forecast, units,
      tariff: SITE.tariffPerKwh, currency: SITE.currency, ef: SITE.gridEfKgPerKwh,
    };
  });
}

// ---------------------------------------------------------------- P09 sustainability
/** Monthly HVAC energy and emissions for the 12 months up to t (30-min integration). */
export function carbon(t: number) {
  return memo('carbon', t, 30 * MIN, () => {
    const months: { key: string; label: string; kwh: number; fanKwh: number; coolKwh: number; tco2e: number; days: number }[] = [];
    const startDay = localMidnight(t, -364);
    for (let d = startDay; d <= t; d += DAY) {
      const lt = new Date(d + 12 * HOUR + SITE.utcOffsetMin * MIN);
      const key = lt.toISOString().slice(0, 7);
      let m = months.find(x => x.key === key);
      if (!m) { m = { key, label: lt.toLocaleString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }), kwh: 0, fanKwh: 0, coolKwh: 0, tco2e: 0, days: 0 }; months.push(m); }
      m.days++;
      for (const a of ahuList()) { const e = dayEnergy(a.id, d, t, 30); m.kwh += e.kwh; m.fanKwh += e.fanKwh; m.coolKwh += e.coolKwh; }
    }
    months.forEach(m => (m.tco2e = (m.kwh * SITE.gridEfKgPerKwh) / 1000));
    const total = months.reduce((p, m) => p + m.kwh, 0);
    // Energy above baseline on units that currently deviate high = carbon at risk if not fixed.
    const fe = fleetEnergy(t);
    const atRisk = fe.units.filter(u => u.flag === 'high').map(u => {
      const excessPerDay = u.week.reduce((p, w) => p + (w.actual - w.expected), 0) / u.week.length;
      return { id: u.id, excessKwhDay: excessPerDay, tco2eYear: (excessPerDay * 310 * SITE.gridEfKgPerKwh) / 1000, costYear: excessPerDay * 310 * SITE.tariffPerKwh };
    });
    return {
      months, totalKwh: total, totalTco2e: (total * SITE.gridEfKgPerKwh) / 1000,
      intensityKwhM2: total / SITE.gfaM2, gfaM2: SITE.gfaM2, ef: SITE.gridEfKgPerKwh,
      atRisk, scope: 'HVAC: AHU fans plus chiller-plant energy attributed by coil load',
      refrigerant: { gas: 'R-134a', gwp: 1430, note: '1 kg of R-134a released = 1.43 tCO₂e (Scope 1). Log top-up quantities from the chiller service report to include them.' },
    };
  });
}

export const nowLocal = local;
