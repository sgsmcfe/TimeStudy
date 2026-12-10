import { useEffect, useRef, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import type { StudyStore } from '../../state/StudyStore';
import { VideoPlayerPanel } from './VideoPlayerPanel';
import { ContextBar, MultiTrackTimeline } from './MultiTrackTimeline';
import { QuickCaptureBar } from './QuickCaptureBar';
import { BatchObservationInspector, ObservationInspector, OperationEditor, SmartInspectorPanel } from './SmartInspectorPanel';
import { FloatingPopup } from '../FloatingPopup';
import { Seg } from '../common';
import { Icon } from '../Icons';
import type { Prefs } from '../../storage/persistence';
import type { CaptureScope } from '../../state/actions';

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'textarea' || tag === 'select' || (tag === 'input' && !['checkbox', 'radio', 'range', 'button'].includes((el as HTMLInputElement).type)) || el.isContentEditable;
};

/** Global Phase 1 hotkeys. Exported for tests. */
export function handleHotkey(store: StudyStore, e: KeyboardEvent): boolean {
  if (isTyping(e.target)) return false;
  if (store.state.ui.jumpOpen) return false;
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'Z')) { if (e.shiftKey) store.redo(); else store.undo(); return true; }
  if ((e.ctrlKey || e.metaKey) && (k === 'y' || k === 'Y')) { store.redo(); return true; }
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(k)) { store.selectOperatorByIndex(Number(k) - 1); return true; }
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (k === ' ') { store.media.toggle(); return true; }
  if (k === 'Enter') { store.advanceOperatorStep(); return true; }
  if (k === 's' || k === 'S') { store.stopActiveOperatorCapture(); return true; }
  if (k === '/') { store.setUiFlag({ jumpOpen: true }); return true; }
  if (k === 'o' || k === 'O') { store.cycleOperator(); return true; }
  if (k === 'ArrowLeft') { if (e.shiftKey) store.media.skip(-5); else store.media.step(-1); return true; }
  if (k === 'ArrowRight') { if (e.shiftKey) store.media.skip(5); else store.media.step(1); return true; }
  if (/^[1-9]$/.test(k)) { store.toggleNth(Number(k)); return true; }
  if (k === 'Escape') {
    if (store.state.ui.editingOpId) { store.setUiFlag({ editingOpId: undefined }); return true; }
    if (store.state.ui.obsPopupOpen) { store.setUiFlag({ obsPopupOpen: false }); return true; }
    store.cancelCaptures();
    return true;
  }
  const selIds = store.state.ui.selectedObsIds;
  const sel = store.state.ui.selectedObsId;
  if (k === 'm' || k === 'M') {
    if (selIds.length > 1) { store.applyDeclaredMuda(selIds, { mudaTagId: 'muda-motion' }); return true; }
    if (sel) { store.toggleMuda(sel, 'muda-motion'); return true; }
  }
  if (k === 'Delete' || k === 'Backspace') {
    if (selIds.length > 1) { store.batchDeleteObs(selIds); return true; }
    if (sel) { store.removeObs(sel); return true; }
  }
  return false;
}

