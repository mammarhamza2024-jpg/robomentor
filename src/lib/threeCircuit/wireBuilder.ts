import * as THREE from 'three';

export interface WireObstacleBox {
  componentId: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

export interface Wire3DVisual {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  wireId: string;
  dispose: () => void;
}

export interface BuildWire3DOptions {
  wireId: string;
  fromComponentId: string;
  toComponentId: string;
  startWorld: THREE.Vector3;
  endWorld: THREE.Vector3;
  color: string;
  isSelected: boolean;
  isFault: boolean;
  isDimmed: boolean;
  isHighlighted: boolean;
  /** 0..1 curve progress for Step-by-Step assembly animation */
  drawProgress?: number;
  dupontBootMaterial: THREE.Material;
  archIndex?: number;
  obstacles?: WireObstacleBox[];
}

function segmentIntersectsBoxXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: WireObstacleBox,
  margin = 0.25
): boolean {
  const minX = box.minX - margin;
  const maxX = box.maxX + margin;
  const minZ = box.minZ - margin;
  const maxZ = box.maxZ + margin;

  // Quick AABB reject
  if (Math.max(ax, bx) < minX || Math.min(ax, bx) > maxX) return false;
  if (Math.max(az, bz) < minZ || Math.min(az, bz) > maxZ) return false;

  // Sample 9 points along XZ segment to robustly test interior box intersection
  for (let i = 1; i <= 8; i++) {
    const t = i / 9;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      return true;
    }
  }
  return false;
}

