import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Eye,
  EyeOff,
  Flame,
  Grid3X3,
  RotateCcw,
  Upload,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { MaterialProfile, OrientationEuler } from '../types/printsight';
import {
  BUILD_VOLUME,
  computeTriangleOverhang,
} from '../utils/stlAnalyzer';
import { simulateThermalStressField } from '../utils/thermalStress';
import { detectSoftwareWebGL, paceAfterDraw } from '../utils/webglHelpers';

export type OrientationMode = 'original' | 'recommended' | 'custom';

interface PrintViewportProps {
  positions: Float32Array;
  fileName: string;
  activeMaterial: MaterialProfile;
  orientationEuler: OrientationEuler;
  orientationMode: OrientationMode;
  supportReductionPct: number;
  recommendedLabel: string;
  effectiveTheme: 'light' | 'dark';
  onSelectMode: (mode: OrientationMode) => void;
  onRotateAxis: (axis: 'x' | 'y' | 'z', deltaDeg: number) => void;
  onResetOrientation: () => void;
  onDropStlFile: (file: File) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(205, -225, 118);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, 0, 36);

interface SceneThemeHandles {
  scene: THREE.Scene;
  hemi: THREE.HemisphereLight;
  bedMat: THREE.MeshStandardMaterial;
  chamberMat: THREE.LineBasicMaterial;
  baseOutlineMat: THREE.LineBasicMaterial;
  gridLight: THREE.GridHelper;
  gridDark: THREE.GridHelper;
}

