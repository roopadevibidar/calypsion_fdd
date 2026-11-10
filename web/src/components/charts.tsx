// Lightweight SVG charts. Series colours come from a validated categorical
// palette (dark surface, CVD-checked); reference lines are neutral dashed;
// status colours are reserved for thresholds and always carry a text label.
import { useEffect, useRef, useState, ReactNode } from 'react';
import { clock } from '../lib/format';

export const SERIES = ['#18A0B6', '#9670E0', '#C0841A'];
export const REF = '#A9BACD';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(160, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface Series { name: string; values: (number | null)[]; color?: string; dash?: boolean; area?: boolean; width?: number }
export interface Threshold { y: number; label: string; color: string }

function niceTicks(lo: number, hi: number, n = 4) {
  const span = hi - lo || 1, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) ?? mag * 10;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

export function LineChart({ x, series, height = 180, unit = '', thresholds = [], bands = [], yMin, yMax, xFmt = clock, legend = true, markers = [], digits = 1 }: {
  x: number[]; series: Series[]; height?: number; unit?: string; thresholds?: Threshold[]; bands?: { from: number; to: number; color: string; label?: string }[];
  yMin?: number; yMax?: number; xFmt?: (v: number) => string; legend?: boolean; markers?: { x: number; label: string }[]; digits?: number;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const L = 44, R = 12, T = 10, B = 22, H = height;
  const vals = series.flatMap(s => s.values.filter((v): v is number => v != null && Number.isFinite(v))).concat(thresholds.map(t => t.y));
  let lo = yMin ?? Math.min(...vals), hi = yMax ?? Math.max(...vals);
  if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
  if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08; if (yMin == null) lo -= pad; if (yMax == null) hi += pad;
  const x0 = x[0], x1 = x[x.length - 1] || x0 + 1;
  const X = (v: number) => L + ((v - x0) / (x1 - x0 || 1)) * (w - L - R);
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = niceTicks(lo, hi);
  const xt = Array.from({ length: Math.min(7, Math.max(2, Math.floor(w / 110))) }, (_, i) => x0 + ((x1 - x0) * i) / (Math.min(7, Math.max(2, Math.floor(w / 110))) - 1));
  const path = (vs: (number | null)[]) => { let d = '', pen = false; vs.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + X(x[i]).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; }); return d; };
  const onMove = (e: React.MouseEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left; if (px < L || px > w - R) { setHov(null); return; }
    const v = x0 + ((px - L) / (w - L - R)) * (x1 - x0);
    let best = 0; x.forEach((xv, i) => { if (Math.abs(xv - v) < Math.abs(x[best] - v)) best = i; });
    setHov(best);
  };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {legend && series.length > 1 && (
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 6, font: '400 11px var(--mono)', color: 'var(--t2)' }}>
          {series.map((s, i) => <span key={s.name} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><svg width="18" height="8"><path d="M1 4H17" stroke={s.color ?? SERIES[i]} strokeWidth="2" strokeDasharray={s.dash ? '4 3' : undefined} /></svg>{s.name}</span>)}
        </div>
      )}
      <svg width={w} height={H} onMouseMove={onMove} onMouseLeave={() => setHov(null)} style={{ display: 'block' }}>
        {bands.map((b, i) => <rect key={i} x={X(Math.max(b.from, x0))} y={T} width={Math.max(0, X(Math.min(b.to, x1)) - X(Math.max(b.from, x0)))} height={H - T - B} fill={b.color} />)}
        {ticks.map(v => <g key={v}><path d={`M${L} ${Y(v)}H${w - R}`} stroke="#16263D" /><text x={L - 6} y={Y(v) + 3} textAnchor="end" fill="#6F86A3" style={{ font: '400 9.5px var(--mono)' }}>{v}</text></g>)}
        {xt.map((v, i) => <text key={i} x={X(v)} y={H - 6} textAnchor={i === 0 ? 'start' : i === xt.length - 1 ? 'end' : 'middle'} fill="#6F86A3" style={{ font: '400 9.5px var(--mono)' }}>{xFmt(v)}</text>)}
        {thresholds.map(t => <g key={t.label}><path d={`M${L} ${Y(t.y)}H${w - R}`} stroke={t.color} strokeDasharray="5 4" strokeWidth="1.2" opacity=".85" /><text x={w - R - 2} y={Y(t.y) - 4} textAnchor="end" fill="#A9BACD" style={{ font: '500 9.5px var(--mono)' }}>{t.label}</text></g>)}
        {markers.map((m, i) => <g key={i}><path d={`M${X(m.x)} ${T}V${H - B}`} stroke="#A9BACD" strokeDasharray="2 3" /><text x={X(m.x) + 4} y={T + 9} fill="#A9BACD" style={{ font: '500 9.5px var(--mono)' }}>{m.label}</text></g>)}
        {series.map((s, i) => s.area && <path key={'a' + i} d={path(s.values) + `L${X(x[x.length - 1])} ${Y(lo)}L${X(x[0])} ${Y(lo)}Z`} fill={s.color ?? SERIES[i]} opacity=".12" />)}
        {series.map((s, i) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color ?? SERIES[i]} strokeWidth={s.width ?? 2} strokeDasharray={s.dash ? '5 4' : undefined} strokeLinejoin="round" />)}
        {hov != null && <g><path d={`M${X(x[hov])} ${T}V${H - B}`} stroke="#E6EDF5" opacity=".5" />{series.map((s, i) => s.values[hov] != null && <circle key={i} cx={X(x[hov])} cy={Y(s.values[hov]!)} r="4" fill="#0F1B2E" stroke={s.color ?? SERIES[i]} strokeWidth="2" />)}</g>}
      </svg>
      {hov != null && (
        <div className="chart-tip" style={{ left: Math.min(X(x[hov]) + 10, w - 170), top: 18 }}>
          <div className="t3">{xFmt(x[hov])}</div>
          {series.map((s, i) => <div key={s.name} style={{ display: 'flex', gap: 8, alignItems: 'center' }}><svg width="12" height="6"><path d="M0 3H12" stroke={s.color ?? SERIES[i]} strokeWidth="2" strokeDasharray={s.dash ? '3 2' : undefined} /></svg><span className="t2">{s.name}</span><span style={{ marginLeft: 'auto', color: 'var(--t1)' }}>{s.values[hov] == null ? '—' : s.values[hov]!.toFixed(digits)} {unit}</span></div>)}
        </div>
      )}
    </div>
  );
}

