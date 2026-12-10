# TimeStudy — User Guide

This guide walks you through conducting a complete Lean time study (`v1.2.0`)—from shop-floor layout mapping and video or live Gemba stopwatch timing (**including SMED changeover capture**) to statistical validation, Mixed-Model Yamazumi balancing, SMED Pit-Crew & EPEI analysis, REBA/RULA ergonomics, A\* Spaghetti diagrams, Mini-VSM, multi-shift capacity planning, consolidated PDCA ROI tracking, and TWI SOP/SWS generation.

---

## 1. Getting Started & Local Privacy

### Built-In Demo Projects (`Demo A` & `Demo B`)
On first launch, TimeStudy loads **Demo A · Assembly Line A** (3 operators, 4 stations, 11 cyclic operations, 3 off-cycle tasks, 15 cycles, 3 WIP buffers, and a shop-floor layout with a conveyor obstacle) paired with a synthetic animated video, while also pre-seeding **Demo B · EV-Pack Module 400V — Usine Lyon-Vénissieux** in your project selector.
- Click **Demo A** in the bottom-left sidebar (`#btn-load-demo`) to reset/load the default assembly line study.
- Click **Demo B** in the bottom-left sidebar (`#btn-load-demo-b`) to load the industrial EV-Pack 400V automotive study: 3 stations (including a `Fixed` Class-4 laser monument with a masked operator step), 3 operators, 2 logistics areas with a central `Pilier + Armoire TGBT` A* obstacle, 19 operations (PERT & REBA/TWI SOP), 63 observations across 5 cycles plus both Video & Live SMED sessions, `60 kWh / 82 kWh` Mixed-Model variants, overflowing WIP buffer, `2×8` calculated Takt (`192.86 s`), and a complete **11-card PDCA portfolio (`78,033 EUR/yr` ROI)** ready to explore in Measured Baseline mode (`Sim` toggles directly to the balanced `180.3 s` Future State).

### Local Folder Autosave (Recommended in Chrome / Edge)
1. Click **Choose autosave folder** in the bottom-left sidebar (or in **Exports & Study Diff**).
2. Select a local folder (e.g., `Documents/TimeStudies`).
3. Every change is debounced (~800 ms) and written to `<study-name>.timestudy.json`, mirrored in the browser's IndexedDB.
4. When reopening TimeStudy later, click **Reconnect** if the browser prompts for folder write permission.

### Relinking Local Videos Across Sessions
To keep `.timestudy.json` files small and instant, video binaries are **never embedded**. When reopening a saved study, all metrics and charts load immediately; click **Relink Video** on the video player to re-attach the local video file for playback and PiP review.

---

## 2. Pillar 1 · Mesure — Capture (Time Study & SMED), Layout & Methodology (4 Views)

TimeStudy strictly separates shop-floor measurement from analytics and improvement execution via the top **3-Pillar Bar** (`1. Mesure` · `2. Analyse` · `3. PDCA`):

### Unified Time Study & SMED Capture in Video & Live Modes
- **Video Timing (`1. Mesure → Video Timing`)**:
  - Switch between **Top / Bottom** (resizable split), **Left / Right**, and **Cinema** (full-width video + slide-over inspector drawer).
  - Switch the **Focus** selector (`All` · `Time Study` · `SMED`) in `#capture-scope-switch` to time cyclic/periodic work or **SMED changeover tasks** directly from video without switching modules. Add SMED steps directly from **Operations** (`#btn-add-smed-step`).
  - Click **Compare** to synchronize a secondary `Before` / `After` local video in Play/Pause and timeline Seek.
  - Click **Live Mode** (`#btn-switch-live`) anytime to move seamlessly to standalone Live timing.
