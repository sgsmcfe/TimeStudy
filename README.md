# TimeStudy — Lean Video & Gemba Time Study, Yamazumi, SOP, SMED & Capacity Planner

**TimeStudy** (`v1.1.0`) is a **100% client-side** web application built for Lean manufacturing engineers to turn shop-floor videos—or live Gemba stopwatch sessions—into statistically validated time studies, Muda Pareto charts, Standard Work Combination Tables (SWCT), PERT precedence networks, Mixed-Model Yamazumi line-balancing boards, TWI SOP/SWS sheets, SMED workshops with financial ROI, REBA/RULA ergonomic assessments, A\* Spaghetti diagrams, Mini-VSM analyses, and multi-shift capacity plans.

> **100% Local & Private** — Videos, SOP snapshots, and study files **never leave your computer**. There is no backend server, no cloud upload, and irreversible client-side mosaic privacy blurring runs directly in the browser.

---

## Quick Start (Work PC Ready)

### Option 1 — Zero Install (GitHub Pages, Recommended)
Open directly in **Google Chrome** or **Microsoft Edge**:
- **https://sgsmcfe.github.io/TimeStudy/**
- Works offline after first load; local videos play directly from disk via browser object URLs, and **Autosave to a local folder** works natively over `https://` via the File System Access API.

### Option 2 — One-Click Windows Launcher (`start-timestudy.bat`)
If you cloned or downloaded this repository on a Windows PC with Node.js (v18+):
1. Double-click [`start-timestudy.bat`](start-timestudy.bat).
2. It installs dependencies (first run only), builds `dist/`, starts a local preview server on `http://localhost:4173`, and opens your browser.

### Option 3 — Node.js CLI
```bash
npm install
npm run dev          # development server (http://localhost:5173)
# or production build + preview:
npm run build
npm run preview      # http://localhost:4173
```

### Option 4 — Static Hosting (Python / IIS / SharePoint)
Build `dist/` once (`npm run build`), then serve `dist/` with any static web server:
```bash
python3 -m http.server 8080 --directory dist
```

---

## Core Capabilities (3 Lean Pillars · 15 Views)

