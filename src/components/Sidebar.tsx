import { useStudy } from '../state/StudyContext';
import { VIEW_LABELS, type ViewId } from '../state/StudyStore';
import { supportsFolderAutosave } from '../storage/persistence';

const ICONS: Record<ViewId, string> = {
  phase1: '🎬', live: '⏱', layout: '🗺', settings: '⚙️',
  overview: '📊', variations: '📉', gantt: '📅', pert: '🕸', yamazumi: '🧱', smed: '⚡', spaghetti: '🍝', vsm: '🔁', capacity: '⏳',
  pdca: '✅', sop: '📋', exports: '📤',
};
const MESURE: ViewId[] = ['phase1', 'live', 'layout', 'settings'];
const ANALYSE: ViewId[] = ['overview', 'variations', 'gantt', 'pert', 'yamazumi', 'smed', 'spaghetti', 'vsm', 'capacity'];
const PDCA: ViewId[] = ['pdca', 'sop', 'exports'];

export function Sidebar() {
  const { project, ui, store } = useStudy();
  const collapsed = ui.prefs.sidebarCollapsed;
  const item = (v: ViewId) => (
    <button key={v} className="nav-item" id={`nav-${v}`} aria-current={ui.view === v ? 'page' : undefined} title={VIEW_LABELS[v]} onClick={() => store.setView(v)}>
      <span className="nav-ico" aria-hidden>{ICONS[v]}</span><span className="nav-label">{VIEW_LABELS[v]}</span>
    </button>
  );
  const as = ui.autosave;
  const asLabel = !supportsFolderAutosave() ? 'Browser storage only' : as.status === 'saved' ? `Autosaved · ${as.folder}` : as.status === 'saving' ? 'Saving…' : as.status === 'needs_permission' ? 'Reconnect autosave folder' : as.status === 'error' ? 'Autosave error' : 'Choose autosave folder';
  const asTone = as.status === 'saved' ? 'var(--ok)' : as.status === 'needs_permission' || as.status === 'error' ? 'var(--bad)' : 'var(--text-3)';
  return (
    <aside className="sidebar" aria-label="Main navigation">
      <div className="brand">
        <span className="logo">TS</span><span className="nav-label">TimeStudy</span>
        <span className="spacer" />
        <button className="btn sm ghost" id="btn-collapse" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => store.setPrefs({ sidebarCollapsed: !collapsed })}>{collapsed ? '»' : '«'}</button>
      </div>
      <nav className="nav">
        <h4><span>1. Mesure · Gemba</span></h4>
        {MESURE.map(item)}
        <h4><span>2. Analyse · Diagnostic</span></h4>
        {ANALYSE.map(item)}
        <h4><span>3. PDCA · Standard &amp; ROI</span></h4>
        {PDCA.map(item)}
      </nav>
      <div className="side-foot">
        <div className="row">
          <span className="nav-ico">📁</span>
          <select className="grow label" id="sel-project" aria-label="Project" value={project.id} onChange={e => void store.openProject(e.target.value)}>
            {ui.projects.some(p => p.id === project.id) ? null : <option value={project.id}>{project.name}</option>}
            {ui.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="row label wrap">
          <button className="btn sm" id="btn-new-project" onClick={() => { const n = prompt('Name of the new study', 'New Study'); if (n !== null) void store.newProject(n); }}>＋ New</button>
          <button className="btn sm" id="btn-load-demo" onClick={() => void store.loadDemo()}>Demo</button>
          <button className="btn sm danger" title="Delete this study from the browser" onClick={() => { if (confirm(`Delete study "${project.name}" from this browser? (files in the autosave folder are kept)`)) void store.deleteProject(project.id); }}>🗑</button>
        </div>
        <button className="nav-item" id="btn-autosave" title={asLabel} onClick={() => {
          if (!supportsFolderAutosave()) { store.toast('Folder autosave requires Chrome or Edge — data is kept in browser storage'); return; }
          if (as.status === 'needs_permission') void store.autosaver.reconnect(); else void store.autosaver.chooseFolder().then(ok => { if (ok) void store.flushSave(); });
        }}>
          <span className="nav-ico"><span className="dot" style={{ background: asTone }} /></span><span className="nav-label small" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{asLabel}</span>
        </button>
        <div className="row label">
          <div className="seg" role="group" aria-label="Time unit">
            {(['sec', 'cmin', 'tmu', 'mmss'] as const).map(u => <button key={u} id={`unit-${u}`} className={project.timeUnit === u ? 'on' : ''} onClick={() => store.setUnit(u)}>{u === 'sec' ? 's' : u === 'cmin' ? 'cmin' : u === 'tmu' ? 'TMU' : 'mm:ss'}</button>)}
          </div>
          <span className="spacer" />
          <button className="btn sm" id="btn-theme" aria-label="Toggle dark mode" onClick={() => store.setPrefs({ theme: ui.prefs.theme === 'dark' ? 'light' : 'dark' })}>{ui.prefs.theme === 'dark' ? '☀' : '🌙'}</button>
        </div>
        <div className="side-legal label">
          <span>© 2026 Simon Guimas</span>
          <span aria-hidden>·</span>
          <a href="https://github.com/sgsmcfe/TimeStudy/blob/main/LICENSE" target="_blank" rel="noopener noreferrer" title="PolyForm Shield License 1.0.0 — Source-Available (non-competing use)">License</a>
          <span aria-hidden>·</span>
          <a href="https://github.com/sgsmcfe/TimeStudy" target="_blank" rel="noopener noreferrer" title="TimeStudy source code on GitHub">Source</a>
        </div>
      </div>
    </aside>
  );
}
