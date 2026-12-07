import type { Operation, Project } from '../types/domain';
import { defaultCosting } from '../data/defaults';
import { analyze, standardizeManualSec, type Analysis } from './statistics';
import { computeOpKaizen, computeYamazumi, type YamMetric } from './yamazumi';
import { demandPerWeek } from './capacity';
import { clamp, EPS, safe } from './timeFormat';

export interface SmedTaskResult {
  op: Operation;
  smedType: 'internal' | 'external';
  crewIndex: number;
  baselineSmedType: 'internal' | 'external';
  baselineCrewIndex: number;
  isMeasured: boolean;
  obsCount: number;
  beforeSec: number;
  afterSec: number;
  startSec: number;
  endSec: number;
}

export interface SmedLane {
  key: string;
  label: string;
  kind: 'internal' | 'external';
  totalSec: number;
  items: SmedTaskResult[];
}

export interface SmedResult {
  tasks: SmedTaskResult[];
  lanes: SmedLane[];
  sequentialTotalSec: number;
  internalDowntimeBeforeSec: number;
  internalDowntimeAfterSec: number;
  externalRunSec: number;
  downtimeSavedSec: number;
  downtimeSavedPct: number;
  crewCount: number;
  lotSizeBefore: number;
  recommendedLotSizeAfter: number;
}

/**
 * SMED (Single-Minute Exchange of Die) calculation engine across Shingo's 4 stages:
 * 1. Measure sequential changeover tasks (off_cycle `per_changeover` or tagged `smedType`)
 * 2. Separate Internal (IED, machine stopped) vs External (OED, masked while machine runs) — baseline or via PDCA `smedEffect`
 * 3. Parallelize internal tasks across 1..K crews (pit-crew schedule) — baseline or via PDCA `smedEffect`
 * 4. Apply Kaizen/PDCA duration reductions to compute downtime saved & new recommended lot size (EPEI)
 */
export function computeSmed(
  project: Project,
  analysis: Analysis = analyze(project),
  opts?: { future?: boolean },
): SmedResult {
  const future = opts?.future ?? project.kaizen.active;
  const changeoverOps = [...project.operations]
    .filter(o => o.scope === 'off_cycle' && (o.frequencyConfig?.mode === 'per_changeover' || o.smedType !== undefined))
    .sort((a, b) => a.sequenceOrder - b.sequenceOrder);

  const enabledPdca = future ? (project.kaizen.pdca ?? []).filter(a => a.enabled) : [];

  let sequentialTotalSec = 0;
  let externalRunSec = 0;
  let maxCrew = 1;

  const rawTasks = changeoverOps.map(op => {
    const rawStat = analysis.offCycle[op.id];
    const beforeSec = standardizeManualSec(rawStat?.rawSec ?? 0, op.category, project.methodology, op);
    let afterSec = beforeSec;
    const baselineSmedType: 'internal' | 'external' = op.smedType ?? 'internal';
    const baselineCrewIndex = clamp(Math.floor(safe(op.smedCrewIndex, 1)), 1, 8);
    let smedType: 'internal' | 'external' = baselineSmedType;
    let crewIndex = baselineCrewIndex;

    if (future) {
      const prev = computeOpKaizen(project, op, 'lrt', analysis, true);
      if (prev.beforeSec > EPS) afterSec = beforeSec * (prev.afterSec / prev.beforeSec);
      for (const act of enabledPdca) {
        if (!act.operationIds.includes(op.id) || !act.smedEffect) continue;
        if (act.smedEffect.kind === 'externalize') smedType = 'external';
        else if (act.smedEffect.kind === 'parallelize') {
          crewIndex = clamp(Math.floor(safe(act.smedEffect.targetCrewIndex, 2)), 1, 8);
        }
      }
    }
    if (smedType === 'internal') maxCrew = Math.max(maxCrew, crewIndex);
    sequentialTotalSec += beforeSec;
    const obsCount = rawStat?.n ?? 0;
    const isMeasured = rawStat?.source === 'video';
    return { op, smedType, crewIndex, baselineSmedType, baselineCrewIndex, isMeasured, obsCount, beforeSec, afterSec };
  });

  // Pack crew lanes sequentially
  const crewClockBefore = new Map<number, number>();
  const crewClockAfter = new Map<number, number>();
  const crewItems = new Map<number, SmedTaskResult[]>();
  const extItems: SmedTaskResult[] = [];
  let extClock = 0;

  for (const t of rawTasks) {
    if (t.baselineSmedType === 'internal') {
      crewClockBefore.set(t.baselineCrewIndex, (crewClockBefore.get(t.baselineCrewIndex) ?? 0) + t.beforeSec);
    }
  }

  const tasks: SmedTaskResult[] = rawTasks.map(t => {
    if (t.smedType === 'external') {
      const item: SmedTaskResult = { ...t, startSec: extClock, endSec: extClock + t.afterSec };
      extClock += t.afterSec;
      externalRunSec += t.afterSec;
      extItems.push(item);
      return item;
    }
    const ca = crewClockAfter.get(t.crewIndex) ?? 0;
    const item: SmedTaskResult = { ...t, startSec: ca, endSec: ca + t.afterSec };
    crewClockAfter.set(t.crewIndex, ca + t.afterSec);
    const arr = crewItems.get(t.crewIndex) ?? [];
    arr.push(item);
    crewItems.set(t.crewIndex, arr);
    return item;
  });

  const lanes: SmedLane[] = [];
  let internalDowntimeBeforeSec = 0;
  for (const totB of crewClockBefore.values()) {
    internalDowntimeBeforeSec = Math.max(internalDowntimeBeforeSec, totB);
  }
  let internalDowntimeAfterSec = 0;
  for (let c = 1; c <= maxCrew; c++) {
    const items = crewItems.get(c) ?? [];
    const tot = crewClockAfter.get(c) ?? 0;
    internalDowntimeAfterSec = Math.max(internalDowntimeAfterSec, tot);
    if (items.length || c === 1) {
      lanes.push({ key: `crew-${c}`, label: `Crew ${c} · Internal (IED)`, kind: 'internal', totalSec: tot, items });
    }
  }
  if (extItems.length) {
    lanes.push({ key: 'external', label: 'External · Machine Running (OED)', kind: 'external', totalSec: externalRunSec, items: extItems });
  }

  const downtimeSavedSec = Math.max(0, sequentialTotalSec - internalDowntimeAfterSec);
  const downtimeSavedPct = sequentialTotalSec > EPS ? (downtimeSavedSec / sequentialTotalSec) * 100 : 0;

  const lotSizes = changeoverOps.map(o => safe(o.frequencyConfig?.piecesInterval, 0)).filter(x => x > 0);
  const lotSizeBefore = lotSizes.length ? Math.round(Math.max(...lotSizes)) : 100;
  const recommendedLotSizeAfter = sequentialTotalSec > EPS
    ? Math.max(1, Math.round(lotSizeBefore * (internalDowntimeAfterSec / sequentialTotalSec)))
    : lotSizeBefore;

  return {
    tasks,
    lanes,
    sequentialTotalSec,
    internalDowntimeBeforeSec,
    internalDowntimeAfterSec,
    externalRunSec,
    downtimeSavedSec,
    downtimeSavedPct,
    crewCount: maxCrew,
    lotSizeBefore,
    recommendedLotSizeAfter,
  };
}

