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

export function formatTime(sec: number, unit: TimeUnit = 'sec', decimals = 1): string {
  if (!Number.isFinite(sec)) return '—';
  if (unit === 'cmin') return `${round(secToCmin(sec), decimals).toFixed(decimals)} cmin`;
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
