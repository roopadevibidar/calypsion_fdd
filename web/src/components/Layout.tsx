import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { get, useApi, useStream } from '../api';
import { setSiteOffset } from '../lib/format';

const NAV: [string, string][] = [
  ['/building', 'Building'],
  ['/problems', 'Customer asks'],
  ['/plant', 'Plant'],
  ['/energy', 'Energy & Carbon'],
  ['/equipment', 'Equipment'],
  ['/electrical', 'Electrical'],
  ['/comfort', 'Comfort & IAQ'],
  ['/safety', 'Safety'],
  ['/reports', 'Reports'],
];

interface Meta { site: { name: string; utcOffsetMin: number; description: string }; mode: string }

export function Layout() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const loc = useLocation();
  const ahuId = loc.pathname.startsWith('/ahu/') ? loc.pathname.split('/')[2] : undefined;
  const msg = useStream(ahuId);
  const appr = useApi<{ status: string }[]>('/approvals', 15_000);
  const pending = appr.data?.filter(a => a.status === 'pending').length ?? 0;
  useEffect(() => { get<Meta>('/meta').then(m => { setSiteOffset(m.site.utcOffsetMin); setMeta(m); }); }, []);
  useEffect(() => { if (loc.hash) setTimeout(() => document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 400); }, [loc.pathname, loc.hash]);
  const c = msg?.counts;
  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/building" className="logo"><span className="logo-mark"><i /></span>Calypsion <span className="cy">FDD</span></NavLink>
        <span className="vsep" />
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.2, whiteSpace: 'nowrap' }}>
          <span style={{ font: '600 13px var(--sans)' }}>{meta?.site.name ?? 'Tower A'}</span>
          <span className="mono t3 site-sub" style={{ fontSize: 10 }}>{meta ? (meta.mode === 'demo' ? 'DEMO · simulated BMS' : 'LIVE BMS') : ''}</span>
        </div>
        <nav className="nav">
          {NAV.map(([to, label]) => <NavLink key={to} to={to} className={({ isActive }) => (isActive || (to === '/building' && loc.pathname.startsWith('/ahu')) ? 'active' : '')}>{label}</NavLink>)}
          <NavLink to="/approvals" className={({ isActive }) => (isActive ? 'active' : '')}>Approvals{pending > 0 && <span className="badge">{pending}</span>}</NavLink>
        </nav>
        <div className="topright">
          {c && <div style={{ display: 'flex', gap: 6 }}>
            <span className="chip cr" style={{ borderColor: '#FF7A5966' }}>{c.crit} CRIT</span>
            <span className="chip am" style={{ borderColor: '#F2A93B66' }}>{c.warn} WARN</span>
            <span className="chip dq" style={{ borderColor: '#8DB4FF66' }}>{c.data} DATA</span>
          </div>}
          {msg?.weather && <span className="t2" title="Roof weather station: dry bulb · RH · wet bulb">{msg.weather.db.toFixed(1)} °C · {msg.weather.rh} % · WB {msg.weather.wb.toFixed(1)}</span>}
          <span className="livedot cy"><i />LIVE</span>
          <span>{msg ? `${msg.day} ${msg.clock}` : '—'}</span>
        </div>
      </header>
      <main className="main"><Outlet /></main>
    </div>
  );
}
