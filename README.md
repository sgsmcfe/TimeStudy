# TimeStudy — Lean Video Time Study, Yamazumi, Spaghetti & Capacity Planner

**TimeStudy** is a **100% client-side** web application built for Lean manufacturing engineers to turn shop-floor videos into repeatable time studies, Muda Pareto charts, Standard Work Combination Tables (SWCT), Yamazumi line-balancing boards, Spaghetti walking diagrams, Mini-VSM WIP analyses, and multi-shift capacity plans.

> **100% Local & Private** — Videos and study files **never leave your computer**. There is no backend server, no cloud upload, and no external runtime dependency.

---

## Quick Start (Work PC Ready)

### Option 1 — Zero Install (GitHub Pages, Recommended)
Open directly in **Google Chrome** or **Microsoft Edge**:
- **https://sgsmcfe.github.io/TimeStudy/**
- Works completely offline after first load; local videos are played directly from disk via browser object URLs, and **Autosave to a local folder** works natively over `https://` via the File System Access API.

### Option 2 — One-Click Windows Launcher (`start-timestudy.bat`)
If you cloned or downloaded this repository on a Windows PC with Node.js (v18+):
1. Double-click [`start-timestudy.bat`](start-timestudy.bat).
2. It installs dependencies (first run only), builds the app, starts a local preview server on `http://localhost:4173`, and opens your browser.

### Option 3 — Node.js CLI
```bash
npm install
npm run dev          # development server (http://localhost:5173)
# or production build + preview:
npm run build
npm run preview      # http://localhost:4173
```

### Option 4 — Static Hosting (Python / IIS / SharePoint)
Build `dist/` once (`npm run build`), then serve `dist/` with any static server:
```bash
python3 -m http.server 8080 --directory dist
```

---

## Core Capabilities

### Phase 1 — Video Time Study Capture
- **3 switchable layouts**: Top/Bottom resizable split (default), Left/Right split, and Cinema Focus with slide-over inspector drawer.
- **Non-blocking rapid capture**: Click any operation lane (or press `1`–`9`) to mark start/stop while the video plays, with optional **Auto-Chain** (scoped per operator) and **Auto-Pause on Stop**.
- **Full context tagging**: Active Operator, Station, and Location (racks, tool boards, QC, supermarket…) per observation, supporting hand-offs across stations and operators.
- **One-piece, Batch & Off-cycle operations**: Automatic unit-time normalization (`raw / batchSize`) and 3 off-cycle frequency modes (`every X pieces`, `per time interval`, `per changeover`) plus CSV bulk import.
- **Multi-track timeline**: Group by Operation, Operator, or Station; automatic sub-lanes for overlapping observations; drag bar edges to fine-tune timestamps; full Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Built-in Demo Project**: Realistic 15-cycle assembly study with a synthetic animated shop-floor video so you can test every feature immediately without uploading a file.

### Phase 2 — Lean Engineering Analytics
- **Executive Overview**: 2×2 management summary (KPI strip, Yamazumi, Muda Pareto, Shift Capacity, Top Kaizen actions).
- **Variations & Mudas**: Automatic **Lowest Repeatable Time (LRT)** calculation, dispersion dot-plot, Muda Pareto (8 TIMWOODS + custom tags), **unexplained spike detection**, and floating **Picture-in-Picture (PiP)** clip replay with 1-click Muda tagging.
- **Dual Gantt & SWCT**: Observed real-time Gantt (Operator / Station / Operator@Station) + Standard Work Combination Table (SWCT) with masked machine time and Takt reference line.
- **Yamazumi & Kaizen Simulation**: Operator or Station view, 4 metrics (`LRT`, `LRT + Variation`, `Mean`, `Max`), off-cycle toggle, Off-Station support column, and **Future State simulation** (drag-and-drop operations between bars, 1-click **Water Spider**, eliminate Muda/variation, live Current vs. Future KPI comparison).
- **Spaghetti Diagram & Layout Editor**: Interactive 25 cm / 1 ft grid layout editor (drag/resize stations, locations, obstacles; optional floorplan image overlay), **A\* aisle routing** vs. straight line, aggregated flow vs. classic spaghetti, frequency-weighted dashed off-cycle trips, and walking KPIs (m/piece, km/shift).
- **Mini-VSM & WIP**: Automatic process boxes from timed operations, WIP buffers with overflow alerts, Little's Law lead time, Process Cycle Efficiency (PCE), and What-If scenarios (50% WIP / One-Piece Flow).
- **Takt & Shift Capacity Planner**: Direct or demand-calculated Takt, net shift time & OEE, and automatic extrapolation across **1×8, 2×8, 3×8 (5d), 4×8 (6d / 18 shifts), and 5×8 (7d / 21 shifts)** — all editable.
- **A3 Presentation Mode**: Clean presentation view for shop-floor reviews and management briefings.

