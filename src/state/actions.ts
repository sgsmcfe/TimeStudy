import type { Observation, Operation, Operator, Project, Station, Location, WipBuffer, LayoutBlock, MudaTag, FrequencyConfig } from '../types/domain';
import { uid } from '../data/defaults';
import { safe, clamp } from '../engine/timeFormat';

export interface OpenCapture { operationId: string; startSec: number; operatorId: string; stationId?: string; locationId?: string; batchMode: Observation['batchMode']; batchSize: number; }

export type CaptureScope = 'all' | 'time_study' | 'smed';

export const isSmedOp = (o: Operation): boolean =>
  o.scope === 'off_cycle' && (o.frequencyConfig?.mode === 'per_changeover' || o.smedType !== undefined);

export const touch = (p: Project): Project => ({ ...p, updatedAt: Date.now() });

export const cyclicOps = (p: Project) => p.operations.filter(o => o.scope === 'cyclic').sort((a, b) => a.sequenceOrder - b.sequenceOrder);
export const sortedOps = (p: Project) => [...p.operations].sort((a, b) => a.sequenceOrder - b.sequenceOrder);

/** Cyclic operations assigned to a given operator (falls back to all cyclic ops if none are explicitly assigned). */
export function cyclicOpsForOperator(p: Project, operatorId?: string): Operation[] {
  const all = cyclicOps(p);
  if (!operatorId) return all;
  const mine = all.filter(o => o.defaultOperatorId === operatorId);
  return mine.length ? mine : all;
}

/** All operations (cyclic + off-cycle) belonging to a given operator, or all if none assigned. */
export function opsForOperator(p: Project, operatorId?: string): Operation[] {
  const all = sortedOps(p);
  if (!operatorId) return all;
  const mine = all.filter(o => o.defaultOperatorId === operatorId);
  return mine.length ? mine : all;
}

/** Filter operations for Phase 1 / Live timeline and pads by CaptureScope and optional operator filter. */
export function captureOps(p: Project, scope: CaptureScope, operatorId?: string, filterByOp = false): Operation[] {
  const base = filterByOp ? opsForOperator(p, operatorId) : sortedOps(p);
  if (scope === 'smed') {
    const allSmed = sortedOps(p).filter(isSmedOp);
    if (!filterByOp || !operatorId) return allSmed;
    const mine = allSmed.filter(o => o.defaultOperatorId === operatorId);
    return mine.length ? mine : allSmed;
  }
  if (scope === 'time_study') return base.filter(o => !isSmedOp(o));
  return base;
}

export function nextCyclicOp(p: Project, opId: string, operatorId?: string): { op: Operation; wrapped: boolean } | undefined {
  const ops = cyclicOpsForOperator(p, operatorId);
  if (ops.length === 0) return undefined;
  const i = ops.findIndex(o => o.id === opId);
  if (i < 0) return { op: ops[0]!, wrapped: false };
  const j = (i + 1) % ops.length;
  return { op: ops[j]!, wrapped: j === 0 };
}

/** Unified next-step resolver for Auto-Chain across both Time Study (cyclic) and SMED changeover steps. */
export function nextCaptureOp(
  p: Project,
  opId: string | undefined,
  scope: CaptureScope,
  operatorId?: string,
  filterByOp = !!operatorId,
): { op: Operation; wrapped: boolean } | undefined {
  const cur = opId ? p.operations.find(o => o.id === opId) : undefined;
  const smedList = captureOps(p, 'smed', operatorId, filterByOp);
  if (scope === 'smed' || (scope === 'all' && cur && isSmedOp(cur))) {
    if (!smedList.length) return undefined;
    if (!opId) return { op: smedList[0]!, wrapped: false };
    const i = smedList.findIndex(o => o.id === opId);
    if (i < 0) return { op: smedList[0]!, wrapped: false };
    const j = (i + 1) % smedList.length;
    return { op: smedList[j]!, wrapped: j === 0 };
  }
  const opFilter = filterByOp ? operatorId : undefined;
  const cyc = opId ? nextCyclicOp(p, opId, opFilter) : undefined;
  if (cyc) return cyc;
  const cycAll = cyclicOpsForOperator(p, opFilter);
  if (cycAll.length) return { op: cycAll[0]!, wrapped: false };
  if (scope === 'all' && smedList.length) return { op: smedList[0]!, wrapped: false };
  return undefined;
}

