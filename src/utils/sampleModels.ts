import * as THREE from 'three';
import { SampleModelId } from '../types/printsight';

export interface SampleModelDefinition {
  id: SampleModelId;
  fileName: string;
  displayName: string;
  description: string;
  printerProfile: string;
  defaultMaterialId: string;
  uploadedAtLabel: string;
  accentHex: string;
  build: () => ArrayBuffer;
}

/**
 * Serializes a list of THREE.BufferGeometries (already positioned/rotated) into a valid binary STL ArrayBuffer.
 */
function geometriesToBinaryStl(geometries: THREE.BufferGeometry[], headerLabel: string): ArrayBuffer {
  const triangles: number[] = [];

  for (const rawGeo of geometries) {
    const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i += 3) {
      triangles.push(
        pos.getX(i),
        pos.getY(i),
        pos.getZ(i),
        pos.getX(i + 1),
        pos.getY(i + 1),
        pos.getZ(i + 1),
        pos.getX(i + 2),
        pos.getY(i + 2),
        pos.getZ(i + 2)
      );
    }
    if (geo !== rawGeo) geo.dispose();
    rawGeo.dispose();
  }

  const triCount = triangles.length / 9;
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);

  // 80-byte ASCII header
  const encoder = new TextEncoder();
  const headerBytes = encoder.encode(`PrintSight CAD ${headerLabel}`.slice(0, 79));
  new Uint8Array(buffer, 0, headerBytes.length).set(headerBytes);
  view.setUint32(80, triCount, true);

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const cb = new THREE.Vector3();
  const ab = new THREE.Vector3();

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    vA.set(triangles[base], triangles[base + 1], triangles[base + 2]);
    vB.set(triangles[base + 3], triangles[base + 4], triangles[base + 5]);
    vC.set(triangles[base + 6], triangles[base + 7], triangles[base + 8]);

    cb.subVectors(vC, vB);
    ab.subVectors(vA, vB);
    cb.cross(ab).normalize();

    view.setFloat32(offset, cb.x, true);
    view.setFloat32(offset + 4, cb.y, true);
    view.setFloat32(offset + 8, cb.z, true);
    offset += 12;

    for (const v of [vA, vB, vC]) {
      view.setFloat32(offset, v.x, true);
      view.setFloat32(offset + 4, v.y, true);
      view.setFloat32(offset + 8, v.z, true);
      offset += 12;
    }

    view.setUint16(offset, 0, true);
    offset += 2;
  }

  return buffer;
}

function makeBox(w: number, d: number, h: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, d, h);
  g.translate(x, y, z);
  return g;
}

function makeCylinderZ(
  rTop: number,
  rBot: number,
  height: number,
  segs: number,
  x: number,
  y: number,
  z: number
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, height, segs);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

/**
 * 1. Bracket_X34_v2.stl
 * Industrial aerospace mounting L-bracket oriented poorly with a massive horizontal cantilevered flange
 * hanging at Z = 68 mm — creates high overhang ratio that drops dramatically when flipped 180°.
 */
function buildBracketX34(): ArrayBuffer {
  const parts: THREE.BufferGeometry[] = [
    // Narrow vertical stem resting on bed
    makeBox(16, 48, 72, -32, 0, 36),
    // Wide heavy cantilevered top shelf hanging in mid-air (creates huge downward overhang!)
    makeBox(92, 64, 12, 6, 0, 68),
    // Secondary overhanging actuator arm
    makeBox(48, 34, 10, 34, 0, 44),
    // Side gusset ribs
    makeBox(36, 6, 26, -6, 20, 52),
    makeBox(36, 6, 26, -6, -20, 52),
    // Mounting boss cylinders on upper flange
    makeCylinderZ(11, 11, 16, 24, 34, 18, 76),
    makeCylinderZ(11, 11, 16, 24, 34, -18, 76),
    // Side alignment pin protruding horizontally
    (() => {
      const cyl = new THREE.CylinderGeometry(7, 7, 26, 20);
      cyl.rotateZ(Math.PI / 2);
      cyl.translate(-48, 0, 48);
      return cyl;
    })(),
  ];
  return geometriesToBinaryStl(parts, 'Bracket_X34_v2');
}

/**
 * 2. Enclosure_Top_v4.stl
 * Industrial sensor housing oriented upside-down (cavity facing down), so the entire inner ceiling
 * hangs unsupported at Z = 44 mm. Flipping 180° puts the flat exterior roof cleanly on Z = 0!
 */
function buildEnclosureTop(): ArrayBuffer {
  const parts: THREE.BufferGeometry[] = [
    // Top roof plate elevated at Z = 44 (massive underside overhang until flipped!)
    makeBox(112, 84, 8, 0, 0, 44),
    // Perimeter skirt walls extending downward
    makeBox(112, 7, 42, 0, 38.5, 21),
    makeBox(112, 7, 42, 0, -38.5, 21),
    makeBox(7, 70, 42, 52.5, 0, 21),
    makeBox(7, 70, 42, -52.5, 0, 21),
    // Internal PCB standoffs hanging down from roof
    makeCylinderZ(5, 5, 24, 16, -34, -22, 28),
    makeCylinderZ(5, 5, 24, 16, 34, -22, 28),
    makeCylinderZ(5, 5, 24, 16, -34, 22, 28),
    makeCylinderZ(5, 5, 24, 16, 34, 22, 28),
    // Exterior connector shroud protruding off side wall
    makeBox(22, 32, 16, 62, 0, 32),
  ];
  return geometriesToBinaryStl(parts, 'Enclosure_Top_v4');
}

