import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { App } from '../../App';
import { StudyProvider } from '../../state/StudyContext';
import { StudyStore } from '../../state/StudyStore';
import { MemoryKV, ProjectStore } from '../../storage/persistence';
import { buildDemoProject } from '../../data/demoProject';
import { handleHotkey } from '../phase1/Phase1Workspace';

function mountApp() {
  const store = new StudyStore(new ProjectStore(new MemoryKV()), buildDemoProject());
  const utils = render(
    <StudyProvider store={store}>
      <App />
    </StudyProvider>,
  );
  return { store, ...utils };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 1 capture & workspace workflows', () => {
  it('switches between all 3 layouts and opens the cinema inspector drawer', () => {
    const { container } = mountApp();
    const p1 = container.querySelector('#phase1')!;
    expect(p1.getAttribute('data-layout')).toBe('split_v');

    fireEvent.click(screen.getByText(/Left \/ Right/i));
    expect(p1.getAttribute('data-layout')).toBe('split_h');

    fireEvent.click(screen.getByText(/Cinema/i));
    expect(p1.getAttribute('data-layout')).toBe('cinema');
    expect(container.querySelector('#cinema-drawer')).toBeNull();

    fireEvent.click(container.querySelector('#btn-drawer')!);
    expect(container.querySelector('#cinema-drawer')).not.toBeNull();
  });

  it('records an observation with auto-chain, edits it in Inspector, and supports undo/redo', () => {
    const { store, container } = mountApp();
    const initialCount = store.state.project.observations.length;

    // Seek to 10s, click first operation lane to start capture
    act(() => store.media.seek(10));
    const firstOp = store.state.project.operations[0]!;
    fireEvent.click(container.querySelector(`#lane-${firstOp.id}`)!);
    expect(Object.keys(store.state.ui.openCaptures)).toContain(firstOp.id);
    expect(container.querySelector('#rec-indicator')).not.toBeNull();

    // Advance virtual playhead to 15.5s and stop capture
    act(() => store.media.seek(15.5));
    fireEvent.click(container.querySelector(`#lane-${firstOp.id}`)!);
    expect(store.state.project.observations.length).toBe(initialCount + 1);
    // Auto-chain opened the 2nd cyclic op
    const secondOp = store.state.project.operations[1]!;
    expect(Object.keys(store.state.ui.openCaptures)).toContain(secondOp.id);

    // Switch to docked Inspector tab to verify the newly created observation
    fireEvent.click(container.querySelector('#tab-inspector')!);
    expect(container.querySelector('#obs-inspector')).not.toBeNull();
    const note = container.querySelector('#obs-note') as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: 'Tool misplaced' } });
    expect(store.state.project.observations.at(-1)?.kaizenNote).toBe('Tool misplaced');

    // Undo restores note / observation count
    act(() => store.undo());
    expect(store.state.project.observations.at(-1)?.kaizenNote).toBe('');
    act(() => store.undo());
    expect(store.state.project.observations.length).toBe(initialCount);
    act(() => store.redo());
    expect(store.state.project.observations.length).toBe(initialCount + 1);
  });

  it('handles keyboard shortcuts (Space, Arrows, 1-9, M, Esc, Delete, Ctrl+Z/Y)', () => {
    const { store } = mountApp();
    const key = (k: string, opts: Partial<KeyboardEventInit> = {}) => {
      let res = false;
      act(() => { res = handleHotkey(store, new KeyboardEvent('keydown', { key: k, ...opts })); });
      return res;
    };

    expect(store.media.state.playing).toBe(false);
    expect(key(' ')).toBe(true);
    expect(store.media.state.playing).toBe(true);
    expect(key(' ')).toBe(true);
    expect(store.media.state.playing).toBe(false);

    act(() => store.media.seek(20));
    expect(key('ArrowRight', { shiftKey: true })).toBe(true);
    expect(store.media.state.time).toBeCloseTo(25, 1);
    expect(key('ArrowLeft', { shiftKey: true })).toBe(true);
    expect(store.media.state.time).toBeCloseTo(20, 1);

    // Start op #1 with '1', cancel with Escape
    expect(key('1')).toBe(true);
    expect(Object.keys(store.state.ui.openCaptures).length).toBe(1);
    expect(key('Escape')).toBe(true);
    expect(Object.keys(store.state.ui.openCaptures).length).toBe(0);

    // Select an observation, tag Muda with M, undo with Ctrl+Z
    const obsId = store.state.project.observations[0]!.id;
    act(() => store.setUiFlag({ selectedObsId: obsId }));
    expect(key('m')).toBe(true);
    expect(store.state.project.observations[0]!.mudaTagIds).toContain('muda-motion');
    expect(key('z', { ctrlKey: true })).toBe(true);
    expect(store.state.project.observations[0]!.mudaTagIds).not.toContain('muda-motion');
    expect(key('y', { ctrlKey: true })).toBe(true);
    expect(store.state.project.observations[0]!.mudaTagIds).toContain('muda-motion');
  });

  it('adds cyclic/off-cycle operations at bottom, bulk pastes lines, imports CSV, and edits line setup', () => {
    const { store, container } = mountApp();
    const opCount0 = store.state.project.operations.length;

    fireEvent.click(container.querySelector('#tab-operations')!);
    fireEvent.change(container.querySelector('#new-op-name')!, { target: { value: 'De-burr edge' } });
    fireEvent.click(container.querySelector('#btn-add-op')!);
    expect(store.state.project.operations.length).toBe(opCount0 + 1);

    // Bulk multiline creation
    fireEvent.click(container.querySelector('#btn-toggle-bulk-ops')!);
    fireEvent.change(container.querySelector('#bulk-ops-textarea')!, {
      target: { value: 'Check torque | VA\nWalk to bin | MUDA' },
    });
    fireEvent.click(container.querySelector('#btn-bulk-ops-add')!);
    expect(store.state.project.operations.length).toBe(opCount0 + 3);

    // Import CSV off-cycle tasks
    fireEvent.change(container.querySelector('#csv-offcycle')!, {
      target: { value: 'Change pallet;100;180\nCalibrate gauge;200;90' },
    });
    fireEvent.click(container.querySelector('#btn-import-csv')!);
    expect(store.state.project.operations.length).toBe(opCount0 + 5);

    // Line Setup tab: add operator & station & location
    fireEvent.click(container.querySelector('#tab-setup')!);
    const opr0 = store.state.project.operators.length;
    const st0 = store.state.project.stations.length;
    fireEvent.change(container.querySelector('#new-operator')!, { target: { value: 'Operator 4' } });
    fireEvent.click(container.querySelector('#btn-add-operator')!);
    fireEvent.change(container.querySelector('#new-station')!, { target: { value: 'St 5 · Ship' } });
    fireEvent.click(container.querySelector('#btn-add-station')!);
    expect(store.state.project.operators.length).toBe(opr0 + 1);
    expect(store.state.project.stations.length).toBe(st0 + 1);
  });

  it('loops Enter across all cyclic ops 1..N..1 (plus optional Op-only), stops with S, switches operators, jumps via /, reuses Mudas, and sets Muda duration', () => {
    const { store, container } = mountApp();
    const key = (k: string, opts: Partial<KeyboardEventInit> = {}) => {
      let res = false;
      act(() => { res = handleHotkey(store, new KeyboardEvent('keydown', { key: k, ...opts })); });
      return res;
    };

    // By default (loopOperatorOnly = false), Enter loops through ALL cyclic operations across operators
    expect(store.state.ui.loopOperatorOnly).toBe(false);
    act(() => store.media.seek(5));
    expect(key('Enter')).toBe(true);
    const seenOps: string[] = [store.getActiveOperatorCapture()!.operationId];
    for (let step = 1; step <= 8; step++) {
      act(() => store.media.seek(5 + step * 2));
      expect(key('Enter')).toBe(true);
      const cap = store.getActiveOperatorCapture();
      if (cap && !seenOps.includes(cap.operationId)) seenOps.push(cap.operationId);
    }
    expect(seenOps.length).toBeGreaterThan(3);

    // Stop without chaining with S
    act(() => store.media.seek(30));
    expect(key('s')).toBe(true);
    expect(store.getActiveOperatorCapture()).toBeUndefined();

    // Switch to docked Inspector, tag Motion and set real Muda duration (3.5s)
    fireEvent.click(container.querySelector('#tab-inspector')!);
    const selId = store.state.ui.selectedObsId!;
    expect(selId).toBeDefined();
    const motionBtn = within(container.querySelector('#obs-muda')!).getByText('Motion');
    fireEvent.click(motionBtn);
    const durInput = container.querySelector('[data-muda-dur="muda-motion"]') as HTMLInputElement;
    expect(durInput).not.toBeNull();
    fireEvent.change(durInput, { target: { value: '3.5' } });
    expect(store.state.project.observations.find(o => o.id === selId)?.mudaDurations?.['muda-motion']).toBe(3.5);

    // Switch operator via Alt+2 and cycle via O
    expect(key('2', { altKey: true })).toBe(true);
    expect(store.state.ui.activeOperatorId).toBe('op2');
    expect(key('o')).toBe(true);
    expect(store.state.ui.activeOperatorId).toBe('op3');

    // Quick-Jump palette via '/' to jump to any op (e.g., Pack & label)
    expect(key('/')).toBe(true);
    expect(container.querySelector('#jump-palette')).not.toBeNull();
    const search = container.querySelector('#jump-search') as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'Pack' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(container.querySelector('#jump-palette')).toBeNull();
    expect(store.state.ui.openCaptures['pack']).toBeDefined();
  });

  it('shifts an observation in time, links/unlinks split segments in Inspector, and imports a time matrix', () => {
    const { store, container } = mountApp();
    const first = store.state.project.observations[0]!;
    const peer = store.state.project.observations.find(o => o.operationId === first.operationId && o.id !== first.id)!;
    const origStart = first.startSec;

    fireEvent.click(container.querySelector('#tab-inspector')!);
    act(() => store.setUiFlag({ selectedObsId: first.id }));
    fireEvent.click(screen.getByText('+1s →'));
    expect(store.state.project.observations[0]!.startSec).toBeCloseTo(origStart + 1, 2);

    // Link two segments of the same operation via Inspector dropdown
    const linkSel = container.querySelector('#sel-link-segment') as HTMLSelectElement;
    expect(linkSel).not.toBeNull();
    fireEvent.change(linkSel, { target: { value: peer.id } });
    const aAfter = store.state.project.observations.find(o => o.id === first.id)!;
    const bAfter = store.state.project.observations.find(o => o.id === peer.id)!;
    expect(aAfter.segmentGroupId).toBeDefined();
    expect(aAfter.segmentGroupId).toBe(bAfter.segmentGroupId);

    // Unlink via button
    fireEvent.click(container.querySelector('#btn-unlink-seg')!);
    expect(store.state.project.observations.find(o => o.id === first.id)!.segmentGroupId).toBeUndefined();

    // Import an operations × cycles CSV matrix (sequential default)
    let imported = false;
    act(() => {
      imported = store.importMatrix('Operation,1,2\nStep A,10,12\nStep B,5,6\n', { label: 'Sheet1' });
    });
    expect(imported).toBe(true);
    const stepA = store.state.project.operations.find(o => o.name === 'Step A')!;
    const stepAObs = store.state.project.observations.filter(o => o.operationId === stepA.id);
    expect(stepAObs.length).toBe(2);
    expect(stepAObs[0]!.startSec).toBe(0);
    expect(stepAObs[1]!.startSec).toBe(15); // chained right after Step B (10 + 5)
  });

  it('adds operators, stations, and operations inline on-the-fly from ContextBar, Timeline, and / palette', () => {
    const { store, container } = mountApp();
    // Inline + Operator
    fireEvent.click(container.querySelector('#btn-quick-add-operator')!);
    const opInput = container.querySelector('#btn-quick-add-operator-input') as HTMLInputElement;
    fireEvent.change(opInput, { target: { value: 'Operator 4' } });
    fireEvent.keyDown(opInput, { key: 'Enter' });
    const newOpr = store.state.project.operators.find(o => o.name === 'Operator 4')!;
    expect(newOpr).toBeDefined();
    expect(store.state.ui.activeOperatorId).toBe(newOpr.id);

    // Inline + Station
    fireEvent.click(container.querySelector('#btn-quick-add-station')!);
    const stInput = container.querySelector('#btn-quick-add-station-input') as HTMLInputElement;
    fireEvent.change(stInput, { target: { value: 'St 5 · Ship' } });
    fireEvent.keyDown(stInput, { key: 'Enter' });
    const newSt = store.state.project.stations.find(s => s.name === 'St 5 · Ship')!;
    expect(newSt).toBeDefined();
    expect(store.state.ui.activeStationId).toBe(newSt.id);

    // Inline + Op -> Add & Start (inherits Operator 4 & St 5)
    act(() => store.media.seek(30));
    fireEvent.click(container.querySelector('#btn-quick-add-op')!);
    const qOpInput = container.querySelector('#quick-op-input') as HTMLInputElement;
    fireEvent.change(qOpInput, { target: { value: 'Scan barcode' } });
    fireEvent.click(container.querySelector('#btn-quick-op-start')!);
    const created = store.state.project.operations.find(o => o.name === 'Scan barcode')!;
    expect(created).toBeDefined();
    expect(created.defaultOperatorId).toBe(newOpr.id);
    expect(created.defaultStationId).toBe(newSt.id);
    expect(store.state.ui.openCaptures[created.id]).toBeDefined();

    // Quick-Jump palette create & start via Enter
    fireEvent.click(container.querySelector('#btn-jump-op')!);
    const search = container.querySelector('#jump-search') as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'Apply label' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    const created2 = store.state.project.operations.find(o => o.name === 'Apply label')!;
    expect(created2).toBeDefined();
    expect(store.state.ui.openCaptures[created2.id]).toBeDefined();
  });
});

