// FDD rule library. Sample rules run on every trend sample (with a persistence
// timer); condition rules come from the analytics modules (trend-based checks).
import { Ahu } from '../model.js';
import { AhuSample, pointQuality } from '../sim/ahu.js';
import { THRESHOLDS } from '../config.js';

export type Sev = 'crit' | 'warn' | 'data' | 'info';
export type Comp = 'ra' | 'fa' | 'mix' | 'filter' | 'coil' | 'fan' | 'duct' | 'vav' | 'uv';

export interface Hypothesis { title: string; conf: 'HIGH' | 'MEDIUM' | 'LOW'; w: number; explains: string; check: string }

export interface SampleRule {
  id: string; problem?: string; lane: string; title: string; rule: string; sev: Sev; comps: Comp[]; points: string[]; persistMin: number;
  applies?: (a: Ahu) => boolean;
  /** Condition can only be judged while the fan runs; off periods neither start nor end a fault. */
  holdWhenOff?: boolean;
  cond: (s: AhuSample, a: Ahu) => boolean;
  line: (s: AhuSample, a: Ahu) => string;
  impact?: (s: AhuSample, a: Ahu) => string;
  next: string;
  hypotheses?: (s: AhuSample, a: Ahu) => Hypothesis[];
  checks?: string[];
}

const f1 = (x: number) => x.toFixed(1), f0 = (x: number) => x.toFixed(0);