/** Build an observation from an open capture + stop time. Returns undefined for a zero/negative-length capture. */
export function finishCapture(p: Project, c: OpenCapture, endSec: number, videoId: string): Observation | undefined {
  const start = safe(c.startSec); const end = safe(endSec);
  if (end <= start) return undefined;
  const op = p.operations.find(o => o.id === c.operationId);
  const cycleIndex = op?.scope === 'cyclic'
    ? p.observations.filter(o => o.operationId === c.operationId && o.videoId === videoId && o.operatorId === c.operatorId).length : undefined;
  return {
    id: uid('obs'), videoId, operationId: c.operationId, operatorId: c.operatorId, stationId: c.stationId, locationId: c.locationId,
    startSec: start, endSec: end, batchMode: c.batchMode, batchSize: Math.max(1, c.batchSize), mudaTagIds: [...(op?.defaultMudaTagIds ?? [])],
    kaizenNote: '', excluded: false, cycleIndex,
  };
}

export const addObservation = (p: Project, o: Observation): Project => touch({ ...p, observations: [...p.observations, o] });
export const updateObservation = (p: Project, id: string, patch: Partial<Observation>): Project =>
  touch({ ...p, observations: p.observations.map(o => (o.id === id ? normalizeObs({ ...o, ...patch }) : o)) });
export const deleteObservation = (p: Project, id: string): Project => touch({ ...p, observations: p.observations.filter(o => o.id !== id) });

export function normalizeObs(o: Observation): Observation {
  const s = Math.max(0, safe(o.startSec)); const e = Math.max(s, safe(o.endSec));
  return { ...o, startSec: s, endSec: e, batchSize: Math.max(1, Math.round(safe(o.batchSize, 1))) };
}

export function splitObservation(p: Project, id: string, at: number): Project {
  const o = p.observations.find(x => x.id === id);
  if (!o || at <= o.startSec || at >= o.endSec) return p;
  const a: Observation = { ...o, endSec: at }; const b: Observation = { ...o, id: uid('obs'), startSec: at };
  return touch({ ...p, observations: p.observations.flatMap(x => (x.id === id ? [a, b] : [x])) });
}

export function addOperation(p: Project, partial: Partial<Operation> = {}): { project: Project; op: Operation } {
  const max = p.operations.reduce((m, o) => Math.max(m, o.sequenceOrder), 0);
  const op: Operation = {
    id: uid('op'), sequenceOrder: max + 1, name: partial.name?.trim() || `Operation ${p.operations.length + 1}`, code: partial.code ?? `OP${p.operations.length + 1}`,
    scope: 'cyclic', category: 'VA', batchMode: 'one_piece', defaultBatchSize: 1, defaultMudaTagIds: [], kaizenNote: '', ...partial,
  };
  if (op.scope === 'off_cycle' && !op.frequencyConfig) op.frequencyConfig = defaultFrequency();
  return { project: touch({ ...p, operations: [...p.operations, op] }), op };
}
export const defaultFrequency = (): FrequencyConfig => ({ mode: 'every_x_pieces', piecesInterval: 50, timeIntervalSec: 600 });

export const updateOperation = (p: Project, id: string, patch: Partial<Operation>): Project =>
  touch({ ...p, operations: p.operations.map(o => (o.id === id ? { ...o, ...patch, id: o.id } : o)) });

