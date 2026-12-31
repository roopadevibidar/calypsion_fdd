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
import { plantFindings, leaksView, weatherView } from './analytics/plant.js';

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
    for (const p of PROBLEMS.filter(x => x.id !== 'P09' && x.tier !== 'S')) expect(issues.some(i => i.problem === p.id), p.id).toBe(true);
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

describe('site-walk findings (photos)', () => {
  const pf = plantFindings(t);
  const f = (p: string, equip: string) => pf.find(x => x.problem === p && x.equip === equip);
  it('S01 condensation at the 5F AHU 02 energy valve is told apart from pipe leaks', () => {
    const s = leaksView(t).sensors.find(x => x.id === 'WLD 31')!;
    expect(s.cause).toBe('condensation');
    expect(s.dpMargin!).toBeGreaterThan(3);
  });
  it('S02 leak sensors: continuous leak, usage overflow and cable break', () => {
    const by = Object.fromEntries(leaksView(t).sensors.map(x => [x.id, x.cause]));
    expect(by['WLD 02']).toBe('continuous');
    expect(by['WLD 15']).toBe('usage');
    expect(by['WLD 27']).toBe('cable');
    expect(Object.values(by).filter(c => c !== 'none').length).toBe(4);
  });
  it('S03 fouled tower and passing make-up valve', () => {
    expect(f('S03', 'CT-03')).toBeTruthy();
    expect(pf.some(x => x.id === 'ctmk:CT-04')).toBe(true);
    expect(pf.some(x => x.problem === 'S03' && ['CT-01', 'CT-02'].includes(x.equip))).toBe(false);
  });
  it('S04 Legionella risk only on the tank that missed disinfection', () => {
    expect(f('S04', 'HWT-02')).toBeTruthy();
    expect(f('S04', 'HWT-01')).toBeFalsy();
  });
  it('S05 VRV fault codes', () => {
    expect(pf.filter(x => x.problem === 'S05').map(x => x.equip).sort()).toEqual(['VRV-03', 'VRV-07', 'VRV-12']);
  });
  it('S06 TFA with stuck valve, S07 overdue stair test', () => {
    expect(f('S06', 'TFA-02')).toBeTruthy();
    expect(pf.filter(x => x.problem === 'S06').length).toBe(1);
    expect(f('S07', 'SPF-21')).toBeTruthy();
    expect(f('S07', 'SPF-22')).toBeFalsy();
  });
  it('weather station: upland pressure, plausible psychrometrics', () => {
    const w = weatherView(t).now;
    expect(w.pressure).toBeGreaterThan(905);
    expect(w.wb).toBeLessThan(w.db);
    expect(w.dp).toBeLessThan(w.wb);
  });
  it('every site-walk item appears in the building issue list', () => {
    for (const p of ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07']) expect(issues.some(i => i.problem === p), p).toBe(true);
  });
});

import { motorFleet, chillersView, otherUnitsEnergy, co2SensorHealth, vrvAfterHours, refrigerantRisk, glareForecast, sustainabilityExtra, uvCoverage } from './analytics/site.js';

describe('whole-site rework', () => {
  it('P01 covers every motor and flags only the worn ones', () => {
    const f = motorFleet(t);
    expect(f.length).toBe(27 + 14);
    const flagged = f.filter(m => m.status === 'alert' || m.status === 'danger').map(m => m.id).sort();
    expect(flagged).toEqual(['7F-AHU02 fan', 'CT-02 fan', 'CWP-02']);
    expect(f.find(m => m.id === 'CWP-02')!.residualPct).toBeLessThan(-10);
  });
  it('P03 scaling found in the CH-02 condenser, with tower water treatment as the cause', () => {
    const c = chillersView(t);
    const ch2 = c.now.find(x => x.id === 'CH-02')!;
    expect(ch2.foulingM2KperKw).toBeGreaterThan(0.1);
    expect(c.now.filter(x => x.on && x.foulingM2KperKw > 0.066).map(x => x.id)).toEqual(['CH-02']);
    expect(c.water.conductivity).toBeGreaterThan(c.water.target);
  });
  it('P05 plant and VRV trips appear as single-unit incidents', () => {
    const e = electrical(t);
    const singles = e.clusters.filter(c => c.verdict === 'single-unit').map(c => c.units[0]);
    expect(singles).toContain('VRV-07');
    expect(singles).toContain('CT-02 fan');
  });
  it('P06 every non-AHU unit has a model; the faulty ones deviate', () => {
    const u = otherUnitsEnergy(t);
    expect(u.length).toBe(4 + 16 + 2);
    expect(u.filter(x => x.flag === 'high').map(x => x.id).sort()).toEqual(['VRV-03', 'VRV-11', 'VRV-13']);
    expect(u.filter(x => x.kind === 'Heat pump').every(x => x.flag === 'ok')).toBe(true);
  });
  it('P07 only the drifted CO₂ sensor is flagged', () => {
    expect(co2SensorHealth(t).filter(s => s.drift !== 'ok').map(s => s.id)).toEqual(['MR-08B']);
  });
  it('P08 VRV left on 24/7 in amenity rooms', () => {
    expect(vrvAfterHours(t).filter(v => v.flag).map(v => v.id).sort()).toEqual(['VRV-11', 'VRV-13']);
  });
  it('P09 whole-HVAC scope includes VRV, TFA and heat pumps, plus water and Scope 1', () => {
    const s = sustainabilityExtra(t);
    expect(s.byKind.vrv).toBeGreaterThan(0);
    expect(s.byKind.tfa).toBeGreaterThan(0);
    expect(s.water.totalM3).toBeGreaterThan(1000);
    expect(s.scope1[0].tco2e!).toBeGreaterThan(1);
  });
  it('P10 UV coverage drops only where a bank failed', () => {
    expect(uvCoverage(t).filter(u => u.coveragePct < 90).map(u => u.id)).toEqual(['8F-AHU02']);
  });
  it('P11 refrigerant charge over the practical limit only in the small BMS room', () => {
    expect(refrigerantRisk(t).filter(r => r.over && !r.detector).map(r => r.id)).toEqual(['VRV-15']);
  });
  it('P12 west-façade glare window is in the late afternoon', () => {
    const w = glareForecast(t).windows.find(x => x.side === 'west')!;
    expect(w.from).not.toBeNull();
    const h = (w.from! - localDay(t)) / 3600e3;
    expect(h).toBeGreaterThan(14);
    expect(h).toBeLessThan(18);
  });
});
import { localMidnight as localDay } from './sim/time.js';
