// Zones, meeting rooms, gas detectors, thermal cameras and occupant complaints.
import { zones, rooms, ahus, Zone, gasDetectors, thermalCams } from '../model.js';
import { MIN, DAY, HOUR, local, localMidnight, T0 } from './time.js';
import { smooth, clamp, strSeed, rnd } from './noise.js';
import { floorOcc, cloud, oat, facadeSun } from './env.js';
import { ahuSample } from './ahu.js';
import { bookingsFor, glareZones, gasScenario, failedResponses, pestScenario, hotspotScenario, co2SensorDrift } from './scenarios.js';
import { activePlaybook } from './overrides.js';

// ---------------------------------------------------------------- zones
export interface ZoneSample { t: number; temp: number; sp: number; co2: number; rh: number; occ: number; people: number; lux: number; tvoc: number; glare: boolean; vavPct: number }

/** Direct sun on a façade, 0..1, from the sun position (same geometry as the glare forecast). */
function sun(side: Zone['side'], t: number) {
  return facadeSun(side, t);
}

export function zoneSample(z: Zone, t: number): ZoneSample {
  const s = ahuSample(ahus[z.ahu], t);
  const l = local(t), seed = strSeed(z.id), n = (k: number) => smooth(t / MIN, seed + k * 13);
  const occ = floorOcc(z.floor, t) * (0.8 + 0.4 * rnd(seed, 1));
  const solar = sun(z.side, t) * (1 - 0.7 * cloud(t));
  // Supply-air shortfall warms the zone toward return temperature.
  const short = s.on ? clamp((s.sat - s.satSp) / 15, 0, 1) : 0;
  const temp = s.on
    ? 23.0 + 0.6 * occ + 0.9 * solar + 0.15 * n(1) + (s.rat - 23.7) * 0.85 + 2.6 * short * rnd(seed, 3)
    : 25.6 + 0.8 * solar + 0.2 * n(1);
  const co2 = s.on ? s.raco2 * (0.92 + 0.18 * occ) + 25 * n(2) : 450 + 300 * occ;
  const daylight = 320 + 1100 * solar;
  const lux = (glareZones.has(z.id) ? 650 + 3600 * solar : daylight) * (l.hour > 6.5 && l.hour < 18.8 ? 1 : 0.15) + 30 * n(3);
  const tvoc = 160 + 140 * occ + 30 * n(4) + (z.floor === '9F' ? 60 : 0);
  return {
    t, temp, sp: 23.5, co2, rh: s.rah - 2 + n(5), occ, people: Math.round(z.seats * occ), lux, tvoc,
    glare: lux > 2000, vavPct: s.on ? clamp(35 + 40 * occ + 60 * short + 10 * solar, 20, 100) : 0,
  };
}

// ---------------------------------------------------------------- meeting rooms
export interface Booking { start: number; end: number; attendees: number }
export interface RoomSample { t: number; co2: number; people: number; vavLs: number; temp: number; booking?: Booking }

export function bookings(roomId: string, day: number): Booking[] {
  const dow = local(day + 12 * HOUR).dow;
  return bookingsFor(roomId, dow).map(([h, m, dur, a]) => ({ start: day + (h * 60 + m) * MIN, end: day + (h * 60 + m + dur) * MIN, attendees: a }));
}

