// Rule engine: evaluates sample rules over a 24-hour window with persistence
// timers, finds onset, and merges in analytics-derived faults and building-level
// issues from the problem-statement modules into one ranked issue list.
import { ahus, ahuList, Ahu, rooms, floors } from '../model.js';
import { THRESHOLDS } from '../config.js';
import { ahuSample, AhuSample, pointQuality } from '../sim/ahu.js';
import { MIN, HOUR, DAY, fmtSince, fmtClock } from '../sim/time.js';
import { SAMPLE_RULES, SampleRule, Sev, Comp, Hypothesis, LANE_ORDER } from './rules.js';
import { memo } from '../analytics/cache.js';
import { motorHealth, coilHealth, ductLeak } from '../analytics/equipment.js';
import { unitEnergy } from '../analytics/energy.js';
import { electrical } from '../analytics/electrical.js';
import { roomsIaq, occupancy, comfort } from '../analytics/spaces.js';
import { gas, uv, pest } from '../analytics/safety.js';
import { plantFindings } from '../analytics/plant.js';
import { siteFindings } from '../analytics/site.js';

export type Category = 'Equipment' | 'Electrical' | 'Energy' | 'Comfort & IAQ' | 'Safety' | 'Data' | 'Plant' | 'Water';

export interface Fault {
  id: string; rule: string; problem?: string; category: Category; sev: Sev | 'ok';
  title: string; line: string; impact?: string; next?: string;
  since: number; sinceLabel: string;
  floor: string; equip: string; equipLabel: string; ahu?: string;
  comps: Comp[]; points: string[];
  link: string; // web route
}

export interface Lane { id: string; name: string; rule: string; sev: Sev; problem?: string; segs: [number, number][]; onset: string | null; active: boolean; comps: Comp[] }

const STEP = 2 * MIN;
const SEV_RANK: Record<string, number> = { crit: 4, warn: 3, data: 2, info: 1, ok: 0 };

function window24(a: Ahu, t: number): AhuSample[] {
  return memo(`win:${a.id}`, t, MIN, () => {
    const out: AhuSample[] = [];
    const t1 = Math.floor(t / STEP) * STEP;
    for (let x = t1 - DAY; x <= t1; x += STEP) out.push(ahuSample(a, x));
    out.push(ahuSample(a, t));
    return out;
  });
}

function onsetBefore(a: Ahu, r: SampleRule, from: number): number {
  let x = from;
  for (let k = 0; k < 30 * 48; k++) {
    const y = x - 30 * MIN;
    const sy = ahuSample(a, y);
    if (r.holdWhenOff && !sy.on) { x = y; continue; }
    if (!r.cond(sy, a)) {
      // Scan forward inside this half hour for a finer onset.
      for (let z = y; z <= x; z += 2 * MIN) { const sz = ahuSample(a, z); if ((!r.holdWhenOff || sz.on) && r.cond(sz, a)) return z; }
      return x;
    }
    x = y;
  }
  return x;
}

export interface AhuEval { lanes: Lane[]; faults: Fault[]; hypotheses: Record<string, Hypothesis[]>; checks: Record<string, string[]> }

