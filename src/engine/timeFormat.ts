import type { TimeUnit } from '../types/domain';
export const EPS = 1e-9;
/** Convert any non-finite number to a fallback. */
export const safe = (n: unknown, fallback = 0): number => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** Round half away from zero to given decimals, with epsilon compensation (so 1.005 -> 1.01). */
export function round(n: number, decimals = 1): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** decimals;
  return Math.sign(n) * Math.round((Math.abs(n) + EPS) * f) / f;
}
/** 1 cmin = 1/100 minute = 0.6 s */
export const secToCmin = (s: number) => s / 0.6;
export const cminToSec = (c: number) => c * 0.6;
/** 1 TMU (Time Measurement Unit) = 0.0006 min = 0.036 s (100,000 TMU = 1 h) */
export const secToTmu = (s: number) => s / 0.036;
export const tmuToSec = (t: number) => t * 0.036;

export function formatTime(sec: number, unit: TimeUnit = 'sec', decimals = 1): string {
  if (!Number.isFinite(sec)) return '—';
  if (unit === 'cmin') return `${round(secToCmin(sec), decimals).toFixed(decimals)} cmin`;
  if (unit === 'tmu') return `${round(secToTmu(sec), decimals).toFixed(decimals)} TMU`;
  if (unit === 'mmss') {
    const neg = sec < 0; const abs = Math.abs(sec);
    let m = Math.floor(abs / 60); let s = round(abs - m * 60, decimals);
    if (s >= 60) { m += 1; s = 0; }
    const sStr = s.toFixed(decimals).padStart(decimals ? 3 + decimals : 2, '0');
    return `${neg ? '-' : ''}${String(m).padStart(2, '0')}:${sStr}`;
  }
  return `${round(sec, decimals).toFixed(decimals)} s`;
}
/** Timecode for the video scrubber: mm:ss.t */
export const timecode = (sec: number) => formatTime(Math.max(0, safe(sec)), 'mmss', 1);
export const fmtInt = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');

export interface MostParseResult {
  valid: boolean;
  tmu: number;
  sec: number;
  tokens: { symbol: string; index: number; mult: number }[];
}

/**
 * Parse a Basic MOST sequence (e.g. "A1 B0 G1 A1 B0 P3 A0" or "(A1 B0 P1)*2 F6").
 * Every index unit equals 10 TMU (0.36 s). Pure and deterministic.
 */
export function parseBasicMost(code: string): MostParseResult {
  const s = (code || '').trim().toUpperCase();
  if (!s) return { valid: false, tmu: 0, sec: 0, tokens: [] };
  const expanded = s.replace(/\(([^()]+)\)\s*\*\s*(\d+)/g, (_, inner: string, rep: string) => {
    const k = Math.min(100, Math.max(1, parseInt(rep, 10) || 1));
    return Array.from({ length: k }, () => inner).join(' ');
  });
  const tokens: { symbol: string; index: number; mult: number }[] = [];
  const re = /\b([ABGMXIPTWKFSU])\s*(\d+)(?:\s*\*\s*(\d+))?\b/g;
  let m: RegExpExecArray | null;
  let totalIndex = 0;
  while ((m = re.exec(expanded)) !== null) {
    const symbol = m[1]!;
    const index = Math.max(0, parseInt(m[2]!, 10) || 0);
    const mult = m[3] ? Math.max(1, parseInt(m[3], 10) || 1) : 1;
    tokens.push({ symbol, index, mult });
    totalIndex += index * mult;
  }
  const tmu = totalIndex * 10;
  return { valid: tokens.length > 0, tmu, sec: tmuToSec(tmu), tokens };
}