- **Standalone Live Stopwatch (`1. Mesure → Live Stopwatch`)**:
  - **Zero dependency on videos**: Runs cleanly on an empty project (`0` uploaded videos) via dedicated `isLiveStopwatch` sessions, completely independent of `#sel-video`.
  - Switch **Focus** (`All` · `Time Study` · `SMED`) to time standard cycles or SMED changeover steps on the Gemba, add steps inline (`#live-new-op-input`), tap tactile `>=44 px` operation cards (`1–9`, `Enter` Auto-Chain, `S` stop), monitor live `N / N_req` badges, and tag Mudas or Kaizen notes directly in the **Lap Feed**.
  - **Restored Live Multi-Track Gantt (`#live-timeline-wrap`)**: Inspect recorded laps live on the synchronized bottom Multi-Track Gantt grouped by Operation, Operator, or Station, toggle **Follow Playhead**, adjust timeline zoom, or click any `.tl-bar` to open the **Inspector**.
- **Shopfloor Layout (`1. Mesure → Shopfloor Layout`)**:
  - Create and adjust your physical plant geometry inside **1. Mesure** before routing trips in Analyse: set grid dimensions (`25 cm` / `1 ft`), place stations, rack/kitting/buffer/QC/scrap locations, add walking obstacles, define access sides (`top / bottom / left / right / center`), attach an optional background floorplan image, or auto-place unmapped blocks (**Place all missing**), then jump straight via **Open Spaghetti Diagram →**.
- **Setup & Methodology (`1. Mesure → Setup & Methodology`)**:
  - Apply 3 one-click industrial presets (*Toyota LRT*, *Classic BTE/ILO*, *High-Volume/Strict*), select reference basis (`LRT / Mean / Median / Min`), Performance Rating & PFD allowances, ILO/Student confidence (`90/95/99%`) & target error (`±%`), CV warning threshold, walking speed, time unit (`s`, `cmin`, `TMU`, `mm:ss`), and Kaizen financial costing rates.
  - **Line Setup** tab (Inspector): Configure **Operators** (`line` / `support`), **Stations** in process order (including **Shared Baton Zones** with ≥2 eligible operators), **Locations** (`rack`, `tool_board`, `buffer`, `qc`, `scrap`, `supermarket`, `printer`, `other`), and custom **Muda Tags** beyond the 8 built-in TIMWOODS.
  - **Operations** tab & **Operation Editor**:
    - **Scope & Batch**: Define `Cyclic` vs `Off-Cycle` (`every X pieces`, `per time interval`, `per changeover`) and `One-piece` / `Batch` (`raw / batchSize`). Use **Import off-cycle CSV** for quick bulk creation.
    - **Per-Operation Allowances**: Override **Performance Rating %** and **PFD Allowance %** for physically demanding tasks (always excluded on `MACHINE`).
    - **Basic MOST Predetermined Time**: Enter a sequence formula (e.g. `A1 B0 G1 A1 B0 P3 A0`) to calculate exact **TMU** and seconds; when an operation has `N = 0` timed cycles, its Basic MOST time automatically supplies the baseline `LRT = Mean = Median = Min`.
    - **Monument & Precedence**: Flag fixed equipment (`Fixed Station / Monument`) so auto-balancing keeps it anchored, and set **PERT Predecessors**.
    - **REBA / RULA Ergonomics**: Score neck, trunk, legs, force, upper/lower arm, wrist, coupling, and activity directly inside the operation editor or quickly in Yamazumi.

### Capturing & Refining Takes
1. Select the active **Operator**, **Station** (`Auto` uses the operation default), and **Location**.
2. In Video Mode, click **Play** (`Space`), adjust speed (`0.25×`–`4×`), or step frame-by-frame (`←` / `→`). In Live Mode, press `Enter` or tap any card—the real-time stopwatch starts automatically.
3. Click an operation row/card (or press **`1`–`9`**) to Start/Stop recording.
   - **Auto-Chain** automatically starts the next cyclic step for the same operator with zero dead time.
   - Use `Enter` to chain next, `S` to stop, `/` for Quick-Jump search, and `O` or `Alt+1–9` to switch operators.
4. Click any timeline bar or lap row to adjust start/end timestamps, **Split** interrupted work (merged via `segmentGroupId`), tag one or more **Muda** categories (with optional explicit seconds per Muda), mark **Exclude**, or Undo/Redo (`Ctrl+Z` / `Ctrl+Y`, 200 steps).

