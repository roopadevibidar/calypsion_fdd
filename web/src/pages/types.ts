// Response shapes for the analytics endpoints.
export interface MotorHealth {
  id: string; floor: string; name: string; score: number; status: 'ok' | 'watch' | 'alert' | 'danger';
  kwNow: number; kwExpected: number; residualPct: number; vib: number; vibZone: string; bearingC: number; runHours: number; ampsNow: number;
  trend: { day: string; residualPct: number | null; vib: number | null }[]; diagnosis: string; action: string;
}
export interface CoilHealth {
  id: string; floor: string; name: string; dpNow: number; dpNorm: number; dpRef: number; dpRatio: number; approachK: number; chwDt: number; chwDtDesign: number;
  uaNow: number | null; uaRef: number | null; uaLossPct: number | null; foulingKperKw: number | null; drainPan: boolean; drainEventsToday: number; evQuality: string;
  dpTrend: { day: string; ratio: number | null }[]; uaTrend: { day: string; ua: number | null; dt: number | null }[];
  airSide: 'clean' | 'fouling' | 'dirty'; waterSide: 'normal' | 'scaling' | 'unknown'; diagnosis: string[]; actions: string[];
}
export interface DuctLeak {
  id: string; floor: string; name: string; supplyLs: number; vavSumLs: number; leakPct: number; status: 'ok' | 'leak';
  branches: { id: string; label: string; expectedLs: number; measuredLs: number; gapPct: number; dspPa: number; suspect: boolean }[];
  trend: { day: string; leakPct: number | null }[]; fanPenaltyKw: number; penaltyKwhYear: number; penaltyCostYear: number; diagnosis: string;
}
export interface UnitEnergy {
  id: string; floor: string; name: string; nowKw: number; fanKw: number; coolKw: number;
  today: { actual: number; expected: number; fanA: number; fanE: number; coolA: number; coolE: number };
  week: { day: string; actual: number; expected: number }[]; forecast: { day: string; expected: number; oatMax: number }[];
  devPct: number; fanDevPct: number; coolDevPct: number; flag: 'high' | 'low' | 'ok'; r2: number; baselineFrom: string; baselineTo: string; costToday: number; co2TodayKg: number;
}
