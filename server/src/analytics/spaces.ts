// P07 CO₂ in congested rooms, P08 occupancy-based operation,
// P12 glare and headache complaint correlation.
import { rooms, zones, ahus, floors, ahuList } from '../model.js';
import { SITE, THRESHOLDS } from '../config.js';
import { MIN, HOUR, DAY, localMidnight, fmtClock, fmtDay, local } from '../sim/time.js';
import { roomSeries, roomSample, bookings, zoneSample, complaints, Complaint } from '../sim/spaces.js';
import { ahuSample } from '../sim/ahu.js';
import { oat } from '../sim/env.js';
import { playbooks } from '../sim/overrides.js';
import { memo } from './cache.js';
import { avg, rnd, clamp } from '../sim/noise.js';

// ---------------------------------------------------------------- P07
export function roomsIaq(t: number) {
  return memo('roomsIaq', t, MIN, () => {
    const day = localMidnight(t);
    return Object.values(rooms).map(r => {
      const series = roomSeries(r.id, day, t, 10);
      const whatIf = roomSeries(r.id, day, day + DAY, 10, true);
      const bks = bookings(r.id, day);
      const now = roomSample(r.id, t);
      const peak = Math.max(now.co2, series.reduce((m, p) => Math.max(m, p.co2), 0));
      const minsOver = series.filter(p => p.co2 > THRESHOLDS.co2WarnPpm).length * 10;
      const maxPeople = Math.max(0, ...bks.map(b => b.attendees));
      const oaFrac = 0.04 + 0.52 * (ahuSample(ahus[r.ahu], t).fadFb || 30) / 100;
      const vbz = 2.5 * maxPeople + 0.3 * r.areaM2, voz = vbz / 0.8, supplyNeeded = voz / oaFrac;
      const dcv = playbooks.find(p => p.kind === 'room-dcv' && p.target === r.id);
      const ahuToday = [];
      for (let x = day + 9 * HOUR; x <= Math.min(t, day + 18 * HOUR); x += HOUR) { const s = ahuSample(ahus[r.ahu], x); if (s.on) ahuToday.push(s.fadFb); }
      const faClosed = ahuToday.length > 0 && avg(ahuToday) < 10;
      const status = peak >= THRESHOLDS.co2CritPpm ? 'crit' : peak >= THRESHOLDS.co2WarnPpm ? 'warn' : 'ok';
      const whatIfPeak = whatIf.filter(p => p.t <= t).reduce((m, p) => Math.max(m, p.co2), 0);
      return {
        id: r.id, floor: r.floor, ahu: r.ahu, seats: r.seats, areaM2: r.areaM2, vavMinLs: r.vavMinLs, vavMaxLs: r.vavMaxLs,
        co2Now: now.co2, peopleNow: now.people, vavNow: now.vavLs, inMeeting: !!now.booking,
        peak, minsOver, status, overCapacity: maxPeople > r.seats, maxPeople,
        bookings: bks.map(b => ({ ...b, label: fmtClock(b.start) + '–' + fmtClock(b.end) })),
        series: series.map(p => ({ t: p.t, co2: Math.round(p.co2), people: p.people })),
        whatIf: status === 'ok' ? [] : whatIf.filter(p => p.t <= t).map(p => ({ t: p.t, co2: Math.round(p.co2) })), whatIfPeak,
        needLs: Math.round(supplyNeeded), oaNeedLs: Math.round(voz),
        cause: faClosed ? `${ahus[r.ahu].floor} ${ahus[r.ahu].name} fresh-air damper is closed, so supply air carries no outdoor air` : maxPeople > r.seats ? `Booked over capacity (${maxPeople} people, ${r.seats} seats)` : peak >= THRESHOLDS.co2WarnPpm ? 'Ventilation at VAV minimum while occupied' : null,
        recommendation: status === 'ok' ? null
          : faClosed ? `Fix the fresh-air damper on ${ahus[r.ahu].floor} ${ahus[r.ahu].name} first: with it closed, raising room airflow only recirculates stale air.`
          : `Peak ${Math.round(peak)} ppm with ${maxPeople} people in a ${r.seats}-seat room. ASHRAE 62.1 needs ${Math.round(voz)} L/s outdoor air, about ${Math.round(supplyNeeded)} L/s supply at this AHU's fresh-air fraction; the VAV minimum is ${r.vavMinLs} L/s. Link the VAV to the booking calendar: raise the minimum while booked and pre-purge 15 min before each meeting.`,
        playbook: dcv ? { id: dcv.id, from: dcv.from } : null,
      };
    }).sort((a, b) => b.peak - a.peak);
  });
}

