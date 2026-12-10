# Formulas & Lean Methodology

This document specifies every mathematical formula and deterministic rule implemented in `src/engine/` so Lean engineers can audit and verify every KPI produced by TimeStudy (`v1.2.0`).

---

## 1. Units, Observation Normalization & Basic MOST (`timeFormat.ts`, `statistics.ts`)

- **Internal representation**: All computations run in exact IEEE-754 floating-point **seconds**.
- **Display conversions**:
  - Centiminutes (BTE): `1 cmin = 0.6 s` ($\text{cmin} = t / 0.6$, $100\ \text{cmin} = 1\ \text{min}$).
  - Time Measurement Units (MTM/MOST): `1 TMU = 0.036 s` ($\text{TMU} = t / 0.036$, $100\,000\ \text{TMU} = 1\ \text{h}$).
- **Basic MOST parser (`parseBasicMost`)**: Parses sequences of letter+integer tokens (`A, B, G, M, X, I, P, T, W, K, F, S, U` + index, case- and whitespace-insensitive, supporting repeat multipliers `(…)*k` and `X2*k`; token count $\ge 1$) and converts:
  $$\text{TMU} = 10 \times \sum_{k} (\text{index}_k \cdot \text{mult}_k), \qquad t_{\text{sec}} = \text{TMU} \times 0.036$$
- **Valid observation & unit time**: For a valid, non-excluded observation with $0 \le t_{\text{start}} \le t_{\text{end}}$ and batch size $B = \max(1, \text{batchSize})$:
  $$\text{rawSec} = \max(0, t_{\text{end}} - t_{\text{start}}), \qquad u = \frac{\text{rawSec}}{B}$$
- **Non-contiguous / interrupted segments (`collapseSegments`)**: Observations sharing the same `(operationId, segmentGroupId)` are merged into a single logical occurrence before statistical aggregation:
  $$D_{\text{logical}} = \sum_{k \in \text{group}} \text{rawSec}_k, \qquad u_{\text{logical}} = \frac{D_{\text{logical}}}{\max(1, B)}$$
  Explicit Muda durations (`mudaDurations[tagId]`) are summed per tag and capped by each segment's `rawSec`.

---

## 2. Lowest Repeatable Time (LRT), Reference Basis, Rating & PFD (`statistics.ts`)

### 2.1 Lowest Repeatable Time (`computeLrt`)
Given sorted valid unit times $u_{(1)} \le u_{(2)} \le \dots \le u_{(n)}$, tolerance parameters $(\tau_{\%}, \tau_s)$, and minimum repeats $k = \max(1, \lfloor \text{minRepeats} \rfloor)$:

1. For each candidate anchor $a = u_{(i)}$ ($i = 1, \dots, n$), define the adaptive tolerance window:
   $$\Delta(a) = \max\!\left(\tau_s,\; a \cdot \frac{\tau_{\%}}{100}\right)$$
2. Count samples inside $[a,\; a + \Delta(a) + \varepsilon]$. The smallest $a$ whose cluster size reaches $\ge k$ is the **LRT** (`lowRepeatability = false`).
3. **Fallbacks** when no cluster reaches $k$ (`lowRepeatability = true`):
   - $n \ge 2 \implies u_{(2)}$ (second smallest sample, guarding against a single mis-click fast outlier)
   - $n = 1 \implies u_{(1)}$
   - $n = 0 \implies 0$
4. **Manual & Basic MOST fallback / override**:
   - When `operation.manualLrtOverrideSec >= 0`, it overrides the computed LRT (`manualOverride = true`, `lowRepeatability = false`).
   - Otherwise, when $n = 0$ observations exist and `operation.mostCode` parses to a valid positive sequence ($t_{\text{MOST}} > 0$), $\text{LRT} = t_{\text{MOST}}$ (`manualOverride = true`, `lowRepeatability = false`).
   - Whenever $n = 0$ and $\text{LRT} > 0$, `mean = median = min = max = LRT` so all 4 reference bases (`lrt`, `mean`, `median`, `min`) seamlessly evaluate planned or MOST-modeled operations.

### 2.2 Reference Time Basis, Performance Rating & PFD Allowances (`standardizeManualSec`, `referenceBaseSec`)
For each cyclic operation, the raw base time $T_{\text{ref}}$ follows `methodology.referenceBasis` (`lrt` default, `mean`, `median`, or `min`):
- **Effective Rating & PFD** (per-operation override takes precedence over project global setting):
  - For **manual operations** (`VA`, `NNVA`, `MUDA`, and `off_cycle`):
    $$T_{\text{std}} = T_{\text{ref}} \times \max\!\left(0.1, \frac{\text{Rating}\%}{100}\right) \times \left(1 + \max\!\left(0, \frac{\text{PFD}\%}{100}\right)\right)$$
  - For **`MACHINE` operations**: $T_{\text{std}} = T_{\text{ref}}$ (Rating and PFD allowances are **never** applied to automated machine cycles).

