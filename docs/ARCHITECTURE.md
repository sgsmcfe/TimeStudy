# Architecture & Testing Guide

## 1. High-Level Design

TimeStudy (`v1.2.0`) is a **100% client-side** React 19 + TypeScript application bundled with Vite. All calculation engines are **stateless, deterministic pure functions** under `src/engine/`, strictly decoupled from React and DOM APIs so they execute under Node.js, fuzz-test cleanly with `fast-check`, and remain backward compatible with `SCHEMA_VERSION = 1`.

```
src/
├── types/domain.ts                  # Canonical Project schema (SCHEMA_VERSION = 1; SmedEffect, VsmEffect, PdcaSimLink)
├── data/
│   ├── defaults.ts                  # 8 TIMWOODS Mudas, 5 shift regimes, costing/governance defaults, emptyProject()
│   ├── demoProject.ts               # Deterministic seeded Demo A ("Assembly Line A", mulberry32) & re-exports
│   └── demoEvPack.ts                # Built-in Demo B ("EV-Pack Module 400V — Usine Lyon-Vénissieux", 19 ops / 11 PDCA)
├── engine/                          # Pure calculation modules (0 React/DOM dependencies)
│   ├── timeFormat.ts                # Safe math, s / cmin / TMU / mm:ss formatting, Basic MOST parser
│   ├── statistics.ts                # LRT (with MOST/manual n=0 fallback), ILO/Student N_req, Tukey IQR/Grubbs outliers, Rating/PFD overrides, Pareto, reusable declared Muda presets, maskedOnce propagation
│   ├── yamazumi.ts                  # Mixed-Model Yamazumi, Kaizen Muda-only %, Baton Zones, Shojinka DP, RPW + PERT (preserving Water Spider)
│   ├── gantt.ts                     # Observed Gantt + SWCT (PERT wait, WIP buffer lift, masked machine time, fractional 1/K masking, "__all" video stitching, operation grouping, untimed lanes)
│   ├── pert.ts                      # DAG cycle prevention, CPM passes (ES/EF/LS/LF/Slack), WIP buffer decoupling
│   ├── smed.ts                      # 4-stage SMED IED/OED (baseline + PDCA smedEffect), Pit-Crew Gantt, EPEI lot sizing, Financial ROI
│   ├── pdca.ts                      # Master PDCA ROI engine: evaluatePdcaAction (marginal delta) & evaluatePdcaPortfolio (zero-double-count consolidated totals)
│   ├── ergonomics.ts                # Deterministic REBA (1..15) & RULA (1..7) + time-weighted Yamazumi exposure
│   ├── studyDiff.ts                 # T0 vs T1 study comparator (8 KPIs incl. SMED downtime) & Kaizen realization %
│   ├── spaghetti.ts                 # Grid builder, 8-directional octile A* pathfinder, flow aggregation
│   ├── vsm.ts                       # Process boxes, Little's Law, PCE, PDCA vsmEffect WIP simulation, What-Ifs
│   ├── capacity.ts                  # Takt + 1×8..5×8 extrapolation + shift-modulated capacity
│   └── sanitizer.ts                 # Defensive JSON repair (idempotent round-trips, zero crashes)
├── storage/persistence.ts           # IndexedDB KV + File System Access debounced autosaver
├── export/
│   ├── excelExport.ts               # 12-sheet SheetJS (.xlsx) workbook generator (reconciled via evaluatePdcaPortfolio)
│   ├── matrixImport.ts              # Time study matrix (.xlsx / .csv) importer & template generator
│   └── imageExport.ts               # SVG → 2× white-background PNG + A3 landscape print helper
├── state/
│   ├── actions.ts                   # Pure project reducers, unified Time Study / SMED capture filters & CSV parser
│   ├── StudyStore.ts                # External store (useSyncExternalStore), 16 ViewIds / 3 PillarIds, standalone Live sessions, atomic stopCapture, 200-step undo/redo, PiP
│   └── StudyContext.tsx             # React context + media hooks
├── utils/
│   ├── mediaController.ts           # Unified <video>, virtual clock & Live Stopwatch playback controller
│   ├── videoSnapshot.ts             # Operation-aware capture (offscreen video seek, stage, shop-floor diagram) & photo upload scaling
│   └── privacyBlur.ts               # Client-side irreversible 14×14 px mosaic privacy pixelation
├── styles/                          # Kaizen A3 High-Contrast vanilla CSS (tokens.css WCAG AA/AAA light + deep sumi dark, app.css sans-serif, print.css A3)
└── components/
    ├── Icons.tsx                    # Zero-dependency 1.5px engineering SVG icon set & Kaizen A3 BrandMark
    ├── Sidebar.tsx, common.tsx
    ├── shared/                      # LayoutCanvas (shared by 1. Mesure Layout Editor and 2. Analyse Spaghetti Diagram)
    ├── phase1/                      # Phase1Workspace (Time Study & SMED focus), LiveStopwatchWorkspace (+ Live Multi-Track Gantt), LayoutEditorView, VideoPlayerPanel (+ dual compare), SyntheticStage, QuickCaptureBar, MultiTrackTimeline (+ ContextBar), SmartInspectorPanel
    └── phase2/                      # ExecutiveOverview, VariationsMudasView, GanttView, PertView, YamazumiView, SmedView, SpaghettiView, MiniVsmView, CapacityTaktView, PdcaView (Master PDCA & ROI Hub), StandardWorkSopView, MethodologySettingsView, ExportsReportView, charts, shared (+ PipVideoModal)
```

---

## 2. Persistence & Resilience

