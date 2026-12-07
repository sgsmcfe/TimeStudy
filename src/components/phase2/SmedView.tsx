import { useMemo } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, CAT_COLOR, ChartFrame, Empty, Kpi, Legend, pageTitle } from '../common';
import { Icon } from '../Icons';
import { GanttChart, type GLane } from './charts';
import { computeSmed } from '../../engine/smed';
import { evaluatePdcaPortfolio } from '../../engine/pdca';
import { addOperation, deleteOperation, updateOperation } from '../../state/actions';
import { fmtInt } from '../../engine/timeFormat';

export function SmedView() {
  const { project, store } = useStudy();
  const a = useAnalysis();
  const fmt = useFmt();
  const sim = project.kaizen.active;
  const smed = useMemo(() => computeSmed(project, a, { future: sim }), [project, a, sim]);
  const portfolio = useMemo(() => evaluatePdcaPortfolio(project, a), [project, a]);

  const pdcaList = project.kaizen.pdca ?? [];
  const smedPdca = pdcaList.filter(x => x.source === 'smed' || !!x.smedEffect);
  const activeSmedPdca = smedPdca.filter(x => x.enabled);
  const smedPortfolioRow = portfolio.bySource.find(s => s.source === 'smed');

  const addChangeoverTask = () => {
    store.commit(p => {
      const idx = p.operations.filter(o => o.scope === 'off_cycle' && (o.frequencyConfig?.mode === 'per_changeover' || o.smedType)).length + 1;
      return addOperation(p, {
        name: `Changeover step ${idx}`,
        code: `SMED${idx}`,
        scope: 'off_cycle',
        category: 'NNVA',
        batchMode: 'periodic',
        smedType: 'internal',
        smedCrewIndex: 1,
        frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: 180 },
      }).project;
    });
  };

  const loadSmedTemplate = () => {
    const preset: { name: string; code: string; sec: number; note: string }[] = [
      { name: 'Stage tools & next die at press', code: 'SMED1', sec: 180, note: 'Pre-stage tooling & shadow board while machine runs (OED candidate)' },
      { name: 'Unclamp & remove outgoing die', code: 'SMED2', sec: 210, note: 'Replace hex bolts with quarter-turn quick clamps' },
      { name: 'Position & quick-clamp new die', code: 'SMED3', sec: 195, note: 'Use dowel alignment pins & pit-crew Crew 2' },
      { name: 'First-off gauge check & centerline', code: 'SMED4', sec: 120, note: 'Use fixed stops / go-no-go gauge instead of trial runs' },
    ];
    store.commit(p => {
      let next = p;
      for (const s of preset) {
        next = addOperation(next, {
          name: s.name,
          code: s.code,
          scope: 'off_cycle',
          category: 'NNVA',
          batchMode: 'periodic',
          smedType: 'internal',
          smedCrewIndex: 1,
          kaizenNote: s.note,
          frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: s.sec },
        }).project;
      }
      return next;
    });
    store.toast('Loaded 4-step baseline changeover template (toggle IED→OED / Crew to create PDCA actions)');
  };

  const applyRecommendedLot = () => {
    const nextLot = smed.recommendedLotSizeAfter;
    if (!nextLot || nextLot <= 0) return;
    store.commit(p => {
      let next = p;
      for (const t of smed.tasks) {
        const fc = t.op.frequencyConfig ?? { mode: 'per_changeover' as const, piecesInterval: 200, timeIntervalSec: 1800 };
        next = updateOperation(next, t.op.id, { frequencyConfig: { ...fc, mode: 'per_changeover', piecesInterval: nextLot } });
      }
      return next;
    });
    store.toast(`Applied recommended EPEI lot (${nextLot} pcs)`);
  };

  const convertOffCycleToSmed = (opId: string) => {
    store.commit(p => {
      const op = p.operations.find(o => o.id === opId);
      if (!op) return p;
      return updateOperation(p, opId, {
        smedType: 'internal',
        smedCrewIndex: 1,
        frequencyConfig: {
          mode: 'per_changeover',
          piecesInterval: op.frequencyConfig?.piecesInterval ?? 200,
          timeIntervalSec: op.frequencyConfig?.timeIntervalSec ?? 1800,
          manualDurationSec: op.frequencyConfig?.manualDurationSec,
        },
      });
    });
    store.toast('Converted off-cycle task to SMED changeover step');
  };

  const convertibleOffCycle = useMemo(
    () => project.operations.filter(o => o.scope === 'off_cycle' && o.frequencyConfig?.mode !== 'per_changeover' && o.smedType === undefined),
    [project.operations],
  );

  const findSmedPdca = (opId: string, kind: 'externalize' | 'parallelize' | 'streamline') =>
    pdcaList.find(x => x.operationIds.includes(opId) && x.smedEffect?.kind === kind);

  const toggleExternalizePdca = (opId: string, opName: string, note: string) => {
    const existing = findSmedPdca(opId, 'externalize');
    if (existing) {
      const enable = !existing.enabled;
      store.commit(p => ({
        ...p,
        kaizen: {
          ...p.kaizen,
          active: enable ? true : p.kaizen.active,
          pdca: (p.kaizen.pdca ?? []).map(x => (x.id === existing.id ? { ...x, enabled: enable } : x)),
        },
      }));
      store.toast(enable ? `Enabled SMED PDCA externalization for "${opName}"` : `Disabled SMED PDCA externalization for "${opName}"`);
      return;
    }
    store.addPdcaAction({
      title: `SMED Externalize (IED→OED): ${opName}`,
      source: 'smed',
      phase: 'D',
      operationIds: [opId],
      reductionMode: 'sec',
      reductionValue: 0,
      smedEffect: { kind: 'externalize' },
      simLink: { kind: 'smed', refId: opId, meta: 'IED→OED' },
      note: note || 'Pre-stage / verify outside machine stop time',
    });
  };

  const setCrewPdca = (opId: string, opName: string, crew: number) => {
    const existing = findSmedPdca(opId, 'parallelize');
    if (crew <= 1) {
      if (existing) store.updatePdcaAction(existing.id, { enabled: false });
      return;
    }
    if (existing) {
      store.commit(p => ({
        ...p,
        kaizen: {
          ...p.kaizen,
          active: true,
          pdca: (p.kaizen.pdca ?? []).map(x => (
            x.id === existing.id
              ? {
                ...x,
                enabled: true,
                title: `SMED Pit-Crew (Crew ${crew}): ${opName}`,
                smedEffect: { kind: 'parallelize', targetCrewIndex: crew },
                simLink: { kind: 'smed', refId: opId, meta: `Crew ${crew}` },
              }
              : x
          )),
        },
      }));
      store.toast(`Updated SMED Pit-Crew PDCA → Crew ${crew}`);
      return;
    }
    store.addPdcaAction({
      title: `SMED Pit-Crew (Crew ${crew}): ${opName}`,
      source: 'smed',
      phase: 'P',
      operationIds: [opId],
      reductionMode: 'sec',
      reductionValue: 0,
      smedEffect: { kind: 'parallelize', targetCrewIndex: crew },
      simLink: { kind: 'smed', refId: opId, meta: `Crew ${crew}` },
      note: `Parallelize task with Crew ${crew} during changeover`,
    });
  };

  const setStreamlinePdca = (opId: string, opName: string, pct: number) => {
    const cleanPct = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
    const existing = findSmedPdca(opId, 'streamline');
    if (cleanPct <= 0) {
      if (existing) store.updatePdcaAction(existing.id, { enabled: false, reductionValue: 0 });
      return;
    }
    if (existing) {
      store.commit(p => ({
        ...p,
        kaizen: {
          ...p.kaizen,
          active: true,
          pdca: (p.kaizen.pdca ?? []).map(x => (
            x.id === existing.id
              ? {
                ...x,
                enabled: true,
                title: `SMED Streamline (−${cleanPct}%): ${opName}`,
                reductionMode: 'pct',
                reductionValue: cleanPct,
                simLink: { kind: 'smed', refId: opId, meta: `-${cleanPct}%` },
              }
              : x
          )),
        },
      }), `smedstr:${opId}`);
      return;
    }
    store.addPdcaAction({
      title: `SMED Streamline (−${cleanPct}%): ${opName}`,
      source: 'smed',
      phase: 'P',
      operationIds: [opId],
      reductionMode: 'pct',
      reductionValue: cleanPct,
      smedEffect: { kind: 'streamline' },
      simLink: { kind: 'smed', refId: opId, meta: `-${cleanPct}%` },
      note: 'Quick-locks, centering pins, toolless fasteners',
    });
  };

  const lanes: GLane[] = smed.lanes.map(l => ({
    key: l.key,
    label: l.label,
    suffix: fmt(l.totalSec),
    bars: l.items.map(it => ({
      id: it.op.id,
      start: it.startSec,
      end: it.endSec,
      label: it.op.name,
      color: l.kind === 'external' ? CAT_COLOR.VA! : CAT_COLOR.NNVA!,
      dashed: l.kind === 'external',
    })),
  }));
  const maxSpan = Math.max(10, ...smed.lanes.map(l => l.totalSec)) * 1.08;

  return (
    <div id="view-smed">
      {pageTitle(
        'SMED Changeover Analysis',
        'Analyze measured Video/Live changeover steps (IED vs OED, Pit-Crew parallelism, streamlining & EPEI); every improvement flows directly into 3. PDCA',
      )}

      <div className="kpis">
        <Kpi id="kpi-smed-downtime" label="Machine downtime / changeover" value={`${fmt(smed.sequentialTotalSec)} → ${fmt(smed.internalDowntimeAfterSec)}`}
          tone={smed.downtimeSavedSec > 0 ? 'good' : undefined}
          sub={smed.downtimeSavedSec > 0 ? `-${fmt(smed.downtimeSavedSec)} (-${smed.downtimeSavedPct.toFixed(0)}%)` : sim ? 'Enable SMED actions in PDCA' : 'Switch to 🧪 Simulation or trigger actions'} />
        <Kpi label="External work (masked OED)" value={fmt(smed.externalRunSec)} tone={smed.externalRunSec > 0 ? 'good' : undefined} sub={`${smed.crewCount} internal crew(s)`} />
        <Kpi label="Lot size / EPEI impact" value={`${smed.lotSizeBefore} → ${smed.recommendedLotSizeAfter} pcs`} tone={smed.recommendedLotSizeAfter < smed.lotSizeBefore ? 'good' : undefined} sub="Proportional batch reduction" />
        <Kpi id="kpi-smed-pdca" label="SMED gains in 3. PDCA"
          value={smedPortfolioRow ? `${fmtInt(smedPortfolioRow.annualSavings)} ${portfolio.currency}/yr` : `${smedPdca.length} action(s)`}
          tone={activeSmedPdca.length > 0 ? 'good' : undefined}
          sub={`${activeSmedPdca.length} active / ${smedPdca.length} total · centralized in PDCA`} />
      </div>

      <div className="method-live row wrap" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
        <span>
          💡 <b>PDCA-Unified Workflow:</b> Measuring steps in <b>1. Mesure (Video or Live)</b> preserves your baseline. Toggling <b>Externalize</b>, <b>Pit-Crew</b> or <b>Streamline</b> creates linked <b>PDCA actions</b> whose time &amp; financial ROI live inside <b>3. PDCA</b>.
        </span>
        <button type="button" className="btn sm primary" id="btn-smed-open-pdca" onClick={() => store.setView('pdca')}>
          View All Gains &amp; ROI in 3. PDCA →
        </button>
      </div>

      <Card title="SMED 4-Stage Pit-Crew Workshop" id="smed-workshop" actions={
        <div className="row wrap">
          <button type="button" className="btn sm primary" id="btn-add-smed-task" onClick={addChangeoverTask}>＋ Add Changeover Task</button>
          <button type="button" className="btn sm" id="btn-load-smed-template" onClick={loadSmedTemplate}><Icon name="bolt" size={13} /> 4-Step Template</button>
          {smed.tasks.length > 0 && smed.recommendedLotSizeAfter > 0 && smed.recommendedLotSizeAfter < smed.lotSizeBefore ? (
            <button type="button" className="btn sm" id="btn-apply-epei" onClick={applyRecommendedLot}>Apply EPEI ({smed.recommendedLotSizeAfter} pcs)</button>
          ) : null}
        </div>
      }>
        {smed.tasks.length ? (
          <>
            <div className="tablewrap" style={{ marginBottom: 14 }}>
              <table className="t" id="table-smed">
                <thead>
                  <tr>
                    <th>Changeover step (Step 1)</th>
                    <th className="num">Baseline (Video / Live / Est.)</th>
                    <th className="num">Lot (pcs)</th>
                    <th>Stage 2 · Externalize (PDCA)</th>
                    <th>Stage 3 · Crew (PDCA)</th>
                    <th className="num">Stage 4 · −% (PDCA)</th>
                    <th className="num">{sim ? 'Simulated' : 'Measured'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {smed.tasks.map(t => {
                    const fc = t.op.frequencyConfig ?? { mode: 'per_changeover' as const, piecesInterval: 200, timeIntervalSec: 1800 };
                    const hasManual = fc.manualDurationSec !== undefined && fc.manualDurationSec > 0;
                    const extAct = findSmedPdca(t.op.id, 'externalize');
                    const parAct = findSmedPdca(t.op.id, 'parallelize');
                    const strAct = findSmedPdca(t.op.id, 'streamline');
                    const extOn = !!(extAct?.enabled);
                    const crewSim = parAct?.enabled ? (parAct.smedEffect?.targetCrewIndex ?? 2) : t.baselineCrewIndex;
                    const pctSim = strAct?.enabled ? strAct.reductionValue : (project.kaizen.reductionPct?.[t.op.id] ?? '');
                    return (
                      <tr key={t.op.id} data-smed-row={t.op.id}>
                        <td>
                          <div className="col" style={{ gap: 3 }}>
                            <input type="text" style={{ minWidth: 160, fontWeight: 600 }} aria-label={`SMED step name ${t.op.name}`}
                              value={t.op.name} onChange={e => store.commit(p => updateOperation(p, t.op.id, { name: e.target.value }), `smedname:${t.op.id}`)} />
                            <input type="text" style={{ minWidth: 160, fontSize: 11 }} aria-label={`SMED Kaizen note ${t.op.name}`}
                              placeholder="Quick-clamp / Pit-crew note…" value={t.op.kaizenNote}
                              onChange={e => store.commit(p => updateOperation(p, t.op.id, { kaizenNote: e.target.value }), `smednote:${t.op.id}`)} />
                          </div>
                        </td>
                        <td className="num">
                          <div className="col" style={{ alignItems: 'flex-end', gap: 3 }}>
                            <div className="row" style={{ gap: 4 }}>
                              {t.isMeasured ? (
                                <span className="badge good" data-smed-source={t.op.id} title="Duration taken directly from real recorded video/live observations">
                                  Measured (n={t.obsCount})
                                </span>
                              ) : (
                                <span className="badge" data-smed-source={t.op.id} title="Manual duration estimate (recording in Video/Live replaces it automatically)">
                                  Estimate
                                </span>
                              )}
                              {hasManual && t.obsCount > 0 ? (
                                <button type="button" className="btn sm ghost" title="Revert to measured observations"
                                  onClick={() => store.commit(p => updateOperation(p, t.op.id, { frequencyConfig: { ...fc, mode: 'per_changeover', manualDurationSec: undefined } }))}>
                                  ↺ Use Measured
                                </button>
                              ) : null}
                            </div>
                            <div className="row" style={{ gap: 4 }}>
                              <input type="number" min={0} step={5} style={{ width: 64 }} aria-label={`Duration sec ${t.op.name}`}
                                value={hasManual ? fc.manualDurationSec : Math.round(t.beforeSec)}
                                onChange={e => store.commit(p => updateOperation(p, t.op.id, {
                                  frequencyConfig: { ...fc, mode: 'per_changeover', manualDurationSec: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) },
                                }), `smeddur:${t.op.id}`)} />
                              <button type="button" className="btn sm" data-smed-video={t.op.id} title="Time this changeover task in Video Timing (SMED focus)"
                                onClick={() => store.timeSmedStep(t.op.id, 'video')}><Icon name="video" size={12} /> Video</button>
                              <button type="button" className="btn sm" data-smed-live={t.op.id} title="Time this changeover task live in Live Stopwatch (SMED focus)"
                                onClick={() => store.timeSmedStep(t.op.id, 'live')}><Icon name="stopwatch" size={12} /> Live</button>
                            </div>
                          </div>
                        </td>
                        <td className="num">
                          <input type="number" min={1} style={{ width: 58 }} aria-label={`Lot size ${t.op.name}`}
                            value={fc.piecesInterval}
                            onChange={e => store.commit(p => updateOperation(p, t.op.id, { frequencyConfig: { ...fc, mode: 'per_changeover', piecesInterval: Math.max(1, Number(e.target.value) || 1) } }), `smedlot:${t.op.id}`)} />
                        </td>
                        <td>
                          <button type="button" data-smed-toggle={t.op.id} className={`chip ${extOn || t.smedType === 'external' ? 'on' : ''}`}
                            onClick={() => toggleExternalizePdca(t.op.id, t.op.name, t.op.kaizenNote)}>
                            {t.smedType === 'external' ? 'External (OED · PDCA ✓)' : extOn ? 'PDCA OED (enable Sim)' : 'Internal (IED) → Make OED'}
                          </button>
                        </td>
                        <td>
                          <select aria-label={`Crew ${t.op.name}`} data-smed-crew={t.op.id} disabled={t.smedType === 'external'} value={crewSim}
                            onChange={e => setCrewPdca(t.op.id, t.op.name, Number(e.target.value) || 1)}>
                            {[1, 2, 3, 4].map(c => <option key={c} value={c}>Crew {c}{c > 1 ? ' (PDCA)' : ''}</option>)}
                          </select>
                        </td>
                        <td className="num">
                          <input type="number" min={0} max={100} style={{ width: 60 }} aria-label={`SMED reduction % ${t.op.name}`} data-smed-pct={t.op.id}
                            value={pctSim} placeholder="0"
                            onChange={e => setStreamlinePdca(t.op.id, t.op.name, e.target.value === '' ? 0 : Number(e.target.value))} />
                        </td>
                        <td className="num mono" style={{ fontWeight: 700, color: t.afterSec < t.beforeSec || t.smedType === 'external' ? 'var(--ok)' : undefined }}>{fmt(t.afterSec)}</td>
                        <td>
                          <div className="row" style={{ gap: 4 }}>
                            <button type="button" className="btn sm ghost" data-smed-del={t.op.id} aria-label={`Delete SMED task ${t.op.name}`}
                              onClick={() => store.commit(p => deleteOperation(p, t.op.id))}>✕</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ChartFrame name="smed-pitcrew">
              <GanttChart id="chart-smed-gantt" lanes={lanes} from={0} to={maxSpan} fmt={fmt} />
            </ChartFrame>
            <Legend items={[{ label: 'Internal (IED · Machine Stopped)', color: CAT_COLOR.NNVA! }, { label: 'External (OED · Machine Running)', color: CAT_COLOR.VA! }]} />
          </>
        ) : (
          <Empty>
            <div className="col" style={{ gap: 8, alignItems: 'center' }}>
              <span>No changeover tasks (<code>per_changeover</code>) in this study yet. Time them directly in <b>1. Mesure (Video / Live → SMED)</b>, click <b>+ Add Changeover Task</b>, or load the <b>4-Step Template</b>.</span>
              {convertibleOffCycle.length > 0 ? (
                <div className="row wrap" style={{ justifyContent: 'center', gap: 6 }}>
                  <span className="small muted">Or convert existing off-cycle tasks:</span>
                  {convertibleOffCycle.map(op => (
                    <button key={op.id} type="button" className="btn sm" data-smed-convert={op.id} onClick={() => convertOffCycleToSmed(op.id)}>
                      ↳ {op.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </Empty>
        )}
      </Card>
    </div>
  );
}
