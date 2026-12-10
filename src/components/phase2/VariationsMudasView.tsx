import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Kpi, Legend, pageTitle, Empty } from '../common';
import { DispersionChart, ParetoChart } from './charts';
import { computeSimulatedPareto } from '../../engine/yamazumi';
import { computeReba } from '../../engine/ergonomics';
import { parseBasicMost } from '../../engine/timeFormat';
import { sortedOps } from '../../state/actions';
import type { Category } from '../../types/domain';

export function VariationsMudasView() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const [onlyUnexplained, setOnly] = useState(false);
  const [selOps, setSelOps] = useState<string[]>([]);
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;
  const opsStats = useMemo(() => sortedOps(project).filter(o => o.scope === 'cyclic').map(o => a.ops[o.id]).filter((s): s is NonNullable<typeof s> => !!s && s.n > 0), [project, a]);
  const allOutlierIds = useMemo(() => opsStats.flatMap(s => s.outlierIds), [opsStats]);
  const spikes = useMemo(() => opsStats.flatMap(s => s.obs.filter(o => o.unexplained).map(o => ({ ...o, opId: s.operationId }))).sort((x, y) => y.delta - x.delta), [opsStats]);
  const lowRep = opsStats.filter(s => s.lowRepeatability).length;
  const suffOps = opsStats.filter(s => s.sampleSufficient).length;
  const confPct = project.methodology?.confidenceLevelPct ?? 95;
  const precPct = project.methodology?.targetPrecisionPct ?? 5;
  const simPareto = useMemo(() => computeSimulatedPareto(project, a), [project, a]);
  const totalSimGain = simPareto.reduce((s, r) => s + r.gainSec, 0);
  const open = (obsId: string) => {
    const o = project.observations.find(x => x.id === obsId); if (!o) return;
    store.setPip({ videoId: o.videoId, startSec: o.startSec, endSec: o.endSec, obsId });
  };
  const setMudaSimPct = (mudaKey: string, pct: number) => {
    store.commit(p => {
      const m = { ...(p.kaizen.mudaReductionPct ?? {}) };
      if (!Number.isFinite(pct) || pct <= 0) delete m[mudaKey]; else m[mudaKey] = Math.min(100, pct);
      return { ...p, kaizen: { ...p.kaizen, active: true, mudaReductionPct: m } };
    }, `mudasim:${mudaKey}`);
  };
  const excludeOutliers = (ids: string[]) => {
    if (!ids.length) return;
    const set = new Set(ids);
    store.commit(p => ({
      ...p,
      observations: p.observations.map(o => (set.has(o.id) ? { ...o, excluded: true } : o)),
    }));
    store.toast(`Excluded ${ids.length} statistical outlier(s)`);
  };
  const cyclicOpsList = useMemo(() => sortedOps(project).filter(o => o.scope === 'cyclic'), [project]);
  const rows = onlyUnexplained ? opsStats.filter(s => s.obs.some(o => o.unexplained)) : opsStats;
  return (
    <div id="view-variations">
      {pageTitle('Variations & Mudas', 'Lowest Repeatable Time (LRT) per operation, dispersion, ILO/Student sample adequacy, Muda Pareto & PDCA links')}
      <div className="kpis">
        <Kpi label="Total lost time vs LRT" value={fmt(a.totalLostSec)} tone={a.totalLostSec > 0 ? 'warn' : 'good'} sub={totalSimGain > 0 ? `sim: -${fmt(totalSimGain)} saved` : undefined} />
        <Kpi label="Unexplained lost time" value={fmt(a.unexplainedLostSec)} tone={a.unexplainedLostSec > 0 ? 'bad' : 'good'} />
        <Kpi id="kpi-spikes" label="Unexplained spikes" value={a.unexplainedCount} tone={a.unexplainedCount ? 'bad' : 'good'} sub={`> ${project.lrt.variationThresholdPct}% above LRT, no Muda tag`} />
        <Kpi label="Low repeatability ops" value={lowRep} tone={lowRep ? 'warn' : 'good'} sub={`< ${project.lrt.minRepeats} repeats within tolerance`} />
        <Kpi id="kpi-sample-adequacy" label={`Sample adequacy (${confPct}% IC)`} value={`${suffOps} / ${opsStats.length}`} tone={opsStats.length && suffOps === opsStats.length ? 'good' : 'warn'} sub={`Target ±${precPct}% precision (Student-t)`} />
      </div>
      <div className="grid2">
        <Card title="Muda Pareto (lost time vs LRT)"><ChartFrame name="muda-pareto"><ParetoChart id="chart-pareto" rows={a.pareto} fmt={fmt} /></ChartFrame>
          <Legend items={[{ label: 'Tagged Muda', color: 'var(--muda)' }, { label: 'Untagged / unexplained', color: 'var(--text-3)' }, { label: 'Cumulative %', color: 'var(--accent)' }]} /></Card>
        <Card title={`Unexplained spikes (${spikes.length})`}>
          {spikes.length ? (
            <div className="tablewrap"><table className="t" id="table-spikes"><thead><tr><th>Operation</th><th className="num">Time</th><th className="num">Δ vs LRT</th><th /></tr></thead><tbody>
              {spikes.map(s => <tr key={s.id}><td>{opName(s.opId)}</td><td className="num">{fmt(s.unitSec)}</td><td className="num" style={{ color: 'var(--bad)' }}>+{fmt(s.delta)}</td>
                <td><button className="btn sm" onClick={() => open(s.id)}>▶ Watch &amp; tag</button></td></tr>)}
            </tbody></table></div>
          ) : <Empty>✔ Every significant variation is explained by a Muda tag.</Empty>}
        </Card>
      </div>
      <div style={{ height: 14 }} />
      <Card title="Muda Reduction Simulator (Simulation only — base measurements untouched)" id="muda-sim-panel" actions={<button className="btn sm" onClick={() => store.setView('pdca')}>Open PDCA ({(project.kaizen.pdca ?? []).length}) →</button>} flush>
        {simPareto.length ? (
          <div className="tablewrap" style={{ border: 0 }}><table className="t" id="table-muda-sim">
            <thead><tr><th>Muda category</th><th className="num">Measured lost</th><th className="num">Simulate −%</th><th className="num">Simulated after</th><th className="num">Saved</th><th>Action Plan</th></tr></thead>
            <tbody>
              {simPareto.map(r => (
                <tr key={r.key}>
                  <td><b>{r.name}</b></td>
                  <td className="num">{fmt(r.beforeSec)}</td>
                  <td className="num">
                    {!r.unexplained ? (
                      <input type="number" min={0} max={100} style={{ width: 64 }} aria-label={`Simulate % reduction ${r.name}`} data-muda-sim={r.key} placeholder="0"
                        value={project.kaizen.mudaReductionPct?.[r.key] ?? ''}
                        onChange={e => setMudaSimPct(r.key, e.target.value === '' ? 0 : Number(e.target.value))} />
                    ) : <span className="small faint">tag spikes first</span>}
                  </td>
                  <td className="num" style={{ fontWeight: 700, color: r.gainSec > 0 ? 'var(--ok)' : undefined }}>{fmt(r.afterSec)}</td>
                  <td className="num" style={{ color: r.gainSec > 0 ? 'var(--ok)' : 'var(--text-3)' }}>{r.gainSec > 0 ? `-${fmt(r.gainSec)} (-${r.reductionPct.toFixed(0)}%)` : '—'}</td>
                  <td>
                    {!r.unexplained ? (
                      <button type="button" className="btn sm" data-muda-pdca={r.key}
                        onClick={() => store.addPdcaAction({
                          title: `Reduce ${r.name} waste`,
                          source: 'muda',
                          mudaTagId: r.key,
                          reductionMode: 'pct',
                          reductionValue: project.kaizen.mudaReductionPct?.[r.key] ?? 50,
                          simLink: { kind: 'muda_pct', refId: r.key, meta: `-${project.kaizen.mudaReductionPct?.[r.key] ?? 50}% ${r.name}` },
                        })}>+ PDCA</button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <Empty>No Muda lost time recorded yet.</Empty>}
      </Card>
      <div style={{ height: 14 }} />
      <Card title="Dispersion per operation" actions={<label className="check small"><input type="checkbox" checked={onlyUnexplained} onChange={e => setOnly(e.target.checked)} />Only with spikes</label>}>
        <ChartFrame name="variation-dispersion"><DispersionChart id="chart-dispersion" ops={rows} opName={opName} fmt={fmt} onPick={id => open(id)} /></ChartFrame>
        <Legend items={[{ label: 'LRT', color: 'var(--va)' }, { label: 'Observation', color: 'var(--accent)' }, { label: 'Muda tagged', color: 'var(--muda)' }, { label: 'Unexplained spike', color: 'var(--warn)' }]} />
      </Card>
      <div style={{ height: 14 }} />
      <Card title="Operation statistics (editable baseline & ILO sample check)" flush actions={
        <div className="row wrap">
          {selOps.length > 0 ? (
            <button type="button" className="btn sm primary" id="btn-var-combined-pdca"
              onClick={() => {
                store.addPdcaAction({
                  title: `Combined Muda/variation reduction (${selOps.length} ops)`,
                  source: 'muda',
                  operationIds: selOps,
                  reductionMode: 'pct',
                  reductionValue: 20,
                  simLink: { kind: 'op_reduction', meta: `-20% variation (${selOps.length} ops)` },
                });
                setSelOps([]);
              }}>✅ + Combined PDCA ({selOps.length} ops)</button>
          ) : null}
          {allOutlierIds.length ? <button type="button" className="btn sm" id="btn-exclude-all-outliers" onClick={() => excludeOutliers(allOutlierIds)}>Exclude all outliers ({allOutlierIds.length})</button> : null}
        </div>
      }>
        <div className="tablewrap" style={{ border: 0 }}><table className="t" id="table-opstats"><thead><tr>
          <th style={{ width: 28 }}>
            <label className="check" title="Select all cyclic operations">
              <input type="checkbox" aria-label="Select all operations"
                checked={cyclicOpsList.length > 0 && cyclicOpsList.every(o => selOps.includes(o.id))}
                onChange={e => setSelOps(e.target.checked ? cyclicOpsList.map(o => o.id) : [])} />
            </label>
          </th>
          <th>Operation</th><th>Category</th><th className="num">N / Req</th><th className="num">Margin ±%</th><th className="num">LRT</th><th className="num">Mean</th><th className="num">CV %</th><th className="num">Mean excess</th><th>Manual LRT</th><th>Rating %</th><th>PFD %</th><th>Outliers</th><th /></tr></thead><tbody>
          {cyclicOpsList.map(op => {
            const s = a.ops[op.id];
            const most = op.mostCode ? parseBasicMost(op.mostCode) : undefined;
            const reba = op.ergo ? computeReba(op.ergo) : undefined;
            const isMachine = op.category === 'MACHINE';
            const checked = selOps.includes(op.id);
            return <tr key={op.id}>
              <td>
                <label className="check">
                  <input type="checkbox" aria-label={`Select ${op.name}`} checked={checked}
                    onChange={e => setSelOps(cur => (e.target.checked ? [...new Set([...cur, op.id])] : cur.filter(x => x !== op.id)))} />
                </label>
              </td>
              <td>
                <div className="row wrap" style={{ gap: 4 }}>
                  <span>{op.name}</span>
                  {!s || (s.n === 0 && !s.manualOverride) ? <span className="badge warn" title="Not yet measured in any video or live session">Untimed (0 obs)</span> : null}
                  {s && s.maskedObsCount > 0 ? <span className="badge" title="Observations marked Masked behind machine">⚙ {s.maskedObsCount} masked</span> : null}
                  {op.mostCode ? <span className="badge" title={`Basic MOST: ${op.mostCode}`}>{most?.valid ? `MOST ${most.sec.toFixed(1)}s` : 'MOST'}</span> : null}
                  {reba?.assessed ? <span className="badge" style={{ background: reba.color, color: '#fff', borderColor: reba.color }} title={`REBA score ${reba.finalScore}`}>REBA {reba.finalScore}</span> : null}
                </div>
              </td>
              <td><select aria-label={`Category ${op.name}`} value={op.category} onChange={e => store.commit(p => ({ ...p, operations: p.operations.map(x => (x.id === op.id ? { ...x, category: e.target.value as Category } : x)) }))}><option value="VA">VA</option><option value="NNVA">NNVA</option><option value="MUDA">MUDA</option><option value="MACHINE">MACHINE</option></select></td>
              <td className="num">
                {s ? <span className={`badge ${s.sampleSufficient ? 'good' : 'warn'}`} title={s.sampleSufficient ? 'Sufficient sample size' : `Collect ${Math.max(0, s.requiredN - s.n)} more cycle(s)`}>{s.n} / {s.requiredN}</span> : '0'}
              </td>
              <td className="num">{s && s.n >= 2 ? `±${s.achievedErrorPct.toFixed(1)}%` : '—'}</td>
              <td className="num"><b>{fmt(s?.lrt ?? 0)}</b>{s?.manualOverride && s.n === 0 ? <> <span className="badge" title="Manual override or MOST baseline">ref</span></> : null}</td><td className="num">{fmt(s?.mean ?? 0)}</td>
              <td className="num">{(s?.cv ?? 0) > (project.methodology?.cvWarningPct ?? 15) ? <span className="badge warn" title={`Above CV warning threshold (${project.methodology?.cvWarningPct ?? 15}%)`}>{(s?.cv ?? 0).toFixed(1)}%</span> : (s?.cv ?? 0).toFixed(1)}</td><td className="num">{fmt(s?.meanExcess ?? 0)}</td>
              <td><input type="number" min={0} style={{ width: 66 }} aria-label={`Manual LRT for ${op.name}`} value={op.manualLrtOverrideSec ?? ''} placeholder="auto" onChange={e => store.commit(p => ({ ...p, operations: p.operations.map(x => (x.id === op.id ? { ...x, manualLrtOverrideSec: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) } : x)) }), `lrt:${op.id}`)} /></td>
              <td><input type="number" min={10} max={250} disabled={isMachine} style={{ width: 58 }} aria-label={`Rating % for ${op.name}`} value={op.ratingPctOverride ?? ''} placeholder={isMachine ? '100' : String(project.methodology?.performanceRatingPct ?? 100)} onChange={e => store.commit(p => ({ ...p, operations: p.operations.map(x => (x.id === op.id ? { ...x, ratingPctOverride: e.target.value === '' ? undefined : Math.max(10, Number(e.target.value) || 100) } : x)) }), `rating:${op.id}`)} /></td>
              <td><input type="number" min={0} max={50} disabled={isMachine} style={{ width: 54 }} aria-label={`PFD % for ${op.name}`} value={op.pfdPctOverride ?? ''} placeholder={isMachine ? '0' : String(project.methodology?.pfdAllowancePct ?? 0)} onChange={e => store.commit(p => ({ ...p, operations: p.operations.map(x => (x.id === op.id ? { ...x, pfdPctOverride: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) } : x)) }), `pfd:${op.id}`)} /></td>
              <td>{s && s.outlierIds.length ? <button type="button" className="btn sm" data-exclude-outliers={op.id} onClick={() => excludeOutliers(s.outlierIds)}>Exclude ({s.outlierIds.length})</button> : <span className="faint small">—</span>}</td>
              <td><button type="button" className="btn sm ghost" data-op-pdca={op.id} onClick={() => {
                const red = Math.max(0.5, +(s?.meanExcess ?? 1).toFixed(1));
                store.addPdcaAction({ title: `Reduce variation on "${op.name}"`, source: 'muda', operationIds: [op.id], reductionMode: 'sec', reductionValue: red, simLink: { kind: 'op_reduction', refId: op.id, meta: `-${red}s var` } });
              }}>+ PDCA</button></td></tr>;
          })}
        </tbody></table></div>
      </Card>
      <div style={{ height: 14 }} />
      <Card title="LRT settings">
        <div className="row wrap">
          {([['tolerancePct', 'Tolerance (%)'], ['toleranceSec', 'Tolerance (s)'], ['minRepeats', 'Min repeats'], ['variationThresholdPct', 'Spike threshold (%)']] as const).map(([k, l]) => (
            <label key={k} className="field">{l}<input type="number" min={0} value={project.lrt[k]} onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0) store.commit(p => ({ ...p, lrt: { ...p.lrt, [k]: v } }), `lrtcfg:${k}`); }} /></label>
          ))}
        </div>
      </Card>
      <div style={{ height: 14 }} />
      <Card title={`Kaizen notes from video (${a.kaizen.length})`} flush>
        {a.kaizen.length ? <div className="tablewrap" style={{ border: 0 }}><table className="t" id="table-kaizen"><thead><tr><th>Operation</th><th>Muda</th><th>Note</th><th className="num">Lost</th><th /></tr></thead><tbody>
          {a.kaizen.map((k, i) => <tr key={i}><td>{opName(k.operationId)}</td><td>{k.mudaNames.join(', ')}</td><td style={{ whiteSpace: 'normal' }}>{k.note}</td><td className="num">{fmt(k.lostSec)}</td>
            <td><div className="row" style={{ gap: 4 }}>{k.observationId ? <button className="btn sm" onClick={() => open(k.observationId!)}>▶</button> : null}<button className="btn sm" onClick={() => store.addPdcaAction({ title: k.note || `Fix ${opName(k.operationId)}`, source: 'muda', operationIds: [k.operationId], reductionMode: 'sec', reductionValue: +(k.lostSec || 1).toFixed(1), simLink: { kind: 'op_reduction', refId: k.operationId } })}>+ PDCA</button></div></td></tr>)}
        </tbody></table></div> : <Empty>No Kaizen notes or Muda tags yet.</Empty>}
      </Card>
    </div>
  );
}
