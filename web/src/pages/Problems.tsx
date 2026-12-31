import { Link } from 'react-router-dom';
import { useApi, Problem } from '../api';
import { C, SEV_C } from '../lib/format';
import { Loading, SevDot } from '../components/ui';

const TIERS = [
  ['A', 'Core AHU fault detection', 'Detected from BMS points by the rule engine and analytics.', C.cy],
  ['B', 'Zones and reporting', 'Uses zone sensors, room bookings, meters and UV-C lamp signals.', C.dq],
  ['C', 'Adjacent systems', 'Life-safety or non-HVAC: we show their alarms and verify responses; detection stays with the certified system or partner.', C.am],
  ['S', 'Seen on the site walk', 'Not on the customer\'s list: problems visible in the site photos and BMS screens, now detected by the app.', '#9670E0'],
] as const;

export function ProblemsPage() {
  const d = useApi<Problem[]>('/problems', 60_000);
  if (!d.data) return <Loading />;
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Customer asks</h1><p>The 14 requests from the customer, grouped into 13 problems, plus 7 more seen on the site walk. Each card shows where the app solves it and what it is finding in Tower A right now.</p></div>
      </div>
      {TIERS.map(([tier, name, desc, col]) => (
        <section key={tier}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, borderTop: `3px solid ${col}`, paddingTop: 10, marginBottom: 10 }}>
            <span className="mono" style={{ color: col, fontWeight: 600 }}>TIER {tier}</span><b>{name}</b><span className="t2" style={{ fontSize: 12 }}>{desc}</span>
          </div>
          <div className="grid g3">
            {d.data!.filter(p => p.tier === tier).map(p => (
              <Link key={p.id} to={p.route} className="panel" style={{ color: 'inherit', display: 'flex', flexDirection: 'column' }}>
                <div className="panel-h"><span className="mono" style={{ color: col, fontWeight: 600 }}>{p.id}</span><h2>{p.title}</h2><span className="spacer" />
                  {p.open ? <span className="mono" style={{ fontSize: 11, color: SEV_C[p.top?.sev ?? 'info'] }}>{p.open} OPEN</span> : <span className="mono t3" style={{ fontSize: 11 }}>CLEAR</span>}
                </div>
                <div className="panel-b" style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                  <span className="mono t3" style={{ fontSize: 11 }}>“{p.words}”</span>
                  <span style={{ fontSize: 12.5 }}>{p.how}</span>
                  {p.top && <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#0A1220', border: '1px solid var(--line)', padding: '6px 8px' }}><SevDot sev={p.top.sev} /><div style={{ fontSize: 12 }}><b style={{ color: SEV_C[p.top.sev] }}>{p.top.title}</b> <span className="mono t3" style={{ fontSize: 10 }}>{p.top.equipLabel}</span><div className="t2">{p.top.line}</div></div></div>}
                  {p.view3d && <span className="mono" style={{ fontSize: 10.5, color: '#9670E0' }} onClick={e => { e.preventDefault(); window.location.href = p.view3d === 'pipe' ? '/safety#leaks' : `/plant?focus=${p.view3d}#roof3d`; }}>VIEW IN 3D →</span>}
                  <span className="mono cy" style={{ fontSize: 10.5, marginTop: 'auto' }}>{p.where} →</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