export function deleteOperation(p: Project, id: string): Project {
  const k = {
    ...p.kaizen,
    moves: { ...p.kaizen.moves },
    targetTimes: { ...p.kaizen.targetTimes },
    reductionPct: { ...(p.kaizen.reductionPct ?? {}) },
    splits: { ...(p.kaizen.splits ?? {}) },
    maskedOverrides: { ...(p.kaizen.maskedOverrides ?? {}) },
    pdca: (p.kaizen.pdca ?? []).map(a =>
      a.operationIds.includes(id)
        ? { ...a, operationIds: a.operationIds.filter(x => x !== id) }
        : a,
    ),
  };
  delete k.moves[id];
  delete k.targetTimes[id];
  delete k.reductionPct[id];
  delete k.splits[id];
  delete k.maskedOverrides[id];
  return touch({
    ...p,
    operations: p.operations
      .filter(o => o.id !== id)
      .map(o => ({
        ...o,
        predecessorIds: o.predecessorIds?.filter(pid => pid !== id),
        maskedByMachineOpId: o.maskedByMachineOpId === id ? undefined : o.maskedByMachineOpId,
      })),
    observations: p.observations
      .filter(o => o.operationId !== id)
      .map(o => (o.maskedByMachineOpId === id ? { ...o, maskedByMachineOpId: undefined } : o)),
    buffers: p.buffers.map(b => (b.afterOperationId === id ? { ...b, afterOperationId: undefined } : b)),
    kaizen: k,
  });
}

export function batchUpdateObservations(p: Project, ids: string[], patch: Partial<Observation>): Project {
  if (!ids.length) return p;
  const set = new Set(ids);
  return touch({
    ...p,
    observations: p.observations.map(o => (set.has(o.id) ? normalizeObs({ ...o, ...patch, id: o.id }) : o)),
  });
}

export function shiftObservations(p: Project, ids: string[], deltaSec: number): Project {
  if (!ids.length || !Number.isFinite(deltaSec) || Math.abs(deltaSec) < 0.001) return p;
  const set = new Set(ids);
  return touch({
    ...p,
    observations: p.observations.map(o => {
      if (!set.has(o.id)) return o;
      const dur = Math.max(0.05, o.endSec - o.startSec);
      const startSec = Math.max(0, +(o.startSec + deltaSec).toFixed(3));
      const endSec = +(startSec + dur).toFixed(3);
      return normalizeObs({ ...o, startSec, endSec });
    }),
  });
}

export function moveOperationOrder(p: Project, id: string, dir: -1 | 1): Project {
  const ops = sortedOps(p); const i = ops.findIndex(o => o.id === id); const j = i + dir;
  if (i < 0 || j < 0 || j >= ops.length) return p;
  const a = ops[i]!; const b = ops[j]!;
  return touch({ ...p, operations: p.operations.map(o => (o.id === a.id ? { ...o, sequenceOrder: b.sequenceOrder } : o.id === b.id ? { ...o, sequenceOrder: a.sequenceOrder } : o)) });
}

const palette = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#dc2626', '#4d7c0f', '#be185d'];
export const pickColor = (i: number) => palette[((i % palette.length) + palette.length) % palette.length]!;

export function addOperator(p: Project, name: string, role: Operator['role'] = 'line'): { project: Project; item: Operator } {
  const item: Operator = { id: uid('opr'), name: name.trim() || `Operator ${p.operators.length + 1}`, code: `O${p.operators.length + 1}`, color: pickColor(p.operators.length), role };
  return { project: touch({ ...p, operators: [...p.operators, item] }), item };
}
export function addStation(p: Project, name: string): { project: Project; item: Station } {
  const item: Station = { id: uid('st'), name: name.trim() || `Station ${p.stations.length + 1}`, code: `S${p.stations.length + 1}`, color: pickColor(p.stations.length + 3), order: p.stations.length + 1 };
  return { project: touch({ ...p, stations: [...p.stations, item] }), item };
}
export function addLocation(p: Project, name: string, kind: Location['kind'] = 'rack', isOffProcess = false): { project: Project; item: Location } {
  const item: Location = { id: uid('loc'), name: name.trim() || `Location ${p.locations.length + 1}`, code: `L${p.locations.length + 1}`, kind, isOffProcess, color: '#7c3aed' };
  return { project: touch({ ...p, locations: [...p.locations, item] }), item };
}
export function addMudaTag(p: Project, name: string): { project: Project; item: MudaTag } {
  const item: MudaTag = { id: uid('muda'), name: name.trim() || 'Custom Muda', color: pickColor(p.mudaTags.length), builtin: false };
  return { project: touch({ ...p, mudaTags: [...p.mudaTags, item] }), item };
}

