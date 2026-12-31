import { useCallback, useEffect, useRef, useState } from 'react';

export async function get<T>(path: string): Promise<T> {
  const r = await fetch('/api' + path);
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
}
export async function post<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  const v = await r.json();
  window.dispatchEvent(new Event('calypsion:changed'));
  return v;
}

/** Fetch + refresh every `pollMs`, and whenever an action changes server state. */
export function useApi<T>(path: string | null, pollMs = 30_000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  const load = useCallback(() => {
    if (!path) return;
    get<T>(path)
      .then(d => { window.dispatchEvent(new Event('calypsion:online')); if (live.current) { setData(d); setError(null); } })
      .catch(e => { window.dispatchEvent(new Event('calypsion:offline')); if (live.current) setError(String(e)); });
  }, [path]);
  useEffect(() => {
    live.current = true;
    setData(null);
    load();
    const iv = pollMs ? setInterval(load, pollMs) : undefined;
    const on = () => load();
    window.addEventListener('calypsion:changed', on);
    return () => { live.current = false; if (iv) clearInterval(iv); window.removeEventListener('calypsion:changed', on); };
  }, [load, pollMs]);
  return { data, error, reload: load };
}

export interface StreamMsg { t: number; clock: string; day: string; counts: Record<string, number>; live?: LivePayload; weather?: { db: number; rh: number; wb: number } }
export interface LivePayload { t: number; clock: string; s: AhuSample; pts: Record<string, { v: number | string | boolean | null; q: 'good' | 'stuck' | 'missing' }> }

/** Server-sent live updates (clock, fault counts and optionally one unit's live sample). */
export function useStream(ahu?: string) {
  const [msg, setMsg] = useState<StreamMsg | null>(null);
  useEffect(() => {
    const es = new EventSource('/api/stream' + (ahu ? '?ahu=' + encodeURIComponent(ahu) : ''));
    es.onmessage = e => setMsg(JSON.parse(e.data));
    return () => es.close();
  }, [ahu]);
  return msg;
}

// ---------------------------------------------------------------- shared types
export type Sev = 'crit' | 'warn' | 'data' | 'info' | 'ok';
export interface Fault {
  id: string; rule: string; problem?: string; category: string; sev: Sev; title: string; line: string; impact?: string; next?: string;
  since: number; sinceLabel: string; floor: string; equip: string; equipLabel: string; ahu?: string; comps: string[]; points: string[]; link: string;
}
export interface AhuSample {
  t: number; sched: boolean; on: boolean; tripped: boolean; trip?: { code: string; text: string; manualReset: boolean }; mode: string; occ: number;
  oat: number; rat: number; rah: number; raco2: number; mat: number; sat: number; satSp: number;
  fadCmd: number; fadFb: number; faFlow: number; vfdCmd: number; vfdHzExp: number; vfdHz: number; speed: number;
  airflow: number; vavSum: number; branch: { id: string; expected: number; measured: number; dsp: number }[];
  dsp: number; dspSp: number; dsp1: number; dsp2: number; fanKw: number; fanA: number; vib: number; bearingC: number; runHours: number;
  filterDp: number; filterClogged: boolean; coilDp: number; chwVlv: number; chwFlow: number; chws: number; chwr: number; chwDt: number; coilKw: number;
  drainPan: boolean; uvBanks: boolean[]; uvIntensity: number; uvHours: number; uvDoorOpen: boolean; coolKwE: number; totalKw: number;
}
export interface Problem { id: string; title: string; words: string; tier: 'A' | 'B' | 'C' | 'S'; route: string; where: string; how: string; view3d?: string | null; open?: number; top?: Fault | null }
