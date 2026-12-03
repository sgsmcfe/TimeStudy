import type { TaktConfig, ShiftRegime } from '../types/domain';
import { clamp, safe } from './timeFormat';

export const netShiftMin = (t: TaktConfig) => Math.max(0, safe(t.shiftGrossMin) - Math.max(0, safe(t.plannedBreaksMin)));
export const netShiftSec = (t: TaktConfig) => netShiftMin(t) * 60;
export const oeeFactor = (t: TaktConfig) => clamp(safe(t.oeePct, 100), 0, 100) / 100;

export function activeRegime(t: TaktConfig): ShiftRegime {
  return t.regimes.find(r => r.id === t.activeRegime) ?? t.regimes[0] ?? { id: '1x8', label: '1×8', shiftsPerWeek: 5, daysPerWeek: 5 };
}

/** Customer demand converted to pieces per week (under the active regime). */
export function demandPerWeek(t: TaktConfig): number {
  const d = Math.max(0, safe(t.customerDemand));
  const r = activeRegime(t);
  switch (t.demandPeriod) {
    case 'shift': return d * Math.max(0, r.shiftsPerWeek);
    case 'day': return d * Math.max(0, r.daysPerWeek);
    case 'week': return d;
    case 'year': return d / Math.max(1, safe(t.workingWeeksPerYear, 52));
  }
}
export const demandPerShift = (t: TaktConfig) => {
  const r = activeRegime(t);
  return r.shiftsPerWeek > 0 ? demandPerWeek(t) / r.shiftsPerWeek : 0;
};

export interface TaktResult { taktSec: number; targetCycleSec: number; valid: boolean; netShiftSec: number; demandPerShift: number; }
/** Takt = net available time / demand per shift (calculated mode) or the direct value. Never returns NaN/Infinity. */
export function computeTakt(t: TaktConfig): TaktResult {
  const net = netShiftSec(t);
  const dps = demandPerShift(t);
  let takt = Math.max(0, safe(t.taktSeconds));
  let valid = takt > 0;
  if (t.mode === 'calculated') {
    if (dps > 0 && net > 0) { takt = net / dps; valid = true; } else valid = false;
  }
  return { taktSec: takt, targetCycleSec: takt * clamp(safe(t.targetCyclePct, 100), 0, 100) / 100, valid, netShiftSec: net, demandPerShift: dps };
}

export interface RegimeCapacity {
  regime: ShiftRegime;
  perHourTheo: number; perHourNet: number;
  perShiftTheo: number; perShiftNet: number;
  weeklyTheo: number; weeklyNet: number; monthlyNet: number; annualNet: number; annualTheo: number;
  utilizationPct: number; status: 'meets' | 'near' | 'over' | 'n/a';
}
export interface CapacityResult { cycleSec: number; valid: boolean; rows: RegimeCapacity[]; minRegime?: ShiftRegime; demandPerWeek: number; }

export interface CapacityThresholds { meetsPct?: number; nearPct?: number; }

export function computeCapacity(t: TaktConfig, bottleneckSec: number, thresholds?: CapacityThresholds): CapacityResult {
  const ct = safe(bottleneckSec);
  const valid = ct > 0;
  const net = netShiftSec(t); const oee = oeeFactor(t);
  const weeks = Math.max(0, safe(t.workingWeeksPerYear, 52));
  const dwk = demandPerWeek(t);
  const meetsPct = Math.max(1, safe(thresholds?.meetsPct, 90));
  const nearPct = Math.max(meetsPct, safe(thresholds?.nearPct, 100));
  const regimes = [...t.regimes].sort((a, b) => a.shiftsPerWeek - b.shiftsPerWeek);
  const rows: RegimeCapacity[] = regimes.map(regime => {
    const spw = Math.max(0, safe(regime.shiftsPerWeek));
    const perShiftTheo = valid ? net / ct : 0;
    const perShiftNet = perShiftTheo * oee;
    const weeklyNet = perShiftNet * spw;
    const weeklyTheo = perShiftTheo * spw;
    const util = weeklyNet > 0 ? (dwk / weeklyNet) * 100 : (dwk > 0 ? Infinity : 0);
    const status: RegimeCapacity['status'] = !valid ? 'n/a' : util <= meetsPct ? 'meets' : util <= nearPct ? 'near' : 'over';
    return {
      regime, perHourTheo: valid ? 3600 / ct : 0, perHourNet: valid ? (3600 / ct) * oee : 0,
      perShiftTheo, perShiftNet, weeklyTheo, weeklyNet,
      monthlyNet: (weeklyNet * weeks) / 12, annualNet: weeklyNet * weeks, annualTheo: weeklyTheo * weeks,
      utilizationPct: Number.isFinite(util) ? util : 9999, status,
    };
  });
  const minRegime = valid ? rows.find(r => r.utilizationPct <= nearPct && r.weeklyNet > 0)?.regime : undefined;
  return { cycleSec: ct, valid, rows, minRegime, demandPerWeek: dwk };
}

