import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { emptyProject } from '../../data/defaults';
import { buildDemoProject } from '../../data/demoProject';
import { analyze, manualStandardFactor } from '../statistics';
import { computeYamazumi, computeOpKaizen, computeSimulatedPareto, generateStaffingScenarios, autoBalanceSharedZones, evaluateScenario } from '../yamazumi';
import { observedGantt, standardGantt } from '../gantt';
import { computePert, checkPrecedenceViolations, wouldCreateCycle } from '../pert';
import { computeVsm } from '../vsm';
import { computeCapacity, computeShiftModulatedCapacity, shiftsPerDayForRegime } from '../capacity';
import { computeSpaghetti } from '../spaghetti';
import { sanitizeProject } from '../sanitizer';
import { buildStudyWorkbook, workbookToBuffer, SHEET_NAMES } from '../../export/excelExport';
import type { Category, Project } from '../../types/domain';

function seededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function assertAllFinite(vals: number[], label: string) {
  for (const v of vals) {
    expect(Number.isFinite(v), `${label} had non-finite value: ${v}`).toBe(true);
  }
}

describe('Deep Audit & Stress Simulations', () => {
  it('Simulation 1: Cross-engine coherence (Rating/PFD + Parallel + Masked + Split + PDCA + Muda Sim + Baton Zone + PERT + Buffer)', () => {
    const p = buildDemoProject();
    // Configure complex realistic factory simulation
    p.methodology = {
      referenceBasis: 'mean',
      performanceRatingPct: 108,
      pfdAllowancePct: 12,
      capacityMeetsPct: 85,
      capacityNearPct: 95,
      cvWarningPct: 12,
      walkingSpeedMps: 1.25,
      vsmDefaultPace: 'takt',
    };
    const factor = manualStandardFactor(p.methodology);
    expect(factor).toBeCloseTo(1.08 * 1.12, 6);

    // Parallel station ST2 ×2 & Shared Baton Zone on ST2 between Op1 & Op2
    const st2 = p.stations[1]!;
    st2.sharedOperatorIds = [p.operators[0]!.id, p.operators[1]!.id];
    p.kaizen.active = true;
    p.kaizen.stationParallel = { [st2.id]: 2 };

    // Chain PERT predecessors across all cyclic ops
    const cyclic = [...p.operations].filter(o => o.scope === 'cyclic').sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    for (let i = 1; i < cyclic.length; i++) cyclic[i]!.predecessorIds = [cyclic[i - 1]!.id];

    // Add PDCA + Muda simulator reduction
    p.kaizen.mudaReductionPct = { 'muda-motion': 50 };
    p.kaizen.pdca = [
      { id: 'p1', title: 'Jig speedup', phase: 'D', source: 'yamazumi', owner: 'Eng', dueDate: '2026-12-31', operationIds: [cyclic[0]!.id], reductionMode: 'pct', reductionValue: 25, enabled: true, note: '' },
    ];

    const a = analyze(p);

    // Auto-balance shared Baton Zone -> MUST produce 0 PERT violations!
    p.kaizen.moves = autoBalanceSharedZones(p, { metric: 'lrt', includeOffCycle: true }, a);
    const barRank: Record<string, number> = {};
    p.operators.forEach((o, i) => { barRank[o.id] = i; });
    const opToBar: Record<string, string> = {};
    cyclic.forEach(op => { opToBar[op.id] = p.kaizen.moves[op.id] || op.defaultOperatorId || p.operators[0]!.id; });
    const violations = checkPrecedenceViolations(p, opToBar, barRank, k => k);
    expect(violations.length).toBe(0);

    // Cross-engine duration check: Gantt SWCT vs PERT vs computeOpKaizen
    const sw = standardGantt(p, 'operator', a, { future: true });
    const pert = computePert(p, a, { future: true, respectBuffers: true });
    const vsm = computeVsm(p, 'takt', a, { future: true });
    const yam = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true }, a);

    for (const op of cyclic) {
      const stId = op.defaultStationId;
      const par = stId ? Math.max(1, p.kaizen.stationParallel?.[stId] ?? 1) : 1;
      const expected = computeOpKaizen(p, op, 'lrt', a, true).afterSec / par;
      expect(pert.nodeMap[op.id]!.durationSec).toBeCloseTo(expected, 5);
      const swItem = sw.lanes.flatMap(l => l.items).find(i => i.operationId === op.id);
      expect(swItem).toBeDefined();
      expect(swItem!.end - swItem!.start).toBeCloseTo(expected, 5);
    }

    // Shojinka 1->4 respects stationParallel and evaluates cleanly
    const scenarios = generateStaffingScenarios(p, 4, { metric: 'lrt', includeOffCycle: true }, a);
    expect(scenarios.length).toBe(4);
    for (const sc of scenarios) {
      const ev = evaluateScenario(p, sc, { metric: 'lrt', includeOffCycle: true }, a);
      assertAllFinite([ev.yam.kpis.bottleneckSec, ev.yam.kpis.lbePct, ev.weeklyNet], `scenario ${sc.name}`);
    }

    // Excel 10-sheet export round-trip
    const wb = XLSX.read(workbookToBuffer(buildStudyWorkbook(p)), { type: 'array' });
    expect(wb.SheetNames).toEqual([...SHEET_NAMES]);
    expect(vsm.pcePct).toBeGreaterThanOrEqual(0);
    expect(vsm.pcePct).toBeLessThanOrEqual(100);
    expect(yam.kpis.bottleneckSec).toBeGreaterThan(0);
  });

  it('Simulation 2: Monte Carlo fuzzing across 50 randomized industrial lines — 0 crashes, 0 NaN/Infinity, invariants hold', () => {
    const rand = seededRng(20261202);
    const cats: Category[] = ['VA', 'NNVA', 'MUDA', 'MACHINE'];
    const bases = ['lrt', 'mean', 'median', 'min'] as const;

    for (let trial = 0; trial < 50; trial++) {
      const p = emptyProject(`Fuzz-${trial}`);
      const nOps = 1 + Math.floor(rand() * 5);
      const nSt = 1 + Math.floor(rand() * 5);
      const nTasks = Math.floor(rand() * 14); // includes 0-task case!

      for (let i = 0; i < nOps; i++) {
        p.operators.push({ id: `o${i}`, name: `Op ${i + 1}`, code: `O${i + 1}`, color: '#10b981', role: 'line' });
      }
      for (let i = 0; i < nSt; i++) {
        const shared = nOps >= 2 && rand() < 0.3 ? [p.operators[0]!.id, p.operators[1]!.id] : undefined;
        p.stations.push({ id: `s${i}`, name: `St ${i + 1}`, code: `S${i + 1}`, color: '#0ea5e9', order: i, ...(shared ? { sharedOperatorIds: shared } : {}) });
      }
      for (let i = 0; i < nTasks; i++) {
        const isOff = rand() < 0.2;
        const cat = cats[Math.floor(rand() * cats.length)]!;
        const opId = `t${i}`;
        const stId = p.stations[i % nSt]!.id;
        const oprId = p.operators[i % nOps]!.id;
        p.operations.push({
          id: opId, sequenceOrder: i, name: `Task ${i}`, code: `T${i}`,
          scope: isOff ? 'off_cycle' : 'cyclic', category: isOff ? 'NNVA' : cat,
          defaultStationId: stId, defaultOperatorId: oprId,
          batchMode: rand() < 0.2 ? 'batch' : 'one_piece', defaultBatchSize: rand() < 0.2 ? 1 + Math.floor(rand() * 5) : 1,
          ...(isOff ? { frequencyConfig: { mode: rand() < 0.5 ? 'every_x_pieces' : 'per_time_interval', piecesInterval: 1 + Math.floor(rand() * 20), timeIntervalSec: 600 + Math.floor(rand() * 3600), manualDurationSec: 5 + rand() * 30 } } : {}),
          defaultMudaTagIds: rand() < 0.3 ? [p.mudaTags[0]!.id] : [], kaizenNote: '',
        });
      }

      // Random acyclic PERT links
      const cyc = p.operations.filter(o => o.scope === 'cyclic');
      for (let i = 1; i < cyc.length; i++) {
        if (rand() < 0.6) {
          const pred = cyc[Math.floor(rand() * i)]!;
          if (!wouldCreateCycle(p.operations, pred.id, cyc[i]!.id)) {
            cyc[i]!.predecessorIds = [pred.id];
          }
        }
      }

      // Random WIP buffers
      if (cyc.length >= 2 && rand() < 0.5) {
        p.buffers.push({ id: 'b0', name: 'Buf 0', afterOperationId: cyc[0]!.id, wipMin: 1, wipAvg: 2, wipMax: 4, maxCapacity: 10, transferBatchSize: 1, note: '' });
      }

      // Random observations
      let clk = 0;
      for (const op of p.operations) {
        const samples = Math.floor(rand() * 6);
        for (let k = 0; k < samples; k++) {
          const dur = rand() * 25;
          p.observations.push({
            id: `obs-${op.id}-${k}`, videoId: 'v0', operationId: op.id,
            operatorId: op.defaultOperatorId!, stationId: op.defaultStationId,
            startSec: clk, endSec: clk + dur, batchMode: op.batchMode, batchSize: op.defaultBatchSize,
            mudaTagIds: rand() < 0.25 ? [p.mudaTags[Math.floor(rand() * p.mudaTags.length)]!.id] : [],
            kaizenNote: '', excluded: rand() < 0.1, cycleIndex: k,
          });
          clk += dur;
        }
      }

      p.methodology = {
        referenceBasis: bases[Math.floor(rand() * bases.length)]!,
        performanceRatingPct: 70 + Math.floor(rand() * 60),
        pfdAllowancePct: Math.floor(rand() * 25),
        capacityMeetsPct: 80 + Math.floor(rand() * 15),
        capacityNearPct: 95 + Math.floor(rand() * 15),
        cvWarningPct: 10 + Math.floor(rand() * 20),
        walkingSpeedMps: 0.8 + rand() * 1.0,
        vsmDefaultPace: rand() < 0.5 ? 'takt' : 'bottleneck',
      };
      p.kaizen.active = rand() < 0.5;
      p.kaizen.eliminateMuda = rand() < 0.3;
      p.kaizen.eliminateVariation = rand() < 0.3;
      if (p.stations.length) p.kaizen.stationParallel = { [p.stations[0]!.id]: 1 + Math.floor(rand() * 3) };

      const a = analyze(p);
      // Pareto conservation invariant
      const sumPareto = a.pareto.reduce((s, r) => s + r.lostSec, 0);
      expect(sumPareto).toBeCloseTo(a.totalLostSec, 5);

      const y1 = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: p.kaizen.active }, a);
      const y2 = computeYamazumi(p, { view: 'station', metric: 'lrt_var', includeOffCycle: true, future: p.kaizen.active }, a);
      assertAllFinite([y1.kpis.bottleneckSec, y1.kpis.lbePct, y1.kpis.headcountRaw, y2.kpis.bottleneckSec], `trial ${trial} yam`);
      expect(y1.kpis.lbePct).toBeGreaterThanOrEqual(0);
      expect(y1.kpis.lbePct).toBeLessThanOrEqual(100.01);

      const simPar = computeSimulatedPareto(p, a);
      for (const r of simPar) assertAllFinite([r.beforeSec, r.afterSec, r.gainSec], `trial ${trial} simPareto`);

      const sw = standardGantt(p, 'operator', a, { future: p.kaizen.active });
      const og = observedGantt(p, { group: 'operator' });
      assertAllFinite([sw.maxSec, sw.totalWaitSec, og.length], `trial ${trial} gantt`);

      const pert = computePert(p, a, { future: p.kaizen.active, respectBuffers: true });
      assertAllFinite([pert.projectDurationSec], `trial ${trial} pert`);
      for (const n of pert.nodes) {
        expect(n.slack).toBeGreaterThanOrEqual(-1e-6);
        expect(n.ef).toBeCloseTo(n.es + n.durationSec, 5);
      }

      const vsm = computeVsm(p, p.methodology.vsmDefaultPace, a, { future: p.kaizen.active });
      assertAllFinite([vsm.leadSec, vsm.pcePct, vsm.waitSec], `trial ${trial} vsm`);
      expect(vsm.pcePct).toBeGreaterThanOrEqual(0);
      expect(vsm.pcePct).toBeLessThanOrEqual(100.01);

      const cap = computeCapacity(p.takt, y1.kpis.bottleneckSec, { meetsPct: p.methodology.capacityMeetsPct, nearPct: p.methodology.capacityNearPct });
      for (const r of cap.rows) assertAllFinite([r.weeklyNet, r.utilizationPct], `trial ${trial} cap`);

      const specs: Record<string, { cycleSec: number; operators: number; label: string }[]> = {};
      for (const reg of p.takt.regimes) {
        specs[reg.id] = Array.from({ length: shiftsPerDayForRegime(reg) }, () => ({ cycleSec: y1.kpis.bottleneckSec, operators: nOps, label: 'base' }));
      }
      const mod = computeShiftModulatedCapacity(p.takt, specs, { meetsPct: p.methodology.capacityMeetsPct, nearPct: p.methodology.capacityNearPct });
      for (const r of mod) assertAllFinite([r.perDayNet, r.weeklyNet, r.utilizationPct], `trial ${trial} modCap`);

      const spag = computeSpaghetti(p, { route: 'astar', includeOffCycle: true }, a);
      assertAllFinite([spag.totalPerPiece, spag.walkSecPerPiece, spag.walkSecPerShift], `trial ${trial} spag`);

      autoBalanceSharedZones(p, { metric: 'lrt', includeOffCycle: true }, a);
      generateStaffingScenarios(p, 4, { metric: 'lrt', includeOffCycle: true }, a);
    }
  });

  it('Simulation 3: Adversarial / corrupted JSON repair & edge-case resilience', () => {
    const corrupted = {
      id: 'bad', name: 'Corrupted', schemaVersion: 99,
      operators: [{ id: 'o1', name: 'O1' }],
      stations: [{ id: 's1', name: 'S1', sharedOperatorIds: ['o1', 'ghost'] }],
      operations: [
        { id: 'a', name: 'A', scope: 'cyclic', category: 'VA', predecessorIds: ['b', 'a', 'ghost'], maskedByMachineOpId: 'a' },
        { id: 'b', name: 'B', scope: 'cyclic', category: 'VA', predecessorIds: ['a'] }, // circular!
      ],
      observations: [
        { id: 'ob1', videoId: 'v1', operationId: 'a', operatorId: 'o1', startSec: 50, endSec: 20, batchSize: -5, mudaTagIds: ['ghost'] },
        { id: 'ob2', videoId: 'v1', operationId: 'a', operatorId: 'o1', startSec: NaN, endSec: Infinity },
      ],
      takt: { taktSeconds: -10, oeePct: 999, shiftGrossMin: 0, plannedBreaksMin: 999, customerDemand: -1 },
      methodology: { referenceBasis: 'invalid', performanceRatingPct: 9999, pfdAllowancePct: -50, capacityMeetsPct: 200, capacityNearPct: 10, walkingSpeedMps: 0 },
    };
    const { project } = sanitizeProject(corrupted);
    expect(project).not.toBeNull();
    const p: Project = project!;
    expect(p.methodology!.performanceRatingPct).toBe(200);
    expect(p.methodology!.pfdAllowancePct).toBe(0);
    expect(p.methodology!.capacityNearPct).toBeGreaterThanOrEqual(p.methodology!.capacityMeetsPct);
    expect(p.methodology!.walkingSpeedMps).toBeGreaterThanOrEqual(0.3);
    expect(p.operations[0]!.maskedByMachineOpId).toBeUndefined();

    // Even with circular A<->B in corrupted JSON, computePert & standardGantt NEVER infinite-loop!
    const pert = computePert(p);
    expect(pert.hasCycle).toBe(true);
    const sw = standardGantt(p, 'operator');
    assertAllFinite([sw.maxSec, sw.totalWaitSec], 'corrupted gantt');
  });

  it('Simulation 4: High-scale performance benchmark (40 ops × 25 cycles = 1,000 observations < 500 ms)', () => {
    const p = emptyProject('Large Factory');
    for (let i = 0; i < 6; i++) p.operators.push({ id: `o${i}`, name: `Op ${i}`, code: `O${i}`, color: '#10b981', role: 'line' });
    for (let i = 0; i < 8; i++) p.stations.push({ id: `s${i}`, name: `St ${i}`, code: `S${i}`, color: '#0ea5e9', order: i });
    for (let i = 0; i < 40; i++) {
      p.operations.push({
        id: `op${i}`, sequenceOrder: i, name: `Operation ${i + 1}`, code: `E${i + 1}`,
        scope: 'cyclic', category: i % 5 === 0 ? 'NNVA' : 'VA',
        defaultStationId: `s${i % 8}`, defaultOperatorId: `o${i % 6}`,
        batchMode: 'one_piece', defaultBatchSize: 1, defaultMudaTagIds: [], kaizenNote: '',
        ...(i > 0 ? { predecessorIds: [`op${i - 1}`] } : {}),
      });
    }
    let t = 0;
    for (let c = 0; c < 25; c++) {
      for (let i = 0; i < 40; i++) {
        const d = 4 + (i % 7) + (c % 3) * 0.3;
        p.observations.push({
          id: `ob-${c}-${i}`, videoId: 'v1', operationId: `op${i}`, operatorId: `o${i % 6}`, stationId: `s${i % 8}`,
          startSec: t, endSec: t + d, batchMode: 'one_piece', batchSize: 1, mudaTagIds: [], kaizenNote: '', excluded: false, cycleIndex: c,
        });
        t += d;
      }
    }

    const t0 = performance.now();
    const a = analyze(p);
    computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true }, a);
    standardGantt(p, 'operator', a, { future: true });
    computePert(p, a, { future: true, respectBuffers: true });
    computeVsm(p, 'takt', a, { future: true });
    computeCapacity(p.takt, 25);
    computeSpaghetti(p, { route: 'astar', includeOffCycle: true }, a);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(500);
  });
});
