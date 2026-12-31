import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SEV_C, SEV_L, hexA } from '../lib/format';
import type { Fault } from '../api';

export function Panel({ title, right, children, note, id, className, pad = true, style }: { title?: ReactNode; right?: ReactNode; children: ReactNode; note?: ReactNode; id?: string; className?: string; pad?: boolean; style?: React.CSSProperties }) {
  return (
    <section className={'panel anchor ' + (className ?? '')} id={id} style={style}>
      {title != null && <div className="panel-h"><h2>{title}</h2><span className="spacer" />{right}</div>}
      {pad ? <div className="panel-b">{children}</div> : children}
      {note && <div className="panel-note">{note}</div>}
    </section>
  );
}

export const SevDot = ({ sev, size = 8 }: { sev: string; size?: number }) => <span className="sev" style={{ background: SEV_C[sev] ?? SEV_C.ok, width: size, height: size }} />;
export const SevPill = ({ sev, label }: { sev: string; label?: string }) => <span className="pill" style={{ color: SEV_C[sev], borderColor: hexA(SEV_C[sev] ?? '#6F86A3', 0.5) }}>{label ?? SEV_L[sev]}</span>;
export const PTag = ({ p }: { p?: string | null }) => (p ? <span className="ptag" title="Customer problem statement">{p}</span> : null);

export function Kpi({ label, value, unit, sub, color }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; color?: string }) {
  return (
    <div className="panel kpi">
      <span className="label">{label}</span>
      <span className="v" style={{ color }}>{value}{unit && <small>{unit}</small>}</span>
      {sub && <span className="s">{sub}</span>}
    </div>
  );
}

const ACRONYMS = new Set(['CO₂', 'VRV', 'TFA', 'AHU', 'AHUS', 'UV', 'HVAC', 'CHW', 'CW', 'ESG', 'DCV', 'BMS', 'P8']);
/** Option labels were written in caps for the mockup style; show them in sentence case, keeping acronyms. */
export const sentence = (l: string) => (l !== l.toUpperCase() ? l : l.split(/(\s+|\/)/).map((w, i) => (ACRONYMS.has(w) ? (w === 'AHUS' ? 'AHUs' : w) : i === 0 ? w.charAt(0) + w.slice(1).toLowerCase() : w.toLowerCase())).join(''));
export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="seg" role="group">{options.map(([v, l]) => <button key={v} aria-pressed={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{sentence(l)}</button>)}</div>;
}

export function Bar({ value, max = 100, color }: { value: number; max?: number; color: string }) {
  return <div className="bar"><i style={{ width: Math.max(0, Math.min(100, (value / max) * 100)) + '%', background: color }} /></div>;
}

export function FaultList({ faults, onSelect, selected, showEquip = true, empty = 'No open issues' }: { faults: Fault[]; onSelect?: (f: Fault) => void; selected?: string | null; showEquip?: boolean; empty?: string }) {
  if (!faults.length) return <div className="empty">{empty}</div>;
  return (
    <div>
      {faults.map(f => {
        const body = (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <SevDot sev={f.sev} />
              <span style={{ font: '600 12.5px var(--sans)', color: SEV_C[f.sev] }}>{f.title}</span>
              <PTag p={f.problem} />
              <span className="spacer" style={{ flex: 1 }} />
              <span className="mono t2" style={{ fontSize: 10.5 }}>{f.sinceLabel}</span>
            </div>
            <div className="t2" style={{ fontSize: 12, paddingLeft: 16 }}>{showEquip && <span className="mono t3" style={{ fontSize: 10.5, marginRight: 6 }}>{f.equipLabel}</span>}{f.line}</div>
          </>
        );
        return onSelect
          ? <div key={f.id} className="list-row click" style={{ background: selected === f.id ? hexA(SEV_C[f.sev], 0.08) : undefined }} onClick={() => onSelect(f)}>{body}</div>
          : <Link key={f.id} to={f.link} className="list-row click" style={{ color: 'inherit' }}>{body}</Link>;
      })}
    </div>
  );
}

/** Skeleton of a typical page (header, KPI row, two panels) shown while data loads. */
export const Loading = ({ what = 'Loading' }: { what?: string }) => (
  <div className="skeleton" aria-busy="true" aria-label={what}>
    <div className="sk" style={{ height: 28, width: 260 }} />
    <div className="grid g4">{[0, 1, 2, 3].map(i => <div key={i} className="sk" style={{ height: 82 }} />)}</div>
    <div className="grid g-2-1"><div className="sk" style={{ height: 320 }} /><div className="sk" style={{ height: 320 }} /></div>
    <span className="t3" style={{ fontSize: 12 }}>{what.charAt(0) + what.slice(1).toLowerCase()}…</span>
  </div>
);

export function Callout({ color, children }: { color: string; children: ReactNode }) {
  return <div className="callout" style={{ borderColor: hexA(color, 0.5), background: hexA(color, 0.06) }}>{children}</div>;
}
