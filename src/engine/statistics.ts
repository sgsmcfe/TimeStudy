import type { Category, LrtConfig, MethodologyConfig, Observation, Operation, Project, FrequencyConfig } from '../types/domain';
import { clamp, EPS, parseBasicMost, safe } from './timeFormat';
import { computeTakt } from './capacity';

export interface OpAllowanceOverrides {
  ratingPctOverride?: number;
  pfdPctOverride?: number;
}

/** Effective multiplier for a manual operation (uses per-op Rating/PFD overrides if defined, else project methodology). */
export function opStandardFactor(m?: MethodologyConfig, ov?: OpAllowanceOverrides): number {
  const rawRating = ov?.ratingPctOverride !== undefined && Number.isFinite(ov.ratingPctOverride) ? ov.ratingPctOverride : m?.performanceRatingPct;
  const rawPfd = ov?.pfdPctOverride !== undefined && Number.isFinite(ov.pfdPctOverride) ? ov.pfdPctOverride : m?.pfdAllowancePct;
  const rating = rawRating !== undefined && Number.isFinite(rawRating) ? Math.max(0.1, rawRating / 100) : 1;
  const pfd = rawPfd !== undefined && Number.isFinite(rawPfd) ? Math.max(0, rawPfd / 100) : 0;
  return rating * (1 + pfd);
}

/** Multiplier applied to manual operations: (Rating / 100) × (1 + PFD / 100). Equals 1.0 by default. */
export function manualStandardFactor(m?: MethodologyConfig): number {
  return opStandardFactor(m);
}

/** Standardize a duration: applies Performance Rating & PFD allowance to manual ops only (never to MACHINE). */
export function standardizeManualSec(sec: number, category: Category, m?: MethodologyConfig, ov?: OpAllowanceOverrides): number {
  const s = Math.max(0, safe(sec));
  if (category === 'MACHINE') return s;
  return s * opStandardFactor(m, ov);
}

/** Pick the configured reference time (LRT / Mean / Median / Min) for an operation and apply Rating & PFD if manual. */
export function referenceBaseSec(
  st: OpStats | undefined,
  op: Pick<Operation, 'category' | 'ratingPctOverride' | 'pfdPctOverride'>,
  m?: MethodologyConfig,
): number {
  if (!st) return 0;
  const basis = m?.referenceBasis ?? 'lrt';
  const raw = basis === 'mean' ? st.mean : basis === 'median' ? st.median : basis === 'min' ? st.min : st.lrt;
  return standardizeManualSec(raw, op.category, m, op);
}

/** Duration of an observation in seconds (never negative / NaN). */
export const rawDuration = (o: Pick<Observation, 'startSec' | 'endSec'>) => Math.max(0, safe(o.endSec) - safe(o.startSec));
/** Unit time per piece: raw / max(1, N). */
export const unitTime = (raw: number, batchSize: number) => Math.max(0, safe(raw)) / Math.max(1, safe(batchSize, 1));

/** Amortize a raw off-cycle duration to seconds per piece according to its frequency rule. */
export function offCycleUnitSec(durationSec: number, f: FrequencyConfig | undefined, taktSec: number): number {
  const d = Math.max(0, safe(durationSec));
  if (!f) return d;
  switch (f.mode) {
    case 'every_x_pieces':
    case 'per_changeover':
      return d / Math.max(1, safe(f.piecesInterval, 1));
    case 'per_time_interval':
      return (d * Math.max(0, safe(taktSec))) / Math.max(1, safe(f.timeIntervalSec, 1));
  }
}
/** Pieces between two occurrences of an off-cycle task (for frequency weighting); 0 if undefined. */
export function offCycleOccurrencesPerPiece(f: FrequencyConfig | undefined, taktSec: number): number {
  if (!f) return 1;
  switch (f.mode) {
    case 'every_x_pieces':
    case 'per_changeover': return 1 / Math.max(1, safe(f.piecesInterval, 1));
    case 'per_time_interval': return Math.max(0, safe(taktSec)) / Math.max(1, safe(f.timeIntervalSec, 1));
  }
}

