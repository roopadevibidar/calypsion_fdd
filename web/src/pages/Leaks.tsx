import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../api';
import { C, f0, f1, hexA, clock } from '../lib/format';
import { Panel, PTag, SevPill, Callout } from '../components/ui';
import { LineChart, REF } from '../components/charts';
import { SitePhoto } from '../components/SitePhoto';

interface Sensor { id: string; floor: string; bmsFloor: string; location: string; nearAhu?: string; kind: string; state: 'normal' | 'leak' | 'cable-break'; wetPct: number; cause: 'condensation' | 'continuous' | 'usage' | 'cable' | 'none'; causeText: string; evidence: string[]; dpMargin: number | null; firstWetLabel: string | null; hist: { t: number; wet: boolean; chw: number | null }[] }
interface Leaks { sensors: Sensor[]; byFloor: { floor: string; bmsFloor: string; sensors: Omit<Sensor, 'hist'>[] }[] }

const colOf = (s: Pick<Sensor, 'state' | 'cause'>) => (s.state === 'leak' ? C.cr : s.state === 'cable-break' ? C.dq : s.cause !== 'none' ? C.am : C.t3);
const label = (s: Pick<Sensor, 'state' | 'cause'>) => (s.state === 'leak' ? 'LEAK' : s.state === 'cable-break' ? 'CABLE' : s.cause !== 'none' ? 'WET TODAY' : 'OK');
const NEXT: Record<string, string> = {
  condensation: 'Re-insulate the energy valve, strainer and flanges with closed-cell insulation and a continuous vapour barrier. Dry and check the ceiling tiles below.',
  continuous: 'Isolate the local water supply, then inspect pipes, joints and isolation valves at the water point.',
  usage: 'Check sink and dishwasher drains for blockage or overflow, and the trap seals.',
  cable: 'Replace or re-terminate the sensing cable; until then the room is unmonitored.',
};

/** Water-leak detection: the BMS leak grid plus a cause for every wet sensor (S01, S02). */
export function LeaksSection() {
  const d = useApi<Leaks>('/leaks', 30_000);
  const [sel, setSel] = useState<string | null>(null);
  if (!d.data) return null;
  const wet = d.data.sensors.filter(s => s.cause !== 'none').sort((a, b) => (b.state === 'leak' ? 2 : b.state === 'cable-break' ? 1 : 0) - (a.state === 'leak' ? 2 : a.state === 'cable-break' ? 1 : 0));
  const S = d.data.sensors.find(s => s.id === sel) ?? wet[0];
  return (
    <div id="leaks" className="grid g-1-2 anchor">
      <Panel title={<span>Water-leak detection · {d.data.sensors.length} sensors <PTag p="S02" /></span>} pad={false}
        note="Same sensors as the BMS leak page (BMS floor names in brackets). Click a sensor for its cause.">
        <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {d.data.byFloor.slice().reverse().map(f => (
            <div key={f.floor} style={{ display: 'grid', gridTemplateColumns: '58px 1fr', gap: 8, alignItems: 'start' }}>
              <div className="mono" style={{ fontSize: 11, paddingTop: 4 }}><b>{f.floor}</b><div className="t3" style={{ fontSize: 9.5 }}>BMS {f.bmsFloor}</div></div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 4 }}>
                {f.sensors.map(s => {
                  const col = colOf(s), on = S?.id === s.id;
                  return (
                    <button key={s.id} onClick={() => setSel(s.id)} title={`${s.id} · ${s.location}`}
                      style={{ textAlign: 'left', border: `1px solid ${s.cause !== 'none' ? col : on ? C.cy : 'var(--line)'}`, background: s.cause !== 'none' ? hexA(col, 0.12) : on ? '#38D0E812' : '#0A1220', padding: '4px 6px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 1, outline: on ? `1px solid ${C.cy}` : undefined }}>
                      <span className="mono" style={{ fontSize: 10, color: s.cause !== 'none' ? col : C.t2, fontWeight: 600 }}>{s.id.replace('WLD ', 'WLD')} · {label(s)}</span>
                      <span className="ellip" style={{ fontSize: 10.5, color: C.t2 }}>{s.location}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'center', marginTop: 4 }}>
            <SitePhoto name="bms-leaks" caption="Today's BMS leak page: alarm cells, no cause" height={90} />
            <span className="t3" style={{ fontSize: 11.5 }}>The BMS shows which sensor is wet. Calypsion adds why: a continuous leak, water during use, condensation from chilled-water pipes, or a broken sensor cable.</span>
          </div>
        </div>
      </Panel>
      {S && (
        <Panel title={<span>{S.id} · {S.location} · {S.floor} <PTag p={S.cause === 'condensation' ? 'S01' : 'S02'} /></span>} right={<SevPill sev={S.state === 'leak' ? 'crit' : S.state === 'cable-break' ? 'data' : S.cause !== 'none' ? 'warn' : 'info'} label={label(S)} />}>
          {S.cause === 'none' ? <div className="t2">Dry for the last 48 hours.</div> : (
            <>
              <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 8 }}>
                <div><span className="label">Likely cause</span><div style={{ fontWeight: 600, color: colOf(S) }}>{S.causeText}</div></div>
                <div><span className="label">Wet in last 48 h</span><div className="mono" style={{ fontSize: 16 }}>{f0(S.wetPct)} %</div></div>
                {S.firstWetLabel && <div><span className="label">First wet (48 h view)</span><div className="mono" style={{ fontSize: 16 }}>{S.firstWetLabel}</div></div>}
                {S.dpMargin != null && <div><span className="label">Room dew point vs CHW</span><div className="mono" style={{ fontSize: 16, color: C.am }}>+{f1(S.dpMargin)} K</div></div>}
              </div>
              {S.hist.length > 0 && (
                <LineChart x={S.hist.map(h => h.t)} xFmt={t => new Date(t).toISOString().slice(8, 10) + ' ' + clock(t)} height={150} digits={1}
                  series={[{ name: 'Sensor wet (1 = leak)', values: S.hist.map(h => (h.wet ? 1 : 0)), color: C.cr, area: true },
                    ...(S.nearAhu ? [{ name: `${S.nearAhu.replace('-', ' ')} CHW flow (÷10 L/s)`, values: S.hist.map(h => (h.chw ?? 0) / 10), dash: true, color: REF }] : [])]}
                  yMin={0} yMax={1.6} />
              )}
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>{S.evidence.map((e, i) => <div key={i} style={{ fontSize: 12.5 }}>{e}</div>)}</div>
              <div style={{ marginTop: 10 }}><Callout color={colOf(S)}><b>Next:</b> {NEXT[S.cause]}{S.nearAhu && <> <Link to={`/ahu/${S.nearAhu}/analyse`}>Open {S.nearAhu.replace('-', ' ')} →</Link></>}</Callout></div>
              {S.cause === 'condensation' && (
                <div className="grid g3" style={{ gap: 8, marginTop: 10 }}>
                  <SitePhoto name="energy-valve-insulation" caption="Insulation cut back at the valve and flanges" height={150} />
                  <SitePhoto name="energy-valve-hoses" caption="Drain hoses hung under the valve to catch drips" height={150} />
                  <SitePhoto name="energy-valve-drip" caption="Water dripping from the insulated pipe" height={150} />
                </div>
              )}
            </>
          )}
        </Panel>
      )}
    </div>
  );
}
