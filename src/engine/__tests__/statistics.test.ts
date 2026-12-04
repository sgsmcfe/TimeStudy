import { describe, it, expect } from 'vitest';
import { computeLrt, offCycleUnitSec, unitTime, analyze, rawDuration, mean, median, stdDev } from '../statistics';
import { defaultLrt } from '../../data/defaults';
import { formatTime, round, secToCmin, cminToSec, safe, timecode } from '../timeFormat';
import { obs, op, proj } from './helpers';

const cfg = defaultLrt();

describe('timeFormat', () => {
  it('formats seconds, cmin and mm:ss', () => {
    expect(formatTime(12.44, 'sec')).toBe('12.4 s');
    expect(formatTime(60, 'cmin')).toBe('100.0 cmin');
    expect(formatTime(75.3, 'mmss')).toBe('01:15.3');
    expect(formatTime(59.97, 'mmss')).toBe('01:00.0');
    expect(formatTime(-5, 'mmss')).toBe('-00:05.0');
    expect(formatTime(NaN)).toBe('—');
    expect(timecode(-10)).toBe('00:00.0');
  });
  it('rounds with epsilon compensation and converts cmin', () => {
    expect(round(1.005, 2)).toBe(1.01);
    expect(round(NaN)).toBe(0);
    expect(cminToSec(secToCmin(37))).toBeCloseTo(37, 9);
    expect(safe(Infinity, 3)).toBe(3);
  });
});

describe('unit time & off-cycle amortization', () => {
  it('divides batch time by N and guards N<1', () => {
    expect(unitTime(28, 4)).toBe(7);
    expect(unitTime(10, 0)).toBe(10);
    expect(unitTime(10, -5)).toBe(10);
    expect(unitTime(-3, 1)).toBe(0);
  });
  it('amortizes every_x_pieces / per_changeover / per_time_interval', () => {
    expect(offCycleUnitSec(120, { mode: 'every_x_pieces', piecesInterval: 50, timeIntervalSec: 1 }, 25)).toBeCloseTo(2.4);
    expect(offCycleUnitSec(900, { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1 }, 25)).toBeCloseTo(4.5);
    // 600 s once per 8h shift at 25 s takt => 600*25/28800
    expect(offCycleUnitSec(600, { mode: 'per_time_interval', piecesInterval: 1, timeIntervalSec: 28800 }, 25)).toBeCloseTo(0.5208333, 6);
    expect(offCycleUnitSec(100, { mode: 'every_x_pieces', piecesInterval: 0, timeIntervalSec: 0 }, 25)).toBe(100);
    expect(offCycleUnitSec(100, { mode: 'per_time_interval', piecesInterval: 1, timeIntervalSec: 0 }, 0)).toBe(0);
    expect(offCycleUnitSec(50, undefined, 10)).toBe(50);
  });
});

describe('LRT', () => {
  it('returns the smallest repeating value, ignoring an isolated fast outlier', () => {
    const r = computeLrt([5.0, 10.0, 10.2, 10.4, 12], cfg);
    expect(r.lrt).toBe(10.0); expect(r.clusterSize).toBe(3); expect(r.lowRepeatability).toBe(false);
  });
  it('uses the larger of absolute and percent tolerance', () => {
    // 5% of 100 = 5 > 0.3
    expect(computeLrt([100, 104.9, 200], cfg).lrt).toBe(100);
    expect(computeLrt([100, 105.5, 200], cfg).lowRepeatability).toBe(true);
    // abs tolerance dominates for small values: 1.0 vs 1.29 (0.3 abs) repeat
    expect(computeLrt([1.0, 1.29, 5], cfg).lrt).toBe(1.0);
  });
  it('is robust to IEEE-754 boundary (0.1 + 0.2 vs 0.3)', () => {
    const r = computeLrt([10, 10.3], { ...cfg, tolerancePct: 0, toleranceSec: 0.3 });
    expect(r.lowRepeatability).toBe(false); expect(r.lrt).toBe(10);
    const r2 = computeLrt([0.1 + 0.2, 0.6], { ...cfg, tolerancePct: 0, toleranceSec: 0.3 });
    expect(r2.lowRepeatability).toBe(false);
  });
  it('falls back: n=0 → 0, n=1 → itself, no cluster → 2nd smallest', () => {
    expect(computeLrt([], cfg)).toMatchObject({ lrt: 0, n: 0, lowRepeatability: true });
    expect(computeLrt([7], cfg)).toMatchObject({ lrt: 7, lowRepeatability: true });
    expect(computeLrt([10, 20, 40], cfg)).toMatchObject({ lrt: 20, lowRepeatability: true });
  });
  it('minRepeats=1 yields the minimum; minRepeats=0 is clamped to 1', () => {
    expect(computeLrt([3, 9], { ...cfg, minRepeats: 1 }).lrt).toBe(3);
    expect(computeLrt([3, 9], { ...cfg, minRepeats: 0 }).lrt).toBe(3);
  });
  it('ignores NaN / Infinity / negatives and handles unsorted input', () => {
    expect(computeLrt([NaN, Infinity, -1, 9, 8.9], cfg).lrt).toBe(8.9);
  });
});

