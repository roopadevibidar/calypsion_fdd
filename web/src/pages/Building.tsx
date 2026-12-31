import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi, Fault } from '../api';
import { mountBuilding, BuildingApi } from '../lib/building3d';
import { C, SEV_C, SEV_L, f0, f1, zoneTc, hexA, ramp3 } from '../lib/format';
import { FaultList, Seg, SevDot, PTag } from '../components/ui';
import { WeatherPanel } from '../components/Weather';

interface FloorSum { id: string; idx: number; title: string; use: string; areaM2: number; status: string; avgTemp: number | null; avgCo2: number | null; occPct: number | null; issues: number }
interface Building { counts: Record<string, number>; floors: FloorSum[] }
interface FloorDetail {
  id: string; title: string; use: string; areaM2: number; status: string;
  zones: { id: string; label: string; ahu: string; rect: [number, number, number, number]; temp: number; co2: number; occPct: number; people: number; lux: number; glare: boolean }[];
  ahus: { id: string; name: string; serves: string; zones: string[]; status: string; on: boolean; tripped: boolean; line: string; faults: number }[];
  other: { name: string; kind: string; line: string; st: string }[];
  rooms: { id: string; seats: number }[]; gas: string[]; cams: string[];
  leaks: { id: string; location: string; state: string; cause: string; wetPct: number }[];
  issues: Fault[];
}

const FY: [number, number][] = [[-4.6, -0.3], [0, 5.15], ...Array.from({ length: 13 }, (_, k) => [5.15 + 3.7 * k, k === 12 ? 53.5 : 8.85 + 3.7 * k] as [number, number]), [53.5, 58.3]];
type ColorBy = 'status' | 'temp' | 'co2' | 'occ';
type Layer = 'temp' | 'co2' | 'occ' | 'lux';

