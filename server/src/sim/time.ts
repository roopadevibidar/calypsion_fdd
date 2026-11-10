import { SITE } from '../config.js';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/**
 * Simulation clock.
 *  - SIM_MODE=realtime  → wall clock.
 *  - SIM_TIME=<ISO>     → starts at that instant and runs forward in real time.
 *  - default (demo)     → starts at 14:30 local on the latest weekday, so the demo
 *                          building is mid-shift with its scenarios in progress.
 */
const bootReal = Date.now();
function demoStart(): number {
  const off = SITE.utcOffsetMin * MIN;
  for (let k = 0; k < 8; k++) {
    const lt = bootReal + off - k * DAY;
    const d = new Date(lt);
    const cand = Math.floor(lt / DAY) * DAY - off + (14 * 60 + 30) * MIN;
    if (d.getUTCDay() >= 1 && d.getUTCDay() <= 5 && cand <= bootReal) return cand;
  }
  return bootReal;
}
const start = process.env.SIM_MODE === 'realtime' ? bootReal : process.env.SIM_TIME ? Date.parse(process.env.SIM_TIME) : demoStart();
export const now = () => start + (Date.now() - bootReal);
/** Sim time at boot. Fault scenarios are anchored to this instant. */
export const T0 = start;
export const SIM_MODE = process.env.SIM_MODE === 'realtime' ? 'realtime' : 'demo';

export interface Local { min: number; hour: number; dow: number; dayStart: number; dayKey: string }

/** Local wall-clock parts for a UTC epoch ms, using the site's fixed offset. */
export function local(t: number): Local {
  const lt = t + SITE.utcOffsetMin * MIN;
  const d = new Date(lt);
  const min = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
  const dayStart = Math.floor(lt / DAY) * DAY - SITE.utcOffsetMin * MIN;
  return { min, hour: min / 60, dow: d.getUTCDay(), dayStart, dayKey: d.toISOString().slice(0, 10) };
}

/** UTC epoch ms of local midnight for the day containing t, shifted by n days. */
export const localMidnight = (t: number, n = 0) => local(t).dayStart + n * DAY;
/** Local time-of-day expressed as epoch ms on the day of t. */
export const at = (t: number, hh: number, mm = 0, dayOffset = 0) => localMidnight(t, dayOffset) + (hh * 60 + mm) * MIN;

export const isOccupiedSchedule = (t: number) => {
  const l = local(t);
  return SITE.occupied.days.includes(l.dow) && l.min >= SITE.occupied.startMin && l.min < SITE.occupied.endMin;
};

export const fmtClock = (t: number) => {
  const l = local(t);
  const h = Math.floor(l.min / 60), m = Math.floor(l.min % 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
};
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDay = (t: number) => {
  const d = new Date(t + SITE.utcOffsetMin * MIN);
  return String(d.getUTCDate()).padStart(2, '0') + ' ' + MON[d.getUTCMonth()];
};
/** "10:34" for today, "25 Sep" for earlier days. */
export const fmtSince = (since: number, ref: number) =>
  localMidnight(since) === localMidnight(ref) ? fmtClock(since) : fmtDay(since);