export const SAMPLE_RULES: SampleRule[] = [
  {
    id: 'cool', lane: 'SAT deviation', title: 'Cooling not delivered', rule: 'SAT − SAT_SP > 2 K for 15 min', sev: 'crit', comps: ['coil', 'duct', 'vav'], points: ['SAT', 'SATSP', 'VLV', 'CHWF'], persistMin: 15,
    cond: s => s.on && s.sat - s.satSp > THRESHOLDS.satDevK,
    line: s => `Supply air ${f1(s.sat - s.satSp)} K above setpoint with the CHW valve at ${f0(s.chwVlv)} %`,
    impact: s => `Supply air at ${f1(s.sat)} °C against ${f1(s.satSp)} °C. Zones served are warming and the valve has ${s.chwVlv > 95 ? 'no' : 'little'} headroom left.`,
    next: 'Plant check of CHW supply to this riser',
    hypotheses: (s, a) => {
      const evStuck = pointQuality(a.id, 'CHWF') === 'stuck';
      return [
        { title: 'No CHW supply reaching the coil', conf: s.chwVlv >= 95 ? 'HIGH' : 'MEDIUM', w: s.chwVlv >= 95 ? 82 : 55, explains: `Explains valve ${f0(s.chwVlv)} % and the SAT rise with the fan proven ON`, check: 'CHW pump, riser isolation valve and chiller at the plant' },
        { title: 'Energy-valve points unmapped', conf: evStuck ? 'MEDIUM' : 'LOW', w: evStuck ? 50 : 15, explains: 'Explains 0.0 readings, not the SAT rise', check: "read flow on the valve's local display; check the BACnet object list" },
        { title: 'Valve actuator stuck closed', conf: 'LOW', w: 24, explains: 'Fits valve and SAT, but there is no stroke-feedback point', check: 'stroke valve 0→100 % in HAND and watch the coil leaving air' },
      ];
    },
    checks: ['CHW pump status and riser isolation valve at the plant', "Read flow on the energy valve's local display", 'Stroke CHW valve 0→100 % in HAND and watch coil leaving air'],
  },
  {
    id: 'chwflow', lane: 'CHW flow', title: 'No CHW flow with valve open', rule: 'EV_FLOW = 0 while CHWV_CMD > 20 %', sev: 'crit', comps: ['coil'], points: ['CHWF', 'VLV'], persistMin: 10,
    applies: a => pointQuality(a.id, 'CHWF') === 'good',
    cond: s => s.on && s.chwVlv > 20 && s.chwFlow < 0.05,
    line: s => `Valve ${f0(s.chwVlv)} % open but the energy valve measures no flow`, next: 'Check riser isolation valve and strainer',
  },
  {
    id: 'vlvsat', lane: 'Valve saturation', title: 'CHW valve saturated', rule: 'CHWV_CMD ≥ 95 % for 10 min', sev: 'warn', comps: ['coil'], points: ['VLV'], persistMin: 10,
    cond: s => s.on && s.chwVlv >= THRESHOLDS.valveSatPct,
    line: s => `Valve at ${f0(s.chwVlv)} %; coil cannot meet load`, next: 'Check CHW supply temperature and coil capacity',
  },
  {
    id: 'flt', lane: 'Filter DP / status', title: 'Filter clogged', rule: 'FLT_ST = CLOGGED or ΔP > 250 Pa (fan running)', sev: 'warn', comps: ['filter'], points: ['FLT', 'FLTDP'], persistMin: 0, holdWhenOff: true,
    cond: s => s.on && s.filterClogged,
    line: s => `Status switch reports CLOGGED · ΔP ${f0(s.filterDp)} Pa at ${f0(s.vfdHz)} Hz (≈${f0(s.filterDp / Math.max(s.speed, 0.3) ** 2)} Pa at full speed)`,
    impact: () => 'Adds resistance at full fan speed, and IAQ is at risk until the filter is replaced.', next: 'Replace filter bank',
  },
  {
    id: 'dsp', lane: 'Static pressure', title: 'Duct static high', rule: 'DSP_AVG > DSP_SP + 50 Pa', sev: 'warn', comps: ['duct', 'fan'], points: ['DSP', 'DSPSP', 'DSP2'], persistMin: 5,
    cond: s => s.on && s.dsp > s.dspSp + THRESHOLDS.dspOverPa,
    line: s => `${f0(s.dsp)} Pa average against a ${f0(s.dspSp)} Pa setpoint · DSP 02 at ${f0(s.dsp2)} Pa`, next: 'Restore drive to remote; check static sensor tubing',
  },
  {
    id: 'vfd', lane: 'VFD cmd / fb', title: 'VFD cmd / fb mismatch', rule: '|VFD_FB − 0.5 × VFD_CMD| > 5 Hz', sev: 'warn', comps: ['fan'], points: ['VFDC', 'VFDF'], persistMin: 5,
    cond: s => s.on && Math.abs(s.vfdHz - s.vfdHzExp) > THRESHOLDS.vfdMismatchHz,
    line: s => `Commanded ${f0(s.vfdCmd)} % (${f0(s.vfdHzExp)} Hz), drive reports ${f1(s.vfdHz)} Hz`,
    impact: s => `Fan runs at ${f1(s.vfdHz)} Hz vs ${f0(s.vfdHzExp)} Hz commanded. Ducts and VAV dampers are working harder than designed.`, next: 'Return drive to remote, verify speed follows command',
  },
  {
    id: 'trip', problem: 'P05', lane: 'Fan trip', title: 'Supply fan tripped', rule: 'Scheduled ON and SF_TRIP = TRIPPED', sev: 'crit', comps: ['fan'], points: ['TRIP', 'SF', 'VFDC'], persistMin: 0,
    cond: s => s.tripped,
    line: s => `Drive fault ${s.trip?.code} ${s.trip?.text}${s.trip?.manualReset ? ' · needs manual reset' : ' · auto-restart pending'}`,
    impact: () => 'No supply air to the floor until the drive is reset.', next: 'Reset drive; see Electrical for common-cause analysis',
  },
  {
    id: 'fad', lane: 'FA damper', title: 'Fresh-air damper not following command', rule: '|FAD_FB − FAD_CMD| > 10 % for 10 min', sev: 'warn', comps: ['fa'], points: ['FADC', 'FADF'], persistMin: 10, holdWhenOff: true,
    cond: s => s.on && Math.abs(s.fadFb - s.fadCmd) > 10,
    line: s => `Commanded ${f0(s.fadCmd)} %, feedback ${f0(s.fadFb)} %`, next: 'Check damper actuator and linkage',
    impact: s => `Outdoor air ${f0(s.faFlow)} L/s; ventilation below design while the floor is occupied.`,
  },
  {
    id: 'drain', problem: 'P02', lane: 'Drain pan', title: 'Drain-pan high level', rule: 'DP_LVL = HIGH', sev: 'warn', comps: ['coil'], points: ['DRAIN'], persistMin: 0,
    cond: s => s.drainPan,
    line: () => 'Condensate is backing up in the coil drain pan', impact: () => 'Risk of overflow into the ceiling void and microbial growth on the coil.', next: 'Clear trap and drain line',
  },
  {
    id: 'uvbank', problem: 'P10', lane: 'UV-C lamps', title: 'UV-C lamp bank off', rule: 'Fan ON, door closed, UV bank status OFF', sev: 'warn', comps: ['uv'], points: ['UV', 'UVI', 'UVD'],
    persistMin: 5, holdWhenOff: true, applies: a => a.uv,
    cond: s => s.on && !s.uvDoorOpen && s.uvBanks.some(b => !b),
    line: s => `Bank ${s.uvBanks.findIndex(b => !b) + 1} OFF · intensity ${f0(s.uvIntensity)} %`, next: 'Replace lamp / ballast on the failed bank',
  },
  {
    id: 'vib', problem: 'P01', lane: 'Fan vibration', title: 'Fan vibration high', rule: `SF_VIB > ${THRESHOLDS.vibrationAlertMmS} mm/s (ISO 10816 zone C)`, sev: 'warn', comps: ['fan'], points: ['VIB', 'KW', 'BRG'], persistMin: 30, holdWhenOff: true,
    cond: s => s.on && s.vib > THRESHOLDS.vibrationAlertMmS,
    line: s => `${f1(s.vib)} mm/s at the bearing · ${f0(s.bearingC)} °C`, next: 'Vibration spectrum and bearing inspection',
  },
];

export const LANE_ORDER = ['cool', 'chwflow', 'vlvsat', 'flt', 'dsp', 'vfd', 'trip', 'fad', 'drain', 'uvbank', 'vib'];