describe('descriptive statistics', () => {
  it('mean / median / std', () => {
    expect(mean([])).toBe(0); expect(median([])).toBe(0); expect(stdDev([5])).toBe(0);
    expect(mean([1, 2, 3, 4])).toBe(2.5); expect(median([4, 1, 3])).toBe(3); expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.13809, 4);
  });
  it('rawDuration never negative', () => { expect(rawDuration({ startSec: 10, endSec: 4 })).toBe(0); expect(rawDuration({ startSec: NaN, endSec: 4 })).toBe(4); });
});

describe('analyze: variations ↔ Mudas', () => {
  const base = () => {
    const p = proj();
    p.operators = [{ id: 'o1', name: 'O1', code: '', color: '', role: 'line' }];
    p.operations = [op('a', 1)];
    const times = [10, 10.1, 10.2, 14, 16, 10.05];
    p.observations = times.map((t, i) => obs(`x${i}`, 'a', 'o1', i * 100, i * 100 + t));
    p.observations[3]!.mudaTagIds = ['muda-motion'];
    p.observations[4]!.mudaTagIds = ['muda-motion', 'muda-waiting'];
    return p;
  };
  it('computes LRT, stats, excess and flags unexplained spikes', () => {
    const p = base(); p.observations[4]!.mudaTagIds = [];
    const a = analyze(p); const s = a.ops['a']!;
    expect(s.lrt).toBe(10); expect(s.n).toBe(6); expect(s.max).toBe(16); expect(s.maxSpread).toBe(6);
    expect(a.unexplainedCount).toBe(1); expect(a.unexplainedLostSec).toBeCloseTo(6 + 0.1 + 0.2 + 0.05, 9);
    expect(s.obs.find(o => o.id === 'x4')!.unexplained).toBe(true);
    expect(s.obs.find(o => o.id === 'x3')!.unexplained).toBe(false);
  });
  it('splits multi-tag loss equally and conserves total lost time', () => {
    const a = analyze(base());
    const sum = a.pareto.reduce((s, r) => s + r.lostSec, 0);
    expect(sum).toBeCloseTo(a.totalLostSec, 9);
    const motion = a.pareto.find(r => r.key === 'muda-motion')!.lostSec;
    expect(motion).toBeCloseTo(4 + 3, 9); // full 4 + half of 6
    expect(a.pareto[a.pareto.length - 1]!.cumPct).toBeCloseTo(100, 9);
    expect(a.pareto.every((r, i, arr) => i === 0 || arr[i - 1]!.lostSec >= r.lostSec)).toBe(true);
  });
  it('excluded observations are ignored; manual LRT override is honoured', () => {
    const p = base(); p.observations[0]!.excluded = true; p.operations[0]!.manualLrtOverrideSec = 9;
    const s = analyze(p).ops['a']!;
    expect(s.n).toBe(5); expect(s.lrt).toBe(9); expect(s.manualOverride).toBe(true); expect(s.lowRepeatability).toBe(false);
  });
  it('normalizes batch observations to unit time', () => {
    const p = proj(); p.operators = [{ id: 'o1', name: '', code: '', color: '', role: 'line' }];
    p.operations = [op('b', 1, { batchMode: 'batch', defaultBatchSize: 4 })];
    p.observations = [28, 28.2, 28.1].map((t, i) => obs(`b${i}`, 'b', 'o1', i * 50, i * 50 + t, { batchSize: 4 }));
    expect(analyze(p).ops['b']!.lrt).toBeCloseTo(7, 9);
  });
  it('off-cycle: manual duration wins; otherwise video LRT; then amortized', () => {
    const p = proj({ takt: { ...proj().takt, taktSeconds: 25 } });
    p.operators = [{ id: 'o1', name: '', code: '', color: '', role: 'line' }];
    p.operations = [
      op('m', 1, { scope: 'off_cycle', frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 50, timeIntervalSec: 1, manualDurationSec: 120 } }),
      op('v', 2, { scope: 'off_cycle', frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 10, timeIntervalSec: 1 } }),
      op('n', 3, { scope: 'off_cycle', frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 10, timeIntervalSec: 1 } }),
    ];
    p.observations = [obs('v1', 'v', 'o1', 0, 20), obs('v2', 'v', 'o1', 50, 70.1), obs('m1', 'm', 'o1', 100, 110)];
    const a = analyze(p);
    expect(a.offCycle['m']).toMatchObject({ source: 'manual', rawSec: 120 }); expect(a.offCycle['m']!.unitSec).toBeCloseTo(2.4);
    expect(a.offCycle['v']).toMatchObject({ source: 'video', n: 2 }); expect(a.offCycle['v']!.unitSec).toBeCloseTo(2.0, 6);
    expect(a.offCycle['n']).toMatchObject({ source: 'none', unitSec: 0 });
    expect(a.ops['m']).toBeUndefined();
  });
  it('empty project produces empty analysis without NaN', () => {
    const a = analyze(proj());
    expect(a.pareto).toEqual([]); expect(a.totalLostSec).toBe(0); expect(Number.isFinite(a.taktSec)).toBe(true);
  });
  it('kaizen action plan includes observation + operation notes sorted by lost time', () => {
    const p = base(); p.observations[3]!.kaizenNote = 'search wrench'; p.operations[0]!.kaizenNote = 'fix';
    const k = analyze(p).kaizen; expect(k.length).toBe(2); expect(k[0]!.lostSec).toBeGreaterThanOrEqual(k[1]!.lostSec);
  });
  it('uses explicit real Muda duration for Pareto while keeping LRT raw and remaining delta unexplained', () => {
    const p = proj(); p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [op('a', 1)];
    p.observations = [
      obs('1', 'a', 'o1', 0, 10),
      obs('2', 'a', 'o1', 10, 20),
      obs('3', 'a', 'o1', 20, 35, { mudaTagIds: ['muda-motion'], mudaDurations: { 'muda-motion': 3.5 } }),
    ];
    const a = analyze(p);
    expect(a.ops['a']!.lrt).toBeCloseTo(10, 6);
    expect(a.pareto.find(r => r.key === 'muda-motion')!.lostSec).toBeCloseTo(3.5, 6);
    expect(a.unexplainedLostSec).toBeCloseTo(1.5, 6);
    expect(a.pareto.reduce((s, r) => s + r.lostSec, 0)).toBeCloseTo(a.totalLostSec, 6);
  });
  it('supports 100% observation duration as explicit Muda (exceeding delta vs LRT) with Pareto conservation', () => {
    const p = proj(); p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [op('a', 1)];
    p.observations = [
      obs('1', 'a', 'o1', 0, 10),
      obs('2', 'a', 'o1', 10, 20),
      obs('3', 'a', 'o1', 20, 35, { mudaTagIds: ['muda-defects'], mudaDurations: { 'muda-defects': 15 } }),
    ];
    const a = analyze(p);
    expect(a.ops['a']!.lrt).toBeCloseTo(10, 6);
    expect(a.pareto.find(r => r.key === 'muda-defects')!.lostSec).toBeCloseTo(15, 6);
    expect(a.unexplainedLostSec).toBeCloseTo(0, 6);
    expect(a.totalLostSec).toBeCloseTo(15, 6);
  });
  it('merges non-contiguous segments sharing segmentGroupId into one logical occurrence (20s + 12s = 32s)', () => {
    const p = proj(); p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [op('a', 1), op('other', 2)];
    p.observations = [
      // Cycle 1: op 'a' is split into 20s [0..20] and 12s [50..62] with 'other' in between
      obs('a1-p1', 'a', 'o1', 0, 20, { segmentGroupId: 'grp-1', cycleIndex: 0 }),
      obs('other-1', 'other', 'o1', 20, 50, { cycleIndex: 0 }),
      obs('a1-p2', 'a', 'o1', 50, 62, { segmentGroupId: 'grp-1', cycleIndex: 0 }),
      // Cycle 2: op 'a' runs contiguously for 32s
      obs('a2', 'a', 'o1', 70, 102, { cycleIndex: 1 }),
    ];
    const a = analyze(p);
    expect(a.ops['a']!.n).toBe(2);
    expect(a.ops['a']!.lrt).toBeCloseTo(32, 6);
    expect(a.ops['a']!.mean).toBeCloseTo(32, 6);
  });
  it('applies Performance Rating & PFD allowance to manual ops only (never MACHINE) and honors referenceBasis', async () => {
    const { manualStandardFactor, standardizeManualSec, referenceBaseSec } = await import('../statistics');
    const meth = { referenceBasis: 'mean' as const, performanceRatingPct: 110, pfdAllowancePct: 10, capacityMeetsPct: 90, capacityNearPct: 100, cvWarningPct: 15, walkingSpeedMps: 1.2, vsmDefaultPace: 'takt' as const };
    expect(manualStandardFactor(meth)).toBeCloseTo(1.21, 6);
    expect(standardizeManualSec(10, 'VA', meth)).toBeCloseTo(12.1, 6);
    expect(standardizeManualSec(10, 'MACHINE', meth)).toBeCloseTo(10, 6);
    const p = proj(); p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [op('va', 1, { category: 'VA' }), op('mc', 2, { category: 'MACHINE' })];
    p.observations = [
      obs('1', 'va', 'o1', 0, 10), obs('2', 'va', 'o1', 10, 20), obs('3', 'va', 'o1', 20, 36), // LRT=10, Mean=12
      obs('4', 'mc', 'o1', 40, 50), obs('5', 'mc', 'o1', 50, 60),
    ];
    const a = analyze(p);
    expect(referenceBaseSec(a.ops['va'], p.operations[0]!, meth)).toBeCloseTo(12 * 1.21, 6);
    expect(referenceBaseSec(a.ops['mc'], p.operations[1]!, meth)).toBeCloseTo(10, 6);
  });
});

