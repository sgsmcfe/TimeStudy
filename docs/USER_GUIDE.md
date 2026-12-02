# TimeStudy — User Guide

This guide walks you through conducting a complete Lean video time study from raw shop-floor footage to a balanced Yamazumi, Spaghetti diagram, Mini-VSM, and multi-shift capacity plan.

---

## 1. Getting Started & Saving Your Work

### Built-In Demo Project
On first launch, TimeStudy loads **Demo · Assembly Line A** (3 operators, 4 stations, 11 cyclic operations, 3 off-cycle tasks, 15 cycles, 3 WIP buffers, and a shop-floor layout with a conveyor obstacle) paired with a synthetic animated video. Use it to explore every module before loading your own videos.

### Local Folder Autosave (Recommended in Chrome / Edge)
1. Click **Choose autosave folder** in the bottom-left sidebar (or in **Exports & Report**).
2. Pick a local folder (e.g., `Documents/TimeStudies`).
3. Every change is automatically written (~1 s debounce) to `<study-name>.timestudy.json` in that folder, in addition to the browser's IndexedDB mirror.
4. When you reopen TimeStudy on a new day, click **Reconnect autosave folder** if the browser asks to re-confirm write permission.

### Relinking Videos Across Sessions
To keep project files lightweight and instant, videos are **never embedded** inside `.timestudy.json`. When reopening a saved study, all observations, analytics, and layouts are immediately available. Click **Relink Video** on the video player to re-attach the local video file for playback and PiP review.

---

## 2. Phase 1 — Video Timing

### Layouts
Switch between 3 workspace layouts in the Phase 1 toolbar:
- **Top / Bottom** (default): Resizable horizontal split — video on top, multi-track timeline + inspector below.
- **Left / Right**: Ideal for ultrawide monitors.
- **Cinema**: Full-width video + compact timeline with a slide-over **Inspector** drawer.

### Setting Up Your Line
Open the **Line Setup** tab (right panel) to define:
- **Operators**: Line operators or Support / Water Spiders, with color codes.
- **Stations**: Physical workstations in process order (`ST1`, `ST2`, …).
- **Locations**: Auxiliary places (`rack`, `tool_board`, `buffer`, `qc`, `scrap`, `supermarket`, `printer`, `other`). Mark off-process locations (e.g., Supermarket) to distinguish out-of-process travel.
- **Custom Muda Tags**: In addition to the 8 built-in TIMWOODS wastes.

### Defining Operations (Cyclic & Off-Cycle)
Open the **Operations** tab to add:
- **Cyclic operations**: Performed on every piece (or batch of $N$ pieces). Choose category (`VA`, `NNVA`, `MUDA`, `MACHINE`), default station/operator/location, and batch mode (`One piece`, `Batch`, `Periodic`).
- **Off-cycle / Out-of-process tasks**: Periodic tasks such as bin restocking, tool swaps, or 5S audits. Configure:
  - `Every X pieces` (e.g., restock every 50 pieces)
  - `Per time interval` (e.g., 600 s audit once per 28,800 s shift)
  - `Per changeover` (lot size = $X$ pieces)
  - Duration can come either from a **manual estimate** or from **timed video observations** (LRT).
  - Use **Import off-cycle tasks (CSV)** (`name;every X pieces;duration s`) to bulk-load tasks from Excel.

