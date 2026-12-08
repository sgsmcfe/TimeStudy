// @vitest-environment node
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { buildStudyWorkbook, workbookToBuffer, SHEET_NAMES, safeFileName } from '../excelExport';
import { buildDemoProject, buildDemoProjectB } from '../../data/demoProject';
import { emptyProject } from '../../data/defaults';
import { MemoryKV, ProjectStore, FolderAutosaver, projectFileName, serializeProject, importProjectText } from '../../storage/persistence';
import { StudyStore } from '../../state/StudyStore';

describe('excel export', () => {
  it('produces 10 sheets that round-trip through SheetJS (demo)', () => {
    const buf = workbookToBuffer(buildStudyWorkbook(buildDemoProject()));
    const wb = XLSX.read(buf, { type: 'array' });
    expect(wb.SheetNames).toEqual([...SHEET_NAMES]);
    const raw = XLSX.utils.sheet_to_json(wb.Sheets['Raw Observations']!);
    expect(raw.length).toBeGreaterThan(100);
    const cap = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Capacity & Shifts']!, { header: 1 });
    expect(JSON.stringify(cap)).toContain('3×8');
    expect(wb.Props?.Title).toContain('TimeStudy');
    expect(wb.Props?.Keywords).toContain('Simon Guimas');
    expect(wb.Props?.Comments).toContain('PolyForm Shield');
    expect(wb.Props?.Company).toContain('sgsmcfe/TimeStudy');
  });
  it('does not crash on an empty project', () => {
    const wb = XLSX.read(workbookToBuffer(buildStudyWorkbook(emptyProject('x'))), { type: 'array' });
    expect(wb.SheetNames.length).toBe(SHEET_NAMES.length);
  });
  it('sanitizes file names', () => {
    expect(safeFileName('a/b:c*?')).toBe('a_b_c');
    expect(safeFileName('   ')).toBe('study');
    expect(safeFileName('é'.repeat(200)).length).toBeLessThanOrEqual(80);
  });
});

describe('persistence', () => {
  it('saves/lists/loads/deletes projects', async () => {
    const s = new ProjectStore(new MemoryKV());
    const p = buildDemoProject();
    await s.saveProject(p); await s.setActiveId(p.id);
    expect((await s.listProjects()).map(x => x.id)).toEqual([p.id]);
    expect((await s.loadProject(p.id))!.observations.length).toBe(p.observations.length);
    expect(await s.getActiveId()).toBe(p.id);
    await s.deleteProject(p.id);
    expect(await s.loadProject(p.id)).toBeNull();
  });
  it('json import round trip and corrupted file', () => {
    const p = buildDemoProject();
    expect(importProjectText(serializeProject(p)).project!.operations.length).toBe(p.operations.length);
    expect(importProjectText('{not json').project).toBeNull();
  });
  it('prefs default merge', async () => {
    const s = new ProjectStore(new MemoryKV());
    expect((await s.getPrefs()).theme).toBe('light');
    await s.setPrefs({ ...(await s.getPrefs()), theme: 'dark' });
    expect((await s.getPrefs()).theme).toBe('dark');
  });
  it('folder autosaver writes debounced files and handles errors', async () => {
    const files = new Map<string, string>();
    let fail = false;
    const handle = {
      name: 'MyFolder',
      getFileHandle: async (n: string) => ({
        createWritable: async () => ({
          write: async (t: string) => { if (fail) throw new DOMException('no', 'NotAllowedError'); files.set(n, t); },
          close: async () => {},
        }),
      }),
    } as unknown as FileSystemDirectoryHandle;
    const a = new FolderAutosaver(new ProjectStore(new MemoryKV()), () => {}, 10);
    a.status = 'no_folder';
    await a.chooseFolder(async () => handle);
    expect(a.folderName).toBe('MyFolder');
    const p = emptyProject('My Study');
    a.schedule(p); a.schedule({ ...p, description: 'v2' });
    await new Promise(r => setTimeout(r, 60)); await a.flush();
    expect(files.size).toBe(1);
    expect(JSON.parse(files.get(projectFileName(p))!).description).toBe('v2');
    expect(a.status).toBe('saved');
    fail = true; a.schedule(p); await a.flush();
    expect(a.status).toBe('needs_permission');
  });

  it('preserves concurrent UI view changes during async StudyStore.flushSave() and exports Demo B workbook', async () => {
    const wbB = XLSX.read(workbookToBuffer(buildStudyWorkbook(buildDemoProjectB())), { type: 'array' });
    expect(wbB.SheetNames).toEqual([...SHEET_NAMES]);

    const baseKv = new MemoryKV();
    const slowKv = {
      get: async <T>(k: string) => { await new Promise(r => setTimeout(r, 15)); return baseKv.get<T>(k); },
      set: (k: string, v: unknown) => baseKv.set(k, v),
      del: (k: string) => baseKv.del(k),
      keys: () => baseKv.keys(),
    };
    const store = new StudyStore(new ProjectStore(slowKv));
    await store.init();
    const saving = store.flushSave();
    await new Promise(r => setTimeout(r, 5));
    store.setView('layout');
    await saving;
    expect(store.state.ui.view).toBe('layout');
    expect(store.state.ui.projects.map(p => p.id)).toContain('demo-ev-pack-400v');
  });
});
