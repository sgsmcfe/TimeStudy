import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Empty, Kpi, Seg, pageTitle } from '../common';
import { Icon } from '../Icons';
import { checkPrecedenceViolations, computePert, wouldCreateCycle } from '../../engine/pert';
import { primaryOperator, primaryStation } from '../../engine/statistics';

export function PertView() {
  const { project, store } = useStudy();
  const a = useAnalysis();
  const fmt = useFmt();
  const sim = project.kaizen.active;
  const [respectBuffers, setRespectBuffers] = useState<'logical' | 'buffered'>('buffered');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selOps, setSelOps] = useState<string[]>([]);

  const pert = useMemo(
    () => computePert(project, a, { future: sim, respectBuffers: respectBuffers === 'buffered' }),
    [project, a, sim, respectBuffers],
  );

  // Check current Yamazumi operator assignment for precedence violations
  const violations = useMemo(() => {
    const barRank: Record<string, number> = {};
    project.operators.forEach((o, i) => { barRank[o.id] = i; });
    const opToBar: Record<string, string> = {};
    for (const op of project.operations) {
      if (op.scope !== 'cyclic') continue;
      const bar = (sim ? project.kaizen.moves[op.id] : undefined) || primaryOperator(project, op) || '';
      if (bar) opToBar[op.id] = bar;
    }
    const barLabel = (k: string) => project.operators.find(o => o.id === k)?.name ?? k;
    return checkPrecedenceViolations(project, opToBar, barRank, barLabel);
  }, [project, sim]);

  const togglePredecessor = (opId: string, predId: string) => {
    store.commit(p => ({
      ...p,
      operations: p.operations.map(o => {
        if (o.id !== opId) return o;
        const cur = o.predecessorIds ?? [];
        if (cur.includes(predId)) {
          const next = cur.filter(x => x !== predId);
          return { ...o, predecessorIds: next.length ? next : undefined };
        }
        if (wouldCreateCycle(p.operations, predId, opId)) return o;
        return { ...o, predecessorIds: [...cur, predId] };
      }),
    }));
  };

  const autoChainFromSequence = () => {
    store.commit(p => {
      const cyc = [...p.operations].filter(o => o.scope === 'cyclic').sort((x, y) => x.sequenceOrder - y.sequenceOrder);
      const predMap = new Map<string, string[]>();
      for (let i = 1; i < cyc.length; i++) predMap.set(cyc[i]!.id, [cyc[i - 1]!.id]);
      return {
        ...p,
        operations: p.operations.map(o => (o.scope === 'cyclic' ? { ...o, predecessorIds: predMap.get(o.id) } : o)),
      };
    });
  };

  const clearAllLinks = () => {
    store.commit(p => ({
      ...p,
      operations: p.operations.map(o => (o.predecessorIds ? { ...o, predecessorIds: undefined } : o)),
    }));
  };

  // Layout nodes into layered columns by `level`
  const NODE_W = 166;
  const NODE_H = 74;
  const COL_GAP = 72;
  const ROW_GAP = 22;
  const PAD = 24;

  const pos = useMemo(() => {
    const byLevel = new Map<number, typeof pert.nodes>();
    for (const n of pert.nodes) {
      const list = byLevel.get(n.level) ?? [];
      list.push(n);
      byLevel.set(n.level, list);
    }
    const coords = new Map<string, { x: number; y: number }>();
    let maxRows = 1;
    for (const [lvl, list] of byLevel.entries()) {
      maxRows = Math.max(maxRows, list.length);
      list.forEach((n, row) => {
        coords.set(n.op.id, { x: PAD + lvl * (NODE_W + COL_GAP), y: PAD + row * (NODE_H + ROW_GAP) });
      });
    }
    const W = Math.max(680, PAD * 2 + (pert.maxLevel + 1) * NODE_W + pert.maxLevel * COL_GAP);
    const H = Math.max(260, PAD * 2 + maxRows * NODE_H + (maxRows - 1) * ROW_GAP);
    return { coords, W, H };
  }, [pert]);

  const cyclicOps = useMemo(
    () => [...project.operations].filter(o => o.scope === 'cyclic').sort((x, y) => x.sequenceOrder - y.sequenceOrder),
    [project.operations],
  );
  const stName = (opId: string) => {
    const op = project.operations.find(o => o.id === opId);
    const sid = op ? primaryStation(project, op) : undefined;
    return sid ? project.stations.find(s => s.id === sid)?.code ?? '' : '';
  };

  return (
    <div id="view-pert">
      {pageTitle(
        `PERT & Precedence Network${sim ? ' (Simulation)' : ''}`,
        'Define predecessor constraints (A → B), compute Earliest/Latest dates, Slack & Critical Path, and lift steady-state blocking where WIP buffers decouple operations',
      )}

      <div className="kpis">
        <Kpi id="kpi-pert-cp" label="Critical path duration" value={fmt(pert.projectDurationSec)} tone="bad" sub={`${pert.criticalPathIds.length} critical op(s)`} />
        <Kpi label="Precedence links" value={pert.edges.length} sub={`${pert.nodes.length} cyclic operations`} />
        <Kpi label="Buffer-decoupled links" value={pert.decoupledEdgeCount} tone={pert.decoupledEdgeCount > 0 ? 'good' : undefined} sub="WIP buffer lifts SWCT block" />
        <Kpi
          id="kpi-pert-violations"
          label="Yamazumi violations"
          value={violations.length}
          tone={violations.length > 0 ? 'bad' : 'good'}
          sub={violations.length > 0 ? 'B assigned before A' : 'Precedence respected'}
        />
      </div>

      {violations.length > 0 ? (
        <div className="card" style={{ borderColor: 'var(--muda)', background: 'var(--muda-soft)', marginBottom: 14 }} id="pert-violations-alert">
          <div className="body" style={{ padding: '10px 14px' }}>
            <b className="row" style={{ color: 'var(--muda-ink)', gap: 5 }}><Icon name="alert" size={14} /> Precedence Violation(s) in current Yamazumi assignment:</b>
            <ul style={{ margin: '6px 0 0 18px', fontSize: 12 }}>
              {violations.map((v, i) => (
                <li key={i}>
                  <b>{v.toName}</b> ({v.toBar}) cannot run before <b>{v.fromName}</b> ({v.fromBar}) — move {v.toName} downstream or add a WIP buffer between them.
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      <Card
        title={`PERT / CPM Network (${respectBuffers === 'buffered' ? 'WIP buffers decouple blocking' : 'Strict 1-piece logical flow'})`}
        actions={
          <div className="row wrap">
            <Seg
              label="Buffer mode"
              value={respectBuffers}
              onChange={setRespectBuffers}
              options={[
                { v: 'logical', l: 'Logical (1-piece)' },
                { v: 'buffered', l: 'Buffered (lift WIP block)' },
              ]}
            />
            <button type="button" className="btn sm" id="btn-pert-autochain" onClick={autoChainFromSequence}><Icon name="link" size={13} /> Auto-chain sequence</button>
            <button type="button" className="btn sm ghost" id="btn-pert-clear" onClick={clearAllLinks}>Clear links</button>
            {pert.criticalPathIds.length ? (
              <button
                type="button"
                className="btn sm"
                id="btn-pert-pdca"
                onClick={() => store.addPdcaAction({
                  title: `Reduce PERT critical path (${fmt(pert.projectDurationSec)})`,
                  source: 'pert',
                  operationIds: pert.criticalPathIds,
                  reductionMode: 'pct',
                  reductionValue: 15,
                  simLink: { kind: 'op_reduction', meta: `Critical Path -15% (${pert.criticalPathIds.length} ops)` },
                })}
              >
                + PDCA critical path
              </button>
            ) : null}
          </div>
        }
      >
        {pert.nodes.length ? (
          <ChartFrame name="pert-network">
            <div style={{ overflowX: 'auto', width: '100%' }}>
              <svg className="chart" id="chart-pert" viewBox={`0 0 ${pos.W} ${pos.H}`} style={{ width: Math.max(pos.W, 720), height: pos.H, maxWidth: 'none', display: 'block' }}>
              <defs>
                <marker id="pert-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M0,1 L10,5 L0,9 z" fill="var(--text-3)" />
                </marker>
                <marker id="pert-arr-crit" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M0,1 L10,5 L0,9 z" fill="var(--muda)" />
                </marker>
                <marker id="pert-arr-buf" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M0,1 L10,5 L0,9 z" fill="var(--machine)" />
                </marker>
              </defs>

              {/* Edges */}
              {pert.edges.map((e, i) => {
                const aP = pos.coords.get(e.from);
                const bP = pos.coords.get(e.to);
                if (!aP || !bP) return null;
                const x1 = aP.x + NODE_W;
                const y1 = aP.y + NODE_H / 2;
                const x2 = bP.x;
                const y2 = bP.y + NODE_H / 2;
                const dx = Math.max(24, (x2 - x1) * 0.45);
                const isBuf = !!e.decoupledByBuffer;
                const stroke = isBuf ? 'var(--machine)' : e.critical ? 'var(--muda)' : 'var(--text-3)';
                const marker = isBuf ? 'url(#pert-arr-buf)' : e.critical ? 'url(#pert-arr-crit)' : 'url(#pert-arr)';
                return (
                  <g key={`${e.from}-${e.to}-${i}`}>
                    <path
                      d={`M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={e.critical ? 2.5 : 1.5}
                      strokeDasharray={isBuf ? '5 4' : undefined}
                      markerEnd={marker}
                    />
                    {isBuf ? (
                      <g transform={`translate(${(x1 + x2) / 2}, ${(y1 + y2) / 2 - 6})`}>
                        <rect x={-26} y={-9} width={52} height={16} rx={3} fill="var(--panel)" stroke="var(--machine)" strokeWidth={1} />
                        <text textAnchor="middle" y={3} fontSize={9} fill="var(--machine)" fontWeight={700}>WIP Buf</text>
                      </g>
                    ) : null}
                  </g>
                );
              })}

              {/* Nodes */}
              {pert.nodes.map(n => {
                const p = pos.coords.get(n.op.id);
                if (!p) return null;
                const sel = selectedId === n.op.id;
                const border = n.critical ? 'var(--muda)' : sel ? 'var(--accent)' : 'var(--border-strong)';
                return (
                  <g
                    key={n.op.id}
                    transform={`translate(${p.x},${p.y})`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedId(sel ? null : n.op.id)}
                  >
                    <rect
                      width={NODE_W}
                      height={NODE_H}
                      rx={8}
                      fill="var(--panel)"
                      stroke={border}
                      strokeWidth={n.critical || sel ? 2.2 : 1.2}
                    />
                    <rect
                      width={NODE_W}
                      height={22}
                      rx={7}
                      fill={n.critical ? 'color-mix(in srgb, var(--muda) 16%, var(--panel-2))' : 'var(--panel-2)'}
                    />
                    <text x={7} y={14} fontSize={10.5} fontWeight={700} fill="var(--text)">
                      {n.op.name.slice(0, 17)}{n.op.name.length > 17 ? '…' : ''}
                    </text>
                    <text x={NODE_W - 6} y={14} textAnchor="end" fontSize={10} fontWeight={700} fill={n.critical ? 'var(--muda)' : 'var(--accent)'}>
                      {fmt(n.durationSec)}
                    </text>
                    <line x1={0} y1={22} x2={NODE_W} y2={22} stroke="var(--border)" />
                    <text x={7} y={37} fontSize={9.5} fill="var(--text-2)">ES: {fmt(n.es)}</text>
                    <text x={NODE_W - 6} y={37} textAnchor="end" fontSize={9.5} fill="var(--text-2)">EF: {fmt(n.ef)}</text>
                    <text x={7} y={51} fontSize={9.5} fill="var(--text-3)">LS: {fmt(n.ls)}</text>
                    <text x={NODE_W - 6} y={51} textAnchor="end" fontSize={9.5} fill="var(--text-3)">LF: {fmt(n.lf)}</text>
                    <text x={7} y={66} fontSize={9.5} fontWeight={700} fill={n.critical ? 'var(--muda)' : 'var(--va)'}>
                      {n.critical ? 'CRITICAL (0s)' : `Slack ${fmt(n.slack)}`}
                    </text>
                    <text x={NODE_W - 6} y={66} textAnchor="end" fontSize={9} fill="var(--text-3)">
                      {stName(n.op.id)}{n.sharedStation ? ' ⇄' : ''}
                    </text>
                  </g>
                );
              })}
              </svg>
            </div>
          </ChartFrame>
        ) : (
          <Empty>Add cyclic operations to build the PERT network.</Empty>
        )}
      </Card>

      <div style={{ height: 14 }} />

      <Card title="Precedence Constraints Editor (B cannot start before A finishes)" flush actions={selOps.length > 0 ? (
        <button type="button" className="btn sm primary" id="btn-pert-combined-pdca"
          onClick={() => {
            store.addPdcaAction({
              title: `Combined PERT optimization (${selOps.length} ops)`,
              source: 'pert',
              operationIds: selOps,
              reductionMode: 'pct',
              reductionValue: 15,
              simLink: { kind: 'op_reduction', meta: `-15% PERT (${selOps.length} ops)` },
            });
            setSelOps([]);
          }}>✅ + Combined PDCA ({selOps.length} ops)</button>
      ) : undefined}>
        <div className="tablewrap" style={{ border: 0 }}>
          <table className="t" id="table-pert">
            <thead>
              <tr>
                <th style={{ width: 28 }}>
                  <label className="check" title="Select all PERT nodes">
                    <input type="checkbox" aria-label="Select all PERT operations"
                      checked={pert.nodes.length > 0 && pert.nodes.every(x => selOps.includes(x.op.id))}
                      onChange={e => setSelOps(e.target.checked ? pert.nodes.map(x => x.op.id) : [])} />
                  </label>
                </th>
                <th>Operation (B)</th>
                <th className="num">Duration</th>
                <th>Predecessors (A → B)</th>
                <th className="num">ES / EF</th>
                <th className="num">LS / LF</th>
                <th className="num">Slack</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pert.nodes.map(n => {
                const preds = n.op.predecessorIds ?? [];
                const bufEdges = pert.edges.filter(e => e.to === n.op.id && e.decoupledByBuffer);
                const checked = selOps.includes(n.op.id);
                return (
                  <tr key={n.op.id} style={selectedId === n.op.id ? { background: 'var(--accent-soft)' } : undefined}>
                    <td>
                      <label className="check">
                        <input type="checkbox" aria-label={`Select ${n.op.name}`} checked={checked}
                          onChange={e => setSelOps(cur => (e.target.checked ? [...new Set([...cur, n.op.id])] : cur.filter(x => x !== n.op.id)))} />
                      </label>
                    </td>
                    <td>
                      <b>{n.op.name}</b>
                      {n.sharedStation ? <span className="badge" style={{ marginLeft: 6 }} title="Shared Baton Zone station">⇄ Shared</span> : null}
                    </td>
                    <td className="num">{fmt(n.durationSec)}</td>
                    <td style={{ whiteSpace: 'normal' }}>
                      <div className="row wrap" style={{ gap: 4 }}>
                        {cyclicOps.filter(c => c.id !== n.op.id).map(c => {
                          const active = preds.includes(c.id);
                          const blocked = !active && wouldCreateCycle(project.operations, c.id, n.op.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              disabled={blocked}
                              className={`chip ${active ? 'on' : ''}`}
                              data-pert-pred={`${n.op.id}:${c.id}`}
                              title={blocked ? 'Would create a circular loop' : active ? `Remove prerequisite ${c.name}` : `Require ${c.name} before ${n.op.name}`}
                              onClick={() => togglePredecessor(n.op.id, c.id)}
                              style={{ fontSize: 11, padding: '2px 7px', opacity: blocked ? 0.35 : 1 }}
                            >
                              {c.code || c.name.slice(0, 14)}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                    <td className="num small">{fmt(n.es)} / {fmt(n.ef)}</td>
                    <td className="num small">{fmt(n.ls)} / {fmt(n.lf)}</td>
                    <td className="num"><b>{fmt(n.slack)}</b></td>
                    <td>
                      {n.critical ? <span className="badge bad">Critical</span> : <span className="badge good">Float</span>}
                      {bufEdges.length ? (
                        <span className="badge machine" style={{ marginLeft: 4 }} title={`Decoupled by WIP buffer: ${bufEdges.map(e => e.decoupledByBuffer?.name).join(', ')}`}>
                          <Icon name="box" size={11} /> Buffered
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn sm ghost"
                        onClick={() => store.addPdcaAction({
                          title: `Shorten critical task "${n.op.name}"`,
                          source: 'pert',
                          operationIds: [n.op.id],
                          reductionMode: 'pct',
                          reductionValue: 15,
                        })}
                      >
                        + PDCA
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
