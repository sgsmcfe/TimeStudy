import type { MudaTag, Project, ShiftRegime, TaktConfig, LrtConfig, KaizenState, ShopfloorLayout, MethodologyConfig } from '../types/domain';
import { SCHEMA_VERSION } from '../types/domain';

export const BUILTIN_MUDA: MudaTag[] = [
  { id: 'muda-transport', name: 'Transport', color: '#0369a1', builtin: true },
  { id: 'muda-inventory', name: 'Inventory', color: '#b45309', builtin: true },
  { id: 'muda-motion', name: 'Motion', color: '#cf221c', builtin: true },
  { id: 'muda-waiting', name: 'Waiting', color: '#6d28d9', builtin: true },
  { id: 'muda-overproduction', name: 'Overproduction', color: '#0f766e', builtin: true },
  { id: 'muda-overprocessing', name: 'Over-processing', color: '#4d7c0f', builtin: true },
  { id: 'muda-defects', name: 'Defects / Rework', color: '#b91c1c', builtin: true },
  { id: 'muda-talent', name: 'Non-Utilized Talent / Search', color: '#475569', builtin: true },
];

export const DEFAULT_REGIMES: ShiftRegime[] = [
  { id: '1x8', label: '1×8 (5d)', shiftsPerWeek: 5, daysPerWeek: 5 },
  { id: '2x8', label: '2×8 (5d)', shiftsPerWeek: 10, daysPerWeek: 5 },
  { id: '3x8_5d', label: '3×8 (5d)', shiftsPerWeek: 15, daysPerWeek: 5 },
  { id: '4x8', label: '4×8 (6d)', shiftsPerWeek: 18, daysPerWeek: 6 },
  { id: '5x8', label: '5×8 (7d 24/7)', shiftsPerWeek: 21, daysPerWeek: 7 },
];

export const defaultTakt = (): TaktConfig => ({
  mode: 'direct', taktSeconds: 25, shiftGrossMin: 480, plannedBreaksMin: 30, oeePct: 85,
  demandPeriod: 'week', customerDemand: 12500, activeRegime: '3x8_5d', workingWeeksPerYear: 47,
  regimes: DEFAULT_REGIMES.map(r => ({ ...r })), targetCyclePct: 85,
});
export const defaultLrt = (): LrtConfig => ({ tolerancePct: 5, toleranceSec: 0.3, minRepeats: 2, variationThresholdPct: 15 });
export const defaultMethodology = (): MethodologyConfig => ({
  referenceBasis: 'lrt',
  performanceRatingPct: 100,
  pfdAllowancePct: 0,
  capacityMeetsPct: 90,
  capacityNearPct: 100,
  cvWarningPct: 15,
  walkingSpeedMps: 1.2,
  vsmDefaultPace: 'takt',
  confidenceLevelPct: 95,
  targetPrecisionPct: 5,
});
export const defaultCosting = () => ({
  currency: 'EUR',
  laborRatePerHour: 35,
  machineDowntimeRatePerHour: 120,
  changeoversPerWeek: 5,
});
export const defaultGovernance = () => ({
  status: 'draft' as const,
  version: '1.0',
  author: '',
  reviewer: '',
  effectiveDate: '',
});
export const defaultKaizen = (): KaizenState => ({ active: false, moves: {}, virtualBars: [], eliminateMuda: false, eliminateVariation: false, targetTimes: {} });
export const defaultLayout = (): ShopfloorLayout => ({ unitSystem: 'metric_25cm', gridCols: 60, gridRows: 40, blocks: [] });

let counter = 0;
export const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function emptyProject(name = 'New Study'): Project {
  return {
    id: uid('prj'), name, description: '', schemaVersion: SCHEMA_VERSION,
    videos: [], stations: [], locations: [], operators: [], operations: [], observations: [], buffers: [],
    mudaTags: BUILTIN_MUDA.map(m => ({ ...m })), layout: defaultLayout(), takt: defaultTakt(), lrt: defaultLrt(),
    methodology: defaultMethodology(),
    timeUnit: 'sec', kaizen: defaultKaizen(), updatedAt: Date.now(),
  };
}
