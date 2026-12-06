# TimeStudy — User Guide

This guide walks you through conducting a complete Lean time study (`v1.1.0`)—from shop-floor videos or live Gemba stopwatch timing to statistical validation, Mixed-Model Yamazumi balancing, TWI SOP/SWS generation, SMED & ROI modeling, REBA/RULA ergonomics, A\* Spaghetti diagrams, Mini-VSM, and multi-shift capacity planning.

---

## 1. Getting Started & Local Privacy

### Built-In Demo Project
On first launch, TimeStudy loads **Demo · Assembly Line A** (3 operators, 4 stations, 11 cyclic operations, 3 off-cycle tasks, 15 cycles, 3 WIP buffers, and a shop-floor layout with a conveyor obstacle) paired with a synthetic animated video. Explore any view immediately or click **Demo** in the bottom-left sidebar at any time to reload it.

### Local Folder Autosave (Recommended in Chrome / Edge)
1. Click **Choose autosave folder** in the bottom-left sidebar (or in **Exports & Study Diff**).
2. Select a local folder (e.g., `Documents/TimeStudies`).
3. Every change is debounced (~800 ms) and written to `<study-name>.timestudy.json`, mirrored in the browser's IndexedDB.
4. When reopening TimeStudy later, click **Reconnect** if the browser prompts for folder write permission.

### Relinking Local Videos Across Sessions
To keep `.timestudy.json` files small and instant, video binaries are **never embedded**. When reopening a saved study, all metrics and charts load immediately; click **Relink Video** on the video player to re-attach the local video file for playback and PiP review.

---

## 2. Pillar 1 · Mesure — Video & Standalone Live Stopwatch Capture

TimeStudy clearly separates shop-floor measurement from analytics and action planning via the top **3-Pillar Bar** (`1. Mesure` · `2. Analyse` · `3. PDCA`):

### Switching Between Video Mode and Live Stopwatch Mode
- **Video Timing (`1. Mesure → Video Timing`)**:
  - Switch between **Top / Bottom** (resizable split), **Left / Right**, and **Cinema** (full-width video + slide-over Inspector drawer).
  - Click **⧉ Compare** to synchronize a secondary `Before` / `After` local video in Play/Pause and timeline Seek.
  - Click **Live Mode** in the top toolbar (`#btn-switch-live`) or **Live** / **Open Live Stopwatch (No Video)** in the player bar to switch immediately to standalone Live mode.
- **Standalone Live Stopwatch Mode (`1. Mesure → Live Stopwatch`)**:
  - **Zero dependency on videos**: Works even on a brand-new blank project (`0` uploaded videos). TimeStudy creates dedicated `isLiveStopwatch` sessions automatically without cluttering your Video selector (`#sel-video`).
  - Manage multiple live runs via **＋ New Session**, reset the stopwatch clock via **↺ Reset Clock** (keeping saved laps), add new steps inline (`#live-new-op-input`), tap tactile operation cards (`1–9` or `Enter` to chain / `S` to stop), watch live Student-t `N / N_req` progress badges update after every lap, and tag Mudas or Kaizen notes directly in the **Lap Feed**.
  - Click **Video Mode** anytime to return cleanly to Video Timing.

### Setting Up Your Line & Operations (`1. Mesure → Setup & Methodology` & Inspector)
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

## 3. Pillar 2 · Analyse — Lean Engineering Diagnostics

- **Executive Overview**: 2×2 executive summary displaying **Measured vs Simulation**, Takt, Bottleneck, Line Balance Efficiency (LBE), Theoretical Headcount, Lost Time vs LRT, **Simulated Annual Kaizen ROI** (when savings > 0), Yamazumi, Muda Pareto, Shift Capacity, and top Kaizen recommendations.
- **Variations & Mudas**:
  - Inspect **LRT**, Mean, Median, Min, Max, Std Dev, **CV%**, and **ILO / Student Sample Adequacy** (`N_req` and achieved precision `±%`), plus `MOST` / `REBA` badges and inline `Rating %` / `PFD %` quick-edits in `#table-opstats`.
  - Exclude anomalous takes per operation or via **Exclude all outliers** (**Tukey 1.5×IQR + Grubbs α=0.05**).
  - Inspect the **Muda Pareto** and **Unexplained Spikes**; click **▶ Watch & tag** to open **Picture-in-Picture (PiP)** (replaying video clips or showing Live Stopwatch session metadata with `"Open in Live"` navigation).
