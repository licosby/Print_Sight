import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { TopNav } from './components/TopNav';
import {
  ActiveViewportHighlight,
  OrientationMode,
  PrintViewport,
} from './components/PrintViewport';
import { DiagnosticPanel, InspectorTabId } from './components/DiagnosticPanel';
import { DecisionLabView } from './components/DecisionLabView';
import { FleetDashboard } from './components/FleetDashboard';
import { ChamberNestingView } from './components/ChamberNestingView';
import { MaterialLibraryView } from './components/MaterialLibraryView';
import { EmployeeLoginScreen } from './components/EmployeeLoginScreen';
import { SettingsModal } from './components/SettingsModal';
import { OnboardingFlow } from './components/OnboardingFlow';
import { ProductTourOverlay } from './components/ProductTourOverlay';
import { ContextualGuidanceBar } from './components/ContextualGuidanceBar';
import {
  auth,
  fetchEmployeePreferences,
  saveEmployeePreferences,
  saveEmployeeThemeMode,
  signInEmployeeWithGoogle,
  signOutEmployee,
  testFirestoreConnection,
} from './firebase';
import {
  resolveEffectiveTheme,
  ThemePreference,
} from './utils/preferencesValidation';
import {
  AdvisorConfig,
  ClarityImprovementCode,
  DecisionHistoryEntry,
  DecisionLabHistoryEntry,
  DecisionSnapshot,
  EvaluatedOrientationCandidate,
  ExplorableRecommendation,
  ExplanationFeedbackRecord,
  ExplanationLevel,
  FeedbackRating,
  FleetPrinter,
  ManufacturingSettings,
  NavTabId,
  NestingPartSpec,
  OptimizationMode,
  OptimizationWeights,
  OrientationEuler,
  PartQueueItem,
  RejectedRecommendationRecord,
  RejectionReasonCode,
  SampleModelId,
} from './types/printsight';
import {
  getMaterialById,
  INITIAL_FLEET_PRINTERS,
} from './data/materials';
import {
  analyzeStlArrayBuffer,
  evaluateOrientation,
} from './utils/stlAnalyzer';
import {
  getDefaultManufacturingSettings,
  optimizePrintOrientation,
} from './utils/orientationOptimizer';
import { runManufacturingAdvisor } from './utils/manufacturingAdvisor';
import {
  buildExplorableRecommendations,
  popUndoDecision,
  pushDecisionHistory,
  recordFeedback,
  recordRejection,
} from './utils/recommendationExplorer';
import { normalizePreferenceWeights } from './utils/decisionLabEngine';
import {
  applyExperienceModeChange,
  applyExplanationDepthOverride,
  ContextualGuidanceEvent,
  ContextualGuidanceItem,
  DEFAULT_UX_PREFERENCES,
  ExperienceMode,
  loadUxPreferences,
  PrimaryGoalId,
  PRODUCT_TOUR_STEPS,
  resolveContextualGuidance,
  resolveGoalRoute,
  saveUxPreferences,
  UxPreferencesV1,
} from './utils/experienceModes';
import {
  getSampleModelBuffer,
  SAMPLE_MODELS,
} from './utils/sampleModels';

const STORAGE_KEY_MATERIAL = 'printsight_active_material_v1';
const STORAGE_KEY_OPTIMIZED = 'printsight_optimized_ids_v1';
const STORAGE_KEY_THEME = 'printsight_theme_mode_v1';

function readStoredTheme(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_THEME);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // ignore storage access issues
  }
  return 'light';
}

function readUrlFlag(name: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get(name) === '1';
  } catch {
    return false;
  }
}

function buildInitialQueue(): PartQueueItem[] {
  return SAMPLE_MODELS.map((sample) => {
    const buf = getSampleModelBuffer(sample.id);
    const mat = getMaterialById(sample.defaultMaterialId);
    const { analysis } = analyzeStlArrayBuffer(buf, sample.fileName, mat);

    const isPreOptimized = sample.id === 'manifold';
    const displayMetrics = isPreOptimized ? analysis.recommended.metrics : analysis.original;

    return {
      id: sample.id,
      fileName: sample.fileName,
      displayName: sample.displayName,
      sampleId: sample.id,
      uploadedAtLabel: sample.uploadedAtLabel,
      printerProfile: sample.printerProfile,
      materialId: sample.defaultMaterialId,
      status: isPreOptimized ? 'Optimized' : 'Pending Review',
      riskLevel: displayMetrics.severity,
      overhangPct: displayMetrics.overhangRatio,
      supportWasteGrams: displayMetrics.estimatedSupportGrams,
      savedGrams: isPreOptimized ? analysis.wasteSavedGrams : 0,
      dimensionsMm: displayMetrics.boundingBox,
      triangleCount: analysis.triangleCount,
    };
  });
}

function formatEulerDeg(euler: OrientationEuler): string {
  const dx = Math.round(((euler.x * 180) / Math.PI) % 360);
  const dy = Math.round(((euler.y * 180) / Math.PI) % 360);
  const dz = Math.round(((euler.z * 180) / Math.PI) % 360);
  return `${dx}°/${dy}°/${dz}°`;
}

