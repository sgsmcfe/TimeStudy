import { useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import {
  addOperation, updateOperation, deleteOperation, moveOperationOrder, sortedOps, addOperator, addStation, addLocation, addMudaTag,
  removeStation, removeLocation, removeOperator, parseOffCycleCsv, defaultFrequency, touch, isSmedOp,
} from '../../state/actions';
import { Check, NumField } from '../common';
import { Icon } from '../Icons';
import { parseBasicMost, timecode } from '../../engine/timeFormat';
import { wouldCreateCycle } from '../../engine/pert';
import { computeReba, computeRula, defaultErgoAssessment } from '../../engine/ergonomics';
import { captureOperationSnapshot } from '../../utils/videoSnapshot';
import type { BatchMode, Category, ErgoAssessment, FrequencyMode, LocationKind, Operation } from '../../types/domain';

type Tab = 'inspector' | 'operations' | 'setup';

export function SmartInspectorPanel({ initialTab = 'inspector' }: { initialTab?: Tab } = {}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  return (
    <div id="inspector">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'inspector'} id="tab-inspector" className={tab === 'inspector' ? 'on' : ''} onClick={() => setTab('inspector')}>Inspector</button>
        <button role="tab" aria-selected={tab === 'operations'} id="tab-operations" className={tab === 'operations' ? 'on' : ''} onClick={() => setTab('operations')}>Operations</button>
        <button role="tab" aria-selected={tab === 'setup'} id="tab-setup" className={tab === 'setup' ? 'on' : ''} onClick={() => setTab('setup')}>Line Setup</button>
      </div>
      <div style={{ padding: 12 }}>
        {tab === 'inspector' ? <ObservationInspector /> : tab === 'operations' ? <OperationsTab /> : <LineSetupTab />}
      </div>
    </div>
  );
}

