import { Link } from 'react-router-dom';
import type { AhuInfo, Series } from '../Ahu';
import type { LivePayload } from '../../api';
import { C, SEV_C, SEV_L, f0, f1, hexA } from '../../lib/format';
import { Panel, FaultList, SevPill, Bar } from '../../components/ui';
import { LineChart, REF } from '../../components/charts';

export function Monitor({ id, info, live, series, onHighlight, hl }: { id: string; info: AhuInfo; live: LivePayload; series: Series | null; onHighlight: (c: string[], col: string, id: string) => void; hl: string | null }) {
  const s = live.s;
  const last = (n: number) => (series ? series.ts.slice(-n) : []);
  const tail = (k: string, n: number) => (series ? series.data[k]?.slice(-n) ?? [] : []);
  const N = 60; // last 2 h at 2-min steps
  const loops = [
    { name: 'Supply-air temp loop', pt: 'SAT ← CHWV_CMD', pv: f1(s.sat), unit: '°C', sp: f1(s.satSp), err: s.sat - s.satSp, errS: `${s.sat - s.satSp >= 0 ? '+' : '−'}${f1(Math.abs(s.sat - s.satSp))} K`, out: s.chwVlv, outL: 'OUTPUT · CHWV_CMD', bad: s.on && s.sat - s.satSp > 2, chip: s.chwVlv >= 95 && s.on ? 'SATURATED' : s.on ? 'TRACKING' : 'FAN OFF', k: 'SAT', spk: 'SATSP', note: s.on && s.sat - s.satSp > 2 ? `Output at ${f0(s.chwVlv)} % and still ${f1(s.sat - s.satSp)} K off setpoint.` : 'Supply air tracks its setpoint.' },
    { name: 'Duct-static loop', pt: 'DSP_AVG ← VFD_CMD', pv: f0(s.dsp), unit: 'Pa', sp: f0(s.dspSp), err: s.dsp - s.dspSp, errS: `${s.dsp - s.dspSp >= 0 ? '+' : '−'}${f0(Math.abs(s.dsp - s.dspSp))} Pa`, out: s.vfdCmd, outL: 'OUTPUT · VFD_CMD', bad: s.on && s.dsp > s.dspSp + 50, chip: s.on && Math.abs(s.vfdHz - s.vfdHzExp) > 5 ? 'NO TRACK' : s.on ? 'TRACKING' : 'FAN OFF', k: 'DSP', spk: 'DSPSP', note: s.on && Math.abs(s.vfdHz - s.vfdHzExp) > 5 ? `Drive holds ${f1(s.vfdHz)} Hz against a ${f0(s.vfdCmd)} % command.` : `Fan at ${f1(s.vfdHz)} Hz holding static.` },
    { name: 'Fresh-air / CO₂ loop', pt: 'RACO2 ← FAD_CMD', pv: f0(s.raco2), unit: 'ppm', sp: '1000', err: s.raco2 - 1000, errS: `${s.raco2 - 1000 >= 0 ? '+' : '−'}${f0(Math.abs(s.raco2 - 1000))} ppm`, out: s.fadCmd, outL: 'OUTPUT · FAD_CMD', bad: s.raco2 > 1000 || (s.on && Math.abs(s.fadFb - s.fadCmd) > 10), chip: s.on && Math.abs(s.fadFb - s.fadCmd) > 10 ? 'DAMPER STUCK' : s.on ? 'AT MINIMUM' : 'FAN OFF', k: 'RACO2', spk: '', note: s.on && Math.abs(s.fadFb - s.fadCmd) > 10 ? `Damper commanded ${f0(s.fadCmd)} % but reads ${f0(s.fadFb)} %.` : `CO₂ under the limit; damper near minimum (fb ${f0(s.fadFb)} %).` },
  ];
  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="grid g-2-1">
        <div className="grid">
          <div className="grid g3">
            {loops.map(l => (
              <Panel key={l.name} title={l.name} right={<SevPill sev={l.bad ? (l.chip === 'SATURATED' ? 'crit' : 'warn') : 'info'} label={l.chip} />}>
                <div className="mono t3" style={{ fontSize: 10, marginTop: -6 }}>{id.replace('-', '.')}.{l.pt}</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '6px 0' }}>
                  <span className="mono" style={{ fontSize: 28, color: l.bad ? C.cr : C.t1 }}>{l.pv}</span><span className="t2">{l.unit}</span>
                  <span className="mono t2" style={{ marginLeft: 'auto', fontSize: 11, textAlign: 'right' }}>{l.spk ? 'SP' : 'LIM'} {l.sp}<br /><span style={{ color: l.bad ? C.cr : C.t3 }}>{l.errS}</span></span>
                </div>
                <div className="mono t3" style={{ fontSize: 9.5, display: 'flex', justifyContent: 'space-between' }}><span>{l.outL}</span><span className="t1">{f0(l.out)} %</span></div>
                <Bar value={l.out} color={l.out >= 95 ? C.cr : C.cy} />
                {series && <div style={{ marginTop: 8 }}><LineChart x={last(N)} height={70} legend={false} series={[{ name: 'PV', values: tail(l.k, N) }, ...(l.spk ? [{ name: 'SP', values: tail(l.spk, N), dash: true, color: REF }] : [])]} unit={l.unit} digits={l.unit === '°C' ? 1 : 0} /></div>}
                <div style={{ fontSize: 12, marginTop: 6 }}>{l.note}</div>
              </Panel>
            ))}
          </div>
          <Panel title={`Active faults · ${info.faults.length}`} pad={false} right={<span className="mono t3" style={{ fontSize: 10 }}>CLICK TO LOCATE ON THE UNIT</span>}>
            <FaultList faults={info.faults} showEquip={false} selected={hl} onSelect={f => onHighlight(f.comps, SEV_C[f.sev], f.id)} />
          </Panel>
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          <Panel title="Unit health" pad={false} right={<span className="mono t3" style={{ fontSize: 10 }}>LIVE · {live.clock}</span>}>
            {info.health.groups.map(g => (
              <div key={g.name} className="list-row" style={{ background: g.sev === 'crit' ? hexA(C.cr, 0.05) : undefined }}>
                <div style={{ display: 'flex', alignItems: 'center' }}><b style={{ flex: 1 }}>{g.name}</b>{g.sev !== 'ok' ? <SevPill sev={g.sev} /> : <span className="mono t3" style={{ fontSize: 10 }}>{SEV_L.ok}</span>}</div>
                <div style={{ fontSize: 12, color: g.sev === 'ok' ? C.t3 : C.t1 }}>{g.text}</div>
                {g.points.length > 0 && <div className="mono t3" style={{ fontSize: 9.5 }}>{g.points.join(' · ')}</div>}
              </div>
            ))}
          </Panel>
          <Panel title="Motor & energy now" right={<Link to={`/ahu/${id}/analyse`} className="mono" style={{ fontSize: 10 }}>ANALYSE →</Link>}>
            <div className="grid g2" style={{ gap: 10 }}>
              <Stat l="Motor health" v={f0(info.health.motorScore)} u="/100" c={info.health.motorScore < 60 ? C.am : C.t1} />
              <Stat l="Fan power" v={f1(s.fanKw)} u="kW" />
              <Stat l="Vibration" v={f1(s.vib)} u="mm/s" c={s.vib > 2.8 ? C.am : C.t1} />
              <Stat l="Coil load" v={f0(s.coilKw)} u="kW" />
              <Stat l="Supply airflow" v={f0(s.airflow)} u="L/s" />
              <Stat l="Total power" v={f1(s.totalKw)} u="kW" />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

const Stat = ({ l, v, u, c }: { l: string; v: string; u: string; c?: string }) => (
  <div style={{ display: 'flex', flexDirection: 'column' }}><span className="label">{l}</span><span className="mono" style={{ fontSize: 18, color: c }}>{v} <span className="t3" style={{ fontSize: 11 }}>{u}</span></span></div>
);
