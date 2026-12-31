import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { get, useApi, useStream } from '../api';
import { setSiteOffset, SEV_C } from '../lib/format';
import { Toast } from '../lib/toast';
import { Icon } from './Icons';
import { CommandPalette } from './CommandPalette';

interface NavItem { to: string; label: string; icon: string; section?: string }
const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Overview', items: [{ to: '/building', label: 'Building', icon: 'building', section: 'building' }, { to: '/issues', label: 'Issues', icon: 'issues' }, { to: '/problems', label: 'Customer asks', icon: 'asks' }] },
  { title: 'Systems', items: [{ to: '/plant', label: 'Plant', icon: 'plant', section: 'plant' }, { to: '/equipment', label: 'Equipment', icon: 'equipment', section: 'equipment' }, { to: '/electrical', label: 'Electrical', icon: 'electrical', section: 'electrical' }] },
  { title: 'Spaces', items: [{ to: '/comfort', label: 'Comfort & IAQ', icon: 'comfort', section: 'comfort' }, { to: '/safety', label: 'Safety', icon: 'safety', section: 'safety' }] },
  { title: 'Performance', items: [{ to: '/energy', label: 'Energy & Carbon', icon: 'energy', section: 'energy' }, { to: '/reports', label: 'Reports', icon: 'reports' }] },
  { title: 'Work', items: [{ to: '/approvals', label: 'Approvals', icon: 'approvals' }] },
];

interface Meta { site: { name: string; utcOffsetMin: number; description: string }; mode: string }
interface NavCounts { sections: Record<string, { open: number; worst: string | null; crit: number; warn: number }>; total: number; pendingApprovals: number }
const readPref = (k: string, d: boolean) => { try { const v = localStorage.getItem(k); return v == null ? d : v === '1'; } catch { return d; } };
const writePref = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* private mode */ } };

export function Layout() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [collapsed, setCollapsed] = useState(() => readPref('calypsion.navCollapsed', false));
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [offline, setOffline] = useState(false);
  const loc = useLocation();
  const ahuId = loc.pathname.startsWith('/ahu/') ? loc.pathname.split('/')[2] : undefined;
  const msg = useStream(ahuId);
  const nav = useApi<NavCounts>('/nav', 30_000);
  useEffect(() => { get<Meta>('/meta').then(m => { setSiteOffset(m.site.utcOffsetMin); setMeta(m); setOffline(false); }).catch(() => setOffline(true)); }, []);
  useEffect(() => { if (loc.hash) setTimeout(() => document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }), 400); }, [loc.pathname, loc.hash]);
  useEffect(() => { setDrawer(false); }, [loc.pathname]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(p => !p); } };
    const t = (e: Event) => { const d = (e as CustomEvent<Toast>).detail; setToasts(ts => [...ts, d]); setTimeout(() => setToasts(ts => ts.filter(x => x.id !== d.id)), 4200); };
    const off = () => setOffline(true), on = () => setOffline(false);
    window.addEventListener('keydown', k); window.addEventListener('calypsion:toast', t); window.addEventListener('calypsion:offline', off); window.addEventListener('calypsion:online', on);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('calypsion:toast', t); window.removeEventListener('calypsion:offline', off); window.removeEventListener('calypsion:online', on); };
  }, []);
  useEffect(() => { if (msg) setOffline(false); }, [msg]);
  const c = msg?.counts;
  const toggle = () => { setCollapsed(v => { writePref('calypsion.navCollapsed', !v); return !v; }); };
  const badge = (it: NavItem) => {
    if (it.to === '/approvals') return nav.data?.pendingApprovals ? { n: nav.data.pendingApprovals, c: 'var(--am)' } : null;
    if (it.to === '/issues') return nav.data ? { n: (c?.crit ?? 0) + (c?.warn ?? 0), c: 'var(--t3)' } : null;
    const s = it.section && nav.data?.sections[it.section];
    if (!s || !s.open) return null;
    const n = s.crit + s.warn;
    return n ? { n, c: SEV_C[s.crit ? 'crit' : 'warn'] } : null;
  };
  return (
    <div className={'shell' + (collapsed ? ' collapsed' : '') + (drawer ? ' drawer-open' : '')}>
      <a href="#main" className="skip">Skip to content</a>
      <aside className="sidebar" aria-label="Main navigation">
        <NavLink to="/building" className="brand"><span className="logo-mark"><i /></span><span className="brand-text">Calypsion <span className="cy">FDD</span></span></NavLink>
        <button className="nav-search" onClick={() => setPalette(true)}><Icon name="search" size={16} /><span className="nav-text">Jump to…</span><kbd className="nav-text">Ctrl K</kbd></button>
        <nav className="side-nav">
          {GROUPS.map(g => (
            <div key={g.title} className="side-group">
              <div className="side-title nav-text">{g.title}</div>
              {g.items.map(it => {
                const b = badge(it);
                return (
                  <NavLink key={it.to} to={it.to} title={it.label} className={({ isActive }) => 'side-link' + (isActive || (it.to === '/building' && loc.pathname.startsWith('/ahu')) ? ' active' : '')}>
                    <Icon name={it.icon} /><span className="nav-text">{it.label}</span>
                    {b && <span className="side-badge" style={{ color: b.c }}>{b.n}</span>}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        <button className="side-collapse" onClick={toggle} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}><span style={{ transform: collapsed ? 'rotate(180deg)' : undefined, display: 'flex' }}><Icon name="collapse" size={16} /></span><span className="nav-text">Collapse</span></button>
      </aside>
      {drawer && <div className="drawer-scrim" onClick={() => setDrawer(false)} />}
      <div className="workspace">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setDrawer(true)} aria-label="Open navigation"><Icon name="menu" /></button>
          <div className="site">
            <span className="site-name">{meta?.site.name ?? 'Tower A'}</span>
            {meta && <span className={'mode ' + (meta.mode === 'demo' ? 'demo' : 'live')}>{meta.mode === 'demo' ? 'Demo data' : 'Live BMS'}</span>}
          </div>
          <div className="topright">
            {c && <div className="counts" aria-label="Open issues by severity">
              <span className="chip cr">{c.crit} CRIT</span><span className="chip am">{c.warn} WARN</span><span className="chip dq">{c.data} DATA</span>
            </div>}
            {msg?.weather && <span className="weather" title="Roof weather station: dry bulb, humidity, wet bulb">{msg.weather.db.toFixed(1)} °C <span className="t3">{msg.weather.rh} % RH</span></span>}
            <span className={'clock' + (offline ? ' off' : '')}><i />{offline ? 'Offline' : msg ? `${msg.day} ${msg.clock}` : '—'}</span>
          </div>
        </header>
        {offline && <div className="banner" role="alert">Can't reach the Calypsion server. Data on screen may be stale; it reconnects automatically. <button className="btn sm" onClick={() => window.dispatchEvent(new Event('calypsion:changed'))}>Retry now</button></div>}
        <main className="main" id="main"><Outlet /></main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <div className="toasts" aria-live="polite">
        {toasts.map(t => <div key={t.id} className={'toast ' + t.kind}>{t.text}</div>)}
      </div>
    </div>
  );
}
