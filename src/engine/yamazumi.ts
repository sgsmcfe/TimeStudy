import type { Category, KaizenState, Operation, Project, StaffingScenario } from '../types/domain';
import { analyze, primaryOperator, primaryStation, referenceBaseSec, standardizeManualSec, type Analysis } from './statistics';
import { computeCapacity, computeTakt } from './capacity';
import { isDecoupledByBuffer, topologicalSortOps } from './pert';
import { clamp, EPS } from './timeFormat';

export type YamView = 'operator' | 'station';
export type YamMetric = 'lrt' | 'lrt_var' | 'mean' | 'max';
export const OFF_STATION = '__off_station';
export const UNASSIGNED = '__unassigned';
export const scenarioBarKey = (index1Based: number) => `sc-op-${index1Based}`;

export interface YamOptions {
  view: YamView; metric: YamMetric; includeOffCycle: boolean; showMachine?: boolean;
  /** apply project.kaizen (Future State) */ future?: boolean;
  /** optional flexible staffing scenario overriding bar count, moves, splits, and takt */
  scenario?: StaffingScenario;
  /** Mixed-Model mode: 'weighted' (mix %), 'peak' (worst-case variant per op), or a specific ProductVariant.id */
  variantMode?: 'weighted' | 'peak' | string;
}
export interface YamSegment { operationId: string; category: Category | 'OFFCYCLE'; sec: number; label?: string; masked?: boolean; shared?: boolean; }
export interface YamBar {
  key: string; label: string; kind: 'normal' | 'support' | 'virtual'; parallel?: number; sharedOperators?: string[];
  segments: YamSegment[]; va: number; nnva: number; muda: number; machine: number; offCycle: number; variation: number; total: number; manual: number;
  /** Present when ProductVariants are defined: min/max load across individual variants */
  variantMinTotal?: number; variantMaxTotal?: number; peakVariantCode?: string;
}
export interface YamKpis {
  bottleneckSec: number; bottleneckKey?: string; sumLoad: number; lbePct: number; headcountRaw: number; headcount: number;
  vaPct: number; offCyclePct: number; savingsSec: number; taktSec: number; barsOverTakt: number;
}
export interface YamResult { bars: YamBar[]; kpis: YamKpis; }

export interface OpKaizenPreview {
  beforeBase: number; beforeVariation: number; beforeSec: number;
  /** Non-value-added / Muda portion of this operation (for VA ops = variation/excess vs LRT; for NNVA/MUDA/Off-cycle = full time). */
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
  if (isOff) beforeBase = standardizeManualSec(analysis.offCycle[op.id]?.unitSec ?? 0, op.category, project.methodology, op);
  else {
    const s = analysis.ops[op.id];
    if (s) {
      switch (metric) {
        case 'lrt': beforeBase = referenceBaseSec(s, op, project.methodology); break;
        case 'lrt_var':
          beforeBase = referenceBaseSec(s, op, project.methodology);
          beforeVariation = standardizeManualSec(s.meanExcess, op.category, project.methodology, op);
          break;
        case 'mean': beforeBase = standardizeManualSec(s.mean, op.category, project.methodology, op); break;
        case 'max': beforeBase = standardizeManualSec(s.max, op.category, project.methodology, op); break;
      }
    }
  }
  beforeBase = Math.max(0, beforeBase);
  beforeVariation = Math.max(0, beforeVariation);
  const beforeSec = beforeBase + beforeVariation;
  const opStat = isOff ? undefined : analysis.ops[op.id];
  const meanExcess = opStat?.meanExcess ?? 0;
  const isVa = !isOff && op.category === 'VA';
  const isMachine = !isOff && op.category === 'MACHINE';
  const nvaSec = isOff ? beforeSec : isVa ? Math.max(beforeVariation, meanExcess) : isMachine ? 0 : beforeSec;

  if (!applyKaizen) {
    return { beforeBase, beforeVariation, beforeSec, nvaSec, pdcaGainSec: 0, afterBase: beforeBase, afterVariation: beforeVariation, afterSec: beforeSec, gainSec: 0 };
  }

  const k = project.kaizen;
  if (k.eliminateMuda && op.category === 'MUDA' && !isOff) {
    return { beforeBase, beforeVariation, beforeSec, nvaSec, pdcaGainSec: 0, afterBase: 0, afterVariation: 0, afterSec: 0, gainSec: beforeSec };
  }

  // 1. Enabled PDCA actions linked to this operation (or globally to a Muda tag present on this op)
  let pdcaGainSec = 0;
  const opMudaSet = new Set<string>(op.defaultMudaTagIds);
  opStat?.obs.forEach(o => o.mudaTagIds.forEach(m => opMudaSet.add(m)));

  const rawOffSec = isOff ? (analysis.offCycle[op.id]?.rawSec ?? 0) : 0;
  const occScale = isOff && rawOffSec > EPS ? beforeBase / rawOffSec : 1;