---

## 3. Variation, Sample Adequacy, Outliers & Muda Conservation (`statistics.ts`)

### 3.1 Sample Adequacy (`computeSampleAdequacy`)
For $n$ valid unit times with mean $\bar{u}$, sample standard deviation $s$ (denominator $n - 1$), confidence level $C \in \{90\%, 95\%, 99\%\}$, two-tailed Student quantile $t_{\alpha/2,\ \nu}$ ($\nu = n - 1$), and target relative precision $e = \text{clamp}(\text{targetPrecisionPct}, 0.5, 50) / 100$:
- If $n < 2$: `requiredN = 5`, `achievedErrorPct = 0`, `sampleSufficient = false`.
- If $n \ge 2$ and ($\bar{u} \le \varepsilon$ or $s \le \varepsilon$): `requiredN = 2`, `achievedErrorPct = 0`, `sampleSufficient = true`.
- Otherwise:
  $$N_{\text{req}} = \text{clamp}\!\left(\left\lceil \left(\frac{t_{\alpha/2,\ n-1} \cdot s}{e \cdot \bar{u}}\right)^2 - 10^{-9} \right\rceil,\; 2,\; 10\,000\right), \qquad \varepsilon_{\text{achieved}}\% = \frac{t_{\alpha/2,\ n-1} \cdot s}{\bar{u}\sqrt{n}} \times 100$$
  `sampleSufficient` is `true` iff $n \ge N_{\text{req}}$.

### 3.2 Statistical Outlier Detection (`detectOutlierIndices`)
Evaluated when $n \ge 4$. An observation index $i$ is flagged as a statistical outlier (`ObsStat.outlier = true`) if either criterion holds:
- **Tukey IQR Fence** ($\text{IQR} = Q_3 - Q_1 > \varepsilon$):
  $$u_i < Q_1 - 1.5\cdot\text{IQR} - \varepsilon \quad \text{or} \quad u_i > Q_3 + 1.5\cdot\text{IQR} + \varepsilon$$
- **Two-Sided Grubbs Test** ($\alpha = 0.05$, $s > \varepsilon$):
  $$\frac{|u_i - \bar{u}|}{s} > G_{\text{crit}}(n)$$

### 3.3 Unexplained Spikes & Exact Muda Pareto Conservation
For each logical cyclic observation $i$ with excess $\delta_i = \max(0, u_i - \text{LRT})$:
- **Unexplained spike**: Flagged when $i$ has **no Muda tag**, $u_i > \text{LRT}\cdot(1 + \theta_{\%}/100) + \varepsilon$, and $\delta_i > \varepsilon$.
- **Attribution**: Explicit `mudaDurations[tagId] / B` values are allocated first; any remaining excess $\delta_{\text{rem},i} = \max(0, \delta_i - \sum_k d_{i,k}/B)$ is split evenly across untimed Muda tags on $i$, or else credited to **Unexplained Variation**.
- **Conservation invariant**:
  $$\sum_{r \in \text{Pareto}} \text{lostSec}_r = \text{totalLostSec} = \sum_{i} \delta_i$$

---

## 4. Off-Cycle Amortization (`offCycleUnitSec`)

Raw off-cycle duration $D$ uses `frequencyConfig.manualDurationSec` when $> 0$, otherwise the LRT of timed observations (with `minRepeats` capped at 2), `manualLrtOverrideSec` if defined, or valid Basic MOST duration (`parseBasicMost(op.mostCode).sec`) when $D \le 0$.

| Frequency Mode | Occurrences / Piece ($f$) | Amortized Time / Piece ($D \cdot f$) |
|---|---|---|
| `every_x_pieces` | $1 / \max(1, X)$ | $D / \max(1, X)$ |
| `per_changeover` | $1 / \max(1, X_{\text{lot}})$ | $D / \max(1, X_{\text{lot}})$ |
| `per_time_interval` | $\text{Takt} / \max(1, T_{\text{interval}})$ | $D \cdot \text{Takt} / \max(1, T_{\text{interval}})$ |

---

## 5. Yamazumi, Kaizen Simulation, Mixed-Model & Constraint-Aware RPW (`yamazumi.ts`)

