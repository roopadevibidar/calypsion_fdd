// Roof and central plant seen on the site walk: cooling towers, chillers,
// air-source heat pumps with hot-water tanks, VRV outdoor units, treated-fresh-air
// (TFA) units, stair-pressurisation fan, and the BMS water-leak detection sensors.
// Scenario parameters here bend the healthy behaviour into the faults the app finds.
import { ahuList, ahus } from '../model.js';
import { ahuSample } from './ahu.js';
import { weather, floorOcc } from './env.js';
import { MIN, HOUR, DAY, T0, at, local, localMidnight } from './time.js';
import { clamp, rnd, smooth, strSeed } from './noise.js';

// ---------------------------------------------------------------- model
export interface CoolingTower { id: string; designTr: number; approachDesign: number }
export const coolingTowers: CoolingTower[] = ['CT-01', 'CT-02', 'CT-03', 'CT-04'].map(id => ({ id, designTr: 350, approachDesign: 3.5 }));
export const chillers = ['CH-01', 'CH-02', 'CH-03'].map(id => ({ id, designTr: 400 }));
export const heatPumps = [{ id: 'HP-01', tank: 'HWT-01', kwTh: 45 }, { id: 'HP-02', tank: 'HWT-02', kwTh: 45 }];
export const tanks = [{ id: 'HWT-01', litres: 5000, serves: 'Tower 1 pantries & showers · levels 1–7' }, { id: 'HWT-02', litres: 5000, serves: 'Tower 1 pantries & showers · levels 8–14' }];
export interface Vrv { id: string; serves: string; hp: number }
export const vrvs: Vrv[] = [
  ['VRV-01', 'Lobby & reception', 20], ['VRV-02', 'Café · ground', 24], ['VRV-03', 'Server room · B1', 16], ['VRV-04', 'UPS & battery rooms', 14],
  ['VRV-05', 'IDF rooms 2–5', 12], ['VRV-06', 'IDF rooms 6–9', 12], ['VRV-07', 'IDF rooms 10–14', 12], ['VRV-08', 'IOC room', 18],
  ['VRV-09', 'Health clinic', 10], ['VRV-10', 'Wellness rooms', 10], ['VRV-11', 'Billiards & games', 14], ['VRV-12', 'Display area · 4F', 16],
  ['VRV-13', 'Nap rooms', 8], ['VRV-14', 'MDF room', 12], ['VRV-15', 'Security & BMS room', 10], ['VRV-16', 'Retail units', 22],
].map(([id, serves, hp]) => ({ id: id as string, serves: serves as string, hp: hp as number }));
export const tfas = [
  { id: 'TFA-01', serves: 'AHUs on levels 2–5', designLs: 4200 }, { id: 'TFA-02', serves: 'AHUs on levels 6–9', designLs: 4200 },
  { id: 'TFA-03', serves: 'AHUs on levels 10–14', designLs: 5200 }, { id: 'TFA-04', serves: 'Lobby & retail', designLs: 2600 },
];
export const lifeSafetyFans = [{ id: 'SPF-21', kind: 'Stair pressurisation fan', serves: 'Stair 2', testEveryDays: 7 }, { id: 'SPF-22', kind: 'Stair pressurisation fan', serves: 'Stair 1', testEveryDays: 7 }];