  for (const act of k.pdca ?? []) {
    if (!act.enabled) continue;
    const direct = act.operationIds.includes(op.id);
    const byTag = !act.operationIds.length && !!act.mudaTagId && opMudaSet.has(act.mudaTagId);
    if (!direct && !byTag) continue;
    const v = Number.isFinite(act.reductionValue) && act.reductionValue > 0 ? act.reductionValue : 0;
    const refSec = isVa ? nvaSec : beforeBase;
    if (act.reductionMode === 'sec') {
      const vEff = isOff ? v * occScale : v;
      pdcaGainSec += direct ? vEff : Math.min(refSec, vEff);
    } else {
      pdcaGainSec += refSec * (clamp(v, 0, 100) / 100);
    }
  }

  // 2. Global Muda-tag % reductions from Variations & Mudas simulation
  let mudaTagGainSec = 0;
  if (k.mudaReductionPct && Object.keys(k.mudaReductionPct).length > 0 && opMudaSet.size > 0) {
    const maxPct = Math.max(0, ...[...opMudaSet].map(mid => clamp(k.mudaReductionPct?.[mid] ?? 0, 0, 100)));
    if (maxPct > 0) {
      const targetPart = isVa ? beforeVariation : beforeBase;
      mudaTagGainSec = targetPart * (maxPct / 100);
    }
  }

  let afterBase = beforeBase;
  let afterVariation = beforeVariation;

  // Apply PDCA + Muda tag gains
  const totalAutoGain = pdcaGainSec + mudaTagGainSec;
  if (isVa) {
    // For VA ops, PDCA direct sec can reduce base if specified, otherwise variation first
    const varCut = Math.min(afterVariation, totalAutoGain);
    afterVariation -= varCut;
    const rem = totalAutoGain - varCut;
    // Allow direct-op PDCA seconds to also improve VA base (e.g. jig/tool improvement), capped at beforeBase
    const directPdcaSec = (k.pdca ?? [])
      .filter(a => a.enabled && a.operationIds.includes(op.id))
      .reduce((s, a) => s + (a.reductionMode === 'sec' ? Math.max(0, a.reductionValue) : beforeBase * (clamp(a.reductionValue, 0, 100) / 100)), 0);
    if (directPdcaSec > 0 && rem > 0) afterBase = Math.max(0, afterBase - Math.min(rem, directPdcaSec));
  } else {
    afterBase = Math.max(0, afterBase - Math.min(afterBase, totalAutoGain));
  }
  pdcaGainSec = Math.min(beforeSec, pdcaGainSec);

  // 3. Per-operation % reduction: applies STRICTLY to the Muda/NVA portion!
  const pct = k.reductionPct?.[op.id];
  if (typeof pct === 'number' && Number.isFinite(pct) && pct > 0) {
    const f = clamp(pct, 0, 100) / 100;
    if (isVa) {
      // Pure VA base is untouched; only variation/Muda part is reduced!
      afterVariation = Math.max(0, afterVariation * (1 - f));
    } else if (!isMachine) {
      // NNVA / MUDA / Off-cycle: entire non-VA duration is reducible
      afterBase = Math.max(0, afterBase * (1 - f));
      afterVariation = Math.max(0, afterVariation * (1 - f));
    }
  }

  // 4. Explicit target time override or variation elimination
  const target = k.targetTimes[op.id];
  if (target !== undefined && Number.isFinite(target) && target >= 0) {
    afterBase = target;
    afterVariation = 0;
  } else if (k.eliminateVariation && !isOff) {
    const lrtBase = opStat?.lrt ?? beforeBase;
    if (metric === 'mean' || metric === 'max') {
      let b = Math.max(0, lrtBase - Math.min(lrtBase, pdcaGainSec));
      if (!isVa && !isMachine && typeof pct === 'number' && Number.isFinite(pct) && pct > 0) b = Math.max(0, b * (1 - clamp(pct, 0, 100) / 100));
      afterBase = b;
    }
    afterVariation = 0;
  }

  const afterSec = afterBase + afterVariation;
  return { beforeBase, beforeVariation, beforeSec, nvaSec, pdcaGainSec, afterBase, afterVariation, afterSec, gainSec: Math.max(0, beforeSec - afterSec) };
}

export function resolveOpMasking(project: Project, op: Operation, future: boolean): { machineOpId: string; ratio: number; everyK?: number } | undefined {
  if (op.scope !== 'cyclic' || op.category === 'MACHINE') return undefined;
  if (future && project.kaizen.maskedOverrides && op.id in project.kaizen.maskedOverrides) {
    const ov = project.kaizen.maskedOverrides[op.id];
    if (!ov) return undefined;
    return { machineOpId: ov.machineOpId, ratio: clamp(ov.ratio, 0, 1), ...(ov.everyK ? { everyK: ov.everyK } : {}) };
  }
  if (!op.maskedByMachineOpId) return undefined;
  const ratio = op.maskedFrequencyRatio !== undefined ? clamp(op.maskedFrequencyRatio, 0, 1)
    : op.maskedEveryK && op.maskedEveryK >= 1 ? 1 / op.maskedEveryK : 1;
  return { machineOpId: op.maskedByMachineOpId, ratio, ...(op.maskedEveryK ? { everyK: op.maskedEveryK } : {}) };
}