### 5.1 Core Line-Balance KPIs
- **Primary bar**: Mode of non-excluded observations' `operatorId` or `stationId` (fallback: operation default).
- **Off-Station column**: In Station view, off-cycle tasks appear in `Off-Station / Line Support` (`kind = 'support'`), excluded from Bottleneck and LBE.
- For the set $\mathcal{C}$ of non-support bars with $\text{total}_b > 0$:
  $$\text{Bottleneck} = \max_{b \in \mathcal{C}} \text{total}_b, \qquad \text{LBE}\% = \min\!\left(100,\; \frac{\sum_{b \in \mathcal{C}} \text{total}_b}{|\mathcal{C}| \cdot \text{Bottleneck}} \times 100\right)$$
  $$\text{Headcount}_{\text{raw}} = \frac{\sum_{\text{all } b} \text{manual}_b}{\text{Takt}}, \qquad \text{Headcount} = \max\!\left(0,\; \lceil \text{Headcount}_{\text{raw}} - 10^{-9} \rceil\right)$$

### 5.2 Kaizen Future-State Simulation Rules
- **Lean Muda-Only `%` Reduction (`computeOpKaizen`)**: For `VA` operations, `reductionPct[op]` and `mudaReductionPct[tag]` reduce **only variation/Muda** (`afterVariation`); base VA time changes only via explicit `targetTime` or a direct PDCA action. For `NNVA`, `MUDA`, and `off_cycle`, `%` reductions scale the full non-VA duration. `MACHINE` ignores `%` Muda reductions.
- **2-Task Splits (`KaizenSplit`)**: Splits an operation into two named parts with $(1 - f_2)$ on the primary bar and $f_2 \in [1\%, 99\%]$ moved to `targetBar`.
- **Masked Time (`maskedByMachineOpId`)**: In Station view, masked manual work runs inside the parent `MACHINE` duration $T_M$; station load equals $\max(T_M, \sum T_{\text{masked}})$. Operator view retains full manual workload.
- **Parallel Stations (`stationParallel[stationId] = N`)**: Effective per-piece time divides by $N \in \{1..4\}$ consistently across Yamazumi, Shojinka, SWCT Gantt, PERT, VSM, and Capacity.
- **Shared Baton Zones & Shojinka DP (`balanceSequence`)**: Exact $O(k \cdot n^2)$ Painter's Partition DP over PERT-sorted operations builds optimal `1 → N` operator staffing scenarios; `autoBalanceSharedZones` routes shared-station tasks in PERT topological order without violating non-buffered dependencies.

### 5.3 Mixed-Model Product Variants & Constraint-Aware RPW (`autoBalanceRpw`)
- **Mixed-Model multipliers**: Given variants $v \in V$ with shares `mixPct` and operation multipliers $\mu_{v,op} \ge 0$:
  - `weighted`: $\mu_{op} = \frac{\sum_v \text{mix}_v \cdot \mu_{v,op}}{\sum_v \text{mix}_v}$
  - `peak`: $\mu_{op} = \max_v \mu_{v,op}$
  - Individual variant $v^*$: $\mu_{op} = \mu_{v^*,op}$
  - Each bar reports `variantMinTotal` and `variantMaxTotal` across $V$ (rendered as min–max whiskers).
- **RPW + PERT Balancer (`autoBalanceRpw`)**: Ranks ready tasks in Kahn topological order by Ranked Positional Weight $W_{\text{RPW}}(u) = d(u) + \sum_{w \in \text{Succ}(u)} d(w)$, anchors `fixedStation` monuments to their native bar, enforces predecessor lower bounds $\max_{p \in \text{Pred}(u)} \text{bar}(p)$ and downstream fixed-monument upper bounds, places each task on the earliest feasible bar under Takt (or minimum-loaded feasible bar), and preserves existing **Water Spider (`ws-*`)** / virtual-bar delegations on off-cycle tasks.

---

### 5.x Occasional machine masking (`resolveOpMasking`)
With ratio r = 1/K (or `maskedFrequencyRatio`, or a Kaizen `maskedOverrides` value in simulation): parallel ask = base·r is absorbed by the machine time; sequential load = base·(1−r) + max(0, base·r − machine time). Observations flagged `maskedOnce` are excluded from operator busy time in the Gantt.


## 6. PERT / CPM Network & Dual Gantt / SWCT (`pert.ts`, `gantt.ts`)