### Persistence & Exports
- **Local Folder Autosave** (Chrome/Edge): Pick a local folder once; TimeStudy debounces and writes `<study-name>.timestudy.json` automatically (~1 s after each edit), mirrored in browser IndexedDB.
- **JSON Backup & Relink Video**: Export/import `.timestudy.json` files with automatic schema sanitization and 1-click local video relinking.
- **9-Sheet Excel Workbook (`.xlsx`)**: `Summary & KPIs`, `Raw Observations`, `Operation Stats`, `Muda Pareto`, `Yamazumi Data`, `Spaghetti & Travel`, `WIP & Mini-VSM`, `Capacity & Shifts`, `Kaizen Action Plan`.
- **High-DPI PNG & A3 PDF Print**: 1-click 2× PNG export on every chart + print-optimized A3 landscape report.

---

## Keyboard Shortcuts (Phase 1)

| Shortcut | Action |
|---|---|
| `Enter` | Next step for active operator (stops current & starts next, looping) |
| `S` | Stop current step without chaining |
| `/` | Open Quick-Jump search palette (ideal for 20–30+ operations) |
| `O` / `Alt + 1–9` | Switch active operator |
| `Space` | Play / Pause |
| `←` / `→` | Previous / Next frame (1/30 s) |
| `Shift + ←` / `Shift + →` | Skip backward / forward 5 s |
| `1` – `9` | Start / Stop visible operation #1–9 |
| `M` | Toggle Motion Muda tag on selected observation |
| `Esc` | Cancel all open captures |
| `Delete` / `Backspace` | Delete selected observation |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |

---

## Testing & Verification (5 Layers)

TimeStudy is validated across **5 test layers**:

```bash
npm run typecheck      # Strict TypeScript (noUncheckedIndexedAccess)
npm run test           # Unit, edge-case, 1,000-factory Monte Carlo, & React integration tests
npm run test:coverage  # V8 coverage report on engines, storage, and export
npm run build          # Production bundle verification
npm run test:e2e       # Real headless Chrome E2E across all views & downloads
npm run verify:all     # typecheck + test + build
```

---

## Deep Documentation

- [**Mémoire Technique (FR)**](docs/MEMOIRE_TECHNIQUE.md) — Référentiel complet des méthodologies de calcul, équations, hypothèses industrielles, limites, architecture et protocole de validation (LRT, Allure/PFD, Yamazumi, Baton Zones, PERT/CPM, Buffers WIP, Spaghetti A\*, Mini-VSM, Capacitaire modulable par shift).
- [**User Guide**](docs/USER_GUIDE.md) — Step-by-step operational handbook for shop-floor time studies.
- [**Formulas & Lean Methodology**](docs/FORMULAS_AND_LEAN_METHODOLOGY.md) — Exact equations for LRT, Muda conservation, Yamazumi, A\* Spaghetti, Little's Law VSM, and Shift Capacity.
- [**Architecture & Testing**](docs/ARCHITECTURE.md) — Codebase design, JSON sanitizer, persistence architecture, 5-layer testing, and V2 extension roadmap.
