import { useMemo } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Kpi, pageTitle } from '../common';
import { ParetoChart, YamazumiChart } from './charts';
import { computeYamazumi } from '../../engine/yamazumi';
import { computeSpaghetti } from '../../engine/spaghetti';
import { computeVsm } from '../../engine/vsm';
import { computeCapacity, computeTakt } from '../../engine/capacity';
import { computeSmed } from '../../engine/smed';
import { evaluatePdcaPortfolio } from '../../engine/pdca';
import { manualStandardFactor, primaryOperator } from '../../engine/statistics';
import { checkPrecedenceViolations } from '../../engine/pert';
import { fmtInt } from '../../engine/timeFormat';
import { Icon } from '../Icons';

export function ExecutiveOverview() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const sim = project.kaizen.active;
  const takt = computeTakt(project.takt);
  const yam = useMemo(() => computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: sim }, a), [project, sim, a]);
  const spag = useMemo(() => computeSpaghetti(project, { route: 'astar', includeOffCycle: true }, a), [project, a]);
  const vsm = useMemo(() => computeVsm(project, project.methodology?.vsmDefaultPace ?? 'takt', a, { future: sim }), [project, sim, a]);
  const cap = useMemo(() => computeCapacity(project.takt, yam.kpis.bottleneckSec, { meetsPct: project.methodology?.capacityMeetsPct, nearPct: project.methodology?.capacityNearPct }), [project.takt, project.methodology, yam]);
  const smed = useMemo(() => computeSmed(project, a, { future: sim }), [project, a, sim]);
  const portfolio = useMemo(() => evaluatePdcaPortfolio(project, a), [project, a]);
  const active = cap.rows.find(r => r.regime.id === project.takt.activeRegime);
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;
  const stdFactor = manualStandardFactor(project.methodology);
  const pertViolations = useMemo(() => {
    const barRank: Record<string, number> = {};
    project.operators.forEach((o, i) => { barRank[o.id] = i; });
    const opToBar: Record<string, string> = {};
    for (const op of project.operations) {
      if (op.scope !== 'cyclic') continue;
      opToBar[op.id] = (sim ? project.kaizen.moves[op.id] : undefined) || primaryOperator(project, op) || '';
    }
    return checkPrecedenceViolations(project, opToBar, barRank, k => project.operators.find(o => o.id === k)?.name ?? k);
  }, [project, sim]);
  const methNote = stdFactor !== 1 || (project.methodology?.referenceBasis && project.methodology.referenceBasis !== 'lrt')
    ? ` · Method: ${(project.methodology?.referenceBasis ?? 'lrt').toUpperCase()} ×${stdFactor.toFixed(2)}`
    : '';
  return (
    <div id="view-overview">
      {pageTitle(`Executive Overview — ${project.name}${sim ? ' (Simulation)' : ''}`, `${project.observations.length} observations · ${project.operations.length} operations · ${project.operators.length} operators · ${project.stations.length} stations · ${(project.kaizen.pdca ?? []).length} PDCA action(s)${methNote}`)}
      {pertViolations.length > 0 ? (
        <div className="card" style={{ borderColor: 'var(--muda)', background: 'var(--muda-soft)', marginBottom: 12 }}>
          <div className="card-b row wrap" style={{ padding: '8px 12px', fontSize: 12 }}>
            <b className="row" style={{ color: 'var(--muda-ink)', gap: 5 }}><Icon name="alert" size={14} /> {pertViolations.length} PERT Precedence Violation(s)</b>
            <span className="muted">({pertViolations.map(v => `${v.toName} before ${v.fromName}`).join('; ')})</span>
            <span className="spacer" />
            <button className="btn sm" onClick={() => store.setView('pert')}>Fix in PERT →</button>
          </div>
        </div>
      ) : null}
      <div className="kpis">
        <Kpi label="Takt" value={fmt(takt.taktSec)} />
        <Kpi id="kpi-bottleneck" label={sim ? 'Bottleneck (Sim)' : 'Bottleneck'} value={fmt(yam.kpis.bottleneckSec)} tone={takt.taktSec > 0 && yam.kpis.bottleneckSec > takt.taktSec ? 'bad' : 'good'} />
        <Kpi label="Line balance" value={`${yam.kpis.lbePct.toFixed(0)}%`} tone={yam.kpis.lbePct < 75 ? 'warn' : 'good'} />
        <Kpi label="Headcount" value={`${yam.kpis.headcountRaw.toFixed(2)} → ${yam.kpis.headcount}`} />
        <Kpi label="Lost time vs LRT" value={fmt(a.totalLostSec)} tone={a.unexplainedCount ? 'bad' : 'warn'} sub={`${a.unexplainedCount} unexplained spike(s)`} />
        <Kpi label="Walking / piece" value={project.layout.unitSystem === 'imperial_1ft' ? `${(spag.totalPerPiece / 0.3048).toFixed(1)} ft` : `${spag.totalPerPiece.toFixed(1)} m`} />
        <Kpi label="Lead time / PCE" value={fmt(vsm.leadSec)} sub={`PCE ${vsm.pcePct.toFixed(1)}%`} />
        {smed.tasks.length > 0 ? (
          <Kpi label={sim ? 'SMED Downtime (Sim)' : 'SMED Downtime'} value={fmt(smed.internalDowntimeAfterSec)} tone={smed.downtimeSavedSec > 0 ? 'good' : undefined} sub={smed.downtimeSavedSec > 0 ? `-${smed.downtimeSavedPct.toFixed(0)}% vs baseline` : `${smed.tasks.length} steps`} />
        ) : null}
        <Kpi label={`Capacity ${active?.regime.label ?? ''}`} value={`${fmtInt(active?.weeklyNet ?? 0)}/wk`} tone={active?.status === 'over' ? 'bad' : active?.status === 'near' ? 'warn' : active?.status === 'meets' ? 'good' : undefined} sub={active && active.status !== 'n/a' && active.utilizationPct < 9999 ? `${active.utilizationPct.toFixed(0)}% utilization` : 'n/a'} />
        {portfolio.totalAnnualSavings > 0 ? (
          <Kpi id="kpi-overview-roi" label="PDCA Consolidated ROI" value={`${fmtInt(portfolio.totalAnnualSavings)} ${portfolio.currency}/yr`} tone="good" sub={portfolio.paybackMonths > 0 ? `Payback ${portfolio.paybackMonths.toFixed(1)} mo` : `${portfolio.totalAnnualHoursSaved.toFixed(0)}h/yr saved`} />
        ) : null}
      </div>
      <div className="grid2">
        <Card title="Yamazumi (operators)" actions={<button className="btn sm" onClick={() => store.setView('yamazumi')}>Open →</button>}>
          <ChartFrame name="overview-yamazumi"><YamazumiChart bars={yam.bars} taktSec={takt.taktSec} fmt={fmt} opName={opName} highlightKey={yam.kpis.bottleneckKey} /></ChartFrame>
        </Card>
        <Card title="Muda Pareto" actions={<button className="btn sm" onClick={() => store.setView('variations')}>Open →</button>}>
          <ChartFrame name="overview-pareto"><ParetoChart rows={a.pareto} fmt={fmt} /></ChartFrame>
        </Card>
        <Card title="Capacity by regime" actions={<button className="btn sm" onClick={() => store.setView('capacity')}>Open →</button>}>
          <table className="t"><thead><tr><th>Regime</th><th className="num">Pcs / week</th><th className="num">Utilization</th></tr></thead><tbody>
            {cap.rows.map(r => <tr key={r.regime.id}><td>{r.regime.label}</td><td className="num">{fmtInt(r.weeklyNet)}</td><td className="num"><span className={`badge ${r.status === 'meets' ? 'good' : r.status === 'near' ? 'warn' : r.status === 'over' ? 'bad' : ''}`}>{r.status !== 'n/a' && r.utilizationPct < 9999 ? `${r.utilizationPct.toFixed(0)}%` : '—'}</span></td></tr>)}
          </tbody></table>
        </Card>
        <Card title="Top Kaizen opportunities" actions={<button className="btn sm" onClick={() => store.setView('variations')}>Open →</button>}>
          <table className="t"><tbody>
            {a.kaizen.slice().sort((x, y) => y.lostSec - x.lostSec).slice(0, 6).map((k, i) => <tr key={i}><td>{opName(k.operationId)}</td><td style={{ whiteSpace: 'normal' }} className="small">{k.note || k.mudaNames.join(', ')}</td><td className="num">{fmt(k.lostSec)}</td></tr>)}
          </tbody></table>
          {!a.kaizen.length ? <p className="muted">No opportunities recorded yet.</p> : null}
        </Card>
      </div>
    </div>
  );
}
