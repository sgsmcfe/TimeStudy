import { useMemo, useState } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Check, Kpi, Legend, Seg, pageTitle, CAT_COLOR } from '../common';
import { YamazumiChart } from './charts';
import { computeYamazumi, addWaterSpider, moveOperation, resetKaizen, type YamView, type YamMetric, type YamKpis } from '../../engine/yamazumi';
import { computeTakt } from '../../engine/capacity';
import { primaryOperator, primaryStation } from '../../engine/statistics';
import { sortedOps } from '../../state/actions';

export function YamazumiView() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const [view, setView] = useState<YamView>('operator');
  const [metric, setMetric] = useState<YamMetric>('lrt');
  const [off, setOff] = useState(true);
  const [machine, setMachine] = useState<boolean | undefined>(undefined);
  const k = project.kaizen;
  const future = k.active;
  const showMachine = machine ?? view === 'station';
  const cur = useMemo(() => computeYamazumi(project, { view, metric, includeOffCycle: off, showMachine }, a), [project, view, metric, off, showMachine, a]);
  const fut = useMemo(() => computeYamazumi(project, { view, metric, includeOffCycle: off, showMachine, future: true }, a), [project, view, metric, off, showMachine, a]);
  const shown = future ? fut : cur;
  const takt = computeTakt(project.takt);
  const opName = (id: string) => project.operations.find(o => o.id === id)?.name ?? id;
  const setK = (fn: (kz: typeof k) => typeof k) => store.commit(p => ({ ...p, kaizen: fn(p.kaizen) }));
  const barOptions = [...(view === 'operator' ? project.operators.map(o => ({ id: o.id, name: o.name })) : project.stations.map(s => ({ id: s.id, name: s.name }))), ...k.virtualBars];

  return (
    <div id="view-yamazumi">
      {pageTitle('Yamazumi & Line Balance', 'Stacked work content per operator or station versus takt — with Kaizen future-state simulation')}
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <Seg label="Yamazumi view" value={view} onChange={setView} options={[{ v: 'operator', l: 'By Operator' }, { v: 'station', l: 'By Station' }]} />
        <Seg label="Metric" value={metric} onChange={setMetric} options={[{ v: 'lrt', l: 'LRT' }, { v: 'lrt_var', l: 'LRT + Variation' }, { v: 'mean', l: 'Mean' }, { v: 'max', l: 'Max' }]} />
        <Check id="chk-yam-offcycle" checked={off} onChange={setOff} label="Include off-cycle" />
        <Check checked={showMachine} onChange={setMachine} label="Show machine time" />
        <span className="spacer" />
        <Seg label="State" value={future ? 'future' : 'current'} onChange={v => setK(kz => ({ ...kz, active: v === 'future' }))} options={[{ v: 'current', l: 'Current State' }, { v: 'future', l: 'Kaizen Future State' }]} />
      </div>
      <div className="kpis">
        <KpiCompare label="Bottleneck" a={cur.kpis} b={fut.kpis} k="bottleneckSec" fmt={fmt} future={future} lowerBetter tone={shown.kpis.bottleneckSec > takt.taktSec && takt.taktSec > 0 ? 'bad' : 'good'} />
        <KpiCompare label="Line balance eff." a={cur.kpis} b={fut.kpis} k="lbePct" fmt={v => `${v.toFixed(1)}%`} future={future} />
        <KpiCompare label="Headcount (theoretical)" a={cur.kpis} b={fut.kpis} k="headcountRaw" fmt={v => v.toFixed(2)} future={future} lowerBetter />
        <KpiCompare label="Value-added share" a={cur.kpis} b={fut.kpis} k="vaPct" fmt={v => `${v.toFixed(1)}%`} future={future} />
        <KpiCompare label="Bars over takt" a={cur.kpis} b={fut.kpis} k="barsOverTakt" fmt={v => String(v)} future={future} lowerBetter />
        <Kpi label="Muda + variation potential" value={fmt(cur.kpis.savingsSec)} />
      </div>
      <Card title={future ? 'Future State Yamazumi (drag segments between bars)' : 'Current State Yamazumi'}>
        <ChartFrame name={`yamazumi-${view}-${future ? 'future' : 'current'}`}>
          <YamazumiChart id="chart-yamazumi" bars={shown.bars} taktSec={takt.taktSec} targetSec={takt.targetCycleSec} fmt={fmt} opName={opName} highlightKey={shown.kpis.bottleneckKey}
            onDropOp={future ? (opId, bar) => setK(kz => moveOperation(kz, opId, bar)) : undefined}
            onClickSeg={opId => { const o = project.observations.find(x => x.operationId === opId && !x.excluded); if (o) store.setPip({ videoId: o.videoId, startSec: o.startSec, endSec: o.endSec, obsId: o.id }); }} />
        </ChartFrame>
        <Legend items={[{ label: 'VA', color: CAT_COLOR.VA! }, { label: 'NNVA', color: CAT_COLOR.NNVA! }, { label: 'Muda', color: CAT_COLOR.MUDA! }, { label: 'Machine', color: CAT_COLOR.MACHINE! }, { label: 'Off-cycle (amortized)', color: CAT_COLOR.OFFCYCLE! }, { label: 'Variation (hatched)', color: 'rgba(244,63,94,.35)' }, { label: 'Takt', color: 'var(--takt)' }]} />
      </Card>
      {future ? (
        <>
          <div style={{ height: 14 }} />
          <Card title="Kaizen simulation" id="kaizen-panel" actions={<button className="btn sm danger" onClick={() => setK(() => resetKaizen())}>Reset future state</button>}>
            <div className="row wrap" style={{ marginBottom: 10 }}>
              <button className="btn" id="btn-water-spider" onClick={() => store.commit(p => ({ ...p, kaizen: addWaterSpider(p, view) }))}>🕷 Add Water Spider (move all off-cycle tasks)</button>
              <button className="btn" onClick={() => setK(kz => ({ ...kz, virtualBars: [...kz.virtualBars, { id: `vb-${Date.now().toString(36)}`, name: `New ${view === 'operator' ? 'operator' : 'station'} ${kz.virtualBars.length + 1}` }] }))}>＋ Virtual {view}</button>
              <Check id="chk-eliminate-muda" checked={k.eliminateMuda} onChange={b => setK(kz => ({ ...kz, eliminateMuda: b }))} label="Eliminate Muda operations" />
              <Check checked={k.eliminateVariation} onChange={b => setK(kz => ({ ...kz, eliminateVariation: b }))} label="Eliminate variation (LRT only)" />
            </div>
            <div className="tablewrap"><table className="t" id="table-kaizen-moves"><thead><tr><th>Operation</th><th>Current</th><th>Future assignment</th><th>Target time (s)</th></tr></thead><tbody>
              {sortedOps(project).filter(o => off || o.scope === 'cyclic').map(op => {
                const curKey = view === 'operator' ? primaryOperator(project, op) : (op.scope === 'off_cycle' ? '__off_station' : primaryStation(project, op));
                const curName = barOptions.find(b => b.id === curKey)?.name ?? (curKey === '__off_station' ? 'Off-Station' : '—');
                return <tr key={op.id}><td>{op.name} {op.scope === 'off_cycle' ? <span className="badge">OFF</span> : null}</td><td>{curName}</td>
                  <td><select aria-label={`Move ${op.name}`} value={k.moves[op.id] ?? ''} onChange={e => setK(kz => { const moves = { ...kz.moves }; if (e.target.value) moves[op.id] = e.target.value; else delete moves[op.id]; return { ...kz, moves }; })}>
                    <option value="">(unchanged)</option>{barOptions.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></td>
                  <td><input type="number" min={0} style={{ width: 80 }} aria-label={`Target time ${op.name}`} placeholder="—" value={k.targetTimes[op.id] ?? ''} onChange={e => setK(kz => { const t = { ...kz.targetTimes }; const v = Number(e.target.value); if (e.target.value === '' || !Number.isFinite(v) || v < 0) delete t[op.id]; else t[op.id] = v; return { ...kz, targetTimes: t }; })} /></td></tr>;
              })}
            </tbody></table></div>
            {k.virtualBars.length ? <div className="row wrap" style={{ marginTop: 8 }}>{k.virtualBars.map(v => <span key={v.id} className="chip">{v.name}<button className="btn sm ghost" aria-label={`Remove ${v.name}`} onClick={() => setK(kz => ({ ...kz, virtualBars: kz.virtualBars.filter(x => x.id !== v.id), moves: Object.fromEntries(Object.entries(kz.moves).filter(([, b]) => b !== v.id)) }))}>✕</button></span>)}</div> : null}
          </Card>
        </>
      ) : null}
      <div style={{ height: 14 }} />
      <Card title="Bar details" flush>
        <div className="tablewrap" style={{ border: 0 }}><table className="t" id="table-yamazumi"><thead><tr><th>Bar</th><th className="num">VA</th><th className="num">NNVA</th><th className="num">Muda</th><th className="num">Machine</th><th className="num">Off-cycle</th><th className="num">Variation</th><th className="num">Total</th><th className="num">% of takt</th></tr></thead><tbody>
          {shown.bars.map(b => <tr key={b.key}><td>{b.label}</td><td className="num">{fmt(b.va)}</td><td className="num">{fmt(b.nnva)}</td><td className="num">{fmt(b.muda)}</td><td className="num">{fmt(b.machine)}</td><td className="num">{fmt(b.offCycle)}</td><td className="num">{fmt(b.variation)}</td><td className="num"><b>{fmt(b.total)}</b></td>
            <td className="num" style={{ color: takt.taktSec > 0 && b.total > takt.taktSec ? 'var(--bad)' : undefined }}>{takt.taktSec > 0 ? `${((b.total / takt.taktSec) * 100).toFixed(0)}%` : '—'}</td></tr>)}
        </tbody></table></div>
      </Card>
    </div>
  );
}

function KpiCompare({ label, a, b, k, fmt, future, lowerBetter, tone }: { label: string; a: YamKpis; b: YamKpis; k: keyof YamKpis; fmt: (v: number) => string; future: boolean; lowerBetter?: boolean; tone?: 'good' | 'warn' | 'bad' }) {
  const va = Number(a[k] ?? 0); const vb = Number(b[k] ?? 0);
  if (!future) return <Kpi label={label} value={fmt(va)} tone={tone} />;
  const d = vb - va; const better = lowerBetter ? d < 0 : d > 0;
  return <Kpi label={label} value={fmt(vb)} tone={Math.abs(d) < 1e-9 ? undefined : better ? 'good' : 'bad'} sub={`current ${fmt(va)} · Δ ${d >= 0 ? '+' : ''}${fmt(d)}`} />;
}
