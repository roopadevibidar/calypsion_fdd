// Outdoor weather and occupancy. Weather is deterministic in time, so the same
// function also serves as the "forecast" for future days.
import { local, DAY, MIN, localMidnight } from './time.js';
import { smooth, rnd, clamp, strSeed } from './noise.js';
import { floorPeakOcc } from './scenarios.js';
import { floors } from '../model.js';
import { activePlaybook } from './overrides.js';

const dayNo = (t: number) => Math.floor(localMidnight(t) / DAY);

/** Outdoor dry-bulb °C. Warm-humid climate, peak around 15:00. */
export function oat(t: number) {
  const l = local(t), dn = dayNo(t);
  const swing = (rnd(dn, 1) - 0.5) * 3.2 + Math.sin(dn / 58) * 1.4; // day-to-day + seasonal drift
  return 28.6 + swing + 3.6 * Math.sin((2 * Math.PI * (l.hour - 9)) / 24) + 0.35 * smooth(t / MIN, 3);
}
export const oaRh = (t: number) => clamp(78 - (oat(t) - 26) * 4.2 + 3 * smooth(t / MIN, 7), 40, 95);
/** Cloud cover 0..1 (drives solar gain and glare). */
export const cloud = (t: number) => clamp(0.25 + 0.5 * rnd(dayNo(t), 9) + 0.15 * smooth(t / MIN, 11), 0, 1);

/** Hourly occupancy profile for an office day, 0..1. */
function profile(min: number) {
  const h = min / 60;
  if (h < 7.5 || h > 20) return 0;
  const ramp = clamp((h - 7.5) / 2.2, 0, 1), fall = clamp((19.5 - h) / 2.5, 0, 1);
  const lunch = 1 - 0.25 * Math.exp(-(((h - 13.1) / 0.6) ** 2));
  return ramp * fall * lunch;
}

/** Floor occupancy as a fraction of seats. */
export function floorOcc(floor: string, t: number) {
  const l = local(t);
  if (l.dow === 0) return 0;
  const f = floors.find(x => x.id === floor);
  const peak = floorPeakOcc(floor, f ? f.idx : 3) * (l.dow === 6 ? 0.25 : 1);
  return clamp(peak * profile(l.min) * (1 + 0.06 * smooth(t / MIN, strSeed(floor))), 0, 1);
}

/** True when the AHU should run: schedule, or an accepted setback/optimal-start playbook. */
export function scheduledOn(ahuId: string, floor: string, t: number) {
  const l = local(t);
  const occDay = [1, 2, 3, 4, 5, 6].includes(l.dow);
  let start = 7 * 60, end = 19 * 60;
  const os = activePlaybook('optimal-start', floor, t);
  if (os) start = 7 * 60 + Math.round(clamp((31 - oat(localMidnight(t) + 7 * 60 * MIN)) * 9, 0, 45));
  const sb = activePlaybook('setback', floor, t);
  if (sb && ahuId.endsWith('AHU02')) return false; // low-occupancy floor: south unit off, north unit carries the floor
  return occDay && l.min >= start && l.min < end;
}