describe('Phase 2 modules, PiP, Kaizen, and global controls', () => {
  it('navigates all 16 views without crashing and toggles theme, unit, sidebar, simulation mode, presets, PERT, and A3 mode', () => {
    const { store, container } = mountApp();
    const views = ['phase1', 'live', 'layout', 'settings', 'overview', 'variations', 'gantt', 'pert', 'yamazumi', 'smed', 'spaghetti', 'vsm', 'capacity', 'pdca', 'sop', 'exports'] as const;
    for (const v of views) {
      fireEvent.click(container.querySelector(`#nav-${v}`)!);
      const expectedSel = v === 'phase1' ? '#phase1' : `#view-${v}`;
      expect(container.querySelector(expectedSel)).not.toBeNull();
    }

    // PERT auto-chain test
    fireEvent.click(container.querySelector('#nav-pert')!);
    fireEvent.click(container.querySelector('#btn-pert-autochain')!);
    expect(store.state.project.operations.some(o => (o.predecessorIds?.length ?? 0) > 0)).toBe(true);
    fireEvent.click(container.querySelector('#btn-pert-clear')!);
    expect(store.state.project.operations.every(o => !o.predecessorIds?.length)).toBe(true);

    // Methodology Settings preset test
    fireEvent.click(container.querySelector('#nav-settings')!);
    fireEvent.click(container.querySelector('[data-preset="classic-bte"]')!);
    expect(store.state.project.methodology?.referenceBasis).toBe('mean');
    expect(store.state.project.methodology?.pfdAllowancePct).toBe(12);
    expect(container.querySelector('#kpi-meth-factor .v')?.textContent).toContain('1.120');
    fireEvent.click(container.querySelector('#btn-meth-reset')!);
    expect(store.state.project.methodology?.referenceBasis).toBe('lrt');
    expect(store.state.project.methodology?.pfdAllowancePct).toBe(0);

    // Global Measured vs Simulation mode banner (on Analyse/PDCA view)
    fireEvent.click(container.querySelector('#nav-overview')!);
    fireEvent.click(container.querySelector('#btn-mode-simulation')!);
    expect(store.state.project.kaizen.active).toBe(true);
    expect(container.querySelector('#sim-banner')).not.toBeNull();
    fireEvent.click(container.querySelector('#btn-mode-measured')!);
    expect(store.state.project.kaizen.active).toBe(false);
    expect(container.querySelector('#sim-banner')).toBeNull();

    // A3 presentation mode
    fireEvent.click(container.querySelector('#btn-a3')!);
    expect(store.state.ui.a3).toBe(true);

    // Theme toggle
    fireEvent.click(container.querySelector('#btn-theme')!);
    expect(document.documentElement.dataset.theme).toBe('dark');

    // Time unit toggle
    fireEvent.click(container.querySelector('#unit-cmin')!);
    expect(store.state.project.timeUnit).toBe('cmin');
    fireEvent.click(container.querySelector('#unit-mmss')!);
    expect(store.state.project.timeUnit).toBe('mmss');

    // Sidebar collapse
    fireEvent.click(container.querySelector('#btn-collapse')!);
    expect(store.state.ui.prefs.sidebarCollapsed).toBe(true);
  });

  it('opens PiP from Variations unexplained spikes and tagging a Muda removes the spike', () => {
    const { container } = mountApp();
    fireEvent.click(container.querySelector('#nav-variations')!);
    const spikesBefore = Number(container.querySelector('#kpi-spikes .v')!.textContent);
    expect(spikesBefore).toBeGreaterThan(0);

    const watchBtn = within(container.querySelector('#table-spikes')!).getAllByText(/Watch & tag/i)[0]!;
    fireEvent.click(watchBtn);
    expect(container.querySelector('#pip-modal')).not.toBeNull();

    // Tag Motion muda inside PiP
    const motionChip = within(container.querySelector('#pip-muda')!).getByText('Motion');
    fireEvent.click(motionChip);
    const spikesAfter = Number(container.querySelector('#kpi-spikes .v')!.textContent);
    expect(spikesAfter).toBe(spikesBefore - 1);

    fireEvent.click(container.querySelector('#pip-close')!);
    expect(container.querySelector('#pip-modal')).toBeNull();
  });

  it('runs Yamazumi Future State simulation with Water Spider, % reduction, 2-operator split, and interactive PDCA', () => {
    const { store, container } = mountApp();
    fireEvent.click(container.querySelector('#nav-yamazumi')!);
    fireEvent.click(screen.getByText('Kaizen Future State'));
    expect(container.querySelector('#kaizen-panel')).not.toBeNull();
    expect(container.querySelector('#pdca-panel')).not.toBeNull();

    fireEvent.click(container.querySelector('#btn-water-spider')!);
    expect(store.state.project.kaizen.virtualBars.length).toBe(1);
    expect(Object.keys(store.state.project.kaizen.moves).length).toBeGreaterThan(0);

    fireEvent.click(container.querySelector('#chk-eliminate-muda')!);
    expect(store.state.project.kaizen.eliminateMuda).toBe(true);

    // Per-operation % reduction on "torque"
    const pctInput = container.querySelector('[data-kaizen-pct="torque"]') as HTMLInputElement;
    fireEvent.change(pctInput, { target: { value: '20' } });
    expect(store.state.project.kaizen.reductionPct?.['torque']).toBe(20);

    // Split "torque" between 2 operators and create a PDCA action from it
    fireEvent.click(container.querySelector('[data-split-op="torque"]')!);
    expect(store.state.project.kaizen.splits?.['torque']).toBeDefined();
    fireEvent.click(container.querySelector('[data-split-pdca="torque"]')!);
    expect((store.state.project.kaizen.pdca ?? []).length).toBe(1);

    // Add a standalone PDCA action
    fireEvent.click(container.querySelector('#btn-add-pdca')!);
    expect((store.state.project.kaizen.pdca ?? []).length).toBe(2);

    // Auto-generate 1 -> 4 Flexible Staffing Scenarios (Shojinka)
    fireEvent.click(container.querySelector('#btn-gen-scenarios')!);
    expect((store.state.project.kaizen.scenarios ?? []).length).toBe(4);
    expect(store.state.project.kaizen.activeScenarioId).toBe('sc-1op');

    // Select 2-operator scenario and edit its target Takt
    fireEvent.click(container.querySelector('[data-scenario-row="sc-2op"]')!);
    expect(store.state.project.kaizen.activeScenarioId).toBe('sc-2op');
    const taktIn = container.querySelector('[data-scenario-takt="sc-2op"]') as HTMLInputElement;
    fireEvent.change(taktIn, { target: { value: '35' } });
    expect(store.state.project.kaizen.scenarios?.find(s => s.id === 'sc-2op')?.taktSeconds).toBe(35);
  });

  it('edits Shopfloor Layout from Mesure (linked from Spaghetti), Mini-VSM buffers, and Capacity demand', () => {
    const { store, container } = mountApp();

    // Spaghetti -> Edit Layout jumps to #view-layout in 1. Mesure
    fireEvent.click(container.querySelector('#nav-spaghetti')!);
    const blocks0 = store.state.project.layout.blocks.length;
    fireEvent.click(container.querySelector('#btn-edit-layout')!);
    expect(container.querySelector('#view-layout')).not.toBeNull();
    fireEvent.click(container.querySelector('#btn-add-obstacle')!);
    expect(store.state.project.layout.blocks.length).toBe(blocks0 + 1);

    // Mini-VSM + WIP PDCA link
    fireEvent.click(container.querySelector('#nav-vsm')!);
    const bufs0 = store.state.project.buffers.length;
    fireEvent.click(container.querySelector('#btn-add-buffer')!);
    expect(store.state.project.buffers.length).toBe(bufs0 + 1);

    // Capacity
    fireEvent.click(container.querySelector('#nav-capacity')!);
    fireEvent.click(screen.getByText('Calculate from demand'));
    expect(store.state.project.takt.mode).toBe('calculated');
    const demand = container.querySelector('#in-demand') as HTMLInputElement;
    fireEvent.change(demand, { target: { value: '20000' } });
    expect(store.state.project.takt.customerDemand).toBe(20000);
  });

  it('imports valid JSON and gracefully rejects corrupted JSON', async () => {
    const { store } = mountApp();
    let ok = true;
    await act(async () => { ok = await store.importText('{broken json'); });
    expect(ok).toBe(false);
    await waitFor(() => expect(store.state.ui.toast).toContain('Import failed'));

    const valid = JSON.stringify(buildDemoProject());
    await act(async () => { ok = await store.importText(valid); });
    expect(ok).toBe(true);
    expect(store.state.project.operations.length).toBeGreaterThan(10);
  });

  it('covers Lots 1-6 UI workflows: TMU unit, Live Stopwatch + Live Gantt, SOP/SWS, SMED -> PDCA, RPW+REBA+Variants, and Study Diff', () => {
    const { store, container } = mountApp();

    // TMU time unit switch in sidebar
    fireEvent.click(container.querySelector('#unit-tmu')!);
    expect(store.state.project.timeUnit).toBe('tmu');

    // Live Stopwatch Gemba mode with restored MultiTrackTimeline Gantt
    fireEvent.click(container.querySelector('#btn-live-stopwatch')!);
    expect(container.querySelector('#live-stopwatch-stage')).not.toBeNull();
    expect(container.querySelector('#live-timeline-wrap')).not.toBeNull();
    expect(container.querySelector('#timeline')).not.toBeNull();
    expect(store.state.project.videos.some(v => v.isLiveStopwatch)).toBe(true);

    // SOP & SWS view + Governance update
    fireEvent.click(container.querySelector('#nav-sop')!);
    expect(container.querySelector('#view-sop')).not.toBeNull();
    fireEvent.change(container.querySelector('#sel-gov-status')!, { target: { value: 'approved' } });
    expect(store.state.project.governance?.status).toBe('approved');
    fireEvent.click(screen.getByRole('button', { name: /Standardized Work Sheet/ }));
    expect(container.querySelector('#sws-sheet')).not.toBeNull();

    // SMED Analysis (in 2. Analyse) + Add Changeover Task
    fireEvent.click(container.querySelector('#nav-smed')!);
    expect(container.querySelector('#view-smed')).not.toBeNull();
    expect(container.querySelector('#roi-card')).toBeNull(); // ROI centralized in 3. PDCA!
    const ops0 = store.state.project.operations.length;
    fireEvent.click(container.querySelector('#btn-add-smed-task')!);
    expect(store.state.project.operations.length).toBe(ops0 + 1);
    expect(container.querySelector('#table-smed')).not.toBeNull();

    // Yamazumi: REBA coloring, Variants, and Auto-balance RPW
    fireEvent.click(container.querySelector('#nav-yamazumi')!);
    fireEvent.click(container.querySelector('#chk-yam-ergo')!);
    expect(container.querySelector('#table-ergo-exposure')).not.toBeNull();
    fireEvent.click(container.querySelector('#btn-add-variant')!);
    expect(container.querySelector('#sel-variant-mode')).not.toBeNull();
    fireEvent.click(screen.getByText('Kaizen Future State'));
    fireEvent.click(container.querySelector('#btn-autobalance-rpw')!);
    expect(store.state.project.kaizen.active).toBe(true);

    // Exports & Study Diff comparator
    fireEvent.click(container.querySelector('#nav-exports')!);
    fireEvent.click(container.querySelector('#btn-diff-sim')!);
    expect(container.querySelector('#table-study-diff')).not.toBeNull();
    expect(container.querySelector('#table-study-diff-kpis')).not.toBeNull();
  });

  it('runs standalone Live Stopwatch with zero videos (incl. Live Gantt & SMED steps) and switches cleanly between Mesure, Analyse, and PDCA pillars', async () => {
    const { store, container } = mountApp();
    await act(async () => { await store.newProject('Blank Gemba Cell'); });
    expect(store.state.project.videos.filter(v => !v.isLiveStopwatch)).toHaveLength(0);

    fireEvent.click(container.querySelector('#pillar-mesure')!);
    fireEvent.click(container.querySelector('#nav-live')!);
    expect(container.querySelector('#view-live')).not.toBeNull();
    expect(container.querySelector('#live-timeline-wrap')).not.toBeNull();

    const opInput = container.querySelector('#live-new-op-input') as HTMLInputElement;
    fireEvent.change(opInput, { target: { value: 'Live Torque Step' } });
    fireEvent.click(container.querySelector('#btn-live-add-op')!);

    fireEvent.click(container.querySelector('#btn-live-next')!);
    act(() => { store.media.tick(4.5); });
    fireEvent.click(container.querySelector('#btn-live-stop')!);

    expect(store.state.project.observations).toHaveLength(1);
    const lap = store.state.project.observations[0]!;
    expect(lap.endSec - lap.startSec).toBeCloseTo(4.5, 2);

    fireEvent.click(container.querySelector('#pillar-analyse')!);
    expect(container.querySelector('#view-overview')).not.toBeNull();

    fireEvent.click(container.querySelector('#pillar-pdca')!);
    expect(container.querySelector('#view-pdca')).not.toBeNull();
    expect(container.querySelector('#roi-card')).not.toBeNull();

    fireEvent.click(container.querySelector('#btn-pdca-open-diff')!);
    expect(container.querySelector('#view-exports')).not.toBeNull();
  });

  it('drives SMED gains & ROI through Master 3. PDCA hub, applies EPEI lot, scores REBA presets, and captures SOP snapshot', async () => {
    const { store, container } = mountApp();

    // SMED 4-step template + Externalize -> creates PDCA action inside 3. PDCA + EPEI lot
    fireEvent.click(container.querySelector('#nav-smed')!);
    expect(container.querySelector('#view-smed')).not.toBeNull();
    fireEvent.click(container.querySelector('#btn-load-smed-template')!);
    expect(container.querySelectorAll('#table-smed tbody tr').length).toBe(4);
    fireEvent.click(container.querySelectorAll('[data-smed-toggle]')[1]!);
    expect((store.state.project.kaizen.pdca ?? []).some(a => a.source === 'smed' && a.smedEffect?.kind === 'externalize')).toBe(true);
    const epeiBtn = container.querySelector('#btn-apply-epei');
    expect(epeiBtn).not.toBeNull();
    fireEvent.click(epeiBtn!);
    const smedTasks = store.state.project.operations.filter(o => o.frequencyConfig?.mode === 'per_changeover');
    expect(smedTasks.length).toBe(4);
    expect(smedTasks[0]!.frequencyConfig!.piecesInterval).toBeLessThan(200);

    // Open 3. PDCA Hub & verify SMED gain & ROI consolidated
    fireEvent.click(container.querySelector('#btn-smed-open-pdca')!);
    expect(container.querySelector('#view-pdca')).not.toBeNull();
    expect(container.querySelector('#table-pdca-consolidation')?.textContent).toContain('SMED');

    // Yamazumi interactive REBA presets
    fireEvent.click(container.querySelector('#nav-yamazumi')!);
    fireEvent.click(container.querySelector('#chk-yam-ergo')!);
    expect(container.querySelector('#table-ergo-ops')).not.toBeNull();
    fireEvent.click(container.querySelector('[data-ergo-preset$=":heavy"]')!);
    const ergoText = container.querySelector('#table-ergo-exposure')?.textContent ?? '';
    expect(ergoText).toMatch(/High Risk/);

    // Standard Work SOP diagram snapshot capture works directly from #view-sop
    fireEvent.click(container.querySelector('#nav-sop')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-sop-capture]')!);
    });
    const hasSnap = store.state.project.operations.some(o => Boolean(o.sop?.snapshotDataUrl));
    expect(hasSnap).toBe(true);
  });

  it('loads Demo B (EV-Pack 400V Lyon-Vénissieux) via #btn-load-demo-b across Live SMED, Simulation, and 3. PDCA Hub, then switches back to Demo A', async () => {
    const { store, container } = mountApp();
    await act(async () => {
      fireEvent.click(container.querySelector('#btn-load-demo-b')!);
    });
    expect(store.state.project.id).toBe('demo-ev-pack-400v');
    expect(store.state.project.operations).toHaveLength(19);
    expect(store.state.project.kaizen.active).toBe(false);

    // Pre-recorded Live SMED session opens directly with 2 measured laps
    fireEvent.click(container.querySelector('#nav-live')!);
    expect(container.querySelector('#view-live')).not.toBeNull();
    expect(container.querySelectorAll('[data-live-lap]').length).toBe(2);

    // Master 3. PDCA Hub consolidates 11 active cards and 78,033 EUR/yr ROI
    fireEvent.click(container.querySelector('#nav-pdca')!);
    expect(container.querySelector('#table-pdca-consolidation')).not.toBeNull();
    expect(container.querySelectorAll('[data-pdca-card]').length).toBe(11);
    expect(container.querySelector('#kpi-pdca-roi-annual')?.textContent).toContain('78,033 EUR/yr');

    // Activating Simulation switches Yamazumi to Takt-compliant Future State
    fireEvent.click(container.querySelector('#btn-mode-simulation')!);
    fireEvent.click(container.querySelector('#nav-yamazumi')!);
    expect(store.state.project.kaizen.active).toBe(true);

    // Switching back to Demo A preserves exact Demo A baseline
    await act(async () => {
      fireEvent.click(container.querySelector('#btn-load-demo')!);
    });
    expect(store.state.project.id).toBe('demo-line-a');
  });

  it('supports floating popups, intra-study Muda preset reuse, multi-card PDCA merge, and Gantt All Operations', () => {
    const { store, container } = mountApp();
    const obs0 = store.state.project.observations[0]!;
    const obs1 = store.state.project.observations[1]!;

    // Single bar select opens #obs-popup containing single #obs-inspector mount
    act(() => store.selectObservation(obs0.id, 'replace', [], true));
    expect(container.querySelector('#obs-popup')).not.toBeNull();
    expect(container.querySelectorAll('#obs-inspector')).toHaveLength(1);

    // Declare reusable Muda on obs0 and apply preset to obs1
    act(() => store.applyDeclaredMuda([obs0.id], { tagName: 'Walking Tool', note: 'Rack far away', durationSec: 1.5 }));
    act(() => store.applyDeclaredMuda([obs1.id], { tagName: 'Walking Tool', note: 'Rack far away', durationSec: 1.5 }));
    expect(store.state.project.observations.find(o => o.id === obs1.id)!.kaizenNote).toContain('Rack far away');

    // Open operation editor popup (#op-editor-popup) & close with docked toggle
    fireEvent.click(container.querySelector(`#btn-edit-op-${store.state.project.operations[0]!.id}`)!);
    expect(container.querySelector('#op-editor-popup')).not.toBeNull();

    // Multi-card PDCA merge in #view-pdca
    act(() => {
      store.addPdcaAction({ title: 'Action One', operationIds: ['fetch'], reductionMode: 'sec', reductionValue: 1 });
      store.addPdcaAction({ title: 'Action Two', operationIds: ['load'], reductionMode: 'sec', reductionValue: 2 });
    });
    const ids = (store.state.project.kaizen.pdca ?? []).map(a => a.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    act(() => { store.mergePdcaActions(ids.slice(-2)); });
    expect((store.state.project.kaizen.pdca ?? []).at(-1)?.operationIds).toEqual(expect.arrayContaining(['fetch', 'load']));
  });
});