// ---------------------------------------------------------------- P08
export function occupancy(t: number) {
  return memo('occupancy', t, 2 * MIN, () => {
    const office = floors.filter(f => f.idx >= 2 && f.idx <= 14);
    const rows = office.map(f => {
      const seats = f.zones.reduce((p, z) => p + zones[z].seats, 0);
      let emptyRunH = 0, emptyKwh = 0, runH = 0, kwhWeek = 0, kwhAhu2 = 0, occSum = 0, occN = 0, morningKwh = 0;
      const hourly: { h: number; occPct: number; ahusOn: number }[] = [];
      for (let d = 6; d >= 0; d--) {
        const day = localMidnight(t, -d);
        for (let h = 0; h < 24; h++) {
          const x = day + h * HOUR + 30 * MIN;
          if (x > t) break;
          const people = f.zones.reduce((p, z) => p + zoneSample(zones[z], x).people, 0);
          const occPct = people / seats * 100;
          const ss = f.ahus.map(id => ahuSample(ahus[id], x));
          const on = ss.filter(s => s.on).length, kw = ss.reduce((p, s) => p + s.totalKw, 0);
          if (on) { runH++; occSum += occPct; occN++; }
          kwhWeek += kw; kwhAhu2 += ss[1]?.totalKw ?? 0;
          if (on && occPct < 15) { emptyRunH++; emptyKwh += kw; }
          if (on && local(x).hour < 8.5) morningKwh += kw;
          if (d === 0) hourly.push({ h, occPct, ahusOn: on });
        }
      }
      const avgOcc = occN ? occSum / occN : 0;
      const peakToday = Math.max(0, ...hourly.map(h => h.occPct));
      const scale = 52; // weekly totals → annual
      const opts = [
        { kind: 'setback' as const, title: 'Low-occupancy setback', applies: peakToday < 25,
          text: `Run only AHU 01 and let it carry the floor while occupancy stays under 25 %. AHU 02 off; zones on the south side served at reduced airflow.`,
          kwhYear: kwhAhu2 * 0.85 * scale },
        { kind: 'optimal-start' as const, title: 'Optimal start', applies: true,
          text: `Start units from outdoor temperature instead of a fixed 07:00 (later start on cool mornings). Saves pre-occupancy run time.`,
          kwhYear: morningKwh * 0.35 * scale },
        { kind: 'dcv' as const, title: 'CO₂-based fresh-air reset', applies: avgOcc < 60,
          text: `Close fresh-air dampers toward the code minimum when CO₂ is low, cutting outdoor-air cooling load.`,
          kwhYear: kwhWeek * 0.05 * scale },
      ].filter(o => o.applies).map(o => {
        const pb = playbooks.find(p => p.kind === o.kind && p.target === f.id);
        return { kind: o.kind, title: o.title, text: o.text, kwhYear: Math.round(o.kwhYear), costYear: Math.round(o.kwhYear * SITE.tariffPerKwh), tco2eYear: o.kwhYear * SITE.gridEfKgPerKwh / 1000, active: !!pb, playbookId: pb?.id ?? null };
      });
      return {
        floor: f.id, seats, avgOccPct: avgOcc, peakTodayPct: peakToday, runH, emptyRunH, emptyKwh,
        emptySharePct: runH ? emptyRunH / runH * 100 : 0, hourly, opts,
        flag: peakToday < 25 ? 'vacant' : emptyRunH / Math.max(runH, 1) > 0.3 ? 'over-run' : 'ok',
      };
    });
    const totalEmptyKwh = rows.reduce((p, r) => p + r.emptyKwh, 0);
    return { floors: rows, totalEmptyKwhWeek: totalEmptyKwh, tariff: SITE.tariffPerKwh, currency: SITE.currency,
      sources: ['Zone people-counting sensors (PIR + desk occupancy)', 'Access-control turnstile counts', 'Wi-Fi association counts', 'Room booking calendar'] };
  });
}

// ---------------------------------------------------------------- P12
type Factor = 'glare' | 'co2' | 'temp' | 'humidity' | 'tvoc';
const FACTOR_LABEL: Record<Factor, string> = { glare: 'Glare (desk lux > 2,000)', co2: 'CO₂ > 1,000 ppm', temp: 'Temperature outside 21–26 °C', humidity: 'Humidity > 65 %RH', tvoc: 'TVOC > 500 µg/m³' };

function conditions(c: { t: number; zone?: string; room?: string }) {
  if (c.room) {
    const r = roomSample(c.room, c.t), z = zoneSample(zones[rooms[c.room].zone], c.t);
    return { lux: 500, co2: r.co2, temp: r.temp, rh: z.rh, tvoc: z.tvoc + r.people * 15 };
  }
  const z = zoneSample(zones[c.zone!], c.t);
  return { lux: z.lux, co2: z.co2, temp: z.temp, rh: z.rh, tvoc: z.tvoc };
}
function factors(x: ReturnType<typeof conditions>): Factor[] {
  const f: Factor[] = [];
  if (x.lux > THRESHOLDS.glareLux) f.push('glare');
  if (x.co2 > THRESHOLDS.co2WarnPpm) f.push('co2');
  if (x.temp > 26 || x.temp < 21) f.push('temp');
  if (x.rh > 65) f.push('humidity');
  if (x.tvoc > 500) f.push('tvoc');
  return f;
}

