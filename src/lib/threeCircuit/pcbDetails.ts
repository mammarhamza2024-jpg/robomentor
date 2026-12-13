import * as THREE from 'three';
import { SharedCircuitMaterials } from './materials';

export interface PcbBuilderCtx {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  tagMesh: (mesh: THREE.Object3D) => THREE.Object3D;
  shared: SharedCircuitMaterials;
}

export function addMountingHoles(
  ctx: PcbBuilderCtx,
  topY: number,
  coords: Array<[number, number]>,
  radius = 0.14
): void {
  const padGeo = ctx.trackGeo(new THREE.CylinderGeometry(radius, radius, 0.02, 16));
  const boreGeo = ctx.trackGeo(new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, 0.19, 14));
  const boreMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x05080f, roughness: 0.9 }));

  for (const [hx, hz] of coords) {
    const pad = new THREE.Mesh(padGeo, ctx.shared.copperPad);
    pad.position.set(hx, topY + 0.008, hz);
    ctx.bodyGroup.add(pad);

    const bore = new THREE.Mesh(boreGeo, boreMat);
    bore.position.set(hx, topY - 0.06, hz);
    ctx.bodyGroup.add(bore);
  }
}

export function addUsbConnector(
  ctx: PcbBuilderCtx,
  kind: 'usb-b' | 'micro-usb' | 'mini-usb' | 'usb-c' | 'usb-a-dual',
  x: number,
  topY: number,
  z: number,
  orientation: 'left' | 'bottom' | 'right' | 'top' = 'left'
): void {
  const usbGroup = new THREE.Group();
  usbGroup.position.set(x, topY, z);
  const rotMap = { left: 0, bottom: Math.PI / 2, right: Math.PI, top: -Math.PI / 2 };
  usbGroup.rotation.y = rotMap[orientation];

  const cavityMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85 }));
  const tongueMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.4 }));

  if (kind === 'usb-b') {
    const shell = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.98, 0.56, 0.72)), ctx.shared.silverMetal);
    shell.position.set(0, 0.28, 0);
    usbGroup.add(ctx.tagMesh(shell));

    const lip = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.08, 0.62, 0.78)), ctx.shared.brushedShield);
    lip.position.set(-0.48, 0.28, 0);
    usbGroup.add(ctx.tagMesh(lip));

    const cavity = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.14, 0.34, 0.44)), cavityMat);
    cavity.position.set(-0.48, 0.28, 0);
    usbGroup.add(cavity);

    const tongue = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.12, 0.14, 0.26)), tongueMat);
    tongue.position.set(-0.49, 0.28, 0);
    usbGroup.add(tongue);
  } else if (kind === 'usb-a-dual') {
    const shell = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(1.08, 0.88, 0.82)), ctx.shared.silverMetal);
    shell.position.set(0, 0.44, 0);
    usbGroup.add(ctx.tagMesh(shell));
    for (const yOff of [0.24, 0.64]) {
      const cav = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.12, 0.24, 0.64)), cavityMat);
      cav.position.set(-0.5, yOff, 0);
      usbGroup.add(cav);
      const tng = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.1, 0.08, 0.54)), tongueMat);
      tng.position.set(-0.51, yOff + 0.03, 0);
      usbGroup.add(tng);
    }
  } else if (kind === 'mini-usb') {
    const shell = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.56, 0.28, 0.52)), ctx.shared.silverMetal);
    shell.position.set(0, 0.14, 0);
    usbGroup.add(ctx.tagMesh(shell));
    const cav = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.1, 0.16, 0.36)), cavityMat);
    cav.position.set(-0.25, 0.14, 0);
    usbGroup.add(cav);
  } else if (kind === 'usb-c') {
    const shell = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.46, 0.2, 0.56)), ctx.shared.silverMetal);
    shell.position.set(0, 0.1, 0);
    usbGroup.add(ctx.tagMesh(shell));
    const cav = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.08, 0.1, 0.4)), cavityMat);
    cav.position.set(-0.21, 0.1, 0);
    usbGroup.add(cav);
  } else {
    // micro-usb
    const shell = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.42, 0.18, 0.54)), ctx.shared.silverMetal);
    shell.position.set(0, 0.09, 0);
    usbGroup.add(ctx.tagMesh(shell));
    const cav = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.08, 0.09, 0.38)), cavityMat);
    cav.position.set(-0.19, 0.09, 0);
    usbGroup.add(cav);
  }

  ctx.group.add(usbGroup);
}