const roomCache = new Map<string, Float32Array[]>();
/** Per-minute CO₂ / airflow / people for a room on one local day (first-order mass balance). */
function roomDay(roomId: string, day: number, whatIfDcv = false) {
  const key = roomId + '@' + day + (whatIfDcv ? ':dcv' : '');
  const hit = roomCache.get(key);
  if (hit) return hit;
  const r = rooms[roomId];
  const bks = bookings(roomId, day);
  const vol = r.areaM2 * 2.7 * 1000; // litres
  const co2 = new Float32Array(1440), ppl = new Float32Array(1440), vav = new Float32Array(1440);
  let c = 460;
  for (let m = 0; m < 1440; m++) {
    const t = day + m * MIN;
    const s = ahuSample(ahus[r.ahu], t);
    const b = bks.find(x => t >= x.start && t < x.end);
    const people = b ? b.attendees : 0;
    const dcv = whatIfDcv || activePlaybook('room-dcv', roomId, t);
    const pre = dcv && bks.some(x => t >= x.start - 15 * MIN && t < x.end);
    let q = s.on ? r.vavMinLs + (people ? 40 : 0) : 0;
    if (dcv && s.on && (b || pre)) q = Math.min(r.vavMaxLs, Math.max(q, 25 * people + 0.6 * r.areaM2 * 1.5 + 20));
    const supplyCo2 = s.on ? s.raco2 * 0.97 : c;
    const gen = people * 0.0055; // L/s CO₂ per person, seated adult
    const dt = 60;
    c = c + (dt / vol) * (q * (supplyCo2 - c) + gen * 1e6) - (s.on ? 0 : (c - 450) * 0.0006 * dt / 60);
    co2[m] = c; ppl[m] = people; vav[m] = q;
  }
  const out = [co2, ppl, vav];
  roomCache.set(key, out);
  if (roomCache.size > 400) roomCache.delete(roomCache.keys().next().value!);
  return out;
}
export const clearRoomCache = () => roomCache.clear();
/** Sensor error added to what the BMS reports (true CO₂ + offset). */
export const co2Offset = (roomId: string, t: number) => (roomId === co2SensorDrift.room && t >= co2SensorDrift.from ? co2SensorDrift.ppm : 0);

/** CO₂ / people / airflow series for a room day at `stepMin`, up to `upto`. Optionally with DCV forced on. */
export function roomSeries(roomId: string, day: number, upto: number, stepMin = 5, whatIfDcv = false) {
  const [co2, ppl, vav] = roomDay(roomId, day, whatIfDcv);
  const out: { t: number; co2: number; people: number; vavLs: number }[] = [];
  for (let m = 0; m < 1440; m += stepMin) { const t = day + m * MIN; if (t > upto) break; out.push({ t, co2: co2[m] + co2Offset(roomId, t), people: ppl[m], vavLs: vav[m] }); }
  return out;
}

export function roomSample(roomId: string, t: number): RoomSample {
  const day = localMidnight(t);
  const [co2, ppl, vav] = roomDay(roomId, day);
  const m = clamp(Math.floor((t - day) / MIN), 0, 1439);
  const r = rooms[roomId];
  const booking = bookings(roomId, day).find(b => t >= b.start && t < b.end);
  const zs = zoneSample(zones[r.zone], t);
  return { t, co2: co2[m] + co2Offset(roomId, t), people: ppl[m], vavLs: vav[m], temp: zs.temp + ppl[m] * 0.08, booking };
}

// ---------------------------------------------------------------- gas detection (P11)
export function gasReading(id: string, t: number) {
  const sc = gasScenario[id];
  const seed = strSeed(id);
  const l = local(t);
  let v = sc.base + sc.amp * (0.5 + 0.5 * smooth(t / MIN, seed));
  if (id.startsWith('B1-GD-0') && gasDetectors.find(g => g.id === id)!.gas === 'CO') v += 14 * Math.exp(-(((l.hour - 9) / 0.8) ** 2)) + 10 * Math.exp(-(((l.hour - 18.5) / 0.8) ** 2));
  const e = sc.event;
  if (e && t >= e.from && (e.to == null || t < e.to + 20 * MIN)) {
    const up = clamp((t - e.from) / (e.rampMin * MIN), 0, 1);
    const down = e.to != null && t > e.to ? Math.exp(-(t - e.to) / (6 * MIN)) : 1;
    v += (e.peak - sc.base) * Math.pow(up, 0.8) * down * (1 + 0.04 * smooth(t / MIN, seed + 3));
  }
  return Math.max(0, v);
}
export const responseOk = (point: string) => !failedResponses.has(point);