describe('Lot 1 enhancements: TMU, Basic MOST, Sample Adequacy, Outliers & Per-Op Overrides', () => {
  it('converts TMU accurately and parses valid/invalid Basic MOST formulas', async () => {
    const { secToTmu, tmuToSec, formatTime, parseBasicMost } = await import('../timeFormat');
    expect(secToTmu(3.6)).toBeCloseTo(100, 6);
    expect(tmuToSec(100)).toBeCloseTo(3.6, 6);
    expect(formatTime(3.6, 'tmu')).toBe('100.0 TMU');

    const m1 = parseBasicMost('A1 B0 G1 A1 B0 P3 A0');
    expect(m1.valid).toBe(true);
    expect(m1.tmu).toBe(60);
    expect(m1.sec).toBeCloseTo(2.16, 6);

    const m2 = parseBasicMost('a3 b6 g1 p0');
    expect(m2.valid).toBe(true);
    expect(m2.tmu).toBe(100);
    expect(m2.sec).toBeCloseTo(3.6, 6);

    const bad = parseBasicMost('INVALID CODE');
    expect(bad.valid).toBe(false);
    expect(bad.tmu).toBe(0);
    expect(bad.sec).toBe(0);
  });

  it('computes Student-t sample adequacy and detects IQR/Grubbs statistical outliers', async () => {
    const { studentT, computeSampleAdequacy, detectOutlierIndices } = await import('../statistics');
    expect(studentT(4, 95)).toBeCloseTo(2.7764, 3);
    expect(studentT(10, 99)).toBeCloseTo(3.1693, 3);

    const tight = computeSampleAdequacy([10.0, 10.1, 10.0, 9.9, 10.1, 10.0], 95, 5);
    expect(tight.sampleSufficient).toBe(true);
    expect(tight.requiredN).toBeLessThanOrEqual(6);

    const noisy = computeSampleAdequacy([10, 18, 12, 22, 11], 95, 5);
    expect(noisy.sampleSufficient).toBe(false);
    expect(noisy.requiredN).toBeGreaterThan(5);

    const out = detectOutlierIndices([10, 10.1, 9.9, 10.2, 10.0, 28.0]);
    expect(out.has(5)).toBe(true);
    expect(out.has(0)).toBe(false);

    expect(detectOutlierIndices([10, 10.1, 10.0, 10.2, 9.9]).size).toBe(0);
  });

  it('honors per-operation Rating & PFD overrides on manual ops while ignoring them on MACHINE', async () => {
    const { standardizeManualSec, referenceBaseSec } = await import('../statistics');
    const meth = { referenceBasis: 'lrt' as const, performanceRatingPct: 100, pfdAllowancePct: 0, capacityMeetsPct: 90, capacityNearPct: 100, cvWarningPct: 15, walkingSpeedMps: 1.2, vsmDefaultPace: 'takt' as const };
    const p = proj();
    p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [
      op('va', 1, { category: 'VA', ratingPctOverride: 120, pfdPctOverride: 10 }),
      op('mc', 2, { category: 'MACHINE', ratingPctOverride: 150, pfdPctOverride: 20 }),
    ];
    p.observations = [
      obs('1', 'va', 'o1', 0, 10), obs('2', 'va', 'o1', 10, 20),
      obs('3', 'mc', 'o1', 20, 30), obs('4', 'mc', 'o1', 30, 40),
    ];
    const a = analyze(p);
    // 10 * 1.2 * 1.1 = 13.2s
    expect(standardizeManualSec(10, 'VA', meth, p.operations[0])).toBeCloseTo(13.2, 6);
    expect(referenceBaseSec(a.ops['va'], p.operations[0]!, meth)).toBeCloseTo(13.2, 6);
    expect(referenceBaseSec(a.ops['mc'], p.operations[1]!, meth)).toBeCloseTo(10, 6);
  });

  it('uses Basic MOST sequence as LRT/mean/median/min baseline when n=0 observations exist', async () => {
    const { referenceBaseSec } = await import('../statistics');
    const p = proj();
    p.operators = [{ id: 'o1', name: 'O1', code: 'O1', color: '', role: 'line' }];
    p.operations = [
      op('m1', 1, { category: 'VA', mostCode: 'A1 B0 G1 A1 B0 P3 A0' }), // 60 TMU = 2.16 s
      op('m2', 2, { category: 'NNVA', scope: 'off_cycle', mostCode: '(A1 B0 P1)*2 F6' }), // 100 TMU = 3.6 s
    ];
    p.observations = [];
    const a = analyze(p);
    const s1 = a.ops['m1']!;
    expect(s1.n).toBe(0);
    expect(s1.manualOverride).toBe(true);
    expect(s1.lowRepeatability).toBe(false);
    expect(s1.lrt).toBeCloseTo(2.16, 6);
    expect(s1.mean).toBeCloseTo(2.16, 6);
    expect(s1.median).toBeCloseTo(2.16, 6);
    expect(s1.min).toBeCloseTo(2.16, 6);
    expect(s1.max).toBeCloseTo(2.16, 6);
    for (const basis of ['lrt', 'mean', 'median', 'min'] as const) {
      expect(referenceBaseSec(s1, p.operations[0]!, {
        referenceBasis: basis, performanceRatingPct: 100, pfdAllowancePct: 0,
        capacityMeetsPct: 90, capacityNearPct: 100, cvWarningPct: 15, walkingSpeedMps: 1.2, vsmDefaultPace: 'takt',
      })).toBeCloseTo(2.16, 6);
    }
    expect(a.offCycle['m2']!.rawSec).toBeCloseTo(3.6, 6);
    expect(a.offCycle['m2']!.source).toBe('manual');
  });
});
