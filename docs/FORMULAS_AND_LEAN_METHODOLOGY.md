# Formulas & Lean Methodology

This document specifies every mathematical formula implemented in `src/engine/` so Lean engineers can audit and trust every KPI produced by TimeStudy.

---

## 1. Observation Normalization (`src/engine/statistics.ts`)

For a valid, non-excluded observation with $0 \le t_{\text{start}} \le t_{\text{end}}$ and batch size $B = \max(1, \text{batchSize})$:

$$\text{rawSec} = \max(0, t_{\text{end}} - t_{\text{start}}), \qquad \text{unitSec} = \frac{\text{rawSec}}{B}$$

---

## 2. Lowest Repeatable Time — LRT (`computeLrt`)

Given sorted valid unit times $t_1 \le t_2 \le \dots \le t_n$, tolerance parameters $(\tau_{\%}, \tau_s)$, and minimum repeats $k = \max(1, \lfloor \text{minRepeats} \rfloor)$:

1. For each candidate anchor $a = t_i$ ($i = 1, \dots, n$), define the cluster window:
   $$\Delta(a) = \max\!\left(\tau_s,\; a \cdot \frac{\tau_{\%}}{100}\right)$$
2. Count samples inside $[a,\; a + \Delta(a)]$. The first $a$ with count $\ge k$ is the **LRT** (`lowRepeatability = false`).
3. **Fallbacks** when no cluster reaches $k$ samples (`lowRepeatability = true`):
   - If $n \ge 2$: second smallest sample $t_2$ (guards against a single mis-click outlier).
   - If $n = 1$: $t_1$.
   - If $n = 0$: $0$.
4. **Manual override**: If `operation.manualLrtOverrideSec` is set ($\ge 0$), it overrides the computed LRT (`manualOverride = true`, `lowRepeatability = false`).

---

## 3. Variation, Unexplained Spikes & Muda Conservation

For each cyclic observation $i$ with unit time $u_i$ and operation $\text{LRT}$:

$$\delta_i = \max(0, u_i - \text{LRT})$$

- **Unexplained spike**: Flagged when $u_i > \text{LRT} \cdot (1 + \theta_{\%}/100)$, $\delta_i > 0$, and the observation has **no Muda tag**.
- **Muda attribution & conservation**:
  - If an observation has $m \ge 1$ Muda tags, each tag receives $\delta_i / m$ seconds.
  - If $m = 0$, $\delta_i$ is attributed to `Unexplained Variation`.
  - **Conservation invariant** (verified across 1,000+ Monte Carlo factories):
    $$\sum_{r \in \text{Pareto}} \text{lostSec}_r = \text{totalLostSec} = \sum_{i} \delta_i$$
- **Dispersion metrics**: Sample standard deviation $s$ (denominator $n - 1$ for $n \ge 2$), coefficient of variation $\text{CV}\% = 100 \cdot s / \bar{u}$, $\text{meanExcess} = \frac{1}{n}\sum \delta_i$, $\text{maxSpread} = \max(0, \max(u_i) - \text{LRT})$.

---

## 4. Off-Cycle Amortization (`offCycleUnitSec`)

Raw off-cycle duration $D$ comes from `frequencyConfig.manualDurationSec` if $> 0$, otherwise from the LRT of timed video observations of that task (with `minRepeats` capped at 2).

| Frequency Mode | Occurrences / Piece ($f$) | Amortized Time / Piece ($D \cdot f$) |
|---|---|---|
| `every_x_pieces` | $1 / \max(1, X)$ | $D / \max(1, X)$ |
| `per_changeover` | $1 / \max(1, X_{\text{lot}})$ | $D / \max(1, X_{\text{lot}})$ |
| `per_time_interval` | $\text{Takt} / \max(1, T_{\text{interval}})$ | $D \cdot \text{Takt} / \max(1, T_{\text{interval}})$ |

---

## 5. Yamazumi & Line Balance (`src/engine/yamazumi.ts`)

- **Primary assignment**: Mode (most frequent non-excluded observation) of `operatorId` or `stationId`, falling back to the operation's default.
- **Machine time**: Hidden by default in Operator view (masked work), shown by default in Station view.
- **Off-Station column**: In Station view, off-cycle tasks are grouped in `Off-Station / Line Support` (`kind = 'support'`), excluded from Bottleneck and LBE calculations.
- Let $\mathcal{C}$ be the set of non-support bars with $\text{total}_b > 0$:
  - $\text{Bottleneck} = \max_{b \in \mathcal{C}} \text{total}_b$
  - $\text{Line Balance Efficiency (LBE)} = \min\!\left(100,\; \frac{\sum_{b \in \mathcal{C}} \text{total}_b}{|\mathcal{C}| \cdot \text{Bottleneck}} \times 100\right)$
  - $\text{Theoretical Headcount} = \frac{\sum_{\text{all } b} \text{manual}_b}{\text{Takt}}, \qquad \text{Headcount} = \max\!\left(0, \lceil \text{Headcount}_{\text{raw}} - 10^{-9} \rceil\right)$
  - $\text{VA\%} = \frac{\sum \text{VA}}{\sum (\text{VA}+\text{NNVA}+\text{MUDA}+\text{MACHINE}+\text{OFFCYCLE})} \times 100$

