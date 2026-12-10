import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { useMedia, useStudy } from '../../state/StudyContext';
import { captureOps, isSmedOp, touch } from '../../state/actions';
import { CAT_BAR_FG, CAT_COLOR, Check, Seg } from '../common';
import { Icon } from '../Icons';
import { timecode } from '../../engine/timeFormat';
import type { Observation } from '../../types/domain';

function readableFg(color: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  let r = 0, g = 0, b = 0;
  if (m) { const n = parseInt(m[1]!, 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
  else { const p = color.match(/\d+/g); if (!p || p.length < 3) return '#ffffff'; [r, g, b] = p.slice(0, 3).map(Number) as [number, number, number]; }
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? '#ffffff' : '#0b0b0b';
}
const DEFAULT_LABEL_W = 500; const ROW_H = 40; const LANE_PAD = 4;

interface Lane {
  key: string;
  label: string;
  color: string;
  opId?: string;
  obs: (Observation & { row: number })[];
  totalStudyObs: number;
  rows: number;
}

function packLane(obs: Observation[]): { items: (Observation & { row: number })[]; rows: number } {
  const ends: number[] = []; const items: (Observation & { row: number })[] = [];
  for (const o of [...obs].sort((a, b) => a.startSec - b.startSec)) {
    let r = ends.findIndex(e => e <= o.startSec + 1e-9);
    if (r < 0) { r = ends.length; ends.push(o.endSec); } else ends[r] = o.endSec;
    items.push({ ...o, row: r });
  }
  return { items, rows: Math.max(1, ends.length) };
}

function InlineQuickAdd({ id, placeholder, title, onAdd }: { id: string; placeholder: string; title: string; onAdd: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState('');
  if (!open) return <button type="button" className="chip" id={id} title={title} data-tip={title} onClick={() => setOpen(true)}>＋</button>;
  const commit = () => { if (val.trim()) onAdd(val.trim()); setVal(''); setOpen(false); };
  return (
    <input type="text" autoFocus id={`${id}-input`} value={val} placeholder={placeholder} style={{ width: 110, padding: '2px 6px', fontSize: 10 }}
      onChange={e => setVal(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } else if (e.key === 'Escape') { setVal(''); setOpen(false); } }}
      onBlur={() => { if (val.trim()) commit(); else setOpen(false); }} />
  );
}

export function ContextBar() {
  const { project, ui, store } = useStudy();
  const open = Object.keys(ui.openCaptures).length;
  const isLive = ui.view === 'live';
  return (
    <div className="ctx-bar" id="context-bar">
      <div className="row wrap" role="group" aria-label="Active operator">
        <span className="small muted">Operator</span>
        {project.operators.map((o, idx) => (
          <button key={o.id} className={`chip ${ui.activeOperatorId === o.id ? 'on' : ''}`} id={`chip-operator-${o.id}`}
            data-tip={`Switch active operator to ${o.name} (Alt+${idx + 1})`} onClick={() => store.setActive({ activeOperatorId: o.id })}>
            <span className="dot" style={{ background: o.color }} />{o.name}
          </button>
        ))}
        <InlineQuickAdd id="btn-quick-add-operator" placeholder="Operator name…" title="Add a new operator" onAdd={n => store.quickAddOperator(n)} />
      </div>
      <div className="row wrap" role="group" aria-label="Active station">
        <span className="small muted">Station</span>
        <button className={`chip ${!ui.activeStationId ? 'on' : ''}`} onClick={() => store.setActive({ activeStationId: undefined })} data-tip="Use the operation's default station">Auto</button>
        {project.stations.map(s => (
          <button key={s.id} className={`chip ${ui.activeStationId === s.id ? 'on' : ''}`} id={`chip-station-${s.id}`}
            data-tip={`Assign captures to station ${s.name}`} onClick={() => store.setActive({ activeStationId: s.id })}>
            <span className="dot" style={{ background: s.color }} />{s.code}
          </button>
        ))}
        <InlineQuickAdd id="btn-quick-add-station" placeholder="Station name…" title="Add a new station" onAdd={n => store.quickAddStation(n)} />
      </div>
      <div className="row wrap" role="group" aria-label="Active location">
        <span className="small muted">Location</span>
        <button className={`chip ${!ui.activeLocationId ? 'on' : ''}`} onClick={() => store.setActive({ activeLocationId: undefined })} data-tip="Use the operation's default location">Auto</button>
        {project.locations.map(s => (
          <button key={s.id} className={`chip ${ui.activeLocationId === s.id ? 'on' : ''}`} id={`chip-location-${s.id}`}
            data-tip={`Assign captures to location ${s.name}`} onClick={() => store.setActive({ activeLocationId: s.id })}>{s.code}</button>
        ))}
        <InlineQuickAdd id="btn-quick-add-location" placeholder="Location name…" title="Add a new location (rack, tools, QC…)" onAdd={n => store.quickAddLocation(n)} />
      </div>
      <span className="spacer" />
      <Check id="chk-autochain" checked={ui.autoChain} onChange={b => store.setUiFlag({ autoChain: b })} label="Auto-Chain" />
      {!isLive ? <Check id="chk-autopause" checked={ui.autoPause} onChange={b => store.setUiFlag({ autoPause: b })} label="Auto-Pause on Stop" /> : null}
      {open ? <span className="row small" id="rec-indicator"><span className="rec-dot" />{open} recording <button className="btn sm" onClick={() => store.cancelCaptures()} data-tip="Cancel open captures (Esc)">Cancel</button></span> : null}
    </div>
  );
}

interface DragState {
  id: string;
  edge: 'start' | 'end' | 'move';
  x0: number;
  y0: number;
  s0: number;
  e0: number;
  moved: boolean;
  targetIds: string[];
  initialMap: Map<string, { s: number; e: number }>;
  sourceLaneKey: string;
}

interface LassoState {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  moved: boolean;
}

export function MultiTrackTimeline({ onSelectObs, id = 'timeline' }: { onSelectObs?: (obsId: string) => void; id?: string } = {}) {
  const { project, ui, store } = useStudy();
  const m = useMedia();
  const [zoom, setZoom] = useState(8); // px per second
  const [addingOp, setAddingOp] = useState(false);
  const [newOpName, setNewOpName] = useState('');
  const [hoverLaneKey, setHoverLaneKey] = useState<string | null>(null);
  const [lassoBox, setLassoBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const labelW = ui.tlLabelWidth || DEFAULT_LABEL_W;
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  const lasso = useRef<LassoState | null>(null);
  const hoverLaneRef = useRef<string | null>(null);
  const suppressClick = useRef(false);
  const laneRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const video = project.videos.find(v => v.id === ui.activeVideoId);
  const duration = Math.max(m.duration, video?.durationSec ?? 0, video?.isLiveStopwatch ? m.time + 20 : 0, ...project.observations.filter(o => o.videoId === ui.activeVideoId).map(o => o.endSec), 10);
  const width = Math.ceil(duration * zoom) + 40;

  const visibleOps = useMemo(
    () => captureOps(project, ui.captureScope, ui.activeOperatorId, ui.filterByOperator),
    [project, ui.captureScope, ui.activeOperatorId, ui.filterByOperator],
  );

  useEffect(() => {
    if (!ui.followPlayhead || (!m.playing && !video?.isLiveStopwatch)) return;
    const el = scrollRef.current;
    if (!el) return;
    const px = m.time * zoom + labelW;
    const viewW = el.clientWidth;
    if (viewW <= 0) return;
    if (px > el.scrollLeft + viewW * 0.8 || px < el.scrollLeft + labelW) {
      el.scrollLeft = Math.max(0, px - viewW * 0.55);
    }
  }, [m.time, m.playing, ui.followPlayhead, video?.isLiveStopwatch, zoom, labelW]);

  const lanes: Lane[] = useMemo(() => {
    const vObs = project.observations.filter(o => o.videoId === ui.activeVideoId);
    const mk = (key: string, label: string, color: string, obs: Observation[], totalStudyObs: number, opId?: string): Lane => {
      const p = packLane(obs);
      return { key, label, color, opId, obs: p.items, totalStudyObs, rows: p.rows };
    };
    if (ui.groupBy === 'operator') {
      return project.operators.map(o => mk(o.id, o.name, o.color, vObs.filter(x => x.operatorId === o.id), project.observations.filter(x => x.operatorId === o.id).length));
    }
    if (ui.groupBy === 'station') {
      const l = project.stations.map(s => mk(s.id, s.name, s.color, vObs.filter(x => x.stationId === s.id), project.observations.filter(x => x.stationId === s.id).length));
      const noneV = vObs.filter(x => !x.stationId || !project.stations.some(s => s.id === x.stationId));
      const noneAll = project.observations.filter(x => !x.stationId || !project.stations.some(s => s.id === x.stationId));
      if (noneV.length || noneAll.length) l.push(mk('__none', 'Off-station / none', 'var(--offcycle)', noneV, noneAll.length));
      return l;
    }
    return visibleOps.map(op =>
      mk(
        op.id,
        op.name,
        CAT_COLOR[op.scope === 'off_cycle' ? 'OFFCYCLE' : op.category] ?? '#888',
        vObs.filter(x => x.operationId === op.id),
        project.observations.filter(x => x.operationId === op.id).length,
        op.id,
      ),
    );
  }, [project, ui.activeVideoId, ui.groupBy, visibleOps]);

  const orderedObsIds = useMemo(() => lanes.flatMap(l => l.obs.map(o => o.id)), [lanes]);
  const selectedSet = useMemo(() => new Set(ui.selectedObsIds), [ui.selectedObsIds]);
  const opById = useMemo(() => new Map(project.operations.map(o => [o.id, o])), [project.operations]);
  const oprById = useMemo(() => new Map(project.operators.map(o => [o.id, o])), [project.operators]);
  const stById = useMemo(() => new Map(project.stations.map(s => [s.id, s])), [project.stations]);
  const operatorColor = (id: string) => oprById.get(id)?.color ?? '#64748b';
  const sortedIndex = useMemo(() => new Map(visibleOps.map((o, i) => [o.id, i + 1])), [visibleOps]);

  const detectLaneAtY = (clientY: number): string | null => {
    for (const [k, el] of laneRefs.current) {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && clientY >= r.top && clientY <= r.bottom) return k;
    }
    return null;
  };

  const onPointerMove = (e: RPE) => {
    const d = drag.current;
    if (d) {
      const dx = e.clientX - d.x0;
      const dy = e.clientY - d.y0;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      const dt = dx / zoom;

      if (d.edge === 'start') {
        store.editObs(d.id, { startSec: Math.min(d.e0 - 0.05, Math.max(0, d.s0 + dt)) });
      } else if (d.edge === 'end') {
        store.editObs(d.id, { endSec: Math.max(d.s0 + 0.05, d.e0 + dt) });
      } else {
        if (d.targetIds.length <= 1) {
          const nd = Math.max(-d.s0, dt);
          store.editObs(d.id, { startSec: +(d.s0 + nd).toFixed(3), endSec: +(d.e0 + nd).toFixed(3) });
        } else {
          let minS = Infinity;
          d.initialMap.forEach(v => { if (v.s < minS) minS = v.s; });
          const clampedDt = Math.max(-minS, dt);
          store.commit(
            p => touch({
              ...p,
              observations: p.observations.map(obs => {
                const init = d.initialMap.get(obs.id);
                if (!init) return obs;
                const ns = Math.max(0, +(init.s + clampedDt).toFixed(3));
                const ne = +(ns + Math.max(0.05, init.e - init.s)).toFixed(3);
                return { ...obs, startSec: ns, endSec: ne };
              }),
            }),
            'tl:batch-drag',
          );
        }
        const hitLane = detectLaneAtY(e.clientY);
        const nextHover = hitLane && hitLane !== d.sourceLaneKey ? hitLane : null;
        if (nextHover !== hoverLaneRef.current) {
          hoverLaneRef.current = nextHover;
          setHoverLaneKey(nextHover);
        }
      }
      return;
    }

    const ls = lasso.current;
    if (ls) {
      ls.x1 = e.clientX;
      ls.y1 = e.clientY;
      if (!ls.moved && Math.hypot(ls.x1 - ls.x0, ls.y1 - ls.y0) >= 6) ls.moved = true;
      if (ls.moved && gridRef.current) {
        const gr = gridRef.current.getBoundingClientRect();
        setLassoBox({
          left: Math.min(ls.x0, ls.x1) - gr.left,
          top: Math.min(ls.y0, ls.y1) - gr.top,
          width: Math.abs(ls.x1 - ls.x0),
          height: Math.abs(ls.y1 - ls.y0),
        });
      }
    }
  };

  const onPointerUp = (e: RPE) => {
    const d = drag.current;
    if (d) {
      drag.current = null;
      const dropLaneKey = hoverLaneRef.current;
      hoverLaneRef.current = null;
      setHoverLaneKey(null);

      if (!d.moved) {
        suppressClick.current = true;
        setTimeout(() => { suppressClick.current = false; }, 0);
        const mode = e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'replace';
        const openPopup = onSelectObs ? mode !== 'replace' : true;
        store.selectObservation(d.id, mode, orderedObsIds, openPopup);
        onSelectObs?.(d.id);
      } else {
        suppressClick.current = true;
        setTimeout(() => { suppressClick.current = false; }, 0);
        if (d.edge === 'move' && dropLaneKey && dropLaneKey !== d.sourceLaneKey) {
          const tl = lanes.find(x => x.key === dropLaneKey);
          if (tl) {
            if (ui.groupBy === 'operation') {
              store.batchEditObs(d.targetIds, { operationId: tl.key });
              store.toast(`Moved ${d.targetIds.length} obs to "${tl.label}"`);
            } else if (ui.groupBy === 'operator') {
              store.batchEditObs(d.targetIds, { operatorId: tl.key });
              store.toast(`Moved ${d.targetIds.length} obs to operator "${tl.label}"`);
            } else if (ui.groupBy === 'station') {
              store.batchEditObs(d.targetIds, { stationId: tl.key === '__none' ? undefined : tl.key });
              store.toast(`Moved ${d.targetIds.length} obs to "${tl.label}"`);
            }
          }
        }
      }
      return;
    }

    const ls = lasso.current;
    if (ls) {
      lasso.current = null;
      setLassoBox(null);
      if (ls.moved && gridRef.current) {
        const vxMin = Math.min(ls.x0, ls.x1);
        const vxMax = Math.max(ls.x0, ls.x1);
        const vyMin = Math.min(ls.y0, ls.y1);
        const vyMax = Math.max(ls.y0, ls.y1);
        const hits: string[] = [];
        gridRef.current.querySelectorAll<HTMLElement>('.tl-bar[data-obs]').forEach(el => {
          const r = el.getBoundingClientRect();
          if (r.right >= vxMin && r.left <= vxMax && r.bottom >= vyMin && r.top <= vyMax) {
            const oid = el.dataset.obs;
            if (oid) hits.push(oid);
          }
        });
        store.selectObservations(hits, !onSelectObs && hits.length > 0);
        if (hits[0]) onSelectObs?.(hits[0]);
        suppressClick.current = true;
        setTimeout(() => { suppressClick.current = false; }, 0);
      }
    }
  };

  const startDrag = (e: RPE, o: Observation, edge: 'start' | 'end' | 'move', sourceLaneKey: string) => {
    e.stopPropagation();
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
    const targetIds = edge === 'move' && selectedSet.has(o.id) && ui.selectedObsIds.length > 1
      ? ui.selectedObsIds
      : [o.id];
    const initialMap = new Map<string, { s: number; e: number }>();
    for (const oid of targetIds) {
      const obs = project.observations.find(x => x.id === oid);
      if (obs) initialMap.set(oid, { s: obs.startSec, e: obs.endSec });
    }
    drag.current = {
      id: o.id, edge, x0: e.clientX, y0: e.clientY, s0: o.startSec, e0: o.endSec,
      moved: false, targetIds, initialMap, sourceLaneKey,
    };
  };

  const startColumnResize = (e: RPE) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = labelW;
    const onMove = (mEv: MouseEvent) => store.setUiFlag({ tlLabelWidth: w0 + (mEv.clientX - x0) });
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const seekAt = (clientX: number, el: HTMLElement) => {
    if (suppressClick.current) return;
    const r = el.getBoundingClientRect();
    store.media.seek((clientX - r.left) / zoom);
  };

  const submitQuickOp = (startNow: boolean) => {
    if (!newOpName.trim()) return;
    store.quickAddOperation(newOpName.trim(), { startNow });
    setNewOpName('');
    setAddingOp(false);
  };

  return (
    <div className="col" style={{ gap: 0, height: '100%' }}>
      <div className="row wrap" style={{ padding: '6px 10px', borderBottom: '1px solid var(--border)' }}>
        <Seg label="Group timeline by" value={ui.groupBy} onChange={v => store.setUiFlag({ groupBy: v })} options={[{ v: 'operation', l: 'By Operation' }, { v: 'operator', l: 'By Operator' }, { v: 'station', l: 'By Station' }]} />
        {addingOp ? (
          <div className="row" style={{ gap: 4 }}>
            <input type="text" autoFocus id="quick-op-input" placeholder={ui.captureScope === 'smed' ? 'New SMED step…' : 'New operation name…'} value={newOpName} style={{ width: 160, padding: '3px 7px' }}
              onChange={e => setNewOpName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') { e.preventDefault(); submitQuickOp(e.shiftKey); }
                else if (e.key === 'Escape') { setNewOpName(''); setAddingOp(false); }
              }} />
            <button type="button" className="btn sm" id="btn-quick-op-add" onClick={() => submitQuickOp(false)}>Add</button>
            <button type="button" className="btn sm primary" id="btn-quick-op-start" data-tip="Add and immediately start timing at playhead (Shift+Enter)" onClick={() => submitQuickOp(true)}>▶ Add &amp; Start</button>
            <button type="button" className="btn sm ghost" aria-label="Cancel adding operation" onClick={() => { setNewOpName(''); setAddingOp(false); }}>✕</button>
          </div>
        ) : (
          <button type="button" className="btn sm" id="btn-quick-add-op" data-tip="Add an operation on-the-fly for the active operator/station" onClick={() => setAddingOp(true)}>
            {ui.captureScope === 'smed' ? '＋ SMED Step' : '＋ Op'}
          </button>
        )}
        <span className="small muted">Zoom</span>
        <input type="range" min={2} max={60} value={zoom} aria-label="Timeline zoom" onChange={e => setZoom(Number(e.target.value))} />
        <Check id="chk-follow-playhead" checked={ui.followPlayhead} onChange={b => store.setUiFlag({ followPlayhead: b })} label="Follow Playhead" />
        {ui.selectedObsIds.length > 1 ? (
          <button type="button" className="btn sm primary" id="btn-open-batch-popup" onClick={() => store.setUiFlag({ obsPopupOpen: true })}>
            ✎ {ui.selectedObsIds.length} selected
          </button>
        ) : null}
        <span className="spacer" />
        <span className="small faint">Click bar for popup · Drag across lanes to reassign · Ctrl/Shift or drag empty to multi-select</span>
      </div>
      <div className="p1-tl" ref={scrollRef} id={id} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div ref={gridRef} style={{ width: width + labelW, position: 'relative' }}>
          <div style={{ display: 'flex', height: 24, position: 'sticky', top: 0, zIndex: 4, background: 'var(--panel-2)', borderBottom: '1px solid var(--border)' }}>
            <div className="tl-label" style={{ width: labelW, flex: 'none', background: 'var(--panel-2)', position: 'sticky', left: 0, zIndex: 5 }}>
              <b className="small">{ui.groupBy === 'operation' ? 'Operation' : ui.groupBy === 'operator' ? 'Operator' : 'Station'}</b>
              <div className="tl-col-resizer" role="separator" aria-label="Resize operation column" data-tip="Drag to widen or narrow lane names" onPointerDown={startColumnResize} />
            </div>
            <div style={{ position: 'relative', width, cursor: 'pointer' }} onClick={e => seekAt(e.clientX, e.currentTarget)} id="tl-ruler">
              {Array.from({ length: Math.ceil(duration / tickStep(zoom)) + 1 }, (_, i) => i * tickStep(zoom)).map(t => (
                <span key={t} className="small faint mono" style={{ position: 'absolute', left: t * zoom + 2, top: 3, fontSize: 8 }}>{timecode(t).replace(/\.\d$/, '')}</span>
              ))}
              <div className="playhead" style={{ left: m.time * zoom }} />
            </div>
          </div>
          {lanes.map(l => {
            const h = l.rows * ROW_H + LANE_PAD * 2;
            const recording = l.opId ? !!ui.openCaptures[l.opId] : false;
            const op = l.opId ? opById.get(l.opId) : undefined;
            const isSmed = op ? isSmedOp(op) : false;
            const dropTarget = hoverLaneKey === l.key;
            const hasMultiVidDiff = l.totalStudyObs > l.obs.length;
            return (
              <div
                key={l.key}
                ref={el => { if (el) laneRefs.current.set(l.key, el); else laneRefs.current.delete(l.key); }}
                style={{ display: 'flex', height: h, borderBottom: '1px solid var(--border)', background: dropTarget ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : undefined }}
              >
                <div className={`tl-label ${recording ? 'rec' : ''}`} style={{ width: labelW, flex: 'none' }} id={`lane-${l.key}`} role={l.opId ? 'button' : undefined}
                  data-tip={l.opId ? `${l.label} — click to start/stop timing at playhead (${l.obs.length} on this video, ${l.totalStudyObs} total)` : l.label}
                  onClick={() => { if (l.opId) store.toggleCapture(l.opId); }}>
                  {recording ? <span className="rec-dot" /> : <span className="dot" style={{ background: l.color }} />}
                  {l.opId && (sortedIndex.get(l.opId) ?? 99) <= 9 ? <span className="badge mono">{sortedIndex.get(l.opId)}</span> : null}
                  <span className="tl-label-text">{l.label}</span>
                  {isSmed ? <span className="badge nnva" data-tip="SMED changeover step">SMED</span> : op?.scope === 'off_cycle' ? <span className="badge" data-tip="Off-cycle operation">OFF</span> : null}
                  <span className="faint small mono" style={{ flexShrink: 0 }} data-tip={`${l.obs.length} obs in active video · ${l.totalStudyObs} total in study`}>
                    {hasMultiVidDiff ? `${l.obs.length}/${l.totalStudyObs}` : l.obs.length}
                  </span>
                </div>
                <div
                  style={{ position: 'relative', width }}
                  onPointerDown={e => {
                    if (e.target !== e.currentTarget || e.button !== 0) return;
                    lasso.current = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, moved: false };
                  }}
                  onClick={e => { if (e.target === e.currentTarget) seekAt(e.clientX, e.currentTarget); }}
                >
                  {l.obs.map(o => {
                    const opx = opById.get(o.operationId);
                    const opr = oprById.get(o.operatorId);
                    const st = o.stationId ? stById.get(o.stationId) : undefined;
                    const catKey = opx?.scope === 'off_cycle' ? 'OFFCYCLE' : opx?.category ?? 'VA';
                    const bg = ui.groupBy === 'operation' ? operatorColor(o.operatorId) : CAT_COLOR[catKey];
                    const fg = ui.groupBy === 'operation' ? readableFg(bg ?? '#64748b') : (CAT_BAR_FG[catKey] ?? '#ffffff');
                    const sel = ui.selectedObsId === o.id || selectedSet.has(o.id);
                    const isMasked = !!(o.maskedOnce || o.maskedByMachineOpId || opx?.maskedByMachineOpId);
                    const tip = `${opx?.name ?? ''} · ${opr?.name ?? ''}${st ? ` @ ${st.name}` : ''} · ${timecode(o.startSec)} → ${timecode(o.endSec)} (${(o.endSec - o.startSec).toFixed(1)}s)${isMasked ? ' · ⚙ Masked' : ''}${o.mudaTagIds.length ? ` · Muda (${o.mudaTagIds.length})` : ''}${o.kaizenNote ? ` · "${o.kaizenNote}"` : ''}`;
                    return (
                      <div key={o.id} className={`tl-bar ${sel ? 'sel' : ''} ${o.excluded ? 'excl' : ''} ${isMasked ? 'masked-bar' : ''}`} data-obs={o.id}
                        style={{ left: o.startSec * zoom, width: Math.max(3, (o.endSec - o.startSec) * zoom), top: LANE_PAD + o.row * ROW_H, height: ROW_H - 4, background: bg, color: fg, lineHeight: `${ROW_H - 6}px` }}
                        data-tip={tip}
                        onPointerDown={e => startDrag(e, o, 'move', l.key)}
                        onDoubleClick={() => {
                          const mode = 'replace';
                          store.selectObservation(o.id, mode, orderedObsIds, !onSelectObs);
                          onSelectObs?.(o.id);
                          store.media.seek(o.startSec);
                        }}>
                        {isMasked ? '⚙ ' : null}{o.segmentGroupId ? <><Icon name="link" size={9} />{' '}</> : null}{o.mudaTagIds.length ? <><Icon name="alert" size={9} />{' '}</> : null}{(o.endSec - o.startSec).toFixed(1)}
                        {sel ? <><span className="handle" style={{ left: 0 }} onPointerDown={e => startDrag(e, o, 'start', l.key)} /><span className="handle" style={{ right: 0 }} onPointerDown={e => startDrag(e, o, 'end', l.key)} /></> : null}
                      </div>
                    );
                  })}
                  {l.opId && ui.openCaptures[l.opId] ? (
                    <div className="tl-open" style={{ left: ui.openCaptures[l.opId]!.startSec * zoom, width: Math.max(2, (m.time - ui.openCaptures[l.opId]!.startSec) * zoom), top: LANE_PAD, height: ROW_H - 4 }} />
                  ) : null}
                  <div className="playhead" style={{ left: m.time * zoom }} />
                </div>
              </div>
            );
          })}
          {lassoBox ? <div className="tl-lasso" id="tl-lasso" style={lassoBox} /> : null}
          {lanes.length === 0 ? <div className="empty">No lanes yet — add operations, operators or stations in the right panel (Line Setup).</div> : null}
        </div>
      </div>
    </div>
  );
}

function tickStep(zoom: number) { return zoom >= 30 ? 2 : zoom >= 12 ? 5 : zoom >= 5 ? 10 : 30; }
