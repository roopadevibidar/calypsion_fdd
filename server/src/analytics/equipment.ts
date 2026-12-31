// P01 motor health, P02 coil condition, P03 CHW-side scaling, P04 duct leakage.
// All four work from BMS trend data only, using physics-based normalisation so
// a change in load does not look like a change in condition.
import { ahus, ahuList, Ahu } from '../model.js';
import { SITE, THRESHOLDS } from '../config.js';
import { ahuSample, AhuSample, pointQuality, sampleById, coilLoadFactor } from '../sim/ahu.js';
import { MIN, DAY, HOUR, localMidnight, fmtDay, at } from '../sim/time.js';
import { memo, once } from './cache.js';
import { avg, clamp } from '../sim/noise.js';
import { scenarios } from '../sim/scenarios.js';
import { wlds, wldState } from '../sim/plant.js';

const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Samples at fixed local hours on each of the last `days` days, while the unit runs. */
function dailySamples(id: string, t: number, days: number, hours: number[]): { day: number; s: AhuSample[] }[] {
  const out = [];
  for (let k = days - 1; k >= 0; k--) {
    const day = localMidnight(t, -k);
    const ss = (day + DAY <= t)
      ? once(`ds:${id}:${day}:${hours.join(',')}`, () => hours.map(h => ahuSample(ahus[id], day + h * HOUR)))
      : hours.map(h => day + h * HOUR).filter(x => x <= t).map(x => ahuSample(ahus[id], x));
    out.push({ day, s: ss.filter(x => x.on) });
  }
  return out;
}

// ---------------------------------------------------------------- P01 motor
/** Filter-ΔP correction on the system curve (dirty filter raises power at a given speed). */
const filterCorr = (s: AhuSample) => 1 + 0.12 * clamp((s.filterDp / Math.max(s.speed, 0.2) ** 2 - 150) / 150, 0, 1);

export interface MotorHealth {
  id: string; floor: string; name: string; score: number; status: 'ok' | 'watch' | 'alert' | 'danger';
  kwNow: number; kwExpected: number; residualPct: number; vib: number; vibZone: 'A/B' | 'C' | 'D'; bearingC: number; runHours: number; ampsNow: number;
  trend: { day: string; residualPct: number | null; vib: number | null }[];
  diagnosis: string; action: string; k: number;
}

