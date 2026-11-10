import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApi, useStream, Fault, LivePayload } from '../api';
import { C, clock, SEV_C } from '../lib/format';
import { Loading } from '../components/ui';
import { Schematic, SchemVals } from './ahu/Schematic';
import { Monitor } from './ahu/Monitor';
import { Control } from './ahu/Control';
import { Diagnose } from './ahu/Diagnose';
import { Analyse } from './ahu/Analyse';
import { Insights } from './ahu/Insights';

export interface AhuInfo {
  ahu: { id: string; floor: string; name: string; serves: string; uv: boolean; satSp: number; designFlowLs: number; fanKwDesign: number };
  zones: { id: string; label: string }[];
  live: LivePayload;
  points: { key: string; label: string; name: string; obj: string; unit: string; group: string }[];
  faults: Fault[]; counts: Record<string, number>;
  health: { groups: { name: string; sev: string; text: string; points: string[] }[]; motorScore: number };
}
export interface Series { from: number; to: number; step: number; ts: number[]; on: boolean[]; data: Record<string, (number | null)[]> }

const TABS = [['monitor', 'Monitor'], ['control', 'Control'], ['diagnose', 'Diagnose'], ['analyse', 'Analyse'], ['insights', 'Insights']] as const;
const SKEYS = 'RAT,RAH,RACO2,OAT,FADF,FAF,FLTDP,VLV,CHWF,CHWT,CHWD,COILDP,VFDC,VFDF,KW,VIB,SAT,SATSP,DSP,DSPSP,DSP2,FLOW,VAVSUM,UVI';

