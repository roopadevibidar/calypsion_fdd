// Detection tests: every injected scenario must be found, healthy units must
// stay quiet, and the analytics must give physically sensible numbers.
import { describe, it, expect } from 'vitest';
import { now } from './sim/time.js';
import { buildingIssues, evaluateAhu } from './fdd/engine.js';
import { motorHealth, coilHealth, ductLeak } from './analytics/equipment.js';
import { electrical } from './analytics/electrical.js';
import { unitEnergy, baseline } from './analytics/energy.js';
import { roomsIaq, occupancy, comfort } from './analytics/spaces.js';
import { gas, uv, pest } from './analytics/safety.js';
import { PROBLEMS } from './api/problems.js';

const t = now();
const issues = buildingIssues(t);
const has = (p: string, equip?: string) => issues.some(i => i.problem === p && (!equip || i.equip === equip || i.ahu === equip));

describe('original 10F AHU 01 case', () => {
  const ev = evaluateAhu('10F-AHU01', t);
  const rules = ev.faults.map(f => f.rule);
  it('detects the mockup faults', () => {
    for (const r of ['cool', 'vlvsat', 'flt', 'dsp', 'vfd', 'ev', 'chst']) expect(rules).toContain(r);
  });
  it('ranks no-CHW-supply as the top hypothesis', () => {
    expect(ev.hypotheses.cool[0].title).toMatch(/No CHW supply/);
  });
  it('filter fault onset predates today (persists through fan-off nights)', () => {
    const f = ev.faults.find(x => x.rule === 'flt')!;
    expect(t - f.since).toBeGreaterThan(12 * 3600e3);
  });
});

describe('customer problem statements', () => {
  it('P01 motor wear on 7F AHU 02', () => {
    const m = motorHealth('7F-AHU02', t);
    expect(m.residualPct).toBeGreaterThan(10);
    expect(m.vibZone).toBe('C');
    expect(has('P01', '7F-AHU02')).toBe(true);
  });
  it('P02 coil fouling on 5F AHU 01 and drain pan on 9F AHU 02', () => {
    expect(coilHealth('5F-AHU01', t).airSide).not.toBe('clean');
    expect(has('P02', '5F-AHU01')).toBe(true);
    expect(has('P02', '9F-AHU02')).toBe(true);
  });
  it('P03 scaling on 8F AHU 01 with low CHW ΔT', () => {
    const c = coilHealth('8F-AHU01', t);
    expect(c.waterSide).toBe('scaling');
    expect(c.uaLossPct!).toBeGreaterThan(15);
    expect(c.chwDt).toBeLessThan(3.5);
  });
  it('P03 cannot be judged when energy-valve data is frozen', () => {
    expect(coilHealth('10F-AHU01', t).waterSide).toBe('unknown');
  });
  it('P04 duct leak on 6F AHU 02, located on branch B2', () => {
    const d = ductLeak('6F-AHU02', t);
    expect(d.status).toBe('leak');
    expect(d.branches.find(b => b.suspect)?.id).toBe('B2');
  });
  it('P05 common-cause trip on MCC-1/F1, recurring', () => {
    const e = electrical(t);
    const cc = e.clusters.find(c => c.verdict === 'common-cause')!;
    expect(cc.units.sort()).toEqual(['3F-AHU01', '3F-AHU02', '4F-AHU01']);
    expect(cc.commonPanel).toBe('MCC-1/F1');
    expect(cc.recurrence).toBe(2);
    expect(e.clusters.some(c => c.verdict === 'single-unit' && c.units[0] === '2F-AHU02')).toBe(true);
    expect(e.hot.length).toBeGreaterThan(0);
  });
  it('P06 baseline fits well and flags the leaking unit high', () => {
    expect(baseline('11F-AHU02', t).r2).toBeGreaterThan(0.9);
    expect(unitEnergy('6F-AHU02', t).flag).toBe('high');
    expect(unitEnergy('11F-AHU02', t).flag).toBe('ok');
  });
  it('P07 over-booked MR-11A breaches 1,000 ppm', () => {
    const r = roomsIaq(t).find(x => x.id === 'MR-11A')!;
    expect(r.peak).toBeGreaterThan(1000);
    expect(r.overCapacity).toBe(true);
  });
  it('P08 13F flagged as near-vacant with a setback option', () => {
    const f = occupancy(t).floors.find(x => x.floor === '13F')!;
    expect(f.flag).toBe('vacant');
    expect(f.opts.some(o => o.kind === 'setback')).toBe(true);
  });
  it('P10 UV bank failure and end-of-life lamps', () => {
    const u = uv(t).units;
    expect(u.find(x => x.id === '8F-AHU02')!.banks.some(b => !b)).toBe(true);
    expect(u.find(x => x.id === '9F-AHU01')!.outputPct).toBeLessThan(70);
  });
  it('P11 refrigerant alarm with a failed exhaust response', () => {
    const d = gas(t).detectors.find(x => x.id === 'B1-GD-02')!;
    expect(d.level).not.toBe('normal');
    expect(d.responseVerdict).toBe('failed');
  });
  it('P12 glare is the leading factor behind complaints', () => {
    const c = comfort(t);
    expect(c.factors[0].factor).toBe('glare');
    expect(c.factors[0].lift).toBeGreaterThan(2);
  });
  it('P13 new rodent activity location', () => {
    expect(pest(t).cams.find(c => c.id === 'TC-6F-01')!.isNew).toBe(true);
  });
  it('every problem statement except P09 (a report) has a live finding', () => {
    for (const p of PROBLEMS.filter(x => x.id !== 'P09')) expect(issues.some(i => i.problem === p.id), p.id).toBe(true);
  });
});

describe('no false positives on healthy units', () => {
  for (const id of ['11F-AHU02', '5F-AHU02', '12F-AHU02']) {
    it(id, () => {
      const real = evaluateAhu(id, t).faults.filter(f => f.sev !== 'info' && f.sev !== 'data' && f.rule !== 'uv');
      expect(real.map(f => f.rule)).toEqual([]);
    });
  }
});
