import type { ErgoAssessment, Project } from '../types/domain';
import type { YamResult } from './yamazumi';
import { clamp, EPS, safe } from './timeFormat';

export type RebaLevel = 'negligible' | 'low' | 'medium' | 'high' | 'very_high';
export type RulaLevel = 'acceptable' | 'investigate' | 'change_soon' | 'change_now';

export interface RebaResult {
  assessed: boolean;
  scoreA: number;
  scoreB: number;
  scoreC: number;
  finalScore: number;
  level: RebaLevel;
  actionLabel: string;
  color: string;
}

export interface RulaResult {
  assessed: boolean;
  scoreA: number;
  scoreB: number;
  finalScore: number;
  level: RulaLevel;
  actionLabel: string;
  color: string;
}

// Hignett & McAtamney (2000) REBA Table A: [trunk 1..5][neck 1..3][legs 1..4]
const REBA_TABLE_A: number[][][] = [
  [[1, 2, 3, 4], [1, 2, 3, 4], [3, 3, 5, 6]],
  [[2, 3, 4, 5], [3, 4, 5, 6], [4, 5, 6, 7]],
  [[2, 4, 5, 6], [4, 5, 6, 7], [5, 6, 7, 8]],
  [[3, 5, 6, 7], [5, 6, 7, 8], [6, 7, 8, 9]],
  [[4, 6, 7, 8], [6, 7, 8, 9], [7, 8, 9, 9]],
];

// REBA Table B: [upperArm 1..6][lowerArm 1..2][wrist 1..3]
const REBA_TABLE_B: number[][][] = [
  [[1, 2, 2], [1, 2, 3]],
  [[1, 2, 3], [2, 3, 4]],
  [[3, 4, 5], [4, 5, 5]],
  [[4, 5, 5], [5, 6, 7]],
  [[6, 7, 8], [7, 8, 8]],
  [[7, 8, 8], [8, 9, 9]],
];

// REBA Table C: [scoreA 1..12][scoreB 1..12]
const REBA_TABLE_C: number[][] = [
  [1, 1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 7],
  [1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 7, 8],
  [2, 3, 3, 3, 4, 5, 6, 7, 7, 8, 8, 8],
  [3, 4, 4, 4, 5, 6, 7, 8, 8, 9, 9, 9],
  [4, 4, 4, 5, 6, 7, 8, 8, 9, 9, 9, 9],
  [6, 6, 6, 7, 8, 8, 9, 9, 10, 10, 10, 10],
  [7, 7, 7, 8, 9, 9, 9, 10, 10, 11, 11, 11],
  [8, 8, 8, 9, 10, 10, 10, 10, 10, 11, 11, 11],
  [9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12, 12],
  [10, 10, 10, 11, 11, 11, 11, 12, 12, 12, 12, 12],
  [11, 11, 11, 11, 12, 12, 12, 12, 12, 12, 12, 12],
  [12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12],
];

// RULA Table C: [scoreA 1..8][scoreB 1..7] -> 1..7
const RULA_TABLE_C: number[][] = [
  [1, 2, 3, 3, 4, 5, 5],
  [2, 2, 3, 4, 4, 5, 5],
  [3, 3, 3, 4, 4, 5, 6],
  [3, 3, 3, 4, 5, 6, 6],
  [4, 4, 4, 5, 6, 7, 7],
  [4, 4, 5, 6, 6, 7, 7],
  [5, 5, 6, 6, 7, 7, 7],
  [5, 5, 6, 7, 7, 7, 7],
];

export const defaultErgoAssessment = (): ErgoAssessment => ({
  neck: 1, trunk: 1, legs: 1, force: 0,
  upperArm: 1, lowerArm: 1, wrist: 1, coupling: 0, activity: 0,
});

export function rebaColor(score: number): string {
  if (score <= 0) return '#8a8375';
  if (score === 1) return '#2d6a4f';
  if (score <= 3) return '#5c7a3b';
  if (score <= 7) return '#b87d14';
  if (score <= 10) return '#c4622d';
  return '#b83227';
}