export function AhuPage() {
  const { id = '10F-AHU01', tab = 'monitor' } = useParams();
  const [qs] = useSearchParams();
  const nav = useNavigate();
  const info = useApi<AhuInfo>('/ahu/' + id, 30_000);
  const series = useApi<Series>(`/ahu/${id}/series?hours=24&step=2&keys=${SKEYS}`, 120_000);
  const floor = useApi<{ zones: { id: string; label: string; temp: number; ahu: string }[] }>(info.data ? '/floors/' + info.data.ahu.floor : null, 30_000);
  const stream = useStream(id);
  const live = stream?.live ?? info.data?.live;
  const [idx, setIdx] = useState<number | null>(null); // replay index; null = live
  const [playing, setPlaying] = useState(false);
  const [hl, setHl] = useState<{ comps: string[]; color: string; id: string } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const S = series.data;

  useEffect(() => { setIdx(null); setHl(null); setFocus(null); }, [id]);
  useEffect(() => {
    if (!playing || !S) return;
    const iv = setInterval(() => setIdx(i => { const n = (i ?? 0) + 2; if (n >= S.ts.length - 1) { setPlaying(false); return null; } return n; }), 60);
    return () => clearInterval(iv);
  }, [playing, S]);
  useEffect(() => {
    const f = qs.get('f');
    if (f && info.data) { const flt = info.data.faults.find(x => x.rule === f); if (flt) setHl({ comps: flt.comps, color: SEV_C[flt.sev], id: flt.id }); }
  }, [qs, info.data]);

  const vals: SchemVals | null = useMemo(() => {
    if (!live) return null;
    const p = live.pts, s = live.s;
    const num = (k: string) => (typeof p[k]?.v === 'number' ? (p[k].v as number) : null);
    if (idx != null && S) {
      const g = (k: string) => S.data[k]?.[idx] ?? null;
      const on = S.on[idx];
      return {
        on, tripped: false, rat: g('RAT') ?? 0, rah: g('RAH') ?? 0, raco2: g('RACO2') ?? 0, oat: g('OAT'), fadFb: g('FADF') ?? 0, faFlow: g('FAF') ?? 0, mat: g('RAT') ?? 0,
        filterDp: g('FLTDP') ?? 0, filterClogged: (g('FLTDP') ?? 0) > 250, chwVlv: g('VLV') ?? 0, chwFlow: g('CHWF'), coilKw: g('CHWT'), chwDt: g('CHWD'), coilDp: g('COILDP') ?? 0,
        vfdCmd: g('VFDC') ?? 0, vfdHz: g('VFDF') ?? 0, fanKw: g('KW') ?? 0, vib: g('VIB') ?? 0, sat: g('SAT') ?? 0, satSp: g('SATSP') ?? 0, dsp: g('DSP') ?? 0, dspSp: g('DSPSP') ?? 0, dsp2: g('DSP2') ?? 0,
        airflow: g('FLOW') ?? 0, vavSum: g('VAVSUM') ?? 0, uv: info.data?.ahu.uv ? [on, on] : null, uvIntensity: g('UVI') ?? 0, drainPan: false,
      };
    }
    return {
      on: s.on, tripped: s.tripped, rat: s.rat, rah: s.rah, raco2: s.raco2, oat: num('OAT'), fadFb: s.fadFb, faFlow: s.faFlow, mat: s.mat,
      filterDp: s.filterDp, filterClogged: s.filterClogged, chwVlv: s.chwVlv, chwFlow: num('CHWF'), coilKw: num('CHWT'), chwDt: num('CHWD'), coilDp: s.coilDp,
      vfdCmd: s.vfdCmd, vfdHz: s.vfdHz, fanKw: s.fanKw, vib: s.vib, sat: s.sat, satSp: s.satSp, dsp: s.dsp, dspSp: s.dspSp, dsp2: s.dsp2,
      airflow: s.airflow, vavSum: s.vavSum, uv: s.uvBanks.length ? s.uvBanks : null, uvIntensity: s.uvIntensity, drainPan: s.drainPan,
    };
  }, [live, idx, S, info.data]);

  if (!info.data || !vals) return <Loading what="LOADING UNIT" />;
  const A = info.data;
  const zones = (floor.data?.zones ?? []).filter(z => z.ahu === id).map(z => ({ label: z.label, temp: z.temp }));
  const tNow = idx != null && S ? S.ts[idx] : live!.t;
  const scrub = (e: React.MouseEvent) => {
    if (!S || !track.current) return;
    const set = (cx: number) => { const r = track.current!.getBoundingClientRect(); const k = Math.max(0, Math.min(1, (cx - r.left) / r.width)); const i = Math.round(k * (S.ts.length - 1)); setIdx(i >= S.ts.length - 2 ? null : i); setPlaying(false); };
    set(e.clientX);
    const mv = (ev: MouseEvent) => set(ev.clientX), up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  };
  const pick = (c: string) => setFocus(f => (f === c ? null : c));
  const highlight = (comps: string[], color: string, hid: string) => setHl(h => (h?.id === hid ? null : { comps, color, id: hid }));
  const satDev = S ? S.ts.map((_, i) => S.on[i] && (S.data.SAT[i] ?? 0) - (S.data.SATSP[i] ?? 0) > 2) : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '0 16px', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
        <Link to={'/building/' + A.ahu.floor} className="btn sm mono">← BUILDING</Link>
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}><b>{A.ahu.floor} {A.ahu.name}</b><span className="mono t3" style={{ fontSize: 10 }}>{A.ahu.serves} · {id}</span></div>
        <div className="tabs" style={{ borderBottom: 0 }}>
          {TABS.map(([k, l], i) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => nav(`/ahu/${id}/${k}`)}><span className="n">0{i + 1}</span>{l}</button>)}
          <button onClick={() => nav('/reports?scope=' + id)}><span className="n">06</span>Reports ↗</button>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <span className="chip cr" style={{ borderColor: '#FF7A5966' }}>{A.counts.crit} CRIT</span>
          <span className="chip am" style={{ borderColor: '#F2A93B66' }}>{A.counts.warn} WARN</span>
          <span className="chip dq" style={{ borderColor: '#8DB4FF66' }}>{A.counts.data} DATA</span>
        </div>
      </div>
      <Schematic v={vals} zones={zones} highlight={hl?.comps ?? []} hlColor={hl?.color ?? C.cy} onPick={pick} focus={focus} />
      {focus && <FocusCard comp={focus} info={A} live={live!} onClose={() => setFocus(null)} />}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 16px', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)' }}>
        <button className="btn sm" onClick={() => { if (!playing && idx == null) setIdx(0); setPlaying(p => !p); }}>{playing ? '❚❚' : '▶'}</button>
        <button className="btn sm mono" style={idx == null ? { background: C.cy, color: C.bg, borderColor: C.cy } : {}} onClick={() => { setIdx(null); setPlaying(false); }}>LIVE</button>
        <span className="mono t3" style={{ fontSize: 10 }}>24 H REPLAY</span>
        <div ref={track} onMouseDown={scrub} style={{ flex: 1, height: 26, position: 'relative', cursor: 'ew-resize', borderLeft: '1px solid var(--line)', borderRight: '1px solid var(--line)' }}>
          {S && <svg width="100%" height="26" viewBox={`0 0 ${S.ts.length} 26`} preserveAspectRatio="none" style={{ position: 'absolute', inset: 0 }}>
            {S.on.map((on, i) => on && <rect key={i} x={i} y={14} width={1.05} height={3} fill="#22385A" />)}
            {satDev.map((d, i) => d && <rect key={'d' + i} x={i} y={9} width={1.05} height={3} fill={C.cr} />)}
            <rect x={(idx ?? S.ts.length - 1) - 0.5} y={0} width={1.5} height={26} fill={idx == null ? C.cy : C.am} />
          </svg>}
          {S && [0, 0.25, 0.5, 0.75, 1].map(k => <span key={k} className="mono t3" style={{ position: 'absolute', bottom: -1, left: k * 100 + '%', transform: `translateX(${k === 0 ? '2px' : k === 1 ? 'calc(-100% - 2px)' : '-50%'})`, fontSize: 9 }}>{clock(S.from + (S.to - S.from) * k)}</span>)}
        </div>
        <span className="mono" style={{ fontSize: 11, color: idx == null ? C.cy : C.am, width: 120, textAlign: 'right' }}>{idx == null ? 'LIVE ' : 'REPLAY '}{clock(tNow)}</span>
      </div>
      <div style={{ flex: 1 }}>
        {tab === 'monitor' && <Monitor id={id} info={A} live={live!} series={S} onHighlight={highlight} hl={hl?.id ?? null} />}
        {tab === 'control' && <Control id={id} />}
        {tab === 'diagnose' && <Diagnose id={id} onHighlight={highlight} hl={hl?.id ?? null} cursor={tNow} initial={qs.get('f')} />}
        {tab === 'analyse' && <Analyse id={id} />}
        {tab === 'insights' && <Insights id={id} onHighlight={highlight} />}
      </div>
    </div>
  );
}