export function addDcBarrelJack(ctx: PcbBuilderCtx, x: number, topY: number, z: number): void {
  const jackGroup = new THREE.Group();
  jackGroup.position.set(x, topY, z);

  const housing = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.84, 0.52, 0.56)), ctx.shared.headerPlastic);
  housing.position.set(0, 0.26, 0);
  jackGroup.add(ctx.tagMesh(housing));

  const frontCyl = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.22, 16)),
    ctx.shared.headerPlastic
  );
  frontCyl.rotation.z = Math.PI / 2;
  frontCyl.position.set(-0.4, 0.26, 0);
  jackGroup.add(ctx.tagMesh(frontCyl));

  const boreMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.9 }));
  const bore = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 14)), boreMat);
  bore.rotation.z = Math.PI / 2;
  bore.position.set(-0.5, 0.26, 0);
  jackGroup.add(bore);

  const centerPin = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 10)),
    ctx.shared.silverMetal
  );
  centerPin.rotation.z = Math.PI / 2;
  centerPin.position.set(-0.44, 0.26, 0);
  jackGroup.add(centerPin);

  ctx.group.add(jackGroup);
}

export function addDipIc(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  z: number,
  w = 0.56,
  d = 1.85,
  pinPairs = 14
): void {
  const icGroup = new THREE.Group();
  icGroup.position.set(x, topY, z);

  // DIP Socket carrier
  const socket = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(w + 0.12, 0.1, d + 0.08)), ctx.shared.headerPlastic);
  socket.position.set(0, 0.05, 0);
  icGroup.add(ctx.tagMesh(socket));

  // Epoxy IC body
  const body = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(w, 0.15, d)), ctx.shared.icPackage);
  body.position.set(0, 0.16, 0);
  icGroup.add(ctx.tagMesh(body));

  // Pin-1 crescent notch
  const notchMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 }));
  const notch = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 12)), notchMat);
  notch.position.set(0, 0.24, -d / 2 + 0.1);
  icGroup.add(notch);

  // Gullwing silver IC legs on both sides
  const legGeo = ctx.trackGeo(new THREE.BoxGeometry(0.11, 0.14, 0.045));
  for (let i = 0; i < pinPairs; i++) {
    const lz = -d * 0.44 + (i * (d * 0.88)) / Math.max(1, pinPairs - 1);
    const legL = new THREE.Mesh(legGeo, ctx.shared.silverMetal);
    legL.position.set(-w / 2 - 0.04, 0.09, lz);
    icGroup.add(legL);
    const legR = new THREE.Mesh(legGeo, ctx.shared.silverMetal);
    legR.position.set(w / 2 + 0.04, 0.09, lz);
    icGroup.add(legR);
  }

  ctx.group.add(icGroup);
}

