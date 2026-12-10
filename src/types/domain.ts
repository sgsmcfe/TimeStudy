export type Category = 'VA' | 'NNVA' | 'MUDA' | 'MACHINE';
export type BatchMode = 'one_piece' | 'batch' | 'periodic';
export type Scope = 'cyclic' | 'off_cycle';
export type FrequencyMode = 'every_x_pieces' | 'per_time_interval' | 'per_changeover';
export type TimeUnit = 'sec' | 'cmin' | 'tmu' | 'mmss';
export type UnitSystem = 'metric_25cm' | 'imperial_1ft';
export type RegimeId = '1x8' | '2x8' | '3x8_5d' | '4x8' | '5x8';
export type LocationKind = 'rack' | 'tool_board' | 'buffer' | 'qc' | 'scrap' | 'supermarket' | 'printer' | 'other';
export type AccessSide = 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface VideoAsset {
  id: string; name: string; durationSec: number; fileName: string; isSyntheticDemo: boolean;
  /** True when created as a live stopwatch session without an attached video file. */
  isLiveStopwatch?: boolean;
}
export interface Station {
  id: string; name: string; code: string; color: string; order: number;
  /** Optional list of eligible operator IDs (>= 2 = Shared / Baton Zone where whoever has free time performs the tasks). */
  sharedOperatorIds?: string[];
}
export interface Location { id: string; name: string; code: string; kind: LocationKind; isOffProcess: boolean; color: string; }
export interface Operator { id: string; name: string; code: string; color: string; role: 'line' | 'support'; defaultStationId?: string; }
export interface MudaTag { id: string; name: string; color: string; builtin: boolean; }

export interface FrequencyConfig {
  mode: FrequencyMode;
  piecesInterval: number;
  timeIntervalSec: number;
  manualDurationSec?: number;
  originStationId?: string;
}

export interface SopAnnotation {
  id: string;
  kind: 'arrow' | 'box' | 'badge';
  x: number;
  y: number;
  w?: number;
  h?: number;
  text?: string;
  color?: string;
}

export interface OperationSopStep {
  keyPoints?: string;
  reasons?: string;
  safetyNotes?: string;
  qualityCheck?: string;
  toolsAndParts?: string;
  snapshotDataUrl?: string;
  snapshotTimeSec?: number;
  facesBlurred?: boolean;
  annotations?: SopAnnotation[];
}

export interface ErgoAssessment {
  neck: number;
  trunk: number;
  legs: number;
  force: number;
  upperArm: number;
  lowerArm: number;
  wrist: number;
  coupling: number;
  activity: number;
  postureTimeSec?: number;
  note?: string;
}

export interface Operation {
  id: string; sequenceOrder: number; name: string; code: string;
  scope: Scope; category: Category;
  defaultStationId?: string; defaultOperatorId?: string; defaultLocationId?: string;
  batchMode: BatchMode; defaultBatchSize: number;
  frequencyConfig?: FrequencyConfig;
  defaultMudaTagIds: string[]; kaizenNote: string; manualLrtOverrideSec?: number;
  /** Optional machine operation ID during which this manual operation runs in masked time. */
  maskedByMachineOpId?: string;
  /** Fraction (0..1] of this operation performed in parallel / masked behind machine time (default 1 = 100%, or derived from maskedEveryK). */
  maskedFrequencyRatio?: number;
  /** Periodic masking interval: masked 1 time every K cycles (e.g., 5 => once per 5 parts, ratio = 1/5). */
  maskedEveryK?: number;
  /** PERT precedence constraints: IDs of cyclic operations that must finish before this operation can start. */
  predecessorIds?: string[];
  /** Per-operation Performance Rating % override (manual ops only). */
  ratingPctOverride?: number;
  /** Per-operation PFD allowance % override (manual ops only). */
  pfdPctOverride?: number;
  /** Optional Basic MOST sequence formula (e.g. "A1 B0 G1 A1 B0 P3 A0"). */
  mostCode?: string;
  /** Anchor operation to its default station/operator during RPW auto-balancing (monument equipment). */
  fixedStation?: boolean;
  /** SMED classification for changeover operations. */
  smedType?: 'internal' | 'external';
  /** SMED crew assignment (1-based index: Crew 1, Crew 2...). */
  smedCrewIndex?: number;
  /** Standard Work Instruction (TWI SOP) step details and video snapshot. */
  sop?: OperationSopStep;
  /** Ergonomic posture & load assessment (REBA/RULA inputs). */
  ergo?: ErgoAssessment;
}

