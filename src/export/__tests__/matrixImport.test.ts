// @vitest-environment node
import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseMatrixFile, applyMatrixToProject } from '../matrixImport';
import { emptyProject } from '../../data/defaults';

describe('matrix import (operations × cycles)', () => {
  it('imports an Excel workbook in sequential mode by default: Op1->Op2->Op3 then Cycle 2 Op1 right after', () => {
    const aoa = [
      ['Operation', 1, 2, 3],
      ['Op 1', 10, 11, 10],
      ['Op 2', 5, 6, 5],
      ['Op 3', 8, 8, 9],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = parseMatrixFile(buf);
    expect(parsed.rows.length).toBe(3);
    expect(parsed.cycleCount).toBe(3);

    const res = applyMatrixToProject(emptyProject('Matrix Test'), parsed, { mode: 'sequential', label: 'line1' });
    expect(res.addedOps).toBe(3);
    expect(res.addedObs).toBe(9);

    const obs = res.project.observations;
    // Cycle 1: Op1 [0..10], Op2 [10..15], Op3 [15..23]
    expect([obs[0]!.startSec, obs[0]!.endSec]).toEqual([0, 10]);
    expect([obs[1]!.startSec, obs[1]!.endSec]).toEqual([10, 15]);
    expect([obs[2]!.startSec, obs[2]!.endSec]).toEqual([15, 23]);
    // Cycle 2 resumes Op1 immediately at 23: [23..34]
    expect([obs[3]!.startSec, obs[3]!.endSec]).toEqual([23, 34]);
    expect(obs[3]!.cycleIndex).toBe(1);
    expect(obs[3]!.operationId).toBe(obs[0]!.operationId);
  });

  it('supports French decimal commas in CSV and raw mode starting at 0s', () => {
    const csv = 'Operation;1;2\nVisser;12,5;13,0\nContrôler;4,5;4,2\n';
    const parsed = parseMatrixFile(csv);
    expect(parsed.rows.length).toBe(2);
    expect(parsed.rows[0]!.values).toEqual([12.5, 13]);

    const res = applyMatrixToProject(emptyProject('Raw Test'), parsed, { mode: 'raw' });
    const visserId = res.project.operations[0]!.id;
    const controlerId = res.project.operations[1]!.id;
    const vObs = res.project.observations.filter(o => o.operationId === visserId);
    const cObs = res.project.observations.filter(o => o.operationId === controlerId);
    expect([vObs[0]!.startSec, vObs[0]!.endSec]).toEqual([0, 12.5]);
    expect([vObs[1]!.startSec, vObs[1]!.endSec]).toEqual([12.5, 25.5]);
    expect([cObs[0]!.startSec, cObs[0]!.endSec]).toEqual([0, 4.5]);
  });

  it('handles empty or invalid input without crashing', () => {
    expect(parseMatrixFile('').rows).toEqual([]);
    expect(parseMatrixFile('Operation,1,2\nEmptyOp,,-\n').rows).toEqual([]);
  });
});
