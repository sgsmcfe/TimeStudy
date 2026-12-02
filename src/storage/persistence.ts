import type { Project } from '../types/domain';
import { parseProjectJson } from '../engine/sanitizer';
import { safeFileName } from '../export/excelExport';

/** Minimal async key-value store (IndexedDB in browsers, Map in tests). */
export interface KV {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export class MemoryKV implements KV {
  private m = new Map<string, unknown>();
  async get<T>(key: string) { return this.m.get(key) as T | undefined; }
  async set(key: string, value: unknown) { this.m.set(key, value); }
  async del(key: string) { this.m.delete(key); }
  async keys() { return [...this.m.keys()]; }
}

export class IdbKV implements KV {
  private dbp?: Promise<IDBDatabase>;
  constructor(private name = 'timestudy-db', private store = 'kv') {}
  private db(): Promise<IDBDatabase> {
    if (!this.dbp) {
      this.dbp = new Promise((res, rej) => {
        const req = indexedDB.open(this.name, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(this.store); };
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
    }
    return this.dbp;
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db();
    return new Promise<T>((res, rej) => {
      const req = fn(db.transaction(this.store, mode).objectStore(this.store));
      req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error);
    });
  }
  get<T>(key: string) { return this.tx<T | undefined>('readonly', s => s.get(key) as IDBRequest<T | undefined>); }
  async set(key: string, value: unknown) { await this.tx('readwrite', s => s.put(value, key)); }
  async del(key: string) { await this.tx('readwrite', s => s.delete(key)); }
  async keys() { return (await this.tx('readonly', s => s.getAllKeys())).map(String); }
}

export const hasIndexedDb = () => typeof indexedDB !== 'undefined';
export const makeDefaultKV = (): KV => (hasIndexedDb() ? new IdbKV() : new MemoryKV());

const PROJECT_PREFIX = 'project:';
const ACTIVE_KEY = 'activeProjectId';
const DIR_KEY = 'autosaveDirHandle';
const PREFS_KEY = 'prefs';

export interface Prefs { theme: 'light' | 'dark'; sidebarCollapsed: boolean; layout: 'split_v' | 'split_h' | 'cinema'; unit: 'sec' | 'cmin' | 'mmss'; }
export const defaultPrefs = (): Prefs => ({ theme: 'light', sidebarCollapsed: false, layout: 'split_v', unit: 'sec' });

export class ProjectStore {
  constructor(public kv: KV) {}
  async saveProject(p: Project) { await this.kv.set(PROJECT_PREFIX + p.id, JSON.parse(JSON.stringify(p))); }
  async loadProject(id: string): Promise<Project | null> {
    const raw = await this.kv.get(PROJECT_PREFIX + id);
    if (!raw) return null;
    return parseProjectJson(JSON.stringify(raw)).project;
  }
  async listProjects(): Promise<{ id: string; name: string; updatedAt: number }[]> {
    const out: { id: string; name: string; updatedAt: number }[] = [];
    for (const k of await this.kv.keys()) {
      if (!k.startsWith(PROJECT_PREFIX)) continue;
      const p = await this.loadProject(k.slice(PROJECT_PREFIX.length));
      if (p) out.push({ id: p.id, name: p.name, updatedAt: p.updatedAt });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async deleteProject(id: string) { await this.kv.del(PROJECT_PREFIX + id); }
  async getActiveId() { return this.kv.get<string>(ACTIVE_KEY); }
  async setActiveId(id: string) { await this.kv.set(ACTIVE_KEY, id); }
  async getPrefs(): Promise<Prefs> { return { ...defaultPrefs(), ...((await this.kv.get<Partial<Prefs>>(PREFS_KEY)) ?? {}) }; }
  async setPrefs(p: Prefs) { await this.kv.set(PREFS_KEY, p); }
  async getDirHandle() { return this.kv.get<FileSystemDirectoryHandle>(DIR_KEY); }
  async setDirHandle(h: FileSystemDirectoryHandle | undefined) { if (h) await this.kv.set(DIR_KEY, h); else await this.kv.del(DIR_KEY); }
}

export const projectFileName = (p: Pick<Project, 'name'>) => `${safeFileName(p.name)}.timestudy.json`;
export const serializeProject = (p: Project) => JSON.stringify(p, null, 2);
export const importProjectText = (text: string) => parseProjectJson(text);

export function downloadProjectJson(p: Project) {
  const url = URL.createObjectURL(new Blob([serializeProject(p)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = projectFileName(p);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const supportsFolderAutosave = () => typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

export type AutosaveStatus = 'unsupported' | 'no_folder' | 'needs_permission' | 'saving' | 'saved' | 'error';

type PermHandle = FileSystemDirectoryHandle & {
  queryPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
};

/** Debounced writer of `<slug>.timestudy.json` into a user-picked folder. */
export class FolderAutosaver {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending: Project | undefined;
  private writing: Promise<void> = Promise.resolve();
  status: AutosaveStatus = 'no_folder';
  folderName = '';
  lastSavedAt = 0;
  lastError = '';
  handle?: FileSystemDirectoryHandle;
  constructor(private store: ProjectStore, private onChange: () => void = () => {}, private debounceMs = 800) {
    if (!supportsFolderAutosave()) this.status = 'unsupported';
  }
  private set(s: AutosaveStatus) { this.status = s; this.onChange(); }

  async restore() {
    if (this.status === 'unsupported') return;
    try {
      const h = await this.store.getDirHandle();
      if (!h) return this.set('no_folder');
      this.handle = h; this.folderName = h.name;
      const perm = await (h as PermHandle).queryPermission?.({ mode: 'readwrite' });
      this.set(perm === 'granted' ? 'saved' : 'needs_permission');
    } catch { this.set('no_folder'); }
  }
  async chooseFolder(picker?: () => Promise<FileSystemDirectoryHandle>) {
    try {
      const pick = picker ?? (() => (window as unknown as { showDirectoryPicker: (o: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: 'readwrite', id: 'timestudy' }));
      const h = await pick();
      this.handle = h; this.folderName = h.name;
      await this.store.setDirHandle(h);
      this.set('saved');
      return true;
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') { this.lastError = String(e); this.set('error'); }
      return false;
    }
  }
  async reconnect() {
    if (!this.handle) return false;
    try {
      const perm = await (this.handle as PermHandle).requestPermission?.({ mode: 'readwrite' });
      if (perm === 'granted') { this.set('saved'); if (this.pending) this.schedule(this.pending); return true; }
    } catch { /* ignore */ }
    this.set('needs_permission');
    return false;
  }
  async forget() { this.handle = undefined; this.folderName = ''; await this.store.setDirHandle(undefined); this.set('no_folder'); }

  schedule(p: Project) {
    this.pending = p;
    if (!this.handle || this.status === 'unsupported') return;
    if (this.status === 'needs_permission') return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, this.debounceMs);
  }
  /** Write immediately the latest pending project. */
  flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    const p = this.pending;
    if (!p || !this.handle) return this.writing;
    this.pending = undefined;
    this.writing = this.writing.then(async () => {
      this.set('saving');
      try {
        const fh = await this.handle!.getFileHandle(projectFileName(p), { create: true });
        const w = await fh.createWritable();
        await w.write(serializeProject(p)); await w.close();
        this.lastSavedAt = Date.now(); this.lastError = ''; this.set('saved');
      } catch (e) {
        const name = (e as DOMException)?.name;
        this.lastError = String(e);
        this.set(name === 'NotAllowedError' || name === 'SecurityError' ? 'needs_permission' : 'error');
      }
    });
    return this.writing;
  }
}
