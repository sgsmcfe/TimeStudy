import * as XLSX from 'xlsx';
import type { Project } from '../types/domain';
import { analyze, validObservation, rawDuration, unitTime, manualStandardFactor, referenceBaseSec } from '../engine/statistics';
import { computeYamazumi, evaluateScenario } from '../engine/yamazumi';
import { computeSpaghetti } from '../engine/spaghetti';
import { computeVsm } from '../engine/vsm';
import { computeCapacity, computeTakt, netShiftSec } from '../engine/capacity';
import { computePert } from '../engine/pert';
import { computeSmed, computeKaizenRoi } from '../engine/smed';
import { computeReba, computeRula } from '../engine/ergonomics';
import { defaultGovernance, defaultMethodology } from '../data/defaults';
import { round } from '../engine/timeFormat';

export const SHEET_NAMES = [
  'Summary & KPIs', 'Raw Observations', 'Operation Stats', 'Muda Pareto', 'Yamazumi Data',
  'Spaghetti & Travel', 'WIP & Mini-VSM', 'Capacity & Shifts', 'Kaizen Action Plan', 'PERT & Methodology',
  'Standard Work SOP', 'SMED & Ergonomics',
] as const;

type Row = (string | number | boolean)[];
const sheet = (rows: Row[]) => XLSX.utils.aoa_to_sheet(rows.length ? rows : [['(no data)']]);

