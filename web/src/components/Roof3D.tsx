import { useEffect, useMemo, useRef, useState } from 'react';
import { mountRoof, RoofApi, ROOF_GROUPS, UnitState, Sev } from '../lib/roof3d';
import { mountPipeDetail, PipeApi } from '../lib/pipe3d';
import { C, SEV_C, f0, f1 } from '../lib/format';
import { Seg, SevPill } from './ui';

export interface RoofData {
  plant: { towers: { id: string; on: boolean; approach: number; cws: number; fanHz: number; basinPct: number; overflow: boolean }[] };
  hotWater: { hp: string; tank: string; running: boolean; cop: number; top: number; bottom: number; daysSinceCycle: number }[];
  vrv: { id: string; serves: string; on: boolean; comp: number; kw: number; error: { code: string; text: string } | null }[];
  tfa: { id: string; serves: string; on: boolean; supplyDp: number; valveCmd: number; valveFb: number }[];
  fans: { id: string; serves: string; ageDays: number; overdue: boolean }[];
  findings: { id: string; problem: string; sev: string; title: string; line: string; detail: string; next: string; equip: string; anchor: string }[];
}
export type Group = 'all' | 'towers' | 'hotwater' | 'vrv' | 'tfa' | 'fans';

/** Turn the plant API payload into per-unit 3D states (colour, label, fan speed). */
function statesFrom(d: RoofData): Record<string, UnitState & { kind: string; rows: [string, string][]; anchor: string }> {
  const fsev = (id: string) => { const f = d.findings.filter(x => x.equip === id); return (f.find(x => x.sev === 'crit') ? 'crit' : f.find(x => x.sev === 'warn') ? 'warn' : f.find(x => x.sev === 'data') ? 'data' : null) as Sev | null; };
  const out: Record<string, UnitState & { kind: string; rows: [string, string][]; anchor: string }> = {};
  for (const c of d.plant.towers) out[c.id] = { kind: 'Cooling tower', anchor: 'towers', sev: fsev(c.id) ?? (c.on ? 'ok' : 'off'), on: c.on, fanHz: c.fanHz, overflow: c.overflow, label: c.on ? `approach ${f1(c.approach)} K` : 'off', rows: [['Approach to wet bulb', c.on ? f1(c.approach) + ' K' : '—'], ['Condenser water out', c.on ? f1(c.cws) + ' °C' : '—'], ['Fan', c.on ? f0(c.fanHz) + ' Hz' : 'off'], ['Basin level', f0(c.basinPct) + ' %' + (c.overflow ? ' · overflowing' : '')]] };
  for (const h of d.hotWater) {
    out[h.hp] = { kind: 'Air-source heat pump', anchor: 'hotwater', sev: h.running ? 'ok' : 'off', on: h.running, fanHz: 40, label: h.running ? `COP ${f1(h.cop)}` : 'standby', rows: [['Status', h.running ? 'running' : 'standby'], ['COP', h.running ? f1(h.cop) : '—'], ['Heats', h.tank]] };
    out[h.tank] = { kind: 'Hot-water tank', anchor: 'hotwater', sev: fsev(h.tank) ?? 'ok', label: `bottom ${f0(h.bottom)} °C`, rows: [['Top', f1(h.top) + ' °C'], ['Bottom', f1(h.bottom) + ' °C'], ['Last 60 °C cycle', f0(h.daysSinceCycle) + ' days ago']] };
  }
  for (const v of d.vrv) out[v.id] = { kind: 'VRV outdoor unit', anchor: 'vrv', sev: fsev(v.id) ?? (v.on ? 'ok' : 'off'), on: v.on, fanHz: 20 + v.comp / 3, label: v.error ? v.error.code : v.on ? 'run' : 'off', rows: [['Serves', v.serves], ['Status', v.error ? `${v.error.code} · ${v.error.text}` : v.on ? 'running' : 'off'], ['Compressor', f0(v.comp) + ' %'], ['Power', f1(v.kw) + ' kW']] };
  for (const u of d.tfa) out[u.id] = { kind: 'Treated fresh-air unit', anchor: 'tfa', sev: fsev(u.id) ?? (u.on ? 'ok' : 'off'), label: `dp ${f1(u.supplyDp)} °C`, rows: [['Serves', u.serves], ['Supply dew point', f1(u.supplyDp) + ' °C (target 13)'], ['CHW valve cmd / fb', `${f0(u.valveCmd)} / ${f0(u.valveFb)} %`]] };
  for (const f of d.fans) out[f.id] = { kind: 'Stair pressurisation fan', anchor: 'fans', sev: fsev(f.id) ?? 'ok', on: false, label: f.overdue ? 'test overdue' : 'tested', rows: [['Serves', f.serves], ['Last weekly test', f0(f.ageDays) + ' days ago']] };
  return out;
}

