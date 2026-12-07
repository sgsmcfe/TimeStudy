import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis } from './shared';
import { Card, Check, Kpi, Legend, Seg, pageTitle } from '../common';
import { Icon } from '../Icons';
import { CELL_PX, LayoutCanvas } from '../shared/LayoutCanvas';
import { computeSpaghetti, type RouteMode } from '../../engine/spaghetti';

export function SpaghettiView() {
  const { project, store } = useStudy();
  const a = useAnalysis();
  const L = project.layout;
  const [route, setRoute] = useState<RouteMode>('astar');
  const [flowMode, setFlowMode] = useState<'classic' | 'aggregated'>('aggregated');
  const [off, setOff] = useState(true);
  const [ops, setOps] = useState<string[]>([]);
  const activeOps = useMemo(() => ops.filter(id => project.operators.some(o => o.id === id)), [ops, project.operators]);
  const res = useMemo(() => computeSpaghetti(project, { route, includeOffCycle: off, operatorIds: activeOps.length ? activeOps : undefined }, a), [project, route, off, activeOps, a]);

  const unit = L.unitSystem === 'metric_25cm' ? 'm' : 'ft';
  const conv = (m: number) => (L.unitSystem === 'metric_25cm' ? m : m / 0.3048);
  const opColor = (id: string) => project.operators.find(o => o.id === id)?.color ?? '#64748b';
  const pts = (p: { x: number; y: number }[], j = 0) => p.map(q => `${(q.x + 0.5) * CELL_PX + j},${(q.y + 0.5) * CELL_PX + j}`).join(' ');
  const maxCount = Math.max(1, ...res.flows.map(f => f.count));

  const overlay = (
    <g>
      {flowMode === 'aggregated'
        ? res.flows.map((f, i) => (
          <polyline
            key={i}
            points={pts(f.points)}
            fill="none"
            stroke={f.kind === 'offcycle' ? 'var(--offcycle)' : f.blocked ? 'var(--bad)' : 'var(--accent)'}
            strokeOpacity={0.75}
            strokeWidth={1.5 + (f.count / maxCount) * 7}
            strokeDasharray={f.kind === 'offcycle' ? '6 4' : undefined}
            markerEnd="url(#arrow)"
            strokeLinejoin="round"
          >
            <title>{`${res.nodeLabels[f.from] ?? f.from} → ${res.nodeLabels[f.to] ?? f.to}: ${f.count} trip(s), ${conv(f.meters / Math.max(1, f.count)).toFixed(1)} ${unit} each`}</title>
          </polyline>
        ))
        : res.trips.map((t, i) => (
          <polyline
            key={i}
            points={pts(t.points, ((i % 7) - 3) * 0.8)}
            fill="none"
            stroke={t.kind === 'offcycle' ? 'var(--offcycle)' : opColor(t.operatorId)}
            strokeOpacity={0.45}
            strokeWidth={1.3}
            strokeDasharray={t.kind === 'offcycle' ? '5 4' : undefined}
          />
        ))}
    </g>
  );

  const opsForCorridor = (nodeA: string, nodeB: string) => {
    const cleanId = (n: string) => n.replace(/^(station:|location:)/, '');
    const idA = cleanId(nodeA);
    const idB = cleanId(nodeB);
    return project.operations
      .filter(o => o.defaultStationId === idA || o.defaultLocationId === idA || o.defaultStationId === idB || o.defaultLocationId === idB || o.frequencyConfig?.originStationId === idA || o.frequencyConfig?.originStationId === idB)
      .map(o => o.id);
  };

  return (
    <div id="view-spaghetti">
      {pageTitle('Spaghetti Diagram', 'Operator walking paths generated automatically from station / location coordinates configured in 1. Mesure → Shopfloor Layout')}
      <div className="kpis">
        <Kpi id="kpi-walk-piece" label="Walking per piece" value={`${conv(res.totalPerPiece).toFixed(1)} ${unit}`} sub={`≈ ${res.walkSecPerPiece.toFixed(1)} s @ ${res.walkingSpeedMps.toFixed(2)} m/s · cyclic ${conv(res.cyclicPerPiece).toFixed(1)}`} />
        <Kpi label="Walking per shift" value={`${(conv(res.perShift) / 1000).toFixed(2)} k${unit}`} sub={`≈ ${(res.walkSecPerShift / 60).toFixed(1)} min / shift`} />
        <Kpi label="Trips analysed" value={res.tripCount} sub={`${res.cycleCount} cycle(s)`} />
        <Kpi label="Unmapped / blocked" value={`${res.unmappedTrips} / ${res.blockedPaths}`} tone={res.unmappedTrips || res.blockedPaths ? 'warn' : 'good'} sub="place missing blocks in 1. Mesure" />
      </div>
      <Card
        title="Walking Flow Map"
        actions={
          <div className="row wrap">
            <Seg label="Routing" value={route} onChange={setRoute} options={[{ v: 'astar', l: 'Aisle routing (A*)' }, { v: 'direct', l: 'Straight line' }]} />
            <Seg label="Flow display" value={flowMode} onChange={setFlowMode} options={[{ v: 'aggregated', l: 'Aggregated' }, { v: 'classic', l: 'Classic spaghetti' }]} />
            <Check checked={off} onChange={setOff} label="Off-cycle trips" />
            <button type="button" className="btn sm" id="btn-edit-layout" onClick={() => store.setView('layout')}>
              <Icon name="map" size={13} /> Edit Layout in 1. Mesure →
            </button>
          </div>
        }
      >
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <span className="small muted">Operators</span>
          {project.operators.map(o => (
            <button key={o.id} type="button" className={`chip ${ops.includes(o.id) ? 'on' : ''}`}
              onClick={() => setOps(ops.includes(o.id) ? ops.filter(x => x !== o.id) : [...ops, o.id])}>
              <span className="dot" style={{ background: o.color }} />{o.name}
            </button>
          ))}
          {ops.length ? <button type="button" className="btn sm ghost" onClick={() => setOps([])}>All</button> : null}
        </div>
        <LayoutCanvas editable={false} svgId="chart-spaghetti" frameName="spaghetti-diagram" overlay={overlay} />
        <Legend items={[{ label: 'Cyclic flow (width = frequency)', color: 'var(--accent)' }, { label: 'Off-cycle round trip (dashed)', color: 'var(--offcycle)' }, { label: 'Blocked path (fallback)', color: 'var(--bad)' }]} />
      </Card>
      <div style={{ height: 14 }} />
      <div className="grid2">
        <Card title="Top corridors — Create quantified PDCA actions" flush>
          <div className="tablewrap" style={{ border: 0 }}>
            <table className="t" id="table-corridors">
              <thead><tr><th>Between</th><th className="num">Trips</th><th className="num">Distance ({unit})</th><th className="num">Walk / pc</th><th /></tr></thead>
              <tbody>
                {res.corridors.slice(0, 12).map(c => {
                  const perCycleMeters = c.meters / Math.max(1, res.cycleCount);
                  const estWalkSec = Math.max(0.2, +(perCycleMeters / Math.max(0.3, res.walkingSpeedMps)).toFixed(1));
                  const linkedOpIds = opsForCorridor(c.a, c.b);
                  return (
                    <tr key={`${c.a}|${c.b}`}>
                      <td>{res.nodeLabels[c.a] ?? c.a} ↔ {res.nodeLabels[c.b] ?? c.b}</td>
                      <td className="num">{c.trips}</td>
                      <td className="num">{conv(c.meters).toFixed(1)}</td>
                      <td className="num mono">~{estWalkSec.toFixed(1)} s</td>
                      <td>
                        <button
                          type="button"
                          className="btn sm ghost"
                          data-corridor-pdca={`${c.a}|${c.b}`}
                          onClick={() => store.addPdcaAction({
                            title: `Reduce walking ${res.nodeLabels[c.a] ?? c.a} ↔ ${res.nodeLabels[c.b] ?? c.b} (-${estWalkSec.toFixed(1)}s/pc)`,
                            source: 'spaghetti',
                            operationIds: linkedOpIds,
                            mudaTagId: 'muda-motion',
                            reductionMode: 'sec',
                            reductionValue: estWalkSec,
                            simLink: { kind: 'walking', meta: `${conv(perCycleMeters).toFixed(1)} ${unit}/pc · -${estWalkSec.toFixed(1)}s` },
                            note: `Point-of-use rack / relocate closer (${conv(c.meters).toFixed(1)} ${unit} total across ${c.trips} trips @ ${res.walkingSpeedMps.toFixed(2)} m/s)`,
                          })}
                        >
                          + PDCA (−{estWalkSec.toFixed(1)}s)
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Per operator (per piece)" flush>
          <table className="t"><thead><tr><th>Operator</th><th className="num">{unit} / piece</th><th className="num">Est. walk (s/pc)</th></tr></thead><tbody>
            {Object.entries(res.byOperator).map(([k, v]) => (
              <tr key={k}>
                <td><span className="dot" style={{ background: opColor(k) }} /> {project.operators.find(o => o.id === k)?.name ?? k}</td>
                <td className="num">{conv(v).toFixed(2)}</td>
                <td className="num mono">{(v / Math.max(0.3, res.walkingSpeedMps)).toFixed(2)} s</td>
              </tr>
            ))}
          </tbody></table>
        </Card>
      </div>
    </div>
  );
}