export interface Observation {
  id: string; videoId: string; operationId: string;
  stationId?: string; locationId?: string; operatorId: string;
  startSec: number; endSec: number;
  batchMode: BatchMode; batchSize: number;
  mudaTagIds: string[];
  /** Optional real Muda duration (in raw seconds) per tagged mudaId for this observation. */
  mudaDurations?: Record<string, number>;
  /** Marks this single observation as performed in masked time behind a machine without converting the whole operation. */
  maskedOnce?: boolean;
  /** Optional machine operation ID behind which this single observation was masked. */
  maskedByMachineOpId?: string;
  /** Links multiple non-contiguous time segments that belong to the same execution of an operation. */
  segmentGroupId?: string;
  kaizenNote: string; excluded: boolean; cycleIndex?: number;
}

export interface WipBuffer {
  id: string; name: string; afterOperationId?: string; fromStationId?: string; toStationId?: string;
  wipMin: number; wipAvg: number; wipMax: number; maxCapacity: number; transferBatchSize: number;
  locationId?: string; note: string;
}

export interface LayoutBlock {
  id: string; type: 'station' | 'location' | 'obstacle'; refId?: string; label: string;
  x: number; y: number; width: number; height: number; accessSide: AccessSide; color: string;
}
export interface ShopfloorLayout {
  unitSystem: UnitSystem; gridCols: number; gridRows: number; blocks: LayoutBlock[];
  backgroundImage?: { dataUrl: string; opacity: number; scale: number; offsetX: number; offsetY: number };
}

export interface ShiftRegime { id: RegimeId; label: string; shiftsPerWeek: number; daysPerWeek: number; }
export interface TaktConfig {
  mode: 'direct' | 'calculated';
  taktSeconds: number;
  shiftGrossMin: number; plannedBreaksMin: number; oeePct: number;
  demandPeriod: 'shift' | 'day' | 'week' | 'year';
  customerDemand: number; activeRegime: RegimeId; workingWeeksPerYear: number;
  regimes: ShiftRegime[]; targetCyclePct: number;
}
export interface LrtConfig { tolerancePct: number; toleranceSec: number; minRepeats: number; variationThresholdPct: number; }

export type PdcaPhase = 'P' | 'D' | 'C' | 'A';
export type PdcaSource = 'muda' | 'yamazumi' | 'gantt' | 'pert' | 'spaghetti' | 'vsm' | 'capacity' | 'smed' | 'ergo' | 'sop' | 'layout' | 'general';
export interface PdcaSmedEffect {
  kind: 'externalize' | 'parallelize' | 'streamline';
  targetCrewIndex?: number;
}
export interface PdcaVsmEffect {
  bufferId: string;
  targetWipAvg: number;
}
export interface PdcaSimLink {
  kind: 'op_reduction' | 'muda_pct' | 'smed' | 'vsm_wip' | 'station_parallel' | 'op_split' | 'walking' | 'ergo' | 'capacity';
  refId?: string;
  meta?: string;
}
export interface PdcaAction {
  id: string;
  title: string;
  phase: PdcaPhase;
  source?: PdcaSource;
  owner: string;
  dueDate: string;
  operationIds: string[];
  mudaTagId?: string;
  reductionMode: 'sec' | 'pct';
  reductionValue: number;
  enabled: boolean;
  note: string;
  /** Optional one-off implementation CapEx for ROI / payback calculation. */
  capexCost?: number;
  /** Optional SMED simulation transformation driven by this PDCA card. */
  smedEffect?: PdcaSmedEffect;
  /** Optional Mini-VSM WIP buffer reduction target driven by this PDCA card. */
  vsmEffect?: PdcaVsmEffect;
  /** Optional structured link back to the originating simulation action/parameter. */
  simLink?: PdcaSimLink;
}
export interface KaizenSplit {
  /** Custom name for the first sub-task (remains on primary bar). */
  part1Name?: string;
  /** Custom name for the second sub-task (moved to targetBar). */
  part2Name?: string;
  targetBar: string;
  /** Percentage (1..99) of this operation assigned to part 2 (targetBar). */
  secondPct: number;
}

export interface StaffingScenario {
  id: string;
  name: string;
  operatorCount: number;
  /** Target takt time (s) for this flexible staffing scenario. */
  taktSeconds: number;
  /** operationId -> scenario bar key ('sc-op-1', 'sc-op-2', ...) */
  moves: Record<string, string>;
  /** Optional operation splits within this scenario */
  splits?: Record<string, KaizenSplit>;
}