/**
 * 3. Turbine_Impeller_R4.stl
 * Radial flow impeller standing on its edge (rotated 90° around X), creating cantilevered blades
 * and hub faces. Rotating X ±90° seats the wide flat backplate flush onto the build plate.
 */
function buildTurbineImpeller(): ArrayBuffer {
  const parts: THREE.BufferGeometry[] = [];
  const rotMat = new THREE.Matrix4().makeRotationX(Math.PI / 2);

  // Backplate disc (will sit vertical when rotated X 90°)
  const backplate = makeCylinderZ(44, 46, 8, 32, 0, 0, 4);
  backplate.applyMatrix4(rotMat);
  parts.push(backplate);

  // Central tapered hub
  const hub = makeCylinderZ(12, 20, 38, 28, 0, 0, 24);
  hub.applyMatrix4(rotMat);
  parts.push(hub);

  // Top shaft collar
  const collar = makeCylinderZ(10, 10, 12, 24, 0, 0, 46);
  collar.applyMatrix4(rotMat);
  parts.push(collar);

  // 8 radial pitched vanes
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const vane = new THREE.BoxGeometry(28, 3.6, 24);
    vane.rotateX(0.32); // pitched aero vane
    vane.translate(26, 0, 18);
    vane.rotateZ(angle);
    vane.applyMatrix4(rotMat);
    parts.push(vane);
  }

  return geometriesToBinaryStl(parts, 'Turbine_Impeller_R4');
}

/**
 * 4. Manifold_Block_M8.stl
 * Pneumatic valve manifold block with stepped upper rail and 3 horizontal port bosses.
 */
function buildManifoldBlock(): ArrayBuffer {
  const parts: THREE.BufferGeometry[] = [
    // Main core body
    makeBox(74, 44, 38, 0, 0, 19),
    // Stepped upper bridge overhanging along +Y
    makeBox(82, 28, 12, 0, 16, 44),
    // Base mounting ears
    makeBox(94, 52, 7, 0, 0, 3.5),
    // Three top port nozzles
    makeCylinderZ(8.5, 9.5, 16, 20, -24, 14, 56),
    makeCylinderZ(8.5, 9.5, 16, 20, 0, 14, 56),
    makeCylinderZ(8.5, 9.5, 16, 20, 24, 14, 56),
    // Side pressure inlet fitting
    (() => {
      const inlet = new THREE.CylinderGeometry(9, 10, 20, 20);
      inlet.rotateZ(Math.PI / 2);
      inlet.translate(45, -4, 24);
      return inlet;
    })(),
  ];
  return geometriesToBinaryStl(parts, 'Manifold_Block_M8');
}

export const SAMPLE_MODELS: SampleModelDefinition[] = [
  {
    id: 'bracket',
    fileName: 'Bracket_X34_v2.stl',
    displayName: 'Bracket_X34_v2',
    description: 'Aerospace L-bracket with cantilevered gusset flange & twin mounting bosses',
    printerProfile: 'FDM-Cell-05 · Standard PLA',
    defaultMaterialId: 'pla-standard',
    uploadedAtLabel: '14 mins ago',
    accentHex: '#0096D6',
    build: buildBracketX34,
  },
  {
    id: 'enclosure',
    fileName: 'Enclosure_Top_v4.stl',
    displayName: 'Enclosure_Top_v4',
    description: 'Industrial sensor housing with recessed cavity, standoffs & connector hood',
    printerProfile: 'FDM-Cell-06 · Tough PETG',
    defaultMaterialId: 'petg-tough',
    uploadedAtLabel: '42 mins ago',
    accentHex: '#38BDF8',
    build: buildEnclosureTop,
  },
  {
    id: 'impeller',
    fileName: 'Turbine_Impeller_R4.stl',
    displayName: 'Turbine_Impeller_R4',
    description: '8-vane pitched radial impeller with central shaft hub & tapered shroud',
    printerProfile: 'MJF-Unit-01 · HP PA12',
    defaultMaterialId: 'hp-pa12-mjf',
    uploadedAtLabel: '2 hrs ago',
    accentHex: '#818CF8',
    build: buildTurbineImpeller,
  },
  {
    id: 'manifold',
    fileName: 'Manifold_Block_M8.stl',
    displayName: 'Manifold_Block_M8',
    description: '3-port hydraulic manifold block with stepped upper bridge & inlet fitting',
    printerProfile: 'MJF-Unit-04 · HP PA12-GB',
    defaultMaterialId: 'hp-pa12-gb',
    uploadedAtLabel: '4 hrs ago',
    accentHex: '#2DD4BF',
    build: buildManifoldBlock,
  },
];

const cachedBuffers = new Map<SampleModelId, ArrayBuffer>();

export function getSampleModelBuffer(id: SampleModelId): ArrayBuffer {
  let buf = cachedBuffers.get(id);
  if (!buf) {
    const def = SAMPLE_MODELS.find((s) => s.id === id) ?? SAMPLE_MODELS[0];
    buf = def.build();
    cachedBuffers.set(id, buf);
  }
  return buf;
}

export function getSampleModelDefinition(id: SampleModelId): SampleModelDefinition {
  return SAMPLE_MODELS.find((s) => s.id === id) ?? SAMPLE_MODELS[0];
}