export function buildStudyWorkbook(project: Project): XLSX.WorkBook {
  const a = analyze(project);
  const meth = { ...defaultMethodology(), ...(project.methodology ?? {}) };
  const sim = project.kaizen.active;
  const takt = computeTakt(project.takt);
  const yamOp = computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true }, a);
  const yamFut = computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true }, a);
  const yamSt = computeYamazumi(project, { view: 'station', metric: 'lrt', includeOffCycle: true }, a);
  const spag = computeSpaghetti(project, { route: 'astar', includeOffCycle: true }, a);
  const vsm = computeVsm(project, meth.vsmDefaultPace, a, { future: sim });
  const cap = computeCapacity(project.takt, (sim ? yamFut : yamOp).kpis.bottleneckSec, { meetsPct: meth.capacityMeetsPct, nearPct: meth.capacityNearPct });
  const pert = computePert(project, a, { future: sim, respectBuffers: true });
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;
  const opName2 = (id?: string) => (id ? opName(id) : '');
  const operator = (id?: string) => project.operators.find(o => o.id === id)?.name ?? '';
  const station = (id?: string) => project.stations.find(s => s.id === id)?.name ?? '';
  const location = (id?: string) => project.locations.find(l => l.id === id)?.name ?? '';
  const r = (n: number) => round(n, 2);
  const muda = (ids: string[], durs?: Record<string, number>) => ids.map(i => {
    const name = project.mudaTags.find(m => m.id === i)?.name ?? i;
    const d = durs?.[i];
    return typeof d === 'number' && Number.isFinite(d) ? `${name} (${r(d)}s)` : name;
  }).join(', ');

  const wb = XLSX.utils.book_new();

  const summary: Row[] = [
    ['TimeStudy export', project.name], ['Exported at', new Date().toISOString()],
    ['Active mode', sim ? 'Kaizen Simulation' : 'Measured'],
    ['Methodology', `${meth.referenceBasis.toUpperCase()} · Rating ${meth.performanceRatingPct}% · PFD +${meth.pfdAllowancePct}% (×${round(manualStandardFactor(meth), 3)})`], [],
    ['KPI', 'Value'],
    ['Takt time (s)', r(takt.taktSec)],
    ['Bottleneck — Measured (s)', r(yamOp.kpis.bottleneckSec)],
    ['Bottleneck — Future Simulation (s)', r(yamFut.kpis.bottleneckSec)],
    ['Sum of loads (s)', r((sim ? yamFut : yamOp).kpis.sumLoad)],
    ['Line balance efficiency (%)', r((sim ? yamFut : yamOp).kpis.lbePct)],
    ['Theoretical headcount', r((sim ? yamFut : yamOp).kpis.headcountRaw)],
    ['Headcount (rounded up)', (sim ? yamFut : yamOp).kpis.headcount],
    ['VA share (%)', r((sim ? yamFut : yamOp).kpis.vaPct)],
    ['Off-cycle share (%)', r((sim ? yamFut : yamOp).kpis.offCyclePct)],
    ['Total lost time vs LRT (s)', r(a.totalLostSec)], ['Unexplained lost time (s)', r(a.unexplainedLostSec)],
    ['PERT critical path (s)', r(pert.projectDurationSec)],
    ['Observations', project.observations.length], ['Operations', project.operations.length],
    ['Operators', project.operators.length], ['Stations', project.stations.length],
    ['Walking per piece (m)', r(spag.totalPerPiece)], ['Walking time per piece (s)', r(spag.walkSecPerPiece)],
    ['Lead time (s)', r(vsm.leadSec)], ['PCE (%)', r(vsm.pcePct)],
  ];
  XLSX.utils.book_append_sheet(wb, sheet(summary), SHEET_NAMES[0]);

  const raw: Row[] = [['ID', 'Video', 'Operation', 'Operator', 'Station', 'Location', 'Start (s)', 'End (s)', 'Raw (s)', 'Batch', 'Batch size', 'Unit time (s)', 'Muda', 'Note', 'Excluded', 'Cycle']];
  for (const o of project.observations) {
    raw.push([o.id, project.videos.find(v => v.id === o.videoId)?.name ?? o.videoId, opName(o.operationId), operator(o.operatorId), station(o.stationId), location(o.locationId),
      r(o.startSec), r(o.endSec), r(rawDuration(o)), o.batchMode, o.batchSize, r(unitTime(rawDuration(o), o.batchSize)), muda(o.mudaTagIds, o.mudaDurations), o.kaizenNote, o.excluded, o.cycleIndex ?? '']);
  }
  XLSX.utils.book_append_sheet(wb, sheet(raw), SHEET_NAMES[1]);

  const stats: Row[] = [['Operation', 'Scope', 'Category', 'N', 'LRT (s)', 'Mean (s)', 'Median (s)', 'Min (s)', 'Max (s)', 'Std dev', 'CV (%)', 'Mean excess (s)', 'Max spread (s)', 'Low repeatability', 'Manual LRT', 'Required N', 'Margin ±%', 'Sample Sufficient', 'Outliers', 'Rating %', 'PFD %']];
  for (const op of [...project.operations].sort((x, y) => x.sequenceOrder - y.sequenceOrder)) {
    const s = a.ops[op.id];
    const rating = op.category === 'MACHINE' ? 100 : (op.ratingPctOverride ?? meth.performanceRatingPct);
    const pfd = op.category === 'MACHINE' ? 0 : (op.pfdPctOverride ?? meth.pfdAllowancePct);
    if (!s) { stats.push([op.name, op.scope, op.category, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, false, false, 0, 0, false, 0, rating, pfd]); continue; }
    stats.push([op.name, op.scope, op.category, s.n, r(s.lrt), r(s.mean), r(s.median), r(s.min), r(s.max), r(s.std), r(s.cv), r(s.meanExcess), r(s.maxSpread), s.lowRepeatability, s.manualOverride, s.requiredN, r(s.achievedErrorPct), s.sampleSufficient, s.outlierIds.length, rating, pfd]);
  }
  XLSX.utils.book_append_sheet(wb, sheet(stats), SHEET_NAMES[2]);

  const par: Row[] = [['Muda category', 'Lost time (s)', 'Share (%)', 'Cumulative (%)', 'Unexplained']];
  for (const p of a.pareto) par.push([p.name, r(p.lostSec), r(p.pct), r(p.cumPct), p.unexplained]);
  XLSX.utils.book_append_sheet(wb, sheet(par), SHEET_NAMES[3]);

  const yam: Row[] = [['View', 'Bar', 'VA (s)', 'NNVA (s)', 'Muda (s)', 'Machine (s)', 'Off-cycle (s)', 'Variation (s)', 'Total (s)', 'Takt (s)', 'Over takt']];
  for (const [vn, y] of [['Operator (Measured)', yamOp], ['Operator (Simulation)', yamFut], ['Station (Measured)', yamSt]] as const)
    for (const b of y.bars) yam.push([vn, b.label, r(b.va), r(b.nnva), r(b.muda), r(b.machine), r(b.offCycle), r(b.variation), r(b.total), r(y.kpis.taktSec), b.total > y.kpis.taktSec]);
  XLSX.utils.book_append_sheet(wb, sheet(yam), SHEET_NAMES[4]);

  const sp: Row[] = [['From', 'To', 'Kind', 'Count', 'Meters / trip', 'Path blocked']];
  for (const f of spag.flows) sp.push([spag.nodeLabels[f.from] ?? f.from, spag.nodeLabels[f.to] ?? f.to, f.kind, f.count, r(f.meters), f.blocked]);
  sp.push([], ['Cyclic m/piece', r(spag.cyclicPerPiece)], ['Off-cycle m/piece', r(spag.offCyclePerPiece)], ['Total m/piece', r(spag.totalPerPiece)], ['Walk sec/piece', r(spag.walkSecPerPiece)], ['Total m/shift', r(spag.perShift)], ['Walk min/shift', r(spag.walkSecPerShift / 60)]);
  for (const [k, v] of Object.entries(spag.byOperator)) sp.push([`Operator ${operator(k) || k} (m)`, r(v)]);
  XLSX.utils.book_append_sheet(wb, sheet(sp), SHEET_NAMES[5]);

  const vs: Row[] = [['Buffer', 'WIP min', 'WIP avg', 'WIP max', 'Capacity', 'Wait (s)', 'Overflow']];
  for (const b of vsm.buffers) vs.push([b.buffer.name, b.buffer.wipMin, b.buffer.wipAvg, b.buffer.wipMax, b.buffer.maxCapacity, r(b.waitSec), b.overflow]);
  vs.push([], ['Process time (s)', r(vsm.processSec)], ['VA (s)', r(vsm.vaSec)], ['Wait (s)', r(vsm.waitSec)], ['Lead time (s)', r(vsm.leadSec)], ['PCE (%)', r(vsm.pcePct)], ['Total WIP', r(vsm.totalWip)]);
  XLSX.utils.book_append_sheet(wb, sheet(vs), SHEET_NAMES[6]);

  const cp: Row[] = [['Net shift (s)', netShiftSec(project.takt)], ['Demand / week', r(cap.demandPerWeek)], ['Cycle used (s)', r(cap.cycleSec)], [],
    ['Regime', 'Shifts/week', 'Pieces/shift (net)', 'Pieces/week (net)', 'Pieces/year (net)', 'Utilization (%)', 'Status']];
  for (const x of cap.rows) cp.push([x.regime.label, x.regime.shiftsPerWeek, Math.floor(x.perShiftNet), Math.floor(x.weeklyNet), Math.floor(x.annualNet), r(x.utilizationPct), x.status]);
  if (project.kaizen.scenarios?.length) {
    cp.push([], ['Flexible Staffing Scenarios (Shojinka)'], ['Scenario', 'Operators', 'Target Takt (s)', 'Bottleneck (s)', 'LBE (%)', 'Pcs/hour (net)', 'Pcs/shift (net)', 'Pcs/week (net)', 'Over Takt']);
    for (const sc of project.kaizen.scenarios) {
      const ev = evaluateScenario(project, sc, { metric: 'lrt', includeOffCycle: true }, a);
      cp.push([sc.name, sc.operatorCount, r(sc.taktSeconds), r(ev.yam.kpis.bottleneckSec), r(ev.yam.kpis.lbePct), Math.floor(ev.perHourNet), Math.floor(ev.perShiftNet), Math.floor(ev.weeklyNet), ev.overTakt]);
    }
  }
  XLSX.utils.book_append_sheet(wb, sheet(cp), SHEET_NAMES[7]);

  const kz: Row[] = [];
  const pdca = project.kaizen.pdca ?? [];
  if (pdca.length) {
    kz.push(['PDCA Action Plan'], ['Phase', 'Source', 'Title', 'Owner', 'Due date', 'Operations', 'Target Muda', 'Est. gain', 'Simulated', 'Note']);
    for (const act of pdca) {
      kz.push([
        act.phase, act.source ?? 'general', act.title, act.owner, act.dueDate,
        act.operationIds.map(opName).join(', '),
        act.mudaTagId ? (project.mudaTags.find(m => m.id === act.mudaTagId)?.name ?? act.mudaTagId) : '',
        act.reductionMode === 'pct' ? `-${r(act.reductionValue)}%` : `-${r(act.reductionValue)}s`,
        act.enabled, act.note,
      ]);
    }
    kz.push([]);
  }
  kz.push(['Operation', 'Note', 'Muda', 'Lost (s)', 'Video', 'At (s)']);
  for (const k of a.kaizen) kz.push([opName2(k.operationId), k.note, k.mudaNames.join(', '), r(k.lostSec), project.videos.find(v => v.id === k.videoId)?.name ?? '', k.startSec === undefined ? '' : r(k.startSec)]);
  XLSX.utils.book_append_sheet(wb, sheet(kz), SHEET_NAMES[8]);

  const pm: Row[] = [
    ['PERT & Precedence Network'],
    ['Operation', 'Duration (s)', 'Predecessors', 'ES (s)', 'EF (s)', 'LS (s)', 'LF (s)', 'Slack (s)', 'Critical', 'Shared Baton Zone'],
    ...pert.nodes.map(n => [
      n.op.name, r(n.durationSec), n.predecessorIds.map(opName).join(', '),
      r(n.es), r(n.ef), r(n.ls), r(n.lf), r(n.slack), n.critical, n.sharedStation,
    ]),
    [],
    ['Calculation Methodology Parameters'],
    ['Reference basis', meth.referenceBasis],
    ['Performance rating (%)', meth.performanceRatingPct],
    ['PFD allowance (%)', meth.pfdAllowancePct],
    ['Manual std multiplier', round(manualStandardFactor(meth), 4)],
    ['LRT tolerance (%)', project.lrt.tolerancePct],
    ['LRT tolerance (s)', project.lrt.toleranceSec],
    ['LRT min repeats', project.lrt.minRepeats],
    ['Spike threshold (%)', project.lrt.variationThresholdPct],
    ['CV % warning', meth.cvWarningPct],
    ['Capacity meets <= (%)', meth.capacityMeetsPct],
    ['Capacity near <= (%)', meth.capacityNearPct],
    ['Walking speed (m/s)', meth.walkingSpeedMps],
    ['VSM default pace', meth.vsmDefaultPace],
    [],
    ['Shared Baton Zones'],
    ['Station', 'Eligible Operators', 'Parallel Count'],
    ...project.stations.map(s => [
      s.name, (s.sharedOperatorIds ?? []).map(operator).join(', '), project.kaizen.stationParallel?.[s.id] ?? 1,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, sheet(pm), SHEET_NAMES[9]);

  const gov = { ...defaultGovernance(), ...(project.governance ?? {}) };
  const sopRows: Row[] = [
    ['Standard Work SOP & Governance'],
    ['Status', gov.status, 'Version', gov.version, 'Author', gov.author, 'Reviewer', gov.reviewer, 'Effective Date', gov.effectiveDate],
    [],
    ['Seq', 'Code', 'Operation', 'Scope', 'Category', 'Station', 'Operator', 'Std Time (s)', 'Key Points (How)', 'Reasons (Why)', 'Safety', 'Quality Check', 'Tools & Parts', 'MOST Formula'],
  ];
  for (const op of [...project.operations].sort((x, y) => x.sequenceOrder - y.sequenceOrder)) {
    const stdSec = op.scope === 'off_cycle'
      ? r(a.offCycle[op.id]?.unitSec ?? 0)
      : r(referenceBaseSec(a.ops[op.id], op, project.methodology));
    sopRows.push([
      op.sequenceOrder, op.code, op.name, op.scope, op.category,
      station(op.defaultStationId), operator(op.defaultOperatorId), stdSec,
      op.sop?.keyPoints ?? '', op.sop?.reasons ?? '', op.sop?.safetyNotes ?? '',
      op.sop?.qualityCheck ?? '', op.sop?.toolsAndParts ?? '', op.mostCode ?? '',
    ]);
  }
  XLSX.utils.book_append_sheet(wb, sheet(sopRows), SHEET_NAMES[10]);

  const smed = computeSmed(project, a, { future: sim });
  const roi = computeKaizenRoi(project, a);
  const smedErgo: Row[] = [
    ['SMED Workshop Summary'],
    ['Sequential Total (s)', 'IED Downtime Before (s)', 'IED Downtime After (s)', 'External OED (s)', 'Downtime Saved (s)', 'Saved (%)', 'Crews', 'Lot Before', 'Recommended EPEI Lot'],
    [r(smed.sequentialTotalSec), r(smed.internalDowntimeBeforeSec), r(smed.internalDowntimeAfterSec), r(smed.externalRunSec), r(smed.downtimeSavedSec), r(smed.downtimeSavedPct), smed.crewCount, smed.lotSizeBefore, smed.recommendedLotSizeAfter],
    [],
    ['SMED Changeover Tasks'],
    ['Code', 'Operation', 'Type', 'Crew #', 'Before (s)', 'After (s)', 'Start (s)', 'End (s)'],
    ...smed.tasks.map(t => [t.op.code, t.op.name, t.smedType, t.crewIndex, r(t.beforeSec), r(t.afterSec), r(t.startSec), r(t.endSec)]),
    [],
    ['Kaizen Financial ROI & Payback'],
    ['Currency', 'Annual Demand (pcs)', 'Labor Savings/yr', 'SMED Savings/yr', 'Total Annual Savings', 'Total CapEx', 'Net Year-1 Benefit', 'Payback (months)'],
    [roi.currency, Math.round(roi.annualDemandPcs), r(roi.laborSavingsPerYear), r(roi.smedSavingsPerYear), r(roi.totalAnnualSavings), r(roi.totalCapex), r(roi.netFirstYearBenefit), r(roi.paybackMonths)],
    [],
    ['Ergonomic Risk Assessment (REBA / RULA)'],
    ['Operation', 'Assessed', 'REBA Score', 'REBA Risk', 'RULA Score', 'RULA Action', 'Note'],
    ...[...project.operations].sort((x, y) => x.sequenceOrder - y.sequenceOrder).map(op => {
      const reba = computeReba(op.ergo);
      const rula = computeRula(op.ergo);
      return [op.name, reba.assessed, reba.finalScore, reba.actionLabel, rula.finalScore, rula.actionLabel, op.ergo?.note ?? ''];
    }),
  ];
  XLSX.utils.book_append_sheet(wb, sheet(smedErgo), SHEET_NAMES[11]);

  void validObservation;
  return wb;
}

export function workbookToBuffer(wb: XLSX.WorkBook): Uint8Array {
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

export const safeFileName = (s: string) => (s.trim().replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '') || 'study').slice(0, 80);

export function downloadStudyWorkbook(project: Project): void {
  const buf = workbookToBuffer(buildStudyWorkbook(project));
  const blob = new Blob([buf as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${safeFileName(project.name)}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
