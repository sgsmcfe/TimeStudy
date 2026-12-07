import { useEffect, useRef } from 'react';
import type { Project } from '../../types/domain';
import { timecode } from '../../engine/timeFormat';

/**
 * Built-in synthetic "video" for the demo project: a canvas animation driven by the
 * virtual media clock. It shows the shop-floor blocks and the operators moving between
 * stations according to the demo observations, so the whole capture workflow can be
 * tried without any real video file.
 */
export function SyntheticStage({ project, time, videoId }: { project: Project; time: number; videoId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext?.('2d'); if (!ctx) return;
    const W = 960; const H = 540; c.width = W; c.height = H;
    ctx.fillStyle = '#1c1a17'; ctx.fillRect(0, 0, W, H);
    const L = project.layout; const sx = W / Math.max(1, L.gridCols); const sy = (H - 60) / Math.max(1, L.gridRows);
    const centers = new Map<string, { x: number; y: number }>();
    for (const b of L.blocks) {
      ctx.fillStyle = b.type === 'obstacle' ? '#464139' : b.color || '#5c564b';
      ctx.globalAlpha = b.type === 'obstacle' ? 0.9 : 0.62;
      ctx.fillRect(b.x * sx, b.y * sy, b.width * sx, b.height * sy);
      ctx.globalAlpha = 1; ctx.fillStyle = '#f3eee4'; ctx.font = '13px sans-serif';
      ctx.fillText(b.label.slice(0, 22), b.x * sx + 6, b.y * sy + 17);
      if (b.refId) centers.set(b.refId, { x: (b.x + b.width / 2) * sx, y: (b.y + b.height / 2) * sy });
    }
    const active = project.observations.filter(o => o.videoId === videoId && o.startSec <= time && o.endSec > time);
    project.operators.forEach((op, i) => {
      const obs = active.filter(o => o.operatorId === op.id);
      const o = obs[0];
      const node = o ? (o.locationId && centers.get(o.locationId)) || (o.stationId && centers.get(o.stationId)) : undefined;
      const home = (op.defaultStationId && centers.get(op.defaultStationId)) || { x: 80 + i * 90, y: H - 90 };
      const p = node || home;
      const bob = Math.sin(time * 6 + i) * 3;
      ctx.beginPath(); ctx.fillStyle = op.color; ctx.arc(p.x + (i - 1) * 16, p.y + bob, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fffdf9'; ctx.font = 'bold 11px sans-serif'; ctx.fillText(op.code, p.x + (i - 1) * 16 - 10, p.y + bob + 4);
      ctx.font = '12px sans-serif'; ctx.fillStyle = '#d4cdc0';
      const name = o ? project.operations.find(x => x.id === o.operationId)?.name ?? '' : 'idle';
      ctx.fillText(`${op.code}: ${name}`, 12 + i * 310, H - 36);
    });
    ctx.fillStyle = '#12110e'; ctx.fillRect(0, H - 22, W, 22);
    ctx.fillStyle = '#e2be76'; ctx.font = '12px monospace';
    ctx.fillText(`SYNTHETIC DEMO VIDEO  ·  ${timecode(time)}`, 10, H - 7);
  }, [project, time, videoId]);
  return <canvas ref={ref} id="synthetic-stage" aria-label="Synthetic demo video" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />;
}
