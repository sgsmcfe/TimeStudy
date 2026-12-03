import type { Operation, Project, WipBuffer } from '../types/domain';
import { analyze, primaryStation, referenceBaseSec, type Analysis } from './statistics';
import { computeOpKaizen } from './yamazumi';
import { EPS } from './timeFormat';

export interface PertNode {
  op: Operation;
  durationSec: number;
  es: number;
  ef: number;
  ls: number;
  lf: number;
  slack: number;
  critical: boolean;
  level: number;
  predecessorIds: string[];
  successorIds: string[];
  sharedStation: boolean;
}

export interface PertEdge {
  from: string;
  to: string;
  critical: boolean;
  decoupledByBuffer?: WipBuffer;
}

export interface PertResult {
  nodes: PertNode[];
  nodeMap: Record<string, PertNode>;
  edges: PertEdge[];
  criticalPathIds: string[];
  projectDurationSec: number;
  maxLevel: number;
  decoupledEdgeCount: number;
  hasCycle: boolean;
}

export interface PrecedenceViolation {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  fromBar: string;
  toBar: string;
}

/**
 * Returns true if adding predecessor `predId -> succId` would introduce a cycle.
 */
export function wouldCreateCycle(ops: Operation[], predId: string, succId: string): boolean {
  if (predId === succId) return true;
  const byId = new Map(ops.map(o => [o.id, o]));
  // Walk backwards from predId through existing predecessors; if we reach succId, adding predId -> succId forms a cycle.
  const visited = new Set<string>();
  const stack = [predId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === succId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const op = byId.get(cur);
    for (const p of op?.predecessorIds ?? []) stack.push(p);
  }
  return false;
}

/**
 * Checks if a WIP buffer (with wipAvg > 0) sits between `predOp` and `succOp`,
 * decoupling their steady-state cycle blocking (Op B works on piece N-1 from the buffer).
 */
export function isDecoupledByBuffer(project: Project, predOp: Operation, succOp: Operation): WipBuffer | undefined {
  const stPred = primaryStation(project, predOp);
  const stSucc = primaryStation(project, succOp);
  for (const b of project.buffers) {
    if ((b.wipAvg ?? 0) <= 0) continue;
    if (b.afterOperationId && b.afterOperationId === predOp.id) return b;
    if (stPred && stSucc && stPred !== stSucc && b.fromStationId === stPred && b.toStationId === stSucc) return b;
  }
  return undefined;
}

/**
 * Topological sort of cyclic operations respecting `predecessorIds` (tie-broken by `sequenceOrder`).
 */
export function topologicalSortOps(ops: Operation[]): { order: Operation[]; hasCycle: boolean } {
  const sorted = [...ops].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const idSet = new Set(sorted.map(o => o.id));
  const indeg = new Map<string, number>();
  const succs = new Map<string, string[]>();
  const byId = new Map<string, Operation>();

  for (const op of sorted) {
    byId.set(op.id, op);
    indeg.set(op.id, 0);
    succs.set(op.id, []);
  }
  for (const op of sorted) {
    for (const pid of op.predecessorIds ?? []) {
      if (!idSet.has(pid) || pid === op.id) continue;
      indeg.set(op.id, (indeg.get(op.id) ?? 0) + 1);
      succs.get(pid)!.push(op.id);
    }
  }

  const ready: Operation[] = sorted.filter(o => (indeg.get(o.id) ?? 0) === 0);
  const order: Operation[] = [];
  while (ready.length) {
    ready.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    const cur = ready.shift()!;
    order.push(cur);
    for (const sid of succs.get(cur.id) ?? []) {
      const nextDeg = (indeg.get(sid) ?? 1) - 1;
      indeg.set(sid, nextDeg);
      if (nextDeg === 0) ready.push(byId.get(sid)!);
    }
  }

  const hasCycle = order.length < sorted.length;
  if (hasCycle) {
    const placed = new Set(order.map(o => o.id));
    for (const op of sorted) if (!placed.has(op.id)) order.push(op);
  }
  return { order, hasCycle };
}

/**
 * Compute full PERT / CPM network (ES, EF, LS, LF, Slack, Critical Path, DAG levels).
 * When `respectBuffers` is true, edges decoupled by a WIP buffer (wipAvg > 0) do not block ES/EF.
 */
