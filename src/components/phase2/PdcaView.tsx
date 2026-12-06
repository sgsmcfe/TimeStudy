import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, Check, Empty, Kpi, Seg, pageTitle } from '../common';
import { Icon } from '../Icons';
import { computeYamazumi, computeSimulatedPareto } from '../../engine/yamazumi';
import { computeKaizenRoi } from '../../engine/smed';
import { defaultCosting } from '../../data/defaults';
import { fmtInt } from '../../engine/timeFormat';
import { sortedOps } from '../../state/actions';
import type { PdcaPhase, PdcaSource } from '../../types/domain';

const PHASES: PdcaPhase[] = ['P', 'D', 'C', 'A'];
const SOURCES: { v: 'all' | PdcaSource; l: string }[] = [
  { v: 'all', l: 'All sources' },
  { v: 'muda', l: 'Mudas' },
  { v: 'yamazumi', l: 'Yamazumi' },
  { v: 'gantt', l: 'Gantt' },
  { v: 'pert', l: 'PERT' },
  { v: 'smed', l: 'SMED' },
  { v: 'ergo', l: 'Ergonomics' },
  { v: 'sop', l: 'SOP' },
  { v: 'spaghetti', l: 'Spaghetti' },
  { v: 'vsm', l: 'Mini-VSM' },
  { v: 'capacity', l: 'Capacity' },
  { v: 'general', l: 'General' },
];

