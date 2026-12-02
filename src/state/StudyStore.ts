import { useSyncExternalStore } from 'react';
import type { Observation, Project, Operation } from '../types/domain';
import { emptyProject, uid } from '../data/defaults';
import { buildDemoProject, DEMO_VIDEO_ID } from '../data/demoProject';
import { sanitizeProject } from '../engine/sanitizer';
import { MediaController } from '../utils/mediaController';
import { FolderAutosaver, ProjectStore, defaultPrefs, makeDefaultKV, type Prefs, importProjectText } from '../storage/persistence';
import {
  type OpenCapture, addObservation, finishCapture, nextCyclicOp, cyclicOps, sortedOps, updateObservation, deleteObservation, touch, splitObservation,
} from './actions';

export type ViewId = 'phase1' | 'overview' | 'variations' | 'gantt' | 'yamazumi' | 'spaghetti' | 'vsm' | 'capacity' | 'exports';
export const VIEW_LABELS: Record<ViewId, string> = {
  phase1: 'Video Timing', overview: 'Executive Overview', variations: 'Variations & Mudas', gantt: 'Gantt & SWCT', yamazumi: 'Yamazumi & Balance',
  spaghetti: 'Spaghetti Layout', vsm: 'Mini-VSM & WIP', capacity: 'Takt & Capacity', exports: 'Exports & Report',
};

export interface PipClip { videoId: string; startSec: number; endSec: number; obsId?: string; }
export interface UiState {
  view: ViewId; prefs: Prefs; a3: boolean; drawerOpen: boolean;
  activeVideoId: string; activeOperatorId: string; activeStationId?: string; activeLocationId?: string;
  openCaptures: Record<string, OpenCapture>; autoChain: boolean; autoPause: boolean; selectedObsId?: string; pip: PipClip | null;
  videoUrls: Record<string, string>; projects: { id: string; name: string; updatedAt: number }[];
  toast?: string; canUndo: boolean; canRedo: boolean; loaded: boolean; groupBy: 'operation' | 'operator' | 'station';
  autosave: { status: string; folder: string; lastSavedAt: number };
}
export interface Snapshot { project: Project; ui: UiState; }

const MAX_HISTORY = 200;

export class StudyStore {
  readonly media = new MediaController();
  readonly persistence: ProjectStore;
  readonly autosaver: FolderAutosaver;
  private project: Project;
  private ui: UiState;
  private past: Project[] = [];
  private future: Project[] = [];
  private lastKey = ''; private lastKeyAt = 0;
  private subs = new Set<() => void>();
  private snap: Snapshot;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(persistence?: ProjectStore, initial?: Project) {
    this.persistence = persistence ?? new ProjectStore(makeDefaultKV());
    this.autosaver = new FolderAutosaver(this.persistence, () => this.refreshAutosave());
    this.project = initial ?? buildDemoProject();
    this.ui = this.freshUi();
    this.snap = { project: this.project, ui: this.ui };
    this.applyProjectToUi();
  }

  private freshUi(): UiState {
    return {
      view: 'phase1', prefs: defaultPrefs(), a3: false, drawerOpen: false,
      activeVideoId: '', activeOperatorId: '', openCaptures: {}, autoChain: true, autoPause: false, pip: null,
      videoUrls: {}, projects: [], canUndo: false, canRedo: false, loaded: false, groupBy: 'operation',
      autosave: { status: this.autosaver.status, folder: '', lastSavedAt: 0 },
    };
  }

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  getSnapshot = () => this.snap;
  private emit() {
    this.ui = { ...this.ui, canUndo: this.past.length > 0, canRedo: this.future.length > 0 };
    this.snap = { project: this.project, ui: this.ui };
    this.subs.forEach(f => f());
  }
  private setUi(patch: Partial<UiState>) { this.ui = { ...this.ui, ...patch }; this.emit(); }
  private refreshAutosave() { this.setUi({ autosave: { status: this.autosaver.status, folder: this.autosaver.folderName, lastSavedAt: this.autosaver.lastSavedAt } }); }