export function computePert(
  project: Project,
  analysis: Analysis = analyze(project),
  opts?: { future?: boolean; respectBuffers?: boolean },
): PertResult {
  const future = !!opts?.future;
  const respectBuffers = !!opts?.respectBuffers;
  const cyclic = project.operations.filter(o => o.scope === 'cyclic');
  const { order, hasCycle } = topologicalSortOps(cyclic);
  const byId = new Map(order.map(o => [o.id, o]));
  const sharedStationIds = new Set(project.stations.filter(s => (s.sharedOperatorIds?.length ?? 0) >= 2).map(s => s.id));

  const durOf = (op: Operation): number => {
    const st = primaryStation(project, op);
    const par = future && st ? Math.max(1, Math.floor(project.kaizen.stationParallel?.[st] ?? 1)) : 1;
    const base = future
      ? computeOpKaizen(project, op, 'lrt', analysis, true).afterSec
      : referenceBaseSec(analysis.ops[op.id], op, project.methodology);
    return Math.max(0, base / par);
  };

  const nodeMap: Record<string, PertNode> = {};
  const activePreds = new Map<string, string[]>();
  const activeSuccs = new Map<string, string[]>();
  const allEdges: PertEdge[] = [];
  let decoupledEdgeCount = 0;

  for (const op of order) {
    const st = primaryStation(project, op);
    const preds = (op.predecessorIds ?? []).filter(id => byId.has(id) && id !== op.id);
    activePreds.set(op.id, []);
    activeSuccs.set(op.id, []);
    nodeMap[op.id] = {
      op,
      durationSec: durOf(op),
      es: 0, ef: 0, ls: 0, lf: 0, slack: 0,
      critical: false,
      level: 0,
      predecessorIds: preds,
      successorIds: [],
      sharedStation: !!st && sharedStationIds.has(st),
    };
  }

  for (const op of order) {
    for (const pid of nodeMap[op.id]!.predecessorIds) {
      const predOp = byId.get(pid)!;
      nodeMap[pid]!.successorIds.push(op.id);
      const buf = isDecoupledByBuffer(project, predOp, op);
      if (buf) decoupledEdgeCount++;
      allEdges.push({ from: pid, to: op.id, critical: false, ...(buf ? { decoupledByBuffer: buf } : {}) });
      if (!respectBuffers || !buf) {
        activePreds.get(op.id)!.push(pid);
        activeSuccs.get(pid)!.push(op.id);
      }
    }
  }

  // Forward pass (ES, EF, DAG level)
  for (const op of order) {
    const n = nodeMap[op.id]!;
    const ap = activePreds.get(op.id) ?? [];
    n.es = ap.length ? Math.max(...ap.map(pid => nodeMap[pid]!.ef)) : 0;
    n.ef = n.es + n.durationSec;
    // Visual DAG level uses all logical predecessors so graph remains cleanly layered
    const lp = n.predecessorIds;
    n.level = lp.length ? Math.max(...lp.map(pid => nodeMap[pid]!.level)) + 1 : 0;
  }

  const projectDurationSec = order.length ? Math.max(0, ...order.map(op => nodeMap[op.id]!.ef)) : 0;

  // Backward pass (LS, LF, Slack)
  for (let i = order.length - 1; i >= 0; i--) {
    const op = order[i]!;
    const n = nodeMap[op.id]!;
    const as = activeSuccs.get(op.id) ?? [];
    n.lf = as.length ? Math.min(...as.map(sid => nodeMap[sid]!.ls)) : projectDurationSec;
    n.ls = Math.max(0, n.lf - n.durationSec);
    n.slack = Math.max(0, n.ls - n.es);
    n.critical = projectDurationSec > EPS && n.slack <= 1e-4;
  }

  for (const e of allEdges) {
    if (respectBuffers && e.decoupledByBuffer) { e.critical = false; continue; }
    const u = nodeMap[e.from]!;
    const v = nodeMap[e.to]!;
    e.critical = u.critical && v.critical && Math.abs(u.ef - v.es) <= 1e-4;
  }

  const nodes = order.map(op => nodeMap[op.id]!);
  const criticalPathIds = nodes.filter(n => n.critical).map(n => n.op.id);
  const maxLevel = nodes.length ? Math.max(...nodes.map(n => n.level)) : 0;

  return { nodes, nodeMap, edges: allEdges, criticalPathIds, projectDurationSec, maxLevel, decoupledEdgeCount, hasCycle };
}

/**
 * Checks whether an operator/bar assignment violates any non-buffer-decoupled PERT constraint (A -> B).
 * `barRank` maps barKey -> 0-based line flow index (e.g. Operator 1 = 0, Operator 2 = 1...).
 */
export function checkPrecedenceViolations(
  project: Project,
  opToBar: Record<string, string>,
  barRank: Record<string, number>,
  barLabel: (key: string) => string,
): PrecedenceViolation[] {
  const byId = new Map(project.operations.map(o => [o.id, o]));
  const out: PrecedenceViolation[] = [];
  for (const op of project.operations) {
    if (op.scope !== 'cyclic' || !op.predecessorIds?.length) continue;
    const bBar = opToBar[op.id];
    const bRank = bBar !== undefined ? barRank[bBar] : undefined;
    if (bBar === undefined || bRank === undefined) continue;
    for (const pid of op.predecessorIds) {
      const pred = byId.get(pid);
      if (!pred || pred.scope !== 'cyclic') continue;
      if (isDecoupledByBuffer(project, pred, op)) continue; // WIP buffer lifts steady-state blocking
      const aBar = opToBar[pid];
      const aRank = aBar !== undefined ? barRank[aBar] : undefined;
      if (aBar === undefined || aRank === undefined) continue;
      if (bRank < aRank) {
        out.push({
          fromId: pred.id, toId: op.id,
          fromName: pred.name, toName: op.name,
          fromBar: barLabel(aBar), toBar: barLabel(bBar),
        });
      }
    }
  }
  return out;
}