export interface KaizenMaskedOverride {
  machineOpId: string;
  /** Parallel frequency ratio in [0, 1] (e.g. 0.5 = 1 out of 2 cycles). */
  ratio: number;
  everyK?: number;
}

export interface KaizenState {
  active: boolean;
  /** operationId -> new bar key (operatorId or stationId depending on view) */
  moves: Record<string, string>;
  virtualBars: { id: string; name: string }[];
  eliminateMuda: boolean;
  eliminateVariation: boolean;
  targetTimes: Record<string, number>;
  /** operationId -> percentage reduction (0..100) applied strictly to the Muda/NVA portion of the operation */
  reductionPct?: Record<string, number>;
  /** mudaTagId -> percentage reduction (0..100) applied in simulation across observations tagged with this Muda */
  mudaReductionPct?: Record<string, number>;
  /** operationId -> split into 2 named sub-tasks with custom distribution */
  splits?: Record<string, KaizenSplit>;
  /** stationId -> number of parallel identical stations (>= 1, linked operations) */
  stationParallel?: Record<string, number>;
  /** operationId -> simulation-only occasional parallel-with-machine override (null removes baseline masking in sim) */
  maskedOverrides?: Record<string, KaizenMaskedOverride | null>;
  /** Interactive PDCA actions linked to operations / Muda tags */
  pdca?: PdcaAction[];
  /** Flexible staffing scenarios (Shojinka: 1, 2, 3... N operators) */
  scenarios?: StaffingScenario[];
  activeScenarioId?: string;
  /** regimeId -> array of scenarioIds (or '__current' / '__future') per shift of the day (e.g. [Morning, Afternoon, Night]) */
  shiftScenarios?: Partial<Record<RegimeId, string[]>>;
}

export type ReferenceTimeBasis = 'lrt' | 'mean' | 'median' | 'min';

export interface MethodologyConfig {
  /** Default reference time basis used across Overview, Yamazumi, Gantt, VSM & Capacity. Default: 'lrt'. */
  referenceBasis: ReferenceTimeBasis;
  /** Performance rating % applied to manual operations (100 = normal pace; never applied to MACHINE). Default: 100. */
  performanceRatingPct: number;
  /** Personal, Fatigue & Delay (PFD) allowance % applied to manual operations (0 = raw measured; never applied to MACHINE). Default: 0. */
  pfdAllowancePct: number;
  /** Capacity utilization % threshold up to which a shift regime meets demand (green). Default: 90. */
  capacityMeetsPct: number;
  /** Capacity utilization % threshold up to which a shift regime is near limit (amber); above is over capacity (red). Default: 100. */
  capacityNearPct: number;
  /** Coefficient of Variation (CV %) threshold above which an operation is flagged as unstable/high-variation. Default: 15. */
  cvWarningPct: number;
  /** Operator walking speed in m/s used to convert Spaghetti walking distance into walking time. Default: 1.2. */
  walkingSpeedMps: number;
  /** Default VSM pace basis ('takt' | 'bottleneck'). Default: 'takt'. */
  vsmDefaultPace: 'takt' | 'bottleneck';
  /** Statistical confidence level for ILO/Student required sample size (90 | 95 | 99). Default: 95. */
  confidenceLevelPct?: 90 | 95 | 99;
  /** Target relative precision ±% for ILO/Student sample size check. Default: 5. */
  targetPrecisionPct?: number;
}

export interface StudyGovernance {
  status: 'draft' | 'reviewed' | 'approved';
  version: string;
  author: string;
  reviewer: string;
  effectiveDate: string;
}

export interface CostingConfig {
  currency: string;
  laborRatePerHour: number;
  machineDowntimeRatePerHour?: number;
  changeoversPerWeek?: number;
}

export interface ProductVariant {
  id: string;
  name: string;
  code: string;
  mixPct: number;
  /** operationId -> multiplier (0 = absent on this variant, 1 = baseline, >1 = heavier option) */
  opMultipliers?: Record<string, number>;
}

export interface Project {
  id: string; name: string; description: string; schemaVersion: number;
  videos: VideoAsset[]; stations: Station[]; locations: Location[]; operators: Operator[];
  operations: Operation[]; observations: Observation[]; buffers: WipBuffer[]; mudaTags: MudaTag[];
  layout: ShopfloorLayout; takt: TaktConfig; lrt: LrtConfig; methodology?: MethodologyConfig;
  governance?: StudyGovernance;
  costing?: CostingConfig;
  variants?: ProductVariant[];
  timeUnit: TimeUnit; kaizen: KaizenState;
  updatedAt: number;
}

export const SCHEMA_VERSION = 1;
