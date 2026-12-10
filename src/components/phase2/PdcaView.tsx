import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, Check, Empty, Kpi, NumField, Seg, pageTitle } from '../common';
import { Icon } from '../Icons';
import { evaluatePdcaPortfolio } from '../../engine/pdca';
import { defaultCosting } from '../../data/defaults';
import { fmtInt } from '../../engine/timeFormat';
import { sortedOps } from '../../state/actions';
import type { ViewId } from '../../state/StudyStore';
import type { PdcaPhase, PdcaSource } from '../../types/domain';

const PHASES: PdcaPhase[] = ['P', 'D', 'C', 'A'];
const SOURCES: { v: 'all' | PdcaSource; l: string; view?: ViewId }[] = [
  { v: 'all', l: 'All sources' },
  { v: 'smed', l: 'SMED', view: 'smed' },
  { v: 'yamazumi', l: 'Yamazumi', view: 'yamazumi' },
  { v: 'muda', l: 'Mudas', view: 'variations' },
  { v: 'spaghetti', l: 'Spaghetti', view: 'spaghetti' },
  { v: 'vsm', l: 'Mini-VSM', view: 'vsm' },
  { v: 'pert', l: 'PERT', view: 'pert' },
  { v: 'gantt', l: 'Gantt', view: 'gantt' },
  { v: 'ergo', l: 'Ergonomics', view: 'yamazumi' },
  { v: 'capacity', l: 'Capacity', view: 'capacity' },
  { v: 'layout', l: 'Layout', view: 'layout' },
  { v: 'sop', l: 'SOP', view: 'sop' },
  { v: 'general', l: 'General' },
];
const SOURCE_LABEL = new Map(SOURCES.map(s => [s.v, s.l]));
const SOURCE_VIEW = new Map(SOURCES.filter(s => s.view).map(s => [s.v, s.view!]));

