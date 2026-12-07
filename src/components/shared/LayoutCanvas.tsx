import { useRef, type ReactNode } from 'react';
import { useStudy } from '../../state/StudyContext';
import { upsertBlock } from '../../state/actions';
import { ChartFrame } from '../common';
import type { AccessSide, LayoutBlock } from '../../types/domain';

export const CELL_PX = 14;

const ACCESS_MARKER: Record<AccessSide, (b: LayoutBlock) => { x: number; y: number }> = {
  top: b => ({ x: (b.x + b.width / 2) * CELL_PX, y: b.y * CELL_PX + 2 }),
  bottom: b => ({ x: (b.x + b.width / 2) * CELL_PX, y: (b.y + b.height) * CELL_PX - 2 }),
  left: b => ({ x: b.x * CELL_PX + 2, y: (b.y + b.height / 2) * CELL_PX }),
  right: b => ({ x: (b.x + b.width) * CELL_PX - 2, y: (b.y + b.height / 2) * CELL_PX }),
  center: b => ({ x: (b.x + b.width / 2) * CELL_PX, y: (b.y + b.height / 2) * CELL_PX }),
};

export interface LayoutCanvasProps {
  editable: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  svgId?: string;
  frameName?: string;
  overlay?: ReactNode;
}

export function LayoutCanvas({
  editable,
  selectedId = null,
  onSelect,
  svgId = 'chart-layout',
  frameName = 'shopfloor-layout',
  overlay,
}: LayoutCanvasProps) {
  const { project, store } = useStudy();
  const L = project.layout;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; x0: number; y0: number; b: LayoutBlock } | null>(null);

  const W = L.gridCols * CELL_PX;
  const H = L.gridRows * CELL_PX;

  const toCell = (cx: number, cy: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return { x: 0, y: 0 };
    return { x: ((cx - r.left) / r.width) * L.gridCols, y: ((cy - r.top) / r.height) * L.gridRows };
  };

  return (
    <ChartFrame name={frameName}>
      <svg
        ref={svgRef}
        className="chart layout-grid"
        id={svgId}
        role="img"
        aria-label={editable ? 'Interactive shopfloor layout grid editor' : 'Shopfloor spaghetti walking flow diagram'}
        viewBox={`0 0 ${W} ${H}`}
        style={{ maxHeight: '68vh' }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || !editable) return;
          const c = toCell(e.clientX, e.clientY);
          const dx = Math.round(c.x - d.x0);
          const dy = Math.round(c.y - d.y0);
          const nb = d.mode === 'move'
            ? { ...d.b, x: d.b.x + dx, y: d.b.y + dy }
            : { ...d.b, width: Math.max(1, d.b.width + dx), height: Math.max(1, d.b.height + dy) };
          store.commit(p => upsertBlock(p, nb), `drag:${d.id}`);
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerLeave={() => { drag.current = null; }}
        onClick={() => { if (editable && onSelect) onSelect(null); }}
      >
        <defs>
          <pattern id={`${svgId}-cellgrid`} width={CELL_PX} height={CELL_PX} patternUnits="userSpaceOnUse">
            <path d={`M ${CELL_PX} 0 L 0 0 0 ${CELL_PX}`} fill="none" stroke="var(--border)" strokeWidth={0.5} />
          </pattern>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
          </marker>
        </defs>
        {L.backgroundImage ? (
          <image
            href={L.backgroundImage.dataUrl}
            x={L.backgroundImage.offsetX}
            y={L.backgroundImage.offsetY}
            width={W * L.backgroundImage.scale}
            height={H * L.backgroundImage.scale}
            opacity={L.backgroundImage.opacity}
            preserveAspectRatio="xMidYMid meet"
          />
        ) : null}
        <rect width={W} height={H} fill={`url(#${svgId}-cellgrid)`} />
        {L.blocks.map(b => {
          const isSel = selectedId === b.id && editable;
          const acc = ACCESS_MARKER[b.accessSide](b);
          return (
            <g
              key={b.id}
              data-block={b.id}
              style={{ cursor: editable ? 'move' : 'default' }}
              onClick={e => { if (editable) e.stopPropagation(); }}
              onPointerDown={e => {
                if (!editable) return;
                e.stopPropagation();
                try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
                const c = toCell(e.clientX, e.clientY);
                drag.current = { id: b.id, mode: 'move', x0: c.x, y0: c.y, b };
                onSelect?.(b.id);
              }}
            >
              <rect
                x={b.x * CELL_PX}
                y={b.y * CELL_PX}
                width={b.width * CELL_PX}
                height={b.height * CELL_PX}
                rx={b.type === 'obstacle' ? 0 : 4}
                fill={b.type === 'obstacle' ? 'var(--text-3)' : b.color}
                fillOpacity={b.type === 'obstacle' ? 0.55 : 0.28}
                stroke={isSel ? 'var(--accent)' : b.type === 'obstacle' ? 'var(--text-2)' : b.color}
                strokeWidth={isSel ? 3 : 1.5}
              />
              <text
                x={b.x * CELL_PX + 4}
                y={b.y * CELL_PX + 13}
                style={{ fontSize: 11, fontWeight: 600, fill: 'var(--text)', pointerEvents: 'none' }}
              >
                {b.label.slice(0, Math.max(4, b.width * 2))}
              </text>
              {b.type !== 'obstacle' ? (
                <circle
                  cx={acc.x}
                  cy={acc.y}
                  r={3.2}
                  fill="var(--accent)"
                  stroke="#fff"
                  strokeWidth={1}
                  style={{ pointerEvents: 'none' }}
                />
              ) : null}
              {editable ? (
                <rect
                  x={(b.x + b.width) * CELL_PX - 8}
                  y={(b.y + b.height) * CELL_PX - 8}
                  width={8}
                  height={8}
                  fill="var(--accent)"
                  style={{ cursor: 'nwse-resize' }}
                  onPointerDown={e => {
                    e.stopPropagation();
                    try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* synthetic pointer */ }
                    const c = toCell(e.clientX, e.clientY);
                    drag.current = { id: b.id, mode: 'resize', x0: c.x, y0: c.y, b };
                    onSelect?.(b.id);
                  }}
                />
              ) : null}
            </g>
          );
        })}
        {overlay}
      </svg>
    </ChartFrame>
  );
}
