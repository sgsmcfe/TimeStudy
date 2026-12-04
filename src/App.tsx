import { Component, useEffect, type ReactNode } from 'react';
import { useStudy } from './state/StudyContext';
import { VIEW_LABELS } from './state/StudyStore';
import { Sidebar } from './components/Sidebar';
import { Phase1Workspace } from './components/phase1/Phase1Workspace';
import { ExecutiveOverview } from './components/phase2/ExecutiveOverview';
import { VariationsMudasView } from './components/phase2/VariationsMudasView';
import { GanttView } from './components/phase2/GanttView';
import { PertView } from './components/phase2/PertView';
import { YamazumiView } from './components/phase2/YamazumiView';
import { StandardWorkSopView } from './components/phase2/StandardWorkSopView';
import { SmedView } from './components/phase2/SmedView';
import { SpaghettiView } from './components/phase2/SpaghettiView';
import { MiniVsmView } from './components/phase2/MiniVsmView';
import { CapacityTaktView } from './components/phase2/CapacityTaktView';
import { PdcaView } from './components/phase2/PdcaView';
import { MethodologySettingsView } from './components/phase2/MethodologySettingsView';
import { ExportsReportView } from './components/phase2/ExportsReportView';
import { PipVideoModal } from './components/phase2/shared';

class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(prev: { resetKey: string }) { if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
  render() {
    if (this.state.error) return (
      <div className="empty" role="alert" id="error-boundary">
        <h3>Something went wrong in this view.</h3>
        <p className="small mono">{this.state.error.message}</p>
        <p className="small">Your data is safe. Try another view, Undo (Ctrl+Z), or export the project as .json.</p>
        <button className="btn" onClick={() => this.setState({ error: null })}>Retry</button>
      </div>
    );
    return this.props.children;
  }
}

export function App() {
  const { project, ui, store } = useStudy();
  useEffect(() => { document.documentElement.dataset.theme = ui.prefs.theme; }, [ui.prefs.theme]);
  useEffect(() => {
    const h = () => { void store.flushSave(); void store.autosaver.flush(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [store]);
  const view = ui.view;
  const sim = project.kaizen.active;
  const pdcaCount = (project.kaizen.pdca ?? []).length;
  const content = (() => {
    switch (view) {
      case 'phase1': return <Phase1Workspace />;
      case 'overview': return <ExecutiveOverview />;
      case 'variations': return <VariationsMudasView />;
      case 'gantt': return <GanttView />;
      case 'pert': return <PertView />;
      case 'yamazumi': return <YamazumiView />;
      case 'sop': return <StandardWorkSopView />;
      case 'smed': return <SmedView />;
      case 'spaghetti': return <SpaghettiView />;
      case 'vsm': return <MiniVsmView />;
      case 'capacity': return <CapacityTaktView />;
      case 'pdca': return <PdcaView />;
      case 'settings': return <MethodologySettingsView />;
      case 'exports': return <ExportsReportView />;
    }
  })();
  return (
    <div className={`app ${ui.prefs.sidebarCollapsed ? 'collapsed' : ''} ${ui.a3 ? 'a3' : ''} ${sim && view !== 'phase1' ? 'sim-active' : ''}`} data-view={view} data-mode={sim ? 'simulation' : 'measured'}>
      <Sidebar />
      <main className="main">
        <div className="topbar">
          <b id="view-title">{VIEW_LABELS[view]}</b>
          <span className="muted small">· {project.name}</span>
          <span className="spacer" />
          {view !== 'phase1' ? (
            <div className="seg" role="group" aria-label="Editing mode" id="mode-switch">
              <button type="button" id="btn-mode-measured" className={!sim ? 'on' : ''} onClick={() => store.setSimulationMode(false)} title="View & edit base measured data">📏 Measured</button>
              <button type="button" id="btn-mode-simulation" className={sim ? 'on' : ''} onClick={() => store.setSimulationMode(true)} title="Simulate Kaizen improvements without altering measured data">🧪 Simulation</button>
            </div>
          ) : (
            <span className="badge" id="mode-badge-measured" title="Phase 1 edits raw measured observations">📏 Measured data</span>
          )}
          <button className="btn sm" id="btn-quick-pdca" onClick={() => store.setView('pdca')} title="Open PDCA & Action Plan">✅ PDCA ({pdcaCount})</button>
          {view !== 'phase1' ? <button className={`btn sm ${ui.a3 ? 'on' : ''}`} id="btn-a3" onClick={() => store.setUiFlag({ a3: !ui.a3 })} title="Presentation mode (A3)">{ui.a3 ? 'Exit presentation' : '🖥 Presentation (A3)'}</button> : null}
          <button className="btn sm" disabled={!ui.canUndo} onClick={() => store.undo()} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
          <button className="btn sm" disabled={!ui.canRedo} onClick={() => store.redo()} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
        </div>
        {sim && view !== 'phase1' ? (
          <div className="sim-banner no-print" id="sim-banner">
            <span>🧪 <b>KAIZEN SIMULATION MODE</b> — changes to Muda reductions, splits, parallel stations, scenarios &amp; PDCA do <b>not</b> alter your measured baseline.</span>
            <span className="spacer" />
            <button className="btn sm" onClick={() => store.setSimulationMode(false)}>Return to Measured</button>
          </div>
        ) : null}
        <div className={`content ${view === 'phase1' ? 'flush' : ''}`}>
          <ErrorBoundary resetKey={view}>{content}</ErrorBoundary>
        </div>
      </main>
      <PipVideoModal />
      {ui.toast ? <div className="toast" role="status" id="toast">{ui.toast}</div> : null}
    </div>
  );
}
