import type { ReactNode } from 'react';
import type { YamBar } from '../../engine/yamazumi';
import type { ParetoRow, OpStats } from '../../engine/statistics';
import { CAT_COLOR } from '../common';

const niceMax = (v: number) => {
  if (!(v > 0)) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};
const ticks = (max: number, n = 5) => Array.from({ length: n + 1 }, (_, i) => (max / n) * i);
const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function YamazumiChart({ bars, taktSec, targetSec, fmt, onDropOp, onClickSeg, opName, highlightKey, ergoColors, id }: {
  bars: YamBar[]; taktSec: number; targetSec?: number; fmt: (s: number) => string;
  onDropOp?: (opId: string, barKey: string) => void; onClickSeg?: (opId: string) => void; opName: (id: string) => string; highlightKey?: string; ergoColors?: Record<string, string>; id?: string;
}) {
  const W = 900; const H = 420; const m = { l: 56, r: 20, t: 24, b: 70 };
  const max = niceMax(Math.max(taktSec, ...bars.map(b => Math.max(b.total, b.variantMaxTotal ?? 0)), 1) * 1.1);
  const iw = W - m.l - m.r; const ih = H - m.t - m.b;
  const bw = bars.length ? Math.min(90, (iw / bars.length) * 0.62) : 40;
  const y = (v: number) => m.t + ih - (v / max) * ih;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} id={id} role="img" aria-label="Yamazumi chart"
      onMouseUp={e => { delete (e.currentTarget as SVGSVGElement & { __drag?: { opId: string; fromBar: string } }).__drag; }}
      onMouseLeave={e => { delete (e.currentTarget as SVGSVGElement & { __drag?: { opId: string; fromBar: string } }).__drag; }}>
      {ticks(max).map(t => <g key={t}><line className="grid" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{fmt(t)}</text></g>)}
      <line className="axis" x1={m.l} x2={W - m.r} y1={y(0)} y2={y(0)} />
      {bars.map((b, i) => {
        const cx = m.l + (iw / bars.length) * (i + 0.5); const x = cx - bw / 2;
        let acc = 0;
        const segs: ReactNode[] = b.segments.filter(s => !s.masked).map((s, j) => {
          const y0 = y(acc + s.sec); const h = (s.sec / max) * ih; acc += s.sec;
          return (
            <rect key={j} x={x} y={y0} width={bw} height={Math.max(0, h)} fill={ergoColors?.[s.operationId] ?? CAT_COLOR[s.category]}
              stroke={s.shared ? 'var(--text)' : 'var(--panel)'} strokeWidth={s.shared ? 1.6 : 0.8} strokeDasharray={s.shared ? '4 2' : undefined}
              className="yam-bar" data-op={s.operationId}
              onMouseDown={e => { if (onDropOp) { (e.currentTarget.ownerSVGElement as SVGSVGElement & { __drag?: { opId: string; fromBar: string } }).__drag = { opId: s.operationId, fromBar: b.key }; } }}
              onClick={() => onClickSeg?.(s.operationId)}>
              <title>{`${s.label ?? opName(s.operationId)} — ${fmt(s.sec)}${s.shared ? ' · ⇄ Shared Baton Zone' : ''}`}</title>
            </rect>
          );
        });
        const varH = (b.variation / max) * ih;
        const wx = x + bw + 5;
        const hasWhisker = b.variantMinTotal !== undefined && b.variantMaxTotal !== undefined && b.variantMaxTotal > b.variantMinTotal + 0.05;
        return (
          <g key={b.key} data-bar={b.key}
            onMouseUp={e => {
              const svg = e.currentTarget.ownerSVGElement as SVGSVGElement & { __drag?: { opId: string; fromBar: string } };
              if (svg.__drag && onDropOp && svg.__drag.fromBar !== b.key) { onDropOp(svg.__drag.opId, b.key); }
              delete svg.__drag;
            }}>
            <rect x={cx - (iw / bars.length) / 2} y={m.t} width={iw / bars.length} height={ih} fill={highlightKey === b.key ? 'color-mix(in srgb, var(--muda) 10%, transparent)' : 'transparent'} />
            {segs}
            {b.variation > 0 ? <rect x={x} y={y(acc + b.variation)} width={bw} height={varH} fill="url(#hatch)" stroke="var(--muda)" strokeDasharray="3 2"><title>{`Variation — ${fmt(b.variation)}`}</title></rect> : null}
            {hasWhisker ? (
              <g className="yam-whisker">
                <line x1={wx} x2={wx} y1={y(b.variantMaxTotal!)} y2={y(b.variantMinTotal!)} stroke="var(--text)" strokeWidth={1.6} />
                <line x1={wx - 4} x2={wx + 4} y1={y(b.variantMaxTotal!)} y2={y(b.variantMaxTotal!)} stroke="var(--text)" strokeWidth={1.6} />
                <line x1={wx - 4} x2={wx + 4} y1={y(b.variantMinTotal!)} y2={y(b.variantMinTotal!)} stroke="var(--text)" strokeWidth={1.6} />
                <title>{`Mixed-Model range: ${fmt(b.variantMinTotal!)} – ${fmt(b.variantMaxTotal!)}${b.peakVariantCode ? ` (Peak: ${b.peakVariantCode})` : ''}`}</title>
              </g>
            ) : null}
            <text x={cx} y={y(b.total) - 6} textAnchor="middle" style={{ fontWeight: 700, fill: b.total > taktSec && taktSec > 0 ? 'var(--bad)' : 'var(--text)' }}>{fmt(b.total)}</text>
            <text x={cx} y={H - m.b + 16} textAnchor="middle">{trunc(b.label, 18)}</text>
            {b.kind !== 'normal' ? <text x={cx} y={H - m.b + 31} textAnchor="middle" style={{ fontSize: 11.5 }}>{b.kind === 'virtual' ? '(future)' : '(support)'}</text> : null}
          </g>
        );
      })}
      <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="color-mix(in srgb, var(--muda) 18%, transparent)" /><line x1="0" y1="0" x2="0" y2="6" stroke="var(--muda)" strokeWidth="2" /></pattern></defs>
      {taktSec > 0 ? <g><line x1={m.l} x2={W - m.r} y1={y(taktSec)} y2={y(taktSec)} stroke="var(--takt)" strokeWidth={2} strokeDasharray="8 4" /><text x={W - m.r} y={y(taktSec) - 5} textAnchor="end" style={{ fill: 'var(--takt)', fontWeight: 700 }}>Takt {fmt(taktSec)}</text></g> : null}
      {targetSec && targetSec > 0 ? <g><line x1={m.l} x2={W - m.r} y1={y(targetSec)} y2={y(targetSec)} stroke="var(--warn)" strokeWidth={1.5} strokeDasharray="2 3" /><text x={m.l + 4} y={y(targetSec) - 4} style={{ fill: 'var(--warn)' }}>Target {fmt(targetSec)}</text></g> : null}
    </svg>
  );
}