export function evaluateAhu(id: string, t: number): AhuEval {
  return memo(`eval:${id}`, t, MIN, () => {
    const a = ahus[id];
    const win = window24(a, t);
    const lanes: Lane[] = [], faults: Fault[] = [];
    const hyps: Record<string, Hypothesis[]> = {}, checks: Record<string, string[]> = {};
    const now = win[win.length - 1];
    for (const r of SAMPLE_RULES) {
      if (r.applies && !r.applies(a)) continue;
      const segs: [number, number][] = [];
      let runStart: number | null = null;
      const close = (end: number) => { if (runStart != null && end - runStart >= r.persistMin * MIN) segs.push([runStart + r.persistMin * MIN, end]); runStart = null; };
      for (const s of win) { if (r.holdWhenOff && !s.on) continue; if (r.cond(s, a)) { if (runStart == null) runStart = s.t; } else close(s.t); }
      const active = runStart != null && now.t - runStart >= r.persistMin * MIN;
      if (runStart != null) close(now.t);
      const shown = segs.length > 0 || ['cool', 'chwflow', 'vlvsat', 'flt', 'dsp', 'vfd'].includes(r.id);
      let onsetT: number | null = null;
      if (active) {
        const start = segs[segs.length - 1][0] - r.persistMin * MIN;
        onsetT = start <= win[0].t + STEP ? onsetBefore(a, r, start) : segs[segs.length - 1][0];
      } else if (segs.length) onsetT = segs[segs.length - 1][0];
      if (shown) lanes.push({ id: r.id, name: r.lane, rule: r.rule, sev: r.sev, problem: r.problem, segs, onset: onsetT ? fmtSince(onsetT, t) : null, active, comps: r.comps });
      if (active && onsetT) {
        const ls = r.holdWhenOff && !now.on ? ([...win].reverse().find(x => x.on) ?? now) : now;
        faults.push({
          id: `${id}:${r.id}`, rule: r.id, problem: r.problem, category: r.id === 'trip' ? 'Electrical' : 'Equipment', sev: r.sev,
          title: r.title, line: r.line(ls, a), impact: r.impact?.(ls, a), next: r.next,
          since: onsetT, sinceLabel: fmtSince(onsetT, t), floor: a.floor, equip: id, equipLabel: a.floor + ' ' + a.name, ahu: id,
          comps: r.comps, points: r.points, link: `/ahu/${id}/diagnose?f=${r.id}`,
        });
        if (r.hypotheses) hyps[r.id] = r.hypotheses(ls, a);
        if (r.checks) checks[r.id] = r.checks;
      }
    }
    lanes.sort((x, y) => LANE_ORDER.indexOf(x.id) - LANE_ORDER.indexOf(y.id));

    // Data-quality faults.
    const evq = pointQuality(id, 'CHWF');
    if (evq === 'stuck') {
      lanes.push({ id: 'dq', name: 'Data plausibility', rule: 'EV_* frozen at 0.0 · points unmapped', sev: 'data', segs: [[win[0].t, now.t]], onset: '> 24 h', active: true, comps: ['coil'] });
      faults.push(mk(a, 'ev', 'Energy-valve points frozen at 0.0', 'Flow, kW, CHWST, CHWRT and ΔT read 0.0, even while cooling worked', 'data', ['coil'], ['CHWF', 'CHWT', 'CHWI', 'CHWO', 'CHWD'], t - 3 * DAY, t, 'Data', undefined, 'Re-map energy-valve objects; check BACnet instance numbers'));
    }
    if (pointQuality(id, 'CH_ST') === 'missing') faults.push(mk(a, 'chst', 'Chiller status not mapped', 'No chiller or CHW pump point for this riser in the BACnet object list', 'data', ['coil'], ['CH_ST'], t - 30 * DAY, t, 'Data', undefined, 'Add plant points to the integration'));
    if (pointQuality(id, 'OAT') === 'missing') faults.push(mk(a, 'oat', 'Outdoor air temp point not mapped', 'Economiser logic locked out; energy model uses the site weather station', 'data', ['fa'], ['OAT'], t - 30 * DAY, t, 'Data', undefined, 'Map OAT from the roof weather station'));

    // Analytics-derived faults (problem statements).
    const m = motorHealth(id, t);
    if (m.residualPct >= THRESHOLDS.motorResidualWarnPct) {
      const first = m.trend.find(x => (x.residualPct ?? 0) >= THRESHOLDS.motorResidualWarnPct);
      faults.push(mk(a, 'motor', 'Fan motor drawing excess power', `${m.residualPct.toFixed(0)} % above the fan affinity curve · vibration ${m.vib.toFixed(1)} mm/s (zone ${m.vibZone})`, m.vibZone === 'D' ? 'crit' : 'warn', ['fan'], ['KW', 'VFDF', 'VIB', 'BRG'], first ? dayToT(first.day, t) : t - DAY, t, 'Equipment', 'P01', m.action, m.diagnosis, 'analyse'));
    }
    const c = coilHealth(id, t);
    if (c.airSide !== 'clean') {
      const first = c.dpTrend.find(x => (x.ratio ?? 0) >= THRESHOLDS.coilDpRatioWarn);
      faults.push(mk(a, 'coilair', 'Coil fouled on the air side', `Coil ΔP ${c.dpRatio.toFixed(2)}× clean at the same airflow`, 'warn', ['coil'], ['COILDP', 'FLOW'], first ? dayToT(first.day, t) : t - 7 * DAY, t, 'Equipment', 'P02', 'Clean coil fins; check filter bypass', c.diagnosis[0], 'analyse'));
    }
    if (c.waterSide === 'scaling') {
      const ref = c.uaRef ?? 1;
      const first = c.uaTrend.find(x => x.ua != null && (1 - x.ua / ref) * 100 >= THRESHOLDS.uaLossWarnPct);
      faults.push(mk(a, 'scaling', 'CHW coil scaling (water side)', `UA ${c.uaLossPct!.toFixed(0)} % below reference · CHW ΔT ${c.chwDt.toFixed(1)} K vs 5.5 K design`, 'warn', ['coil'], ['CHWF', 'CHWI', 'CHWO', 'SAT'], first ? dayToT(first.day, t) : t - 30 * DAY, t, 'Equipment', 'P03', 'Descale coil; review water treatment', c.diagnosis.find(d => d.includes('UA')), 'analyse'));
    }
    const d = ductLeak(id, t);
    if (d.status === 'leak') {
      const first = d.trend.find(x => (x.leakPct ?? 0) >= THRESHOLDS.leakageWarnPct);
      faults.push(mk(a, 'leak', 'Duct air leakage', `${d.leakPct.toFixed(0)} % of supply air not reaching VAV boxes · suspect branch ${d.branches.find(b => b.suspect)?.label}`, 'warn', ['duct'], ['FLOW', 'VAVSUM', 'DSP'], first ? dayToT(first.day, t) : t - 7 * DAY, t, 'Equipment', 'P04', 'Smoke/pressure test the suspect branch; seal joints', d.diagnosis, 'analyse'));
    }
    const e = unitEnergy(id, t);
    if (e.flag !== 'ok') {
      faults.push(mk(a, 'energy', e.flag === 'high' ? 'Energy above expected' : 'Energy below expected', `Last 7 days ${e.devPct >= 0 ? '+' : ''}${e.devPct.toFixed(0)} % vs model (fan ${e.fanDevPct >= 0 ? '+' : ''}${e.fanDevPct.toFixed(0)} %, cooling ${e.coolDevPct >= 0 ? '+' : ''}${e.coolDevPct.toFixed(0)} %)`, 'info', ['fan', 'coil'], ['KW', 'CHWT'], t - 7 * DAY, t, 'Energy', 'P06', e.flag === 'high' ? 'Fix the active faults on this unit; see Energy' : 'Low use with faults usually means the unit is not delivering (e.g. no cooling)', undefined, 'analyse'));
    }
    faults.sort((x, y) => SEV_RANK[y.sev] - SEV_RANK[x.sev] || x.since - y.since);
    return { lanes, faults, hypotheses: hyps, checks };
  });
}

