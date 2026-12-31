import { useApi } from '../api';
import { f0, f1 } from '../lib/format';
import { LineChart, REF } from './charts';

export interface WeatherNow { db: number; rh: number; wb: number; dp: number; h: number; pressure: number; windMs: number; windDir: number; rainMm: number }
interface WeatherView { now: WeatherNow; series: { t: number; db: number; wb: number; dp: number; rh: number }[]; altitudeM: number }

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg: number) => DIRS[Math.round(deg / 45) % 8];

function Compass({ deg, size = 64 }: { deg: number; size?: number }) {
  const r = size / 2 - 4, c = size / 2, a = ((deg - 90) * Math.PI) / 180;
  return (
    <svg width={size} height={size} style={{ display: 'block', flex: 'none' }} aria-label={`Wind from ${f0(deg)}°`}>
      <circle cx={c} cy={c} r={r} fill="none" stroke="#22385A" strokeWidth="6" />
      <path d={`M${c} ${c}L${c + Math.cos(a) * (r - 2)} ${c + Math.sin(a) * (r - 2)}`} stroke="#E6EDF5" strokeWidth="2" />
      <circle cx={c + Math.cos(a) * r} cy={c + Math.sin(a) * r} r="4" fill="#C0841A" />
      {['N', 'E', 'S', 'W'].map((d, i) => { const b = ((i * 90 - 90) * Math.PI) / 180; return <text key={d} x={c + Math.cos(b) * (r - 10)} y={c + Math.sin(b) * (r - 10) + 3} textAnchor="middle" fill="#6F86A3" style={{ font: '500 8px var(--mono)' }}>{d}</text>; })}
    </svg>
  );
}

/** Rooftop weather station: the BMS quantities plus wet bulb, dew point and enthalpy, which drive tower, coil and fresh-air checks. */
export function WeatherPanel({ compact = false, chart = true }: { compact?: boolean; chart?: boolean }) {
  const d = useApi<WeatherView>('/weather', 60_000);
  if (!d.data) return null;
  const w = d.data.now, s = d.data.series;
  const cells: [string, string, string][] = [
    ['Dry bulb', f1(w.db), '°C'], ['Rel. humidity', f0(w.rh), '%'], ['Wet bulb', f1(w.wb), '°C'], ['Dew point', f1(w.dp), '°C'],
    ['Pressure', f0(w.pressure), 'hPa'], ['Enthalpy', f1(w.h), 'kJ/kg'], ['Wind', f1(w.windMs), 'm/s'], ['Rain', f1(w.rainMm), 'mm'],
  ];
  if (compact) {
    return (
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', background: '#0A1220e6', border: '1px solid var(--line)', padding: '8px 12px' }}>
        <Compass deg={w.windDir} size={46} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, auto)', gap: '2px 14px' }}>
          {cells.slice(0, 4).map(([l, v, u]) => <div key={l} style={{ display: 'flex', flexDirection: 'column' }}><span className="label" style={{ fontSize: 9 }}>{l}</span><span className="mono" style={{ fontSize: 13 }}>{v} <span className="t3" style={{ fontSize: 10 }}>{u}</span></span></div>)}
        </div>
        <span className="mono t3" style={{ fontSize: 9.5, alignSelf: 'flex-end' }}>WEATHER STATION · {compass(w.windDir)} {f1(w.windMs)} m/s</span>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <Compass deg={w.windDir} size={92} />
          <span className="mono t2" style={{ fontSize: 10.5 }}>{compass(w.windDir)} · {f0(w.windDir)}°</span>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(80px, 1fr))', gap: 10 }}>
          {cells.map(([l, v, u]) => <div key={l} style={{ display: 'flex', flexDirection: 'column' }}><span className="label">{l}</span><span className="mono" style={{ fontSize: 18 }}>{v} <span className="t3" style={{ fontSize: 11 }}>{u}</span></span></div>)}
        </div>
      </div>
      {chart && <LineChart x={s.map(p => p.t)} height={130} unit="°C" series={[{ name: 'Dry bulb', values: s.map(p => p.db) }, { name: 'Wet bulb', values: s.map(p => p.wb), color: '#9670E0' }, { name: 'Dew point', values: s.map(p => p.dp), dash: true, color: REF }]} />}
      <span className="mono t3" style={{ fontSize: 10 }}>Station altitude ≈ {f0(d.data.altitudeM)} m from {f0(w.pressure)} hPa · wet bulb drives cooling-tower approach; dew point drives condensation and fresh-air checks</span>
    </div>
  );
}
