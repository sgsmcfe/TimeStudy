import * as XLSX from 'xlsx';
import type { Observation, Operation, Project } from '../types/domain';
import { uid } from '../data/defaults';
import { touch } from '../state/actions';

export type MatrixLayoutMode = 'sequential' | 'raw';

export interface MatrixRow {
  name: string;
  /** Duration in seconds per cycle column (undefined = blank/skipped cell). */
  values: (number | undefined)[];
}

export interface MatrixParseResult {
  rows: MatrixRow[];
  cycleCount: number;
  warnings: string[];
}

function parseNum(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().replace(/\s+/g, '').replace(',', '.');
  if (!s || s === '-' || s === '—') return undefined;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Detect whether the first non-empty row is a header row (e.g. "Operation | 1 | 2 | ... | 20"). */
function looksLikeHeader(row: unknown[]): boolean {
  const cells = row.slice(1).map(c => String(c ?? '').trim()).filter(Boolean);
  if (!cells.length) return true;
  // Textual headers like "Cycle 1", "T1", "Take 1", "Essai 1"
  if (cells.some(c => /[a-zA-Z]/.test(c))) return true;
  // Strictly ascending 1, 2, 3... integer column labels
  const nums = cells.map(c => Number(c.replace(',', '.')));
  if (nums.length >= 2 && nums.every((n, i) => Number.isInteger(n) && n === i + 1)) return true;
  return false;
}

/** Parse a 2D array (from SheetJS or CSV) into MatrixRows. */
export function parseMatrixRows(grid: unknown[][]): MatrixParseResult {
  const warnings: string[] = [];
  const nonEmpty = grid.filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim() !== ''));
  if (!nonEmpty.length) return { rows: [], cycleCount: 0, warnings: ['File is empty.'] };

  const startIdx = looksLikeHeader(nonEmpty[0]!) ? 1 : 0;
  const rows: MatrixRow[] = [];
  let maxCols = 0;

  for (let i = startIdx; i < nonEmpty.length; i++) {
    const r = nonEmpty[i]!;
    const name = String(r[0] ?? '').trim();
    if (!name) continue;
    const values: (number | undefined)[] = [];
    for (let c = 1; c < r.length; c++) values.push(parseNum(r[c]));
    // Trim trailing undefined
    while (values.length && values[values.length - 1] === undefined) values.pop();
    if (!values.length) { warnings.push(`Row "${name}" has no positive numeric values — skipped.`); continue; }
    maxCols = Math.max(maxCols, values.length);
    rows.push({ name, values });
  }
  if (!rows.length) warnings.push('No valid operation rows found (expected operation name in column A and durations in seconds in columns B+).');
  return { rows, cycleCount: maxCols, warnings };
}

/** Parse an ArrayBuffer (.xlsx / .xls) or UTF-8 string (.csv / .tsv). */
export function parseMatrixFile(data: ArrayBuffer | string): MatrixParseResult {
  try {
    const wb = typeof data === 'string'
      ? XLSX.read(data, { type: 'string', raw: true })
      : XLSX.read(data, { type: 'array', raw: true });
    const first = wb.SheetNames[0];
    if (!first || !wb.Sheets[first]) return { rows: [], cycleCount: 0, warnings: ['No worksheet found in file.'] };
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[first]!, { header: 1, defval: '' });
    return parseMatrixRows(grid);
  } catch (e) {
    return { rows: [], cycleCount: 0, warnings: [`Could not parse file: ${String(e)}`] };
  }
}

export interface MatrixImportSummary {
  project: Project;
  videoId: string;
  addedOps: number;
  addedObs: number;
  cycleCount: number;
  warnings: string[];
}

/**
 * Apply parsed matrix rows to a Project:
 * - Reuses existing operations with matching name (case-insensitive) or creates new cyclic operations.
 * - Creates a virtual video timeline ("Imported — <label>") so observations appear on Timeline & Observed Gantt.
 * - Mode 'sequential' (default): Cycle 1 chains Op1 -> Op2 -> ... -> OpN, then Cycle 2 resumes Op1 immediately after.
 * - Mode 'raw': Each operation's observations are placed back-to-back starting at 0s for manual Gantt arrangement.
 */
