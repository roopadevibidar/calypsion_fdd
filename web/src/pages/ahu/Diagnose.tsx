import { useEffect, useState } from 'react';
import { toast } from '../../lib/toast';
import { useApi, post, Fault } from '../../api';
import { C, SEV_C } from '../../lib/format';
import { Panel, FaultList, Loading, PTag, SevPill } from '../../components/ui';
import { Lanes } from '../../components/charts';

interface Diag {
  t: number; from: number;
  lanes: { id: string; name: string; rule: string; sev: string; problem?: string; segs: [number, number][]; onset: string | null; active: boolean; comps: string[] }[];
  faults: (Fault & { evidence: { key: string; label: string; value: string; q: string }[] })[];
  hypotheses: Record<string, { title: string; conf: string; w: number; explains: string; check: string }[]>;
  checks: Record<string, string[]>;
}

export function Diagnose({ id, onHighlight, hl, cursor, initial }: { id: string; onHighlight: (c: string[], col: string, id: string) => void; hl: string | null; cursor: number; initial: string | null }) {
  const d = useApi<Diag>(`/ahu/${id}/diagnose`, 60_000);
  const [sel, setSel] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [wo, setWo] = useState<string | null>(null);
  useEffect(() => { if (d.data && !sel) { const f = d.data.faults.find(x => x.rule === initial) ?? d.data.faults[0]; if (f) setSel(f.id); } }, [d.data, initial, sel]);
  if (!d.data) return <Loading />;
  const D = d.data;
  const f = D.faults.find(x => x.id === sel) ?? D.faults[0];
  const hyps = f ? D.hypotheses[f.rule] : undefined;
  const cks = f ? D.checks[f.rule] ?? (f.next ? [f.next] : []) : [];
  const eq = D.faults.filter(x => x.sev !== 'data'), dq = D.faults.filter(x => x.sev === 'data');
  const mkWo = async () => { if (!f) return; const w = await post<{ id: string }>('/workorders', { faultId: f.id }); setWo(w.id); toast(`Work order ${w.id} drafted`); };
  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <Panel title="Fault timeline · last 24 h · one lane per rule" right={<span className="mono t3" style={{ fontSize: 10 }}>bar = rule active after its persistence timer · right column = onset</span>}>
        <Lanes from={D.from} to={D.t} cursor={cursor} sel={hl?.startsWith('lane:') ? hl.slice(5) : null}
          onPick={lid => { const l = D.lanes.find(x => x.id === lid)!; onHighlight(l.comps, SEV_C[l.sev], 'lane:' + lid); }}
          lanes={D.lanes.map(l => ({ ...l, color: SEV_C[l.sev], tag: <PTag p={l.problem} /> }))} />
      </Panel>
      <div className="grid g3">
        <Panel title={f ? <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Evidence · {f.title} <PTag p={f.problem} /></span> : 'Evidence'}>
          {!f && <div className="empty">No active faults</div>}
          {f && (
            <>
              <div style={{ fontSize: 12.5, marginBottom: 8 }}>{f.line}</div>
              {f.impact && <div className="t2" style={{ fontSize: 12, marginBottom: 8 }}>{f.impact}</div>}
              {f.evidence.map(e => (
                <div key={e.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', border: '1px solid var(--line)', marginTop: 4, background: '#0A1220' }}>
                  <span style={{ width: 6, height: 6, background: e.q === 'good' ? C.cy : e.q === 'stuck' ? C.dq : C.cr }} />
                  <span style={{ flex: 1, fontSize: 12 }}>{e.label}</span>
                  <span className="mono" style={{ fontSize: 11.5, color: e.q === 'good' ? C.t1 : e.q === 'stuck' ? C.dq : C.cr }}>{e.q === 'missing' ? 'not mapped' : e.value}{e.q === 'stuck' ? ' (frozen)' : ''}</span>
                </div>
              ))}
              {hyps && (
                <>
                  <div className="label" style={{ marginTop: 12 }}>Hypotheses · ranked</div>
                  {hyps.map(h => (
                    <div key={h.title} style={{ border: '1px solid var(--line)', padding: '7px 10px', marginTop: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b style={{ fontSize: 12.5 }}>{h.title}</b><span className="mono" style={{ fontSize: 10, color: h.conf === 'HIGH' ? C.cr : h.conf === 'MEDIUM' ? C.dq : C.am }}>{h.conf}</span></div>
                      <div className="bar" style={{ margin: '5px 0' }}><i style={{ width: h.w + '%', background: h.conf === 'HIGH' ? C.cr : h.conf === 'MEDIUM' ? C.dq : C.am }} /></div>
                      <div className="t2" style={{ fontSize: 11.5 }}>{h.explains}. Confirm: {h.check}.</div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </Panel>
        <Panel title="Faults on this unit" pad={false}>
          <FaultList faults={eq} showEquip={false} selected={f?.id} onSelect={x => { setSel(x.id); setWo(null); onHighlight(x.comps, SEV_C[x.sev], x.id); }} />
          {dq.length > 0 && <>
            <div className="label" style={{ padding: '10px 14px 2px' }}>Data-quality issues</div>
            <FaultList faults={dq} showEquip={false} selected={f?.id} onSelect={x => { setSel(x.id); setWo(null); }} />
          </>}
        </Panel>
        <Panel title="Recommended checks">
          {f && <div style={{ marginBottom: 8 }}><SevPill sev={f.sev} /> <span className="mono t3" style={{ fontSize: 10.5 }}>since {f.sinceLabel} · {f.category}</span></div>}
          {cks.map((c, i) => (
            <div key={i} onClick={() => setChecks(s => ({ ...s, [f!.id + i]: !s[f!.id + i] }))} style={{ display: 'flex', gap: 9, alignItems: 'flex-start', cursor: 'pointer', padding: '5px 0' }}>
              <span style={{ width: 13, height: 13, border: '1.5px solid var(--cy)', flex: 'none', marginTop: 2, background: checks[f!.id + i] ? C.cy : 'transparent' }} />
              <span style={{ fontSize: 12, color: checks[f!.id + i] ? C.t3 : C.t1, textDecoration: checks[f!.id + i] ? 'line-through' : undefined }}>{c}</span>
            </div>
          ))}
          {f && (
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button className="btn primary" onClick={mkWo} disabled={!!wo}>{wo ? `${wo} drafted ✓` : 'Create work order'}</button>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