export function comfort(t: number) {
  return memo('comfort', t, 5 * MIN, () => {
    const log = complaints(t).map(c => {
      const x = conditions(c);
      return { ...c, when: fmtDay(c.t) + ' ' + fmtClock(c.t), where: c.room ?? zones[c.zone!].label + ' · ' + c.floor, cond: { lux: Math.round(x.lux), co2: Math.round(x.co2), temp: +x.temp.toFixed(1), rh: Math.round(x.rh), tvoc: Math.round(x.tvoc) }, factors: factors(x) };
    });
    // Baseline prevalence: random occupied zone/room moments over the same 14 days.
    const zl = Object.values(zones).filter(z => z.floor !== '13F'), rl = Object.values(rooms);
    let n = 0; const prev: Record<Factor, number> = { glare: 0, co2: 0, temp: 0, humidity: 0, tvoc: 0 };
    for (let i = 0; i < 260; i++) {
      const day = localMidnight(t, -Math.floor(rnd(i, 1) * 14));
      if ([0, 6].includes(local(day + 12 * HOUR).dow)) continue;
      const x = day + (9 * 60 + Math.floor(rnd(i, 2) * 540)) * MIN;
      if (x > t) continue;
      const useRoom = rnd(i, 3) < 0.15;
      const c = useRoom ? { t: x, room: rl[Math.floor(rnd(i, 4) * rl.length)].id } : { t: x, zone: zl[Math.floor(rnd(i, 5) * zl.length)].id };
      factors(conditions(c)).forEach(f => prev[f]++); n++;
    }
    const fs = (Object.keys(FACTOR_LABEL) as Factor[]).map(f => {
      const inC = log.filter(c => c.factors.includes(f)).length;
      const share = log.length ? inC / log.length : 0, base = n ? prev[f] / n : 0;
      return { factor: f, label: FACTOR_LABEL[f], complaints: inC, sharePct: share * 100, basePct: base * 100, lift: base > 0 ? share / base : inC ? 99 : 0 };
    }).sort((a, b) => b.complaints - a.complaints);
    const byLoc = new Map<string, typeof log>();
    log.forEach(c => { const k = c.where; byLoc.set(k, [...(byLoc.get(k) ?? []), c]); });
    const clusters = [...byLoc.entries()].map(([where, cs]) => {
      const types = new Map<string, number>(); cs.forEach(c => types.set(c.type, (types.get(c.type) ?? 0) + 1));
      const fac = new Map<string, number>(); cs.forEach(c => c.factors.forEach(f => fac.set(f, (fac.get(f) ?? 0) + 1)));
      const topF = [...fac.entries()].sort((a, b) => b[1] - a[1])[0];
      const hours = cs.map(c => local(c.t).hour);
      return { where, floor: cs[0].floor, zone: cs[0].zone ?? null, room: cs[0].room ?? null, count: cs.length, types: Object.fromEntries(types), topFactor: topF ? topF[0] as Factor : null, topFactorShare: topF ? topF[1] / cs.length * 100 : 0, window: fmtH(Math.min(...hours)) + '–' + fmtH(Math.max(...hours)) };
    }).sort((a, b) => b.count - a.count);
    const recs = [
      { factor: 'glare', title: 'Automate west-façade blinds', text: 'Link motorised blinds to desk lux / sun position (KNX or DALI-2 blind controllers) to close when desk illuminance exceeds 2,000 lx. Add daylight-linked dimming so lights drop when blinds are open.', integration: 'Lighting & blinds control (DALI-2 / KNX)' },
      { factor: 'glare', title: 'Measure glare properly', text: 'Desk lux is a proxy. A vertical-illuminance sensor at eye height, or an HDR luminance camera for one week, gives Daylight Glare Probability (DGP) for the worst desks.', integration: 'Vertical-illuminance sensors' },
      { factor: 'co2', title: 'Booking-linked ventilation for meeting rooms', text: 'See CO₂ in meeting rooms: raise VAV minimums while booked and pre-purge before meetings.', integration: 'Room booking calendar (Exchange / Google)' },
      { factor: 'flicker', title: 'Check lighting flicker on complaint floors', text: 'Headaches and eye strain can come from LED driver flicker, which the BMS cannot see. A one-off flicker-meter survey of 9F rules it in or out.', integration: 'Survey only' },
    ];
    return { complaints: log, factors: fs, clusters, recs, baselineSamples: n };
  });
}
const fmtH = (h: number) => String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor((h % 1) * 60)).padStart(2, '0');

/** Zone overlays for the floor plate (temp / CO₂ / occupancy / lux). */
export function floorZones(floor: string, t: number) {
  const f = floors.find(x => x.id === floor)!;
  return f.zones.map(id => {
    const z = zones[id], s = zoneSample(z, t);
    return { id, label: z.label, ahu: z.ahu, rect: z.rect, side: z.side, temp: s.temp, co2: s.co2, occPct: s.occ * 100, people: s.people, lux: s.lux, glare: s.glare, tvoc: s.tvoc };
  });
}

export const _u = { avg, clamp, oat, DAY, ahuList };