function addToBar(bar: YamBar, opId: string, cat: YamSegment['category'], base: number, variation: number, label?: string, masked?: boolean, shared?: boolean) {
  bar.segments.push({ operationId: opId, category: cat, sec: base, ...(label ? { label } : {}), ...(masked ? { masked: true } : {}), ...(shared ? { shared: true } : {}) });
  if (masked) return; // Masked during machine time on same station: does not add to station cycle total
  if (cat === 'VA') bar.va += base;
  else if (cat === 'NNVA') bar.nnva += base;
  else if (cat === 'MUDA') bar.muda += base;
  else if (cat === 'MACHINE') bar.machine += base;
  else bar.offCycle += base;
  bar.variation += variation;
}

export function computeYamazumi(project: Project, opts: YamOptions, analysis: Analysis = analyze(project)): YamResult {
  const sc = opts.scenario;
  const k: KaizenState | undefined = (opts.future || sc) ? project.kaizen : undefined;
  const showMachine = opts.showMachine ?? opts.view === 'station';
  const bars = new Map<string, YamBar>();
  const order: string[] = [];
  const sharedStationMap = new Map(project.stations.filter(s => (s.sharedOperatorIds?.length ?? 0) >= 2).map(s => [s.id, s.sharedOperatorIds!]));
  const ensure = (key: string, label: string, kind: YamBar['kind'] = 'normal') => {
    if (!bars.has(key)) { bars.set(key, emptyBar(key, label, kind)); order.push(key); } return bars.get(key)!;
  };
  if (sc) {
    const cnt = Math.max(1, Math.floor(sc.operatorCount));
    for (let i = 1; i <= cnt; i++) ensure(scenarioBarKey(i), `Operator ${i}`, 'normal');
  } else if (opts.view === 'operator') {
    project.operators.forEach(o => ensure(o.id, o.name));
  } else {
    [...project.stations].sort((a, b) => a.order - b.order).forEach(s => {
      const b = ensure(s.id, s.sharedOperatorIds && s.sharedOperatorIds.length >= 2 ? `${s.name} ⇄` : s.name);
      if (s.sharedOperatorIds && s.sharedOperatorIds.length >= 2) b.sharedOperators = s.sharedOperatorIds;
    });
  }
  if (!sc) k?.virtualBars.forEach(v => ensure(v.id, v.name, 'virtual'));

  const labelFor = (key: string) => {
    if (sc && key.startsWith('sc-op-')) return `Operator ${key.slice(6)}`;
    return key === OFF_STATION ? 'Off-Station / Line Support' : key === UNASSIGNED ? 'Unassigned'
      : opts.view === 'operator' ? project.operators.find(o => o.id === key)?.name ?? key : project.stations.find(s => s.id === key)?.name ?? key;
  };
  const kindFor = (key: string): YamBar['kind'] =>
    key === OFF_STATION ? 'support' : (!sc && k?.virtualBars.some(v => v.id === key) ? 'virtual' : 'normal');

  const movesMap = sc ? sc.moves : k?.moves;
  const splitsMap = sc ? sc.splits : k?.splits;
  const sorted = [...project.operations].sort((a, b) => a.sequenceOrder - b.sequenceOrder);

  const variants = project.variants ?? [];
  const hasVariants = variants.length > 0;
  const totalMix = variants.reduce((s, v) => s + Math.max(0, v.mixPct), 0);
  const variantMult = (opId: string): number => {
    if (!hasVariants) return 1;
    const mode = opts.variantMode ?? 'weighted';
    if (mode === 'peak') return Math.max(0, ...variants.map(v => v.opMultipliers?.[opId] ?? 1));
    if (mode !== 'weighted') {
      const target = variants.find(v => v.id === mode);
      if (target) return Math.max(0, target.opMultipliers?.[opId] ?? 1);
    }
    if (totalMix > EPS) return variants.reduce((s, v) => s + (Math.max(0, v.mixPct) / totalMix) * Math.max(0, v.opMultipliers?.[opId] ?? 1), 0);
    return variants.reduce((s, v) => s + Math.max(0, v.opMultipliers?.[opId] ?? 1), 0) / variants.length;
  };
  const barVarLoads = new Map<string, number[]>();
  const addVariantLoad = (bKey: string, opId: string, baseAndVar: number) => {
    if (!hasVariants) return;
    let arr = barVarLoads.get(bKey);
    if (!arr) { arr = new Array(variants.length).fill(0); barVarLoads.set(bKey, arr); }
    variants.forEach((v, vi) => {
      arr![vi] = arr![vi]! + baseAndVar * Math.max(0, v.opMultipliers?.[opId] ?? 1);
    });
  };

  // Track masked manual time per machine op on the same station (for station view)
  const machineTimeByOp = new Map<string, { stationKey: string; sec: number }>();
  if (opts.view === 'station' && !sc) {
    for (const op of sorted) {
      if (op.scope === 'cyclic' && op.category === 'MACHINE') {
        const stKey = (k?.moves[op.id] || primaryStation(project, op) || UNASSIGNED);
        const prev = computeOpKaizen(project, op, opts.metric, analysis, !!k);
        const par = k?.stationParallel?.[stKey] ?? 1;
        machineTimeByOp.set(op.id, { stationKey: stKey, sec: (prev.afterBase * variantMult(op.id)) / Math.max(1, par) });
      }
    }
  }
  const maskedUsedByMachine = new Map<string, number>();

  for (const op of sorted) {
    const isOff = op.scope === 'off_cycle';
    if (isOff && !opts.includeOffCycle) continue;
    if (!isOff && op.category === 'MACHINE' && !showMachine) continue;
    if (k?.eliminateMuda && op.category === 'MUDA' && !isOff) continue;

    let key: string | undefined;
    if (sc) {
      key = movesMap?.[op.id] || scenarioBarKey(1);
    } else {
      key = opts.view === 'operator' ? primaryOperator(project, op) : primaryStation(project, op);
      if (isOff && opts.view === 'station') key = OFF_STATION;
      key = key && key.length ? key : UNASSIGNED;
      const moved = movesMap?.[op.id]; if (moved) key = moved;
    }
    const bar = ensure(key, labelFor(key), kindFor(key));

    // Parallel station duplication (linked operations -> divides effective per-piece cycle by N)
    const stId = primaryStation(project, op);
    const isShared = !!stId && sharedStationMap.has(stId);
    const parKey = opts.view === 'station' && !sc ? key : stId;
    const parallelN = k && parKey ? Math.max(1, Math.floor(k.stationParallel?.[parKey] ?? 1)) : 1;
    if (opts.view === 'station' && !sc && parallelN > 1) {
      bar.parallel = parallelN;
      bar.label = `${labelFor(key)}${isShared ? ' ⇄' : ''} (×${parallelN})`;
    }

    const prev = computeOpKaizen(project, op, opts.metric, analysis, !!k);
    const vm = variantMult(op.id);
    const rawBase = prev.afterBase / parallelN;
    const rawVar = prev.afterVariation / parallelN;
    const effBase = rawBase * vm;
    const effVar = rawVar * vm;
    const cat: YamSegment['category'] = isOff ? 'OFFCYCLE' : op.category;

    // Check occasional or full masked-during-machine in Station view
    const mCfg = opts.view === 'station' && !sc ? resolveOpMasking(project, op, !!k) : undefined;
    const mInfo = mCfg ? machineTimeByOp.get(mCfg.machineOpId) : undefined;
    const isMaskedOnStation = !!mCfg && mCfg.ratio > EPS && !!mInfo && mInfo.stationKey === key && showMachine;

    const split = splitsMap?.[op.id];
    if (split && split.targetBar && split.targetBar !== key && split.secondPct > 0 && split.secondPct < 100) {
      const f2 = clamp(split.secondPct, 1, 99) / 100;
      const f1 = 1 - f2;
      addToBar(bar, op.id, cat, effBase * f1, effVar * f1, split.part1Name || `${op.name} (1/2)`, false, isShared);
      addVariantLoad(key, op.id, (rawBase + rawVar) * f1);
      const bar2 = ensure(split.targetBar, labelFor(split.targetBar), kindFor(split.targetBar));
      addToBar(bar2, op.id, cat, effBase * f2, effVar * f2, split.part2Name || `${op.name} (2/2)`, false, isShared);
      addVariantLoad(split.targetBar, op.id, (rawBase + rawVar) * f2);
    } else if (isMaskedOnStation && mInfo && mCfg) {
      const ratio = clamp(mCfg.ratio, 0, 1);
      const parallelAsk = effBase * ratio;
      const seqBase = effBase * (1 - ratio);
      const used = maskedUsedByMachine.get(mCfg.machineOpId) ?? 0;
      const free = Math.max(0, mInfo.sec - used);
      const maskedPart = Math.min(parallelAsk, free);
      const overflowPart = seqBase + Math.max(0, parallelAsk - maskedPart);
      maskedUsedByMachine.set(mCfg.machineOpId, used + parallelAsk);
      const freqTag = mCfg.everyK && mCfg.everyK > 1 ? `masked 1/${mCfg.everyK}` : ratio < 1 - EPS ? `masked ${Math.round(ratio * 100)}%` : 'masked';
      if (maskedPart > EPS) addToBar(bar, op.id, cat, maskedPart, 0, `${op.name} (${freqTag})`, true, isShared);
      if (overflowPart > EPS || effVar > EPS) {
        addToBar(bar, op.id, cat, overflowPart, effVar, op.name, false, isShared);
        addVariantLoad(key, op.id, overflowPart / Math.max(EPS, vm || 1) + rawVar);
      }
    } else {
      addToBar(bar, op.id, cat, effBase, effVar, undefined, false, isShared);
      addVariantLoad(key, op.id, rawBase + rawVar);
    }
  }

  for (const b of bars.values()) {
    b.manual = b.va + b.nnva + b.muda + b.offCycle;
    b.total = b.va + b.nnva + b.muda + b.machine + b.offCycle + b.variation;
    if (hasVariants) {
      const vLoads = barVarLoads.get(b.key);
      if (vLoads && vLoads.length) {
        let minV = Infinity; let maxV = -Infinity; let maxIdx = 0;
        vLoads.forEach((v, idx) => {
          if (v < minV) minV = v;
          if (v > maxV) { maxV = v; maxIdx = idx; }
        });
        b.variantMinTotal = Number.isFinite(minV) ? minV : 0;
        b.variantMaxTotal = Number.isFinite(maxV) ? maxV : 0;
        b.peakVariantCode = variants[maxIdx]?.code;
      } else {
        b.variantMinTotal = b.total;
        b.variantMaxTotal = b.total;
      }
    }
  }
  const list = order.map(x => bars.get(x)!).filter(b => b.key !== UNASSIGNED || b.total > 0);
  if (bars.has(OFF_STATION)) { const i = list.findIndex(b => b.key === OFF_STATION); if (i >= 0) list.push(list.splice(i, 1)[0]!); }

  const taktSec = sc && sc.taktSeconds > 0 ? sc.taktSeconds : computeTakt(project.takt).taktSec;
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

export interface SimulatedMudaRow { key: string; name: string; beforeSec: number; afterSec: number; gainSec: number; reductionPct: number; unexplained: boolean; }

/** Compute Before vs Simulated After lost time per Muda category (using kaizen.mudaReductionPct + enabled PDCA actions). */
export function computeSimulatedPareto(project: Project, analysis: Analysis = analyze(project)): SimulatedMudaRow[] {
  const k = project.kaizen;
  return analysis.pareto.map(r => {
    if (r.unexplained) return { key: r.key, name: r.name, beforeSec: r.lostSec, afterSec: r.lostSec, gainSec: 0, reductionPct: 0, unexplained: true };
    const sliderPct = clamp(k.mudaReductionPct?.[r.key] ?? 0, 0, 100);
    let after = r.lostSec * (1 - sliderPct / 100);
    for (const act of k.pdca ?? []) {
      if (!act.enabled || act.mudaTagId !== r.key) continue;
      if (act.reductionMode === 'pct') after = Math.max(0, after * (1 - clamp(act.reductionValue, 0, 100) / 100));
      else after = Math.max(0, after - Math.max(0, act.reductionValue));
    }
    const gain = Math.max(0, r.lostSec - after);
    return { key: r.key, name: r.name, beforeSec: r.lostSec, afterSec: after, gainSec: gain, reductionPct: r.lostSec > 0 ? (gain / r.lostSec) * 100 : 0, unexplained: false };
  });
}

/**
 * Exact optimal contiguous partition (Painter's Partition DP):
 * assigns each weight[i] to a bucket in [0..min(k, n)-1] preserving sequence order
 * while strictly minimizing the maximum bucket sum (bottleneck).
 */
export function balanceSequence(weights: number[], k: number): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const m = Math.max(1, Math.min(Math.floor(k), n));
  if (m === 1) return new Array(n).fill(0);
  if (m === n) return weights.map((_, i) => i);

  const pref = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pref[i + 1] = pref[i]! + Math.max(0, weights[i]!);

  const dp: Float64Array[] = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(Infinity));
  const cut: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
  for (let i = 1; i <= n; i++) dp[1]![i] = pref[i]!;

  for (let g = 2; g <= m; g++) {
    for (let i = g; i <= n; i++) {
      let best = Infinity; let bestJ = g - 1;
      for (let j = g - 1; j < i; j++) {
        const val = Math.max(dp[g - 1]![j]!, pref[i]! - pref[j]!);
        if (val < best - 1e-12) { best = val; bestJ = j; }
      }
      dp[g]![i] = best;
      cut[g]![i] = bestJ;
    }
  }

  const out = new Array<number>(n).fill(0);
  let i = n;
  for (let g = m; g >= 1; g--) {
    const start = g === 1 ? 0 : cut[g]![i]!;
    for (let idx = start; idx < i; idx++) out[idx] = g - 1;
    i = start;
  }
  return out;
}

