// Whole-site equipment beyond the AHUs, so every problem statement covers every
// unit: plant motors (cooling-tower fans, chilled/condenser-water pumps, TFA fans),
// chiller approaches and tube fouling, cooling-tower water treatment, plant trips
// and the refrigerant inventory by zone.
import { MIN, HOUR, DAY, T0, at, local } from './time.js';
import { clamp, rnd, smooth, strSeed } from './noise.js';
import { plantSample, tfaSample, tfas, vrvs, coolingTowers, chillers } from './plant.js';

const d = (n: number) => T0 - n * DAY;
const ramp = (t: number, from: number, days: number) => clamp((t - from) / (days * DAY), 0, 1);

export const siteScenario = {
  ctGearbox: { id: 'CT-02 fan', from: d(25), days: 25, vibAdd: 4.4, kwAdd: 0.07 },
  pumpImpeller: { id: 'CWP-02', from: d(40), days: 35, kwLoss: 0.15, vibAdd: 2.3 },
  /** Blow-down controller failed: cycles of concentration climb, scale forms in chiller condensers. */
  blowdownFailed: { from: d(130), days: 30 },
  condenserScaling: { id: 'CH-02', from: d(120), days: 110, approachAdd: 2.6 },
  plantTrips: [
    { unit: 'CT-02 fan', panel: 'MCC-P/F1', at: at(T0, 15, 10, -1), resetAt: at(T0, 15, 26, -1), code: 'F0001', text: 'Overcurrent', manualReset: true },
  ],
};

// ---------------------------------------------------------------- plant motors
export type MotorType = 'AHU fan' | 'TFA fan' | 'Cooling-tower fan' | 'CHW pump' | 'CW pump';
export interface PlantMotor { id: string; type: MotorType; floor: string; designKw: number; vfd: boolean; panel: string; unit: string }
export const plantMotors: PlantMotor[] = [
  ...coolingTowers.map(c => ({ id: c.id + ' fan', type: 'Cooling-tower fan' as const, floor: 'RF', designKw: 11, vfd: true, panel: 'MCC-P/F1', unit: c.id })),
  ...chillers.map((c, i) => ({ id: 'CHWP-0' + (i + 1), type: 'CHW pump' as const, floor: 'B1', designKw: 30, vfd: true, panel: 'MCC-P/F2', unit: c.id })),
  ...chillers.map((c, i) => ({ id: 'CWP-0' + (i + 1), type: 'CW pump' as const, floor: 'B1', designKw: 37, vfd: false, panel: 'MCC-P/F1', unit: c.id })),
  ...tfas.map(u => ({ id: u.id + ' fan', type: 'TFA fan' as const, floor: 'RF', designKw: u.designLs > 5000 ? 11 : 7.5, vfd: true, panel: 'DB-RF', unit: u.id })),
];

export interface MotorSample { id: string; on: boolean; hz: number; kw: number; kwCurve: number; vib: number; bearingC: number; runHours: number; tripped: boolean }

export function plantMotorSample(m: PlantMotor, t: number, p = plantSample(t)): MotorSample {
  const seed = strSeed(m.id), n = (k: number) => smooth(t / MIN, seed + k * 7);
  const trip = siteScenario.plantTrips.find(x => x.unit === m.id && t >= x.at && t < x.resetAt);
  let on = false, hz = 0;
  if (m.type === 'Cooling-tower fan') { const c = p.towers.find(x => x.id === m.unit)!; on = c.on; hz = c.fanHz; }
  else if (m.type === 'CHW pump') { const i = Number(m.id.slice(-1)) - 1; on = i < p.chRun; hz = on ? clamp(32 + 18 * (p.loadTr / (p.chRun * 400 || 1)), 30, 50) : 0; }
  else if (m.type === 'CW pump') { const i = Number(m.id.slice(-1)) - 1; on = i < p.chRun; hz = on ? 50 : 0; }
  else { const s = tfaSample(m.unit, t); on = s.on; hz = s.on ? 44 : 0; }
  if (trip) on = false;
  if (!on) hz = 0;
  const g = siteScenario.ctGearbox, pi = siteScenario.pumpImpeller;
  const gk = m.id === g.id ? ramp(t, g.from, g.days) ** 1.4 : 0;
  const pk = m.id === pi.id ? ramp(t, pi.from, pi.days) : 0;
  const kwCurve = on ? m.designKw * (m.vfd ? (hz / 50) ** 3 : 0.92) : 0;
  const kw = on ? kwCurve * (1 + g.kwAdd * gk - pi.kwLoss * pk) * (1 + 0.01 * n(1)) : 0;
  const vib = on ? 1.3 + 0.25 * n(2) + g.vibAdd * gk + pi.vibAdd * pk : 0.1;
  const bearingC = on ? 38 + 8 * (hz / 50) + 22 * gk + 0.4 * n(3) : 30;
  return { id: m.id, on, hz, kw, kwCurve, vib, bearingC, runHours: 14000 + rnd(seed, 4) * 16000 + (t - T0) / HOUR * 0.6, tripped: !!trip };
}

