import { describe, it, expect } from 'vitest';
import { computeYamazumi, computeOpKaizen, resolveOpMasking, balanceSequence, generateStaffingScenarios, evaluateScenario, addWaterSpider, moveOperation, autoBalanceRpw, OFF_STATION, UNASSIGNED } from '../yamazumi';
import { checkPrecedenceViolations } from '../pert';
import { buildDemoProject } from '../../data/demoProject';
import { obs, op, proj } from './helpers';
import { observedGantt, standardGantt, packRows, mergedBusy } from '../gantt';
import { analyze, getDeclaredMudaPresets } from '../statistics';

const small = () => {
  const p = proj();
  p.takt.taktSeconds = 25;
  p.stations = [{ id: 's1', name: 'S1', code: '', color: '', order: 1 }, { id: 's2', name: 'S2', code: '', color: '', order: 2 }];
  p.operators = [{ id: 'o1', name: 'O1', code: '', color: '', role: 'line' }, { id: 'o2', name: 'O2', code: '', color: '', role: 'line' }];
  p.operations = [
    op('va', 1, { category: 'VA', defaultOperatorId: 'o1', defaultStationId: 's1' }), op('mud', 2, { category: 'MUDA', defaultOperatorId: 'o1', defaultStationId: 's1' }),
    op('mach', 3, { category: 'MACHINE', defaultOperatorId: 'o2', defaultStationId: 's2' }), op('nn', 4, { category: 'NNVA', defaultOperatorId: 'o2', defaultStationId: 's2' }),
    op('off', 5, { scope: 'off_cycle', category: 'NNVA', defaultOperatorId: 'o2', frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 10, timeIntervalSec: 1, manualDurationSec: 50 } }),
  ];
  const mk = (id: string, opId: string, who: string, st: string, d: number, k: number) => [obs(`${id}a`, opId, who, k * 100, k * 100 + d, { stationId: st }), obs(`${id}b`, opId, who, k * 100 + 50, k * 100 + 50 + d, { stationId: st })];
  p.observations = [...mk('va', 'va', 'o1', 's1', 10, 0), ...mk('mud', 'mud', 'o1', 's1', 3, 0), ...mk('mach', 'mach', 'o2', 's2', 12, 0), ...mk('nn', 'nn', 'o2', 's2', 5, 0)];
  return p;
};
const sum = (x: number[]) => x.reduce((s, v) => s + v, 0);