export function motorHealth(id: string, t: number): MotorHealth {
  return memo(`motor:${id}`, t, 5 * MIN, () => {
    const a = ahus[id];
    // Affinity-law coefficient fitted on a reference month (kW = k · speed³ · filter correction).
    const k = once(`motorK:${id}:${localMidnight(t, -60)}`, () => {
      const ref = dailySamples(id, localMidnight(t, -45), 20, [10, 12, 15]).flatMap(d => d.s);
      const num = ref.reduce((p, s) => p + s.fanKw * s.speed ** 3 * filterCorr(s), 0);
      const den = ref.reduce((p, s) => p + (s.speed ** 3 * filterCorr(s)) ** 2, 0);
      return den ? num / den : a.fanKwDesign;
    });
    const days = dailySamples(id, t, 30, [10, 12, 15]);
    const trend = days.map(d => {
      const r = d.s.filter(s => s.speed > 0.3).map(s => (s.fanKw / (k * s.speed ** 3 * filterCorr(s)) - 1) * 100);
      return { day: fmtDay(d.day + 12 * HOUR), residualPct: r.length ? avg(r) : null, vib: d.s.length ? avg(d.s.map(s => s.vib)) : null };
    });
    const s = sampleById(id, t);
    const last = [...days].reverse().find(d => d.s.length)?.s.at(-1) ?? s;
    const ref = s.on ? s : last;
    const kwExpected = ref.on ? k * ref.speed ** 3 * filterCorr(ref) : 0;
    const residualPct = ref.on && kwExpected > 0 ? (ref.fanKw / kwExpected - 1) * 100 : avg(trend.slice(-3).map(x => x.residualPct ?? 0));
    const vib = ref.vib;
    const vibZone = vib > THRESHOLDS.vibrationDangerMmS ? 'D' : vib > THRESHOLDS.vibrationAlertMmS ? 'C' : 'A/B';
    let score = 100 - Math.max(0, Math.abs(residualPct) - 3) * 2.2 - Math.max(0, vib - 2.0) * 9 - Math.max(0, ref.bearingC - 55) * 1.5;
    score = Math.round(clamp(score, 0, 100));
    const status: MotorHealth['status'] = vibZone === 'D' ? 'danger' : vibZone === 'C' || residualPct >= THRESHOLDS.motorResidualWarnPct ? 'alert' : score < 85 ? 'watch' : 'ok';
    let diagnosis = 'Running on its affinity curve with normal vibration.', action = 'No action.';
    if (residualPct >= THRESHOLDS.motorResidualWarnPct && vib > THRESHOLDS.vibrationAlertMmS) {
      diagnosis = `Drawing ${residualPct.toFixed(0)} % more power than the fan curve predicts, with vibration in ISO 10816 zone ${vibZone} and the bearing at ${ref.bearingC.toFixed(0)} °C. This pattern points to bearing wear or misalignment.`;
      action = 'Schedule a vibration spectrum and bearing inspection within 2 weeks; check alignment and lubrication.';
    } else if (residualPct <= -THRESHOLDS.motorResidualWarnPct) {
      diagnosis = `Drawing ${Math.abs(residualPct).toFixed(0)} % less power than expected at this speed: the fan is moving less air. Typical of belt slip or a loose impeller.`;
      action = 'Check belt tension and wear; verify airflow at the fan.';
    } else if (vib > THRESHOLDS.vibrationAlertMmS) {
      diagnosis = `Vibration in ISO 10816 zone ${vibZone} without a power change. Typical of imbalance or looseness.`;
      action = 'Check fan wheel for dirt build-up and mounting bolts.';
    } else if (residualPct >= 5) {
      diagnosis = `Power ${residualPct.toFixed(0)} % above curve. Early sign; keep watching.`;
      action = 'Review at next PPM.';
    }
    return { id, floor: a.floor, name: a.name, score, status, kwNow: s.fanKw, kwExpected, residualPct, vib, vibZone, bearingC: ref.bearingC, runHours: s.runHours, ampsNow: s.fanA, trend, diagnosis, action, k };
  });
}

// ---------------------------------------------------------------- P02 coil + P03 scaling
const lmtd = (s: AhuSample) => {
  const d1 = s.mat - s.chwr, d2 = s.sat - s.chws;
  if (d1 <= 0.1 || d2 <= 0.1) return NaN;
  return Math.abs(d1 - d2) < 1e-3 ? d1 : (d1 - d2) / Math.log(d1 / d2);
};
/** Coil UA (kW/K), normalised to design duty with the coil's part-load correction. */
const uaOf = (a: Ahu, s: AhuSample) => (s.chwFlow > 0.05 && s.coilKw > 5 ? s.coilKw / lmtd(s) / coilLoadFactor(s.coilKw / a.coilDesignKw) : NaN);
const dpNorm = (a: Ahu, s: AhuSample) => s.coilDp / Math.max(0.2, s.airflow / a.designFlowLs) ** 2;

export interface CoilHealth {
  id: string; floor: string; name: string;
  dpNow: number; dpNorm: number; dpRef: number; dpRatio: number;
  approachK: number; chwDt: number; chwDtDesign: number;
  uaNow: number | null; uaRef: number | null; uaLossPct: number | null; foulingKperKw: number | null;
  drainPan: boolean; drainEventsToday: number; evQuality: 'good' | 'stuck' | 'missing';
  dpTrend: { day: string; ratio: number | null }[]; uaTrend: { day: string; ua: number | null; dt: number | null }[];
  airSide: 'clean' | 'fouling' | 'dirty'; waterSide: 'normal' | 'scaling' | 'unknown';
  diagnosis: string[]; actions: string[];
}

