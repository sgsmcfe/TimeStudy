import { describe, it, expect } from 'vitest';
import { computeSmed, computeKaizenRoi } from '../smed';
import { obs, op, proj } from './helpers';

describe('SMED 4-stage engine & Pit-Crew scheduling', () => {
  it('separates IED vs OED, parallelizes internal tasks across crews, and reduces EPEI lot size', () => {
    const p = proj();
    p.takt.taktSeconds = 20;
    p.operations = [
      op('s1', 1, { scope: 'off_cycle', smedType: 'internal', smedCrewIndex: 1, frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: 120 } }),
      op('s2', 2, { scope: 'off_cycle', smedType: 'internal', smedCrewIndex: 2, frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: 100 } }),
      op('s3', 3, { scope: 'off_cycle', smedType: 'external', smedCrewIndex: 1, frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: 80 } }),
    ];

    const res = computeSmed(p);
    // Sequential = 120 + 100 + 80 = 300s; Pre-Kaizen Pit-Crew IED = max(120, 100) = 120s
    expect(res.sequentialTotalSec).toBeCloseTo(300, 6);
    expect(res.internalDowntimeBeforeSec).toBeCloseTo(120, 6);
    // External (80s) moves out; Crew 1 = 120s & Crew 2 = 100s in parallel => max = 120s
    expect(res.externalRunSec).toBeCloseTo(80, 6);
    expect(res.internalDowntimeAfterSec).toBeCloseTo(120, 6);
    expect(res.downtimeSavedSec).toBeCloseTo(180, 6);
    expect(res.downtimeSavedPct).toBeCloseTo(60, 6);
    expect(res.crewCount).toBe(2);
    expect(res.lotSizeBefore).toBe(200);
    // Proportional EPEI lot: ceil(200 * (120 / 300)) = 80
    expect(res.recommendedLotSizeAfter).toBe(80);
  });

  it('applies Kaizen reduction % when future mode is enabled', () => {
    const p = proj();
    p.operations = [
      op('s1', 1, { scope: 'off_cycle', smedType: 'internal', smedCrewIndex: 1, frequencyConfig: { mode: 'per_changeover', piecesInterval: 100, timeIntervalSec: 1800, manualDurationSec: 200 } }),
    ];
    p.kaizen = { ...p.kaizen, active: true, reductionPct: { s1: 50 } };
    const res = computeSmed(p, undefined, { future: true });
    expect(res.internalDowntimeAfterSec).toBeCloseTo(100, 6);
    expect(res.recommendedLotSizeAfter).toBe(50);
  });
});

describe('Kaizen Financial ROI & Payback', () => {
  it('combines annual labor savings and SMED downtime savings with CapEx payback', () => {
    const p = proj();
    p.takt = {
      ...p.takt,
      mode: 'direct',
      taktSeconds: 20,
      demandPeriod: 'week',
      customerDemand: 1000,
      workingWeeksPerYear: 50, // 50,000 pcs/yr
    };
    p.costing = {
      currency: 'EUR',
      laborRatePerHour: 36,
      machineDowntimeRatePerHour: 120,
      changeoversPerWeek: 10,
    };
    p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [
      op('m1', 1, { category: 'MUDA', defaultOperatorId: 'o1' }),
      op('s1', 2, { scope: 'off_cycle', smedType: 'external', frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: 180 } }),
    ];
    p.observations = [obs('ob1', 'm1', 'o1', 0, 10), obs('ob2', 'm1', 'o1', 10, 20)];
    p.kaizen = {
      ...p.kaizen,
      active: true,
      eliminateMuda: true, // saves 10s/pc -> 10 * 50,000 / 3600 * 36 = 5,000 EUR/yr
      pdca: [
        { id: 'a1', title: 'Fixture', phase: 'D', owner: '', dueDate: '', operationIds: ['s1'], reductionMode: 'sec', reductionValue: 0, enabled: true, note: '', capexCost: 2000 },
        { id: 'a2', title: 'Disabled capex', phase: 'P', owner: '', dueDate: '', operationIds: [], reductionMode: 'sec', reductionValue: 0, enabled: false, note: '', capexCost: 9999 },
      ],
    };

    const roi = computeKaizenRoi(p);
    expect(roi.annualDemandPcs).toBeCloseTo(50000, 6);
    expect(roi.laborSavingsPerYear).toBeCloseTo(5000, 4);
    // SMED: 180s saved * 10/wk * 50wks / 3600 * 120 = 25h * 120 = 3,000 EUR/yr
    expect(roi.smedSavingsPerYear).toBeCloseTo(3000, 4);
    expect(roi.totalAnnualSavings).toBeCloseTo(8000, 4);
    expect(roi.totalCapex).toBe(2000);
    expect(roi.netFirstYearBenefit).toBeCloseTo(6000, 4);
    expect(roi.paybackMonths).toBeCloseTo((2000 / 8000) * 12, 4);
  });
});
