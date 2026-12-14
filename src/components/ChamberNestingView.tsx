import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  NestingPartSpec,
  NestingPlacement,
  SampleModelId,
} from '../types/printsight';
import {
  autoPackChamber,
  buildUnpackedChamberLayout,
  THERMAL_CLEARANCE_MIN_MM,
} from '../utils/chamberNesting';
import { BUILD_VOLUME } from '../utils/stlAnalyzer';
import { SAMPLE_MODELS } from '../utils/sampleModels';
import { detectSoftwareWebGL, paceAfterDraw } from '../utils/webglHelpers';

interface ChamberNestingViewProps {
  initialSpecs: NestingPartSpec[];
  effectiveTheme: 'light' | 'dark';
}

interface ChamberThemeHandles {
  scene: THREE.Scene;
  hemi: THREE.HemisphereLight;
  floorMat: THREE.MeshStandardMaterial;
  chamberMat: THREE.LineBasicMaterial;
  gridLight: THREE.GridHelper;
  gridDark: THREE.GridHelper;
}

export const ChamberNestingView: React.FC<ChamberNestingViewProps> = ({
  initialSpecs,
  effectiveTheme,
}) => {
  const [partSpecs, setPartSpecs] = useState<NestingPartSpec[]>(initialSpecs);
  const [isAutoPacked, setIsAutoPacked] = useState(false);
  const [gapMm, setGapMm] = useState<number>(10);

  const chamberState = useMemo(() => {
    return isAutoPacked ? autoPackChamber(partSpecs, gapMm) : buildUnpackedChamberLayout(partSpecs);
  }, [partSpecs, isAutoPacked, gapMm]);

  const { placements, metrics } = chamberState;

  const mountRef = useRef<HTMLDivElement>(null);
  const partsGroupRef = useRef<THREE.Group | null>(null);
  const themeHandlesRef = useRef<ChamberThemeHandles | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const isSoftwareGlRef = useRef<boolean>(false);
  const initialThemeRef = useRef<'light' | 'dark'>(effectiveTheme);

  // Initialize 3D Chamber scene once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isDarkInit = initialThemeRef.current === 'dark';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDarkInit ? '#0B111A' : '#EEF2F6');

    const w = Math.max(mount.clientWidth, 300);
    const h = Math.max(mount.clientHeight, 300);

    const camera = new THREE.PerspectiveCamera(40, w / h, 1, 2400);
    camera.up.set(0, 0, 1);
    camera.position.set(310, -325, 255);

    const probe = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    const isSoftwareGl = detectSoftwareWebGL(probe);
    isSoftwareGlRef.current = isSoftwareGl;

    let renderer = probe;
    if (isSoftwareGl) {
      probe.dispose();
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'default',
        preserveDrawingBuffer: true,
      });
    }

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = false;

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(
      isDarkInit ? 0xdbeafe : 0xffffff,
      isDarkInit ? 0x1e293b : 0xcbd5e1,
      isDarkInit ? 0.68 : 0.78
    );
    hemi.position.set(0, 0, 350);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffaf2, 1.25);
    key.position.set(240, -200, 320);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x93c5fd, 0.55);
    rim.position.set(-240, 220, 160);
    scene.add(rim);

    const floorGeo = new THREE.PlaneGeometry(BUILD_VOLUME.x, BUILD_VOLUME.y);
    const floorMat = new THREE.MeshStandardMaterial({
      color: isDarkInit ? 0x111a28 : 0xffffff,
      roughness: 0.9,
      metalness: 0.04,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(0, 0, -0.3);
    scene.add(floor);

    const gridLight = new THREE.GridHelper(BUILD_VOLUME.x, 8, 0x94a3b8, 0xd8dde6);
    gridLight.rotation.x = Math.PI / 2;
    gridLight.position.set(0, 0, -0.1);
    gridLight.visible = !isDarkInit;
    scene.add(gridLight);

    const gridDark = new THREE.GridHelper(BUILD_VOLUME.x, 8, 0x334155, 0x1e293b);
    gridDark.rotation.x = Math.PI / 2;
    gridDark.position.set(0, 0, -0.1);
    gridDark.visible = isDarkInit;
    scene.add(gridDark);

    const chamberGeo = new THREE.BoxGeometry(BUILD_VOLUME.x, BUILD_VOLUME.y, BUILD_VOLUME.z);
    const chamberEdges = new THREE.EdgesGeometry(chamberGeo);
    chamberGeo.dispose();
    const chamberMat = new THREE.LineBasicMaterial({
      color: isDarkInit ? 0x3b82f6 : 0x024ad8,
      transparent: true,
      opacity: 0.55,
    });
    const chamberLines = new THREE.LineSegments(chamberEdges, chamberMat);
    chamberLines.position.set(0, 0, BUILD_VOLUME.z / 2);
    scene.add(chamberLines);

    const partsGroup = new THREE.Group();
    scene.add(partsGroup);
    partsGroupRef.current = partsGroup;

    themeHandlesRef.current = {
      scene,
      hemi,
      floorMat,
      chamberMat,
      gridLight,
      gridDark,
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 75);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 120;
    controls.maxDistance = 820;
    controls.update();

    let dirty = false;
    let inFlight = false;
    let cancelPace: (() => void) | null = null;

    const drawFrame = () => {
      dirty = false;
      inFlight = true;
      if (!isSoftwareGl && controls.enableDamping) controls.update();
      renderer.render(scene, camera);
      cancelPace = paceAfterDraw(renderer, isSoftwareGl, () => {
        inFlight = false;
        if (dirty) drawFrame();
      });
    };

    const requestRender = () => {
      dirty = true;
      if (!inFlight) drawFrame();
    };
    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nw = Math.max(Math.floor(entry.contentRect.width), 200);
        const nh = Math.max(Math.floor(entry.contentRect.height), 200);
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
        requestRender();
      }
    });
    ro.observe(mount);
    requestRender();

    return () => {
      if (cancelPace) cancelPace();
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      envTarget.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      chamberEdges.dispose();
      chamberMat.dispose();
      renderer.dispose();
    };
  }, []);

  // Dynamically switch 3D chamber sky/bed/grid on Light/Dark change
  useEffect(() => {
    const h = themeHandlesRef.current;
    if (!h) return;
    const isDark = effectiveTheme === 'dark';

    h.scene.background = new THREE.Color(isDark ? '#0B111A' : '#EEF2F6');
    h.hemi.color.setHex(isDark ? 0xdbeafe : 0xffffff);
    h.hemi.groundColor.setHex(isDark ? 0x1e293b : 0xcbd5e1);
    h.hemi.intensity = isDark ? 0.68 : 0.78;
    h.floorMat.color.setHex(isDark ? 0x111a28 : 0xffffff);
    h.chamberMat.color.setHex(isDark ? 0x3b82f6 : 0x024ad8);
    h.gridLight.visible = !isDark;
    h.gridDark.visible = isDark;

    requestRenderRef.current();
  }, [effectiveTheme]);

  // Sync 3D nested part solids & thermal clearance envelopes
  useEffect(() => {
    const group = partsGroupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }

    for (const p of placements) {
      const itemGroup = buildCompositeNestedPart(p, effectiveTheme === 'dark');
      itemGroup.position.set(p.position.x, p.position.y, p.position.z);
      group.add(itemGroup);
    }

    if (metrics.usedHeightMm > 2) {
      const planeGeo = new THREE.PlaneGeometry(BUILD_VOLUME.x - 4, BUILD_VOLUME.y - 4);
      const planeMat = new THREE.MeshBasicMaterial({
        color: effectiveTheme === 'dark' ? 0x3b82f6 : 0x024ad8,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const zPlane = new THREE.Mesh(planeGeo, planeMat);
      zPlane.position.set(0, 0, metrics.usedHeightMm);
      group.add(zPlane);
    }

    requestRenderRef.current();
  }, [placements, metrics.usedHeightMm, effectiveTheme]);

  const handleAddSample = (sampleId: SampleModelId) => {
    const def = SAMPLE_MODELS.find((s) => s.id === sampleId) ?? SAMPLE_MODELS[0];
    const sizeMap: Record<SampleModelId, { x: number; y: number; z: number; vol: number }> = {
      bracket: { x: 92, y: 64, z: 72, vol: 118 },
      enclosure: { x: 112, y: 84, z: 48, vol: 146 },
      impeller: { x: 92, y: 52, z: 92, vol: 94 },
      manifold: { x: 94, y: 52, z: 62, vol: 132 },
    };
    const dims = sizeMap[sampleId];
    setPartSpecs((prev) => [
      ...prev,
      {
        instanceId: `${sampleId}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        partId: sampleId,
        name: def.displayName,
        sampleId,
        dimensionsMm: { x: dims.x, y: dims.y, z: dims.z },
        volumeCm3: dims.vol,
        colorHex: def.accentHex,
      },
    ]);
  };

  const handleRemoveInstance = (instanceId: string) => {
    setPartSpecs((prev) => prev.filter((p) => p.instanceId !== instanceId));
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden bg-[var(--ps-canvas)]">
      {/* Left: Interactive 3D Chamber Viewport */}
      <div className="relative w-full h-[420px] sm:h-[500px] lg:h-full lg:flex-1 shrink-0 lg:shrink overflow-hidden bg-[var(--ps-inset)]">
        <div ref={mountRef} className="w-full h-full" data-testid="nesting-webgl-canvas" />

        {/* Top-Left HUD */}
        <div className="absolute top-3 left-3 z-10 bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded-md px-3 py-2 space-y-1 shadow-xs max-w-[calc(100%-24px)]">
          <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-brand)]">
            HP MultiJet 5200 · 3D Volumetric Sintering Bed
          </div>
          <div className="text-[13px] sm:text-[14px] font-bold text-[var(--ps-ink)]">
            {metrics.placedCount} Parts Nested · Z-Stack {metrics.usedHeightMm} / {BUILD_VOLUME.z} mm
          </div>
          <div className="hidden sm:flex items-center gap-3 text-[11px] font-medium text-[var(--ps-muted)] pt-0.5">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#0F8A4B]" />
              <span>Thermal Safe (&ge;{THERMAL_CLEARANCE_MIN_MM.toFixed(1)} mm)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#E63928]" />
              <span>Thermal Proximity (&lt;{THERMAL_CLEARANCE_MIN_MM.toFixed(1)} mm)</span>
            </span>
          </div>
        </div>

        {/* Bottom Primary Chamber Action Bar */}
        <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded-md p-1.5 flex items-center gap-1.5 sm:gap-2 shadow-md max-w-[calc(100%-24px)]">
          <button
            type="button"
            onClick={() => setIsAutoPacked(true)}
            data-testid="autopack-chamber-btn"
            className="px-3 sm:px-4 py-1.5 rounded bg-[var(--ps-brand)] hover:bg-[var(--ps-brand-hover)] text-white text-[11px] sm:text-[12px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Auto-Pack Chamber (eXAI)</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAutoPacked(false)}
            className="px-2.5 sm:px-3 py-1.5 rounded bg-[var(--ps-subtle)] hover:bg-[var(--ps-inset)] border border-[var(--ps-border)] text-[11px] sm:text-[12px] font-semibold text-[var(--ps-ink)] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Reset Clustered</span>
            <span className="sm:hidden">Reset</span>
          </button>
        </div>
      </div>

      {/* Right: Chamber Telemetry & Batch Manifest */}
      <aside className="w-full lg:w-[390px] xl:w-[420px] shrink-0 bg-[var(--ps-surface)] border-t lg:border-t-0 lg:border-l border-[var(--ps-border)] lg:h-full lg:overflow-y-auto p-4 space-y-4">
        {/* Status Banner */}
        <div
          data-testid="nesting-clearance-banner"
          className={`p-3.5 rounded-md border flex items-start gap-2.5 ${
            metrics.warningCount > 0
              ? 'bg-[var(--ps-danger-bg)] border-[var(--ps-danger-border)] text-[var(--ps-danger)]'
              : 'bg-[var(--ps-success-bg)] border-[var(--ps-success-border)] text-[var(--ps-success)]'
          }`}
        >
          {metrics.warningCount > 0 ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="text-[13px] font-bold">
              {metrics.warningCount > 0
                ? `${metrics.warningCount} Parts Below ${THERMAL_CLEARANCE_MIN_MM.toFixed(1)} mm Thermal Clearance`
                : 'Thermal Clearance Verified — Build Ready'}
            </div>
            <div className="text-[11px] text-[var(--ps-body)] mt-0.5 leading-relaxed">
              {metrics.warningCount > 0
                ? 'Heat bleed between closely spaced PA12 surfaces causes surface caking. Run Auto-Pack to enforce safe thermal spacing.'
                : `Minimum part-to-part gap is ${metrics.minGlobalClearanceMm} mm across all ${metrics.placedCount} nested parts.`}
            </div>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3">
            <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
              Active Volume Density
            </div>
            <div
              data-testid="nesting-density-value"
              className="text-[22px] font-mono font-bold text-[var(--ps-ink)] tabular-nums mt-1"
            >
              {metrics.activeVolumeDensityPct}%
            </div>
            <div className="text-[11px] text-[var(--ps-muted)] mt-0.5">Target MJF: 8–14%</div>
          </div>

          <div className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3">
            <div className="text-[10px] font-mono font-semibold uppercase text-[var(--ps-muted)]">
              Min Clearance
            </div>
            <div
              data-testid="nesting-min-clearance"
              className={`text-[22px] font-mono font-bold tabular-nums mt-1 ${
                metrics.minGlobalClearanceMm < THERMAL_CLEARANCE_MIN_MM
                  ? 'text-[var(--ps-danger)]'
                  : 'text-[var(--ps-success)]'
              }`}
            >
              {metrics.minGlobalClearanceMm} mm
            </div>
            <div className="text-[11px] text-[var(--ps-muted)] mt-0.5">
              Est. {metrics.estimatedBuildHours} hrs build
            </div>
          </div>
        </div>

        {/* Thermal Spacing Slider */}
        <div className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3.5">
          <div className="flex items-center justify-between text-[12px] mb-2">
            <label htmlFor="thermal-gap-slider" className="font-semibold text-[var(--ps-ink)]">
              Auto-Pack Thermal Buffer
            </label>
            <span className="font-mono font-bold text-[var(--ps-brand)] tabular-nums">{gapMm} mm</span>
          </div>
          <input
            id="thermal-gap-slider"
            type="range"
            min={4}
            max={20}
            step={2}
            value={gapMm}
            onChange={(e) => {
              setGapMm(Number(e.target.value));
              setIsAutoPacked(true);
            }}
            className="w-full accent-[var(--ps-brand)] cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-[var(--ps-muted)] mt-1">
            <span>4 mm (Dense)</span>
            <span>10 mm (ISO PA12)</span>
            <span>20 mm (High Mass)</span>
          </div>
        </div>

        {/* Add Parts to Batch */}
        <div className="bg-[var(--ps-subtle)] border border-[var(--ps-border)] rounded-md p-3.5">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)] mb-2.5 flex items-center gap-1.5">
            <Boxes className="w-3.5 h-3.5 text-[var(--ps-brand)]" />
            <span>Add Assembly to Build Chamber</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {SAMPLE_MODELS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => handleAddSample(sample.id)}
                className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[var(--ps-surface)] hover:bg-[var(--ps-brand-soft)] border border-[var(--ps-border)] hover:border-[var(--ps-brand)] text-[11px] font-mono font-semibold text-[var(--ps-ink)] transition-colors cursor-pointer"
              >
                <span className="truncate">{sample.displayName}</span>
                <Plus className="w-3.5 h-3.5 text-[var(--ps-brand)] shrink-0 ml-1" />
              </button>
            ))}
          </div>
        </div>

        {/* Nested Parts Manifest */}
        <div className="bg-[var(--ps-surface)] border border-[var(--ps-border)] rounded-md overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[var(--ps-subtle)] border-b border-[var(--ps-divider)] flex items-center justify-between">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
              Chamber Manifest ({placements.length})
            </span>
            <span className="text-[11px] font-mono text-[var(--ps-muted)] tabular-nums">
              {metrics.totalPartVolumeCm3} cm³ sintered
            </span>
          </div>
          <div className="divide-y divide-[var(--ps-divider)] max-h-[260px] overflow-y-auto">
            {placements.map((p) => (
              <div
                key={p.instanceId}
                className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px]"
              >
                <div className="min-w-0">
                  <div className="font-mono font-semibold text-[var(--ps-ink)] truncate flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: p.hasClearanceWarning ? '#D92D20' : '#0F8A4B' }}
                    />
                    <span>{p.name}</span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--ps-muted)] tabular-nums mt-0.5">
                    Gap: {p.minClearanceMm} mm · Z {p.position.z.toFixed(0)} mm
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveInstance(p.instanceId)}
                  disabled={placements.length <= 1}
                  aria-label={`Remove ${p.name} from chamber`}
                  className="p-1.5 rounded text-[var(--ps-muted)] hover:text-[var(--ps-danger)] hover:bg-[var(--ps-danger-bg)] disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
};

function buildCompositeNestedPart(p: NestingPlacement, isDark: boolean): THREE.Group {
  const g = new THREE.Group();
  const { x: w, y: d, z: h } = p.dimensionsMm;

  const solidColor = p.hasClearanceWarning
    ? isDark
      ? 0xf87171
      : 0xe63928
    : p.sampleId === 'impeller'
    ? isDark
      ? 0x3b82f6
      : 0x024ad8
    : p.sampleId === 'enclosure'
    ? isDark
      ? 0x38bdf8
      : 0x0078b5
    : p.sampleId === 'manifold'
    ? isDark
      ? 0x34d399
      : 0x0f8a4b
    : isDark
    ? 0x94a3b8
    : 0x334155;

  const solidMat = new THREE.MeshStandardMaterial({
    color: solidColor,
    roughness: 0.45,
    metalness: 0.14,
  });

  if (p.sampleId === 'impeller') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.44, w * 0.46, h * 0.22, 24), solidMat);
    disc.rotation.x = Math.PI / 2;
    disc.position.z = -h * 0.34;
    g.add(disc);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.16, w * 0.26, h * 0.72, 20), solidMat);
    hub.rotation.x = Math.PI / 2;
    g.add(hub);
    const vaneA = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, d * 0.16, h * 0.45), solidMat);
    const vaneB = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, d * 0.82, h * 0.45), solidMat);
    g.add(vaneA, vaneB);
  } else if (p.sampleId === 'enclosure') {
    const shell = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, d * 0.92, h * 0.72), solidMat);
    shell.position.z = -h * 0.1;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.98, d * 0.96, h * 0.24), solidMat);
    cap.position.z = h * 0.32;
    g.add(shell, cap);
  } else {
    const base = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, d * 0.86, h * 0.32), solidMat);
    base.position.z = -h * 0.3;
    const spine = new THREE.Mesh(new THREE.BoxGeometry(w * 0.36, d * 0.74, h * 0.88), solidMat);
    spine.position.x = -w * 0.24;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, d * 0.56, h * 0.24), solidMat);
    arm.position.set(w * 0.12, 0, h * 0.28);
    g.add(base, spine, arm);
  }

  const envBox = new THREE.BoxGeometry(w, d, h);
  const envEdges = new THREE.EdgesGeometry(envBox);
  envBox.dispose();
  const envMat = new THREE.LineBasicMaterial({
    color: p.hasClearanceWarning
      ? isDark
        ? 0xf87171
        : 0xd92d20
      : isDark
      ? 0x34d399
      : 0x0f8a4b,
    transparent: true,
    opacity: p.hasClearanceWarning ? 0.95 : 0.75,
  });
  g.add(new THREE.LineSegments(envEdges, envMat));

  return g;
}