/** Generate optimally balanced Shojinka staffing scenarios from 1 up to maxOperators using Kaizen Future times (respects PERT precedence order). */
export function generateStaffingScenarios(
  project: Project,
  maxOperators: number,
  opts: Pick<YamOptions, 'metric' | 'includeOffCycle' | 'showMachine'>,
  analysis: Analysis = analyze(project),
): StaffingScenario[] {
  const showMachine = opts.showMachine ?? false;
  const cyclicOrdered = topologicalSortOps(project.operations.filter(o => o.scope === 'cyclic')).order;
  const offCycleOrdered = project.operations.filter(o => o.scope === 'off_cycle').sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const ops = [...cyclicOrdered, ...offCycleOrdered]
    .filter(op => {
      const isOff = op.scope === 'off_cycle';
      if (isOff && !opts.includeOffCycle) return false;
      if (!isOff && op.category === 'MACHINE' && !showMachine) return false;
      if (project.kaizen.eliminateMuda && op.category === 'MUDA' && !isOff) return false;
      return true;
    });
  if (!ops.length) return [];
  const weights = ops.map(op => {
    const stId = primaryStation(project, op);
    const par = stId ? Math.max(1, Math.floor(project.kaizen.stationParallel?.[stId] ?? 1)) : 1;
    return computeOpKaizen(project, op, opts.metric, analysis, true).afterSec / par;
  });
  const cap = clamp(Math.floor(maxOperators), 1, Math.min(12, ops.length));
  const out: StaffingScenario[] = [];
  for (let n = 1; n <= cap; n++) {
    const buckets = balanceSequence(weights, n);
    const moves: Record<string, string> = {};
    const sums = new Float64Array(n);
    ops.forEach((op, idx) => {
      const b = buckets[idx]!;
      moves[op.id] = scenarioBarKey(b + 1);
      sums[b] = sums[b]! + weights[idx]!;
    });
    const bottleneck = Math.max(0, ...sums);
    const taktSeconds = Math.ceil(bottleneck * 10) / 10;
    out.push({
      id: `sc-${n}op`,
      name: `${n} Operator${n > 1 ? 's' : ''}`,
      operatorCount: n,
      taktSeconds,
      moves,
    });
  }
  return out;
}

