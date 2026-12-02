import type { LayoutBlock, Observation, Operation, Project } from '../../types/domain';
import { emptyProject } from '../../data/defaults';
import { mulberry32 } from '../../data/demoProject';

export const obs = (id: string, operationId: string, operatorId: string, start: number, end: number, extra: Partial<Observation> = {}): Observation => ({
  id, videoId: 'v1', operationId, operatorId, startSec: start, endSec: end, batchMode: 'one_piece', batchSize: 1, mudaTagIds: [], kaizenNote: '', excluded: false, ...extra,
});
export const op = (id: string, order: number, extra: Partial<Operation> = {}): Operation => ({
  id, sequenceOrder: order, name: id, code: id, scope: 'cyclic', category: 'VA', batchMode: 'one_piece', defaultBatchSize: 1, defaultMudaTagIds: [], kaizenNote: '', ...extra,
});
export function proj(p: Partial<Project> = {}): Project {
  const base = emptyProject('t');
  return { ...base, ...p };
}
export const block = (id: string, type: LayoutBlock['type'], refId: string | undefined, x: number, y: number, width: number, height: number, accessSide: LayoutBlock['accessSide'] = 'bottom'): LayoutBlock =>
  ({ id, type, refId, label: id, x, y, width, height, accessSide, color: '#000' });

/** Deterministic random factory generator used by simulation / fuzz tests. */
export function randomFactory(seed: number): Project {
  const r = mulberry32(seed);
  const ri = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const pick = <T,>(a: T[]): T | undefined => a[Math.floor(r() * a.length)];
  const p = emptyProject(`fuzz-${seed}`);
  const nSt = ri(0, 6), nOper = ri(0, 5), nLoc = ri(0, 4), nOps = ri(0, 14);
  p.stations = Array.from({ length: nSt }, (_, i) => ({ id: `s${i}`, name: `S${i}`, code: `S${i}`, color: '#000', order: i }));
  p.operators = Array.from({ length: nOper }, (_, i) => ({ id: `o${i}`, name: `O${i}`, code: `O${i}`, color: '#000', role: r() < 0.2 ? 'support' as const : 'line' as const }));
  p.locations = Array.from({ length: nLoc }, (_, i) => ({ id: `l${i}`, name: `L${i}`, code: `L${i}`, kind: 'rack' as const, isOffProcess: r() < 0.5, color: '#000' }));
  p.videos = [{ id: 'v1', name: 'v', durationSec: 1000, fileName: 'f', isSyntheticDemo: false }];
  p.takt.taktSeconds = r() < 0.1 ? 0 : ri(5, 120);
  p.takt.oeePct = ri(0, 150); p.takt.customerDemand = r() < 0.1 ? 0 : ri(1, 1_000_000);
  p.takt.mode = r() < 0.5 ? 'direct' : 'calculated'; p.takt.demandPeriod = pick(['shift', 'day', 'week', 'year'] as const)!;
  p.takt.shiftGrossMin = ri(0, 720); p.takt.plannedBreaksMin = ri(0, 800);
  p.lrt = { tolerancePct: ri(0, 20), toleranceSec: r() * 2, minRepeats: ri(0, 4), variationThresholdPct: ri(0, 50) };
  const cats = ['VA', 'NNVA', 'MUDA', 'MACHINE'] as const;
  p.operations = Array.from({ length: nOps }, (_, i) => {
    const off = r() < 0.2;
    return op(`p${i}`, ri(0, 20), {
      scope: off ? 'off_cycle' : 'cyclic', category: pick([...cats])!, defaultStationId: pick(p.stations)?.id, defaultOperatorId: pick(p.operators)?.id, defaultLocationId: pick(p.locations)?.id,
      frequencyConfig: off ? { mode: pick(['every_x_pieces', 'per_time_interval', 'per_changeover'] as const)!, piecesInterval: ri(0, 100), timeIntervalSec: ri(0, 30000), manualDurationSec: r() < 0.5 ? r() * 300 : undefined, originStationId: pick(p.stations)?.id } : undefined,
      batchMode: r() < 0.3 ? 'batch' : 'one_piece', defaultBatchSize: ri(0, 6),
    });
  });
  const nObs = nOps && nOper ? ri(0, 120) : 0; const tags = p.mudaTags.map(m => m.id);
  for (let i = 0; i < nObs; i++) {
    const o = pick(p.operations)!; const s = r() * 900; const d = r() < 0.05 ? 0 : r() * 40;
    p.observations.push(obs(`ob${i}`, o.id, pick(p.operators)!.id, s, s + d, {
      stationId: pick(p.stations)?.id, locationId: r() < 0.3 ? pick(p.locations)?.id : undefined, batchSize: ri(0, 5), excluded: r() < 0.1,
      mudaTagIds: r() < 0.4 ? [pick(tags)!, ...(r() < 0.3 ? [pick(tags)!] : [])].filter((x, j, a) => a.indexOf(x) === j) : [], cycleIndex: r() < 0.7 ? ri(0, 20) : undefined,
    }));
  }
  p.layout.gridCols = ri(10, 40); p.layout.gridRows = ri(10, 40); p.layout.unitSystem = r() < 0.5 ? 'metric_25cm' : 'imperial_1ft';
  const nb = ri(0, 10);
  for (let i = 0; i < nb; i++) {
    const t = pick(['station', 'location', 'obstacle'] as const)!;
    const ref = t === 'station' ? pick(p.stations)?.id : t === 'location' ? pick(p.locations)?.id : undefined;
    p.layout.blocks.push(block(`b${i}`, t, ref, ri(-3, 45), ri(-3, 45), ri(0, 12), ri(0, 12), pick(['top', 'bottom', 'left', 'right', 'center'] as const)!));
  }
  p.buffers = Array.from({ length: ri(0, 4) }, (_, i) => ({ id: `bf${i}`, name: `B${i}`, afterOperationId: pick(p.operations)?.id, fromStationId: pick(p.stations)?.id, toStationId: pick(p.stations)?.id, wipMin: ri(0, 5), wipAvg: ri(0, 12), wipMax: ri(0, 15), maxCapacity: ri(0, 10), transferBatchSize: ri(1, 4), note: '' }));
  return p;
}
