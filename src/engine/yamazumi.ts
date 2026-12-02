import type { Category, KaizenState, Project } from '../types/domain';
import { analyze, primaryOperator, primaryStation, type Analysis } from './statistics';
import { computeTakt } from './capacity';
import { EPS } from './timeFormat';

export type YamView = 'operator' | 'station';
export type YamMetric = 'lrt' | 'lrt_var' | 'mean' | 'max';
export const OFF_STATION = '__off_station';
export const UNASSIGNED = '__unassigned';

export interface YamOptions {
  view: YamView; metric: YamMetric; includeOffCycle: boolean; showMachine?: boolean;
  /** apply project.kaizen (Future State) */ future?: boolean;
}
export interface YamSegment { operationId: string; category: Category | 'OFFCYCLE'; sec: number; }
export interface YamBar {
  key: string; label: string; kind: 'normal' | 'support' | 'virtual';
  segments: YamSegment[]; va: number; nnva: number; muda: number; machine: number; offCycle: number; variation: number; total: number; manual: number;
}
export interface YamKpis {
  bottleneckSec: number; bottleneckKey?: string; sumLoad: number; lbePct: number; headcountRaw: number; headcount: number;
  vaPct: number; offCyclePct: number; savingsSec: number; taktSec: number; barsOverTakt: number;
}
export interface YamResult { bars: YamBar[]; kpis: YamKpis; }

const emptyBar = (key: string, label: string, kind: YamBar['kind']): YamBar =>
  ({ key, label, kind, segments: [], va: 0, nnva: 0, muda: 0, machine: 0, offCycle: 0, variation: 0, total: 0, manual: 0 });

