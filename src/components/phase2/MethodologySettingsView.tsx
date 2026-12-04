import { useMemo } from 'react';
import { useStudy } from '../../state/StudyContext';
import { useAnalysis, useFmt } from './shared';
import { Card, Kpi, NumField, Seg, pageTitle } from '../common';
import { defaultCosting, defaultLrt, defaultMethodology } from '../../data/defaults';
import { manualStandardFactor, referenceBaseSec } from '../../engine/statistics';
import { computeCapacity, computeTakt, netShiftMin } from '../../engine/capacity';
import { computeYamazumi } from '../../engine/yamazumi';
import { computeVsm } from '../../engine/vsm';
import { computeSpaghetti } from '../../engine/spaghetti';
import { computeKaizenRoi } from '../../engine/smed';
import { fmtInt } from '../../engine/timeFormat';
import type { CostingConfig, LrtConfig, MethodologyConfig, ReferenceTimeBasis, TaktConfig, TimeUnit, UnitSystem } from '../../types/domain';

interface Preset {
  id: string;
  name: string;
  desc: string;
  methodology: MethodologyConfig;
  lrt: LrtConfig;
  targetCyclePct: number;
}

const PRESETS: Preset[] = [
  {
    id: 'toyota-lrt',
    name: 'Toyota / Lean LRT',
    desc: 'Lowest Repeatable Time, raw measured pace (100% / 0% PFD), 85% target cycle',
    methodology: {
      referenceBasis: 'lrt', performanceRatingPct: 100, pfdAllowancePct: 0,
      capacityMeetsPct: 90, capacityNearPct: 100, cvWarningPct: 15, walkingSpeedMps: 1.2, vsmDefaultPace: 'takt',
      confidenceLevelPct: 95, targetPrecisionPct: 5,
    },
    lrt: { tolerancePct: 5, toleranceSec: 0.3, minRepeats: 2, variationThresholdPct: 15 },
    targetCyclePct: 85,
  },
  {
    id: 'classic-bte',
    name: 'Classic Work Study (BTE / ILO)',
    desc: 'Mean observed time + 12% PFD allowance on manual tasks, 90% target cycle',
    methodology: {
      referenceBasis: 'mean', performanceRatingPct: 100, pfdAllowancePct: 12,
      capacityMeetsPct: 85, capacityNearPct: 95, cvWarningPct: 15, walkingSpeedMps: 1.25, vsmDefaultPace: 'takt',
      confidenceLevelPct: 95, targetPrecisionPct: 5,
    },
    lrt: { tolerancePct: 5, toleranceSec: 0.5, minRepeats: 2, variationThresholdPct: 15 },
    targetCyclePct: 90,
  },
  {
    id: 'high-volume',
    name: 'High-Volume / Strict',
    desc: 'Strict LRT (3 repeats, ±3%), +5% PFD, 80% target cycle, 10% CV alert',
    methodology: {
      referenceBasis: 'lrt', performanceRatingPct: 100, pfdAllowancePct: 5,
      capacityMeetsPct: 85, capacityNearPct: 95, cvWarningPct: 10, walkingSpeedMps: 1.3, vsmDefaultPace: 'bottleneck',
      confidenceLevelPct: 95, targetPrecisionPct: 3,
    },
    lrt: { tolerancePct: 3, toleranceSec: 0.25, minRepeats: 3, variationThresholdPct: 10 },
    targetCyclePct: 80,
  },
];

const BASIS_LABELS: Record<ReferenceTimeBasis, string> = {
  lrt: 'LRT (Lowest Repeatable)',
  mean: 'Mean (Average)',
  median: 'Median (P50)',
  min: 'Min (Best sample)',
};