export function buildWire3D(opts: BuildWire3DOptions): Wire3DVisual {
  const {
    wireId,
    fromComponentId,
    toComponentId,
    startWorld,
    endWorld,
    color,
    isSelected,
    isFault,
    isDimmed,
    isHighlighted,
    drawProgress = 1,
    dupontBootMaterial,
    archIndex = 0,
    obstacles = [],
  } = opts;

  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const p0 = startWorld.clone();
  const p3 = endWorld.clone();

  const dx = p3.x - p0.x;
  const dz = p3.z - p0.z;
  const dist = p0.distanceTo(p3);

  // Perpendicular horizontal unit vector for separating parallel wires & avoiding crossings
  const lenXZ = Math.hypot(dx, dz) || 1;
  const perpX = -dz / lenXZ;
  const perpZ = dx / lenXZ;
  const laneSlot = ((archIndex % 7) - 3) * 0.085;

  // Check if direct XZ path intersects any third-party component or crosses over tall host bodies
  let requiredClearanceY = Math.max(p0.y, p3.y) + Math.min(2.3, Math.max(0.45, dist * 0.19));
  let lateralNudge = laneSlot;

  for (const obs of obstacles) {
    const isEndpoint = obs.componentId === fromComponentId || obs.componentId === toComponentId;
    if (segmentIntersectsBoxXZ(p0.x, p0.z, p3.x, p3.z, obs, isEndpoint ? -0.15 : 0.22)) {
      // Elevate wire cleanly above obstacle height (never clips through 3D components!)
      requiredClearanceY = Math.max(requiredClearanceY, obs.topY + 0.42 + (archIndex % 4) * 0.14);
      if (!isEndpoint) {
        const obsCenterX = (obs.minX + obs.maxX) / 2;
        const obsCenterZ = (obs.minZ + obs.maxZ) / 2;
        const sideSign =
          (obsCenterX - p0.x) * perpX + (obsCenterZ - p0.z) * perpZ >= 0 ? -1 : 1;
        lateralNudge += sideSign * 0.42;
      }
    }
  }

  // Slight takeoff straight up from DuPont socket before arcing smoothly across routing lane
  const takeoffY = 0.28 + (archIndex % 3) * 0.06;
  const p0Lift = new THREE.Vector3(p0.x, p0.y + takeoffY, p0.z);
  const p3Lift = new THREE.Vector3(p3.x, p3.y + takeoffY, p3.z);

  const archHeightY = requiredClearanceY + (archIndex % 5) * 0.11;
  const p1 = new THREE.Vector3(
    THREE.MathUtils.lerp(p0.x, p3.x, 0.24) + perpX * lateralNudge * 0.7,
    archHeightY,
    THREE.MathUtils.lerp(p0.z, p3.z, 0.24) + perpZ * lateralNudge * 0.7
  );
  const p2 = new THREE.Vector3(
    THREE.MathUtils.lerp(p0.x, p3.x, 0.76) + perpX * lateralNudge * 0.7,
    archHeightY,
    THREE.MathUtils.lerp(p0.z, p3.z, 0.76) + perpZ * lateralNudge * 0.7
  );

  const fullCurve = new THREE.CatmullRomCurve3([p0, p0Lift, p1, p2, p3Lift, p3], false, 'catmullrom', 0.35);
  const clampedProgress = THREE.MathUtils.clamp(drawProgress, 0.04, 1);

  let curveToRender: THREE.Curve<THREE.Vector3> = fullCurve;
  if (clampedProgress < 0.999) {
    const sampleCount = Math.max(8, Math.round(clampedProgress * 32));
    const partialPts: THREE.Vector3[] = [];
    for (let i = 0; i <= sampleCount; i++) {
      partialPts.push(fullCurve.getPoint((i / sampleCount) * clampedProgress));
    }
    curveToRender = new THREE.CatmullRomCurve3(partialPts);
  }

  const tubeRadius = isSelected || isFault || isHighlighted ? 0.078 : 0.056;
  const tubeGeo = new THREE.TubeGeometry(curveToRender, 36, tubeRadius, 10, false);
  geometries.push(tubeGeo);

  const baseColor = new THREE.Color(isFault ? '#dc2626' : color || '#eab308');
  const wireMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: 0.28,
    metalness: 0.05,
    emissive: isFault
      ? new THREE.Color('#dc2626')
      : isSelected || isHighlighted
      ? baseColor
      : new THREE.Color(0x000000),
    emissiveIntensity: isFault ? 0.55 : isSelected || isHighlighted ? 0.48 : 0,
    transparent: isDimmed,
    opacity: isDimmed ? 0.2 : 1,
  });
  materials.push(wireMat);

  const wireMesh = new THREE.Mesh(tubeGeo, wireMat);
  wireMesh.castShadow = !isDimmed;
  wireMesh.userData = { hitType: 'wire', wireId };
  group.add(wireMesh);

  // Invisible thicker hit cylinder for effortless wire clicking
  const hitGeo = new THREE.TubeGeometry(fullCurve, 22, 0.17, 6, false);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  geometries.push(hitGeo);
  materials.push(hitMat);
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.userData = { hitType: 'wire', wireId };
  group.add(hitMesh);

  // Molded black DuPont jumper terminal boots + metallic collar + gold pin tip anchored cleanly at socket coordinates
  const bootGeo = new THREE.BoxGeometry(0.135, 0.24, 0.135);
  const crimpGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.06, 8);
  const tipGeo = new THREE.BoxGeometry(0.055, 0.08, 0.055);
  const crimpMat = new THREE.MeshStandardMaterial({
    color: 0xd4d4d8,
    metalness: 0.85,
    roughness: 0.25,
  });
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xe3b341,
    metalness: 0.9,
    roughness: 0.2,
  });
  geometries.push(bootGeo, crimpGeo, tipGeo);
  materials.push(crimpMat, tipMat);

  const bootStart = new THREE.Mesh(bootGeo, dupontBootMaterial);
  bootStart.position.copy(p0).setY(p0.y + 0.11);
  bootStart.castShadow = true;
  bootStart.userData = { hitType: 'wire', wireId };
  group.add(bootStart);

  const tipStart = new THREE.Mesh(tipGeo, tipMat);
  tipStart.position.copy(p0).setY(p0.y - 0.01);
  tipStart.userData = { hitType: 'wire', wireId };
  group.add(tipStart);

  const crimpStart = new THREE.Mesh(crimpGeo, crimpMat);
  crimpStart.position.copy(p0).setY(p0.y + 0.24);
  crimpStart.userData = { hitType: 'wire', wireId };
  group.add(crimpStart);

  if (clampedProgress > 0.94) {
    const bootEnd = new THREE.Mesh(bootGeo, dupontBootMaterial);
    bootEnd.position.copy(p3).setY(p3.y + 0.11);
    bootEnd.castShadow = true;
    bootEnd.userData = { hitType: 'wire', wireId };
    group.add(bootEnd);

    const tipEnd = new THREE.Mesh(tipGeo, tipMat);
    tipEnd.position.copy(p3).setY(p3.y - 0.01);
    tipEnd.userData = { hitType: 'wire', wireId };
    group.add(tipEnd);

    const crimpEnd = new THREE.Mesh(crimpGeo, crimpMat);
    crimpEnd.position.copy(p3).setY(p3.y + 0.24);
    crimpEnd.userData = { hitType: 'wire', wireId };
    group.add(crimpEnd);
  }

  return {
    group,
    hitMesh,
    wireId,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
