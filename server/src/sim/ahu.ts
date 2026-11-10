// Air-handler simulator. A simplified but physically consistent model:
// fan affinity laws, a coil with UA/ΔT behaviour, duct leakage, filter loading,
// motor wear and drive trips. Scenario parameters bend it into faults.
import { Ahu, ahus } from '../model.js';
import { SITE } from '../config.js';
import { MIN, DAY, HOUR, T0, local } from './time.js';
import { smooth, clamp, strSeed, rnd } from './noise.js';
import { scenarios, Trip } from './scenarios.js';
import { oat, floorOcc, scheduledOn } from './env.js';
import { ahuOverrideAt, activePlaybook } from './overrides.js';

export interface AhuSample {
  t: number;
  sched: boolean; on: boolean; tripped: boolean; trip?: Trip; mode: 'AUTO' | 'HAND' | 'OFF';
  occ: number;
  oat: number; rat: number; rah: number; raco2: number; mat: number; sat: number; satSp: number;
  fadCmd: number; fadFb: number; faFlow: number;
  vfdCmd: number; vfdHzExp: number; vfdHz: number; speed: number;
  airflow: number; vavSum: number; branch: { id: string; expected: number; measured: number; dsp: number }[];
  dsp: number; dspSp: number; dsp1: number; dsp2: number;
  fanKw: number; fanA: number; vib: number; bearingC: number; runHours: number;
  filterDp: number; filterClogged: boolean;
  coilDp: number; chwVlv: number; chwFlow: number; chws: number; chwr: number; chwDt: number; coilKw: number;
  drainPan: boolean;
  uvBanks: boolean[]; uvIntensity: number; uvHours: number; uvDoorOpen: boolean;
  coolKwE: number; totalKw: number;
}

const ramp = (t: number, from: number, days: number) => clamp((t - from) / (days * DAY), 0, 1);
const inAny = (t: number, ps?: [number, number][]) => !!ps && ps.some(([a, b]) => t >= a && t < b);

export function activeTrip(id: string, t: number): Trip | undefined {
  const trips = scenarios[id]?.trips ?? [];
  return trips.find(tr => t >= tr.at && (tr.resetAt == null || t < tr.resetAt));
}

