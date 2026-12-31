// Building topology for the demo site. In production this comes from the
// point-mapping step (Brick/Haystack model); the rest of the system only
// depends on these types.

export type Sev = 'crit' | 'warn' | 'data' | 'info' | 'ok';

export interface Floor {
  id: string; // '10F'
  idx: number; // 0 = B1 … 15 = RF
  title: string;
  use: string;
  areaM2: number;
  ahus: string[];
  zones: string[];
  rooms: string[];
  other: OtherEquip[];
}

export interface OtherEquip { name: string; kind: string; line: string; st: Sev }

export interface Ahu {
  id: string; // '10F-AHU01'
  floor: string;
  name: string; // 'AHU 01'
  serves: string; // 'VAV 19–31 · north'
  designFlowLs: number;
  fanKwDesign: number;
  coilDesignKw: number;
  satSp: number;
  dspSp: number;
  faMinPct: number;
  zones: string[];
  branches: { id: string; label: string; share: number }[];
  panel: string; // electrical feeder
  uv: boolean;
  uvBanks: number;
}

export interface Zone {
  id: string; // '10F-Z0'
  floor: string;
  ahu: string;
  label: string; // 'VAV 19–23'
  side: 'north' | 'south' | 'east' | 'west' | 'core';
  rect: [number, number, number, number]; // floor plate layout (456×220 units)
  seats: number;
}

export interface Room {
  id: string; // 'MR-11A'
  floor: string;
  ahu: string;
  zone: string;
  seats: number;
  vavMinLs: number;
  vavMaxLs: number;
  areaM2: number;
}

export interface Panel { id: string; name: string; feeds: string[]; parent: string }

export interface GasDetector {
  id: string;
  floor: string;
  location: string;
  gas: 'R-134a' | 'CO' | 'LPG';
  unit: 'ppm' | '%LEL';
  l1: number;
  l2: number;
  response: { action: string; point: string }[];
}

export interface ThermalCam { id: string; floor: string; location: string; kind: 'pest' | 'electrical'; partner: string }

const FLOOR_IDS = ['B1', '1F', '2F', '3F', '4F', '5F', '6F', '7F', '8F', '9F', '10F', '11F', '12F', '13F', '14F', 'RF'];

// Floor plate layout used by the UI (same as the mockup).
const ZG: [number, number, number, number][] = [[0, 0, 228, 74], [228, 0, 228, 74], [316, 74, 140, 72], [228, 146, 228, 74], [0, 146, 228, 74], [0, 74, 140, 72]];
const ZL = ['VAV 19–23', 'VAV 24–27', 'VAV 28–31', 'VAV 13–18', 'VAV 07–12', 'VAV 01–06'];
const ZSIDE: Zone['side'][] = ['north', 'north', 'east', 'south', 'west', 'west'];

export const floors: Floor[] = [];
export const ahus: Record<string, Ahu> = {};
export const zones: Record<string, Zone> = {};
export const rooms: Record<string, Room> = {};

const panelOf = (idx: number) => (idx <= 5 ? 'MCC-1/F' + (idx <= 3 ? 1 : 2) : idx <= 10 ? 'MCC-2/F' + (idx <= 8 ? 1 : 2) : 'MCC-3/F' + (idx <= 12 ? 1 : 2));