/**
 * Auto-balance operations belonging to Shared / Baton Zone stations (`sharedOperatorIds.length >= 2`):
 * assigns each shared-station operation (in PERT topological order) to the eligible operator
 * with the lowest current load while respecting non-buffered PERT precedence order.
 */
export function autoBalanceSharedZones(
  project: Project,
  opts: Pick<YamOptions, 'metric' | 'includeOffCycle'>,
  analysis: Analysis = analyze(project),
): Record<string, string> {
  const moves: Record<string, string> = { ...project.kaizen.moves };
  const sharedStations = new Map(project.stations.filter(s => (s.sharedOperatorIds?.length ?? 0) >= 2).map(s => [s.id, s.sharedOperatorIds!]));
  if (!sharedStations.size) return moves;

  const opRank = new Map<string, number>();
  project.operators.forEach((o, i) => opRank.set(o.id, i));
  const opById = new Map(project.operations.map(o => [o.id, o]));
  const loads = new Map<string, number>();
  project.operators.forEach(o => loads.set(o.id, 0));

  const cyclicOrdered = topologicalSortOps(project.operations.filter(o => o.scope === 'cyclic')).order;
  const offCycleOrdered = project.operations.filter(o => o.scope === 'off_cycle').sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const allOps = [...cyclicOrdered, ...offCycleOrdered];

  const assignedOp = new Map<string, string>();
  const sharedOps: { op: Operation; eligible: string[]; dur: number }[] = [];
  for (const op of allOps) {
    const isOff = op.scope === 'off_cycle';
    if (isOff && !opts.includeOffCycle) continue;
    if (!isOff && op.category === 'MACHINE') continue;
    if (project.kaizen.eliminateMuda && op.category === 'MUDA' && !isOff) continue;
    const stId = primaryStation(project, op);
    const par = stId ? Math.max(1, Math.floor(project.kaizen.stationParallel?.[stId] ?? 1)) : 1;
    const dur = computeOpKaizen(project, op, opts.metric, analysis, true).afterSec / par;
    const eligible = stId ? sharedStations.get(stId) : undefined;
    if (eligible && eligible.length >= 2) {
      sharedOps.push({ op, eligible, dur });
    } else {
      const opKey = moves[op.id] || primaryOperator(project, op) || UNASSIGNED;
      assignedOp.set(op.id, opKey);
      loads.set(opKey, (loads.get(opKey) ?? 0) + dur);
    }
  }

  for (const { op, eligible, dur } of sharedOps) {
    // Respect unbuffered PERT predecessors: cannot assign to an operator with rank < pred's operator rank
    let minRank = 0;
    for (const pid of op.predecessorIds ?? []) {
      const predOp = opById.get(pid);
      if (!predOp || isDecoupledByBuffer(project, predOp, op)) continue;
      const pOpKey = assignedOp.get(pid) ?? moves[pid] ?? primaryOperator(project, predOp);
      if (pOpKey && opRank.has(pOpKey)) minRank = Math.max(minRank, opRank.get(pOpKey)!);
    }
    const validEligible = eligible.filter(eid => (opRank.get(eid) ?? 0) >= minRank);
    const pool = validEligible.length ? validEligible : eligible;
    let best = pool[0]!;
    let bestLoad = loads.get(best) ?? 0;
    for (const eid of pool) {
      const l = loads.get(eid) ?? 0;
      if (l < bestLoad - EPS) { best = eid; bestLoad = l; }
    }
    moves[op.id] = best;
    assignedOp.set(op.id, best);
    loads.set(best, bestLoad + dur);
  }
  return moves;
}

