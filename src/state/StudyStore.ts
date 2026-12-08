import { useSyncExternalStore } from 'react';
import type { Observation, Project, Operation, PdcaAction } from '../types/domain';
import { emptyProject, uid } from '../data/defaults';
import { buildDemoProject, buildDemoProjectB, DEMO_A_PROJECT_ID, DEMO_VIDEO_ID } from '../data/demoProject';
import { sanitizeProject } from '../engine/sanitizer';
import { MediaController } from '../utils/mediaController';
import { FolderAutosaver, ProjectStore, defaultPrefs, makeDefaultKV, type Prefs, importProjectText } from '../storage/persistence';
import {
  type OpenCapture, type CaptureScope, isSmedOp, captureOps, nextCaptureOp,
  addObservation, finishCapture, cyclicOps, updateObservation, deleteObservation, touch, splitObservation,
  addOperation, updateOperation, addOperator, addStation, addLocation,
} from './actions';
import { applyMatrixToProject, parseMatrixFile, type MatrixLayoutMode } from '../export/matrixImport';

export type ViewId =
  | 'phase1' | 'live' | 'layout' | 'settings'
  | 'overview' | 'variations' | 'gantt' | 'pert' | 'yamazumi' | 'smed' | 'spaghetti' | 'vsm' | 'capacity'
  | 'pdca' | 'sop' | 'exports';
export type PillarId = 'mesure' | 'analyse' | 'pdca';
export const VIEW_LABELS: Record<ViewId, string> = {
  phase1: 'Video Timing', live: 'Live Stopwatch', layout: 'Shopfloor Layout', settings: 'Setup & Methodology',
  overview: 'Executive Overview', variations: 'Variations & Mudas', gantt: 'Gantt & SWCT', pert: 'PERT & Precedence',
  yamazumi: 'Yamazumi & Balance', smed: 'SMED Analysis', spaghetti: 'Spaghetti Diagram', vsm: 'Mini-VSM & WIP', capacity: 'Takt & Capacity',
  pdca: 'PDCA & Kaizen ROI', sop: 'Standard Work & SOP', exports: 'Exports & Study Diff',
};
export function viewPillar(v: ViewId): PillarId {
  if (v === 'phase1' || v === 'live' || v === 'layout' || v === 'settings') return 'mesure';
  if (v === 'pdca' || v === 'sop' || v === 'exports') return 'pdca';
  return 'analyse';
}

export interface PipClip { videoId: string; startSec: number; endSec: number; obsId?: string; }
export interface UiState {
  view: ViewId; prefs: Prefs; a3: boolean; drawerOpen: boolean;
  activeVideoId: string; activeOperatorId: string; activeStationId?: string; activeLocationId?: string;
  openCaptures: Record<string, OpenCapture>; autoChain: boolean; autoPause: boolean; captureScope: CaptureScope; followPlayhead: boolean;
  selectedObsId?: string; pip: PipClip | null;
  videoUrls: Record<string, string>; projects: { id: string; name: string; updatedAt: number }[];
  toast?: string; canUndo: boolean; canRedo: boolean; loaded: boolean; groupBy: 'operation' | 'operator' | 'station';
  filterByOperator: boolean; jumpOpen: boolean;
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
      activeVideoId: '', activeOperatorId: '', openCaptures: {}, autoChain: true, autoPause: false, captureScope: 'all', followPlayhead: true, pip: null,
      videoUrls: {}, projects: [], canUndo: false, canRedo: false, loaded: false, groupBy: 'operation',
      filterByOperator: true, jumpOpen: false,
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