FLOOR_IDS.forEach((id, idx) => {
  const f: Floor = {
    id, idx,
    title: idx === 0 ? 'Basement 1' : idx === 15 ? 'Roof' : 'Level ' + idx,
    use: idx === 0 ? 'Central plant · car park' : idx === 1 ? 'Lobby · retail' : idx === 15 ? 'Roof plant' : 'Office',
    areaM2: idx === 0 ? 1240 : idx === 1 ? 1620 : idx === 15 ? 410 : 1850,
    ahus: [], zones: [], rooms: [], other: [],
  };
  if (idx === 0) f.other.push({ name: 'CH 01–03', kind: 'Chillers · CHW pumps', line: 'CHWS 6.8 °C · 2 of 3 running', st: 'ok' });
  if (idx === 15) f.other.push({ name: 'CT 01–02', kind: 'Cooling towers', line: 'CW 29.4 °C · 2 fans RUN', st: 'ok' });
  if (idx === 1) {
    const a: Ahu = mkAhu(id, idx, 1, 'Lobby · retail', 6200, 11, 260);
    a.zones = []; a.branches = [{ id: 'B1', label: 'Lobby', share: 0.6 }, { id: 'B2', label: 'Retail', share: 0.4 }];
    ahus[a.id] = a; f.ahus.push(a.id);
    f.other.push({ name: 'FCU ×8', kind: 'Retail units', line: '8 of 8 RUN', st: 'ok' });
  }
  if (idx >= 2 && idx <= 14) {
    for (const n of [1, 2]) {
      const a = mkAhu(id, idx, n, n === 1 ? 'VAV 19–31 · north' : 'VAV 01–18 · south', n === 1 ? 7400 : 8600, n === 1 ? 15 : 18.5, n === 1 ? 300 : 350);
      ahus[a.id] = a; f.ahus.push(a.id);
    }
    ZG.forEach((rect, k) => {
      const ahu = id + (k < 3 ? '-AHU01' : '-AHU02');
      const z: Zone = { id: id + '-Z' + k, floor: id, ahu, label: ZL[k], side: ZSIDE[k], rect, seats: k === 2 || k === 5 ? 18 : 30 };
      zones[z.id] = z; f.zones.push(z.id); ahus[ahu].zones.push(z.id);
    });
    for (const [s, ahu, zone, seats] of [['A', '-AHU01', '-Z1', 12], ['B', '-AHU02', '-Z3', 8]] as const) {
      const r: Room = { id: 'MR-' + String(idx).padStart(2, '0') + s, floor: id, ahu: id + ahu, zone: id + zone, seats, vavMinLs: seats === 12 ? 120 : 80, vavMaxLs: seats === 12 ? 320 : 220, areaM2: seats === 12 ? 36 : 24 };
      rooms[r.id] = r; f.rooms.push(r.id);
    }
  }
  floors.push(f);
});

function mkAhu(fid: string, idx: number, n: number, serves: string, flow: number, kw: number, coilKw: number): Ahu {
  return {
    id: fid + '-AHU0' + n, floor: fid, name: 'AHU 0' + n, serves,
    designFlowLs: flow, fanKwDesign: kw, coilDesignKw: coilKw,
    satSp: 12.5, dspSp: 110, faMinPct: 30,
    zones: [],
    branches: n === 1
      ? [{ id: 'B1', label: 'VAV 19–23', share: 0.38 }, { id: 'B2', label: 'VAV 24–27', share: 0.32 }, { id: 'B3', label: 'VAV 28–31', share: 0.30 }]
      : [{ id: 'B1', label: 'VAV 13–18', share: 0.36 }, { id: 'B2', label: 'VAV 07–12', share: 0.36 }, { id: 'B3', label: 'VAV 01–06', share: 0.28 }],
    panel: panelOf(idx),
    uv: idx >= 6 && idx <= 12,
    uvBanks: 2,
  };
}

// Demo scenario constants that mirror the original cockpit mockup.
ahus['10F-AHU01'].satSp = 12.0;
// MR-11A was fitted out for 8 people and later re-labelled for 12 (P07).
rooms['MR-11A'].vavMinLs = 80;

export const panels: Panel[] = [
  { id: 'MCC-1/F1', name: 'MCC-1 feeder 1', parent: 'MSB-1', feeds: [] },
  { id: 'MCC-1/F2', name: 'MCC-1 feeder 2', parent: 'MSB-1', feeds: [] },
  { id: 'MCC-2/F1', name: 'MCC-2 feeder 1', parent: 'MSB-1', feeds: [] },
  { id: 'MCC-2/F2', name: 'MCC-2 feeder 2', parent: 'MSB-2', feeds: [] },
  { id: 'MCC-3/F1', name: 'MCC-3 feeder 1', parent: 'MSB-2', feeds: [] },
  { id: 'MCC-3/F2', name: 'MCC-3 feeder 2', parent: 'MSB-2', feeds: [] },
  { id: 'MCC-P/F1', name: 'Plant MCC feeder 1 · CT fans, CW pumps', parent: 'MSB-2', feeds: [] },
  { id: 'MCC-P/F2', name: 'Plant MCC feeder 2 · CHW pumps', parent: 'MSB-2', feeds: [] },
  { id: 'DB-RF', name: 'Roof DB · VRV, heat pumps, TFAs', parent: 'MSB-1', feeds: [] },
];
// Level 4 AHU 01 is wired to feeder 1 with level 3 — the trip scenario relies on it.
ahus['4F-AHU01'].panel = 'MCC-1/F1';
for (const a of Object.values(ahus)) panels.find(p => p.id === a.panel)!.feeds.push(a.id);
/** Add non-AHU loads to a feeder (called by the site model). */
export const feedPanel = (panel: string, unit: string) => { const p = panels.find(x => x.id === panel); if (p && !p.feeds.includes(unit)) p.feeds.push(unit); };