export function addQfpIc(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  z: number,
  size = 0.56,
  rotated45 = false,
  leadsPerSide = 6
): void {
  const g = new THREE.Group();
  g.position.set(x, topY, z);
  if (rotated45) g.rotation.y = Math.PI / 4;

  const pkg = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(size, 0.11, size)), ctx.shared.icPackage);
  pkg.position.set(0, 0.06, 0);
  g.add(ctx.tagMesh(pkg));

  const leadGeoX = ctx.trackGeo(new THREE.BoxGeometry(0.1, 0.04, 0.035));
  const leadGeoZ = ctx.trackGeo(new THREE.BoxGeometry(0.035, 0.04, 0.1));
  for (let i = 0; i < leadsPerSide; i++) {
    const off = -size * 0.36 + (i * (size * 0.72)) / Math.max(1, leadsPerSide - 1);
    const l1 = new THREE.Mesh(leadGeoX, ctx.shared.silverMetal);
    l1.position.set(-size / 2 - 0.04, 0.025, off);
    g.add(l1);
    const l2 = new THREE.Mesh(leadGeoX, ctx.shared.silverMetal);
    l2.position.set(size / 2 + 0.04, 0.025, off);
    g.add(l2);
    const l3 = new THREE.Mesh(leadGeoZ, ctx.shared.silverMetal);
    l3.position.set(off, 0.025, -size / 2 - 0.04);
    g.add(l3);
    const l4 = new THREE.Mesh(leadGeoZ, ctx.shared.silverMetal);
    l4.position.set(off, 0.025, size / 2 + 0.04);
    g.add(l4);
  }

  ctx.group.add(g);
}

export function addSmdRegulator(ctx: PcbBuilderCtx, x: number, topY: number, z: number): void {
  const g = new THREE.Group();
  g.position.set(x, topY, z);

  const tab = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.28, 0.04, 0.24)), ctx.shared.silverMetal);
  tab.position.set(-0.08, 0.02, 0);
  g.add(tab);

  const pkg = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.26, 0.12, 0.36)), ctx.shared.icPackage);
  pkg.position.set(0.05, 0.06, 0);
  g.add(ctx.tagMesh(pkg));

  const legGeo = ctx.trackGeo(new THREE.BoxGeometry(0.1, 0.04, 0.05));
  for (const lz of [-0.11, 0, 0.11]) {
    const leg = new THREE.Mesh(legGeo, ctx.shared.silverMetal);
    leg.position.set(0.22, 0.02, lz);
    g.add(leg);
  }
  ctx.group.add(g);
}

export function addCrystalOscillator(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  z: number,
  horizontal = false
): void {
  const g = new THREE.Group();
  g.position.set(x, topY, z);
  if (horizontal) g.rotation.y = Math.PI / 2;

  const base = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.22, 0.04, 0.5)), ctx.shared.silverMetal);
  base.position.set(0, 0.02, 0);
  g.add(base);

  const dome = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.18, 0.14, 0.42)), ctx.shared.brushedShield);
  dome.position.set(0, 0.09, 0);
  g.add(ctx.tagMesh(dome));
  ctx.group.add(g);
}

export function addElectrolyticCan(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  z: number,
  radius = 0.2,
  height = 0.34,
  sleeveHex = 0x1e293b
): void {
  const g = new THREE.Group();
  g.position.set(x, topY, z);

  const base = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(radius * 2.1, 0.06, radius * 2.1)), ctx.shared.headerPlastic);
  base.position.set(0, 0.03, 0);
  g.add(base);

  const can = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(radius, radius, height, 18)),
    ctx.shared.silverMetal
  );
  can.position.set(0, 0.06 + height / 2, 0);
  g.add(ctx.tagMesh(can));

  const sleeveMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: sleeveHex, roughness: 0.42 }));
  const stripe = new THREE.Mesh(
    ctx.trackGeo(new THREE.CylinderGeometry(radius + 0.008, radius + 0.008, height * 0.9, 18, 1, true, 0, Math.PI * 0.48)),
    sleeveMat
  );
  stripe.position.set(0, 0.06 + height / 2, 0);
  g.add(stripe);

  ctx.group.add(g);
}

export function addTactileSwitch(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  z: number,
  capColor = 0xef4444
): THREE.MeshStandardMaterial {
  const g = new THREE.Group();
  g.position.set(x, topY, z);

  const frame = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.32, 0.12, 0.32)), ctx.shared.silverMetal);
  frame.position.set(0, 0.06, 0);
  g.add(ctx.tagMesh(frame));

  const capMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: capColor, roughness: 0.4 }));
  const cap = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.095, 0.1, 0.1, 14)), capMat);
  cap.position.set(0, 0.16, 0);
  g.add(ctx.tagMesh(cap));

  ctx.group.add(g);
  return capMat;
}

