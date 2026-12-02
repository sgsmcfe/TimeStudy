import { useMemo } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, ChartFrame, Kpi, Seg, pageTitle, NumField } from '../common';
import { computeCapacity, computeTakt, demandPerWeek, netShiftMin } from '../../engine/capacity';
import { computeYamazumi } from '../../engine/yamazumi';
import { fmtInt } from '../../engine/timeFormat';
import type { TaktConfig, RegimeId } from '../../types/domain';
import { DEFAULT_REGIMES } from '../../data/defaults';

export function CapacityTaktView() {
  const { project, store } = useStudy();
  const a = useAnalysis(); const fmt = useFmt();
  const t = project.takt;
  const up = (patch: Partial<TaktConfig>) => store.commit(p => ({ ...p, takt: { ...p.takt, ...patch } }), `takt:${Object.keys(patch).join()}`);
  const takt = computeTakt(t);
  const yam = useMemo(() => computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true }, a), [project, a]);
  const yamFuture = useMemo(() => computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: true }, a), [project, a]);
  const cap = useMemo(() => computeCapacity(t, yam.kpis.bottleneckSec), [t, yam]);
  const capF = useMemo(() => computeCapacity(t, yamFuture.kpis.bottleneckSec), [t, yamFuture]);
  const statusBadge = (s: string) => <span className={`badge ${s === 'meets' ? 'good' : s === 'near' ? 'warn' : s === 'over' ? 'bad' : ''}`}>{s === 'meets' ? 'meets demand' : s === 'near' ? 'near limit' : s === 'over' ? 'over capacity' : 'n/a'}</span>;
  const maxWeekly = Math.max(1, cap.demandPerWeek, ...cap.rows.map(r => r.weeklyNet));
  return (
    <div id="view-capacity">
      {pageTitle('Takt & Capacity', 'Takt time from customer demand, capacity per shift and extrapolation to 1×8, 2×8, 3×8, 4×8 and 5×8 regimes')}
      <div className="kpis">
        <Kpi id="kpi-takt" label="Takt time" value={takt.valid ? fmt(takt.taktSec) : '—'} sub={`target cycle ${fmt(takt.targetCycleSec)} (${t.targetCyclePct}%)`} />
        <Kpi label="Bottleneck (LRT)" value={fmt(yam.kpis.bottleneckSec)} tone={takt.taktSec > 0 && yam.kpis.bottleneckSec > takt.taktSec ? 'bad' : 'good'} />
        <Kpi label="Net shift time" value={`${netShiftMin(t)} min`} />
        <Kpi label="Demand / week" value={fmtInt(demandPerWeek(t))} />
        <Kpi label="Minimum regime" value={cap.minRegime?.label ?? 'none sufficient'} tone={cap.minRegime ? 'good' : 'bad'} />
      </div>
      <div className="grid2">
        <Card title="Takt settings" id="takt-settings">
          <div className="col">
            <Seg label="Takt mode" value={t.mode} onChange={v => up({ mode: v })} options={[{ v: 'direct', l: 'Enter takt directly' }, { v: 'calculated', l: 'Calculate from demand' }]} />
            {t.mode === 'direct' ? <NumField id="in-takt" label="Takt time (s)" min={0} value={t.taktSeconds} onChange={v => up({ taktSeconds: v })} /> : null}
            <div className="row wrap">
              <NumField label="Shift gross (min)" min={0} max={1440} value={t.shiftGrossMin} onChange={v => up({ shiftGrossMin: v })} />
              <NumField label="Planned breaks (min)" min={0} max={1440} value={t.plannedBreaksMin} onChange={v => up({ plannedBreaksMin: v })} />
              <NumField label="OEE (%)" min={0} max={100} value={t.oeePct} onChange={v => up({ oeePct: v })} />
              <NumField label="Target cycle (% takt)" min={1} max={100} value={t.targetCyclePct} onChange={v => up({ targetCyclePct: v })} />
            </div>
            <div className="row wrap">
              <NumField id="in-demand" label="Customer demand" min={0} value={t.customerDemand} onChange={v => up({ customerDemand: v })} />
              <label className="field">per<select value={t.demandPeriod} onChange={e => up({ demandPeriod: e.target.value as TaktConfig['demandPeriod'] })}><option value="shift">shift</option><option value="day">day</option><option value="week">week</option><option value="year">year</option></select></label>
              <label className="field">Active regime<select id="sel-regime" value={t.activeRegime} onChange={e => up({ activeRegime: e.target.value as RegimeId })}>{t.regimes.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
              <NumField label="Weeks / year" int min={1} max={53} value={t.workingWeeksPerYear} onChange={v => up({ workingWeeksPerYear: v })} />
            </div>
          </div>
        </Card>
        <Card title="Shift regimes (editable)">
          <table className="t"><thead><tr><th>Regime</th><th className="num">Shifts / week</th><th className="num">Days / week</th></tr></thead><tbody>
            {t.regimes.map(r => <tr key={r.id}><td>{r.label}</td>
              <td className="num"><input type="number" min={0} max={42} style={{ width: 60 }} aria-label={`Shifts per week ${r.label}`} value={r.shiftsPerWeek} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0) up({ regimes: t.regimes.map(x => (x.id === r.id ? { ...x, shiftsPerWeek: n } : x)) }); }} /></td>
              <td className="num"><input type="number" min={1} max={7} style={{ width: 60 }} aria-label={`Days per week ${r.label}`} value={r.daysPerWeek} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 1 && n <= 7) up({ regimes: t.regimes.map(x => (x.id === r.id ? { ...x, daysPerWeek: n } : x)) }); }} /></td></tr>)}
          </tbody></table>
          <button className="btn sm" style={{ marginTop: 8 }} onClick={() => up({ regimes: DEFAULT_REGIMES.map(r => ({ ...r })) })}>Reset regimes</button>
        </Card>
      </div>
      <div style={{ height: 14 }} />
      <Card title={`Capacity at bottleneck ${fmt(cap.cycleSec)} (OEE ${t.oeePct}%)`} flush>
        <div className="tablewrap" style={{ border: 0, maxHeight: 'none' }}><table className="t" id="table-capacity"><thead><tr><th>Regime</th><th className="num">Pcs / hour (net)</th><th className="num">Pcs / shift (theo.)</th><th className="num">Pcs / shift (net)</th><th className="num">Pcs / week (net)</th><th className="num">Pcs / month</th><th className="num">Pcs / year</th><th className="num">Utilization</th><th>Status</th><th className="num">Future-state / week</th></tr></thead><tbody>
          {cap.rows.map((r, i) => <tr key={r.regime.id} className={r.regime.id === t.activeRegime ? 'sel' : ''}><td><b>{r.regime.label}</b></td>
            <td className="num">{fmtInt(r.perHourNet)}</td><td className="num">{fmtInt(r.perShiftTheo)}</td><td className="num">{fmtInt(r.perShiftNet)}</td><td className="num">{fmtInt(r.weeklyNet)}</td><td className="num">{fmtInt(r.monthlyNet)}</td><td className="num">{fmtInt(r.annualNet)}</td>
            <td className="num">{Number.isFinite(r.utilizationPct) ? `${r.utilizationPct.toFixed(0)}%` : '—'}</td><td>{statusBadge(r.status)}</td><td className="num">{fmtInt(capF.rows[i]?.weeklyNet ?? 0)}</td></tr>)}
        </tbody></table></div>
      </Card>
      <div style={{ height: 14 }} />
      <Card title="Weekly capacity vs demand">
        <ChartFrame name="capacity-vs-demand">
          <svg className="chart" viewBox="0 0 800 260" id="chart-capacity">
            {cap.rows.map((r, i) => {
              const x = 70 + i * 140; const h = (r.weeklyNet / maxWeekly) * 180;
              return <g key={r.regime.id}><rect x={x} y={210 - h} width={80} height={h} fill={r.status === 'meets' ? 'var(--va)' : r.status === 'near' ? 'var(--nnva)' : 'var(--muda)'} opacity={0.85} />
                <text x={x + 40} y={205 - h} textAnchor="middle">{fmtInt(r.weeklyNet)}</text><text x={x + 40} y={228} textAnchor="middle">{r.regime.label}</text></g>;
            })}
            {cap.demandPerWeek > 0 ? <g><line x1={50} x2={780} y1={210 - (cap.demandPerWeek / maxWeekly) * 180} y2={210 - (cap.demandPerWeek / maxWeekly) * 180} stroke="var(--takt)" strokeWidth={2} strokeDasharray="8 4" />
              <text x={780} y={204 - (cap.demandPerWeek / maxWeekly) * 180} textAnchor="end" style={{ fill: 'var(--takt)', fontWeight: 700 }}>Demand {fmtInt(cap.demandPerWeek)}/wk</text></g> : null}
            <line x1={50} x2={780} y1={210} y2={210} className="axis" />
          </svg>
        </ChartFrame>
      </Card>
    </div>
  );
}