/** Grouped bars: actual vs expected per category (e.g. days). */
export function PairBars({ labels, a, b, aName, bName, unit = '', height = 170, highlight }: { labels: string[]; a: (number | null)[]; b: number[]; aName: string; bName: string; unit?: string; height?: number; highlight?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const L = 44, R = 8, T = 8, B = 22, H = height;
  const hi = Math.max(1, ...a.map(v => v ?? 0), ...b) * 1.1;
  const ticks = niceTicks(0, hi);
  const gw = (w - L - R) / labels.length, bw = Math.max(3, Math.min(18, (gw - 8) / 2));
  const Y = (v: number) => T + (1 - v / hi) * (H - T - B);
  const rr = (x: number, y: number, ww: number, hh: number) => { const r = Math.min(3, ww / 2, hh); return `M${x} ${y + hh}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + ww - r}Q${x + ww} ${y} ${x + ww} ${y + r}V${y + hh}Z`; };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div style={{ display: 'flex', gap: 14, marginBottom: 6, font: '400 11px var(--mono)', color: 'var(--t2)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i style={{ width: 10, height: 10, background: SERIES[0], display: 'block' }} />{aName}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><i style={{ width: 10, height: 10, border: '1.5px dashed ' + REF, display: 'block' }} />{bName}</span>
      </div>
      <svg width={w} height={H} style={{ display: 'block' }} onMouseLeave={() => setHov(null)}>
        {ticks.map(v => <g key={v}><path d={`M${L} ${Y(v)}H${w - R}`} stroke="#16263D" /><text x={L - 6} y={Y(v) + 3} textAnchor="end" fill="#6F86A3" style={{ font: '400 9.5px var(--mono)' }}>{v >= 1000 ? v / 1000 + 'k' : v}</text></g>)}
        {labels.map((l, i) => {
          const cx = L + gw * i + gw / 2, av = a[i] ?? 0;
          return (
            <g key={i} onMouseEnter={() => setHov(i)}>
              <rect x={L + gw * i} y={T} width={gw} height={H - T - B} fill={hov === i ? '#38D0E80d' : 'transparent'} />
              <path d={rr(cx - bw - 1, Y(av), bw, Y(0) - Y(av))} fill={SERIES[0]} opacity={highlight == null || highlight === i ? 1 : 0.75} />
              <path d={rr(cx + 1, Y(b[i]), bw, Y(0) - Y(b[i]))} fill="none" stroke={REF} strokeDasharray="3 2" strokeWidth="1.2" />
              <text x={cx} y={H - 6} textAnchor="middle" fill={highlight === i ? '#E6EDF5' : '#6F86A3'} style={{ font: '400 9.5px var(--mono)' }}>{l}</text>
            </g>
          );
        })}
      </svg>
      {hov != null && (
        <div className="chart-tip" style={{ left: Math.min(L + gw * hov + gw / 2 + 8, w - 170), top: 20 }}>
          <div className="t3">{labels[hov]}</div>
          <div><span className="t2">{aName}</span> {a[hov] == null ? '—' : Math.round(a[hov]!).toLocaleString('en-GB')} {unit}</div>
          <div><span className="t2">{bName}</span> {Math.round(b[hov]).toLocaleString('en-GB')} {unit}</div>
          {a[hov] != null && b[hov] > 0 && <div className="t2">{(((a[hov]! / b[hov]) - 1) * 100).toFixed(0)} % vs expected</div>}
        </div>
      )}
    </div>
  );
}

export function Spark({ values, color = SERIES[0], width = 120, height = 28, baseline: refLine }: { values: (number | null)[]; color?: string; width?: number; height?: number; baseline?: number }) {
  const v = values.filter((x): x is number => x != null);
  if (!v.length) return <svg width={width} height={height} />;
  let lo = Math.min(...v, refLine ?? Infinity), hi = Math.max(...v, refLine ?? -Infinity);
  if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
  const X = (i: number) => (i / Math.max(1, values.length - 1)) * (width - 4) + 2, Y = (x: number) => 2 + (1 - (x - lo) / (hi - lo)) * (height - 4);
  let d = '', pen = false;
  values.forEach((x, i) => { if (x == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x).toFixed(1); pen = true; });
  return (
    <svg width={width} height={height} style={{ display: 'block' }}>
      {refLine != null && <path d={`M2 ${Y(refLine)}H${width - 2}`} stroke={REF} strokeDasharray="3 2" opacity=".6" />}
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" />
    </svg>
  );
}

/** Horizontal timeline lanes (Diagnose). */
export function Lanes({ from, to, lanes, cursor, onPick, sel, labelW = 230 }: { from: number; to: number; lanes: { id: string; name: string; rule: string; color: string; segs: [number, number][]; onset: string | null; tag?: ReactNode; active: boolean }[]; cursor?: number; onPick?: (id: string) => void; sel?: string | null; labelW?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const tw = Math.max(100, w - labelW - 70);
  const X = (t: number) => ((Math.max(from, Math.min(to, t)) - from) / (to - from)) * tw;
  const ticks = Array.from({ length: 7 }, (_, i) => from + ((to - from) * i) / 6);
  return (
    <div ref={ref}>
      {lanes.map(l => (
        <div key={l.id} onClick={() => onPick?.(l.id)} style={{ display: 'grid', gridTemplateColumns: `${labelW}px ${tw}px 70px`, alignItems: 'center', height: 34, borderBottom: '1px solid #16263D', cursor: onPick ? 'pointer' : 'default', background: sel === l.id ? '#38D0E80d' : undefined }}>
          <div style={{ display: 'flex', flexDirection: 'column', paddingRight: 8, minWidth: 0 }}>
            <span style={{ font: '600 12px var(--sans)', display: 'flex', gap: 6, alignItems: 'center' }}>{l.name}{l.tag}</span>
            <span className="mono t3 ellip" style={{ fontSize: 9.5 }}>{l.rule}</span>
          </div>
          <svg width={tw} height="34" style={{ display: 'block' }}>
            <rect x="0" y="12" width={tw} height="10" fill="#0A1220" stroke="#16263D" />
            {l.segs.map(([a, b], i) => <rect key={i} x={X(a)} y="12" width={Math.max(2, X(b) - X(a))} height="10" fill={l.color} opacity=".9" />)}
            {cursor != null && <path d={`M${X(cursor)} 4V30`} stroke="#E6EDF5" strokeWidth="1" />}
          </svg>
          <span className="mono" style={{ fontSize: 11, textAlign: 'right', color: l.active ? l.color : 'var(--t3)' }}>{l.onset ?? '—'}</span>
        </div>
      ))}
      <div style={{ display: 'grid', gridTemplateColumns: `${labelW}px ${tw}px 70px`, height: 16 }}>
        <span />
        <div style={{ position: 'relative' }}>{ticks.map((t, i) => <span key={i} className="mono t3" style={{ position: 'absolute', left: X(t), transform: i === 0 ? 'none' : i === 6 ? 'translateX(-100%)' : 'translateX(-50%)', fontSize: 9.5, top: 2 }}>{clock(t)}</span>)}</div>
      </div>
    </div>
  );
}