export function BuildingPage() {
  const { floor: floorParam } = useParams();
  const nav = useNavigate();
  const b = useApi<Building>('/building', 20_000);
  const floors = b.data?.floors ?? [];
  const selIdx = Math.max(0, floors.findIndex(f => f.id === (floorParam ?? '10F')));
  const sel = floors[selIdx];
  const fd = useApi<FloorDetail>(sel ? '/floors/' + sel.id : null, 20_000);
  const [hov, setHov] = useState<number | null>(null);
  const [colorBy, setColorBy] = useState<ColorBy>('status');
  const [cut, setCut] = useState(true);
  const [layer, setLayer] = useState<Layer>('temp');
  const [hovAhu, setHovAhu] = useState<string | null>(null);
  const [b3, setB3] = useState<'loading' | 'ok' | 'err'>('loading');
  const host = useRef<HTMLDivElement>(null), api = useRef<BuildingApi | null>(null);
  const floorsRef = useRef(floors); floorsRef.current = floors;

  const setFloor = (i: number) => { const f = floorsRef.current[i]; if (f) nav('/building/' + f.id, { replace: true }); };
  useEffect(() => {
    let dead = false;
    mountBuilding(host.current!, { url: '/assets/office-tower.glb', floors: FY, onHover: setHov, onPick: setFloor })
      .then(a => { if (dead) a.dispose(); else { api.current = a; setB3('ok'); } })
      .catch(e => { console.error(e); setB3('err'); });
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const cur = floorsRef.current.findIndex(f => f.id === (window.location.pathname.split('/')[2] ?? '10F'));
      setFloor(Math.max(0, Math.min(15, (cur < 0 ? 10 : cur) + (e.key === 'ArrowUp' ? 1 : -1))));
    };
    window.addEventListener('keydown', key);
    return () => { dead = true; api.current?.dispose(); window.removeEventListener('keydown', key); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!api.current || !floors.length) return;
    const styles = floors.map(f => {
      if (colorBy === 'temp') return f.avgTemp != null ? { fill: zoneTc(f.avgTemp), fa: 0.3, edge: zoneTc(f.avgTemp), ea: 0.6 } : {};
      if (colorBy === 'co2') return f.avgCo2 != null ? { fill: ramp3(f.avgCo2, 0, 800, 1000), fa: 0.25, edge: ramp3(f.avgCo2, 0, 800, 1000), ea: 0.6 } : {};
      if (colorBy === 'occ') return f.occPct != null ? { fill: C.cy, fa: 0.05 + f.occPct / 250, edge: C.cy, ea: 0.2 + f.occPct / 150 } : {};
      return f.status !== 'ok' ? { fill: SEV_C[f.status], fa: 0.18, edge: SEV_C[f.status], ea: 0.95 } : {};
    });
    api.current.update({ sel: selIdx, hov, cut, styles });
  }, [floors, selIdx, hov, cut, colorBy, b3]);

  const F = fd.data;
  const hovZones = hovAhu ? F?.ahus.find(a => a.id === hovAhu)?.zones ?? [] : [];
  const zoneFill = (z: FloorDetail['zones'][number]) => layer === 'temp' ? zoneTc(z.temp, 0.3) : layer === 'co2' ? hexA(ramp3(z.co2, 0, 800, 1000), 0.25) : layer === 'occ' ? hexA(C.cy, 0.05 + z.occPct / 140) : hexA(z.glare ? C.am : '#A9BACD', z.glare ? 0.35 : Math.min(0.25, z.lux / 6000));
  const zoneVal = (z: FloorDetail['zones'][number]) => layer === 'temp' ? f1(z.temp) + ' °C' : layer === 'co2' ? f0(z.co2) + ' ppm' : layer === 'occ' ? `${z.people} ppl · ${f0(z.occPct)} %` : f0(z.lux) + ' lx' + (z.glare ? ' · GLARE' : '');
  const avgLayer = useMemo(() => {
    if (!F?.zones.length) return '';
    const a = (k: (z: FloorDetail['zones'][number]) => number) => F.zones.reduce((p, z) => p + k(z), 0) / F.zones.length;
    return layer === 'temp' ? 'AVG ' + f1(a(z => z.temp)) + ' °C' : layer === 'co2' ? 'AVG ' + f0(a(z => z.co2)) + ' ppm' : layer === 'occ' ? f0(a(z => z.occPct)) + ' % occupied' : 'MAX ' + f0(Math.max(...F.zones.map(z => z.lux))) + ' lx';
  }, [F, layer]);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 420px', height: '100%', minHeight: 640 }}>
      <div style={{ position: 'relative', overflow: 'hidden', background: 'radial-gradient(ellipse at 40% 45%, #13233A 0%, #0A1220 70%)' }}>
        <div ref={host} style={{ position: 'absolute', left: 0, top: 0, right: 240, bottom: 0 }} />
        {b3 !== 'ok' && <div className="mono t3" style={{ position: 'absolute', left: 0, top: 0, right: 240, bottom: 0, display: 'grid', placeItems: 'center', fontSize: 11, letterSpacing: '.08em', pointerEvents: 'none' }}>{b3 === 'err' ? 'MODEL FAILED TO LOAD' : 'LOADING MODEL…'}</div>}
        <div style={{ position: 'absolute', left: 16, top: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span className="label">Colour by</span>
          <Seg value={colorBy} onChange={setColorBy} options={[['status', 'STATUS'], ['temp', 'TEMP'], ['co2', 'CO₂'], ['occ', 'OCCUPANCY']]} />
          <span className="label">Floors above</span>
          <Seg value={cut ? 'cut' : 'solid'} onChange={v => setCut(v === 'cut')} options={[['cut', 'SECTION'], ['solid', 'SOLID']]} />
        </div>
        <div style={{ position: 'absolute', right: 16, top: 14, bottom: 14, width: 224, overflowY: 'auto', border: '1px solid var(--line)', background: '#0A1220e6' }}>
          <div className="label" style={{ padding: '8px 10px' }}>Levels</div>
          {[...floors].reverse().map(f => {
            const on = f.idx === selIdx, hv = f.idx === hov;
            return (
              <div key={f.id} onClick={() => setFloor(f.idx)} onMouseEnter={() => setHov(f.idx)} onMouseLeave={() => setHov(h => (h === f.idx ? null : h))}
                style={{ height: 30, display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px', cursor: 'pointer', borderTop: '1px solid var(--line-soft)', background: on ? hexA(C.cy, 0.14) : hv ? '#13233A' : undefined, fontFamily: 'var(--mono)' }}>
                <span style={{ width: 30, fontWeight: 600, fontSize: 12, color: on ? C.cy : hv ? C.t1 : C.t2 }}>{f.id}</span>
                <span style={{ width: 7, height: 7, background: f.status === 'ok' ? 'transparent' : SEV_C[f.status] }} />
                <span className="t3 ellip" style={{ flex: 1, fontSize: 10.5 }}>{f.use}</span>
                <span style={{ fontSize: 10, color: f.status === 'ok' ? C.t3 : SEV_C[f.status] }}>{f.status === 'ok' ? '' : SEV_L[f.status]}</span>
              </div>
            );
          })}
        </div>
        <div style={{ position: 'absolute', left: 16, top: 150 }}><WeatherPanel compact /></div>
        <div className="mono t3" style={{ position: 'absolute', left: 16, bottom: 12, fontSize: 10.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {colorBy === 'status' && <div style={{ display: 'flex', gap: 14, color: C.t2 }}>{['crit', 'warn', 'data'].map(s => <span key={s} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><SevDot sev={s} />{SEV_L[s]}</span>)}<span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, border: '1px solid #6F86A3' }} />NORMAL</span></div>}
          {colorBy === 'temp' && <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: C.t2 }}>22 °C<span style={{ width: 140, height: 8, background: `linear-gradient(90deg, ${zoneTc(22.5)}, ${zoneTc(25.5)}, ${zoneTc(27.5)})` }} />28 °C · avg zone temp</div>}
          {colorBy === 'co2' && <div style={{ display: 'flex', gap: 14, color: C.t2 }}><span><SevDot sev="info" /> &lt; 800</span><span><SevDot sev="warn" /> 800–1,000</span><span><SevDot sev="crit" /> &gt; 1,000 ppm</span></div>}
          {colorBy === 'occ' && <div style={{ color: C.t2 }}>Brighter = more people (zone counting sensors)</div>}
          Drag to orbit · scroll to zoom · click a floor · ↑ ↓ to step
        </div>
      </div>

      <aside style={{ borderLeft: '1px solid var(--line)', overflowY: 'auto', background: 'var(--bg)' }}>
        {sel && (
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', gap: 14 }}>
            <span className="mono" style={{ font: '600 32px var(--mono)' }}>{sel.id}</span>
            <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{sel.title} · {sel.use}</div><div className="mono t3" style={{ fontSize: 11 }}>{f0(sel.areaM2)} m² · {F?.ahus.length ?? 0} unit{F?.ahus.length === 1 ? '' : 's'}</div></div>
            {sel.status !== 'ok' && <span className="chip" style={{ color: SEV_C[sel.status], borderColor: SEV_C[sel.status] }}>{SEV_L[sel.status]}</span>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <button className="btn sm" onClick={() => setFloor(Math.min(15, selIdx + 1))}>▲</button>
              <button className="btn sm" onClick={() => setFloor(Math.max(0, selIdx - 1))}>▼</button>
            </div>
          </div>
        )}
        {F && (
          <>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span className="label">Floor plate</span><span className="spacer" style={{ flex: 1 }} /><span className="mono t2" style={{ fontSize: 10.5 }}>{avgLayer}</span>
              </div>
              {F.zones.length ? (
                <>
                  <Seg value={layer} onChange={setLayer} options={[['temp', 'TEMP'], ['co2', 'CO₂'], ['occ', 'PEOPLE'], ['lux', 'LUX / GLARE']]} />
                  <svg viewBox="0 0 456 220" style={{ width: '100%', display: 'block', marginTop: 8, background: '#0A1220' }}>
                    {F.zones.map(z => {
                      const [x, y, w, h] = z.rect, hl = hovZones.includes(z.id);
                      return (
                        <g key={z.id}>
                          <rect x={x + 2} y={y + 2} width={w - 4} height={h - 4} fill={zoneFill(z)} stroke={hl ? C.cy : '#22385A'} strokeWidth={hl ? 2 : 1} />
                          <text x={x + w / 2} y={y + h / 2 - 4} textAnchor="middle" fill="#A9BACD" style={{ font: '500 9.5px var(--mono)' }}>{z.label}</text>
                          <text x={x + w / 2} y={y + h / 2 + 12} textAnchor="middle" fill="#E6EDF5" style={{ font: '600 12px var(--mono)' }}>{zoneVal(z)}</text>
                        </g>
                      );
                    })}
                    <rect x="146" y="80" width="164" height="60" fill="none" stroke="#22385A" strokeDasharray="3 3" />
                    <text x="228" y="114" textAnchor="middle" fill="#6F86A3" style={{ font: '500 9.5px var(--mono)' }}>CORE · AHU</text>
                  </svg>
                  <div className="mono t3" style={{ fontSize: 10, marginTop: 6 }}>N ↑ · hover a unit to see its zones{layer === 'lux' ? ' · glare = desk lux > 2,000' : ''}</div>
                </>
              ) : <div className="empty" style={{ border: '1px dashed var(--line)' }}>No VAV zones on this level</div>}
            </div>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
              <span className="label">Equipment · {F.ahus.length + F.other.length}</span>
              {F.ahus.map(a => (
                <div key={a.id} onMouseEnter={() => setHovAhu(a.id)} onMouseLeave={() => setHovAhu(null)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: '1px solid var(--line-soft)', marginTop: 6 }}>
                  <SevDot sev={a.status} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div><b>{a.name}</b> <span className="mono t3" style={{ fontSize: 10.5 }}>{a.serves}</span></div>
                    <div className="mono ellip" style={{ fontSize: 11, color: a.tripped ? C.cr : C.t2 }}>{a.line}{a.faults ? ` · ${a.faults} issue${a.faults > 1 ? 's' : ''}` : ''}</div>
                  </div>
                  <Link to={'/ahu/' + a.id} className="btn primary sm">COCKPIT →</Link>
                </div>
              ))}
              {F.other.map(o => (
                <div key={o.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: '1px solid var(--line-soft)' }}>
                  <SevDot sev={o.st} />
                  <div style={{ flex: 1 }}><div><b>{o.name}</b> <span className="mono t3" style={{ fontSize: 10.5 }}>{o.kind}</span></div><div className="mono t2" style={{ fontSize: 11 }}>{o.line}</div></div>
                </div>
              ))}
              {F.id === 'RF' && <Link to="/plant#roof3d" className="btn sm" style={{ marginTop: 8 }}>Open roof plant in 3D →</Link>}
              {F.leaks.length > 0 && (
                <div style={{ marginTop: 8 }}>
                  <span className="label">Water-leak sensors · {F.leaks.length}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                    {F.leaks.map(l => {
                      const col = l.state === 'leak' ? C.cr : l.state === 'cable-break' ? C.dq : l.cause !== 'none' ? C.am : C.t3;
                      return <Link key={l.id} to="/safety#leaks" title={l.location} className="mono" style={{ fontSize: 10, padding: '1px 5px', border: `1px solid ${l.cause !== 'none' || l.state !== 'normal' ? col : 'var(--line)'}`, color: col }}>{l.id.replace('WLD ', 'WLD')} {l.state === 'leak' ? 'LEAK' : l.state === 'cable-break' ? 'CABLE' : l.cause !== 'none' ? 'WET' : ''}</Link>;
                    })}
                  </div>
                </div>
              )}
              {(F.rooms.length > 0 || F.gas.length > 0 || F.cams.length > 0) && (
                <div className="mono t3" style={{ fontSize: 10.5, marginTop: 8, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {F.rooms.length > 0 && <Link to="/comfort#co2">Meeting rooms: {F.rooms.map(r => r.id).join(', ')} <PTag p="P07" /></Link>}
                  {F.gas.length > 0 && <Link to="/safety#gas">{F.gas.length} gas detectors <PTag p="P11" /></Link>}
                  {F.cams.length > 0 && <Link to="/safety#pest">{F.cams.length} thermal cameras <PTag p="P13" /></Link>}
                </div>
              )}
            </div>
            <div>
              <div className="label" style={{ padding: '12px 16px 4px' }}>Open issues · {F.issues.length}</div>
              <FaultList faults={F.issues} empty="No open issues on this level" />
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