  get state() { return this.snap; }

  /** Make UI-context fields consistent with the current project (active video/operator, media duration). */
  private applyProjectToUi() {
    const p = this.project;
    const video = p.videos.find(v => v.id === this.ui.activeVideoId) ?? p.videos[0];
    const operator = p.operators.find(o => o.id === this.ui.activeOperatorId) ?? p.operators[0];
    const st = this.ui.activeStationId && p.stations.some(s => s.id === this.ui.activeStationId) ? this.ui.activeStationId : undefined;
    const lc = this.ui.activeLocationId && p.locations.some(s => s.id === this.ui.activeLocationId) ? this.ui.activeLocationId : undefined;
    this.ui = { ...this.ui, activeVideoId: video?.id ?? '', activeOperatorId: operator?.id ?? '', activeStationId: st, activeLocationId: lc };
    if (video && this.media.state.duration !== video.durationSec && (this.media.isVirtual)) this.media.setDuration(video.durationSec);
    this.emit();
  }

  /* ---------- lifecycle ---------- */
  async init() {
    try {
      const prefs = await this.persistence.getPrefs();
      const id = await this.persistence.getActiveId();
      let p = id ? await this.persistence.loadProject(id) : null;
      this.ui = { ...this.ui, prefs };
      if (p) this.project = p;
      else { p = this.project; await this.persistence.saveProject(p); await this.persistence.setActiveId(p.id); }
      await this.autosaver.restore();
      this.ui = { ...this.ui, loaded: true, projects: await this.persistence.listProjects() };
    } catch { this.ui = { ...this.ui, loaded: true }; }
    this.applyProjectToUi(); this.refreshAutosave();
  }