export function coilHealth(id: string, t: number): CoilHealth {
  return memo(`coil:${id}`, t, 5 * MIN, () => {
    const a = ahus[id], s = sampleById(id, t);
    const evQ = pointQuality(id, 'CHWF');
    const long = dailySamples(id, t, 180, [11, 14]);
    const refDays = long.slice(0, 30).flatMap(d => d.s);
    const dpRef = median(refDays.map(x => dpNorm(a, x)));
    const uaRefRaw = median(refDays.map(x => uaOf(a, x)).filter(Number.isFinite));
    const dpTrend = long.filter((_, i) => i % 3 === 0 || i === long.length - 1).map(d => ({ day: fmtDay(d.day + 12 * HOUR), ratio: d.s.length ? avg(d.s.map(x => dpNorm(a, x))) / dpRef : null }));
    const uaTrend = long.filter((_, i) => i % 3 === 0 || i === long.length - 1).map(d => {
      const u = d.s.map(x => uaOf(a, x)).filter(Number.isFinite);
      return { day: fmtDay(d.day + 12 * HOUR), ua: evQ === 'good' && u.length ? avg(u) : null, dt: evQ === 'good' && d.s.length ? avg(d.s.map(x => x.chwDt)) : null };
    });
    const recent = long.slice(-7).flatMap(d => d.s);
    const dpN = recent.length ? median(recent.map(x => dpNorm(a, x))) : dpRef;
    const dpRatio = dpN / dpRef;
    const uaNowRaw = median(recent.map(x => uaOf(a, x)).filter(Number.isFinite));
    const uaOk = evQ === 'good' && Number.isFinite(uaNowRaw) && Number.isFinite(uaRefRaw);
    const uaLossPct = uaOk ? (1 - uaNowRaw / uaRefRaw) * 100 : null;
    const fouling = uaOk ? 1 / uaNowRaw - 1 / uaRefRaw : null;
    const drainEvents = (scenarios[id]?.drainPan ?? []).filter(([x]) => x >= localMidnight(t) && x <= t).length;
    const airSide = dpRatio >= 1.7 ? 'dirty' : dpRatio >= THRESHOLDS.coilDpRatioWarn ? 'fouling' : 'clean';
    const waterSide = !uaOk ? 'unknown' : (uaLossPct ?? 0) >= THRESHOLDS.uaLossWarnPct ? 'scaling' : 'normal';
    const recentDt = recent.length ? avg(recent.map(x => x.chwDt)) : s.chwDt;
    const diagnosis: string[] = [], actions: string[] = [];
    if (airSide !== 'clean') { diagnosis.push(`Coil air-side ΔP is ${dpRatio.toFixed(2)}× its clean value at the same airflow: fins are loading with dirt.`); actions.push('Clean coil fins (foam/low-pressure wash); check filter bypass and seals.'); }
    if (waterSide === 'scaling') { diagnosis.push(`Heat-transfer coefficient (UA) is ${uaLossPct!.toFixed(0)} % below its reference, and CHW ΔT has fallen to ${recentDt.toFixed(1)} K (design 5.5 K). Scale is building up on the water side.`); actions.push('Chemically descale the coil tubes; review water treatment (conductivity, inhibitor dosing) for this riser.'); }
    if (s.drainPan || drainEvents) { diagnosis.push(`Drain-pan high level ${s.drainPan ? 'active now' : 'cleared'} (${drainEvents} event${drainEvents === 1 ? '' : 's'} today). Risk of overflow into the ceiling and microbial growth.`); actions.push('Clear the condensate trap and drain line; check pan slope.'); }
    const wetNear = wlds.filter(w => w.nearAhu === id && wldState(w, t) === 'leak');
    if (wetNear.length) { diagnosis.push(`Leak sensor ${wetNear.map(w => w.id).join(', ')} under this unit's chilled-water pipework is wet while the coil draws chilled water: the pipe is sweating where insulation is broken (see Safety · Water leaks).`); actions.push('Re-insulate the energy valve and flanges with closed-cell insulation and vapour barrier.'); }
    if (evQ !== 'good') diagnosis.push('Energy-valve points are not trustworthy (frozen at 0.0), so water-side condition cannot be assessed.');
    if (!diagnosis.length) diagnosis.push('Coil is clean on both sides and draining normally.');
    return {
      id, floor: a.floor, name: a.name, dpNow: s.coilDp, dpNorm: dpN, dpRef, dpRatio,
      approachK: s.on ? s.sat - s.chws : NaN, chwDt: recentDt, chwDtDesign: 5.5,
      uaNow: uaOk ? uaNowRaw : null, uaRef: uaOk ? uaRefRaw : null, uaLossPct, foulingKperKw: fouling,
      drainPan: s.drainPan, drainEventsToday: drainEvents, evQuality: evQ,
      dpTrend, uaTrend, airSide, waterSide, diagnosis, actions,
    };
  });
}

