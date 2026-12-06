# Architecture & Testing Guide

## 1. High-Level Design

TimeStudy (`v1.1.0`) is a **100% client-side** React 19 + TypeScript application bundled with Vite. All calculation engines are **stateless, deterministic pure functions** under `src/engine/`, strictly decoupled from React and DOM APIs so they execute under Node.js, fuzz-test cleanly with `fast-check`, and remain backward compatible with `SCHEMA_VERSION = 1`.

```
src/
├── types/domain.ts                  # Canonical Project schema (SCHEMA_VERSION = 1)
├── data/
│   ├── defaults.ts                  # 8 TIMWOODS Mudas, 5 shift regimes, costing/governance defaults, emptyProject()
│   └── demoProject.ts               # Deterministic seeded demo (mulberry32)
├── engine/                          # Pure calculation modules (0 React/DOM dependencies)
│   ├── timeFormat.ts                # Safe math, s / cmin / TMU / mm:ss formatting, Basic MOST parser
│   ├── statistics.ts                # LRT (with MOST/manual n=0 fallback), ILO/Student N_req, Tukey IQR/Grubbs outliers, Rating/PFD overrides, Pareto
│   ├── yamazumi.ts                  # Mixed-Model Yamazumi, Kaizen Muda-only %, Baton Zones, Shojinka DP, RPW + PERT (preserving Water Spider)
│   ├── gantt.ts                     # Observed Gantt + SWCT (PERT wait, WIP buffer lift, masked machine time)
│   ├── pert.ts                      # DAG cycle prevention, CPM passes (ES/EF/LS/LF/Slack), WIP buffer decoupling
│   ├── smed.ts                      # 4-stage SMED IED/OED, multi-crew Pit-Crew Gantt, EPEI lot sizing, Financial ROI
│   ├── ergonomics.ts                # Deterministic REBA (1..15) & RULA (1..7) + time-weighted Yamazumi exposure
│   ├── studyDiff.ts                 # T0 vs T1 study comparator & Kaizen realization %
│   ├── spaghetti.ts                 # Grid builder, 8-directional octile A* pathfinder, flow aggregation
│   ├── vsm.ts                       # Process boxes, Little's Law, PCE, What-Ifs
│   ├── capacity.ts                  # Takt + 1×8..5×8 extrapolation + shift-modulated capacity
│   └── sanitizer.ts                 # Defensive JSON repair (idempotent round-trips, zero crashes)
├── storage/persistence.ts           # IndexedDB KV + File System Access debounced autosaver
├── export/
│   ├── excelExport.ts               # 12-sheet SheetJS (.xlsx) workbook generator
│   ├── matrixImport.ts              # Time study matrix (.xlsx / .csv) importer & template generator
│   └── imageExport.ts               # SVG → 2× white-background PNG + A3 landscape print helper
├── state/
│   ├── actions.ts                   # Pure project reducers & CSV parser
│   ├── StudyStore.ts                # External store (useSyncExternalStore), 15 ViewIds / 3 PillarIds, standalone Live sessions, 200-step undo/redo, PiP
│   └── StudyContext.tsx             # React context + media hooks
├── utils/
│   ├── mediaController.ts           # Unified <video>, virtual clock & Live Stopwatch playback controller
│   ├── videoSnapshot.ts             # Operation-aware capture (offscreen video seek, stage, shop-floor diagram) & photo upload scaling
│   └── privacyBlur.ts               # Client-side irreversible 14×14 px mosaic privacy pixelation
├── styles/                          # Kaizen A3 High-Contrast vanilla CSS (tokens.css WCAG AA/AAA light + deep sumi dark, app.css sans-serif, print.css A3)
└── components/
    ├── Icons.tsx                    # Zero-dependency 1.5px engineering SVG icon set & Kaizen A3 BrandMark
    ├── Sidebar.tsx, common.tsx
    ├── phase1/                      # Phase1Workspace, LiveStopwatchWorkspace, VideoPlayerPanel (+ dual compare), SyntheticStage, QuickCaptureBar, MultiTrackTimeline (+ ContextBar), SmartInspectorPanel
    └── phase2/                      # ExecutiveOverview, VariationsMudasView, GanttView, PertView, YamazumiView, StandardWorkSopView, SmedView, SpaghettiView, MiniVsmView, CapacityTaktView, PdcaView, MethodologySettingsView, ExportsReportView, charts, shared (+ PipVideoModal)
```

---

## 2. Persistence & Resilience

