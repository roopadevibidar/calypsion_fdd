import { Router, Request, Response } from 'express';
import { SITE, THRESHOLDS } from '../config.js';
import { floors, ahus, ahuList, zones, rooms, gasDetectors, thermalCams, floorById } from '../model.js';
import { now, T0, SIM_MODE, MIN, HOUR, DAY, fmtClock, fmtDay, localMidnight } from '../sim/time.js';
import { ahuSample, POINTS, POINT, pointQuality, reported } from '../sim/ahu.js';
import { withTempOverride, ahuOverrideAt, playbooks } from '../sim/overrides.js';
import { evaluateAhu, buildingIssues, summary, floorStatus, Fault } from '../fdd/engine.js';
import { SAMPLE_RULES } from '../fdd/rules.js';
import { motorHealth, coilHealth, ductLeak, fleet } from '../analytics/equipment.js';
import { unitEnergy, fleetEnergy, carbon } from '../analytics/energy.js';
import { electrical } from '../analytics/electrical.js';
import { roomsIaq, occupancy, comfort, floorZones } from '../analytics/spaces.js';
import { gas, uv, pest } from '../analytics/safety.js';
import { COMMANDS, CmdKey, approvals, approvalView, requestWrite, requestPlaybook, decide, disablePlaybook, workOrders, createWorkOrder, SEED_LOG } from './actions.js';
import { PROBLEMS } from './problems.js';
import { weatherView, plantView, leaksView } from '../analytics/plant.js';
import { motorFleet, chillersView, otherUnitsEnergy, plantEnergyToday, sustainabilityExtra, refrigerantRisk, co2SensorHealth, vrvAfterHours, uvCoverage, glareForecast } from '../analytics/site.js';
import { weather } from '../sim/env.js';
import { plantSample, vrvs, vrvSample, tfas, tfaSample, hotWater } from '../sim/plant.js';

export const api = Router();
const ok = (res: Response, body: unknown) => res.json(body);
const need = (cond: unknown, res: Response, msg = 'not found') => { if (!cond) { res.status(404).json({ error: msg }); return false; } return true; };

// ---------------------------------------------------------------- meta / building
api.get('/meta', (_req, res) => {
  const t = now();
  ok(res, { site: SITE, t, clock: fmtClock(t), day: fmtDay(t), mode: SIM_MODE, simStart: T0, problems: PROBLEMS, thresholds: THRESHOLDS });
});

api.get('/summary', (_req, res) => ok(res, { t: now(), counts: summary(now()) }));

