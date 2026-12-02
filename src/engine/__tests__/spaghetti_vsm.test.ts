import { describe, it, expect } from 'vitest';
import { astar, buildGrid, accessCell, computeSpaghetti, directPath, cellMeters, normalizeBlock, CELL_M } from '../spaghetti';
import { computeVsm } from '../vsm';
import { buildDemoProject } from '../../data/demoProject';
import { block, obs, op, proj } from './helpers';
import type { Project } from '../../types/domain';

const layoutProj = (): Project => {
  const p = proj();
  p.layout.gridCols = 40; p.layout.gridRows = 20;
  p.stations = [{ id: 's1', name: 'S1', code: '', color: '', order: 1 }, { id: 's2', name: 'S2', code: '', color: '', order: 2 }, { id: 's3', name: 'S3', code: '', color: '', order: 3 }];
  p.locations = [{ id: 'l1', name: 'Rack', code: '', kind: 'rack', isOffProcess: false, color: '' }, { id: 'l2', name: 'Super', code: '', kind: 'supermarket', isOffProcess: true, color: '' }];
  p.operators = [{ id: 'o1', name: 'O1', code: '', color: '', role: 'line' }];
  p.layout.blocks = [block('b1', 'station', 's1', 2, 2, 4, 3, 'bottom'), block('b2', 'station', 's2', 30, 2, 4, 3, 'bottom'), block('b3', 'station', 's3', 16, 2, 4, 3, 'bottom'), block('bl', 'location', 'l1', 2, 14, 4, 3, 'top'), block('bs', 'location', 'l2', 30, 14, 4, 3, 'top')];
  return p;
};

describe('grid geometry', () => {
  it('cell size: 0.25 m vs 1 ft', () => {
    expect(CELL_M.metric_25cm).toBe(0.25); expect(CELL_M.imperial_1ft).toBeCloseTo(0.3048, 4);
    expect(cellMeters({ ...layoutProj().layout, unitSystem: 'imperial_1ft' })).toBeCloseTo(0.3048, 4);
  });
  it('normalizeBlock clamps out-of-bounds & degenerate blocks', () => {
    const b = normalizeBlock(block('x', 'obstacle', undefined, -5, 99, 0, 500), 10, 10);
    expect(b.x).toBe(0); expect(b.width).toBe(1); expect(b.height).toBe(10); expect(b.y).toBe(0);
    expect(normalizeBlock(block('y', 'obstacle', undefined, NaN, NaN, NaN, NaN), 10, 10)).toMatchObject({ x: 0, y: 0, width: 1, height: 1 });
  });
  it('access cell sits outside the footprint on the chosen side', () => {
    const g = buildGrid(layoutProj().layout);
    const b = block('b', 'station', 's1', 10, 5, 4, 4, 'bottom');
    expect(accessCell(b, g)).toEqual({ x: 12, y: 9 }); expect(accessCell({ ...b, accessSide: 'top' }, g)).toEqual({ x: 12, y: 4 });
    expect(accessCell({ ...b, accessSide: 'left' }, g)).toEqual({ x: 9, y: 7 }); expect(accessCell({ ...b, accessSide: 'right' }, g)).toEqual({ x: 14, y: 7 });
    expect(accessCell({ ...b, accessSide: 'center' }, g)).toEqual({ x: 12, y: 7 });
    expect(accessCell(block('e', 'station', 's1', 0, 0, 2, 2, 'top'), g)).toEqual({ x: 1, y: 0 }); // clamped into the grid
  });
});

