# Architecture & Testing Guide

## 1. High-Level Design

TimeStudy is a pure client-side React 19 + TypeScript application bundled with Vite. All calculation engines are **stateless, deterministic pure functions** under `src/engine/`, decoupled from React and DOM APIs so they can be verified under Node.js, fuzz-tested with `fast-check`, and reused in future versions.

```
src/
├── types/domain.ts              # Canonical Project schema (SCHEMA_VERSION = 1)
├── data/
│   ├── defaults.ts              # 8 TIMWOODS Mudas, 5 shift regimes, emptyProject()
│   └── demoProject.ts           # Deterministic seeded demo (mulberry32)
├── engine/                      # 100% pure calculation modules (~99.8% line coverage)
│   ├── timeFormat.ts            # Safe math, s / cmin / mm:ss formatting
│   ├── statistics.ts            # LRT, dispersion, Muda Pareto, off-cycle amortization
│   ├── yamazumi.ts              # Operator/Station Yamazumi + Kaizen Future State
│   ├── gantt.ts                 # Observed Gantt + SWCT (masked machine time)
│   ├── spaghetti.ts             # Grid builder, A* octile pathfinder, flow aggregation
│   ├── vsm.ts                   # Process boxes, Little's Law, PCE, What-Ifs
│   ├── capacity.ts              # Takt + 1×8..5×8 shift capacity extrapolation
│   └── sanitizer.ts             # Defensive JSON repair for any corrupted/partial input
├── storage/persistence.ts       # IndexedDB KV + File System Access debounced autosaver
├── export/
│   ├── excelExport.ts           # 9-sheet SheetJS (.xlsx) generator
│   └── imageExport.ts           # SVG → 2× white-background PNG + print helper
├── state/
│   ├── actions.ts               # Pure project reducers & CSV parser
│   ├── StudyStore.ts            # External store (useSyncExternalStore), 200-step undo/redo
│   └── StudyContext.tsx         # React context + media hooks
├── utils/mediaController.ts     # Unified <video> + virtual-clock playback controller
├── styles/                      # Structured vanilla CSS (tokens, app, A3 print)
└── components/
    ├── Sidebar.tsx, common.tsx
    ├── phase1/                  # VideoPlayerPanel, SyntheticStage, MultiTrackTimeline, SmartInspectorPanel, Phase1Workspace
    └── phase2/                  # ExecutiveOverview, VariationsMudasView, GanttView, YamazumiView, SpaghettiView, MiniVsmView, CapacityTaktView, ExportsReportView, charts, PipVideoModal
```

---

## 2. Persistence & Resilience

1. **Browser IndexedDB (`IdbKV`)**: Stores projects, active project ID, UI preferences (theme, layout, sidebar state), and the serialized `FileSystemDirectoryHandle`. Falls back to `MemoryKV` in headless or restricted environments.
2. **Local Folder Autosave (`FolderAutosaver`)**: Uses the File System Access API (`showDirectoryPicker`) on Chrome/Edge over `https://` or `localhost`. Writes are serialized sequentially and debounced (~800 ms) into `<sanitized-name>.timestudy.json`. Permission revocation or browser restart gracefully transitions status to `needs_permission` with a 1-click **Reconnect** action.
3. **Defensive JSON Sanitizer (`sanitizeProject`)**: Every imported or loaded JSON payload passes through `sanitizeProject()`:
   - Never throws on arbitrary or truncated JSON.
   - Deduplicates IDs, clamps negative/NaN/Infinity values, swaps inverted `startSec > endSec`, drops orphaned observations, cleans dangling foreign keys, normalizes layout blocks inside grid bounds, and returns structured `warnings[]`.

---

## 3. Five-Layer Verification Strategy

| Layer | File(s) | Scope |
|---|---|---|
| **1. Unit & Formula Tests** | `src/engine/__tests__/{statistics,capacity,yamazumi_gantt,spaghetti_vsm}.test.ts` | Exact formula verification for LRT, batch/off-cycle amortization, Yamazumi KPIs, Gantt packing, A\* obstacle routing, Little's Law, and 5 shift regimes. |
| **2. Pathological Edge Cases & Fuzzing** | `src/engine/__tests__/robustness.test.ts` | Empty studies, zero-length/inverted captures, `NaN`/`Infinity`, sealed A\* obstacles, 0% OEE, plus `fast-check` arbitrary JSON & random field corruption against `sanitizeProject`. |
| **3. Monte Carlo Shopfloor Simulation** | `src/engine/__tests__/robustness.test.ts` | Generates **1,000 random factories** (varied operators, stations, locations, off-cycle frequencies, buffers, obstacles) and asserts every Lean invariant (finite outputs, Muda Pareto conservation, LBE ∈ [0, 100], PCE ∈ [0, 100], headcount ≥ 0, non-negative distances). |
| **4. Export, Storage & React Workflows** | `src/export/__tests__/export_storage.test.ts`, `src/components/__tests__/workflows.test.tsx` | SheetJS `.xlsx` 9-sheet round-trip, debounced `FolderAutosaver`, Phase 1 layouts/capture/hotkeys/undo, Phase 2 navigation, PiP Muda tagging, Yamazumi Water Spider, Spaghetti/VSM/Capacity edits. |
| **5. Real Browser E2E** | `scripts/e2e-verify.mjs` | Headless Chrome via `playwright-core` against the production Vite build (`vite preview`), verifying all 10 end-to-end flows, `.xlsx` download size, dark mode, responsive viewport (1280×720), and **0 `console.error` / `pageerror`**. |

---

## 4. V2 Extension Points

The domain model (`src/types/domain.ts`) and pure engines were deliberately structured for V2 expansion without breaking `schemaVersion: 1` files:
- **Spaghetti V2**: `ShopfloorLayout` already supports arbitrary grid sizes, floor-plan background images with scale/offset, and `accessSide` per block — ready for multi-zone/multi-floor routing, heatmaps, and layout what-if comparison.
- **Full VSM V2**: `WipBuffer` includes `fromStationId`, `toStationId`, `transferBatchSize`, and `locationId` — ready for supplier/customer icons, information-flow arrows, supermarket/kanban signals, and pacemaker loops.
- **Multi-study / Team Collaboration**: Pure JSON format with deterministic sanitization enables Git versioning or diffing of `.timestudy.json` files.
