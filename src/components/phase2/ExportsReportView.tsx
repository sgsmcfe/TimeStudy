import { useMemo, useRef, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useFmt } from './shared';
import { Card, Seg, pageTitle } from '../common';
import { Icon } from '../Icons';
import { downloadStudyWorkbook, SHEET_NAMES } from '../../export/excelExport';
import { downloadMatrixTemplate, type MatrixLayoutMode } from '../../export/matrixImport';
import { downloadProjectJson, projectFileName, supportsFolderAutosave } from '../../storage/persistence';
import { printReport } from '../../export/imageExport';
import { sanitizeProject } from '../../engine/sanitizer';
import { compareStudies } from '../../engine/studyDiff';
import type { Project } from '../../types/domain';

export function ExportsReportView() {
  const { project, ui, store } = useStudy();
  const fmt = useFmt();
  const fileRef = useRef<HTMLInputElement>(null);
  const matrixRef = useRef<HTMLInputElement>(null);
  const diffRef = useRef<HTMLInputElement>(null);
  const [matrixMode, setMatrixMode] = useState<MatrixLayoutMode>('sequential');
  const [diffMode, setDiffMode] = useState<'none' | 'sim' | 'file'>('none');
  const [diffBase, setDiffBase] = useState<Project | null>(null);

  const onMatrixFile = async (f: File | undefined) => {
    if (!f) return;
    const isText = /\.(csv|tsv|txt)$/i.test(f.name);
    const data = isText ? await f.text() : await f.arrayBuffer();
    if (store.importMatrix(data, { mode: matrixMode, label: f.name.replace(/\.[^.]+$/, '') })) {
      store.setView('gantt');
    }
  };

  const onDiffFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as unknown;
      const res = sanitizeProject(parsed);
      if (!res.project) {
        store.toast(`Invalid baseline study: ${res.warnings[0] ?? 'unknown format'}`);
        return;
      }
      setDiffBase(res.project);
      setDiffMode('file');
    } catch (e) {
      store.toast(`Could not read baseline JSON: ${String(e)}`);
    }
  };

  const diffResult = useMemo(() => {
    if (diffMode === 'file' && diffBase) return compareStudies(diffBase, project);
    if (diffMode === 'sim') {
      const t0: Project = { ...project, name: `${project.name} (Measured T0)`, kaizen: { ...project.kaizen, active: false } };
      const t1: Project = { ...project, name: `${project.name} (Kaizen Sim T1)`, kaizen: { ...project.kaizen, active: true } };
      return compareStudies(t0, t1);
    }
    return null;
  }, [diffMode, diffBase, project]);

  const fmtMetric = (v: number, unit: string) => (unit === 's' ? fmt(v) : `${v.toFixed(1)} ${unit}`);
  const fmtDelta = (d: number, unit: string) => {
    const sign = d > 1e-6 ? '+' : d < -1e-6 ? '-' : '';
    return unit === 's' ? `${sign}${fmt(Math.abs(d))}` : `${d > 1e-6 ? '+' : ''}${d.toFixed(1)} ${unit}`;
  };

  return (
    <div id="view-exports">
      {pageTitle('Exports & Report', 'Everything stays on your computer — exports and imports are processed locally in the browser')}
      <div className="grid2">
        <Card title="Excel workbook">
          <p className="muted small">{SHEET_NAMES.length} sheets: {SHEET_NAMES.join(' · ')}</p>
          <button className="btn primary" id="btn-export-xlsx" onClick={() => { try { downloadStudyWorkbook(project); store.toast('Excel workbook downloaded'); } catch (e) { store.toast(`Export failed: ${String(e)}`); } }}>⬇ Download .xlsx</button>
        </Card>
        <Card title="Import Time Study Matrix (.xlsx / .csv)" id="card-matrix-import">
          <p className="muted small">Rows = operation names (col A), columns = takes 1..20+ (cols B+), cells = seconds. Automatically builds the Gantt &amp; Yamazumi.</p>
          <div className="col">
            <Seg<MatrixLayoutMode> label="Matrix timeline layout" value={matrixMode} onChange={setMatrixMode}
              options={[{ v: 'sequential', l: 'Chained cycles (default)' }, { v: 'raw', l: 'Raw from 0 s' }]} />
            <div className="row wrap">
              <button className="btn primary" id="btn-import-matrix" onClick={() => matrixRef.current?.click()}><Icon name="table" size={14} /> Import .xlsx / .csv…</button>
              <button className="btn" id="btn-matrix-template" onClick={() => downloadMatrixTemplate()}><Icon name="download" size={14} /> Template (.xlsx)</button>
              <input ref={matrixRef} type="file" accept=".xlsx,.xls,.csv,.tsv" hidden data-testid="input-import-matrix"
                onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; await onMatrixFile(f); }} />
            </div>
          </div>
        </Card>
        <Card title="Project file (.json)">
          <p className="muted small">Full backup of the study (observations, layout, settings). Videos are referenced by name only and must be relinked.</p>
          <div className="row wrap">
            <button className="btn" id="btn-export-json" onClick={() => downloadProjectJson(project)}><Icon name="download" size={14} /> Export .timestudy.json</button>
            <button className="btn" id="btn-import-json" onClick={() => fileRef.current?.click()}>⬆ Import project…</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden data-testid="input-import-json" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await store.importText(await f.text()); }} />
          </div>
        </Card>
        <Card title="Autosave folder">
          {supportsFolderAutosave() ? (
            <>
              <p className="muted small">The study is written automatically (≈1 s after each change) to <b>{ui.autosave.folder || '— no folder chosen —'}</b> as <span className="mono">{projectFileName(project)}</span>.</p>
              <div className="row wrap">
                <button className="btn" id="btn-choose-folder" onClick={() => void store.autosaver.chooseFolder().then(ok => { if (ok) void store.flushSave(); })}><Icon name="folder" size={14} /> Choose folder…</button>
                {ui.autosave.status === 'needs_permission' ? <button className="btn primary" onClick={() => void store.autosaver.reconnect()}>Reconnect</button> : null}
                {ui.autosave.folder ? <button className="btn ghost" onClick={() => void store.autosaver.forget()}>Stop autosave</button> : null}
              </div>
            </>
          ) : <p className="muted small">Folder autosave needs Chrome or Edge. Your work is still saved in the browser storage; use Export .json for backups.</p>}
        </Card>
        <Card title="A3 report / PDF">
          <p className="muted small">Opens the browser print dialog with an A3 landscape layout. Choose “Save as PDF”. Each chart also has its own PNG export button.</p>
          <div className="row wrap">
            <button className="btn" id="btn-print" onClick={() => { store.setView('overview'); setTimeout(printReport, 200); }}><Icon name="printer" size={14} /> Print executive overview</button>
            <button className="btn" onClick={() => printReport()}><Icon name="printer" size={14} /> Print this page</button>
          </div>
        </Card>
      </div>

      <div style={{ height: 14 }} />
      <Card title="Compare Baseline T0 vs Follow-up T1 / Kaizen Realization" id="card-study-diff" actions={
        <div className="row wrap">
          <button className="btn sm primary" id="btn-diff-sim" onClick={() => { setDiffBase(null); setDiffMode('sim'); }}>
            ⇄ Compare Measured (T0) vs Active Simulation (T1)
          </button>
          <button className="btn sm" id="btn-diff-file" onClick={() => diffRef.current?.click()}>⬆ Load Baseline T0 (.timestudy.json)…</button>
          <input ref={diffRef} id="in-diff-file" type="file" accept=".json,application/json" hidden
            onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; await onDiffFile(f); }} />
          {diffResult ? <button className="btn sm ghost" onClick={() => { setDiffMode('none'); setDiffBase(null); }}>Clear</button> : null}
        </div>
      }>
        {diffResult ? (
          <div className="col" style={{ gap: 12 }}>
            <div className="tablewrap">
              <table className="t" id="table-study-diff-kpis">
                <thead><tr><th>KPI</th><th className="num">Base ({diffResult.baseName})</th><th className="num">Target ({diffResult.targetName})</th><th className="num">Δ</th><th className="num">Δ %</th><th>Trend</th></tr></thead>
                <tbody>
                  {diffResult.kpis.map(k => (
                    <tr key={k.label}>
                      <td><b>{k.label}</b></td>
                      <td className="num mono">{fmtMetric(k.baseVal, k.unit)}</td>
                      <td className="num mono"><b>{fmtMetric(k.targetVal, k.unit)}</b></td>
                      <td className="num mono" style={{ color: k.improved ? 'var(--ok)' : Math.abs(k.delta) < 1e-6 ? undefined : 'var(--bad)' }}>{fmtDelta(k.delta, k.unit)}</td>
                      <td className="num mono">{k.deltaPct >= 0 ? '+' : ''}{k.deltaPct.toFixed(1)}%</td>
                      <td>{Math.abs(k.delta) < 1e-6 ? <span className="badge">Unchanged</span> : k.improved ? <span className="badge good">Improved</span> : <span className="badge bad">Regressed</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tablewrap" style={{ maxHeight: 340 }}>
              <table className="t" id="table-study-diff">
                <thead><tr><th>Operation</th><th>Cat</th><th className="num">Base T0</th><th className="num">Planned Sim</th><th className="num">Target T1</th><th className="num">Δ</th><th className="num">Δ %</th><th className="num">Realization %</th></tr></thead>
                <tbody>
                  {diffResult.ops.map(op => (
                    <tr key={op.operationId}>
                      <td><b>{op.name}</b></td>
                      <td><span className="badge">{op.category}</span></td>
                      <td className="num mono">{fmt(op.baseSec)}</td>
                      <td className="num mono muted">{fmt(op.simulatedSec)}</td>
                      <td className="num mono"><b>{fmt(op.actualSec)}</b></td>
                      <td className="num mono" style={{ color: op.deltaSec < -1e-6 ? 'var(--ok)' : op.deltaSec > 1e-6 ? 'var(--bad)' : undefined }}>{fmtDelta(op.deltaSec, 's')}</td>
                      <td className="num mono">{op.deltaPct >= 0 ? '+' : ''}{op.deltaPct.toFixed(1)}%</td>
                      <td className="num mono">{op.realizationPct > 0 ? `${op.realizationPct.toFixed(0)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={{ fontWeight: 700, background: 'var(--panel-2)' }}>
                    <td colSpan={2}>Total Cycle Sum</td>
                    <td className="num mono">{fmt(diffResult.totalBaseSec)}</td>
                    <td className="num" />
                    <td className="num mono">{fmt(diffResult.totalTargetSec)}</td>
                    <td className="num mono" style={{ color: diffResult.totalDeltaSec < -1e-6 ? 'var(--ok)' : undefined }}>{fmtDelta(diffResult.totalDeltaSec, 's')}</td>
                    <td className="num mono">{diffResult.totalDeltaPct >= 0 ? '+' : ''}{diffResult.totalDeltaPct.toFixed(1)}%</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ) : (
          <p className="muted small" style={{ margin: 0 }}>
            Upload a previously exported <code>.timestudy.json</code> baseline study (T0) to measure post-Kaizen realization against your current study (T1), or click <b>Compare Measured vs Active Simulation</b> to preview all deltas immediately.
          </p>
        )}
      </Card>
    </div>
  );
}
