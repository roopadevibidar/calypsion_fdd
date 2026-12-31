// Outdoor weather and occupancy. Weather is deterministic in time, so the same
// function also serves as the "forecast" for future days.
import { local, DAY, MIN, localMidnight } from './time.js';
import { smooth, rnd, clamp, strSeed } from './noise.js';
import { floorPeakOcc } from './scenarios.js';
import { floors } from '../model.js';
import { activePlaybook } from './overrides.js';
import { SITE } from '../config.js';

const dayNo = (t: number) => Math.floor(localMidnight(t) / DAY);

/** Outdoor dry-bulb °C. Upland climate (~900 m, site weather station reads ~913 hPa), peak around 15:00. */
export function oat(t: number) {
  const l = local(t), dn = dayNo(t);
  const swing = (rnd(dn, 1) - 0.5) * 2.6 + Math.sin(dn / 58) * 1.4; // day-to-day + seasonal drift
  return 23.4 + swing + 4.3 * Math.sin((2 * Math.PI * (l.hour - 9)) / 24) + 0.3 * smooth(t / MIN, 3);
}
export const oaRh = (t: number) => clamp(88 - (oat(t) - 19) * 5.4 + 3 * smooth(t / MIN, 7), 30, 98);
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

// ---------------------------------------------------------------- weather station
/** Saturation vapour pressure, kPa (Magnus). */
const pws = (T: number) => 0.61094 * Math.exp((17.625 * T) / (T + 243.04));
export const dewPoint = (T: number, rh: number) => { const g = Math.log(Math.max(rh, 1) / 100) + (17.625 * T) / (T + 243.04); return (243.04 * g) / (17.625 - g); };
/** Wet-bulb °C (Stull 2011; ±0.3 K for 5–99 %RH). */
export const wetBulb = (T: number, rh: number) =>
  T * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) + Math.atan(T + rh) - Math.atan(rh - 1.676331) + 0.00391838 * rh ** 1.5 * Math.atan(0.023101 * rh) - 4.686035;
/** Moist-air enthalpy kJ/kg at station pressure (hPa). */
export const enthalpy = (T: number, rh: number, pHpa: number) => { const pv = (rh / 100) * pws(T), w = (0.622 * pv) / (pHpa / 10 - pv); return 1.006 * T + w * (2501 + 1.86 * T); };

export interface Weather { t: number; db: number; rh: number; wb: number; dp: number; h: number; pressure: number; windMs: number; windDir: number; rainMm: number }
/** Rooftop weather station (same quantities the BMS weather page shows, plus derived wet bulb, dew point, enthalpy). */
export function weather(t: number): Weather {
  const l = local(t), dn = dayNo(t), db = oat(t), rh = oaRh(t);
  const pressure = 913 + 1.6 * Math.sin((2 * Math.PI * (l.hour - 10)) / 12) + (rnd(dn, 21) - 0.5) * 2;
  const windMs = Math.max(0.2, 1.3 + 1.4 * Math.exp(-(((l.hour - 15) / 3.5) ** 2)) + 0.5 * smooth(t / MIN, 31));
  const windDir = (112 + 25 * smooth(t / MIN / 3, 41) + 360) % 360;
  const rainy = rnd(dn, 23) < 0.12 && l.hour > 16 && l.hour < 19.5;
  return { t, db, rh, wb: wetBulb(db, rh), dp: dewPoint(db, rh), h: enthalpy(db, rh, pressure), pressure, windMs, windDir, rainMm: rainy ? 2.5 * rnd(dn, 24) : 0 };
}

/** Sun elevation and azimuth (degrees, azimuth clockwise from north) — NOAA simplified formulas. */
export function sunPosition(t: number) {
  const date = new Date(t), doy = Math.floor((t - Date.UTC(date.getUTCFullYear(), 0, 0)) / DAY);
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (date.getUTCHours() - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes();
  const tst = utcMin + eqt + 4 * SITE.lon, ha = ((tst / 4 - 180) * Math.PI) / 180, lat = (SITE.lat * Math.PI) / 180;
  const cosZ = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(clamp(cosZ, -1, 1));
  let az = (Math.acos(clamp((Math.sin(lat) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(lat) * Math.sin(zen)), -1, 1)) * 180) / Math.PI;
  az = ha > 0 ? (az + 180) % 360 : (540 - az) % 360;
  return { elevation: 90 - (zen * 180) / Math.PI, azimuth: az };
}

const FACADE_NORMAL: Record<string, number> = { north: 0, east: 90, south: 180, west: 270 };
/** Direct sun on a façade: cosine of the incidence angle (0 when the sun is behind it or below the horizon). */
export function facadeSun(side: string, t: number) {
  const n = FACADE_NORMAL[side]; if (n == null) return 0;
  const sp = sunPosition(t); if (sp.elevation <= 1) return 0;
  const e = (sp.elevation * Math.PI) / 180, a = ((sp.azimuth - n) * Math.PI) / 180;
  return Math.max(0, Math.cos(e) * Math.cos(a));
}
