import type { Observation, Project } from '../types/domain';
import { analyze, primaryOperator, primaryStation, validObservation, type Analysis } from './statistics';
import { OFF_STATION, UNASSIGNED } from './yamazumi';
import { EPS } from './timeFormat';

export type GanttGroup = 'operator' | 'station' | 'combined';
export interface GanttItem { id: string; operationId: string; operatorId: string; stationId?: string; start: number; end: number; row: number; category: string; scope: string; machine: boolean; }
export interface GanttLane { key: string; label: string; items: GanttItem[]; rows: number; busySec: number; idleSec: number; spanStart: number; spanEnd: number; }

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

export function observedGantt(project: Project, o: { videoId?: string; group: GanttGroup; from?: number; to?: number }): GanttLane[] {
  const opById = new Map(project.operations.map(x => [x.id, x]));
  const obs = project.observations.filter(x => validObservation(x) && (!o.videoId || x.videoId === o.videoId)
    && (o.from === undefined || x.endSec >= o.from) && (o.to === undefined || x.startSec <= o.to));
  const opName = (id: string) => project.operators.find(x => x.id === id)?.name ?? id;
  const stName = (id?: string) => (id ? project.stations.find(x => x.id === id)?.name ?? id : 'Off-Station');
  const keyOf = (x: Observation) => o.group === 'operator' ? x.operatorId : o.group === 'station' ? x.stationId ?? OFF_STATION : `${x.operatorId}|${x.stationId ?? OFF_STATION}`;
  const labelOf = (x: Observation) => o.group === 'operator' ? opName(x.operatorId) : o.group === 'station' ? stName(x.stationId) : `${opName(x.operatorId)} @ ${stName(x.stationId)}`;
  const lanes = new Map<string, { label: string; items: GanttItem[] }>();
  for (const x of obs) {
    const k = keyOf(x); if (!lanes.has(k)) lanes.set(k, { label: labelOf(x), items: [] });
    const op = opById.get(x.operationId);
    lanes.get(k)!.items.push({ id: x.id, operationId: x.operationId, operatorId: x.operatorId, stationId: x.stationId, start: x.startSec, end: x.endSec, row: 0, category: op?.category ?? 'VA', scope: op?.scope ?? 'cyclic', machine: op?.category === 'MACHINE' });
  }
  return [...lanes.entries()].map(([key, l]) => {
    const rows = packRows(l.items);
    const spanStart = Math.min(...l.items.map(i => i.start)); const spanEnd = Math.max(...l.items.map(i => i.end));
    const busy = mergedBusy(l.items.filter(i => !i.machine).map(i => [i.start, i.end] as [number, number]));
    return { key, label: l.label, items: l.items, rows, busySec: busy, idleSec: Math.max(0, spanEnd - spanStart - busy), spanStart, spanEnd };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

export interface SwctLane { key: string; label: string; items: { operationId: string; start: number; end: number; category: string; machine: boolean }[]; totalSec: number; offCycleSec: number; }
export interface SwctResult { lanes: SwctLane[]; taktSec: number; maxSec: number; }

/** Standard cycle: sequential manual work per lane; machine time starts with the previous manual step and is masked. */
export function standardGantt(project: Project, group: 'operator' | 'station', analysis: Analysis = analyze(project)): SwctResult {
  const lanes = new Map<string, SwctLane>();
  const clocks = new Map<string, number>();
  const labelFor = (k: string) => k === UNASSIGNED ? 'Unassigned' : k === OFF_STATION ? 'Off-Station / Line Support' : group === 'operator' ? project.operators.find(o => o.id === k)?.name ?? k : project.stations.find(s => s.id === k)?.name ?? k;
  const get = (k: string) => { if (!lanes.has(k)) { lanes.set(k, { key: k, label: labelFor(k), items: [], totalSec: 0, offCycleSec: 0 }); clocks.set(k, 0); } return lanes.get(k)!; };
  if (group === 'operator') project.operators.forEach(o => get(o.id)); else project.stations.forEach(s => get(s.id));
  const prevManualStart = new Map<string, number>();
  for (const op of [...project.operations].sort((a, b) => a.sequenceOrder - b.sequenceOrder)) {
    let key = (group === 'operator' ? primaryOperator(project, op) : primaryStation(project, op)) || UNASSIGNED;
    if (group === 'station' && op.scope === 'off_cycle') key = OFF_STATION;
    const lane = get(key);
    if (op.scope === 'off_cycle') { lane.offCycleSec += analysis.offCycle[op.id]?.unitSec ?? 0; continue; }
    const dur = analysis.ops[op.id]?.lrt ?? 0; const clock = clocks.get(key) ?? 0;
    if (op.category === 'MACHINE') {
      const start = prevManualStart.get(key) ?? clock;
      lane.items.push({ operationId: op.id, start, end: start + dur, category: 'MACHINE', machine: true });
    } else {
      lane.items.push({ operationId: op.id, start: clock, end: clock + dur, category: op.category, machine: false });
      prevManualStart.set(key, clock); clocks.set(key, clock + dur);
    }
  }
  const out = [...lanes.values()].map(l => ({ ...l, totalSec: Math.max(0, ...l.items.map(i => i.end)) })).filter(l => l.items.length || l.offCycleSec > 0);
  return { lanes: out, taktSec: analysis.taktSec, maxSec: Math.max(0, ...out.map(l => l.totalSec)) };
}
