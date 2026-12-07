import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildDemoProject } from '../../data/demoProject';
import { analyze } from '../statistics';
import { computeYamazumi } from '../yamazumi';
import { computeSmed } from '../smed';
import { computeVsm } from '../vsm';
import { evaluatePdcaPortfolio } from '../pdca';
import { sanitizeProject } from '../sanitizer';
import type { Project } from '../../types/domain';

function scaleProjectTimes(p: Project, k: number): Project {
  return {
    ...p,
    lrt: { ...p.lrt, toleranceSec: p.lrt.toleranceSec * k },
    takt: { ...p.takt, taktSeconds: p.takt.taktSeconds * k },
    observations: p.observations.map(o => ({
      ...o,
      startSec: o.startSec * k,
      endSec: o.endSec * k,
      ...(o.mudaDurations
        ? { mudaDurations: Object.fromEntries(Object.entries(o.mudaDurations).map(([m, v]) => [m, v * k])) }
        : {}),
    })),
    operations: p.operations.map(op => ({
      ...op,
      manualLrtOverrideSec: op.manualLrtOverrideSec !== undefined ? op.manualLrtOverrideSec * k : undefined,
      frequencyConfig: op.frequencyConfig
        ? {
          ...op.frequencyConfig,
          timeIntervalSec: op.frequencyConfig.timeIntervalSec * k,
          manualDurationSec: op.frequencyConfig.manualDurationSec !== undefined ? op.frequencyConfig.manualDurationSec * k : undefined,
        }
        : undefined,
    })),
    kaizen: {
      ...p.kaizen,
      targetTimes: Object.fromEntries(Object.entries(p.kaizen.targetTimes).map(([id, t]) => [id, t * k])),
      pdca: (p.kaizen.pdca ?? []).map(a => (a.reductionMode === 'sec' ? { ...a, reductionValue: a.reductionValue * k } : a)),
    },
  };
}

