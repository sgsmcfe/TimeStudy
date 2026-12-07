import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Kpi, Seg, pageTitle, Empty } from '../common';
import { computeVsm, type VsmPace } from '../../engine/vsm';
import { addBuffer, updateBuffer, deleteBuffer, cyclicOps } from '../../state/actions';
import type { WipBuffer } from '../../types/domain';

export function MiniVsmView() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const [pace, setPace] = useState<VsmPace>(project.methodology?.vsmDefaultPace ?? 'takt');
  const sim = project.kaizen.active;
  const v = useMemo(() => computeVsm(project, pace, a, { future: sim }), [project, pace, a, sim]);
  const stName = (id?: string) => project.stations.find(s => s.id === id)?.name ?? 'Unassigned';
  const opName = (id?: string) => project.operators.find(s => s.id === id)?.name ?? '';
  const up = (id: string, patch: Partial<WipBuffer>) => store.commit(p => updateBuffer(p, id, patch), `buf:${id}:${Object.keys(patch).join()}`);
  const BW = 150; const GAP = 90; const W = Math.max(600, v.boxes.length * (BW + GAP) + 40); const H = 300;
  return (
    <div id="view-vsm">
      {pageTitle('Mini-VSM & WIP', 'Process boxes from the timed operations, buffers between them, Little\'s Law lead time and process cycle efficiency')}
      <div className="kpis">
        <Kpi label="Total WIP" value={v.totalWip.toFixed(1)} sub="pieces (avg)" />
        <Kpi label={sim ? 'Process time (Simulation)' : 'Process time'} value={fmt(v.processSec)} />
        <Kpi label="Waiting time (WIP × pace)" value={fmt(v.waitSec)} />
        <Kpi id="kpi-lead" label="Lead time" value={fmt(v.leadSec)} />
        <Kpi label="PCE (VA / lead)" value={`${v.pcePct.toFixed(1)}%`} tone={v.pcePct < 5 ? 'bad' : v.pcePct < 25 ? 'warn' : 'good'} />
      </div>
      <Card title={sim ? 'Value stream (Simulation)' : 'Value stream (current state)'} actions={<Seg label="Pace" value={pace} onChange={setPace} options={[{ v: 'takt', l: 'Pace = takt' }, { v: 'bottleneck', l: 'Pace = bottleneck' }]} />}>
        {v.boxes.length ? (
          <ChartFrame name="mini-vsm">
            <svg className="chart" viewBox={`0 0 ${W} ${H}`} id="chart-vsm">
              {v.boxes.map((b, i) => {
                const x = 20 + i * (BW + GAP);
                const bufs = v.buffers.filter(q => q.afterBoxIndex === i);
                return (
                  <g key={b.id}>
                    <rect x={x} y={40} width={BW} height={110} rx={6} fill="var(--panel-2)" stroke="var(--accent)" strokeWidth={1.5} />
                    <text x={x + 8} y={60} style={{ fontWeight: 700, fill: 'var(--text)' }}>{`${stName(b.stationId).slice(0, 16)}${b.parallel && b.parallel > 1 ? ` ×${b.parallel}` : ''}`}</text>
                    <text x={x + 8} y={78}>{opName(b.operatorId)}</text>
                    <text x={x + 8} y={98}>CT {fmt(b.total)}</text>
                    <text x={x + 8} y={114}>VA {fmt(b.va)}</text>
                    <text x={x + 8} y={130}>{b.opIds.length} op(s){b.machine > 0 ? ` · M ${fmt(b.machine)}` : ''}</text>
                    {i < v.boxes.length - 1 ? <line x1={x + BW} x2={x + BW + GAP} y1={95} y2={95} stroke="var(--text-2)" strokeWidth={2} strokeDasharray="6 4" /> : null}
                    {bufs.map((q, j) => (
                      <g key={q.buffer.id} transform={`translate(${x + BW + GAP / 2 - 18}, ${170 + j * 60})`}>
                        <polygon points="18,0 36,32 0,32" fill={q.overflow ? 'var(--bad)' : 'var(--nnva)'} />
                        <text x={18} y={26} textAnchor="middle" style={{ fill: '#fff', fontWeight: 700, fontSize: 11 }}>I</text>
                        <text x={18} y={46} textAnchor="middle">{q.wip < q.baselineWip ? `${q.baselineWip.toFixed(0)}→${q.wip.toFixed(1)}` : `${q.wip.toFixed(1)} pcs`}</text>
                        <text x={18} y={58} textAnchor="middle">{fmt(q.waitSec)}</text>
                      </g>
                    ))}
                  </g>
                );
              })}
              <line x1={20} x2={W - 20} y1={H - 14} y2={H - 14} stroke="var(--border-strong)" />
              <text x={20} y={H - 20}>Lead {fmt(v.leadSec)} · VA {fmt(v.vaSec)} · PCE {v.pcePct.toFixed(1)}%</text>
            </svg>
          </ChartFrame>
        ) : <Empty>No cyclic operations timed yet.</Empty>}
      </Card>
      <div style={{ height: 14 }} />
      <Card title="Buffers / WIP" actions={<button className="btn sm primary" id="btn-add-buffer" onClick={() => store.commit(p => addBuffer(p).project)}>＋ Buffer</button>} flush>
        {project.buffers.length ? (
          <div className="tablewrap" style={{ border: 0, maxHeight: 420 }}><table className="t" id="table-buffers"><thead><tr><th>Name</th><th>After operation</th><th className="num">Min</th><th className="num">Avg</th><th className="num">Max</th><th className="num">Capacity</th><th className="num">Transfer batch</th><th>Status</th><th /></tr></thead><tbody>
            {project.buffers.map(b => {
              const r = v.buffers.find(q => q.buffer.id === b.id);
              const targetWip = Math.max(1, b.maxCapacity > 0 && b.maxCapacity < b.wipAvg ? b.maxCapacity : Math.round(b.wipAvg * 0.5));
              return <tr key={b.id} data-buffer-row={b.id}>
                <td><input type="text" value={b.name} aria-label="Buffer name" onChange={e => up(b.id, { name: e.target.value })} /></td>
                <td><select value={b.afterOperationId ?? ''} aria-label="After operation" onChange={e => up(b.id, { afterOperationId: e.target.value || undefined })}><option value="">— not placed —</option>{cyclicOps(project).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></td>
                {(['wipMin', 'wipAvg', 'wipMax', 'maxCapacity', 'transferBatchSize'] as const).map(k => <td key={k} className="num"><input type="number" min={0} style={{ width: 64 }} aria-label={k} value={b[k]} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0) up(b.id, { [k]: n }); }} /></td>)}
                <td>{!r ? <span className="badge warn">not placed</span> : r.overflow ? <span className="badge bad">overflow</span> : r.wip < r.baselineWip ? <span className="badge good">sim {r.wip} pcs</span> : <span className="badge good">ok</span>}</td>
                <td><div className="row" style={{ gap: 4 }}>
                  <button type="button" className="btn sm ghost" data-buffer-pdca={b.id} title="Create PDCA action to reduce WIP" onClick={() => store.addPdcaAction({
                    title: `Reduce WIP at "${b.name}" (${b.wipAvg} → ${targetWip} pcs)`,
                    source: 'vsm',
                    mudaTagId: 'muda-inventory',
                    reductionMode: 'sec',
                    reductionValue: 0,
                    vsmEffect: { bufferId: b.id, targetWipAvg: targetWip },
                    simLink: { kind: 'vsm_wip', refId: b.id, meta: `WIP ${b.wipAvg}→${targetWip}` },
                    note: `Kanban / FIFO lane cap <= ${targetWip} pcs (capacity ${b.maxCapacity})`,
                  })}>+ PDCA</button>
                  <button className="btn sm ghost" aria-label="Delete buffer" onClick={() => store.commit(p => deleteBuffer(p, b.id))}>✕</button>
                </div></td>
              </tr>;
            })}
          </tbody></table></div>
        ) : <Empty>No buffer yet — add one to model WIP between process steps.</Empty>}
      </Card>
      <div style={{ height: 14 }} />
      <Card title="What-if">
        <div className="kpis" style={{ marginBottom: 0 }}>
          <Kpi label="WIP halved → lead time" value={fmt(v.whatIf.halfWip.leadSec)} sub={`PCE ${v.whatIf.halfWip.pcePct.toFixed(1)}%`} />
          <Kpi label="One-piece flow → lead time" value={fmt(v.whatIf.onePiece.leadSec)} sub={`PCE ${v.whatIf.onePiece.pcePct.toFixed(1)}%`} tone="good" />
        </div>
      </Card>
    </div>
  );
}
