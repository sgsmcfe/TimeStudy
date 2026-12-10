import type { Project, Observation, Operation, LayoutBlock, Category, BatchMode } from '../types/domain';
import { SCHEMA_VERSION } from '../types/domain';
import { BUILTIN_MUDA, defaultKaizen, defaultLayout, defaultLrt, defaultMethodology, defaultTakt, DEFAULT_REGIMES } from '../data/defaults';
import { clamp, safe } from './timeFormat';
import { normalizeBlock } from './spaghetti';

export interface SanitizeResult { project: Project | null; warnings: string[]; }
type R = Record<string, unknown>;
const isObj = (x: unknown): x is R => typeof x === 'object' && x !== null && !Array.isArray(x);
const arr = (x: unknown): R[] => (Array.isArray(x) ? x.filter(isObj) : []);
const str = (x: unknown, d = '') => (typeof x === 'string' ? x : x === undefined || x === null ? d : String(x));
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const oneOf = <T extends string>(x: unknown, allowed: readonly T[], d: T): T => (allowed.includes(x as T) ? (x as T) : d);
const optStr = (x: unknown) => (typeof x === 'string' && x.length ? x : undefined);

/**
 * Repair arbitrary (imported / autosaved / corrupted) JSON into a valid Project.
 * Never throws. Returns project=null only when the input is not an object at all.
 */
