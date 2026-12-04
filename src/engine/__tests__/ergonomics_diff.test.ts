import { describe, it, expect } from 'vitest';
import { computeReba, computeRula, computeYamazumiErgo, defaultErgoAssessment } from '../ergonomics';
import { compareStudies } from '../studyDiff';
import { computeYamazumi } from '../yamazumi';
import { obs, op, proj } from './helpers';

describe('Ergonomics REBA / RULA & Yamazumi exposure', () => {
  it('scores neutral postures low and strained postures high with REBA/RULA', () => {
    const neutral = defaultErgoAssessment();
    const rebaLow = computeReba(neutral);
    const rulaLow = computeRula(neutral);
    expect(rebaLow.assessed).toBe(true);
    expect(rebaLow.finalScore).toBe(1);
    expect(rebaLow.level).toBe('negligible');
    expect(rulaLow.finalScore).toBeLessThanOrEqual(2);

    const highRisk = {
      neck: 3, trunk: 5, legs: 3, force: 2,
      upperArm: 5, lowerArm: 2, wrist: 3, coupling: 2, activity: 1,
    };
    const rebaHigh = computeReba(highRisk);
    const rulaHigh = computeRula(highRisk);
    expect(rebaHigh.finalScore).toBeGreaterThanOrEqual(8);
    expect(['high', 'very_high']).toContain(rebaHigh.level);
    expect(rulaHigh.finalScore).toBeGreaterThanOrEqual(6);
  });

  it('computes time-weighted REBA exposure per Yamazumi bar and flags REBA >= 8', () => {
    const p = proj();
    p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [
      op('ok', 1, { category: 'VA', defaultOperatorId: 'o1', ergo: defaultErgoAssessment() }),
      op('bad', 2, { category: 'NNVA', defaultOperatorId: 'o1', ergo: { neck: 3, trunk: 5, legs: 3, force: 2, upperArm: 5, lowerArm: 2, wrist: 3, coupling: 2, activity: 1 } }),
    ];
    p.observations = [
      obs('1', 'ok', 'o1', 0, 10), obs('2', 'ok', 'o1', 10, 20),
      obs('3', 'bad', 'o1', 20, 30), obs('4', 'bad', 'o1', 30, 40),
    ];
    const yam = computeYamazumi(p, { view: 'operator', metric: 'lrt', includeOffCycle: false });
    const exp = computeYamazumiErgo(p, yam);
    expect(exp.length).toBe(1);
    const b = exp[0]!;
    expect(b.assessedCount).toBe(2);
    expect(b.peakReba).toBeGreaterThanOrEqual(8);
    expect(b.highRiskSec).toBeCloseTo(10, 6);
    expect(b.warning).toBe(true);
    expect(b.timeWeightedReba).toBeGreaterThan(4);
  });
});

describe('Study Diff (T0 vs T1 & Kaizen Realization)', () => {
  it('computes KPI deltas and per-operation realization percentage between baseline and improved studies', () => {
    const base = proj({ name: 'Baseline T0' });
    base.takt.taktSeconds = 30;
    base.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    base.operations = [
      op('a', 1, { name: 'Pick part', category: 'VA', defaultOperatorId: 'o1' }),
      op('b', 2, { name: 'Search tool', category: 'MUDA', defaultOperatorId: 'o1' }),
    ];
    base.observations = [
      obs('1', 'a', 'o1', 0, 10), obs('2', 'a', 'o1', 10, 20),
      obs('3', 'b', 'o1', 20, 30), obs('4', 'b', 'o1', 30, 40),
    ];
    base.kaizen = { ...base.kaizen, active: true, eliminateMuda: true }; // planned savings = 10s (op b)

    const followup = JSON.parse(JSON.stringify(base)) as typeof base;
    followup.name = 'Follow-up T1';
    followup.kaizen.active = false;
    followup.kaizen.eliminateMuda = false;
    // Actual improvement measured: op 'b' dropped from 10s to 2s (8s achieved out of 10s planned -> 80% realization)
    followup.observations = [
      obs('1', 'a', 'o1', 0, 10), obs('2', 'a', 'o1', 10, 20),
      obs('3', 'b', 'o1', 20, 22), obs('4', 'b', 'o1', 30, 32),
    ];

    const diff = compareStudies(base, followup);
    expect(diff.totalBaseSec).toBeCloseTo(20, 6);
    expect(diff.totalTargetSec).toBeCloseTo(12, 6);
    expect(diff.totalDeltaSec).toBeCloseTo(-8, 6);
    const opB = diff.ops.find(x => x.operationId === 'b')!;
    expect(opB.baseSec).toBeCloseTo(10, 6);
    expect(opB.simulatedSec).toBeCloseTo(0, 6);
    expect(opB.actualSec).toBeCloseTo(2, 6);
    expect(opB.realizationPct).toBeCloseTo(80, 6);
    const bnKpi = diff.kpis.find(k => k.label.includes('Bottleneck'))!;
    expect(bnKpi.improved).toBe(true);
    expect(bnKpi.delta).toBeCloseTo(-8, 6);
  });
});