export const shiftsPerDayForRegime = (r: ShiftRegime) => Math.max(1, Math.round(r.shiftsPerWeek / Math.max(1, r.daysPerWeek)));

export interface ShiftSpec { cycleSec: number; operators: number; label: string; }
export interface ModulatedRegimeRow {
  regime: ShiftRegime;
  shiftsPerDay: number;
  shifts: (ShiftSpec & { perShiftNet: number })[];
  perDayNet: number;
  weeklyNet: number;
  monthlyNet: number;
  annualNet: number;
  operatorsPerDay: number;
  utilizationPct: number;
  status: 'meets' | 'near' | 'over' | 'n/a';
}

/**
 * Compute multi-shift capacity when each shift of the day (Morning / Afternoon / Night)
 * can run a different Yamazumi staffing scenario (different operator count & bottleneck cycle).
 */
export function computeShiftModulatedCapacity(
  t: TaktConfig,
  specsByRegime: Record<string, ShiftSpec[]>,
  thresholds?: CapacityThresholds,
): ModulatedRegimeRow[] {
  const nss = netShiftSec(t);
  const oee = oeeFactor(t);
  const weeks = Math.max(1, safe(t.workingWeeksPerYear, 47));
  const dWeek = demandPerWeek(t);
  const meetsPct = Math.max(1, safe(thresholds?.meetsPct, 90));
  const nearPct = Math.max(meetsPct, safe(thresholds?.nearPct, 100));

  return [...t.regimes].sort((a, b) => a.shiftsPerWeek - b.shiftsPerWeek).map(regime => {
    const spd = shiftsPerDayForRegime(regime);
    const rawSpecs = specsByRegime[regime.id] ?? [];
    const shifts = Array.from({ length: spd }, (_, idx) => {
      const sp = rawSpecs[idx] ?? rawSpecs[0] ?? { cycleSec: 0, operators: 0, label: 'Default' };
      const perShiftNet = sp.cycleSec > 0 && nss > 0 ? (nss / sp.cycleSec) * oee : 0;
      return { ...sp, perShiftNet };
    });
    const perDayNet = shifts.reduce((s, x) => s + x.perShiftNet, 0);
    const effectiveDays = spd > 0 ? regime.shiftsPerWeek / spd : 0;
    const weeklyNet = perDayNet * effectiveDays;
    const annualNet = weeklyNet * weeks;
    const monthlyNet = annualNet / 12;
    const operatorsPerDay = shifts.reduce((s, x) => s + Math.max(0, x.operators), 0);
    const utilizationPct = weeklyNet > 0 ? (dWeek / weeklyNet) * 100 : dWeek > 0 ? Infinity : 0;
    const status: ModulatedRegimeRow['status'] =
      weeklyNet <= 0 ? 'n/a' : utilizationPct <= meetsPct + 1e-9 ? 'meets' : utilizationPct <= nearPct + 1e-9 ? 'near' : 'over';
    return { regime, shiftsPerDay: spd, shifts, perDayNet, weeklyNet, monthlyNet, annualNet, operatorsPerDay, utilizationPct: Number.isFinite(utilizationPct) ? utilizationPct : 9999, status };
  });
}
