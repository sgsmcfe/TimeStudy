import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import {
  addOperation, updateOperation, deleteOperation, moveOperationOrder, sortedOps, addOperator, addStation, addLocation, addMudaTag,
  removeStation, removeLocation, removeOperator, parseOffCycleCsv, defaultFrequency, touch, isSmedOp,
} from '../../state/actions';
import { getDeclaredMudaPresets } from '../../engine/statistics';
import { Check, NumField } from '../common';
import { Icon } from '../Icons';
import { parseBasicMost, timecode } from '../../engine/timeFormat';
import { wouldCreateCycle } from '../../engine/pert';
import { computeReba, computeRula, defaultErgoAssessment } from '../../engine/ergonomics';
import { captureOperationSnapshot } from '../../utils/videoSnapshot';
import type { BatchMode, Category, ErgoAssessment, FrequencyMode, LocationKind, Operation } from '../../types/domain';

type Tab = 'inspector' | 'operations' | 'setup';

export function SmartInspectorPanel({ initialTab = 'operations' }: { initialTab?: Tab } = {}) {
  const { ui, store } = useStudy();
  const [tab, setTab] = useState<Tab>(initialTab);
  const obsCount = ui.selectedObsIds.length || (ui.selectedObsId ? 1 : 0);
  return (
    <div id="inspector">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'inspector'} id="tab-inspector" className={tab === 'inspector' ? 'on' : ''} onClick={() => setTab('inspector')}>Inspector</button>
        <button role="tab" aria-selected={tab === 'operations'} id="tab-operations" className={tab === 'operations' ? 'on' : ''} onClick={() => setTab('operations')}>Operations</button>
        <button role="tab" aria-selected={tab === 'setup'} id="tab-setup" className={tab === 'setup' ? 'on' : ''} onClick={() => setTab('setup')}>Line Setup</button>
      </div>
      <div style={{ padding: 12, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
        {tab === 'inspector' ? (
          ui.obsPopupOpen && obsCount > 0 ? (
            <div className="col" style={{ gap: 8 }}>
              <p className="muted">Editing {obsCount > 1 ? `${obsCount} observations` : 'selected observation'} in the floating pop-up window.</p>
              <button type="button" className="btn sm" id="btn-dock-obs-inspector" onClick={() => store.setUiFlag({ obsPopupOpen: false })}>↙ Dock inspector here</button>
            </div>
          ) : (
            ui.selectedObsIds.length > 1 ? <BatchObservationInspector /> : <ObservationInspector />
          )
        ) : tab === 'operations' ? <OperationsTab /> : <LineSetupTab />}
      </div>
    </div>
  );
}

export function ObservationInspector() {
  const { project, ui, store } = useStudy();
  const [customMudaName, setCustomMudaName] = useState('');
  const [customMudaNote, setCustomMudaNote] = useState('');
  const [customMudaDur, setCustomMudaDur] = useState('');
  const o = project.observations.find(x => x.id === ui.selectedObsId);
  const declaredMudas = useMemo(() => getDeclaredMudaPresets(project), [project]);
  if (!o) {
    const n = project.observations.filter(x => x.videoId === ui.activeVideoId).length;
    return (
      <div className="col">
        <p className="muted">Select a bar in the timeline to edit it in the pop-up inspector (Ctrl/Shift+Click or drag a lasso box to multi-select &amp; drag across tracks).</p>
        <p className="small faint">{n} observation(s) on this video · {project.observations.length} in the study.</p>
        <h4>Keyboard shortcuts</h4>
        <table className="t small"><tbody>
          {[['Enter', 'Next step (loops 1 → N → 1)'], ['S', 'Stop current step (no chain)'], ['/', 'Jump to any operation (search)'], ['O / Alt+1–9', 'Switch operator'], ['Space', 'Play / pause'], ['← / →', 'Previous / next frame'], ['Shift + ← / →', 'Back / forward 5 s'], ['1 – 9', 'Start / stop visible op n'], ['M', 'Tag selected bar(s) as Muda'], ['Esc', 'Close pop-up / cancel capture'], ['Delete', 'Delete selected bar(s)'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo']].map(([k, v]) => <tr key={k}><td className="mono">{k}</td><td>{v}</td></tr>)}
        </tbody></table>
      </div>
    );
  }
  const op = project.operations.find(x => x.id === o.operationId);
  const dur = o.endSec - o.startSec;
  const machineOps = project.operations.filter(x => x.category === 'MACHINE' && x.id !== o.operationId);
  const submitCustomMuda = () => {
    if (!customMudaName.trim()) return;
    const d = customMudaDur.trim() ? Number(customMudaDur) : undefined;
    store.applyDeclaredMuda([o.id], { tagName: customMudaName.trim(), note: customMudaNote.trim(), durationSec: d });
    setCustomMudaName(''); setCustomMudaNote(''); setCustomMudaDur('');
  };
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
        <button className="btn sm" data-tip="Move entire observation to playhead (keeps duration)" onClick={() => store.moveObs(o.id, store.media.state.time)}>↦ Move to playhead</button>
      </div>
      <div className="row wrap">
        <button className="btn sm" data-tip="Set start at playhead" onClick={() => store.editObs(o.id, { startSec: Math.min(store.media.state.time, o.endSec) })}>Start ← playhead</button>
        <button className="btn sm" data-tip="Set end at playhead" onClick={() => store.editObs(o.id, { endSec: Math.max(store.media.state.time, o.startSec) })}>End ← playhead</button>
        <button className="btn sm" data-tip="Split at playhead" onClick={() => store.splitObs(o.id, store.media.state.time)}><Icon name="scissors" size={12} /> Split</button>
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
      <div className="row wrap" style={{ background: 'var(--panel-2)', padding: 6, borderRadius: 4, gap: 6 }}>
        <Check id="chk-obs-masked-once" checked={!!(o.maskedOnce || o.maskedByMachineOpId)}
          onChange={b => store.editObs(o.id, { maskedOnce: b || undefined, maskedByMachineOpId: b ? (o.maskedByMachineOpId ?? machineOps[0]?.id) : undefined })}
          label="⚙ Masked behind machine (this observation only)" />
        {(o.maskedOnce || o.maskedByMachineOpId) && machineOps.length ? (
          <select aria-label="Masked machine operation" value={o.maskedByMachineOpId ?? ''} onChange={e => store.editObs(o.id, { maskedOnce: true, maskedByMachineOpId: e.target.value || undefined })}>
            <option value="">Any machine</option>
            {machineOps.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        ) : null}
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
      {declaredMudas.length ? (
        <div className="col" id="obs-reuse-mudas" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6, gap: 5 }}>
          <span className="small faint">♻ Reuse declared Muda (this study):</span>
          <div className="row wrap" style={{ gap: 4 }}>
            {declaredMudas.slice(0, 10).map(pr => (
              <button key={pr.key} type="button" className="muda-chip" style={{ minHeight: 24 }}
                data-tip={pr.note ? `Apply "${pr.tagName}: ${pr.note}" (${pr.count}×)` : `Apply ${pr.tagName} (${pr.count}×)`}
                onClick={() => store.applyDeclaredMuda([o.id], pr)}>
                <span className="dot" style={{ background: pr.color }} />
                <span>{pr.tagName}{pr.note ? ` · ${pr.note.slice(0, 22)}` : ''}</span>
                {pr.durationSec ? <span className="mono">{pr.durationSec}s</span> : null}
                <span className="faint">×{pr.count}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="row wrap" style={{ gap: 4 }}>
        <input type="text" id="input-custom-muda" placeholder="+ Custom Muda tag…" style={{ flex: 1, minWidth: 110 }} value={customMudaName}
          onChange={e => setCustomMudaName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitCustomMuda(); } }} />
        <input type="text" id="input-custom-muda-note" placeholder="Cause note" style={{ flex: 1, minWidth: 90 }} value={customMudaNote} onChange={e => setCustomMudaNote(e.target.value)} />
        <input type="number" id="input-custom-muda-dur" min={0} step="0.1" placeholder="s" style={{ width: 58 }} value={customMudaDur} onChange={e => setCustomMudaDur(e.target.value)} />
        <button type="button" className="btn sm" id="btn-add-custom-muda" onClick={submitCustomMuda} data-tip="Declare and apply custom Muda (reusable across this study)">＋ Apply</button>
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
                <button type="button" className="btn sm ghost" data-tip="Set to full observation duration" onClick={() => store.setMudaDuration(o.id, mid, +dur.toFixed(2))}>100%</button>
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

export function BatchObservationInspector() {
  const { project, ui, store } = useStudy();
  const [customMudaName, setCustomMudaName] = useState('');
  const [customMudaNote, setCustomMudaNote] = useState('');
  const ids = ui.selectedObsIds;
  const selected = project.observations.filter(x => ids.includes(x.id));
  const presets = useMemo(() => getDeclaredMudaPresets(project), [project]);
  const totalDur = selected.reduce((s, o) => s + Math.max(0, o.endSec - o.startSec), 0);
  const allMasked = selected.length > 0 && selected.every(o => !!o.maskedOnce);

  if (!selected.length) return null;
  return (
    <div className="col" id="batch-obs-inspector">
      <div className="row">
        <h3 className="grow">Batch edit · {selected.length} observations</h3>
        <span className="mono">{totalDur.toFixed(2)} s total</span>
      </div>
      <div className="row wrap">
        <button type="button" className="btn sm" onClick={() => store.batchShiftObs(ids, -1)}>← Shift -1s</button>
        <button type="button" className="btn sm" onClick={() => store.batchShiftObs(ids, 1)}>Shift +1s →</button>
      </div>
      <label className="field">Reassign all to Operation
        <select id="batch-obs-operation" value="" onChange={e => { if (e.target.value) store.batchEditObs(ids, { operationId: e.target.value }); }}>
          <option value="">— keep per observation —</option>
          {sortedOps(project).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="field">Reassign all to Operator
        <select id="batch-obs-operator" value="" onChange={e => { if (e.target.value) store.batchEditObs(ids, { operatorId: e.target.value }); }}>
          <option value="">— keep per observation —</option>
          {project.operators.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="field">Reassign all to Station
        <select id="batch-obs-station" value="" onChange={e => { if (e.target.value === '__none') store.batchEditObs(ids, { stationId: undefined }); else if (e.target.value) store.batchEditObs(ids, { stationId: e.target.value }); }}>
          <option value="">— keep per observation —</option>
          <option value="__none">Off-station / none</option>
          {project.stations.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <Check checked={allMasked} onChange={b => store.batchEditObs(ids, { maskedOnce: b || undefined })} label="⚙ Mark all as masked behind machine (this time)" />
      <h4>Apply Muda tag to all {selected.length}</h4>
      <div className="row wrap" id="batch-obs-muda">
        {project.mudaTags.map(t => (
          <button key={t.id} type="button" className="chip" onClick={() => store.applyDeclaredMuda(ids, { mudaTagId: t.id })}>
            <span className="dot" style={{ background: t.color }} />+ {t.name}
          </button>
        ))}
      </div>
      {presets.length ? (
        <div className="col" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6, gap: 4 }}>
          <span className="small faint">♻ Reuse declared Muda (apply to all {selected.length}):</span>
          <div className="row wrap" style={{ gap: 4 }}>
            {presets.slice(0, 8).map(pr => (
              <button key={pr.key} type="button" className="muda-chip" style={{ minHeight: 24 }} onClick={() => store.applyDeclaredMuda(ids, pr)}>
                <span className="dot" style={{ background: pr.color }} />
                <span>{pr.tagName}{pr.note ? ` · ${pr.note.slice(0, 18)}` : ''}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="row wrap" style={{ gap: 4 }}>
        <input type="text" placeholder="+ Custom Muda tag…" style={{ flex: 1, minWidth: 110 }} value={customMudaName} onChange={e => setCustomMudaName(e.target.value)} />
        <input type="text" placeholder="Cause note" style={{ flex: 1, minWidth: 90 }} value={customMudaNote} onChange={e => setCustomMudaNote(e.target.value)} />
        <button type="button" className="btn sm" onClick={() => {
          if (!customMudaName.trim()) return;
          store.applyDeclaredMuda(ids, { tagName: customMudaName.trim(), note: customMudaNote.trim() });
          setCustomMudaName(''); setCustomMudaNote('');
        }}>＋ Apply all</button>
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <button type="button" className="btn sm" onClick={() => store.setUiFlag({ obsPopupOpen: false, selectedObsIds: [], selectedObsId: undefined })}>Clear selection</button>
        <span className="spacer" />
        <button type="button" className="btn sm danger" id="btn-batch-delete-obs" onClick={() => store.batchDeleteObs(ids)}><Icon name="trash" size={13} /> Delete {selected.length}</button>
      </div>
    </div>
  );
}

export function OperationsTab() {
  const { project, ui, store } = useStudy();
  const [name, setName] = useState('');
  const [csv, setCsv] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const ops = sortedOps(project);
  const add = (scope: Operation['scope']) => {
    store.commit(p => addOperation(p, {
      name,
      scope,
      category: scope === 'off_cycle' ? 'NNVA' : 'VA',
      batchMode: scope === 'off_cycle' ? 'periodic' : 'one_piece',
      defaultOperatorId: ui.activeOperatorId || undefined,
      defaultStationId: ui.activeStationId,
      defaultLocationId: ui.activeLocationId,
    }).project);
    setName('');
  };
  const addSmed = () => {
    store.quickAddSmedOperation(name || `Changeover step ${project.operations.filter(isSmedOp).length + 1}`);
    setName('');
  };

  return (
    <div className="col" style={{ flex: 1, minHeight: 0, gap: 8 }}>
      <div className="col" style={{ gap: 4, flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 2 }}>
        {ops.map((op, i) => {
          const smed = isSmedOp(op);
          const totalObs = project.observations.filter(x => x.operationId === op.id).length;
          const vidObs = project.observations.filter(x => x.operationId === op.id && x.videoId === ui.activeVideoId).length;
          const isEditingHere = ui.view === 'live' ? inlineEditId === op.id : ui.editingOpId === op.id;
          return (
            <div key={op.id} className="card" style={{ boxShadow: 'none' }}>
              <div className="row" style={{ padding: '4px 6px', gap: 4 }}>
                <span className="badge mono">{i + 1}</span>
                {smed ? (
                  <span className="badge nnva" data-tip={`SMED ${(op.smedType ?? 'internal') === 'external' ? 'OED' : 'IED'}`}>
                    SMED {(op.smedType ?? 'internal') === 'external' ? 'OED' : 'IED'}
                  </span>
                ) : op.scope === 'off_cycle' ? (
                  <span className="badge" data-tip="Off-cycle operation">OFF</span>
                ) : (
                  <select aria-label={`Category ${op.name}`} value={op.category}
                    style={{ width: 68, fontSize: 11, padding: '2px 4px' }}
                    onChange={e => store.commit(p => updateOperation(p, op.id, { category: e.target.value as Category }), `op:${op.id}:cat`)}>
                    <option value="VA">VA</option><option value="NNVA">NNVA</option><option value="MUDA">MUDA</option><option value="MACHINE">MACH</option>
                  </select>
                )}
                <input type="text" className="inline-input grow" aria-label={`Operation name ${op.name}`}
                  value={op.name} data-tip={op.name}
                  onChange={e => store.commit(p => updateOperation(p, op.id, { name: e.target.value }), `op:${op.id}:name`)} />
                <span className={`badge mono ${totalObs === 0 ? 'warn' : ''}`} data-tip={`${vidObs} on active video · ${totalObs} total in study`}>
                  {totalObs === 0 ? '0 obs' : totalObs > vidObs ? `${vidObs}/${totalObs}` : `${totalObs}`}
                </span>
                <button className="btn sm ghost" aria-label="Move up" data-tip="Move operation up" onClick={() => store.commit(p => moveOperationOrder(p, op.id, -1))}>↑</button>
                <button className="btn sm ghost" aria-label="Move down" data-tip="Move operation down" onClick={() => store.commit(p => moveOperationOrder(p, op.id, 1))}>↓</button>
                <button className={`btn sm ${isEditingHere ? 'primary' : ''}`} id={`btn-edit-op-${op.id}`}
                  data-tip="Open operation details editor"
                  onClick={() => {
                    if (ui.view === 'live') setInlineEditId(inlineEditId === op.id ? null : op.id);
                    else store.setUiFlag({ editingOpId: ui.editingOpId === op.id ? undefined : op.id });
                  }}>✎ Edit</button>
              </div>
              {ui.view === 'live' && inlineEditId === op.id ? <div style={{ padding: 8, borderTop: '1px solid var(--border)' }}><OperationEditor op={op} /></div> : null}
            </div>
          );
        })}
        <details style={{ marginTop: 8 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>📊 Matrix / CSV imports</summary>
          <div className="col" style={{ marginTop: 6, gap: 6 }}>
            <label className="btn sm"><Icon name="table" size={13} /> Import matrix (.xlsx / .csv)
              <input type="file" accept=".xlsx,.xls,.csv,.tsv" hidden onChange={async e => {
                const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
                const isText = /\.(csv|tsv|txt)$/i.test(f.name);
                store.importMatrix(isText ? await f.text() : await f.arrayBuffer(), { mode: 'sequential', label: f.name.replace(/\.[^.]+$/, '') });
              }} />
            </label>
            <textarea rows={2} id="csv-offcycle" placeholder={'name;every X pieces;duration s\nRestock bins;50;120'} value={csv} onChange={e => setCsv(e.target.value)} />
            <button className="btn sm" id="btn-import-csv" onClick={() => {
              const rows = parseOffCycleCsv(csv);
              if (!rows.length) { store.toast('No valid row (expected: name;every;duration)'); return; }
              store.commit(p => rows.reduce((acc, r) => addOperation(acc, { name: r.name, scope: 'off_cycle', category: 'NNVA', batchMode: 'periodic', frequencyConfig: { ...defaultFrequency(), piecesInterval: r.every, manualDurationSec: r.durationSec } }).project, p));
              store.toast(`${rows.length} off-cycle task(s) imported`); setCsv('');
            }}>Import CSV</button>
          </div>
        </details>
      </div>

      <div className="col p1-ops-add-foot" style={{ gap: 6 }}>
        {bulkOpen ? (
          <div className="col" style={{ gap: 4 }}>
            <textarea rows={3} id="bulk-ops-textarea" aria-label="Paste multiple operations" placeholder={'Paste one operation per line (optional | VA/NNVA/MUDA/MACHINE)\nPick housing | VA\nLoad fixture | NNVA'}
              value={bulkText} onChange={e => setBulkText(e.target.value)} />
            <div className="row wrap">
              <button type="button" className="btn sm primary" id="btn-bulk-ops-add" onClick={() => { if (store.bulkAddOperations(bulkText) > 0) { setBulkText(''); setBulkOpen(false); } }}>＋ Add list</button>
              <button type="button" className="btn sm ghost" onClick={() => setBulkOpen(false)}>Cancel</button>
            </div>
          </div>
        ) : null}
        <div className="row" style={{ gap: 6 }}>
          <input type="text" id="new-op-name" className="grow" aria-label="New operation name" placeholder="New operation / SMED step name…" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add('cyclic'); }} />
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          <button className="btn primary sm" id="btn-add-op" onClick={() => add('cyclic')}>＋ Cyclic</button>
          <button className="btn sm" id="btn-add-offcycle" onClick={() => add('off_cycle')}>＋ Off-cycle</button>
          <button className="btn sm" id="btn-add-smed-step" onClick={addSmed}>⚡＋ SMED Step</button>
          <button type="button" className="btn sm ghost" id="btn-toggle-bulk-ops" onClick={() => setBulkOpen(x => !x)} data-tip="Paste multiple lines to create many operations at once">📋 Bulk</button>
        </div>
      </div>
    </div>
  );
}

export function OperationEditor({ op }: { op: Operation }) {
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
      {op.scope === 'cyclic' && op.category !== 'MACHINE' ? (() => {
        const ratioPct = op.maskedFrequencyRatio !== undefined ? Math.round(op.maskedFrequencyRatio * 100) : (op.maskedEveryK && op.maskedEveryK > 1 ? Math.round(100 / op.maskedEveryK) : 100);
        return (
          <div className="col" style={{ background: 'var(--panel-2)', padding: 8, borderRadius: 6, gap: 6 }}>
            <label className="field">Masked during machine op (parallel work)
              <select aria-label="Masked during machine op" data-op-masked={op.id} value={op.maskedByMachineOpId ?? ''} onChange={e => up({ maskedByMachineOpId: e.target.value || undefined })}>
                <option value="">— not masked (sequential) —</option>
                {project.operations.filter(x => x.id !== op.id && x.category === 'MACHINE').map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            {op.maskedByMachineOpId ? (
              <div className="row wrap">
                <label className="field">Masking frequency
                  <select aria-label="Masking frequency preset"
                    value={op.maskedEveryK && op.maskedEveryK > 1 ? `k:${op.maskedEveryK}` : (op.maskedFrequencyRatio === undefined || op.maskedFrequencyRatio >= 0.999 ? '1' : 'pct')}
                    onChange={e => {
                      const v = e.target.value;
                      if (v === '1') up({ maskedEveryK: 1, maskedFrequencyRatio: 1 });
                      else if (v.startsWith('k:')) {
                        const k = Number(v.slice(2)) || 2;
                        up({ maskedEveryK: k, maskedFrequencyRatio: +(1 / k).toFixed(4) });
                      }
                    }}>
                    <option value="1">Every cycle (100%)</option>
                    <option value="k:2">1 in 2 cycles (50%)</option>
                    <option value="k:3">1 in 3 cycles (33%)</option>
                    <option value="k:4">1 in 4 cycles (25%)</option>
                    <option value="k:5">1 in 5 cycles (20%)</option>
                    <option value="k:10">1 in 10 cycles (10%)</option>
                    <option value="pct">Custom %</option>
                  </select>
                </label>
                <label className="field">1 in K cycles
                  <input type="number" id="op-masked-every-k" min={1} max={100} style={{ width: 64 }}
                    value={op.maskedEveryK ?? ''} placeholder="1"
                    onChange={e => {
                      const k = Math.max(1, Math.round(Number(e.target.value) || 1));
                      up({ maskedEveryK: e.target.value === '' ? undefined : k, maskedFrequencyRatio: e.target.value === '' ? undefined : +(1 / k).toFixed(4) });
                    }} />
                </label>
                <label className="field">Masked (%)
                  <input type="number" id="op-masked-pct" min={0} max={100} style={{ width: 64 }}
                    value={ratioPct}
                    onChange={e => {
                      const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                      up({ maskedEveryK: undefined, maskedFrequencyRatio: +(pct / 100).toFixed(4) });
                    }} />
                </label>
              </div>
            ) : null}
          </div>
        );
      })() : null}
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