TimeStudy is structured around a topbar **3-Pillar Workspace Switcher** (`1. Mesure` · `2. Analyse` · `3. PDCA` — restoring the last active tab in each pillar, or jumping back to each pillar's home view on a second click) and matching sidebar sections:

### 1. Mesure · Gemba Capture & Standards (3 Views)
- **Video Timing (`#view-phase1`)**:
  - **3 switchable layouts**: Top/Bottom resizable split (default), Left/Right split, and Cinema Focus with slide-over inspector drawer.
  - **Explicit Mode Switcher + Dual Video Comparison**: Switch anytime to standalone **Live Stopwatch** (`#btn-switch-live`), or synchronize two local videos side-by-side (`Before` vs `After` Kaizen).
  - **Non-blocking rapid capture**: Click any operation lane (or press `1`–`9`) to start/stop while playing, with optional **Auto-Chain** (scoped per operator) and **Auto-Pause on Stop**.
  - **One-piece, Batch, Interrupted & Off-cycle work**: Automatic unit-time normalization (`raw / batchSize`), merged interrupted work segments (`segmentGroupId`), explicit Muda durations, 3 off-cycle frequency modes (`every X pieces`, `per time interval`, `per changeover`), plus CSV / Excel matrix bulk import.
  - **Multi-track timeline**: Group by Operation, Operator, or Station; automatic sub-lanes for overlapping observations; drag bar edges to fine-tune timestamps; 200-step Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
  - **Built-in Demo Project**: Realistic 15-cycle assembly study with a synthetic animated shop-floor video so every feature works immediately without uploading a file.
- **Live Stopwatch — Standalone Gemba Mode (`#view-live`)**:
  - **100% decoupled from Video Mode**: Runs on an empty study with **zero video files** using multiple dedicated Live sessions (`isLiveStopwatch`), a clean real-time chronometer stage, and an explicit `🎬 Video Mode` ↔ `⏱ Live Stopwatch Mode` toggle.
  - **Tactile Operation Pad & Inline Lap Feed**: Tap operation cards (or press `Enter` / `S` / `1–9` / `/`), add steps inline without leaving Live mode, track live Student-t `N / N_req` adequacy pills per operation, tag Mudas / Kaizen notes directly in the lap feed, and jump straight from SMED changeover tasks (`⏱ Live`).
- **Setup & Methodology (`#view-settings`)**:
  - 3 one-click industrial presets (*Toyota LRT*, *Classic BTE/ILO*, *High-Volume/Strict*), reference basis (`LRT / Mean / Median / Min`), Performance Rating & PFD allowances, ILO/Student confidence level (`90/95/99%`) & target precision (`±%`), CV warning threshold, walking speed, time display unit (`s`, `cmin`, `TMU`, `mm:ss`), and Kaizen financial costing parameters.
  - Supports **Basic MOST** sequence modeling (automatic `10 TMU = 0.36 s` calculator that also supplies baseline `LRT = Mean = Median = Min` when `N = 0` timed cycles exist), per-operation Rating/PFD overrides, **REBA/RULA** inputs, and `Fixed Monument` station anchors.

### 2. Analyse · Lean Engineering Diagnostics (8 Views)
- **Executive Overview**: 2×2 management summary (KPI strip including **Simulated Kaizen Annual ROI**, Yamazumi, Muda Pareto, Shift Capacity, Top Kaizen actions).
- **Variations & Mudas**: Automatic **Lowest Repeatable Time (LRT)**, **ILO/Student required sample size** (`N_req` & achieved margin `±%`), **Tukey 1.5×IQR + Grubbs outlier detection** (1-click per-op or `#btn-exclude-all-outliers`), inline `Rating %` / `PFD %` & `MOST`/`REBA` badges in the baseline table, Muda Pareto (8 TIMWOODS + custom tags), **unexplained spike detection**, and floating **Picture-in-Picture (PiP)** replay (supporting both video clips and standalone Live Stopwatch cards).
- **Gantt & SWCT**: Observed real-time Gantt (Operator / Station / Operator@Station) + Standard Work Combination Table (SWCT) with masked machine time, PERT waiting indicators (`⏳ Wait`), WIP buffer decoupling badges, and Takt line.
- **PERT & Precedence Network**: Directed acyclic graph (DAG) builder with cycle prevention, forward/backward CPM passes (`ES`, `EF`, `LS`, `LF`, `Slack`), Critical Path highlighting, Shared Baton Zone tags, and logical vs. WIP-buffer-decoupled view toggle.
- **Yamazumi & Line Balance**: Operator or Station view, 4 metrics (`LRT`, `LRT + Variation`, `Mean`, `Max`), off-cycle toggle, Off-Station support column, **Mixed-Model Product Variants** (weighted mix, worst-case peak, min–max whiskers), **RPW + PERT constraint-aware Auto-Balance** (respecting `🏛 Fixed` monument anchors and preserving **Water Spider** delegations), **Shared Baton Zones**, **Parallel Stations (`×N`)**, **Shojinka flexible staffing scenarios (`1 → N`)**, **REBA ergonomic color overlay & interactive quick posture presets (9-joint editor + `+ PDCA Ergo`)**, 1-click **Water Spider**, and 2-task splits.
- **Spaghetti Diagram & Layout Editor**: Interactive `25 cm` / `1 ft` grid layout editor (drag/resize stations, locations, obstacles; optional floorplan image overlay), **8-directional octile A\* aisle routing** vs. straight line, aggregated flow vs. classic spaghetti, frequency-weighted dashed off-cycle round-trips, and walking KPIs (`m/piece`, `km/shift`, walk seconds).
- **Mini-VSM & WIP**: Automatic process boxes from timed operations, WIP buffers with overflow alerts, Little's Law lead time, Process Cycle Efficiency (PCE), and instant What-If scenarios (`-50% WIP` / `One-Piece Flow`).
- **Takt & Shift Capacity**: Direct or demand-calculated Takt, net shift time & OEE, per-shift scenario modulation, and extrapolation across **1×8, 2×8, 3×8 (5d), 4×8 (6d / 18 shifts), and 5×8 (7d / 21 shifts)**.

### 3. PDCA · Standardization, SMED & Exports (4 Views)
- **PDCA & Action Plan**: Dedicated `Plan / Do / Check / Act` board linked directly to operations, Muda tags, time savings (`s` or `%`), CapEx cost, simulated gains across all views, and direct `"Compare T0 vs T1 / Realization →"` shortcut.
- **SMED & Kaizen Financial ROI**: Dedicated 4-stage SMED workshop with **inline-editable changeover steps**, **1-click 4-Step Die Changeover Template**, off-cycle task conversion, `⏱ Live` stopwatch handoff per step, Internal (**IED**) vs External (**OED**) toggle, multi-crew **Pit-Crew** Gantt, proportional **EPEI** lot-size application (`Apply EPEI`), `+ PDCA` task linking, and annualized **Direct Labor + SMED Downtime ROI** + CapEx payback calculator.
- **Standard Work & SOP (TWI / SWS)**: TWI Job Instruction SOP cards (*Key Points / How*, *Reasons / Why*, *Safety*, *Quality Check*, *Tools & Parts*), **operation-aware visual capture** (offscreen video seek, mounted stage, or shop-floor blueprint diagram), **local photo upload**, **client-side irreversible 14×14 px mosaic privacy blur** (1-click zone or interactive drag-to-blur rectangle), numbered SVG/pill **callout annotations**, `+ PDCA` standardization link, document governance (`Draft / Reviewed / Approved`), and printable **Standardized Work Sheet (SWS)** combining the A\* floor route and step sequence.
- **Exports & Study Diff (T0 vs T1)**: Compare any exported baseline `.timestudy.json` against a follow-up study—or **Measured vs. Active Kaizen Simulation**—with KPI deltas and per-operation realization %, plus 12-sheet Excel `.xlsx`, `.timestudy.json`, 2× PNG, and A3 PDF print.

### Persistence & Exports
- **Local Folder Autosave** (Chrome/Edge): Pick a local folder once; TimeStudy debounces and writes `<study-name>.timestudy.json` automatically (~800 ms after edits), mirrored in browser IndexedDB.
- **JSON Backup & Relink Video**: Export/import `.timestudy.json` files with defensive schema sanitization (`SCHEMA_VERSION = 1`) and 1-click local video relinking.
- **12-Sheet Excel Workbook (`.xlsx`)**: `Summary & KPIs`, `Raw Observations`, `Operation Stats`, `Muda Pareto`, `Yamazumi Data`, `Spaghetti & Travel`, `WIP & Mini-VSM`, `Capacity & Shifts`, `Kaizen Action Plan`, `PERT & Methodology`, `Standard Work SOP`, `SMED & Ergonomics`.
- **High-DPI PNG & A3 PDF Print**: 1-click 2× white-background PNG export on every chart + print-optimized A3 landscape layout.
- **Kaizen A3 High-Contrast Visual Identity (WCAG AA/AAA)**: Pure white cards (`#ffffff`) over warm stone engineering paper (`#e7e1d5`) with crisp ink-blue accent (`#1746a2`) + Deep Sumi dark mode (`#0e0d0b` / `#1c1a17` / `#7eb6ff`), vivid shop-floor Lean pigments, 100% technical sans-serif typography (`>= 12px` minimum labels), zebra-striped ledger tables, readable dashed disabled states, hairline KPI ledger, and custom 1.5px SVG engineering iconography (`src/components/Icons.tsx`) with zero external font/icon CDN calls.

---

## Keyboard Shortcuts (Mesure — Video & Live Stopwatch)

| Shortcut | Action |
|---|---|
| `Enter` | Next step for active operator (stops current & starts next, looping; starts Live clock automatically) |
| `S` | Stop current step without chaining |
| `/` | Open Quick-Jump search palette (ideal for 20–30+ operations) |
| `O` / `Alt + 1–9` | Switch active operator |
| `Space` | Play / Pause video or Live Stopwatch clock |
| `←` / `→` | Previous / Next frame (`1/30 s`) in Video Mode |
| `Shift + ←` / `Shift + →` | Skip backward / forward `5 s` in Video Mode |
| `1` – `9` | Start / Stop visible operation `#1–9` |
| `M` | Toggle Motion Muda tag on selected observation |
| `Esc` | Cancel all open captures |
| `Delete` / `Backspace` | Delete selected observation |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |

---

## Testing & Verification (5 Layers)

TimeStudy is continuously validated across **5 verification layers** (`12` Vitest suites / `144` automated tests + `16` headless Chrome E2E flows):

```bash
npm run typecheck      # Strict TypeScript (noUncheckedIndexedAccess) — 0 errors
npm run test           # 12 suites / 144 tests (unit, edge-cases, 1,000-factory Monte Carlo, React UI)
npm run test:coverage  # V8 coverage report on engines, storage, and export
npm run build          # Production bundle check (dist/)
npm run test:e2e       # 16-flow headless Chrome E2E across all 15 views, 3 pillars & 12-sheet .xlsx download
npm run verify:all     # typecheck + test + build
```

---

## Deep Documentation & Governance

- [**Benchmark & Roadmap Kaizen (FR)**](docs/BENCHMARK_ET_ROADMAP.md) — Méthodologie de recherche documentaire, benchmark marché (AVIX, Timer Pro, TiCon, UMT Plus, Vision IA) et feuille de route RICE-Lean en 6 lots.
- [**Mémoire Technique (FR)**](docs/MEMOIRE_TECHNIQUE.md) — Référentiel complet des équations, hypothèses industrielles, limites, architecture et protocole de validation (`LRT`, `N_req` Student, Outliers IQR/Grubbs, Basic MOST, Allure/PFD, Yamazumi Mixed-Model & RPW, SMED/ROI, REBA/RULA, PERT/CPM, Spaghetti A\*, Mini-VSM, Capacitaire).
- [**Formulas & Lean Methodology (EN)**](docs/FORMULAS_AND_LEAN_METHODOLOGY.md) — Exact auditable mathematical formulas implemented in `src/engine/`.
- [**User Guide (EN)**](docs/USER_GUIDE.md) — Complete operational handbook for Mesure (Video & standalone Live), Analyse diagnostics, and PDCA/SOP/SMED/Exports.
- [**Architecture & Testing (EN)**](docs/ARCHITECTURE.md) — Codebase map, JSON sanitizer guarantees, 5-layer test strategy, and extension points.
- [**Repository Governance (`AGENTS.md`)**](AGENTS.md) — Engineering invariants and mandatory Definition of Done (always update `docs/*`, `README.md`, and sync GitHub on every change).

---

## License

Copyright © 2026 **Simon Guimas**

- **Software source code** (`src/`, `scripts/`, and build configuration): **Source-Available** under the **[PolyForm Shield License 1.0.0](LICENSE)** (`https://polyformproject.org/licenses/shield/1.0.0`) — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
  - **Allowed free of charge**: personal use, internal factory/enterprise use (local PC, GitHub Pages, or internal IIS/SharePoint intranet), use by Lean engineers or consultants as a working tool, and modifications for non-competing purposes.
  - **Prohibited without a commercial license**: selling, rebranding, packaging, hosting as a SaaS, or offering any competing product or service (paid or free) that substitutes for TimeStudy.
- **Documentation** (`docs/`, including the *Mémoire Technique*, *Benchmark & Roadmap*, Lean methodology reference, and User Guide): licensed under **Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (`CC BY-NC-SA 4.0`)** — see [`docs/LICENSE`](docs/LICENSE).
- **Third-party dependencies**: runtime attributions (`React` MIT, `xlsx` / SheetJS Apache-2.0) are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

```text
Required Notice: Copyright (C) 2026 Simon Guimas (https://github.com/sgsmcfe/TimeStudy)
Licensor Line of Business: TimeStudy — Lean Video Time Study, Yamazumi, Spaghetti, SMED, SOP/SWS, Ergonomics & Industrial Engineering Software (https://sgsmcfe.github.io/TimeStudy/)
```

### AI & Text/Data Mining (TDM) Opt-Out
Pursuant to Article 4 of EU Directive 2019/790 (DSM), all rights are expressly reserved against automated text and data mining (TDM), AI/ML model training, and AI-assisted competing code reproduction from this repository and its documentation (`docs/`). Machine-readable reservations are published in [`NOTICE`](NOTICE), [`index.html`](index.html) (`tdm-reservation`), and [`public/robots.txt`](public/robots.txt).

### Commercial Licensing
If you wish to resell, rebrand, embed TimeStudy into a commercial/competing product or SaaS, or use the documentation in commercial training or consulting materials, a commercial license is available upon request:
- **GitHub**: [github.com/sgsmcfe](https://github.com/sgsmcfe)
- **LinkedIn**: [fr.linkedin.com/in/simon-guimas](https://fr.linkedin.com/in/simon-guimas)