export function ahuSample(a: Ahu, t: number): AhuSample {
  const sc = scenarios[a.id] ?? {};
  const ov = ahuOverrideAt(a.id, t);
  const seed = strSeed(a.id), tm = t / MIN;
  const n = (k: number) => smooth(tm, seed + k * 17);

  const mode = ov.mode ?? 'AUTO';
  const sched = scheduledOn(a.id, a.floor, t);
  const trip = activeTrip(a.id, t);
  const tripped = !!trip && (sched || mode === 'HAND');
  const on = !trip && (mode === 'HAND' || (mode === 'AUTO' && sched));

  const o = oat(t);
  const occ = floorOcc(a.floor, t) * (activePlaybook('setback', a.floor, t) && a.id.endsWith('AHU01') ? 1.6 : 1);
  const L = clamp(0.32 + 0.42 * occ + 0.035 * (o - 27) + 0.04 * n(1), 0.2, 1);

  // Duct leakage: the static loop speeds the fan up to keep zones served.
  const leak = sc.ductLeak ? sc.ductLeak.frac * ramp(t, sc.ductLeak.from, sc.ductLeak.days) : 0;
  const vfdCmd = on ? clamp((38 + 48 * L) / (1 - leak), 30, 98) + 0.4 * n(2) : 0;
  const vfdHzExp = vfdCmd * 0.5;
  const stuck = sc.vfdStuck && t >= sc.vfdStuck.from;
  const vfdHz = on ? (stuck ? sc.vfdStuck!.hz + 0.05 * n(3) : vfdHzExp + 0.15 * n(3)) : 0;
  const speed = vfdHz / 50;

  // Filter
  const clog = sc.filterClogFrom != null && t >= sc.filterClogFrom;
  const fltAge = ((t - T0) / DAY + 40 + rnd(seed, 2) * 60) / 100;
  const filterDpFull = clog ? 268 + 6 * n(4) : 110 + 80 * clamp(fltAge, 0, 1.3);
  const filterDp = on ? filterDpFull * speed * speed : 0;
  const filterClogged = clog || filterDpFull >= 250;

  const airflow = on ? a.designFlowLs * speed * (clog ? 0.95 : 1) * (1 + 0.01 * n(5)) : 0;
  const vavSum = airflow * (1 - leak) * (1 + 0.006 * n(6));
  const branch = a.branches.map(b => {
    const expected = airflow * b.share;
    const lost = sc.ductLeak && sc.ductLeak.branch === b.id ? airflow * leak : 0;
    const measured = expected - lost * (1 + 0.01 * n(7));
    return { id: b.id, expected, measured: Math.max(0, measured), dsp: 0 };
  });
  // Normalise branch measured so their sum equals vavSum.
  const bsum = branch.reduce((p, b) => p + b.measured, 0) || 1;
  branch.forEach(b => (b.measured *= vavSum / bsum));

  const dspSp = ov.dspSp ?? (a.id === '10F-AHU01' ? 80 : a.dspSp);
  const dsp = on ? (stuck ? dspSp * (vfdHz / Math.max(vfdHzExp, 15)) ** 2 * 1.05 : dspSp) + 4 * n(8) : 0;
  const dsp1 = dsp * 0.88, dsp2 = dsp * 1.12;
  branch.forEach((b, i) => (b.dsp = on ? dsp * (0.92 + 0.06 * i) * (sc.ductLeak && sc.ductLeak.branch === b.id ? 1 - 2.2 * leak : 1) : 0));

  // Fan motor
  const wearK = sc.motorWear ? ramp(t, sc.motorWear.from, sc.motorWear.days) ** 1.6 : 0;
  const wear = sc.motorWear ? (sc.motorWear.maxPct / 100) * wearK : 0;
  const fltPenalty = 1 + 0.12 * clamp((filterDpFull - 150) / 150, 0, 1);
  const fanKw = on ? a.fanKwDesign * speed ** 3 * fltPenalty * (1 + wear) * (1 + 0.012 * n(9)) : 0;
  const fanA = fanKw * 1000 / (1.732 * 415 * 0.86);
  const vib = on ? (1.25 + 0.25 * n(10)) * (0.6 + 0.4 * speed) + (sc.motorWear ? sc.motorWear.vibAdd * wearK : 0) + 0.15 * n(11) * wearK : 0.1;
  const bearingC = on ? 36 + 9 * speed + 70 * wear + 0.5 * n(12) : 31;
  const runHours = 21000 + rnd(seed, 3) * 9000 + (t - T0) / HOUR * 0.5;

  // Fresh air
  const faMin = ov.faMin ?? a.faMinPct;
  const stuckFa = sc.faDamperStuck && t >= sc.faDamperStuck.from;
  const fadCmd = on ? clamp(faMin + 18 * Math.max(0, occ - 0.7), faMin, 100) : 0;
  const fadFb = on ? (stuckFa ? sc.faDamperStuck!.pos : fadCmd - 1 + 0.3 * n(13)) : 0;
  const oaFrac = on ? 0.04 + 0.52 * fadFb / 100 : 0;
  const faFlow = airflow * oaFrac;

  // Coil
  const satSp = ov.satSp ?? a.satSp;
  const chwLost = sc.chwLossFrom != null && t >= sc.chwLossFrom;
  const deficitK = chwLost && on ? 1 - Math.exp(-(t - sc.chwLossFrom!) / (150 * MIN)) : 0;
  const rat = on ? 23.7 + 0.9 * occ + 0.12 * n(14) + 2.3 * deficitK : 25.4 + 0.35 * n(14);
  const rah = 56 + 6 * occ + 2 * n(15) + 4 * deficitK;
  const mat = rat * (1 - oaFrac) + o * oaFrac;
  const scal = sc.scaling ? sc.scaling.uaLoss * ramp(t, sc.scaling.from, sc.scaling.days) : 0;
  const foulF = sc.coilAirFoul ? 1 + (sc.coilAirFoul.factor - 1) * ramp(t, sc.coilAirFoul.from, sc.coilAirFoul.days) : 1;
  const uaR = (1 - scal) * (1 - 0.08 * (foulF - 1));
  const cAir = 1.2 * airflow / 1000 * 1.006 * 1.25; // kW/K incl. latent share
  const flowMax = a.coilDesignKw / (4.186 * 5.5) * 1.2;
  const chws = 6.8 + 0.12 * n(19);
  // Coil UA at design is set so the design duty needs an LMTD of ~9.1 K; scaling and fouling reduce it.
  // UA falls at part load (lower water velocity), modelled as proportional to duty fraction.
  const uaAt = (q: number) => (a.coilDesignKw / 9.14) * uaR * coilLoadFactor(q / a.coilDesignKw);
  let chwFlow = 0, coilKw = 0, sat = rat + 0.2, chwVlv = 0, chwr = chws;
  if (on) {
    if (chwLost) {
      chwVlv = Math.min(99, 64 + (t - sc.chwLossFrom!) / MIN * 1.1);
      sat = mat + 0.35 + 0.1 * n(16);
    } else {
      const qReq = cAir * Math.max(0, mat - satSp);
      const sol = solveCoil(mat, satSp, chws, qReq, uaAt(qReq));
      if (sol && qReq / (4.186 * sol.dTw) <= flowMax) {
        chwFlow = qReq / (4.186 * sol.dTw); coilKw = qReq; chwr = chws + sol.dTw;
        chwVlv = clamp(100 * Math.sqrt(chwFlow / flowMax) + 1.5 * n(17), 0, 100);
        sat = satSp + 0.22 * n(18);
      } else {
        // Capacity-limited: valve wide open, find the supply temperature the coil can reach.
        chwVlv = 100; chwFlow = flowMax;
        let sx = satSp;
        for (; sx < mat; sx += 0.05) {
          const q = cAir * (mat - sx), r = chws + q / (4.186 * flowMax);
          const d1 = mat - r, d2 = sx - chws;
          if (d1 > 0.05 && d2 > 0.05 && uaAt(q) * (Math.abs(d1 - d2) < 1e-3 ? d1 : (d1 - d2) / Math.log(d1 / d2)) >= q) break;
        }
        sat = sx; coilKw = cAir * (mat - sx); chwr = chws + coilKw / (4.186 * flowMax);
      }
    }
  }
  chwr += chwFlow > 0 ? 0.04 * n(20) : 0;
  const coilDp = on ? 112 * (airflow / a.designFlowLs) ** 2 * foulF * (1 + 0.015 * n(21)) : 0;
  const raco2 = on ? 425 + 330 * occ * Math.pow(30 / Math.max(fadFb, 6), 0.6) + 12 * n(22) : 450 + 40 * occ;
  const drainPan = inAny(t, sc.drainPan);

  // UV-C
  const uvDoorOpen = inAny(t, sc.uv?.doorOpen);
  const failedBank = sc.uv?.failedBankFrom != null && t >= sc.uv.failedBankFrom;
  const uvHours = a.uv ? (sc.uv?.hoursOffset ?? 1200 + rnd(seed, 5) * 6000) + (t - T0) / HOUR * 0.55 : 0;
  const uvLampOn = a.uv && on && !uvDoorOpen;
  const uvBanks = a.uv ? Array.from({ length: a.uvBanks }, (_, i) => uvLampOn && !(failedBank && i === 1)) : [];
  const life = uvHours / 9000;
  const uvIntensity = a.uv ? clamp(100 - 34 * life ** 1.4, 30, 100) * (uvBanks.filter(Boolean).length / a.uvBanks) : 0;

  const coolKwE = coilKw / 3.517 * SITE.plantKwPerTr;
  return {
    t, sched, on, tripped, trip, mode, occ,
    oat: o, rat, rah, raco2, mat, sat, satSp,
    fadCmd, fadFb, faFlow,
    vfdCmd, vfdHzExp, vfdHz, speed,
    airflow, vavSum, branch,
    dsp, dspSp, dsp1, dsp2,
    fanKw, fanA, vib, bearingC, runHours,
    filterDp, filterClogged,
    coilDp, chwVlv, chwFlow, chws, chwr, chwDt: chwr - chws, coilKw,
    drainPan,
    uvBanks, uvIntensity, uvHours, uvDoorOpen,
    coolKwE, totalKw: fanKw + coolKwE,
  };
}

