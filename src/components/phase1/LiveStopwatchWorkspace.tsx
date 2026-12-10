import { useEffect, useMemo, useState } from 'react';
import { useMedia, useStudy } from '../../state/StudyContext';
import { captureOps, isSmedOp, type CaptureScope } from '../../state/actions';
import { analyze, getDeclaredMudaPresets, referenceBaseSec } from '../../engine/statistics';
import { computeTakt } from '../../engine/capacity';
import { formatTime, timecode } from '../../engine/timeFormat';
import { CAT_COLOR, Seg } from '../common';
import { Icon } from '../Icons';
import { ContextBar, MultiTrackTimeline } from './MultiTrackTimeline';
import { QuickJumpPalette } from './QuickCaptureBar';
import { LineSetupTab, ObservationInspector, OperationsTab } from './SmartInspectorPanel';
import { handleHotkey } from './Phase1Workspace';

type LiveSideTab = 'laps' | 'inspector' | 'operations' | 'setup';

export function LiveStopwatchWorkspace() {
  const { project, ui, store } = useStudy();
  const m = useMedia();
  const [showAllOps, setShowAllOps] = useState(true);
  const [sideTab, setSideTab] = useState<LiveSideTab>('laps');
  const [newOpName, setNewOpName] = useState('');

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (handleHotkey(store, e)) e.preventDefault(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [store]);

  useEffect(() => {
    if (!project.videos.some(v => v.id === ui.activeVideoId && v.isLiveStopwatch)) {
      store.ensureLiveSession();
    }
  }, [project.videos, ui.activeVideoId, store]);

  const analysis = useMemo(() => analyze(project), [project]);
  const takt = useMemo(() => computeTakt(project.takt), [project.takt]);
  const fmt = (s: number) => formatTime(s, project.timeUnit, 1);

  const liveSessions = project.videos.filter(v => v.isLiveStopwatch);
  const activeSession = liveSessions.find(v => v.id === ui.activeVideoId) ?? liveSessions[0];
  const activeOp = project.operators.find(o => o.id === ui.activeOperatorId);
  const openCap = store.getActiveOperatorCapture();
  const openOp = openCap ? project.operations.find(o => o.id === openCap.operationId) : undefined;
  const nextOp = store.getNextOpForActiveOperator();
  const elapsed = openCap ? Math.max(0, m.time - openCap.startSec) : 0;

  const ops = useMemo(
    () => captureOps(project, ui.captureScope, ui.activeOperatorId, !showAllOps),
    [project, ui.captureScope, showAllOps, ui.activeOperatorId],
  );

  const sessionObs = useMemo(
    () => project.observations.filter(o => activeSession && o.videoId === activeSession.id).slice().reverse(),
    [project.observations, activeSession],
  );
  const completedCycles = useMemo(() => {
    const s = new Set<number>();
    for (const o of sessionObs) if (o.cycleIndex !== undefined) s.add(o.cycleIndex);
    return s.size || (sessionObs.length > 0 ? 1 : 0);
  }, [sessionObs]);

  const resetLiveClock = () => {
    store.cancelCaptures();
    store.media.pause();
    store.media.seek(0);
    store.toast('Stopwatch clock reset to 00:00.0 (recorded laps kept)');
  };

  const addLiveOp = (asSmed = false) => {
    const nm = newOpName.trim();
    if (!nm) return;
    if (asSmed || ui.captureScope === 'smed') store.quickAddSmedOperation(nm, { startNow: false });
    else store.quickAddOperation(nm, { startNow: false });
    setNewOpName('');
  };

  return (
    <div id="view-live" className="col" style={{ gap: 0, flex: 1, minHeight: 0, overflow: 'hidden' }}>
      {/* Top Bar: Video vs Live switcher, Time Study vs SMED focus, Live session selector */}
      <div className="row wrap" style={{ padding: '6px 12px', background: 'var(--panel)', borderBottom: '1px solid var(--border)' }}>
        <div className="seg" role="group" aria-label="Capture mode" id="capture-mode-switch">
          <button type="button" id="btn-switch-video" onClick={() => store.setView('phase1')}><Icon name="video" size={13} /> Video Mode</button>
          <button type="button" id="btn-switch-live-on" className="on"><Icon name="stopwatch" size={13} /> Live Stopwatch Mode</button>
        </div>
        <div id="live-capture-scope" className="row" style={{ gap: 6 }}>
          <span className="small muted">Focus</span>
          <Seg<CaptureScope>
            label="Live capture focus"
            value={ui.captureScope}
            onChange={v => store.setUiFlag({ captureScope: v })}
            options={[
              { v: 'all', l: 'All' },
              { v: 'time_study', l: '⏱ Time Study' },
              { v: 'smed', l: '⚡ SMED' },
            ]}
          />
        </div>
        <label className="row small" style={{ gap: 6 }}>
          <span className="muted">Session</span>
          <select id="sel-live-session" value={activeSession?.id ?? ''} onChange={e => store.setActive({ activeVideoId: e.target.value })}>
            {liveSessions.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
        <button type="button" className="btn sm" id="btn-new-live-session" onClick={() => store.createNewLiveSession()}>＋ New Session</button>
        <button type="button" className="btn sm" id="btn-reset-live-clock" onClick={resetLiveClock}>↺ Reset Clock</button>
        <span className="spacer" />
        <button type="button" className="btn sm" disabled={!ui.canUndo} onClick={() => store.undo()} title="Undo (Ctrl+Z)">↶ Undo</button>
        <button type="button" className="btn sm" disabled={!ui.canRedo} onClick={() => store.redo()} title="Redo (Ctrl+Y)">↷ Redo</button>
      </div>

      <ContextBar />

      {/* Main Vertical Split: Upper Cockpit (Chrono + Pads | Side Feed/Inspector) + Lower Live Multi-Track Gantt */}
      <div className="live-vertical">
        <div className="live-shell">
          <div className="live-main">
            {/* Hero Chronometer Stage */}
            <div className="live-stage" id="live-stopwatch-stage">
              <div className="row wrap" style={{ width: '100%', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <span className="badge" style={{ background: m.playing ? 'rgba(34,181,115,.22)' : 'rgba(194,186,176,.16)', color: m.playing ? '#8ef0bd' : 'var(--transport-text)', borderColor: m.playing ? 'var(--va)' : 'var(--transport-border)' }}>
                    <Icon name="stopwatch" size={12} /> LIVE GEMBA STOPWATCH {ui.captureScope === 'smed' ? '· SMED MODE' : ''} {m.playing ? '· RUNNING' : '· PAUSED'}
                  </span>
                  <div className="mono" id="live-clock-display" style={{ fontSize: 38, fontWeight: 700, letterSpacing: 1, marginTop: 2 }}>{timecode(m.time)}</div>
                </div>
                <div className="col" style={{ alignItems: 'flex-end', gap: 4 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <span className="badge" style={{ background: 'var(--transport-surface)', color: 'var(--transport-text)', borderColor: 'var(--transport-border)' }}>
                      Operator: <b>{activeOp?.name ?? '—'}</b>
                    </span>
                    <span className="badge" style={{ background: 'var(--transport-surface)', color: 'var(--transport-text)', borderColor: 'var(--transport-border)' }}>
                      Laps: <b>{sessionObs.length}</b> · Cycles: <b>{completedCycles}</b>
                    </span>
                    {takt.taktSec > 0 ? (
                      <span className="badge" style={{ background: 'var(--transport-surface)', color: '#ffb4ae', borderColor: 'var(--transport-border)' }}>
                        Takt: <b>{fmt(takt.taktSec)}</b>
                      </span>
                    ) : null}
                  </div>
                  {openOp ? (
                    <div className="row" style={{ marginTop: 4, background: 'rgba(240,68,56,.22)', border: '1px solid rgba(255,115,106,.55)', padding: '4px 10px', borderRadius: 4 }}>
                      <span className="rec-dot" />
                      <span style={{ color: '#ffb4ae' }}>Recording: <b>{openOp.name}</b></span>
                      <span className="mono" style={{ fontSize: 17, fontWeight: 700, color: '#ffffff' }}>{elapsed.toFixed(1)} s</span>
                    </div>
                  ) : (
                    <span className="small" style={{ color: 'var(--transport-muted)', marginTop: 4 }}>Ready — press Enter, click Start, or tap any step card</span>
                  )}
                </div>
              </div>

              <div className="row wrap" style={{ marginTop: 6 }}>
                <button type="button" className="btn primary" id="btn-live-next" onClick={() => store.advanceOperatorStep()}>
                  {openOp ? `→ Next: ${nextOp?.name ?? 'Loop'} (Enter)` : `▶ Start: ${nextOp?.name ?? 'First Step'} (Enter)`}
                </button>
                <button type="button" className="btn" id="btn-live-stop" disabled={!openCap} onClick={() => store.stopActiveOperatorCapture()}>
                  ■ Stop Step (S)
                </button>
                <button type="button" className="btn" id="btn-live-pause" onClick={() => { if (!m.playing) { store.media.setRate(1); store.media.setLive(true); } store.media.toggle(); }}>
                  {m.playing ? '❚❚ Pause Clock (Space)' : '▶ Resume Clock (Space)'}
                </button>
                <button type="button" className="btn" id="btn-live-jump" onClick={() => store.setUiFlag({ jumpOpen: true })}>
                  <Icon name="search" size={13} /> Jump Op (/)
                </button>
              </div>
            </div>

            {/* Tactile Operation Cards */}
            <div className="card" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <header>
                <b>{ui.captureScope === 'smed' ? `SMED Changeover Steps (${ops.length})` : `Operation Pad (${ops.length})`}</b>
                <button type="button" className={`chip ${!showAllOps ? 'on' : ''}`} onClick={() => setShowAllOps(v => !v)}>
                  {showAllOps ? 'All operators' : `Only ${activeOp?.code ?? 'active'}`}
                </button>
                <span className="spacer" />
                <input type="text" id="live-new-op-input" placeholder={ui.captureScope === 'smed' ? '+ Add SMED step…' : '+ Add step…'} style={{ width: 145 }} value={newOpName}
                  onChange={e => setNewOpName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLiveOp(false); } }} />
                <button type="button" className="btn sm" id="btn-live-add-op" onClick={() => addLiveOp(false)}>Add</button>
                {ui.captureScope !== 'smed' ? (
                  <button type="button" className="btn sm" id="btn-live-add-smed" title="Create as SMED changeover step" onClick={() => addLiveOp(true)}>
                    <Icon name="bolt" size={12} /> SMED
                  </button>
                ) : null}
              </header>
              <div className="body" style={{ overflow: 'auto', flex: 1, padding: 10 }}>
                <div className="live-op-grid" id="live-op-grid">
                  {ops.map((op, idx) => {
                    const st = analysis.ops[op.id];
                    const offSt = analysis.offCycle[op.id];
                    const recCap = ui.openCaptures[op.id];
                    const rec = !!recCap;
                    const smed = isSmedOp(op);
                    const stdSec = op.scope === 'off_cycle' ? (offSt?.rawSec ?? 0) : referenceBaseSec(st, op, project.methodology);
                    const catKey = op.scope === 'off_cycle' ? 'OFFCYCLE' : op.category;
                    const station = project.stations.find(s => s.id === op.defaultStationId);
                    return (
                      <button key={op.id} type="button" data-live-op={op.id}
                        className={`live-op-card ${rec ? 'rec' : ''}`}
                        style={{ borderLeft: `4px solid ${CAT_COLOR[catKey] ?? '#57534e'}` }}
                        onClick={() => store.toggleCapture(op.id)}>
                        <div className="row" style={{ width: '100%' }}>
                          {idx < 9 ? <span className="badge mono">{idx + 1}</span> : null}
                          <span className={`badge ${smed ? 'nnva' : op.scope === 'off_cycle' ? '' : op.category.toLowerCase()}`}>
                            {smed ? `SMED ${(op.smedType ?? 'internal').toUpperCase()}` : op.scope === 'off_cycle' ? 'OFF' : op.category}
                          </span>
                          {station ? <span className="small muted">{station.code}</span> : null}
                          <span className="spacer" />
                          {rec ? (
                            <span className="badge bad mono">{Math.max(0, m.time - recCap.startSec).toFixed(1)}s</span>
                          ) : smed && offSt ? (
                            <span className={`badge ${offSt.source === 'video' ? 'good' : ''}`}>
                              {offSt.source === 'video' ? `Measured n=${offSt.n}` : 'Est.'}
                            </span>
                          ) : st ? (
                            <span className={`badge ${st.sampleSufficient ? 'good' : 'warn'}`} title="Observed / Student required sample size">
                              N {st.n}/{st.requiredN}
                            </span>
                          ) : (
                            <span className="badge">N 0</span>
                          )}
                        </div>
                        <div style={{ fontWeight: 600, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%' }}>
                          {op.name}
                        </div>
                        <div className="row small muted" style={{ width: '100%' }}>
                          <span>{op.scope === 'off_cycle' ? 'Raw:' : 'Std:'} <b className="mono">{stdSec > 0 ? fmt(stdSec) : '—'}</b></span>
                          <span className="spacer" />
                          {st && st.n >= 2 ? <span>Mean {fmt(st.mean)}</span> : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {ops.length === 0 ? <p className="empty">No steps in this filter yet — add one above or switch Focus to All.</p> : null}
              </div>
            </div>
          </div>

          {/* Right Panel: Live Lap Feed + Inspector + Operations + Setup */}
          <div className="live-side card">
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={sideTab === 'laps'} type="button" id="tab-live-laps" className={sideTab === 'laps' ? 'on' : ''} onClick={() => setSideTab('laps')}>Lap Feed ({sessionObs.length})</button>
              <button role="tab" aria-selected={sideTab === 'inspector'} type="button" id="tab-live-inspector" className={sideTab === 'inspector' ? 'on' : ''} onClick={() => setSideTab('inspector')}>Inspector</button>
              <button role="tab" aria-selected={sideTab === 'operations'} type="button" id="tab-live-operations" className={sideTab === 'operations' ? 'on' : ''} onClick={() => setSideTab('operations')}>Ops</button>
              <button role="tab" aria-selected={sideTab === 'setup'} type="button" id="tab-live-setup" className={sideTab === 'setup' ? 'on' : ''} onClick={() => setSideTab('setup')}>Setup</button>
            </div>
            {sideTab === 'laps' ? (
              <div className="col" style={{ padding: 10, overflow: 'auto', flex: 1, gap: 8 }} id="live-laps-feed">
                {sessionObs.length === 0 ? (
                  <p className="muted small" style={{ padding: 12 }}>
                    No live laps recorded in <b>{activeSession?.name ?? 'this session'}</b> yet. Press <b>▶ Start</b> or tap any step card on the left.
                  </p>
                ) : sessionObs.map(o => {
                  const op = project.operations.find(x => x.id === o.operationId);
                  const dur = Math.max(0, o.endSec - o.startSec);
                  const opr = project.operators.find(x => x.id === o.operatorId);
                  return (
                    <div key={o.id} data-live-lap={o.id} className="card" style={{ boxShadow: 'none', padding: 8, opacity: o.excluded ? 0.5 : 1 }}>
                      <div className="row wrap">
                        <span className="badge mono">#{o.cycleIndex !== undefined ? o.cycleIndex + 1 : 'SMED'}</span>
                        <b className="grow">{op?.name ?? o.operationId}</b>
                        <span className="mono" style={{ fontWeight: 700 }}>{dur.toFixed(2)} s</span>
                        <button type="button" className="btn sm ghost" title="Inspect & adjust timestamps"
                          onClick={() => { store.setUiFlag({ selectedObsId: o.id }); setSideTab('inspector'); }}>✎</button>
                        <button type="button" className="btn sm ghost" title="Exclude / include in stats" onClick={() => store.editObs(o.id, { excluded: !o.excluded })}>
                          {o.excluded ? '↺ Incl.' : '⊘ Excl.'}
                        </button>
                        <button type="button" className="btn sm ghost danger" aria-label="Delete lap" onClick={() => store.removeObs(o.id)}>✕</button>
                      </div>
                      <div className="row wrap small muted" style={{ marginTop: 4 }}>
                        <span>{opr?.name ?? '—'} · {timecode(o.startSec)} → {timecode(o.endSec)}</span>
                      </div>
                      <div className="row wrap" style={{ gap: 4, marginTop: 6 }}>
                        {project.mudaTags.map(t => (
                          <button key={t.id} type="button" data-live-muda={`${o.id}:${t.id}`} className={`chip ${o.mudaTagIds.includes(t.id) ? 'on' : ''}`}
                            style={{ fontSize: 11, padding: '1px 6px' }} onClick={() => store.toggleMuda(o.id, t.id)}>
                            <span className="dot" style={{ background: t.color }} />{t.name}
                          </button>
                        ))}
                      </div>
                      {(() => {
                        const presets = getDeclaredMudaPresets(project).slice(0, 4);
                        if (!presets.length) return null;
                        return (
                          <div className="row wrap" style={{ gap: 4, marginTop: 4 }}>
                            <span className="small faint">♻</span>
                            {presets.map(pr => (
                              <button key={pr.key} type="button" className="muda-chip" style={{ minHeight: 24 }}
                                data-tip={pr.note ? `${pr.tagName}: ${pr.note}` : pr.tagName}
                                onClick={() => store.applyDeclaredMuda([o.id], pr)}>
                                <span className="dot" style={{ background: pr.color }} />
                                <span>{pr.tagName}{pr.note ? ` · ${pr.note.slice(0, 14)}` : ''}</span>
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                      <input type="text" style={{ marginTop: 6, width: '100%' }} aria-label={`Gemba note for ${op?.name ?? o.operationId}`} placeholder="Gemba note / root cause…" value={o.kaizenNote}
                        onChange={e => store.editObs(o.id, { kaizenNote: e.target.value })} />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: 12, overflow: 'auto', flex: 1 }}>
                {sideTab === 'inspector' ? <ObservationInspector /> : sideTab === 'operations' ? <OperationsTab /> : <LineSetupTab />}
              </div>
            )}
          </div>
        </div>

        {/* Lower Live Multi-Track Gantt Timeline */}
        <div className="live-gantt-wrap" id="live-timeline-wrap">
          <MultiTrackTimeline id="timeline" onSelectObs={() => setSideTab('inspector')} />
        </div>
      </div>

      {ui.jumpOpen ? <QuickJumpPalette /> : null}
    </div>
  );
}
