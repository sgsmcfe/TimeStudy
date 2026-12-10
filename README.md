# TimeStudy — Lean Video & Gemba Time Study, Yamazumi, SOP, SMED & Capacity Planner

**TimeStudy** (`v1.2.0`) is a **100% client-side** web application built for Lean manufacturing engineers to turn shop-floor videos—or standalone live Gemba stopwatch sessions—into statistically validated time studies, Muda Pareto charts, Standard Work Combination Tables (SWCT), PERT precedence networks, Mixed-Model Yamazumi line-balancing boards, SMED Pit-Crew workshops, A\* Spaghetti diagrams, Mini-VSM analyses, multi-shift capacity plans, a unified Master PDCA & Financial ROI Hub, and TWI SOP/SWS sheets.

> **100% Local & Private** — Videos, SOP snapshots, and study files **never leave your computer**. There is no backend server, no cloud upload, zero external network requests, and irreversible client-side mosaic privacy blurring runs directly in the browser.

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

## Core Capabilities (3 Lean Pillars · 16 Views)

TimeStudy is structured around a topbar **3-Pillar Workspace Switcher** (`1. Mesure` · `2. Analyse` · `3. PDCA` — restoring the last active tab in each pillar, or jumping back to each pillar's home view on a second click) and matching sidebar sections:

### 1. Mesure · Gemba Capture, Layout & Setup (4 Views)
- **Video Timing (`#view-phase1`)**:
  - **3 switchable layouts**: Top/Bottom resizable split (default), Left/Right split, and Cinema Focus with slide-over inspector drawer.
  - **Unified Time Study & SMED Capture + Mode Switcher**: Switch focus (`All` · `Time Study` · `SMED`) right in the toolbar to time cyclic work or **SMED changeover tasks** directly from video, synchronize two local videos side-by-side (**Compare**), or switch anytime to standalone **Live Stopwatch** (`#btn-switch-live`).
  - **Non-blocking rapid capture**: Click any operation lane (or press `1`–`9`) to start/stop while playing, with optional **Auto-Chain** (scoped per operator) and **Auto-Pause on Stop**.
  - **One-piece, Batch, Interrupted & Off-cycle work**: Automatic unit-time normalization (`raw / batchSize`), merged interrupted work segments (`segmentGroupId`), explicit Muda durations, 3 off-cycle frequency modes (`every X pieces`, `per time interval`, `per changeover`), plus CSV / Excel matrix bulk import.
  - **Multi-track timeline**: Group by Operation, Operator, or Station; automatic sub-lanes for overlapping observations; drag bar edges to fine-tune timestamps; 200-step Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
  - **Built-in Demo Projects (`Demo A` & `Demo B`)**: Realistic 15-cycle assembly line (**Demo A**) and full industrial automotive line **EV-Pack Module 400V — Usine Lyon-Vénissieux** (**Demo B**, 19 operations, Video & Live SMED, Mixed-Model 60/82 kWh, A* obstacle, REBA/TWI SOP, and 11-card Master PDCA portfolio) switchable in 1 click from the sidebar with synthetic animated shop-floor video.
- **Live Stopwatch — Standalone Gemba Mode (`#view-live`)**:
  - **100% decoupled from Video Mode**: Runs on an empty study with **zero video files** using multiple dedicated Live sessions (`isLiveStopwatch`), a clean real-time chronometer stage, explicit `Video Mode` / `Live Mode` switcher, and **unified Focus (`All` · `Time Study` · `SMED`)**.
  - **Tactile Gemba Operation Pad & Restored Live Multi-Track Gantt**: Tap `>=44 px` operation cards (`Enter` / `S` / `1–9` / `/`), add steps inline without leaving Live mode, watch live Student-t `N / N_req` adequacy pills, tag Mudas/notes in the **Lap Feed**, and inspect laps live on the **synchronized bottom Multi-Track Gantt (`#live-timeline-wrap`)** with group-by, Follow Playhead, and zoom slider.
- **Shopfloor Layout (`#view-layout`)**:
  - Build your plant floorplan right inside **1. Mesure**: configure `25 cm` / `1 ft` grid dimensions, place/drag/resize stations, rack/kitting/buffer/QC/scrap locations, and walking obstacles, define access sides (`top/bottom/left/right/center`), upload a background plant blueprint image, or auto-place unmapped blocks (**Place all missing**), then open **Spaghetti Diagram** in 1 click.
- **Setup & Methodology (`#view-settings`)**:
  - 3 one-click industrial presets (*Toyota LRT*, *Classic BTE/ILO*, *High-Volume/Strict*), reference basis (`LRT / Mean / Median / Min`), Performance Rating & PFD allowances, ILO/Student confidence level (`90/95/99%`) & target precision (`±%`), CV warning threshold, walking speed, time display unit (`s`, `cmin`, `TMU`, `mm:ss`), and Kaizen financial costing parameters.
  - Supports **Basic MOST** sequence modeling (automatic `10 TMU = 0.36 s` calculator supplying baseline `LRT = Mean = Median = Min` when `N = 0` timed cycles exist), per-operation Rating/PFD overrides, **REBA/RULA** inputs, and `Fixed` station monument anchors.

### 2. Analyse · Lean Engineering Diagnostics & Sim → PDCA Triggers (9 Views)
- **Executive Overview**: 2×2 management summary (**Measured vs Simulation**) showing Takt, Bottleneck, Line Balance Efficiency (LBE), Theoretical Headcount, Lost Time vs LRT, **Consolidated Annual PDCA ROI**, Yamazumi, Muda Pareto, Shift Capacity, and Top Kaizen actions.
- **Variations & Mudas**: Automatic **Lowest Repeatable Time (LRT)**, **ILO/Student required sample size** (`N_req` & achieved margin `±%`), **Tukey 1.5×IQR + Grubbs outlier detection** (1-click per-op or `#btn-exclude-all-outliers`), inline `Rating %` / `PFD %` & `MOST`/`REBA` badges, Muda Pareto (8 TIMWOODS + custom tags), **unexplained spike detection**, floating **Picture-in-Picture (PiP)** replay (supporting video clips and standalone Live Stopwatch cards), and `+ PDCA` Muda reduction actions.
- **Gantt & SWCT**: Observed real-time Gantt (Operator / Station / Operator@Station) + Standard Work Combination Table (SWCT) with masked machine time, PERT waiting indicators (`Wait`), WIP buffer decoupling badges, and Takt line.
- **PERT & Precedence Network**: Directed acyclic graph (DAG) builder with cycle prevention, forward/backward CPM passes (`ES`, `EF`, `LS`, `LF`, `Slack`), Critical Path highlighting, Shared Baton Zone tags, logical vs. WIP-buffer-decoupled toggle, and `+ PDCA` triggers.
- **Yamazumi & Line Balance**: Operator or Station view, 4 metrics (`LRT`, `LRT + Variation`, `Mean`, `Max`), off-cycle toggle, Off-Station support column, **Mixed-Model Product Variants** (weighted mix, worst-case peak, min–max whiskers), **RPW + PERT constraint-aware Auto-Balance** (respecting `Fixed` / `Pin` monument anchors and preserving **Water Spider** delegations), **Shared Baton Zones**, **Parallel Stations (`×N`)**, **Shojinka flexible staffing scenarios (`1 → N`)**, **REBA ergonomic color overlay & interactive quick posture presets (9-joint editor + `+ PDCA Ergo`)**, 1-click **Water Spider**, and 2-task splits (`+ PDCA`).
- **SMED Analysis (`#view-smed`)**: Dedicated 4-stage SMED workshop analyzing measured Video/Live changeover tasks (`Measured (n=…)` vs `Estimate`), **1-click 4-Step Die Changeover Template**, Internal (**IED**) vs External (**OED**) conversion, multi-crew **Pit-Crew** Gantt, streamlining `−%`, and proportional **EPEI** lot sizing (`Apply EPEI`). Every change generates/updates a linked PDCA card, routing 100% of time & financial gains cleanly to **`3. PDCA`**.
- **Spaghetti Diagram (`#view-spaghetti`)**: Read-only visual flow map driven directly by `1. Mesure → Shopfloor Layout` with **8-directional octile A\* aisle routing** vs. straight line, aggregated vs. classic spaghetti, frequency-weighted dashed off-cycle round-trips, realistic walking time KPIs (`m/piece`, `walkSecPerPiece`, `km/shift`), and corridor `+ PDCA` action triggers.
- **Mini-VSM & WIP**: Automatic process boxes from timed operations, WIP buffers with overflow alerts, Little's Law lead time, Process Cycle Efficiency (PCE), What-If scenarios (`-50% WIP` / `One-Piece Flow`), and buffer WIP `+ PDCA` triggers (`vsmEffect`).
- **Takt & Shift Capacity**: Direct or demand-calculated Takt, net shift time & OEE, per-shift scenario modulation, extrapolation across **1×8, 2×8, 3×8 (5d), 4×8 (6d / 18 shifts), and 5×8 (7d / 21 shifts)**, and capacity-gap `+ PDCA` triggers.

### 3. PDCA · Master ROI Hub, Standard Work & Exports (3 Views)
- **PDCA & Kaizen ROI Hub (`#view-pdca`)**: **Single consolidated master ledger** connecting every improvement card across `Mudas`, `Yamazumi`, `PERT`, `SMED`, `Spaghetti`, `Mini-VSM`, `Ergonomics`, `Capacity`, and `General`. Evaluates marginal per-action ROI, source-module rollups, and holistic portfolio totals (**hours/yr saved, annual EUR/USD savings, CapEx, Payback months**) with zero double counting, bidirectional `Sim` toggles, `↗ Open module` deep-links, and direct `"Compare T0 vs T1 / Realization →"` access.
- **Standard Work & SOP (TWI / SWS)**: TWI Job Instruction SOP cards (*Key Points / How*, *Reasons / Why*, *Safety*, *Quality Check*, *Tools & Parts*), **operation-aware visual capture** (offscreen video seek, mounted stage, or shop-floor blueprint diagram), **local photo upload**, **client-side irreversible 14×14 px mosaic privacy blur** (1-click zone or interactive drag-to-blur rectangle), numbered SVG/pill **callout annotations**, `+ PDCA` standardization link, document governance (`Draft / Reviewed / Approved`), and printable **Standardized Work Sheet (SWS)** combining the A\* floor route and step sequence.
- **Exports & Study Diff (T0 vs T1)**: Compare any exported baseline `.timestudy.json` against a follow-up study—or **Measured vs. Active Kaizen Simulation**—across **8 KPIs** (including `SMED downtime / setup`) and per-operation realization %, plus 12-sheet Excel `.xlsx`, `.timestudy.json`, 2× PNG, and A3 PDF print.

### Persistence & Exports
- **Local Folder Autosave** (Chrome/Edge): Pick a local folder once; TimeStudy debounces and writes `<study-name>.timestudy.json` automatically (~800 ms after edits), mirrored in browser IndexedDB.
- **JSON Backup & Relink Video**: Export/import `.timestudy.json` files with defensive schema sanitization (`SCHEMA_VERSION = 1`) and 1-click local video relinking.
- **12-Sheet Excel Workbook (`.xlsx`)**: `Summary & KPIs`, `Raw Observations`, `Operation Stats`, `Muda Pareto`, `Yamazumi Data`, `Spaghetti & Travel`, `WIP & Mini-VSM`, `Capacity & Shifts`, `Kaizen Action Plan`, `PERT & Methodology`, `Standard Work SOP`, `SMED & Ergonomics`.
- **High-DPI PNG & A3 PDF Print**: 1-click 2× white-background PNG export on every chart + print-optimized A3 landscape layout.
- **Kaizen A3 High-Contrast Visual Identity (WCAG AA/AAA)**: Pure white cards (`#ffffff`) over warm stone engineering paper (`#e7e1d5`) with crisp ink-blue accent (`#1746a2`) + Deep Sumi dark mode (`#0e0d0b` / `#1c1a17` / `#7eb6ff`), vivid shop-floor Lean pigments, 100% technical sans-serif typography (`>= 12px` minimum labels), zebra-striped ledger tables, readable dashed disabled states, hairline KPI ledger, and custom 1.5px SVG engineering iconography (`src/components/Icons.tsx`) with zero external font/icon CDN calls.

---

### UX & Engine Overhaul (Mesure ergonomics)
- **Detachable video**: Float (in-app pop-up) / Detach (2nd browser window) / Dock buttons on the video panel.
- **Pop-up inspector** (`#obs-popup`) and **pop-up operation editor** (`#op-editor-popup`) replace the bottom panel; long names are ellipsized with hover tooltips everywhere; all table columns are resizable.
- **Timeline multi-select** (Ctrl/Shift click, lasso) with batch drag-and-drop across operators/stations, batch edit/shift/delete.
- **Occasional machine masking**: per observation (`maskedOnce`) or per operation frequency (1 every K cycles, `maskedFrequencyRatio = 1/K`), with Kaizen simulation overrides (`kaizen.maskedOverrides`) that never touch measured data.
- **Bulk operation add** (paste a list), op buttons moved to the bottom, **reusable declared Mudas** (♻ chips), **combined PDCA** from multi-selected ops (Yamazumi, Variations, PERT) and **PDCA merge**.
- **Live stopwatch loops through all steps** (1→N→1), optional operator-only loop and next-step override.
- **Gantt "All videos"** stitching (+5 s gap), "All Operations" grouping and untimed (empty) lanes; Excel adds `Masked Once` / `Masked Obs` columns (still 12 sheets).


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

## Testing & Verification (6 Layers)

TimeStudy is continuously validated across **6 verification layers** (`14` Vitest suites / `157` automated tests + `16`-view Chromium E2E + `10`-Use-Case `158`-step scenario simulation + **Industrial EV-Pack 400V HMI Crash-Test**):

```bash
npm run typecheck           # Strict TypeScript (noUncheckedIndexedAccess) — 0 errors
npm run test                # 14 suites / 157 tests (unit, metamorphic MR1-MR5, 1,000-factory Monte Carlo, React UI)
npm run test:coverage       # V8 coverage report on engines, storage, and export
npm run build               # Production bundle check (dist/)
npm run verify:all          # typecheck + test + build
npm run test:e2e            # Smoke E2E across all 16 views, 3 pillars & 12-sheet .xlsx download
npm run test:e2e:scenarios  # 10 complete Use Cases (158 steps / 158 screenshots, 0 network calls, 0 errors)
npm run test:crash          # EV-Pack 400V scenario, 32 WCAG 2.2 AA sweeps (Light+Dark), GOMS-KLM/Fitts, XSS/Fuzz, 1500-obs Perf & Chaos Monkey
```

---

## Deep Documentation & Governance

- [**Méthodologie Qualité IHM & Crash-Test Industriel (FR)**](docs/METHODOLOGIE_QUALITE_IHM_ET_TESTS.md) — Normes ergonomiques (ISO 9241-110, ISO 25010, Bastien & Scapin, Nielsen, Shneiderman), WCAG 2.2 AA (32 balayages, 0 écart), GOMS-KLM/Fitts, matrice 10 Use Cases (158 étapes) et résultats du Crash-Test **EV-Pack Module 400V — Usine Lyon-Vénissieux**.
- [**Benchmark & Roadmap Kaizen (FR)**](docs/BENCHMARK_ET_ROADMAP.md) — Méthodologie de recherche documentaire, benchmark marché (AVIX, Timer Pro, TiCon, UMT Plus, Vision IA) et feuille de route RICE-Lean en 6 lots + unification `v1.2.0`.
- [**Mémoire Technique (FR)**](docs/MEMOIRE_TECHNIQUE.md) — Référentiel complet des équations, hypothèses industrielles, limites, architecture et protocole de validation (`LRT`, `N_req` Student, Outliers IQR/Grubbs, Basic MOST, Allure/PFD, Yamazumi Mixed-Model & RPW, SMED, Master PDCA Hub `evaluatePdcaPortfolio`, REBA/RULA, PERT/CPM, Spaghetti A\*, Mini-VSM, Capacitaire).
- [**Formulas & Lean Methodology (EN)**](docs/FORMULAS_AND_LEAN_METHODOLOGY.md) — Exact auditable mathematical formulas implemented in `src/engine/`.
- [**User Guide (EN)**](docs/USER_GUIDE.md) — Complete operational handbook for `1. Mesure` (Video, Live + Gantt, Layout), `2. Analyse` diagnostics (including SMED), and `3. PDCA` (Master ROI Hub, SOP/SWS, Exports/Diff).
- [**Architecture & Testing (EN)**](docs/ARCHITECTURE.md) — Codebase map, JSON sanitizer guarantees, 6-layer test strategy, and extension points.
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