/** Water-leak detection sensors, named as in the BMS leak page. BMS floor "GF" is the demo's 1F. */
export interface Wld { id: string; floor: string; bmsFloor: string; location: string; nearAhu?: string; kind: 'water point' | 'pantry' | 'plant' | 'room' }
const W = (n: number, bms: string, location: string, kind: Wld['kind'], nearAhu?: string): Wld => ({ id: 'WLD ' + String(n).padStart(2, '0'), bmsFloor: bms, floor: bms === 'GF' ? '1F' : (parseInt(bms) + 1) + 'F', location, kind, nearAhu });
export const wlds: Wld[] = [
  W(1, 'GF', 'Pantry', 'pantry'), W(2, 'GF', 'Water point 2', 'water point'), W(3, 'GF', 'Water point 1', 'water point'),
  W(4, '1F', 'IDF room', 'room'), W(5, '1F', 'Water point · billiards', 'water point'), W(6, '1F', 'Pantry', 'pantry'), W(7, '1F', 'Health clinic', 'room'), W(8, '1F', 'Water point · IOC room', 'water point'), W(9, '1F', 'IDF room', 'room'),
  W(10, '2F', 'IDF room', 'room'), W(11, '2F', 'Female nap room', 'room'), W(12, '2F', 'Wellness room', 'room'), W(13, '2F', 'Water point', 'water point'), W(14, '2F', 'Water point near AHU-2', 'plant', '3F-AHU02'), W(15, '2F', 'Pantry', 'pantry'), W(36, '2F', 'Dish wash', 'pantry'), W(16, '2F', 'IDF room', 'room'), W(17, '2F', 'Pantry', 'pantry'),
  W(18, '3F', 'Water point near AHU-2', 'plant', '4F-AHU02'), W(19, '3F', 'Water point', 'water point'), W(20, '3F', 'Wellness room', 'room'), W(21, '3F', 'Female nap room', 'room'), W(22, '3F', 'NOVEC room', 'room'), W(23, '3F', 'Battery room', 'room'),
  W(24, '4F', 'UPS room', 'room'), W(25, '4F', 'PAC room', 'room'), W(26, '4F', 'MDF room', 'room'), W(27, '4F', 'ISP room', 'room'), W(28, '4F', 'MDF room', 'room'), W(29, '4F', 'G-shop room', 'room'), W(30, '4F', 'Water point', 'water point'), W(31, '4F', 'Water point near AHU-2', 'plant', '5F-AHU02'),
  W(32, '5F', 'IDF room', 'room'), W(33, '5F', 'Wellness room', 'room'), W(34, '5F', 'Water point', 'water point'), W(35, '5F', 'Pantry', 'pantry'),
];

// ---------------------------------------------------------------- scenarios
const d = (n: number) => T0 - n * DAY;
export const plantScenario = {
  ctFouled: { id: 'CT-03', from: d(60), days: 50, extraApproach: 3.4 }, // fill fouling / blocked nozzles
  ctMakeupPassing: { id: 'CT-04', from: d(9), lps: 0.35 }, // make-up float valve passing → overflow to drain
  hwtNoDisinfection: { id: 'HWT-02', lastCycle: at(T0, 2, 0, -9) }, // weekly 60 °C cycle missed since then
  vrvFaults: [
    { id: 'VRV-07', code: 'E3', text: 'High-pressure switch activated', from: at(T0, 12, 40), trip: true },
    { id: 'VRV-03', code: 'U0', text: 'Refrigerant shortage warning', from: d(4), trip: false },
    { id: 'VRV-12', code: 'U4', text: 'Indoor–outdoor communication error', from: at(T0, 9, 5), trip: false },
  ],
  tfaValveStuck: { id: 'TFA-02', from: d(6), pos: 32 }, // CHW valve stuck part-open → humid supply air
  vrvAlwaysOn: { ids: ['VRV-11', 'VRV-13'], from: d(20) }, // amenity rooms left on a 24/7 schedule after an event
  spfLastTest: { 'SPF-21': d(9), 'SPF-22': d(2) } as Record<string, number>,
  /** Condensation: insulation cut back at the energy valve on 5F AHU 02 (as in the site photo). */
  condensation: { wld: 'WLD 31', ahu: '5F-AHU02', from: d(12) },
  pipeLeak: { wld: 'WLD 02', from: at(T0, 6, 10) },
  pantryOverflow: { wld: 'WLD 15', from: d(5) },
  cableBreak: { wld: 'WLD 27', from: d(2) },
};

// ---------------------------------------------------------------- chiller plant & cooling towers
const coilLoadTr = (t: number) => ahuList().reduce((p, a) => p + ahuSample(a, t).coilKw, 0) / 3.517;