/**
 * Constraint-aware line balancing via Ranked Positional Weight (RPW):
 * respects PERT precedence DAG (unless decoupled by a WIP buffer), honors `fixedStation`
 * monument operations, and balances workloads across existing operators or stations vs target Takt.
 */
export function autoBalanceRpw(
  project: Project,
  opts: { view: YamView; metric: YamMetric; targetTaktSec?: number; includeOffCycle?: boolean; showMachine?: boolean },
  analysis: Analysis = analyze(project),
): Record<string, string> {
  const moves: Record<string, string> = { ...project.kaizen.moves };
  const barKeys = opts.view === 'operator'
    ? project.operators.map(o => o.id)
    : [...project.stations].sort((a, b) => a.order - b.order).map(s => s.id);
  if (barKeys.length < 2) return moves;

  const barRank = new Map<string, number>();
  barKeys.forEach((k, i) => barRank.set(k, i));
  const showMachine = opts.showMachine ?? opts.view === 'station';
  const takt = opts.targetTaktSec && opts.targetTaktSec > 0 ? opts.targetTaktSec : computeTakt(project.takt).taktSec;

  const cyclicAll = topologicalSortOps(project.operations.filter(o => o.scope === 'cyclic')).order;
  const cyclic = cyclicAll.filter(op => {
    if (op.category === 'MACHINE' && !showMachine) return false;
    if (project.kaizen.eliminateMuda && op.category === 'MUDA') return false;
    return true;
  });
  const opById = new Map(cyclic.map(o => [o.id, o]));
  const durMap = new Map<string, number>();
  for (const op of cyclic) {
    const stId = primaryStation(project, op);
    const par = stId ? Math.max(1, Math.floor(project.kaizen.stationParallel?.[stId] ?? 1)) : 1;
    durMap.set(op.id, computeOpKaizen(project, op, opts.metric, analysis, true).afterSec / par);
  }

  // Build adjacency and compute Ranked Positional Weight (own duration + all transitive successors)
  const succs = new Map<string, string[]>();
  const preds = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  for (const op of cyclic) { succs.set(op.id, []); preds.set(op.id, []); indeg.set(op.id, 0); }
  for (const op of cyclic) {
    for (const pid of op.predecessorIds ?? []) {
      if (!opById.has(pid) || pid === op.id) continue;
      succs.get(pid)!.push(op.id);
      preds.get(op.id)!.push(pid);
      indeg.set(op.id, (indeg.get(op.id) ?? 0) + 1);
    }
  }
  const rpw = new Map<string, number>();
  for (const op of cyclic) {
    const seen = new Set<string>([op.id]);
    const stack = [...(succs.get(op.id) ?? [])];
    let w = durMap.get(op.id) ?? 0;
    while (stack.length) {
      const sid = stack.pop()!;
      if (seen.has(sid)) continue;
      seen.add(sid);
      w += durMap.get(sid) ?? 0;
      for (const nxt of succs.get(sid) ?? []) stack.push(nxt);
    }
    rpw.set(op.id, w);
  }

  // Pre-reserve fixed operations on their monument bar
  const fixedBarIdx = new Map<string, number>();
  const loads = new Array<number>(barKeys.length).fill(0);
  for (const op of cyclic) {
    if (!op.fixedStation) continue;
    const orig = opts.view === 'operator' ? (primaryOperator(project, op) ?? barKeys[0]!) : (primaryStation(project, op) ?? barKeys[0]!);
    const idx = barRank.get(orig) ?? 0;
    fixedBarIdx.set(op.id, idx);
    loads[idx] = loads[idx]! + (durMap.get(op.id) ?? 0);
  }

  const assignedBarIdx = new Map<string, number>();
  const ready = cyclic.filter(o => (indeg.get(o.id) ?? 0) === 0);
  const placed = new Set<string>();

  while (ready.length) {
    ready.sort((a, b) => ((rpw.get(b.id) ?? 0) - (rpw.get(a.id) ?? 0)) || (a.sequenceOrder - b.sequenceOrder));
    const cur = ready.shift()!;
    if (placed.has(cur.id)) continue;
    placed.add(cur.id);

    let chosenIdx = 0;
    if (fixedBarIdx.has(cur.id)) {
      chosenIdx = fixedBarIdx.get(cur.id)!;
    } else {
      let minIdx = 0;
      for (const pid of preds.get(cur.id) ?? []) {
        const pOp = opById.get(pid);
        if (!pOp || isDecoupledByBuffer(project, pOp, cur)) continue;
        const pIdx = assignedBarIdx.get(pid);
        if (pIdx !== undefined) minIdx = Math.max(minIdx, pIdx);
      }
      // Also cap by any unbuffered fixed downstream descendant so fixed monument precedence holds
      let maxIdx = barKeys.length - 1;
      const seenSucc = new Set<string>();
      const q = [...(succs.get(cur.id) ?? [])];
      while (q.length) {
        const sid = q.shift()!;
        if (seenSucc.has(sid)) continue;
        seenSucc.add(sid);
        const sOp = opById.get(sid);
        if (sOp && fixedBarIdx.has(sid) && !isDecoupledByBuffer(project, cur, sOp)) {
          maxIdx = Math.min(maxIdx, fixedBarIdx.get(sid)!);
        }
        for (const nxt of succs.get(sid) ?? []) q.push(nxt);
      }
      if (maxIdx < minIdx) maxIdx = barKeys.length - 1;

      const d = durMap.get(cur.id) ?? 0;
      let fitIdx = -1;
      if (takt > EPS) {
        for (let idx = minIdx; idx <= maxIdx; idx++) {
          if (loads[idx]! + d <= takt + EPS) { fitIdx = idx; break; }
        }
      }
      if (fitIdx >= 0) {
        chosenIdx = fitIdx;
      } else {
        chosenIdx = minIdx;
        for (let idx = minIdx + 1; idx <= maxIdx; idx++) {
          if (loads[idx]! < loads[chosenIdx]! - EPS) chosenIdx = idx;
        }
      }
      loads[chosenIdx] = loads[chosenIdx]! + d;
    }
    assignedBarIdx.set(cur.id, chosenIdx);
    moves[cur.id] = barKeys[chosenIdx]!;

    for (const sid of succs.get(cur.id) ?? []) {
      const nextDeg = (indeg.get(sid) ?? 1) - 1;
      indeg.set(sid, nextDeg);
      if (nextDeg === 0 && !placed.has(sid)) ready.push(opById.get(sid)!);
    }
  }

  // Fallback for any cycle-blocked ops
  for (const op of cyclic) {
    if (placed.has(op.id)) continue;
    const idx = fixedBarIdx.get(op.id) ?? loads.indexOf(Math.min(...loads));
    moves[op.id] = barKeys[Math.max(0, idx)]!;
    if (!fixedBarIdx.has(op.id)) loads[Math.max(0, idx)]! += durMap.get(op.id) ?? 0;
  }

  // Optionally balance off-cycle ops in operator view (preserve Water Spider / virtual bar delegations)
  if (opts.includeOffCycle && opts.view === 'operator') {
    const virtualIds = new Set(project.kaizen.virtualBars.map(v => v.id));
    const offOps = project.operations.filter(o => o.scope === 'off_cycle').sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    for (const op of offOps) {
      if (op.fixedStation) continue;
      const existingMove = project.kaizen.moves[op.id];
      if (existingMove && (virtualIds.has(existingMove) || existingMove.startsWith('ws-'))) {
        moves[op.id] = existingMove;
        continue;
      }
      const d = computeOpKaizen(project, op, opts.metric, analysis, true).afterSec;
      let bestIdx = 0;
      for (let i = 1; i < barKeys.length; i++) if (loads[i]! < loads[bestIdx]! - EPS) bestIdx = i;
      moves[op.id] = barKeys[bestIdx]!;
      loads[bestIdx] = loads[bestIdx]! + d;
    }
  }

  return moves;
}