export interface KaizenRoiResult {
  currency: string;
  annualDemandPcs: number;
  manualSecCur: number;
  manualSecFut: number;
  secSavedPerPiece: number;
  laborHoursSavedPerYear: number;
  laborSavingsPerYear: number;
  smedHoursSavedPerYear: number;
  smedSavingsPerYear: number;
  totalAnnualSavings: number;
  totalCapex: number;
  netFirstYearBenefit: number;
  paybackMonths: number;
}

/** Compute annualized financial ROI & CapEx payback combining direct labor savings and SMED downtime savings. */
export function computeKaizenRoi(
  project: Project,
  analysis: Analysis = analyze(project),
  metric: YamMetric = 'lrt',
): KaizenRoiResult {
  const dc = defaultCosting();
  const cost = {
    currency: project.costing?.currency ?? dc.currency,
    laborRatePerHour: Math.max(0, safe(project.costing?.laborRatePerHour, dc.laborRatePerHour)),
    machineDowntimeRatePerHour: Math.max(0, safe(project.costing?.machineDowntimeRatePerHour, dc.machineDowntimeRatePerHour)),
    changeoversPerWeek: Math.max(0, safe(project.costing?.changeoversPerWeek, dc.changeoversPerWeek)),
  };

  const yamCur = computeYamazumi(project, { view: 'operator', metric, includeOffCycle: true, future: false }, analysis);
  const yamFut = computeYamazumi(project, { view: 'operator', metric, includeOffCycle: true, future: true }, analysis);
  const manualSecCur = yamCur.bars.reduce((s, b) => s + b.manual + b.variation, 0);
  const manualSecFut = yamFut.bars.reduce((s, b) => s + b.manual + b.variation, 0);
  const secSavedPerPiece = Math.max(0, manualSecCur - manualSecFut);

  const weeks = Math.max(1, safe(project.takt.workingWeeksPerYear, 47));
  const annualDemandPcs = Math.max(0, demandPerWeek(project.takt) * weeks);
  const laborHoursSavedPerYear = (secSavedPerPiece * annualDemandPcs) / 3600;
  const laborSavingsPerYear = laborHoursSavedPerYear * cost.laborRatePerHour;

  const smed = computeSmed(project, analysis, { future: true });
  const smedHoursSavedPerYear = (smed.downtimeSavedSec * cost.changeoversPerWeek * weeks) / 3600;
  const smedSavingsPerYear = smedHoursSavedPerYear * cost.machineDowntimeRatePerHour;

  const totalAnnualSavings = laborSavingsPerYear + smedSavingsPerYear;
  const totalCapex = (project.kaizen.pdca ?? [])
    .filter(a => a.enabled)
    .reduce((s, a) => s + Math.max(0, safe(a.capexCost, 0)), 0);
  const netFirstYearBenefit = totalAnnualSavings - totalCapex;
  const paybackMonths = totalCapex > 0 && totalAnnualSavings > EPS ? (totalCapex / totalAnnualSavings) * 12 : 0;

  return {
    currency: cost.currency,
    annualDemandPcs,
    manualSecCur,
    manualSecFut,
    secSavedPerPiece,
    laborHoursSavedPerYear,
    laborSavingsPerYear,
    smedHoursSavedPerYear,
    smedSavingsPerYear,
    totalAnnualSavings,
    totalCapex,
    netFirstYearBenefit,
    paybackMonths,
  };
}
