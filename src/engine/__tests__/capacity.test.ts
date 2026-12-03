import { describe, it, expect } from 'vitest';
import { computeTakt, computeCapacity, computeShiftModulatedCapacity, shiftsPerDayForRegime, netShiftSec, demandPerWeek, demandPerShift } from '../capacity';
import { defaultTakt } from '../../data/defaults';

const t = () => defaultTakt();

describe('Takt & net shift', () => {
  it('net shift = gross − breaks (450 min = 27000 s) and never negative', () => {
    expect(netShiftSec(t())).toBe(27000);
    expect(netShiftSec({ ...t(), plannedBreaksMin: 900 })).toBe(0);
  });
  it('calculated takt = net time / demand per shift', () => {
    const c = { ...t(), mode: 'calculated' as const, demandPeriod: 'shift' as const, customerDemand: 1080 };
    expect(computeTakt(c).taktSec).toBeCloseTo(25, 9);
  });
  it('converts demand from day / week / year under the active regime', () => {
    const base = { ...t(), mode: 'calculated' as const, activeRegime: '3x8_5d' as const };
    expect(demandPerWeek({ ...base, demandPeriod: 'day', customerDemand: 3000 })).toBe(15000); // 5 days
    expect(demandPerShift({ ...base, demandPeriod: 'week', customerDemand: 15000 })).toBe(1000); // /15
    expect(demandPerWeek({ ...base, demandPeriod: 'year', customerDemand: 47000, workingWeeksPerYear: 47 })).toBe(1000);
    expect(demandPerWeek({ ...base, demandPeriod: 'shift', customerDemand: 100 })).toBe(1500);
  });
  it('falls back to the direct value with valid=false when demand or shift is zero', () => {
    const r = computeTakt({ ...t(), mode: 'calculated', customerDemand: 0 });
    expect(r.valid).toBe(false); expect(r.taktSec).toBe(25); expect(Number.isFinite(r.taktSec)).toBe(true);
    expect(computeTakt({ ...t(), mode: 'calculated', plannedBreaksMin: 999 }).valid).toBe(false);
  });
  it('target cycle = takt × target %', () => {
    expect(computeTakt({ ...t(), taktSeconds: 20, targetCyclePct: 85 }).targetCycleSec).toBeCloseTo(17, 9);
  });
});

describe('Capacity extrapolation 1×8 … 5×8', () => {
  it('computes per-shift, weekly, monthly and annual capacity with OEE', () => {
    const c = computeCapacity(t(), 27); // 27000/27 = 1000 theo per shift
    const r3 = c.rows.find(r => r.regime.id === '3x8_5d')!;
    expect(r3.perShiftTheo).toBe(1000); expect(r3.perShiftNet).toBeCloseTo(850, 9);
    expect(r3.weeklyNet).toBeCloseTo(12750, 6); expect(r3.annualNet).toBeCloseTo(12750 * 47, 4); expect(r3.monthlyNet).toBeCloseTo((12750 * 47) / 12, 4);
    expect(c.rows.find(r => r.regime.id === '4x8')!.regime.shiftsPerWeek).toBe(18);
    expect(c.rows.find(r => r.regime.id === '5x8')!.weeklyNet).toBeCloseTo(850 * 21, 6);
    expect(r3.perHourTheo).toBeCloseTo(3600 / 27, 9);
  });
  it('is monotonic across regimes', () => {
    const rows = computeCapacity(t(), 31.7).rows;
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.weeklyNet).toBeGreaterThanOrEqual(rows[i - 1]!.weeklyNet);
  });
  it('flags status and finds the minimum regime required', () => {
    // demand 12500/wk; cycle 28.4 → net/shift = 27000/28.4*.85 = 808; 3x8 weekly = 12120 (over), 4x8 = 14544 (86% meets)
    const c = computeCapacity({ ...t(), customerDemand: 12500 }, 28.4);
    expect(c.rows.find(r => r.regime.id === '3x8_5d')!.status).toBe('over');
    expect(c.rows.find(r => r.regime.id === '4x8')!.status).toBe('meets');
    expect(c.minRegime?.id).toBe('4x8');
    const k = computeCapacity({ ...t(), customerDemand: 12500 }, 22);
    expect(k.minRegime?.id).toBe('3x8_5d'); // Kaizen avoids opening a 4x8
  });
  it('handles near-limit band (90–100 %) and no regime sufficient', () => {
    const near = computeCapacity({ ...t(), customerDemand: 12000 }, 27); // 12750 cap → 94 %
    expect(near.rows.find(r => r.regime.id === '3x8_5d')!.status).toBe('near');
    const none = computeCapacity({ ...t(), customerDemand: 10_000_000 }, 27);
    expect(none.minRegime).toBeUndefined(); expect(none.rows.every(r => r.status === 'over')).toBe(true);
  });
  it('invalid cycle time / zero shift / 0 % OEE never yield NaN or Infinity', () => {
    for (const [cfg, ct] of [[t(), 0], [t(), NaN], [{ ...t(), plannedBreaksMin: 999 }, 20], [{ ...t(), oeePct: 0 }, 20], [{ ...t(), oeePct: 150 }, 20], [{ ...t(), customerDemand: 0 }, 20]] as const) {
      const c = computeCapacity(cfg, ct);
      for (const r of c.rows) for (const v of [r.perHourNet, r.perShiftNet, r.weeklyNet, r.monthlyNet, r.annualNet, r.utilizationPct]) expect(Number.isFinite(v)).toBe(true);
    }
    expect(computeCapacity(t(), 0).rows[0]!.status).toBe('n/a');
    expect(computeCapacity({ ...t(), oeePct: 150 }, 27).rows[0]!.perShiftNet).toBe(1000); // clamped to 100 %
  });
  it('editable regimes are respected', () => {
    const cfg = t(); cfg.regimes = [{ id: '1x8', label: 'custom', shiftsPerWeek: 7, daysPerWeek: 5 }]; cfg.activeRegime = '1x8';
    expect(computeCapacity(cfg, 27).rows[0]!.weeklyNet).toBeCloseTo(850 * 7, 6);
  });

  it('shift-modulated capacity combines different Yamazumi scenarios per shift of day', () => {
    const cfg = { ...t(), oeePct: 100, customerDemand: 10000 }; // netShiftSec = 27000
    expect(shiftsPerDayForRegime(cfg.regimes.find(r => r.id === '3x8_5d')!)).toBe(3);
    const rows = computeShiftModulatedCapacity(cfg, {
      '3x8_5d': [
        { operators: 3, cycleSec: 20, label: '3 ops' }, // 1350 pcs
        { operators: 2, cycleSec: 30, label: '2 ops' }, // 900 pcs
        { operators: 1, cycleSec: 60, label: '1 op' },  // 450 pcs
      ],
    });
    const r3 = rows.find(r => r.regime.id === '3x8_5d')!;
    expect(r3.perDayNet).toBeCloseTo(1350 + 900 + 450, 6); // 2700 pcs/day
    expect(r3.weeklyNet).toBeCloseTo(2700 * 5, 6); // 13500 pcs/week
    expect(r3.operatorsPerDay).toBe(6); // 3 + 2 + 1
    expect(r3.status).toBe('meets');
  });
});