export function ParetoChart({ rows, fmt, id }: { rows: ParetoRow[]; fmt: (s: number) => string; id?: string }) {
  const W = 700; const H = 300; const m = { l: 56, r: 44, t: 16, b: 70 };
  const iw = W - m.l - m.r; const ih = H - m.t - m.b;
  const max = niceMax(Math.max(1, ...rows.map(r => r.lostSec)));
  const bw = rows.length ? (iw / rows.length) * 0.7 : 0;
  const y = (v: number) => m.t + ih - (v / max) * ih; const yp = (p: number) => m.t + ih - (p / 100) * ih;
  const pts = rows.map((r, i) => `${m.l + (iw / rows.length) * (i + 0.5)},${yp(r.cumPct)}`).join(' ');
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} id={id} role="img" aria-label="Muda Pareto">
      {ticks(max, 4).map(t => <g key={t}><line className="grid" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{fmt(t)}</text></g>)}
      {[0, 50, 80, 100].map(p => <text key={p} x={W - m.r + 6} y={yp(p) + 4}>{p}%</text>)}
      <line x1={m.l} x2={W - m.r} y1={yp(80)} y2={yp(80)} stroke="var(--warn)" strokeDasharray="4 3" />
      {rows.map((r, i) => {
        const cx = m.l + (iw / rows.length) * (i + 0.5);
        return <g key={r.key}><rect x={cx - bw / 2} y={y(r.lostSec)} width={bw} height={(r.lostSec / max) * ih} fill={r.unexplained ? 'var(--text-3)' : 'var(--muda)'}><title>{`${r.name}: ${fmt(r.lostSec)} (${r.pct.toFixed(1)}%)`}</title></rect>
          <text x={cx} y={H - m.b + 14} textAnchor="middle">{trunc(r.name, 14)}</text></g>;
      })}
      {rows.length ? <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth={2} /> : <text x={W / 2} y={H / 2} textAnchor="middle">No lost time recorded</text>}
    </svg>
  );
}

