import * as THREE from 'three';
import { ComponentRuntimeState } from '../virtualLabEngine';
import {
  getPlacedComponentDef,
  PlacedComponent,
  VirtualComponentType,
  VirtualPinDef,
} from '../virtualLabLibrary';
import {
  createArduinoPcbTexture,
  createBreadboardTopTexture,
  createEsp32PcbTexture,
  createGenericModulePcbTexture,
  createHcsr04PcbTexture,
  createPinLabelSpriteTexture,
  createRaspberryPiPcbTexture,
  createSilkscreenLabelTexture,
  paintScreenCanvas,
  paintThermalBadgeCanvas,
  SharedCircuitMaterials,
} from './materials';
import {
  addCrystalOscillator,
  addDcBarrelJack,
  addDipIc,
  addElectrolyticCan,
  addFemaleHeaderHousing,
  addIcspHeader,
  addMountingHoles,
  addQfpIc,
  addScrewTerminalBlock,
  addSmdLed,
  addSmdRegulator,
  addTactileSwitch,
  addTrimmerPot,
  addUsbConnector,
  PcbBuilderCtx,
} from './pcbDetails';
import { disposeGltfSceneObject, loadOptionalGltfModel } from './gltfLoader';

export const CIRCUIT_WORLD_SCALE = 0.024;
export const CANVAS_CENTER_X = 520;
export const CANVAS_CENTER_Y = 280;

export function canvasToWorldXZ(x: number, y: number, width: number, height: number): { x: number; z: number } {
  return {
    x: (x + width / 2 - CANVAS_CENTER_X) * CIRCUIT_WORLD_SCALE,
    z: (y + height / 2 - CANVAS_CENTER_Y) * CIRCUIT_WORLD_SCALE,
  };
}

export function worldXZToCanvas(
  worldX: number,
  worldZ: number,
  width: number,
  height: number
): { x: number; y: number } {
  const cx = worldX / CIRCUIT_WORLD_SCALE + CANVAS_CENTER_X - width / 2;
  const cy = worldZ / CIRCUIT_WORLD_SCALE + CANVAS_CENTER_Y - height / 2;
  return {
    x: Math.round(Math.max(10, Math.min(1040 - width - 10, cx)) / 20) * 20,
    y: Math.round(Math.max(10, Math.min(560 - height - 10, cy)) / 20) * 20,
  };
}

export interface PinAnchorVisual {
  pinDef: VirtualPinDef;
  localPos: THREE.Vector3;
  hitMesh: THREE.Mesh;
  pinPost: THREE.Mesh;
  highlightRing: THREE.Mesh;
  labelSprite: THREE.Sprite;
  leaderLine: THREE.Line;
  normalTex: THREE.Texture;
  highlightTex: THREE.Texture;
  isPrimaryPin: boolean;
}

export interface ComponentThermalVisualOpts {
  enabled: boolean;
  tempC: number;
  powerMw: number;
  intensity: number;
  severityLabel: string;
  heatHex: string;
}

export interface ComponentModel3D {
  componentId: string;
  group: THREE.Group;
  pinAnchors: Map<string, PinAnchorVisual>;
  footprint: { halfW: number; halfD: number; topY: number };
  updateRuntime: (
    rt: ComponentRuntimeState | undefined,
    comp: PlacedComponent,
    timeSec: number,
    delta: number,
    isSimRunning: boolean
  ) => void;
  setVisualState: (opts: {
    selected: boolean;
    fault: boolean;
    dimmed: boolean;
    focused: boolean;
    showPinLabels: boolean;
    highlightedPins: Set<string>;
    selectedPinId?: string | null;
    hoveredPinId?: string | null;
    activeWireOriginPin?: string | null;
    thermal?: ComponentThermalVisualOpts;
    cameraDistance?: number;
  }) => void;
  updateCameraLOD: (cameraDistance: number, showPinLabels: boolean) => void;
  dispose: () => void;
}

const SEVEN_SEG_MAP: Record<string, [boolean, boolean, boolean, boolean, boolean, boolean, boolean]> = {
  '0': [true, true, true, true, true, true, false],
  '1': [false, true, true, false, false, false, false],
  '2': [true, true, false, true, true, false, true],
  '3': [true, true, true, true, false, false, true],
  '4': [false, true, true, false, false, true, true],
  '5': [true, false, true, true, false, true, true],
  '6': [true, false, true, true, true, true, true],
  '7': [true, true, true, false, false, false, false],
  '8': [true, true, true, true, true, true, true],
  '9': [true, true, true, true, false, true, true],
};

function getPinRoleHex(pin: VirtualPinDef): number {
  switch (pin.role) {
    case 'power':
      return pin.voltage === 3.3 ? 0xf97316 : 0xef4444;
    case 'gnd':
      return 0x64748b;
    case 'analog':
      return 0x16a34a;
    case 'i2c':
    case 'spi':
    case 'uart':
      return 0x087eba;
    default:
      return 0xeab308;
  }
}

function isPriorityBusPin(pin: VirtualPinDef): boolean {
  if (pin.role === 'power' || pin.role === 'gnd' || pin.role === 'i2c' || pin.role === 'uart') {
    return true;
  }
  return ['A0', 'D13', 'D9', 'D5', 'D3', 'D2', 'GPIO4', 'GPIO18', 'GPIO19', 'GPIO25', 'EN'].includes(pin.id);
}

// Real-world proportional dimensions in 3D workbench units (1 unit ≈ 16 mm)
export const WORLD_SIZE_OVERRIDE: Partial<Record<VirtualComponentType, [number, number]>> = {
  'arduino-uno': [3.4, 4.4],
  'arduino-mega': [3.4, 6.2],
  'arduino-nano': [1.45, 2.95],
  'arduino-mini': [1.38, 2.3],
  'esp32-devkit': [1.95, 3.45],
  'esp32-cam': [1.8, 2.7],
  'raspberry-pi': [3.55, 5.25],
  breadboard: [4.9, 3.25],
  'l298n-driver': [2.75, 2.75],
  'ultrasonic-hcsr04': [2.85, 1.55],
  'lcd-16x2-i2c': [4.8, 2.25],
  'oled-ssd1306': [1.85, 1.8],
  'servo-sg90': [1.95, 1.15],
  'dc-motor': [2.4, 1.55],
  'stepper-28byj': [2.1, 1.75],
  dht11: [1.55, 1.25],
  lm35: [1.65, 1.15],
  ldr: [1.65, 1.15],
  'moisture-sensor': [1.85, 1.2],
  potentiometer: [1.65, 1.25],
  'mq2-gas': [1.95, 1.35],
  buzzer: [1.45, 1.15],
  'relay-module': [2.65, 1.75],
  'sd-card-spi': [2.15, 1.55],
  led: [1.05, 0.85],
  'rgb-led': [1.35, 1.05],
  'resistor-220': [1.55, 0.72],
  'resistor-10k': [1.55, 0.72],
  'capacitor-electrolytic': [1.25, 0.9],
  pushbutton: [1.35, 1.05],
  'toggle-switch': [1.45, 1.05],
  'battery-pack': [2.85, 1.9],
  'seven-seg': [1.55, 1.95],
};

export function getComponentWorldSize(
  type: VirtualComponentType,
  widthPx: number,
  heightPx: number
): { w: number; d: number } {
  const override = WORLD_SIZE_OVERRIDE[type];
  if (override) {
    return { w: override[0], d: override[1] };
  }
  return {
    w: Math.max(1.2, widthPx * CIRCUIT_WORLD_SCALE),
    d: Math.max(1.0, heightPx * CIRCUIT_WORLD_SCALE),
  };
}