---

### 2.x Ergonomics: pop-ups, multi-select, masking & reusable Mudas
- Video panel: **Float** / **Detach** / **Dock**. Side panel toggle `#btn-toggle-side`.
- Clicking an observation opens the inspector pop-up; clicking an op opens the operation editor pop-up. Hovering any element shows a tooltip; drag column borders to resize.
- Timeline: Ctrl/Shift-click or lasso to select several bars, then drag them onto another operator/station lane; the batch inspector edits/shifts/deletes them together.
- Masking: tick **Masked once** on a single observation, or set "masked 1 every K cycles" in the operation editor. In Yamazumi the **⚙ // Mach (Sim)** column overrides masking in simulation only.
- Operations: add / bulk paste buttons at the bottom of the list. Declared Mudas are reusable via ♻ chips.
- PDCA: select several ops (Yamazumi, Variations & Mudas, PERT) and create one combined action; merge duplicate cards in the PDCA view.
- Live stopwatch cycles through **all** steps and loops back to step 1.


## 3. Pillar 2 · Analyse — Lean Engineering Diagnostics & Sim → PDCA Triggers (9 Views)

Every diagnostic view lets you inspect measured reality and spawn linked simulation scenarios directly into **`3. PDCA`**:
- **Executive Overview**: 2×2 management summary (**Measured vs Simulation**) displaying Takt, Bottleneck, Line Balance Efficiency (LBE), Theoretical Headcount, Lost Time vs LRT, **Consolidated Annual PDCA ROI**, Yamazumi, Muda Pareto, Shift Capacity, and Top Kaizen actions.
- **Variations & Mudas**:
  - Inspect **LRT**, Mean, Median, Min, Max, Std Dev, **CV%**, and **ILO / Student Sample Adequacy** (`N_req` and achieved precision `±%`), plus `MOST` / `REBA` badges and inline `Rating %` / `PFD %` quick-edits in `#table-opstats`.
  - Exclude anomalous takes per operation or via **Exclude all outliers** (**Tukey 1.5×IQR + Grubbs α=0.05**).
  - Inspect the **Muda Pareto** and **Unexplained Spikes**; click **▶ Watch & tag** to open **Picture-in-Picture (PiP)** (replaying video clips or showing Live Stopwatch session metadata with `"Open in Live"` navigation), simulate Muda `%` reductions, and push actions via `+ PDCA`.
- **Gantt & SWCT**:
  - **A · Observed Gantt**: Real timeline grouped by Operator, Station, or Operator@Station (click any bar to open PiP replay).
  - **B · Standard Cycle (SWCT)**: Sequential cycle built in PERT topological order with dashed **masked machine time**, ochre `Wait` blocking bars, `[WIP: Buffer]` decoupling badges, amortized off-cycle load, and the vermilion **Takt** line.
- **PERT & Precedence Network**: Interactive DAG showing critical path (`Slack <= 0.0001 s`), Shared Baton Zones (`⇄`), cycle prevention, **Logical (1-piece)** vs **Buffered (lift WIP block)** toggle, and `+ PDCA` critical-path trigger.
- **Yamazumi & Line Balance**:
  - Toggle **By Operator** / **By Station**, 4 metrics (`LRT`, `LRT + Variation`, `Mean`, `Max`), off-cycle toggle, Off-Station support column.
  - **Mixed-Model Product Variants (`#variants-panel`)**: Add product variants with mix % and per-operation multipliers (`0` = absent, `1.4` = +40%) plus **Weighted Mix / Peak / Individual Variant** view and min–max whiskers.
  - **REBA Ergonomic Overlay & Quick Posture Scoring (`#table-ergo-ops`)**: Enable **REBA Ergonomics** to color Yamazumi bars by REBA score, apply 1-click posture presets (*Neutral*, *Light reach*, *Heavy bend*, *Critical lift*), fine-tune all **9 REBA joint factors**, or create `+ PDCA Ergo` actions.
  - Switch to **Kaizen Future State**: drag segments, toggle `Fixed` / `Pin` monument anchors per operation, click **Auto-balance (RPW + PERT)** (respecting monuments, PERT order, and preserving existing **Water Spider `ws-*`** delegations), click **Add Water Spider**, split tasks (`+ PDCA`), parallelize stations (`×2..×4` + `+ PDCA`), or generate **1 → N Shojinka Staffing Scenarios**.
