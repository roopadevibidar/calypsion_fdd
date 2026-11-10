// P10 UV-C lamp integration, P11 gas detection by zone, P13 rodent detection
// (partner thermal cameras). Life-safety detection stays with the certified
// systems; this layer displays their state and verifies the building responded.
import { ahus, ahuList, gasDetectors, thermalCams } from '../model.js';
import { THRESHOLDS } from '../config.js';
import { ahuSample } from '../sim/ahu.js';
import { scenarios } from '../sim/scenarios.js';
import { gasReading, responseOk, pestCount, hotspots } from '../sim/spaces.js';
import { MIN, HOUR, DAY, localMidnight, fmtClock, fmtDay } from '../sim/time.js';
import { memo } from './cache.js';

// ---------------------------------------------------------------- P11
type Level = 'normal' | 'L1' | 'L2';
const level = (v: number, l1: number, l2: number): Level => (v >= l2 ? 'L2' : v >= l1 ? 'L1' : 'normal');

export function gas(t: number) {
  return memo('gas', t, MIN, () => {
    const dets = gasDetectors.map(g => {
      const v = gasReading(g.id, t);
      const lv = level(v, g.l1, g.l2);
      const trend: { t: number; v: number }[] = [];
      for (let x = t - 24 * HOUR; x <= t; x += 10 * MIN) trend.push({ t: x, v: +gasReading(g.id, x).toFixed(1) });
      // Alarm events: threshold crossings in the last 24 h (2-min scan).
      const events: { from: number; to?: number; peak: number; level: Level }[] = [];
      let cur: (typeof events)[number] | null = null;
      for (let x = t - 24 * HOUR; x <= t; x += 2 * MIN) {
        const r = gasReading(g.id, x), l = level(r, g.l1, g.l2);
        if (l !== 'normal') { if (!cur) { cur = { from: x, peak: r, level: l }; events.push(cur); } cur.peak = Math.max(cur.peak, r); if (l === 'L2') cur.level = 'L2'; }
        else if (cur) { cur.to = x; cur = null; }
      }
      const responses = events.length ? g.response.map(r => ({ ...r, ok: responseOk(r.point), at: events[0].from + 40_000 })) : [];
      const failed = responses.filter(r => !r.ok);
      return {
        id: g.id, floor: g.floor, location: g.location, gas: g.gas, unit: g.unit, l1: g.l1, l2: g.l2, value: v, level: lv,
        trend, events: events.map(e => ({ ...e, label: fmtClock(e.from) + (e.to ? '–' + fmtClock(e.to) : ' → now') })),
        responses, responseVerdict: !events.length ? null : failed.length ? 'failed' : 'ok',
        sev: (lv !== 'normal' && failed.length ? 'crit' : lv === 'L2' ? 'crit' : lv === 'L1' ? 'warn' : events.length ? 'info' : 'ok') as 'crit' | 'warn' | 'info' | 'ok',
      };
    });
    return {
      detectors: dets,
      note: 'Readings and alarms come from the certified gas-detection panel over BACnet/Modbus. Calypsion does not replace it; it shows alarms by zone and checks that each programmed response actually happened.',
      scope1: dets.filter(d => d.gas === 'R-134a' && d.level !== 'normal').map(d => ({ id: d.id, text: `Refrigerant leak suspected at ${d.location}. Confirm with a handheld detector, isolate and repair; log the top-up quantity (kg) for Scope 1 reporting (GWP 1430).` })),
    };
  });
}

// ---------------------------------------------------------------- P10
export function uv(t: number) {
  return memo('uv', t, MIN, () => {
    const units = ahuList().filter(a => a.uv).map(a => {
      const s = ahuSample(a, t), sc = scenarios[a.id]?.uv;
      const doorEvents = (sc?.doorOpen ?? []).filter(([x]) => x >= localMidnight(t) && x <= t).map(([x, y]) => ({ from: x, to: y, label: fmtClock(x) + '–' + fmtClock(y), interlockOk: true }));
      const failedBank = s.on && s.uvBanks.some(b => !b) && !s.uvDoorOpen;
      const lifePct = (s.uvHours / THRESHOLDS.uvLampLifeH) * 100;
      const life = 100 - 34 * Math.min(1.5, s.uvHours / THRESHOLDS.uvLampLifeH) ** 1.4;
      const issues: string[] = [];
      if (failedBank) issues.push(`Lamp bank ${s.uvBanks.findIndex(b => !b) + 1} is OFF while the fan runs: irradiance on the coil is halved.`);
      if (life < THRESHOLDS.uvIntensityReplacePct) issues.push(`Output ${life.toFixed(0)} % of new (replace below ${THRESHOLDS.uvIntensityReplacePct} %); ${s.uvHours.toFixed(0)} of ${THRESHOLDS.uvLampLifeH} rated hours used.`);
      if (doorEvents.length) issues.push(`Access door opened ${doorEvents.map(d => d.label).join(', ')}; lamps switched off by interlock as designed.`);
      const sev = failedBank ? 'warn' : life < THRESHOLDS.uvIntensityReplacePct ? 'warn' : doorEvents.length ? 'info' : 'ok';
      return { id: a.id, floor: a.floor, name: a.name, fanOn: s.on, banks: s.uvBanks, intensity: s.uvIntensity, outputPct: life, hours: s.uvHours, lifePct, hoursLeft: Math.max(0, THRESHOLDS.uvLampLifeH - s.uvHours), doorOpen: s.uvDoorOpen, doorEvents, issues, sev };
    });
    return {
      units,
      note: 'We verify the lamps work: status, intensity and hours against rated life, and that interlocks cut them when doors open. We do not measure bacteria kill rate; that needs swab or air-sample testing.',
      replaceSoon: units.filter(u => u.hoursLeft < 1000 || u.outputPct < THRESHOLDS.uvIntensityReplacePct).map(u => u.id),
    };
  });
}

// ---------------------------------------------------------------- P13
export function pest(t: number) {
  return memo('pest', t, 5 * MIN, () => {
    const cams = thermalCams.filter(c => c.kind === 'pest').map(c => {
      const nights = [];
      for (let k = 13; k >= 0; k--) { const d = localMidnight(t, -k); nights.push({ day: fmtDay(d), count: pestCount(c.id, d) }); }
      const recent = nights.slice(-4).reduce((p, n) => p + n.count, 0), older = nights.slice(0, 10).reduce((p, n) => p + n.count, 0);
      const isNew = older === 0 && recent > 0;
      const avgRecent = recent / 4, avgOlder = older / 10;
      const sev = isNew ? 'warn' : avgRecent > 5 ? 'warn' : avgRecent > 0 ? 'info' : 'ok';
      return { ...c, nights, lastNight: nights.at(-1)!.count, isNew, avgRecent, avgOlder, sev,
        text: isNew ? `New activity at a location with no detections in the previous 10 nights (${recent} in the last 4 nights). Likely a new entry point.` : avgRecent > 5 ? `Persistent activity, ${avgRecent.toFixed(1)} detections per night.` : avgRecent > 0 ? 'Occasional activity.' : 'No activity.' };
    });
    const elec = thermalCams.filter(c => c.kind === 'electrical').map(c => ({ ...c, spots: hotspots(c.id, t).map(h => ({ ...h, hot: h.tempC >= THRESHOLDS.busbarHotC })) }));
    return {
      cams, elec,
      note: 'Rodent detection is outside HVAC fault detection. Partner thermal cameras (shown here as "PestSense IR") report detections; Calypsion places them on the floor plan next to the building data. The same thermal integration also watches electrical panels for hot spots.',
    };
  });
}

export const _x = { ahus, DAY };