export const sampleById = (id: string, t: number) => ahuSample(ahus[id], t);

// ---------------------------------------------------------------- points
export type Quality = 'good' | 'stuck' | 'missing';
export interface PointDef { key: string; label: string; name: string; obj: string; unit: string; get: (s: AhuSample) => number | string | boolean; group: string }

const P = (key: string, label: string, name: string, obj: string, unit: string, group: string, get: PointDef['get']): PointDef => ({ key, label, name, obj, unit, group, get });

/** BMS point list per AHU (the "29-point" list plus the new sensors the problem statements need). */
export const POINTS: PointDef[] = [
  P('RAT', 'Return air temp', 'RAT', 'AI-1', '°C', 'ra', s => s.rat),
  P('RAH', 'Return air humidity', 'RAH', 'AI-2', '%RH', 'ra', s => s.rah),
  P('RACO2', 'Return air CO₂', 'RACO2', 'AI-3', 'ppm', 'ra', s => s.raco2),
  P('FADC', 'FA damper command', 'FAD_CMD', 'AO-1', '%', 'fa', s => s.fadCmd),
  P('FADF', 'FA damper feedback', 'FAD_FB', 'AI-4', '%', 'fa', s => s.fadFb),
  P('FAF', 'Fresh-air flow', 'FA_FLOW', 'AI-5', 'L/s', 'fa', s => s.faFlow),
  P('OAT', 'Outdoor air temp', 'OAT', 'AI-30', '°C', 'fa', s => s.oat),
  P('FLTDP', 'Filter ΔP', 'FLT_DP', 'AI-10', 'Pa', 'filter', s => s.filterDp),
  P('FLT', 'Filter status', 'FLT_ST', 'BI-3', '', 'filter', s => (s.filterClogged ? 'CLOGGED' : 'CLEAN')),
  P('VLV', 'CHW valve command', 'CHWV_CMD', 'AO-2', '%', 'coil', s => s.chwVlv),
  P('CHWF', 'CHW flow', 'EV_FLOW', 'AI-20', 'L/s', 'coil', s => s.chwFlow),
  P('CHWT', 'Cooling delivered', 'EV_KW', 'AI-21', 'kW', 'coil', s => s.coilKw),
  P('CHWI', 'CHW supply temp', 'EV_CHWST', 'AI-22', '°C', 'coil', s => s.chws),
  P('CHWO', 'CHW return temp', 'EV_CHWRT', 'AI-23', '°C', 'coil', s => s.chwr),
  P('CHWD', 'CHW ΔT', 'EV_DT', 'AI-24', 'K', 'coil', s => s.chwDt),
  P('COILDP', 'Coil air-side ΔP', 'COIL_DP', 'AI-11', 'Pa', 'coil', s => s.coilDp),
  P('DRAIN', 'Drain-pan level', 'DP_LVL', 'BI-7', '', 'coil', s => (s.drainPan ? 'HIGH' : 'NORMAL')),
  P('CH_ST', 'Chiller status', 'CH_ST', 'BI-40', '', 'coil', () => 'RUN'),
  P('UV', 'UV-C lamp banks', 'UV_ST', 'BI-20', '', 'coil', s => s.uvBanks.map(b => (b ? 'ON' : 'OFF')).join(' / ') || '—'),
  P('UVI', 'UV-C intensity', 'UV_INT', 'AI-40', '%', 'coil', s => s.uvIntensity),
  P('UVH', 'UV-C lamp hours', 'UV_HRS', 'AV-40', 'h', 'coil', s => s.uvHours),
  P('UVD', 'Access door switch', 'UV_DOOR', 'BI-21', '', 'coil', s => (s.uvDoorOpen ? 'OPEN' : 'CLOSED')),
  P('SF', 'Supply fan status', 'SF_ST', 'BI-1', '', 'fan', s => (s.on ? 'ON' : 'OFF')),
  P('SFM', 'Supply fan mode', 'SF_AM', 'BI-2', '', 'fan', s => s.mode),
  P('TRIP', 'Supply fan trip', 'SF_TRIP', 'BI-4', '', 'fan', s => (s.tripped ? 'TRIPPED' : 'NORMAL')),
  P('VFDC', 'VFD command', 'VFD_CMD', 'AO-3', '%', 'fan', s => s.vfdCmd),
  P('VFDF', 'VFD feedback', 'VFD_FB', 'AI-6', 'Hz', 'fan', s => s.vfdHz),
  P('KW', 'Fan motor power', 'VFD_KW', 'AI-12', 'kW', 'fan', s => s.fanKw),
  P('AMP', 'Fan motor current', 'VFD_A', 'AI-13', 'A', 'fan', s => s.fanA),
  P('VIB', 'Fan bearing vibration', 'SF_VIB', 'AI-14', 'mm/s', 'fan', s => s.vib),
  P('BRG', 'Bearing temperature', 'SF_BRG_T', 'AI-15', '°C', 'fan', s => s.bearingC),
  P('FLOW', 'Supply airflow', 'SA_FLOW', 'AI-16', 'L/s', 'duct', s => s.airflow),
  P('VAVSUM', 'Σ VAV airflow', 'VAV_SUM', 'AV-120', 'L/s', 'duct', s => s.vavSum),
  P('SAT', 'Supply air temp', 'SAT', 'AI-7', '°C', 'duct', s => s.sat),
  P('SATSP', 'SAT setpoint', 'SAT_SP', 'AV-101', '°C', 'duct', s => s.satSp),
  P('DSP', 'Duct static average', 'DSP_AVG', 'AV-110', 'Pa', 'duct', s => s.dsp),
  P('DSPSP', 'Duct static setpoint', 'DSP_SP', 'AV-102', 'Pa', 'duct', s => s.dspSp),
  P('DSP1', 'Duct static 01', 'DSP01', 'AI-8', 'Pa', 'duct', s => s.dsp1),
  P('DSP2', 'Duct static 02', 'DSP02', 'AI-9', 'Pa', 'duct', s => s.dsp2),
];
export const POINT = Object.fromEntries(POINTS.map(p => [p.key, p]));

