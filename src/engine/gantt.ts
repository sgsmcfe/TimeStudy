import type { Observation, Project } from '../types/domain';
import { analyze, primaryOperator, primaryStation, referenceBaseSec, standardizeManualSec, validObservation, type Analysis } from './statistics';
import { computeOpKaizen, resolveOpMasking, OFF_STATION, UNASSIGNED } from './yamazumi';
import { isDecoupledByBuffer, topologicalSortOps } from './pert';
import { clamp, EPS } from './timeFormat';

export type GanttGroup = 'operator' | 'station' | 'operation' | 'combined';
export interface GanttItem { id: string; operationId: string; operatorId: string; stationId?: string; start: number; end: number; row: number; category: string; scope: string; machine: boolean; masked?: boolean; }
export interface GanttLane { key: string; label: string; items: GanttItem[]; rows: number; busySec: number; idleSec: number; spanStart: number; spanEnd: number; untimed?: boolean; }

/** Greedy interval partitioning: returns number of rows and assigns `row` to every item. */
export function packRows(items: { start: number; end: number; row: number }[]): number {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const rowEnds: number[] = [];
  for (const it of sorted) {
    let r = rowEnds.findIndex(e => it.start >= e - EPS);
    if (r < 0) { r = rowEnds.length; rowEnds.push(it.end); } else rowEnds[r] = Math.max(rowEnds[r]!, it.end);
    it.row = r;
  }
  return rowEnds.length;
}
export function mergedBusy(intervals: [number, number][]): number {
  if (!intervals.length) return 0;
  const s = [...intervals].sort((a, b) => a[0] - b[0]); let busy = 0; let [cs, ce] = s[0]!;
  for (let i = 1; i < s.length; i++) { const [a, b] = s[i]!; if (a <= ce + EPS) ce = Math.max(ce, b); else { busy += ce - cs; cs = a; ce = b; } }
  return busy + (ce - cs);
}

export function observedGantt(project: Project, o: { videoId?: string; group: GanttGroup; from?: number; to?: number; includeEmpty?: boolean }): GanttLane[] {
  const allVideos = !o.videoId || o.videoId === '__all';
  const opById = new Map(project.operations.map(x => [x.id, x]));
  const videoOffsets = new Map<string, number>();
  if (allVideos && project.videos.length > 1) {
    let acc = 0;
    for (const v of project.videos) {
      videoOffsets.set(v.id, acc);
      const maxEnd = Math.max(v.durationSec || 0, ...project.observations.filter(x => x.videoId === v.id).map(x => x.endSec));
      acc += maxEnd + 5;
    }
  }
  const obs = project.observations.filter(x => validObservation(x) && (allVideos || x.videoId === o.videoId));
  const opName = (id: string) => project.operations.find(x => x.id === id)?.name ?? id;
  const oprName = (id: string) => project.operators.find(x => x.id === id)?.name ?? id;
  const stName = (id?: string) => (id ? project.stations.find(x => x.id === id)?.name ?? id : 'Off-Station');
  const keyOf = (x: Observation) => o.group === 'operator' ? x.operatorId : o.group === 'station' ? x.stationId ?? OFF_STATION : o.group === 'operation' ? x.operationId : `${x.operatorId}|${x.stationId ?? OFF_STATION}`;
  const labelOf = (x: Observation) => o.group === 'operator' ? oprName(x.operatorId) : o.group === 'station' ? stName(x.stationId) : o.group === 'operation' ? opName(x.operationId) : `${oprName(x.operatorId)} @ ${stName(x.stationId)}`;
  const lanes = new Map<string, { label: string; items: GanttItem[] }>();
  if (o.includeEmpty) {
    if (o.group === 'operator') project.operators.forEach(op => lanes.set(op.id, { label: op.name, items: [] }));
    else if (o.group === 'station') [...project.stations].sort((a, b) => a.order - b.order).forEach(st => lanes.set(st.id, { label: st.name, items: [] }));
    else if (o.group === 'operation') [...project.operations].sort((a, b) => a.sequenceOrder - b.sequenceOrder).forEach(op => lanes.set(op.id, { label: op.name, items: [] }));
  }
  for (const x of obs) {
    const off = allVideos ? (videoOffsets.get(x.videoId) ?? 0) : 0;
    const s = x.startSec + off;
    const e = x.endSec + off;
    if ((o.from !== undefined && e < o.from) || (o.to !== undefined && s > o.to)) continue;
    const k = keyOf(x); if (!lanes.has(k)) lanes.set(k, { label: labelOf(x), items: [] });
    const op = opById.get(x.operationId);
    const isMaskedOnce = !!x.maskedOnce || !!x.maskedByMachineOpId;
    lanes.get(k)!.items.push({ id: x.id, operationId: x.operationId, operatorId: x.operatorId, stationId: x.stationId, start: s, end: e, row: 0, category: op?.category ?? 'VA', scope: op?.scope ?? 'cyclic', machine: op?.category === 'MACHINE', ...(isMaskedOnce ? { masked: true } : {}) });
  }
  const out = [...lanes.entries()].map(([key, l]) => {
    if (!l.items.length) {
      return { key, label: l.label, items: [], rows: 1, busySec: 0, idleSec: 0, spanStart: 0, spanEnd: 0, untimed: true };
    }
    const rows = packRows(l.items);
    const spanStart = Math.min(...l.items.map(i => i.start)); const spanEnd = Math.max(...l.items.map(i => i.end));
    const busy = mergedBusy(l.items.filter(i => !i.machine && !i.masked).map(i => [i.start, i.end] as [number, number]));
    return { key, label: l.label, items: l.items, rows, busySec: busy, idleSec: Math.max(0, spanEnd - spanStart - busy), spanStart, spanEnd };
  });
  return o.group === 'operation' && o.includeEmpty ? out : out.sort((a, b) => a.label.localeCompare(b.label));
}