export interface LrtResult { lrt: number; anchor: number; clusterSize: number; lowRepeatability: boolean; n: number; }

/**
 * Lowest Repeatable Time: the smallest value which repeats (>= minRepeats samples)
 * within max(toleranceSec, value * tolerancePct/100). Fallbacks: 2nd smallest, then smallest, else 0.
 */
export function computeLrt(times: number[], cfg: LrtConfig): LrtResult {
  const t = times.filter(x => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const n = t.length;
  if (n === 0) return { lrt: 0, anchor: 0, clusterSize: 0, lowRepeatability: true, n };
  const minRep = Math.max(1, Math.floor(safe(cfg.minRepeats, 2)));
  for (let i = 0; i < n; i++) {
    const a = t[i]!;
    const tol = Math.max(Math.max(0, safe(cfg.toleranceSec)), (a * Math.max(0, safe(cfg.tolerancePct))) / 100);
    let count = 0;
    for (let j = i; j < n; j++) if (t[j]! <= a + tol + EPS) count++; else break;
    if (count >= minRep) return { lrt: a, anchor: a, clusterSize: count, lowRepeatability: false, n };
  }
  const fb = n >= 2 ? t[1]! : t[0]!;
  return { lrt: fb, anchor: fb, clusterSize: 1, lowRepeatability: true, n };
}

export const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
export const median = (a: number[]) => {
  if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
export const stdDev = (a: number[]) => {
  if (a.length < 2) return 0; const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};

const T_TABLE_90 = [0, 6.3138, 2.9200, 2.3534, 2.1318, 2.0150, 1.9432, 1.8946, 1.8595, 1.8331, 1.8125, 1.7959, 1.7823, 1.7709, 1.7613, 1.7531, 1.7459, 1.7396, 1.7341, 1.7291, 1.7247, 1.7207, 1.7171, 1.7139, 1.7109, 1.7081, 1.7056, 1.7033, 1.7011, 1.6991, 1.6973];
const T_TABLE_95 = [0, 12.7062, 4.3027, 3.1824, 2.7764, 2.5706, 2.4469, 2.3646, 2.3060, 2.2622, 2.2281, 2.2010, 2.1788, 2.1604, 2.1448, 2.1314, 2.1199, 2.1098, 2.1009, 2.0930, 2.0860, 2.0796, 2.0739, 2.0687, 2.0639, 2.0595, 2.0555, 2.0518, 2.0484, 2.0452, 2.0423];
const T_TABLE_99 = [0, 63.6567, 9.9248, 5.8409, 4.6041, 4.0321, 3.7074, 3.4995, 3.3554, 3.2498, 3.1693, 3.1058, 3.0545, 3.0123, 2.9768, 2.9467, 2.9208, 2.8982, 2.8784, 2.8609, 2.8453, 2.8314, 2.8188, 2.8073, 2.7969, 2.7874, 2.7787, 2.7707, 2.7633, 2.7564, 2.7500];

/** Two-tailed Student-t quantile for df >= 1 and confidence level 90%, 95%, or 99%. */
export function studentT(df: number, confidencePct: 90 | 95 | 99 = 95): number {
  const d = Math.max(1, Math.floor(safe(df, 1)));
  const tbl = confidencePct === 90 ? T_TABLE_90 : confidencePct === 99 ? T_TABLE_99 : T_TABLE_95;
  if (d <= 30) return tbl[d]!;
  const zInf = confidencePct === 90 ? 1.64485 : confidencePct === 99 ? 2.57583 : 1.95996;
  return zInf + (tbl[30]! - zInf) * (30 / d);
}

/**
 * ILO / Kanawaty sample adequacy using Student-t distribution:
 * N_req = ceil((t_{alpha/2, n-1} * s / (e * mean))^2)
 */
export function computeSampleAdequacy(
  unitTimes: number[],
  confidencePct: 90 | 95 | 99 = 95,
  targetPrecisionPct = 5,
): { requiredN: number; achievedErrorPct: number; sampleSufficient: boolean } {
  const valid = unitTimes.filter(x => Number.isFinite(x) && x >= 0);
  const n = valid.length;
  if (n < 2) return { requiredN: 5, achievedErrorPct: 0, sampleSufficient: false };
  const m = mean(valid);
  const s = stdDev(valid);
  if (m <= EPS || s <= EPS) return { requiredN: 2, achievedErrorPct: 0, sampleSufficient: true };
  const t = studentT(n - 1, confidencePct);
  const prec = clamp(safe(targetPrecisionPct, 5), 0.5, 50) / 100;
  const achievedErrorPct = (t * s / (m * Math.sqrt(n))) * 100;
  const rawReq = ((t * s) / (prec * m)) ** 2;
  const requiredN = clamp(Math.ceil(rawReq - 1e-9), 2, 10000);
  return { requiredN, achievedErrorPct, sampleSufficient: n >= requiredN };
}

const GRUBBS_05: Record<number, number> = {
  4: 1.481, 5: 1.715, 6: 1.887, 7: 2.020, 8: 2.126, 9: 2.215, 10: 2.290, 11: 2.355, 12: 2.412,
  13: 2.462, 14: 2.507, 15: 2.549, 16: 2.585, 17: 2.620, 18: 2.651, 19: 2.681, 20: 2.709,
  21: 2.733, 22: 2.758, 23: 2.781, 24: 2.802, 25: 2.822, 26: 2.841, 27: 2.859, 28: 2.876, 29: 2.893, 30: 2.908,
};

function percentileSorted(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
}

/** Detect statistical outliers (Tukey 1.5*IQR fences + two-sided Grubbs alpha=0.05) for n >= 4. */
export function detectOutlierIndices(unitTimes: number[]): Set<number> {
  const out = new Set<number>();
  const n = unitTimes.length;
  if (n < 4) return out;
  const sorted = [...unitTimes].sort((a, b) => a - b);
  const q1 = percentileSorted(sorted, 0.25);
  const q3 = percentileSorted(sorted, 0.75);
  const iqr = q3 - q1;
  const lo = q1 - 1.5 * iqr;
  const hi = q3 + 1.5 * iqr;
  const m = mean(unitTimes);
  const s = stdDev(unitTimes);
  const gCrit = GRUBBS_05[n] ?? Math.min(3.6, 1.15 + 0.52 * Math.log(n));
  for (let i = 0; i < n; i++) {
    const u = unitTimes[i]!;
    const iqrOut = iqr > EPS && (u < lo - EPS || u > hi + EPS);
    const grubbsOut = s > EPS && Math.abs(u - m) / s > gCrit;
    if (iqrOut || grubbsOut) out.add(i);
  }
  return out;
}

export interface DeclaredMudaPreset { key: string; mudaTagId: string; tagName: string; color: string; note: string; durationSec?: number; count: number; }
export interface ObsStat { id: string; unitSec: number; rawSec: number; delta: number; unexplained: boolean; outlier: boolean; mudaTagIds: string[]; operatorId: string; startSec: number; videoId: string; maskedOnce?: boolean; }
export interface OpStats {
  operationId: string; n: number; lrt: number; anchor: number; clusterSize: number; lowRepeatability: boolean; manualOverride: boolean;
  mean: number; median: number; min: number; max: number; std: number; cv: number; meanExcess: number; maxSpread: number;
  requiredN: number; achievedErrorPct: number; sampleSufficient: boolean; outlierIds: string[];
  maskedObsCount: number;
  obs: ObsStat[];
}
export interface OffCycleStats { operationId: string; rawSec: number; unitSec: number; source: 'manual' | 'video' | 'none'; n: number; occurrencesPerPiece: number; }
export interface ParetoRow { key: string; name: string; lostSec: number; pct: number; cumPct: number; unexplained: boolean; }
export interface KaizenRow { operationId: string; observationId?: string; note: string; mudaNames: string[]; lostSec: number; videoId?: string; startSec?: number; }
export interface Analysis {
  taktSec: number; ops: Record<string, OpStats>; offCycle: Record<string, OffCycleStats>;
  pareto: ParetoRow[]; totalLostSec: number; unexplainedLostSec: number; unexplainedCount: number; kaizen: KaizenRow[];
}

export const validObservation = (o: Observation) => !o.excluded && Number.isFinite(o.startSec) && Number.isFinite(o.endSec) && o.endSec >= o.startSec;

export function analyze(project: Project): Analysis {
  const taktSec = computeTakt(project.takt).taktSec;
  const confPct: 90 | 95 | 99 = project.methodology?.confidenceLevelPct ?? 95;
  const precPct = project.methodology?.targetPrecisionPct ?? 5;
  const ops: Record<string, OpStats> = {}; const offCycle: Record<string, OffCycleStats> = {};
  const lossByTag = new Map<string, number>(); let unexplainedLost = 0; let unexplainedCount = 0; let totalLost = 0;
  const kaizen: KaizenRow[] = [];
  const tagName = (id: string) => project.mudaTags.find(m => m.id === id)?.name ?? id;

  /** Merge valid observations sharing the same segmentGroupId into a single logical occurrence (sum of durations). */
  const collapseSegments = (list: Observation[]): Observation[] => {
    const out: Observation[] = [];
    const groups = new Map<string, Observation[]>();
    for (const o of list) {
      if (!o.segmentGroupId) { out.push(o); continue; }
      const g = groups.get(o.segmentGroupId);
      if (g) g.push(o); else groups.set(o.segmentGroupId, [o]);
    }
    for (const segs of groups.values()) {
      segs.sort((a, b) => a.startSec - b.startSec);
      const first = segs[0]!;
      const totalRaw = segs.reduce((s, x) => s + rawDuration(x), 0);
      const batchSize = Math.max(1, ...segs.map(x => Math.max(1, safe(x.batchSize, 1))));
      const mudaTagIds = [...new Set(segs.flatMap(x => x.mudaTagIds))];
      let mudaDurations: Record<string, number> | undefined;
      for (const x of segs) {
        if (!x.mudaDurations) continue;
        for (const [k, v] of Object.entries(x.mudaDurations)) {
          if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
            if (!mudaDurations) mudaDurations = {};
            mudaDurations[k] = (mudaDurations[k] ?? 0) + Math.min(rawDuration(x), v);
          }
        }
      }
      const notes = segs.map(x => (x.kaizenNote ?? "").trim()).filter(Boolean);
      const maskedOnce = segs.some(x => x.maskedOnce);
      const maskedByMachineOpId = segs.find(x => x.maskedByMachineOpId)?.maskedByMachineOpId;
      out.push({
        ...first,
        endSec: first.startSec + totalRaw,
        batchSize,
        mudaTagIds,
        ...(mudaDurations ? { mudaDurations } : {}),
        ...(maskedOnce ? { maskedOnce: true } : {}),
        ...(maskedByMachineOpId ? { maskedByMachineOpId } : {}),
        kaizenNote: notes.join(' · '),
      });
    }
    return out.sort((a, b) => a.startSec - b.startSec);
  };

  for (const op of project.operations) {
    const obs = collapseSegments(project.observations.filter(o => o.operationId === op.id && validObservation(o)));
    if (op.scope === 'off_cycle') {
      const manual = op.frequencyConfig?.manualDurationSec;
      let raw = 0; let source: OffCycleStats['source'] = 'none';
      if (manual !== undefined && Number.isFinite(manual) && manual > 0) { raw = manual; source = 'manual'; }
      else if (obs.length) { raw = computeLrt(obs.map(rawDuration), { ...project.lrt, minRepeats: Math.min(project.lrt.minRepeats, 2) }).lrt; source = 'video'; }
      if (op.manualLrtOverrideSec !== undefined && Number.isFinite(op.manualLrtOverrideSec) && op.manualLrtOverrideSec >= 0) { raw = op.manualLrtOverrideSec; source = 'manual'; }
      else if (raw <= 0 && op.mostCode) {
        const most = parseBasicMost(op.mostCode);
        if (most.valid && most.sec > 0) { raw = most.sec; source = 'manual'; }
      }
      offCycle[op.id] = { operationId: op.id, rawSec: raw, unitSec: offCycleUnitSec(raw, op.frequencyConfig, taktSec), source, n: obs.length, occurrencesPerPiece: offCycleOccurrencesPerPiece(op.frequencyConfig, taktSec) };
      if (op.kaizenNote) kaizen.push({ operationId: op.id, note: op.kaizenNote, mudaNames: op.defaultMudaTagIds.map(tagName), lostSec: 0 });
      continue;
    }
    const unitTimes = obs.map(o => unitTime(rawDuration(o), o.batchSize));
    const l = computeLrt(unitTimes, project.lrt);
    const override = op.manualLrtOverrideSec !== undefined && Number.isFinite(op.manualLrtOverrideSec) && op.manualLrtOverrideSec >= 0;
    const mostFallback = !override && unitTimes.length === 0 && op.mostCode ? parseBasicMost(op.mostCode) : undefined;
    const hasMostFallback = !!(mostFallback?.valid && mostFallback.sec > 0);
    const lrt = override ? op.manualLrtOverrideSec! : hasMostFallback ? mostFallback!.sec : l.lrt;
    const effectiveOverride = override || hasMostFallback;
    const thr = lrt * (1 + Math.max(0, safe(project.lrt.variationThresholdPct)) / 100);
    const outlierIdx = detectOutlierIndices(unitTimes);
    const outlierIds: string[] = [];
    const stats: ObsStat[] = obs.map((o, i) => {
      const u = unitTimes[i]!; const delta = Math.max(0, u - lrt);
      const isOutlier = outlierIdx.has(i);
      if (isOutlier) outlierIds.push(o.id);
      const batch = Math.max(1, safe(o.batchSize, 1));
      const raw = rawDuration(o);
      const explicitTags: { id: string; sec: number }[] = [];
      const autoTags: string[] = [];
      for (const id of o.mudaTagIds) {
        const d = o.mudaDurations?.[id];
        if (typeof d === 'number' && Number.isFinite(d) && d >= 0) explicitTags.push({ id, sec: Math.min(raw, d) / batch });
        else autoTags.push(id);
      }
      const sumExplicit = explicitTags.reduce((s, x) => s + x.sec, 0);
      for (const x of explicitTags) if (x.sec > 0) lossByTag.set(x.id, (lossByTag.get(x.id) ?? 0) + x.sec);
      const remainingDelta = Math.max(0, delta - sumExplicit);
      if (remainingDelta > 0) {
        if (autoTags.length > 0) {
          for (const id of autoTags) lossByTag.set(id, (lossByTag.get(id) ?? 0) + remainingDelta / autoTags.length);
        } else {
          unexplainedLost += remainingDelta;
        }
      }
      const attributed = sumExplicit + (autoTags.length > 0 ? remainingDelta : 0);
      totalLost += attributed + (autoTags.length === 0 ? remainingDelta : 0);
      const unexplained = u > thr + EPS && o.mudaTagIds.length === 0 && delta > EPS;
      if (unexplained) unexplainedCount++;
      const obsLost = Math.max(delta, sumExplicit);
      if (o.kaizenNote) kaizen.push({ operationId: op.id, observationId: o.id, note: o.kaizenNote, mudaNames: o.mudaTagIds.map(tagName), lostSec: obsLost, videoId: o.videoId, startSec: o.startSec });
      return { id: o.id, unitSec: u, rawSec: raw, delta, unexplained, outlier: isOutlier, mudaTagIds: o.mudaTagIds, operatorId: o.operatorId, startSec: o.startSec, videoId: o.videoId, ...(o.maskedOnce || o.maskedByMachineOpId ? { maskedOnce: true } : {}) };
    });
    const m = unitTimes.length ? mean(unitTimes) : lrt;
    const med = unitTimes.length ? median(unitTimes) : lrt;
    const minVal = unitTimes.length ? Math.min(...unitTimes) : lrt;
    const maxVal = unitTimes.length ? Math.max(...unitTimes) : lrt;
    const adeq = computeSampleAdequacy(unitTimes, confPct, precPct);
    ops[op.id] = {
      operationId: op.id, n: unitTimes.length, lrt, anchor: l.anchor, clusterSize: l.clusterSize,
      lowRepeatability: l.lowRepeatability && !effectiveOverride, manualOverride: effectiveOverride,
      mean: m, median: med, min: minVal, max: maxVal,
      std: stdDev(unitTimes), cv: unitTimes.length && m > 0 ? (stdDev(unitTimes) / m) * 100 : 0,
      meanExcess: unitTimes.length ? mean(stats.map(s => s.delta)) : 0,
      maxSpread: unitTimes.length ? Math.max(0, Math.max(...unitTimes) - lrt) : 0,
      requiredN: adeq.requiredN, achievedErrorPct: adeq.achievedErrorPct, sampleSufficient: adeq.sampleSufficient, outlierIds,
      maskedObsCount: stats.filter(s => s.maskedOnce).length,
      obs: stats,
    };
    if (op.kaizenNote) kaizen.push({ operationId: op.id, note: op.kaizenNote, mudaNames: op.defaultMudaTagIds.map(tagName), lostSec: ops[op.id]!.meanExcess });
  }

  const rows = [...lossByTag.entries()].map(([key, lostSec]) => ({ key, name: tagName(key), lostSec, unexplained: false }));
  if (unexplainedLost > 0) rows.push({ key: '__unexplained', name: 'Unexplained Variation', lostSec: unexplainedLost, unexplained: true });
  rows.sort((a, b) => b.lostSec - a.lostSec || a.name.localeCompare(b.name));
  const sum = rows.reduce((s, r) => s + r.lostSec, 0); let cum = 0;
  const pareto: ParetoRow[] = rows.map(r => { cum += r.lostSec; return { ...r, pct: sum > 0 ? (r.lostSec / sum) * 100 : 0, cumPct: sum > 0 ? (cum / sum) * 100 : 0 }; });
  kaizen.sort((a, b) => b.lostSec - a.lostSec);
  return { taktSec, ops, offCycle, pareto, totalLostSec: totalLost, unexplainedLostSec: unexplainedLost, unexplainedCount, kaizen };
}

/** Build intra-study list of previously declared Mudas (tag + cause/note + optional duration) for 1-click reuse. */
export function getDeclaredMudaPresets(project: Project): DeclaredMudaPreset[] {
  const map = new Map<string, DeclaredMudaPreset>();
  for (const o of project.observations) {
    if (!o.mudaTagIds.length) continue;
    const note = (o.kaizenNote ?? "").trim();
    for (const mid of o.mudaTagIds) {
      const tag = project.mudaTags.find(t => t.id === mid);
      const rawDur = o.mudaDurations?.[mid];
      const d = typeof rawDur === 'number' && Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur * 10) / 10 : undefined;
      const key = `${mid}|${note.toLowerCase()}|${d ?? ''}`;
      const existing = map.get(key);
      if (existing) { existing.count += 1; continue; }
      map.set(key, {
        key, mudaTagId: mid, tagName: tag?.name ?? mid, color: tag?.color ?? '#f43f5e',
        note, ...(d !== undefined ? { durationSec: d } : {}), count: 1,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.tagName.localeCompare(b.tagName) || a.note.localeCompare(b.note));
}

/** Most frequent value of a list; ties broken by first occurrence order in `prefer` then list order. */
export function mode<T extends string>(vals: (T | undefined)[], prefer?: T): T | undefined {
  const c = new Map<T, number>();
  for (const v of vals) if (v) c.set(v, (c.get(v) ?? 0) + 1);
  let best: T | undefined; let bc = 0;
  for (const [k, n] of c) if (n > bc || (n === bc && k === prefer)) { best = k; bc = n; }
  return best;
}

export function primaryOperator(project: Project, op: Operation): string | undefined {
  const obs = project.observations.filter(o => o.operationId === op.id && !o.excluded);
  return mode(obs.map(o => o.operatorId), op.defaultOperatorId) ?? op.defaultOperatorId;
}
export function primaryStation(project: Project, op: Operation): string | undefined {
  const obs = project.observations.filter(o => o.operationId === op.id && !o.excluded);
  return mode(obs.map(o => o.stationId), op.defaultStationId) ?? op.defaultStationId;
}