export function plantSample(t: number) {
  const w = weather(t);
  const loadTr = coilLoadTr(t) * 1.08 + 40; // AHU coils + TFA + pipe gains
  const chRun = loadTr < 20 ? 0 : Math.min(3, Math.ceil(loadTr / (chillers[0].designTr * 0.9)));
  const ctRun = chRun === 0 ? 0 : Math.min(4, chRun + 1);
  const rejectTr = loadTr * 1.22;
  const perCtTr = ctRun ? rejectTr / ctRun : 0;
  const towers = coolingTowers.map((c, i) => {
    const on = i < ctRun;
    const f = plantScenario.ctFouled;
    const foul = c.id === f.id ? f.extraApproach * clamp((t - f.from) / (f.days * DAY), 0, 1) : 0;
    const k = perCtTr / c.designTr;
    const approach = on ? c.approachDesign * (0.55 + 0.45 * k) + foul + 0.15 * smooth(t / MIN, strSeed(c.id)) : NaN;
    const cws = on ? w.wb + approach : NaN;
    const range = on ? 5.2 * k : NaN;
    const fanHz = on ? clamp(25 + 25 * k + (foul > 1 ? 8 : 0), 20, 50) : 0;
    const mk = plantScenario.ctMakeupPassing;
    const passing = c.id === mk.id && t >= mk.from;
    const makeupLps = (on ? 0.012 * perCtTr / 10 : 0) + (passing ? mk.lps : 0);
    const basinPct = passing ? 98 : on ? 72 + 3 * smooth(t / MIN, strSeed(c.id) + 2) : 75;
    return { id: c.id, on, approach, cws, cwr: cws + range, range, fanHz, fanKw: on ? 11 * (fanHz / 50) ** 3 : 0, makeupLps, basinPct, overflow: passing };
  });
  const run = towers.filter(x => x.on);
  const cws = run.length ? run.reduce((p, x) => p + x.cws, 0) / run.length : NaN;
  const kwPerTr = chRun ? 0.52 + 0.022 * Math.max(0, cws - 26) + 0.08 * Math.max(0, 0.6 - loadTr / (chRun * 400)) : 0;
  return { t, w, loadTr, chRun, ctRun, towers, cws, kwPerTr, chillerKw: loadTr * kwPerTr, chws: 6.8 };
}

// ---------------------------------------------------------------- domestic hot water
/** Hot-water draw (fraction of HP capacity) — breakfast, lunch, gym/shower peaks. */
const draw = (t: number) => {
  const h = local(t).hour, dow = local(t).dow;
  if (dow === 0) return 0.03;
  const g = (c: number, wdt: number, a: number) => a * Math.exp(-(((h - c) / wdt) ** 2));
  return 0.04 + g(9, 0.8, 0.45) + g(13, 1.1, 0.6) + g(18, 1, 0.5);
};
export function hotWater(t: number) {
  const w = weather(t);
  return heatPumps.map((hp, i) => {
    const tank = tanks[i];
    const sc = plantScenario.hwtNoDisinfection;
    const noCycle = tank.id === sc.id;
    // Weekly thermal disinfection on Sunday 02:00–04:00 brings the whole tank to 60 °C.
    const l = local(t);
    const disinfecting = !noCycle && l.dow === 0 && l.hour >= 2 && l.hour < 4;
    const dr = draw(t);
    const top = disinfecting ? 61 : 55.5 - 6 * dr + 0.4 * smooth(t / MIN, i * 9);
    const bottom = disinfecting ? 59 : noCycle ? 40 + 6 * (1 - dr) + 0.6 * smooth(t / MIN, i * 9 + 3) : 50 - 7 * dr + 0.5 * smooth(t / MIN, i * 9 + 3);
    const lwt = 58 + 1.5 * smooth(t / MIN, i * 9 + 5);
    const running = dr > 0.15 || top < 53 || disinfecting;
    const cop = running ? clamp(3.9 + 0.06 * (w.db - 25) - 0.035 * (lwt - 55), 2.2, 5) : 0;
    const kwTh = running ? hp.kwTh * (disinfecting ? 1 : clamp(0.35 + dr, 0.35, 1)) : 0;
    let lastCycle = noCycle ? sc.lastCycle : localMidnight(t) - l.dow * DAY + 2 * HOUR;
    if (lastCycle > t) lastCycle -= 7 * DAY;
    return { hp: hp.id, tank: tank.id, serves: tank.serves, litres: tank.litres, running, lwt, cop, kwTh, kwE: cop ? kwTh / cop : 0, top, bottom, lastCycle, disinfecting, draw: dr };
  });
}