describe('Yamazumi', () => {
  it('stacks categories by operator; machine excluded by default; off-cycle toggle', () => {
    const p = small();
    const r = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true });
    const o1 = r.bars.find(b => b.key === 'o1')!, o2 = r.bars.find(b => b.key === 'o2')!;
    expect(o1.va).toBe(10); expect(o1.muda).toBe(3); expect(o1.total).toBe(13);
    expect(o2.machine).toBe(0); expect(o2.nnva).toBe(5); expect(o2.offCycle).toBeCloseTo(5, 9); expect(o2.total).toBeCloseTo(10, 9);
    const noOff = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: false });
    expect(noOff.bars.find(b => b.key === 'o2')!.total).toBe(5);
    const withMachine = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true, showMachine: true });
    expect(withMachine.bars.find(b => b.key === 'o2')!.machine).toBe(12);
  });
  it('station view includes machine by default and puts off-cycle in the support column', () => {
    const r = computeYamazumi(small(), { view: 'station', metric: 'lrt', includeOffCycle: true });
    expect(r.bars.find(b => b.key === 's2')!.machine).toBe(12);
    const off = r.bars.find(b => b.key === OFF_STATION)!; expect(off.kind).toBe('support'); expect(off.offCycle).toBeCloseTo(5, 9);
    expect(r.bars[r.bars.length - 1]!.key).toBe(OFF_STATION);
    expect(r.kpis.bottleneckKey).toBe('s2'); // support column never the bottleneck
  });
  it('metric modes: lrt_var adds hatched variation, mean/max use stats', () => {
    const p = small(); p.observations.push(obs('vax', 'va', 'o1', 900, 916, { stationId: 's1' }));
    const lrtVar = computeYamazumi(p, { view: 'operator', metric: 'lrt_var', includeOffCycle: false }).bars.find(b => b.key === 'o1')!;
    expect(lrtVar.variation).toBeGreaterThan(0); expect(lrtVar.va).toBe(10);
    expect(computeYamazumi(p, { view: 'operator', metric: 'max', includeOffCycle: false }).bars.find(b => b.key === 'o1')!.va).toBe(16);
    expect(computeYamazumi(p, { view: 'operator', metric: 'mean', includeOffCycle: false }).bars.find(b => b.key === 'o1')!.va).toBeCloseTo((10 + 10 + 16) / 3, 9);
  });
  it('KPIs: bottleneck, LBE bounds, headcount rounding, VA %', () => {
    const k = computeYamazumi(small(), { view: 'operator', metric: 'lrt', includeOffCycle: false }).kpis;
    expect(k.bottleneckSec).toBe(13); expect(k.lbePct).toBeCloseTo(((13 + 5) / (2 * 13)) * 100, 9);
    expect(k.headcountRaw).toBeCloseTo(18 / 25, 9); expect(k.headcount).toBe(1);
    expect(k.vaPct).toBeCloseTo((10 / (10 + 3 + 5)) * 100, 9);
    const exact = small(); exact.takt.taktSeconds = 18; // 18/18 = 1.0000 must not become 2
    expect(computeYamazumi(exact, { view: 'operator', metric: 'lrt', includeOffCycle: false }).kpis.headcount).toBe(1);
  });
  it('Kaizen future state: moves conserve total work; water spider offloads off-cycle', () => {
    const p = small();
    const cur = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true });
    p.kaizen = moveOperation(p.kaizen, 'mud', 'o2');
    const moved = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true });
    expect(sum(moved.bars.map(b => b.total))).toBeCloseTo(sum(cur.bars.map(b => b.total)), 9);
    expect(moved.bars.find(b => b.key === 'o1')!.muda).toBe(0);
    p.kaizen = addWaterSpider(p, 'operator');
    const ws = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true });
    const spider = ws.bars.find(b => b.kind === 'virtual')!; expect(spider.offCycle).toBeCloseTo(5, 9);
    expect(ws.bars.find(b => b.key === 'o2')!.offCycle).toBe(0);
    expect(computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true }).bars.find(b => b.kind === 'virtual')).toBeUndefined(); // current state untouched
  });
  it('Kaizen: eliminate Muda, target times and variation removal', () => {
    const p = small(); p.kaizen = { ...p.kaizen, active: true, eliminateMuda: true, targetTimes: { va: 8 } };
    const r = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: false, future: true }).bars.find(b => b.key === 'o1')!;
    expect(r.muda).toBe(0); expect(r.va).toBe(8);
  });
  it('unassigned operations are shown only when they carry load', () => {
    const p = small(); p.operations.push(op('orph', 9, { category: 'VA' }));
    p.observations.push(obs('or1', 'orph', '', 0, 5), obs('or2', 'orph', '', 10, 15));
    expect(computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: false }).bars.some(b => b.key === UNASSIGNED)).toBe(true);
    expect(computeYamazumi(small(), { view: 'operator', metric: 'lrt', includeOffCycle: false }).bars.some(b => b.key === UNASSIGNED)).toBe(false);
  });
  it('empty project and zero takt yield zeros', () => {
    const r = computeYamazumi(proj(), { view: 'operator', metric: 'lrt', includeOffCycle: true });
    expect(r.bars).toEqual([]); expect(r.kpis.lbePct).toBe(0); expect(r.kpis.headcount).toBe(0);
    const p = small(); p.takt.taktSeconds = 0;
    expect(computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true }).kpis.headcount).toBe(0);
  });
  it('demo project: Operator 2 is the bottleneck above takt', () => {
    const d = buildDemoProject();
    const r = computeYamazumi(d, { view: 'operator', metric: 'lrt', includeOffCycle: true });
    expect(r.kpis.bottleneckKey).toBe('op2'); expect(r.kpis.bottleneckSec).toBeGreaterThan(25);
  });
  it('kaizen simulation: % reduction, interactive PDCA (sec & %), and 2-operator split preserve totals and reduce bottleneck', () => {
    const p = small();
    // small(): o1 has va (10s) + mud (3s) = 13s; o2 has nn (6s) + off (5s) = 11s
    p.kaizen = {
      active: true, moves: {}, virtualBars: [], eliminateMuda: false, eliminateVariation: false, targetTimes: {},
      reductionPct: { nn: 50 }, // nn: 6s -> 3s
      pdca: [
        { id: 'p1', title: 'Shadow board', phase: 'P', owner: 'Alex', dueDate: '2026-12-20', operationIds: ['va'], reductionMode: 'sec', reductionValue: 2, enabled: true, note: '' },
        { id: 'p2', title: 'Disabled action', phase: 'D', owner: '', dueDate: '', operationIds: ['va'], reductionMode: 'pct', reductionValue: 50, enabled: false, note: '' },
      ],
      splits: { va: { targetBar: 'o2', secondPct: 25 } }, // va becomes 8s: 6s on o1 + 2s on o2
    };
    const a = analyze(p);
    const vaPrev = computeOpKaizen(p, p.operations.find(o => o.id === 'va')!, 'lrt', a, true);
    expect(vaPrev.beforeSec).toBeCloseTo(10, 6);
    expect(vaPrev.pdcaGainSec).toBeCloseTo(2, 6);
    expect(vaPrev.afterSec).toBeCloseTo(8, 6);
    const nnPrev = computeOpKaizen(p, p.operations.find(o => o.id === 'nn')!, 'lrt', a, true);
    expect(nnPrev.nvaSec).toBeCloseTo(5, 6);
    expect(nnPrev.afterSec).toBeCloseTo(2.5, 6);

    const fut = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true }, a);
    const o1 = fut.bars.find(b => b.key === 'o1')!;
    const o2 = fut.bars.find(b => b.key === 'o2')!;
    expect(o1.total).toBeCloseTo(6 + 3, 6); // 75% of 8s va + 3s mud = 9s
    expect(o2.total).toBeCloseTo(2.5 + 5 + 2, 6); // 2.5s nn + 5s off + 25% of 8s va = 9.5s
  });
  it('balanceSequence finds exact optimal contiguous partition (beats greedy) and generateStaffingScenarios scales 1..4 ops monotonically', () => {
    // Classic DP test: [10, 20, 30, 40] into 2 buckets -> optimal is [10,20,30]=60 & [40]=40 (max=60), NOT [10,20]=30 & [30,40]=70
    const b = balanceSequence([10, 20, 30, 40], 2);
    expect(b).toEqual([0, 0, 0, 1]);

    const d = buildDemoProject();
    const scs = generateStaffingScenarios(d, 4, { metric: 'lrt', includeOffCycle: true });
    expect(scs.map(s => s.operatorCount)).toEqual([1, 2, 3, 4]);
    const evals = scs.map(sc => evaluateScenario(d, sc, { metric: 'lrt', includeOffCycle: true }));
    // Bottleneck decreases monotonically and weekly net capacity increases monotonically as operators go 1 -> 4
    for (let i = 1; i < evals.length; i++) {
      expect(evals[i]!.yam.kpis.bottleneckSec).toBeLessThanOrEqual(evals[i - 1]!.yam.kpis.bottleneckSec + 1e-6);
      expect(evals[i]!.weeklyNet).toBeGreaterThanOrEqual(evals[i - 1]!.weeklyNet - 1e-6);
    }
    expect(evals[0]!.yam.bars.length).toBe(1);
    expect(evals[3]!.yam.bars.length).toBe(4);
  });
  it('Muda-only % reduction leaves pure VA untouched and only reduces variation/NVA; masked op & parallel station x2 propagate', () => {
    const p = small();
    // Add variation on VA op (10, 10, 14 => LRT=10, meanExcess=4/3)
    p.observations.push(obs('v3', 'va', 'o1', 40, 54, { stationId: 's1', mudaTagIds: ['muda-motion'] }));
    // Mark 'nn' (5s on s2) as masked during 'mach' (12s on s2)
    p.operations.find(o => o.id === 'nn')!.maskedByMachineOpId = 'mach';
    p.kaizen = {
      active: true, moves: {}, virtualBars: [], eliminateMuda: false, eliminateVariation: false, targetTimes: {},
      reductionPct: { va: 50, nn: 50 },
      stationParallel: { s1: 2 },
    };
    const a = analyze(p);
    // For VA with metric 'lrt_var': base VA (10s) stays 10s, variation (4/3) halved to 2/3
    const vaPrev = computeOpKaizen(p, p.operations.find(o => o.id === 'va')!, 'lrt_var', a, true);
    expect(vaPrev.afterBase).toBeCloseTo(10, 6);
    expect(vaPrev.afterVariation).toBeCloseTo((4 / 3) * 0.5, 6);

    // Station view: s1 is x2 parallel => (10 + 3) / 2 = 6.5s; s2 has mach=12s and masked nn=2.5s => total s2 stays 12s!
    const stYam = computeYamazumi(p, { view: 'station', metric: 'lrt', includeOffCycle: false, showMachine: true, future: true }, a);
    const s1 = stYam.bars.find(b => b.key === 's1')!;
    const s2 = stYam.bars.find(b => b.key === 's2')!;
    expect(s1.label).toContain('×2');
    expect(s1.total).toBeCloseTo(6.5, 6);
    expect(s2.total).toBeCloseTo(12, 6);
  });

  it('resolveOpMasking supports periodic 1/K masking and simulation-only maskedOverrides without mutating baseline', () => {
    const p = small();
    const nn = p.operations.find(o => o.id === 'nn')!;
    // Simulation override: nn masked 1/2 behind mach without editing baseline operation
    p.kaizen.active = true;
    p.kaizen.maskedOverrides = { nn: { machineOpId: 'mach', everyK: 2, ratio: 0.5 } };
    expect(resolveOpMasking(p, nn, false)).toBeUndefined();
    expect(resolveOpMasking(p, nn, true)).toMatchObject({ machineOpId: 'mach', ratio: 0.5, everyK: 2 });

    const stCur = computeYamazumi(p, { view: 'station', metric: 'lrt', includeOffCycle: false, showMachine: true, future: false });
    const stFut = computeYamazumi(p, { view: 'station', metric: 'lrt', includeOffCycle: false, showMachine: true, future: true });
    expect(stCur.bars.find(b => b.key === 's2')!.total).toBeCloseTo(17, 6); // 12 + 5
    expect(stFut.bars.find(b => b.key === 's2')!.total).toBeCloseTo(14.5, 6); // 12 + 2.5 seq (2.5 masked)
  });

  it('computes Mixed-Model Yamazumi (weighted, peak, min-max bounds, single variant)', () => {
    const p = small();
    p.variants = [
      { id: 'v1', name: 'Standard', code: 'STD', mixPct: 60, opMultipliers: { va: 1 } },
      { id: 'v2', name: 'Heavy', code: 'HVY', mixPct: 40, opMultipliers: { va: 2, mud: 0 } },
    ];
    // Weighted: va = 10*(0.6*1 + 0.4*2) = 14s, mud = 3*(0.6*1 + 0.4*0) = 1.8s -> o1 = 15.8s
    const w = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: false, variantMode: 'weighted' });
    const o1w = w.bars.find(b => b.key === 'o1')!;
    expect(o1w.total).toBeCloseTo(15.8, 6);
    expect(o1w.variantMinTotal).toBeCloseTo(13, 6);
    expect(o1w.variantMaxTotal).toBeCloseTo(20, 6);
    expect(o1w.peakVariantCode).toBe('HVY');

    // Peak: max across variants for each op -> va=20s, mud=3s -> o1 = 23s
    const pk = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: false, variantMode: 'peak' });
    expect(pk.bars.find(b => b.key === 'o1')!.total).toBeCloseTo(23, 6);

    // Individual variant v2: va=20s, mud=0s -> o1 = 20s
    const v2 = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: false, variantMode: 'v2' });
    expect(v2.bars.find(b => b.key === 'o1')!.total).toBeCloseTo(20, 6);
  });

  it('autoBalanceRpw respects PERT precedence order and fixedStation monuments', () => {
    const p = proj();
    p.takt.taktSeconds = 20;
    p.operators = [
      { id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' },
      { id: 'o2', name: 'O2', code: 'O2', color: '', role: 'line' },
    ];
    p.stations = [
      { id: 's1', name: 'S1', code: 'S1', color: '', order: 1 },
      { id: 's2', name: 'S2', code: 'S2', color: '', order: 2 },
    ];
    p.operations = [
      op('a', 1, { category: 'VA', defaultOperatorId: 'o1', defaultStationId: 's1' }),
      op('b', 2, { category: 'VA', defaultOperatorId: 'o1', defaultStationId: 's1', predecessorIds: ['a'] }),
      op('mon', 3, { category: 'MACHINE', defaultOperatorId: 'o2', defaultStationId: 's2', fixedStation: true, predecessorIds: ['b'] }),
      op('c', 4, { category: 'VA', defaultOperatorId: 'o1', defaultStationId: 's1', predecessorIds: ['mon'] }),
    ];
    const mk = (id: string, who: string, st: string, d: number) => [obs(`${id}1`, id, who, 0, d, { stationId: st }), obs(`${id}2`, id, who, 50, 50 + d, { stationId: st })];
    p.observations = [
      ...mk('a', 'o1', 's1', 8),
      ...mk('b', 'o1', 's1', 8),
      ...mk('mon', 'o2', 's2', 6),
      ...mk('c', 'o1', 's1', 7),
    ];

    const moves = autoBalanceRpw(p, { view: 'operator', metric: 'lrt', targetTaktSec: 20, includeOffCycle: false, showMachine: true });
    // Fixed monument MUST remain anchored on o2
    expect(moves['mon']).toBe('o2');
    // Predecessors may be on o1 or o2, successor 'c' after 'mon' on o2 MUST NOT move backward before o2
    expect(moves['c']).toBe('o2');
    const violations = checkPrecedenceViolations(p, moves, { o1: 0, o2: 1 }, k => k);
    expect(violations).toEqual([]);
  });

  it('autoBalanceRpw preserves Water Spider (ws-*) and virtual bar off-cycle delegations', () => {
    const p = small();
    p.operations.push(
      op('off2', 6, { scope: 'off_cycle', category: 'NNVA', defaultOperatorId: 'o1', frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 10, timeIntervalSec: 1, manualDurationSec: 30 } }),
    );
    p.kaizen.virtualBars = [{ id: 'ws-1', name: 'Water Spider 1' }];
    p.kaizen.moves = { off: 'ws-1' };

    const moves = autoBalanceRpw(p, { view: 'operator', metric: 'lrt', targetTaktSec: 25, includeOffCycle: true, showMachine: true });
    expect(moves['off']).toBe('ws-1');
    expect(['o1', 'o2']).toContain(moves['off2']);
  });
});

