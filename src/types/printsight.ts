export type NavTabId = 'fleet' | 'preflight' | 'nesting' | 'materials';

export type SampleModelId = 'bracket' | 'enclosure' | 'impeller' | 'manifold';

export type MaterialProcess = 'MJF' | 'FDM';

export type RiskSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export type PartQueueStatus = 'Optimized' | 'Pending Review' | 'Dispatched';

export type PrinterStatus = 'Online' | 'Printing' | 'Thermal Drift' | 'Cooling';

export interface MaterialProfile {
  id: string;
  name: string;
  shortName: string;
  vendor: string;
  process: MaterialProcess;
  overhangThresholdDeg: number;
  supportsRequired: boolean;
  minWallMm: number;
  densityGPerCm3: number;
  costPerKgUsd: number;
  tensileStrengthMpa: number;
  heatDeflectionC: number;
  buildChamberTempC: number;
  reclaimableRatioPct: number;
  summary: string;
  ruleSummary: string;
}

export interface PowderBatch {
  id: string;
  materialName: string;
  reclaimCycles: number;
  reclaimedPct: number;
  virginPct: number;
  remainingKg: number;
  tensileMpa: number;
  status: 'Certified' | 'Blend Recommended' | 'Fresh Lot';
  printerAssigned: string;
}

export interface OrientationEuler {
  x: number;
  y: number;
  z: number;
}

export interface DimensionsMm {
  x: number;
  y: number;
  z: number;
}

export interface OrientationMetrics {
  overhangRatio: number;
  overhangAreaMm2: number;
  totalAreaMm2: number;
  overhangFaceCount: number;
  totalFaceCount: number;
  bedContactAreaMm2: number;
  estimatedSupportGrams: number;
  estimatedCostUsd: number;
  estimatedPrintTimeMin: number;
  thinWallRiskScore: number;
  boundingBox: DimensionsMm;
  fitsBuildVolume: boolean;
  severity: RiskSeverity;
}

export interface OrientationCandidate {
  id: string;
  label: string;
  euler: OrientationEuler;
  metrics: OrientationMetrics;
}

export interface StlAnalysisResult {
  fileName: string;
  fileSizeBytes: number;
  triangleCount: number;
  volumeCm3: number;
  materialId: string;
  overhangThresholdDeg: number;
  original: OrientationMetrics;
  recommended: OrientationCandidate;
  candidates: OrientationCandidate[];
  supportReductionPct: number;
  wasteSavedGrams: number;
  costSavedUsd: number;
  recommendedActionLabel: string;
  explanationHeadline: string;
  explanationDetail: string;
  geometryMathSteps: string[];
  analyzedAtMs: number;
}

export interface PartQueueItem {
  id: string;
  fileName: string;
  displayName: string;
  sampleId?: SampleModelId;
  uploadedAtLabel: string;
  printerProfile: string;
  materialId: string;
  status: PartQueueStatus;
  riskLevel: RiskSeverity;
  overhangPct: number;
  supportWasteGrams: number;
  savedGrams: number;
  dimensionsMm: DimensionsMm;
  triangleCount: number;
  dispatchedUnit?: string;
}

export interface FleetPrinter {
  id: string;
  name: string;
  model: string;
  materialName: string;
  status: PrinterStatus;
  bedTempC: number;
  targetTempC: number;
  tempDeltaC: number;
  utilizationPct: number;
  activeJobName?: string;
  remainingMin?: number;
}

export interface NestingPartSpec {
  instanceId: string;
  partId: string;
  name: string;
  sampleId?: SampleModelId;
  dimensionsMm: DimensionsMm;
  volumeCm3: number;
  colorHex: string;
}

export interface NestingPlacement {
  instanceId: string;
  partId: string;
  name: string;
  sampleId?: SampleModelId;
  dimensionsMm: DimensionsMm;
  volumeCm3: number;
  colorHex: string;
  /** Center position in chamber coordinates: X in [-128,128], Y in [-128,128], Z >= dim.z/2 */
  position: { x: number; y: number; z: number };
  minClearanceMm: number;
  hasClearanceWarning: boolean;
  outOfBounds: boolean;
}

export interface ChamberNestingMetrics {
  placedCount: number;
  totalPartVolumeCm3: number;
  usedHeightMm: number;
  chamberUtilizationPct: number;
  activeVolumeDensityPct: number;
  warningCount: number;
  minGlobalClearanceMm: number;
  estimatedBuildHours: number;
}
