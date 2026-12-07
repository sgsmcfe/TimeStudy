import type { Project } from '../types/domain';
import { analyze, referenceBaseSec } from './statistics';
import { computeOpKaizen, computeYamazumi } from './yamazumi';
import { computeSpaghetti } from './spaghetti';
import { computeVsm } from './vsm';
import { computeSmed } from './smed';

export interface KpiDelta {
  label: string;
  unit: string;
  baseVal: number;
  targetVal: number;
  delta: number;
  deltaPct: number;
  lowerIsBetter: boolean;
  improved: boolean;
}

export interface OpDiffRow {
  operationId: string;
  name: string;
  category: string;
  baseSec: number;
  simulatedSec: number;
  actualSec: number;
  deltaSec: number;
  deltaPct: number;
  /** Realization vs simulated Kaizen plan (100% = actual matched simulated gain; 0 if no gain simulated) */
  realizationPct: number;
}

export interface StudyDiffResult {
  baseName: string;
  targetName: string;
  kpis: KpiDelta[];
  ops: OpDiffRow[];
  totalBaseSec: number;
  totalTargetSec: number;
  totalDeltaSec: number;
  totalDeltaPct: number;
}

/**
 * Compare a baseline study (T0) against a follow-up study (T1) — or baseline Measured vs Kaizen Simulation.
 * Matches operations by ID first, then by normalized name.
 */
export function compareStudies(base: Project, target: Project): StudyDiffResult {
  const a0 = analyze(base);
  const a1 = analyze(target);
  const y0 = computeYamazumi(base, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: false }, a0);
  const y1 = computeYamazumi(target, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: target.kaizen.active }, a1);
  const sp0 = computeSpaghetti(base, { route: 'astar', includeOffCycle: true }, a0);
  const sp1 = computeSpaghetti(target, { route: 'astar', includeOffCycle: true }, a1);
  const v0 = computeVsm(base, base.methodology?.vsmDefaultPace ?? 'takt', a0, { future: false });
  const v1 = computeVsm(target, target.methodology?.vsmDefaultPace ?? 'takt', a1, { future: target.kaizen.active });
  const sm0 = computeSmed(base, a0, { future: false });
  const sm1 = computeSmed(target, a1, { future: target.kaizen.active });

  const mkKpi = (label: string, unit: string, baseVal: number, targetVal: number, lowerIsBetter: boolean): KpiDelta => {
    const delta = targetVal - baseVal;
    const deltaPct = Math.abs(baseVal) > 1e-9 ? (delta / baseVal) * 100 : 0;
    const improved = lowerIsBetter ? delta < -1e-6 : delta > 1e-6;
    return { label, unit, baseVal, targetVal, delta, deltaPct, lowerIsBetter, improved };
  };

  const kpis: KpiDelta[] = [
    mkKpi('Bottleneck cycle', 's', y0.kpis.bottleneckSec, y1.kpis.bottleneckSec, true),
    mkKpi('Line balance efficiency', '%', y0.kpis.lbePct, y1.kpis.lbePct, false),
    mkKpi('Theoretical headcount', 'ops', y0.kpis.headcountRaw, y1.kpis.headcountRaw, true),
    mkKpi('Muda lost vs LRT', 's', a0.totalLostSec, a1.totalLostSec, true),
    mkKpi('Walking per piece', 'm', sp0.totalPerPiece, sp1.totalPerPiece, true),
    mkKpi('Lead time', 's', v0.leadSec, v1.leadSec, true),
    mkKpi('Process Cycle Efficiency', '%', v0.pcePct, v1.pcePct, false),
    mkKpi('SMED downtime / setup', 's', sm0.internalDowntimeBeforeSec, sm1.internalDowntimeAfterSec, true),
  ];

  const targetById = new Map(target.operations.map(o => [o.id, o]));
  const targetByName = new Map(target.operations.map(o => [o.name.trim().toLowerCase(), o]));

  const ops: OpDiffRow[] = [...base.operations]
    .sort((x, y) => x.sequenceOrder - y.sequenceOrder)
    .map(op0 => {
      const baseSec = op0.scope === 'off_cycle'
        ? (a0.offCycle[op0.id]?.unitSec ?? 0)
        : referenceBaseSec(a0.ops[op0.id], op0, base.methodology);
      const simPrev = computeOpKaizen(base, op0, 'lrt', a0, true);
      const simulatedSec = simPrev.afterSec;
      const op1 = targetById.get(op0.id) ?? targetByName.get(op0.name.trim().toLowerCase());
      const actualSec = op1
        ? (op1.scope === 'off_cycle'
          ? (target.kaizen.active ? computeOpKaizen(target, op1, 'lrt', a1, true).afterSec : (a1.offCycle[op1.id]?.unitSec ?? 0))
          : (target.kaizen.active ? computeOpKaizen(target, op1, 'lrt', a1, true).afterSec : referenceBaseSec(a1.ops[op1.id], op1, target.methodology)))
        : 0;
      const deltaSec = actualSec - baseSec;
      const deltaPct = baseSec > 1e-9 ? (deltaSec / baseSec) * 100 : 0;
      const plannedGain = Math.max(0, baseSec - simulatedSec);
      const actualGain = Math.max(0, baseSec - actualSec);
      const realizationPct = plannedGain > 1e-6 ? Math.min(200, (actualGain / plannedGain) * 100) : 0;
      return {
        operationId: op0.id,
        name: op0.name,
        category: op0.scope === 'off_cycle' ? 'OFF' : op0.category,
        baseSec,
        simulatedSec,
        actualSec,
        deltaSec,
        deltaPct,
        realizationPct,
      };
    });

  const totalBaseSec = ops.reduce((s, r) => s + r.baseSec, 0);
  const totalTargetSec = ops.reduce((s, r) => s + r.actualSec, 0);
  const totalDeltaSec = totalTargetSec - totalBaseSec;
  const totalDeltaPct = totalBaseSec > 1e-9 ? (totalDeltaSec / totalBaseSec) * 100 : 0;

  return { baseName: base.name, targetName: target.name, kpis, ops, totalBaseSec, totalTargetSec, totalDeltaSec, totalDeltaPct };
}