const GROUP_OF: Record<string, string[]> = { ra: ['ra'], fa: ['fa'], mix: ['ra', 'fa'], filter: ['filter'], coil: ['coil'], uv: ['coil'], fan: ['fan'], duct: ['duct'], vav: ['duct'] };
const UV_KEYS = ['UV', 'UVI', 'UVH', 'UVD'];

function FocusCard({ comp, info, live, onClose }: { comp: string; info: AhuInfo; live: LivePayload; onClose: () => void }) {
  const pts = info.points.filter(p => GROUP_OF[comp]?.includes(p.group) && (comp === 'uv' ? UV_KEYS.includes(p.key) : comp === 'coil' ? !UV_KEYS.includes(p.key) : true));
  const qc = (q: string) => (q === 'good' ? C.cy : q === 'stuck' ? C.dq : C.cr);
  const fmt = (v: unknown, u: string) => (v == null ? '—' : typeof v === 'number' ? v.toFixed(u === '%' || u === 'Pa' || u === 'L/s' || u === 'ppm' || u === 'h' ? 0 : 1) + (u ? ' ' + u : '') : String(v));
  return (
    <div className="panel" style={{ margin: '0 16px', borderTop: 0 }}>
      <div className="panel-h"><h2>{comp.toUpperCase()} · points</h2><span className="spacer" /><span className="mono t3" style={{ fontSize: 10 }}>BACnet/IP · Sauter DDC {info.ahu.floor} · quality: <span className="cy">good</span> <span className="dq">stuck</span> <span className="cr">missing</span></span><button className="btn sm" onClick={onClose}>✕</button></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '0 18px', padding: '4px 14px 10px' }}>
        {pts.map(p => { const v = live.pts[p.key]; return (
          <div key={p.key} style={{ display: 'grid', gridTemplateColumns: '1fr auto 8px', gap: 8, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--line-soft)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}><span style={{ fontSize: 12 }}>{p.label}</span><span className="mono t3 ellip" style={{ fontSize: 9.5 }}>{p.name} · {p.obj}</span></div>
            <span className="mono" style={{ fontSize: 12, color: qc(v?.q ?? 'good') }}>{v?.q === 'missing' ? 'not mapped' : fmt(v?.v, p.unit)}</span>
            <span style={{ width: 6, height: 6, background: qc(v?.q ?? 'good') }} />
          </div>
        ); })}
      </div>
    </div>
  );
}
