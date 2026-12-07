import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { useMedia, useStudy } from '../../state/StudyContext';
import { captureOps, isSmedOp } from '../../state/actions';
import { CAT_BAR_FG, CAT_COLOR, Check, Seg } from '../common';
import { Icon } from '../Icons';
import { timecode } from '../../engine/timeFormat';
import type { Observation } from '../../types/domain';

const LABEL_W = 210; const ROW_H = 22; const LANE_PAD = 4;

interface Lane { key: string; label: string; color: string; opId?: string; obs: (Observation & { row: number })[]; rows: number; }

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
  if (!open) return <button type="button" className="chip" id={id} title={title} onClick={() => setOpen(true)}>＋</button>;
  const commit = () => { if (val.trim()) onAdd(val.trim()); setVal(''); setOpen(false); };
  return (
    <input type="text" autoFocus id={`${id}-input`} value={val} placeholder={placeholder} style={{ width: 110, padding: '2px 6px', fontSize: 12 }}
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
          <button key={o.id} className={`chip ${ui.activeOperatorId === o.id ? 'on' : ''}`} id={`chip-operator-${o.id}`} title={`Switch to ${o.name} (Alt+${idx + 1})`} onClick={() => store.setActive({ activeOperatorId: o.id })}>
            <span className="dot" style={{ background: o.color }} />{o.name}
          </button>
        ))}
        <InlineQuickAdd id="btn-quick-add-operator" placeholder="Operator name…" title="Add a new operator" onAdd={n => store.quickAddOperator(n)} />
      </div>
      <div className="row wrap" role="group" aria-label="Active station">
        <span className="small muted">Station</span>
        <button className={`chip ${!ui.activeStationId ? 'on' : ''}`} onClick={() => store.setActive({ activeStationId: undefined })} title="Use the operation's default station">Auto</button>
        {project.stations.map(s => (
          <button key={s.id} className={`chip ${ui.activeStationId === s.id ? 'on' : ''}`} id={`chip-station-${s.id}`} onClick={() => store.setActive({ activeStationId: s.id })}>
            <span className="dot" style={{ background: s.color }} />{s.code}
          </button>
        ))}
        <InlineQuickAdd id="btn-quick-add-station" placeholder="Station name…" title="Add a new station" onAdd={n => store.quickAddStation(n)} />
      </div>
      <div className="row wrap" role="group" aria-label="Active location">
        <span className="small muted">Location</span>
        <button className={`chip ${!ui.activeLocationId ? 'on' : ''}`} onClick={() => store.setActive({ activeLocationId: undefined })}>Auto</button>
        {project.locations.map(s => (
          <button key={s.id} className={`chip ${ui.activeLocationId === s.id ? 'on' : ''}`} id={`chip-location-${s.id}`} onClick={() => store.setActive({ activeLocationId: s.id })}>{s.code}</button>
        ))}
        <InlineQuickAdd id="btn-quick-add-location" placeholder="Location name…" title="Add a new location (rack, tools, QC…)" onAdd={n => store.quickAddLocation(n)} />
      </div>
      <span className="spacer" />
      <Check id="chk-autochain" checked={ui.autoChain} onChange={b => store.setUiFlag({ autoChain: b })} label="Auto-Chain" />
      {!isLive ? <Check id="chk-autopause" checked={ui.autoPause} onChange={b => store.setUiFlag({ autoPause: b })} label="Auto-Pause on Stop" /> : null}
      {open ? <span className="row small" id="rec-indicator"><span className="rec-dot" />{open} recording <button className="btn sm" onClick={() => store.cancelCaptures()} title="Cancel open captures (Esc)">Cancel</button></span> : null}
    </div>
  );
}