export interface ScenarioEval {
  scenario: StaffingScenario;
  yam: YamResult;
  perHourNet: number;
  perShiftNet: number;
  weeklyNet: number;
  overTakt: boolean;
}

/** Evaluate a staffing scenario's Yamazumi KPIs and net capacity under the project's active shift regime. */
export function evaluateScenario(
  project: Project,
  scenario: StaffingScenario,
  opts: Pick<YamOptions, 'metric' | 'includeOffCycle' | 'showMachine'>,
  analysis: Analysis = analyze(project),
): ScenarioEval {
  const yam = computeYamazumi(project, { view: 'operator', metric: opts.metric, includeOffCycle: opts.includeOffCycle, showMachine: opts.showMachine, future: true, scenario }, analysis);
  const cap = computeCapacity(project.takt, yam.kpis.bottleneckSec, { meetsPct: project.methodology?.capacityMeetsPct, nearPct: project.methodology?.capacityNearPct });
  const active = cap.rows.find(r => r.regime.id === project.takt.activeRegime) ?? cap.rows[0];
  return {
    scenario,
    yam,
    perHourNet: active?.perHourNet ?? 0,
    perShiftNet: active?.perShiftNet ?? 0,
    weeklyNet: active?.weeklyNet ?? 0,
    overTakt: scenario.taktSeconds > 0 && yam.kpis.bottleneckSec > scenario.taktSeconds + EPS,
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
  return { active: false, moves: {}, virtualBars: [], eliminateMuda: false, eliminateVariation: false, targetTimes: {}, reductionPct: {}, mudaReductionPct: {}, splits: {}, stationParallel: {}, maskedOverrides: {}, pdca: [], scenarios: [], activeScenarioId: undefined, shiftScenarios: {} };
}