export function buildComponentModel3D(
  comp: PlacedComponent,
  shared: SharedCircuitMaterials
): ComponentModel3D {
  const def = getPlacedComponentDef(comp);
  const widthPx = def?.width ?? 120;
  const heightPx = def?.height ?? 80;
  const { w, d } = getComponentWorldSize(comp.type, widthPx, heightPx);

  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);
  const worldXZ = canvasToWorldXZ(comp.x, comp.y, widthPx, heightPx);
  group.position.set(worldXZ.x, 0, worldXZ.z);
  group.userData = { hitType: 'component', componentId: comp.id };

  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];
  let loadedGltfRoot: THREE.Group | null = null;
  let disposed = false;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    localGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    localTextures.push(t);
    return t;
  };

  const tagMesh = (mesh: THREE.Object3D) => {
    mesh.userData = { hitType: 'component', componentId: comp.id };
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const ctx: PcbBuilderCtx = {
    group,
    bodyGroup,
    trackGeo,
    trackMat,
    tagMesh,
    shared,
  };

  if (comp.gltfUrl) {
    void loadOptionalGltfModel(comp.gltfUrl, w, d).then((gltfRoot) => {
      if (!gltfRoot || disposed) {
        if (gltfRoot) disposeGltfSceneObject(gltfRoot);
        return;
      }
      loadedGltfRoot = gltfRoot;
      gltfRoot.traverse((obj) => {
        obj.userData = { hitType: 'component', componentId: comp.id };
      });
      bodyGroup.visible = false;
      group.add(gltfRoot);
    });
  }

  const addPcbBoard = (mat: THREE.Material, yBottom = 0.08, customW = w, customD = d, thickness = 0.14) => {
    const geo = trackGeo(new THREE.BoxGeometry(customW, thickness, customD));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, yBottom + thickness / 2, 0);
    bodyGroup.add(tagMesh(mesh));
    return yBottom + thickness;
  };

  const addPcbTopTexturePlane = (tex: THREE.Texture, yTop: number, customW = w, customD = d) => {
    trackTex(tex);
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.44,
        metalness: 0.08,
      })
    );
    const plane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(customW * 0.992, customD * 0.992)), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(0, yTop + 0.004, 0);
    plane.receiveShadow = true;
    plane.userData = { hitType: 'component', componentId: comp.id };
    bodyGroup.add(plane);
  };

  const addSilkscreenPlate = (
    title: string,
    subtitle: string | undefined,
    yTop: number,
    plateW: number,
    plateD: number,
    bgColor = '#0f172a',
    fgColor = '#f8fafc',
    accentColor = '#38bdf8',
    offsetX = 0,
    offsetZ = 0
  ) => {
    const tex = trackTex(createSilkscreenLabelTexture(title, subtitle, bgColor, fgColor, accentColor));
    const mat = trackMat(new THREE.MeshBasicMaterial({ map: tex }));
    const plane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(plateW, plateD)), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(offsetX, yTop + 0.007, offsetZ);
    plane.userData = { hitType: 'component', componentId: comp.id };
    group.add(plane);
  };

  // Selection / Fault Perimeter Frame on bench floor
  const outlineGeo = trackGeo(new THREE.BoxGeometry(w + 0.28, 0.03, d + 0.28));
  const outlineEdges = trackGeo(new THREE.EdgesGeometry(outlineGeo));
  const outlineMat = trackMat(
    new THREE.LineBasicMaterial({ color: 0x087eba, transparent: true, opacity: 0.0 })
  );
  const outlineBox = new THREE.LineSegments(outlineEdges, outlineMat);
  outlineBox.position.set(0, 0.025, 0);
  group.add(outlineBox);

  let runtimeUpdater: ComponentModel3D['updateRuntime'] = () => {};
  let pinBaseY = 0.26;
  let useFemaleSocketPins = false;
  let insetHeaderEdge = false;

  switch (comp.type) {
    // =========================================================================
    // PHASE 1 CORE HARDWARE MODELS (Arduino UNO R3, ESP32, Breadboard, HC-SR04)
    // =========================================================================
    case 'arduino-uno':
    case 'arduino-mega': {
      const isMega = comp.type === 'arduino-mega';
      const pcbBottom = 0.1;
      const topY = addPcbBoard(shared.pcbArduino, pcbBottom, w, d, 0.15);
      addPcbTopTexturePlane(createArduinoPcbTexture(isMega), topY, w, d);
      insetHeaderEdge = true;
      useFemaleSocketPins = true;
      pinBaseY = topY + 0.34;

      // 4 Plated mounting holes (corners clear of headers)
      addMountingHoles(ctx, topY, [
        [-w * 0.31, -d * 0.43],
        [w * 0.31, -d * 0.43],
        [-w * 0.31, d * 0.43],
        [w * 0.31, d * 0.43],
      ]);

      // Brushed metal USB-B connector & Black DC Barrel Jack at top edge (clear of Power/Digital side headers)
      addUsbConnector(ctx, 'usb-b', -w * 0.2, topY, -d / 2 + 0.34, 'top');
      addDcBarrelJack(ctx, w * 0.22, topY, -d / 2 + 0.34);

      // Voltage regulator (AMS1117 SOT-223) + 2 Aluminum electrolytic decoupling caps + yellow PTC polyfuse
      addSmdRegulator(ctx, w * 0.05, topY, -d * 0.22);
      addElectrolyticCan(ctx, -w * 0.18, topY, -d * 0.1, 0.19, 0.34, 0x0f172a);
      addElectrolyticCan(ctx, 0.02, topY, -d * 0.08, 0.19, 0.34, 0x0f172a);
      const polyfuse = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.07, 0.22)), shared.polyfuseGold);
      polyfuse.position.set(-w * 0.25, topY + 0.035, -d * 0.27);
      group.add(tagMesh(polyfuse));

      // ATmega16U2 USB-Serial Bridge QFP + 16MHz silver crystal resonator
      addQfpIc(ctx, -w * 0.14, topY, -d * 0.24, 0.48, false, 6);
      addCrystalOscillator(ctx, -w * 0.18, topY, d * 0.05, false);

      // Main MCU: 28-pin DIP ATmega328P in socket (UNO) or 100-pin ATmega2560 TQFP (MEGA)
      if (isMega) {
        addQfpIc(ctx, 0.16, topY, d * 0.14, 1.15, false, 14);
      } else {
        addDipIc(ctx, 0.16, topY, d * 0.14, 0.56, 2.05, 14);
      }

      // 2x3 Male ICSP Header near bottom edge
      addIcspHeader(ctx, 0, topY, d * 0.39);

      // Tactile RESET button with red actuator cap
      addTactileSwitch(ctx, -w * 0.3, topY, -d * 0.37, 0xef4444);

      // Real recessed black female header banks along Left (Power + Analog) and Right (Digital + Comm) edges
      addFemaleHeaderHousing(ctx, -w / 2 + 0.14, topY, -d * 0.21, d * 0.38, 0.26, 0.34);
      addFemaleHeaderHousing(ctx, -w / 2 + 0.14, topY, d * 0.23, d * 0.38, 0.26, 0.34);
      addFemaleHeaderHousing(ctx, w / 2 - 0.14, topY, -d * 0.18, d * 0.44, 0.26, 0.34);
      addFemaleHeaderHousing(ctx, w / 2 - 0.14, topY, d * 0.24, d * 0.38, 0.26, 0.34);

      // Live SMD Indicator LEDs: ON (Green), L (Amber), TX (Yellow), RX (Cyan)
      const onLedMat = addSmdLed(ctx, w * 0.16, topY, -d * 0.1, 0x22c55e, 0.45);
      const lLedMat = addSmdLed(ctx, w * 0.14, topY, -d * 0.3, 0xf59e0b, 0.05);
      const txLedMat = addSmdLed(ctx, w * 0.14, topY, -d * 0.24, 0xfbbf24, 0.04);
      const rxLedMat = addSmdLed(ctx, w * 0.14, topY, -d * 0.18, 0x38bdf8, 0.04);

      // Underside solder pad strips visible in Back View
      const solderStripL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.02, d * 0.82)), shared.silverMetal);
      solderStripL.position.set(-w / 2 + 0.14, pcbBottom - 0.01, 0);
      bodyGroup.add(solderStripL);
      const solderStripR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.02, d * 0.86)), shared.silverMetal);
      solderStripR.position.set(w / 2 - 0.14, pcbBottom - 0.01, 0);
      bodyGroup.add(solderStripR);

      runtimeUpdater = (rt, _comp, timeSec, _d, isSim) => {
        onLedMat.emissiveIntensity = rt?.powered || isSim ? 2.1 : 0.4;
        const d13High = Boolean((rt?.powered && rt.ledBrightness > 0.2) || isSim);
        lLedMat.emissiveIntensity = isSim && Math.sin(timeSec * 6) > 0 ? 1.8 : d13High ? 0.55 : 0.04;
        txLedMat.emissiveIntensity = isSim && Math.sin(timeSec * 19) > 0.35 ? 1.9 : 0.04;
        rxLedMat.emissiveIntensity = isSim && Math.cos(timeSec * 14) > 0.45 ? 1.6 : 0.04;
      };
      break;
    }

    case 'esp32-devkit': {
      const pcbBottom = 0.16;
      const topY = addPcbBoard(shared.pcbEspDark, pcbBottom, w, d, 0.14);
      addPcbTopTexturePlane(createEsp32PcbTexture(false), topY, w, d);
      insetHeaderEdge = true;
      pinBaseY = topY + 0.24;

      addMountingHoles(ctx, topY, [
        [-w * 0.32, -d * 0.43],
        [w * 0.32, -d * 0.43],
        [-w * 0.32, d * 0.43],
        [w * 0.32, d * 0.43],
      ]);

      // Brushed RF shield (ESP-WROOM-32)
      const rfW = w * 0.56;
      const rfD = d * 0.37;
      const rfShield = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(rfW, 0.24, rfD)), shared.brushedShield);
      rfShield.position.set(0, topY + 0.12, -d * 0.19);
      group.add(tagMesh(rfShield));

      addSilkscreenPlate(
        'ESP-WROOM-32',
        'Wi-Fi + BLE · 3.3V',
        topY + 0.24,
        rfW * 0.88,
        rfD * 0.72,
        '#cbd5e1',
        '#0f172a',
        '#0284c7',
        0,
        -d * 0.19
      );

      // CP2102 UART bridge + AMS1117 3.3V regulator + ceramic capacitors
      addQfpIc(ctx, 0, topY, d * 0.18, 0.46, false, 6);
      addSmdRegulator(ctx, -w * 0.2, topY, d * 0.14);
      const cap1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.09, 0.12)), shared.ceramicCap);
      cap1.position.set(w * 0.2, topY + 0.045, d * 0.14);
      group.add(cap1);

      // Micro-USB connector at bottom center + EN / BOOT tactile switches
      addUsbConnector(ctx, 'micro-usb', 0, topY, d / 2 - 0.16, 'bottom');
      addTactileSwitch(ctx, -w * 0.23, topY, d * 0.35, 0x0f172a);
      addTactileSwitch(ctx, w * 0.23, topY, d * 0.35, 0x0f172a);

      // Male header plastic rails along Left & Right edges
      const hL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.16, d * 0.86)), shared.headerPlastic);
      hL.position.set(-w / 2 + 0.14, topY + 0.08, 0);
      bodyGroup.add(tagMesh(hL));
      const hR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.16, d * 0.86)), shared.headerPlastic);
      hR.position.set(w / 2 - 0.14, topY + 0.08, 0);
      bodyGroup.add(tagMesh(hR));

      const pwrLedMat = addSmdLed(ctx, -w * 0.14, topY, d * 0.26, 0xef4444, 0.45);
      const io2LedMat = addSmdLed(ctx, w * 0.14, topY, d * 0.26, 0x3b82f6, 0.05);

      // Underside solder pins visible in Back View
      for (const sx of [-w / 2 + 0.14, w / 2 - 0.14]) {
        const under = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.14, d * 0.82)), shared.goldPin);
        under.position.set(sx, pcbBottom - 0.07, 0);
        bodyGroup.add(under);
      }

      runtimeUpdater = (_rt, _c, timeSec, _d, isSim) => {
        pwrLedMat.emissiveIntensity = isSim ? 2.1 : 0.4;
        io2LedMat.emissiveIntensity = isSim && Math.sin(timeSec * 5) > 0 ? 2.2 : 0.06;
      };
      break;
    }

    case 'breadboard': {
      const bbTex = trackTex(createBreadboardTopTexture());
      const topY = addPcbBoard(shared.breadboardBody, 0.0, w, d, 0.38);
      pinBaseY = topY + 0.05;

      // Top high-DPI 400-tie grid plane
      const topPlaneMat = trackMat(new THREE.MeshStandardMaterial({ map: bbTex, roughness: 0.56 }));
      const topPlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w * 0.975, d * 0.945)), topPlaneMat);
      topPlane.rotation.x = -Math.PI / 2;
      topPlane.position.set(0, topY + 0.005, 0);
      topPlane.receiveShadow = true;
      topPlane.userData = { hitType: 'component', componentId: comp.id };
      bodyGroup.add(topPlane);

      // Interlocking dovetail tabs on top & bottom edges
      const tabGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.14));
      for (const tx of [-w * 0.3, w * 0.3]) {
        const tab = new THREE.Mesh(tabGeo, shared.breadboardBody);
        tab.position.set(tx, 0.18, -d / 2 - 0.05);
        bodyGroup.add(tagMesh(tab));
      }

      // Underside yellow double-sided mounting backing foam visible in Back View
      const backPadMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2dccb, roughness: 0.85 }));
      const backPad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.94, 0.04, d * 0.9)), backPadMat);
      backPad.position.set(0, 0.01, 0);
      bodyGroup.add(backPad);
      break;
    }

    case 'ultrasonic-hcsr04': {
      const pcbBottom = 0.14;
      const topY = addPcbBoard(shared.pcbBlueModule, pcbBottom, w, d, 0.14);
      addPcbTopTexturePlane(createHcsr04PcbTexture(), topY, w, d);
      insetHeaderEdge = true;
      pinBaseY = topY + 0.2;

      addMountingHoles(ctx, topY, [
        [-w * 0.42, -d * 0.4],
        [w * 0.42, -d * 0.4],
        [-w * 0.42, d * 0.4],
        [w * 0.42, d * 0.4],
      ], 0.11);

      // Dual Brushed Aluminum Transducer Cans (T & R) with chamfered rim + recessed dark acoustic mesh
      const meshInnerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.78, metalness: 0.3 }));
      for (const xOff of [-w * 0.21, w * 0.24]) {
        const drum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.47, 0.47, 0.62, 26)), shared.brushedShield);
        drum.position.set(xOff, topY + 0.31, -0.06);
        group.add(tagMesh(drum));

        const outerLip = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.41, 0.045, 10, 26)), shared.silverMetal);
        outerLip.rotation.x = Math.PI / 2;
        outerLip.position.set(xOff, topY + 0.62, -0.06);
        group.add(outerLip);

        const grille = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.39, 0.34, 0.08, 24)), meshInnerMat);
        grille.position.set(xOff, topY + 0.59, -0.06);
        group.add(grille);

        const cone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.14, 0.1, 16)), shared.silverMetal);
        cone.position.set(xOff, topY + 0.61, -0.06);
        group.add(cone);
      }

      // 4.000MHz Crystal Oscillator top-center
      addCrystalOscillator(ctx, 0.02, topY, -d * 0.34, true);

      // Underside 3 SOIC ICs (MAX232 / LM324 / MCU) visible when rotating to Back View
      for (const bx of [-w * 0.24, 0.04, w * 0.28]) {
        const rearIc = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.09, 0.54)), shared.icPackage);
        rearIc.position.set(bx, pcbBottom - 0.045, 0);
        bodyGroup.add(rearIc);
      }

      // Left-edge black header spacer strip for 4-pin header
      const hdr = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.14, d * 0.78)), shared.headerPlastic);
      hdr.position.set(-w / 2 + 0.14, topY + 0.07, 0);
      bodyGroup.add(tagMesh(hdr));
      break;
    }

    // =========================================================================
    // PHASE 2 FULL HARDWARE UPGRADE (ALL REMAINING 29 COMPONENTS)
    // =========================================================================
    case 'arduino-nano':
    case 'arduino-mini': {
      const isNano = comp.type === 'arduino-nano';
      const topY = addPcbBoard(shared.pcbBlueModule, 0.16, w, d, 0.14);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture(
          isNano ? 'ARDUINO NANO' : 'PRO MINI 5V',
          'ATmega328P · 16MHz',
          '#155e75',
          '#7dd3fc',
          ['5V', 'GND', 'A0', 'SDA', 'SCL'],
          ['D2', 'D3', 'D5', 'D6', 'D9', 'D13']
        ),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.2;

      const hL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.16, d * 0.86)), shared.headerPlastic);
      hL.position.set(-w / 2 + 0.14, topY + 0.08, 0);
      bodyGroup.add(tagMesh(hL));
      const hR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.16, d * 0.86)), shared.headerPlastic);
      hR.position.set(w / 2 - 0.14, topY + 0.08, 0);
      bodyGroup.add(tagMesh(hR));

      // Diamond TQFP-32 MCU + Crystal + Reset Switch + USB / FTDI (clamped safely to compact Nano/Mini width)
      addQfpIc(ctx, 0, topY, 0.06, Math.min(0.56, w * 0.38), true, 7);
      addCrystalOscillator(ctx, -w * 0.24, topY, -0.35, false);
      addTactileSwitch(ctx, 0, topY, d * 0.2, 0xf8fafc);

      if (isNano) {
        addUsbConnector(ctx, 'mini-usb', 0, topY, -d / 2 + 0.2, 'top');
        addIcspHeader(ctx, 0, topY, d * 0.39);
      } else {
        const ftdi = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(Math.min(0.95, w * 0.66), 0.18, 0.22)), shared.headerPlastic);
        ftdi.position.set(0, topY + 0.09, -d / 2 + 0.14);
        group.add(tagMesh(ftdi));
      }

      const pwrLedMat = addSmdLed(ctx, -w * 0.22, topY, d * 0.26, 0x22c55e, 0.45);
      const lLedMat = addSmdLed(ctx, w * 0.22, topY, d * 0.26, 0xf59e0b, 0.1);
      runtimeUpdater = (_rt, _c, t, _d, isSim) => {
        pwrLedMat.emissiveIntensity = isSim ? 2.0 : 0.4;
        lLedMat.emissiveIntensity = isSim && Math.sin(t * 6) > 0 ? 1.8 : 0.08;
      };
      break;
    }

    case 'esp32-cam': {
      const pcbBottom = 0.14;
      const topY = addPcbBoard(shared.pcbEspDark, pcbBottom, w, d, 0.14);
      addPcbTopTexturePlane(createEsp32PcbTexture(true), topY, w, d);
      insetHeaderEdge = true;
      pinBaseY = topY + 0.2;

      // Brushed RF shield on underside + MicroSD slot cage on top
      const rfShield = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.54, 0.2, d * 0.36)), shared.brushedShield);
      rfShield.position.set(0, pcbBottom - 0.1, -d * 0.18);
      bodyGroup.add(tagMesh(rfShield));

      const sdCage = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.16, 0.95)), shared.brushedShield);
      sdCage.position.set(0, topY + 0.08, -d * 0.24);
      group.add(tagMesh(sdCage));

      // OV2640 Camera Module + Stepped Optical Barrel + Dark Glass Lens
      const camBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.28, 0.84)), shared.icPackage);
      camBase.position.set(0, topY + 0.14, d * 0.18);
      group.add(tagMesh(camBase));
      const lensMat = trackMat(new THREE.MeshPhysicalMaterial({ color: 0x080d17, metalness: 0.6, roughness: 0.12, clearcoat: 1 }));
      const barrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.24, 22)), shared.icPackage);
      barrel.position.set(0, topY + 0.36, d * 0.18);
      group.add(tagMesh(barrel));
      const lensGlass = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 18)), lensMat);
      lensGlass.position.set(0, topY + 0.48, d * 0.18);
      group.add(lensGlass);

      // Flash SMD LED
      const flashMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfef08a, emissiveIntensity: 0.18, roughness: 0.2 })
      );
      const flash = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.1, 0.24)), flashMat);
      flash.position.set(w * 0.26, topY + 0.05, d * 0.24);
      group.add(flash);

      const hL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.14, d * 0.84)), shared.headerPlastic);
      hL.position.set(-w / 2 + 0.14, topY + 0.07, 0);
      bodyGroup.add(tagMesh(hL));
      const hR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.14, d * 0.84)), shared.headerPlastic);
      hR.position.set(w / 2 - 0.14, topY + 0.07, 0);
      bodyGroup.add(tagMesh(hR));
      break;
    }

    case 'raspberry-pi': {
      const pcbBottom = 0.1;
      const topY = addPcbBoard(shared.pcbRaspberry, pcbBottom, w, d, 0.16);
      addPcbTopTexturePlane(createRaspberryPiPcbTexture(), topY, w, d);
      insetHeaderEdge = true;
      pinBaseY = topY + 0.26;

      addMountingHoles(ctx, topY, [
        [-w * 0.36, -d * 0.41],
        [w * 0.24, -d * 0.41],
        [-w * 0.36, d * 0.41],
        [w * 0.24, d * 0.41],
      ]);

      // 40-Pin Dual-Row Color-Coded GPIO Header along top edge
      const gpioPlastic = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.62, 0.16, 0.42)), shared.headerPlastic);
      gpioPlastic.position.set(-w * 0.08, topY + 0.08, -d / 2 + 0.34);
      group.add(tagMesh(gpioPlastic));
      const gpioPinGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.22, 0.05));
      for (let i = 0; i < 20; i++) {
        const px = -w * 0.36 + i * (w * 0.56 / 19);
        for (const pz of [-d / 2 + 0.26, -d / 2 + 0.42]) {
          const p = new THREE.Mesh(gpioPinGeo, shared.goldPin);
          p.position.set(px, topY + 0.19, pz);
          group.add(p);
        }
      }

      // Broadcom Brushed SoC Heatspreader + LPDDR4 RAM IC
      const soc = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.12, 0.18, 1.12)), shared.brushedShield);
      soc.position.set(-w * 0.12, topY + 0.09, 0.06);
      group.add(tagMesh(soc));
      const ram = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.1, 0.85)), shared.icPackage);
      ram.position.set(-w * 0.12, topY + 0.05, 1.15);
      group.add(tagMesh(ram));

      // Stacked RJ45 Ethernet + Dual USB-A 3.0/2.0 Metal Ports on Right Edge
      const eth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.85, 0.94)), shared.silverMetal);
      eth.position.set(w / 2 - 0.48, topY + 0.42, -d * 0.26);
      group.add(tagMesh(eth));
      addUsbConnector(ctx, 'usb-a-dual', w / 2 - 0.46, topY, d * 0.08, 'right');
      addUsbConnector(ctx, 'usb-a-dual', w / 2 - 0.46, topY, d * 0.34, 'right');

      // USB-C Power + Dual Micro-HDMI along bottom edge
      addUsbConnector(ctx, 'usb-c', -w * 0.28, topY, d / 2 - 0.18, 'bottom');
      addUsbConnector(ctx, 'micro-usb', -w * 0.06, topY, d / 2 - 0.16, 'bottom');
      addUsbConnector(ctx, 'micro-usb', w * 0.14, topY, d / 2 - 0.16, 'bottom');

      // Underside microSD slot visible in Back View
      const sdUnder = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.85, 0.12, 0.72)), shared.brushedShield);
      sdUnder.position.set(-w / 2 + 0.5, pcbBottom - 0.06, 0);
      bodyGroup.add(sdUnder);
      break;
    }

    case 'battery-pack': {
      const topY = addPcbBoard(shared.icPackage, 0.0, w, d, 0.24);
      pinBaseY = topY + 0.22;
      const cellMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.28, roughness: 0.34 }));
      const wrapMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
      for (const zOff of [-d * 0.22, d * 0.22]) {
        const cell = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.32, w * 0.78, 20)), cellMat);
        cell.rotation.z = Math.PI / 2;
        cell.position.set(0, topY + 0.28, zOff);
        group.add(tagMesh(cell));

        const ring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.325, 0.325, 0.08, 20)), wrapMat);
        ring.rotation.z = Math.PI / 2;
        ring.position.set(w * 0.34, topY + 0.28, zOff);
        group.add(ring);

        const cap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12)), shared.silverMetal);
        cap.rotation.z = Math.PI / 2;
        cap.position.set(w * 0.41, topY + 0.28, zOff);
        group.add(tagMesh(cap));
      }
      addSilkscreenPlate(comp.label, '2S 18650 · 7.4V', topY + 0.62, w * 0.56, 0.42, '#0f172a', '#f8fafc', '#38bdf8');
      break;
    }

    case 'led':
    case 'rgb-led': {
      const baseColorHex = comp.color || (comp.type === 'rgb-led' ? '#e2e8f0' : '#ef4444');
      const ledColor = new THREE.Color(baseColorHex);
      const lensMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: ledColor,
          emissive: ledColor,
          emissiveIntensity: 0.18,
          roughness: 0.1,
          metalness: 0.02,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          transparent: true,
          opacity: 0.9,
        })
      );

      const baseRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.49, 0.16, 22)), shared.headerPlastic);
      baseRing.position.set(0, 0.28, 0);
      group.add(tagMesh(baseRing));

      // Internal cathode reflector cup & anode post inside clear epoxy dome
      const anvil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.15, 0.28, 0.1)), shared.silverMetal);
      anvil.position.set(0.06, 0.55, 0);
      group.add(anvil);
      const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.24, 0.06)), shared.silverMetal);
      post.position.set(-0.08, 0.52, 0);
      group.add(post);

      const cyl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.36, 0.44, 24)), lensMat);
      cyl.position.set(0, 0.57, 0);
      group.add(tagMesh(cyl));
      const dome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.34, 24, 18)), lensMat);
      dome.position.set(0, 0.79, 0);
      group.add(tagMesh(dome));

      const haloMat = trackMat(
        new THREE.MeshBasicMaterial({ color: ledColor, transparent: true, opacity: 0, depthWrite: false })
      );
      const halo = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.76, 16, 12)), haloMat);
      halo.position.set(0, 0.68, 0);
      group.add(halo);

      for (const p of def.pins) {
        const px = ((p.x / widthPx) - 0.5) * w;
        const pz = ((p.y / heightPx) - 0.5) * d;
        const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.36, 8)), shared.silverMetal);
        leg.position.set(px * 0.6, 0.18, pz);
        group.add(leg);
      }

      addSilkscreenPlate(comp.label, comp.type === 'rgb-led' ? 'RGB PWM' : '5mm LED', 0.02, 1.32, 0.46, '#0f172a', '#f8fafc', baseColorHex, 0, d * 0.48);
      pinBaseY = 0.22;

      runtimeUpdater = (rt) => {
        const bright = rt?.ledBrightness ?? 0;
        if (comp.type === 'rgb-led' && rt && bright > 0.05) {
          const dynCol = new THREE.Color(rt.rgb[0] / 255, rt.rgb[1] / 255, rt.rgb[2] / 255);
          lensMat.color.copy(dynCol);
          lensMat.emissive.copy(dynCol);
          haloMat.color.copy(dynCol);
        }
        lensMat.emissiveIntensity = 0.16 + bright * 2.5;
        haloMat.opacity = bright * 0.36;
      };
      break;
    }

    case 'resistor-220':
    case 'resistor-10k': {
      pinBaseY = 0.22;
      // Peanut-shaped lathed ceramic axial resistor body
      const lathePts = [
        new THREE.Vector2(0, -0.48),
        new THREE.Vector2(0.19, -0.44),
        new THREE.Vector2(0.2, -0.3),
        new THREE.Vector2(0.16, -0.14),
        new THREE.Vector2(0.16, 0.14),
        new THREE.Vector2(0.2, 0.3),
        new THREE.Vector2(0.19, 0.44),
        new THREE.Vector2(0, 0.48),
      ];
      const bodyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1d59b, roughness: 0.44 }));
      const body = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(lathePts, 20)), bodyMat);
      body.rotation.z = Math.PI / 2;
      body.position.set(0, 0.28, 0);
      group.add(tagMesh(body));

      const bandColors =
        comp.type === 'resistor-220'
          ? [0xdc2626, 0xdc2626, 0x78350f, 0xd97706]
          : [0x78350f, 0x111827, 0xf97316, 0xd97706];
      bandColors.forEach((col, i) => {
        const bm = trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 }));
        const rRadius = i === 0 || i === 3 ? 0.203 : 0.168;
        const band = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(rRadius, rRadius, 0.075, 18)), bm);
        band.rotation.z = Math.PI / 2;
        band.position.set(-0.3 + i * 0.2, 0.28, 0);
        group.add(band);
      });

      const lead = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.032, w * 0.94, 8)), shared.silverMetal);
      lead.rotation.z = Math.PI / 2;
      lead.position.set(0, 0.24, 0);
      group.add(lead);

      addSilkscreenPlate(comp.label, comp.type === 'resistor-220' ? '220Ω ±5%' : '10kΩ ±5%', 0.02, 1.38, 0.44, '#0f172a', '#f8fafc', '#f59e0b', 0, d * 0.46);
      break;
    }

    case 'capacitor-electrolytic': {
      pinBaseY = 0.24;
      addElectrolyticCan(ctx, 0, 0.14, 0, 0.36, 0.88, 0x1e3a8a);
      addSilkscreenPlate(comp.label, '100µF 25V', 0.02, 1.38, 0.44, '#0f172a', '#f8fafc', '#38bdf8', 0, d * 0.46);
      break;
    }

    case 'dht11': {
      const topY = addPcbBoard(shared.pcbEspDark, 0.08, w, d, 0.12);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture('DHT11', 'TEMP + RH', '#141a24', '#38bdf8', ['VCC', 'DATA', 'GND']),
        topY,
        w,
        d
      );
      pinBaseY = topY + 0.16;
      const cageMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.36 }));
      const cage = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.62, 0.66, d * 0.68)), cageMat);
      cage.position.set(0.24, topY + 0.33, 0);
      group.add(tagMesh(cage));

      // Molded ventilation grille slats on top of DHT11 housing
      const slatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x075985, roughness: 0.7 }));
      for (let r = -2; r <= 2; r++) {
        const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.48, 0.04, 0.08)), slatMat);
        slat.position.set(0.24, topY + 0.67, r * 0.24);
        group.add(slat);
      }
      addSilkscreenPlate('DHT11', 'Temp + RH', topY + 0.69, w * 0.5, d * 0.32, '#0284c7', '#ffffff', '#bae6fd', 0.24, 0);
      break;
    }

    case 'l298n-driver': {
      const topY = addPcbBoard(shared.pcbRedDriver, 0.1, w, d, 0.15);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture(
          'L298N',
          'DUAL H-BRIDGE',
          '#991b1b',
          '#fca5a5',
          ['5V', 'GND', 'ENA', 'IN1', 'IN2', 'IN3'],
          ['M1+', 'M1-', 'M2+', 'M2-']
        ),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.22;

      addMountingHoles(ctx, topY, [
        [-w * 0.4, -d * 0.42],
        [w * 0.4, -d * 0.42],
        [-w * 0.4, d * 0.42],
        [w * 0.4, d * 0.42],
      ]);

      // Multi-fin black anodized aluminum heatsink + Multiwatt-15 IC
      const hsBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.46, 0.92, 0.48)), shared.heatsinkDark);
      hsBase.position.set(0, topY + 0.46, -d * 0.2);
      group.add(tagMesh(hsBase));
      for (let f = -2; f <= 2; f++) {
        const fin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.96, 0.66)), shared.heatsinkDark);
        fin.position.set(f * 0.28, topY + 0.48, -d * 0.2);
        group.add(tagMesh(fin));
      }
      const l298Ic = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.65, 0.2)), shared.icPackage);
      l298Ic.position.set(0, topY + 0.33, -d * 0.04);
      group.add(tagMesh(l298Ic));

      // Blue 2-way screw terminal blocks for M1 & M2
      addScrewTerminalBlock(ctx, w / 2 - 0.34, topY, -d * 0.22, 2, shared.screwTerminalBlue);
      addScrewTerminalBlock(ctx, w / 2 - 0.34, topY, d * 0.22, 2, shared.screwTerminalBlue);

      addSmdRegulator(ctx, -0.45, topY, d * 0.14);
      addElectrolyticCan(ctx, -0.15, topY, d * 0.24, 0.22, 0.52, 0x0f172a);
      addSmdLed(ctx, -w * 0.32, topY, -d * 0.3, 0xef4444, 0.6);
      break;
    }

    case 'dc-motor': {
      pinBaseY = 0.26;
      const gearbox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.52, 0.72, d * 0.56)), shared.gearYellow);
      gearbox.position.set(-0.15, 0.42, 0);
      group.add(tagMesh(gearbox));

      const can = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.78, 18)), shared.silverMetal);
      can.rotation.z = Math.PI / 2;
      can.position.set(-w * 0.28, 0.42, 0);
      group.add(tagMesh(can));

      const endBell = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.31, 0.31, 0.16, 18)), shared.headerPlastic);
      endBell.rotation.z = Math.PI / 2;
      endBell.position.set(-w * 0.44, 0.42, 0);
      group.add(tagMesh(endBell));

      const rotorGroup = new THREE.Group();
      rotorGroup.position.set(0.35, 0.55, d * 0.36);
      const wheelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.74 }));
      const tire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.24, 24)), wheelMat);
      tire.rotation.x = Math.PI / 2;
      rotorGroup.add(tagMesh(tire));
      const hub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 16)), shared.gearYellow);
      hub.rotation.x = Math.PI / 2;
      rotorGroup.add(tagMesh(hub));
      const spoke1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.09, 0.28)), shared.whiteHorn);
      rotorGroup.add(spoke1);
      const spoke2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.84, 0.28)), shared.whiteHorn);
      rotorGroup.add(spoke2);
      group.add(rotorGroup);

      addSilkscreenPlate(comp.label, 'DC Gear Motor', 0.79, w * 0.55, 0.46, '#92400e', '#fef3c7', '#fbbf24', -0.15, 0);

      runtimeUpdater = (rt, _c, _t, delta) => {
        if (!rt || rt.motorDirection === 'STOP') return;
        const dir = rt.motorDirection === 'REV' ? -1 : 1;
        const spd = Math.max(0.25, (rt.motorSpeedPct || 60) / 100) * 7.5;
        rotorGroup.rotation.z -= dir * spd * delta;
      };
      break;
    }

    case 'servo-sg90': {
      pinBaseY = 0.28;
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.56, 0.88, d * 0.66)), shared.servoBlue);
      body.position.set(0.15, 0.48, 0);
      group.add(tagMesh(body));

      const ears = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.84, 0.12, d * 0.66)), shared.servoBlue);
      ears.position.set(0.15, 0.72, 0);
      group.add(tagMesh(ears));

      const turret = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.24, 20)), shared.servoBlue);
      turret.position.set(0.35, 1.02, 0);
      group.add(tagMesh(turret));

      const hornPivot = new THREE.Group();
      hornPivot.position.set(0.35, 1.2, 0);
      const hornCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 16)), shared.whiteHorn);
      hornPivot.add(tagMesh(hornCap));
      const hornArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.08, 0.92)), shared.whiteHorn);
      hornArm.position.set(0, 0.04, 0.34);
      hornPivot.add(tagMesh(hornArm));
      const centerScrew = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 12)), shared.silverMetal);
      hornPivot.add(centerScrew);
      group.add(hornPivot);

      let currentAngleRad = 0;
      runtimeUpdater = (rt, _c, _t, delta) => {
        const deg = rt?.servoAngle ?? 90;
        const targetRad = THREE.MathUtils.degToRad(deg - 90);
        currentAngleRad = THREE.MathUtils.damp(currentAngleRad, targetRad, 8, delta);
        hornPivot.rotation.y = currentAngleRad;
      };
      break;
    }

    case 'stepper-28byj': {
      pinBaseY = 0.26;
      const can = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.76, 26)), shared.brushedShield);
      can.position.set(0.15, 0.42, 0);
      group.add(tagMesh(can));

      const ears = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.75, 0.08, 0.34)), shared.brushedShield);
      ears.position.set(0.15, 0.74, 0);
      group.add(tagMesh(ears));

      const sideHoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 }));
      const sideHood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 0.5, 0.7)), sideHoodMat);
      sideHood.position.set(-0.55, 0.3, 0);
      group.add(tagMesh(sideHood));

      const shaftGroup = new THREE.Group();
      shaftGroup.position.set(0.15, 0.88, 0);
      const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.24, 14)), shared.goldPin);
      shaftGroup.add(shaft);
      const ptrMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.35 }));
      const ptr = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.06, 0.56)), ptrMat);
      ptr.position.set(0, 0.12, 0.22);
      shaftGroup.add(ptr);
      group.add(shaftGroup);

      runtimeUpdater = (rt) => {
        shaftGroup.rotation.y = THREE.MathUtils.degToRad(rt?.stepperAngle ?? 0);
      };
      break;
    }

    case 'lcd-16x2-i2c':
    case 'oled-ssd1306': {
      const isLcd = comp.type === 'lcd-16x2-i2c';
      const pcbBottom = 0.1;
      const topY = addPcbBoard(isLcd ? shared.pcbGreenModule : shared.pcbBlueModule, pcbBottom, w, d, 0.14);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture(
          isLcd ? 'LCD 16x2 I2C' : 'OLED 128x64',
          isLcd ? 'PCF8574 @ 0x27' : 'SSD1306 @ 0x3C',
          isLcd ? '#157a3c' : '#155d80',
          '#bae6fd',
          ['VCC', 'GND', 'SDA', 'SCL']
        ),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.18;

      addMountingHoles(ctx, topY, [
        [-w * 0.43, -d * 0.41],
        [w * 0.43, -d * 0.41],
        [-w * 0.43, d * 0.41],
        [w * 0.43, d * 0.41],
      ], 0.1);

      const bezel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.74, 0.24, d * 0.74)), shared.icPackage);
      bezel.position.set(0.24, topY + 0.12, 0);
      group.add(tagMesh(bezel));

      if (isLcd) {
        // Rear PCF8574 I2C backpack board + blue contrast trimmer pot visible in Back View
        const backpack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w * 0.5, 0.09, d * 0.45)), shared.icPackage);
        backpack.position.set(0.15, pcbBottom - 0.045, 0);
        bodyGroup.add(backpack);
        addTrimmerPot(ctx, -0.35, pcbBottom - 0.36, 0);
      }

      const screenCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      if (screenCanvas) {
        screenCanvas.width = 512;
        screenCanvas.height = 200;
        paintScreenCanvas(
          screenCanvas,
          isLcd ? 'lcd' : 'oled',
          isLcd ? 'READY' : 'ESP32 OLED',
          isLcd ? 'I2C 0x27 ACTIVE' : 'I2C 0x3C BUS'
        );
      }
      const screenTex = screenCanvas
        ? trackTex(new THREE.CanvasTexture(screenCanvas))
        : trackTex(new THREE.DataTexture(new Uint8Array([10, 40, 20, 255]), 1, 1));
      screenTex.colorSpace = THREE.SRGBColorSpace;
      const screenMat = trackMat(new THREE.MeshBasicMaterial({ map: screenTex }));
      const screenMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w * 0.66, d * 0.58)), screenMat);
      screenMesh.rotation.x = -Math.PI / 2;
      screenMesh.position.set(0.24, topY + 0.248, 0);
      screenMesh.userData = { hitType: 'component', componentId: comp.id };
      group.add(screenMesh);

      let prevKey = '';
      runtimeUpdater = (rt) => {
        if (!screenCanvas) return;
        const l1 = rt?.displayLines?.[0] || (isLcd ? 'READY' : 'OLED 128x64');
        const l2 = rt?.displayLines?.[1] || (isLcd ? 'I2C 0x27' : 'I2C 0x3C');
        const nextKey = `${l1}|${l2}`;
        if (nextKey !== prevKey) {
          prevKey = nextKey;
          paintScreenCanvas(screenCanvas, isLcd ? 'lcd' : 'oled', l1, l2);
          screenTex.needsUpdate = true;
        }
      };
      break;
    }

    case 'seven-seg': {
      const topY = addPcbBoard(shared.icPackage, 0.08, w * 0.85, d * 0.88, 0.28);
      pinBaseY = topY + 0.1;

      const onCol = new THREE.Color(0xef4444);
      const offCol = new THREE.Color(0x1f2937);
      const segSpecs: Array<[number, number, number, number]> = [
        [0, -0.58, 0.64, 0.14],
        [0.36, -0.28, 0.14, 0.5],
        [0.36, 0.28, 0.14, 0.5],
        [0, 0.58, 0.64, 0.14],
        [-0.36, 0.28, 0.14, 0.5],
        [-0.36, -0.28, 0.14, 0.5],
        [0, 0, 0.64, 0.14],
      ];
      const segMats = segSpecs.map(([sx, sz, sw, sd]) => {
        const m = trackMat(
          new THREE.MeshStandardMaterial({ color: offCol, emissive: onCol, emissiveIntensity: 0, roughness: 0.3 })
        );
        const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(sw, 0.06, sd)), m);
        mesh.position.set(sx + 0.18, topY + 0.03, sz);
        group.add(mesh);
        return m;
      });
      const dp = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 12)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3 }))
      );
      dp.position.set(0.66, topY + 0.03, 0.58);
      group.add(dp);

      runtimeUpdater = (rt) => {
        const ch = rt?.sevenSegChar || '0';
        const active = SEVEN_SEG_MAP[ch] || SEVEN_SEG_MAP['0'];
        segMats.forEach((m, idx) => {
          const isLit = active[idx];
          m.color.copy(isLit ? onCol : offCol);
          m.emissiveIntensity = isLit ? 1.8 : 0;
        });
      };
      break;
    }

    case 'pushbutton':
    case 'toggle-switch': {
      const topY = addPcbBoard(shared.pcbBlueModule, 0.08, w, d, 0.12);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture(
          comp.type === 'pushbutton' ? 'TACT BUTTON' : 'SPDT SWITCH',
          '5V DIGITAL',
          '#155d80',
          '#bae6fd',
          [def.pins[0]?.label || 'IN'],
          [def.pins[1]?.label || 'OUT']
        ),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.16;

      if (comp.type === 'pushbutton') {
        const swHouse = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.2, 0.68)), shared.silverMetal);
        swHouse.position.set(0, topY + 0.1, 0);
        group.add(tagMesh(swHouse));
        const plungerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 }));
        const plunger = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.24, 18)), plungerMat);
        plunger.position.set(0, topY + 0.26, 0);
        group.add(tagMesh(plunger));
        runtimeUpdater = (_rt, c) => {
          plunger.position.y = c.pressed ? topY + 0.17 : topY + 0.26;
          plungerMat.color.setHex(c.pressed ? 0x087eba : 0x0f172a);
        };
      } else {
        const swHouse = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 0.24, 0.52)), shared.silverMetal);
        swHouse.position.set(0, topY + 0.12, 0);
        group.add(tagMesh(swHouse));
        const knobMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 }));
        const knob = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.28, 0.28)), knobMat);
        knob.position.set(-0.22, topY + 0.3, 0);
        group.add(tagMesh(knob));
        runtimeUpdater = (_rt, c, _t, delta) => {
          const targetX = c.pressed ? 0.22 : -0.22;
          knob.position.x = THREE.MathUtils.damp(knob.position.x, targetX, 14, delta);
          knobMat.color.setHex(c.pressed ? 0x16a34a : 0x0f172a);
        };
      }
      break;
    }

    case 'potentiometer': {
      const topY = addPcbBoard(shared.pcbBlueModule, 0.08, w, d, 0.12);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture('POT 10kΩ', 'ROTARY ADC', '#155d80', '#bae6fd', ['VCC', 'SIG', 'GND']),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.16;

      const potBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.86, 0.26, 0.86)), shared.screwTerminalBlue);
      potBase.position.set(0.18, topY + 0.13, 0);
      group.add(tagMesh(potBase));

      const shaftGroup = new THREE.Group();
      shaftGroup.position.set(0.18, topY + 0.28, 0);
      const knob = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.34, 20)), shared.headerPlastic);
      knob.position.y = 0.17;
      shaftGroup.add(tagMesh(knob));
      const notch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.06, 0.28)), shared.whiteHorn);
      notch.position.set(0, 0.35, -0.14);
      shaftGroup.add(notch);
      group.add(shaftGroup);

      runtimeUpdater = (_rt, c) => {
        const pct = (c.sensorValue ?? 50) / 100;
        shaftGroup.rotation.y = THREE.MathUtils.lerp(-2.2, 2.2, pct);
      };
      break;
    }

    case 'buzzer': {
      const topY = addPcbBoard(shared.pcbEspDark, 0.08, w, d, 0.1);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture('PIEZO BUZZER', '5V TONE', '#141a24', '#fbbf24', ['+', '-']),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.16;

      const drum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.48, 24)), shared.icPackage);
      drum.position.set(0.18, topY + 0.24, 0);
      group.add(tagMesh(drum));
      const holeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.9 }));
      const hole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 16)), holeMat);
      hole.position.set(0.18, topY + 0.49, 0);
      group.add(hole);

      const waveMat = trackMat(
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0, side: THREE.DoubleSide })
      );
      const waveRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.62, 0.78, 24)), waveMat);
      waveRing.rotation.x = -Math.PI / 2;
      waveRing.position.set(0.18, topY + 0.52, 0);
      group.add(waveRing);

      runtimeUpdater = (rt, _c, timeSec) => {
        if (rt?.buzzerActive) {
          const pulse = 0.5 + 0.5 * Math.sin(timeSec * 16);
          waveMat.opacity = 0.35 + pulse * 0.45;
          const s = 0.95 + pulse * 0.22;
          waveRing.scale.set(s, s, 1);
        } else {
          waveMat.opacity = 0;
        }
      };
      break;
    }

    case 'relay-module': {
      const topY = addPcbBoard(shared.pcbGreenModule, 0.08, w, d, 0.14);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture('RELAY 5V', '10A OPTO', '#157a3c', '#bbf7d0', ['VCC', 'IN', 'GND']),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.18;

      const relayCube = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.06, 0.84, 0.92)), shared.relayBlue);
      relayCube.position.set(-0.08, topY + 0.42, 0);
      group.add(tagMesh(relayCube));
      addSilkscreenPlate('SRD-05VDC', '10A 250VAC', topY + 0.85, 0.9, 0.52, '#0284c7', '#ffffff', '#e0f2fe', -0.08, 0);

      // Green 3-way COM/NO/NC screw terminal on right edge
      addScrewTerminalBlock(ctx, w / 2 - 0.3, topY, 0, 3, shared.screwTerminalGreen);
      const opto = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.14, 0.36)), shared.icPackage);
      opto.position.set(-w * 0.28, topY + 0.07, d * 0.22);
      group.add(tagMesh(opto));

      const stateLedMat = addSmdLed(ctx, -w * 0.28, topY, -d * 0.28, 0x22c55e, 0);
      runtimeUpdater = (rt) => {
        stateLedMat.emissiveIntensity = rt?.relayClosed ? 2.2 : 0;
      };
      break;
    }

    case 'mq2-gas': {
      const topY = addPcbBoard(shared.pcbRedDriver, 0.08, w, d, 0.14);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture('MQ-2', 'SMOKE / GAS', '#991b1b', '#fecaca', ['VCC', 'AO', 'GND']),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.18;

      const meshMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb0bac6, metalness: 0.78, roughness: 0.42 }));
      const baseRing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.49, 0.49, 0.12, 22)), shared.headerPlastic);
      baseRing.position.set(0.26, topY + 0.06, 0);
      group.add(tagMesh(baseRing));
      const dome = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.45, 0.47, 0.54, 22)), meshMat);
      dome.position.set(0.26, topY + 0.38, 0);
      group.add(tagMesh(dome));
      const topCollar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.42, 0.04, 10, 22)), shared.silverMetal);
      topCollar.rotation.x = Math.PI / 2;
      topCollar.position.set(0.26, topY + 0.65, 0);
      group.add(topCollar);

      addTrimmerPot(ctx, -0.42, topY, -0.34);
      break;
    }

    case 'sd-card-spi': {
      const topY = addPcbBoard(shared.pcbBlueModule, 0.08, w, d, 0.14);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture('MicroSD SPI', '3.3V / 5V', '#155d80', '#7dd3fc', ['VCC', 'CS', 'SCK'], ['GND']),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.18;

      const cage = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.18, 1.15)), shared.brushedShield);
      cage.position.set(0.14, topY + 0.09, 0);
      group.add(tagMesh(cage));
      const sdCard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.09, 0.96)), shared.icPackage);
      sdCard.position.set(0.55, topY + 0.07, 0);
      group.add(tagMesh(sdCard));
      addSmdRegulator(ctx, -0.55, topY, -0.38);
      break;
    }

    case 'lm35':
    case 'ldr':
    case 'moisture-sensor': {
      const titleMap = {
        lm35: 'LM35 TEMP',
        ldr: 'LDR LUX',
        'moisture-sensor': 'MOISTURE',
      };
      const topY = addPcbBoard(shared.pcbBlueModule, 0.08, w, d, 0.12);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture(
          titleMap[comp.type],
          def?.shortLabel || comp.type,
          '#155d80',
          '#7dd3fc',
          def?.pins.map((p) => p.label) || []
        ),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.16;

      if (comp.type === 'moisture-sensor') {
        for (const zOff of [-0.28, 0.28]) {
          const prong = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.08, 0.24)), shared.goldPin);
          prong.position.set(0.45, topY + 0.04, zOff);
          group.add(tagMesh(prong));
        }
        addTrimmerPot(ctx, -0.35, topY, -0.45);
      } else if (comp.type === 'ldr') {
        const discMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.32 }));
        const disc = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 20)), discMat);
        disc.position.set(0.32, topY + 0.14, 0);
        group.add(tagMesh(disc));
        addTrimmerPot(ctx, -0.2, topY, -0.45);
      } else {
        // TO-92 D-shaped package for LM35
        const to92 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.42, 16, 1, false, 0, Math.PI * 1.4)), shared.icPackage);
        to92.position.set(0.28, topY + 0.22, 0);
        group.add(tagMesh(to92));
      }
      break;
    }

    case 'custom-module': {
      const style = comp.customSpec?.packageStyle || 'breakout';
      const isDriver = style === 'driver';
      const isRelayOrPower = style === 'power' || style === 'relay';
      const boardMat = isDriver
        ? shared.pcbRedDriver
        : isRelayOrPower
        ? shared.pcbGreenModule
        : shared.pcbBlueModule;
      const bgHex = isDriver ? '#991b1b' : isRelayOrPower ? '#157a3c' : '#155d80';
      const fgHex = isDriver ? '#fecaca' : isRelayOrPower ? '#bbf7d0' : '#bae6fd';

      const leftLabels = (def?.pins || []).filter((p) => p.side === 'left').map((p) => p.label);
      const rightLabels = (def?.pins || []).filter((p) => p.side === 'right').map((p) => p.label);
      const topY = addPcbBoard(boardMat, 0.08, w, d, 0.14);
      addPcbTopTexturePlane(
        createGenericModulePcbTexture(
          comp.label.slice(0, 14),
          (comp.customSpec?.modelNumber || `${def.operatingVoltage}V MODULE`).slice(0, 16),
          bgHex,
          fgHex,
          leftLabels,
          rightLabels
        ),
        topY,
        w,
        d
      );
      insetHeaderEdge = true;
      pinBaseY = topY + 0.18;

      addMountingHoles(
        ctx,
        topY,
        [
          [-w * 0.41, -d * 0.41],
          [w * 0.41, -d * 0.41],
        ],
        0.08
      );

      if (style === 'dip-ic') {
        addDipIc(ctx, 0, topY, 0, Math.min(w * 0.56, 1.3), Math.min(d * 0.52, 0.8), 6);
      } else {
        addQfpIc(ctx, 0.04, topY, 0, Math.min(w * 0.36, 0.62));
        addSmdRegulator(ctx, -w * 0.18, topY, -d * 0.24);
        if (isDriver) {
          addElectrolyticCan(ctx, w * 0.22, topY, -d * 0.22, 0.16, 0.42, 0x0f172a);
        }
      }
      addSmdLed(ctx, w * 0.26, topY, d * 0.28, 0x22c55e, 0.7);
      break;
    }

    default: {
      const topY = addPcbBoard(shared.icPackage, 0.1, w, d, 0.32);
      pinBaseY = topY + 0.14;
      addSilkscreenPlate(comp.label, comp.type, topY, w * 0.84, d * 0.68, '#1e293b', '#f8fafc', '#eab308');
      break;
    }
  }

  // ===========================================================================
  // PHYSICAL PINS, SOCKET CAVITIES, LEADER LINES & ZOOM-AWARE BILLBOARD LABELS
  // ===========================================================================
  const pinAnchors = new Map<string, PinAnchorVisual>();
  const pinPostGeo = trackGeo(new THREE.BoxGeometry(useFemaleSocketPins ? 0.095 : 0.068, useFemaleSocketPins ? 0.04 : 0.22, useFemaleSocketPins ? 0.095 : 0.068));
  const pinCollarGeo = trackGeo(new THREE.BoxGeometry(0.145, 0.09, 0.145));
  const pinHitGeo = trackGeo(new THREE.SphereGeometry(0.185, 10, 8));
  const pinHitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false }));
  const ringGeo = trackGeo(new THREE.RingGeometry(0.095, 0.175, 18));
  const femaleHoleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x05080f, roughness: 0.9 }));

  const sideCounters: Record<string, number> = { left: 0, right: 0, top: 0, bottom: 0 };
  const isDenseBoard = (def?.pins.length ?? 0) >= 10;

  for (const pin of def?.pins || []) {
    const rawX = ((pin.x / widthPx) - 0.5) * w;
    const rawZ = ((pin.y / heightPx) - 0.5) * d;
    const socketX = insetHeaderEdge
      ? pin.side === 'left'
        ? -w / 2 + 0.14
        : pin.side === 'right'
        ? w / 2 - 0.14
        : rawX
      : rawX;
    const socketZ = rawZ;

    const accentNum = getPinRoleHex(pin);
    const accentHexStr = `#${accentNum.toString(16).padStart(6, '0')}`;

    const pinUserData = {
      hitType: 'pin',
      componentId: comp.id,
      pinId: pin.id,
      pinLabel: pin.label,
      pinRole: pin.role,
      componentLabel: comp.label,
    };

    if (useFemaleSocketPins) {
      // Dark recessed socket aperture + inner brass contact ring inside female header strip
      const holeMesh = new THREE.Mesh(pinCollarGeo, femaleHoleMat);
      holeMesh.position.set(socketX, pinBaseY - 0.04, socketZ);
      holeMesh.userData = pinUserData;
      group.add(holeMesh);
    } else {
      const pinCollar = new THREE.Mesh(pinCollarGeo, shared.headerPlastic);
      pinCollar.position.set(socketX, pinBaseY - 0.14, socketZ);
      pinCollar.userData = pinUserData;
      group.add(pinCollar);
    }

    const pinPost = new THREE.Mesh(pinPostGeo, shared.goldPin);
    pinPost.position.set(socketX, useFemaleSocketPins ? pinBaseY - 0.01 : pinBaseY - 0.06, socketZ);
    pinPost.userData = pinUserData;
    group.add(pinPost);

    const hitMesh = new THREE.Mesh(pinHitGeo, pinHitMat);
    hitMesh.position.set(socketX, pinBaseY + 0.02, socketZ);
    hitMesh.userData = pinUserData;
    group.add(hitMesh);

    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: accentNum,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
      })
    );
    const highlightRing = new THREE.Mesh(ringGeo, ringMat);
    highlightRing.rotation.x = -Math.PI / 2;
    highlightRing.position.set(socketX, pinBaseY + 0.03, socketZ);
    group.add(highlightRing);

    // 3-tier alternating outward stagger on dense boards -> ZERO label overlap
    const sideIdx = sideCounters[pin.side] ?? 0;
    sideCounters[pin.side] = sideIdx + 1;
    const tier = isDenseBoard ? sideIdx % 3 : sideIdx % 2;
    const staggerOut = isDenseBoard ? 0.36 + tier * 0.62 : 0.32;
    const staggerY = isDenseBoard ? 0.16 + tier * 0.16 : 0.22;

    const labelOffsetX =
      pin.side === 'left' ? -staggerOut : pin.side === 'right' ? staggerOut : 0;
    const labelOffsetZ =
      pin.side === 'top' ? -staggerOut : pin.side === 'bottom' ? staggerOut : 0;

    const labelPos = new THREE.Vector3(socketX + labelOffsetX, pinBaseY + staggerY, socketZ + labelOffsetZ);

    // Thin high-precision leader line connecting pin socket to its label badge
    const leaderGeo = trackGeo(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(socketX, pinBaseY + 0.02, socketZ),
        labelPos,
      ])
    );
    const leaderMat = trackMat(
      new THREE.LineBasicMaterial({
        color: accentNum,
        transparent: true,
        opacity: 0.42,
      })
    );
    const leaderLine = new THREE.Line(leaderGeo, leaderMat);
    group.add(leaderLine);

    const normalTex = trackTex(createPinLabelSpriteTexture(pin.label, accentHexStr, false));
    const highlightTex = trackTex(createPinLabelSpriteTexture(pin.label, accentHexStr, true));
    const spriteMat = trackMat(
      new THREE.SpriteMaterial({
        map: normalTex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      })
    );
    const labelSprite = new THREE.Sprite(spriteMat);
    labelSprite.position.copy(labelPos);
    labelSprite.scale.set(0.58, 0.16, 1);
    labelSprite.renderOrder = 20;
    labelSprite.userData = pinUserData;
    group.add(labelSprite);

    pinAnchors.set(pin.id, {
      pinDef: pin,
      localPos: new THREE.Vector3(socketX, pinBaseY + 0.03, socketZ),
      hitMesh,
      pinPost,
      highlightRing,
      labelSprite,
      leaderLine,
      normalTex,
      highlightTex,
      isPrimaryPin: isPriorityBusPin(pin),
    });
  }

  const bodyBox = new THREE.Box3().setFromObject(bodyGroup);
  const topYEstimate = Number.isFinite(bodyBox.max.y) ? Math.max(0.55, bodyBox.max.y) : 1.05;

  // Thermal Heatmap 3D Floor Aura, Translucent Envelope Shell, & Floating Telemetry Sprite
  const heatAuraGeo = trackGeo(new THREE.PlaneGeometry(w * 2.15, d * 2.15));
  const heatAuraMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shared.heatAuraTexture,
      color: 0x0284c7,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const heatAuraMesh = new THREE.Mesh(heatAuraGeo, heatAuraMat);
  heatAuraMesh.rotation.x = -Math.PI / 2;
  heatAuraMesh.position.set(0, 0.032, 0);
  heatAuraMesh.visible = false;
  heatAuraMesh.renderOrder = 5;
  group.add(heatAuraMesh);

  const heatShellGeo = trackGeo(new THREE.BoxGeometry(w + 0.14, Math.max(0.28, topYEstimate + 0.06), d + 0.14));
  const heatShellMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0, depthWrite: false })
  );
  const heatShellMesh = new THREE.Mesh(heatShellGeo, heatShellMat);
  heatShellMesh.position.set(0, Math.max(0.18, topYEstimate * 0.5 + 0.04), 0);
  heatShellMesh.visible = false;
  heatShellMesh.renderOrder = 10;
  group.add(heatShellMesh);

  const thermalCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (thermalCanvas) {
    thermalCanvas.width = 288;
    thermalCanvas.height = 92;
  }
  const thermalTex = thermalCanvas
    ? trackTex(new THREE.CanvasTexture(thermalCanvas))
    : trackTex(new THREE.DataTexture(new Uint8Array([10, 15, 26, 255]), 1, 1));
  thermalTex.colorSpace = THREE.SRGBColorSpace;
  const thermalSpriteMat = trackMat(
    new THREE.SpriteMaterial({ map: thermalTex, transparent: true, depthTest: false, depthWrite: false })
  );
  const thermalSprite = new THREE.Sprite(thermalSpriteMat);
  thermalSprite.position.set(0, topYEstimate + 0.88, 0);
  thermalSprite.scale.set(1.75, 0.56, 1);
  thermalSprite.visible = false;
  thermalSprite.renderOrder = 35;
  group.add(thermalSprite);

  let lastThermalPaintKey = '';
  let lastSelectedFlag = false;
  let lastHotPinIds = new Set<string>();
  let lastDistance = 18;

  const applyLabelVisibilityAndScale = (cameraDistance: number, showPinLabels: boolean) => {
    lastDistance = cameraDistance;
    // Zoom-aware scale: stay compact when zoomed in so adjacent labels never touch; slightly larger far out
    const zoomScale = THREE.MathUtils.clamp(cameraDistance * 0.036, 0.4, 0.72);
    const labelW = zoomScale;
    const labelH = zoomScale * (76 / 280);

    for (const [pId, anchor] of pinAnchors) {
      const spriteMat = anchor.labelSprite.material as THREE.SpriteMaterial;
      const leaderMat = anchor.leaderLine.material as THREE.LineBasicMaterial;
      const isHot = lastHotPinIds.has(pId);

      if (isHot) {
        anchor.labelSprite.visible = true;
        anchor.labelSprite.scale.set(labelW * 1.28, labelH * 1.28, 1);
        spriteMat.opacity = 1.0;
        anchor.leaderLine.visible = true;
        leaderMat.opacity = 0.95;
        continue;
      }

      if (!showPinLabels) {
        anchor.labelSprite.visible = false;
        anchor.leaderLine.visible = false;
        continue;
      }

      // Zoom-aware filtering: when zoomed very far out on an unselected dense board, keep primary/bus pins bright and fade secondary GPIO labels smoothly
      if (isDenseBoard && !lastSelectedFlag && cameraDistance > 21) {
        const secondaryOpacity = anchor.isPrimaryPin
          ? 0.92
          : THREE.MathUtils.clamp(1 - (cameraDistance - 21) / 8, 0.18, 0.9);
        anchor.labelSprite.visible = secondaryOpacity > 0.2;
        spriteMat.opacity = secondaryOpacity;
        anchor.leaderLine.visible = secondaryOpacity > 0.35;
        leaderMat.opacity = secondaryOpacity * 0.5;
      } else {
        anchor.labelSprite.visible = true;
        spriteMat.opacity = lastSelectedFlag ? 1.0 : 0.94;
        anchor.leaderLine.visible = true;
        leaderMat.opacity = lastSelectedFlag ? 0.65 : 0.42;
      }
      anchor.labelSprite.scale.set(labelW, labelH, 1);
    }
  };

  return {
    componentId: comp.id,
    group,
    pinAnchors,
    footprint: {
      halfW: w / 2,
      halfD: d / 2,
      topY: topYEstimate,
    },
    updateRuntime: runtimeUpdater,
    updateCameraLOD: applyLabelVisibilityAndScale,
    setVisualState: ({
      selected,
      fault,
      dimmed,
      focused,
      showPinLabels,
      highlightedPins,
      selectedPinId,
      hoveredPinId,
      activeWireOriginPin,
      thermal,
      cameraDistance,
    }) => {
      group.visible = !dimmed;
      lastSelectedFlag = Boolean(selected || focused);

      if (fault) {
        outlineMat.color.setHex(0xdc2626);
        outlineMat.opacity = 0.95;
      } else if (selected || focused) {
        outlineMat.color.setHex(0x087eba);
        outlineMat.opacity = 0.92;
      } else {
        outlineMat.opacity = 0;
      }

      if (thermal && thermal.enabled) {
        const heatCol = new THREE.Color(thermal.heatHex);
        const auraScale = 0.85 + thermal.intensity * 0.65;
        heatAuraMesh.visible = true;
        heatAuraMesh.scale.set(auraScale, auraScale, 1);
        heatAuraMat.color.copy(heatCol);
        heatAuraMat.opacity = 0.24 + thermal.intensity * 0.72;

        heatShellMesh.visible = thermal.intensity > 0.08;
        heatShellMat.color.copy(heatCol);
        heatShellMat.opacity = 0.06 + thermal.intensity * 0.24;

        const showBadge = thermal.intensity > 0.14 || selected || focused;
        thermalSprite.visible = showBadge;
        if (showBadge && thermalCanvas) {
          const tempStr = `${Math.round(thermal.tempC)}°C`;
          const pwrStr =
            thermal.powerMw >= 1000
              ? `${(thermal.powerMw / 1000).toFixed(2)}W`
              : `${Math.round(thermal.powerMw)}mW`;
          const paintKey = `${tempStr}|${pwrStr}|${thermal.severityLabel}|${thermal.heatHex}`;
          if (paintKey !== lastThermalPaintKey) {
            lastThermalPaintKey = paintKey;
            paintThermalBadgeCanvas(thermalCanvas, tempStr, pwrStr, thermal.severityLabel, thermal.heatHex);
            thermalTex.needsUpdate = true;
          }
        }
      } else {
        heatAuraMesh.visible = false;
        heatShellMesh.visible = false;
        thermalSprite.visible = false;
      }

      const nextHot = new Set<string>();
      for (const [pId, anchor] of pinAnchors) {
        const ringMat = anchor.highlightRing.material as THREE.MeshBasicMaterial;
        const spriteMat = anchor.labelSprite.material as THREE.SpriteMaterial;
        const isOrigin = activeWireOriginPin === pId;
        const isSelectedPin = selectedPinId === pId;
        const isHoveredPin = hoveredPinId === pId;
        const isHighlightedPin = highlightedPins.has(pId);
        const isHot = isOrigin || isSelectedPin || isHoveredPin || isHighlightedPin;

        if (isHot) {
          nextHot.add(pId);
          ringMat.color.setHex(isOrigin || isSelectedPin || isHoveredPin ? 0x38bdf8 : 0xf59e0b);
          ringMat.opacity = 1.0;
          anchor.highlightRing.scale.set(1.75, 1.75, 1);
          spriteMat.map = anchor.highlightTex;
          anchor.labelSprite.renderOrder = 32;
        } else {
          ringMat.color.setHex(getPinRoleHex(anchor.pinDef));
          ringMat.opacity = selected ? 0.92 : 0.45;
          anchor.highlightRing.scale.set(1, 1, 1);
          spriteMat.map = anchor.normalTex;
          anchor.labelSprite.renderOrder = 20;
        }
      }
      lastHotPinIds = nextHot;
      applyLabelVisibilityAndScale(cameraDistance ?? lastDistance, showPinLabels);
    },
    dispose: () => {
      disposed = true;
      if (loadedGltfRoot) disposeGltfSceneObject(loadedGltfRoot);
      for (const g of localGeos) g.dispose();
      for (const m of localMats) m.dispose();
      for (const t of localTextures) t.dispose();
    },
  };
}