export function MultiTrackTimeline({ onSelectObs, id = 'timeline' }: { onSelectObs?: (obsId: string) => void; id?: string } = {}) {
  const { project, ui, store } = useStudy();
  const m = useMedia();
  const [zoom, setZoom] = useState(8); // px per second
  const [addingOp, setAddingOp] = useState(false);
  const [newOpName, setNewOpName] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; edge: 'start' | 'end' | 'move'; x0: number; s0: number; e0: number } | null>(null);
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
    const px = m.time * zoom + LABEL_W;
    const viewW = el.clientWidth;
    if (viewW <= 0) return;
    if (px > el.scrollLeft + viewW * 0.8 || px < el.scrollLeft + LABEL_W) {
      el.scrollLeft = Math.max(0, px - viewW * 0.55);
    }
  }, [m.time, m.playing, ui.followPlayhead, video?.isLiveStopwatch, zoom]);

  const lanes: Lane[] = useMemo(() => {
    const vObs = project.observations.filter(o => o.videoId === ui.activeVideoId);
    const mk = (key: string, label: string, color: string, obs: Observation[], opId?: string): Lane => { const p = packLane(obs); return { key, label, color, opId, obs: p.items, rows: p.rows }; };
    if (ui.groupBy === 'operator') return project.operators.map(o => mk(o.id, o.name, o.color, vObs.filter(x => x.operatorId === o.id)));
    if (ui.groupBy === 'station') {
      const l = project.stations.map(s => mk(s.id, s.name, s.color, vObs.filter(x => x.stationId === s.id)));
      const none = vObs.filter(x => !x.stationId || !project.stations.some(s => s.id === x.stationId));
      if (none.length) l.push(mk('__none', 'Off-station / none', 'var(--offcycle)', none));
      return l;
    }
    return visibleOps.map(op => mk(op.id, op.name, CAT_COLOR[op.scope === 'off_cycle' ? 'OFFCYCLE' : op.category] ?? '#888', vObs.filter(x => x.operationId === op.id), op.id));
  }, [project, ui.activeVideoId, ui.groupBy, visibleOps]);

  const opById = useMemo(() => new Map(project.operations.map(o => [o.id, o])), [project.operations]);
  const operatorColor = (id: string) => project.operators.find(o => o.id === id)?.color ?? '#64748b';
  const sortedIndex = useMemo(() => new Map(visibleOps.map((o, i) => [o.id, i + 1])), [visibleOps]);

  const onPointerMove = (e: RPE) => {
    const d = drag.current; if (!d) return;
    const dt = (e.clientX - d.x0) / zoom;
    if (d.edge === 'start') store.editObs(d.id, { startSec: Math.min(d.e0 - 0.05, Math.max(0, d.s0 + dt)) });
    else if (d.edge === 'end') store.editObs(d.id, { endSec: Math.max(d.s0 + 0.05, d.e0 + dt) });
    else { const nd = Math.max(-d.s0, dt); store.editObs(d.id, { startSec: d.s0 + nd, endSec: d.e0 + nd }); }
  };
  const startDrag = (e: RPE, o: Observation, edge: 'start' | 'end' | 'move') => {
    e.stopPropagation();
    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
    drag.current = { id: o.id, edge, x0: e.clientX, s0: o.startSec, e0: o.endSec };
    store.setUiFlag({ selectedObsId: o.id });
    onSelectObs?.(o.id);
  };
  const seekAt = (clientX: number, el: HTMLElement) => { const r = el.getBoundingClientRect(); store.media.seek((clientX - r.left) / zoom); };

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
            <button type="button" className="btn sm primary" id="btn-quick-op-start" title="Add and immediately start timing at playhead (Shift+Enter)" onClick={() => submitQuickOp(true)}>▶ Add &amp; Start</button>
            <button type="button" className="btn sm ghost" aria-label="Cancel adding operation" onClick={() => { setNewOpName(''); setAddingOp(false); }}>✕</button>
          </div>
        ) : (
          <button type="button" className="btn sm" id="btn-quick-add-op" title="Add an operation on-the-fly for the active operator/station" onClick={() => setAddingOp(true)}>
            {ui.captureScope === 'smed' ? '＋ SMED Step' : '＋ Op'}
          </button>
        )}
        <span className="small muted">Zoom</span>
        <input type="range" min={2} max={60} value={zoom} aria-label="Timeline zoom" onChange={e => setZoom(Number(e.target.value))} />
        <Check id="chk-follow-playhead" checked={ui.followPlayhead} onChange={b => store.setUiFlag({ followPlayhead: b })} label="Follow Playhead" />
        <span className="spacer" />
        <span className="small faint">Click lane (or Enter / 1–9) · drag bars to adjust</span>
      </div>
      <div className="p1-tl" ref={scrollRef} id={id} onPointerMove={onPointerMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div style={{ width: width + LABEL_W, position: 'relative' }}>
          <div style={{ display: 'flex', height: 22, position: 'sticky', top: 0, zIndex: 4, background: 'var(--panel-2)', borderBottom: '1px solid var(--border)' }}>
            <div className="tl-label" style={{ width: LABEL_W, flex: 'none', background: 'var(--panel-2)' }}><b className="small">{ui.groupBy === 'operation' ? 'Operation' : ui.groupBy === 'operator' ? 'Operator' : 'Station'}</b></div>
            <div style={{ position: 'relative', width, cursor: 'pointer' }} onClick={e => seekAt(e.clientX, e.currentTarget)} id="tl-ruler">
              {Array.from({ length: Math.ceil(duration / tickStep(zoom)) + 1 }, (_, i) => i * tickStep(zoom)).map(t => (
                <span key={t} className="small faint mono" style={{ position: 'absolute', left: t * zoom + 2, top: 3, fontSize: 10 }}>{timecode(t).replace(/\.\d$/, '')}</span>
              ))}
              <div className="playhead" style={{ left: m.time * zoom }} />
            </div>
          </div>
          {lanes.map(l => {
            const h = l.rows * ROW_H + LANE_PAD * 2;
            const recording = l.opId ? !!ui.openCaptures[l.opId] : false;
            const op = l.opId ? opById.get(l.opId) : undefined;
            const isSmed = op ? isSmedOp(op) : false;
            return (
              <div key={l.key} style={{ display: 'flex', height: h, borderBottom: '1px solid var(--border)' }}>
                <div className={`tl-label ${recording ? 'rec' : ''}`} style={{ width: LABEL_W, flex: 'none' }} id={`lane-${l.key}`} role={l.opId ? 'button' : undefined}
                  title={l.opId ? 'Start / stop this operation at the playhead' : undefined}
                  onClick={() => { if (l.opId) store.toggleCapture(l.opId); }}>
                  {recording ? <span className="rec-dot" /> : <span className="dot" style={{ background: l.color }} />}
                  {l.opId && (sortedIndex.get(l.opId) ?? 99) <= 9 ? <span className="badge mono">{sortedIndex.get(l.opId)}</span> : null}
                  <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.label}</span>
                  {isSmed ? <span className="badge nnva" title="SMED changeover step">SMED</span> : op?.scope === 'off_cycle' ? <span className="badge" title="Off-cycle operation">OFF</span> : null}
                  <span className="faint small">{l.obs.length}</span>
                </div>
                <div style={{ position: 'relative', width }} onClick={e => { if (e.target === e.currentTarget) seekAt(e.clientX, e.currentTarget); }}>
                  {l.obs.map(o => {
                    const opx = opById.get(o.operationId);
                    const catKey = opx?.scope === 'off_cycle' ? 'OFFCYCLE' : opx?.category ?? 'VA';
                    const bg = ui.groupBy === 'operation' ? operatorColor(o.operatorId) : CAT_COLOR[catKey];
                    const fg = ui.groupBy === 'operation' ? '#ffffff' : (CAT_BAR_FG[catKey] ?? '#ffffff');
                    const sel = ui.selectedObsId === o.id;
                    return (
                      <div key={o.id} className={`tl-bar ${sel ? 'sel' : ''} ${o.excluded ? 'excl' : ''}`} data-obs={o.id}
                        style={{ left: o.startSec * zoom, width: Math.max(3, (o.endSec - o.startSec) * zoom), top: LANE_PAD + o.row * ROW_H, height: ROW_H - 4, background: bg, color: fg, lineHeight: `${ROW_H - 6}px` }}
                        title={`${opx?.name ?? ''} · ${timecode(o.startSec)} → ${timecode(o.endSec)} (${(o.endSec - o.startSec).toFixed(1)} s)${o.mudaTagIds.length ? ' · Muda' : ''}`}
                        onPointerDown={e => startDrag(e, o, 'move')} onDoubleClick={() => store.media.seek(o.startSec)}>
                        {o.segmentGroupId ? <><Icon name="link" size={9} />{' '}</> : null}{o.mudaTagIds.length ? <><Icon name="alert" size={9} />{' '}</> : null}{(o.endSec - o.startSec).toFixed(1)}
                        {sel ? <><span className="handle" style={{ left: 0 }} onPointerDown={e => startDrag(e, o, 'start')} /><span className="handle" style={{ right: 0 }} onPointerDown={e => startDrag(e, o, 'end')} /></> : null}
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
          {lanes.length === 0 ? <div className="empty">No lanes yet — add operations, operators or stations in the right panel (Line Setup).</div> : null}
        </div>
      </div>
    </div>
  );
}

function tickStep(zoom: number) { return zoom >= 30 ? 2 : zoom >= 12 ? 5 : zoom >= 5 ? 10 : 30; }