export default function App() {
  // Firebase Employee Auth & Settings State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [previewBypassed, setPreviewBypassed] = useState(() => readUrlFlag('autostart'));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [department, setDepartment] = useState('Additive Manufacturing');
  const [hasRemotePrefsDoc, setHasRemotePrefsDoc] = useState(false);
  const [savingSync, setSavingSync] = useState(false);

  // Appearance Theme State (Light default, Dark, or System)
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => readStoredTheme());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const effectiveTheme = useMemo(
    () => resolveEffectiveTheme(themePreference, systemPrefersDark),
    [themePreference, systemPrefersDark]
  );

  // Phase 5A: Adaptive Experience & Personalization State (versioned localStorage)
  const [uxPreferences, setUxPreferences] = useState<UxPreferencesV1>(() => loadUxPreferences());
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    if (readUrlFlag('skipOnboarding')) return false;
    if (readUrlFlag('onboarding')) return true;
    const loaded = loadUxPreferences();
    return !loaded.onboardingCompleted;
  });
  const [productTourActive, setProductTourActive] = useState(false);
  const [productTourStep, setProductTourStep] = useState(0);
  const [contextualEvent, setContextualEvent] = useState<ContextualGuidanceEvent | null>(null);
  const [dismissedGuidance, setDismissedGuidance] = useState<Record<string, boolean>>({});
  const [modeToast, setModeToast] = useState<string | null>(null);
  const [openUploadSignal, setOpenUploadSignal] = useState(0);

  // Navigation & Workspace State
  const [activeTab, setActiveTab] = useState<NavTabId>('preflight');
  const [activeInspectorTab, setActiveInspectorTab] = useState<InspectorTabId>('explorer');
  const [activePartId, setActivePartId] = useState<string>('bracket');
  const [activeMaterialId, setActiveMaterialId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_MATERIAL) || 'pla-standard';
    } catch {
      return 'pla-standard';
    }
  });

  const [partQueue, setPartQueue] = useState<PartQueueItem[]>(() => buildInitialQueue());
  const [printers, setPrinters] = useState<FleetPrinter[]>(() => INITIAL_FLEET_PRINTERS);
  const [optimizedPartIds, setOptimizedPartIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_OPTIMIZED);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : { manifold: true };
    } catch {
      return { manifold: true };
    }
  });

  const customBuffersRef = useRef<Map<string, ArrayBuffer>>(new Map());
  const [uploadError, setUploadError] = useState<string | null>(null);

  const activeMaterial = useMemo(() => getMaterialById(activeMaterialId), [activeMaterialId]);

  // Strict Separation of Original vs Committed vs Temporary Preview State
  const [orientationMode, setOrientationMode] = useState<OrientationMode>('original');
  const [committedEuler, setCommittedEuler] = useState<OrientationEuler>({ x: 0, y: 0, z: 0 });
  const [previewEuler, setPreviewEuler] = useState<OrientationEuler | null>(null);
  const [previewLabel, setPreviewLabel] = useState<string | undefined>(undefined);
  const [previewCandidateId, setPreviewCandidateId] = useState<string | null>(null);

  // Phase 1 & 2 Settings
  const [optimizationMode, setOptimizationMode] = useState<OptimizationMode>('balanced');
  const [manufacturingSettings, setManufacturingSettings] = useState<ManufacturingSettings>(() =>
    getDefaultManufacturingSettings(getMaterialById(activeMaterialId))
  );
  const [advisorConfig, setAdvisorConfig] = useState<AdvisorConfig>(() => {
    const mat = getMaterialById(activeMaterialId);
    const def = getDefaultManufacturingSettings(mat);
    return {
      process: mat.process,
      nozzleDiameterMm: 0.4,
      layerHeightMm: def.layerHeightMm,
      overhangThresholdDeg: def.overhangThresholdDeg,
      buildPlateMm: { ...def.buildPlateMm },
      geometryUnit: 'mm',
      printerProfileName:
        mat.process === 'MJF' ? 'HP Jet Fusion 5200' : 'Enterprise FFF 256 Workstation',
    };
  });

  // Phase 4 Sandbox State (isolated from committed manufacturingSettings)
  const [sandboxActive, setSandboxActive] = useState(false);
  const [sandboxWeights, setSandboxWeights] = useState<OptimizationWeights>(
    () => getDefaultManufacturingSettings(getMaterialById(activeMaterialId)).weights
  );
  const [sandboxOverhangDeg, setSandboxOverhangDeg] = useState<number>(
    () => getDefaultManufacturingSettings(getMaterialById(activeMaterialId)).overhangThresholdDeg
  );
  const [sandboxLayerHeightMm, setSandboxLayerHeightMm] = useState<number>(
    () => getDefaultManufacturingSettings(getMaterialById(activeMaterialId)).layerHeightMm
  );
  const [pendingNavTab, setPendingNavTab] = useState<NavTabId | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    message: string;
    tone: 'info' | 'success' | 'warning';
    canUndo?: boolean;
  } | null>(null);

  // Phase 3 & 4 Interactive Explorer & History State
  const [selectedRecommendationId, setSelectedRecommendationId] = useState<string | null>(null);
  const [activeExplanationId, setActiveExplanationId] = useState<string | null>(null);
  const [rejectedRecords, setRejectedRecords] = useState<
    Record<string, RejectedRecommendationRecord>
  >({});
  const [feedbackRecords, setFeedbackRecords] = useState<
    Record<string, ExplanationFeedbackRecord>
  >({});
  const [decisionHistory, setDecisionHistory] = useState<DecisionHistoryEntry[]>([]);
  const [labHistory, setLabHistory] = useState<DecisionLabHistoryEntry[]>([]);

  // Sync material process defaults cleanly whenever active material changes
  useEffect(() => {
    const defaults = getDefaultManufacturingSettings(activeMaterial);
    setManufacturingSettings((prev) => ({
      ...defaults,
      buildPlateMm: { ...prev.buildPlateMm },
    }));
    setSandboxWeights(defaults.weights);
    setSandboxOverhangDeg(defaults.overhangThresholdDeg);
    setSandboxLayerHeightMm(defaults.layerHeightMm);
    setAdvisorConfig((prev) => ({
      ...prev,
      process: activeMaterial.process,
      overhangThresholdDeg: defaults.overhangThresholdDeg,
      layerHeightMm: defaults.layerHeightMm,
      printerProfileName:
        activeMaterial.process === 'MJF'
          ? 'HP Jet Fusion 5200'
          : 'Enterprise FFF 256 Workstation',
    }));
  }, [activeMaterial]);

  // Persist Phase 5A non-sensitive UX preferences
  useEffect(() => {
    saveUxPreferences(uxPreferences);
  }, [uxPreferences]);

  // Startup Firestore connectivity check & Auth state listener
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Listen for OS prefers-color-scheme changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Sync HTML .dark class and persist local theme preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', effectiveTheme === 'dark');
    try {
      localStorage.setItem(STORAGE_KEY_THEME, themePreference);
    } catch {
      // ignore storage quota issues
    }
  }, [effectiveTheme, themePreference]);

  const signedInUid = user?.uid ?? null;
  const signedInVerified = user?.emailVerified ?? false;

  useEffect(() => {
    if (!authReady || !signedInUid || !signedInVerified) {
      setHasRemotePrefsDoc(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const remote = await fetchEmployeePreferences(signedInUid);
        if (cancelled) return;
        if (remote) {
          setHasRemotePrefsDoc(true);
          setThemePreference(remote.themeMode);
          setDepartment(remote.department);
          if (remote.activeMaterialId) {
            setActiveMaterialId(remote.activeMaterialId);
          }
        } else {
          setHasRemotePrefsDoc(false);
        }
      } catch (err) {
        console.error('Failed to hydrate employee preferences:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, signedInUid, signedInVerified]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_MATERIAL, activeMaterialId);
    } catch {
      // ignore
    }
  }, [activeMaterialId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_OPTIMIZED, JSON.stringify(optimizedPartIds));
    } catch {
      // ignore
    }
  }, [optimizedPartIds]);

  const activeQueueItem = useMemo(
    () => partQueue.find((p) => p.id === activePartId) ?? partQueue[0],
    [partQueue, activePartId]
  );

  const activeBuffer = useMemo(() => {
    const custom = customBuffersRef.current.get(activeQueueItem.id);
    if (custom) return custom;
    return getSampleModelBuffer(activeQueueItem.sampleId ?? 'bracket');
  }, [activeQueueItem]);

  const { analysis, positions } = useMemo(() => {
    return analyzeStlArrayBuffer(activeBuffer, activeQueueItem.fileName, activeMaterial);
  }, [activeBuffer, activeQueueItem.fileName, activeMaterial]);

  // Phase 1: Real 72-Candidate Orientation Optimization (cached by mesh + settings)
  const optimizationResult = useMemo(() => {
    return optimizePrintOrientation(
      positions,
      activeMaterial,
      optimizationMode,
      manufacturingSettings
    );
  }, [positions, activeMaterial, optimizationMode, manufacturingSettings]);

  // Effective displayed Euler in 3D Viewport (Preview overrides Committed without mutating it)
  const effectiveCommittedEuler: OrientationEuler = useMemo(() => {
    if (orientationMode === 'recommended') return optimizationResult.bestCandidate.euler;
    if (orientationMode === 'custom') return committedEuler;
    return { x: 0, y: 0, z: 0 };
  }, [orientationMode, optimizationResult.bestCandidate.euler, committedEuler]);

  const displayedEuler: OrientationEuler = previewEuler ?? effectiveCommittedEuler;

  const activeMetrics = useMemo(() => {
    return evaluateOrientation(positions, displayedEuler, activeMaterial, {
      overhangThresholdDeg: manufacturingSettings.overhangThresholdDeg,
      buildPlateMm: manufacturingSettings.buildPlateMm,
      layerHeightMm: manufacturingSettings.layerHeightMm,
    });
  }, [positions, displayedEuler, activeMaterial, manufacturingSettings]);

  // Phase 2: Deterministic Manufacturing Advisor (runs on displayed pose)
  const advisorReport = useMemo(() => {
    return runManufacturingAdvisor(
      positions,
      displayedEuler,
      activeQueueItem.fileName,
      activeMaterial,
      {
        ...advisorConfig,
        process: manufacturingSettings.process,
        overhangThresholdDeg: manufacturingSettings.overhangThresholdDeg,
        layerHeightMm: manufacturingSettings.layerHeightMm,
        buildPlateMm: manufacturingSettings.buildPlateMm,
      },
      optimizationResult
    );
  }, [
    positions,
    displayedEuler,
    activeQueueItem.fileName,
    activeMaterial,
    advisorConfig,
    manufacturingSettings,
    optimizationResult,
  ]);

  // Phase 3: Unified Recommendation Explorer items
  const recommendations = useMemo(
    () => buildExplorableRecommendations(optimizationResult, advisorReport),
    [optimizationResult, advisorReport]
  );

  // Active 3D Highlight derived from selected recommendation
  const activeViewportHighlight: ActiveViewportHighlight | null = useMemo(() => {
    if (!selectedRecommendationId) return null;
    const rec = recommendations.find((r) => r.id === selectedRecommendationId);
    if (!rec) return null;
    return {
      id: rec.id,
      title: rec.title,
      severity: rec.severity,
      affectedRegion: rec.affectedRegion,
      regionLabel: rec.regionLabel,
    };
  }, [selectedRecommendationId, recommendations]);

  const allHighlightableRegions = useMemo(
    () =>
      recommendations
        .filter((r) => r.affectedRegion !== null)
        .map((r) => ({ id: r.id, affectedRegion: r.affectedRegion! })),
    [recommendations]
  );

  // Check if Sandbox has unsaved changes
  const hasUnsavedSandbox = useMemo(() => {
    const cNorm = normalizePreferenceWeights(manufacturingSettings.weights);
    const sNorm = normalizePreferenceWeights(sandboxWeights);
    const weightsDiffer =
      cNorm.supportPct !== sNorm.supportPct ||
      cNorm.heightPct !== sNorm.heightPct ||
      cNorm.stabilityPct !== sNorm.stabilityPct;
    const paramsDiffer =
      sandboxOverhangDeg !== manufacturingSettings.overhangThresholdDeg ||
      Math.abs(sandboxLayerHeightMm - manufacturingSettings.layerHeightMm) > 1e-3;
    return sandboxActive || weightsDiffer || paramsDiffer || previewCandidateId !== null;
  }, [
    sandboxActive,
    manufacturingSettings,
    sandboxWeights,
    sandboxOverhangDeg,
    sandboxLayerHeightMm,
    previewCandidateId,
  ]);

  const pushLabLog = useCallback((entry: Omit<DecisionLabHistoryEntry, 'id' | 'timestampIso'>) => {
    setLabHistory((prev) => [
      {
        ...entry,
        id: `lab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestampIso: new Date().toISOString(),
      },
      ...prev,
    ].slice(0, 40));
  }, []);

  const captureSnapshot = useCallback((): DecisionSnapshot => {
    return {
      orientationMode,
      euler: { ...effectiveCommittedEuler },
      optimizationMode,
      settings: {
        ...manufacturingSettings,
        buildPlateMm: { ...manufacturingSettings.buildPlateMm },
        weights: { ...manufacturingSettings.weights },
      },
    };
  }, [orientationMode, effectiveCommittedEuler, optimizationMode, manufacturingSettings]);

  // Theme & Employee Settings Handlers (Preserved)
  const handleChangeTheme = useCallback(
    (mode: ThemePreference) => {
      setThemePreference(mode);
      if (user && user.emailVerified) {
        setSavingSync(true);
        saveEmployeeThemeMode(
          user.uid,
          mode,
          {
            userId: user.uid,
            displayName: user.displayName || user.email || 'HP Employee',
            department,
            themeMode: mode,
            activeMaterialId,
          },
          hasRemotePrefsDoc
        )
          .then(() => setHasRemotePrefsDoc(true))
          .catch((err) => console.error('Failed to save theme preference:', err))
          .finally(() => setSavingSync(false));
      }
    },
    [user, department, activeMaterialId, hasRemotePrefsDoc]
  );

  const handleUpdateDepartment = useCallback(
    (nextDept: string) => {
      setDepartment(nextDept);
      if (user && user.emailVerified) {
        setSavingSync(true);
        saveEmployeePreferences(
          {
            userId: user.uid,
            displayName: user.displayName || user.email || 'HP Employee',
            department: nextDept,
            themeMode: themePreference,
            activeMaterialId,
          },
          hasRemotePrefsDoc
        )
          .then(() => setHasRemotePrefsDoc(true))
          .catch((err) => console.error('Failed to save employee department:', err))
          .finally(() => setSavingSync(false));
      }
    },
    [user, themePreference, activeMaterialId, hasRemotePrefsDoc]
  );

  const handleSelectMaterial = useCallback(
    (nextMaterialId: string) => {
      setActiveMaterialId(nextMaterialId);
      setPreviewEuler(null);
      setPreviewCandidateId(null);
      setSelectedRecommendationId(null);
      if (user && user.emailVerified) {
        saveEmployeePreferences(
          {
            userId: user.uid,
            displayName: user.displayName || user.email || 'HP Employee',
            department,
            themeMode: themePreference,
            activeMaterialId: nextMaterialId,
          },
          hasRemotePrefsDoc
        )
          .then(() => setHasRemotePrefsDoc(true))
          .catch((err) => console.error('Failed to sync active material:', err));
      }
    },
    [user, department, themePreference, hasRemotePrefsDoc]
  );

  const handleSignInGoogle = useCallback(async () => {
    await signInEmployeeWithGoogle();
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutEmployee();
    setSettingsOpen(false);
    setPreviewBypassed(false);
  }, []);

  // Phase 5A: Experience Mode, Onboarding & Guided Tour Handlers
  const showModeNotice = useCallback((msg: string) => {
    setModeToast(msg);
    window.setTimeout(() => {
      setModeToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  const handleChangeExperienceMode = useCallback(
    (nextMode: ExperienceMode) => {
      setUxPreferences((prev) => applyExperienceModeChange(prev, nextMode));
      showModeNotice(
        `Switched to ${nextMode.charAt(0).toUpperCase() + nextMode.slice(1)} Mode — model, analysis, and Decision Lab state preserved.`
      );
    },
    [showModeNotice]
  );

  const handleChangeExplanationDepth = useCallback((depth: ExplanationLevel) => {
    setUxPreferences((prev) => applyExplanationDepthOverride(prev, depth));
  }, []);

  const handleCompleteOnboarding = useCallback(
    (result: {
      primaryGoal: PrimaryGoalId;
      experienceMode: ExperienceMode;
      startTour: boolean;
    }) => {
      setUxPreferences((prev) => {
        const updatedMode = applyExperienceModeChange(prev, result.experienceMode);
        return {
          ...updatedMode,
          primaryGoal: result.primaryGoal,
          onboardingCompleted: true,
          guidedTourEnabled: result.startTour,
        };
      });
      setOnboardingOpen(false);

      const hasModel = positions.length > 0;
      const route = resolveGoalRoute(result.primaryGoal, hasModel);
      if (route.promptModelUpload) {
        setActiveTab('preflight');
        setOpenUploadSignal((n) => n + 1);
      } else {
        setActiveTab(route.targetTab);
        setActiveInspectorTab(route.inspectorTab);
      }

      if (result.startTour || route.launchTour) {
        setProductTourStep(0);
        setProductTourActive(true);
      }
    },
    [positions.length]
  );

  const handleSkipOnboarding = useCallback(() => {
    setUxPreferences((prev) => ({
      ...prev,
      onboardingCompleted: true,
    }));
    setOnboardingOpen(false);
  }, []);

  const handleChangeTourStep = useCallback((nextIdx: number) => {
    const safe = Math.max(0, Math.min(PRODUCT_TOUR_STEPS.length - 1, nextIdx));
    const step = PRODUCT_TOUR_STEPS[safe];
    setProductTourStep(safe);
    setActiveTab(step.requiredTab);
    if (step.requiredInspectorTab) {
      setActiveInspectorTab(step.requiredInspectorTab);
    }
  }, []);

  // Navigation with Sandbox Guard (Phase 4 UX Audit Step 5)
  const handleSelectNavTab = useCallback(
    (nextTab: NavTabId) => {
      if (activeTab === 'decision_lab' && nextTab !== 'decision_lab' && hasUnsavedSandbox) {
        setPendingNavTab(nextTab);
        return;
      }
      setActiveTab(nextTab);
    },
    [activeTab, hasUnsavedSandbox]
  );

  // Model Load & Upload Handlers (Preserved)
  const handleLoadSample = useCallback((sampleId: SampleModelId) => {
    setActivePartId(sampleId);
    setOrientationMode('original');
    setCommittedEuler({ x: 0, y: 0, z: 0 });
    setPreviewEuler(null);
    setPreviewLabel(undefined);
    setPreviewCandidateId(null);
    setSelectedRecommendationId(null);
    setActiveExplanationId(null);
    setActiveTab('preflight');
    setContextualEvent('model_uploaded');
  }, []);

  const handleInspectPart = useCallback(
    (partId: string) => {
      const target = partQueue.find((p) => p.id === partId);
      if (!target) return;
      setActivePartId(partId);
      setOrientationMode(target.status === 'Optimized' ? 'recommended' : 'original');
      setCommittedEuler({ x: 0, y: 0, z: 0 });
      setPreviewEuler(null);
      setPreviewCandidateId(null);
      setSelectedRecommendationId(null);
      setActiveTab('preflight');
    },
    [partQueue]
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      try {
        setUploadError(null);
        const buffer = await file.arrayBuffer();
        const { analysis: parsed } = analyzeStlArrayBuffer(buffer, file.name, activeMaterial);

        const newId = `upload-${Date.now()}`;
        customBuffersRef.current.set(newId, buffer);

        const newItem: PartQueueItem = {
          id: newId,
          fileName: file.name,
          displayName: file.name.replace(/\.stl$/i, ''),
          uploadedAtLabel: 'Just now',
          printerProfile: `${activeMaterial.process} · ${activeMaterial.shortName}`,
          materialId: activeMaterial.id,
          status: 'Pending Review',
          riskLevel: parsed.original.severity,
          overhangPct: parsed.original.overhangRatio,
          supportWasteGrams: parsed.original.estimatedSupportGrams,
          savedGrams: 0,
          dimensionsMm: parsed.original.boundingBox,
          triangleCount: parsed.triangleCount,
        };

        setPartQueue((prev) => [newItem, ...prev]);
        setActivePartId(newId);
        setOrientationMode('original');
        setCommittedEuler({ x: 0, y: 0, z: 0 });
        setPreviewEuler(null);
        setPreviewCandidateId(null);
        setSelectedRecommendationId(null);
        setActiveTab('preflight');
        setContextualEvent('model_uploaded');
      } catch (err) {
        setUploadError(
          err instanceof Error ? err.message : 'Unable to parse STL geometry payload.'
        );
      }
    },
    [activeMaterial]
  );

  // Orientation & Preview / Apply / Undo Controls
  const handleRotateAxis = useCallback(
    (axis: 'x' | 'y' | 'z', deltaDeg: number) => {
      const base = effectiveCommittedEuler;
      const rad = (deltaDeg * Math.PI) / 180;
      setPreviewEuler(null);
      setPreviewCandidateId(null);
      setCommittedEuler({
        ...base,
        [axis]: base[axis] + rad,
      });
      setOrientationMode('custom');
      setSelectedRecommendationId(null);
    },
    [effectiveCommittedEuler]
  );

  const handleResetOrientation = useCallback(() => {
    const snap = captureSnapshot();
    setDecisionHistory((prev) =>
      pushDecisionHistory(prev, {
        action: 'RESET',
        label: 'Reset to Original Orientation (0°, 0°, 0°)',
        previousState: snap,
      })
    );
    pushLabLog({
      action: 'RESTORE',
      title: 'Reset orientation to Original CAD pose',
      previousStateSummary: `Pose ${formatEulerDeg(snap.euler)}`,
      newStateSummary: 'Original (0°/0°/0°)',
      isCommittedDecision: true,
      reversible: true,
      snapshot: snap,
    });
    setPreviewEuler(null);
    setPreviewLabel(undefined);
    setPreviewCandidateId(null);
    setOrientationMode('original');
    setCommittedEuler({ x: 0, y: 0, z: 0 });
    setSelectedRecommendationId(null);
  }, [captureSnapshot, pushLabLog]);

  const handlePreviewEuler = useCallback(
    (euler: OrientationEuler, label: string, candidateId?: string) => {
      setPreviewEuler(euler);
      setPreviewLabel(label);
      setPreviewCandidateId(candidateId ?? null);
      pushLabLog({
        action: 'PREVIEW',
        title: `Previewed ${label}`,
        previousStateSummary: `Applied ${formatEulerDeg(effectiveCommittedEuler)}`,
        newStateSummary: `Temporary preview ${formatEulerDeg(euler)} (not applied)`,
        isCommittedDecision: false,
        reversible: false,
      });
      setStatusBanner({
        message: `Previewing ${label} (temporary — applied configuration is unchanged).`,
        tone: 'warning',
      });
      setContextualEvent('alternative_previewed');
    },
    [effectiveCommittedEuler, pushLabLog]
  );

  const handleCancelPreview = useCallback(() => {
    setPreviewEuler(null);
    setPreviewLabel(undefined);
    setPreviewCandidateId(null);
    setStatusBanner({
      message: 'Preview cancelled — restored your applied configuration.',
      tone: 'info',
    });
  }, []);

  const handleApplyCandidate = useCallback(
    (candidate: EvaluatedOrientationCandidate, commitPreferences = false) => {
      const snap = captureSnapshot();
      const nextSettings: ManufacturingSettings = commitPreferences
        ? {
            ...manufacturingSettings,
            overhangThresholdDeg: sandboxOverhangDeg,
            layerHeightMm: sandboxLayerHeightMm,
            weights: normalizePreferenceWeights(sandboxWeights).weights,
          }
        : manufacturingSettings;

      if (commitPreferences) {
        setManufacturingSettings(nextSettings);
      }

      setCommittedEuler({ ...candidate.euler });
      setOrientationMode(candidate.isOriginal ? 'original' : 'custom');
      setPreviewEuler(null);
      setPreviewLabel(undefined);
      setPreviewCandidateId(null);
      setSandboxActive(false);
      setSelectedRecommendationId(null);

      setDecisionHistory((prev) =>
        pushDecisionHistory(prev, {
          action: 'ACCEPT',
          label: `Applied ${candidate.label} (${candidate.rotationDeg.x}°, ${candidate.rotationDeg.y}°, ${candidate.rotationDeg.z}°)`,
          previousState: snap,
        })
      );

      pushLabLog({
        action: 'APPLY',
        title: `Applied ${candidate.label}`,
        previousStateSummary: `Pose ${formatEulerDeg(snap.euler)}`,
        newStateSummary: `${candidate.label} (${candidate.rotationDeg.x}°/${candidate.rotationDeg.y}°/${candidate.rotationDeg.z}°)${commitPreferences ? ' + updated preferences' : ''}`,
        isCommittedDecision: true,
        reversible: true,
        snapshot: snap,
      });

      setOptimizedPartIds((prev) => ({ ...prev, [activeQueueItem.id]: true }));
      const evalApplied = evaluateOrientation(positions, candidate.euler, activeMaterial, {
        overhangThresholdDeg: nextSettings.overhangThresholdDeg,
        buildPlateMm: nextSettings.buildPlateMm,
        layerHeightMm: nextSettings.layerHeightMm,
      });
      const savedGrams = Number(
        Math.max(0, analysis.original.estimatedSupportGrams - evalApplied.estimatedSupportGrams).toFixed(1)
      );

      setPartQueue((prev) =>
        prev.map((item) =>
          item.id === activeQueueItem.id
            ? {
                ...item,
                status: item.status === 'Dispatched' ? 'Dispatched' : 'Optimized',
                riskLevel: evalApplied.severity,
                overhangPct: evalApplied.overhangRatio,
                supportWasteGrams: evalApplied.estimatedSupportGrams,
                savedGrams,
                dimensionsMm: evalApplied.boundingBox,
              }
            : item
        )
      );

      setStatusBanner({
        message: `Applied ${candidate.label} (${candidate.rotationDeg.x}°, ${candidate.rotationDeg.y}°, ${candidate.rotationDeg.z}°).`,
        tone: 'success',
        canUndo: true,
      });
    },
    [
      captureSnapshot,
      manufacturingSettings,
      sandboxOverhangDeg,
      sandboxLayerHeightMm,
      sandboxWeights,
      pushLabLog,
      activeQueueItem.id,
      positions,
      activeMaterial,
      analysis.original.estimatedSupportGrams,
    ]
  );

  const handleApplyPreferencesOnly = useCallback(() => {
    const snap = captureSnapshot();
    const prevNorm = normalizePreferenceWeights(manufacturingSettings.weights);
    const nextNorm = normalizePreferenceWeights(sandboxWeights);

    setManufacturingSettings((prev) => ({
      ...prev,
      overhangThresholdDeg: sandboxOverhangDeg,
      layerHeightMm: sandboxLayerHeightMm,
      weights: nextNorm.weights,
    }));
    setSandboxActive(false);

    setDecisionHistory((prev) =>
      pushDecisionHistory(prev, {
        action: 'WHAT_IF_APPLY',
        label: `Applied preferences (${nextNorm.supportPct}%/${nextNorm.heightPct}%/${nextNorm.stabilityPct}%)`,
        previousState: snap,
      })
    );

    pushLabLog({
      action: 'PREFERENCE_CHANGE',
      title: 'Applied updated preference weights',
      previousStateSummary: `Weights ${prevNorm.supportPct}%/${prevNorm.heightPct}%/${prevNorm.stabilityPct}%`,
      newStateSummary: `Weights ${nextNorm.supportPct}%/${nextNorm.heightPct}%/${nextNorm.stabilityPct}%`,
      isCommittedDecision: true,
      reversible: true,
      snapshot: snap,
    });

    setStatusBanner({
      message: `Applied preference weights (${nextNorm.supportPct}% / ${nextNorm.heightPct}% / ${nextNorm.stabilityPct}%).`,
      tone: 'success',
      canUndo: true,
    });
  }, [
    captureSnapshot,
    manufacturingSettings.weights,
    sandboxWeights,
    sandboxOverhangDeg,
    sandboxLayerHeightMm,
    pushLabLog,
  ]);

  const handleDiscardExperiment = useCallback(() => {
    setSandboxWeights(manufacturingSettings.weights);
    setSandboxOverhangDeg(manufacturingSettings.overhangThresholdDeg);
    setSandboxLayerHeightMm(manufacturingSettings.layerHeightMm);
    setPreviewEuler(null);
    setPreviewLabel(undefined);
    setPreviewCandidateId(null);
    setSandboxActive(false);
    pushLabLog({
      action: 'DISCARD_SANDBOX',
      title: 'Discarded temporary Sandbox experiment',
      previousStateSummary: 'Temporary sandbox weights/preview',
      newStateSummary: `Restored applied configuration (${formatEulerDeg(effectiveCommittedEuler)})`,
      isCommittedDecision: false,
      reversible: false,
    });
    setStatusBanner({
      message: 'Sandbox experiment discarded — applied configuration remains unchanged.',
      tone: 'info',
    });
  }, [manufacturingSettings, effectiveCommittedEuler, pushLabLog]);

  const handleResetExperimentToDefaults = useCallback(() => {
    const def = getDefaultManufacturingSettings(activeMaterial);
    setSandboxWeights(def.weights);
    setSandboxOverhangDeg(def.overhangThresholdDeg);
    setSandboxLayerHeightMm(def.layerHeightMm);
    setStatusBanner({
      message: 'Sandbox sliders reset to process defaults (temporary until applied).',
      tone: 'info',
    });
  }, [activeMaterial]);

  const handleUndoLastDecision = useCallback(() => {
    const { snapshot, entry, remaining } = popUndoDecision(decisionHistory);
    if (!snapshot || !entry) return;

    setDecisionHistory(remaining);
    setOrientationMode(snapshot.orientationMode);
    setCommittedEuler(snapshot.euler);
    setOptimizationMode(snapshot.optimizationMode);
    setManufacturingSettings(snapshot.settings);
    setSandboxWeights(snapshot.settings.weights);
    setSandboxOverhangDeg(snapshot.settings.overhangThresholdDeg);
    setSandboxLayerHeightMm(snapshot.settings.layerHeightMm);
    setPreviewEuler(null);
    setPreviewLabel(undefined);
    setPreviewCandidateId(null);

    pushLabLog({
      action: 'UNDO',
      title: `Undid: ${entry.label}`,
      previousStateSummary: `Current ${formatEulerDeg(effectiveCommittedEuler)}`,
      newStateSummary: `Restored ${formatEulerDeg(snapshot.euler)}`,
      isCommittedDecision: true,
      reversible: false,
    });

    setStatusBanner({
      message: `Undid "${entry.label}" and restored previous state.`,
      tone: 'info',
    });
  }, [decisionHistory, effectiveCommittedEuler, pushLabLog]);

  const handleApplyLegacyOptimization = useCallback(() => {
    handleApplyCandidate(optimizationResult.bestCandidate, false);
  }, [handleApplyCandidate, optimizationResult.bestCandidate]);

  const handleApplyRecommendation = useCallback(
    (rec: ExplorableRecommendation) => {
      if (!rec.canApplyAutomatically || !rec.proposedEuler) return;
      const matched =
        optimizationResult.candidates.find(
          (c) =>
            Math.abs(c.euler.x - rec.proposedEuler!.x) < 1e-3 &&
            Math.abs(c.euler.y - rec.proposedEuler!.y) < 1e-3 &&
            Math.abs(c.euler.z - rec.proposedEuler!.z) < 1e-3
        ) ?? optimizationResult.bestCandidate;
      handleApplyCandidate(matched, false);
    },
    [optimizationResult, handleApplyCandidate]
  );

  const handleRejectItem = useCallback(
    (
      itemId: string,
      itemLabel: string,
      reason?: RejectionReasonCode,
      customNote?: string
    ) => {
      setRejectedRecords((prev) => recordRejection(prev, itemId, reason, customNote));
      pushLabLog({
        action: 'REJECT',
        title: `Rejected ${itemLabel}`,
        previousStateSummary: 'Active recommendation',
        newStateSummary: 'Dismissed by user',
        reason: customNote?.trim() || reason?.replace(/_/g, ' '),
        isCommittedDecision: false,
        reversible: false,
      });
      setStatusBanner({
        message: `Rejected "${itemLabel}". Your applied configuration was not changed.`,
        tone: 'info',
      });
      setContextualEvent('recommendation_rejected');
    },
    [pushLabLog]
  );

  const handleRestoreRejected = useCallback((itemId: string) => {
    setRejectedRecords((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }, []);

  const handleSubmitFeedback = useCallback(
    (recId: string, rating: FeedbackRating, clarityChoice?: ClarityImprovementCode) => {
      setFeedbackRecords((prev) => recordFeedback(prev, recId, rating, clarityChoice));
    },
    []
  );

  const handleDispatchToPrinter = useCallback(
    (printerId: string) => {
      const targetPrinter = printers.find((p) => p.id === printerId);
      if (!targetPrinter || targetPrinter.status !== 'Online') return;

      setPrinters((prev) =>
        prev.map((p) =>
          p.id === printerId
            ? {
                ...p,
                status: 'Printing',
                activeJobName: activeQueueItem.fileName,
                remainingMin: Math.max(24, activeMetrics.estimatedPrintTimeMin),
              }
            : p
        )
      );

      setPartQueue((prev) =>
        prev.map((item) =>
          item.id === activeQueueItem.id
            ? {
                ...item,
                status: 'Dispatched',
                dispatchedUnit: targetPrinter.name,
              }
            : item
        )
      );
    },
    [printers, activeQueueItem, activeMetrics.estimatedPrintTimeMin]
  );

  const handleExportReport = useCallback(() => {
    const payload = {
      generator: 'PrintSight Enterprise AM Pre-Flight eXAI',
      timestamp: new Date().toISOString(),
      fileName: analysis.fileName,
      material: activeMaterial.name,
      process: activeMaterial.process,
      overhangThresholdDeg: manufacturingSettings.overhangThresholdDeg,
      activePose: orientationMode,
      committedEulerDeg: formatEulerDeg(effectiveCommittedEuler),
      originalMetrics: analysis.original,
      recommendedPose: optimizationResult.bestCandidate.label,
      topThreeCandidates: optimizationResult.topRecommendations,
      manufacturingAdvisorSummary: {
        overallSeverity: advisorReport.overallSeverity,
        heuristicManufacturabilityScore: advisorReport.heuristicManufacturabilityScore,
        findingsCount: advisorReport.findings.length,
        assumptions: advisorReport.assumptions,
      },
      geometryMath: analysis.geometryMathSteps,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${analysis.fileName.replace(/\.stl$/i, '')}_preflight_report.json`;
    link.click();
    URL.revokeObjectURL(url);
  }, [
    analysis,
    activeMaterial,
    manufacturingSettings.overhangThresholdDeg,
    orientationMode,
    effectiveCommittedEuler,
    optimizationResult,
    advisorReport,
  ]);

  const activeGuidance = useMemo(
    () =>
      resolveContextualGuidance(
        contextualEvent,
        uxPreferences.experienceMode,
        dismissedGuidance
      ),
    [contextualEvent, uxPreferences.experienceMode, dismissedGuidance]
  );

  const handleContextualAction = useCallback(
    (item: ContextualGuidanceItem) => {
      if (item.targetTab) setActiveTab(item.targetTab);
      if (item.inspectorTab) setActiveInspectorTab(item.inspectorTab);
      if (item.openExplanation && recommendations[0]) {
        setActiveExplanationId(recommendations[0].id);
      }
      setDismissedGuidance((prev) => ({ ...prev, [item.id]: true }));
    },
    [recommendations]
  );

  const initialNestingSpecs: NestingPartSpec[] = useMemo(
    () => [
      {
        instanceId: 'nest-bracket-1',
        partId: 'bracket',
        name: 'Bracket_X34_v2',
        sampleId: 'bracket',
        dimensionsMm: { x: 92, y: 64, z: 72 },
        volumeCm3: 118,
        colorHex: '#0096D6',
      },
      {
        instanceId: 'nest-enclosure-1',
        partId: 'enclosure',
        name: 'Enclosure_Top_v4',
        sampleId: 'enclosure',
        dimensionsMm: { x: 112, y: 84, z: 48 },
        volumeCm3: 146,
        colorHex: '#38BDF8',
      },
      {
        instanceId: 'nest-impeller-1',
        partId: 'impeller',
        name: 'Turbine_Impeller_R4',
        sampleId: 'impeller',
        dimensionsMm: { x: 92, y: 52, z: 92 },
        volumeCm3: 94,
        colorHex: '#818CF8',
      },
      {
        instanceId: 'nest-manifold-1',
        partId: 'manifold',
        name: 'Manifold_Block_M8',
        sampleId: 'manifold',
        dimensionsMm: { x: 94, y: 52, z: 62 },
        volumeCm3: 132,
        colorHex: '#2DD4BF',
      },
    ],
    []
  );

  const queueWarningCount = useMemo(
    () => partQueue.filter((item) => item.status === 'Pending Review').length,
    [partQueue]
  );

  if (!authReady && !previewBypassed) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--ps-canvas)] text-[var(--ps-muted)] text-[13px] font-mono">
        Initializing PrintSight Employee Session…
      </div>
    );
  }

  if (!user && !previewBypassed) {
    return (
      <EmployeeLoginScreen
        themePreference={themePreference}
        onSelectTheme={handleChangeTheme}
        onSignInGoogle={handleSignInGoogle}
        onContinuePreview={() => setPreviewBypassed(true)}
      />
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--ps-canvas)] text-[var(--ps-ink)] overflow-hidden">
      <TopNav
        activeTab={activeTab}
        onSelectTab={handleSelectNavTab}
        activeMaterial={activeMaterial}
        onLoadSample={handleLoadSample}
        onUploadFile={handleUploadFile}
        queueWarningCount={queueWarningCount}
        user={user}
        onOpenSettings={() => setSettingsOpen(true)}
        experienceMode={uxPreferences.experienceMode}
        onChangeExperienceMode={handleChangeExperienceMode}
        hasUnsavedSandbox={hasUnsavedSandbox}
        openUploadSignal={openUploadSignal}
      />

      {/* Subtle Experience Mode Switch Confirmation */}
      {modeToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="experience-mode-toast"
          className="shrink-0 bg-[var(--ps-success-bg)] border-b border-[var(--ps-success-border)] px-4 sm:px-6 py-1.5 text-[12px] text-[var(--ps-success)] font-semibold flex items-center justify-between"
        >
          <span>{modeToast}</span>
          <button
            type="button"
            onClick={() => setModeToast(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Phase 5A Contextual Next-Step Guidance */}
      <ContextualGuidanceBar
        guidance={activeGuidance}
        onAction={handleContextualAction}
        onDismiss={(id) => setDismissedGuidance((prev) => ({ ...prev, [id]: true }))}
      />

      {uploadError && (
        <div
          role="alert"
          className="shrink-0 bg-[var(--ps-danger-bg)] border-b border-[var(--ps-danger-border)] px-4 sm:px-6 py-2 text-[12px] text-[var(--ps-danger)] font-medium flex items-center justify-between"
        >
          <span>STL Upload Error: {uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <main className="flex-1 flex min-h-0 overflow-hidden">
        {activeTab === 'preflight' && (
          <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
            <PrintViewport
              positions={positions}
              fileName={analysis.fileName}
              activeMaterial={activeMaterial}
              orientationEuler={displayedEuler}
              orientationMode={orientationMode}
              supportReductionPct={analysis.supportReductionPct}
              recommendedLabel={optimizationResult.bestCandidate.label}
              effectiveTheme={effectiveTheme}
              buildPlateMm={manufacturingSettings.buildPlateMm}
              overhangThresholdDeg={manufacturingSettings.overhangThresholdDeg}
              activeHighlight={activeViewportHighlight}
              allHighlightableRegions={allHighlightableRegions}
              isPreviewing={previewEuler !== null}
              previewLabel={previewLabel}
              onSelectMode={(mode) => {
                setPreviewEuler(null);
                setPreviewCandidateId(null);
                setOrientationMode(mode);
              }}
              onRotateAxis={handleRotateAxis}
              onResetOrientation={handleResetOrientation}
              onDropStlFile={handleUploadFile}
              onSelectRegionId={(id) => {
                setSelectedRecommendationId(id);
                setActiveInspectorTab('explorer');
                setActiveExplanationId(id);
              }}
              onClearHighlight={() => setSelectedRecommendationId(null)}
            />
            <DiagnosticPanel
              activeInspectorTab={activeInspectorTab}
              onChangeInspectorTab={setActiveInspectorTab}
              experienceMode={uxPreferences.experienceMode}
              analysis={analysis}
              activeMetrics={activeMetrics}
              activeMaterial={activeMaterial}
              orientationMode={orientationMode}
              isOptimizedSaved={Boolean(optimizedPartIds[activeQueueItem.id])}
              optimizationResult={optimizationResult}
              optimizationMode={optimizationMode}
              manufacturingSettings={manufacturingSettings}
              committedEuler={effectiveCommittedEuler}
              previewEuler={previewEuler}
              onChangeOptimizationMode={(mode) => {
                setOptimizationMode(mode);
                setPreviewEuler(null);
                setPreviewCandidateId(null);
              }}
              onUpdateManufacturingSettings={(next) => {
                setManufacturingSettings(next);
                setSandboxWeights(next.weights);
                setSandboxOverhangDeg(next.overhangThresholdDeg);
                setSandboxLayerHeightMm(next.layerHeightMm);
              }}
              onPreviewCandidate={(c) => handlePreviewEuler(c.euler, c.label, c.id)}
              onCancelPreview={handleCancelPreview}
              onApplyCandidate={(c) => handleApplyCandidate(c, false)}
              advisorReport={advisorReport}
              recommendations={recommendations}
              advisorConfig={advisorConfig}
              explanationLevel={uxPreferences.explanationDepth}
              selectedRecommendationId={selectedRecommendationId}
              activeExplanationId={activeExplanationId}
              rejectedRecords={rejectedRecords}
              feedbackRecords={feedbackRecords}
              decisionHistory={decisionHistory}
              onChangeExplanationLevel={handleChangeExplanationDepth}
              onUpdateAdvisorConfig={setAdvisorConfig}
              onSelectRecommendation={(rec) => {
                setSelectedRecommendationId(rec.id);
                setContextualEvent('recommendation_viewed');
              }}
              onOpenExplanation={setActiveExplanationId}
              onPreviewOrientation={(euler, label) => handlePreviewEuler(euler, label)}
              onApplyRecommendation={handleApplyRecommendation}
              onRejectRecommendation={(recId, reason, note) => {
                const target = recommendations.find((r) => r.id === recId);
                handleRejectItem(recId, target?.title ?? 'Recommendation', reason, note);
              }}
              onRestoreRejected={handleRestoreRejected}
              onUndoLastDecision={handleUndoLastDecision}
              onSubmitFeedback={handleSubmitFeedback}
              onApplyOptimization={handleApplyLegacyOptimization}
              onRevertOriginal={handleResetOrientation}
              onOpenMaterialLibrary={() => handleSelectNavTab('materials')}
              onOpenDecisionLab={() => handleSelectNavTab('decision_lab')}
              onExportReport={handleExportReport}
            />
          </div>
        )}

        {activeTab === 'decision_lab' && (
          <DecisionLabView
            fileName={analysis.fileName}
            positions={positions}
            activeMaterial={activeMaterial}
            committedEuler={effectiveCommittedEuler}
            committedSettings={manufacturingSettings}
            committedOptimizationMode={optimizationMode}
            baselineOptimization={optimizationResult}
            advisorReport={advisorReport}
            explanationLevel={uxPreferences.explanationDepth}
            experienceMode={uxPreferences.experienceMode}
            effectiveTheme={effectiveTheme}
            sandboxActive={sandboxActive}
            sandboxWeights={sandboxWeights}
            sandboxOverhangDeg={sandboxOverhangDeg}
            sandboxLayerHeightMm={sandboxLayerHeightMm}
            previewCandidateId={previewCandidateId}
            labHistory={labHistory}
            rejectedRecords={rejectedRecords}
            statusBanner={statusBanner}
            onChangeExplanationLevel={handleChangeExplanationDepth}
            onToggleSandboxMode={(next) => {
              setSandboxActive(next);
              setStatusBanner({
                message: next
                  ? 'Entered Sandbox Mode: changes remain temporary until you apply them.'
                  : 'Exited Sandbox Mode indicator.',
                tone: 'info',
              });
            }}
            onUpdateSandboxWeights={(nextWeights) => {
              setSandboxActive(true);
              setSandboxWeights(nextWeights);
            }}
            onUpdateSandboxOverhang={(deg) => {
              setSandboxActive(true);
              setSandboxOverhangDeg(deg);
            }}
            onUpdateSandboxLayerHeight={(mm) => {
              setSandboxActive(true);
              setSandboxLayerHeightMm(mm);
            }}
            onPreviewCandidate={(c) => handlePreviewEuler(c.euler, c.label, c.id)}
            onCancelPreview={handleCancelPreview}
            onApplyCandidateAndPreferences={(c, commitPrefs) =>
              handleApplyCandidate(c, commitPrefs)
            }
            onApplyPreferencesOnly={handleApplyPreferencesOnly}
            onDiscardExperiment={handleDiscardExperiment}
            onResetExperimentToDefaults={handleResetExperimentToDefaults}
            onRejectCandidate={handleRejectItem}
            onRestoreRejected={handleRestoreRejected}
            onUndoLastDecision={handleUndoLastDecision}
            onBackToPreFlight={() => handleSelectNavTab('preflight')}
            onDismissStatusBanner={() => setStatusBanner(null)}
          />
        )}

        {activeTab === 'fleet' && (
          <FleetDashboard
            partQueue={partQueue}
            activePartId={activeQueueItem.id}
            printers={printers}
            onInspectPart={handleInspectPart}
            onDispatchToPrinter={handleDispatchToPrinter}
            onUploadFile={handleUploadFile}
          />
        )}

        {activeTab === 'nesting' && (
          <ChamberNestingView
            initialSpecs={initialNestingSpecs}
            effectiveTheme={effectiveTheme}
          />
        )}

        {activeTab === 'materials' && (
          <MaterialLibraryView
            activeMaterialId={activeMaterialId}
            onSelectMaterial={handleSelectMaterial}
            onGoToPreFlight={() => handleSelectNavTab('preflight')}
          />
        )}
      </main>

      {/* Unsaved Sandbox Navigation Guard Modal (Phase 4 UX Audit Step 5) */}
      {pendingNavTab && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sandbox-guard-title"
          data-testid="sandbox-navigation-guard"
        >
          <div className="w-full max-w-md bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-lg shadow-2xl p-5 space-y-4">
            <div>
              <h2 id="sandbox-guard-title" className="text-[16px] font-bold text-[var(--ps-ink)]">
                Uncommitted Sandbox Experiment
              </h2>
              <p className="text-[12px] text-[var(--ps-body)] mt-1 leading-relaxed">
                You have temporary changes in Decision Lab Sandbox Mode. Choose whether to keep your temporary experiment during this session or discard it before leaving.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingNavTab(null)}
                className="px-3 py-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[12px] font-semibold text-[var(--ps-ink)] cursor-pointer"
              >
                Stay in Decision Lab
              </button>
              <button
                type="button"
                onClick={() => {
                  const dest = pendingNavTab;
                  setPendingNavTab(null);
                  setActiveTab(dest);
                }}
                data-testid="sandbox-guard-keep-btn"
                className="px-3 py-1.5 rounded border border-[var(--ps-brand-border)] bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] text-[12px] font-semibold cursor-pointer"
              >
                Keep Experiment &amp; Leave
              </button>
              <button
                type="button"
                onClick={() => {
                  const dest = pendingNavTab;
                  handleDiscardExperiment();
                  setPendingNavTab(null);
                  setActiveTab(dest);
                }}
                data-testid="sandbox-guard-discard-btn"
                className="px-3 py-1.5 rounded bg-[var(--ps-danger)] text-white text-[12px] font-semibold cursor-pointer"
              >
                Discard &amp; Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phase 5A Personalized Onboarding Flow */}
      <OnboardingFlow
        open={onboardingOpen}
        initialGoal={uxPreferences.primaryGoal}
        initialMode={uxPreferences.experienceMode}
        hasLoadedModel={positions.length > 0}
        onComplete={handleCompleteOnboarding}
        onSkip={handleSkipOnboarding}
      />

      {/* Phase 5A Optional Interactive 6-Step Product Tour */}
      <ProductTourOverlay
        active={productTourActive}
        stepIndex={productTourStep}
        hasLoadedModel={positions.length > 0}
        onChangeStep={handleChangeTourStep}
        onExit={() => setProductTourActive(false)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        user={user}
        department={department}
        themePreference={themePreference}
        effectiveTheme={effectiveTheme}
        savingSync={savingSync}
        uxPreferences={uxPreferences}
        onChangeTheme={handleChangeTheme}
        onUpdateDepartment={handleUpdateDepartment}
        onSaveUxPreferences={(next) => {
          setUxPreferences(next);
          showModeNotice('Experience & personalization preferences saved locally.');
        }}
        onResetUxPreferences={() => {
          setUxPreferences({
            ...DEFAULT_UX_PREFERENCES,
            onboardingCompleted: true,
          });
          showModeNotice('Experience preferences reset to Standard Mode defaults.');
        }}
        onRestartOnboarding={() => setOnboardingOpen(true)}
        onLaunchProductTour={() => {
          setProductTourStep(0);
          setProductTourActive(true);
          setActiveTab('preflight');
        }}
        onSignInGoogle={handleSignInGoogle}
        onSignOut={handleSignOut}
      />
    </div>
  );
}