---

## 6. Dual Gantt & SWCT (`src/engine/gantt.ts`)

- **Observed Gantt**: Real timestamps packed greedily into non-overlapping sub-lanes; busy time is the union (merged intervals) of non-machine bars; idle time = $(\text{spanEnd} - \text{spanStart}) - \text{busySec}$.
- **Standard Cycle (SWCT)**: Cyclic manual operations are stacked sequentially per lane using LRT; each `MACHINE` operation starts concurrently with the preceding manual step (masked time). Amortized off-cycle load is appended at the end of the lane.

---

## 7. Spaghetti Diagram & A\* Routing (`src/engine/spaghetti.ts`)

- Grid cell size: $0.25\text{ m}$ (`metric_25cm`) or $0.3048\text{ m}$ (`imperial_1ft`).
- Each station/location block defines an access cell on its `accessSide` (`top`, `bottom`, `left`, `right`, or `center`).
- **Aisle routing (A\*)**: 8-directional grid search with octile heuristic ($1$ orthogonal, $\sqrt{2}$ diagonal) avoiding obstacle blocks. If a path is completely sealed by obstacles, it falls back to a straight line and increments `blockedPaths`.
- **Cyclic trips**: Consecutive cyclic observations of the same operator within the same video whose mapped node (`locationId ?? stationId`) changes. Normalized per piece by dividing total cyclic meters by `cycleCount` (distinct `cycleIndex` count, or maximum observations per cyclic operation).
- **Off-cycle trips**: Never double-counted from raw video transitions; computed as frequency-weighted round-trips $\text{origin} \leftrightarrow \text{destination}$ multiplied by $f = \text{occurrencesPerPiece}$.
- **Distance per shift**: $\text{totalPerPiece} \times (\text{netShiftSec} / \text{Takt})$.

---

## 8. Mini-VSM & Little's Law (`src/engine/vsm.ts`)

- Consecutive cyclic operations sharing the same `(primaryStation, primaryOperator)` are grouped into a process box (split wherever a buffer is placed).
- **Pace**: $\text{paceSec} = \text{Takt}$ (or Bottleneck when `pace = 'bottleneck'`).
- For each placed buffer $j$ with normalized $\text{WIP}_j = \text{clamp}(\text{wipAvg}, \text{wipMin}, \text{wipMax})$:
  $$\text{waitSec}_j = \text{WIP}_j \times \text{paceSec}$$
  Overflow is flagged when $\text{maxCapacity} > 0$ and $\text{wipMax} > \text{maxCapacity}$.
- **Lead Time & Process Cycle Efficiency (PCE)**:
  $$\text{LeadTime} = \text{ProcessTime} + \sum_j \text{waitSec}_j, \qquad \text{PCE\%} = \frac{\text{VA}}{\text{LeadTime}} \times 100$$
- **What-Ifs**: `halfWip` halves total wait time; `onePiece` sets wait time to $0$ (LeadTime = ProcessTime).

---

## 9. Takt & Multi-Shift Capacity (`src/engine/capacity.ts`)

- $\text{netShiftMin} = \max(0, \text{shiftGrossMin} - \text{plannedBreaksMin})$, $\text{netShiftSec} = 60 \cdot \text{netShiftMin}$, $\text{OEE} = \text{clamp}(\text{oeePct}, 0, 100) / 100$.
- **Demand per week** (under active regime with $S_a$ shifts/week, $D_a$ days/week, $W$ working weeks/year):
  - `shift`: $\text{demand} \times S_a$
  - `day`: $\text{demand} \times D_a$
  - `week`: $\text{demand}$
  - `year`: $\text{demand} / W$
- **Calculated Takt**: $\text{Takt} = \text{netShiftSec} / (\text{demandPerWeek} / S_a)$. Target cycle = $\text{Takt} \times \text{targetCyclePct} / 100$.
- **Regime capacity** at bottleneck cycle $C > 0$ (for regime with $S$ shifts/week):
  - $\text{perShiftTheo} = \text{netShiftSec} / C$, $\quad \text{perShiftNet} = \text{perShiftTheo} \times \text{OEE}$
  - $\text{weeklyNet} = \text{perShiftNet} \times S$, $\quad \text{annualNet} = \text{weeklyNet} \times W$, $\quad \text{monthlyNet} = \text{annualNet} / 12$
  - $\text{utilization\%} = (\text{demandPerWeek} / \text{weeklyNet}) \times 100$
  - Status: `meets` ($\le 90\%$), `near` ($\le 100\%$), `over` ($> 100\%$).