// ---------------------------------------------------------------- thermal cameras (P13)
/** Rodent detections for the night ending on local day `day`. */
export function pestCount(camId: string, day: number) {
  const sc = pestScenario[camId];
  if (!sc) return 0;
  const dn = Math.floor(day / DAY);
  if (sc.newFrom != null) return day >= localMidnight(sc.newFrom) ? 1 + Math.floor(rnd(dn, strSeed(camId)) * 3) : 0;
  return Math.max(0, Math.round(sc.base + sc.amp * (rnd(dn, strSeed(camId)) - 0.3)));
}
export function hotspots(camId: string, t: number) {
  return (hotspotScenario[camId] ?? []).map(h => {
    const k = h.rise ? clamp((t - h.rise.from) / (h.rise.days * DAY), 0, 1) : 0;
    const load = 0.8 + 0.2 * Math.sin(((local(t).hour - 6) / 24) * 2 * Math.PI);
    return { label: h.label, tempC: h.base * load + (h.rise ? h.rise.add * k ** 1.3 : 0) + 0.6 * smooth(t / MIN, strSeed(camId + h.label)) };
  });
}

// ---------------------------------------------------------------- occupant complaints (P12)
export interface Complaint { id: string; t: number; floor: string; zone?: string; room?: string; type: 'headache' | 'glare' | 'stuffy' | 'too warm' | 'too cold' | 'eye strain' }

/** Deterministic complaint log for the 14 days before t. */
export function complaints(t: number): Complaint[] {
  const out: Complaint[] = [];
  let k = 0;
  for (let d = 13; d >= 0; d--) {
    const day = localMidnight(t, -d);
    const dow = local(day + 12 * HOUR).dow;
    if (dow === 0 || dow === 6) continue;
    const dn = Math.floor(day / DAY);
    const sunny = cloud(day + 16 * HOUR) < 0.45;
    // 9F west: glare & headaches on sunny afternoons.
    if (sunny) {
      const n = 1 + Math.floor(rnd(dn, 4) * 3);
      for (let i = 0; i < n; i++) {
        const types: Complaint['type'][] = ['headache', 'glare', 'eye strain'];
        out.push({ id: 'C' + ++k, t: day + (15 * 60 + Math.floor(rnd(dn, 10 + i) * 110)) * MIN, floor: '9F', zone: rnd(dn, 20 + i) < 0.6 ? '9F-Z4' : '9F-Z5', type: types[Math.floor(rnd(dn, 30 + i) * 3)] });
      }
    }
    // MR-11A: stuffy / headache after the long afternoon meeting.
    out.push({ id: 'C' + ++k, t: day + (15 * 60 + 35 + Math.floor(rnd(dn, 5) * 20)) * MIN, floor: '11F', room: 'MR-11A', type: rnd(dn, 6) < 0.5 ? 'headache' : 'stuffy' });
    // Background noise across the building.
    if (rnd(dn, 7) < 0.6) {
      const fl = ['3F', '5F', '7F', '12F'][Math.floor(rnd(dn, 8) * 4)];
      const types: Complaint['type'][] = ['too cold', 'too warm', 'headache'];
      out.push({ id: 'C' + ++k, t: day + (10 * 60 + Math.floor(rnd(dn, 9) * 400)) * MIN, floor: fl, zone: fl + '-Z' + Math.floor(rnd(dn, 12) * 6), type: types[Math.floor(rnd(dn, 13) * 3)] });
    }
    // Today: 10F zones get warm after the cooling loss.
    if (d === 0) {
      for (const [z, m] of [['10F-Z0', 11 * 60 + 40], ['10F-Z1', 12 * 60 + 25], ['10F-Z2', 13 * 60 + 50]] as const)
        out.push({ id: 'C' + ++k, t: day + m * MIN, floor: '10F', zone: z, type: 'too warm' });
    }
  }
  return out.filter(c => c.t <= t).sort((a, b) => b.t - a.t);
}

export const T0_ = T0;
export const oatNow = oat;
export const zoneList = () => Object.values(zones);
export const camList = () => thermalCams;