const EV_KEYS = ['CHWF', 'CHWT', 'CHWI', 'CHWO', 'CHWD'];

export function pointQuality(ahuId: string, key: string): Quality {
  const sc = scenarios[ahuId] ?? {};
  if (sc.unmapped?.includes(key)) return 'missing';
  if (sc.frozenEv && EV_KEYS.includes(key)) return 'stuck';
  const a = ahus[ahuId];
  if (['UV', 'UVI', 'UVH', 'UVD'].includes(key) && !a.uv) return 'missing';
  return 'good';
}

/** Value as the BMS reports it (quality applied). */
export function reported(ahuId: string, key: string, s: AhuSample): number | string | boolean | null {
  const q = pointQuality(ahuId, key);
  if (q === 'missing') return null;
  if (q === 'stuck') return 0;
  return POINT[key].get(s);
}

export const dayStartOf = (t: number) => local(t).dayStart;


/** Part-load UA multiplier (water-side film coefficient drops with flow). */
export const coilLoadFactor = (frac: number) => 0.08 + 0.92 * clamp(frac, 0.15, 1.2);

/** Counter-flow coil: find the water ΔT so that UA·LMTD = Q at the target supply temperature. */
function solveCoil(mat: number, sat: number, chws: number, q: number, ua: number): { dTw: number } | null {
  if (q < 0.5) return { dTw: 5.5 };
  const d2 = sat - chws, need = q / ua;
  const lm = (d1: number) => (Math.abs(d1 - d2) < 1e-4 ? d1 : (d1 - d2) / Math.log(d1 / d2));
  let lo = 0.01, hi = mat - chws - 0.3; // d1 = mat − chwr; water ΔT ≥ 0.3 K
  if (hi <= lo || lm(hi) < need) return null;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (lm(mid) < need) lo = mid; else hi = mid; }
  const dTw = mat - hi - chws;
  return dTw > 0.3 ? { dTw } : null;
}
