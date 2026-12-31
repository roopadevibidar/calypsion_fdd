// Fault scenarios injected into the demo building. Each one exercises a
// customer problem statement (P01–P13) or the original 10F AHU 01 case.
// Times are anchored to the sim start (T0) so the demo always opens mid-story.
import { T0, at, DAY, HOUR, MIN } from './time.js';

export interface Trip { at: number; code: string; text: string; resetAt?: number; manualReset: boolean }

export interface AhuScenario {
  chwLossFrom?: number;
  vfdStuck?: { from: number; hz: number };
  filterClogFrom?: number;
  frozenEv?: boolean;
  unmapped?: string[];
  motorWear?: { from: number; days: number; maxPct: number; vibAdd: number };
  coilAirFoul?: { from: number; days: number; factor: number };
  drainPan?: [number, number][];
  scaling?: { from: number; days: number; uaLoss: number };
  ductLeak?: { from: number; days: number; frac: number; branch: string };
  trips?: Trip[];
  faDamperStuck?: { from: number; pos: number };
  uv?: { failedBankFrom?: number; doorOpen?: [number, number][]; hoursOffset?: number };
}

const d = (n: number) => T0 - n * DAY;

export const scenarios: Record<string, AhuScenario> = {
  // Original mockup case: cooling lost on the 10F riser, drive in local override, filter clogged.
  '10F-AHU01': {
    chwLossFrom: at(T0, 10, 12),
    vfdStuck: { from: at(T0, 7, 0), hz: 50 },
    filterClogFrom: at(T0, 15, 20, -1),
    frozenEv: true,
    unmapped: ['OAT', 'CH_ST'],
  },
  // P01 motor health: bearing wear developing over three weeks.
  '7F-AHU02': {
    motorWear: { from: d(21), days: 21, maxPct: 19, vibAdd: 4.6 },
    filterClogFrom: d(3),
  },
  // P02 coil condition: air-side fouling, and a drain pan overflowing today.
  '5F-AHU01': { coilAirFoul: { from: d(75), days: 70, factor: 1.85 } },
  '9F-AHU02': { drainPan: [[at(T0, 11, 40), at(T0, 12, 10)], [at(T0, 13, 55), T0 + 30 * DAY]] },
  // P03 water-side scaling in the CHW coil.
  '8F-AHU01': { scaling: { from: d(150), days: 150, uaLoss: 0.27 } },
  // P04 duct leakage: a joint opened up on branch B2 (VAV 07–12).
  '6F-AHU02': { ductLeak: { from: d(42), days: 8, frac: 0.17, branch: 'B2' } },
  // P05 power trips: a feeder voltage dip trips three drives at once, twice in a week.
  '3F-AHU01': { trips: [
    { at: at(T0, 9, 12, -6), code: 'F0003', text: 'DC-bus undervoltage', resetAt: at(T0, 9, 16, -6), manualReset: false },
    { at: at(T0, 13, 47), code: 'F0003', text: 'DC-bus undervoltage', resetAt: at(T0, 13, 51), manualReset: false },
  ] },
  '3F-AHU02': { trips: [
    { at: at(T0, 9, 12, -6) + 2000, code: 'F0003', text: 'DC-bus undervoltage', resetAt: at(T0, 9, 40, -6), manualReset: true },
    { at: at(T0, 13, 47) + 1800, code: 'F0003', text: 'DC-bus undervoltage', manualReset: true },
  ] },
  '4F-AHU01': {
    trips: [
      { at: at(T0, 9, 12, -6) + 2600, code: 'F0003', text: 'DC-bus undervoltage', resetAt: at(T0, 9, 44, -6), manualReset: true },
      { at: at(T0, 13, 47) + 2900, code: 'F0003', text: 'DC-bus undervoltage', manualReset: true },
    ],
    faDamperStuck: { from: d(5), pos: 0 },
  },
  '2F-AHU02': { trips: [{ at: at(T0, 16, 20, -1), code: 'F0001', text: 'Overcurrent', resetAt: at(T0, 16, 45, -1), manualReset: true }] },
  // Data-quality example from the mockup.
  '12F-AHU01': { unmapped: ['OAT'] },
  // P10 UV-C: one bank failed, one unit's lamps near end of life, one door-interlock event.
  '8F-AHU02': { uv: { failedBankFrom: at(T0, 18, 30, -1) } },
  '9F-AHU01': { uv: { hoursOffset: 8850 } },
  '12F-AHU02': { uv: { doorOpen: [[at(T0, 11, 5), at(T0, 11, 21)]] } },
};

