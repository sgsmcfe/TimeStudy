import { describe, it, expect } from 'vitest';
import { computeOpKaizen } from '../yamazumi';
import { computeSmed } from '../smed';
import { computeVsm } from '../vsm';
import { evaluatePdcaAction, evaluatePdcaPortfolio } from '../pdca';
import { compareStudies } from '../studyDiff';
import { analyze } from '../statistics';
import { obs, op, proj } from './helpers';

describe('Master PDCA Engine, Off-Cycle Sec Fix & Cross-Module Attribution', () => {
  it('B4 fix: applies raw second PDCA reductions proportionally on off_cycle / SMED operations', () => {
    const p = proj();
    p.operations = [
      op('sm1', 1, {
        scope: 'off_cycle',
        category: 'NNVA',
        smedType: 'internal',
        smedCrewIndex: 1,
        frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: 210 },
      }),
    ];
    p.kaizen = {
      ...p.kaizen,
      active: true,
      pdca: [
        {
          id: 'p1', title: 'Quick-clamp bolts (-30s)', phase: 'D', source: 'smed',
          owner: 'Lean', dueDate: '2026-12-31', operationIds: ['sm1'],
          reductionMode: 'sec', reductionValue: 30, enabled: true, note: '',
        },
      ],
    };
    const a = analyze(p);
    // 210s raw / 200 pcs = 1.05 s/pc; reducing raw occurrence by 30s -> 180s / 200 = 0.90 s/pc (NOT 0!)
    const prev = computeOpKaizen(p, p.operations[0]!, 'lrt', a, true);
    expect(prev.beforeBase).toBeCloseTo(1.05, 6);
    expect(prev.afterBase).toBeCloseTo(0.9, 6);

    const smed = computeSmed(p, a, { future: true });
    expect(smed.tasks[0]!.afterSec).toBeCloseTo(180, 6);
    expect(smed.downtimeSavedSec).toBeCloseTo(30, 6);
  });

  it('drives SMED externalize, parallelize, and streamline transformations purely via PDCA actions and reverts cleanly when toggled off', () => {
    const p = proj();
    p.takt = { ...p.takt, mode: 'direct', taktSeconds: 20, demandPeriod: 'week', customerDemand: 1000, workingWeeksPerYear: 50 };
    p.costing = { currency: 'EUR', laborRatePerHour: 40, machineDowntimeRatePerHour: 180, changeoversPerWeek: 10 };
    p.operators = [{ id: 'o1', name: 'Op1', code: 'O1', color: '#000', role: 'line' }];
    p.stations = [{ id: 'st1', name: 'Press', code: 'P1', color: '#000', order: 1 }];
    p.operations = [
      op('c1', 1, { scope: 'cyclic', category: 'VA', defaultOperatorId: 'o1', defaultStationId: 'st1' }),
      op('s1', 2, { scope: 'off_cycle', category: 'NNVA', smedType: 'internal', smedCrewIndex: 1, frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800 } }),
      op('s2', 3, { scope: 'off_cycle', category: 'NNVA', smedType: 'internal', smedCrewIndex: 1, frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800 } }),
    ];
    // Measure all three directly via observations (no manualDurationSec override!)
    p.observations = [
      obs('oc1', 'c1', 'o1', 0, 20, { stationId: 'st1' }),
      obs('oc2', 'c1', 'o1', 20, 40, { stationId: 'st1' }),
      obs('os1', 's1', 'o1', 40, 240, { stationId: 'st1' }), // 200s measured
      obs('os2', 's2', 'o1', 240, 360, { stationId: 'st1' }), // 120s measured
    ];

    // Measured state: zero gains, internal = 320s
    const smedMeasured = computeSmed(p, analyze(p), { future: false });
    expect(smedMeasured.sequentialTotalSec).toBeCloseTo(320, 6);
    expect(smedMeasured.internalDowntimeAfterSec).toBeCloseTo(320, 6);
    expect(smedMeasured.downtimeSavedSec).toBeCloseTo(0, 6);
    expect(smedMeasured.tasks.every(t => t.isMeasured)).toBe(true);

    // Enable PDCA actions: Externalize s2 (-120s IED), Parallelize/Streamline s1 (-25% -> 150s)
    p.kaizen = {
      ...p.kaizen,
      active: true,
      pdca: [
        {
          id: 'pd-ext', title: 'Externalize prep (s2)', phase: 'D', source: 'smed',
          owner: '', dueDate: '', operationIds: ['s2'], reductionMode: 'sec', reductionValue: 0,
          enabled: true, note: '', smedEffect: { kind: 'externalize' }, capexCost: 500,
        },
        {
          id: 'pd-str', title: 'Quick-locks (s1 -25%)', phase: 'P', source: 'smed',
          owner: '', dueDate: '', operationIds: ['s1'], reductionMode: 'pct', reductionValue: 25,
          enabled: true, note: '', smedEffect: { kind: 'streamline' }, capexCost: 1500,
        },
      ],
    };

    const smedFut = computeSmed(p, analyze(p), { future: true });
    expect(smedFut.externalRunSec).toBeCloseTo(120, 6);
    expect(smedFut.internalDowntimeAfterSec).toBeCloseTo(150, 6);
    expect(smedFut.downtimeSavedSec).toBeCloseTo(170, 6);

    const portfolio = evaluatePdcaPortfolio(p);
    // SMED hours/yr = (170 * 10 * 50) / 3600 = 23.611h -> * 180 EUR/h = 4250 EUR/yr
    expect(portfolio.smedSavedSecPerChangeover).toBeCloseTo(170, 4);
    expect(portfolio.smedSavingsPerYear).toBeCloseTo(4250, 1);
    expect(portfolio.byAction['pd-ext']!.smedDeltaSecPerChangeover).toBeCloseTo(120, 4);
    expect(portfolio.byAction['pd-str']!.smedDeltaSecPerChangeover).toBeCloseTo(50, 4);
    expect(portfolio.totalCapex).toBe(2000);
    expect(portfolio.bySource[0]!.source).toBe('smed');

    // Toggle pd-ext OFF -> downtime immediately climbs back by +120s
    p.kaizen.pdca![0]!.enabled = false;
    const smedReverted = computeSmed(p, analyze(p), { future: true });
    expect(smedReverted.externalRunSec).toBeCloseTo(0, 6);
    expect(smedReverted.internalDowntimeAfterSec).toBeCloseTo(270, 6);
    expect(smedReverted.downtimeSavedSec).toBeCloseTo(50, 6);

    // Study Diff includes SMED downtime delta
    const pBase = { ...p, kaizen: { ...p.kaizen, active: false } };
    const pSim = { ...p, kaizen: { ...p.kaizen, active: true } };
    const diff = compareStudies(pBase, pSim);
    const smedKpi = diff.kpis.find(k => k.label.includes('SMED'))!;
    expect(smedKpi.baseVal).toBeCloseTo(320, 4);
    expect(smedKpi.targetVal).toBeCloseTo(270, 4);
    expect(smedKpi.improved).toBe(true);
  });

  it('reduces Mini-VSM WIP and Lead Time via PdcaAction.vsmEffect and computes marginal impact', () => {
    const p = proj();
    p.takt = { ...p.takt, mode: 'direct', taktSeconds: 30 };
    p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '#000', role: 'line' }];
    p.stations = [
      { id: 'st1', name: 'S1', code: 'S1', color: '#000', order: 1 },
      { id: 'st2', name: 'S2', code: 'S2', color: '#000', order: 2 },
    ];
    p.operations = [
      op('op1', 1, { scope: 'cyclic', category: 'VA', defaultOperatorId: 'o1', defaultStationId: 'st1' }),
      op('op2', 2, { scope: 'cyclic', category: 'VA', defaultOperatorId: 'o1', defaultStationId: 'st2' }),
    ];
    p.observations = [
      obs('ob1', 'op1', 'o1', 0, 10, { stationId: 'st1' }),
      obs('ob2', 'op2', 'o1', 10, 20, { stationId: 'st2' }),
    ];
    p.buffers = [
      { id: 'b1', name: 'WIP Queue', afterOperationId: 'op1', wipMin: 4, wipAvg: 18, wipMax: 24, maxCapacity: 10, transferBatchSize: 1, note: '' },
    ];
    const vBefore = computeVsm(p, 'takt', analyze(p), { future: false });
    expect(vBefore.buffers[0]!.overflow).toBe(true);
    expect(vBefore.waitSec).toBeCloseTo(18 * 30, 6);

    const pdVsm = {
      id: 'pv1', title: 'Kanban Cap WIP 18 -> 6', phase: 'D' as const, source: 'vsm' as const,
      owner: '', dueDate: '', operationIds: [], reductionMode: 'sec' as const, reductionValue: 0,
      enabled: true, note: '', vsmEffect: { bufferId: 'b1', targetWipAvg: 6 },
    };
    p.kaizen = { ...p.kaizen, active: true, pdca: [pdVsm] };

    const vAfter = computeVsm(p, 'takt', analyze(p), { future: true });
    expect(vAfter.buffers[0]!.wip).toBe(6);
    expect(vAfter.buffers[0]!.overflow).toBe(false);
    expect(vAfter.leadSec).toBeCloseTo(20 + 6 * 30, 6);

    const imp = evaluatePdcaAction(p, pdVsm);
    expect(imp.vsmWipDeltaPcs).toBeCloseTo(12, 6);
    expect(imp.vsmLeadDeltaSec).toBeCloseTo(12 * 30, 6);
  });
});
