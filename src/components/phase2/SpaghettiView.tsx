import { useMemo, useRef, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis } from './shared';
import { Card, ChartFrame, Check, Kpi, Legend, Seg, pageTitle, NumField } from '../common';
import { Icon } from '../Icons';
import { computeSpaghetti, cellMeters, type RouteMode } from '../../engine/spaghetti';
import { upsertBlock, deleteBlock, touch } from '../../state/actions';
import { uid } from '../../data/defaults';
import type { AccessSide, LayoutBlock } from '../../types/domain';

const CELL_PX = 14;

export function SpaghettiView() {
  const { project, store } = useStudy();
  const a = useAnalysis();
  const L = project.layout;
  const [route, setRoute] = useState<RouteMode>('astar');
  const [flowMode, setFlowMode] = useState<'classic' | 'aggregated'>('aggregated');
  const [off, setOff] = useState(true);
  const [edit, setEdit] = useState(false);
  const [ops, setOps] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; x0: number; y0: number; b: LayoutBlock } | null>(null);
  const activeOps = useMemo(() => ops.filter(id => project.operators.some(o => o.id === id)), [ops, project.operators]);
  const res = useMemo(() => computeSpaghetti(project, { route, includeOffCycle: off, operatorIds: activeOps.length ? activeOps : undefined }, a), [project, route, off, activeOps, a]);
  const W = L.gridCols * CELL_PX; const H = L.gridRows * CELL_PX;
  const cm = cellMeters(L); const unit = L.unitSystem === 'metric_25cm' ? 'm' : 'ft';
  const conv = (m: number) => (L.unitSystem === 'metric_25cm' ? m : m / 0.3048);
  const opColor = (id: string) => project.operators.find(o => o.id === id)?.color ?? '#64748b';
  const toCell = (cx: number, cy: number) => {
    const svg = svgRef.current; if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect(); return { x: ((cx - r.left) / r.width) * L.gridCols, y: ((cy - r.top) / r.height) * L.gridRows };
  };
  const placed = new Set(L.blocks.map(b => `${b.type}:${b.refId}`));
  const addBlock = (type: LayoutBlock['type'], refId?: string, label = 'Obstacle', color = '#64748b') => {
    const b: LayoutBlock = { id: uid('blk'), type, refId, label, x: 2 + (L.blocks.length * 3) % Math.max(1, L.gridCols - 8), y: 2, width: type === 'obstacle' ? 8 : 6, height: type === 'obstacle' ? 2 : 4, accessSide: 'bottom', color };
    store.commit(p => upsertBlock(p, b)); setSel(b.id); setEdit(true);
  };
  const selected = L.blocks.find(b => b.id === sel);
  const pts = (p: { x: number; y: number }[], j = 0) => p.map(q => `${(q.x + 0.5) * CELL_PX + j},${(q.y + 0.5) * CELL_PX + j}`).join(' ');
  const maxCount = Math.max(1, ...res.flows.map(f => f.count));

  return (
    <div id="view-spaghetti">
      {pageTitle('Spaghetti Diagram', 'Operator walking paths generated automatically from station / location tags of each observation')}
      <div className="kpis">
        <Kpi id="kpi-walk-piece" label={`Walking per piece`} value={`${conv(res.totalPerPiece).toFixed(1)} ${unit}`} sub={`≈ ${res.walkSecPerPiece.toFixed(1)} s @ ${res.walkingSpeedMps.toFixed(2)} m/s · cyclic ${conv(res.cyclicPerPiece).toFixed(1)}`} />
        <Kpi label="Walking per shift" value={`${(conv(res.perShift) / 1000).toFixed(2)} k${unit}`} sub={`≈ ${(res.walkSecPerShift / 60).toFixed(1)} min / shift`} />
        <Kpi label="Trips analysed" value={res.tripCount} sub={`${res.cycleCount} cycle(s)`} />
        <Kpi label="Unmapped / blocked" value={`${res.unmappedTrips} / ${res.blockedPaths}`} tone={res.unmappedTrips || res.blockedPaths ? 'warn' : 'good'} sub="place missing blocks / free paths" />
      </div>
      <Card title="Layout" actions={<div className="row wrap">
        <Seg label="Routing" value={route} onChange={setRoute} options={[{ v: 'astar', l: 'Aisle routing (A*)' }, { v: 'direct', l: 'Straight line' }]} />
        <Seg label="Flow display" value={flowMode} onChange={setFlowMode} options={[{ v: 'aggregated', l: 'Aggregated' }, { v: 'classic', l: 'Classic spaghetti' }]} />
        <Check checked={off} onChange={setOff} label="Off-cycle trips" />
        <button className={`btn sm ${edit ? 'on' : ''}`} id="btn-edit-layout" onClick={() => setEdit(!edit)}>{edit ? <><Icon name="check" size={13} /> Done editing</> : <><Icon name="edit" size={13} /> Edit layout</>}</button>
      </div>}>
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <span className="small muted">Operators</span>
          {project.operators.map(o => <button key={o.id} className={`chip ${ops.includes(o.id) ? 'on' : ''}`} onClick={() => setOps(ops.includes(o.id) ? ops.filter(x => x !== o.id) : [...ops, o.id])}><span className="dot" style={{ background: o.color }} />{o.name}</button>)}
          {ops.length ? <button className="btn sm ghost" onClick={() => setOps([])}>All</button> : null}
        </div>
        {edit ? (
          <div className="col" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6, marginBottom: 8 }} id="layout-editor">
            <div className="row wrap">
              <span className="small muted">Place:</span>
              {project.stations.filter(s => !placed.has(`station:${s.id}`)).map(s => <button key={s.id} className="btn sm" onClick={() => addBlock('station', s.id, s.name, s.color)}>＋ {s.code}</button>)}
              {project.locations.filter(s => !placed.has(`location:${s.id}`)).map(s => <button key={s.id} className="btn sm" onClick={() => addBlock('location', s.id, s.name, s.color)}>＋ {s.code}</button>)}
              <button className="btn sm" id="btn-add-obstacle" onClick={() => addBlock('obstacle')}>＋ Obstacle / wall</button>
            </div>
            <div className="row wrap">
              <Seg label="Grid unit" value={L.unitSystem} onChange={v => store.commit(p => touch({ ...p, layout: { ...p.layout, unitSystem: v } }))} options={[{ v: 'metric_25cm', l: '25 cm cells' }, { v: 'imperial_1ft', l: '1 ft cells' }]} />
              <NumField label="Columns" int min={10} max={300} value={L.gridCols} onChange={v => store.commit(p => touch({ ...p, layout: { ...p.layout, gridCols: v } }), 'cols')} width={70} />
              <NumField label="Rows" int min={10} max={300} value={L.gridRows} onChange={v => store.commit(p => touch({ ...p, layout: { ...p.layout, gridRows: v } }), 'rows')} width={70} />
              <label className="btn sm"><Icon name="image" size={13} /> Floor plan image<input type="file" accept="image/*" hidden onChange={e => {
                const f = e.target.files?.[0]; if (!f) return;
                const r = new FileReader(); r.onload = () => store.commit(p => touch({ ...p, layout: { ...p.layout, backgroundImage: { dataUrl: String(r.result), opacity: 0.4, scale: 1, offsetX: 0, offsetY: 0 } } })); r.readAsDataURL(f);
              }} /></label>
              {L.backgroundImage ? <><label className="field">Opacity<input type="range" min={0.05} max={1} step={0.05} value={L.backgroundImage.opacity} onChange={e => store.commit(p => touch({ ...p, layout: { ...p.layout, backgroundImage: { ...p.layout.backgroundImage!, opacity: Number(e.target.value) } } }), 'bgop')} /></label>
                <button className="btn sm ghost" onClick={() => store.commit(p => touch({ ...p, layout: { ...p.layout, backgroundImage: undefined } }))}>Remove image</button></> : null}
              <span className="small faint">1 cell = {cm} m · drag blocks to move, corner to resize</span>
            </div>
            {selected ? (
              <div className="row wrap" id="block-props">
                <b className="small">Selected:</b>
                <input type="text" value={selected.label} aria-label="Block label" onChange={e => store.commit(p => upsertBlock(p, { ...selected, label: e.target.value }), `bl:${selected.id}`)} />
                <label className="field">Access side<select value={selected.accessSide} onChange={e => store.commit(p => upsertBlock(p, { ...selected, accessSide: e.target.value as AccessSide }))}>{['top', 'bottom', 'left', 'right', 'center'].map(s => <option key={s}>{s}</option>)}</select></label>
                <button className="btn sm danger" onClick={() => { store.commit(p => deleteBlock(p, selected.id)); setSel(null); }}>Delete block</button>
              </div>
            ) : null}
          </div>
        ) : null}
        <ChartFrame name="spaghetti-diagram">
          <svg ref={svgRef} className="chart layout-grid" id="chart-spaghetti" viewBox={`0 0 ${W} ${H}`} style={{ maxHeight: '70vh' }}
            onPointerMove={e => {
              const d = drag.current; if (!d) return;
              const c = toCell(e.clientX, e.clientY); const dx = Math.round(c.x - d.x0); const dy = Math.round(c.y - d.y0);
              const nb = d.mode === 'move' ? { ...d.b, x: d.b.x + dx, y: d.b.y + dy } : { ...d.b, width: Math.max(1, d.b.width + dx), height: Math.max(1, d.b.height + dy) };
              store.commit(p => upsertBlock(p, nb), `drag:${d.id}`);
            }}
            onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}>
            <defs>
              <pattern id="cellgrid" width={CELL_PX} height={CELL_PX} patternUnits="userSpaceOnUse"><path d={`M ${CELL_PX} 0 L 0 0 0 ${CELL_PX}`} fill="none" stroke="var(--border)" strokeWidth={0.5} /></pattern>
              <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" /></marker>
            </defs>
            {L.backgroundImage ? <image href={L.backgroundImage.dataUrl} x={L.backgroundImage.offsetX} y={L.backgroundImage.offsetY} width={W * L.backgroundImage.scale} height={H * L.backgroundImage.scale} opacity={L.backgroundImage.opacity} preserveAspectRatio="xMidYMid meet" /> : null}
            <rect width={W} height={H} fill="url(#cellgrid)" />
            {L.blocks.map(b => (
              <g key={b.id} onPointerDown={e => { if (!edit) return; e.stopPropagation(); (e.currentTarget as Element).setPointerCapture?.(e.pointerId); const c = toCell(e.clientX, e.clientY); drag.current = { id: b.id, mode: 'move', x0: c.x, y0: c.y, b }; setSel(b.id); }}
                style={{ cursor: edit ? 'move' : 'default' }} data-block={b.id}>
                <rect x={b.x * CELL_PX} y={b.y * CELL_PX} width={b.width * CELL_PX} height={b.height * CELL_PX} rx={b.type === 'obstacle' ? 0 : 4}
                  fill={b.type === 'obstacle' ? 'var(--text-3)' : b.color} fillOpacity={b.type === 'obstacle' ? 0.55 : 0.28} stroke={sel === b.id && edit ? 'var(--accent)' : b.type === 'obstacle' ? 'var(--text-2)' : b.color} strokeWidth={sel === b.id && edit ? 3 : 1.5} />
                <text x={b.x * CELL_PX + 4} y={b.y * CELL_PX + 13} style={{ fontSize: 11, fontWeight: 600, fill: 'var(--text)' }}>{b.label.slice(0, Math.max(4, b.width * 2))}</text>
                {edit ? <rect x={(b.x + b.width) * CELL_PX - 8} y={(b.y + b.height) * CELL_PX - 8} width={8} height={8} fill="var(--accent)" style={{ cursor: 'nwse-resize' }}
                  onPointerDown={e => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture?.(e.pointerId); const c = toCell(e.clientX, e.clientY); drag.current = { id: b.id, mode: 'resize', x0: c.x, y0: c.y, b }; setSel(b.id); }} /> : null}
              </g>
            ))}
            {flowMode === 'aggregated'
              ? res.flows.map((f, i) => <polyline key={i} points={pts(f.points)} fill="none" stroke={f.kind === 'offcycle' ? 'var(--offcycle)' : f.blocked ? 'var(--bad)' : 'var(--accent)'} strokeOpacity={0.75}
                strokeWidth={1.5 + (f.count / maxCount) * 7} strokeDasharray={f.kind === 'offcycle' ? '6 4' : undefined} markerEnd="url(#arrow)" strokeLinejoin="round"><title>{`${res.nodeLabels[f.from] ?? f.from} → ${res.nodeLabels[f.to] ?? f.to}: ${f.count} trip(s), ${conv(f.meters / Math.max(1, f.count)).toFixed(1)} ${unit} each`}</title></polyline>)
              : res.trips.map((t, i) => <polyline key={i} points={pts(t.points, ((i % 7) - 3) * 0.8)} fill="none" stroke={t.kind === 'offcycle' ? 'var(--offcycle)' : opColor(t.operatorId)} strokeOpacity={0.45} strokeWidth={1.3} strokeDasharray={t.kind === 'offcycle' ? '5 4' : undefined} />)}
          </svg>
        </ChartFrame>
        <Legend items={[{ label: 'Cyclic flow (width = frequency)', color: 'var(--accent)' }, { label: 'Off-cycle round trip (dashed)', color: 'var(--offcycle)' }, { label: 'Blocked path (fallback)', color: 'var(--bad)' }]} />
      </Card>
      <div style={{ height: 14 }} />
      <div className="grid2">
        <Card title="Top corridors" flush>
          <div className="tablewrap" style={{ border: 0 }}><table className="t"><thead><tr><th>Between</th><th className="num">Trips</th><th className="num">Distance ({unit})</th><th /></tr></thead><tbody>
            {res.corridors.slice(0, 12).map(c => <tr key={`${c.a}|${c.b}`}><td>{res.nodeLabels[c.a] ?? c.a} ↔ {res.nodeLabels[c.b] ?? c.b}</td><td className="num">{c.trips}</td><td className="num">{conv(c.meters).toFixed(1)}</td>
              <td><button type="button" className="btn sm ghost" onClick={() => store.addPdcaAction({ title: `Reduce walking ${res.nodeLabels[c.a] ?? c.a} ↔ ${res.nodeLabels[c.b] ?? c.b} (${conv(c.meters).toFixed(1)} ${unit})`, source: 'spaghetti', mudaTagId: 'muda-motion', reductionMode: 'sec', reductionValue: 1 })}>+ PDCA</button></td></tr>)}
          </tbody></table></div>
        </Card>
        <Card title="Per operator (per piece)" flush>
          <table className="t"><thead><tr><th>Operator</th><th className="num">{unit} / piece</th></tr></thead><tbody>
            {Object.entries(res.byOperator).map(([k, v]) => <tr key={k}><td><span className="dot" style={{ background: opColor(k) }} /> {project.operators.find(o => o.id === k)?.name ?? k}</td><td className="num">{conv(v).toFixed(2)}</td></tr>)}
          </tbody></table>
        </Card>
      </div>
    </div>
  );
}