export function PdcaView() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const [phaseFilter, setPhaseFilter] = useState<'all' | PdcaPhase>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | PdcaSource>('all');
  const [onlySim, setOnlySim] = useState(false);
  const [expandedOps, setExpandedOps] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const pdcaList = project.kaizen.pdca ?? [];
  const ops = useMemo(() => sortedOps(project), [project]);
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;

  const portfolio = useMemo(() => evaluatePdcaPortfolio(project, a), [project, a]);

  const dc = defaultCosting();
  const cost = {
    currency: project.costing?.currency ?? dc.currency,
    laborRatePerHour: project.costing?.laborRatePerHour ?? dc.laborRatePerHour,
    machineDowntimeRatePerHour: project.costing?.machineDowntimeRatePerHour ?? dc.machineDowntimeRatePerHour,
    changeoversPerWeek: project.costing?.changeoversPerWeek ?? dc.changeoversPerWeek,
  };
  const upCost = (patch: Partial<typeof cost>) =>
    store.commit(p => ({ ...p, costing: { ...cost, ...patch } }), `cost:${Object.keys(patch).join()}`);

  const filtered = pdcaList.filter(act => {
    if (phaseFilter !== 'all' && act.phase !== phaseFilter) return false;
    if (sourceFilter !== 'all' && (act.source ?? 'general') !== sourceFilter) return false;
    if (onlySim && !act.enabled) return false;
    return true;
  });

  const openCount = pdcaList.filter(x => x.phase !== 'A').length;
  const closedCount = pdcaList.filter(x => x.phase === 'A').length;
  const simCount = pdcaList.filter(x => x.enabled).length;
  const fmtMoney = (n: number) => `${fmtInt(n)} ${portfolio.currency}`;

  const toggleOp = (actId: string, opId: string) => {
    const act = pdcaList.find(x => x.id === actId); if (!act) return;
    const has = act.operationIds.includes(opId);
    store.updatePdcaAction(actId, { operationIds: has ? act.operationIds.filter(i => i !== opId) : [...act.operationIds, opId] });
  };

  return (
    <div id="view-pdca">
      {pageTitle('PDCA & Consolidated Kaizen ROI Hub', 'Central hub of every improvement action across Mudas, Yamazumi, SMED, Spaghetti, VSM, PERT, Ergonomics & Capacity — toggle Sim ☑ to see live impact and ROI')}

      <div className="kpis">
        <Kpi label="Active PDCA actions" value={`${simCount} / ${pdcaList.length}`} tone={simCount ? 'good' : undefined} sub={`${openCount} open · ${closedCount} standardized (A)`} />
        <Kpi label="Bottleneck / cycle gain" value={`${fmt(portfolio.bottleneckBeforeSec)} → ${fmt(portfolio.bottleneckAfterSec)}`}
          tone={portfolio.bottleneckSavedSec > 0.05 || portfolio.totalCycleSavedSecPerPc > 0.005 ? 'good' : undefined}
          sub={portfolio.totalCycleSavedSecPerPc > 0.005 ? `-${portfolio.totalCycleSavedSecPerPc.toFixed(portfolio.totalCycleSavedSecPerPc < 1 ? 2 : 1)} s/pc total labor` : 'No cycle gain yet'} />
        <Kpi id="kpi-pdca-smed" label="SMED downtime saved" value={`${fmt(portfolio.smedBeforeSec)} → ${fmt(portfolio.smedAfterSec)}`}
          tone={portfolio.smedSavedSecPerChangeover > 0 ? 'good' : undefined}
          sub={portfolio.smedSavedSecPerChangeover > 0 ? `-${fmt(portfolio.smedSavedSecPerChangeover)}/chg (-${portfolio.smedSavedPct.toFixed(0)}%)` : 'No SMED changeovers saved'} />
        <Kpi id="kpi-pdca-vsm" label="VSM lead time / WIP" value={`${fmt(portfolio.vsmLeadBeforeSec)} → ${fmt(portfolio.vsmLeadAfterSec)}`}
          tone={portfolio.vsmLeadSavedSec > 0 ? 'good' : undefined}
          sub={portfolio.vsmWipSavedPcs > 0 ? `-${portfolio.vsmWipSavedPcs.toFixed(1)} pcs WIP (-${fmt(portfolio.vsmLeadSavedSec)})` : 'No WIP reduction yet'} />
        <Kpi id="kpi-pdca-roi-annual" label="Consolidated Annual ROI" value={`${fmtMoney(portfolio.totalAnnualSavings)}/yr`}
          tone={portfolio.totalAnnualSavings > 0 ? 'good' : undefined}
          sub={portfolio.paybackMonths > 0 ? `Payback ${portfolio.paybackMonths.toFixed(1)} mo · CapEx ${fmtMoney(portfolio.totalCapex)}` : `${portfolio.totalAnnualHoursSaved.toFixed(0)} h/yr saved`} />
      </div>

      <Card title="Economic Costing & Portfolio Consolidation by Source" id="roi-card">
        <div className="row wrap" style={{ marginBottom: 12 }}>
          <label className="field">Currency
            <select aria-label="Currency" value={cost.currency} onChange={e => upCost({ currency: e.target.value })}>
              <option value="EUR">EUR (€)</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP (£)</option>
              <option value="CHF">CHF</option>
            </select>
          </label>
          <NumField id="in-cost-labor" label="Direct labor rate (/h)" min={0} value={cost.laborRatePerHour} onChange={v => upCost({ laborRatePerHour: v })} width={130} />
          <NumField id="in-cost-downtime" label="Machine downtime rate (/h)" min={0} value={cost.machineDowntimeRatePerHour} onChange={v => upCost({ machineDowntimeRatePerHour: v })} width={155} />
          <NumField id="in-cost-changeovers" label="Changeovers / week" min={0} value={cost.changeoversPerWeek} onChange={v => upCost({ changeoversPerWeek: v })} width={130} />
          <span className="spacer" />
          <div className="small muted mono">
            {fmtInt(portfolio.annualDemandPcs)} pcs/yr · {fmtInt(portfolio.changeoversPerYear)} chg/yr
          </div>
        </div>

        <div className="tablewrap">
          <table className="t" id="table-pdca-consolidation">
            <thead>
              <tr>
                <th>Source Module</th>
                <th className="num">Cards (Sim)</th>
                <th className="num">Cycle (s/pc)</th>
                <th className="num">SMED (s/chg)</th>
                <th className="num">VSM Lead (s)</th>
                <th className="num">Hours / yr</th>
                <th className="num">CapEx</th>
                <th className="num">Annual Value</th>
              </tr>
            </thead>
            <tbody>
              {portfolio.bySource.length ? portfolio.bySource.map(s => {
                const targetView = SOURCE_VIEW.get(s.source);
                return (
                  <tr key={s.source}>
                    <td>
                      {targetView ? (
                        <button type="button" className="btn sm ghost" onClick={() => store.setView(targetView)}>
                          {SOURCE_LABEL.get(s.source) ?? s.source} ↗
                        </button>
                      ) : (
                        <b>{SOURCE_LABEL.get(s.source) ?? s.source}</b>
                      )}
                    </td>
                    <td className="num mono">{s.enabledCount} / {s.count}</td>
                    <td className="num mono">{s.cycleDeltaSecPerPc > 0 ? `-${s.cycleDeltaSecPerPc.toFixed(2)}` : '—'}</td>
                    <td className="num mono">{s.smedDeltaSecPerChangeover > 0 ? `-${s.smedDeltaSecPerChangeover.toFixed(0)}` : '—'}</td>
                    <td className="num mono">{s.vsmLeadDeltaSec > 0 ? `-${s.vsmLeadDeltaSec.toFixed(0)}` : '—'}</td>
                    <td className="num mono">{s.annualHoursSaved.toFixed(1)} h</td>
                    <td className="num mono">{s.capexCost > 0 ? fmtMoney(s.capexCost) : '—'}</td>
                    <td className="num mono" style={{ fontWeight: 600, color: s.annualSavings > 0 ? 'var(--ok)' : undefined }}>{fmtMoney(s.annualSavings)}</td>
                  </tr>
                );
              }) : (
                <tr><td colSpan={8} className="muted" style={{ textAlign: 'center' }}>No PDCA actions yet — trigger + PDCA from any Analyse view or create one below.</td></tr>
              )}
            </tbody>
            {portfolio.bySource.length ? (
              <tfoot>
                <tr style={{ fontWeight: 700, background: 'var(--panel-2)' }}>
                  <td>CONSOLIDATED TOTAL (Zero Double Counting)</td>
                  <td className="num mono">{simCount} / {pdcaList.length}</td>
                  <td className="num mono">{portfolio.totalCycleSavedSecPerPc > 0.005 ? `-${portfolio.totalCycleSavedSecPerPc.toFixed(2)}` : '—'}</td>
                  <td className="num mono">{portfolio.smedSavedSecPerChangeover > 0.05 ? `-${portfolio.smedSavedSecPerChangeover.toFixed(0)}` : '—'}</td>
                  <td className="num mono">{portfolio.vsmLeadSavedSec > 0.5 ? `-${portfolio.vsmLeadSavedSec.toFixed(0)}` : '—'}</td>
                  <td className="num mono">{portfolio.totalAnnualHoursSaved.toFixed(1)} h</td>
                  <td className="num mono">{fmtMoney(portfolio.totalCapex)}</td>
                  <td className="num mono" style={{ color: 'var(--ok)' }}>{fmtMoney(portfolio.totalAnnualSavings)}</td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </Card>

      <div style={{ height: 14 }} />

      <Card title={`PDCA Action Plan (${filtered.length})`} actions={
        <div className="row wrap">
          <Seg<'all' | PdcaPhase> label="Filter by phase" value={phaseFilter} onChange={setPhaseFilter}
            options={[{ v: 'all', l: 'All' }, ...PHASES.map(p => ({ v: p, l: `${p} (${pdcaList.filter(x => x.phase === p).length})` }))]} />
          <select id="sel-pdca-source-filter" aria-label="Filter by source" value={sourceFilter} onChange={e => setSourceFilter(e.target.value as 'all' | PdcaSource)}>
            {SOURCES.map(s => <option key={s.v} value={s.v}>{s.l}</option>)}
          </select>
          <Check checked={onlySim} onChange={setOnlySim} label="Simulated only" />
          {selectedIds.length >= 2 ? (
            <button type="button" className="btn sm primary" id="btn-pdca-merge"
              onClick={() => { store.mergePdcaActions(selectedIds); setSelectedIds([]); }}>
              🔗 Combine selected ({selectedIds.length})
            </button>
          ) : null}
          <button type="button" className="btn sm" id="btn-pdca-open-diff" onClick={() => store.setView('exports')}>Compare T0 vs T1 / Realization →</button>
          <button className="btn sm primary" id="btn-pdca-new" onClick={() => store.addPdcaAction({ source: 'general' })}>＋ New PDCA Action</button>
        </div>
      }>
        {filtered.length ? (
          <div className="col" style={{ gap: 10 }}>
            {filtered.map(act => {
              const imp = portfolio.byAction[act.id];
              const jumpView = SOURCE_VIEW.get(act.source ?? 'general');
              const picked = selectedIds.includes(act.id);
              return (
                <div key={act.id} className="card" style={{ boxShadow: 'none', padding: 12, borderLeft: `4px solid ${act.enabled ? 'var(--ok)' : 'var(--border-strong)'}` }} data-pdca-card={act.id}>
                  <div className="row wrap">
                    <label className="check" title="Select action to combine">
                      <input type="checkbox" aria-label={`Select ${act.title}`} checked={picked}
                        onChange={e => setSelectedIds(cur => (e.target.checked ? [...new Set([...cur, act.id])] : cur.filter(x => x !== act.id)))} />
                    </label>
                    <Check id={`chk-pdca-sim-${act.id}`} checked={act.enabled}
                      onChange={b => {
                        if (b) {
                          store.commit(p => ({ ...p, kaizen: { ...p.kaizen, active: true, pdca: (p.kaizen.pdca ?? []).map(x => (x.id === act.id ? { ...x, enabled: true } : x)) } }));
                        } else {
                          store.updatePdcaAction(act.id, { enabled: false });
                        }
                      }}
                      label={<span className="small"><b>Sim</b></span>} />
                    <Seg<PdcaPhase> label="PDCA phase" value={act.phase} onChange={ph => store.updatePdcaAction(act.id, { phase: ph })} options={PHASES.map(ph => ({ v: ph, l: ph }))} />
                    <select aria-label="Action source" value={act.source ?? 'general'} onChange={e => store.updatePdcaAction(act.id, { source: e.target.value as PdcaSource })}>
                      {SOURCES.filter(s => s.v !== 'all').map(s => <option key={s.v} value={s.v}>{s.l}</option>)}
                    </select>
                    {jumpView ? (
                      <button type="button" className="btn sm ghost" data-pdca-jump={act.id} title={`Open ${SOURCE_LABEL.get(act.source ?? 'general')}`} onClick={() => store.setView(jumpView)}>
                        ↗ Open module
                      </button>
                    ) : null}
                    <input type="text" className="grow" aria-label="PDCA title" value={act.title} onChange={e => store.updatePdcaAction(act.id, { title: e.target.value })} placeholder="Describe the Kaizen improvement…" />
                    <input type="text" style={{ width: 115 }} aria-label="Owner" value={act.owner} onChange={e => store.updatePdcaAction(act.id, { owner: e.target.value })} placeholder="Owner" />
                    <input type="text" style={{ width: 105 }} aria-label="Due date" value={act.dueDate} onChange={e => store.updatePdcaAction(act.id, { dueDate: e.target.value })} placeholder="YYYY-MM-DD" />
                    <button type="button" className="btn sm ghost danger" aria-label="Delete PDCA action" onClick={() => store.deletePdcaAction(act.id)}><Icon name="trash" size={13} /></button>
                  </div>

                  {/* Per-Card Marginal Gains Summary Bar */}
                  {imp ? (
                    <div className="row wrap" data-pdca-gain={act.id} style={{ marginTop: 8, padding: '6px 10px', borderRadius: 6, background: 'var(--panel-2)', border: '1px solid var(--border)', gap: 10 }}>
                      <span className="badge" style={{ fontWeight: 700 }}>{imp.effectSummary}</span>
                      {imp.smedDeltaSecPerChangeover > 0 ? <span className="badge good mono"><Icon name="bolt" size={11} /> -{imp.smedDeltaSecPerChangeover.toFixed(0)} s/chg</span> : null}
                      {imp.cycleDeltaSecPerPc > 0 ? <span className="badge good mono"><Icon name="stopwatch" size={11} /> -{imp.cycleDeltaSecPerPc.toFixed(2)} s/pc</span> : null}
                      {imp.bottleneckDeltaSec > 0 ? <span className="badge good mono">BN -{imp.bottleneckDeltaSec.toFixed(1)} s</span> : null}
                      {imp.vsmWipDeltaPcs > 0 ? <span className="badge good mono"><Icon name="box" size={11} /> -{imp.vsmWipDeltaPcs.toFixed(1)} pcs ({fmt(imp.vsmLeadDeltaSec)} lead)</span> : null}
                      <span className="spacer" />
                      <span className="small mono" style={{ fontWeight: 700, color: imp.totalAnnualSavings > 0 ? 'var(--ok)' : 'var(--text-2)' }}>
                        +{fmtMoney(imp.totalAnnualSavings)}/yr ({(imp.annualLaborHoursSaved + imp.annualSmedHoursSaved).toFixed(1)} h/yr)
                      </span>
                      {imp.paybackMonths > 0 ? <span className="badge mono">Payback {imp.paybackMonths.toFixed(1)} mo</span> : null}
                    </div>
                  ) : null}

                  <div className="row wrap" style={{ marginTop: 8 }}>
                    {act.smedEffect ? (
                      <div className="row wrap" style={{ gap: 6 }}>
                        <label className="row small muted">SMED Effect
                          <select aria-label="SMED effect kind" value={act.smedEffect.kind}
                            onChange={e => store.updatePdcaAction(act.id, { smedEffect: { kind: e.target.value as 'externalize' | 'parallelize' | 'streamline', targetCrewIndex: e.target.value === 'parallelize' ? (act.smedEffect?.targetCrewIndex ?? 2) : undefined } })}>
                            <option value="externalize">Externalize (IED→OED)</option>
                            <option value="parallelize">Pit-Crew Parallelize</option>
                            <option value="streamline">Streamline duration</option>
                          </select>
                        </label>
                        {act.smedEffect.kind === 'parallelize' ? (
                          <label className="row small muted">Crew
                            <select aria-label="Target crew" value={act.smedEffect.targetCrewIndex ?? 2}
                              onChange={e => store.updatePdcaAction(act.id, { smedEffect: { kind: 'parallelize', targetCrewIndex: Number(e.target.value) || 2 } })}>
                              {[2, 3, 4].map(c => <option key={c} value={c}>Crew {c}</option>)}
                            </select>
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                    {act.vsmEffect ? (
                      <label className="row small muted">Target WIP (pcs)
                        <input type="number" min={0} step={1} style={{ width: 64 }} aria-label="Target WIP pcs" value={act.vsmEffect.targetWipAvg}
                          onChange={e => store.updatePdcaAction(act.id, { vsmEffect: { ...act.vsmEffect!, targetWipAvg: Math.max(0, Number(e.target.value) || 0) } })} />
                      </label>
                    ) : null}
                    {!act.smedEffect || act.smedEffect.kind === 'streamline' ? (
                      <>
                        {!act.vsmEffect ? (
                          <label className="row small muted">Target Muda
                            <select aria-label="Target Muda" value={act.mudaTagId ?? ''} onChange={e => store.updatePdcaAction(act.id, { mudaTagId: e.target.value || undefined })}>
                              <option value="">— any / none —</option>
                              {project.mudaTags.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                            </select>
                          </label>
                        ) : null}
                        <label className="row small muted">Est. reduction
                          <input type="number" min={0} step="0.5" style={{ width: 70 }} aria-label="Reduction value" value={act.reductionValue}
                            onChange={e => store.updatePdcaAction(act.id, { reductionValue: Math.max(0, Number(e.target.value) || 0) })} />
                          <select aria-label="Reduction unit" value={act.reductionMode} onChange={e => store.updatePdcaAction(act.id, { reductionMode: e.target.value as 'sec' | 'pct' })}>
                            <option value="sec">s</option><option value="pct">% of Muda/NVA</option>
                          </select>
                        </label>
                      </>
                    ) : null}
                    <label className="row small muted">CapEx ({portfolio.currency})
                      <input type="number" min={0} step="50" style={{ width: 78 }} aria-label="CapEx cost" placeholder="0" value={act.capexCost ?? ''}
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
              );
            })}
          </div>
        ) : <Empty>No PDCA actions match the current filter. Trigger actions with <b>+ PDCA</b> from any module (Mudas, Yamazumi, SMED, Gantt, PERT, Spaghetti, Mini-VSM, Capacity) or click <b>＋ New PDCA Action</b>.</Empty>}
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