export function removeStation(p: Project, id: string): Project {
  return touch({
    ...p, stations: p.stations.filter(s => s.id !== id),
    operations: p.operations.map(o => (o.defaultStationId === id ? { ...o, defaultStationId: undefined } : o)),
    observations: p.observations.map(o => (o.stationId === id ? { ...o, stationId: undefined } : o)),
    operators: p.operators.map(o => (o.defaultStationId === id ? { ...o, defaultStationId: undefined } : o)),
    layout: { ...p.layout, blocks: p.layout.blocks.filter(b => !(b.type === 'station' && b.refId === id)) },
  });
}
export function removeLocation(p: Project, id: string): Project {
  return touch({
    ...p, locations: p.locations.filter(s => s.id !== id),
    operations: p.operations.map(o => (o.defaultLocationId === id ? { ...o, defaultLocationId: undefined } : o)),
    observations: p.observations.map(o => (o.locationId === id ? { ...o, locationId: undefined } : o)),
    layout: { ...p.layout, blocks: p.layout.blocks.filter(b => !(b.type === 'location' && b.refId === id)) },
  });
}
export function removeOperator(p: Project, id: string): Project {
  if (p.operators.length <= 1) return p;
  const fallback = p.operators.find(o => o.id !== id)!.id;
  return touch({ ...p, operators: p.operators.filter(o => o.id !== id), observations: p.observations.map(o => (o.operatorId === id ? { ...o, operatorId: fallback } : o)),
    operations: p.operations.map(o => (o.defaultOperatorId === id ? { ...o, defaultOperatorId: undefined } : o)) });
}

export function addBuffer(p: Project): { project: Project; item: WipBuffer } {
  const item: WipBuffer = { id: uid('buf'), name: `Buffer ${p.buffers.length + 1}`, wipMin: 0, wipAvg: 1, wipMax: 2, maxCapacity: 5, transferBatchSize: 1, note: '' };
  return { project: touch({ ...p, buffers: [...p.buffers, item] }), item };
}
export const updateBuffer = (p: Project, id: string, patch: Partial<WipBuffer>): Project => touch({ ...p, buffers: p.buffers.map(b => (b.id === id ? { ...b, ...patch, id } : b)) });
export const deleteBuffer = (p: Project, id: string): Project => touch({ ...p, buffers: p.buffers.filter(b => b.id !== id) });

export function upsertBlock(p: Project, b: LayoutBlock): Project {
  const w = Math.max(1, Math.round(b.width)); const h = Math.max(1, Math.round(b.height));
  const nb = { ...b, width: Math.min(w, p.layout.gridCols), height: Math.min(h, p.layout.gridRows) };
  nb.x = clamp(Math.round(nb.x), 0, Math.max(0, p.layout.gridCols - nb.width)); nb.y = clamp(Math.round(nb.y), 0, Math.max(0, p.layout.gridRows - nb.height));
  const exists = p.layout.blocks.some(x => x.id === b.id);
  return touch({ ...p, layout: { ...p.layout, blocks: exists ? p.layout.blocks.map(x => (x.id === b.id ? nb : x)) : [...p.layout.blocks, nb] } });
}
export const deleteBlock = (p: Project, id: string): Project => touch({ ...p, layout: { ...p.layout, blocks: p.layout.blocks.filter(b => b.id !== id) } });

/** Parse "name;frequency;..." style CSV pasted by users into off-cycle operations. */
export function parseOffCycleCsv(text: string): { name: string; every: number; durationSec: number }[] {
  const out: { name: string; every: number; durationSec: number }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(/[;,\t]/).map(s => s.trim());
    if (cells.length < 3) continue;
    const every = Number(cells[1]); const dur = Number(cells[2]);
    if (!cells[0] || !Number.isFinite(every) || !Number.isFinite(dur) || every <= 0 || dur < 0) continue;
    out.push({ name: cells[0], every, durationSec: dur });
  }
  return out;
}