/** Dot plot of every observation per operation vs its LRT (variation chart). */
export function DispersionChart({ ops, opName, fmt, onPick, id }: { ops: OpStats[]; opName: (id: string) => string; fmt: (s: number) => string; onPick?: (obsId: string, opId: string) => void; id?: string }) {
  const rowH = 26; const W = 900; const m = { l: 200, r: 30, t: 20, b: 30 };
  const H = m.t + m.b + Math.max(1, ops.length) * rowH;
  const max = niceMax(Math.max(1, ...ops.map(o => o.max)) * 1.05);
  const iw = W - m.l - m.r; const x = (v: number) => m.l + (v / max) * iw;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} id={id} role="img" aria-label="Variation dispersion">
      {ticks(max, 6).map(t => <g key={t}><line className="grid" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{fmt(t)}</text></g>)}
      {ops.map((o, i) => {
        const cy = m.t + i * rowH + rowH / 2;
        return (
          <g key={o.operationId}>
            <text x={m.l - 8} y={cy + 4} textAnchor="end">{trunc(opName(o.operationId), 30)}</text>
            <line x1={x(o.min)} x2={x(o.max)} y1={cy} y2={cy} stroke="var(--border-strong)" strokeWidth={6} strokeLinecap="round" />
            <line x1={x(o.lrt)} x2={x(o.lrt)} y1={cy - 9} y2={cy + 9} stroke="var(--va)" strokeWidth={3}><title>{`LRT ${fmt(o.lrt)}`}</title></line>
            {o.obs.map(s => (
              <circle key={s.id} cx={x(s.unitSec)} cy={cy} r={5} fill={s.mudaTagIds.length ? 'var(--muda)' : s.unexplained ? 'var(--warn)' : 'var(--accent)'} stroke="var(--panel)" strokeWidth={1.2}
                style={{ cursor: onPick ? 'pointer' : undefined }} onClick={() => onPick?.(s.id, o.operationId)}>
                <title>{`${fmt(s.unitSec)} (Δ ${fmt(s.delta)})${s.mudaTagIds.length ? ' · Muda tagged' : s.unexplained ? ' · UNEXPLAINED' : ''}`}</title>
              </circle>
            ))}
          </g>
        );
      })}
      {!ops.length ? <text x={W / 2} y={H / 2} textAnchor="middle">No observations yet</text> : null}
    </svg>
  );
}