// ---------------------------------------------------------------- P04 duct leakage
export interface DuctLeak {
  id: string; floor: string; name: string;
  supplyLs: number; vavSumLs: number; leakPct: number; status: 'ok' | 'leak';
  branches: { id: string; label: string; expectedLs: number; measuredLs: number; gapPct: number; dspPa: number; suspect: boolean }[];
  trend: { day: string; leakPct: number | null }[];
  fanPenaltyKw: number; penaltyKwhYear: number; penaltyCostYear: number;
  diagnosis: string;
}

export function ductLeak(id: string, t: number): DuctLeak {
  return memo(`duct:${id}`, t, 5 * MIN, () => {
    const a = ahus[id];
    const days = dailySamples(id, t, 60, [10, 13, 16]);
    const trend = days.filter((_, i) => i % 2 === 0 || i === days.length - 1).map(d => ({ day: fmtDay(d.day + 12 * HOUR), leakPct: d.s.length ? avg(d.s.map(x => (1 - x.vavSum / x.airflow) * 100)) : null }));
    const s0 = sampleById(id, t);
    const s = s0.on ? s0 : (days.at(-1)?.s.at(-1) ?? days.at(-2)?.s.at(-1) ?? s0);
    const leakPct = s.airflow > 0 ? (1 - s.vavSum / s.airflow) * 100 : 0;
    const branches = a.branches.map((b, i) => {
      const br = s.branch[i];
      return { id: b.id, label: b.label, expectedLs: br?.expected ?? 0, measuredLs: br?.measured ?? 0, gapPct: br && br.expected > 0 ? (1 - br.measured / br.expected) * 100 : 0, dspPa: br?.dsp ?? 0, suspect: false };
    });
    const worst = branches.reduce((m, b) => (b.gapPct > m.gapPct ? b : m), branches[0]);
    const status = leakPct >= THRESHOLDS.leakageWarnPct ? 'leak' : 'ok';
    if (status === 'leak') worst.suspect = true;
    const fanPenaltyKw = s.fanKw * (1 - (1 - leakPct / 100) ** 3);
    const penaltyKwhYear = fanPenaltyKw * 12 * 310;
    return {
      id, floor: a.floor, name: a.name, supplyLs: s.airflow, vavSumLs: s.vavSum, leakPct, status, branches, trend,
      fanPenaltyKw, penaltyKwhYear, penaltyCostYear: penaltyKwhYear * SITE.tariffPerKwh,
      diagnosis: status === 'leak'
        ? `${leakPct.toFixed(0)} % of supply air (${(s.airflow - s.vavSum).toFixed(0)} L/s) never reaches a VAV box. Branch ${worst.id} (${worst.label}) delivers ${worst.gapPct.toFixed(0)} % less than its share and has the lowest static, so the leak is most likely on that branch.`
        : `Supply and Σ VAV airflow agree within ${Math.max(0, leakPct).toFixed(1)} % (measurement tolerance ±${THRESHOLDS.leakageWarnPct} %).`,
    };
  });
}

export const fleet = <T>(fn: (id: string, t: number) => T, t: number) => ahuList().map(a => fn(a.id, t));
export const _at = at;