/** Open-issue counts per app section (for the sidebar), keyed by route. */
api.get('/nav', (_req, res) => {
  const is = buildingIssues(now());
  const sectionOf = (link: string) => (link.startsWith('/ahu/') ? 'building' : link.split(/[/#?]/)[1] || 'building');
  const RANK: Record<string, number> = { crit: 4, warn: 3, data: 2, info: 1 };
  const out: Record<string, { open: number; worst: string | null; crit: number; warn: number }> = {};
  for (const i of is) {
    const k = sectionOf(i.link);
    const o = (out[k] ??= { open: 0, worst: null, crit: 0, warn: 0 });
    o.open++; if (i.sev === 'crit') o.crit++; if (i.sev === 'warn') o.warn++;
    if (!o.worst || RANK[i.sev] > RANK[o.worst]) o.worst = i.sev;
  }
  ok(res, { sections: out, total: is.length, pendingApprovals: approvals.filter(a => a.status === 'pending').length });
});

api.get('/building', (_req, res) => {
  const t = now();
  const issues = buildingIssues(t);
  ok(res, {
    t, counts: summary(t),
    floors: floors.map(f => {
      const fz = f.zones.length ? floorZones(f.id, t) : [];
      return {
        id: f.id, idx: f.idx, title: f.title, use: f.use, areaM2: f.areaM2, status: floorStatus(f.id, t),
        avgTemp: fz.length ? fz.reduce((p, z) => p + z.temp, 0) / fz.length : null,
        avgCo2: fz.length ? fz.reduce((p, z) => p + z.co2, 0) / fz.length : null,
        occPct: fz.length ? fz.reduce((p, z) => p + z.occPct, 0) / fz.length : null,
        issues: issues.filter(i => i.floor === f.id).length,
      };
    }),
  });
});

api.get('/floors/:id', (req, res) => {
  const t = now(), f = floorById(req.params.id);
  if (!need(f, res)) return;
  const issues = buildingIssues(t).filter(i => i.floor === f!.id);
  const sevOf = (id: string) => { const r = issues.filter(i => i.ahu === id && i.sev !== 'info'); return r.find(i => i.sev === 'crit') ? 'crit' : r.find(i => i.sev === 'warn') ? 'warn' : r.find(i => i.sev === 'data') ? 'data' : 'ok'; };
  ok(res, {
    id: f!.id, title: f!.title, use: f!.use, areaM2: f!.areaM2, status: floorStatus(f!.id, t),
    zones: floorZones(f!.id, t),
    ahus: f!.ahus.map(id => {
      const a = ahus[id], s = ahuSample(a, t);
      return { id, name: a.name, serves: a.serves, zones: a.zones, status: sevOf(id), on: s.on, tripped: s.tripped, sat: s.sat, satSp: s.satSp, vfdHz: s.vfdHz, faults: issues.filter(i => i.ahu === id).length,
        line: s.tripped ? `TRIPPED · ${s.trip?.code} ${s.trip?.text}` : `SAT ${s.sat.toFixed(1)} °C · SP ${s.satSp.toFixed(1)} · fan ${s.on ? 'RUN' : 'OFF'}` };
    }),
    other: f!.id === 'RF' ? roofEquipment(t) : f!.id === 'B1' ? basementEquipment(t) : f!.other,
    leaks: leaksView(t).sensors.filter(x => x.floor === f!.id).map(x => ({ id: x.id, location: x.location, state: x.state, cause: x.cause, wetPct: x.wetPct })),
    rooms: f!.rooms.map(id => rooms[id]),
    gas: gasDetectors.filter(g => g.floor === f!.id).map(g => g.id),
    cams: thermalCams.filter(c => c.floor === f!.id).map(c => c.id),
    issues,
  });
});

api.get('/issues', (req, res) => {
  let is = buildingIssues(now());
  const { floor, category, problem, ahu } = req.query as Record<string, string | undefined>;
  if (floor) is = is.filter(i => i.floor === floor);
  if (category) is = is.filter(i => i.category === category);
  if (problem) is = is.filter(i => i.problem === problem);
  if (ahu) is = is.filter(i => i.ahu === ahu);
  ok(res, is);
});

api.get('/problems', (_req, res) => {
  const is = buildingIssues(now());
  ok(res, PROBLEMS.map(p => ({ ...p, open: is.filter(i => i.problem === p.id).length, top: is.find(i => i.problem === p.id) ?? null })));
});

// ---------------------------------------------------------------- AHU
const ahuOr404 = (req: Request, res: Response) => { const a = ahus[req.params.id]; need(a, res, 'unknown unit'); return a; };

function livePayload(id: string, t: number) {
  const a = ahus[id], s = ahuSample(a, t);
  const pts = Object.fromEntries(POINTS.map(p => [p.key, { v: reported(id, p.key, s), q: pointQuality(id, p.key) }]));
  return { t, clock: fmtClock(t), s, pts };
}

api.get('/ahu', (_req, res) => ok(res, ahuList().map(a => ({ id: a.id, floor: a.floor, name: a.name, serves: a.serves }))));

api.get('/ahu/:id', (req, res) => {
  const a = ahuOr404(req, res); if (!a) return;
  const t = now(), ev = evaluateAhu(a.id, t);
  const zs = a.zones.map(z => ({ id: z, label: zones[z].label }));
  ok(res, {
    ahu: a, zones: zs, live: livePayload(a.id, t),
    points: POINTS.map(p => ({ key: p.key, label: p.label, name: a.id.replace('-', '.') + '.' + p.name, obj: p.obj, unit: p.unit, group: p.group })),
    faults: ev.faults, counts: { crit: ev.faults.filter(f => f.sev === 'crit').length, warn: ev.faults.filter(f => f.sev === 'warn').length, data: ev.faults.filter(f => f.sev === 'data').length },
    health: health(a.id, t, ev.faults),
  });
});

function health(id: string, t: number, faults: Fault[]) {
  const group = (name: string, comps: string[]) => {
    const fs = faults.filter(f => comps.includes(f.comps[0]) && f.sev !== 'info');
    const sev = fs.find(f => f.sev === 'crit') ? 'crit' : fs.find(f => f.sev === 'warn') ? 'warn' : fs.find(f => f.sev === 'data') ? 'data' : 'ok';
    return { name, sev, text: fs.length ? fs.map(f => f.title).join(' · ') : 'Normal', points: [...new Set(fs.flatMap(f => f.points))].slice(0, 4) };
  };
  const m = motorHealth(id, t);
  return {
    groups: [group('Airside', ['filter', 'duct', 'fa', 'ra', 'mix']), group('Waterside', ['coil']), group('Drive & motor', ['fan']), group('UV-C', ['uv'])],
    motorScore: m.score,
  };
}

api.get('/ahu/:id/live', (req, res) => { const a = ahuOr404(req, res); if (a) ok(res, livePayload(a.id, now())); });

api.get('/ahu/:id/series', (req, res) => {
  const a = ahuOr404(req, res); if (!a) return;
  const t = now();
  const hours = Math.min(24 * 14, Number(req.query.hours ?? 24));
  const step = Math.max(1, Number(req.query.step ?? (hours <= 24 ? 2 : 30))) * MIN;
  const keys = String(req.query.keys ?? 'SAT,SATSP,RAT,VLV,DSP,VFDF,VFDC').split(',').filter(k => POINT[k]);
  const from = Math.floor((t - hours * HOUR) / step) * step;
  const ts: number[] = [], data: Record<string, (number | null)[]> = Object.fromEntries(keys.map(k => [k, []]));
  const on: boolean[] = [];
  for (let x = from; x <= t; x += step) {
    const s = ahuSample(a, x); ts.push(x); on.push(s.on);
    for (const k of keys) { const v = reported(a.id, k, s); data[k].push(typeof v === 'number' ? +v.toFixed(2) : v == null ? null : typeof v === 'boolean' ? (v ? 1 : 0) : null); }
  }
  ok(res, { from, to: t, step, ts, on, data });
});

api.get('/ahu/:id/diagnose', (req, res) => {
  const a = ahuOr404(req, res); if (!a) return;
  const t = now(), ev = evaluateAhu(a.id, t), s = ahuSample(a, t);
  const evid = (f: Fault) => f.points.map(k => {
    const p = POINT[k], v = reported(a.id, k, s), q = pointQuality(a.id, k);
    return { key: k, label: p.label, value: v == null ? '—' : typeof v === 'number' ? v.toFixed(p.unit === '%' || p.unit === 'Pa' || p.unit === 'L/s' ? 0 : 1) + (p.unit ? ' ' + p.unit : '') : String(v), q };
  });
  ok(res, {
    t, from: t - DAY, lanes: ev.lanes, faults: ev.faults.map(f => ({ ...f, evidence: evid(f) })), hypotheses: ev.hypotheses, checks: ev.checks,
    rules: SAMPLE_RULES.map(r => ({ id: r.id, title: r.title, rule: r.rule, sev: r.sev, problem: r.problem ?? null })),
  });
});

api.get('/ahu/:id/analyse', (req, res) => {
  const a = ahuOr404(req, res); if (!a) return;
  const t = now();
  ok(res, { motor: motorHealth(a.id, t), coil: coilHealth(a.id, t), duct: ductLeak(a.id, t), energy: unitEnergy(a.id, t), currency: SITE.currency });
});

api.get('/ahu/:id/insights', (req, res) => {
  const a = ahuOr404(req, res); if (!a) return;
  const t = now(), ev = evaluateAhu(a.id, t), s = ahuSample(a, t), e = unitEnergy(a.id, t);
  const real = ev.faults.filter(f => f.sev !== 'data' && f.sev !== 'info');
  const crit = real.filter(f => f.sev === 'crit');
  const headline = crit.length ? `${a.floor} ${a.name}: ${crit[0].title.toLowerCase()} since ${crit[0].sinceLabel}.` : real.length ? `${a.floor} ${a.name} is running with ${real.length} open issue${real.length > 1 ? 's' : ''}.` : `${a.floor} ${a.name} is operating normally.`;
  const zoneTemps = a.zones.map(z => zones[z]);
  ok(res, {
    headline,
    happened: real.length ? real.slice(0, 3).map(f => `${f.title} (since ${f.sinceLabel}): ${f.line}.`).join(' ') : 'No faults this week.',
    means: real.length ? (real[0].impact ?? real[0].line) + (ev.faults.some(f => f.sev === 'data') ? ' Some points are frozen or unmapped, so part of the picture cannot be verified.' : '') : 'Comfort and efficiency are within expected ranges.',
    todo: real.length ? real.slice(0, 3).map(f => f.next).filter(Boolean).join('. ') + '.' : 'Nothing to do.',
    issues: real.slice(0, 5).map((f, i) => ({ n: i + 1, ...f, energy: e.flag !== 'ok' ? `${e.devPct >= 0 ? '+' : ''}${e.devPct.toFixed(0)} % vs model this week` : 'Within model' })),
    zones: zoneTemps.map(z => ({ id: z.id, label: z.label })),
    energy: { devPct: e.devPct, todayKwh: e.today.actual, expectedKwh: e.today.expected },
    dataCoverage: { live: POINTS.filter(p => pointQuality(a.id, p.key) === 'good').length, stuck: POINTS.filter(p => pointQuality(a.id, p.key) === 'stuck').length, missing: POINTS.filter(p => pointQuality(a.id, p.key) === 'missing').length, total: POINTS.length },
    workOrders: workOrders.filter(w => w.equip === a.id),
    sat: s.sat,
  });
});

// ---------------------------------------------------------------- control
api.get('/ahu/:id/control', (req, res) => {
  const a = ahuOr404(req, res); if (!a) return;
  const t = now(), s = ahuSample(a, t), ov = ahuOverrideAt(a.id, t);
  const key = (req.query.key as CmdKey) ?? 'satSp';
  const c = COMMANDS.find(x => x.key === key) ?? COMMANDS[0];
  const cur = (k: CmdKey): number | string => k === 'satSp' ? s.satSp : k === 'dspSp' ? s.dspSp : k === 'mode' ? s.mode : ov.faMin ?? a.faMinPct;
  const raw = req.query.value as string | undefined;
  const value: number | string = raw == null ? cur(c.key) : c.key === 'mode' ? raw : Number(raw);
  const valid = c.key === 'mode' ? ['AUTO', 'HAND', 'OFF'].includes(String(value)) : Number(value) >= (c as { min: number }).min && Number(value) <= (c as { max: number }).max;
  const ev = evaluateAhu(a.id, t), has = (r: string) => ev.faults.some(f => f.rule === r);
  const ilk = [
    { n: 'Supply fan proven', d: `${a.id.replace('-', '.')}.SF_ST = ${s.on ? 'ON' : 'OFF'} · SF_TRIP ${s.tripped ? 'TRIPPED' : 'NORMAL'}`, st: s.on ? 'PASS' : c.key === 'mode' ? 'PASS' : 'WARN' },
    { n: 'No fire / smoke trip', d: `FACP zone ${a.floor} · NORMAL`, st: 'PASS' },
    { n: 'Within site allowed range', d: c.key === 'mode' ? 'AUTO / HAND / OFF allowed' : `${(c as { min: number }).min}–${(c as { max: number }).max} ${c.unit} · requested ${value} ${c.unit}`, st: valid ? 'PASS' : 'BLOCK' },
  ];
  if (c.key === 'satSp') ilk.push({ n: 'Cooling available', d: has('cool') ? 'Coil not delivering cooling (see Diagnose)' : `Valve ${s.chwVlv.toFixed(0)} % · SAT tracking`, st: has('cool') ? 'WARN' : 'PASS' });
  if (c.key === 'dspSp') ilk.push({ n: 'Drive follows command', d: has('vfd') ? `VFD_FB ${s.vfdHz.toFixed(1)} Hz vs ${s.vfdHzExp.toFixed(0)} Hz expected` : 'Drive tracking', st: has('vfd') ? 'WARN' : 'PASS' });
  if (c.key === 'mode') ilk.push({ n: 'Second approval', d: value === 'OFF' ? 'Stopping the fan needs O&M lead sign-off' : 'Not required for this state', st: value === 'OFF' ? 'WARN' : 'PASS' });
  if (c.key === 'faMin') ilk.push({ n: 'CO₂ within limit', d: `RACO2 ${s.raco2.toFixed(0)} ppm < 1000 ppm`, st: s.raco2 < 1000 ? 'PASS' : 'WARN' });
  // What-if: simulate the next 60 minutes with and without the write.
  const pvKey = c.key === 'satSp' ? 'sat' : c.key === 'dspSp' ? 'dsp' : c.key === 'faMin' ? 'fadFb' : 'airflow';
  const past: number[] = [], base: number[] = [], proj: number[] = [];
  for (let x = t - HOUR; x <= t; x += 2 * MIN) past.push((ahuSample(a, x) as unknown as Record<string, number>)[pvKey]);
  for (let x = t; x <= t + HOUR; x += 2 * MIN) base.push((ahuSample(a, x) as unknown as Record<string, number>)[pvKey]);
  if (valid) withTempOverride(a.id, { [c.key]: value, until: t + 2 * HOUR } as never, () => { for (let x = t; x <= t + HOUR; x += 2 * MIN) proj.push((ahuSample(a, x) as unknown as Record<string, number>)[pvKey]); });
  const changed = value !== cur(c.key);
  const endP = proj.at(-1) ?? base.at(-1)!, endB = base.at(-1)!;
  const unit = c.key === 'satSp' ? '°C' : c.key === 'dspSp' ? 'Pa' : c.key === 'faMin' ? '%' : 'L/s';
  const pvLabel = c.key === 'satSp' ? 'Supply air' : c.key === 'dspSp' ? 'Duct static' : c.key === 'faMin' ? 'FA damper' : 'Supply airflow';
  let text = !changed ? 'No change from current value.' : `${pvLabel} projected ${endP.toFixed(c.key === 'satSp' ? 1 : 0)} ${unit} in 60 min (vs ${endB.toFixed(c.key === 'satSp' ? 1 : 0)} ${unit} without the write).`;
  if (changed && c.key === 'satSp' && has('cool')) text += ' The coil is not delivering cooling, so a lower setpoint will not move supply air until CHW is restored.';
  if (changed && c.key === 'dspSp' && has('vfd')) text += ' The drive ignores its speed command, so static will not follow until the VFD is back in remote.';
  if (changed && value === 'OFF') text += ` Zones ${a.serves.split(' · ')[0]} lose ventilation.`;
  ok(res, {
    commands: COMMANDS.map(x => ({ ...x, cur: cur(x.key) })), key: c.key, value, valid, changed, ilk,
    preview: { past, base, proj, unit, text, pvLabel },
    log: [
      ...approvals.filter(p => p.target === a.id && p.kind === 'write').map(approvalView),
      ...(a.id === '10F-AHU01' ? SEED_LOG : []),
    ],
  });
});

api.post('/ahu/:id/commands', (req, res) => {
  const a = ahuOr404(req, res); if (!a) return;
  const { key, value, from, releaseMin } = req.body ?? {};
  if (!COMMANDS.some(c => c.key === key)) return void res.status(400).json({ error: 'unknown command' });
  ok(res, approvalView(requestWrite(a.id, key, value, Number(releaseMin ?? 120), String(from ?? ''))));
});

api.get('/approvals', (_req, res) => ok(res, approvals.map(approvalView)));
api.post('/approvals/:id/:decision', (req, res) => {
  const a = decide(req.params.id, req.params.decision === 'approve');
  if (!need(a, res)) return;
  ok(res, approvalView(a!));
});
api.post('/playbooks', (req, res) => {
  const { kind, target } = req.body ?? {};
  if (!['setback', 'optimal-start', 'dcv', 'room-dcv'].includes(kind) || !target) return void res.status(400).json({ error: 'bad playbook' });
  ok(res, approvalView(requestPlaybook(kind, target)));
});
api.delete('/playbooks/:id', (req, res) => { disablePlaybook(req.params.id); ok(res, { ok: true, playbooks }); });

api.get('/workorders', (_req, res) => ok(res, workOrders));
api.post('/workorders', (req, res) => {
  const { faultId } = req.body ?? {};
  const f = buildingIssues(now()).find(i => i.id === faultId);
  if (!need(f, res, 'unknown fault')) return;
  ok(res, createWorkOrder(f!.id, f!.title, f!.ahu ?? f!.equip, f!.next ?? ''));
});

// ---------------------------------------------------------------- problem-statement modules
api.get('/energy', (_req, res) => { const t = now(); ok(res, { ...fleetEnergy(t), others: otherUnitsEnergy(t), plant: plantEnergyToday(t) }); });
api.get('/sustainability', (_req, res) => { const t = now(); ok(res, { ...carbon(t), all: sustainabilityExtra(t) }); });
api.get('/sustainability.csv', (_req, res) => {
  const c = carbon(now());
  const rows = [['month', 'hvac_kwh', 'fan_kwh', 'cooling_kwh', 'tco2e', 'days'], ...c.months.map(m => [m.key, m.kwh.toFixed(0), m.fanKwh.toFixed(0), m.coolKwh.toFixed(0), m.tco2e.toFixed(2), m.days])];
  res.type('text/csv').attachment('tower-a-hvac-carbon.csv').send(rows.map(r => r.join(',')).join('\n') + `\n# scope: ${c.scope}; grid EF ${c.ef} kgCO2e/kWh; GFA ${c.gfaM2} m2\n`);
});
api.get('/equipment', (_req, res) => {
  const t = now();
  ok(res, { fleet: motorFleet(t).map(({ trend, ...m }) => (m.status === 'ok' || m.status === 'off' ? m : { ...m, trend })), chillers: chillersView(t), motors: fleet(motorHealth, t), coils: fleet(coilHealth, t).map(({ dpTrend, uaTrend, ...c }) => c), ducts: fleet(ductLeak, t) });
});
api.get('/electrical', (_req, res) => {
  const t = now();
  ok(res, { ...electrical(t), motors: motorFleet(t).map(({ trend, ...m }) => m) });
});
api.get('/comfort', (_req, res) => { const t = now(); ok(res, { rooms: roomsIaq(t), occupancy: occupancy(t), complaints: comfort(t), co2Health: co2SensorHealth(t), vrvAfterHours: vrvAfterHours(t), glare: glareForecast(t) }); });
api.get('/safety', (_req, res) => { const t = now(); ok(res, { gas: gas(t), uv: uv(t), pest: pest(t), refrigerant: refrigerantRisk(t), uvCoverage: uvCoverage(t) }); });

// ---------------------------------------------------------------- plant, leaks, weather (site walk)
api.get('/weather', (_req, res) => ok(res, weatherView(now())));
api.get('/plant', (_req, res) => { const t = now(); ok(res, { ...plantView(t), chillers: chillersView(t), plantEnergy: plantEnergyToday(t), motors: motorFleet(t).filter(m => m.type !== 'AHU fan').map(({ trend, ...m }) => m) }); });
api.get('/leaks', (_req, res) => ok(res, leaksView(now())));

function roofEquipment(t: number) {
  const p = plantSample(t), hw = hotWater(t), vr = vrvs.map(v => vrvSample(v, t)), tf = tfas.map(u => tfaSample(u.id, t));
  const sev = (bad: boolean, crit = false) => (crit ? 'crit' : bad ? 'warn' : 'ok');
  return [
    { name: 'CT 01–04', kind: 'Cooling towers', line: `${p.ctRun} of 4 running · CWS ${Number.isFinite(p.cws) ? p.cws.toFixed(1) : '—'} °C · WB ${p.w.wb.toFixed(1)} °C`, st: sev(p.towers.some(c => (c.on && c.approach > 5.5) || c.overflow)) },
    { name: 'HP 01–02 · HWT 01–02', kind: 'Heat pumps & hot-water tanks', line: hw.map(h => `${h.tank} ${h.top.toFixed(0)}/${h.bottom.toFixed(0)} °C`).join(' · '), st: sev(false, hw.some(h => h.bottom < 46 && t - h.lastCycle > 7.5 * DAY)) },
    { name: 'VRV 01–16', kind: 'VRV outdoor units', line: `${vr.filter(v => v.on).length} running · ${vr.filter(v => v.error).length} with fault codes`, st: sev(vr.some(v => v.error), vr.some(v => v.error?.trip)) },
    { name: 'TFA 01–04', kind: 'Treated fresh-air units', line: tf.map(u => `${u.id.slice(4)} dp ${u.supplyDp.toFixed(1)}`).join(' · ') + ' °C', st: sev(tf.some(u => u.on && u.supplyDp > u.dpTarget + 2)) },
  ];
}
function basementEquipment(t: number) {
  const p = plantSample(t);
  return [{ name: 'CH 01–03', kind: 'Chillers · CHW pumps', line: `CHWS ${p.chws.toFixed(1)} °C · ${p.chRun} of 3 running · ${p.kwPerTr ? p.kwPerTr.toFixed(2) + ' kW/TR' : 'off'}`, st: 'ok' }];
}

// ---------------------------------------------------------------- reports
api.get('/reports', (req, res) => {
  const t = now(), scope = String(req.query.scope ?? 'building');
  let is = buildingIssues(t);
  if (scope !== 'building') is = is.filter(i => i.ahu === scope || i.floor === scope);
  const fe = fleetEnergy(t), c = carbon(t);
  const byCat: Record<string, number> = {};
  is.forEach(i => (byCat[i.category] = (byCat[i.category] ?? 0) + 1));
  const motors = fleet(motorHealth, t);
  ok(res, {
    t, scope, generated: fmtDay(t) + ' ' + fmtClock(t),
    faults: is, byCategory: byCat, counts: { crit: is.filter(i => i.sev === 'crit').length, warn: is.filter(i => i.sev === 'warn').length, data: is.filter(i => i.sev === 'data').length, info: is.filter(i => i.sev === 'info').length },
    health: ahuList().map(a => {
      const ev = evaluateAhu(a.id, t), m = motors.find(x => x.id === a.id)!;
      const pen = ev.faults.reduce((p, f) => p + (f.sev === 'crit' ? 25 : f.sev === 'warn' ? 10 : f.sev === 'data' ? 4 : 1), 0);
      return { id: a.id, floor: a.floor, name: a.name, score: Math.max(0, Math.min(m.score, 100 - pen)), faults: ev.faults.length, runHours: m.runHours, motorScore: m.score };
    }),
    energy: { todayKwh: fe.todayActual, todayExpected: fe.todayExpected, week: fe.daily, yearKwh: c.totalKwh, yearTco2e: c.totalTco2e, intensity: c.intensityKwhM2 },
    workOrders,
  });
});
api.get('/reports/faults.csv', (_req, res) => {
  const is = buildingIssues(now());
  const esc = (s: unknown) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const rows = [['severity', 'problem', 'category', 'equipment', 'floor', 'title', 'detail', 'since', 'next action'], ...is.map(i => [i.sev, i.problem ?? '', i.category, i.equipLabel, i.floor, i.title, i.line, i.sinceLabel, i.next ?? ''])];
  res.type('text/csv').attachment('tower-a-faults.csv').send(rows.map(r => r.map(esc).join(',')).join('\n'));
});

// ---------------------------------------------------------------- live stream (SSE)
api.get('/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  const id = req.query.ahu as string | undefined;
  const send = () => {
    const t = now();
    const w = weather(t);
    const body: Record<string, unknown> = { t, clock: fmtClock(t), day: fmtDay(t), counts: summary(t), weather: { db: +w.db.toFixed(1), rh: Math.round(w.rh), wb: +w.wb.toFixed(1) } };
    if (id && ahus[id]) body.live = livePayload(id, t);
    res.write(`data: ${JSON.stringify(body)}\n\n`);
  };
  send();
  const iv = setInterval(send, 3000);
  req.on('close', () => clearInterval(iv));
});

export const _u = { DAY, localMidnight, playbooks };