const dayToT = (label: string, t: number) => {
  // label like '24 Oct'; find the matching day within the last 200 days.
  for (let k = 0; k < 200; k++) { const x = t - k * DAY; if (fmtSince(x, t + DAY * 2) === label) return x; }
  return t - DAY;
};

function mk(a: Ahu, rule: string, title: string, line: string, sev: Sev, comps: Comp[], points: string[], since: number, t: number, category: Category, problem?: string, next?: string, impact?: string, tab = 'diagnose'): Fault {
  return { id: `${a.id}:${rule}`, rule, problem, category, sev, title, line, impact, next, since, sinceLabel: since <= t - 3 * DAY && rule === 'ev' ? '> 24 h' : fmtSince(since, t), floor: a.floor, equip: a.id, equipLabel: a.floor + ' ' + a.name, ahu: a.id, comps, points, link: `/ahu/${a.id}/${tab}?f=${rule}` };
}

// ---------------------------------------------------------------- building-level issues
export function buildingIssues(t: number): Fault[] {
  return memo('issues', t, MIN, () => {
    const out: Fault[] = [];
    for (const a of ahuList()) out.push(...evaluateAhu(a.id, t).faults);
    const B = (id: string, f: Omit<Fault, 'id' | 'sinceLabel' | 'comps' | 'points'> & { comps?: Comp[]; points?: string[] }): Fault => ({ ...f, id, sinceLabel: fmtSince(f.since, t), comps: f.comps ?? [], points: f.points ?? [] });

    const el = electrical(t);
    const cc = el.clusters.find(c => c.verdict === 'common-cause' && t - c.at < 2 * DAY);
    if (cc) out.push(B('elec:' + cc.id, { rule: 'tripcluster', problem: 'P05', category: 'Electrical', sev: 'crit', title: 'Common-cause power trip', line: `${cc.units.length} drives tripped together on ${cc.commonPanel ?? cc.parent} (${cc.code} ${cc.text}) · ${cc.recurrence}× in 30 days`, impact: el.findings[0], next: el.actions[1], since: cc.at, floor: 'B1', equip: cc.commonPanel ?? 'MSB', equipLabel: cc.commonPanel ?? 'MSB', link: '/electrical' }));
    for (const h of el.hot) out.push(B('hot:' + h.cam + h.label, { rule: 'hotspot', problem: 'P05', category: 'Electrical', sev: 'warn', title: 'Electrical hot spot', line: `${h.label} at ${h.tempC.toFixed(0)} °C (limit ${THRESHOLDS.busbarHotC} °C)`, next: 'Thermographic inspection and re-torque', since: t - 6 * DAY, floor: 'B1', equip: h.cam, equipLabel: 'MCC-1', link: '/electrical' }));

    for (const g of gas(t).detectors) {
      if (g.sev === 'ok' || g.sev === 'info') continue;
      const failed = g.responses.filter(r => !r.ok);
      out.push(B('gas:' + g.id, { rule: 'gas', problem: 'P11', category: 'Safety', sev: g.sev, title: `${g.gas} ${g.level} alarm`, line: `${g.location}: ${g.value.toFixed(0)} ${g.unit}${failed.length ? ` · response FAILED: ${failed[0].action}` : ' · response verified'}`, next: failed.length ? `Start ${failed[0].point.split('.')[0]} manually; find and isolate the leak` : 'Find and isolate the leak', since: g.events[0]?.from ?? t, floor: g.floor, equip: g.id, equipLabel: g.id, link: '/safety#gas' }));
    }
    for (const u of uv(t).units) if (u.sev === 'warn' && !(u.fanOn && u.banks.some(b => !b))) out.push(B('uv:' + u.id, { rule: 'uv', problem: 'P10', category: 'Safety', sev: 'warn', title: 'UV-C lamps near end of life', line: u.issues[0], next: 'Replace lamps', since: t - DAY, floor: u.floor, equip: u.id, equipLabel: u.floor + ' ' + u.name, ahu: u.id, comps: ['uv'], link: '/safety#uv' }));
    for (const c of pest(t).cams) if (c.sev === 'warn') out.push(B('pest:' + c.id, { rule: 'pest', problem: 'P13', category: 'Safety', sev: c.isNew ? 'warn' : 'info', title: c.isNew ? 'Rodent activity at a new location' : 'Persistent rodent activity', line: `${c.location}: ${c.text}`, next: 'Pest contractor inspection; seal entry points', since: t - 4 * DAY, floor: c.floor, equip: c.id, equipLabel: c.id, link: '/safety#pest' }));

    for (const r of roomsIaq(t)) if (r.status !== 'ok') out.push(B('co2:' + r.id, { rule: 'co2room', problem: 'P07', category: 'Comfort & IAQ', sev: r.status === 'crit' ? 'warn' : 'info', title: 'CO₂ high in meeting room', line: `${r.id}: peak ${Math.round(r.peak)} ppm today · ${r.minsOver} min above 1,000 ppm · ${r.cause ?? ''}`, next: 'Booking-linked ventilation (DCV)', since: t - 6 * HOUR, floor: r.floor, equip: r.id, equipLabel: r.id, link: '/comfort#co2' }));
    for (const f of occupancy(t).floors) if (f.flag === 'vacant') out.push(B('occ:' + f.floor, { rule: 'vacant', problem: 'P08', category: 'Energy', sev: 'info', title: 'Conditioning a near-empty floor', line: `${f.floor}: peak occupancy ${f.peakTodayPct.toFixed(0)} % today; both units on full schedule (${f.emptyRunH} h this week under 15 %)`, next: 'Apply low-occupancy setback', since: t - 7 * DAY, floor: f.floor, equip: f.floor, equipLabel: f.floor, link: '/comfort#occupancy' }));
    const cf = comfort(t).clusters.find(c => c.topFactor === 'glare' && c.count >= 3);
    if (cf) out.push(B('glare:' + cf.where, { rule: 'glare', problem: 'P12', category: 'Comfort & IAQ', sev: 'info', title: 'Glare linked to headache complaints', line: `${cf.where}: ${cf.count} complaints in 14 days, ${cf.topFactorShare.toFixed(0)} % with desk lux > 2,000 (${cf.window})`, next: 'Automate west-façade blinds', since: t - 14 * DAY, floor: cf.floor, equip: cf.zone ?? cf.where, equipLabel: cf.where, link: '/comfort#complaints' }));

    for (const f of plantFindings(t)) {
      const water = f.problem === 'S01' || f.problem === 'S02';
      out.push(B(f.id, { rule: f.id.split(':')[0], problem: f.problem, category: water ? 'Water' : f.problem === 'S07' ? 'Safety' : 'Plant', sev: f.sev as Sev, title: f.title, line: f.line, impact: f.detail, next: f.next, since: f.since, floor: f.floor, equip: f.equip, equipLabel: f.equip.replace(/^(\d+F)-AHU0/, '$1 AHU 0'), ahu: f.problem === 'S01' ? f.equip : undefined, comps: f.problem === 'S01' ? ['coil'] : [], link: (water ? '/safety#' : '/plant#') + f.anchor }));
    }

    for (const f of siteFindings(t)) out.push(B(f.id, { rule: f.id.split(':')[0], problem: f.problem, category: f.category, sev: f.sev, title: f.title, line: f.line, impact: f.detail || undefined, next: f.next, since: f.since, floor: f.floor, equip: f.equip, equipLabel: f.equip, link: f.link }));

    out.sort((x, y) => SEV_RANK[y.sev] - SEV_RANK[x.sev] || y.since - x.since);
    return out;
  });
}

export function summary(t: number) {
  const is = buildingIssues(t);
  const c = { crit: 0, warn: 0, data: 0, info: 0 } as Record<string, number>;
  is.forEach(i => c[i.sev]++);
  return c;
}

export function floorStatus(floor: string, t: number) {
  const is = buildingIssues(t).filter(i => i.floor === floor && i.sev !== 'info');
  return is.reduce((m, i) => (SEV_RANK[i.sev] > SEV_RANK[m] ? i.sev : m), 'ok' as string);
}

export const _r = { rooms, floors, fmtClock };