1. **Browser IndexedDB (`IdbKV`)**: Stores projects, active project ID, UI preferences (theme, layout, sidebar state), and the serialized `FileSystemDirectoryHandle`. Falls back to `MemoryKV` in headless or restricted environments.
2. **Local Folder Autosave (`FolderAutosaver`)**: Uses the File System Access API (`showDirectoryPicker`) on Chrome/Edge over `https://` or `localhost`. Writes are serialized sequentially and debounced (~800 ms) into `<sanitized-name>.timestudy.json`. Permission revocation or browser restart gracefully transitions status to `needs_permission` with a 1-click **Reconnect** action.
3. **Defensive JSON Sanitizer (`sanitizeProject`)**: Every imported or loaded JSON payload passes through `sanitizeProject()`:
   - Never throws on arbitrary or truncated JSON.
   - Deduplicates IDs, clamps negative/`NaN`/`Infinity` values, swaps inverted `startSec > endSec`, drops orphaned observations, cleans dangling foreign keys, normalizes layout blocks inside grid bounds, preserves omitted optional v1.1 fields for exact backward compatibility, and returns structured `warnings[]`.

---

## 3. Five-Layer Verification Strategy

| Layer | File(s) | Scope |
|---|---|---|
| **1. Unit & Formula Tests** | `src/engine/__tests__/{statistics,capacity,pert,yamazumi_gantt,smed_roi,ergonomics_diff,spaghetti_vsm}.test.ts` | Exact formula verification for LRT, MOST `n=0` baseline fallback, `N_req`, IQR/Grubbs outliers, per-op Rating/PFD, PERT/CPM, Mixed-Model & RPW Yamazumi (Water Spider & Monument preservation), 4-stage SMED & ROI, REBA/RULA exposure, Study Diff, A\* routing, Little's Law, and 5 shift regimes. |
| **2. Edge Cases & Fuzzing** | `src/engine/__tests__/robustness.test.ts`, `audit_simulations.test.ts` | Empty studies, zero-length/inverted captures, `NaN`/`Infinity`, sealed A\* obstacles, 0% OEE, PERT loop corruption, high-load 500+/1,000-obs stress, plus `fast-check` arbitrary JSON & random field corruption against `sanitizeProject`. |
| **3. Monte Carlo Simulation** | `src/engine/__tests__/robustness.test.ts` | Generates **1,000 random factories** and runs **all pure engines** (including `computeSmed`, `computeKaizenRoi`, `computeYamazumiErgo`, and `autoBalanceRpw`), asserting finite outputs, Muda Pareto conservation, `LBE ∈ [0, 100]`, `PCE ∈ [0, 100]`, `Slack ≥ 0`, and non-negative distances. |
| **4. Export, Storage & React UI** | `src/export/__tests__/{export_storage,matrixImport}.test.ts`, `src/components/__tests__/workflows.test.tsx` | SheetJS `.xlsx` **12-sheet** round-trip, Excel/CSV matrix import, debounced `FolderAutosaver`, standalone zero-video Live Stopwatch, `Mesure / Analyse / PDCA` pillar switcher, Phase 1 layouts/hotkeys/undo, all 15 views, PiP tagging (video & live), SOP snapshot/upload/drag-blur/callouts, SMED template/EPEI, Yamazumi RPW + REBA presets, and Study Diff (`12` suites / `144` tests total). |
| **5. Real Browser E2E** | `scripts/e2e-verify.mjs` | Headless Chrome via `playwright-core` against the production Vite build (`vite preview`), verifying **16 end-to-end flows** across all 15 views and 3 pillars, `.xlsx` download, dark mode, responsive `1280×720` viewport, and **0 `console.error` / `pageerror`**. |

---

## 4. Schema Extension Principles & Governance

- **`SCHEMA_VERSION = 1` compatibility**: New domain capabilities (`ProductVariant`, `OperationSopStep`, `ErgoAssessment`, `CostingConfig`, `StudyGovernance`, SMED tags, `fixedStation`) are stored as optional properties on `Project` / `Operation` so legacy files sanitize identically with zero migration friction.
- **Mandatory Sync Policy**: As documented in [`AGENTS.md`](../AGENTS.md), [`.agents/rules/always-sync-docs-and-github.md`](../.agents/rules/always-sync-docs-and-github.md), and [`.github/PULL_REQUEST_TEMPLATE.md`](../.github/PULL_REQUEST_TEMPLATE.md), every modification must keep `README.md`, `docs/*`, automated tests, and the GitHub repository (`main` + CI + GitHub Pages) synchronized.