export const PrintViewport: React.FC<PrintViewportProps> = ({
  positions,
  fileName,
  activeMaterial,
  orientationEuler,
  orientationMode,
  supportReductionPct,
  recommendedLabel,
  effectiveTheme,
  onSelectMode,
  onRotateAxis,
  onResetOrientation,
  onDropStlFile,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [showOverhangs, setShowOverhangs] = useState(true);
  const [showThermalHeatmap, setShowThermalHeatmap] = useState(false);
  const [showWarpDeflection, setShowWarpDeflection] = useState(false);
  const [showWireframe, setShowWireframe] = useState(false);
  const [stepDeg, setStepDeg] = useState<90 | 45 | 15>(90);
  const [dragOver, setDragOver] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const sceneHandlesRef = useRef<SceneThemeHandles | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const partGroupRef = useRef<THREE.Group | null>(null);
  const isSoftwareGlRef = useRef<boolean>(false);
  const requestRenderRef = useRef<() => void>(() => {});
  const initialThemeRef = useRef<'light' | 'dark'>(effectiveTheme);

  // Initialize Three.js scene once on mount (never recreated on theme switch)
  useEffect(() => {
    const mount = containerRef.current;
    if (!mount) return;

    const isDarkInit = initialThemeRef.current === 'dark';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDarkInit ? '#0B111A' : '#EEF2F6');

    const width = Math.max(mount.clientWidth, 300);
    const height = Math.max(mount.clientHeight, 300);

    const camera = new THREE.PerspectiveCamera(40, width / height, 1, 2200);
    camera.up.set(0, 0, 1);
    camera.position.copy(DEFAULT_CAMERA_POS);
    cameraRef.current = camera;

    const probeRenderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    const isSoftwareGl = detectSoftwareWebGL(probeRenderer);
    isSoftwareGlRef.current = isSoftwareGl;

    let renderer = probeRenderer;
    if (isSoftwareGl) {
      probeRenderer.dispose();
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
    renderer.shadowMap.enabled = !isSoftwareGl;
    if (!isSoftwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(
      isDarkInit ? 0xdbeafe : 0xffffff,
      isDarkInit ? 0x1e293b : 0xcbd5e1,
      isDarkInit ? 0.65 : 0.72
    );
    hemi.position.set(0, 0, 320);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.25);
    keyLight.position.set(220, -180, 310);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 50;
      keyLight.shadow.camera.far = 900;
      const d = 170;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.58);
    rimLight.position.set(-220, 210, 140);
    scene.add(rimLight);

    const bedGeo = new THREE.PlaneGeometry(BUILD_VOLUME.x, BUILD_VOLUME.y);
    const bedMat = new THREE.MeshStandardMaterial({
      color: isDarkInit ? 0x111a28 : 0xffffff,
      roughness: 0.9,
      metalness: 0.04,
    });
    const bedMesh = new THREE.Mesh(bedGeo, bedMat);
    bedMesh.position.set(0, 0, -0.35);
    bedMesh.receiveShadow = !isSoftwareGl;
    scene.add(bedMesh);

    const gridLight = new THREE.GridHelper(BUILD_VOLUME.x, 8, 0x94a3b8, 0xd8dde6);
    gridLight.rotation.x = Math.PI / 2;
    gridLight.position.set(0, 0, -0.15);
    gridLight.visible = !isDarkInit;
    scene.add(gridLight);

    const gridDark = new THREE.GridHelper(BUILD_VOLUME.x, 8, 0x334155, 0x1e293b);
    gridDark.rotation.x = Math.PI / 2;
    gridDark.position.set(0, 0, -0.15);
    gridDark.visible = isDarkInit;
    scene.add(gridDark);

    const chamberBox = new THREE.BoxGeometry(BUILD_VOLUME.x, BUILD_VOLUME.y, BUILD_VOLUME.z);
    const chamberEdges = new THREE.EdgesGeometry(chamberBox);
    chamberBox.dispose();
    const chamberMat = new THREE.LineBasicMaterial({
      color: isDarkInit ? 0x334155 : 0x94a3b8,
      transparent: true,
      opacity: isDarkInit ? 0.65 : 0.55,
    });
    const chamberLines = new THREE.LineSegments(chamberEdges, chamberMat);
    chamberLines.position.set(0, 0, BUILD_VOLUME.z / 2);
    scene.add(chamberLines);

    const baseOutlineGeo = new THREE.EdgesGeometry(
      new THREE.BoxGeometry(BUILD_VOLUME.x + 0.5, BUILD_VOLUME.y + 0.5, 0.5)
    );
    const baseOutlineMat = new THREE.LineBasicMaterial({
      color: isDarkInit ? 0x3b82f6 : 0x024ad8,
      transparent: true,
      opacity: 0.72,
    });
    const baseOutline = new THREE.LineSegments(baseOutlineGeo, baseOutlineMat);
    baseOutline.position.set(0, 0, -0.1);
    scene.add(baseOutline);

    const axes = new THREE.AxesHelper(36);
    axes.position.set(-BUILD_VOLUME.x / 2, -BUILD_VOLUME.y / 2, 0.2);
    scene.add(axes);

    const partGroup = new THREE.Group();
    scene.add(partGroup);
    partGroupRef.current = partGroup;

    sceneHandlesRef.current = {
      scene,
      hemi,
      bedMat,
      chamberMat,
      baseOutlineMat,
      gridLight,
      gridDark,
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_CAMERA_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 80;
    controls.maxDistance = 760;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();
    controlsRef.current = controls;

    let dirty = false;
    let inFlight = false;
    let cancelPace: (() => void) | null = null;

    const drawFrame = () => {
      dirty = false;
      inFlight = true;
      if (!isSoftwareGl && controls.enableDamping) {
        controls.update();
      }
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

    const canvas = renderer.domElement;
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
      requestRender();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 200);
        const h = Math.max(Math.floor(entry.contentRect.height), 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(mount);

    requestRender();

    return () => {
      if (cancelPace) cancelPace();
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      envTarget.dispose();
      bedGeo.dispose();
      bedMat.dispose();
      chamberEdges.dispose();
      chamberMat.dispose();
      baseOutlineGeo.dispose();
      baseOutlineMat.dispose();
      renderer.dispose();
    };
  }, []);

  // Update 3D studio lighting, sky, bed & grid seamlessly when Light/Dark theme toggles
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h) return;
    const isDark = effectiveTheme === 'dark';

    h.scene.background = new THREE.Color(isDark ? '#0B111A' : '#EEF2F6');
    h.hemi.color.setHex(isDark ? 0xdbeafe : 0xffffff);
    h.hemi.groundColor.setHex(isDark ? 0x1e293b : 0xcbd5e1);
    h.hemi.intensity = isDark ? 0.65 : 0.72;
    h.bedMat.color.setHex(isDark ? 0x111a28 : 0xffffff);
    h.chamberMat.color.setHex(isDark ? 0x334155 : 0x94a3b8);
    h.chamberMat.opacity = isDark ? 0.65 : 0.55;
    h.baseOutlineMat.color.setHex(isDark ? 0x3b82f6 : 0x024ad8);
    h.gridLight.visible = !isDark;
    h.gridDark.visible = isDark;

    requestRenderRef.current();
  }, [effectiveTheme]);

  // Compute Z-grounded, XY-centered transformed vertex buffer for current pose
  const orientedGeometryData = useMemo(() => {
    if (!positions || positions.length === 0) {
      return {
        transformed: new Float32Array(0),
        minX: 0,
        maxX: 0,
        minY: 0,
        maxY: 0,
        minZ: 0,
        maxZ: 0,
      };
    }

    const rotMat = new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(orientationEuler.x, orientationEuler.y, orientationEuler.z, 'XYZ')
    );
    const e = rotMat.elements;
    const vertCount = positions.length / 3;
    const transformed = new Float32Array(positions.length);

    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;

    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      const x = positions[idx];
      const y = positions[idx + 1];
      const z = positions[idx + 2];

      const rx = e[0] * x + e[4] * y + e[8] * z;
      const ry = e[1] * x + e[5] * y + e[9] * z;
      const rz = e[2] * x + e[6] * y + e[10] * z;

      transformed[idx] = rx;
      transformed[idx + 1] = ry;
      transformed[idx + 2] = rz;

      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
      if (rz < minZ) minZ = rz;
      if (rz > maxZ) maxZ = rz;
    }

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      transformed[idx] -= cx;
      transformed[idx + 1] -= cy;
      transformed[idx + 2] -= minZ;
    }

    return { transformed, minX, maxX, minY, maxY, minZ, maxZ };
  }, [positions, orientationEuler]);

  // Run physics-grounded thermal stress & warping zone simulation when overlay is active
  const thermalSimulation = useMemo(() => {
    if (!showThermalHeatmap || orientedGeometryData.transformed.length === 0) return null;
    return simulateThermalStressField(orientedGeometryData.transformed, activeMaterial);
  }, [showThermalHeatmap, orientedGeometryData.transformed, activeMaterial]);

  // Rebuild CAD mesh, overhang or thermal heatmap vertex colors, crease lines, and overlays
  useEffect(() => {
    const group = partGroupRef.current;
    const { transformed, minX, maxX, minY, maxY, minZ, maxZ } = orientedGeometryData;
    if (!group || transformed.length === 0) return;

    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    }

    const isDark = effectiveTheme === 'dark';

    if (showThermalHeatmap && thermalSimulation) {
      // 1. Subdivided smooth FEA Thermal Stress Mesh (convert sRGB ramp -> Linear for vivid PBR output)
      const thermalGeo = new THREE.BufferGeometry();
      thermalGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(thermalSimulation.positions), 3)
      );
      const linearColors = new Float32Array(thermalSimulation.colors.length);
      const tmpColor = new THREE.Color();
      for (let i = 0; i < thermalSimulation.colors.length; i += 3) {
        tmpColor.setRGB(
          thermalSimulation.colors[i],
          thermalSimulation.colors[i + 1],
          thermalSimulation.colors[i + 2],
          THREE.SRGBColorSpace
        );
        linearColors[i] = tmpColor.r;
        linearColors[i + 1] = tmpColor.g;
        linearColors[i + 2] = tmpColor.b;
      }
      thermalGeo.setAttribute('color', new THREE.BufferAttribute(linearColors, 3));
      thermalGeo.computeVertexNormals();

      const thermalMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.56,
        metalness: 0.05,
        flatShading: false,
        side: THREE.DoubleSide,
      });

      const thermalMesh = new THREE.Mesh(thermalGeo, thermalMat);
      thermalMesh.castShadow = !isSoftwareGlRef.current;
      thermalMesh.receiveShadow = !isSoftwareGlRef.current;
      group.add(thermalMesh);

      // 2. Crisp mechanical CAD silhouette crease lines from original un-subdivided mesh
      const baseSilhouetteGeo = new THREE.BufferGeometry();
      baseSilhouetteGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(transformed), 3));
      const creaseGeo = new THREE.EdgesGeometry(baseSilhouetteGeo, 22);
      const creaseMat = new THREE.LineBasicMaterial({
        color: isDark ? 0x0b111a : 0x0f172a,
        transparent: true,
        opacity: isDark ? 0.62 : 0.48,
      });
      group.add(new THREE.LineSegments(creaseGeo, creaseMat));

      if (showWireframe) {
        const wireGeo = new THREE.WireframeGeometry(baseSilhouetteGeo);
        const wireMat = new THREE.LineBasicMaterial({
          color: isDark ? 0xf8fafc : 0x0f172a,
          transparent: true,
          opacity: 0.25,
        });
        group.add(new THREE.LineSegments(wireGeo, wireMat));
      }
      baseSilhouetteGeo.dispose();

      // 3. Static Precision 3D Warping Zone Hotspot Reticles & Lift Vector Ticks
      const hotspotGroup = new THREE.Group();
      for (const spot of thermalSimulation.hotspots) {
        const ringColor = spot.stressNorm >= 0.8 ? 0xdc2626 : 0xf59e0b;
        const outerRingGeo = new THREE.RingGeometry(4.2, 5.4, 24);
        const outerRingMat = new THREE.MeshBasicMaterial({
          color: ringColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          depthTest: false,
        });
        const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
        outerRing.position.set(spot.x, spot.y, Math.max(0.6, spot.z + 0.5));
        outerRing.renderOrder = 10;
        hotspotGroup.add(outerRing);

        const innerRingGeo = new THREE.RingGeometry(1.6, 2.5, 20);
        const innerRingMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
          depthTest: false,
        });
        const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
        innerRing.position.set(spot.x, spot.y, Math.max(0.65, spot.z + 0.55));
        innerRing.renderOrder = 11;
        hotspotGroup.add(innerRing);

        // Vertical curl-lift direction vector indicator
        const liftLen = Math.min(26, Math.max(10, spot.warpMm * 28));
        const vectorPts = new Float32Array([
          spot.x, spot.y, Math.max(0.5, spot.z),
          spot.x, spot.y, Math.max(0.5, spot.z) + liftLen,
          // Arrowhead barbs
          spot.x, spot.y, Math.max(0.5, spot.z) + liftLen,
          spot.x - 2.2, spot.y, Math.max(0.5, spot.z) + liftLen - 3.6,
          spot.x, spot.y, Math.max(0.5, spot.z) + liftLen,
          spot.x + 2.2, spot.y, Math.max(0.5, spot.z) + liftLen - 3.6,
        ]);
        const vecGeo = new THREE.BufferGeometry();
        vecGeo.setAttribute('position', new THREE.BufferAttribute(vectorPts, 3));
        const vecMat = new THREE.LineBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: 0.95,
          depthTest: false,
        });
        const vecLines = new THREE.LineSegments(vecGeo, vecMat);
        vecLines.renderOrder = 12;
        hotspotGroup.add(vecLines);
      }
      group.add(hotspotGroup);

      // 4. Optional Exaggerated Upward Curl Deflection Preview Overlay
      if (showWarpDeflection) {
        const warpedGeo = new THREE.BufferGeometry();
        warpedGeo.setAttribute(
          'position',
          new THREE.BufferAttribute(new Float32Array(thermalSimulation.warpedPositions), 3)
        );
        const warpedEdgesGeo = new THREE.EdgesGeometry(warpedGeo, 24);
        warpedGeo.dispose();
        const warpedEdgesMat = new THREE.LineBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0.85,
        });
        group.add(new THREE.LineSegments(warpedEdgesGeo, warpedEdgesMat));

        // Curl displacement hairlines from high-stress vertices to curled positions
        const curlVecs: number[] = [];
        const vTotal = thermalSimulation.vertexStress.length;
        const stride = Math.max(1, Math.floor(vTotal / 180));
        for (let vi = 0; vi < vTotal; vi += stride) {
          if (thermalSimulation.vertexStress[vi] >= 0.62) {
            const pIdx = vi * 3;
            curlVecs.push(
              thermalSimulation.positions[pIdx],
              thermalSimulation.positions[pIdx + 1],
              thermalSimulation.positions[pIdx + 2],
              thermalSimulation.warpedPositions[pIdx],
              thermalSimulation.warpedPositions[pIdx + 1],
              thermalSimulation.warpedPositions[pIdx + 2]
            );
          }
        }
        if (curlVecs.length > 0) {
          const curlGeo = new THREE.BufferGeometry();
          curlGeo.setAttribute('position', new THREE.Float32BufferAttribute(curlVecs, 3));
          const curlMat = new THREE.LineBasicMaterial({
            color: 0xdc2626,
            transparent: true,
            opacity: 0.72,
          });
          group.add(new THREE.LineSegments(curlGeo, curlMat));
        }
      }
    } else {
      // Standard Overhang eXAI / Base CAD Mesh
      const colors = new Float32Array(transformed.length);
      const baseColor = new THREE.Color(
        isDark
          ? activeMaterial.process === 'MJF'
            ? '#94A3B8'
            : '#A8B8CE'
          : activeMaterial.process === 'MJF'
          ? '#475569'
          : '#5B6E87'
      );
      const coralColor = new THREE.Color(isDark ? '#F87171' : '#E63928');
      const bedSafeColor = new THREE.Color(isDark ? '#34D399' : '#0F8A4B');

      const strutPoints: number[] = [];
      const triCount = transformed.length / 9;
      const strutStride = Math.max(1, Math.floor(triCount / 220));

      for (let t = 0; t < triCount; t++) {
        const base = t * 9;
        const v0 = { x: transformed[base], y: transformed[base + 1], z: transformed[base + 2] };
        const v1 = { x: transformed[base + 3], y: transformed[base + 4], z: transformed[base + 5] };
        const v2 = { x: transformed[base + 6], y: transformed[base + 7], z: transformed[base + 8] };

        const evalRes = computeTriangleOverhang(v0, v1, v2, activeMaterial.overhangThresholdDeg);
        let c = baseColor;

        if (showOverhangs && evalRes.isOverhang) {
          c = coralColor;
          if (activeMaterial.supportsRequired && t % strutStride === 0) {
            const sx = (v0.x + v1.x + v2.x) / 3;
            const sy = (v0.y + v1.y + v2.y) / 3;
            const sz = (v0.z + v1.z + v2.z) / 3;
            strutPoints.push(sx, sy, sz, sx, sy, 0.05);
          }
        } else if (showOverhangs && evalRes.isBedContact) {
          c = bedSafeColor;
        }

        for (let v = 0; v < 3; v++) {
          colors[base + v * 3] = c.r;
          colors[base + v * 3 + 1] = c.g;
          colors[base + v * 3 + 2] = c.b;
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(transformed), 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geometry.computeVertexNormals();

      const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: activeMaterial.process === 'MJF' ? 0.58 : 0.4,
        metalness: 0.14,
        flatShading: true,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = !isSoftwareGlRef.current;
      mesh.receiveShadow = !isSoftwareGlRef.current;
      group.add(mesh);

      const creaseGeo = new THREE.EdgesGeometry(geometry, 22);
      const creaseMat = new THREE.LineBasicMaterial({
        color: isDark ? 0x0b111a : 0x0f172a,
        transparent: true,
        opacity: isDark ? 0.55 : 0.42,
      });
      group.add(new THREE.LineSegments(creaseGeo, creaseMat));

      if (showWireframe) {
        const wireGeo = new THREE.WireframeGeometry(geometry);
        const wireMat = new THREE.LineBasicMaterial({
          color: isDark ? 0x60a5fa : 0x024ad8,
          transparent: true,
          opacity: 0.35,
        });
        group.add(new THREE.LineSegments(wireGeo, wireMat));
      }

      if (showOverhangs && activeMaterial.supportsRequired && strutPoints.length > 0) {
        const strutGeo = new THREE.BufferGeometry();
        strutGeo.setAttribute('position', new THREE.Float32BufferAttribute(strutPoints, 3));
        const strutMat = new THREE.LineBasicMaterial({
          color: isDark ? 0xf87171 : 0xd92d20,
          transparent: true,
          opacity: 0.58,
        });
        group.add(new THREE.LineSegments(strutGeo, strutMat));
      }
    }

    const footRadius = Math.max(maxX - minX, maxY - minY) * 0.52;
    const shadowDiscGeo = new THREE.CircleGeometry(Math.max(18, footRadius), 32);
    const shadowDiscMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x020617 : 0x64748b,
      transparent: true,
      opacity: isDark ? 0.38 : 0.18,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowDiscGeo, shadowDiscMat);
    shadowDisc.position.set(0, 0, -0.05);
    group.add(shadowDisc);

    const controls = controlsRef.current;
    if (controls) {
      const partHeight = Math.max(20, maxZ - minZ);
      controls.target.set(0, 0, Math.min(partHeight * 0.48, 80));
      controls.update();
    }

    requestRenderRef.current();
  }, [
    orientedGeometryData,
    activeMaterial,
    showOverhangs,
    showThermalHeatmap,
    showWarpDeflection,
    thermalSimulation,
    showWireframe,
    effectiveTheme,
  ]);

  const handleResetCamera = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    camera.position.copy(DEFAULT_CAMERA_POS);
    controls.target.copy(DEFAULT_CAMERA_TARGET);
    controls.update();
    requestRenderRef.current();
  }, []);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.name.toLowerCase().endsWith('.stl')) {
      onDropStlFile(file);
    }
  };

  const degX = Math.round(((orientationEuler.x * 180) / Math.PI) % 360);
  const degY = Math.round(((orientationEuler.y * 180) / Math.PI) % 360);
  const degZ = Math.round(((orientationEuler.z * 180) / Math.PI) % 360);

  return (
    <div
      className="relative w-full h-[430px] sm:h-[520px] lg:h-full lg:flex-1 shrink-0 lg:shrink min-w-0 bg-[var(--ps-inset)] overflow-hidden select-none"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Dedicated WebGL Canvas Mount */}
      <div ref={containerRef} className="w-full h-full" data-testid="preflight-webgl-canvas" />

      {/* WebGL Context Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[var(--ps-inset)] text-center p-6">
          <AlertTriangle className="w-8 h-8 text-[var(--ps-danger)] mb-2" />
          <p className="text-[14px] font-semibold text-[var(--ps-ink)]">WebGL Viewport Context Interrupted</p>
          <p className="text-[12px] text-[var(--ps-muted)] mt-1">Waiting for graphics context restoration…</p>
        </div>
      )}

      {/* Top HUD Bar (Flex row with safe spacing — zero backdrop-blur) */}
      <div className="absolute top-3 left-3 right-3 z-10 pointer-events-none flex items-start justify-between gap-2">
        <div className="pointer-events-auto flex flex-col gap-1.5 min-w-0 max-w-[58%] sm:max-w-none">
          <div className="bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded-md px-2.5 sm:px-3 py-1.5 sm:py-2 flex items-center gap-2.5 shadow-xs">
            <div className="min-w-0">
              <div className="hidden sm:block text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--ps-muted)]">
                Build Chamber · 256×256×255 mm
              </div>
              <div
                className="text-[12px] sm:text-[13px] font-mono font-bold text-[var(--ps-ink)] truncate"
                data-testid="viewport-filename"
              >
                {fileName}
              </div>
            </div>
            <div className="hidden md:block h-6 w-px bg-[var(--ps-border)]" />
            <div className="hidden md:block text-[11px] font-mono font-medium text-[var(--ps-muted)] tabular-nums whitespace-nowrap">
              Pose: {degX}° / {degY}° / {degZ}°
            </div>
          </div>

          {showThermalHeatmap && thermalSimulation ? (
            <div
              data-testid="thermal-legend-card"
              className="bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded-md px-3 py-2 shadow-xs w-[256px] sm:w-[292px] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-ink)]">
                    Thermal Stress FEA
                  </span>
                </div>
                <span
                  data-testid="thermal-severity-badge"
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                    thermalSimulation.warpingSeverity === 'HIGH'
                      ? 'bg-[var(--ps-danger-bg)] text-[var(--ps-danger)] border border-[var(--ps-danger-border)]'
                      : thermalSimulation.warpingSeverity === 'MEDIUM'
                      ? 'bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border border-[var(--ps-warning-border)]'
                      : 'bg-[var(--ps-success-bg)] text-[var(--ps-success)] border border-[var(--ps-success-border)]'
                  }`}
                >
                  {thermalSimulation.warpingSeverity} WARP
                </span>
              </div>

              {/* Calibrated 5-stop FEA Color Ramp */}
              <div>
                <div
                  className="h-2 w-full rounded-xs border border-[var(--ps-border)]"
                  style={{
                    background:
                      'linear-gradient(90deg, #1D4ED8 0%, #06B6D4 28%, #22C55E 52%, #F59E0B 74%, #DC2626 100%)',
                  }}
                />
                <div className="flex items-center justify-between text-[9px] font-mono text-[var(--ps-muted)] mt-0.5 tabular-nums">
                  <span>0 MPa (Safe)</span>
                  <span>{(thermalSimulation.peakStressMpa * 0.5).toFixed(1)}</span>
                  <span className="text-[var(--ps-danger)] font-semibold">
                    {thermalSimulation.peakStressMpa.toFixed(1)} MPa
                  </span>
                </div>
              </div>

              {/* Warping Telemetry Strip */}
              <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[var(--ps-divider)] text-[10px]">
                <div>
                  <div className="text-[var(--ps-muted)]">Peak Stress</div>
                  <div
                    data-testid="thermal-peak-stress"
                    className="font-mono font-bold text-[var(--ps-ink)] tabular-nums"
                  >
                    {thermalSimulation.peakStressMpa.toFixed(1)} MPa
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ps-muted)]">Est. Warp</div>
                  <div
                    data-testid="thermal-max-warp"
                    className={`font-mono font-bold tabular-nums ${
                      thermalSimulation.predictedMaxWarpMm >= 0.45
                        ? 'text-[var(--ps-danger)]'
                        : thermalSimulation.predictedMaxWarpMm >= 0.24
                        ? 'text-[var(--ps-warning)]'
                        : 'text-[var(--ps-success)]'
                    }`}
                  >
                    {thermalSimulation.predictedMaxWarpMm.toFixed(2)} mm
                  </div>
                </div>
                <div>
                  <div className="text-[var(--ps-muted)]">Warp Zones</div>
                  <div className="font-mono font-bold text-[var(--ps-ink)] tabular-nums">
                    {thermalSimulation.hotspots.length} ({thermalSimulation.highRiskAreaPct}%)
                  </div>
                </div>
              </div>

              {/* Primary Zone & Curl Deflection Preview Toggle */}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--ps-divider)]">
                <span className="text-[10px] text-[var(--ps-muted)] truncate">
                  {thermalSimulation.hotspots[0]
                    ? `Zone: ${thermalSimulation.hotspots[0].reason}`
                    : 'Uniform cooling field'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowWarpDeflection((v) => !v)}
                  data-testid="toggle-warp-deflection"
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    showWarpDeflection
                      ? 'bg-[#F97316] border-[#F97316] text-white'
                      : 'bg-[var(--ps-subtle)] border-[var(--ps-border)] text-[var(--ps-ink)] hover:border-[#F97316]'
                  }`}
                >
                  {showWarpDeflection ? 'Curl Overlay: ON' : 'Curl Preview'}
                </button>
              </div>
            </div>
          ) : (
            <div className="hidden sm:flex bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded-md px-3 py-1.5 items-center gap-3.5 text-[11px] font-medium text-[var(--ps-muted)] shadow-xs w-fit">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#E63928]" />
                <span>
                  {activeMaterial.supportsRequired
                    ? `Overhang >${activeMaterial.overhangThresholdDeg}°`
                    : `Thermal Face >${activeMaterial.overhangThresholdDeg}°`}
                </span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0F8A4B]" />
                <span>Bed Contact</span>
              </span>
            </div>
          )}
        </div>

        {/* Top-Right: Viewport Display Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowThermalHeatmap(false);
              setShowOverhangs((v) => (showThermalHeatmap ? true : !v));
            }}
            data-testid="toggle-overhang-mask"
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded border text-[11px] sm:text-[12px] font-semibold transition-colors cursor-pointer shadow-xs ${
              !showThermalHeatmap && showOverhangs
                ? 'bg-[var(--ps-surface)] border-[var(--ps-danger)] text-[var(--ps-ink)]'
                : 'bg-[var(--ps-surface)]/95 border-[var(--ps-border)] text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
            }`}
            title="Toggle eXAI overhang risk mask"
          >
            {!showThermalHeatmap && showOverhangs ? (
              <Eye className="w-3.5 h-3.5 text-[var(--ps-danger)]" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Overhang Mask</span>
          </button>

          <button
            type="button"
            onClick={() => setShowThermalHeatmap((v) => !v)}
            data-testid="toggle-thermal-heatmap"
            aria-pressed={showThermalHeatmap}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded border text-[11px] sm:text-[12px] font-semibold transition-colors cursor-pointer shadow-xs ${
              showThermalHeatmap
                ? 'bg-[var(--ps-surface)] border-[#F97316] text-[var(--ps-ink)]'
                : 'bg-[var(--ps-surface)]/95 border-[var(--ps-border)] text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
            }`}
            title="Toggle thermal stress heatmap to predict warping zones"
          >
            <Flame
              className={`w-3.5 h-3.5 ${
                showThermalHeatmap ? 'text-[#F97316]' : 'text-[var(--ps-muted)]'
              }`}
            />
            <span className="hidden sm:inline">Thermal Stress</span>
          </button>

          <button
            type="button"
            onClick={() => setShowWireframe((v) => !v)}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded border text-[11px] sm:text-[12px] font-semibold transition-colors cursor-pointer shadow-xs ${
              showWireframe
                ? 'bg-[var(--ps-surface)] border-[var(--ps-brand)] text-[var(--ps-brand)]'
                : 'bg-[var(--ps-surface)]/95 border-[var(--ps-border)] text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
            }`}
            title="Toggle triangle mesh wireframe"
          >
            <Grid3X3 className="w-3.5 h-3.5 text-[var(--ps-brand)]" />
            <span className="hidden md:inline">Wireframe</span>
          </button>

          <button
            type="button"
            onClick={handleResetCamera}
            className="p-1.5 rounded bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:border-[var(--ps-brand)] transition-colors cursor-pointer shadow-xs"
            title="Reset isometric camera"
            aria-label="Reset camera view"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Left Vertical Manual Orientation Gizmo */}
      <div className="absolute left-3 top-1/2 -translate-y-1/2 z-10 bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded-md p-2 flex flex-col gap-1.5 sm:gap-2 w-[92px] sm:w-[108px] shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--ps-muted)]">
            Orient
          </span>
          <button
            type="button"
            onClick={onResetOrientation}
            title="Reset part orientation to 0°"
            className="text-[var(--ps-muted)] hover:text-[var(--ps-brand)] cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {([90, 45, 15] as const).map((deg) => (
            <button
              key={deg}
              type="button"
              onClick={() => setStepDeg(deg)}
              className={`py-0.5 text-[10px] font-mono rounded cursor-pointer transition-colors ${
                stepDeg === deg
                  ? 'bg-[var(--ps-brand)] text-white font-bold'
                  : 'bg-[var(--ps-subtle)] text-[var(--ps-muted)] hover:text-[var(--ps-ink)]'
              }`}
            >
              {deg}°
            </button>
          ))}
        </div>

        {(['x', 'y', 'z'] as const).map((axis) => {
          const color =
            axis === 'x'
              ? 'text-[var(--ps-danger)]'
              : axis === 'y'
              ? 'text-[var(--ps-success)]'
              : 'text-[var(--ps-brand)]';
          return (
            <div key={axis} className="flex items-center justify-between gap-1">
              <span className={`text-[11px] font-mono font-bold uppercase w-3 ${color}`}>
                {axis}
              </span>
              <button
                type="button"
                onClick={() => onRotateAxis(axis, -stepDeg)}
                aria-label={`Rotate ${axis.toUpperCase()} minus ${stepDeg} degrees`}
                className="flex-1 py-1 text-[11px] font-mono font-bold bg-[var(--ps-subtle)] hover:bg-[var(--ps-brand-soft)] border border-[var(--ps-border)] rounded text-[var(--ps-ink)] cursor-pointer"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => onRotateAxis(axis, stepDeg)}
                aria-label={`Rotate ${axis.toUpperCase()} plus ${stepDeg} degrees`}
                className="flex-1 py-1 text-[11px] font-mono font-bold bg-[var(--ps-subtle)] hover:bg-[var(--ps-brand-soft)] border border-[var(--ps-border)] rounded text-[var(--ps-ink)] cursor-pointer"
              >
                +
              </button>
            </div>
          );
        })}
      </div>

      {/* Bottom Orientation Comparison Switcher */}
      <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded-md p-1 flex items-center gap-1 shadow-md max-w-[calc(100%-24px)]">
        <button
          type="button"
          onClick={() => onSelectMode('original')}
          data-testid="pose-btn-original"
          className={`px-2.5 sm:px-3.5 py-1.5 rounded text-[11px] sm:text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            orientationMode === 'original'
              ? 'bg-[var(--ps-ink)] text-[var(--ps-surface)]'
              : 'text-[var(--ps-muted)] hover:text-[var(--ps-ink)] hover:bg-[var(--ps-subtle)]'
          }`}
        >
          Original CAD
        </button>

        <button
          type="button"
          onClick={() => onSelectMode('recommended')}
          data-testid="pose-btn-recommended"
          className={`px-2.5 sm:px-3.5 py-1.5 rounded text-[11px] sm:text-[12px] font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
            orientationMode === 'recommended'
              ? 'bg-[var(--ps-brand)] text-white'
              : 'text-[var(--ps-success)] hover:bg-[var(--ps-success-bg)]'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            Recommended
            {supportReductionPct > 0
              ? ` (−${supportReductionPct}% ${activeMaterial.supportsRequired ? 'Support' : 'Risk'})`
              : ` (${recommendedLabel})`}
          </span>
        </button>

        {orientationMode === 'custom' && (
          <span className="hidden sm:inline px-2.5 py-1.5 rounded text-[11px] font-mono font-bold bg-[var(--ps-warning-bg)] text-[var(--ps-warning)] border border-[var(--ps-warning-border)] whitespace-nowrap">
            Custom
          </span>
        )}
      </div>

      {/* Subtle Bottom-Right Orbit Hint (desktop wide only) */}
      <div className="hidden xl:block absolute bottom-3.5 right-3.5 z-10 text-[11px] font-mono text-[var(--ps-muted)] bg-[var(--ps-surface)]/95 border border-[var(--ps-border)] rounded px-2.5 py-1 shadow-2xs">
        Drag: Orbit · Scroll: Zoom · Drop .STL
      </div>

      {/* Drag & Drop STL Overlay */}
      {dragOver && (
        <div className="absolute inset-0 z-30 bg-[var(--ps-surface)]/92 border-2 border-dashed border-[var(--ps-brand)] flex flex-col items-center justify-center pointer-events-none">
          <Upload className="w-10 h-10 text-[var(--ps-brand)] mb-3" />
          <div className="text-[16px] font-bold text-[var(--ps-ink)]">
            Release to Inspect STL Geometry
          </div>
          <div className="text-[12px] text-[var(--ps-muted)] mt-1">
            Client-side overhang &amp; orientation eXAI runs instantly
          </div>
        </div>
      )}
    </div>
  );
};