// ---------------------------------------------------------------- VRV outdoor units
export function vrvSample(v: Vrv, t: number) {
  const w = weather(t), seed = strSeed(v.id);
  const f = plantScenario.vrvFaults.find(x => x.id === v.id && t >= x.from);
  const allDay = /Server|UPS|IDF|MDF|IOC|Security/.test(v.serves);
  const l = local(t);
  const ao = plantScenario.vrvAlwaysOn, forced = ao.ids.includes(v.id) && t >= ao.from;
  const sched = allDay || forced || ([1, 2, 3, 4, 5, 6].includes(l.dow) && l.hour >= 7.5 && l.hour < 19.5);
  const on = sched && !(f?.trip);
  const load = clamp((allDay ? 0.55 : 0.35 + 0.5 * floorOcc('5F', t)) + 0.03 * (w.db - 25) + 0.05 * smooth(t / MIN, seed), 0.15, 1);
  const refrigerantLow = f?.code === 'U0';
  const comp = on ? clamp(load * 100 * (refrigerantLow ? 1.45 : 1), 10, 100) : 0;
  const kw = on ? v.hp * 0.746 * 0.9 * (comp / 100) ** 1.15 / (refrigerantLow ? 0.82 : 1) : 0;
  const dischargeSh = on ? 18 + (refrigerantLow ? 17 : 0) + 2 * smooth(t / MIN, seed + 3) : NaN;
  const roomT = on ? 23.2 + (refrigerantLow ? 2.1 : 0) + 0.3 * smooth(t / MIN, seed + 5) : f?.trip && sched ? 23.5 + Math.min(5, (t - f.from) / HOUR * 1.1) : NaN;
  return { id: v.id, serves: v.serves, hp: v.hp, on, sched, allDay, comp, kw, dischargeSh, roomT, error: f ? { code: f.code, text: f.text, since: f.from, trip: f.trip } : null, outdoorT: w.db };
}

// ---------------------------------------------------------------- TFA units
export function tfaSample(id: string, t: number) {
  const u = tfas.find(x => x.id === id)!;
  const w = weather(t), seed = strSeed(id);
  const l = local(t);
  const on = [1, 2, 3, 4, 5, 6].includes(l.dow) && l.hour >= 6.5 && l.hour < 19.5;
  const sc = plantScenario.tfaValveStuck;
  const stuck = id === sc.id && t >= sc.from;
  const valveCmd = on ? clamp(55 + 4 * (w.dp - 14) + 3 * smooth(t / MIN, seed), 10, 100) : 0;
  const valveFb = stuck ? sc.pos : valveCmd + 0.5 * smooth(t / MIN, seed + 2);
  const sat = on ? Math.max(11.2, w.db - (w.db - 11.5) * clamp(valveFb / 70, 0, 1)) + 0.2 * smooth(t / MIN, seed + 4) : w.db;
  const supplyDp = on ? Math.min(w.dp, sat - 0.4) : w.dp;
  const flow = on ? u.designLs * (0.92 + 0.03 * smooth(t / MIN, seed + 6)) : 0;
  const filterDp = on ? 140 + 30 * rnd(seed, 1) : 0;
  return { id, serves: u.serves, on, oaT: w.db, oaRh: w.rh, oaDp: w.dp, valveCmd, valveFb, sat, supplyDp, dpTarget: 13, flow, filterDp, fanHz: on ? 44 : 0 };
}

// ---------------------------------------------------------------- water-leak sensors
export type WldState = 'normal' | 'leak' | 'cable-break';
/** Leak / cable status of a WLD sensor at time t (what the BMS reports). */
export function wldState(w: Wld, t: number): WldState {
  const s = plantScenario;
  if (w.id === s.cableBreak.wld && t >= s.cableBreak.from) return 'cable-break';
  if (w.id === s.pipeLeak.wld && t >= s.pipeLeak.from) return 'leak';
  if (w.id === s.pantryOverflow.wld && t >= s.pantryOverflow.from) {
    const l = local(t);
    const busy = [1, 2, 3, 4, 5].includes(l.dow) && ((l.hour >= 12.7 && l.hour < 13.9) || (l.hour >= 9.1 && l.hour < 9.5));
    return busy && rnd(Math.floor(t / DAY), 77) < 0.85 ? 'leak' : 'normal';
  }
  if (w.id === s.condensation.wld && t >= s.condensation.from) {
    // Drips while chilled water flows through the valve (insulation breach), with a lag.
    const a = ahus[s.condensation.ahu];
    const past = ahuSample(a, t - 20 * MIN), nowS = ahuSample(a, t);
    return past.chwFlow > 1.5 && nowS.chwFlow > 1.5 ? 'leak' : 'normal';
  }
  return 'normal';
}

/** Stair pressurisation fan weekly auto-test history. */
export function spfTests(id: string, t: number) {
  const last = plantScenario.spfLastTest[id] ?? t - DAY;
  return { last, ageDays: (t - last) / DAY, pressurePa: 48 + 4 * rnd(strSeed(id), 1), doorForceN: 88 + 10 * rnd(strSeed(id), 2) };
}

export const _p = { MIN };