- **PERT/CPM**: Kahn topological sort over `predecessorIds` (cycle prevention via `wouldCreateCycle`):
  $$\text{ES}(v) = \max_{u \in \text{Pred}_{\text{active}}(v)} \text{EF}(u), \qquad \text{EF}(v) = \text{ES}(v) + d(v)$$
  $$\text{LF}(u) = \min_{v \in \text{Succ}_{\text{active}}(u)} \text{LS}(v), \qquad \text{LS}(u) = \text{LF}(u) - d(u), \qquad \text{Slack}(v) = \text{LS}(v) - \text{ES}(v)$$
  A node is **critical** when $\text{Slack}(v) \le 10^{-4}\ \text{s}$. Active WIP buffers (`wipAvg > 0`) decouple immediate successor edges when `respectBuffers` is active.
- **Observed Gantt**: Greedy sub-lane packing (`packRows`), merged non-machine busy union (`mergedBusy`).
- **Standard Cycle (SWCT)**: Schedules cyclic operations in PERT topological order, positions `MACHINE` and masked manual tasks concurrently, and inserts explicit waiting gaps (`Wait`, summed in `totalWaitSec`) whenever a non-buffered predecessor ends after the current lane clock.

---

## 7. Spaghetti Diagram & A\* Routing (`spaghetti.ts`)

- Grid cell size: $0.25\text{ m}$ (`metric_25cm`) or $0.3048\text{ m}$ (`imperial_1ft`).
- Each block defines an external/center `accessCell` along its `accessSide`.
- **8-directional A\* (`astar`)**: Uses octile heuristic $h(p, g) = \max(\Delta x, \Delta y) + (\sqrt{2} - 1)\min(\Delta x, \Delta y)$ (orthogonal step $= 1$, diagonal step $= \sqrt{2}$, strict **no corner-cutting** across occupied corners). Falls back to flagged Euclidean straight line (`blocked = true`) when sealed.
- **Walking time**: $t_{\text{walk/pc}} = \text{totalPerPiece} / v_{\text{walk}}$ (`walkingSpeedMps`, default $1.2\ \text{m/s}$).

---

## 8. Mini-VSM & Little's Law (`vsm.ts`)

- Groups consecutive cyclic operations sharing `(primaryStation, primaryOperator)`, split at WIP buffers.
- With pace $P \in \{\text{Takt}, \text{Bottleneck}\}$ and normalized $\text{WIP}_j = \text{clamp}(\text{wipAvg}, \text{wipMin}, \text{wipMax})$ (overridden when future-state PDCA actions specify `vsmEffect.targetWipAvg` via $\min(\text{wipAvg}, \text{targetWipAvg})$):
  $$\text{waitSec}_j = \text{WIP}^{\text{eff}}_j \times P, \qquad \text{LeadTime} = \text{ProcessTime} + \sum_j \text{waitSec}_j$$
  $$\text{PCE\%} = \min\!\left(100,\; \frac{\text{VA}}{\text{LeadTime}} \times 100\right)$$

---

## 9. Takt & Multi-Shift Capacity (`capacity.ts`)

- $\text{netShiftSec} = 60 \cdot \max(0, \text{shiftGrossMin} - \text{plannedBreaksMin})$, $\text{OEE} = \text{clamp}(\text{oeePct}, 0, 100) / 100$.
- **Calculated Takt**: $\text{Takt} = \text{netShiftSec} / (\text{demandPerWeek} / S_{\text{active}})$.
- **Shift-regime output** at bottleneck cycle $C > 0$ ($S$ shifts/week, $W$ weeks/year):
  $$\text{perShiftNet} = \frac{\text{netShiftSec}}{C} \times \text{OEE}, \qquad \text{weeklyNet} = \text{perShiftNet} \times S, \qquad \text{Util\%} = \frac{\text{demandPerWeek}}{\text{weeklyNet}} \times 100$$
- **Shift-modulated capacity (`computeShiftModulatedCapacity`)**: Sums per-shift scenario outputs $\sum_{k=1}^{D_{\text{shifts}}} \frac{\text{netShiftSec}}{C_k} \cdot \text{OEE}$ across distinct daily shifts (`1..S_day`) before scaling to weekly/annual output.

---

## 10. SMED 4-Stage Pit-Crew & Master PDCA ROI Engine (`smed.ts`, `pdca.ts`)

### 10.1 SMED 4-Stage Engine (`computeSmed`)
For changeover operations (`scope === 'off_cycle'` with `mode === 'per_changeover'` or `smedType` defined):
1. Sequential baseline total: $T_{\text{seq}} = \sum_i d_i^{\text{before}}$.
2. In Future State, baseline `op.smedType` and `op.smedCrewIndex` remain untouched while enabled PDCA cards (`act.smedEffect` = `'externalize' | 'parallelize' | 'streamline'`) switch tasks to External (`OED`, $T_{\text{ext}} = \sum_{i \in \text{OED}} d_i^{\text{after}}$) or pack Internal (`IED`) tasks sequentially across crew lanes $k \in \{1 \dots K\}$:
   $$T_{\text{IED}}^{\text{before}} = \max_{k} \sum_{i \in \text{IED}_k^{\text{base}}} d_i^{\text{before}}, \qquad T_{\text{IED}}^{\text{after}} = \max_{k} \sum_{i \in \text{IED}_k^{\text{future}}} d_i^{\text{after}}$$