export function sanitizeProject(input: unknown): SanitizeResult {
  const warnings: string[] = [];
  if (!isObj(input)) return { project: null, warnings: ['File is not a valid TimeStudy project (expected a JSON object).'] };
  const raw = input;
  const w = (m: string) => { if (warnings.length < 200) warnings.push(m); };
  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > SCHEMA_VERSION) w(`Project was saved with a newer schema (v${raw.schemaVersion}); unknown fields were ignored.`);

  const dedupe = <T extends { id: string }>(list: T[], label: string): T[] => {
    const seen = new Set<string>(); const out: T[] = [];
    list.forEach((x, i) => { let id = x.id || `${label}-auto-${i}`; if (seen.has(id)) { w(`Duplicate ${label} id "${id}" renamed.`); id = `${id}-dup${i}`; } seen.add(id); out.push({ ...x, id }); });
    return out;
  };

  const videos = dedupe(arr(raw.videos).map(v => ({
    id: str(v.id), name: str(v.name, 'Video'), durationSec: Math.max(0, num(v.durationSec, 0)), fileName: str(v.fileName), isSyntheticDemo: v.isSyntheticDemo === true,
    ...(v.isLiveStopwatch === true ? { isLiveStopwatch: true } : {}),
  })), 'video');
  const stations = dedupe(arr(raw.stations).map((s, i) => ({
    id: str(s.id), name: str(s.name, 'Station'), code: str(s.code), color: str(s.color, '#0ea5e9'), order: num(s.order, i),
    ...(Array.isArray(s.sharedOperatorIds) ? { sharedOperatorIds: [...new Set(s.sharedOperatorIds.filter((x): x is string => typeof x === 'string' && x.length > 0))] } : {}),
  })), 'station');
  const locations = dedupe(arr(raw.locations).map(l => ({ id: str(l.id), name: str(l.name, 'Location'), code: str(l.code), kind: oneOf(l.kind, ['rack', 'tool_board', 'buffer', 'qc', 'scrap', 'supermarket', 'printer', 'other'] as const, 'other'), isOffProcess: l.isOffProcess === true, color: str(l.color, '#f59e0b') })), 'location');
  const operators = dedupe(arr(raw.operators).map(o => ({ id: str(o.id), name: str(o.name, 'Operator'), code: str(o.code), color: str(o.color, '#10b981'), role: oneOf(o.role, ['line', 'support'] as const, 'line'), defaultStationId: optStr(o.defaultStationId) })), 'operator');
  const stationIds = new Set(stations.map(s => s.id)); const locIds = new Set(locations.map(s => s.id)); const opIds = new Set(operators.map(s => s.id));
  stations.forEach(s => {
    if (s.sharedOperatorIds) {
      s.sharedOperatorIds = s.sharedOperatorIds.filter(id => opIds.has(id));
      if (!s.sharedOperatorIds.length) delete s.sharedOperatorIds;
    }
  });
  operators.forEach(o => { if (o.defaultStationId && !stationIds.has(o.defaultStationId)) { w(`Operator "${o.name}" referenced a missing station; cleared.`); o.defaultStationId = undefined; } });

  let mudaTags = dedupe(arr(raw.mudaTags).map(m => ({ id: str(m.id), name: str(m.name, 'Muda'), color: str(m.color, '#f43f5e'), builtin: m.builtin === true })), 'muda');
  if (!mudaTags.length) mudaTags = BUILTIN_MUDA.map(m => ({ ...m }));
  const mudaIds = new Set(mudaTags.map(m => m.id));
  const cleanMuda = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((i): i is string => typeof i === 'string' && mudaIds.has(i)))] : []);

  const operations: Operation[] = dedupe(arr(raw.operations).map((o, i) => {
    const scope = oneOf(o.scope, ['cyclic', 'off_cycle'] as const, 'cyclic');
    const f = isObj(o.frequencyConfig) ? o.frequencyConfig : undefined;
    const manual = f && typeof f.manualDurationSec === 'number' && Number.isFinite(f.manualDurationSec) && f.manualDurationSec >= 0 ? f.manualDurationSec : undefined;
    const rawPreds = Array.isArray(o.predecessorIds) ? [...new Set(o.predecessorIds.filter((x): x is string => typeof x === 'string' && x.length > 0))] : undefined;
    const ratingPctOverride = typeof o.ratingPctOverride === 'number' && Number.isFinite(o.ratingPctOverride) ? clamp(o.ratingPctOverride, 50, 200) : undefined;
    const pfdPctOverride = typeof o.pfdPctOverride === 'number' && Number.isFinite(o.pfdPctOverride) ? clamp(o.pfdPctOverride, 0, 100) : undefined;
    const mostCode = optStr(o.mostCode);
    const smedType = o.smedType === 'internal' || o.smedType === 'external' ? o.smedType : undefined;
    const smedCrewIndex = typeof o.smedCrewIndex === 'number' && Number.isFinite(o.smedCrewIndex) ? clamp(Math.floor(o.smedCrewIndex), 1, 8) : undefined;
    let sop: Operation['sop'];
    if (isObj(o.sop)) {
      const anns = Array.isArray(o.sop.annotations)
        ? o.sop.annotations.filter(isObj).map((an, ai) => ({
          id: str(an.id) || `ann-${ai}`,
          kind: oneOf(an.kind, ['arrow', 'box', 'badge'] as const, 'badge'),
          x: clamp(num(an.x, 0.5), 0, 1),
          y: clamp(num(an.y, 0.5), 0, 1),
          ...(typeof an.w === 'number' && Number.isFinite(an.w) ? { w: clamp(an.w, 0.01, 1) } : {}),
          ...(typeof an.h === 'number' && Number.isFinite(an.h) ? { h: clamp(an.h, 0.01, 1) } : {}),
          ...(optStr(an.text) ? { text: str(an.text) } : {}),
          ...(optStr(an.color) ? { color: str(an.color) } : {}),
        }))
        : undefined;
      sop = {
        ...(optStr(o.sop.keyPoints) ? { keyPoints: str(o.sop.keyPoints) } : {}),
        ...(optStr(o.sop.reasons) ? { reasons: str(o.sop.reasons) } : {}),
        ...(optStr(o.sop.safetyNotes) ? { safetyNotes: str(o.sop.safetyNotes) } : {}),
        ...(optStr(o.sop.qualityCheck) ? { qualityCheck: str(o.sop.qualityCheck) } : {}),
        ...(optStr(o.sop.toolsAndParts) ? { toolsAndParts: str(o.sop.toolsAndParts) } : {}),
        ...(optStr(o.sop.snapshotDataUrl) ? { snapshotDataUrl: str(o.sop.snapshotDataUrl) } : {}),
        ...(typeof o.sop.snapshotTimeSec === 'number' && Number.isFinite(o.sop.snapshotTimeSec) ? { snapshotTimeSec: Math.max(0, o.sop.snapshotTimeSec) } : {}),
        ...(o.sop.facesBlurred === true ? { facesBlurred: true } : {}),
        ...(anns && anns.length ? { annotations: anns } : {}),
      };
    }
    let ergo: Operation['ergo'];
    if (isObj(o.ergo)) {
      ergo = {
        neck: clamp(Math.round(num(o.ergo.neck, 1)), 1, 4),
        trunk: clamp(Math.round(num(o.ergo.trunk, 1)), 1, 6),
        legs: clamp(Math.round(num(o.ergo.legs, 1)), 1, 4),
        force: clamp(Math.round(num(o.ergo.force, 0)), 0, 3),
        upperArm: clamp(Math.round(num(o.ergo.upperArm, 1)), 1, 6),
        lowerArm: clamp(Math.round(num(o.ergo.lowerArm, 1)), 1, 2),
        wrist: clamp(Math.round(num(o.ergo.wrist, 1)), 1, 3),
        coupling: clamp(Math.round(num(o.ergo.coupling, 0)), 0, 3),
        activity: clamp(Math.round(num(o.ergo.activity, 0)), 0, 3),
        ...(typeof o.ergo.postureTimeSec === 'number' && Number.isFinite(o.ergo.postureTimeSec) ? { postureTimeSec: Math.max(0, o.ergo.postureTimeSec) } : {}),
        ...(optStr(o.ergo.note) ? { note: str(o.ergo.note) } : {}),
      };
    }
    const op: Operation = {
      id: str(o.id), sequenceOrder: num(o.sequenceOrder, i), name: str(o.name, 'Operation'), code: str(o.code), scope,
      category: oneOf<Category>(o.category, ['VA', 'NNVA', 'MUDA', 'MACHINE'], 'VA'),
      defaultStationId: optStr(o.defaultStationId), defaultOperatorId: optStr(o.defaultOperatorId), defaultLocationId: optStr(o.defaultLocationId),
      batchMode: oneOf<BatchMode>(o.batchMode, ['one_piece', 'batch', 'periodic'], 'one_piece'), defaultBatchSize: Math.max(1, Math.floor(num(o.defaultBatchSize, 1))),
      defaultMudaTagIds: cleanMuda(o.defaultMudaTagIds), kaizenNote: str(o.kaizenNote),
      manualLrtOverrideSec: typeof o.manualLrtOverrideSec === 'number' && Number.isFinite(o.manualLrtOverrideSec) && o.manualLrtOverrideSec >= 0 ? o.manualLrtOverrideSec : undefined,
      maskedByMachineOpId: optStr(o.maskedByMachineOpId),
      maskedFrequencyRatio: typeof o.maskedFrequencyRatio === 'number' && Number.isFinite(o.maskedFrequencyRatio) ? clamp(o.maskedFrequencyRatio, 0, 1) : undefined,
      maskedEveryK: typeof o.maskedEveryK === 'number' && Number.isFinite(o.maskedEveryK) && o.maskedEveryK >= 1 ? Math.min(100, Math.round(o.maskedEveryK)) : undefined,
      ...(rawPreds && rawPreds.length ? { predecessorIds: rawPreds } : {}),
      ...(ratingPctOverride !== undefined ? { ratingPctOverride } : {}),
      ...(pfdPctOverride !== undefined ? { pfdPctOverride } : {}),
      ...(mostCode ? { mostCode } : {}),
      ...(o.fixedStation === true ? { fixedStation: true } : {}),
      ...(smedType ? { smedType } : {}),
      ...(smedCrewIndex !== undefined ? { smedCrewIndex } : {}),
      ...(sop ? { sop } : {}),
      ...(ergo ? { ergo } : {}),
    };
    if (f || scope === 'off_cycle') {
      op.frequencyConfig = { mode: oneOf(f?.mode, ['every_x_pieces', 'per_time_interval', 'per_changeover'] as const, 'every_x_pieces'), piecesInterval: Math.max(1, num(f?.piecesInterval, 1)), timeIntervalSec: Math.max(1, num(f?.timeIntervalSec, 28800)), manualDurationSec: manual, originStationId: optStr(f?.originStationId) };
    }
    if (op.defaultStationId && !stationIds.has(op.defaultStationId)) { w(`Operation "${op.name}" referenced a missing station; cleared.`); op.defaultStationId = undefined; }
    if (op.defaultOperatorId && !opIds.has(op.defaultOperatorId)) { w(`Operation "${op.name}" referenced a missing operator; cleared.`); op.defaultOperatorId = undefined; }
    if (op.defaultLocationId && !locIds.has(op.defaultLocationId)) { w(`Operation "${op.name}" referenced a missing location; cleared.`); op.defaultLocationId = undefined; }
    if (op.frequencyConfig?.originStationId && !stationIds.has(op.frequencyConfig.originStationId)) op.frequencyConfig.originStationId = undefined;
    return op;
  }), 'operation');
  const operationIds = new Set(operations.map(o => o.id));
  operations.forEach(o => {
    if (o.maskedByMachineOpId && (!operationIds.has(o.maskedByMachineOpId) || o.maskedByMachineOpId === o.id)) o.maskedByMachineOpId = undefined;
    if (o.predecessorIds) {
      o.predecessorIds = o.predecessorIds.filter(id => operationIds.has(id) && id !== o.id);
      if (!o.predecessorIds.length) delete o.predecessorIds;
    }
  });

  const videoIds = new Set(videos.map(v => v.id));
  const observations: Observation[] = [];
  dedupe(arr(raw.observations).map(o => ({ ...o, id: str(o.id) })) as (R & { id: string })[], 'observation').forEach(o => {
    const operationId = str(o.operationId); const operatorId = str(o.operatorId);
    if (!operationIds.has(operationId)) { w(`Observation ${o.id} dropped: unknown operation.`); return; }
    if (!opIds.has(operatorId)) { w(`Observation ${o.id} dropped: unknown operator.`); return; }
    let s = Math.max(0, num(o.startSec, 0)); let e = Math.max(0, num(o.endSec, s));
    if (e < s) { w(`Observation ${o.id}: start/end were inverted; swapped.`); [s, e] = [e, s]; }
    const stationId = optStr(o.stationId); const locationId = optStr(o.locationId); const videoId = str(o.videoId);
    if (videoId && !videoIds.has(videoId)) w(`Observation ${o.id} references a missing video (kept, cannot be replayed).`);
    const cleanedMuda = cleanMuda(o.mudaTagIds);
    let mudaDurations: Record<string, number> | undefined;
    if (isObj(o.mudaDurations)) {
      const dur = Math.max(0, e - s);
      for (const [k, v] of Object.entries(o.mudaDurations)) {
        if (cleanedMuda.includes(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          if (!mudaDurations) mudaDurations = {};
          mudaDurations[k] = Math.min(dur, v);
        }
      }
    }
    const segmentGroupId = optStr(o.segmentGroupId);
    const obsMaskOp = optStr(o.maskedByMachineOpId);
    observations.push({
      id: o.id, videoId, operationId, operatorId, startSec: s, endSec: e,
      stationId: stationId && stationIds.has(stationId) ? stationId : undefined, locationId: locationId && locIds.has(locationId) ? locationId : undefined,
      batchMode: oneOf<BatchMode>(o.batchMode, ['one_piece', 'batch', 'periodic'], 'one_piece'), batchSize: Math.max(1, Math.floor(num(o.batchSize, 1))),
      mudaTagIds: cleanedMuda, ...(mudaDurations ? { mudaDurations } : {}),
      ...(o.maskedOnce === true ? { maskedOnce: true } : {}),
      ...(obsMaskOp && operationIds.has(obsMaskOp) && obsMaskOp !== operationId ? { maskedByMachineOpId: obsMaskOp } : {}),
      ...(segmentGroupId ? { segmentGroupId } : {}), kaizenNote: str(o.kaizenNote), excluded: o.excluded === true, cycleIndex: typeof o.cycleIndex === 'number' && Number.isFinite(o.cycleIndex) ? Math.floor(o.cycleIndex) : undefined,
    });
  });

  const buffers = dedupe(arr(raw.buffers).map(b => {
    const min = Math.max(0, num(b.wipMin, 0)); const max = Math.max(min, num(b.wipMax, min)); const avg = clamp(num(b.wipAvg, min), min, max);
    const after = optStr(b.afterOperationId); const from = optStr(b.fromStationId); const to = optStr(b.toStationId); const loc = optStr(b.locationId);
    return { id: str(b.id), name: str(b.name, 'Buffer'), afterOperationId: after && operationIds.has(after) ? after : undefined, fromStationId: from && stationIds.has(from) ? from : undefined, toStationId: to && stationIds.has(to) ? to : undefined, wipMin: min, wipAvg: avg, wipMax: max, maxCapacity: Math.max(0, num(b.maxCapacity, 0)), transferBatchSize: Math.max(1, Math.floor(num(b.transferBatchSize, 1))), locationId: loc && locIds.has(loc) ? loc : undefined, note: str(b.note) };
  }), 'buffer');

  const bufferIds = new Set(buffers.map(b => b.id));
  const lraw = isObj(raw.layout) ? raw.layout : {}; const dl = defaultLayout();
  const cols = clamp(Math.floor(num(lraw.gridCols, dl.gridCols)), 1, 400); const rows = clamp(Math.floor(num(lraw.gridRows, dl.gridRows)), 1, 400);
  const blocks: LayoutBlock[] = dedupe(arr(lraw.blocks).map(b => ({ id: str(b.id), type: oneOf(b.type, ['station', 'location', 'obstacle'] as const, 'obstacle'), refId: optStr(b.refId), label: str(b.label), x: num(b.x, 0), y: num(b.y, 0), width: num(b.width, 1), height: num(b.height, 1), accessSide: oneOf(b.accessSide, ['top', 'bottom', 'left', 'right', 'center'] as const, 'bottom'), color: str(b.color, '#64748b') })), 'block')
    .filter(b => { if (b.type === 'station' && b.refId && !stationIds.has(b.refId)) { w(`Layout block "${b.label}" references a missing station; removed.`); return false; } if (b.type === 'location' && b.refId && !locIds.has(b.refId)) { w(`Layout block "${b.label}" references a missing location; removed.`); return false; } return true; })
    .map(b => normalizeBlock(b, cols, rows));
  const bg = isObj(lraw.backgroundImage) && typeof lraw.backgroundImage.dataUrl === 'string' ? { dataUrl: lraw.backgroundImage.dataUrl, opacity: clamp(num(lraw.backgroundImage.opacity, 0.4), 0, 1), scale: Math.max(0.01, num(lraw.backgroundImage.scale, 1)), offsetX: num(lraw.backgroundImage.offsetX, 0), offsetY: num(lraw.backgroundImage.offsetY, 0) } : undefined;

  const traw = isObj(raw.takt) ? raw.takt : {}; const dt = defaultTakt();
  let regimes = arr(traw.regimes).map(r => ({ id: oneOf(r.id, ['1x8', '2x8', '3x8_5d', '4x8', '5x8'] as const, '1x8'), label: str(r.label, str(r.id)), shiftsPerWeek: Math.max(0, num(r.shiftsPerWeek, 5)), daysPerWeek: clamp(num(r.daysPerWeek, 5), 1, 7) }));
  if (!regimes.length) regimes = DEFAULT_REGIMES.map(r => ({ ...r }));
  const takt = {
    mode: oneOf(traw.mode, ['direct', 'calculated'] as const, dt.mode), taktSeconds: Math.max(0, num(traw.taktSeconds, dt.taktSeconds)),
    shiftGrossMin: Math.max(0, num(traw.shiftGrossMin, dt.shiftGrossMin)), plannedBreaksMin: Math.max(0, num(traw.plannedBreaksMin, dt.plannedBreaksMin)),
    oeePct: clamp(num(traw.oeePct, dt.oeePct), 0, 100), demandPeriod: oneOf(traw.demandPeriod, ['shift', 'day', 'week', 'year'] as const, dt.demandPeriod),
    customerDemand: Math.max(0, num(traw.customerDemand, dt.customerDemand)), activeRegime: oneOf(traw.activeRegime, ['1x8', '2x8', '3x8_5d', '4x8', '5x8'] as const, dt.activeRegime),
    workingWeeksPerYear: clamp(num(traw.workingWeeksPerYear, dt.workingWeeksPerYear), 1, 53), regimes, targetCyclePct: clamp(num(traw.targetCyclePct, dt.targetCyclePct), 0, 100),
  };
  const lr = isObj(raw.lrt) ? raw.lrt : {}; const dlr = defaultLrt();
  const lrt = { tolerancePct: Math.max(0, num(lr.tolerancePct, dlr.tolerancePct)), toleranceSec: Math.max(0, num(lr.toleranceSec, dlr.toleranceSec)), minRepeats: Math.max(1, Math.floor(num(lr.minRepeats, dlr.minRepeats))), variationThresholdPct: Math.max(0, num(lr.variationThresholdPct, dlr.variationThresholdPct)) };
  const kr = isObj(raw.kaizen) ? raw.kaizen : {}; const dk = defaultKaizen();
  const moves: Record<string, string> = {};
  if (isObj(kr.moves)) for (const [k, v] of Object.entries(kr.moves)) if (operationIds.has(k) && typeof v === 'string') moves[k] = v;
  const targetTimes: Record<string, number> = {};
  if (isObj(kr.targetTimes)) for (const [k, v] of Object.entries(kr.targetTimes)) if (operationIds.has(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) targetTimes[k] = v;
  const reductionPct: Record<string, number> = {};
  if (isObj(kr.reductionPct)) for (const [k, v] of Object.entries(kr.reductionPct)) if (operationIds.has(k) && typeof v === 'number' && Number.isFinite(v)) reductionPct[k] = clamp(v, 0, 100);
  const mudaReductionPct: Record<string, number> = {};
  if (isObj(kr.mudaReductionPct)) for (const [k, v] of Object.entries(kr.mudaReductionPct)) if (mudaIds.has(k) && typeof v === 'number' && Number.isFinite(v)) mudaReductionPct[k] = clamp(v, 0, 100);
  const stationParallel: Record<string, number> = {};
  if (isObj(kr.stationParallel)) for (const [k, v] of Object.entries(kr.stationParallel)) if (stationIds.has(k) && typeof v === 'number' && Number.isFinite(v)) stationParallel[k] = clamp(Math.floor(v), 1, 10);
  const maskedOverrides: Record<string, { machineOpId: string; ratio: number; everyK?: number } | null> = {};
  if (isObj(kr.maskedOverrides)) {
    for (const [k, v] of Object.entries(kr.maskedOverrides)) {
      if (!operationIds.has(k)) continue;
      if (v === null) { maskedOverrides[k] = null; continue; }
      if (isObj(v) && typeof v.machineOpId === 'string' && operationIds.has(v.machineOpId) && v.machineOpId !== k) {
        const everyK = typeof v.everyK === 'number' && Number.isFinite(v.everyK) && v.everyK >= 1 ? clamp(Math.round(v.everyK), 1, 1000) : undefined;
        maskedOverrides[k] = { machineOpId: v.machineOpId, ratio: clamp(num(v.ratio, 1), 0, 1), ...(everyK ? { everyK } : {}) };
      }
    }
  }
  const cleanSplits = (rawSplits: unknown) => {
    const out: Record<string, { part1Name?: string; part2Name?: string; targetBar: string; secondPct: number }> = {};
    if (isObj(rawSplits)) {
      for (const [k, v] of Object.entries(rawSplits)) {
        if (operationIds.has(k) && isObj(v) && typeof v.targetBar === 'string' && v.targetBar) {
          out[k] = {
            ...(optStr(v.part1Name) ? { part1Name: String(v.part1Name) } : {}),
            ...(optStr(v.part2Name) ? { part2Name: String(v.part2Name) } : {}),
            targetBar: v.targetBar,
            secondPct: clamp(num(v.secondPct, 50), 1, 99),
          };
        }
      }
    }
    return out;
  };
  const splits = cleanSplits(kr.splits);
  const pdca = dedupe(arr(kr.pdca).map(a => {
    const capexCost = typeof a.capexCost === 'number' && Number.isFinite(a.capexCost) ? Math.max(0, a.capexCost) : undefined;
    const smedEffect = isObj(a.smedEffect) && ['externalize', 'parallelize', 'streamline'].includes(String(a.smedEffect.kind))
      ? {
        kind: a.smedEffect.kind as 'externalize' | 'parallelize' | 'streamline',
        ...(typeof a.smedEffect.targetCrewIndex === 'number' && Number.isFinite(a.smedEffect.targetCrewIndex)
          ? { targetCrewIndex: clamp(Math.floor(a.smedEffect.targetCrewIndex), 1, 8) }
          : {}),
      }
      : undefined;
    const vsmEffect = isObj(a.vsmEffect) && optStr(a.vsmEffect.bufferId) && bufferIds.has(String(a.vsmEffect.bufferId))
      ? { bufferId: String(a.vsmEffect.bufferId), targetWipAvg: Math.max(0, num(a.vsmEffect.targetWipAvg, 1)) }
      : undefined;
    const simLink = isObj(a.simLink) && ['op_reduction', 'muda_pct', 'smed', 'vsm_wip', 'station_parallel', 'op_split', 'walking', 'ergo', 'capacity'].includes(String(a.simLink.kind))
      ? {
        kind: a.simLink.kind as NonNullable<import('../types/domain').PdcaAction['simLink']>['kind'],
        ...(optStr(a.simLink.refId) ? { refId: String(a.simLink.refId) } : {}),
        ...(optStr(a.simLink.meta) ? { meta: String(a.simLink.meta) } : {}),
      }
      : undefined;
    return {
      id: str(a.id),
      title: str(a.title, 'Kaizen action'),
      phase: oneOf(a.phase, ['P', 'D', 'C', 'A'] as const, 'P'),
      source: oneOf(a.source, ['muda', 'yamazumi', 'gantt', 'pert', 'spaghetti', 'vsm', 'capacity', 'smed', 'ergo', 'sop', 'layout', 'general'] as const, 'general'),
      owner: str(a.owner),
      dueDate: str(a.dueDate),
      operationIds: Array.isArray(a.operationIds) ? [...new Set(a.operationIds.filter((i): i is string => typeof i === 'string' && operationIds.has(i)))] : [],
      mudaTagId: optStr(a.mudaTagId) && mudaIds.has(String(a.mudaTagId)) ? String(a.mudaTagId) : undefined,
      reductionMode: oneOf(a.reductionMode, ['sec', 'pct'] as const, 'sec'),
      reductionValue: Math.max(0, num(a.reductionValue, 0)),
      enabled: a.enabled !== false,
      note: str(a.note),
      ...(capexCost !== undefined ? { capexCost } : {}),
      ...(smedEffect ? { smedEffect } : {}),
      ...(vsmEffect ? { vsmEffect } : {}),
      ...(simLink ? { simLink } : {}),
    };
  }), 'pdca');
  const scenarios = dedupe(arr(kr.scenarios).map((s, idx) => {
    const smoves: Record<string, string> = {};
    if (isObj(s.moves)) for (const [k, v] of Object.entries(s.moves)) if (operationIds.has(k) && typeof v === 'string' && v) smoves[k] = v;
    const ssplits = cleanSplits(s.splits);
    const cnt = clamp(Math.floor(num(s.operatorCount, idx + 1)), 1, 20);
    return {
      id: str(s.id),
      name: str(s.name, `${cnt} operator${cnt > 1 ? 's' : ''}`),
      operatorCount: cnt,
      taktSeconds: Math.max(0, num(s.taktSeconds, 0)),
      moves: smoves,
      ...(Object.keys(ssplits).length ? { splits: ssplits } : {}),
    };
  }), 'scenario');
  const shiftScenarios: Partial<Record<'1x8' | '2x8' | '3x8_5d' | '4x8' | '5x8', string[]>> = {};
  if (isObj(kr.shiftScenarios)) {
    for (const rid of ['1x8', '2x8', '3x8_5d', '4x8', '5x8'] as const) {
      const list = kr.shiftScenarios[rid];
      if (Array.isArray(list)) shiftScenarios[rid] = list.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 6);
    }
  }
  const activeScenarioId = optStr(kr.activeScenarioId) && scenarios.some(s => s.id === kr.activeScenarioId) ? String(kr.activeScenarioId) : undefined;
  const kaizen = {
    ...dk, active: kr.active === true, moves, targetTimes,
    ...(Object.keys(reductionPct).length ? { reductionPct } : {}),
    ...(Object.keys(mudaReductionPct).length ? { mudaReductionPct } : {}),
    ...(Object.keys(stationParallel).length ? { stationParallel } : {}),
    ...(Object.keys(maskedOverrides).length ? { maskedOverrides } : {}),
    ...(Object.keys(splits).length ? { splits } : {}),
    ...(pdca.length ? { pdca } : {}),
    ...(scenarios.length ? { scenarios } : {}),
    ...(Object.keys(shiftScenarios).length ? { shiftScenarios } : {}),
    ...(activeScenarioId ? { activeScenarioId } : {}),
    virtualBars: arr(kr.virtualBars).map(v => ({ id: str(v.id), name: str(v.name, 'Support') })).filter(v => v.id),
    eliminateMuda: kr.eliminateMuda === true, eliminateVariation: kr.eliminateVariation === true,
  };

  const mr = isObj(raw.methodology) ? raw.methodology : {}; const dm = defaultMethodology();
  const capacityMeetsPct = clamp(num(mr.capacityMeetsPct, dm.capacityMeetsPct), 10, 100);
  const capacityNearPct = clamp(num(mr.capacityNearPct, dm.capacityNearPct), capacityMeetsPct, 150);
  const confRaw = mr.confidenceLevelPct;
  const confidenceLevelPct: 90 | 95 | 99 = confRaw === 90 || confRaw === 95 || confRaw === 99 ? confRaw : 95;
  const methodology = {
    referenceBasis: oneOf(mr.referenceBasis, ['lrt', 'mean', 'median', 'min'] as const, dm.referenceBasis),
    performanceRatingPct: clamp(num(mr.performanceRatingPct, dm.performanceRatingPct), 50, 200),
    pfdAllowancePct: clamp(num(mr.pfdAllowancePct, dm.pfdAllowancePct), 0, 50),
    capacityMeetsPct,
    capacityNearPct,
    cvWarningPct: clamp(num(mr.cvWarningPct, dm.cvWarningPct), 1, 100),
    walkingSpeedMps: clamp(num(mr.walkingSpeedMps, dm.walkingSpeedMps), 0.3, 3.0),
    vsmDefaultPace: oneOf(mr.vsmDefaultPace, ['takt', 'bottleneck'] as const, dm.vsmDefaultPace),
    confidenceLevelPct,
    targetPrecisionPct: clamp(num(mr.targetPrecisionPct, dm.targetPrecisionPct ?? 5), 1, 50),
  };

  const governance = isObj(raw.governance) ? {
    status: oneOf(raw.governance.status, ['draft', 'reviewed', 'approved'] as const, 'draft'),
    version: str(raw.governance.version, '1.0'),
    author: str(raw.governance.author),
    reviewer: str(raw.governance.reviewer),
    effectiveDate: str(raw.governance.effectiveDate),
  } : undefined;

  const costing = isObj(raw.costing) ? {
    currency: str(raw.costing.currency, 'EUR'),
    laborRatePerHour: Math.max(0, num(raw.costing.laborRatePerHour, 35)),
    ...(typeof raw.costing.machineDowntimeRatePerHour === 'number' && Number.isFinite(raw.costing.machineDowntimeRatePerHour) ? { machineDowntimeRatePerHour: Math.max(0, raw.costing.machineDowntimeRatePerHour) } : {}),
    ...(typeof raw.costing.changeoversPerWeek === 'number' && Number.isFinite(raw.costing.changeoversPerWeek) ? { changeoversPerWeek: Math.max(0, raw.costing.changeoversPerWeek) } : {}),
  } : undefined;

  const variantsRaw = dedupe(arr(raw.variants).map((v, vi) => {
    const mults: Record<string, number> = {};
    if (isObj(v.opMultipliers)) {
      for (const [k, mv] of Object.entries(v.opMultipliers)) {
        if (operationIds.has(k) && typeof mv === 'number' && Number.isFinite(mv) && mv >= 0) mults[k] = clamp(mv, 0, 20);
      }
    }
    return {
      id: str(v.id),
      name: str(v.name, `Variant ${vi + 1}`),
      code: str(v.code, `V${vi + 1}`),
      mixPct: clamp(num(v.mixPct, 0), 0, 100),
      ...(Object.keys(mults).length ? { opMultipliers: mults } : {}),
    };
  }), 'variant');

  const project: Project = {
    id: str(raw.id) || `prj-${Date.now().toString(36)}`, name: str(raw.name, 'Imported Study'), description: str(raw.description), schemaVersion: SCHEMA_VERSION,
    videos, stations, locations, operators, operations, observations, buffers, mudaTags,
    layout: { unitSystem: oneOf(lraw.unitSystem, ['metric_25cm', 'imperial_1ft'] as const, 'metric_25cm'), gridCols: cols, gridRows: rows, blocks, backgroundImage: bg },
    takt, lrt, methodology,
    ...(governance ? { governance } : {}),
    ...(costing ? { costing } : {}),
    ...(variantsRaw.length ? { variants: variantsRaw } : {}),
    timeUnit: oneOf(raw.timeUnit, ['sec', 'cmin', 'tmu', 'mmss'] as const, 'sec'), kaizen, updatedAt: safe(num(raw.updatedAt, Date.now()), Date.now()),
  };
  return { project, warnings };
}

export function parseProjectJson(text: string): SanitizeResult {
  try { return sanitizeProject(JSON.parse(text)); } catch { return { project: null, warnings: ['File is not valid JSON (it may be truncated or corrupted).'] }; }
}