  private persistSoon() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { void this.flushSave(); }, 250);
  }
  async flushSave() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = undefined; }
    try {
      await this.persistence.saveProject(this.project); await this.persistence.setActiveId(this.project.id);
      this.autosaver.schedule(this.project);
      this.ui = { ...this.ui, projects: await this.persistence.listProjects() }; this.emit();
    } catch { this.toast('Could not save to browser storage'); }
  }

  toast(msg: string) {
    this.setUi({ toast: msg });
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.setUi({ toast: undefined }), 3500);
  }

  /* ---------- project mutation with undo ---------- */
  commit(fn: (p: Project) => Project, coalesceKey = '') {
    const next = fn(this.project);
    if (next === this.project) return;
    const now = Date.now();
    if (!(coalesceKey && coalesceKey === this.lastKey && now - this.lastKeyAt < 700)) {
      this.past.push(this.project); if (this.past.length > MAX_HISTORY) this.past.shift();
    }
    this.lastKey = coalesceKey; this.lastKeyAt = now;
    this.future = [];
    this.project = next.updatedAt === this.project.updatedAt ? touch(next) : next;
    this.applyProjectToUi(); this.persistSoon();
  }
  undo() { const p = this.past.pop(); if (!p) return; this.future.push(this.project); this.project = p; this.lastKey = ''; this.applyProjectToUi(); this.persistSoon(); }
  redo() { const p = this.future.pop(); if (!p) return; this.past.push(this.project); this.project = p; this.lastKey = ''; this.applyProjectToUi(); this.persistSoon(); }

  /* ---------- projects ---------- */
  async loadProjectObject(p: Project, opts: { keepUrls?: boolean } = {}) {
    this.past = []; this.future = [];
    this.project = p;
    this.ui = { ...this.ui, openCaptures: {}, selectedObsId: undefined, pip: null, activeVideoId: '', activeOperatorId: '', activeStationId: undefined, activeLocationId: undefined, videoUrls: opts.keepUrls ? this.ui.videoUrls : {} };
    this.media.pause(); this.media.seek(0);
    this.applyProjectToUi(); await this.flushSave();
  }
  async newProject(name: string) {
    const p = emptyProject(name.trim() || 'New Study');
    p.operators.push({ id: uid('opr'), name: 'Operator 1', code: 'OP1', color: '#2563eb', role: 'line' });
    p.stations.push({ id: uid('st'), name: 'Station 1', code: 'ST1', color: '#0ea5e9', order: 1 });
    await this.loadProjectObject(p); this.setUi({ view: 'phase1' });
  }
  async loadDemo() { await this.loadProjectObject(buildDemoProject()); this.setUi({ view: 'phase1' }); }
  async openProject(id: string) { const p = await this.persistence.loadProject(id); if (p) await this.loadProjectObject(p); }
  async deleteProject(id: string) {
    await this.persistence.deleteProject(id);
    if (id === this.project.id) {
      const rest = (await this.persistence.listProjects())[0];
      if (rest) await this.openProject(rest.id); else await this.newProject('New Study');
    } else { this.setUi({ projects: await this.persistence.listProjects() }); }
  }
  async importText(text: string): Promise<boolean> {
    const r = importProjectText(text);
    if (!r.project) { this.toast(`Import failed: ${r.warnings[0] ?? 'invalid file'}`); return false; }
    const existing = (await this.persistence.listProjects()).some(x => x.id === r.project!.id);
    const p = existing ? { ...r.project, id: uid('proj') } : r.project;
    await this.loadProjectObject(p);
    this.toast(r.warnings.length ? `Imported with ${r.warnings.length} repaired item(s)` : 'Project imported');
    return true;
  }
  rename(name: string) { this.commit(p => ({ ...p, name: name.trim() || p.name })); }

  /* ---------- ui ---------- */
  setView(view: ViewId) { this.setUi({ view, drawerOpen: false }); }
  setPrefs(patch: Partial<Prefs>) { const prefs = { ...this.ui.prefs, ...patch }; this.setUi({ prefs }); void this.persistence.setPrefs(prefs).catch(() => {}); }
  setUnit(unit: Project['timeUnit']) { this.commit(p => ({ ...p, timeUnit: unit })); }
  setUiFlag(patch: Partial<Pick<UiState, 'a3' | 'drawerOpen' | 'autoChain' | 'autoPause' | 'groupBy' | 'selectedObsId'>>) { this.setUi(patch); }
  setActive(patch: Partial<Pick<UiState, 'activeOperatorId' | 'activeStationId' | 'activeLocationId' | 'activeVideoId'>>) {
    const switchingVideo = patch.activeVideoId !== undefined && patch.activeVideoId !== this.ui.activeVideoId;
    this.setUi(switchingVideo ? { ...patch, openCaptures: {} } : patch);
    if (patch.activeVideoId) { const v = this.project.videos.find(x => x.id === patch.activeVideoId); if (v) { this.media.seek(0); if (this.media.isVirtual) this.media.setDuration(v.durationSec); } }
  }
  setPip(pip: PipClip | null) { this.setUi({ pip }); }

  /* ---------- video files ---------- */
  attachVideoFile(videoId: string, file: File): string {
    const old = this.ui.videoUrls[videoId]; if (old) URL.revokeObjectURL(old);
    const url = URL.createObjectURL(file);
    this.setUi({ videoUrls: { ...this.ui.videoUrls, [videoId]: url } });
    return url;
  }
  addVideo(file: File, durationSec: number): string {
    const id = uid('vid');
    this.commit(p => touch({ ...p, videos: [...p.videos, { id, name: file.name.replace(/\.[^.]+$/, ''), durationSec: Math.max(0, durationSec), fileName: file.name, isSyntheticDemo: false }] }));
    this.attachVideoFile(id, file);
    this.setActive({ activeVideoId: id });
    return id;
  }
  setVideoDuration(videoId: string, d: number) {
    if (!(d > 0)) return;
    const v = this.project.videos.find(x => x.id === videoId);
    if (v && Math.abs(v.durationSec - d) > 0.05) this.commit(p => ({ ...p, videos: p.videos.map(x => (x.id === videoId ? { ...x, durationSec: d } : x)) }));
  }
  removeVideo(videoId: string) {
    this.commit(p => touch({ ...p, videos: p.videos.filter(v => v.id !== videoId), observations: p.observations.filter(o => o.videoId !== videoId) }));
  }

  /* ---------- capture ---------- */
  private buildOpen(op: Operation, at: number): OpenCapture {
    const u = this.ui;
    return {
      operationId: op.id, startSec: at, operatorId: u.activeOperatorId,
      stationId: u.activeStationId ?? op.defaultStationId, locationId: u.activeLocationId ?? op.defaultLocationId,
      batchMode: op.batchMode, batchSize: op.defaultBatchSize || 1,
    };
  }
  /** Start (or, if already running, stop) the capture of an operation at the current media time. */
  toggleCapture(operationId: string, at = this.media.state.time) {
    const op = this.project.operations.find(o => o.id === operationId);
    if (!op || !this.ui.activeVideoId || !this.ui.activeOperatorId) { this.toast('Select a video, an operator and an operation first'); return; }
    const open = this.ui.openCaptures[operationId];
    if (!open) { this.setUi({ openCaptures: { ...this.ui.openCaptures, [operationId]: this.buildOpen(op, at) } }); return; }
    this.stopCapture(operationId, at);
  }
  stopCapture(operationId: string, at = this.media.state.time) {
    const open = this.ui.openCaptures[operationId];
    if (!open) return;
    const rest = { ...this.ui.openCaptures }; delete rest[operationId];
    const obs = finishCapture(this.project, open, at, this.ui.activeVideoId);
    if (!obs) { this.setUi({ openCaptures: rest }); this.toast('Ignored: stop time must be after start time'); return; }
    this.commit(p => addObservation(p, obs));
    this.setUi({ openCaptures: rest, selectedObsId: obs.id });
    if (this.ui.autoPause) this.media.pause();
    if (this.ui.autoChain) {
      const next = nextCyclicOp(this.project, operationId);
      const cur = this.project.operations.find(o => o.id === operationId);
      if (next && cur?.scope === 'cyclic' && !this.ui.openCaptures[next.op.id]) {
        // scoped per active operator: the chained capture inherits the operator of the stopped capture
        const oc = this.buildOpen(next.op, at); oc.operatorId = open.operatorId;
        this.setUi({ openCaptures: { ...this.ui.openCaptures, [next.op.id]: oc } });
      }
    }
  }
  cancelCaptures() { this.setUi({ openCaptures: {} }); }
  /** Hotkey 1-9: toggle the n-th operation of the ordered list. */
  toggleNth(n: number) { const op = sortedOps(this.project)[n - 1]; if (op) this.toggleCapture(op.id); }

  editObs(id: string, patch: Partial<Observation>) { this.commit(p => updateObservation(p, id, patch), `obs:${id}:${Object.keys(patch).join(',')}`); }
  removeObs(id: string) { this.commit(p => deleteObservation(p, id)); if (this.ui.selectedObsId === id) this.setUi({ selectedObsId: undefined }); }
  splitObs(id: string, at: number) { this.commit(p => splitObservation(p, id, at)); }
  toggleMuda(obsId: string, mudaId: string) {
    const o = this.project.observations.find(x => x.id === obsId); if (!o) return;
    const has = o.mudaTagIds.includes(mudaId);
    this.editObs(obsId, { mudaTagIds: has ? o.mudaTagIds.filter(m => m !== mudaId) : [...o.mudaTagIds, mudaId] });
  }
  get firstCyclic() { return cyclicOps(this.project)[0]; }
  get demoVideoId() { return DEMO_VIDEO_ID; }
  sanitizeCheck(x: unknown) { return sanitizeProject(x); }

  dispose() { this.media.dispose(); if (this.saveTimer) clearTimeout(this.saveTimer); }
}

export function useStudySnapshot(store: StudyStore): Snapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