export function computeYamazumi(project: Project, opts: YamOptions, analysis: Analysis = analyze(project)): YamResult {
  const k: KaizenState | undefined = opts.future ? project.kaizen : undefined;
  const showMachine = opts.showMachine ?? opts.view === 'station';
  const bars = new Map<string, YamBar>();
  const order: string[] = [];
  const ensure = (key: string, label: string, kind: YamBar['kind'] = 'normal') => {
    if (!bars.has(key)) { bars.set(key, emptyBar(key, label, kind)); order.push(key); } return bars.get(key)!;
  };
  if (opts.view === 'operator') project.operators.forEach(o => ensure(o.id, o.name));
  else [...project.stations].sort((a, b) => a.order - b.order).forEach(s => ensure(s.id, s.name));
  k?.virtualBars.forEach(v => ensure(v.id, v.name, 'virtual'));

  const labelFor = (key: string) =>
    key === OFF_STATION ? 'Off-Station / Line Support' : key === UNASSIGNED ? 'Unassigned'
      : opts.view === 'operator' ? project.operators.find(o => o.id === key)?.name ?? key : project.stations.find(s => s.id === key)?.name ?? key;

  const sorted = [...project.operations].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  for (const op of sorted) {
    const isOff = op.scope === 'off_cycle';
    if (isOff && !opts.includeOffCycle) continue;
    if (!isOff && op.category === 'MACHINE' && !showMachine) continue;
    if (k?.eliminateMuda && op.category === 'MUDA' && !isOff) continue;

    let key = opts.view === 'operator' ? primaryOperator(project, op) : primaryStation(project, op);
    if (isOff && opts.view === 'station') key = OFF_STATION;
    key = key && key.length ? key : UNASSIGNED;
    const moved = k?.moves[op.id]; if (moved) key = moved;
    const bar = ensure(key, labelFor(key), key === OFF_STATION ? 'support' : (k?.virtualBars.some(v => v.id === key) ? 'virtual' : 'normal'));

    let base = 0; let variation = 0;
    if (isOff) base = analysis.offCycle[op.id]?.unitSec ?? 0;
    else {
      const s = analysis.ops[op.id];
      if (s) {
        switch (opts.metric) {
          case 'lrt': base = s.lrt; break;
          case 'lrt_var': base = s.lrt; variation = s.meanExcess; break;
          case 'mean': base = s.mean; break;
          case 'max': base = s.max; break;
        }
      }
      const target = k?.targetTimes[op.id];
      if (target !== undefined && Number.isFinite(target) && target >= 0) { base = target; variation = 0; }
      else if (k?.eliminateVariation) { base = s?.lrt ?? base; variation = 0; }
    }
    base = Math.max(0, base); variation = Math.max(0, variation);
    const cat: YamSegment['category'] = isOff ? 'OFFCYCLE' : op.category;
    bar.segments.push({ operationId: op.id, category: cat, sec: base });
    if (cat === 'VA') bar.va += base; else if (cat === 'NNVA') bar.nnva += base; else if (cat === 'MUDA') bar.muda += base;
    else if (cat === 'MACHINE') bar.machine += base; else bar.offCycle += base;
    bar.variation += variation;
  }

  for (const b of bars.values()) {
    b.manual = b.va + b.nnva + b.muda + b.offCycle;
    b.total = b.va + b.nnva + b.muda + b.machine + b.offCycle + b.variation;
  }
  const list = order.map(x => bars.get(x)!).filter(b => b.key !== UNASSIGNED || b.total > 0);
  if (bars.has(OFF_STATION)) { const i = list.findIndex(b => b.key === OFF_STATION); if (i >= 0) list.push(list.splice(i, 1)[0]!); }

  const { taktSec } = computeTakt(project.takt);
  const core = list.filter(b => b.kind !== 'support' && b.total > EPS);
  const bottleneck = core.reduce<YamBar | undefined>((m, b) => (!m || b.total > m.total ? b : m), undefined);
  const sumLoad = core.reduce((s, b) => s + b.total, 0);
  const lbe = bottleneck && bottleneck.total > 0 ? (sumLoad / (core.length * bottleneck.total)) * 100 : 0;
  const manualAll = list.reduce((s, b) => s + b.manual, 0);
  const baseAll = list.reduce((s, b) => s + b.va + b.nnva + b.muda + b.machine + b.offCycle, 0);
  const headRaw = taktSec > 0 ? manualAll / taktSec : 0;
  return {
    bars: list,
    kpis: {
      bottleneckSec: bottleneck?.total ?? 0, bottleneckKey: bottleneck?.key, sumLoad, lbePct: Math.min(100, lbe),
      headcountRaw: headRaw, headcount: Math.max(0, Math.ceil(headRaw - 1e-9)),
      vaPct: baseAll > 0 ? (list.reduce((s, b) => s + b.va, 0) / baseAll) * 100 : 0,
      offCyclePct: baseAll > 0 ? (list.reduce((s, b) => s + b.offCycle, 0) / baseAll) * 100 : 0,
      savingsSec: list.reduce((s, b) => s + b.muda + b.variation, 0), taktSec,
      barsOverTakt: taktSec > 0 ? core.filter(b => b.total > taktSec + EPS).length : 0,
    },
  };
}

/** Future-state helper: create a Water Spider and move every off-cycle task onto it. */
export function addWaterSpider(project: Project, view: YamView): KaizenState {
  const k = project.kaizen;
  const id = k.virtualBars.find(v => v.id.startsWith('ws-'))?.id ?? `ws-${k.virtualBars.length + 1}`;
  const virtualBars = k.virtualBars.some(v => v.id === id) ? k.virtualBars : [...k.virtualBars, { id, name: view === 'operator' ? 'Water Spider' : 'Support Station' }];
  const moves = { ...k.moves };
  for (const op of project.operations) if (op.scope === 'off_cycle') moves[op.id] = id;
  return { ...k, active: true, virtualBars, moves };
}
export function moveOperation(k: KaizenState, operationId: string, barKey: string): KaizenState {
  return { ...k, active: true, moves: { ...k.moves, [operationId]: barKey } };
}
export function resetKaizen(): KaizenState {
  return { active: false, moves: {}, virtualBars: [], eliminateMuda: false, eliminateVariation: false, targetTimes: {} };
}