3. Downtime saved & proportional **EPEI lot size** (`lotSizeBefore` = max `piecesInterval`, default `100`):
   $$\Delta T_{\text{SMED}} = \max\!\left(0,\; T_{\text{seq}} - T_{\text{IED}}^{\text{after}}\right), \qquad Q_{\text{after}} = \max\!\left(1,\; \text{round}\!\left(Q_{\text{before}} \cdot \frac{T_{\text{IED}}^{\text{after}}}{T_{\text{seq}}}\right)\right)$$

### 10.2 Marginal PDCA Action Impact & Consolidated Portfolio ROI (`pdca.ts`)
To keep `3. PDCA` as the single master source of ROI across all modules (`muda`, `yamazumi`, `pert`, `smed`, `spaghetti`, `vsm`, `ergo`, `capacity`, `general`) with **zero double counting**:
- **Marginal card impact (`evaluatePdcaAction`)**: Evaluates the exact counterfactual difference between portfolio states *with* action $a$ enabled vs *without* action $a$ ($\Delta C_a = \max(0, M^{-a} - M^{+a})$, $\Delta \text{SMED}_a$, $\Delta \text{BN}_a$, $\Delta \text{Lead}_a$, $\Delta \text{WIP}_a$).
- **Holistic consolidated portfolio (`evaluatePdcaPortfolio`)**: With annual demand $D_{\text{annual}} = \text{demandPerWeek} \times W$, hourly labor rate $R_{\text{labor}}$, machine downtime rate $R_{\text{downtime}}$, and $F_{\text{co}}$ changeovers/week:
  $$\text{LaborSavings/yr} = \frac{\max(0, M_{\text{before}} - M_{\text{after}}) \cdot D_{\text{annual}}}{3600} \cdot R_{\text{labor}}, \qquad \text{SmedSavings/yr} = \frac{\Delta T_{\text{SMED}} \cdot F_{\text{co}} \cdot W}{3600} \cdot R_{\text{downtime}}$$
  $$\text{TotalAnnualSavings} = \text{LaborSavings/yr} + \text{SmedSavings/yr}, \qquad \text{TotalCapEx} = \sum_{a \in \text{PDCA}_{\text{enabled}}} \max(0, \text{capexCost}_a)$$
  $$\text{NetFirstYearBenefit} = \text{TotalAnnualSavings} - \text{TotalCapEx}, \qquad \text{Payback (mo)} = \frac{\text{TotalCapEx}}{\text{TotalAnnualSavings}} \times 12$$

---

## 11. Ergonomics REBA / RULA & Yamazumi Exposure (`ergonomics.ts`)

- **REBA (1..15, `computeReba`)**: Exact Hignett & McAtamney (2000) 3D Table A (`trunk 1..5 × neck 1..3 × legs 1..4` + `force 0..3`), Table B (`upperArm 1..6 × lowerArm 1..2 × wrist 1..3` + `coupling 0..3`), Table C + `activity 0..3`. Levels: `1` negligible, `2–3` low, `4–7` medium, `8–10` high, `11–15` very high.
- **RULA (1..7, `computeRula`)**: Posture + muscle + force Group A (`1..8`) and Group B (`1..7`) scores mapped through RULA Table C.
- **Yamazumi exposure (`computeYamazumiErgo`)**: Computes time-weighted mean REBA $\frac{\sum d_i \cdot \text{REBA}_i}{\sum d_i}$, peak REBA, and high-risk cumulative duration ($\text{REBA} \ge 8$) per bar, flagging `warning = (peakReba >= 8 || timeWeightedReba >= 6)`.

---

## 12. Study Baseline Diff T0 vs T1 (`studyDiff.ts`)

`compareStudies(base, target)` matches operations by `id` (fallback: trimmed case-insensitive `name`), compares **8 core KPIs** (Bottleneck cycle, Line balance efficiency, Theoretical headcount, Muda lost vs LRT, Walking per piece, Lead time, Process Cycle Efficiency, SMED downtime / setup) and computes per-operation delta and Kaizen realization:
$$\text{Realization\%} = \min\!\left(200,\; \frac{\max(0, T_0 - T_1)}{\max(0, T_0 - T_{\text{sim}})} \times 100\right)$$
