import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Kpi, Legend, pageTitle, Empty } from '../common';
import { DispersionChart, ParetoChart } from './charts';
import { sortedOps } from '../../state/actions';

export function VariationsMudasView() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const [onlyUnexplained, setOnly] = useState(false);
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;
  const opsStats = useMemo(() => sortedOps(project).filter(o => o.scope === 'cyclic').map(o => a.ops[o.id]).filter((s): s is NonNullable<typeof s> => !!s && s.n > 0), [project, a]);
  const spikes = useMemo(() => opsStats.flatMap(s => s.obs.filter(o => o.unexplained).map(o => ({ ...o, opId: s.operationId }))).sort((x, y) => y.delta - x.delta), [opsStats]);
  const lowRep = opsStats.filter(s => s.lowRepeatability).length;
  const open = (obsId: string) => {
    const o = project.observations.find(x => x.id === obsId); if (!o) return;
    store.setPip({ videoId: o.videoId, startSec: o.startSec, endSec: o.endSec, obsId });
  };
  const rows = onlyUnexplained ? opsStats.filter(s => s.obs.some(o => o.unexplained)) : opsStats;
  return (
    <div id="view-variations">
      {pageTitle('Variations & Mudas', 'Lowest Repeatable Time (LRT) per operation, dispersion, Muda Pareto and unexplained spikes')}
      <div className="kpis">
        <Kpi label="Total lost time vs LRT" value={fmt(a.totalLostSec)} tone={a.totalLostSec > 0 ? 'warn' : 'good'} />
        <Kpi label="Unexplained lost time" value={fmt(a.unexplainedLostSec)} tone={a.unexplainedLostSec > 0 ? 'bad' : 'good'} />
        <Kpi id="kpi-spikes" label="Unexplained spikes" value={a.unexplainedCount} tone={a.unexplainedCount ? 'bad' : 'good'} sub={`> ${project.lrt.variationThresholdPct}% above LRT, no Muda tag`} />
        <Kpi label="Low repeatability ops" value={lowRep} tone={lowRep ? 'warn' : 'good'} sub={`< ${project.lrt.minRepeats} repeats within tolerance`} />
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
      <Card title="Dispersion per operation" actions={<label className="check small"><input type="checkbox" checked={onlyUnexplained} onChange={e => setOnly(e.target.checked)} />Only with spikes</label>}>
        <ChartFrame name="variation-dispersion"><DispersionChart id="chart-dispersion" ops={rows} opName={opName} fmt={fmt} onPick={id => open(id)} /></ChartFrame>
        <Legend items={[{ label: 'LRT', color: 'var(--va)' }, { label: 'Observation', color: 'var(--accent)' }, { label: 'Muda tagged', color: 'var(--muda)' }, { label: 'Unexplained spike', color: 'var(--warn)' }]} />
      </Card>
      <div style={{ height: 14 }} />
      <Card title="Operation statistics" flush>
        <div className="tablewrap" style={{ border: 0 }}><table className="t" id="table-opstats"><thead><tr><th>Operation</th><th className="num">N</th><th className="num">LRT</th><th className="num">Mean</th><th className="num">Min</th><th className="num">Max</th><th className="num">CV %</th><th className="num">Mean excess</th><th>Flags</th><th>Manual LRT</th></tr></thead><tbody>
          {sortedOps(project).filter(o => o.scope === 'cyclic').map(op => {
            const s = a.ops[op.id];
            return <tr key={op.id}><td>{op.name}</td><td className="num">{s?.n ?? 0}</td><td className="num"><b>{fmt(s?.lrt ?? 0)}</b></td><td className="num">{fmt(s?.mean ?? 0)}</td><td className="num">{fmt(s?.min ?? 0)}</td><td className="num">{fmt(s?.max ?? 0)}</td>
              <td className="num">{(s?.cv ?? 0).toFixed(1)}</td><td className="num">{fmt(s?.meanExcess ?? 0)}</td>
              <td>{s?.lowRepeatability ? <span className="badge warn">low repeat.</span> : null}{s?.manualOverride ? <span className="badge">manual</span> : null}</td>
              <td><input type="number" min={0} style={{ width: 70 }} aria-label={`Manual LRT for ${op.name}`} value={op.manualLrtOverrideSec ?? ''} placeholder="auto" onChange={e => store.commit(p => ({ ...p, operations: p.operations.map(x => (x.id === op.id ? { ...x, manualLrtOverrideSec: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value) || 0) } : x)) }), `lrt:${op.id}`)} /></td></tr>;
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
      <Card title={`Kaizen action plan (${a.kaizen.length})`} flush>
        {a.kaizen.length ? <div className="tablewrap" style={{ border: 0 }}><table className="t" id="table-kaizen"><thead><tr><th>Operation</th><th>Muda</th><th>Note</th><th className="num">Lost</th><th /></tr></thead><tbody>
          {a.kaizen.map((k, i) => <tr key={i}><td>{opName(k.operationId)}</td><td>{k.mudaNames.join(', ')}</td><td style={{ whiteSpace: 'normal' }}>{k.note}</td><td className="num">{fmt(k.lostSec)}</td>
            <td>{k.observationId ? <button className="btn sm" onClick={() => open(k.observationId!)}>▶</button> : null}</td></tr>)}
        </tbody></table></div> : <Empty>No Kaizen notes or Muda tags yet.</Empty>}
      </Card>
    </div>
  );
}
