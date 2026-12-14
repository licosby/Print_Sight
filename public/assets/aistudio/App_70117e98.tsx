import { useCallback, useMemo, useState } from 'react';
import * as THREE from 'three';
import { TopNav, NavTabId } from './components/TopNav';
import { PrintViewport, OrientationMode } from './components/PrintViewport';
import { DiagnosticPanel } from './components/DiagnosticPanel';
import {
  ChamberNestingStub,
  MaterialLoopStub,
  FleetHealthStub,
} from './components/StubTabs';
import {
  analyzeStlArrayBuffer,
  evaluateOrientation,
  OrientationMetrics,
  StlAnalysisResult,
} from './utils/stlAnalyzer';
import { SAMPLE_MODELS, SampleModelInfo } from './utils/sampleModels';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTabId>('preflight');
  const [stepAngleDeg, setStepAngleDeg] = useState<number>(90);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<StlAnalysisResult>(() => {
    const initialSample = SAMPLE_MODELS[0];
    return analyzeStlArrayBuffer(initialSample.build(), initialSample.fileName);
  });

  const [orientationMode, setOrientationMode] = useState<OrientationMode>('original');
  const [customQuat, setCustomQuat] = useState<THREE.Quaternion>(
    () => new THREE.Quaternion()
  );

  const currentMetrics: OrientationMetrics = useMemo(() => {
    if (orientationMode === 'original') {
      return analysis.originalMetrics;
    }
    if (orientationMode === 'recommended') {
      return analysis.recommended.metrics;
    }
    return evaluateOrientation(analysis.baseGeometry, customQuat);
  }, [analysis, orientationMode, customQuat]);

  const loadBuffer = useCallback((buffer: ArrayBuffer, fileName: string) => {
    try {
      setErrorBanner(null);
      const nextAnalysis = analyzeStlArrayBuffer(buffer, fileName);
      setAnalysis(nextAnalysis);
      setOrientationMode('original');
      setCustomQuat(new THREE.Quaternion());
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? `Failed to parse "${fileName}": ${err.message}`
          : `Failed to parse "${fileName}". Ensure it is a valid binary or ASCII STL.`
      );
    }
  }, []);

  const handleSelectSample = useCallback(
    (sample: SampleModelInfo) => {
      loadBuffer(sample.build(), sample.fileName);
    },
    [loadBuffer]
  );

  const handleUploadStlFile = useCallback(
    (file: File) => {
      if (!file.name.toLowerCase().endsWith('.stl')) {
        setErrorBanner('Only .stl meshes are supported in V1 Pre-Flight eXAI.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          loadBuffer(reader.result, file.name);
        }
      };
      reader.onerror = () => {
        setErrorBanner(`Could not read file "${file.name}".`);
      };
      reader.readAsArrayBuffer(file);
    },
    [loadBuffer]
  );

  const handleRotateAxis = useCallback(
    (axis: 'X' | 'Y' | 'Z') => {
      const rad = THREE.MathUtils.degToRad(stepAngleDeg);
      const axisVec =
        axis === 'X'
          ? new THREE.Vector3(1, 0, 0)
          : axis === 'Y'
          ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(0, 0, 1);

      const delta = new THREE.Quaternion().setFromAxisAngle(axisVec, rad);

      // Start from whichever orientation is currently visible
      const baseQ =
        orientationMode === 'original'
          ? new THREE.Quaternion()
          : orientationMode === 'recommended'
          ? new THREE.Quaternion(...analysis.recommended.quaternion)
          : customQuat.clone();

      const nextQ = delta.multiply(baseQ).normalize();
      setCustomQuat(nextQ);
      setOrientationMode('custom');
    },
    [analysis.recommended.quaternion, customQuat, orientationMode, stepAngleDeg]
  );

  const handleSelectOrientationMode = useCallback(
    (mode: 'original' | 'recommended') => {
      if (mode === 'original') {
        setCustomQuat(new THREE.Quaternion());
        setOrientationMode('original');
      } else {
        setCustomQuat(new THREE.Quaternion(...analysis.recommended.quaternion));
        setOrientationMode('recommended');
      }
    },
    [analysis.recommended.quaternion]
  );

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0B111A] text-[#F8FAFC]">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activePartName={analysis.fileName}
        onSelectSample={handleSelectSample}
        onUploadStlFile={handleUploadStlFile}
      />

      {errorBanner && (
        <div className="bg-[#FF6B4A]/15 border-b border-[#FF6B4A]/40 px-5 py-2 flex items-center justify-between text-xs text-[#FF6B4A]">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="font-mono underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <main className="flex flex-1 h-[calc(100vh-56px)] min-h-0 overflow-hidden">
        {activeTab === 'preflight' && (
          <>
            <PrintViewport
              fileName={analysis.fileName}
              metrics={currentMetrics}
              orientationMode={orientationMode}
              supportSavedPct={analysis.recommended.supportSavedPct}
              hasRecommendation={analysis.recommended.axis !== 'NONE'}
              stepAngleDeg={stepAngleDeg}
              onStepAngleChange={setStepAngleDeg}
              onRotateAxis={handleRotateAxis}
              onResetOrientation={() => handleSelectOrientationMode('original')}
              onSelectOrientationMode={handleSelectOrientationMode}
              onDropStlFile={handleUploadStlFile}
            />
            <DiagnosticPanel
              analysis={analysis}
              currentMetrics={currentMetrics}
              orientationMode={orientationMode}
              onRevert={() => handleSelectOrientationMode('original')}
              onApplyOptimization={() => handleSelectOrientationMode('recommended')}
            />
          </>
        )}

        {activeTab === 'nesting' && <ChamberNestingStub />}
        {activeTab === 'material' && <MaterialLoopStub />}
        {activeTab === 'fleet' && <FleetHealthStub />}
      </main>
    </div>
  );
}

export default App;
