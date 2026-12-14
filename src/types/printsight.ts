export type NavTabId = 'preflight' | 'decision_lab' | 'fleet' | 'nesting' | 'materials';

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

export type OptimizationMode =
  | 'min_support'
  | 'min_height'
  | 'max_stability'
  | 'balanced';

export interface OptimizationWeights {
  support: number;
  height: number;
  stability: number;
}

export interface ManufacturingSettings {
  process: MaterialProcess;
  overhangThresholdDeg: number;
  buildPlateMm: DimensionsMm;
  layerHeightMm: number;
  weights: OptimizationWeights;
}

export interface MeasuredOrientationGeometry {
  boundingBox: DimensionsMm;
  buildHeightMm: number;
  totalSurfaceAreaMm2: number;
  downwardFacingAreaMm2: number;
  bedContactAreaMm2: number;
  footprintAreaMm2: number;
  centroidHeightMm: number;
  stabilityIndicator: number; // 0-100 geometric stability index
  contactRatioPct: number;
  fitsBuildPlate: boolean;
  buildDirection: { x: number; y: number; z: number };
}

export interface EstimatedManufacturingOutcomes {
  process: MaterialProcess;
  /** FDM: unsupported downward-facing overhang area exceeding threshold; MJF: 0 (self-supporting powder bed) */
  supportRiskAreaMm2: number;
  supportRiskPct: number;
  estimatedSupportGrams: number;
  /** MJF: elevated downward-facing heat-sink area & curl risk index (separate from FDM support rules) */
  mjfThermalExposureAreaMm2: number;
  mjfThermalRiskScore: number;
  estimatedLayerCount: number;
  estimatedPrintTimeMin: number;
  estimatedCostUsd: number;
  severity: RiskSeverity;
}

export interface NormalizedScoreBreakdown {
  supportScore: number; // 0-1 (higher is better)
  heightScore: number; // 0-1 (higher is better)
  stabilityScore: number; // 0-1 (higher is better)
  boundsPenalty: number; // 0 or penalty points deducted if exceeding build plate
  appliedWeights: OptimizationWeights; // normalized to sum to 1.0
}

export interface EvaluatedOrientationCandidate {
  id: string;
  label: string;
  isOriginal: boolean;
  euler: OrientationEuler;
  rotationDeg: { x: number; y: number; z: number };
  measured: MeasuredOrientationGeometry;
  estimated: EstimatedManufacturingOutcomes;
  /** Overall normalized optimization score (0-100, higher is better among evaluated candidates) */
  score: number;
  scoreBreakdown: NormalizedScoreBreakdown;
}

export interface RankedOrientationRecommendation {
  rank: 1 | 2 | 3;
  candidate: EvaluatedOrientationCandidate;
  explanation: string;
  highlights: string[];
}

export interface OrientationOptimizationResult {
  candidateCount: number;
  triangleCount: number;
  volumeCm3: number;
  totalSurfaceAreaMm2: number;
  mode: OptimizationMode;
  settings: ManufacturingSettings;
  original: EvaluatedOrientationCandidate;
  candidates: EvaluatedOrientationCandidate[];
  topRecommendations: RankedOrientationRecommendation[];
  bestCandidate: EvaluatedOrientationCandidate;
  scoringFormulaText: string;
  processRuleNote: string;
  computeTimeMs: number;
  usedCoarseSweep: boolean;
  cacheHit: boolean;
}

// ============================================================================
// Phase 2: Explainable AI Manufacturing Advisor Types
// ============================================================================

export type GeometryUnit = 'mm' | 'cm' | 'in' | 'unknown';

export type AdvisorRiskSeverity = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';

export type AdvisorRiskCategory =
  | 'overhang'
  | 'bed_contact'
  | 'build_volume'
  | 'thin_feature'
  | 'geometry_integrity'
  | 'process_limitation';

export type ExplanationLevel = 'SIMPLE' | 'DETAILED' | 'TECHNICAL';

export type MeasurementClassification =
  | 'MEASURED'
  | 'ESTIMATED'
  | 'HEURISTIC'
  | 'NOT_AVAILABLE';

export type ProvenanceTag =
  | 'GEOMETRY-BASED'
  | 'RULE-BASED'
  | 'ESTIMATED'
  | 'AI-EXPLAINED'
  | 'LIMITED EVIDENCE';

export interface FindingMeasurement {
  label: string;
  value: string;
  numericValue?: number;
  unit?: string;
  classification: MeasurementClassification;
}