/** Peak occupancy as a fraction of seats, per floor. 13F is mostly vacant (P08). */
export const floorPeakOcc = (floor: string, k: number) => (floor === '13F' ? 0.08 : floor === '1F' ? 0.5 : 0.62 + 0.3 * ((k * 0.618) % 1));

/** Meeting room bookings: [startH, startM, durMin, attendees]. MR-11A is over-filled (P07). */
export const bookingsFor = (room: string, dow: number): [number, number, number, number][] => {
  if (dow === 0) return [];
  if (dow === 6) return room.endsWith('A') ? [[10, 0, 60, 5]] : [];
  if (room === 'MR-11A') return [[10, 0, 90, 14], [14, 0, 90, 13], [16, 30, 60, 9]];
  if (room === 'MR-06B') return [[9, 30, 60, 6], [13, 30, 90, 9], [16, 0, 45, 5]];
  if (room === 'MR-13A' || room === 'MR-13B') return [[11, 0, 30, 2]];
  const k = parseInt(room.slice(3, 5), 10) + (room.endsWith('A') ? 0 : 7);
  const seats = room.endsWith('A') ? 12 : 8;
  const out: [number, number, number, number][] = [];
  const slots: [number, number, number][] = [[9, 30, 60], [11, 0, 60], [14, 0, 60], [15, 30, 60]];
  slots.forEach(([h, m, dur], i) => {
    const r = ((k * 7 + i * 3 + dow) % 10) / 10;
    if (r < 0.65) out.push([h, m, dur, Math.max(2, Math.round(seats * (0.35 + 0.5 * ((r * 3.7) % 1))))]);
  });
  return out;
};

/** Zones whose blinds are left up on the west façade (P12 glare). */
export const glareZones = new Set(['9F-Z4', '9F-Z5']);

/** Gas detector behaviour (P11). */
export const gasScenario: Record<string, { base: number; amp: number; event?: { from: number; to?: number; peak: number; rampMin: number } }> = {
  'B1-GD-01': { base: 8, amp: 4 },
  'B1-GD-02': { base: 9, amp: 4, event: { from: T0 - 3 * HOUR, peak: 520, rampMin: 240 } },
  'B1-GD-03': { base: 7, amp: 3, event: { from: T0 - 2 * HOUR, peak: 95, rampMin: 240 } },
  'B1-GD-04': { base: 9, amp: 12 },
  'B1-GD-05': { base: 7, amp: 10 },
  '1F-GD-01': { base: 0.5, amp: 0.8 },
  '1F-GD-02': { base: 3, amp: 3, event: { from: at(T0, 12, 20), to: at(T0, 12, 58), peak: 48, rampMin: 15 } },
  'RF-GD-01': { base: 5, amp: 2 },
};
/** Response points that failed to act. EF-B1-02 did not start (P11 verification). */
export const failedResponses = new Set(['EF-B1-02.ST']);

/** Partner thermal-camera behaviour (P13). */
export const pestScenario: Record<string, { base: number; amp: number; newFrom?: number }> = {
  'TC-B1-01': { base: 4, amp: 4 },
  'TC-B1-02': { base: 0.4, amp: 1 },
  'TC-1F-01': { base: 0.3, amp: 1 },
  'TC-6F-01': { base: 0, amp: 0, newFrom: T0 - 3 * DAY },
};
export const hotspotScenario: Record<string, { label: string; base: number; rise?: { from: number; days: number; add: number } }[]> = {
  'TC-B1-10': [
    { label: 'Incomer lugs', base: 44, },
    { label: 'Feeder F1 · L2 lug', base: 46, rise: { from: T0 - 20 * DAY, days: 20, add: 33 } },
    { label: 'Feeder F2 lugs', base: 43 },
  ],
  'TC-B1-11': [
    { label: 'Incomer lugs', base: 42 },
    { label: 'Feeder F1 lugs', base: 45 },
    { label: 'Feeder F2 lugs', base: 44 },
  ],
};

export const MINUTE = MIN;

/** A meeting-room CO₂ sensor that has drifted high (reads +190 ppm) — P07 sensor health. */
export const co2SensorDrift = { room: 'MR-08B', from: T0 - 40 * DAY, ppm: 190 };