export function PdcaView() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const [phaseFilter, setPhaseFilter] = useState<'all' | PdcaPhase>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | PdcaSource>('all');
  const [onlySim, setOnlySim] = useState(false);
  const [expandedOps, setExpandedOps] = useState<string | null>(null);

  const pdcaList = project.kaizen.pdca ?? [];
  const ops = useMemo(() => sortedOps(project), [project]);
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;

  const yamCur = useMemo(() => computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true }, a), [project, a]);
  const yamFut = useMemo(() => computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true }, a), [project, a]);
  const simPareto = useMemo(() => computeSimulatedPareto(project, a), [project, a]);
  const mudaGain = simPareto.reduce((s, r) => s + r.gainSec, 0);
  const roi = useMemo(() => computeKaizenRoi(project, a), [project, a]);
  const currency = project.costing?.currency ?? defaultCosting().currency;

  const filtered = pdcaList.filter(act => {
    if (phaseFilter !== 'all' && act.phase !== phaseFilter) return false;
    if (sourceFilter !== 'all' && (act.source ?? 'general') !== sourceFilter) return false;
    if (onlySim && !act.enabled) return false;
    return true;
  });

  const openCount = pdcaList.filter(x => x.phase !== 'A').length;
  const closedCount = pdcaList.filter(x => x.phase === 'A').length;
  const simCount = pdcaList.filter(x => x.enabled).length;
  const bnGain = Math.max(0, yamCur.kpis.bottleneckSec - yamFut.kpis.bottleneckSec);

  const toggleOp = (actId: string, opId: string) => {
    const act = pdcaList.find(x => x.id === actId); if (!act) return;
    const has = act.operationIds.includes(opId);
    store.updatePdcaAction(actId, { operationIds: has ? act.operationIds.filter(i => i !== opId) : [...act.operationIds, opId] });
  };

  return (
    <div id="view-pdca">
      {pageTitle('PDCA & Action Plan', 'Centralized continuous improvement plan — every action links directly to operations or Muda categories and drives the Kaizen Simulation & ROI')}
      <div className="kpis">
        <Kpi label="Total PDCA actions" value={pdcaList.length} sub={`${openCount} open · ${closedCount} standardized (A)`} />
        <Kpi label="Active in simulation" value={simCount} tone={simCount ? 'good' : undefined} sub="checked Sim" />
        <Kpi label="Bottleneck impact" value={`${fmt(yamCur.kpis.bottleneckSec)} → ${fmt(yamFut.kpis.bottleneckSec)}`} tone={bnGain > 0 ? 'good' : undefined} sub={bnGain > 0 ? `-${fmt(bnGain)} gained` : 'no bottleneck gain yet'} />
        <Kpi label="Simulated Muda reduction" value={fmt(mudaGain)} tone={mudaGain > 0 ? 'good' : undefined} sub={`out of ${fmt(a.totalLostSec)} lost`} />
        <Kpi label="Annual ROI (est.)" value={`${fmtInt(roi.totalAnnualSavings)} ${currency}/yr`} tone={roi.totalAnnualSavings > 0 ? 'good' : undefined} sub={roi.paybackMonths > 0 ? `Payback ${roi.paybackMonths.toFixed(1)} mo` : `CapEx ${fmtInt(roi.totalCapex)} ${currency}`} />
      </div>

      <Card title="Action plan" actions={
        <div className="row wrap">
          <Seg<'all' | PdcaPhase> label="Filter by phase" value={phaseFilter} onChange={setPhaseFilter}
            options={[{ v: 'all', l: 'All' }, ...PHASES.map(p => ({ v: p, l: `${p} (${pdcaList.filter(x => x.phase === p).length})` }))]} />
          <select aria-label="Filter by source" value={sourceFilter} onChange={e => setSourceFilter(e.target.value as 'all' | PdcaSource)}>
            {SOURCES.map(s => <option key={s.v} value={s.v}>{s.l}</option>)}
          </select>
          <Check checked={onlySim} onChange={setOnlySim} label="Simulated only" />
          <button type="button" className="btn sm" id="btn-pdca-open-diff" onClick={() => store.setView('exports')}>Compare T0 vs T1 / Realization →</button>
          <button className="btn sm primary" id="btn-pdca-new" onClick={() => store.addPdcaAction({ source: 'general' })}>＋ New PDCA Action</button>
        </div>
      }>
        {filtered.length ? (
          <div className="col" style={{ gap: 10 }}>
            {filtered.map(act => (
              <div key={act.id} className="card" style={{ boxShadow: 'none', padding: 12, borderLeft: `4px solid ${act.enabled ? 'var(--ok)' : 'var(--border-strong)'}` }} data-pdca-card={act.id}>
                <div className="row wrap">
                  <Check checked={act.enabled} onChange={b => store.updatePdcaAction(act.id, { enabled: b })} label={<span className="small"><b>Sim</b></span>} />
                  <Seg<PdcaPhase> label="PDCA phase" value={act.phase} onChange={ph => store.updatePdcaAction(act.id, { phase: ph })} options={PHASES.map(ph => ({ v: ph, l: ph }))} />
                  <select aria-label="Action source" value={act.source ?? 'general'} onChange={e => store.updatePdcaAction(act.id, { source: e.target.value as PdcaSource })}>
                    {SOURCES.filter(s => s.v !== 'all').map(s => <option key={s.v} value={s.v}>{s.l}</option>)}
                  </select>
                  <input type="text" className="grow" aria-label="PDCA title" value={act.title} onChange={e => store.updatePdcaAction(act.id, { title: e.target.value })} placeholder="Describe the Kaizen improvement…" />
                  <input type="text" style={{ width: 120 }} aria-label="Owner" value={act.owner} onChange={e => store.updatePdcaAction(act.id, { owner: e.target.value })} placeholder="Owner" />
                  <input type="text" style={{ width: 105 }} aria-label="Due date" value={act.dueDate} onChange={e => store.updatePdcaAction(act.id, { dueDate: e.target.value })} placeholder="YYYY-MM-DD" />
                  <button type="button" className="btn sm ghost danger" aria-label="Delete PDCA action" onClick={() => store.deletePdcaAction(act.id)}><Icon name="trash" size={13} /></button>
                </div>
                <div className="row wrap" style={{ marginTop: 8 }}>
                  <label className="row small muted">Target Muda
                    <select aria-label="Target Muda" value={act.mudaTagId ?? ''} onChange={e => store.updatePdcaAction(act.id, { mudaTagId: e.target.value || undefined })}>
                      <option value="">— any / none —</option>
                      {project.mudaTags.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </label>
                  <label className="row small muted">Est. reduction
                    <input type="number" min={0} step="0.5" style={{ width: 70 }} aria-label="Reduction value" value={act.reductionValue}
                      onChange={e => store.updatePdcaAction(act.id, { reductionValue: Math.max(0, Number(e.target.value) || 0) })} />
                    <select aria-label="Reduction unit" value={act.reductionMode} onChange={e => store.updatePdcaAction(act.id, { reductionMode: e.target.value as 'sec' | 'pct' })}>
                      <option value="sec">s</option><option value="pct">% of Muda/NVA</option>
                    </select>
                  </label>
                  <label className="row small muted">CapEx ({currency})
                    <input type="number" min={0} step="50" style={{ width: 76 }} aria-label="CapEx cost" placeholder="0" value={act.capexCost ?? ''}
                      onChange={e => store.updatePdcaAction(act.id, { capexCost: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) })} />
                  </label>
                  <button type="button" className="btn sm" onClick={() => setExpandedOps(expandedOps === act.id ? null : act.id)}>
                    Linked ops ({act.operationIds.length})
                  </button>
                  <input type="text" className="grow" aria-label="PDCA note" value={act.note} onChange={e => store.updatePdcaAction(act.id, { note: e.target.value })} placeholder="Root cause / verification note…" />
                </div>
                {expandedOps === act.id ? (
                  <div className="row wrap" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                    <span className="small muted">Operations:</span>
                    {ops.map(op => (
                      <button key={op.id} type="button" className={`chip ${act.operationIds.includes(op.id) ? 'on' : ''}`} onClick={() => toggleOp(act.id, op.id)}>
                        {op.name}
                      </button>
                    ))}
                  </div>
                ) : act.operationIds.length ? (
                  <div className="small faint" style={{ marginTop: 4 }}>Linked to: {act.operationIds.map(opName).join(', ')}</div>
                ) : null}
              </div>
            ))}
          </div>
        ) : <Empty>No PDCA actions match the current filter. Trigger actions with <b>+ PDCA</b> from any module (Mudas, Yamazumi, Gantt, Spaghetti, Mini-VSM, Capacity) or click <b>＋ New PDCA Action</b>.</Empty>}
      </Card>

      {a.kaizen.length ? (
        <>
          <div style={{ height: 14 }} />
          <Card title={`Field observations & notes (${a.kaizen.length}) — convert to PDCA`} flush>
            <div className="tablewrap" style={{ border: 0 }}>
              <table className="t">
                <thead><tr><th>Operation</th><th>Muda</th><th>Note</th><th className="num">Lost</th><th /></tr></thead>
                <tbody>
                  {a.kaizen.map((k, i) => (
                    <tr key={i}>
                      <td>{opName(k.operationId)}</td>
                      <td>{k.mudaNames.join(', ')}</td>
                      <td style={{ whiteSpace: 'normal' }}>{k.note}</td>
                      <td className="num">{fmt(k.lostSec)}</td>
                      <td>
                        <button className="btn sm" onClick={() => store.addPdcaAction({
                          title: k.note || `Reduce ${k.mudaNames[0] || 'Muda'} on ${opName(k.operationId)}`,
                          source: 'muda',
                          operationIds: [k.operationId],
                          reductionMode: 'sec',
                          reductionValue: +(k.lostSec > 0 ? k.lostSec : 1).toFixed(1),
                        })}>+ PDCA</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
