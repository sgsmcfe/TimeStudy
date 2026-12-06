import { useMemo } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, CAT_COLOR, ChartFrame, Empty, Kpi, Legend, NumField, pageTitle } from '../common';
import { Icon } from '../Icons';
import { GanttChart, type GLane } from './charts';
import { computeSmed, computeKaizenRoi } from '../../engine/smed';
import { addOperation, deleteOperation, updateOperation } from '../../state/actions';
import { defaultCosting } from '../../data/defaults';
import { fmtInt } from '../../engine/timeFormat';

export function SmedView() {
  const { project, store } = useStudy();
  const a = useAnalysis();
  const fmt = useFmt();
  const sim = project.kaizen.active;
  const smed = useMemo(() => computeSmed(project, a, { future: sim }), [project, a, sim]);
  const roi = useMemo(() => computeKaizenRoi(project, a), [project, a]);

  const dc = defaultCosting();
  const cost = {
    currency: project.costing?.currency ?? dc.currency,
    laborRatePerHour: project.costing?.laborRatePerHour ?? dc.laborRatePerHour,
    machineDowntimeRatePerHour: project.costing?.machineDowntimeRatePerHour ?? dc.machineDowntimeRatePerHour,
    changeoversPerWeek: project.costing?.changeoversPerWeek ?? dc.changeoversPerWeek,
  };

  const upCost = (patch: Partial<typeof cost>) =>
    store.commit(p => ({ ...p, costing: { ...cost, ...patch } }), `cost:${Object.keys(patch).join()}`);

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
    const preset: { name: string; code: string; smedType: 'internal' | 'external'; crew: number; sec: number; note: string }[] = [
      { name: 'Stage tools & next die at press', code: 'SMED1', smedType: 'external', crew: 1, sec: 180, note: 'Pre-stage tooling & shadow board while running' },
      { name: 'Unclamp & remove outgoing die', code: 'SMED2', smedType: 'internal', crew: 1, sec: 210, note: 'Replace hex bolts with quarter-turn quick clamps' },
      { name: 'Position & quick-clamp new die', code: 'SMED3', smedType: 'internal', crew: 2, sec: 195, note: 'Use dowel alignment pins & pit-crew Crew 2' },
      { name: 'First-off gauge check & centerline', code: 'SMED4', smedType: 'internal', crew: 1, sec: 120, note: 'Use fixed stops / go-no-go gauge instead of trial runs' },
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
          smedType: s.smedType,
          smedCrewIndex: s.crew,
          kaizenNote: s.note,
          frequencyConfig: { mode: 'per_changeover', piecesInterval: 200, timeIntervalSec: 1800, manualDurationSec: s.sec },
        }).project;
      }
      return next;
    });
    store.toast('Loaded 4-step die changeover template');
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

  const timeInLive = (opId: string) => {
    store.startLiveStopwatch();
    if (!store.state.ui.openCaptures[opId]) store.toggleCapture(opId);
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

  const setSimPct = (opId: string, pct: number) => {
    store.commit(p => {
      const r = { ...(p.kaizen.reductionPct ?? {}) };
      if (!Number.isFinite(pct) || pct <= 0) delete r[opId]; else r[opId] = Math.min(100, pct);
      return { ...p, kaizen: { ...p.kaizen, active: true, reductionPct: r } };
    }, `smedpct:${opId}`);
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
  const fmtMoney = (n: number) => `${fmtInt(n)} ${cost.currency}`;

  return (
    <div id="view-smed">
      {pageTitle(
        'SMED Changeover Studio & Financial Kaizen ROI',
        'Separate Internal (IED) vs External (OED) changeover work, parallelize pit-crew teams, reduce batch sizes (EPEI), and quantify annual savings',
      )}

      <div className="kpis">
        <Kpi id="kpi-smed-downtime" label="Machine downtime / changeover" value={`${fmt(smed.sequentialTotalSec)} → ${fmt(smed.internalDowntimeAfterSec)}`}
          tone={smed.downtimeSavedSec > 0 ? 'good' : undefined}
          sub={smed.downtimeSavedSec > 0 ? `-${fmt(smed.downtimeSavedSec)} (-${smed.downtimeSavedPct.toFixed(0)}%)` : 'No SMED reduction yet'} />
        <Kpi label="External work (masked)" value={fmt(smed.externalRunSec)} tone={smed.externalRunSec > 0 ? 'good' : undefined} sub={`${smed.crewCount} internal crew(s)`} />
        <Kpi label="Lot size / EPEI impact" value={`${smed.lotSizeBefore} → ${smed.recommendedLotSizeAfter} pcs`} tone={smed.recommendedLotSizeAfter < smed.lotSizeBefore ? 'good' : undefined} sub="Proportional batch reduction" />
        <Kpi id="kpi-roi-annual" label="Annual Kaizen ROI" value={`${fmtMoney(roi.totalAnnualSavings)}/yr`} tone={roi.totalAnnualSavings > 0 ? 'good' : undefined}
          sub={roi.paybackMonths > 0 ? `Payback ${roi.paybackMonths.toFixed(1)} mo (CapEx ${fmtMoney(roi.totalCapex)})` : `${roi.laborHoursSavedPerYear.toFixed(0)}h labor + ${roi.smedHoursSavedPerYear.toFixed(0)}h SMED`} />
      </div>

      <Card title="SMED 4-Stage Pit-Crew Workshop" id="smed-workshop" actions={
        <div className="row wrap">
          <button type="button" className="btn sm primary" id="btn-add-smed-task" onClick={addChangeoverTask}>＋ Add Changeover Task</button>
          <button type="button" className="btn sm" id="btn-load-smed-template" onClick={loadSmedTemplate}><Icon name="bolt" size={13} /> 4-Step Template</button>
          {smed.tasks.length > 0 && smed.recommendedLotSizeAfter > 0 && smed.recommendedLotSizeAfter < smed.lotSizeBefore ? (
            <button type="button" className="btn sm" id="btn-apply-epei" onClick={applyRecommendedLot}>Apply EPEI ({smed.recommendedLotSizeAfter} pcs)</button>
          ) : null}
          {smed.downtimeSavedSec > 0 ? (
            <button type="button" className="btn sm" onClick={() => store.addPdcaAction({
              title: `Standardize SMED changeover (-${smed.downtimeSavedPct.toFixed(0)}% downtime)`,
              source: 'smed',
              operationIds: smed.tasks.map(t => t.op.id),
              reductionMode: 'sec',
              reductionValue: 0,
            }, { openPdca: true })}>+ PDCA</button>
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
                    <th className="num">Baseline (s)</th>
                    <th className="num">Lot (pcs)</th>
                    <th>Classification (Step 2)</th>
                    <th>Crew (Step 3)</th>
                    <th className="num">Streamline −% (Step 4)</th>
                    <th className="num">Simulated</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {smed.tasks.map(t => {
                    const fc = t.op.frequencyConfig ?? { mode: 'per_changeover' as const, piecesInterval: 200, timeIntervalSec: 1800 };
                    const baseDur = fc.manualDurationSec ?? Math.round(t.beforeSec);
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
                          <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                            <input type="number" min={0} step={5} style={{ width: 64 }} aria-label={`Duration sec ${t.op.name}`}
                              value={baseDur}
                              onChange={e => store.commit(p => updateOperation(p, t.op.id, { frequencyConfig: { ...fc, mode: 'per_changeover', manualDurationSec: Math.max(0, Number(e.target.value) || 0) } }), `smeddur:${t.op.id}`)} />
                            <button type="button" className="btn sm" data-smed-live={t.op.id} title="Time this changeover task live in Live Stopwatch mode"
                              onClick={() => timeInLive(t.op.id)}><Icon name="stopwatch" size={12} /> Live</button>
                          </div>
                        </td>
                        <td className="num">
                          <input type="number" min={1} style={{ width: 58 }} aria-label={`Lot size ${t.op.name}`}
                            value={fc.piecesInterval}
                            onChange={e => store.commit(p => updateOperation(p, t.op.id, { frequencyConfig: { ...fc, mode: 'per_changeover', piecesInterval: Math.max(1, Number(e.target.value) || 1) } }), `smedlot:${t.op.id}`)} />
                        </td>
                        <td>
                          <button type="button" data-smed-toggle={t.op.id} className={`chip ${t.smedType === 'external' ? 'on' : ''}`}
                            onClick={() => store.commit(p => updateOperation(p, t.op.id, { smedType: t.smedType === 'external' ? 'internal' : 'external' }))}>
                            {t.smedType === 'external' ? 'External (OED · Running)' : 'Internal (IED · Stopped)'}
                          </button>
                        </td>
                        <td>
                          <select aria-label={`Crew ${t.op.name}`} disabled={t.smedType === 'external'} value={t.crewIndex}
                            onChange={e => store.commit(p => updateOperation(p, t.op.id, { smedCrewIndex: Number(e.target.value) || 1 }))}>
                            {[1, 2, 3, 4].map(c => <option key={c} value={c}>Crew {c}</option>)}
                          </select>
                        </td>
                        <td className="num">
                          <input type="number" min={0} max={100} style={{ width: 60 }} aria-label={`SMED reduction % ${t.op.name}`}
                            value={project.kaizen.reductionPct?.[t.op.id] ?? ''} placeholder="0"
                            onChange={e => setSimPct(t.op.id, e.target.value === '' ? 0 : Number(e.target.value))} />
                        </td>
                        <td className="num mono" style={{ fontWeight: 700, color: t.afterSec < t.beforeSec ? 'var(--ok)' : undefined }}>{fmt(t.afterSec)}</td>
                        <td>
                          <div className="row" style={{ gap: 4 }}>
                            <button type="button" className="btn sm ghost" title="Add PDCA action for this SMED step"
                              onClick={() => store.addPdcaAction({
                                title: `SMED: ${t.op.name}`,
                                source: 'smed',
                                operationIds: [t.op.id],
                                reductionMode: 'pct',
                                reductionValue: project.kaizen.reductionPct?.[t.op.id] ?? 25,
                              })}>+ PDCA</button>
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
              <span>No changeover tasks (<code>per_changeover</code>) in this study yet. Click <b>＋ Add Changeover Task</b> or <b>4-Step Template</b> above to start a SMED study.</span>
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

      <div style={{ height: 14 }} />

      <Card title="Financial Costing & Annual Kaizen ROI Calculator" id="roi-card">
        <div className="row wrap" style={{ marginBottom: 12 }}>
          <label className="field">Currency
            <select value={cost.currency} onChange={e => upCost({ currency: e.target.value })}>
              <option value="EUR">EUR (€)</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP (£)</option>
              <option value="CHF">CHF</option>
            </select>
          </label>
          <NumField label="Direct labor rate (/h)" min={0} value={cost.laborRatePerHour} onChange={v => upCost({ laborRatePerHour: v })} width={130} />
          <NumField label="Machine downtime rate (/h)" min={0} value={cost.machineDowntimeRatePerHour} onChange={v => upCost({ machineDowntimeRatePerHour: v })} width={150} />
          <NumField label="Changeovers / week" min={0} value={cost.changeoversPerWeek} onChange={v => upCost({ changeoversPerWeek: v })} width={130} />
        </div>
        <div className="tablewrap">
          <table className="t">
            <thead><tr><th>Savings pillar</th><th className="num">Hours / year</th><th className="num">Annual value</th><th>Notes</th></tr></thead>
            <tbody>
              <tr>
                <td>Direct labor reduction ({roi.secSavedPerPiece.toFixed(2)} s/pc × {fmtInt(roi.annualDemandPcs)} pcs/yr)</td>
                <td className="num mono">{roi.laborHoursSavedPerYear.toFixed(1)} h</td>
                <td className="num mono"><b>{fmtMoney(roi.laborSavingsPerYear)}</b></td>
                <td className="small muted">Measured vs Active Simulation</td>
              </tr>
              <tr>
                <td>SMED machine downtime saved ({fmt(smed.downtimeSavedSec)}/setup × {cost.changeoversPerWeek}/wk)</td>
                <td className="num mono">{roi.smedHoursSavedPerYear.toFixed(1)} h</td>
                <td className="num mono"><b>{fmtMoney(roi.smedSavingsPerYear)}</b></td>
                <td className="small muted">IED→OED conversion + Pit-Crew</td>
              </tr>
              <tr>
                <td><b>Total Gross Annual Savings</b></td>
                <td className="num mono"><b>{(roi.laborHoursSavedPerYear + roi.smedHoursSavedPerYear).toFixed(1)} h</b></td>
                <td className="num mono" style={{ color: 'var(--ok)' }}><b>{fmtMoney(roi.totalAnnualSavings)}</b></td>
                <td className="small muted">CapEx: {fmtMoney(roi.totalCapex)} · Year-1 net: {fmtMoney(roi.netFirstYearBenefit)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
