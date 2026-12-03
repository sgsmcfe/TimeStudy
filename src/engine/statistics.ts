import type { Category, LrtConfig, MethodologyConfig, Observation, Operation, Project, FrequencyConfig } from '../types/domain';
import { EPS, safe } from './timeFormat';
import { computeTakt } from './capacity';

/** Multiplier applied to manual operations: (Rating / 100) × (1 + PFD / 100). Equals 1.0 by default. */
export function manualStandardFactor(m?: MethodologyConfig): number {
  const rating = m && Number.isFinite(m.performanceRatingPct) ? Math.max(0.1, m.performanceRatingPct / 100) : 1;
  const pfd = m && Number.isFinite(m.pfdAllowancePct) ? Math.max(0, m.pfdAllowancePct / 100) : 0;
  return rating * (1 + pfd);
}

/** Standardize a duration: applies Performance Rating & PFD allowance to manual ops only (never to MACHINE). */
export function standardizeManualSec(sec: number, category: Category, m?: MethodologyConfig): number {
  const s = Math.max(0, safe(sec));
  if (category === 'MACHINE') return s;
  return s * manualStandardFactor(m);
}

/** Pick the configured reference time (LRT / Mean / Median / Min) for an operation and apply Rating & PFD if manual. */
export function referenceBaseSec(st: OpStats | undefined, op: Pick<Operation, 'category'>, m?: MethodologyConfig): number {
  if (!st) return 0;
  const basis = m?.referenceBasis ?? 'lrt';
  const raw = basis === 'mean' ? st.mean : basis === 'median' ? st.median : basis === 'min' ? st.min : st.lrt;
  return standardizeManualSec(raw, op.category, m);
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

export interface ObsStat { id: string; unitSec: number; rawSec: number; delta: number; unexplained: boolean; mudaTagIds: string[]; operatorId: string; startSec: number; videoId: string; }
export interface OpStats {
  operationId: string; n: number; lrt: number; anchor: number; clusterSize: number; lowRepeatability: boolean; manualOverride: boolean;
  mean: number; median: number; min: number; max: number; std: number; cv: number; meanExcess: number; maxSpread: number; obs: ObsStat[];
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
      const notes = segs.map(x => x.kaizenNote.trim()).filter(Boolean);
      out.push({
        ...first,
        endSec: first.startSec + totalRaw,
        batchSize,
        mudaTagIds,
        ...(mudaDurations ? { mudaDurations } : {}),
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
      offCycle[op.id] = { operationId: op.id, rawSec: raw, unitSec: offCycleUnitSec(raw, op.frequencyConfig, taktSec), source, n: obs.length, occurrencesPerPiece: offCycleOccurrencesPerPiece(op.frequencyConfig, taktSec) };
      if (op.kaizenNote) kaizen.push({ operationId: op.id, note: op.kaizenNote, mudaNames: op.defaultMudaTagIds.map(tagName), lostSec: 0 });
      continue;
    }
    const unitTimes = obs.map(o => unitTime(rawDuration(o), o.batchSize));
    const l = computeLrt(unitTimes, project.lrt);
    const override = op.manualLrtOverrideSec !== undefined && Number.isFinite(op.manualLrtOverrideSec) && op.manualLrtOverrideSec >= 0;
    const lrt = override ? op.manualLrtOverrideSec! : l.lrt;
    const thr = lrt * (1 + Math.max(0, safe(project.lrt.variationThresholdPct)) / 100);
    const stats: ObsStat[] = obs.map((o, i) => {
      const u = unitTimes[i]!; const delta = Math.max(0, u - lrt);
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
      return { id: o.id, unitSec: u, rawSec: raw, delta, unexplained, mudaTagIds: o.mudaTagIds, operatorId: o.operatorId, startSec: o.startSec, videoId: o.videoId };
    });
    const m = mean(unitTimes);
    ops[op.id] = {
      operationId: op.id, n: unitTimes.length, lrt, anchor: l.anchor, clusterSize: l.clusterSize,
      lowRepeatability: l.lowRepeatability && !override, manualOverride: override,
      mean: m, median: median(unitTimes), min: unitTimes.length ? Math.min(...unitTimes) : 0, max: unitTimes.length ? Math.max(...unitTimes) : 0,
      std: stdDev(unitTimes), cv: m > 0 ? (stdDev(unitTimes) / m) * 100 : 0,
      meanExcess: unitTimes.length ? mean(stats.map(s => s.delta)) : 0,
      maxSpread: unitTimes.length ? Math.max(0, Math.max(...unitTimes) - lrt) : 0, obs: stats,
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
