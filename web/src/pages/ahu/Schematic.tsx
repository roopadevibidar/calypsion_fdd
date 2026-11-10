import { C, tc, f0, f1 } from '../../lib/format';

export interface SchemVals {
  on: boolean; tripped: boolean; rat: number; rah: number; raco2: number; oat: number | null; fadFb: number; faFlow: number; mat: number;
  filterDp: number; filterClogged: boolean; chwVlv: number; chwFlow: number | null; coilKw: number | null; chwDt: number | null; coilDp: number;
  vfdCmd: number; vfdHz: number; fanKw: number; vib: number; sat: number; satSp: number; dsp: number; dspSp: number; dsp2: number;
  airflow: number; vavSum: number; uv: boolean[] | null; uvIntensity: number; drainPan: boolean;
}

/** Live AHU schematic. Components are clickable; highlighted components pulse in the fault colour. */
export function Schematic({ v, zones, highlight, hlColor, onPick, focus }: { v: SchemVals; zones: { label: string; temp: number }[]; highlight: string[]; hlColor: string; onPick: (c: string) => void; focus: string | null }) {
  const air = (T: number) => (v.on ? tc(T) : C.t3);
  const hl = (c: string) => (highlight.includes(c) ? { stroke: hlColor, className: 'hlpulse' } : focus === c ? { stroke: C.cy } : {});
  const dev = v.sat - v.satSp;
  const fanDur = v.on && v.vfdHz > 1 ? (50 / v.vfdHz) * 0.5 : 0;
  const Box = ({ id, x, y, w, h, children }: { id: string; x: number; y: number; w: number; h: number; children?: React.ReactNode }) => {
    const s = hl(id);
    return (
      <g onClick={() => onPick(id)} style={{ cursor: 'pointer' }}>
        <rect x={x} y={y} width={w} height={h} fill={s.stroke ? s.stroke + '14' : 'transparent'} stroke={s.stroke ?? '#22385A'} strokeWidth={s.stroke ? 1.5 : 1} className={s.className} strokeDasharray={focus === id && !highlight.includes(id) ? '4 3' : undefined} />
        {children}
      </g>
    );
  };
  const T = (x: number, y: number, s: string, o: { c?: string; size?: number; w?: number; a?: 'start' | 'middle' | 'end' } = {}) => <text x={x} y={y} fill={o.c ?? C.t2} textAnchor={o.a ?? 'start'} style={{ font: `${o.w ?? 400} ${o.size ?? 10}px var(--mono)` }}>{s}</text>;
  return (
    <svg viewBox="0 0 1440 232" style={{ width: '100%', display: 'block', background: '#0A1220' }}>
      <style>{`.hlpulse{animation:hlp 1.2s ease-in-out infinite}@keyframes hlp{50%{stroke-opacity:.35}}.fanrot{transform-origin:545px 100px;animation:spin linear infinite}@keyframes spin{to{transform:rotate(360deg)}}.flow{animation:dash 1s linear infinite}@keyframes dash{to{stroke-dashoffset:-24}}`}</style>
      {/* air paths */}
      <path d="M20 64H170L250 100H640" stroke={air(v.rat)} strokeWidth="14" opacity=".14" fill="none" />
      <path d="M20 138H170L250 100" stroke={air(v.oat ?? v.mat)} strokeWidth="14" opacity=".14" fill="none" />
      <path d="M640 100H1236" stroke={air(v.sat)} strokeWidth="30" opacity=".16" fill="none" />
      {v.on && <path d="M20 64H170L250 100H1236" stroke={air(v.sat)} strokeWidth="1.5" strokeDasharray="6 18" className="flow" fill="none" style={{ animationDuration: Math.max(0.3, fanDur * 3) + 's' }} />}
      {/* return air */}
      <Box id="ra" x={16} y={36} w={158} h={56}><rect x={17} y={37} width={156} height={54} fill="#0A1220" />{T(24, 50, 'RETURN AIR', { size: 9.5, c: C.t3 })}{T(24, 67, `${f1(v.rat)} °C · ${f0(v.rah)} %RH`, { c: C.t1, size: 11, w: 500 })}{T(24, 82, `CO₂ ${f0(v.raco2)} ppm`, { size: 10, c: v.raco2 > 1000 ? C.am : C.t2 })}</Box>
      <Box id="fa" x={16} y={110} w={158} h={56}><rect x={17} y={111} width={156} height={54} fill="#0A1220" />{T(24, 124, 'FRESH AIR', { size: 9.5, c: C.t3 })}{T(24, 141, `OAT ${v.oat == null ? 'NOT MAPPED' : f1(v.oat) + ' °C'}`, { c: v.oat == null ? C.cr : C.t1, size: 11, w: 500 })}{T(24, 156, `dmpr ${f0(v.fadFb)} % · ${f0(v.faFlow)} L/s`, { size: 10 })}</Box>
      <Box id="mix" x={180} y={26} w={100} h={140}>{T(230, 38, 'MIX BOX', { size: 9.5, c: C.t3, a: 'middle' })}{T(230, 156, `MA ${f1(v.mat)} °C`, { size: 10, a: 'middle' })}</Box>
      {/* filter */}
      <Box id="filter" x={286} y={42} w={44} h={120}>
        <path d={Array.from({ length: 9 }, (_, i) => `${i ? 'L' : 'M'}${i % 2 ? 318 : 298} ${48 + i * 13}`).join('')} stroke={v.filterClogged ? C.am : C.t3} fill="none" strokeWidth="1.5" />
      </Box>
      {T(308, 180, v.filterClogged ? 'CLOGGED' : 'FILTER', { a: 'middle', c: v.filterClogged ? C.am : C.t3, w: 600 })}
      {T(308, 192, `${f0(v.filterDp)} Pa`, { a: 'middle', size: 9.5 })}
      {/* coil + UV */}
      <Box id="coil" x={344} y={42} w={76} h={120}>
        {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M352 ${52 + i * 16}H412`} stroke={v.on && v.chwVlv > 1 ? (dev > 2 ? C.cr : C.dq) : C.t3} strokeWidth="1.2" />)}
        {T(382, 36, 'CHW COIL', { size: 9.5, c: C.t3, a: 'middle' })}
      </Box>
      {v.uv && (
        <g onClick={() => onPick('uv')} style={{ cursor: 'pointer' }}>
          <rect x={424} y={42} width={22} height={120} fill="transparent" stroke={hl('uv').stroke ?? '#22385A'} className={hl('uv').className} />
          {v.uv.map((on, i) => <rect key={i} x={430 + i * 6} y={50} width={3} height={104} fill={on ? '#B98CF5' : '#22385A'} opacity={on ? 0.9 : 1} />)}
          {T(435, 36, 'UV-C', { size: 9.5, c: C.t3, a: 'middle' })}
          {T(435, 176, `${f0(v.uvIntensity)} %`, { size: 9.5, a: 'middle', c: v.uv.some(b => !b) && v.on ? C.am : C.t2 })}
        </g>
      )}
      {T(352, 180, `VLV ${f0(v.chwVlv)} %`, { c: v.chwVlv >= 95 ? C.cr : C.t1, w: 600 })}
      {T(352, 194, `${v.chwFlow == null ? '— L/s' : f1(v.chwFlow) + ' L/s'} · ${v.coilKw == null ? '— kW' : f0(v.coilKw) + ' kW'}`, { size: 9.5, c: v.chwFlow === 0 && v.chwVlv > 20 ? C.dq : C.t2 })}
      {T(352, 207, `ΔT ${v.chwDt == null ? '—' : f1(v.chwDt) + ' K'} · coil ΔP ${f0(v.coilDp)} Pa${v.drainPan ? ' · DRAIN HIGH' : ''}`, { size: 9.5, c: v.drainPan ? C.am : C.t3 })}
      {/* fan */}
      <Box id="fan" x={501} y={56} w={88} h={88}>
        <circle cx="545" cy="100" r="38" fill="none" stroke={v.tripped ? C.cr : '#22385A'} />
        <g className={fanDur ? 'fanrot' : ''} style={{ animationDuration: fanDur + 's' }}>
          {Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3; return <path key={i} d={`M${545 + Math.cos(a) * 7} ${100 + Math.sin(a) * 7}Q${545 + Math.cos(a + 0.4) * 22} ${100 + Math.sin(a + 0.4) * 22} ${545 + Math.cos(a + 0.25) * 35} ${100 + Math.sin(a + 0.25) * 35}`} stroke="#A9BACD" strokeWidth="1.5" fill="none" />; })}
        </g>
      </Box>
      {T(545, 44, 'SUPPLY FAN', { size: 9.5, c: C.t3, a: 'middle' })}
      {T(545, 160, v.tripped ? 'TRIPPED' : v.on ? 'ON · AUTO' : 'OFF', { a: 'middle', c: v.tripped ? C.cr : v.on ? C.cy : C.t3, w: 600 })}
      <g onClick={() => onPick('fan')} style={{ cursor: 'pointer' }}>
        <rect x={573} y={172} width={170} height={46} fill="transparent" stroke={Math.abs(v.vfdHz - v.vfdCmd / 2) > 5 && v.on ? C.am : '#22385A'} />
        {T(581, 186, `VFD cmd ${f0(v.vfdCmd)} % → ${f1(v.vfdHz)} Hz`, { c: Math.abs(v.vfdHz - v.vfdCmd / 2) > 5 && v.on ? C.am : C.t1, size: 10.5, w: 500 })}
        {T(581, 200, `${f1(v.fanKw)} kW · vib ${f1(v.vib)} mm/s`, { size: 9.5, c: v.vib > 2.8 ? C.am : C.t2 })}
        {T(581, 212, `${f0(v.airflow)} L/s supply`, { size: 9.5, c: C.t3 })}
      </g>
      {/* supply duct */}
      <Box id="duct" x={640} y={72} w={592} h={56} />
      {T(660, 30, 'SUPPLY AIR', { size: 9.5, c: C.t3 })}
      <text x={660} y={60} fill={air(v.sat)} style={{ font: '500 28px var(--mono)' }}>{f1(v.sat)}<tspan style={{ fontSize: 12 }} fill={C.t2}> °C</tspan></text>
      {T(780, 44, `SP ${f1(v.satSp)} °C`, { c: C.t2, size: 11 })}
      {T(780, 60, `${dev >= 0 ? '+' : '−'}${f1(Math.abs(dev))} K vs SP`, { c: !v.on ? C.t3 : dev > 2 ? C.cr : C.cy, size: 11, w: 600 })}
      {T(820, 154, 'DUCT STATIC AVG · DSP 02', { size: 9.5, c: C.t3 })}
      <text x={820} y={180} fill={v.on && v.dsp > v.dspSp + 50 ? C.am : C.t1} style={{ font: '500 18px var(--mono)' }}>{f0(v.dsp)}<tspan fill={C.t2} style={{ fontSize: 11 }}> Pa · SP {f0(v.dspSp)} · {f0(v.dsp2)} Pa</tspan></text>
      {T(1060, 154, 'Σ VAV AIRFLOW', { size: 9.5, c: C.t3 })}
      <text x={1060} y={180} fill={v.airflow > 0 && 1 - v.vavSum / v.airflow > 0.1 ? C.am : C.t1} style={{ font: '500 18px var(--mono)' }}>{f0(v.vavSum)}<tspan fill={C.t2} style={{ fontSize: 11 }}> L/s · {v.airflow > 0 ? f0(Math.max(0, (1 - v.vavSum / v.airflow) * 100)) : '—'} % lost</tspan></text>
      {/* VAV spine */}
      <g onClick={() => onPick('vav')} style={{ cursor: 'pointer' }}>
        <rect x={1240} y={10} width={192} height={214} fill="transparent" stroke={hl('vav').stroke ?? '#22385A'} className={hl('vav').className} />
        {T(1248, 24, 'ZONES SERVED', { size: 9.5, c: C.t3 })}
        {zones.map((z, i) => (
          <g key={i}>
            <rect x={1248} y={32 + i * 30} width={176} height={24} fill="transparent" stroke={tc(12 + (z.temp - 22.5) / 5 * 16)} />
            {T(1254, 48 + i * 30, z.label, { size: 10, c: C.t2 })}
            {T(1418, 48 + i * 30, f1(z.temp) + ' °C', { size: 10.5, c: tc(12 + (z.temp - 22.5) / 5 * 16), a: 'end', w: 600 })}
          </g>
        ))}
      </g>
    </svg>
  );
}