1. **Browser IndexedDB (`IdbKV`)**: Stores projects, active project ID, UI preferences (theme, layout, sidebar state), and the serialized `FileSystemDirectoryHandle`. Falls back to `MemoryKV` in headless or restricted environments.
2. **Local Folder Autosave (`FolderAutosaver`)**: Uses the File System Access API (`showDirectoryPicker`) on Chrome/Edge over `https://` or `localhost`. Writes are serialized sequentially and debounced (~800 ms) into `<sanitized-name>.timestudy.json`. Permission revocation or browser restart gracefully transitions status to `needs_permission` with a 1-click **Reconnect** action.
3. **Defensive JSON Sanitizer (`sanitizeProject`)**: Every imported or loaded JSON payload passes through `sanitizeProject()`:
   - Never throws on arbitrary or truncated JSON.
   - Deduplicates IDs, clamps negative/`NaN`/`Infinity` values, swaps inverted `startSec > endSec`, drops orphaned observations, cleans dangling foreign keys, normalizes layout blocks inside grid bounds, preserves omitted optional fields (`SCHEMA_VERSION = 1`), and returns structured `warnings[]`.

---

## 3. Six-Layer Verification Strategy

| Layer | File(s) | Scope |
|---|---|---|
| **1. Unit & Formula Tests** | `src/engine/__tests__/{statistics,capacity,pert,yamazumi_gantt,smed_roi,pdca_engine,ergonomics_diff,spaghetti_vsm}.test.ts` | Exact formula verification for LRT, MOST `n=0` baseline fallback, `N_req`, IQR/Grubbs outliers, per-op Rating/PFD, PERT/CPM, Mixed-Model & RPW Yamazumi (Water Spider & Monument preservation), 4-stage SMED & EPEI, Master PDCA Hub `evaluatePdcaPortfolio` / zero double counting, VSM `vsmEffect`, REBA/RULA exposure, 8-KPI Study Diff, A\* routing, Little's Law, and 5 shift regimes. |
| **2. Metamorphic & Monte Carlo Fuzzing** | `src/engine/__tests__/{metamorphic,robustness,audit_simulations}.test.ts` | Relational metamorphic invariants (`MR1`–`MR5`), `fast-check` property corruption tests against `sanitizeProject`, high-load stress tests, plus **1,000 random factories** Monte Carlo verification across **all pure engines** (finite outputs, Pareto conservation, `LBE ∈ [0, 100]`, `PCE ∈ [0, 100]`, `Slack ≥ 0`, non-negative distances). |
| **3. Export, Storage & React UI** | `src/export/__tests__/{export_storage,matrixImport}.test.ts`, `src/components/__tests__/workflows.test.tsx` | SheetJS `.xlsx` **12-sheet** round-trip, Excel/CSV matrix import, debounced `FolderAutosaver`, standalone zero-video Live Stopwatch + restored Live Multi-Track Gantt, `1. Mesure / 2. Analyse / 3. PDCA` pillar switcher, Phase 1 layouts/hotkeys/undo, unified Video/Live SMED capture, Layout Editor, SMED → PDCA decoupling, Master PDCA Hub, Demo A & Demo B switching, and all 16 views (**14** suites / **157** Vitest tests total). |
| **4. Smoke Browser E2E** | `scripts/e2e-verify.mjs` (`npm run test:e2e`) | Headless Chrome via `playwright-core` against `vite preview` verifying all **16 views** across 3 pillars, Layout→Spaghetti integration, Live Multi-Track Gantt, Master PDCA Hub, 12-sheet `.xlsx` download, dark mode, `1280×720` responsive layout, and **0 console/page errors**. |
| **5. 10-Use-Case E2E Simulation** | `scripts/e2e-scenarios.mjs` (`npm run test:e2e:scenarios`) | **10 complete workflows (`UC01`–`UC10`) / 158 steps / 158 PNG screenshots**, validating WebM upload, zero-video Live Stopwatch, Layout→Spaghetti A\*, Video+Live SMED→PDCA, Mixed-Model/RPW/Water Spider/Baton/Shojinka, PERT/VSM, REBA/SOP Privacy Blur, Capacity/PDCA ROI, 12-sheet Excel binary verification, IndexedDB reload persistence, and 0 external requests. |
| **6. Industrial HMI Crash-Test & Ergonomics Audit** | `scripts/e2e-hmi-crash-test.mjs` (`npm run test:crash`) | Realistic industrial scenario (**EV-Pack Module 400V — Usine Lyon-Vénissieux**, 19 ops / 11 PDCA actions across 8 sources / `78,033 EUR/yr` ROI), **32 WCAG 2.2 AA sweeps** (Light + Dark × 16 views: `0` contrast, ARIA, target-size, or overflow violations), empirical **GOMS-KLM & Fitts's Law** benchmark, XSS/corrupted-JSON adversarial test, **100-op / 1,500-obs** latency stress test (max `818 ms`), and 80-action deterministic Chaos Monkey. See [`METHODOLOGIE_QUALITE_IHM_ET_TESTS.md`](METHODOLOGIE_QUALITE_IHM_ET_TESTS.md). |

---

## 4. Schema Extension Principles & Governance

- **`SCHEMA_VERSION = 1` compatibility**: Domain capabilities (`ProductVariant`, `OperationSopStep`, `ErgoAssessment`, `CostingConfig`, `StudyGovernance`, `SmedEffect`, `VsmEffect`, `PdcaSimLink`, SMED tags, `fixedStation`) are stored as optional properties on `Project` / `Operation` / `PdcaAction` so legacy files sanitize identically with zero migration friction.
- **Mandatory Sync Policy**: As documented in [`AGENTS.md`](../AGENTS.md), [`.agents/rules/always-sync-docs-and-github.md`](../.agents/rules/always-sync-docs-and-github.md), and [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md), every modification must keep `README.md`, `docs/*`, automated tests, and the GitHub repository (`main` + CI + GitHub Pages) synchronized.
