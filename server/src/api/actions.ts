// Operator actions: supervised writes (BACnet P8) and scenario playbooks go
// through a two-person approval; work orders are drafted from faults.
import { ahus, rooms, floors } from '../model.js';
import { addAhuOverride, playbooks, Playbook } from '../sim/overrides.js';
import { invalidate } from '../analytics/cache.js';
import { clearRoomCache } from '../sim/spaces.js';
import { now, MIN, fmtDay, fmtClock } from '../sim/time.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const COMMANDS = [
  { key: 'satSp', name: 'SAT setpoint', obj: 'AV-101', pt: 'SAT_SP', unit: '°C', step: 0.5, min: 11, max: 16, dec: 1 },
  { key: 'dspSp', name: 'Duct static setpoint', obj: 'AV-102', pt: 'DSP_SP', unit: 'Pa', step: 10, min: 60, max: 300, dec: 0 },
  { key: 'mode', name: 'Supply fan mode', obj: 'MV-201', pt: 'SF_MODE', unit: '', options: ['AUTO', 'HAND', 'OFF'] },
  { key: 'faMin', name: 'FA damper minimum', obj: 'AV-104', pt: 'FAD_MIN', unit: '%', step: 5, min: 15, max: 50, dec: 0 },
] as const;
export type CmdKey = (typeof COMMANDS)[number]['key'];

export interface Approval {
  id: string; kind: 'write' | 'playbook'; target: string; label: string; change: string;
  requestedBy: string; requestedAt: number; status: 'pending' | 'approved' | 'rejected' | 'released';
  approver?: string; decidedAt?: number; releaseMin?: number; releaseAt?: number;
  payload: { key?: CmdKey; value?: number | string; from?: string; playbook?: Omit<Playbook, 'id' | 'from'> };
}
export const approvals: Approval[] = [];
let seq = 1;

const nameOf = (target: string) => ahus[target] ? ahus[target].floor + ' ' + ahus[target].name : target;
const stamp = (t: number) => fmtDay(t) + ' ' + fmtClock(t);

export function requestWrite(ahuId: string, key: CmdKey, value: number | string, releaseMin: number, from: string, by = 'You · operator') {
  const c = COMMANDS.find(x => x.key === key)!;
  const a: Approval = {
    id: 'AP-' + String(seq++).padStart(4, '0'), kind: 'write', target: ahuId, label: `${c.obj} ${ahuId.replace('-', '.')}.${c.pt}`,
    change: `${from} → ${value}${'unit' in c && c.unit ? ' ' + c.unit : ''}`, requestedBy: by, requestedAt: now(), status: 'pending', releaseMin,
    payload: { key, value, from },
  };
  approvals.unshift(a);
  save();
  return a;
}

const PLAYBOOK_LABEL: Record<Playbook['kind'], string> = { setback: 'Low-occupancy setback', 'optimal-start': 'Optimal start', dcv: 'CO₂-based fresh-air reset', 'room-dcv': 'Booking-linked room ventilation' };

export function requestPlaybook(kind: Playbook['kind'], target: string, by = 'You · operator') {
  const existing = approvals.find(a => a.kind === 'playbook' && a.status === 'pending' && a.payload.playbook?.kind === kind && a.target === target);
  if (existing) return existing;
  const a: Approval = {
    id: 'AP-' + String(seq++).padStart(4, '0'), kind: 'playbook', target, label: PLAYBOOK_LABEL[kind] + ' · ' + target,
    change: 'Enable playbook', requestedBy: by, requestedAt: now(), status: 'pending', payload: { playbook: { kind, target, params: {} } },
  };
  approvals.unshift(a);
  save();
  return a;
}

export function decide(id: string, approve: boolean, approver = 'A. Iyer · O&M lead') {
  const a = approvals.find(x => x.id === id);
  if (!a || a.status !== 'pending') return a;
  const t = now();
  a.status = approve ? 'approved' : 'rejected'; a.approver = approver; a.decidedAt = t;
  if (approve && a.kind === 'write') {
    a.releaseAt = t + (a.releaseMin ?? 120) * MIN;
    addAhuOverride(a.target, { [a.payload.key!]: a.payload.value, until: a.releaseAt } as never);
  }
  if (approve && a.kind === 'playbook') playbooks.push({ id: a.id, from: t, ...a.payload.playbook! });
  invalidate('');
  clearRoomCache();
  save();
  return a;
}