export function MethodologySettingsView() {
  const { project, store } = useStudy();
  const a = useAnalysis();
  const fmt = useFmt();

  const m: MethodologyConfig = useMemo(() => ({ ...defaultMethodology(), ...(project.methodology ?? {}) }), [project.methodology]);
  const c: CostingConfig = useMemo(() => ({ ...defaultCosting(), ...(project.costing ?? {}) }), [project.costing]);
  const factor = manualStandardFactor(m);

  const upM = (patch: Partial<MethodologyConfig>) =>
    store.commit(p => {
      const next = { ...defaultMethodology(), ...(p.methodology ?? {}), ...patch };
      if (next.capacityNearPct < next.capacityMeetsPct) next.capacityNearPct = next.capacityMeetsPct;
      return { ...p, methodology: next };
    }, `meth:${Object.keys(patch).join()}`);

  const upCosting = (patch: Partial<CostingConfig>) =>
    store.commit(p => ({ ...p, costing: { ...defaultCosting(), ...(p.costing ?? {}), ...patch } }), `costing:${Object.keys(patch).join()}`);

  const upLrt = (patch: Partial<LrtConfig>) =>
    store.commit(p => ({ ...p, lrt: { ...p.lrt, ...patch } }), `lrt:${Object.keys(patch).join()}`);

  const upTakt = (patch: Partial<TaktConfig>) =>
    store.commit(p => ({ ...p, takt: { ...p.takt, ...patch } }), `takt:${Object.keys(patch).join()}`);

  const applyPreset = (pr: Preset) =>
    store.commit(p => ({
      ...p,
      methodology: { ...pr.methodology },
      lrt: { ...pr.lrt },
      takt: { ...p.takt, targetCyclePct: pr.targetCyclePct },
    }));

  const resetDefaults = () =>
    store.commit(p => ({
      ...p,
      methodology: defaultMethodology(),
      lrt: defaultLrt(),
      takt: { ...p.takt, targetCyclePct: 85 },
    }));

  // Live project previews across all engines
  const takt = useMemo(() => computeTakt(project.takt), [project.takt]);
  const yam = useMemo(() => computeYamazumi(project, { view: 'operator', metric: 'lrt', includeOffCycle: true, future: project.kaizen.active }, a), [project, a]);
  const cap = useMemo(() => computeCapacity(project.takt, yam.kpis.bottleneckSec, { meetsPct: m.capacityMeetsPct, nearPct: m.capacityNearPct }), [project.takt, yam, m]);
  const vsm = useMemo(() => computeVsm(project, m.vsmDefaultPace, a, { future: project.kaizen.active }), [project, m.vsmDefaultPace, a]);
  const spag = useMemo(() => computeSpaghetti(project, { route: 'astar', includeOffCycle: true }, a), [project, a]);
  const roi = useMemo(() => computeKaizenRoi(project, a), [project, a]);
  const activeCap = cap.rows.find(r => r.regime.id === project.takt.activeRegime);

  // Pick a representative cyclic manual operation for live LRT & Standard Time preview
  const sampleOp = useMemo(() => {
    const cyclic = project.operations.filter(o => o.scope === 'cyclic' && o.category !== 'MACHINE' && (a.ops[o.id]?.n ?? 0) > 0);
    return cyclic.sort((x, y) => (a.ops[y.id]?.lrt ?? 0) - (a.ops[x.id]?.lrt ?? 0))[0];
  }, [project.operations, a.ops]);
  const sampleStat = sampleOp ? a.ops[sampleOp.id] : undefined;
  const sampleRawRef = sampleStat
    ? (m.referenceBasis === 'mean' ? sampleStat.mean : m.referenceBasis === 'median' ? sampleStat.median : m.referenceBasis === 'min' ? sampleStat.min : sampleStat.lrt)
    : 0;
  const sampleStd = sampleOp && sampleStat ? referenceBaseSec(sampleStat, sampleOp, m) : 0;

  return (
    <div id="view-settings">
      {pageTitle('Methodology & Calculation Settings', 'Configure every industrial engineering calculation rule, view exact definitions & formulas, and see live impact on your active study')}

      <div className="kpis">
        <Kpi id="kpi-meth-basis" label="Reference basis" value={BASIS_LABELS[m.referenceBasis]} sub={`LRT tol ±${project.lrt.tolerancePct}% / ${project.lrt.toleranceSec}s`} />
        <Kpi id="kpi-meth-factor" label="Manual std multiplier" value={`×${factor.toFixed(3)}`} tone={Math.abs(factor - 1) > 1e-6 ? 'warn' : 'good'} sub={`Rating ${m.performanceRatingPct}% · PFD +${m.pfdAllowancePct}% (MACHINE excluded)`} />
        <Kpi label="Capacity bands" value={`≤${m.capacityMeetsPct}% / ≤${m.capacityNearPct}%`} sub={`Target cycle ${project.takt.targetCyclePct}% of Takt`} />
        <Kpi label="Walking speed & VSM" value={`${m.walkingSpeedMps.toFixed(2)} m/s`} sub={`VSM default pace: ${m.vsmDefaultPace}`} />
      </div>

      <Card
        title="Quick Methodology Presets"
        id="card-meth-presets"
        actions={<button type="button" className="btn sm" id="btn-meth-reset" onClick={resetDefaults}>Reset defaults</button>}
      >
        <div className="row wrap" style={{ gap: 10 }}>
          {PRESETS.map(pr => (
            <button
              key={pr.id}
              type="button"
              className="btn preset-btn"
              data-preset={pr.id}
              onClick={() => applyPreset(pr)}
              style={{ textAlign: 'left', padding: '8px 12px', height: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, flex: '1 1 220px' }}
            >
              <b>{pr.name}</b>
              <span className="small muted" style={{ fontWeight: 400 }}>{pr.desc}</span>
            </button>
          ))}
        </div>
      </Card>

      <div style={{ height: 14 }} />

      <div className="grid2">
        {/* 1. Reference Time & LRT */}
        <Card title="1. Reference Time & LRT Statistics" id="card-meth-lrt">
          <div className="col" style={{ gap: 10 }}>
            <Seg
              label="Default reference time basis (Yamazumi, Gantt, VSM, Capacity)"
              value={m.referenceBasis}
              onChange={v => upM({ referenceBasis: v })}
              options={[
                { v: 'lrt', l: 'LRT' },
                { v: 'mean', l: 'Mean' },
                { v: 'median', l: 'Median' },
                { v: 'min', l: 'Min' },
              ]}
            />
            <div className="row wrap">
              <NumField id="in-lrt-tol-pct" label="LRT tolerance (%)" min={0} max={50} value={project.lrt.tolerancePct} onChange={v => upLrt({ tolerancePct: v })} width={110} />
              <NumField id="in-lrt-tol-sec" label="LRT tolerance (s)" min={0} max={10} step={0.1} value={project.lrt.toleranceSec} onChange={v => upLrt({ toleranceSec: v })} width={110} />
              <NumField id="in-lrt-min-rep" label="Min repeats" int min={1} max={10} value={project.lrt.minRepeats} onChange={v => upLrt({ minRepeats: v })} width={95} />
              <NumField id="in-lrt-var-pct" label="Spike threshold (%)" min={0} max={100} value={project.lrt.variationThresholdPct} onChange={v => upLrt({ variationThresholdPct: v })} width={120} />
              <NumField id="in-cv-warn" label="CV % warning" min={1} max={100} value={m.cvWarningPct} onChange={v => upM({ cvWarningPct: v })} width={110} />
              <Seg<'90' | '95' | '99'> label="Confidence level" value={String(m.confidenceLevelPct ?? 95) as '90' | '95' | '99'} onChange={v => upM({ confidenceLevelPct: Number(v) as 90 | 95 | 99 })}
                options={[{ v: '90', l: '90% IC' }, { v: '95', l: '95% IC' }, { v: '99', l: '99% IC' }]} />
              <NumField id="in-prec-pct" label="Target precision (±%)" min={1} max={50} value={m.targetPrecisionPct ?? 5} onChange={v => upM({ targetPrecisionPct: v })} width={125} />
            </div>
            <div className="method-def">
              <div><b>Lowest Repeatable Time (LRT):</b> Smallest observed unit time <code>a</code> with at least <code>minRepeats</code> samples within <code>a + max(tolSec, a × tolPct / 100)</code>. Represents the true achievable repeatable work content without waste spikes.</div>
              <div><b>ILO / Student Sample Adequacy:</b> Required cycles <code>N_req = ceil((t × s / (e × Mean))²)</code> for confidence <b>{m.confidenceLevelPct ?? 95}%</b> and relative precision <b>±{m.targetPrecisionPct ?? 5}%</b>.</div>
              <div><b>Unexplained Spike:</b> Any untagged observation where <code>(t − LRT) / LRT &gt; Spike%</code>.</div>
              <div><b>CV % (Coefficient of Variation):</b> <code>(StdDev / Mean) × 100</code>. Operations above <b>{m.cvWarningPct}%</b> are flagged in Variations &amp; Mudas.</div>
            </div>
            {sampleOp && sampleStat ? (
              <div className="method-live">
                <b>Live on &ldquo;{sampleOp.name}&rdquo; ({sampleStat.n} samples):</b> LRT = <b>{fmt(sampleStat.lrt)}</b> · Mean = <b>{fmt(sampleStat.mean)}</b> · Median = <b>{fmt(sampleStat.median)}</b> · CV = <b>{sampleStat.cv.toFixed(1)}%</b> → Selected raw reference: <b>{fmt(sampleRawRef)}</b>
              </div>
            ) : null}
          </div>
        </Card>

        {/* 2. Performance Rating & PFD Allowances */}
        <Card title="2. Performance Rating & PFD Allowances (Standard Time)" id="card-meth-rating">
          <div className="col" style={{ gap: 10 }}>
            <div className="row wrap">
              <NumField id="in-meth-rating" label="Performance Rating (%)" min={50} max={200} value={m.performanceRatingPct} onChange={v => upM({ performanceRatingPct: v })} width={150} />
              <NumField id="in-meth-pfd" label="PFD Allowance (%)" min={0} max={50} value={m.pfdAllowancePct} onChange={v => upM({ pfdAllowancePct: v })} width={150} />
            </div>
            <div className="method-def">
              <div><b>Performance Rating (Jugement d&rsquo;Allure):</b> Normalizes observed operator pace against standard pace (<code>100%</code> = normal; <code>110%</code> = faster than normal → increases normal time; <code>90%</code> = slower).</div>
              <div><b>PFD Allowance (Majorations Repos):</b> Personal, Fatigue &amp; unavoidable Delay allowance added to normal time (e.g. <code>+10%</code> to <code>+15%</code> in BTE/ILO studies).</div>
              <div><b>Formula (Manual ops only — MACHINE untouched):</b> <code>T_std = T_ref × (Rating / 100) × (1 + PFD / 100)</code>.</div>
            </div>
            <div className="method-live">
              <b>Live multiplier:</b> <code>×{factor.toFixed(3)}</code>
              {sampleOp && sampleStat ? (
                <> · On &ldquo;{sampleOp.name}&rdquo;: {fmt(sampleRawRef)} → <b>{fmt(sampleStd)}</b></>
              ) : null}
              {' '}· Current bottleneck: <b>{fmt(yam.kpis.bottleneckSec)}</b>
            </div>
          </div>
        </Card>

        {/* 3. Takt Time, OEE & Capacity Thresholds */}
        <Card title="3. Takt Time, OEE & Capacity Status Bands" id="card-meth-capacity">
          <div className="col" style={{ gap: 10 }}>
            <div className="row wrap">
              <NumField id="in-meth-target-pct" label="Target cycle (% Takt)" min={50} max={100} value={project.takt.targetCyclePct} onChange={v => upTakt({ targetCyclePct: v })} width={145} />
              <NumField id="in-meth-oee" label="OEE (%)" min={1} max={100} value={project.takt.oeePct} onChange={v => upTakt({ oeePct: v })} width={100} />
              <NumField id="in-cap-meets" label="Meets demand ≤ (%)" min={10} max={100} value={m.capacityMeetsPct} onChange={v => upM({ capacityMeetsPct: v })} width={140} />
              <NumField id="in-cap-near" label="Near limit ≤ (%)" min={m.capacityMeetsPct} max={150} value={m.capacityNearPct} onChange={v => upM({ capacityNearPct: v })} width={130} />
            </div>
            <div className="method-def">
              <div><b>Takt Time:</b> <code>Net Shift Time / Customer Demand per Shift</code> (where <code>Net = Gross − Planned Breaks</code>).</div>
              <div><b>Target Cycle Time:</b> <code>Takt × TargetCycle%</code> — buffer to absorb micro-stops and variation.</div>
              <div><b>Net Capacity per Shift:</b> <code>(Net Shift Time / Bottleneck) × (OEE / 100)</code>.</div>
              <div><b>Status Bands:</b> <span className="badge good">≤ {m.capacityMeetsPct}% meets</span> · <span className="badge warn">{m.capacityMeetsPct}–{m.capacityNearPct}% near</span> · <span className="badge bad">&gt; {m.capacityNearPct}% over</span>.</div>
            </div>
            <div className="method-live">
              <b>Live on project:</b> Net shift = <b>{netShiftMin(project.takt)} min</b> · Takt = <b>{fmt(takt.taktSec)}</b> (target <b>{fmt(takt.targetCycleSec)}</b>)
              {activeCap ? <> · Active regime <b>{activeCap.regime.label}</b>: <b>{fmtInt(activeCap.weeklyNet)} pcs/wk</b> ({activeCap.utilizationPct.toFixed(0)}% util.)</> : null}
            </div>
          </div>
        </Card>

        {/* 4. Yamazumi, Kaizen, Masked & Parallel Rules */}
        <Card title="4. Yamazumi, Kaizen, Masked & Parallel Rules" id="card-meth-yamazumi">
          <div className="col" style={{ gap: 10 }}>
            <div className="method-def">
              <div><b>Line Balance Efficiency (LBE):</b> <code>Σ(Operator Loads) / (N_operators × Bottleneck) × 100</code>.</div>
              <div><b>Theoretical Headcount:</b> <code>Total Work Content / Takt Time</code> (rounded up to integer headcount).</div>
              <div><b>Muda-Only % Reduction:</b> On <code>VA</code> ops, <code>%</code> reduction applies strictly to the variation/Muda part (pure VA base stays intact). On <code>NNVA</code>, <code>MUDA</code> &amp; off-cycle ops, it reduces the full non-VA duration.</div>
              <div><b>Masked Machine Time:</b> Manual ops marked <i>Masked during machine op</i> run inside machine cycle time and contribute <code>max(Machine, Masked)</code> to Station cycle while remaining counted in Operator manual load.</div>
              <div><b>Parallel Stations (×N):</b> Duplicating a station divides effective per-piece cycle time by <code>N</code> across Yamazumi, SWCT Gantt &amp; Mini-VSM with linked operation settings.</div>
              <div><b>Shared Baton Zone (⇄):</b> A station shared by 2+ eligible operators whose tasks dynamically go to whoever has free time ahead (auto-balanced in PERT order).</div>
              <div><b>PERT / CPM &amp; Buffer Decoupling:</b> <code>ES(B) = max(EF(A))</code>, <code>Slack = LS − ES</code>; Critical Path = tasks with <code>Slack = 0</code>. A WIP buffer (<code>wipAvg &gt; 0</code>) between <code>A</code> and <code>B</code> lifts steady-state blocking.</div>
              <div><b>Off-Cycle Amortization:</b> <code>every_x_pieces</code> → <code>D / X</code> · <code>per_time_interval</code> → <code>D × Takt / Interval</code> · <code>per_changeover</code> → <code>D / LotSize</code>.</div>
            </div>
            <div className="method-live">
              <b>Live on project:</b> Bottleneck = <b>{fmt(yam.kpis.bottleneckSec)}</b> · LBE = <b>{yam.kpis.lbePct.toFixed(1)}%</b> · Headcount = <b>{yam.kpis.headcountRaw.toFixed(2)} → {yam.kpis.headcount}</b>
            </div>
          </div>
        </Card>

        {/* 5. Mini-VSM & Little's Law */}
        <Card title="5. Mini-VSM & Little's Law" id="card-meth-vsm">
          <div className="col" style={{ gap: 10 }}>
            <Seg
              label="Default VSM pace basis"
              value={m.vsmDefaultPace}
              onChange={v => upM({ vsmDefaultPace: v })}
              options={[{ v: 'takt', l: 'Pace = Takt' }, { v: 'bottleneck', l: 'Pace = Bottleneck' }]}
            />
            <div className="method-def">
              <div><b>Little&rsquo;s Law (Buffer Waiting Time):</b> <code>Wait Time = Average WIP × Pace</code> (where <code>Pace</code> is Takt or Bottleneck cycle time).</div>
              <div><b>Total Lead Time:</b> <code>Process Time (Σ box cycles) + Waiting Time (Σ buffers)</code>.</div>
              <div><b>Process Cycle Efficiency (PCE):</b> <code>(Total VA Time / Total Lead Time) × 100</code>. World-class lean flow targets <code>&gt; 25%</code>.</div>
            </div>
            <div className="method-live">
              <b>Live on project ({m.vsmDefaultPace} pace = {fmt(vsm.paceSec)}):</b> WIP = <b>{vsm.totalWip.toFixed(1)} pcs</b> · Process = <b>{fmt(vsm.processSec)}</b> · Wait = <b>{fmt(vsm.waitSec)}</b> · Lead Time = <b>{fmt(vsm.leadSec)}</b> · PCE = <b>{vsm.pcePct.toFixed(1)}%</b>
            </div>
          </div>
        </Card>

        {/* 6. Spaghetti Walking & Display Units */}
        <Card title="6. Spaghetti Walking & Display Units" id="card-meth-spaghetti">
          <div className="col" style={{ gap: 10 }}>
            <div className="row wrap">
              <NumField id="in-walk-speed" label="Walking speed (m/s)" min={0.3} max={3.0} step={0.05} value={m.walkingSpeedMps} onChange={v => upM({ walkingSpeedMps: v })} width={150} />
              <Seg
                label="Layout grid unit"
                value={project.layout.unitSystem}
                onChange={(v: UnitSystem) => store.commit(p => ({ ...p, layout: { ...p.layout, unitSystem: v } }))}
                options={[{ v: 'metric_25cm', l: 'Metric (25 cm/cell)' }, { v: 'imperial_1ft', l: 'Imperial (1 ft/cell)' }]}
              />
              <Seg
                label="Time display unit"
                value={project.timeUnit}
                onChange={(v: TimeUnit) => store.commit(p => ({ ...p, timeUnit: v }))}
                options={[{ v: 'sec', l: 'Seconds (s)' }, { v: 'cmin', l: 'cmin (1/100 min)' }, { v: 'mmss', l: 'mm:ss' }, { v: 'tmu', l: 'TMU (0.036 s)' }]}
              />
            </div>
            <div className="method-def">
              <div><b>A* Aisle Routing:</b> Shortest 8-directional aisle path around layout obstacles (octile heuristic, strict no corner-cutting; flagged Euclidean fallback if sealed) between station/location access sides. 1 grid cell = <code>0.25 m</code> (metric) or <code>0.3048 m / 1 ft</code> (imperial).</div>
              <div><b>Walking Time Conversion:</b> <code>Walk Time (s) = Distance (m) / Walking Speed (m/s)</code> (standard industrial pace: <code>1.2 m/s ≈ 4.3 km/h</code>).</div>
              <div><b>Time Units:</b> <code>1 cmin = 0.6 s</code> (100 cmin = 1 min) · <code>1 TMU = 0.036 s</code> (100,000 TMU = 1 h). Internal engine always computes in exact IEEE-754 seconds.</div>
            </div>
            <div className="method-live">
              <b>Live on project:</b> <b>{spag.totalPerPiece.toFixed(1)} m/pc</b> (≈ <b>{spag.walkSecPerPiece.toFixed(1)} s/pc</b>) · <b>{(spag.perShift / 1000).toFixed(2)} km/shift</b> (≈ <b>{(spag.walkSecPerShift / 60).toFixed(1)} min/shift</b>)
            </div>
          </div>
        </Card>

        {/* 7. Kaizen Costing & Financial ROI Parameters */}
        <Card title="7. Kaizen Costing & Financial ROI Parameters" id="card-meth-costing">
          <div className="col" style={{ gap: 10 }}>
            <div className="row wrap">
              <label className="field" style={{ width: 120 }}>
                <span>Currency</span>
                <select id="sel-costing-currency" value={c.currency} onChange={e => upCosting({ currency: e.target.value })}>
                  <option value="EUR">EUR (€)</option>
                  <option value="USD">USD ($)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="CHF">CHF</option>
                  <option value="CAD">CAD ($)</option>
                  <option value="JPY">JPY (¥)</option>
                </select>
              </label>
              <NumField id="in-labor-rate" label={`Labor rate (${c.currency}/h)`} min={0} max={500} step={1} value={c.laborRatePerHour} onChange={v => upCosting({ laborRatePerHour: v })} width={150} />
              <NumField id="in-downtime-rate" label={`Machine downtime (${c.currency}/h)`} min={0} max={10000} step={10} value={c.machineDowntimeRatePerHour ?? 120} onChange={v => upCosting({ machineDowntimeRatePerHour: v })} width={175} />
              <NumField id="in-changeovers-week" label="Changeovers / week" min={0} max={200} step={0.5} value={c.changeoversPerWeek ?? 5} onChange={v => upCosting({ changeoversPerWeek: v })} width={150} />
            </div>
            <div className="method-def">
              <div><b>Direct Labor Savings:</b> <code>(Current Manual − Future Manual) × Annual Demand / 3600 × Labor Rate</code>.</div>
              <div><b>SMED Downtime Savings:</b> <code>IED Downtime Saved × Changeovers/wk × Working Weeks / 3600 × Downtime Rate</code>.</div>
              <div><b>Payback Period:</b> <code>Total Enabled CapEx / Annual Savings × 12 months</code>.</div>
            </div>
            <div className="method-live">
              <b>Live Kaizen ROI preview:</b> Annual demand <b>{fmtInt(roi.annualDemandPcs)} pcs/yr</b> · Labor <b>{fmtInt(roi.laborSavingsPerYear)} {c.currency}/yr</b> + SMED <b>{fmtInt(roi.smedSavingsPerYear)} {c.currency}/yr</b> = <b>{fmtInt(roi.totalAnnualSavings)} {c.currency}/yr</b>
              {roi.totalCapex > 0 ? <> · CapEx <b>{fmtInt(roi.totalCapex)} {c.currency}</b> (payback <b>{roi.paybackMonths.toFixed(1)} mo</b>)</> : null}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
