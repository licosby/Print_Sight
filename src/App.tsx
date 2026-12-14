import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { TopNav } from './components/TopNav';
import { OrientationMode, PrintViewport } from './components/PrintViewport';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import { FleetDashboard } from './components/FleetDashboard';
import { ChamberNestingView } from './components/ChamberNestingView';
import { MaterialLibraryView } from './components/MaterialLibraryView';
import { EmployeeLoginScreen } from './components/EmployeeLoginScreen';
import { SettingsModal } from './components/SettingsModal';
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
  FleetPrinter,
  NavTabId,
  NestingPartSpec,
  OrientationEuler,
  PartQueueItem,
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

export default function App() {
  // Firebase Employee Auth & Settings State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [previewBypassed, setPreviewBypassed] = useState(false);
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

  // Workspace State
  const [activeTab, setActiveTab] = useState<NavTabId>('preflight');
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
  const [orientationMode, setOrientationMode] = useState<OrientationMode>('original');
  const [customEuler, setCustomEuler] = useState<OrientationEuler>({ x: 0, y: 0, z: 0 });
  const [uploadError, setUploadError] = useState<string | null>(null);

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

  // Hydrate private employee preferences from Firestore upon verified login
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
      // ignore storage quota issues
    }
  }, [activeMaterialId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_OPTIMIZED, JSON.stringify(optimizedPartIds));
    } catch {
      // ignore storage quota issues
    }
  }, [optimizedPartIds]);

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
          .then(() => {
            setHasRemotePrefsDoc(true);
          })
          .catch((err) => {
            console.error('Failed to save theme preference:', err);
          })
          .finally(() => {
            setSavingSync(false);
          });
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
          .then(() => {
            setHasRemotePrefsDoc(true);
          })
          .catch((err) => {
            console.error('Failed to save employee department:', err);
          })
          .finally(() => {
            setSavingSync(false);
          });
      }
    },
    [user, themePreference, activeMaterialId, hasRemotePrefsDoc]
  );

  const handleSelectMaterial = useCallback(
    (nextMaterialId: string) => {
      setActiveMaterialId(nextMaterialId);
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
          .catch((err) => {
            console.error('Failed to sync active material:', err);
          });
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

  const activeMaterial = useMemo(() => getMaterialById(activeMaterialId), [activeMaterialId]);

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

  const currentEuler: OrientationEuler = useMemo(() => {
    if (orientationMode === 'recommended') return analysis.recommended.euler;
    if (orientationMode === 'custom') return customEuler;
    return { x: 0, y: 0, z: 0 };
  }, [orientationMode, analysis.recommended.euler, customEuler]);

  const activeMetrics = useMemo(() => {
    if (orientationMode === 'original') return analysis.original;
    if (orientationMode === 'recommended') return analysis.recommended.metrics;
    return evaluateOrientation(positions, customEuler, activeMaterial);
  }, [orientationMode, analysis, positions, customEuler, activeMaterial]);

  const handleLoadSample = useCallback((sampleId: SampleModelId) => {
    setActivePartId(sampleId);
    setOrientationMode('original');
    setCustomEuler({ x: 0, y: 0, z: 0 });
    setActiveTab('preflight');
  }, []);

  const handleInspectPart = useCallback(
    (partId: string) => {
      const target = partQueue.find((p) => p.id === partId);
      if (!target) return;
      setActivePartId(partId);
      setOrientationMode(target.status === 'Optimized' ? 'recommended' : 'original');
      setCustomEuler({ x: 0, y: 0, z: 0 });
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
        setCustomEuler({ x: 0, y: 0, z: 0 });
        setActiveTab('preflight');
      } catch (err) {
        setUploadError(
          err instanceof Error ? err.message : 'Unable to parse STL geometry payload.'
        );
      }
    },
    [activeMaterial]
  );

  const handleRotateAxis = useCallback(
    (axis: 'x' | 'y' | 'z', deltaDeg: number) => {
      const base =
        orientationMode === 'recommended'
          ? analysis.recommended.euler
          : orientationMode === 'custom'
          ? customEuler
          : { x: 0, y: 0, z: 0 };
      const rad = (deltaDeg * Math.PI) / 180;
      setCustomEuler({
        ...base,
        [axis]: base[axis] + rad,
      });
      setOrientationMode('custom');
    },
    [orientationMode, analysis.recommended.euler, customEuler]
  );

  const handleResetOrientation = useCallback(() => {
    setOrientationMode('original');
    setCustomEuler({ x: 0, y: 0, z: 0 });
  }, []);

  const handleApplyOptimization = useCallback(() => {
    setOrientationMode('recommended');
    setOptimizedPartIds((prev) => ({ ...prev, [activeQueueItem.id]: true }));
    setPartQueue((prev) =>
      prev.map((item) =>
        item.id === activeQueueItem.id
          ? {
              ...item,
              status: item.status === 'Dispatched' ? 'Dispatched' : 'Optimized',
              riskLevel: analysis.recommended.metrics.severity,
              overhangPct: analysis.recommended.metrics.overhangRatio,
              supportWasteGrams: analysis.recommended.metrics.estimatedSupportGrams,
              savedGrams: analysis.wasteSavedGrams,
              dimensionsMm: analysis.recommended.metrics.boundingBox,
            }
          : item
      )
    );
  }, [activeQueueItem.id, analysis]);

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
      overhangThresholdDeg: activeMaterial.overhangThresholdDeg,
      activePose: orientationMode,
      originalMetrics: analysis.original,
      recommendedPose: analysis.recommended.label,
      recommendedMetrics: analysis.recommended.metrics,
      supportReductionPct: analysis.supportReductionPct,
      wasteSavedGrams: analysis.wasteSavedGrams,
      geometryMath: analysis.geometryMathSteps,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${analysis.fileName.replace(/\.stl$/i, '')}_preflight_report.json`;
    link.click();
    URL.revokeObjectURL(url);
  }, [analysis, activeMaterial, orientationMode]);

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

  // Brief auth initialization state before showing Employee Login or Workspace
  if (!authReady) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--ps-canvas)] text-[var(--ps-muted)] text-[13px] font-mono">
        Initializing PrintSight Employee Session…
      </div>
    );
  }

  // Gate workspace behind Employee Login screen (with Local Lab Preview fallback)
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
        onSelectTab={setActiveTab}
        activeMaterial={activeMaterial}
        onLoadSample={handleLoadSample}
        onUploadFile={handleUploadFile}
        queueWarningCount={queueWarningCount}
        user={user}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {uploadError && (
        <div className="bg-[var(--ps-danger-bg)] border-b border-[var(--ps-danger-border)] px-4 sm:px-6 py-2 text-[12px] text-[var(--ps-danger)] font-medium flex items-center justify-between">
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
              orientationEuler={currentEuler}
              orientationMode={orientationMode}
              supportReductionPct={analysis.supportReductionPct}
              recommendedLabel={analysis.recommendedActionLabel}
              effectiveTheme={effectiveTheme}
              onSelectMode={setOrientationMode}
              onRotateAxis={handleRotateAxis}
              onResetOrientation={handleResetOrientation}
              onDropStlFile={handleUploadFile}
            />
            <DiagnosticPanel
              analysis={analysis}
              activeMetrics={activeMetrics}
              activeMaterial={activeMaterial}
              orientationMode={orientationMode}
              isOptimizedSaved={Boolean(optimizedPartIds[activeQueueItem.id])}
              onApplyOptimization={handleApplyOptimization}
              onRevertOriginal={handleResetOrientation}
              onOpenMaterialLibrary={() => setActiveTab('materials')}
              onExportReport={handleExportReport}
            />
          </div>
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
            onGoToPreFlight={() => setActiveTab('preflight')}
          />
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        user={user}
        department={department}
        themePreference={themePreference}
        effectiveTheme={effectiveTheme}
        savingSync={savingSync}
        onChangeTheme={handleChangeTheme}
        onUpdateDepartment={handleUpdateDepartment}
        onSignInGoogle={handleSignInGoogle}
        onSignOut={handleSignOut}
      />
    </div>
  );
}