export function applyMatrixToProject(
  project: Project,
  parsed: MatrixParseResult,
  opts: { mode?: MatrixLayoutMode; label?: string; operatorId?: string; stationId?: string } = {},
): MatrixImportSummary {
  const mode = opts.mode ?? 'sequential';
  let p: Project = {
    ...project,
    operators: [...project.operators],
    stations: [...project.stations],
    operations: [...project.operations],
    observations: [...project.observations],
    videos: [...project.videos],
  };

  let operatorId = opts.operatorId && p.operators.some(o => o.id === opts.operatorId) ? opts.operatorId : p.operators[0]?.id;
  if (!operatorId) {
    const op0 = { id: uid('opr'), name: 'Operator 1', code: 'OP1', color: '#2563eb', role: 'line' as const };
    p.operators.push(op0);
    operatorId = op0.id;
  }
  const defaultStationId = opts.stationId && p.stations.some(s => s.id === opts.stationId) ? opts.stationId : p.stations[0]?.id;

  const videoId = uid('vid');
  let maxSeq = p.operations.reduce((m, o) => Math.max(m, o.sequenceOrder), 0);
  let addedOps = 0;

  const opList: Operation[] = parsed.rows.map(r => {
    const existing = p.operations.find(o => o.name.trim().toLowerCase() === r.name.trim().toLowerCase());
    if (existing) return existing;
    maxSeq += 1;
    const created: Operation = {
      id: uid('op'), sequenceOrder: maxSeq, name: r.name, code: `OP${p.operations.length + 1}`,
      scope: 'cyclic', category: 'VA', defaultOperatorId: operatorId, defaultStationId,
      batchMode: 'one_piece', defaultBatchSize: 1, defaultMudaTagIds: [], kaizenNote: '',
    };
    p.operations.push(created);
    addedOps++;
    return created;
  });

  const newObs: Observation[] = [];
  let maxEnd = 0;

  if (mode === 'sequential') {
    let cursor = 0;
    for (let c = 0; c < parsed.cycleCount; c++) {
      for (let r = 0; r < parsed.rows.length; r++) {
        const dur = parsed.rows[r]!.values[c];
        if (!dur || !(dur > 0)) continue;
        const op = opList[r]!;
        const start = +cursor.toFixed(3);
        const end = +(cursor + dur).toFixed(3);
        cursor = end;
        maxEnd = Math.max(maxEnd, end);
        newObs.push({
          id: uid('obs'), videoId, operationId: op.id,
          operatorId: op.defaultOperatorId ?? operatorId,
          stationId: op.defaultStationId ?? defaultStationId,
          locationId: op.defaultLocationId,
          startSec: start, endSec: end,
          batchMode: op.batchMode, batchSize: Math.max(1, op.defaultBatchSize || 1),
          mudaTagIds: [...op.defaultMudaTagIds], kaizenNote: '', excluded: false, cycleIndex: c,
        });
      }
    }
  } else {
    for (let r = 0; r < parsed.rows.length; r++) {
      let cursor = 0;
      const op = opList[r]!;
      for (let c = 0; c < parsed.cycleCount; c++) {
        const dur = parsed.rows[r]!.values[c];
        if (!dur || !(dur > 0)) continue;
        const start = +cursor.toFixed(3);
        const end = +(cursor + dur).toFixed(3);
        cursor = end;
        maxEnd = Math.max(maxEnd, end);
        newObs.push({
          id: uid('obs'), videoId, operationId: op.id,
          operatorId: op.defaultOperatorId ?? operatorId,
          stationId: op.defaultStationId ?? defaultStationId,
          locationId: op.defaultLocationId,
          startSec: start, endSec: end,
          batchMode: op.batchMode, batchSize: Math.max(1, op.defaultBatchSize || 1),
          mudaTagIds: [...op.defaultMudaTagIds], kaizenNote: '', excluded: false, cycleIndex: c,
        });
      }
    }
  }

  p.videos.push({
    id: videoId,
    name: opts.label?.trim() ? `Table · ${opts.label.trim()}` : 'Imported Time Table',
    durationSec: Math.max(10, Math.ceil(maxEnd)),
    fileName: opts.label ?? 'imported-table.xlsx',
    isSyntheticDemo: false,
  });
  p.observations.push(...newObs);
  p = touch(p);

  return { project: p, videoId, addedOps, addedObs: newObs.length, cycleCount: parsed.cycleCount, warnings: parsed.warnings };
}

/** Download a ready-to-fill 20-cycle Excel template (rows = operations, cols = 1..20). */
export function downloadMatrixTemplate(): void {
  const header = ['Operation', ...Array.from({ length: 20 }, (_, i) => i + 1)];
  const sample = [
    header,
    ['Load & clamp part', 8.2, 8.0, 8.4, 8.1, 8.3],
    ['Torque 4 bolts', 15.4, 15.8, 15.2, 16.1, 15.5],
    ['Visual check & unload', 5.1, 5.0, 5.2, 5.1, 5.3],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sample), 'TimeStudy Matrix');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
  const blob = new Blob([buf as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'timestudy-matrix-template.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