export interface GBar { id?: string; start: number; end: number; color: string; label: string; dashed?: boolean; row?: number; onClick?: () => void; }
export interface GLane { key: string; label: string; bars: GBar[]; rows?: number; suffix?: string; }
export function GanttChart({ lanes, from, to, fmt, refLine, refLabel, onMoveBar, id }: {
  lanes: GLane[]; from: number; to: number; fmt: (s: number) => string; refLine?: number; refLabel?: string;
  onMoveBar?: (barId: string, newStartSec: number) => void; id?: string;
}) {
  const W = 1000; const m = { l: 190, r: 70, t: 24, b: 28 }; const rowH = 20;
  const heights = lanes.map(l => Math.max(1, l.rows ?? 1) * rowH + 8);
  const H = m.t + m.b + heights.reduce((s, h) => s + h, 0);
  const span = Math.max(1e-6, to - from); const iw = W - m.l - m.r;
  const x = (v: number) => m.l + ((v - from) / span) * iw;
  let yAcc = m.t;
  const step = niceMax(span / 8) / (niceMax(span / 8) / (span / 8) > 1.6 ? 2 : 1);
  const tk: number[] = []; for (let t = Math.ceil(from / step) * step; t <= to + 1e-9; t += step) tk.push(t);
  type DragState = { id: string; x0: number; s0: number; moved: boolean; pxPerSec: number };
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} id={id} role="img" aria-label="Gantt chart" style={{ userSelect: onMoveBar ? 'none' : undefined }}
      onPointerMove={e => {
        const svg = e.currentTarget as SVGSVGElement & { __gdrag?: DragState };
        const d = svg.__gdrag;
        if (!d || !onMoveBar) return;
        const dx = e.clientX - d.x0;
        if (Math.abs(dx) > 3) d.moved = true;
        if (d.moved) onMoveBar(d.id, Math.max(0, d.s0 + dx / d.pxPerSec));
      }}
      onPointerUp={e => {
        const svg = e.currentTarget as SVGSVGElement & { __gdrag?: DragState };
        if (svg.__gdrag?.moved) (svg as SVGSVGElement & { __suppressClickUntil?: number }).__suppressClickUntil = Date.now() + 120;
        delete svg.__gdrag;
      }}
      onPointerLeave={e => { delete (e.currentTarget as SVGSVGElement & { __gdrag?: DragState }).__gdrag; }}>
      {tk.map(t => <g key={t}><line className="grid" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{fmt(t)}</text></g>)}
      {lanes.map((l, i) => {
        const y0 = yAcc; yAcc += heights[i]!;
        return (
          <g key={l.key}>
            <rect x={0} y={y0} width={W} height={heights[i]} fill={i % 2 ? 'var(--zebra)' : 'transparent'} opacity={1} />
            <text x={m.l - 8} y={y0 + heights[i]! / 2 + 4} textAnchor="end">{trunc(l.label, 28)}</text>
            {l.suffix ? <text x={W - m.r + 6} y={y0 + heights[i]! / 2 + 4}>{l.suffix}</text> : null}
            {l.bars.map((b, j) => {
              const bx = x(Math.max(from, b.start)); const bwid = Math.max(2, x(Math.min(to, b.end)) - bx);
              if (b.end < from || b.start > to) return null;
              return <rect key={b.id ?? j} data-gantt-bar={b.id} x={bx} y={y0 + 4 + (b.row ?? 0) * rowH} width={bwid} height={rowH - 4} rx={3} fill={b.color} opacity={b.dashed ? 0.72 : 1}
                stroke={b.dashed ? 'var(--text)' : 'rgba(20,19,17,.28)'} strokeDasharray={b.dashed ? '4 2' : undefined}
                style={{ cursor: onMoveBar && b.id ? 'grab' : b.onClick ? 'pointer' : undefined }}
                onPointerDown={e => {
                  if (!onMoveBar || !b.id) return;
                  const svg = e.currentTarget.ownerSVGElement as SVGSVGElement & { __gdrag?: DragState };
                  const rect = svg.getBoundingClientRect();
                  const pxPerSec = ((iw / W) * rect.width) / span;
                  if (pxPerSec > 0) {
                    svg.__gdrag = { id: b.id, x0: e.clientX, s0: b.start, moved: false, pxPerSec };
                    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
                  }
                }}
                onClick={e => {
                  const svg = e.currentTarget.ownerSVGElement as SVGSVGElement & { __suppressClickUntil?: number };
                  if (svg.__suppressClickUntil && Date.now() < svg.__suppressClickUntil) return;
                  b.onClick?.();
                }}><title>{`${b.label}: ${fmt(b.start)} → ${fmt(b.end)} (${fmt(b.end - b.start)})`}</title></rect>;
            })}
          </g>
        );
      })}
      {refLine !== undefined && refLine > from && refLine <= to + 1e-9 ? <g><line x1={x(refLine)} x2={x(refLine)} y1={m.t - 6} y2={H - m.b} stroke="var(--takt)" strokeWidth={2} strokeDasharray="6 3" /><text x={x(refLine)} y={m.t - 9} textAnchor="middle" style={{ fill: 'var(--takt)', fontWeight: 700 }}>{refLabel}</text></g> : null}
      {!lanes.length ? <text x={W / 2} y={H / 2 + 10} textAnchor="middle">No data</text> : null}
    </svg>
  );
}