describe('Gantt', () => {
  it('packRows places overlapping items on separate rows and reuses freed rows', () => {
    const items = [{ start: 0, end: 10, row: 0 }, { start: 5, end: 12, row: 0 }, { start: 10, end: 14, row: 0 }, { start: 12, end: 20, row: 0 }];
    expect(packRows(items)).toBe(2);
    expect(items[0]!.row).toBe(0); expect(items[1]!.row).toBe(1); expect(items[2]!.row).toBe(0); expect(items[3]!.row).toBe(1);
    expect(packRows([])).toBe(0);
  });
  it('mergedBusy merges overlaps', () => { expect(mergedBusy([[0, 5], [3, 8], [10, 12]])).toBe(10); expect(mergedBusy([])).toBe(0); });
  it('observed gantt: lanes by operator / station / combined, idle gaps, off-station lane', () => {
    const p = small(); p.observations.push(obs('ns', 'off', 'o2', 300, 310));
    const byOp = observedGantt(p, { group: 'operator' });
    expect(byOp.map(l => l.key).sort()).toEqual(['o1', 'o2']);
    const o1 = byOp.find(l => l.key === 'o1')!; expect(o1.busySec + o1.idleSec).toBeCloseTo(o1.spanEnd - o1.spanStart, 9);
    const bySt = observedGantt(p, { group: 'station' }); expect(bySt.some(l => l.key === OFF_STATION)).toBe(true);
    expect(observedGantt(p, { group: 'combined' }).length).toBeGreaterThanOrEqual(3);
  });
  it('observed gantt supports __all multi-video stitching, operation grouping with untimed lanes, and maskedOnce busy exclusion', () => {
    const p = small();
    p.videos = [
      { id: 'v1', name: 'Vid 1', durationSec: 20, fileName: 'v1.mp4', isSyntheticDemo: true },
      { id: 'v2', name: 'Vid 2', durationSec: 15, fileName: 'v2.mp4', isSyntheticDemo: true },
    ];
    p.observations = [
      obs('m1', 'va', 'o1', 0, 10, { videoId: 'v1', maskedOnce: true, kaizenNote: 'Waiting bolt', mudaTagIds: ['muda-motion'], mudaDurations: { 'muda-motion': 2 } }),
      obs('m2', 'mud', 'o1', 2, 6, { videoId: 'v2', kaizenNote: 'Waiting bolt', mudaTagIds: ['muda-motion'], mudaDurations: { 'muda-motion': 2 } }),
    ];
    const stitched = observedGantt(p, { videoId: '__all', group: 'operation', includeEmpty: true });
    expect(stitched.find(l => l.key === 'nn')?.untimed).toBe(true);
    expect(stitched.find(l => l.key === 'mud')!.items[0]!.start).toBeCloseTo(27, 6); // 20 + 5 gap + 2
    const opLanes = observedGantt(p, { videoId: 'v1', group: 'operator' });
    expect(opLanes.find(l => l.key === 'o1')!.busySec).toBe(0); // maskedOnce excluded from operator busy total

    const presets = getDeclaredMudaPresets(p);
    expect(presets).toHaveLength(1);
    expect(presets[0]!.count).toBe(2);
    expect(presets[0]!.note).toBe('Waiting bolt');
  });
  it('simultaneous operations of one operator are stacked in sub-rows', () => {
    const p = small(); p.observations = [obs('a', 'va', 'o1', 0, 10), obs('b', 'mud', 'o1', 5, 12), obs('c', 'nn', 'o1', 6, 9)];
    const lane = observedGantt(p, { group: 'operator' })[0]!; expect(lane.rows).toBe(3);
  });
  it('filters by video and time window; ignores excluded/invalid', () => {
    const p = small(); p.observations = [obs('a', 'va', 'o1', 0, 10), obs('b', 'va', 'o1', 50, 60, { videoId: 'v2' }), obs('c', 'va', 'o1', 70, 80, { excluded: true }), obs('d', 'va', 'o1', 90, 80)];
    expect(observedGantt(p, { group: 'operator', videoId: 'v1' })[0]!.items.length).toBe(1);
    expect(observedGantt(p, { group: 'operator', from: 40 })[0]!.items.map(i => i.id)).toEqual(['b']);
  });
  it('standard cycle: sequential manual work, machine masked in parallel, off-cycle reported separately', () => {
    const s = standardGantt(small(), 'operator');
    const o2 = s.lanes.find(l => l.key === 'o2')!;
    const mach = o2.items.find(i => i.machine)!; const nn = o2.items.find(i => !i.machine)!;
    expect(mach.start).toBe(0); expect(mach.end).toBe(12); expect(nn.start).toBe(0);
    expect(o2.offCycleSec).toBeCloseTo(5, 9);
    const o1 = s.lanes.find(l => l.key === 'o1')!; expect(o1.totalSec).toBe(13);
    expect(s.taktSec).toBe(25); expect(s.maxSec).toBe(13);
    const st = standardGantt(small(), 'station'); expect(st.lanes.length).toBe(3); expect(st.lanes.find(l => l.key === OFF_STATION)!.offCycleSec).toBeCloseTo(5, 9);
  });
  it('standard gantt on empty project', () => { expect(standardGantt(proj(), 'operator')).toMatchObject({ lanes: [], maxSec: 0 }); });
  it('analysis passthrough: demo has 2 unexplained spikes', () => { expect(analyze(buildDemoProject()).unexplainedCount).toBe(2); });
});