describe('A* pathfinding', () => {
  const open = (c: number, r: number) => ({ cols: c, rows: r, blocked: new Uint8Array(c * r) });
  it('straight and diagonal distances', () => {
    expect(astar(open(20, 20), { x: 0, y: 0 }, { x: 10, y: 0 }, 0.25).meters).toBeCloseTo(2.5, 9);
    expect(astar(open(20, 20), { x: 0, y: 0 }, { x: 5, y: 5 }, 1).meters).toBeCloseTo(5 * Math.SQRT2, 9);
    expect(astar(open(20, 20), { x: 3, y: 3 }, { x: 3, y: 3 }, 1)).toMatchObject({ meters: 0, blocked: false });
  });
  it('routes around a wall and is never shorter than the straight line', () => {
    const g = open(30, 15); for (let y = 0; y < 12; y++) g.blocked[y * 30 + 15] = 1; // wall with a gap at y>=12
    const r = astar(g, { x: 5, y: 3 }, { x: 25, y: 3 }, 0.25);
    expect(r.blocked).toBe(false); expect(r.meters).toBeGreaterThan(directPath({ x: 5, y: 3 }, { x: 25, y: 3 }, 0.25).meters);
    for (const p of r.points) expect(g.blocked[p.y * 30 + p.x]).toBe(0);
  });
  it('never cuts a blocked corner diagonally', () => {
    const g = open(5, 5); g.blocked[1 * 5 + 2] = 1; g.blocked[2 * 5 + 1] = 1; // diagonal squeeze between (2,1) and (1,2)
    const r = astar(g, { x: 1, y: 1 }, { x: 2, y: 2 }, 1);
    expect(r.meters).toBeGreaterThan(Math.SQRT2 + 1e-9);
  });
  it('fully walled-off goal terminates fast with a flagged direct fallback', () => {
    const g = open(60, 60); for (let i = 20; i <= 40; i++) { g.blocked[20 * 60 + i] = 1; g.blocked[40 * 60 + i] = 1; g.blocked[i * 60 + 20] = 1; g.blocked[i * 60 + 40] = 1; }
    const t0 = performance.now(); const r = astar(g, { x: 30, y: 30 }, { x: 2, y: 2 }, 0.25);
    expect(performance.now() - t0).toBeLessThan(500); expect(r.blocked).toBe(true); expect(Number.isFinite(r.meters)).toBe(true);
  });
  it('200×200 grid performance and a path through a maze-like obstacle field', () => {
    const g = open(200, 200); for (let x = 20; x < 180; x += 20) for (let y = 0; y < 180; y++) g.blocked[(x % 40 === 0 ? y : 199 - y) * 200 + x] = 1;
    const t0 = performance.now(); const r = astar(g, { x: 1, y: 1 }, { x: 198, y: 198 }, 0.25);
    expect(performance.now() - t0).toBeLessThan(1500); expect(Number.isFinite(r.meters)).toBe(true); expect(r.meters).toBeGreaterThan(0);
  });
  it('goal inside a block footprint is still reachable (start/goal cells forced walkable)', () => {
    const g = open(10, 10); g.blocked[5 * 10 + 5] = 1;
    expect(astar(g, { x: 0, y: 0 }, { x: 5, y: 5 }, 1).blocked).toBe(false);
  });
});

