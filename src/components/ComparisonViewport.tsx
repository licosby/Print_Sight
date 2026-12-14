import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RotateCcw } from 'lucide-react';
import { DimensionsMm, MaterialProfile, OrientationEuler } from '../types/printsight';
import { computeTriangleOverhang } from '../utils/stlAnalyzer';
import { detectSoftwareWebGL, paceAfterDraw } from '../utils/webglHelpers';

export interface SyncedCameraPose {
  position: [number, number, number];
  target: [number, number, number];
  sourceId: string;
  seq: number;
}

interface ComparisonViewportProps {
  viewportId: string;
  title: string;
  statusBadge: string;
  statusTone: 'applied' | 'recommended' | 'preview';
  positions: Float32Array;
  euler: OrientationEuler;
  rotationDeg: { x: number; y: number; z: number };
  activeMaterial: MaterialProfile;
  overhangThresholdDeg: number;
  buildPlateMm: DimensionsMm;
  effectiveTheme: 'light' | 'dark';
  syncCamera: boolean;
  sharedCameraPose: SyncedCameraPose | null;
  onCameraChange: (pose: SyncedCameraPose) => void;
}

const DEFAULT_POS = new THREE.Vector3(185, -205, 115);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 34);

export const ComparisonViewport: React.FC<ComparisonViewportProps> = ({
  viewportId,
  title,
  statusBadge,
  statusTone,
  positions,
  euler,
  rotationDeg,
  activeMaterial,
  overhangThresholdDeg,
  buildPlateMm,
  effectiveTheme,
  syncCamera,
  sharedCameraPose,
  onCameraChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const partGroupRef = useRef<THREE.Group | null>(null);
  const bedMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const gridLightRef = useRef<THREE.GridHelper | null>(null);
  const gridDarkRef = useRef<THREE.GridHelper | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const isSoftwareGlRef = useRef(false);
  const isApplyingExternalPoseRef = useRef(false);
  const syncCameraRef = useRef(syncCamera);
  const onCameraChangeRef = useRef(onCameraChange);
  const seqRef = useRef(0);
  const initialThemeRef = useRef(effectiveTheme);

  syncCameraRef.current = syncCamera;
  onCameraChangeRef.current = onCameraChange;

  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return;

    const isDarkInit = initialThemeRef.current === 'dark';
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDarkInit ? '#0B111A' : '#EEF2F6');
    sceneRef.current = scene;

    const width = Math.max(mount.clientWidth, 240);
    const height = Math.max(mount.clientHeight, 220);

    const camera = new THREE.PerspectiveCamera(40, width / height, 1, 2000);
    camera.up.set(0, 0, 1);
    camera.position.copy(DEFAULT_POS);
    cameraRef.current = camera;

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
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.72);
    hemi.position.set(0, 0, 300);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffaf2, 1.15);
    key.position.set(200, -160, 290);
    scene.add(key);

    const plateSize = Math.max(buildPlateMm.x, buildPlateMm.y, 180);
    const bedGeo = new THREE.PlaneGeometry(plateSize, plateSize);
    const bedMat = new THREE.MeshStandardMaterial({
      color: isDarkInit ? 0x111a28 : 0xffffff,
      roughness: 0.9,
      metalness: 0.04,
    });
    bedMatRef.current = bedMat;
    const bedMesh = new THREE.Mesh(bedGeo, bedMat);
    bedMesh.position.set(0, 0, -0.35);
    scene.add(bedMesh);

    const gridLight = new THREE.GridHelper(plateSize, 8, 0x94a3b8, 0xd8dde6);
    gridLight.rotation.x = Math.PI / 2;
    gridLight.position.set(0, 0, -0.15);
    gridLight.visible = !isDarkInit;
    gridLightRef.current = gridLight;
    scene.add(gridLight);

    const gridDark = new THREE.GridHelper(plateSize, 8, 0x334155, 0x1e293b);
    gridDark.rotation.x = Math.PI / 2;
    gridDark.position.set(0, 0, -0.15);
    gridDark.visible = isDarkInit;
    gridDarkRef.current = gridDark;
    scene.add(gridDark);

    const partGroup = new THREE.Group();
    scene.add(partGroup);
    partGroupRef.current = partGroup;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 70;
    controls.maxDistance = 680;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();
    controlsRef.current = controls;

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

    const onControlChange = () => {
      requestRender();
      if (!isApplyingExternalPoseRef.current && syncCameraRef.current) {
        seqRef.current += 1;
        onCameraChangeRef.current({
          position: [camera.position.x, camera.position.y, camera.position.z],
          target: [controls.target.x, controls.target.y, controls.target.z],
          sourceId: viewportId,
          seq: seqRef.current,
        });
      }
    };
    controls.addEventListener('change', onControlChange);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 200);
        const h = Math.max(Math.floor(entry.contentRect.height), 180);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    ro.observe(mount);

    requestRender();

    return () => {
      if (cancelPace) cancelPace();
      ro.disconnect();
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      envTarget.dispose();
      bedGeo.dispose();
      bedMat.dispose();
      renderer.dispose();
    };
  }, [viewportId, buildPlateMm.x, buildPlateMm.y]);

  // Theme update
  useEffect(() => {
    const isDark = effectiveTheme === 'dark';
    if (sceneRef.current) {
      sceneRef.current.background = new THREE.Color(isDark ? '#0B111A' : '#EEF2F6');
    }
    if (bedMatRef.current) {
      bedMatRef.current.color.setHex(isDark ? 0x111a28 : 0xffffff);
    }
    if (gridLightRef.current) gridLightRef.current.visible = !isDark;
    if (gridDarkRef.current) gridDarkRef.current.visible = isDark;
    requestRenderRef.current();
  }, [effectiveTheme]);

  // Apply synchronized camera pose from sibling viewport
  useEffect(() => {
    if (!syncCamera || !sharedCameraPose || sharedCameraPose.sourceId === viewportId) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    isApplyingExternalPoseRef.current = true;
    camera.position.set(
      sharedCameraPose.position[0],
      sharedCameraPose.position[1],
      sharedCameraPose.position[2]
    );
    controls.target.set(
      sharedCameraPose.target[0],
      sharedCameraPose.target[1],
      sharedCameraPose.target[2]
    );
    controls.update();
    isApplyingExternalPoseRef.current = false;
    requestRenderRef.current();
  }, [syncCamera, sharedCameraPose, viewportId]);

  const orientedPositions = useMemo(() => {
    if (!positions || positions.length === 0) return new Float32Array(0);
    const rotMat = new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(euler.x, euler.y, euler.z, 'XYZ')
    );
    const e = rotMat.elements;
    const vertCount = positions.length / 3;
    const out = new Float32Array(positions.length);

    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity,
      minZ = Infinity;

    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      const x = positions[idx];
      const y = positions[idx + 1];
      const z = positions[idx + 2];
      const rx = e[0] * x + e[4] * y + e[8] * z;
      const ry = e[1] * x + e[5] * y + e[9] * z;
      const rz = e[2] * x + e[6] * y + e[10] * z;
      out[idx] = rx;
      out[idx + 1] = ry;
      out[idx + 2] = rz;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
      if (rz < minZ) minZ = rz;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      out[idx] -= cx;
      out[idx + 1] -= cy;
      out[idx + 2] -= minZ;
    }
    return out;
  }, [positions, euler]);

  useEffect(() => {
    const group = partGroupRef.current;
    if (!group || orientedPositions.length === 0) return;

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

    const isDark = effectiveTheme === 'dark';
    const baseColor = new THREE.Color(isDark ? '#94A3B8' : '#5B6E87');
    const riskColor = new THREE.Color(isDark ? '#F87171' : '#E63928');
    const bedColor = new THREE.Color(isDark ? '#34D399' : '#0F8A4B');
    const colors = new Float32Array(orientedPositions.length);
    const triCount = orientedPositions.length / 9;

    for (let t = 0; t < triCount; t++) {
      const b = t * 9;
      const v0 = { x: orientedPositions[b], y: orientedPositions[b + 1], z: orientedPositions[b + 2] };
      const v1 = { x: orientedPositions[b + 3], y: orientedPositions[b + 4], z: orientedPositions[b + 5] };
      const v2 = { x: orientedPositions[b + 6], y: orientedPositions[b + 7], z: orientedPositions[b + 8] };
      const ev = computeTriangleOverhang(v0, v1, v2, overhangThresholdDeg);
      const c = ev.isOverhang ? riskColor : ev.isBedContact ? bedColor : baseColor;
      for (let v = 0; v < 3; v++) {
        colors[b + v * 3] = c.r;
        colors[b + v * 3 + 1] = c.g;
        colors[b + v * 3 + 2] = c.b;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(orientedPositions), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: activeMaterial.process === 'MJF' ? 0.58 : 0.42,
      metalness: 0.12,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    group.add(new THREE.Mesh(geo, mat));

    const edges = new THREE.EdgesGeometry(geo, 22);
    const edgeMat = new THREE.LineBasicMaterial({
      color: isDark ? 0x0b111a : 0x0f172a,
      transparent: true,
      opacity: 0.45,
    });
    group.add(new THREE.LineSegments(edges, edgeMat));

    requestRenderRef.current();
  }, [orientedPositions, activeMaterial.process, overhangThresholdDeg, effectiveTheme]);

  const handleResetView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    camera.position.copy(DEFAULT_POS);
    controls.target.copy(DEFAULT_TARGET);
    controls.update();
    requestRenderRef.current();
  }, []);

  const badgeStyle =
    statusTone === 'applied'
      ? 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border-[var(--ps-success-border)]'
      : statusTone === 'preview'
      ? 'bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border-[var(--ps-warning-border)]'
      : 'bg-[var(--ps-brand-soft)] text-[var(--ps-brand)] border-[var(--ps-brand-border)]';

  return (
    <div className="rounded-md border border-[var(--ps-border)] bg-[var(--ps-surface)] overflow-hidden flex flex-col">
      <div className="px-3 py-2 border-b border-[var(--ps-divider)] bg-[var(--ps-subtle)] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[12px] font-bold text-[var(--ps-ink)] truncate">{title}</span>
            <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase ${badgeStyle}`}>
              {statusBadge}
            </span>
          </div>
          <div className="text-[10px] font-mono text-[var(--ps-muted)] tabular-nums">
            XYZ: {rotationDeg.x}° / {rotationDeg.y}° / {rotationDeg.z}°
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetView}
          aria-label={`Reset 3D camera for ${title}`}
          title="Reset camera angle"
          className="p-1.5 rounded border border-[var(--ps-border)] bg-[var(--ps-surface)] text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:border-[var(--ps-brand)] cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div
        ref={containerRef}
        data-testid={`comparison-canvas-${viewportId}`}
        className="w-full h-[230px] sm:h-[260px] bg-[var(--ps-inset)]"
        aria-label={`Interactive 3D preview for ${title} at rotation ${rotationDeg.x}, ${rotationDeg.y}, ${rotationDeg.z} degrees`}
      />

      <div className="px-3 py-1.5 border-t border-[var(--ps-divider)] bg-[var(--ps-subtle)] flex items-center justify-between text-[10px] text-[var(--ps-muted)]">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-xs bg-[#E63928]" aria-hidden="true" />
            <span>{activeMaterial.supportsRequired ? `Overhang >${overhangThresholdDeg}°` : 'Thermal face'}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-xs bg-[#0F8A4B]" aria-hidden="true" />
            <span>Bed contact</span>
          </span>
        </div>
        <span className="font-mono">{syncCamera ? 'Camera Synced' : 'Independent Orbit'}</span>
      </div>
    </div>
  );
};
