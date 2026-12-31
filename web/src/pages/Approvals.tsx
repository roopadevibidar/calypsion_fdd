import { useApi, post } from '../api';
import { toast } from '../lib/toast';
import { C } from '../lib/format';
import { Panel, Loading, SevPill, Callout } from '../components/ui';

interface Ap { id: string; kind: string; targetName: string; label: string; change: string; requestedBy: string; requestedAtLabel: string; status: string; approver?: string; decidedAtLabel: string | null; releaseAtLabel: string | null; active: boolean }

export function ApprovalsPage() {
  const d = useApi<Ap[]>('/approvals', 10_000);
  const wo = useApi<{ id: string; title: string; equip: string; status: string; assignee: string; note: string }[]>('/workorders', 10_000);
  if (!d.data) return <Loading />;
  const pending = d.data.filter(a => a.status === 'pending'), done = d.data.filter(a => a.status !== 'pending');
  const decide = async (id: string, ok: boolean) => { await post(`/approvals/${id}/${ok ? 'approve' : 'reject'}`); toast(ok ? `${id} approved and applied` : `${id} rejected`, ok ? 'ok' : 'warn'); };
  const disable = async (id: string) => { await post(`/playbooks/${id}`, undefined, 'DELETE'); toast(`Playbook ${id} disabled`, 'warn'); };
  return (
    <div className="page">
      <div className="page-head"><div><h1>Approvals & work orders</h1><p>Operator writes and scenario playbooks need a second person before they reach the BMS. Approved changes feed straight into the live data, so their effect shows on the cockpit and module pages.</p></div></div>
      <Callout color={C.am}><span style={{ fontSize: 12 }}>Demo mode: you can approve your own requests here. In production the approver signs in with their own account.</span></Callout>
      <Panel title={`Waiting for approval · ${pending.length}`} pad={false}>
        {!pending.length && <div className="empty">Nothing waiting</div>}
        {pending.map(a => (
          <div key={a.id} className="list-row">
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <b className="mono">{a.id}</b><SevPill sev="warn" label={a.kind === 'write' ? 'WRITE P8' : 'PLAYBOOK'} /><b>{a.targetName}</b><span className="mono t2">{a.label}</span><span className="mono">{a.change}</span>
              <span style={{ flex: 1 }} />
              <button className="btn sm primary" onClick={() => decide(a.id, true)}>Approve as O&M lead</button>
              <button className="btn sm" onClick={() => decide(a.id, false)}>Reject</button>
            </div>
            <span className="mono t3" style={{ fontSize: 10.5 }}>requested by {a.requestedBy} · {a.requestedAtLabel}</span>
          </div>
        ))}
      </Panel>
      <div className="grid g2">
        <Panel title="History" pad={false}>
          {!done.length && <div className="empty">No decisions yet</div>}
          {done.map(a => (
            <div key={a.id} className="list-row">
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><b className="mono">{a.id}</b><span>{a.targetName} · {a.label}</span><span style={{ flex: 1 }} />
                <span className="mono" style={{ fontSize: 10.5, color: a.active ? C.cy : a.status === 'rejected' ? C.cr : C.t3 }}>{a.active ? 'ACTIVE' : a.status.toUpperCase()}</span></div>
              <span className="mono t3" style={{ fontSize: 10.5 }}>{a.change} · {a.status} by {a.approver ?? '—'} {a.decidedAtLabel ?? ''}{a.releaseAtLabel ? ` · releases ${a.releaseAtLabel}` : ''}</span>
              {a.active && a.kind === 'playbook' && <div><button className="btn sm" onClick={() => disable(a.id)}>Disable playbook</button></div>}
            </div>
          ))}
        </Panel>
        <Panel title="Work orders" pad={false}>
          {!wo.data?.length && <div className="empty">No work orders yet. Raise them from Diagnose or Insights.</div>}
          {wo.data?.map(w => (
            <div key={w.id} className="list-row">
              <div style={{ display: 'flex', gap: 10 }}><b className="mono">{w.id}</b><span>{w.title}</span><span style={{ flex: 1 }} /><span className="mono t3" style={{ fontSize: 10 }}>{w.status.toUpperCase()}</span></div>
              <span className="mono t3" style={{ fontSize: 10.5 }}>{w.equip} · {w.assignee}{w.note ? ' · ' + w.note : ''}</span>
            </div>
          ))}
        </Panel>
      </div>
    </div>
  );
}
