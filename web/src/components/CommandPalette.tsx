import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, Fault } from '../api';

const PLANT_UNITS: [string, string][] = [
  ...['CT-01', 'CT-02', 'CT-03', 'CT-04'].map(id => [id, 'Cooling tower'] as [string, string]),
  ['HP-01', 'Heat pump'], ['HP-02', 'Heat pump'], ['HWT-01', 'Hot-water tank'], ['HWT-02', 'Hot-water tank'],
  ...Array.from({ length: 16 }, (_, i) => ['VRV-' + String(i + 1).padStart(2, '0'), 'VRV outdoor unit'] as [string, string]),
  ...['TFA-01', 'TFA-02', 'TFA-03', 'TFA-04'].map(id => [id, 'Fresh-air unit'] as [string, string]),
  ['SPF-21', 'Stair pressurisation fan'], ['SPF-22', 'Stair pressurisation fan'], ['CH-01', 'Chiller'], ['CH-02', 'Chiller'], ['CH-03', 'Chiller'],
];
import { SEV_C } from '../lib/format';
import { Icon } from './Icons';

interface Item { id: string; kind: 'Page' | 'Unit' | 'Issue'; title: string; sub: string; to: string; sev?: string }

const PAGES: Item[] = [
  ['/building', 'Building', 'Floors, zones and units'], ['/issues', 'Issues', 'Every open issue, filtered'], ['/problems', 'Customer asks', 'P01–P13 and site-walk items'],
  ['/plant', 'Plant', 'Roof plant in 3D, chillers, towers, hot water, VRV'], ['/equipment', 'Equipment', 'Motors, coils, chillers, ducts'], ['/electrical', 'Electrical', 'Trips and feeders'],
  ['/comfort', 'Comfort & IAQ', 'Meeting rooms, occupancy, glare'], ['/safety', 'Safety', 'Leaks, gas, refrigerant, UV-C, pests'], ['/energy', 'Energy & Carbon', 'Per-unit energy, sustainability'],
  ['/reports', 'Reports', 'Executive summary, faults, health'], ['/approvals', 'Approvals', 'Writes, playbooks, work orders'],
].map(([to, title, sub]) => ({ id: 'p' + to, kind: 'Page' as const, title, sub, to }));

/** Ctrl/⌘ K: jump to any page, air handler or open issue. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [data, setData] = useState<Item[]>([]);
  const nav = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setQ(''); setSel(0);
    setTimeout(() => input.current?.focus(), 0);
    Promise.all([get<{ id: string; floor: string; name: string; serves: string }[]>('/ahu'), get<Fault[]>('/issues')]).then(([units, issues]) => setData([
      ...units.map(u => ({ id: 'u' + u.id, kind: 'Unit' as const, title: `${u.floor} ${u.name}`, sub: u.serves, to: `/ahu/${u.id}` })),
      ...PLANT_UNITS.map(([id, kind]) => ({ id: 'u' + id, kind: 'Unit' as const, title: id, sub: kind, to: id.startsWith('CH') ? '/plant#chillers' : '/plant#roof3d' })),
      ...issues.map(i => ({ id: 'i' + i.id, kind: 'Issue' as const, title: i.title, sub: `${i.equipLabel} · ${i.line}`, to: i.link, sev: i.sev })),
    ])).catch(() => {});
  }, [open]);
  const results = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const all = [...PAGES, ...data];
    const hit = terms.length ? all.filter(it => terms.every(t => (it.title + ' ' + it.sub + ' ' + it.kind).toLowerCase().includes(t))) : [...PAGES, ...data.filter(d => d.kind === 'Issue' && (d.sev === 'crit' || d.sev === 'warn')).slice(0, 8)];
    return hit.slice(0, 40);
  }, [q, data]);
  useEffect(() => setSel(0), [q]);
  if (!open) return null;
  const go = (it: Item) => { onClose(); nav(it.to); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(results.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)); }
    else if (e.key === 'Enter' && results[sel]) go(results[sel]);
    else if (e.key === 'Escape') onClose();
  };
  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div className="palette" role="dialog" aria-label="Jump to" onClick={e => e.stopPropagation()}>
        <div className="palette-input"><Icon name="search" /><input ref={input} value={q} onChange={e => setQ(e.target.value)} onKeyDown={key} placeholder="Jump to a page, unit or issue" aria-label="Search" /><kbd>Esc</kbd></div>
        <div className="palette-list" role="listbox">
          {results.map((it, i) => (
            <div key={it.id} role="option" aria-selected={i === sel} className={'palette-item' + (i === sel ? ' on' : '')} onMouseEnter={() => setSel(i)} onClick={() => go(it)}>
              <span className="palette-kind" style={{ color: it.sev ? SEV_C[it.sev] : undefined }}>{it.kind}</span>
              <span className="palette-title">{it.title}</span>
              <span className="palette-sub ellip">{it.sub}</span>
            </div>
          ))}
          {!results.length && <div className="empty">Nothing matches “{q}”. Try a floor (10F), a unit (VRV-07) or a word from an issue.</div>}
        </div>
      </div>
    </div>
  );
}