describe('Spaghetti trips & frequency weighting', () => {
  const withObs = (p: Project) => {
    p.operations = [op('a', 1, { defaultOperatorId: 'o1' }), op('b', 2, { defaultOperatorId: 'o1' })];
    for (let k = 0; k < 4; k++) {
      p.observations.push(obs(`a${k}`, 'a', 'o1', k * 100, k * 100 + 10, { stationId: 's1', cycleIndex: k }));
      p.observations.push(obs(`b${k}`, 'b', 'o1', k * 100 + 20, k * 100 + 30, { stationId: 's2', cycleIndex: k }));
    }
    return p;
  };
  it('extracts A→B and next-cycle B→A trips per operator, in direct mode distance', () => {
    const p = withObs(layoutProj()); const r = computeSpaghetti(p, { route: 'direct' });
    expect(r.cycleCount).toBe(4); expect(r.tripCount).toBe(7); // 4 x s1→s2 + 3 x s2→s1
    const d = directPath({ x: 4, y: 5 }, { x: 32, y: 5 }, 0.25).meters; // access cells bottom of each block
    expect(r.cyclicMeters).toBeCloseTo(7 * d, 6); expect(r.cyclicPerPiece).toBeCloseTo((7 * d) / 4, 6);
    expect(r.corridors[0]).toMatchObject({ trips: 7 });
  });
  it('1 ft grid scales distances by 0.3048/0.25', () => {
    const p = withObs(layoutProj()); const m = computeSpaghetti(p, { route: 'direct' }).cyclicMeters;
    p.layout.unitSystem = 'imperial_1ft'; expect(computeSpaghetti(p, { route: 'direct' }).cyclicMeters).toBeCloseTo(m * (0.3048 / 0.25), 6);
  });
  it('A* with an obstacle is longer than direct', () => {
    const p = withObs(layoutProj()); p.layout.blocks.push(block('wall', 'obstacle', undefined, 15, 0, 3, 8, 'center'));
    p.layout.blocks = p.layout.blocks.filter(b => b.id !== 'b3');
    expect(computeSpaghetti(p, { route: 'astar' }).cyclicMeters).toBeGreaterThan(computeSpaghetti(p, { route: 'direct' }).cyclicMeters);
  });
  it('uses location when tagged and skips nodes without a layout block', () => {
    const p = withObs(layoutProj()); p.observations[0]!.locationId = 'l1';
    expect(computeSpaghetti(p, { route: 'direct' }).trips.some(t => t.fromNode === 'l1' || t.toNode === 'l1')).toBe(true);
    p.layout.blocks = p.layout.blocks.filter(b => b.refId !== 's2');
    const r = computeSpaghetti(p, { route: 'direct' }); expect(r.unmappedTrips).toBeGreaterThan(0); expect(r.tripCount).toBeLessThan(7);
  });
  it('off-cycle round trip is frequency weighted (every X pieces and per time interval)', () => {
    const p = withObs(layoutProj()); p.takt.taktSeconds = 25;
    p.operations.push(op('r', 3, { scope: 'off_cycle', defaultOperatorId: 'o1', defaultLocationId: 'l2', frequencyConfig: { mode: 'every_x_pieces', piecesInterval: 50, timeIntervalSec: 1, manualDurationSec: 100, originStationId: 's2' } }));
    const r = computeSpaghetti(p, { route: 'direct' });
    const rt = 2 * directPath({ x: 32, y: 5 }, { x: 32, y: 13 }, 0.25).meters;
    expect(r.offCyclePerPiece).toBeCloseTo(rt / 50, 6); expect(r.totalPerPiece).toBeCloseTo(r.cyclicPerPiece + rt / 50, 6);
    expect(computeSpaghetti(p, { route: 'direct', includeOffCycle: false }).offCyclePerPiece).toBe(0);
    p.operations[2]!.frequencyConfig = { mode: 'per_time_interval', piecesInterval: 1, timeIntervalSec: 28800, manualDurationSec: 100, originStationId: 's2' };
    expect(computeSpaghetti(p, { route: 'direct' }).offCyclePerPiece).toBeCloseTo((rt * 25) / 28800, 6);
  });
  it('per-shift extrapolation = per-piece × (net shift / takt)', () => {
    const p = withObs(layoutProj()); p.takt.taktSeconds = 30; const r = computeSpaghetti(p, { route: 'direct' });
    expect(r.perShift).toBeCloseTo(r.totalPerPiece * (27000 / 30), 6);
    p.takt.taktSeconds = 0; expect(computeSpaghetti(p, { route: 'direct' }).perShift).toBe(0);
  });
  it('filters by operator, video and cycle window', () => {
    const p = withObs(layoutProj());
    expect(computeSpaghetti(p, { route: 'direct', operatorIds: ['nobody'] }).tripCount).toBe(0);
    expect(computeSpaghetti(p, { route: 'direct', videoId: 'other' }).tripCount).toBe(0);
    expect(computeSpaghetti(p, { route: 'direct', cycleFrom: 1, cycleTo: 1 }).tripCount).toBe(1);
  });
  it('empty / single-block layouts do not crash', () => {
    expect(computeSpaghetti(proj(), { route: 'astar' }).totalPerPiece).toBe(0);
    const p = layoutProj(); p.layout.blocks = [p.layout.blocks[0]!]; expect(computeSpaghetti(withObs(p), { route: 'astar' }).tripCount).toBe(0);
  });
  it('start node equals end node produces no trip', () => {
    const p = layoutProj(); p.operations = [op('a', 1)];
    p.observations = [obs('1', 'a', 'o1', 0, 5, { stationId: 's1' }), obs('2', 'a', 'o1', 6, 9, { stationId: 's1' })];
    expect(computeSpaghetti(p, { route: 'astar' }).tripCount).toBe(0);
  });
  it('demo project: A* around the conveyor, off-cycle trips weighted', () => {
    const d = buildDemoProject(); const r = computeSpaghetti(d, { route: 'astar' });
    expect(r.tripCount).toBeGreaterThan(20); expect(r.offCyclePerPiece).toBeGreaterThan(0); expect(r.blockedPaths).toBe(0);
    expect(computeSpaghetti(d, { route: 'astar' }).cyclicMeters).toBeGreaterThanOrEqual(computeSpaghetti(d, { route: 'direct' }).cyclicMeters - 1e-9);
  });
});

