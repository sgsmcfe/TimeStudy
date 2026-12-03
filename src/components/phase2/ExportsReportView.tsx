import { useRef, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { Card, Seg, pageTitle } from '../common';
import { downloadStudyWorkbook, SHEET_NAMES } from '../../export/excelExport';
import { downloadMatrixTemplate, type MatrixLayoutMode } from '../../export/matrixImport';
import { downloadProjectJson, projectFileName, supportsFolderAutosave } from '../../storage/persistence';
import { printReport } from '../../export/imageExport';

export function ExportsReportView() {
  const { project, ui, store } = useStudy();
  const fileRef = useRef<HTMLInputElement>(null);
  const matrixRef = useRef<HTMLInputElement>(null);
  const [matrixMode, setMatrixMode] = useState<MatrixLayoutMode>('sequential');

  const onMatrixFile = async (f: File | undefined) => {
    if (!f) return;
    const isText = /\.(csv|tsv|txt)$/i.test(f.name);
    const data = isText ? await f.text() : await f.arrayBuffer();
    if (store.importMatrix(data, { mode: matrixMode, label: f.name.replace(/\.[^.]+$/, '') })) {
      store.setView('gantt');
    }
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
              <button className="btn primary" id="btn-import-matrix" onClick={() => matrixRef.current?.click()}>📊 Import .xlsx / .csv…</button>
              <button className="btn" id="btn-matrix-template" onClick={() => downloadMatrixTemplate()}>⬇ Template (.xlsx)</button>
              <input ref={matrixRef} type="file" accept=".xlsx,.xls,.csv,.tsv" hidden data-testid="input-import-matrix"
                onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; await onMatrixFile(f); }} />
            </div>
          </div>
        </Card>
        <Card title="Project file (.json)">
          <p className="muted small">Full backup of the study (observations, layout, settings). Videos are referenced by name only and must be relinked.</p>
          <div className="row wrap">
            <button className="btn" id="btn-export-json" onClick={() => downloadProjectJson(project)}>⬇ Export .timestudy.json</button>
            <button className="btn" id="btn-import-json" onClick={() => fileRef.current?.click()}>⬆ Import project…</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden data-testid="input-import-json" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await store.importText(await f.text()); }} />
          </div>
        </Card>
        <Card title="Autosave folder">
          {supportsFolderAutosave() ? (
            <>
              <p className="muted small">The study is written automatically (≈1 s after each change) to <b>{ui.autosave.folder || '— no folder chosen —'}</b> as <span className="mono">{projectFileName(project)}</span>.</p>
              <div className="row wrap">
                <button className="btn" id="btn-choose-folder" onClick={() => void store.autosaver.chooseFolder().then(ok => { if (ok) void store.flushSave(); })}>📁 Choose folder…</button>
                {ui.autosave.status === 'needs_permission' ? <button className="btn primary" onClick={() => void store.autosaver.reconnect()}>Reconnect</button> : null}
                {ui.autosave.folder ? <button className="btn ghost" onClick={() => void store.autosaver.forget()}>Stop autosave</button> : null}
              </div>
            </>
          ) : <p className="muted small">Folder autosave needs Chrome or Edge. Your work is still saved in the browser storage; use Export .json for backups.</p>}
        </Card>
        <Card title="A3 report / PDF">
          <p className="muted small">Opens the browser print dialog with an A3 landscape layout. Choose “Save as PDF”. Each chart also has its own ⬇ PNG button.</p>
          <div className="row wrap">
            <button className="btn" id="btn-print" onClick={() => { store.setView('overview'); setTimeout(printReport, 200); }}>🖨 Print executive overview</button>
            <button className="btn" onClick={() => printReport()}>🖨 Print this page</button>
          </div>
        </Card>
      </div>
    </div>
  );
}