export const gasDetectors: GasDetector[] = [
  { id: 'B1-GD-01', floor: 'B1', location: 'Chiller room · CH 01', gas: 'R-134a', unit: 'ppm', l1: 300, l2: 1000, response: [{ action: 'Plant-room exhaust EF-B1-01 ON', point: 'EF-B1-01.ST' }, { action: 'Alarm to FACP', point: 'FACP.Z-B1' }] },
  { id: 'B1-GD-02', floor: 'B1', location: 'Chiller room · CH 02', gas: 'R-134a', unit: 'ppm', l1: 300, l2: 1000, response: [{ action: 'Plant-room exhaust EF-B1-02 ON', point: 'EF-B1-02.ST' }, { action: 'Alarm to FACP', point: 'FACP.Z-B1' }] },
  { id: 'B1-GD-03', floor: 'B1', location: 'Chiller room · CH 03', gas: 'R-134a', unit: 'ppm', l1: 300, l2: 1000, response: [{ action: 'Plant-room exhaust EF-B1-02 ON', point: 'EF-B1-02.ST' }, { action: 'Alarm to FACP', point: 'FACP.Z-B1' }] },
  { id: 'B1-GD-04', floor: 'B1', location: 'Car park · ramp', gas: 'CO', unit: 'ppm', l1: 30, l2: 100, response: [{ action: 'Car-park jet fans to high speed', point: 'JF-B1.SPD' }] },
  { id: 'B1-GD-05', floor: 'B1', location: 'Car park · bay C', gas: 'CO', unit: 'ppm', l1: 30, l2: 100, response: [{ action: 'Car-park jet fans to high speed', point: 'JF-B1.SPD' }] },
  { id: '1F-GD-01', floor: '1F', location: 'Retail kitchen · range', gas: 'LPG', unit: '%LEL', l1: 10, l2: 20, response: [{ action: 'Gas solenoid valve closed', point: 'GSV-1F.ST' }, { action: 'Kitchen exhaust KEF-1F ON', point: 'KEF-1F.ST' }] },
  { id: '1F-GD-02', floor: '1F', location: 'Retail kitchen · prep', gas: 'CO', unit: 'ppm', l1: 30, l2: 100, response: [{ action: 'Kitchen exhaust KEF-1F ON', point: 'KEF-1F.ST' }, { action: '1F AHU 01 to purge (100 % OA)', point: '1F-AHU01.MODE' }] },
  { id: 'RF-GD-01', floor: 'RF', location: 'Cooling-tower plant', gas: 'R-134a', unit: 'ppm', l1: 300, l2: 1000, response: [{ action: 'Alarm to FACP', point: 'FACP.Z-RF' }] },
];

export const thermalCams: ThermalCam[] = [
  { id: 'TC-B1-01', floor: 'B1', location: 'Refuse room', kind: 'pest', partner: 'PestSense IR' },
  { id: 'TC-B1-02', floor: 'B1', location: 'Riser R2 base', kind: 'pest', partner: 'PestSense IR' },
  { id: 'TC-1F-01', floor: '1F', location: 'Retail kitchen store', kind: 'pest', partner: 'PestSense IR' },
  { id: 'TC-6F-01', floor: '6F', location: 'Ceiling void · east', kind: 'pest', partner: 'PestSense IR' },
  { id: 'TC-B1-10', floor: 'B1', location: 'MCC-1 incomer & feeders', kind: 'electrical', partner: 'Fixed thermal camera' },
  { id: 'TC-B1-11', floor: 'B1', location: 'MCC-2 incomer & feeders', kind: 'electrical', partner: 'Fixed thermal camera' },
];

export const floorById = (id: string) => floors.find(f => f.id === id);
export const ahuList = () => Object.values(ahus);
