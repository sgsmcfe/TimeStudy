import type { Category, KaizenState, Operation, Project } from '../types/domain';
import { analyze, primaryOperator, primaryStation, type Analysis } from './statistics';
import { computeTakt } from './capacity';
import { clamp, EPS } from './timeFormat';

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

export interface OpKaizenPreview {
  beforeBase: number; beforeVariation: number; beforeSec: number;
  /** Non-value-added portion of this operation (for VA ops = variation/excess vs LRT; for NNVA/MUDA/Off-cycle = full time). */
  nvaSec: number;
  pdcaGainSec: number;
  afterBase: number; afterVariation: number; afterSec: number;
  gainSec: number;
}

const emptyBar = (key: string, label: string, kind: YamBar['kind']): YamBar =>
  ({ key, label, kind, segments: [], va: 0, nnva: 0, muda: 0, machine: 0, offCycle: 0, variation: 0, total: 0, manual: 0 });

/** Compute Before / NVA / PDCA gain / After times for a single operation under the given Yamazumi metric & Kaizen state. */
export function computeOpKaizen(project: Project, op: Operation, metric: YamMetric, analysis: Analysis, applyKaizen: boolean): OpKaizenPreview {
  const isOff = op.scope === 'off_cycle';
  let beforeBase = 0; let beforeVariation = 0;
  if (isOff) beforeBase = analysis.offCycle[op.id]?.unitSec ?? 0;
  else {
    const s = analysis.ops[op.id];
    if (s) {
      switch (metric) {
        case 'lrt': beforeBase = s.lrt; break;
        case 'lrt_var': beforeBase = s.lrt; beforeVariation = s.meanExcess; break;
        case 'mean': beforeBase = s.mean; break;
        case 'max': beforeBase = s.max; break;
      }
    }
  }
  beforeBase = Math.max(0, beforeBase);
  beforeVariation = Math.max(0, beforeVariation);
  const beforeSec = beforeBase + beforeVariation;
  const meanExcess = isOff ? 0 : (analysis.ops[op.id]?.meanExcess ?? 0);
  const nvaSec = isOff ? beforeSec : op.category === 'VA' ? Math.max(beforeVariation, meanExcess) : op.category === 'MACHINE' ? 0 : beforeSec;

  if (!applyKaizen) {
    return { beforeBase, beforeVariation, beforeSec, nvaSec, pdcaGainSec: 0, afterBase: beforeBase, afterVariation: beforeVariation, afterSec: beforeSec, gainSec: 0 };
  }

  const k = project.kaizen;
  if (k.eliminateMuda && op.category === 'MUDA' && !isOff) {
    return { beforeBase, beforeVariation, beforeSec, nvaSec, pdcaGainSec: 0, afterBase: 0, afterVariation: 0, afterSec: 0, gainSec: beforeSec };
  }

  // Sum enabled PDCA actions linked to this operation
  let pdcaGainSec = 0;
  for (const act of k.pdca ?? []) {
    if (!act.enabled || !act.operationIds.includes(op.id)) continue;
    const v = Number.isFinite(act.reductionValue) && act.reductionValue > 0 ? act.reductionValue : 0;
    if (act.reductionMode === 'sec') pdcaGainSec += v;
    else pdcaGainSec += beforeBase * (clamp(v, 0, 100) / 100);
  }
  pdcaGainSec = Math.min(beforeBase, pdcaGainSec);

  let afterBase = Math.max(0, beforeBase - pdcaGainSec);
  let afterVariation = beforeVariation;

  const pct = k.reductionPct?.[op.id];
  if (typeof pct === 'number' && Number.isFinite(pct) && pct > 0) {
    afterBase = Math.max(0, afterBase * (1 - clamp(pct, 0, 100) / 100));
  }

  const target = k.targetTimes[op.id];
  if (target !== undefined && Number.isFinite(target) && target >= 0) {
    afterBase = target;
    afterVariation = 0;
  } else if (k.eliminateVariation && !isOff) {
    const s = analysis.ops[op.id];
    const lrtBase = s?.lrt ?? beforeBase;
    if (metric === 'mean' || metric === 'max') {
      // Drop variation above LRT before applying PDCA / pct
      let b = Math.max(0, lrtBase - Math.min(lrtBase, pdcaGainSec));
      if (typeof pct === 'number' && Number.isFinite(pct) && pct > 0) b = Math.max(0, b * (1 - clamp(pct, 0, 100) / 100));
      afterBase = b;
    }
    afterVariation = 0;
  }

  const afterSec = afterBase + afterVariation;
  return { beforeBase, beforeVariation, beforeSec, nvaSec, pdcaGainSec, afterBase, afterVariation, afterSec, gainSec: Math.max(0, beforeSec - afterSec) };
}

function addToBar(bar: YamBar, opId: string, cat: YamSegment['category'], base: number, variation: number) {
  bar.segments.push({ operationId: opId, category: cat, sec: base });
  if (cat === 'VA') bar.va += base;
  else if (cat === 'NNVA') bar.nnva += base;
  else if (cat === 'MUDA') bar.muda += base;
  else if (cat === 'MACHINE') bar.machine += base;
  else bar.offCycle += base;
  bar.variation += variation;
}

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
  const kindFor = (key: string): YamBar['kind'] =>
    key === OFF_STATION ? 'support' : (k?.virtualBars.some(v => v.id === key) ? 'virtual' : 'normal');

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
    const bar = ensure(key, labelFor(key), kindFor(key));

    const prev = computeOpKaizen(project, op, opts.metric, analysis, !!k);
    const cat: YamSegment['category'] = isOff ? 'OFFCYCLE' : op.category;
    const split = k?.splits?.[op.id];
    if (split && split.targetBar && split.targetBar !== key && split.secondPct > 0 && split.secondPct < 100) {
      const f2 = clamp(split.secondPct, 1, 99) / 100;
      const f1 = 1 - f2;
      addToBar(bar, op.id, cat, prev.afterBase * f1, prev.afterVariation * f1);
      const bar2 = ensure(split.targetBar, labelFor(split.targetBar), kindFor(split.targetBar));
      addToBar(bar2, op.id, cat, prev.afterBase * f2, prev.afterVariation * f2);
    } else {
      addToBar(bar, op.id, cat, prev.afterBase, prev.afterVariation);
    }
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
  return { active: false, moves: {}, virtualBars: [], eliminateMuda: false, eliminateVariation: false, targetTimes: {}, reductionPct: {}, splits: {}, pdca: [] };
}