- **SMED Analysis (`#view-smed`)**: Analyze measured Video/Live changeover tasks alongside estimates (**`Measured (n=…)` vs `Estimate`**), load the **4-Step Template**, apply **Internal (IED) → External (OED)**, assign parallel **Crew 1..4** Pit-Crew lanes, simulate streamlining `−%`, or click **Apply EPEI**. Every action automatically links into **`3. PDCA`**, where 100% of time & financial gains are consolidated (**View All Gains & ROI in 3. PDCA →**).
- **Spaghetti Diagram (`#view-spaghetti`)**: Read-only flow map driven directly by `1. Mesure → Shopfloor Layout` (with **Edit Layout in 1. Mesure →**). Compare **octile A\*** vs **Straight line**, **Aggregated** vs **Classic spaghetti**, frequency-weighted off-cycle trips, realistic walking seconds (`distance / walkingSpeedMps`), and push corridor reductions via `+ PDCA`.
- **Mini-VSM & WIP (`#view-vsm`)**: Automatic process boxes, WIP buffers with overflow alerts, Little's Law lead time, PCE%, What-Ifs (`-50% WIP` / `One-Piece Flow`), and buffer WIP-reduction actions linked directly to `3. PDCA` (`vsmEffect`).
- **Takt & Capacity**: Direct or demand-calculated Takt, net shift time & OEE, per-shift Yamazumi scenario modulation across **1×8 to 5×8**, and 1-click capacity-gap `+ PDCA` triggers.

---

## 4. Pillar 3 · PDCA — Master ROI Portfolio Hub, Standard Work & Exports (3 Views)

- **PDCA & Kaizen ROI Hub (`#view-pdca`)**: **Single consolidated master ledger** connecting all improvement cards across `Mudas`, `Yamazumi`, `PERT`, `SMED`, `Spaghetti`, `Mini-VSM`, `Ergonomics`, `Capacity`, and `General`.
  - Toggle **Sim** on any action to evaluate live what-if combinations, click **↗ Open module** to jump back to its source view, edit `Plan / Do / Check / Act`, owner, due date, target savings (`s` or `%`), and CapEx cost, inspect per-card marginal ROI, source-module rollups, and holistic total Annual Savings + CapEx Payback (months) with zero double counting, or click **Compare T0 vs T1 / Realization →**.
- **Standard Work & SOP (TWI / SWS)**:
  - Capture an operation snapshot straight from `#view-sop` (offscreen video frame seek, live mounted stage, or automated shop-floor station diagram) or **Upload photo**.
  - Protect operator privacy with 1-click **Blur zone** or interactive **Drag Blur** rectangle (`14×14 px` irreversible mosaic), place numbered **+ Callout** pins on key inspection spots, manage **Document Control** (`Draft / Reviewed / Approved`), link `+ PDCA`, or switch to the printable **Standardized Work Sheet (SWS)**.
- **Exports, Kaizen A3 High-Contrast Visual Identity & Study Diff (T0 vs T1)**: Upload a baseline `.timestudy.json` (or click **Compare Measured vs Active Simulation**) to inspect **8 KPI deltas** (including **SMED downtime / setup**) and per-operation realization %, export a **12-Sheet Excel Workbook (`.xlsx`)**, backup `.timestudy.json`, export 2× PNG charts, toggle between Kaizen A3 High-Contrast Engineering Paper light mode and Deep Sumi dark mode in the sidebar footer, or print A3 landscape PDF (**Presentation (A3)**).

---

> Documentation licensed under [`CC BY-NC-SA 4.0`](LICENSE) · Software source code under [`PolyForm Shield License 1.0.0`](../LICENSE) — © 2026 Simon Guimas.