/** Interactive 3D model of the roof plant, coloured by live fault status. */
export function Roof3D({ data, focus, onFocus, height = 520 }: { data: RoofData; focus: Group; onFocus: (g: Group) => void; height?: number }) {
  const host = useRef<HTMLDivElement>(null), api = useRef<RoofApi | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const states = useMemo(() => statesFrom(data), [data]);
  useEffect(() => {
    try { api.current = mountRoof(host.current!, { onPick: id => setSelected(s => (s === id ? null : id)) }); } catch (e) { console.error(e); setFailed(true); }
    return () => api.current?.dispose();
  }, []);
  useEffect(() => { api.current?.update(states, selected); }, [states, selected]);
  useEffect(() => { api.current?.focus(focus); }, [focus]);
  useEffect(() => { if (selected) api.current?.focus(selected); }, [selected]);
  const S = selected ? states[selected] : null;
  const findings = selected ? data.findings.filter(f => f.equip === selected) : [];
  const alerts = Object.entries(states).filter(([, s]) => s.sev === 'crit' || s.sev === 'warn' || s.sev === 'data');
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', border: '1px solid var(--line)', background: 'radial-gradient(ellipse at 50% 40%, #13233A 0%, #0A1220 75%)' }}>
      <div style={{ position: 'relative', height }}>
        <div ref={host} style={{ position: 'absolute', inset: 0 }} />
        {failed && <div className="empty" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>3D view needs WebGL, which this browser has turned off.</div>}
        <div style={{ position: 'absolute', left: 12, top: 10, background: '#0A1220f0' }}>
          <Seg value={focus} onChange={g => { setSelected(null); onFocus(g); }} options={(['all', 'towers', 'hotwater', 'vrv', 'tfa', 'fans'] as Group[]).map(k => [k, ROOF_GROUPS[k].label.toUpperCase()] as [Group, string])} />
        </div>
        <div className="mono t3" style={{ position: 'absolute', left: 12, bottom: 10, fontSize: 10.5, display: 'flex', gap: 12, flexWrap: 'wrap', background: '#0A1220e0', padding: '3px 8px' }}>
          {(['crit', 'warn', 'data'] as const).map(s => <span key={s} style={{ display: 'flex', alignItems: 'center', gap: 5, color: C.t2 }}><i style={{ width: 8, height: 8, background: SEV_C[s], display: 'block' }} />{s.toUpperCase()}</span>)}
          <span>Drag to orbit · scroll to zoom · right-drag to pan · click a unit</span>
        </div>
      </div>
      <aside style={{ borderLeft: '1px solid var(--line)', background: '#0A1220ee', height, overflowY: 'auto' }}>
        {S && selected ? (
          <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><b className="mono" style={{ fontSize: 16 }}>{selected}</b>{S.sev !== 'ok' && S.sev !== 'off' && <SevPill sev={S.sev} />}<span style={{ flex: 1 }} /><button className="btn sm" onClick={() => setSelected(null)}>✕</button></div>
            <span className="t2" style={{ fontSize: 12 }}>{S.kind}</span>
            {S.rows.map(([k, v]) => <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, borderBottom: '1px solid var(--line-soft)', padding: '4px 0' }}><span className="t2" style={{ fontSize: 12 }}>{k}</span><span className="mono" style={{ fontSize: 12, textAlign: 'right' }}>{v}</span></div>)}
            {findings.map(f => (
              <div key={f.id} style={{ border: `1px solid ${SEV_C[f.sev]}66`, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <b style={{ color: SEV_C[f.sev], fontSize: 12.5 }}>{f.title}</b>
                <span style={{ fontSize: 12 }}>{f.detail}</span>
                <span className="t2" style={{ fontSize: 12 }}>→ {f.next}</span>
              </div>
            ))}
            <a href={'#' + S.anchor} className="mono" style={{ fontSize: 10.5 }}>DETAILS BELOW ↓</a>
          </div>
        ) : (
          <div style={{ padding: '12px 14px' }}>
            <div className="label" style={{ marginBottom: 6 }}>Needs attention · {alerts.length}</div>
            {alerts.map(([id, s]) => (
              <div key={id} className="list-row click" style={{ padding: '7px 0' }} onClick={() => setSelected(id)}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><i style={{ width: 8, height: 8, background: SEV_C[s.sev], display: 'block' }} /><b className="mono">{id}</b><span className="t2" style={{ fontSize: 11.5 }}>{s.label}</span></div>
                <span className="t3" style={{ fontSize: 11, paddingLeft: 16 }}>{s.kind}</span>
              </div>
            ))}
            <p className="t3" style={{ fontSize: 11.5, marginTop: 10 }}>Layout modelled from the site-walk photos of the roof. Colours, fan speeds and the tower overflow follow live plant data.</p>
          </div>
        )}
      </aside>
    </div>
  );
}

/** Energy-valve condensation detail (S01): drips while chilled water flows. */
export function PipeDetail3D({ wet, flowing, label, height = 240 }: { wet: boolean; flowing: boolean; label: string; height?: number }) {
  const host = useRef<HTMLDivElement>(null), api = useRef<PipeApi | null>(null);
  useEffect(() => { try { api.current = mountPipeDetail(host.current!); } catch (e) { console.error(e); } return () => api.current?.dispose(); }, []);
  useEffect(() => { api.current?.update({ wet, flowing, label }); }, [wet, flowing, label]);
  return <div ref={host} style={{ position: 'relative', height, border: '1px solid var(--line)', background: 'radial-gradient(ellipse at 50% 30%, #1a2a40 0%, #0A1220 80%)' }} />;
}