describe('Mini-VSM / WIP', () => {
  it('builds boxes per station/operator handoff and places buffers', () => {
    const v = computeVsm(buildDemoProject(), 'takt');
    expect(v.boxes.length).toBe(4); expect(v.buffers.length).toBe(3); expect(v.unplaced.length).toBe(0);
    expect(v.boxes.map(b => b.stationId)).toEqual(['st1', 'st2', 'st3', 'st4']);
  });
  it("Little's Law: wait = WIP × pace (takt vs bottleneck)", () => {
    const d = buildDemoProject(); const t = computeVsm(d, 'takt'); const b = computeVsm(d, 'bottleneck');
    expect(t.waitSec).toBeCloseTo((8 + 6 + 3) * 25, 6);
    expect(b.paceSec).toBeCloseTo(Math.max(...b.boxes.map(x => x.total)), 9); expect(b.waitSec).toBeCloseTo(17 * b.paceSec, 6);
  });
  it('lead time ≥ process time and PCE within [0,100]; what-if scenarios reduce lead time', () => {
    const v = computeVsm(buildDemoProject(), 'takt');
    expect(v.leadSec).toBeCloseTo(v.processSec + v.waitSec, 9); expect(v.pcePct).toBeGreaterThan(0); expect(v.pcePct).toBeLessThanOrEqual(100);
    expect(v.whatIf.halfWip.leadSec).toBeLessThan(v.leadSec); expect(v.whatIf.onePiece.leadSec).toBeLessThanOrEqual(v.whatIf.halfWip.leadSec + v.waitSec);
    expect(v.whatIf.halfWip.pcePct).toBeGreaterThan(v.pcePct);
  });
  it('flags capacity overflow and clamps inconsistent min/avg/max', () => {
    const d = buildDemoProject(); const v = computeVsm(d, 'takt');
    expect(v.buffers.find(b => b.buffer.id === 'buf2')!.overflow).toBe(true); expect(v.buffers.find(b => b.buffer.id === 'buf1')!.overflow).toBe(false);
    d.buffers[0] = { ...d.buffers[0]!, wipMin: 10, wipAvg: 2, wipMax: 5 };
    expect(computeVsm(d, 'takt').buffers.find(b => b.buffer.id === 'buf1')!.wip).toBe(10); // avg clamped up to max(min,…)
  });
  it('station revisit (St1 → St2 → St1) creates separate boxes', () => {
    const p = proj(); p.operators = [{ id: 'o1', name: '', code: '', color: '', role: 'line' }];
    p.stations = [1, 2].map(i => ({ id: `s${i}`, name: `S${i}`, code: '', color: '', order: i }));
    p.operations = [op('a', 1, { defaultStationId: 's1', defaultOperatorId: 'o1' }), op('b', 2, { defaultStationId: 's2', defaultOperatorId: 'o1' }), op('c', 3, { defaultStationId: 's1', defaultOperatorId: 'o1' })];
    p.observations = ['a', 'b', 'c'].flatMap((o, i) => [obs(`${o}1`, o, 'o1', i * 10, i * 10 + 5, { stationId: i === 1 ? 's2' : 's1' }), obs(`${o}2`, o, 'o1', i * 10 + 100, i * 10 + 105, { stationId: i === 1 ? 's2' : 's1' })]);
    p.buffers = [{ id: 'x', name: 'x', fromStationId: 's2', toStationId: 's1', wipMin: 1, wipAvg: 2, wipMax: 3, maxCapacity: 5, transferBatchSize: 1, note: '' }];
    const v = computeVsm(p, 'takt'); expect(v.boxes.map(b => b.stationId)).toEqual(['s1', 's2', 's1']); expect(v.buffers[0]!.afterBoxIndex).toBe(1);
  });
  it('unplaceable buffers are reported; empty project is safe', () => {
    const d = buildDemoProject(); d.buffers.push({ id: 'z', name: 'z', wipMin: 0, wipAvg: 1, wipMax: 1, maxCapacity: 0, transferBatchSize: 1, note: '' });
    expect(computeVsm(d, 'takt').unplaced.length).toBe(1);
    const e = computeVsm(proj(), 'takt'); expect(e).toMatchObject({ leadSec: 0, pcePct: 0, totalWip: 0 });
  });
});
