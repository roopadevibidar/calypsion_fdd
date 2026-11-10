// Approved operator writes (BACnet priority 8) and accepted scenario
// playbooks. The simulator reads these so approved changes show up in the
// live data, the same way a real write would.

export interface AhuOverride { satSp?: number; dspSp?: number; mode?: 'AUTO' | 'HAND' | 'OFF'; faMin?: number; until: number }
export interface Playbook { id: string; kind: 'setback' | 'optimal-start' | 'dcv' | 'room-dcv'; target: string; from: number; params: Record<string, number | string> }

const ahuOv = new Map<string, AhuOverride[]>();
export const playbooks: Playbook[] = [];

export function addAhuOverride(id: string, ov: AhuOverride) {
  const list = ahuOv.get(id) ?? [];
  list.push(ov);
  ahuOv.set(id, list);
}
export function releaseAhuOverride(id: string, key: keyof Omit<AhuOverride, 'until'>, t: number) {
  for (const o of ahuOv.get(id) ?? []) if (o[key] !== undefined && o.until > t) o.until = t;
}
/** Effective override fields for an AHU at time t (later writes win). */
export function ahuOverrideAt(id: string, t: number): Omit<AhuOverride, 'until'> {
  const out: Omit<AhuOverride, 'until'> = {};
  for (const o of ahuOv.get(id) ?? []) {
    if (o.until <= t) continue;
    if (o.satSp !== undefined) out.satSp = o.satSp;
    if (o.dspSp !== undefined) out.dspSp = o.dspSp;
    if (o.mode !== undefined) out.mode = o.mode;
    if (o.faMin !== undefined) out.faMin = o.faMin;
  }
  return out;
}
export const activePlaybook = (kind: Playbook['kind'], target: string, t: number) =>
  playbooks.find(p => p.kind === kind && p.target === target && p.from <= t);

/** Run `fn` with a temporary override in place (for what-if projections). */
export function withTempOverride<T>(id: string, ov: AhuOverride, fn: () => T): T {
  const list = ahuOv.get(id) ?? [];
  list.push(ov); ahuOv.set(id, list);
  try { return fn(); } finally { list.splice(list.indexOf(ov), 1); }
}
