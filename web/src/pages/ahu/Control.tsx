import { useEffect, useState } from 'react';
import { toast } from '../../lib/toast';
import { useApi, post } from '../../api';
import { C, hexA } from '../../lib/format';
import { Panel, Seg, Callout, Loading } from '../../components/ui';
import { LineChart, REF } from '../../components/charts';

interface Cmd { key: string; name: string; obj: string; pt: string; unit: string; step?: number; min?: number; max?: number; dec?: number; options?: string[]; cur: number | string }
interface Ctl {
  commands: Cmd[]; key: string; value: number | string; valid: boolean; changed: boolean;
  ilk: { n: string; d: string; st: 'PASS' | 'WARN' | 'BLOCK' }[];
  preview: { past: number[]; base: number[]; proj: number[]; unit: string; text: string; pvLabel: string };
  log: { id?: string; when?: string; requestedAtLabel?: string; who?: string; requestedBy?: string; obj?: string; label?: string; chg?: string; change?: string; pri?: string; ap?: string; rel?: string; status?: string; approver?: string; releaseAtLabel?: string | null; active?: boolean }[];
}
const RELS: [string, string][] = [['30', '30 min'], ['60', '1 h'], ['120', '2 h'], ['240', '4 h']];

export function Control({ id }: { id: string }) {
  const [key, setKey] = useState('satSp');
  const [value, setValue] = useState<number | string | null>(null);
  const [rel, setRel] = useState('120');
  const [msg, setMsg] = useState<string | null>(null);
  const q = `/ahu/${id}/control?key=${key}` + (value != null ? `&value=${value}` : '');
  const ctl = useApi<Ctl>(q, 30_000);
  const [last, setLast] = useState<Ctl | null>(null);
  useEffect(() => { if (ctl.data) setLast(ctl.data); }, [ctl.data]);
  const d = ctl.data ?? last;
  if (!d) return <Loading />;
  const c = d.commands.find(x => x.key === key)!;
  const v = value ?? c.cur;
  const step = (k: number) => setValue(Math.round((Number(v) + k * (c.step ?? 1)) * 10) / 10);
  const can = d.valid && d.changed && !d.ilk.some(i => i.st === 'BLOCK');
  const send = async () => {
    const a = await post<{ id: string }>(`/ahu/${id}/commands`, { key, value: v, from: c.cur + (c.unit ? ' ' + c.unit : ''), releaseMin: Number(rel) });
    setMsg(`${a.id} queued · awaiting approval from the O&M lead. Not written yet.`);
    toast(`${a.id} sent for approval`);
  };
  const decide = async (aid: string, ok: boolean) => { await post(`/approvals/${aid}/${ok ? 'approve' : 'reject'}`); setMsg(ok ? `${aid} approved and written at priority 8.` : `${aid} rejected.`); toast(ok ? `${aid} written at priority 8` : `${aid} rejected`, ok ? 'ok' : 'warn'); setValue(null); };
  const N = d.preview.past.length, M = d.preview.base.length;
  const xs = Array.from({ length: N + M - 1 }, (_, i) => i - (N - 1));
  const pad = (arr: number[], before: number) => [...Array(before).fill(null), ...arr];
  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(220px, 300px) minmax(0, 1fr) minmax(260px, 360px)' }}>
        <Panel title="Writable points" pad={false} note="Writes go to BACnet priority 8 and auto-release.">
          {d.commands.map(x => (
            <div key={x.key} className="list-row click" onClick={() => { setKey(x.key); setValue(null); setMsg(null); }} style={{ borderLeft: `2px solid ${x.key === key ? C.cy : 'transparent'}`, background: x.key === key ? '#38D0E812' : undefined }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{x.name}</b><span className="mono cy">{typeof x.cur === 'number' ? x.cur.toFixed(x.dec ?? 0) : x.cur} {x.unit}</span></div>
              <span className="mono t3" style={{ fontSize: 10 }}>{x.obj} · {id.replace('-', '.')}.{x.pt}</span>
            </div>
          ))}
        </Panel>
        <Panel title={`${c.name} · ${c.obj}`} right={<span className="mono t3" style={{ fontSize: 10 }}>CURRENT {typeof c.cur === 'number' ? c.cur.toFixed(c.dec ?? 0) : c.cur} {c.unit}</span>}>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="label">New value</span>
              {c.options ? <Seg value={String(v)} onChange={x => setValue(x)} options={c.options.map(o => [o, o] as [string, string])} /> : (
                <div style={{ display: 'flex', border: '1px solid var(--cy)' }}>
                  <button className="btn" style={{ border: 0, height: 36 }} onClick={() => step(-1)}>−</button>
                  <span className="mono" style={{ minWidth: 92, textAlign: 'center', fontSize: 22, color: d.valid ? C.t1 : C.cr, lineHeight: '36px' }}>{Number(v).toFixed(c.dec ?? 0)}</span>
                  <button className="btn" style={{ border: 0, height: 36 }} onClick={() => step(1)}>+</button>
                </div>
              )}
              <span className="mono t3" style={{ fontSize: 10 }}>{c.min != null ? `range ${c.min}–${c.max} ${c.unit}` : 'AUTO · HAND · OFF'}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="label">BACnet priority array</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(16, 20px)', gap: 2 }}>
                {Array.from({ length: 16 }, (_, i) => i + 1).map(n => <span key={n} className="mono" style={{ height: 22, display: 'grid', placeItems: 'center', fontSize: 9.5, background: n === 8 ? C.cy : 'transparent', color: n === 8 ? C.bg : n === 16 ? C.t1 : C.t3, border: `1px solid ${n === 8 ? C.cy : n <= 2 ? '#FF7A5944' : '#22385A'}` }}>{n}</span>)}
              </div>
              <span className="mono t3" style={{ fontSize: 10 }}>P1–2 life safety · <span className="cy">P8 this write</span> · P16 relinquish default</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="label">Auto-release</span>
              <Seg value={rel} onChange={setRel} options={RELS} />
            </div>
          </div>
          <div className="label" style={{ marginTop: 14 }}>Interlocks</div>
          {d.ilk.map(i => (
            <div key={i.n} style={{ display: 'grid', gridTemplateColumns: '52px 1fr', gap: 10, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--line-soft)' }}>
              <span className="mono" style={{ fontSize: 9.5, fontWeight: 600, textAlign: 'center', border: '1px solid', color: i.st === 'PASS' ? C.cy : i.st === 'WARN' ? C.am : C.cr }}>{i.st}</span>
              <div><div style={{ fontSize: 12 }}>{i.n}</div><div className="mono t3" style={{ fontSize: 10 }}>{i.d}</div></div>
            </div>
          ))}
          <div className="label" style={{ marginTop: 14 }}>Projected effect · simulated 60 min ahead</div>
          {typeof c.cur === 'number' || c.key === 'mode' ? (
            <LineChart x={xs} xFmt={x => (x === 0 ? 'now' : (x > 0 ? '+' : '') + x * 2 + ' min')} height={130} unit={d.preview.unit}
              series={[{ name: 'Measured', values: pad(d.preview.past, 0) }, { name: 'Without write', values: pad(d.preview.base, N - 1), dash: true, color: REF }, ...(d.preview.proj.length ? [{ name: 'With write', values: pad(d.preview.proj, N - 1) }] : [])]}
              markers={[{ x: 0, label: 'write' }]} />
          ) : null}
          <div style={{ fontSize: 12.5, marginTop: 6 }}>{d.preview.text}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="btn primary" disabled={!can} onClick={send}>Send for approval · write at P8</button>
            <button className="btn" onClick={() => { setValue(null); setMsg(null); }}>Reset</button>
          </div>
          {msg && <div style={{ marginTop: 10 }}><Callout color={C.am}><span className="mono" style={{ fontSize: 11 }}>{msg}</span></Callout></div>}
        </Panel>
        <Panel title="Change log" pad={false}>
          {d.log.length === 0 && <div className="empty">No writes yet</div>}
          {d.log.map((g, i) => (
            <div key={i} className="list-row">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="mono t2" style={{ fontSize: 11 }}>{g.when ?? g.requestedAtLabel}</span><span className="mono cy" style={{ fontSize: 10, fontWeight: 600 }}>{g.pri ?? 'P8'}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><b>{g.who ?? g.requestedBy}</b><span className="mono">{g.chg ?? g.change}</span></div>
              <span className="mono t3" style={{ fontSize: 10 }}>{g.obj ?? g.label} · {g.ap ?? (g.status === 'pending' ? 'awaiting A. Iyer' : `${g.status} ${g.approver ?? ''}`)}</span>
              {g.rel && <span className="t2" style={{ fontSize: 11.5 }}>{g.rel}</span>}
              {g.status === 'approved' && <span style={{ fontSize: 11.5, color: g.active ? C.cy : C.t3 }}>{g.active ? `Active · auto-release ${g.releaseAtLabel}` : 'Released'}</span>}
              {g.status === 'pending' && g.id && (
                <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                  <button className="btn sm primary" onClick={() => decide(g.id!, true)}>Approve as O&M lead</button>
                  <button className="btn sm" onClick={() => decide(g.id!, false)}>Reject</button>
                </div>
              )}
            </div>
          ))}
        </Panel>
      </div>
      <div className="mono t3" style={{ fontSize: 10, background: hexA(C.am, 0.05), border: '1px dashed #F2A93B55', padding: '6px 10px' }}>Demo: approvals happen in-app. In production the approver signs in separately; writes go to the BMS through the LinkEdge gateway.</div>
    </div>
  );
}