export interface AffectedRegion3D {
  label: string;
  triangleIndices: number[];
  boundingBox: {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
  center: { x: number; y: number; z: number };
  radiusMm: number;
}

export interface FindingLevelExplanation {
  summary: string;
  whyItMatters: string;
  action: string;
  technicalDetail: string;
}

export interface ManufacturingFinding {
  id: string;
  category: AdvisorRiskCategory;
  title: string;
  severity: AdvisorRiskSeverity;
  process: MaterialProcess;
  regionLabel: string;
  affectedRegion: AffectedRegion3D | null;
  whatDetected: string;
  whereProblem: string;
  whyItMatters: string;
  recommendedAction: string;
  verificationSteps: string;
  measurements: FindingMeasurement[];
  assumptions: string[];
  limitations: string[];
  confidenceStatus: 'GEOMETRY_DERIVED' | 'HEURISTIC_ESTIMATE' | 'UNAVAILABLE';
  provenanceTags: ProvenanceTag[];
  explanationsByLevel: Record<ExplanationLevel, FindingLevelExplanation>;
  canExploreOrientations: boolean;
}

export interface MeshIntegrityReport {
  triangleCount: number;
  degenerateTriangleCount: number;
  degenerateTriangleIndices: number[];
  uniqueEdgeCount: number;
  boundaryEdgeCount: number;
  nonManifoldEdgeCount: number;
  inconsistentWindingEdgeCount: number;
  openBoundaryTriangleIndices: number[];
  nonManifoldTriangleIndices: number[];
  inconsistentWindingTriangleIndices: number[];
  isWatertight: boolean;
  isManifold: boolean;
}

export interface ThinFeatureAnalysis {
  status: 'MEASURED_RAY_OPPOSING' | 'UNAVAILABLE';
  methodDescription: string;
  minEstimatedThicknessMm: number | null;
  thinFeatureTriangleIndices: number[];
  thinFeatureAreaMm2: number;
  sampleCount: number;
  validHitCount: number;
  thresholdMm: number;
  limitationNote: string;
}

export interface AdvisorConfig {
  process: MaterialProcess;
  nozzleDiameterMm: number;
  layerHeightMm: number;
  overhangThresholdDeg: number;
  buildPlateMm: DimensionsMm;
  geometryUnit: GeometryUnit;
  printerProfileName: string;
}

export interface AnalysisAssumptionsSummary {
  process: string;
  printerProfile: string;
  material: string;
  geometryUnit: string;
  overhangThreshold: string;
  nozzleAndLayer: string;
  limitations: string[];
  scoringRules: string[];
  evidenceLegend: Array<{ tag: MeasurementClassification; meaning: string }>;
}

export interface ManufacturingAdvisorReport {
  analyzedAtIso: string;
  fileName: string;
  process: MaterialProcess;
  materialName: string;
  printerProfile: string;
  geometryUnit: GeometryUnit;
  unitScaleToMm: number;
  nozzleDiameterMm: number;
  layerHeightMm: number;
  overhangThresholdDeg: number;
  buildPlateMm: DimensionsMm;
  overallSeverity: AdvisorRiskSeverity;
  heuristicManufacturabilityScore: number;
  heuristicFormulaText: string;
  riskDistribution: Record<AdvisorRiskSeverity, number>;
  findings: ManufacturingFinding[];
  integrity: MeshIntegrityReport;
  thinFeatures: ThinFeatureAnalysis;
  assumptions: AnalysisAssumptionsSummary;
  computeTimeMs: number;
}

export interface AiExplanationResult {
  source: 'gemini' | 'deterministic_fallback';
  modelName?: string;
  verified: boolean;
  rejectionReason?: string;
  whatDetected: string;
  whyItMatters: string;
  recommendedAction: string;
  verificationSteps: string;
}

// ============================================================================
// Phase 3: Interactive Recommendation Explorer & Human-Centered AI Types
// ============================================================================

export interface RecommendationAlternative {
  id: string;
  label: string; // e.g. "Recommended Option", "Alternative A", "Alternative B"
  poseLabel: string;
  euler: OrientationEuler;
  rotationDeg: { x: number; y: number; z: number };
  score: number;
  mainAdvantage: string;
  mainTradeOff: string;
  evidence: string[];
  applicableSettings: string;
}

export interface ExplorableRecommendation {
  id: string;
  sourceType: 'orientation' | 'advisor_finding';
  findingId?: string;
  title: string;
  summary: string;
  severity: AdvisorRiskSeverity;
  process: MaterialProcess;
  regionLabel: string;
  affectedRegion: AffectedRegion3D | null;
  provenanceTags: ProvenanceTag[];
  /** Progressive disclosure 7-part XAI structure */
  xai: {
    what: string;
    why: string;
    evidence: FindingMeasurement[];
    alternatives: RecommendationAlternative[];
    benefits: string[];
    tradeOffs: string[];
    limitations: string[];
    nextAction: string;
    verification: string;
  };
  explanationsByLevel: Record<ExplanationLevel, FindingLevelExplanation>;
  /** Actionability & agency controls */
  canPreview: boolean;
  canApplyAutomatically: boolean;
  manualGuidance?: string;
  /** Target orientation if this recommendation proposes a re-orientation */
  proposedEuler?: OrientationEuler;
  proposedRotationDeg?: { x: number; y: number; z: number };
  canModifyParameters: boolean;
  canExploreOrientations: boolean;
}

export type RejectionReasonCode =
  | 'prefer_another_option'
  | 'explanation_unclear'
  | 'does_not_fit_goal'
  | 'distrust_evidence'
  | 'other';

export interface RejectedRecommendationRecord {
  recommendationId: string;
  reason?: RejectionReasonCode;
  customNote?: string;
  timestampIso: string;
}

export type FeedbackRating = 'yes' | 'somewhat' | 'no';

export type ClarityImprovementCode =
  | 'more_detail'
  | 'simpler_language'
  | 'better_visual'
  | 'more_evidence'
  | 'different_recommendation';

export interface ExplanationFeedbackRecord {
  recommendationId: string;
  rating: FeedbackRating;
  clarityChoice?: ClarityImprovementCode;
  timestampIso: string;
}

export interface DecisionSnapshot {
  orientationMode: 'original' | 'recommended' | 'custom';
  euler: OrientationEuler;
  optimizationMode: OptimizationMode;
  settings: ManufacturingSettings;
}

export interface DecisionHistoryEntry {
  id: string;
  action: 'ACCEPT' | 'MODIFY' | 'REJECT' | 'WHAT_IF_APPLY' | 'RESET';
  label: string;
  recommendationId?: string;
  previousState?: DecisionSnapshot;
  timestampIso: string;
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

// ============================================================================
// Phase 4: Interactive What-If Playground & Human-AI Decision Lab Types
// ============================================================================

export type TransparencyCategory =
  | 'CALCULATED'
  | 'ESTIMATED'
  | 'HEURISTIC'
  | 'AI-EXPLAINED'
  | 'UNAVAILABLE';

export interface NormalizedPreferencePercentages {
  supportPct: number;
  heightPct: number;
  stabilityPct: number;
  weights: OptimizationWeights;
}

export type MetricDirection = 'lower_is_better' | 'higher_is_better';

export interface ComparisonMetricRow {
  id: string;
  label: string;
  unit: string;
  optionAValue: number | null;
  optionBValue: number | null;
  optionADisplay: string;
  optionBDisplay: string;
  deltaValue: number | null;
  deltaDisplay: string;
  direction: MetricDirection;
  directionHint: string;
  verdict: 'better' | 'worse' | 'neutral' | 'unavailable';
  transparency: TransparencyCategory;
  assumptionNote: string;
  accessibleSummary: string;
}

export interface DecisionComparisonResult {
  optionALabel: string;
  optionBLabel: string;
  optionAPoseDeg: { x: number; y: number; z: number };
  optionBPoseDeg: { x: number; y: number; z: number };
  metrics: ComparisonMetricRow[];
  advantages: string[];
  tradeOffs: string[];
  evidenceSummary: string[];
  overallSummary: string;
}

export interface RankingChangeExplanation {
  changed: boolean;
  headline: string;
  plainSummary: string;
  changedPreferences: Array<{
    objective: string;
    previousPct: number;
    nextPct: number;
    deltaPct: number;
  }>;
  previousWinnerLabel: string;
  nextWinnerLabel: string;
  rankingShiftSummary: string;
  influencingTradeOffs: string[];
  whatYouGiveUp: string[];
  supportingCalculations: string[];
}

export type ChallengeQuestionId =
  | 'why_best'
  | 'disadvantages'
  | 'alternatives'
  | 'assumptions'
  | 'ignore_impact'
  | 'why_changed';

export interface ChallengeQuestionSpec {
  id: ChallengeQuestionId;
  prompt: string;
}

export interface ChallengeResponse {
  questionId: ChallengeQuestionId;
  questionPrompt: string;
  directAnswer: string;
  supportingFacts: string[];
  limitations: string[];
  transparency: TransparencyCategory[];
}

export interface DecisionLabHistoryEntry {
  id: string;
  action:
    | 'PREFERENCE_CHANGE'
    | 'PREVIEW'
    | 'APPLY'
    | 'REJECT'
    | 'RESTORE'
    | 'DISCARD_SANDBOX'
    | 'UNDO';
  title: string;
  timestampIso: string;
  previousStateSummary: string;
  newStateSummary: string;
  reason?: string;
  isCommittedDecision: boolean;
  reversible: boolean;
  snapshot?: DecisionSnapshot;
}

export interface DecisionLabRephraseResult {
  source: 'gemini' | 'deterministic_fallback';
  modelName?: string;
  summary: string;
  tradeOffHighlight: string;
  notice?: string;
}