### Capturing Observations
1. Select the **Active Operator**, **Station** (`Auto` uses the operation's default station), and **Location** in the context bar.
2. Start playback (`Space`). Adjust speed (`0.25×` to `4×`) or step frame-by-frame (`←` / `→`).
3. Click an operation row label — or press **`1`–`9`** — to **Start** recording at the playhead. Click again to **Stop**.
4. **Auto-Chain** (enabled by default): Stopping a cyclic operation automatically starts the next cyclic operation for the same operator at the exact same timestamp — eliminating dead gaps between sequential steps.
5. **Auto-Pause on Stop**: Optional toggle if you prefer the video to pause after each capture so you can tag Mudas immediately.
6. **Multi-station / hand-off sequences**: Change the active station or operator mid-cycle; TimeStudy records each observation with its exact operator, station, and location.

### Refining Observations
Click any bar in the timeline to open the **Inspector**:
- Drag bar edges or body on the timeline, or use **Start ← playhead**, **End ← playhead**, or **✂ Split** at the playhead.
- Tag one or more **Muda** categories and add a **Kaizen note**.
- Toggle **Exclude from statistics** to keep an anomalous take visible without distorting LRT/Mean.
- Use `Ctrl+Z` / `Ctrl+Y` for 200-step Undo/Redo.

---

## 3. Phase 2 — Lean Analytics

### Executive Overview
A 2×2 management dashboard summarizing Takt, Bottleneck, Line Balance Efficiency (LBE), Theoretical Headcount, Lost Time vs. LRT, Walking per Piece, Lead Time / PCE, and Active Shift Capacity.

### Variations & Mudas
- Inspect **LRT (Lowest Repeatable Time)** vs. Mean, Median, Min, Max, CV%, and Mean Excess for every operation.
- Review the **Muda Pareto** (80% threshold line) and **Dispersion Chart**.
- Open the **Unexplained Spikes** table (observations exceeding LRT by more than the variation threshold with no Muda tag). Click **▶ Watch & tag** to open the floating **Picture-in-Picture (PiP)** clip player, watch the exact seconds around the spike, and click a Muda chip to explain it in 1 click.
- Override any operation's LRT manually in the statistics table if needed.

### Gantt & SWCT
- **A · Observed Gantt**: Real video timeline grouped by Operator, Station, or Operator@Station. Click any bar to replay its clip in PiP.
- **B · Standard Cycle (SWCT)**: Sequential manual work built from LRT, with masked machine time shown dashed and amortized off-cycle work appended, compared against the red **Takt** line.

### Yamazumi & Kaizen Simulation
- Switch between **By Operator** and **By Station**, and between 4 metrics (`LRT`, `LRT + Variation`, `Mean`, `Max`).
- Toggle **Include off-cycle** (in Station view, off-cycle work appears in a dedicated **Off-Station / Line Support** column) and **Show machine time**.
- Switch to **Kaizen Future State** to simulate improvements without altering your observed data:
  - Drag operation segments directly from one bar to another (or use the assignment dropdowns).
  - Click **Add Water Spider** to create a support bar and move all off-cycle tasks onto it in 1 click.
  - Toggle **Eliminate Muda operations** or **Eliminate variation (LRT only)**, or set custom target times per operation.
  - Compare **Current vs. Future** KPIs side-by-side.

### Spaghetti Diagram & Layout Editor
- Operator walking paths are automatically derived from the sequence of stations and locations in your observations, plus dashed round-trips for off-cycle tasks.
- Toggle **Aisle routing (A\*)** (routes around obstacles) vs. **Straight line**, and **Aggregated** (arrow thickness proportional to trip count) vs. **Classic spaghetti**.
- Click **✎ Edit layout** to place stations, locations, and obstacles/walls, drag/resize blocks on the 25 cm or 1 ft grid, set each block's access side, or upload a **floor-plan background image** with adjustable opacity.

### Mini-VSM & WIP
- Process boxes are generated automatically from consecutive cyclic operations sharing the same primary station and operator.
- Add **WIP Buffers** between operations (Min / Avg / Max / Capacity / Transfer Batch). Over-capacity buffers are flagged in red.
- View **Little's Law** lead time, **Process Cycle Efficiency (PCE)**, and instant **What-If** simulations (50% WIP reduction and One-Piece Flow).

### Takt & Capacity Planner
- Enter Takt directly or calculate it from customer demand (`shift`, `day`, `week`, or `year`), net shift minutes, and OEE%.
- Compare theoretical and net output across **1×8, 2×8, 3×8 (5d), 4×8 (6d / 18 shifts), and 5×8 (7d / 21 shifts)** — all editable — with automatic identification of the minimum sufficient shift regime and Future-State capacity comparison.

---

## 4. Presentation & Exports

- **A3 Presentation Mode**: Click **🖥 Presentation (A3)** in the top bar on any Phase 2 view for enlarged KPIs and clean review layouts.
- **Excel Export (`.xlsx`)**: Downloads a 9-sheet workbook ready for further reporting.
- **Chart PNG**: Every chart has an **⬇ PNG** button exporting a crisp 2× resolution white-background image.
- **PDF Report**: Use **Print executive overview** (A3 landscape CSS print layout) and select *Save as PDF*.
