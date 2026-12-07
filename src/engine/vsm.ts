import type { Project, WipBuffer } from '../types/domain';
import { analyze, primaryOperator, primaryStation, referenceBaseSec, type Analysis } from './statistics';
import { computeTakt } from './capacity';
import { computeOpKaizen } from './yamazumi';
import { safe } from './timeFormat';

export type VsmPace = 'takt' | 'bottleneck';
export interface VsmBox { id: string; stationId?: string; operatorId?: string; opIds: string[]; va: number; nnva: number; muda: number; machine: number; total: number; parallel?: number; }
export interface VsmBuffer { buffer: WipBuffer; afterBoxIndex: number; baselineWip: number; wip: number; waitSec: number; overflow: boolean; }
export interface VsmResult {
  boxes: VsmBox[]; buffers: VsmBuffer[]; unplaced: WipBuffer[]; paceSec: number;
  totalWip: number; processSec: number; vaSec: number; waitSec: number; leadSec: number; pcePct: number;
  whatIf: { halfWip: { leadSec: number; pcePct: number }; onePiece: { leadSec: number; pcePct: number } };
}

const norm = (b: WipBuffer) => {
  const min = Math.max(0, safe(b.wipMin)); const max = Math.max(min, safe(b.wipMax)); const avg = Math.min(max, Math.max(min, safe(b.wipAvg)));
  return { min, avg, max };
};

export function computeVsm(project: Project, pace: VsmPace = 'takt', analysis: Analysis = analyze(project), opts?: { future?: boolean }): VsmResult {
  const future = !!opts?.future;
  const ops = [...project.operations].filter(o => o.scope === 'cyclic').sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const cut = new Set(project.buffers.map(b => b.afterOperationId).filter((x): x is string => !!x));
  const boxes: VsmBox[] = []; const opBox = new Map<string, number>();
  let cur: VsmBox | undefined; let lastKey = '';
  for (const op of ops) {
    const st = primaryStation(project, op); const oper = primaryOperator(project, op); const key = `${st ?? ''}|${oper ?? ''}`;
    const par = future && st ? Math.max(1, Math.floor(project.kaizen.stationParallel?.[st] ?? 1)) : 1;
    if (!cur || key !== lastKey) { cur = { id: `box-${boxes.length}`, stationId: st, operatorId: oper, opIds: [], va: 0, nnva: 0, muda: 0, machine: 0, total: 0, ...(par > 1 ? { parallel: par } : {}) }; boxes.push(cur); lastKey = key; }
    const t = (future ? computeOpKaizen(project, op, 'lrt', analysis, true).afterSec : referenceBaseSec(analysis.ops[op.id], op, project.methodology)) / par;
    cur.opIds.push(op.id); opBox.set(op.id, boxes.length - 1);
    if (op.category === 'VA') cur.va += t; else if (op.category === 'NNVA') cur.nnva += t; else if (op.category === 'MUDA') cur.muda += t; else cur.machine += t;
    cur.total += t;
    if (cut.has(op.id)) { cur = undefined; }
  }
  const bottleneck = Math.max(0, ...boxes.map(b => b.total));
  const paceSec = pace === 'takt' ? computeTakt(project.takt).taktSec : bottleneck;
  const enabledVsmPdca = future ? (project.kaizen.pdca ?? []).filter(a => a.enabled && a.vsmEffect) : [];
  const placed: VsmBuffer[] = []; const unplaced: WipBuffer[] = [];
  for (const b of project.buffers) {
    let idx = b.afterOperationId ? opBox.get(b.afterOperationId) : undefined;
    if (idx === undefined && b.fromStationId && b.toStationId) {
      for (let i = 0; i < boxes.length - 1; i++) if (boxes[i]!.stationId === b.fromStationId && boxes[i + 1]!.stationId === b.toStationId) { idx = i; break; }
    }
    if (idx === undefined || idx >= boxes.length) { unplaced.push(b); continue; }
    const n = norm(b);
    let effWip = n.avg;
    let simActiveOnBuf = false;
    for (const act of enabledVsmPdca) {
      if (act.vsmEffect?.bufferId === b.id) {
        simActiveOnBuf = true;
        effWip = Math.min(effWip, Math.max(0, safe(act.vsmEffect.targetWipAvg, effWip)));
      }
    }
    const overflowCheckVal = simActiveOnBuf ? effWip : n.max;
    placed.push({
      buffer: b,
      afterBoxIndex: idx,
      baselineWip: n.avg,
      wip: effWip,
      waitSec: effWip * paceSec,
      overflow: b.maxCapacity > 0 && overflowCheckVal > b.maxCapacity,
    });
  }
  placed.sort((a, b) => a.afterBoxIndex - b.afterBoxIndex);
  const processSec = boxes.reduce((s, b) => s + b.total, 0); const vaSec = boxes.reduce((s, b) => s + b.va, 0);
  const waitSec = placed.reduce((s, b) => s + b.waitSec, 0); const leadSec = processSec + waitSec;
  const pce = (lead: number) => (lead > 0 ? Math.min(100, (vaSec / lead) * 100) : 0);
  const halfWait = waitSec / 2; const oneWait = placed.reduce((s, b) => s + Math.min(b.wip, 1) * paceSec, 0);
  return {
    boxes, buffers: placed, unplaced, paceSec, totalWip: placed.reduce((s, b) => s + b.wip, 0), processSec, vaSec, waitSec, leadSec, pcePct: pce(leadSec),
    whatIf: { halfWip: { leadSec: processSec + halfWait, pcePct: pce(processSec + halfWait) }, onePiece: { leadSec: processSec + oneWait, pcePct: pce(processSec + oneWait) } },
  };
}