export function ObservationInspector() {
  const { project, ui, store } = useStudy();
  const o = project.observations.find(x => x.id === ui.selectedObsId);
  if (!o) {
    const n = project.observations.filter(x => x.videoId === ui.activeVideoId).length;
    return (
      <div className="col">
        <p className="muted">Select a bar in the timeline to edit it.</p>
        <p className="small faint">{n} observation(s) on this video · {project.observations.length} in the study.</p>
        <h4>Keyboard shortcuts</h4>
        <table className="t small"><tbody>
          {[['Enter', 'Next step (active operator)'], ['S', 'Stop current step (no chain)'], ['/', 'Jump to any operation (search)'], ['O / Alt+1–9', 'Switch operator'], ['Space', 'Play / pause'], ['← / →', 'Previous / next frame'], ['Shift + ← / →', 'Back / forward 5 s'], ['1 – 9', 'Start / stop visible op n'], ['M', 'Tag selected bar as Muda (Motion)'], ['Esc', 'Cancel open captures'], ['Delete', 'Delete selected bar'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo']].map(([k, v]) => <tr key={k}><td className="mono">{k}</td><td>{v}</td></tr>)}
        </tbody></table>
      </div>
    );
  }
  const op = project.operations.find(x => x.id === o.operationId);
  const dur = o.endSec - o.startSec;
  return (
    <div className="col" id="obs-inspector">
      <div className="row"><h3 className="grow">{op?.name ?? 'Operation'}</h3><span className="mono">{dur.toFixed(2)} s</span></div>
      <div className="row wrap">
        <label className="field">Start (s)<NumField id="obs-start" value={+o.startSec.toFixed(2)} min={0} onChange={v => store.editObs(o.id, { startSec: Math.min(v, o.endSec) })} /></label>
        <label className="field">End (s)<NumField id="obs-end" value={+o.endSec.toFixed(2)} min={0} onChange={v => store.editObs(o.id, { endSec: Math.max(v, o.startSec) })} /></label>
        <button className="btn sm" onClick={() => store.media.seek(o.startSec)}>Go to start</button>
      </div>
      <div className="row wrap">
        <button className="btn sm" title="Shift observation 1s earlier" onClick={() => store.moveObs(o.id, Math.max(0, o.startSec - 1))}>← -1s</button>
        <button className="btn sm" title="Shift observation 1s later" onClick={() => store.moveObs(o.id, o.startSec + 1)}>+1s →</button>
        <button className="btn sm" title="Move entire observation to playhead (keeps duration)" onClick={() => store.moveObs(o.id, store.media.state.time)}>↦ Move to playhead</button>
      </div>
      <div className="row wrap">
        <button className="btn sm" title="Set start at playhead" onClick={() => store.editObs(o.id, { startSec: Math.min(store.media.state.time, o.endSec) })}>Start ← playhead</button>
        <button className="btn sm" title="Set end at playhead" onClick={() => store.editObs(o.id, { endSec: Math.max(store.media.state.time, o.startSec) })}>End ← playhead</button>
        <button className="btn sm" title="Split at playhead" onClick={() => store.splitObs(o.id, store.media.state.time)}><Icon name="scissors" size={12} /> Split</button>
      </div>
      <div className="col" id="obs-segment-link" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 4, gap: 6 }}>
        <div className="row wrap">
          <label className="field">Cycle #<NumField id="obs-cycle" int min={1} width={64} value={(o.cycleIndex ?? 0) + 1} onChange={v => store.editObs(o.id, { cycleIndex: Math.max(0, v - 1) })} /></label>
          <span className="spacer" />
          {o.segmentGroupId ? (() => {
            const group = project.observations.filter(x => x.operationId === o.operationId && x.segmentGroupId === o.segmentGroupId);
            const total = group.reduce((s, x) => s + Math.max(0, x.endSec - x.startSec), 0);
            return (
              <span className="row small">
                <span className="badge good"><Icon name="link" size={11} /> {group.length} parts · {total.toFixed(1)} s</span>
                <button type="button" className="btn sm ghost" id="btn-unlink-seg" onClick={() => store.unlinkObservationSegment(o.id)}>Unlink</button>
              </span>
            );
          })() : <span className="small faint">Interrupted op? Link parts below</span>}
        </div>
        {(() => {
          const peers = project.observations
            .filter(x => x.operationId === o.operationId && x.id !== o.id && (!o.segmentGroupId || x.segmentGroupId !== o.segmentGroupId))
            .sort((a, b) => a.startSec - b.startSec);
          if (!peers.length) return null;
          return (
            <label className="field">Link as same occurrence with
              <select id="sel-link-segment" value="" onChange={e => { if (e.target.value) store.linkObservationSegments(o.id, e.target.value); }}>
                <option value="">— pick another segment of "{op?.name ?? ''}" —</option>
                {peers.map(x => <option key={x.id} value={x.id}>{timecode(x.startSec)} → {timecode(x.endSec)} ({(x.endSec - x.startSec).toFixed(1)} s){x.cycleIndex !== undefined ? ` · #${x.cycleIndex + 1}` : ''}</option>)}
              </select>
            </label>
          );
        })()}
      </div>
      <label className="field">Operation
        <select id="obs-operation" value={o.operationId} onChange={e => store.editObs(o.id, { operationId: e.target.value })}>
          {sortedOps(project).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="field">Operator
        <select id="obs-operator" value={o.operatorId} onChange={e => store.editObs(o.id, { operatorId: e.target.value })}>
          {project.operators.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="field">Station
        <select id="obs-station" value={o.stationId ?? ''} onChange={e => store.editObs(o.id, { stationId: e.target.value || undefined })}>
          <option value="">— none / off-station —</option>
          {project.stations.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="field">Location (rack, tools, supermarket…)
        <select id="obs-location" value={o.locationId ?? ''} onChange={e => store.editObs(o.id, { locationId: e.target.value || undefined })}>
          <option value="">— none —</option>
          {project.locations.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <div className="row wrap">
        <label className="field">Mode
          <select id="obs-batchmode" value={o.batchMode} onChange={e => store.editObs(o.id, { batchMode: e.target.value as BatchMode, batchSize: e.target.value === 'one_piece' ? 1 : o.batchSize })}>
            <option value="one_piece">One piece</option><option value="batch">Batch</option><option value="periodic">Periodic</option>
          </select>
        </label>
        <label className="field">Batch size<NumField id="obs-batchsize" int min={1} value={o.batchSize} onChange={v => store.editObs(o.id, { batchSize: v })} /></label>
        <span className="small muted">Unit: {(dur / Math.max(1, o.batchSize)).toFixed(2)} s/pc</span>
      </div>
      <h4>Muda / optimization</h4>
      <div className="row wrap" id="obs-muda">
        {project.mudaTags.map(t => (
          <button key={t.id} className={`chip ${o.mudaTagIds.includes(t.id) ? 'on' : ''}`} onClick={() => store.toggleMuda(o.id, t.id)}><span className="dot" style={{ background: t.color }} />{t.name}</button>
        ))}
      </div>
      {o.mudaTagIds.length ? (
        <div className="col" id="obs-muda-durations" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6, gap: 6 }}>
          <span className="small muted">Real Muda duration (s) — leave blank for auto (Δ vs LRT)</span>
          {o.mudaTagIds.map(mid => {
            const tag = project.mudaTags.find(t => t.id === mid);
            const val = o.mudaDurations?.[mid];
            return (
              <div key={mid} className="row small">
                <span className="dot" style={{ background: tag?.color ?? 'var(--muda)' }} />
                <span className="grow">{tag?.name ?? mid}</span>
                <input type="number" min={0} max={+dur.toFixed(2)} step="0.1" style={{ width: 72 }} placeholder="auto"
                  aria-label={`Muda duration for ${tag?.name ?? mid}`} data-muda-dur={mid}
                  value={val ?? ''}
                  onChange={e => store.setMudaDuration(o.id, mid, e.target.value === '' ? undefined : Number(e.target.value))} />
                <span className="muted">s</span>
                <button type="button" className="btn sm ghost" title="Set to full observation duration" onClick={() => store.setMudaDuration(o.id, mid, +dur.toFixed(2))}>100%</button>
              </div>
            );
          })}
        </div>
      ) : null}
      <label className="field">Kaizen note<textarea id="obs-note" rows={2} value={o.kaizenNote} onChange={e => store.editObs(o.id, { kaizenNote: e.target.value })} placeholder="Observed problem / improvement idea" /></label>
      <div className="row">
        <Check checked={o.excluded} onChange={b => store.editObs(o.id, { excluded: b })} label="Exclude from statistics" />
        <span className="spacer" />
        <button className="btn sm danger" id="btn-delete-obs" onClick={() => store.removeObs(o.id)}><Icon name="trash" size={13} /> Delete</button>
      </div>
      <p className="small faint">{timecode(o.startSec)} → {timecode(o.endSec)} · cycle #{(o.cycleIndex ?? 0) + 1}</p>
    </div>
  );
}

export function OperationsTab() {
  const { project, store } = useStudy();
  const [name, setName] = useState('');
  const [csv, setCsv] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const ops = sortedOps(project);
  const add = (scope: Operation['scope']) => {
    store.commit(p => addOperation(p, { name, scope, category: scope === 'off_cycle' ? 'NNVA' : 'VA', batchMode: scope === 'off_cycle' ? 'periodic' : 'one_piece' }).project);
    setName('');
  };
  const addSmed = () => {
    store.quickAddSmedOperation(name || `Changeover step ${project.operations.filter(isSmedOp).length + 1}`);
    setName('');
  };
  return (
    <div className="col">
      <div className="row">
        <input type="text" id="new-op-name" className="grow" placeholder="New operation / SMED step name" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add('cyclic'); }} />
      </div>
      <div className="row wrap">
        <button className="btn primary sm" id="btn-add-op" onClick={() => add('cyclic')}>＋ Cyclic</button>
        <button className="btn sm" id="btn-add-offcycle" onClick={() => add('off_cycle')}>＋ Off-cycle</button>
        <button className="btn sm" id="btn-add-smed-step" onClick={addSmed}>⚡＋ SMED Step</button>
      </div>
      <div className="col" style={{ gap: 4 }}>
        {ops.map((op, i) => {
          const smed = isSmedOp(op);
          return (
            <div key={op.id} className="card" style={{ boxShadow: 'none' }}>
              <div className="row" style={{ padding: '5px 8px' }}>
                <span className="badge mono">{i + 1}</span>
                <span className={`badge ${smed ? 'nnva' : op.scope === 'off_cycle' ? '' : op.category.toLowerCase()}`}>
                  {smed ? `SMED ${(op.smedType ?? 'internal') === 'external' ? 'OED' : 'IED'}` : op.scope === 'off_cycle' ? 'OFF' : op.category}
                </span>
                <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{op.name}</span>
                <button className="btn sm ghost" aria-label="Move up" onClick={() => store.commit(p => moveOperationOrder(p, op.id, -1))}>↑</button>
                <button className="btn sm ghost" aria-label="Move down" onClick={() => store.commit(p => moveOperationOrder(p, op.id, 1))}>↓</button>
                <button className="btn sm" id={`btn-edit-op-${op.id}`} onClick={() => setEdit(edit === op.id ? null : op.id)}>{edit === op.id ? 'Close' : 'Edit'}</button>
              </div>
              {edit === op.id ? <OperationEditor op={op} /> : null}
            </div>
          );
        })}
      </div>
      <h4>Import operations × cycles (.xlsx / .csv)</h4>
      <div className="row wrap">
        <label className="btn sm"><Icon name="table" size={13} /> Import matrix (chained cycles)
          <input type="file" accept=".xlsx,.xls,.csv,.tsv" hidden onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            const isText = /\.(csv|tsv|txt)$/i.test(f.name);
            store.importMatrix(isText ? await f.text() : await f.arrayBuffer(), { mode: 'sequential', label: f.name.replace(/\.[^.]+$/, '') });
          }} />
        </label>
      </div>
      <h4>Import off-cycle tasks (CSV)</h4>
      <textarea rows={3} id="csv-offcycle" placeholder={'name;every X pieces;duration s\nRestock bins;50;120'} value={csv} onChange={e => setCsv(e.target.value)} />
      <button className="btn sm" id="btn-import-csv" onClick={() => {
        const rows = parseOffCycleCsv(csv);
        if (!rows.length) { store.toast('No valid row (expected: name;every;duration)'); return; }
        store.commit(p => rows.reduce((acc, r) => addOperation(acc, { name: r.name, scope: 'off_cycle', category: 'NNVA', batchMode: 'periodic', frequencyConfig: { ...defaultFrequency(), piecesInterval: r.every, manualDurationSec: r.durationSec } }).project, p));
        store.toast(`${rows.length} off-cycle task(s) imported`); setCsv('');
      }}>Import</button>
    </div>
  );
}