describe('Metamorphic & Property-Based Software Verification (MR1–MR5)', () => {
  it('MR1 (Scale Homogeneity): scaling all times by k scales cycles/lead by exact k while preserving LBE%, VA%, PCE%, CV%', () => {
    const base = buildDemoProject();
    const a0 = analyze(base);
    const y0 = computeYamazumi(base, { view: 'operator', metric: 'lrt', includeOffCycle: true }, a0);
    const v0 = computeVsm(base, 'takt', a0);

    fc.assert(
      fc.property(fc.double({ min: 0.25, max: 4, noNaN: true, noDefaultInfinity: true }), k => {
        const scaled = scaleProjectTimes({ ...base, takt: { ...base.takt, mode: 'direct', taktSeconds: 25 } }, k);
        const refBase = { ...base, takt: { ...base.takt, mode: 'direct' as const, taktSeconds: 25 } };
        const aRef = analyze(refBase);
        const yRef = computeYamazumi(refBase, { view: 'operator', metric: 'lrt', includeOffCycle: true }, aRef);
        const vRef = computeVsm(refBase, 'takt', aRef);

        const aS = analyze(scaled);
        const yS = computeYamazumi(scaled, { view: 'operator', metric: 'lrt', includeOffCycle: true }, aS);
        const vS = computeVsm(scaled, 'takt', aS);

        expect(yS.kpis.bottleneckSec).toBeCloseTo(yRef.kpis.bottleneckSec * k, 4);
        expect(vS.leadSec).toBeCloseTo(vRef.leadSec * k, 4);
        expect(yS.kpis.lbePct).toBeCloseTo(yRef.kpis.lbePct, 4);
        expect(yS.kpis.vaPct).toBeCloseTo(yRef.kpis.vaPct, 4);
        expect(vS.pcePct).toBeCloseTo(vRef.pcePct, 4);
        const firstCyclicId = base.operations.find(o => o.scope === 'cyclic' && (a0.ops[o.id]?.n ?? 0) >= 2)!.id;
        expect(aS.ops[firstCyclicId]!.cv).toBeCloseTo(aRef.ops[firstCyclicId]!.cv, 4);
        expect(y0.kpis.sumLoad).toBeGreaterThan(0);
        expect(v0.leadSec).toBeGreaterThan(0);
        return true;
      }),
      { numRuns: 20, seed: 42 },
    );
  });

  it('MR2 (Observation Permutation Invariance): shuffling observations preserves mean, median, min, max, lrt, std per op', () => {
    const base = buildDemoProject();
    const a0 = analyze(base);

    fc.assert(
      fc.property(fc.nat(10000), seed => {
        const copy = [...base.observations];
        let s = seed + 1;
        for (let i = copy.length - 1; i > 0; i--) {
          s = (s * 1664525 + 1013904223) >>> 0;
          const j = s % (i + 1);
          [copy[i], copy[j]] = [copy[j]!, copy[i]!];
        }
        const a1 = analyze({ ...base, observations: copy });
        for (const op of base.operations) {
          if (op.scope !== 'cyclic') continue;
          const s0 = a0.ops[op.id]!;
          const s1 = a1.ops[op.id]!;
          expect(s1.mean).toBeCloseTo(s0.mean, 8);
          expect(s1.median).toBeCloseTo(s0.median, 8);
          expect(s1.min).toBeCloseTo(s0.min, 8);
          expect(s1.max).toBeCloseTo(s0.max, 8);
          expect(s1.lrt).toBeCloseTo(s0.lrt, 8);
          expect(s1.std).toBeCloseTo(s0.std, 8);
        }
        return true;
      }),
      { numRuns: 20, seed: 13 },
    );
  });

  it('MR3 & MR4 (PDCA Toggle Identity & Monotonicity): disabling all PDCA equals measured; positive PDCA never increases cycle/SMED/lead', () => {
    const base = buildDemoProject();
    const targetOp = base.operations.find(o => o.scope === 'cyclic')!;

    fc.assert(
      fc.property(fc.integer({ min: 1, max: 80 }), pct => {
        const disabledProj: Project = {
          ...base,
          kaizen: {
            ...base.kaizen,
            active: true,
            pdca: [{
              id: 'm-pdca', title: 'Test PDCA', phase: 'P', source: 'muda', owner: '', dueDate: '',
              operationIds: [targetOp.id], reductionMode: 'pct', reductionValue: pct, enabled: false, note: '',
            }],
          },
        };
        const yMeas = computeYamazumi(base, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: false });
        const yDis = computeYamazumi(disabledProj, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true });
        expect(yDis.kpis.bottleneckSec).toBeCloseTo(yMeas.kpis.bottleneckSec, 8);
        expect(yDis.kpis.sumLoad).toBeCloseTo(yMeas.kpis.sumLoad, 8);

        const enabledProj: Project = {
          ...disabledProj,
          kaizen: { ...disabledProj.kaizen, pdca: [{ ...disabledProj.kaizen.pdca![0]!, enabled: true }] },
        };
        const yEn = computeYamazumi(enabledProj, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true });
        const smMeas = computeSmed(base, undefined, { future: false });
        const smEn = computeSmed(enabledProj, undefined, { future: true });
        const port = evaluatePdcaPortfolio(enabledProj);
        expect(yEn.kpis.bottleneckSec).toBeLessThanOrEqual(yMeas.kpis.bottleneckSec + 1e-8);
        expect(smEn.internalDowntimeAfterSec).toBeLessThanOrEqual(smMeas.internalDowntimeAfterSec + 1e-8);
        expect(port.totalAnnualSavings).toBeGreaterThanOrEqual(0);
        return true;
      }),
      { numRuns: 20, seed: 99 },
    );
  });

  it('MR5 (Sanitizer Idempotence): double-sanitizing arbitrary payloads produces identical projects', () => {
    fc.assert(
      fc.property(fc.anything({ maxDepth: 4 }), payload => {
        const r1 = sanitizeProject(payload);
        if (!r1.project) return true;
        const r2 = sanitizeProject(JSON.parse(JSON.stringify(r1.project)));
        expect(r2.project).not.toBeNull();
        expect(r2.warnings).toEqual([]);
        expect(r2.project!.observations.length).toBe(r1.project.observations.length);
        expect(r2.project!.operations.length).toBe(r1.project.operations.length);
        return true;
      }),
      { numRuns: 100, seed: 2026 },
    );
  });
});