export function Phase1Workspace() {
  const { project, ui, store } = useStudy();
  const layout = ui.prefs.layout;
  const [ratio, setRatio] = useState(0.5);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (handleHotkey(store, e)) e.preventDefault(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [store]);

  const onMove = (e: React.PointerEvent) => {
    if (!dragging.current || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const v = layout === 'split_h' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
    setRatio(Math.min(0.85, Math.max(0.15, v)));
  };

  const detached = ui.videoPopout !== 'docked';
  const videoStyle = detached
    ? { flex: '0 0 auto' }
    : layout === 'cinema'
      ? { flex: 1 }
      : { flex: `0 0 ${ratio * 100}%` };
  const editingOp = ui.editingOpId ? project.operations.find(o => o.id === ui.editingOpId) : undefined;
  const obsCount = ui.selectedObsIds.length || (ui.selectedObsId ? 1 : 0);

  return (
    <div className="col" style={{ gap: 0, flex: 1, minHeight: 0 }}>
      <div className="row wrap" style={{ padding: '6px 10px', background: 'var(--panel)', borderBottom: '1px solid var(--border)' }}>
        <div className="seg" role="group" aria-label="Capture mode">
          <button type="button" id="btn-mode-video" className="on"><Icon name="video" size={13} /> Video Mode</button>
          <button type="button" id="btn-switch-live" onClick={() => store.setView('live')}><Icon name="stopwatch" size={13} /> Live Mode</button>
        </div>
        <div id="capture-scope-switch" className="row" style={{ gap: 6 }}>
          <span className="small muted">Focus</span>
          <Seg<CaptureScope>
            label="Capture focus"
            value={ui.captureScope}
            onChange={v => store.setUiFlag({ captureScope: v })}
            options={[
              { v: 'all', l: 'All' },
              { v: 'time_study', l: '⏱ Time Study' },
              { v: 'smed', l: '⚡ SMED' },
            ]}
          />
        </div>
        <span className="small muted">Layout</span>
        <Seg<Prefs['layout']> label="Workspace layout" value={layout} onChange={v => store.setPrefs({ layout: v })}
          options={[{ v: 'split_v', l: '⬒ Top / Bottom' }, { v: 'split_h', l: '◧ Left / Right' }, { v: 'cinema', l: '▣ Cinema' }]} />
        <button type="button" className={`btn sm ${ui.sidePanelHidden ? 'primary' : ''}`} id="btn-toggle-side"
          data-tip="Show / hide the right Operations & Inspector panel to widen the Timeline"
          onClick={() => store.setUiFlag({ sidePanelHidden: !ui.sidePanelHidden })}>
          {ui.sidePanelHidden ? '◨ Show panel' : '◨ Hide panel'}
        </button>
        <span className="spacer" />
        {layout === 'cinema' ? <button className="btn sm" id="btn-drawer" onClick={() => store.setUiFlag({ drawerOpen: !ui.drawerOpen })}>{ui.drawerOpen ? 'Close panel' : 'Open inspector'}</button> : null}
        <button className="btn sm" disabled={!ui.canUndo} onClick={() => store.undo()} data-tip="Undo (Ctrl+Z)">↶ Undo</button>
        <button className="btn sm" disabled={!ui.canRedo} onClick={() => store.redo()} data-tip="Redo (Ctrl+Y)">↷ Redo</button>
      </div>
      <ContextBar />
      <QuickCaptureBar />
      <div className={`p1 ${layout}`} id="phase1" data-layout={layout} ref={box} onPointerMove={onMove} onPointerUp={() => { dragging.current = false; }}>
        <div style={{ ...videoStyle, display: 'flex', minHeight: 0, minWidth: 0 }}><div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}><VideoPlayerPanel /></div></div>
        {layout !== 'cinema' && !detached ? <div className={`splitter ${layout === 'split_h' ? 'v' : 'h'}`} role="separator" aria-label="Resize panels" onPointerDown={e => { dragging.current = true; try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ } }} /> : null}
        <div className="p1-bottom" style={layout === 'cinema' && !detached ? { flex: '0 0 34%' } : { flex: 1, minHeight: 0 }}>
          <div className="p1-tl" style={{ overflow: 'hidden' }}><MultiTrackTimeline /></div>
          {layout !== 'cinema' && !ui.sidePanelHidden ? <div className="p1-side"><SmartInspectorPanel /></div> : null}
        </div>
        {layout === 'cinema' && ui.drawerOpen ? <div className="drawer" id="cinema-drawer"><SmartInspectorPanel /></div> : null}
      </div>

      {ui.obsPopupOpen && obsCount > 0 ? (
        <FloatingPopup
          id="obs-popup"
          title={obsCount > 1 ? `⏱ Batch Edit (${obsCount} observations)` : '⏱ Observation Inspector'}
          onClose={() => store.setUiFlag({ obsPopupOpen: false })}
          defaultPos={{ x: 520, y: 120 }}
          defaultSize={{ w: 460, h: 520 }}
        >
          {ui.selectedObsIds.length > 1 ? <BatchObservationInspector /> : <ObservationInspector />}
        </FloatingPopup>
      ) : null}

      {editingOp ? (
        <FloatingPopup
          id="op-editor-popup"
          title={`⚙ Operation · ${editingOp.name}`}
          onClose={() => store.setUiFlag({ editingOpId: undefined })}
          defaultPos={{ x: 460, y: 100 }}
          defaultSize={{ w: 480, h: 520 }}
        >
          <OperationEditor op={editingOp} />
        </FloatingPopup>
      ) : null}
    </div>
  );
}