- **Gantt & SWCT**:
  - **A · Observed Gantt**: Real timeline grouped by Operator, Station, or Operator@Station (click any bar to open PiP replay).
  - **B · Standard Cycle (SWCT)**: Sequential cycle built in PERT topological order with dashed **masked machine time**, ochre `Wait` blocking bars, `[WIP: Buffer]` decoupling badges, amortized off-cycle load, and the vermilion **Takt** line.
- **PERT & Precedence Network**: Interactive DAG showing critical path (`Slack ≤ 0.0001 s`), Shared Baton Zones (`⇄`), cycle prevention, and **Logical (1-piece)** vs **Buffered (lift WIP block)** toggle.
- **Yamazumi & Kaizen Simulation**:
  - Toggle **By Operator** / **By Station**, 4 metrics (`LRT`, `LRT + Variation`, `Mean`, `Max`), off-cycle load, and machine time.
  - **Mixed-Model Product Variants (`#variants-panel`)**: Add product variants with mix % and per-operation multipliers (`0` = absent, `1.4` = +40%) plus **Weighted Mix / Peak / Individual Variant** view and min–max whiskers.
  - **REBA Ergonomic Overlay & Quick Posture Scoring (`#table-ergo-ops`)**: Enable **REBA Ergonomics** to color Yamazumi bars by REBA score, apply 1-click posture presets (*Neutral*, *Light reach*, *Heavy bend*, *Critical lift*), fine-tune all **9 REBA joint factors**, or create `+ PDCA Ergo` actions.
  - Switch to **Kaizen Future State**: drag segments, toggle `Fixed` / `Pin` monument anchors per operation, click **Auto-balance (RPW + PERT)** (respecting monuments, PERT order, and preserving existing **Water Spider `ws-*`** delegations), click **Add Water Spider**, split tasks, parallelize stations (`×2..×4`), or generate **1 → N Shojinka Staffing Scenarios**.
- **Spaghetti Diagram, Mini-VSM & Capacity**: Edit stations/locations/obstacles on a `25 cm` / `1 ft` grid, compare **octile A\*** vs **Straight line** walking distance, model WIP buffers & Little's Law PCE, and extrapolate net shift/weekly/annual capacity across **1×8 to 5×8** regimes.

---

## 4. Pillar 3 · PDCA, Standardization, SMED & Exports

- **PDCA & Action Plan**: Track `Plan / Do / Check / Act` improvements with owner, due date, Muda/operation links, time reduction (`s` or `%`), and CapEx cost, and click **Compare T0 vs T1 / Realization →** to inspect simulated or measured impact directly.
- **SMED & Kaizen Financial ROI**:
  - Start immediately with **4-Step Template**, **＋ Add Changeover Task**, or convert existing `off_cycle` operations in 1 click.
  - Edit step names, Kaizen notes, manual baseline duration (`s`), lot size (`pcs`), or click **Live** to time any changeover step directly in **Live Stopwatch** mode.
  - Toggle **Internal (IED)** vs **External (OED)**, assign parallel **Crew 1..4** teams, simulate streamlining `−%`, click **Apply EPEI** to push the reduced batch size back to operations, and quantify **Annual Kaizen ROI** and **CapEx Payback (months)**.
- **Standard Work & SOP (TWI / SWS)**:
  - Capture an operation snapshot straight from `#view-sop` (offscreen video frame seek, live mounted stage, or automated shop-floor station diagram) or **Upload photo**.
  - Protect operator privacy with 1-click **Blur zone** or interactive **▦ Drag Blur** rectangle (`14×14 px` irreversible mosaic), place numbered **+ Callout** pins on key inspection spots, manage **Document Control** (`Draft / Reviewed / Approved`), link `+ PDCA`, or switch to the printable **Standardized Work Sheet (SWS)**.
- **Exports, Kaizen A3 High-Contrast Visual Identity & Study Diff (T0 vs T1)**: Upload a baseline `.timestudy.json` (or click **Compare Measured vs Active Simulation**) to inspect KPI deltas & per-operation realization %, export a **12-Sheet Excel Workbook (`.xlsx`)**, backup `.timestudy.json`, export 2× PNG charts, toggle between Kaizen A3 High-Contrast Engineering Paper light mode and Deep Sumi dark mode in the sidebar footer, or print A3 landscape PDF (**Presentation (A3)**).

---

> Documentation licensed under [`CC BY-NC-SA 4.0`](LICENSE) · Software source code under [`PolyForm Shield License 1.0.0`](../LICENSE) — © 2026 Simon Guimas.