export function plantTripEvents(t: number, days = 30) {
  return siteScenario.plantTrips.filter(x => x.at <= t && x.at >= t - days * DAY).map(x => ({ ...x, stillTripped: t < x.resetAt }));
}

// ---------------------------------------------------------------- chillers: approaches and fouling (P03)
const TUBE_AREA_M2 = 120; // condenser water-side area used to express fouling per m²
export function chillerSample(t: number, p = plantSample(t)) {
  const cws = Number.isFinite(p.cws) ? p.cws : p.w.wb + 3.5;
  return chillers.map((c, i) => {
    const on = i < p.chRun;
    const tr = on ? p.loadTr / p.chRun : 0, k = tr / c.designTr;
    const sc = siteScenario.condenserScaling;
    const scale = c.id === sc.id ? sc.approachAdd * ramp(t, sc.from, sc.days) : 0;
    const range = 5.2 * k * 1.1;
    const cwr = cws + range;
    const condApproach = on ? 1.1 + 0.6 * k + scale + 0.08 * smooth(t / MIN, i * 11) : NaN;
    const evapApproach = on ? 0.9 + 0.5 * k + 0.06 * smooth(t / MIN, i * 11 + 3) : NaN;
    const tc = cwr + condApproach, te = p.chws - evapApproach, lift = tc - te;
    const kwPerTr = on ? 0.52 * (1 + 0.028 * (lift - 25)) * (1 + 0.12 * Math.max(0, 0.55 - k)) : 0;
    // Condenser fouling factor from UA vs a clean tube bundle at the same duty.
    const q = tr * 3.517 * 1.22;
    const lm = (ap: number) => (range > 0.1 ? range / Math.log((range + ap) / ap) : ap);
    const cleanAp = 1.1 + 0.6 * k;
    const rf = on && q > 0 ? Math.max(0, (TUBE_AREA_M2 * (lm(condApproach) - lm(cleanAp))) / q) : NaN; // A·(1/UA − 1/UAclean)
    return { id: c.id, on, tr, load: k, cws, cwr, chws: p.chws, condApproach, evapApproach, lift, kwPerTr, kw: tr * kwPerTr, foulingM2KperKw: rf };
  });
}

/** Cooling-tower basin water quality (conductivity rises when blow-down stops). */
export function towerWater(t: number) {
  const b = siteScenario.blowdownFailed, k = ramp(t, b.from, b.days);
  const conductivity = 1450 + 1500 * k + 40 * smooth(t / MIN / 30, 51);
  const makeupUs = 380;
  return { conductivity, cycles: conductivity / makeupUs, target: 2000, blowdownOk: k === 0 };
}

// ---------------------------------------------------------------- refrigerant inventory by zone (P11)
export interface RefrigerantSystem { id: string; gas: 'R-410A' | 'R-134a' | 'R-32'; chargeKg: number; room: string; roomM3: number; limit: number; detector: boolean }
const PRACTICAL_LIMIT = { 'R-410A': 0.44, 'R-134a': 0.25, 'R-32': 0.061 } as const; // kg/m³ (EN 378 / ISO 5149)
export const refrigerantSystems: RefrigerantSystem[] = [
  ...chillers.map(c => ({ id: c.id, gas: 'R-134a' as const, chargeKg: 380, room: 'Chiller room · B1', roomM3: 2400, limit: PRACTICAL_LIMIT['R-134a'], detector: true })),
  ...vrvs.map(v => {
    const small: Record<string, [string, number]> = {
      'VRV-03': ['Server room · B1', 210], 'VRV-04': ['Battery room', 60], 'VRV-05': ['IDF room', 36], 'VRV-06': ['IDF room', 36], 'VRV-07': ['IDF room', 36],
      'VRV-08': ['IOC room', 140], 'VRV-09': ['Clinic consult room', 32], 'VRV-10': ['Wellness room', 30], 'VRV-13': ['Nap room', 24], 'VRV-14': ['MDF room', 48], 'VRV-15': ['BMS room', 18],
    };
    const [room, m3] = small[v.id] ?? [v.serves, 320];
    return { id: v.id, gas: 'R-410A' as const, chargeKg: +(v.hp * 0.62 + 2.5).toFixed(1), room, roomM3: m3, limit: PRACTICAL_LIMIT['R-410A'], detector: false };
  }),
  { id: 'HP-01', gas: 'R-410A', chargeKg: 9, room: 'Outdoor · roof', roomM3: Infinity, limit: PRACTICAL_LIMIT['R-410A'], detector: false },
  { id: 'HP-02', gas: 'R-410A', chargeKg: 9, room: 'Outdoor · roof', roomM3: Infinity, limit: PRACTICAL_LIMIT['R-410A'], detector: false },
];
export const GWP = { 'R-410A': 2088, 'R-134a': 1430, 'R-32': 675 } as const;

export const _s = { local, HOUR, rnd };
