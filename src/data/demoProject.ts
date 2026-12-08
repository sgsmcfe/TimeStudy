import type { LayoutBlock, Observation, Operation, Project } from '../types/domain';
import { BUILTIN_MUDA, defaultKaizen, defaultLrt, defaultTakt } from './defaults';
import { SCHEMA_VERSION } from '../types/domain';

export const DEMO_A_PROJECT_ID = 'demo-line-a';
export const DEMO_VIDEO_ID = 'demo-video';
export const DEMO_CYCLE_SEC = 36;
export const DEMO_CYCLES = 15;
export const DEMO_DURATION_SEC = DEMO_CYCLES * DEMO_CYCLE_SEC + 20;

export { buildDemoProjectB, DEMO_B_PROJECT_ID, DEMO_B_VIDEO_ID, DEMO_B_LIVE_ID } from './demoEvPack';

/** Deterministic PRNG so the demo (and its tests) are 100% reproducible. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface Spike { op: string; cycle: number; extra: number; muda?: string }
const SPIKES: Spike[] = [
  { op: 'torque', cycle: 3, extra: 4.6, muda: 'muda-motion' }, { op: 'torque', cycle: 7, extra: 5.4, muda: 'muda-motion' },
  { op: 'torque', cycle: 11, extra: 3.1, muda: 'muda-motion' }, { op: 'torque', cycle: 13, extra: 4.0 },
  { op: 'load', cycle: 4, extra: 1.9, muda: 'muda-waiting' }, { op: 'load', cycle: 9, extra: 2.4 },
  { op: 'functional', cycle: 6, extra: 3.5, muda: 'muda-waiting' }, { op: 'fetch', cycle: 5, extra: 1.8, muda: 'muda-transport' },
];

export function buildDemoProject(): Project {
  const rnd = mulberry32(42);
  const stations = [
    { id: 'st1', name: 'St 1 · Frame Prep', code: 'ST1', color: '#0369a1', order: 1 }, { id: 'st2', name: 'St 2 · Torque', code: 'ST2', color: '#0f766e', order: 2 },
    { id: 'st3', name: 'St 3 · Test', code: 'ST3', color: '#1d4ed8', order: 3 }, { id: 'st4', name: 'St 4 · Pack', code: 'ST4', color: '#b45309', order: 4 },
  ];
  const locations = [
    { id: 'loc-rack', name: 'Component Rack A', code: 'RACK-A', kind: 'rack' as const, isOffProcess: false, color: '#b45309' },
    { id: 'loc-tools', name: 'Tool Board', code: 'TOOLS', kind: 'tool_board' as const, isOffProcess: false, color: '#4d7c0f' },
    { id: 'loc-qc', name: 'QC Table', code: 'QC', kind: 'qc' as const, isOffProcess: false, color: '#be185d' },
    { id: 'loc-super', name: 'Supermarket', code: 'SUPER', kind: 'supermarket' as const, isOffProcess: true, color: '#6d28d9' },
  ];
  const operators = [
    { id: 'op1', name: 'Operator 1', code: 'OP1', color: '#1746a2', role: 'line' as const, defaultStationId: 'st1' },
    { id: 'op2', name: 'Operator 2', code: 'OP2', color: '#c81e1e', role: 'line' as const, defaultStationId: 'st2' },
    { id: 'op3', name: 'Operator 3', code: 'OP3', color: '#0d7f4d', role: 'line' as const, defaultStationId: 'st3' },
  ];
  const mk = (id: string, order: number, name: string, category: Operation['category'], st: string, operator: string, extra: Partial<Operation> = {}): Operation => ({
    id, sequenceOrder: order, name, code: `E${order}`, scope: 'cyclic', category, defaultStationId: st, defaultOperatorId: operator,
    batchMode: 'one_piece', defaultBatchSize: 1, defaultMudaTagIds: [], kaizenNote: '', ...extra,
  });
  const operations: Operation[] = [
    mk('fetch', 1, 'Fetch frame from rack', 'NNVA', 'st1', 'op1', { defaultLocationId: 'loc-rack' }),
    mk('load', 2, 'Load & clamp frame', 'VA', 'st1', 'op1'),
    mk('seal', 3, 'Apply sealant', 'VA', 'st1', 'op1'),
    mk('position', 4, 'Position housing', 'VA', 'st2', 'op2'),
    mk('torque', 5, 'Torque 4 housing bolts', 'VA', 'st2', 'op2', { kaizenNote: 'Shadow board for the torque wrench at St 2 (operators lose 3-5 s searching).' }),
    mk('leak', 6, 'Automatic leak test', 'MACHINE', 'st2', 'op2'),
    mk('reload', 7, 'Reload fastener tray', 'NNVA', 'st2', 'op2'),
    mk('inspect', 8, 'Visual inspection', 'NNVA', 'st3', 'op3', { defaultLocationId: 'loc-qc' }),
    mk('functional', 9, 'Functional test', 'VA', 'st3', 'op3'),
    mk('retighten', 10, 'Re-tighten loose cover', 'MUDA', 'st3', 'op3', { defaultMudaTagIds: ['muda-defects'], kaizenNote: 'Root-cause the cover fit with supplier (poka-yoke on clip).' }),
    mk('pack', 11, 'Pack & label (batch of 4)', 'VA', 'st4', 'op3', { batchMode: 'batch', defaultBatchSize: 4 }),
    {
      id: 'restock', sequenceOrder: 12, name: 'Restock fastener bins', code: 'OFF1', scope: 'off_cycle', category: 'NNVA', defaultStationId: undefined, defaultOperatorId: 'op2', defaultLocationId: 'loc-super',
      batchMode: 'periodic', defaultBatchSize: 1, frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 50, timeIntervalSec: 28800, manualDurationSec: 120, originStationId: 'st2' },
      defaultMudaTagIds: ['muda-transport'], kaizenNote: 'Move restock to a Water Spider on a milk-run.',
    },
    {
      id: 'swap', sequenceOrder: 13, name: 'Swap sealant cartridge', code: 'OFF2', scope: 'off_cycle', category: 'NNVA', defaultStationId: undefined, defaultOperatorId: 'op1', defaultLocationId: 'loc-tools',
      batchMode: 'periodic', defaultBatchSize: 1, frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 25, timeIntervalSec: 28800, originStationId: 'st1' }, defaultMudaTagIds: [], kaizenNote: '',
    },
    {
      id: 'audit5s', sequenceOrder: 14, name: 'Shift 5S line audit', code: 'OFF3', scope: 'off_cycle', category: 'NNVA', defaultStationId: undefined, defaultOperatorId: 'op3', defaultLocationId: 'loc-tools',
      batchMode: 'periodic', defaultBatchSize: 1, frequencyConfig: { mode: 'per_time_interval', piecesInterval: 1, timeIntervalSec: 28800, manualDurationSec: 600, originStationId: 'st3' }, defaultMudaTagIds: [], kaizenNote: '',
    },
  ];
  const LRT: Record<string, number> = { fetch: 4.0, load: 8.2, seal: 6.0, position: 6.0, torque: 15.6, leak: 10.0, reload: 4.4, inspect: 5.5, functional: 9.0, retighten: 2.0, pack: 28.0 };
  const observations: Observation[] = [];
  const add = (opId: string, operatorId: string, stationId: string, locationId: string | undefined, k: number, start: number, dur: number, extra?: Partial<Observation>) => {
    observations.push({ id: `obs-${opId}-${k}`, videoId: DEMO_VIDEO_ID, operationId: opId, operatorId, stationId, locationId, startSec: +start.toFixed(2), endSec: +(start + dur).toFixed(2), batchMode: 'one_piece', batchSize: 1, mudaTagIds: [], kaizenNote: '', excluded: false, cycleIndex: k, ...extra });
    return +(start + dur).toFixed(2);
  };
  const dur = (op: string, k: number) => {
    const spike = SPIKES.find(s => s.op === op && s.cycle === k);
    return { d: LRT[op]! * (1 + (rnd() - 0.5) * 0.06) + (spike?.extra ?? 0), muda: spike?.muda ? [spike.muda] : [] };
  };
  for (let k = 0; k < DEMO_CYCLES; k++) {
    const base = k * DEMO_CYCLE_SEC + 1;
    let t = base;
    for (const [opId, st, loc] of [['fetch', 'st1', 'loc-rack'], ['load', 'st1', undefined], ['seal', 'st1', undefined]] as const) {
      const { d, muda } = dur(opId, k); t = add(opId, 'op1', st, loc, k, t, d, { mudaTagIds: muda }) + 0.2;
    }
    if (k === 5 || k === 12) add('swap', 'op1', 'st1', 'loc-tools', k, base + 24, 11 + (rnd() - 0.5) * 0.3);
    t = base;
    { const { d, muda } = dur('position', k); t = add('position', 'op2', 'st2', undefined, k, t, d, { mudaTagIds: muda }) + 0.2; }
    { const { d, muda } = dur('torque', k); t = add('torque', 'op2', 'st2', undefined, k, t, d, { mudaTagIds: muda }); }
    { const { d } = dur('leak', k); add('leak', 'op2', 'st2', undefined, k, t, d); }
    { const { d, muda } = dur('reload', k); add('reload', 'op2', 'st2', undefined, k, t + 0.2, d, { mudaTagIds: muda }); }
    t = base;
    for (const [opId, st, loc] of [['inspect', 'st3', 'loc-qc'], ['functional', 'st3', undefined], ['retighten', 'st3', undefined]] as const) {
      const { d, muda } = dur(opId, k); t = add(opId, 'op3', st, loc, k, t, d, { mudaTagIds: opId === 'retighten' ? ['muda-defects'] : muda }) + 0.2;
    }
    if ((k + 1) % 4 === 0) { const { d } = dur('pack', k); add('pack', 'op3', 'st4', undefined, k, t, d, { batchMode: 'batch', batchSize: 4 }); }
  }
  const blk = (id: string, type: LayoutBlock['type'], refId: string | undefined, label: string, x: number, y: number, width: number, height: number, accessSide: LayoutBlock['accessSide'], color: string): LayoutBlock => ({ id, type, refId, label, x, y, width, height, accessSide, color });
  const blocks: LayoutBlock[] = [
    blk('b-st1', 'station', 'st1', 'St 1', 4, 4, 8, 6, 'bottom', '#0369a1'), blk('b-st2', 'station', 'st2', 'St 2', 18, 4, 8, 6, 'bottom', '#0f766e'),
    blk('b-st3', 'station', 'st3', 'St 3', 32, 4, 8, 6, 'bottom', '#1d4ed8'), blk('b-st4', 'station', 'st4', 'St 4', 46, 4, 8, 6, 'bottom', '#b45309'),
    blk('b-conv', 'obstacle', undefined, 'Conveyor', 14, 14, 32, 3, 'center', '#57534e'),
    blk('b-rack', 'location', 'loc-rack', 'Rack A', 4, 28, 8, 4, 'top', '#b45309'), blk('b-tools', 'location', 'loc-tools', 'Tool Board', 18, 28, 8, 4, 'top', '#4d7c0f'),
    blk('b-qc', 'location', 'loc-qc', 'QC Table', 32, 28, 8, 4, 'top', '#be185d'), blk('b-super', 'location', 'loc-super', 'Supermarket', 48, 28, 10, 4, 'top', '#6d28d9'),
  ];
  return {
    id: DEMO_A_PROJECT_ID, name: 'Demo A · Assembly Line A', description: 'Realistic pre-loaded study: 3 operators, 4 stations, 15 cycles, batch + off-cycle tasks, Muda spikes (2 intentionally untagged), WIP buffers and a 25 cm grid layout.',
    schemaVersion: SCHEMA_VERSION,
    videos: [{ id: DEMO_VIDEO_ID, name: 'Line A — synthetic demo video', durationSec: DEMO_DURATION_SEC, fileName: 'synthetic-demo', isSyntheticDemo: true }],
    stations, locations, operators, operations, observations,
    buffers: [
      { id: 'buf1', name: 'Buffer St1→St2', afterOperationId: 'seal', fromStationId: 'st1', toStationId: 'st2', wipMin: 4, wipAvg: 8, wipMax: 12, maxCapacity: 12, transferBatchSize: 1, note: 'Frames on roller lane' },
      { id: 'buf2', name: 'Buffer St2→St3', afterOperationId: 'reload', fromStationId: 'st2', toStationId: 'st3', wipMin: 2, wipAvg: 6, wipMax: 14, maxCapacity: 12, transferBatchSize: 1, note: 'Overflows at peaks' },
      { id: 'buf3', name: 'Buffer St3→St4', afterOperationId: 'retighten', fromStationId: 'st3', toStationId: 'st4', wipMin: 0, wipAvg: 3, wipMax: 4, maxCapacity: 8, transferBatchSize: 4, note: 'Waits for a batch of 4' },
    ],
    mudaTags: BUILTIN_MUDA.map(m => ({ ...m })),
    layout: { unitSystem: 'metric_25cm', gridCols: 60, gridRows: 36, blocks },
    takt: { ...defaultTakt(), mode: 'direct', taktSeconds: 25, customerDemand: 12000, demandPeriod: 'week' }, lrt: defaultLrt(), timeUnit: 'sec', kaizen: defaultKaizen(), updatedAt: Date.now(),
  };
}