  /** Make UI-context fields consistent with the current project (view-appropriate video/live session, operator, media duration). */
  private applyProjectToUi() {
    const p = this.project;
    const video = this.ui.view === 'live'
      ? (p.videos.find(v => v.id === this.ui.activeVideoId && v.isLiveStopwatch) ?? p.videos.find(v => v.isLiveStopwatch))
      : this.ui.view === 'phase1'
        ? (p.videos.find(v => v.id === this.ui.activeVideoId && !v.isLiveStopwatch) ?? p.videos.find(v => !v.isLiveStopwatch))
        : (p.videos.find(v => v.id === this.ui.activeVideoId) ?? p.videos[0]);
    const operator = p.operators.find(o => o.id === this.ui.activeOperatorId) ?? p.operators[0];
    const st = this.ui.activeStationId && p.stations.some(s => s.id === this.ui.activeStationId) ? this.ui.activeStationId : undefined;
    const lc = this.ui.activeLocationId && p.locations.some(s => s.id === this.ui.activeLocationId) ? this.ui.activeLocationId : undefined;
    this.ui = { ...this.ui, activeVideoId: video?.id ?? '', activeOperatorId: operator?.id ?? '', activeStationId: st, activeLocationId: lc };
    if (this.media.isVirtual) this.media.setLive(!!video?.isLiveStopwatch || this.ui.view === 'live');
    if (video && this.media.state.duration !== video.durationSec && this.media.isVirtual) this.media.setDuration(video.durationSec);
    else if (!video && this.media.isVirtual && this.media.state.duration !== 0) this.media.setDuration(0);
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
      else {
        p = this.project;
        await this.persistence.saveProject(p);
        if (p.id === DEMO_A_PROJECT_ID) {
          const demoB = { ...buildDemoProjectB(), updatedAt: p.updatedAt - 1000 };
          await this.persistence.saveProject(demoB);
        }
        await this.persistence.setActiveId(p.id);
      }
      await this.autosaver.restore();
      const projects = await this.persistence.listProjects();
      this.ui = { ...this.ui, loaded: true, projects };
    } catch { this.ui = { ...this.ui, loaded: true }; }
    this.applyProjectToUi(); this.refreshAutosave();
  }

  private persistSoon() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { void this.flushSave(); }, 250);
  }
  async flushSave() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = undefined; }
    const snapshot = this.project;
    try {
      await this.persistence.saveProject(snapshot); await this.persistence.setActiveId(snapshot.id);
      this.autosaver.schedule(snapshot);
      const projects = await this.persistence.listProjects();
      this.setUi({ projects });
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
  async loadDemo(variant: 'a' | 'b' = 'a') {
    const p = variant === 'b' ? buildDemoProjectB() : buildDemoProject();
    await this.loadProjectObject(p);
    this.setUi({ view: 'phase1' });
    this.toast(variant === 'b' ? 'Loaded Demo B — EV-Pack Module 400V (Lyon-Vénissieux)' : 'Loaded Demo A — Assembly Line A');
  }
  async loadDemoB() { await this.loadDemo('b'); }
  async openProject(id: string) { const p = await this.persistence.loadProject(id); if (p) await this.loadProjectObject(p); }
  async deleteProject(id: string) {
    await this.persistence.deleteProject(id);
    if (id === this.project.id) {
      const rest = (await this.persistence.listProjects())[0];
      if (rest) await this.openProject(rest.id); else await this.newProject('New Study');
    } else {
      const projects = await this.persistence.listProjects();
      this.setUi({ projects });
    }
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
  setView(view: ViewId) {
    if (view === 'live') {
      this.ensureLiveSession();
      this.setUi({ view, drawerOpen: false });
      return;
    }
    if (view === 'phase1') {
      const cur = this.project.videos.find(v => v.id === this.ui.activeVideoId);
      if (cur?.isLiveStopwatch) {
        this.media.pause();
        this.media.setLive(false);
        const vid = this.project.videos.find(v => !v.isLiveStopwatch);
        this.setUi({ view, drawerOpen: false, openCaptures: {}, activeVideoId: vid?.id ?? '' });
        this.media.setDuration(vid?.durationSec ?? 0);
        return;
      }
    }
    this.setUi({ view, drawerOpen: false });
  }
  setPrefs(patch: Partial<Prefs>) { const prefs = { ...this.ui.prefs, ...patch }; this.setUi({ prefs }); void this.persistence.setPrefs(prefs).catch(() => {}); }
  setUnit(unit: Project['timeUnit']) { this.commit(p => ({ ...p, timeUnit: unit })); }
  setUiFlag(patch: Partial<Pick<UiState, 'a3' | 'drawerOpen' | 'autoChain' | 'autoPause' | 'captureScope' | 'followPlayhead' | 'groupBy' | 'selectedObsId' | 'filterByOperator' | 'jumpOpen'>>) { this.setUi(patch); }
  setActive(patch: Partial<Pick<UiState, 'activeOperatorId' | 'activeStationId' | 'activeLocationId' | 'activeVideoId'>>) {
    const switchingVideo = patch.activeVideoId !== undefined && patch.activeVideoId !== this.ui.activeVideoId;
    this.setUi(switchingVideo ? { ...patch, openCaptures: {} } : patch);
    if (patch.activeVideoId) {
      const v = this.project.videos.find(x => x.id === patch.activeVideoId);
      if (v) {
        this.media.seek(0);
        if (this.media.isVirtual) { this.media.setLive(!!v.isLiveStopwatch); this.media.setDuration(v.durationSec); }
      }
    }
  }
  selectOperatorByIndex(index: number) {
    const op = this.project.operators[index];
    if (op) this.setActive({ activeOperatorId: op.id });
  }
  cycleOperator() {
    const ops = this.project.operators;
    if (ops.length < 2) return;
    const i = ops.findIndex(o => o.id === this.ui.activeOperatorId);
    this.setActive({ activeOperatorId: ops[(i + 1) % ops.length]!.id });
  }
  setPip(pip: PipClip | null) { this.setUi({ pip }); }

  /* ---------- video & live stopwatch sessions ---------- */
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
  createNewLiveSession(name?: string): string {
    const count = this.project.videos.filter(v => v.isLiveStopwatch).length + 1;
    const sessionName = name?.trim() || `Live Session ${count}`;
    const id = uid('live');
    this.media.attach(null);
    this.media.pause();
    this.media.setRate(1);
    this.media.setLive(true);
    this.media.setDuration(0);
    this.media.seek(0);
    this.commit(p => touch({
      ...p,
      videos: [...p.videos, { id, name: sessionName, durationSec: 0, fileName: 'live-session', isSyntheticDemo: false, isLiveStopwatch: true }],
    }));
    this.setUi({
      activeVideoId: id,
      openCaptures: {},
      ...(this.ui.activeOperatorId ? {} : { activeOperatorId: this.project.operators[0]?.id ?? '' }),
    });
    return id;
  }
  ensureLiveSession(name?: string): string {
    const p = this.project;
    if (name) return this.createNewLiveSession(name);
    const cur = p.videos.find(v => v.id === this.ui.activeVideoId && v.isLiveStopwatch);
    if (cur) {
      this.media.attach(null);
      this.media.setRate(1);
      this.media.setLive(true);
      this.media.setDuration(0);
      if (!this.ui.activeOperatorId && p.operators[0]) this.setActive({ activeOperatorId: p.operators[0].id });
      return cur.id;
    }
    const existing = [...p.videos].reverse().find(v => v.isLiveStopwatch);
    if (existing) {
      this.media.attach(null);
      this.media.pause();
      this.media.setRate(1);
      this.media.setLive(true);
      this.media.setDuration(0);
      this.media.seek(0);
      this.setUi({
        activeVideoId: existing.id,
        openCaptures: {},
        ...(this.ui.activeOperatorId ? {} : { activeOperatorId: p.operators[0]?.id ?? '' }),
      });
      return existing.id;
    }
    return this.createNewLiveSession();
  }
  startLiveStopwatch(name?: string): string {
    const id = name ? this.createNewLiveSession(name) : this.ensureLiveSession();
    this.setUi({ view: 'live', drawerOpen: false });
    this.media.attach(null);
    this.media.setRate(1);
    this.media.setLive(true);
    this.media.play();
    this.toast('Live Stopwatch started — press Enter or 1–9 to time steps');
    return id;
  }
  /** Switch directly from SMED Analysis to Live Stopwatch or Video Timing focused on SMED capture. */
  timeSmedStep(opId: string, mode: 'live' | 'video' = 'live') {
    const op = this.project.operations.find(o => o.id === opId);
    if (!op) return;
    if (op.frequencyConfig?.manualDurationSec !== undefined) {
      this.commit(p => updateOperation(p, opId, { frequencyConfig: { ...op.frequencyConfig!, manualDurationSec: undefined } }));
    }
    this.setUi({ captureScope: 'smed' });
    if (mode === 'live') {
      this.startLiveStopwatch();
      if (!this.ui.openCaptures[opId]) this.toggleCapture(opId);
    } else {
      this.setView('phase1');
      this.toast(`SMED Video timing ready — click lane "${op.name}" or press Enter`);
    }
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
  private ensureCaptureContext(): { isLive: boolean; ready: boolean } {
    const activeAsset = this.project.videos.find(v => v.id === this.ui.activeVideoId);
    const isLive = this.ui.view === 'live' || !!activeAsset?.isLiveStopwatch;
    if (isLive && (!activeAsset || !activeAsset.isLiveStopwatch)) {
      this.ensureLiveSession();
    }
    if (!this.ui.activeOperatorId && this.project.operators[0]) {
      this.setUi({ activeOperatorId: this.project.operators[0].id });
    }
    return { isLive, ready: !!this.ui.activeVideoId && !!this.ui.activeOperatorId };
  }
  private buildOpen(op: Operation, at: number, operatorId = this.ui.activeOperatorId): OpenCapture {
    const u = this.ui;
    return {
      operationId: op.id, startSec: at, operatorId,
      stationId: u.activeStationId ?? op.defaultStationId, locationId: u.activeLocationId ?? op.defaultLocationId,
      batchMode: op.batchMode, batchSize: op.defaultBatchSize || 1,
    };
  }
  getActiveOperatorCapture(): OpenCapture | undefined {
    return Object.values(this.ui.openCaptures).find(c => c.operatorId === this.ui.activeOperatorId);
  }
  getNextOpForActiveOperator(): Operation | undefined {
    const cur = this.getActiveOperatorCapture();
    if (cur) return nextCaptureOp(this.project, cur.operationId, this.ui.captureScope, this.ui.activeOperatorId)?.op;
    const list = captureOps(this.project, this.ui.captureScope, this.ui.activeOperatorId, true);
    const pool = this.ui.captureScope === 'smed' ? list : list.filter(o => o.scope === 'cyclic');
    const ops = pool.length ? pool : list;
    if (!ops.length) return undefined;
    const lastObs = [...this.project.observations].reverse().find(o => o.operatorId === this.ui.activeOperatorId && o.videoId === this.ui.activeVideoId && ops.some(x => x.id === o.operationId));
    return lastObs ? nextCaptureOp(this.project, lastObs.operationId, this.ui.captureScope, this.ui.activeOperatorId)?.op : ops[0];
  }
  /** Enter key / Next Step button: stop current step for active operator and immediately start their next step (looping). */
  advanceOperatorStep(at?: number) {
    const ctx = this.ensureCaptureContext();
    if (!ctx.ready) { this.toast('Select a video (or Live mode) and an operator first'); return; }
    if (ctx.isLive && !this.media.state.playing) {
      this.media.setRate(1); this.media.setLive(true); this.media.play();
    }
    const ts = at ?? this.media.state.time;
    const cur = this.getActiveOperatorCapture();
    if (!cur) {
      const first = this.getNextOpForActiveOperator();
      if (!first) { this.toast(this.ui.captureScope === 'smed' ? 'Add a SMED step first' : 'Add a cyclic operation first'); return; }
      this.setUi({ openCaptures: { ...this.ui.openCaptures, [first.id]: this.buildOpen(first, ts) } });
      return;
    }
    this.stopCapture(cur.operationId, ts, { forceChain: true });
  }
  /** S key / Stop button: stop active operator's capture without starting the next step. */
  stopActiveOperatorCapture(at = this.media.state.time) {
    const cur = this.getActiveOperatorCapture();
    if (cur) this.stopCapture(cur.operationId, at, { forceChain: false });
  }
  /** Start (or, if already running, stop) the capture of an operation at the current media time. */
  toggleCapture(operationId: string, at?: number) {
    const op = this.project.operations.find(o => o.id === operationId);
    const ctx = this.ensureCaptureContext();
    if (!op || !ctx.ready) { this.toast('Select a video (or Live mode), an operator and an operation first'); return; }
    const open = this.ui.openCaptures[operationId];
    if (!open) {
      if (ctx.isLive && !this.media.state.playing) {
        this.media.setRate(1); this.media.setLive(true); this.media.play();
      }
      const ts = at ?? this.media.state.time;
      this.setUi({ openCaptures: { ...this.ui.openCaptures, [operationId]: this.buildOpen(op, ts) } });
      return;
    }
    this.stopCapture(operationId, at ?? this.media.state.time);
  }
  stopCapture(operationId: string, at = this.media.state.time, opts?: { forceChain?: boolean }) {
    const open = this.ui.openCaptures[operationId];
    if (!open) return;
    const rest = { ...this.ui.openCaptures }; delete rest[operationId];
    const obs = finishCapture(this.project, open, at, this.ui.activeVideoId);
    if (!obs) { this.setUi({ openCaptures: rest }); this.toast('Ignored: stop time must be after start time'); return; }
    const recordedOp = this.project.operations.find(o => o.id === operationId);
    const clearedManualSmed = !!(recordedOp && isSmedOp(recordedOp) && recordedOp.frequencyConfig?.manualDurationSec !== undefined);
    const activeAsset = this.project.videos.find(v => v.id === this.ui.activeVideoId);
    const isLive = this.ui.view === 'live' || !!activeAsset?.isLiveStopwatch;
    const shouldChain = opts?.forceChain !== undefined ? opts.forceChain : this.ui.autoChain;
    const canChain = recordedOp && (recordedOp.scope === 'cyclic' || isSmedOp(recordedOp));
    const next = shouldChain && canChain ? nextCaptureOp(this.project, operationId, this.ui.captureScope, open.operatorId) : undefined;
    const nextOpen = next && !rest[next.op.id]
      ? { ...rest, [next.op.id]: this.buildOpen(next.op, at, open.operatorId) }
      : rest;

    this.ui = { ...this.ui, openCaptures: nextOpen, selectedObsId: obs.id };
    this.commit(p => {
      let updated = addObservation(p, obs);
      if (clearedManualSmed && recordedOp?.frequencyConfig) {
        updated = updateOperation(updated, operationId, { frequencyConfig: { ...recordedOp.frequencyConfig, manualDurationSec: undefined } });
      }
      return updated;
    });
    if (clearedManualSmed) this.toast(`Measured "${recordedOp?.name}" from live/video timer`);
    if (this.ui.autoPause && !isLive) this.media.pause();
  }
  cancelCaptures() { this.setUi({ openCaptures: {} }); }
  /** Visible operations list in Phase 1 & Live (respects captureScope and operator filter). */
  visibleOps(): Operation[] {
    return captureOps(this.project, this.ui.captureScope, this.ui.activeOperatorId, this.ui.filterByOperator);
  }
  /** Hotkey 1-9: toggle the n-th visible operation. */
  toggleNth(n: number) { const op = this.visibleOps()[n - 1]; if (op) this.toggleCapture(op.id); }

  /** Create a new SMED changeover operation inheriting active operator/station/location with purely measured baseline. */
  quickAddSmedOperation(name: string, opts: { startNow?: boolean; at?: number; smedType?: 'internal' | 'external' } = {}): Operation | undefined {
    const trimmed = name.trim();
    if (!trimmed) return undefined;
    const cur = this.getActiveOperatorCapture();
    let created: Operation | undefined;
    this.commit(p => {
      const idx = p.operations.filter(isSmedOp).length + 1;
      const res = addOperation(p, {
        name: trimmed,
        code: `SMED${idx}`,
        scope: 'off_cycle',
        category: 'NNVA',
        batchMode: 'periodic',
        smedType: opts.smedType ?? 'internal',
        smedCrewIndex: 1,
        defaultOperatorId: this.ui.activeOperatorId || undefined,
        defaultStationId: this.ui.activeStationId,
        defaultLocationId: this.ui.activeLocationId,
        frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800 },
      });
      created = res.op;
      return res.project;
    });
    if (created && opts.startNow && this.ui.activeVideoId && this.ui.activeOperatorId) {
      const at = opts.at ?? this.media.state.time;
      if (cur) this.stopCapture(cur.operationId, at, { forceChain: false });
      this.setUi({ openCaptures: { ...this.ui.openCaptures, [created.id]: this.buildOpen(created, at) } });
    }
    return created;
  }

  /** Create a new cyclic operation (or SMED step when captureScope === 'smed') inheriting active operator/station/location. */
  quickAddOperation(name: string, opts: { startNow?: boolean; at?: number } = {}): Operation | undefined {
    if (this.ui.captureScope === 'smed') return this.quickAddSmedOperation(name, opts);
    const trimmed = name.trim();
    if (!trimmed) return undefined;
    const cur = this.getActiveOperatorCapture();
    const curOp = cur ? this.project.operations.find(o => o.id === cur.operationId) : undefined;
    let created: Operation | undefined;
    this.commit(p => {
      const res = addOperation(p, {
        name: trimmed,
        scope: 'cyclic',
        category: 'VA',
        defaultOperatorId: this.ui.activeOperatorId || undefined,
        defaultStationId: this.ui.activeStationId,
        defaultLocationId: this.ui.activeLocationId,
      });
      created = res.op;
      if (!curOp) return res.project;
      // Insert right after curOp in sequenceOrder
      const insertOrder = curOp.sequenceOrder + 1;
      return touch({
        ...res.project,
        operations: res.project.operations.map(o => {
          if (o.id === res.op.id) return { ...o, sequenceOrder: insertOrder };
          if (o.sequenceOrder >= insertOrder) return { ...o, sequenceOrder: o.sequenceOrder + 1 };
          return o;
        }),
      });
    });
    if (created && opts.startNow && this.ui.activeVideoId && this.ui.activeOperatorId) {
      const at = opts.at ?? this.media.state.time;
      if (cur) this.stopCapture(cur.operationId, at, { forceChain: false });
      this.setUi({ openCaptures: { ...this.ui.openCaptures, [created.id]: this.buildOpen(created, at) } });
    }
    return created;
  }
  quickAddOperator(name: string) {
    const trimmed = name.trim(); if (!trimmed) return;
    let id = '';
    this.commit(p => { const r = addOperator(p, trimmed); id = r.item.id; return r.project; });
    if (id) this.setActive({ activeOperatorId: id });
  }
  quickAddStation(name: string) {
    const trimmed = name.trim(); if (!trimmed) return;
    let id = '';
    this.commit(p => { const r = addStation(p, trimmed); id = r.item.id; return r.project; });
    if (id) this.setActive({ activeStationId: id });
  }
  quickAddLocation(name: string) {
    const trimmed = name.trim(); if (!trimmed) return;
    let id = '';
    this.commit(p => { const r = addLocation(p, trimmed); id = r.item.id; return r.project; });
    if (id) this.setActive({ activeLocationId: id });
  }

  editObs(id: string, patch: Partial<Observation>) { this.commit(p => updateObservation(p, id, patch), `obs:${id}:${Object.keys(patch).join(',')}`); }
  moveObs(id: string, newStartSec: number) {
    const o = this.project.observations.find(x => x.id === id); if (!o) return;
    const dur = Math.max(0, o.endSec - o.startSec);
    const s = Math.max(0, newStartSec);
    this.editObs(id, { startSec: +s.toFixed(3), endSec: +(s + dur).toFixed(3) });
  }
  removeObs(id: string) { this.commit(p => deleteObservation(p, id)); if (this.ui.selectedObsId === id) this.setUi({ selectedObsId: undefined }); }
  splitObs(id: string, at: number) { this.commit(p => splitObservation(p, id, at)); }
  /** Link two observations of the same operation as non-contiguous parts of the same occurrence. */
  linkObservationSegments(obsIdA: string, obsIdB: string) {
    const a = this.project.observations.find(x => x.id === obsIdA);
    const b = this.project.observations.find(x => x.id === obsIdB);
    if (!a || !b || a.id === b.id || a.operationId !== b.operationId) return;
    const gid = a.segmentGroupId || b.segmentGroupId || uid('seg');
    const cyc = a.cycleIndex ?? b.cycleIndex;
    const oldGids = new Set([a.segmentGroupId, b.segmentGroupId].filter((x): x is string => !!x));
    this.commit(p => touch({
      ...p,
      observations: p.observations.map(o => {
        if (o.id === a.id || o.id === b.id || (o.segmentGroupId && oldGids.has(o.segmentGroupId))) {
          return { ...o, segmentGroupId: gid, ...(cyc !== undefined ? { cycleIndex: cyc } : {}) };
        }
        return o;
      }),
    }));
  }
  unlinkObservationSegment(obsId: string) {
    const target = this.project.observations.find(x => x.id === obsId);
    if (!target?.segmentGroupId) return;
    const gid = target.segmentGroupId;
    this.commit(p => {
      const remaining = p.observations.filter(o => o.segmentGroupId === gid && o.id !== obsId);
      const dissolve = remaining.length <= 1;
      return touch({
        ...p,
        observations: p.observations.map(o => {
          if (o.id === obsId || (dissolve && o.segmentGroupId === gid)) {
            const copy = { ...o }; delete copy.segmentGroupId; return copy;
          }
          return o;
        }),
      });
    });
  }
  importMatrix(data: ArrayBuffer | string, opts: { mode?: MatrixLayoutMode; label?: string } = {}): boolean {
    const parsed = parseMatrixFile(data);
    if (!parsed.rows.length) {
      this.toast(parsed.warnings[0] ?? 'Import failed: no valid rows found');
      return false;
    }
    const res = applyMatrixToProject(this.project, parsed, {
      mode: opts.mode ?? 'sequential',
      label: opts.label,
      operatorId: this.ui.activeOperatorId,
      stationId: this.ui.activeStationId,
    });
    this.commit(() => res.project);
    this.setActive({ activeVideoId: res.videoId });
    this.toast(`Imported ${res.addedObs} observations (${parsed.rows.length} ops × ${res.cycleCount} cycles)`);
    return true;
  }
  toggleMuda(obsId: string, mudaId: string) {
    const o = this.project.observations.find(x => x.id === obsId); if (!o) return;
    const has = o.mudaTagIds.includes(mudaId);
    const nextTags = has ? o.mudaTagIds.filter(m => m !== mudaId) : [...o.mudaTagIds, mudaId];
    let nextDurs = o.mudaDurations ? { ...o.mudaDurations } : undefined;
    if (has && nextDurs) { delete nextDurs[mudaId]; if (!Object.keys(nextDurs).length) nextDurs = undefined; }
    this.editObs(obsId, { mudaTagIds: nextTags, mudaDurations: nextDurs });
  }
  setMudaDuration(obsId: string, mudaId: string, sec: number | undefined) {
    const o = this.project.observations.find(x => x.id === obsId); if (!o) return;
    const dur = Math.max(0, o.endSec - o.startSec);
    const nextTags = o.mudaTagIds.includes(mudaId) ? o.mudaTagIds : [...o.mudaTagIds, mudaId];
    const nextDurs: Record<string, number> = { ...(o.mudaDurations ?? {}) };
    if (sec === undefined || !Number.isFinite(sec) || sec < 0) delete nextDurs[mudaId];
    else nextDurs[mudaId] = Math.min(dur, sec);
    this.editObs(obsId, { mudaTagIds: nextTags, mudaDurations: Object.keys(nextDurs).length ? nextDurs : undefined });
  }
  /** Trigger a PDCA action from any module (automatically enables Kaizen simulation if enabled). */
  addPdcaAction(partial: Partial<PdcaAction> = {}, opts?: { openPdca?: boolean }): PdcaAction {
    const act: PdcaAction = {
      id: uid('pdca'), title: 'New Kaizen action', phase: 'P', source: 'general', owner: '', dueDate: '',
      operationIds: [], reductionMode: 'sec', reductionValue: 2, enabled: true, note: '', ...partial,
    };
    this.commit(p => ({ ...p, kaizen: { ...p.kaizen, active: true, pdca: [...(p.kaizen.pdca ?? []), act] } }));
    this.toast(`PDCA action added: "${act.title}"`);
    if (opts?.openPdca) this.setView('pdca');
    return act;
  }
  updatePdcaAction(id: string, patch: Partial<PdcaAction>) {
    this.commit(p => ({ ...p, kaizen: { ...p.kaizen, pdca: (p.kaizen.pdca ?? []).map(x => (x.id === id ? { ...x, ...patch } : x)) } }), `pdca:${id}:${Object.keys(patch).join(',')}`);
  }
  deletePdcaAction(id: string) {
    this.commit(p => ({ ...p, kaizen: { ...p.kaizen, pdca: (p.kaizen.pdca ?? []).filter(x => x.id !== id) } }));
  }
  setSimulationMode(active: boolean) {
    this.commit(p => ({ ...p, kaizen: { ...p.kaizen, active } }));
  }
  get firstCyclic() { return cyclicOps(this.project)[0]; }
  get demoVideoId() { return DEMO_VIDEO_ID; }
  sanitizeCheck(x: unknown) { return sanitizeProject(x); }

  dispose() { this.media.dispose(); if (this.saveTimer) clearTimeout(this.saveTimer); }
}

export function useStudySnapshot(store: StudyStore): Snapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