function OperationEditor({ op }: { op: Operation }) {
  const { project, ui, store } = useStudy();
  const [showErgo, setShowErgo] = useState(false);
  const up = (patch: Partial<Operation>) => store.commit(p => updateOperation(p, op.id, patch), `op:${op.id}:${Object.keys(patch).join()}`);
  const f = op.frequencyConfig ?? defaultFrequency();
  const upF = (patch: Partial<typeof f>) => up({ frequencyConfig: { ...f, ...patch } });
  const most = parseBasicMost(op.mostCode ?? '');
  const reba = computeReba(op.ergo);
  const rula = computeRula(op.ergo);
  const upErgo = (patch: Partial<ErgoAssessment>) => up({ ergo: { ...(op.ergo ?? defaultErgoAssessment()), ...patch } });

  return (
    <div className="col" style={{ padding: 8, borderTop: '1px solid var(--border)' }}>
      <label className="field">Name<input type="text" value={op.name} onChange={e => up({ name: e.target.value })} /></label>
      <div className="row wrap">
        <label className="field">Scope<select value={op.scope} onChange={e => up({ scope: e.target.value as Operation['scope'], frequencyConfig: e.target.value === 'off_cycle' ? f : op.frequencyConfig })}><option value="cyclic">Cyclic (every piece)</option><option value="off_cycle">Off-cycle (periodic)</option></select></label>
        <label className="field">Category<select value={op.category} onChange={e => up({ category: e.target.value as Category })}><option value="VA">VA</option><option value="NNVA">NNVA</option><option value="MUDA">Muda</option><option value="MACHINE">Machine</option></select></label>
      </div>
      <div className="row wrap">
        <label className="field">Default station<select value={op.defaultStationId ?? ''} onChange={e => up({ defaultStationId: e.target.value || undefined })}><option value="">—</option>{project.stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field">Default operator<select value={op.defaultOperatorId ?? ''} onChange={e => up({ defaultOperatorId: e.target.value || undefined })}><option value="">—</option>{project.operators.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="field">Default location<select value={op.defaultLocationId ?? ''} onChange={e => up({ defaultLocationId: e.target.value || undefined })}><option value="">—</option>{project.locations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <div className="row wrap">
        <label className="field">Batch mode<select value={op.batchMode} onChange={e => up({ batchMode: e.target.value as BatchMode })}><option value="one_piece">One piece</option><option value="batch">Batch</option><option value="periodic">Periodic</option></select></label>
        <NumField label="Default batch" int min={1} value={op.defaultBatchSize} onChange={v => up({ defaultBatchSize: v })} />
        <label className="field">Manual LRT (s)<input type="number" min={0} value={op.manualLrtOverrideSec ?? ''} placeholder="auto" onChange={e => up({ manualLrtOverrideSec: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })} /></label>
      </div>
      {op.category !== 'MACHINE' ? (
        <div className="row wrap">
          <label className="field">Rating % (override)
            <input type="number" min={50} max={200} style={{ width: 90 }} value={op.ratingPctOverride ?? ''} placeholder={`${project.methodology?.performanceRatingPct ?? 100}%`}
              onChange={e => up({ ratingPctOverride: e.target.value === '' ? undefined : Math.min(200, Math.max(50, Number(e.target.value) || 100)) })} />
          </label>
          <label className="field">PFD % (override)
            <input type="number" min={0} max={100} style={{ width: 90 }} value={op.pfdPctOverride ?? ''} placeholder={`${project.methodology?.pfdAllowancePct ?? 0}%`}
              onChange={e => up({ pfdPctOverride: e.target.value === '' ? undefined : Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />
          </label>
          {op.scope === 'cyclic' ? (
            <Check checked={!!op.fixedStation} onChange={b => up({ fixedStation: b || undefined })} label="Fixed monument (RPW)" />
          ) : null}
        </div>
      ) : op.scope === 'cyclic' ? (
        <Check checked={!!op.fixedStation} onChange={b => up({ fixedStation: b || undefined })} label="Fixed monument (RPW)" />
      ) : null}
      <div className="col" style={{ background: 'var(--panel-2)', padding: 6, borderRadius: 6, gap: 4 }}>
        <div className="row wrap">
          <label className="field grow">Basic MOST sequence (PMTS)
            <input type="text" className="mono" value={op.mostCode ?? ''} placeholder="e.g. A1 B0 G1 A1 B0 P3 A0" onChange={e => up({ mostCode: e.target.value || undefined })} />
          </label>
          {most.valid ? (
            <button type="button" className="btn sm" style={{ alignSelf: 'flex-end' }}
              onClick={() => up({ manualLrtOverrideSec: +most.sec.toFixed(2) })}>
              Apply {most.tmu} TMU ({most.sec.toFixed(2)} s)
            </button>
          ) : null}
        </div>
      </div>
      {op.scope === 'cyclic' && op.category !== 'MACHINE' ? (
        <label className="field">Masked during machine op (parallel work)
          <select aria-label="Masked during machine op" data-op-masked={op.id} value={op.maskedByMachineOpId ?? ''} onChange={e => up({ maskedByMachineOpId: e.target.value || undefined })}>
            <option value="">— not masked (sequential) —</option>
            {project.operations.filter(x => x.id !== op.id && x.category === 'MACHINE').map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      ) : null}
      {op.scope === 'cyclic' ? (
        <div className="col" style={{ gap: 4 }}>
          <span className="small muted">PERT Predecessors (must finish before this op)</span>
          <div className="row wrap" style={{ gap: 4 }}>
            {project.operations.filter(x => x.scope === 'cyclic' && x.id !== op.id).map(pred => {
              const on = (op.predecessorIds ?? []).includes(pred.id);
              const blocked = !on && wouldCreateCycle(project.operations, pred.id, op.id);
              return (
                <button key={pred.id} type="button" disabled={blocked} className={`chip ${on ? 'on' : ''}`}
                  title={blocked ? 'Would create a circular loop' : undefined}
                  style={{ fontSize: 11, padding: '2px 6px', opacity: blocked ? 0.35 : 1 }}
                  onClick={() => {
                    const cur = op.predecessorIds ?? [];
                    if (!on && wouldCreateCycle(project.operations, pred.id, op.id)) return;
                    const next = on ? cur.filter(id => id !== pred.id) : [...cur, pred.id];
                    up({ predecessorIds: next.length ? next : undefined });
                  }}>
                  {pred.code || pred.name.slice(0, 14)}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {op.scope === 'off_cycle' ? (
        <div className="col" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6 }}>
          <label className="field">Frequency<select value={f.mode} onChange={e => upF({ mode: e.target.value as FrequencyMode })}>
            <option value="every_x_pieces">Every X pieces</option><option value="per_time_interval">Per time interval</option><option value="per_changeover">Per changeover (SMED)</option></select></label>
          <div className="row wrap">
            {f.mode !== 'per_time_interval' ? <NumField label="Every X pieces" min={1} value={f.piecesInterval} onChange={v => upF({ piecesInterval: v })} /> : <NumField label="Interval (s)" min={1} value={f.timeIntervalSec} onChange={v => upF({ timeIntervalSec: v })} />}
            <label className="field">Manual duration (s)<input type="number" min={0} value={f.manualDurationSec ?? ''} placeholder="from timer" onChange={e => upF({ manualDurationSec: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })} /></label>
            <label className="field">Trip origin station<select value={f.originStationId ?? ''} onChange={e => upF({ originStationId: e.target.value || undefined })}><option value="">auto</option>{project.stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          </div>
          {f.mode === 'per_changeover' ? (
            <div className="row wrap">
              <label className="field">Baseline SMED type
                <select value={op.smedType ?? 'internal'} onChange={e => up({ smedType: e.target.value as 'internal' | 'external' })}>
                  <option value="internal">Internal (IED · stopped)</option>
                  <option value="external">External (OED · running)</option>
                </select>
              </label>
              <label className="field">Baseline Crew
                <select value={op.smedCrewIndex ?? 1} onChange={e => up({ smedCrewIndex: Number(e.target.value) || 1 })}>
                  {[1, 2, 3, 4].map(c => <option key={c} value={c}>Crew {c}</option>)}
                </select>
              </label>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="row wrap">
        <button type="button" className="btn sm" onClick={() => setShowErgo(v => !v)}>
          <Icon name="ergo" size={13} /> Ergonomics {reba.assessed ? `(REBA ${reba.finalScore} · RULA ${rula.finalScore})` : '(Assess)'}
        </button>
        <button type="button" className="btn sm" onClick={async () => {
          const snap = await captureOperationSnapshot(project, ui.videoUrls, op, undefined, { maxWidth: 720, fallbackLabel: op.name, autoBlurFaces: true });
          if (snap) {
            up({ sop: { ...(op.sop ?? {}), snapshotDataUrl: snap.dataUrl, snapshotTimeSec: store.media.state.time, facesBlurred: snap.blurredCount > 0 } });
            store.toast('SOP snapshot saved');
          }
        }}><Icon name="camera" size={13} /> Capture SOP Frame</button>
      </div>
      {showErgo ? (
        <div className="col" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6, gap: 6 }}>
          <div className="row wrap">
            <span className="badge" style={{ background: reba.color, color: '#fff', borderColor: reba.color }}>REBA {reba.assessed ? reba.finalScore : '—'}</span>
            <span className="badge" style={{ background: rula.color, color: '#fff', borderColor: rula.color }}>RULA {rula.assessed ? rula.finalScore : '—'}</span>
            <span className="small muted grow">{reba.assessed ? reba.actionLabel : 'Set posture scores below'}</span>
            {op.ergo ? <button type="button" className="btn sm ghost" onClick={() => up({ ergo: undefined })}>Clear</button> : null}
          </div>
          <div className="row wrap">
            {([
              ['trunk', 'Trunk (1-5)', 1, 5], ['neck', 'Neck (1-3)', 1, 3], ['legs', 'Legs (1-4)', 1, 4], ['force', 'Load/Force (0-3)', 0, 3],
              ['upperArm', 'Upper Arm (1-6)', 1, 6], ['lowerArm', 'Lower Arm (1-2)', 1, 2], ['wrist', 'Wrist (1-3)', 1, 3],
              ['coupling', 'Coupling (0-3)', 0, 3], ['activity', 'Activity (0-3)', 0, 3],
            ] as const).map(([key, label, min, max]) => (
              <NumField key={key} label={label} int min={min} max={max} width={88}
                value={(op.ergo ?? defaultErgoAssessment())[key]}
                onChange={v => upErgo({ [key]: v })} />
            ))}
          </div>
        </div>
      ) : null}
      <label className="field">Kaizen note<textarea rows={2} value={op.kaizenNote} onChange={e => up({ kaizenNote: e.target.value })} /></label>
      <div className="row"><span className="spacer" /><button className="btn sm danger" onClick={() => { if (confirm(`Delete "${op.name}" and its observations?`)) store.commit(p => deleteOperation(p, op.id)); }}>Delete operation</button></div>
    </div>
  );
}

export function LineSetupTab() {
  const { project, store } = useStudy();
  const [n, setN] = useState({ operator: '', station: '', location: '', muda: '' });
  const [kind, setKind] = useState<LocationKind>('rack');
  const videoAssets = project.videos.filter(v => !v.isLiveStopwatch);
  const liveAssets = project.videos.filter(v => v.isLiveStopwatch);
  return (
    <div className="col">
      <label className="field">Study name<input type="text" id="project-name" value={project.name} onChange={e => store.commit(p => touch({ ...p, name: e.target.value }), 'name')} /></label>
      <h4>Operators</h4>
      {project.operators.map(o => (
        <div key={o.id} className="row">
          <input type="color" value={o.color} aria-label="Operator color" onChange={e => store.commit(p => touch({ ...p, operators: p.operators.map(x => (x.id === o.id ? { ...x, color: e.target.value } : x)) }), `oc:${o.id}`)} />
          <input type="text" className="grow" aria-label="Operator name" value={o.name} onChange={e => store.commit(p => touch({ ...p, operators: p.operators.map(x => (x.id === o.id ? { ...x, name: e.target.value } : x)) }), `on:${o.id}`)} />
          <select value={o.role} aria-label="Role" onChange={e => store.commit(p => touch({ ...p, operators: p.operators.map(x => (x.id === o.id ? { ...x, role: e.target.value as 'line' | 'support' } : x)) }))}><option value="line">Line</option><option value="support">Support / Water spider</option></select>
          <button className="btn sm ghost" disabled={project.operators.length <= 1} title="Remove (observations are reassigned)" onClick={() => store.commit(p => removeOperator(p, o.id))}>✕</button>
        </div>
      ))}
      <div className="row"><input type="text" id="new-operator" className="grow" placeholder="New operator" value={n.operator} onChange={e => setN({ ...n, operator: e.target.value })} /><button className="btn sm" id="btn-add-operator" aria-label="Add operator" onClick={() => { store.commit(p => addOperator(p, n.operator).project); setN({ ...n, operator: '' }); }}>＋</button></div>

      <h4>Stations &amp; Shared Baton Zones</h4>
      {project.stations.map(s => {
        const shared = s.sharedOperatorIds ?? [];
        return (
          <div key={s.id} className="col" style={{ gap: 4, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
            <div className="row">
              <input type="color" value={s.color} aria-label="Station color" onChange={e => store.commit(p => touch({ ...p, stations: p.stations.map(x => (x.id === s.id ? { ...x, color: e.target.value } : x)) }), `sc:${s.id}`)} />
              <input type="text" style={{ width: 60 }} value={s.code} aria-label="Station code" onChange={e => store.commit(p => touch({ ...p, stations: p.stations.map(x => (x.id === s.id ? { ...x, code: e.target.value } : x)) }), `scd:${s.id}`)} />
              <input type="text" className="grow" aria-label="Station name" value={s.name} onChange={e => store.commit(p => touch({ ...p, stations: p.stations.map(x => (x.id === s.id ? { ...x, name: e.target.value } : x)) }), `sn:${s.id}`)} />
              <button className="btn sm ghost" title="Remove" onClick={() => store.commit(p => removeStation(p, s.id))}>✕</button>
            </div>
            <div className="row wrap" style={{ gap: 4, paddingLeft: 4 }}>
              <span className="small faint">{shared.length >= 2 ? '⇄ Shared Baton Zone:' : 'Share between ops:'}</span>
              {project.operators.map(o => {
                const on = shared.includes(o.id);
                return (
                  <button key={o.id} type="button" className={`chip ${on ? 'on' : ''}`} style={{ fontSize: 10.5, padding: '1px 6px' }}
                    onClick={() => store.commit(p => touch({
                      ...p,
                      stations: p.stations.map(x => {
                        if (x.id !== s.id) return x;
                        const cur = x.sharedOperatorIds ?? [];
                        const next = on ? cur.filter(id => id !== o.id) : [...cur, o.id];
                        return { ...x, sharedOperatorIds: next.length ? next : undefined };
                      }),
                    }))}>
                    <span className="dot" style={{ background: o.color }} />{o.code || o.name}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <div className="row"><input type="text" id="new-station" className="grow" placeholder="New station" value={n.station} onChange={e => setN({ ...n, station: e.target.value })} /><button className="btn sm" id="btn-add-station" aria-label="Add station" onClick={() => { store.commit(p => addStation(p, n.station).project); setN({ ...n, station: '' }); }}>＋</button></div>

      <h4>Locations (racks, tools, QC, supermarket…)</h4>
      {project.locations.map(s => (
        <div key={s.id} className="row">
          <input type="text" className="grow" aria-label="Location name" value={s.name} onChange={e => store.commit(p => touch({ ...p, locations: p.locations.map(x => (x.id === s.id ? { ...x, name: e.target.value } : x)) }), `ln:${s.id}`)} />
          <label className="check small" title="Outside the process area"><input type="checkbox" checked={s.isOffProcess} onChange={e => store.commit(p => touch({ ...p, locations: p.locations.map(x => (x.id === s.id ? { ...x, isOffProcess: e.target.checked } : x)) }))} />off-process</label>
          <button className="btn sm ghost" title="Remove" onClick={() => store.commit(p => removeLocation(p, s.id))}>✕</button>
        </div>
      ))}
      <div className="row">
        <input type="text" id="new-location" className="grow" placeholder="New location" value={n.location} onChange={e => setN({ ...n, location: e.target.value })} />
        <select value={kind} aria-label="Location kind" onChange={e => setKind(e.target.value as LocationKind)}>{['rack', 'tool_board', 'buffer', 'qc', 'scrap', 'supermarket', 'printer', 'other'].map(k => <option key={k} value={k}>{k}</option>)}</select>
        <button className="btn sm" id="btn-add-location" aria-label="Add location" onClick={() => { store.commit(p => addLocation(p, n.location, kind, kind === 'supermarket').project); setN({ ...n, location: '' }); }}>＋</button>
      </div>

      <h4>Muda tags</h4>
      <div className="row wrap">{project.mudaTags.map(t => <span key={t.id} className="chip"><span className="dot" style={{ background: t.color }} />{t.name}</span>)}</div>
      <div className="row"><input type="text" id="new-muda" className="grow" placeholder="Custom muda / optimization tag" value={n.muda} onChange={e => setN({ ...n, muda: e.target.value })} /><button className="btn sm" aria-label="Add custom muda tag" onClick={() => { store.commit(p => addMudaTag(p, n.muda).project); setN({ ...n, muda: '' }); }}>＋</button></div>

      <h4>Videos ({videoAssets.length})</h4>
      {videoAssets.length ? videoAssets.map(v => (
        <div key={v.id} className="row small">
          <span className="grow">{v.name} <span className="faint">({timecode(v.durationSec)}){v.isSyntheticDemo ? ' · demo' : ''}</span></span>
          <button className="btn sm ghost" title="Remove video and its observations" onClick={() => { if (confirm('Remove this video and all its observations?')) store.removeVideo(v.id); }}>✕</button>
        </div>
      )) : <span className="small faint">No attached videos.</span>}

      <h4>Live Stopwatch Sessions ({liveAssets.length})</h4>
      {liveAssets.length ? liveAssets.map(v => (
        <div key={v.id} className="row small">
          <span className="grow">⏱ {v.name}</span>
          <button className="btn sm ghost" title="Remove session and its observations" onClick={() => { if (confirm('Remove this live session and its laps?')) store.removeVideo(v.id); }}>✕</button>
        </div>
      )) : <span className="small faint">No live sessions yet.</span>}
    </div>
  );
}