export interface SwctItem {
  operationId: string; start: number; end: number; category: string; machine: boolean;
  masked?: boolean; shared?: boolean; waitSec?: number; waitForOpId?: string; decoupledByBuffer?: string; labelSuffix?: string;
}
export interface SwctLane { key: string; label: string; items: SwctItem[]; totalSec: number; offCycleSec: number; }
export interface SwctResult {
  lanes: SwctLane[]; taktSec: number; maxSec: number;
  totalWaitSec: number;
  decoupledEdges: { fromOpId: string; toOpId: string; bufferName: string }[];
}

/** Standard cycle: sequential manual work per lane; enforces PERT precedence blocking unless decoupled by a WIP buffer. */
export function standardGantt(project: Project, group: 'operator' | 'station', analysis: Analysis = analyze(project), opts?: { future?: boolean; includeEmpty?: boolean }): SwctResult {
  const future = !!opts?.future;
  const k = future ? project.kaizen : undefined;
  const lanes = new Map<string, SwctLane>();
  const clocks = new Map<string, number>();
  const sharedStationIds = new Set(project.stations.filter(s => (s.sharedOperatorIds?.length ?? 0) >= 2).map(s => s.id));
  const labelFor = (key: string) => {
    const base = key === UNASSIGNED ? 'Unassigned' : key === OFF_STATION ? 'Off-Station / Line Support' : group === 'operator' ? project.operators.find(o => o.id === key)?.name ?? key : project.stations.find(s => s.id === key)?.name ?? key;
    const par = group === 'station' && k ? Math.max(1, Math.floor(k.stationParallel?.[key] ?? 1)) : 1;
    const sharedTag = group === 'station' && sharedStationIds.has(key) ? ' ⇄' : '';
    return `${base}${sharedTag}${par > 1 ? ` (×${par})` : ''}`;
  };
  const get = (key: string) => { if (!lanes.has(key)) { lanes.set(key, { key, label: labelFor(key), items: [], totalSec: 0, offCycleSec: 0 }); clocks.set(key, 0); } return lanes.get(key)!; };
  if (group === 'operator') project.operators.forEach(o => get(o.id)); else project.stations.forEach(s => get(s.id));
  const prevManualStart = new Map<string, number>();
  const machineStart = new Map<string, number>();
  const opEnd = new Map<string, number>();
  const opById = new Map(project.operations.map(o => [o.id, o]));
  const decoupledEdges: { fromOpId: string; toOpId: string; bufferName: string }[] = [];
  let totalWaitSec = 0;

  const cyclicOrdered = topologicalSortOps(project.operations.filter(o => o.scope === 'cyclic')).order;
  const offCycleOps = project.operations.filter(o => o.scope === 'off_cycle').sort((a, b) => a.sequenceOrder - b.sequenceOrder);

  for (const op of [...cyclicOrdered, ...offCycleOps]) {
    if (k?.eliminateMuda && op.category === 'MUDA' && op.scope === 'cyclic') continue;
    let key = (group === 'operator' ? primaryOperator(project, op) : primaryStation(project, op)) || UNASSIGNED;
    if (group === 'station' && op.scope === 'off_cycle') key = OFF_STATION;
    if (k?.moves[op.id] && group === 'operator') key = k.moves[op.id]!;
    const lane = get(key);
    const stId = primaryStation(project, op);
    const par = k && stId ? Math.max(1, Math.floor(k.stationParallel?.[stId] ?? 1)) : 1;
    const isShared = !!stId && sharedStationIds.has(stId);
    if (op.scope === 'off_cycle') {
      const offDur = future ? computeOpKaizen(project, op, 'lrt', analysis, true).afterSec : standardizeManualSec(analysis.offCycle[op.id]?.unitSec ?? 0, op.category, project.methodology, op);
      lane.offCycleSec += offDur / par;
      continue;
    }
    const dur = (future ? computeOpKaizen(project, op, 'lrt', analysis, true).afterSec : referenceBaseSec(analysis.ops[op.id], op, project.methodology)) / par;
    const clock = clocks.get(key) ?? 0;

    // PERT precedence check: wait for all non-buffer-decoupled predecessors to finish
    let predReady = 0;
    let waitForOpId: string | undefined;
    let decoupledByBuffer: string | undefined;
    for (const pid of op.predecessorIds ?? []) {
      const predOp = opById.get(pid);
      if (!predOp) continue;
      const buf = isDecoupledByBuffer(project, predOp, op);
      if (buf) {
        decoupledByBuffer = buf.name;
        decoupledEdges.push({ fromOpId: pid, toOpId: op.id, bufferName: buf.name });
        continue;
      }
      const pEnd = opEnd.get(pid) ?? 0;
      if (pEnd > predReady + EPS) { predReady = pEnd; waitForOpId = pid; }
    }

    const mCfg = resolveOpMasking(project, op, future);
    if (op.category === 'MACHINE') {
      const start = Math.max(prevManualStart.get(key) ?? clock, predReady);
      machineStart.set(op.id, start);
      opEnd.set(op.id, start + dur);
      lane.items.push({ operationId: op.id, start, end: start + dur, category: 'MACHINE', machine: true, shared: isShared, ...(decoupledByBuffer ? { decoupledByBuffer } : {}) });
    } else if (mCfg && mCfg.ratio > EPS && machineStart.has(mCfg.machineOpId)) {
      const ratio = clamp(mCfg.ratio, 0, 1);
      const maskedDur = dur * ratio;
      const seqDur = dur * (1 - ratio);
      const mStart = Math.max(machineStart.get(mCfg.machineOpId)!, predReady);
      const freqSuffix = mCfg.everyK && mCfg.everyK > 1 ? `masked 1/${mCfg.everyK}` : ratio < 1 - EPS ? `masked ${Math.round(ratio * 100)}%` : 'masked';
      if (maskedDur > EPS) {
        lane.items.push({ operationId: op.id, start: mStart, end: mStart + maskedDur, category: op.category, machine: false, masked: true, shared: isShared, labelSuffix: freqSuffix, ...(decoupledByBuffer ? { decoupledByBuffer } : {}) });
      }
      if (seqDur > EPS) {
        const start = Math.max(clock, predReady);
        const waitSec = start > clock + EPS ? start - clock : 0;
        if (waitSec > 0) totalWaitSec += waitSec;
        lane.items.push({
          operationId: op.id, start, end: start + seqDur, category: op.category, machine: false, shared: isShared,
          ...(waitSec > 0 ? { waitSec, waitForOpId } : {}),
          ...(decoupledByBuffer ? { decoupledByBuffer } : {}),
        });
        prevManualStart.set(key, start);
        clocks.set(key, start + seqDur);
        opEnd.set(op.id, Math.max(mStart + maskedDur, start + seqDur));
      } else {
        opEnd.set(op.id, mStart + maskedDur);
        if (group === 'operator') clocks.set(key, Math.max(clock, mStart + maskedDur));
      }
    } else {
      const start = Math.max(clock, predReady);
      const waitSec = start > clock + EPS ? start - clock : 0;
      if (waitSec > 0) totalWaitSec += waitSec;
      opEnd.set(op.id, start + dur);
      lane.items.push({
        operationId: op.id, start, end: start + dur, category: op.category, machine: false, shared: isShared,
        ...(waitSec > 0 ? { waitSec, waitForOpId } : {}),
        ...(decoupledByBuffer ? { decoupledByBuffer } : {}),
      });
      prevManualStart.set(key, start);
      clocks.set(key, start + dur);
    }
  }
  const out = [...lanes.values()]
    .map(l => ({ ...l, totalSec: Math.max(0, ...l.items.map(i => i.end)) }))
    .filter(l => opts?.includeEmpty || l.items.length || l.offCycleSec > 0);
  return { lanes: out, taktSec: analysis.taktSec, maxSec: Math.max(0, ...out.map(l => l.totalSec)), totalWaitSec, decoupledEdges };
}