export function disablePlaybook(id: string) {
  const i = playbooks.findIndex(p => p.id === id);
  if (i >= 0) { playbooks.splice(i, 1); invalidate(''); clearRoomCache(); }
  const a = approvals.find(x => x.id === id); if (a) a.status = 'released';
  save();
}

export const approvalView = (a: Approval) => ({ ...a, targetName: nameOf(a.target), requestedAtLabel: stamp(a.requestedAt), decidedAtLabel: a.decidedAt ? stamp(a.decidedAt) : null, releaseAtLabel: a.releaseAt ? fmtClock(a.releaseAt) : null, active: a.status === 'approved' && (a.kind === 'playbook' ? playbooks.some(p => p.id === a.id) : (a.releaseAt ?? 0) > now()) });

// ---------------------------------------------------------------- work orders
export interface WorkOrder { id: string; faultId: string; title: string; equip: string; createdAt: number; status: 'draft' | 'sent'; assignee: string; note: string }
export const workOrders: WorkOrder[] = [];
let wo = 1197;
export function createWorkOrder(faultId: string, title: string, equip: string, note = '') {
  const existing = workOrders.find(w => w.faultId === faultId);
  if (existing) return existing;
  const w: WorkOrder = { id: 'WO-' + wo++, faultId, title, equip, createdAt: now(), status: 'draft', assignee: 'O&M contractor', note };
  workOrders.unshift(w);
  save();
  return w;
}

// Seed history so the control log is not empty on first open.
export const SEED_LOG = [
  { when: '−3 h', who: 'S. Kulkarni · BMS operator', obj: 'AV-101 10F.AHU01.SAT_SP', chg: '12.0 → 11.0 °C', pri: 'P8', ap: 'approved A. Iyer', rel: 'Auto-released after 2 h · SAT unchanged, loop saturated' },
  { when: '−6 h', who: 'R. Menon · O&M engineer', obj: 'AV-102 10F.AHU01.DSP_SP', chg: '80 → 60 Pa', pri: 'P8', ap: 'approved A. Iyer', rel: 'Released after 30 min · static held' },
  { when: '−1 d', who: 'A. Iyer · facility manager', obj: 'AV-104 10F.AHU01.FAD_MIN', chg: '30 → 25 %', pri: 'P8', ap: 'approved R. Menon', rel: 'Auto-released after 2 h' },
];

export const _m = { rooms, floors };

// ---------------------------------------------------------------- persistence
// Approvals, playbooks and work orders survive restarts in a JSON file
// (STATE_FILE, default server/data/state.json). Approved writes that have not
// yet auto-released, and active playbooks, are re-applied on load.
const STATE_FILE = process.env.STATE_FILE ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/state.json');
const persist = process.env.VITEST == null && process.env.NO_STATE !== '1';

function save() {
  if (!persist) return;
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify({ version: 1, approvals, workOrders }, null, 1));
  } catch (e) { console.warn('state save failed:', (e as Error).message); }
}

function load() {
  if (!persist || !fs.existsSync(STATE_FILE)) return;
  try {
    const st = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as { approvals: Approval[]; workOrders: WorkOrder[] };
    const t = now();
    approvals.push(...st.approvals); workOrders.push(...st.workOrders);
    for (const a of approvals) {
      if (a.status !== 'approved') continue;
      if (a.kind === 'write' && (a.releaseAt ?? 0) > t) addAhuOverride(a.target, { [a.payload.key!]: a.payload.value, until: a.releaseAt! } as never);
      if (a.kind === 'playbook') playbooks.push({ id: a.id, from: Math.min(a.decidedAt ?? t, t), ...a.payload.playbook! });
    }
    seq = 1 + Math.max(0, ...approvals.map(a => Number(a.id.slice(3)) || 0));
    wo = 1 + Math.max(1196, ...workOrders.map(w => Number(w.id.slice(3)) || 0));
    console.log(`state: loaded ${approvals.length} approvals, ${workOrders.length} work orders from ${STATE_FILE}`);
  } catch (e) { console.warn('state load failed:', (e as Error).message); }
}
load();