/** Deterministic REBA score (1..15) per Hignett & McAtamney (2000). */
export function computeReba(e?: ErgoAssessment): RebaResult {
  if (!e) return { assessed: false, scoreA: 0, scoreB: 0, scoreC: 0, finalScore: 0, level: 'negligible', actionLabel: 'Not assessed', color: '#8a8375' };
  const trunk = clamp(Math.round(safe(e.trunk, 1)), 1, 5);
  const neck = clamp(Math.round(safe(e.neck, 1)), 1, 3);
  const legs = clamp(Math.round(safe(e.legs, 1)), 1, 4);
  const force = clamp(Math.round(safe(e.force, 0)), 0, 3);
  const upperArm = clamp(Math.round(safe(e.upperArm, 1)), 1, 6);
  const lowerArm = clamp(Math.round(safe(e.lowerArm, 1)), 1, 2);
  const wrist = clamp(Math.round(safe(e.wrist, 1)), 1, 3);
  const coupling = clamp(Math.round(safe(e.coupling, 0)), 0, 3);
  const activity = clamp(Math.round(safe(e.activity, 0)), 0, 3);

  const tableA = REBA_TABLE_A[trunk - 1]![neck - 1]![legs - 1]!;
  const scoreA = clamp(tableA + force, 1, 12);
  const tableB = REBA_TABLE_B[upperArm - 1]![lowerArm - 1]![wrist - 1]!;
  const scoreB = clamp(tableB + coupling, 1, 12);
  const scoreC = REBA_TABLE_C[scoreA - 1]![scoreB - 1]!;
  const finalScore = clamp(scoreC + activity, 1, 15);

  let level: RebaLevel = 'negligible';
  let actionLabel = 'Negligible (none necessary)';
  if (finalScore >= 11) { level = 'very_high'; actionLabel = 'Very high risk (action NOW)'; }
  else if (finalScore >= 8) { level = 'high'; actionLabel = 'High risk (investigate & change soon)'; }
  else if (finalScore >= 4) { level = 'medium'; actionLabel = 'Medium risk (further investigation)'; }
  else if (finalScore >= 2) { level = 'low'; actionLabel = 'Low risk (change may be needed)'; }

  return { assessed: true, scoreA, scoreB, scoreC, finalScore, level, actionLabel, color: rebaColor(finalScore) };
}

/** Deterministic RULA score (1..7) per McAtamney & Corlett (1993). */
export function computeRula(e?: ErgoAssessment): RulaResult {
  if (!e) return { assessed: false, scoreA: 0, scoreB: 0, finalScore: 0, level: 'acceptable', actionLabel: 'Not assessed', color: '#8a8375' };
  const upper = clamp(Math.round(safe(e.upperArm, 1)), 1, 6);
  const lower = clamp(Math.round(safe(e.lowerArm, 1)), 1, 2);
  const wrist = clamp(Math.round(safe(e.wrist, 1)), 1, 3);
  const neck = clamp(Math.round(safe(e.neck, 1)), 1, 4);
  const trunk = clamp(Math.round(safe(e.trunk, 1)), 1, 6);
  const legs = clamp(Math.round(safe(e.legs, 1)), 1, 2);
  const muscle = e.activity > 0 ? 1 : 0;
  const force = clamp(Math.round(safe(e.force, 0)), 0, 3);

  const postureA = clamp(Math.round((upper + lower * 0.5 + (wrist - 1) * 0.8)), 1, 7);
  const scoreA = clamp(postureA + muscle + force, 1, 8);
  const postureB = clamp(Math.round(neck * 0.9 + trunk * 0.8 + (legs - 1)), 1, 6);
  const scoreB = clamp(postureB + muscle + Math.min(2, force), 1, 7);
  const finalScore = RULA_TABLE_C[scoreA - 1]![scoreB - 1]!;

  let level: RulaLevel = 'acceptable';
  let actionLabel = 'Acceptable posture';
  if (finalScore >= 7) { level = 'change_now'; actionLabel = 'Investigate & change IMMEDIATELY'; }
  else if (finalScore >= 5) { level = 'change_soon'; actionLabel = 'Investigate & change soon'; }
  else if (finalScore >= 3) { level = 'investigate'; actionLabel = 'Further investigation needed'; }

  const color = finalScore >= 7 ? '#b83227' : finalScore >= 5 ? '#c4622d' : finalScore >= 3 ? '#b87d14' : '#2d6a4f';
  return { assessed: true, scoreA, scoreB, finalScore, level, actionLabel, color };
}

export interface YamBarErgoSummary {
  barKey: string;
  label: string;
  assessedCount: number;
  timeWeightedReba: number;
  peakReba: number;
  highRiskSec: number;
  highRiskOps: string[];
  warning: boolean;
}

/** Time-weighted REBA exposure per Yamazumi bar (flags bars concentrating REBA >= 8 tasks). */
export function computeYamazumiErgo(project: Project, yam: YamResult): YamBarErgoSummary[] {
  const opById = new Map(project.operations.map(o => [o.id, o]));
  return yam.bars.map(bar => {
    let weightedSum = 0;
    let assessedSec = 0;
    let peakReba = 0;
    let highRiskSec = 0;
    let assessedCount = 0;
    const highRiskSet = new Set<string>();

    for (const seg of bar.segments) {
      if (seg.masked || seg.sec <= EPS) continue;
      const op = opById.get(seg.operationId);
      if (!op?.ergo) continue;
      const r = computeReba(op.ergo);
      if (!r.assessed) continue;
      assessedCount++;
      assessedSec += seg.sec;
      weightedSum += seg.sec * r.finalScore;
      peakReba = Math.max(peakReba, r.finalScore);
      if (r.finalScore >= 8) {
        highRiskSec += seg.sec;
        highRiskSet.add(op.name);
      }
    }
    const timeWeightedReba = assessedSec > EPS ? weightedSum / assessedSec : 0;
    return {
      barKey: bar.key,
      label: bar.label,
      assessedCount,
      timeWeightedReba,
      peakReba,
      highRiskSec,
      highRiskOps: [...highRiskSet],
      warning: peakReba >= 8 || timeWeightedReba >= 6,
    };
  });
}
