export const C = { cy: '#38D0E8', am: '#F2A93B', cr: '#FF7A59', dq: '#8DB4FF', ok: '#5BD6A0', t1: '#E6EDF5', t2: '#A9BACD', t3: '#6F86A3', ln: '#22385A', bg: '#0A1220', panel: '#0F1B2E' };
export const SEV_C: Record<string, string> = { crit: C.cr, warn: C.am, data: C.dq, info: C.cy, ok: C.t3 };
export const SEV_L: Record<string, string> = { crit: 'CRIT', warn: 'WARN', data: 'DATA', info: 'INFO', ok: 'NORMAL' };

export const f0 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : (Math.round(x) || 0).toLocaleString('en-GB'));
export const f1 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : x.toFixed(1));
export const f2 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : x.toFixed(2));
export const pct = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? '—' : Math.abs(x) < 0.5 * 10 ** -d ? (0).toFixed(d) + ' %' : (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d) + ' %');
export const kwh = (x: number) => (x >= 10_000 ? (x / 1000).toFixed(x >= 100_000 ? 0 : 1) + ' MWh' : f0(x) + ' kWh');
export const money = (x: number, cur = '₹') => cur + (x >= 1e7 ? (x / 1e7).toFixed(2) + ' Cr' : x >= 1e5 ? (x / 1e5).toFixed(1) + ' L' : f0(x));

let OFF = 330;
/** Site UTC offset (minutes), set from /api/meta at startup. */
export const setSiteOffset = (m: number) => { OFF = m; };
export const clock = (t: number) => { const d = new Date(t + OFF * 60_000); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
export const localHour = (t: number) => { const d = new Date(t + OFF * 60_000); return d.getUTCHours() + d.getUTCMinutes() / 60; };

/** Temperature colour ramp from the mockup (12 °C blue → 33 °C red). */
const TS: [number, number[]][] = [[12, [76, 155, 255]], [20, [190, 205, 222]], [28, [242, 169, 59]], [33, [255, 122, 89]]];
export function tempRgb(T: number) {
  T = Math.max(12, Math.min(33, T));
  for (let i = 0; i < 3; i++) { const [a, ca] = TS[i], [b, cb] = TS[i + 1]; if (T <= b) { const k = (T - a) / (b - a); return ca.map((c, j) => Math.round(c + (cb[j] - c) * k)); } }
  return TS[3][1];
}
export const tc = (T: number, a?: number) => { const c = tempRgb(T); return a == null ? `rgb(${c})` : `rgba(${c},${a})`; };
/** Zone temperatures map to the warm end of the ramp. */
export const zoneTc = (T: number, a?: number) => tc(12 + (T - 22.5) / 5 * 16, a);
export const hexA = (h: string, a: number) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
export const ramp3 = (x: number, lo: number, mid: number, hi: number) => (x >= hi ? C.cr : x >= mid ? C.am : x >= lo ? C.cy : C.t3);