export function addSmdLed(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  z: number,
  colorHex: number,
  initialGlow = 0.25
): THREE.MeshStandardMaterial {
  const padL = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.05, 0.02, 0.08)), ctx.shared.silverMetal);
  padL.position.set(x - 0.06, topY + 0.01, z);
  ctx.group.add(padL);
  const padR = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.05, 0.02, 0.08)), ctx.shared.silverMetal);
  padR.position.set(x + 0.06, topY + 0.01, z);
  ctx.group.add(padR);

  const ledMat = ctx.trackMat(
    new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: initialGlow,
      roughness: 0.25,
    })
  );
  const lens = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.09, 0.05, 0.075)), ledMat);
  lens.position.set(x, topY + 0.025, z);
  ctx.group.add(lens);
  return ledMat;
}

export function addIcspHeader(ctx: PcbBuilderCtx, x: number, topY: number, z: number): void {
  const g = new THREE.Group();
  g.position.set(x, topY, z);

  const base = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.42, 0.08, 0.28)), ctx.shared.headerPlastic);
  base.position.set(0, 0.04, 0);
  g.add(ctx.tagMesh(base));

  const pinGeo = ctx.trackGeo(new THREE.BoxGeometry(0.045, 0.22, 0.045));
  for (let col = -1; col <= 1; col++) {
    for (const row of [-0.07, 0.07]) {
      const p = new THREE.Mesh(pinGeo, ctx.shared.goldPin);
      p.position.set(col * 0.13, 0.15, row);
      g.add(p);
    }
  }
  ctx.group.add(g);
}

export function addFemaleHeaderHousing(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  zCenter: number,
  lengthZ: number,
  widthX = 0.26,
  heightY = 0.34
): void {
  const box = new THREE.Mesh(
    ctx.trackGeo(new THREE.BoxGeometry(widthX, heightY, lengthZ)),
    ctx.shared.headerPlastic
  );
  box.position.set(x, topY + heightY / 2, zCenter);
  ctx.bodyGroup.add(ctx.tagMesh(box));
}

export function addScrewTerminalBlock(
  ctx: PcbBuilderCtx,
  x: number,
  topY: number,
  z: number,
  ways: 2 | 3,
  mat: THREE.Material
): void {
  const d = ways === 2 ? 0.68 : 0.98;
  const g = new THREE.Group();
  g.position.set(x, topY, z);

  const block = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.52, 0.44, d)), mat);
  block.position.set(0, 0.22, 0);
  g.add(ctx.tagMesh(block));

  const screwGeo = ctx.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14));
  const slotMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 }));
  const slotGeo = ctx.trackGeo(new THREE.BoxGeometry(0.16, 0.02, 0.03));

  for (let i = 0; i < ways; i++) {
    const sz = -d / 2 + d / (ways * 2) + (i * d) / ways;
    const screw = new THREE.Mesh(screwGeo, ctx.shared.silverMetal);
    screw.position.set(0, 0.45, sz);
    g.add(screw);

    const slot = new THREE.Mesh(slotGeo, slotMat);
    slot.position.set(0, 0.47, sz);
    g.add(slot);
  }
  ctx.group.add(g);
}

export function addTrimmerPot(ctx: PcbBuilderCtx, x: number, topY: number, z: number): void {
  const g = new THREE.Group();
  g.position.set(x, topY, z);

  const body = new THREE.Mesh(ctx.trackGeo(new THREE.BoxGeometry(0.32, 0.34, 0.32)), ctx.shared.screwTerminalBlue);
  body.position.set(0, 0.17, 0);
  g.add(ctx.tagMesh(body));

  const screw = new THREE.Mesh(ctx.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12)), ctx.shared.goldPin);
  screw.position.set(0.06, 0.35, -0.06);
  g.add(screw);
  ctx.group.add(g);
}
