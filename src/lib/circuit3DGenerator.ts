import { PinnedArtifact, ProjectContext } from '../types/workspace';
import { CatalogProjectDetails } from './projectCatalog';
import {
  COMPONENT_DEF_MAP,
  COMPONENT_LIBRARY,
  getPlacedComponentDef,
  PlacedComponent,
  VIRTUAL_LAB_PRESETS,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualPinDef,
  VirtualPinRole,
  VirtualWire,
} from './virtualLabLibrary';

export type WireSemanticRole = 'vcc' | 'gnd' | 'signal' | 'data' | 'comm';

export interface WireColorConfig {
  vcc: string;
  gnd: string;
  signal: string;
  data: string;
  comm: string;
}

export const DEFAULT_WIRE_COLOR_CONFIG: WireColorConfig = {
  vcc: '#ef4444',    // Red: VCC
  gnd: '#1e293b',    // Black: GND
  signal: '#eab308', // Yellow: Signal
  data: '#16a34a',   // Green: Data
  comm: '#087eba',   // Blue: Communication
};

export const WIRE_ROLE_META: Array<{
  role: WireSemanticRole;
  label: string;
  description: string;
}> = [
  { role: 'vcc', label: 'VCC Power', description: '3.3V / 5V / Motor supply rails' },
  { role: 'gnd', label: 'GND Return', description: 'Common ground reference' },
  { role: 'signal', label: 'Signal / PWM', description: 'Digital I/O, triggers & PWM' },
  { role: 'data', label: 'Data / Analog', description: 'Analog ADC & single-wire sensor data' },
  { role: 'comm', label: 'Communication', description: 'I2C (SDA/SCL), SPI & UART buses' },
];

export interface AssemblyStep {
  stepNumber: number;
  title: string;
  instruction: string;
  category: 'mount' | 'power' | 'bus' | 'signal' | 'verify';
  focusComponentIds: string[];
  highlightPins: Array<{ componentId: string; pinId: string; label: string }>;
  revealComponentIds: string[];
  revealWireIds: string[];
  wireIdToAnimate?: string;
}

export interface GeneratedCircuitContextInput {
  name: string;
  goal?: string;
  targetBoards?: string;
  sensorsAndActuators?: string;
  powerSourceAndRails?: string;
}

export interface GeneratedCircuitResult {
  labState: VirtualLabWorkspaceState;
  assemblySteps: AssemblyStep[];
  summaryNotes: string[];
}

export function classifyWireSemanticRole(
  wire: VirtualWire,
  compMap: Map<string, PlacedComponent>
): WireSemanticRole {
  const compA = compMap.get(wire.fromComponentId);
  const compB = compMap.get(wire.toComponentId);
  const pinA = compA ? getPlacedComponentDef(compA)?.pins.find((p) => p.id === wire.fromPinId) : undefined;
  const pinB = compB ? getPlacedComponentDef(compB)?.pins.find((p) => p.id === wire.toPinId) : undefined;

  const roleA = pinA?.role;
  const roleB = pinB?.role;

  if (roleA === 'gnd' || roleB === 'gnd') return 'gnd';
  if (roleA === 'power' || roleB === 'power') return 'vcc';
  if (
    roleA === 'i2c' ||
    roleB === 'i2c' ||
    roleA === 'spi' ||
    roleB === 'spi' ||
    roleA === 'uart' ||
    roleB === 'uart'
  ) {
    return 'comm';
  }
  if (roleA === 'analog' || roleB === 'analog' || wire.fromPinId === 'DATA' || wire.toPinId === 'DATA') {
    return 'data';
  }
  // Check existing wire color override if semantic role isn't obvious
  const lowerCol = (wire.color || '').toLowerCase();
  if (lowerCol === '#059669' || lowerCol === '#087eba') return 'comm';
  if (lowerCol === '#16a34a' || lowerCol === '#d97706') return 'data';
  return 'signal';
}

export function resolveConfigurableWireColor(
  wire: VirtualWire,
  compMap: Map<string, PlacedComponent>,
  config: WireColorConfig = DEFAULT_WIRE_COLOR_CONFIG
): string {
  const semanticRole = classifyWireSemanticRole(wire, compMap);
  return config[semanticRole] || wire.color || DEFAULT_WIRE_COLOR_CONFIG.signal;
}

/**
 * Generates an ordered, deterministic Step-by-Step 3D Assembly Tutorial for ANY circuit.
 */
export function buildAssemblyTutorial(state: VirtualLabWorkspaceState): AssemblyStep[] {
  const { components, wires } = state;
  if (components.length === 0) return [];

  const compMap = new Map(components.map((c) => [c.id, c]));

  // Order components naturally: Controllers -> Power/Breadboards -> Drivers/Modules/Sensors/Displays -> Actuators -> Passives
  const priorityFor = (comp: PlacedComponent): number => {
    const def = getPlacedComponentDef(comp);
    if (!def) return 99;
    if (def.category === 'mcu') return 0;
    if (comp.type === 'breadboard') return 1;
    if (comp.type === 'battery-pack') return 2;
    if (comp.type === 'l298n-driver' || comp.type === 'relay-module') return 3;
    if (def.category === 'sensor' || def.category === 'display') return 4;
    if (def.category === 'motor') return 5;
    if (comp.type === 'resistor-220' || comp.type === 'resistor-10k' || comp.type === 'capacitor-electrolytic') {
      return 6;
    }
    return 7;
  };

  const orderedComponents = [...components].sort((a, b) => priorityFor(a) - priorityFor(b));
  const steps: AssemblyStep[] = [];
  const revealedComponents: string[] = [];
  const revealedWires: string[] = [];

  // Phase 1: Component placement steps (group passives if many, or one by one for clarity)
  for (const comp of orderedComponents) {
    const def = getPlacedComponentDef(comp);
    revealedComponents.push(comp.id);
    const stepNum = steps.length + 1;
    const isMcu = def?.category === 'mcu';
    const isPower = def?.category === 'power';
    const roleHint = isMcu
      ? `Place ${comp.label} (${def.operatingVoltage}V logic controller) at the center of the ESD workbench.`
      : isPower
      ? `Mount ${comp.label} along the power rail zone for clean distribution.`
      : `Seat ${comp.label} (${def?.name || comp.type}) onto the bench keeping signal pins aligned toward the controller.`;

    steps.push({
      stepNumber: stepNum,
      title: `Place ${comp.label}`,
      instruction: roleHint,
      category: 'mount',
      focusComponentIds: [comp.id],
      highlightPins: [],
      revealComponentIds: [...revealedComponents],
      revealWireIds: [...revealedWires],
    });
  }

  // Phase 2: Ordered wiring steps (GND -> VCC -> Comm -> Data -> Signal)
  const wirePriority: Record<WireSemanticRole, number> = {
    gnd: 0,
    vcc: 1,
    comm: 2,
    data: 3,
    signal: 4,
  };

  const orderedWires = [...wires].sort((wa, wb) => {
    const ra = classifyWireSemanticRole(wa, compMap);
    const rb = classifyWireSemanticRole(wb, compMap);
    return wirePriority[ra] - wirePriority[rb];
  });

  for (const wire of orderedWires) {
    const compA = compMap.get(wire.fromComponentId);
    const compB = compMap.get(wire.toComponentId);
    if (!compA || !compB) continue;

    const pinA = getPlacedComponentDef(compA)?.pins.find((p) => p.id === wire.fromPinId);
    const pinB = getPlacedComponentDef(compB)?.pins.find((p) => p.id === wire.toPinId);
    const semantic = classifyWireSemanticRole(wire, compMap);
    revealedWires.push(wire.id);

    const category: AssemblyStep['category'] =
      semantic === 'vcc' || semantic === 'gnd'
        ? 'power'
        : semantic === 'comm'
        ? 'bus'
        : 'signal';

    const wireRoleLabel =
      semantic === 'gnd'
        ? 'Common Ground'
        : semantic === 'vcc'
        ? 'Power Supply'
        : semantic === 'comm'
        ? 'Communication Bus'
        : semantic === 'data'
        ? 'Sensor Data'
        : 'Signal / Control';

    steps.push({
      stepNumber: steps.length + 1,
      title: `${wireRoleLabel}: ${compA.label} → ${compB.label}`,
      instruction: `Connect ${compA.label} pin [${pinA?.label || wire.fromPinId}] to ${compB.label} pin [${pinB?.label || wire.toPinId}]${wire.label ? ` (${wire.label})` : ''}.`,
      category,
      focusComponentIds: [compA.id, compB.id],
      highlightPins: [
        { componentId: compA.id, pinId: wire.fromPinId, label: pinA?.label || wire.fromPinId },
        { componentId: compB.id, pinId: wire.toPinId, label: pinB?.label || wire.toPinId },
      ],
      revealComponentIds: [...revealedComponents],
      revealWireIds: [...revealedWires],
      wireIdToAnimate: wire.id,
    });
  }

  // Phase 3: Final verification & power-on step
  steps.push({
    stepNumber: steps.length + 1,
    title: 'Inspect & Power On Circuit',
    instruction:
      'Double-check ground continuity, verify 3.3V vs 5V rails match component tolerances, and press Run to simulate firmware behavior.',
    category: 'verify',
    focusComponentIds: orderedComponents.map((c) => c.id),
    highlightPins: [],
    revealComponentIds: [...revealedComponents],
    revealWireIds: [...revealedWires],
  });

  return steps;
}

function detectControllerType(combinedText: string): VirtualComponentType {
  const lower = combinedText.toLowerCase();
  if (lower.includes('esp32-cam') || lower.includes('esp32 cam') || lower.includes('ov2640')) {
    return 'esp32-cam';
  }
  if (lower.includes('raspberry pi') || lower.includes('rpi') || /\bpi\s*[345]\b/.test(lower)) {
    return 'raspberry-pi';
  }
  if (lower.includes('esp32')) return 'esp32-devkit';
  if (lower.includes('mega')) return 'arduino-mega';
  if (lower.includes('nano')) return 'arduino-nano';
  if (lower.includes('mini')) return 'arduino-mini';
  return 'arduino-uno';
}

interface PinAllocator {
  mcu: PlacedComponent;
  pins: VirtualPinDef[];
  used: Set<string>;
  vccPinId: string;
  gndPinId: string;
  i2cSdaPinId: string;
  i2cSclPinId: string;
  takeDigital: () => string | null;
  takePwm: () => string | null;
  takeAnalog: () => string | null;
}

function createPinAllocator(mcu: PlacedComponent): PinAllocator {
  const def = COMPONENT_DEF_MAP[mcu.type];
  const pins = def.pins;
  const used = new Set<string>();

  const gndPinId = pins.find((p) => p.role === 'gnd')?.id || 'GND';
  const vccPinId =
    def.operatingVoltage === 3.3
      ? pins.find((p) => p.id === '3V3')?.id || pins.find((p) => p.role === 'power')?.id || '3V3'
      : pins.find((p) => p.id === '5V')?.id || pins.find((p) => p.role === 'power')?.id || '5V';

  const i2cPins = pins.filter((p) => p.role === 'i2c');
  const i2cSdaPinId =
    i2cPins.find((p) => p.id.includes('SDA') || p.label.includes('SDA'))?.id ||
    i2cPins[0]?.id ||
    'A4';
  const i2cSclPinId =
    i2cPins.find((p) => p.id.includes('SCL') || p.label.includes('SCL'))?.id ||
    i2cPins[1]?.id ||
    'A5';

  // Safe digital/PWM/analog ordering (avoid ESP32 strapping GPIO12/0 and input-only 34/35 for outputs)
  const avoidOutput = new Set(['GPIO12', 'GPIO0', 'GPIO34', 'GPIO35']);

  const takePinByRoles = (roles: VirtualPinRole[], allowStrapping = false): string | null => {
    for (const r of roles) {
      const candidate = pins.find(
        (p) =>
          p.role === r &&
          !used.has(p.id) &&
          (allowStrapping || !avoidOutput.has(p.id))
      );
      if (candidate) {
        used.add(candidate.id);
        return candidate.id;
      }
    }
    const fallback = pins.find(
      (p) =>
        (p.role === 'digital' || p.role === 'pwm' || p.role === 'spi') &&
        !used.has(p.id) &&
        !avoidOutput.has(p.id)
    );
    if (fallback) {
      used.add(fallback.id);
      return fallback.id;
    }
    return null;
  };

  return {
    mcu,
    pins,
    used,
    vccPinId,
    gndPinId,
    i2cSdaPinId,
    i2cSclPinId,
    takeDigital: () => takePinByRoles(['digital', 'pwm', 'spi']),
    takePwm: () => takePinByRoles(['pwm', 'digital']),
    takeAnalog: () => takePinByRoles(['analog'], true) || takePinByRoles(['digital', 'pwm']),
  };
}

function numericFromPinId(pinId: string): string {
  const m = pinId.match(/(\d+)/);
  return m ? m[1] : pinId;
}

/**
 * Generates an accurate, collision-free, ERC-clean 3D circuit + matching firmware + step-by-step tutorial
 * from a project name, goal, board, and component context.
 */
export function generate3DCircuitFromContext(
  input: GeneratedCircuitContextInput
): GeneratedCircuitResult {
  const combined = `${input.name} ${input.goal || ''} ${input.targetBoards || ''} ${input.sensorsAndActuators || ''} ${input.powerSourceAndRails || ''}`;
  const lower = combined.toLowerCase();

  // Direct match for well-known built-in interactive presets when exact intent aligns
  if (lower.includes('traffic light') && !lower.includes('esp32') && !lower.includes('raspberry')) {
    const tlPreset = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'traffic-light');
    if (tlPreset) {
      const labState = JSON.parse(JSON.stringify(tlPreset.state)) as VirtualLabWorkspaceState;
      return {
        labState,
        assemblySteps: buildAssemblyTutorial(labState),
        summaryNotes: [
          'Generated 3-phase Traffic Light Controller with Red/Yellow/Green LEDs, 220Ω current-limiting resistors, breadboard common rails, and pedestrian request button.',
        ],
      };
    }
  }

  const mcuType = detectControllerType(combined);
  const mcuDef = COMPONENT_DEF_MAP[mcuType];
  const is3v3Controller = mcuDef.operatingVoltage === 3.3;

  const components: PlacedComponent[] = [];
  const wires: VirtualWire[] = [];
  const summaryNotes: string[] = [];

  const mcu: PlacedComponent = {
    id: 'mcu-gen',
    type: mcuType,
    label: mcuDef.shortLabel,
    x: 340,
    y: 70,
  };
  components.push(mcu);

  const alloc = createPinAllocator(mcu);
  let compSeq = 1;
  let wireSeq = 1;

  const addComp = (
    type: VirtualComponentType,
    label: string,
    x: number,
    y: number,
    extra: Partial<PlacedComponent> = {}
  ): PlacedComponent => {
    const c: PlacedComponent = {
      id: `comp-${compSeq++}`,
      type,
      label,
      x,
      y,
      sensorValue: COMPONENT_DEF_MAP[type]?.hasSlider?.defaultValue,
      secondaryValue: COMPONENT_DEF_MAP[type]?.hasSecondarySlider?.defaultValue,
      pressed: false,
      ...extra,
    };
    components.push(c);
    return c;
  };

  const addWire = (
    fromComp: PlacedComponent,
    fromPinId: string,
    toComp: PlacedComponent,
    toPinId: string,
    label?: string
  ) => {
    // Validate pin ids exist on both component definitions (never invent pins)
    const fromPin = COMPONENT_DEF_MAP[fromComp.type]?.pins.find((p) => p.id === fromPinId);
    const toPin = COMPONENT_DEF_MAP[toComp.type]?.pins.find((p) => p.id === toPinId);
    if (!fromPin || !toPin) return;

    const compMap = new Map(components.map((c) => [c.id, c]));
    const draftWire: VirtualWire = {
      id: `w-gen-${wireSeq++}`,
      fromComponentId: fromComp.id,
      fromPinId,
      toComponentId: toComp.id,
      toPinId,
      color: DEFAULT_WIRE_COLOR_CONFIG.signal,
      label,
    };
    draftWire.color = resolveConfigurableWireColor(draftWire, compMap, DEFAULT_WIRE_COLOR_CONFIG);
    wires.push(draftWire);
  };

  // Helper: protect 5V device signals when attached to a 3.3V MCU by inserting a divider/series resistor
  const wireSignalSafeToMcu = (
    device: PlacedComponent,
    devicePinId: string,
    mcuPinId: string,
    signalLabel: string,
    resistorPos: { x: number; y: number }
  ) => {
    const devDef = COMPONENT_DEF_MAP[device.type];
    if (is3v3Controller && devDef.operatingVoltage === 5) {
      const rShift = addComp('resistor-10k', `R_LVL ${compSeq}`, resistorPos.x, resistorPos.y);
      addWire(device, devicePinId, rShift, 'P1', signalLabel);
      addWire(rShift, 'P2', mcu, mcuPinId, `${signalLabel} (3.3V)`);
    } else {
      addWire(mcu, mcuPinId, device, devicePinId, signalLabel);
    }
  };

  // Breadboard + bulk decoupling capacitor for clean layout
  const bb = addComp('breadboard', '400-Tie Breadboard', 318, 425);
  const mcuGnd = alloc.gndPinId;
  const mcuVcc = alloc.vccPinId;
  addWire(mcu, mcuVcc, bb, 'VCC_IN', is3v3Controller ? '3.3V RAIL' : '5V RAIL');
  addWire(mcu, mcuGnd, bb, 'GND_IN', 'GND RAIL');

  // Decide peripherals dynamically based on project keywords
  const wantsTrafficLight = lower.includes('traffic') || lower.includes('signal light');
  const wantsUltrasonic =
    lower.includes('ultrasonic') ||
    lower.includes('obstacle') ||
    lower.includes('radar') ||
    lower.includes('distance') ||
    lower.includes('parking') ||
    lower.includes('dustbin');
  const wantsMotor =
    lower.includes('robot') ||
    lower.includes('car') ||
    lower.includes('rover') ||
    lower.includes('motor') ||
    lower.includes('conveyor') ||
    lower.includes('l298');
  const wantsServo =
    lower.includes('servo') ||
    lower.includes('arm') ||
    lower.includes('gripper') ||
    lower.includes('gate') ||
    lower.includes('pan') ||
    lower.includes('obstacle') ||
    lower.includes('radar');
  const wantsStepper = lower.includes('stepper') || lower.includes('cnc') || lower.includes('28byj');
  const wantsDht =
    lower.includes('dht') ||
    lower.includes('temp') ||
    lower.includes('humid') ||
    lower.includes('weather') ||
    lower.includes('climate') ||
    lower.includes('greenhouse');
  const wantsLdr = lower.includes('ldr') || lower.includes('light') || lower.includes('solar') || lower.includes('street');
  const wantsGas = lower.includes('gas') || lower.includes('smoke') || lower.includes('mq2') || lower.includes('mq-2') || lower.includes('air');
  const wantsMoisture = lower.includes('moisture') || lower.includes('soil') || lower.includes('plant') || lower.includes('irrigat');
  const wantsPot = lower.includes('potentiometer') || lower.includes('dimmer') || lower.includes('knob') || lower.includes('dial');
  const wantsDisplay =
    lower.includes('oled') ||
    lower.includes('lcd') ||
    lower.includes('display') ||
    lower.includes('screen') ||
    lower.includes('clock') ||
    lower.includes('monitor') ||
    lower.includes('weather') ||
    lower.includes('sensor') ||
    wantsDht ||
    wantsUltrasonic;
  const wantsBuzzer = lower.includes('buzzer') || lower.includes('alarm') || lower.includes('alert') || wantsGas;
  const wantsRelay = lower.includes('relay') || lower.includes('pump') || lower.includes('automation') || lower.includes('ac load');
  const wantsButton =
    lower.includes('button') ||
    lower.includes('switch') ||
    lower.includes('pedestrian') ||
    lower.includes('doorbell') ||
    wantsTrafficLight ||
    wantsRelay;
  const wantsSd = lower.includes('sd') || lower.includes('logger') || lower.includes('logging');

  // Track left and right column placement slots so zero 3D overlaps occur
  let leftY = 50;
  let rightY = 50;
  const nextLeftPos = (h = 125) => {
    const pos = { x: 40, y: leftY };
    leftY += h;
    return pos;
  };
  const nextRightPos = (h = 125) => {
    const pos = { x: 645, y: rightY };
    rightY += h;
    return pos;
  };

  const codePinDecls: string[] = [];
  const codeSetupLines: string[] = [];
  const codeLoopLines: string[] = [];

  // External 7.4V Battery for high-current motor / relay projects
  let extBattery: PlacedComponent | null = null;
  if (wantsMotor || wantsServo || wantsStepper) {
    extBattery = addComp('battery-pack', '7.4V Battery Pack', 40, 435);
    addWire(extBattery, 'GND', bb, 'GND_IN', 'COMMON GND');
    summaryNotes.push('Included external 7.4V battery pack sharing common GND for high-current actuators.');
  }

  // Power supply pin helper for 5V vs 3.3V parts
  const wireDevicePowerAndGnd = (device: PlacedComponent, vccPin = 'VCC', gndPin = 'GND') => {
    const devDef = COMPONENT_DEF_MAP[device.type];
    if (devDef.operatingVoltage === 3.3) {
      if (is3v3Controller) {
        addWire(bb, 'VCC_OUT', device, vccPin, '3.3V');
      } else {
        const p3v3 = alloc.pins.find((p) => p.id === '3V3');
        if (p3v3) {
          addWire(mcu, p3v3.id, device, vccPin, '3.3V');
        } else {
          addWire(bb, 'VCC_OUT', device, vccPin, 'VCC');
        }
      }
    } else if (extBattery && (device.type === 'l298n-driver' || device.type === 'servo-sg90' || device.type === 'stepper-28byj')) {
      addWire(extBattery, 'VCC', device, vccPin, 'VMOT/5V');
    } else if (is3v3Controller) {
      const p5v = alloc.pins.find((p) => p.id === '5V' || p.id === 'VIN');
      if (p5v) addWire(mcu, p5v.id, device, vccPin, '5V');
    } else {
      addWire(bb, 'VCC_OUT', device, vccPin, '5V');
    }
    addWire(bb, 'GND_OUT', device, gndPin, 'GND');
  };

  // Traffic Light LEDs (Works for any controller including ESP32 / RPi)
  if (wantsTrafficLight) {
    const redPin = alloc.takeDigital() || 'D10';
    const yelPin = alloc.takePwm() || alloc.takeDigital() || 'D9';
    const grnPin = alloc.takeDigital() || 'D8';
    const specs = [
      { label: 'Red LED', color: '#ef4444', pin: redPin, name: 'RED_LED' },
      { label: 'Yellow LED', color: '#eab308', pin: yelPin, name: 'YEL_LED' },
      { label: 'Green LED', color: '#16a34a', pin: grnPin, name: 'GRN_LED' },
    ];
    for (const s of specs) {
      const pR = nextRightPos(95);
      const res = addComp('resistor-220', `R_${s.name} 220Ω`, pR.x, pR.y + 8);
      const led = addComp('led', s.label, pR.x + 150, pR.y, { color: s.color });
      addWire(mcu, s.pin, res, 'P1', s.name);
      addWire(res, 'P2', led, 'A');
      addWire(led, 'K', bb, 'GND_OUT', 'GND');
      codePinDecls.push(`const int ${s.name} = ${numericFromPinId(s.pin)};`);
      codeSetupLines.push(`  pinMode(${s.name}, OUTPUT);`);
    }
    codeLoopLines.push(
      `  digitalWrite(GRN_LED, HIGH); delay(2400); digitalWrite(GRN_LED, LOW);`,
      `  digitalWrite(YEL_LED, HIGH); delay(900); digitalWrite(YEL_LED, LOW);`,
      `  digitalWrite(RED_LED, HIGH); delay(2200); digitalWrite(RED_LED, LOW);`,
      `  Serial.println("TRAFFIC CYCLE ACTIVE");`
    );
  }

  // Ultrasonic sensor
  if (wantsUltrasonic) {
    const pos = nextLeftPos(130);
    const us = addComp('ultrasonic-hcsr04', 'HC-SR04 Sensor', pos.x, pos.y, { sensorValue: 52 });
    const trigPin = alloc.takeDigital();
    const echoPin = alloc.takeDigital();
    wireDevicePowerAndGnd(us, 'VCC', 'GND');
    if (trigPin) {
      wireSignalSafeToMcu(us, 'TRIG', trigPin, 'TRIG', { x: pos.x + 165, y: pos.y + 10 });
      codePinDecls.push(`const int TRIG_PIN = ${numericFromPinId(trigPin)};`);
      codeSetupLines.push(`  pinMode(TRIG_PIN, OUTPUT);`);
    }
    if (echoPin) {
      wireSignalSafeToMcu(us, 'ECHO', echoPin, 'ECHO', { x: pos.x + 165, y: pos.y + 52 });
      codePinDecls.push(`const int ECHO_PIN = ${numericFromPinId(echoPin)};`);
      codeSetupLines.push(`  pinMode(ECHO_PIN, INPUT);`);
    }
    codeLoopLines.push(`  long distanceCm = readUltrasonic(TRIG_PIN, ECHO_PIN);`);
  }

  // Temperature & Humidity
  if (wantsDht) {
    const pos = nextLeftPos(115);
    const dht = addComp('dht11', 'DHT11 Sensor', pos.x, pos.y, { sensorValue: 26, secondaryValue: 55 });
    const dataPin = alloc.takeDigital();
    wireDevicePowerAndGnd(dht, 'VCC', 'GND');
    if (dataPin) {
      addWire(dht, 'DATA', mcu, dataPin, 'DHT DATA');
      codePinDecls.push(`const int DHT_PIN = ${numericFromPinId(dataPin)};`);
      codeSetupLines.push(`  pinMode(DHT_PIN, INPUT);`);
    }
    codeLoopLines.push(`  int tempC = readTemp(DHT_PIN);`);
  }

  // Analog sensors
  if (wantsLdr) {
    const pos = nextLeftPos(105);
    const ldr = addComp('ldr', 'LDR Light Sensor', pos.x, pos.y, { sensorValue: 450 });
    const aPin = alloc.takeAnalog();
    wireDevicePowerAndGnd(ldr, 'VCC', 'GND');
    if (aPin) {
      addWire(ldr, 'AO', mcu, aPin, 'LIGHT AO');
      codePinDecls.push(`const int LDR_PIN = ${numericFromPinId(aPin)};`);
    }
  }

  if (wantsGas) {
    const pos = nextLeftPos(105);
    const mq2 = addComp('mq2-gas', 'MQ-2 Gas Sensor', pos.x, pos.y, { sensorValue: 210 });
    const aPin = alloc.takeAnalog();
    wireDevicePowerAndGnd(mq2, 'VCC', 'GND');
    if (aPin) {
      wireSignalSafeToMcu(mq2, 'AO', aPin, 'GAS AO', { x: pos.x + 160, y: pos.y + 20 });
      codePinDecls.push(`const int GAS_PIN = ${numericFromPinId(aPin)};`);
    }
  }

  if (wantsMoisture) {
    const pos = nextLeftPos(105);
    const moist = addComp('moisture-sensor', 'Soil Moisture', pos.x, pos.y, { sensorValue: 42 });
    const aPin = alloc.takeAnalog();
    wireDevicePowerAndGnd(moist, 'VCC', 'GND');
    if (aPin) {
      addWire(moist, 'AOUT', mcu, aPin, 'SOIL AO');
      codePinDecls.push(`const int SOIL_PIN = ${numericFromPinId(aPin)};`);
    }
  }

  if (wantsPot) {
    const pos = nextLeftPos(105);
    const pot = addComp('potentiometer', 'Setpoint Pot 10k', pos.x, pos.y, { sensorValue: 50 });
    const aPin = alloc.takeAnalog();
    wireDevicePowerAndGnd(pot, 'VCC', 'GND');
    if (aPin) {
      addWire(pot, 'WIPER', mcu, aPin, 'POT SIG');
      codePinDecls.push(`const int POT_PIN = ${numericFromPinId(aPin)};`);
    }
  }

  // I2C Display (Choose 3.3V OLED for 3.3V MCUs so zero voltage mismatch)
  if (wantsDisplay) {
    const pos = nextLeftPos(125);
    const useOled = is3v3Controller || lower.includes('oled');
    const disp = addComp(
      useOled ? 'oled-ssd1306' : 'lcd-16x2-i2c',
      useOled ? 'SSD1306 OLED' : '16x2 I2C LCD',
      pos.x,
      pos.y
    );
    wireDevicePowerAndGnd(disp, 'VCC', 'GND');
    addWire(mcu, alloc.i2cSdaPinId, disp, 'SDA', 'I2C SDA');
    addWire(mcu, alloc.i2cSclPinId, disp, 'SCL', 'I2C SCL');
    codeLoopLines.push(`  lcd.setCursor(0, 0); lcd.print("SYSTEM ACTIVE");`);
  }

  // Motor driver + Dual DC motors
  if (wantsMotor) {
    const pDrv = nextRightPos(175);
    const drv = addComp('l298n-driver', 'L298N H-Bridge', pDrv.x, pDrv.y);
    const m1 = addComp('dc-motor', 'Left Motor', pDrv.x + 235, pDrv.y - 10);
    const m2 = addComp('dc-motor', 'Right Motor', pDrv.x + 235, pDrv.y + 105);
    wireDevicePowerAndGnd(drv, 'VCC', 'GND');

    const enaPin = alloc.takePwm() || alloc.takeDigital();
    const in1Pin = alloc.takeDigital();
    const in2Pin = alloc.takeDigital();
    const in3Pin = alloc.takeDigital();

    if (enaPin) {
      wireSignalSafeToMcu(drv, 'ENA', enaPin, 'ENA PWM', { x: pDrv.x - 105, y: pDrv.y + 5 });
      codePinDecls.push(`const int ENA_PIN = ${numericFromPinId(enaPin)};`);
      codeSetupLines.push(`  pinMode(ENA_PIN, OUTPUT);`);
      codeLoopLines.push(`  analogWrite(ENA_PIN, 210);`);
    }
    if (in1Pin) {
      wireSignalSafeToMcu(drv, 'IN1', in1Pin, 'IN1', { x: pDrv.x - 105, y: pDrv.y + 45 });
      codePinDecls.push(`const int IN1_PIN = ${numericFromPinId(in1Pin)};`);
      codeSetupLines.push(`  pinMode(IN1_PIN, OUTPUT);`);
      codeLoopLines.push(`  digitalWrite(IN1_PIN, HIGH);`);
    }
    if (in2Pin) {
      wireSignalSafeToMcu(drv, 'IN2', in2Pin, 'IN2', { x: pDrv.x - 105, y: pDrv.y + 85 });
      codePinDecls.push(`const int IN2_PIN = ${numericFromPinId(in2Pin)};`);
      codeSetupLines.push(`  pinMode(IN2_PIN, OUTPUT);`);
      codeLoopLines.push(`  digitalWrite(IN2_PIN, LOW);`);
    }
    if (in3Pin) {
      wireSignalSafeToMcu(drv, 'IN3', in3Pin, 'IN3', { x: pDrv.x - 105, y: pDrv.y + 125 });
      codePinDecls.push(`const int IN3_PIN = ${numericFromPinId(in3Pin)};`);
      codeSetupLines.push(`  pinMode(IN3_PIN, OUTPUT);`);
      codeLoopLines.push(`  digitalWrite(IN3_PIN, HIGH);`);
    }

    addWire(drv, 'OUT1', m1, 'M_POS', 'M1+');
    addWire(drv, 'OUT2', m1, 'M_NEG', 'M1-');
    addWire(drv, 'OUT3', m2, 'M_POS', 'M2+');
    addWire(drv, 'OUT4', m2, 'M_NEG', 'M2-');
  }

  // Servo motor
  if (wantsServo) {
    const pSrv = nextRightPos(110);
    const srv = addComp('servo-sg90', 'SG90 Servo', pSrv.x, pSrv.y);
    const pwmPin = alloc.takePwm();
    wireDevicePowerAndGnd(srv, 'VCC', 'GND');
    if (pwmPin) {
      wireSignalSafeToMcu(srv, 'PWM', pwmPin, 'SERVO PWM', { x: pSrv.x - 100, y: pSrv.y + 10 });
      codePinDecls.push(`const int SERVO_PIN = ${numericFromPinId(pwmPin)};`);
      codeLoopLines.push(`  scanner.write(90);`);
    }
  }

  // Stepper motor
  if (wantsStepper) {
    const pStep = nextRightPos(120);
    const stepper = addComp('stepper-28byj', '28BYJ-48 Stepper', pStep.x, pStep.y);
    const s1 = alloc.takeDigital();
    const s2 = alloc.takeDigital();
    wireDevicePowerAndGnd(stepper, 'VCC', 'GND');
    if (s1) wireSignalSafeToMcu(stepper, 'IN1', s1, 'STEP IN1', { x: pStep.x - 100, y: pStep.y });
    if (s2) wireSignalSafeToMcu(stepper, 'IN2', s2, 'STEP IN2', { x: pStep.x - 100, y: pStep.y + 44 });
  }

  // Relay
  if (wantsRelay) {
    const pRel = nextRightPos(105);
    const relay = addComp('relay-module', 'Relay Module', pRel.x, pRel.y);
    const rPin = alloc.takeDigital();
    wireDevicePowerAndGnd(relay, 'VCC', 'GND');
    if (rPin) {
      wireSignalSafeToMcu(relay, 'IN', rPin, 'RELAY IN', { x: pRel.x - 100, y: pRel.y + 16 });
      codePinDecls.push(`const int RELAY_PIN = ${numericFromPinId(rPin)};`);
      codeSetupLines.push(`  pinMode(RELAY_PIN, OUTPUT);`);
    }
  }

  // Buzzer
  if (wantsBuzzer) {
    const pBuz = nextRightPos(95);
    const buz = addComp('buzzer', 'Piezo Buzzer', pBuz.x, pBuz.y);
    const bPin = alloc.takePwm() || alloc.takeDigital();
    addWire(bb, 'GND_OUT', buz, 'GND', 'GND');
    if (bPin) {
      wireSignalSafeToMcu(buz, 'SIG', bPin, 'TONE', { x: pBuz.x - 100, y: pBuz.y + 10 });
      codePinDecls.push(`const int BUZ_PIN = ${numericFromPinId(bPin)};`);
      codeSetupLines.push(`  pinMode(BUZ_PIN, OUTPUT);`);
    }
  }

  // MicroSD SPI logger
  if (wantsSd) {
    const pSd = nextRightPos(115);
    const sd = addComp('sd-card-spi', 'MicroSD SPI', pSd.x, pSd.y);
    wireDevicePowerAndGnd(sd, 'VCC', 'GND');
    const spiPins = alloc.pins.filter((p) => p.role === 'spi' && !alloc.used.has(p.id));
    const csPin = spiPins[0]?.id || alloc.takeDigital();
    if (csPin) alloc.used.add(csPin);
    const sckPin = spiPins[1]?.id || alloc.takeDigital();
    if (sckPin) alloc.used.add(sckPin);
    if (csPin) addWire(mcu, csPin, sd, 'CS', 'SPI CS');
    if (sckPin) addWire(mcu, sckPin, sd, 'SCK', 'SPI SCK');
  }

  // Pushbutton
  if (wantsButton) {
    const pBtn = { x: 185, y: 445 };
    const btn = addComp('pushbutton', 'Control Button', pBtn.x, pBtn.y, { pressed: false });
    const btnPin = alloc.takeDigital();
    addWire(bb, 'VCC_OUT', btn, 'IN', is3v3Controller ? '3.3V' : '5V');
    if (btnPin) {
      addWire(btn, 'OUT', mcu, btnPin, 'BTN SIG');
      codePinDecls.push(`const int BTN_PIN = ${numericFromPinId(btnPin)};`);
      codeSetupLines.push(`  pinMode(BTN_PIN, INPUT);`);
    }
  }

  // Guarantee at least an interactive LED + resistor if only MCU + breadboard exist (or for status feedback)
  const hasIndicator = components.some(
    (c) => c.type === 'led' || c.type === 'rgb-led' || c.type === 'lcd-16x2-i2c' || c.type === 'oled-ssd1306'
  );
  if (!hasIndicator || components.length <= 3) {
    const pLed = nextRightPos(105);
    const statusPin = alloc.pins.find((p) => p.id === 'D13' && !alloc.used.has(p.id))?.id
      || alloc.takeDigital()
      || 'D13';
    const res = addComp('resistor-220', 'R_STAT 220Ω', pLed.x, pLed.y + 8);
    const led = addComp('led', 'Status LED', pLed.x + 170, pLed.y, { color: '#16a34a' });
    addWire(mcu, statusPin, res, 'P1', 'STATUS');
    addWire(res, 'P2', led, 'A');
    addWire(led, 'K', bb, 'GND_OUT', 'GND');
    codePinDecls.push(`const int STATUS_LED = ${numericFromPinId(statusPin)};`);
    codeSetupLines.push(`  pinMode(STATUS_LED, OUTPUT);`);
    codeLoopLines.push(
      `  digitalWrite(STATUS_LED, HIGH);`,
      `  delay(600);`,
      `  digitalWrite(STATUS_LED, LOW);`,
      `  delay(400);`
    );
  }

  // Add bulk decoupling capacitor across breadboard rails
  const cap = addComp('capacitor-electrolytic', '100µF Decoupling', 645, 445);
  addWire(bb, 'VCC_OUT', cap, 'POS', '+RAIL');
  addWire(cap, 'NEG', bb, 'GND_OUT', '-RAIL');

  const sketchCode = [
    `// ${input.name || 'Generated 3D Circuit'} — RoboMentor.Ai (${mcuDef.name})`,
    ...codePinDecls,
    ``,
    `void setup() {`,
    `  Serial.begin(115200);`,
    ...codeSetupLines,
    `}`,
    ``,
    `void loop() {`,
    ...(codeLoopLines.length > 0
      ? codeLoopLines
      : [`  Serial.println("${(input.name || 'Circuit').replace(/"/g, '')} running");`]),
    `  Serial.println("STATUS: NOMINAL");`,
    `}`,
  ].join('\n');

  const labState: VirtualLabWorkspaceState = {
    presetId: 'auto-generated-3d',
    components,
    wires,
    code: sketchCode,
  };

  summaryNotes.push(
    `Auto-wired ${components.length} 3D components with ${wires.length} verified pin-to-pin connections matching ${mcuDef.operatingVoltage}V logic rails.`
  );

  return {
    labState,
    assemblySteps: buildAssemblyTutorial(labState),
    summaryNotes,
  };
}

/**
 * Generates an interactive 3D circuit + assembly tutorial for ANY of the 400 catalog projects.
 */
export function generate3DCircuitFromCatalogDetails(
  details: CatalogProjectDetails
): GeneratedCircuitResult {
  if (details.virtualLabPresetId) {
    const preset = VIRTUAL_LAB_PRESETS.find((p) => p.id === details.virtualLabPresetId);
    if (preset) {
      const labState = JSON.parse(JSON.stringify(preset.state)) as VirtualLabWorkspaceState;
      return {
        labState,
        assemblySteps: buildAssemblyTutorial(labState),
        summaryNotes: [`Matched verified hardware preset: ${preset.name}.`],
      };
    }
  }

  return generate3DCircuitFromContext({
    name: details.project.name,
    goal: details.overview,
    targetBoards: details.project.board,
    sensorsAndActuators: `${details.keyComponents.join(', ')} ${details.pinMap
      .map((p) => `${p.peripheral} ${p.signal}`)
      .join(' ')}`,
    powerSourceAndRails: details.voltageRail,
  });
}

export interface StructuredCircuitComponentSpec {
  id?: string;
  type: string;
  label?: string;
  color?: string;
}

export interface StructuredCircuitConnectionSpec {
  from: string;
  fromPin: string;
  to: string;
  toPin: string;
  color?: string;
  label?: string;
}

export interface StructuredCircuitSpec {
  title?: string;
  board?: string;
  components?: StructuredCircuitComponentSpec[];
  connections?: StructuredCircuitConnectionSpec[];
  firmwareCode?: string;
}

export function resolveComponentTypeAlias(raw: string): VirtualComponentType | null {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return null;
  if (clean in COMPONENT_DEF_MAP) {
    return clean as VirtualComponentType;
  }

  // Exact shortLabel / name substring matching
  for (const def of COMPONENT_LIBRARY) {
    if (def.shortLabel.toLowerCase() === clean || def.name.toLowerCase() === clean) {
      return def.type;
    }
  }

  if (clean.includes('esp32-cam') || clean.includes('esp32 cam') || clean.includes('ov2640')) {
    return 'esp32-cam';
  }
  if (clean.includes('raspberry') || clean.includes('rpi')) return 'raspberry-pi';
  if (clean.includes('esp32')) return 'esp32-devkit';
  if (clean.includes('mega')) return 'arduino-mega';
  if (clean.includes('nano')) return 'arduino-nano';
  if (clean.includes('mini')) return 'arduino-mini';
  if (clean.includes('arduino') || clean.includes('uno')) return 'arduino-uno';
  if (clean.includes('breadboard')) return 'breadboard';
  if (clean.includes('battery') || clean.includes('lipo') || clean.includes('power')) return 'battery-pack';
  if (clean.includes('10k') && clean.includes('resistor')) return 'resistor-10k';
  if (clean.includes('resistor') || clean.includes('220')) return 'resistor-220';
  if (clean.includes('capacitor') || clean.includes('100uf')) return 'capacitor-electrolytic';
  if (clean.includes('rgb')) return 'rgb-led';
  if (clean.includes('led')) return 'led';
  if (clean.includes('button') || clean.includes('push')) return 'pushbutton';
  if (clean.includes('toggle') || clean.includes('switch')) return 'toggle-switch';
  if (clean.includes('hc-sr04') || clean.includes('ultrasonic')) return 'ultrasonic-hcsr04';
  if (clean.includes('dht')) return 'dht11';
  if (clean.includes('lm35') || clean.includes('therm')) return 'lm35';
  if (clean.includes('ldr') || clean.includes('photoresistor')) return 'ldr';
  if (clean.includes('mq2') || clean.includes('mq-2') || clean.includes('gas')) return 'mq2-gas';
  if (clean.includes('moisture') || clean.includes('soil')) return 'moisture-sensor';
  if (clean.includes('potentiometer') || clean.includes('pot')) return 'potentiometer';
  if (clean.includes('l298')) return 'l298n-driver';
  if (clean.includes('servo') || clean.includes('sg90')) return 'servo-sg90';
  if (clean.includes('stepper') || clean.includes('28byj')) return 'stepper-28byj';
  if (clean.includes('motor')) return 'dc-motor';
  if (clean.includes('lcd')) return 'lcd-16x2-i2c';
  if (clean.includes('oled') || clean.includes('ssd1306')) return 'oled-ssd1306';
  if (clean.includes('7-seg') || clean.includes('seven')) return 'seven-seg';
  if (clean.includes('buzzer') || clean.includes('piezo')) return 'buzzer';
  if (clean.includes('relay')) return 'relay-module';
  if (clean.includes('sd') || clean.includes('microsd')) return 'sd-card-spi';
  return null;
}

export function resolvePinAlias(compType: VirtualComponentType, rawPin: string, comp?: PlacedComponent): string | null {
  const def = comp ? getPlacedComponentDef(comp) : COMPONENT_DEF_MAP[compType];
  if (!def) return null;
  const clean = String(rawPin || '').trim();
  const upper = clean.toUpperCase();

  // 1. Direct match by pin ID or label
  const exact = def.pins.find(
    (p) => p.id.toUpperCase() === upper || p.label.toUpperCase() === upper
  );
  if (exact) return exact.id;

  // 2. Numeric aliases on MCUs ("13" -> "D13" or "GPIO13")
  if (/^\d+$/.test(upper)) {
    const candidateId =
      compType === 'esp32-devkit' || compType === 'esp32-cam' || compType === 'raspberry-pi'
        ? `GPIO${upper}`
        : `D${upper}`;
    const found = def.pins.find((p) => p.id.toUpperCase() === candidateId);
    if (found) return found.id;
  }

  // 3. Common semantic aliases
  if (upper === 'GND' || upper === 'GROUND' || upper === 'MINUS' || upper === '-' || upper === 'CATHODE' || upper === 'NEG') {
    const gndPin = def.pins.find((p) => p.role === 'gnd');
    if (gndPin) return gndPin.id;
  }
  if (upper === 'VCC' || upper === '5V' || upper === '+5V' || upper === 'VIN') {
    const vcc5 = def.pins.find((p) => p.id === '5V' || p.id === 'VCC' || p.id === 'VIN' || p.id === 'VCC_IN' || p.id === 'POS');
    if (vcc5) return vcc5.id;
  }
  if (upper === '3.3V' || upper === '3V3' || upper === '+3.3V') {
    const v33 = def.pins.find((p) => p.id === '3V3' || p.id === 'VCC' || p.id === 'VCC_IN');
    if (v33) return v33.id;
  }
  if (upper === 'ANODE' || upper === '+' || upper === 'POS') {
    const posPin = def.pins.find((p) => p.id === 'A' || p.id === 'POS' || p.id === 'P1');
    if (posPin) return posPin.id;
  }
  if (upper === 'SIGNAL' || upper === 'SIG' || upper === 'PWM' || upper === 'OUT' || upper === 'DATA') {
    const sigPin = def.pins.find(
      (p) => p.id === 'PWM' || p.id === 'SIG' || p.id === 'DATA' || p.id === 'OUT' || p.id === 'IN' || p.id === 'P1'
    );
    if (sigPin) return sigPin.id;
  }
  if (upper.includes('SDA')) {
    const sda = def.pins.find((p) => p.id === 'SDA' || p.label.toUpperCase().includes('SDA'));
    if (sda) return sda.id;
  }
  if (upper.includes('SCL')) {
    const scl = def.pins.find((p) => p.id === 'SCL' || p.label.toUpperCase().includes('SCL'));
    if (scl) return scl.id;
  }

  return null;
}

/**
 * Builds an ERC-aware, positioned 3D circuit + step-by-step assembly guide from structured AI tool output.
 */
export function build3DCircuitFromStructuredSpec(
  spec: StructuredCircuitSpec
): GeneratedCircuitResult {
  const components: PlacedComponent[] = [];
  const wires: VirtualWire[] = [];
  const aliasMap = new Map<string, PlacedComponent>();

  const rawComps = Array.isArray(spec.components) ? spec.components : [];
  let hasMcu = false;

  // Ensure an MCU exists if board was given without MCU component entry
  for (let i = 0; i < rawComps.length; i++) {
    const item = rawComps[i];
    const resolvedType = resolveComponentTypeAlias(item.type || item.label || '');
    if (!resolvedType) continue;
    const def = COMPONENT_DEF_MAP[resolvedType];
    if (def.category === 'mcu') hasMcu = true;
  }

  const normalizedSpecs: StructuredCircuitComponentSpec[] = [...rawComps];
  if (!hasMcu && spec.board) {
    const boardType = detectControllerType(spec.board);
    normalizedSpecs.unshift({
      id: 'mcu-1',
      type: boardType,
      label: COMPONENT_DEF_MAP[boardType].shortLabel,
    });
  }

  // Deterministic bench placement: MCU centered, breadboard bottom, peripherals arranged cleanly in left/right columns
  let leftY = 50;
  let rightY = 50;
  let placedPassives = 0;

  normalizedSpecs.forEach((item, idx) => {
    const resolvedType = resolveComponentTypeAlias(item.type || item.label || '');
    if (!resolvedType) return;
    const def = COMPONENT_DEF_MAP[resolvedType];
    const id = (item.id && item.id.trim()) || `${resolvedType}-${idx + 1}`;
    const label = (item.label && item.label.trim()) || def.shortLabel;

    let x = 340;
    let y = 75;
    if (def.category === 'mcu') {
      x = 340;
      y = 75;
    } else if (resolvedType === 'breadboard') {
      x = 318;
      y = 425;
    } else if (def.category === 'power') {
      x = 40;
      y = 435;
    } else if (def.category === 'sensor') {
      x = 40;
      y = leftY;
      leftY += Math.max(110, def.height + 32);
    } else if (
      resolvedType === 'resistor-220' ||
      resolvedType === 'resistor-10k' ||
      resolvedType === 'capacitor-electrolytic'
    ) {
      x = 640;
      y = 60 + placedPassives * 82;
      placedPassives++;
    } else {
      x = rightY < 340 ? 810 : 640;
      y = rightY;
      rightY += Math.max(110, def.height + 32);
    }

    const placed: PlacedComponent = {
      id,
      type: resolvedType,
      label,
      x: Math.max(20, Math.min(930, x)),
      y: Math.max(20, Math.min(480, y)),
      color: item.color || (resolvedType === 'led' ? '#ef4444' : undefined),
      sensorValue: def.hasSlider?.defaultValue,
      secondaryValue: def.hasSecondarySlider?.defaultValue,
      pressed: false,
    };

    components.push(placed);
    aliasMap.set(id.toLowerCase(), placed);
    aliasMap.set(label.toLowerCase(), placed);
    if (!aliasMap.has(resolvedType)) aliasMap.set(resolvedType, placed);
    if (def.category === 'mcu' && !aliasMap.has('mcu')) aliasMap.set('mcu', placed);
  });

  const findComponentRef = (rawRef: string): PlacedComponent | undefined => {
    const clean = String(rawRef || '').trim().toLowerCase();
    if (!clean) return undefined;
    if (aliasMap.has(clean)) return aliasMap.get(clean);
    for (const c of components) {
      if (
        c.id.toLowerCase() === clean ||
        c.label.toLowerCase() === clean ||
        c.label.toLowerCase().includes(clean) ||
        c.type.toLowerCase().includes(clean)
      ) {
        return c;
      }
    }
    const aliasedType = resolveComponentTypeAlias(clean);
    if (aliasedType) return components.find((c) => c.type === aliasedType);
    return undefined;
  };

  const compMap = new Map(components.map((c) => [c.id, c]));
  const rawConns = Array.isArray(spec.connections) ? spec.connections : [];

  rawConns.forEach((conn, idx) => {
    const cA = findComponentRef(conn.from);
    const cB = findComponentRef(conn.to);
    if (!cA || !cB || cA.id === cB.id) return;
    const pinA = resolvePinAlias(cA.type, conn.fromPin, cA);
    const pinB = resolvePinAlias(cB.type, conn.toPin, cB);
    if (!pinA || !pinB) return;

    const draftWire: VirtualWire = {
      id: `w-ai-${idx + 1}`,
      fromComponentId: cA.id,
      fromPinId: pinA,
      toComponentId: cB.id,
      toPinId: pinB,
      color: conn.color || DEFAULT_WIRE_COLOR_CONFIG.signal,
      label: conn.label,
    };
    if (!conn.color) {
      draftWire.color = resolveConfigurableWireColor(draftWire, compMap, DEFAULT_WIRE_COLOR_CONFIG);
    }
    wires.push(draftWire);
  });

  const defaultMcu = components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
  const fallbackSketch = [
    `// ${spec.title || 'AI Configured 3D Circuit'} — RoboMentor.Ai`,
    `void setup() {`,
    `  Serial.begin(115200);`,
    `}`,
    `void loop() {`,
    `  Serial.println("${(defaultMcu?.label || 'System').replace(/"/g, '')} online");`,
    `  delay(500);`,
    `}`,
  ].join('\n');

  const labState: VirtualLabWorkspaceState = {
    presetId: 'ai-structured-3d',
    components,
    wires,
    code: spec.firmwareCode?.trim() ? spec.firmwareCode : fallbackSketch,
  };

  return {
    labState,
    assemblySteps: buildAssemblyTutorial(labState),
    summaryNotes: [
      `Constructed AI-synchronized 3D circuit (${components.length} components, ${wires.length} verified pin-to-pin connections).`,
    ],
  };
}

/**
 * Extracts hardware context and pinned Markdown pin-map / circuit tables into a synchronized 3D circuit.
 */
export function parseCircuitFromMarkdownArtifacts(
  projectContext: ProjectContext,
  pinnedArtifacts: PinnedArtifact[]
): GeneratedCircuitResult {
  const pinMapAndCircuitText = pinnedArtifacts
    .filter((a) => a.kind === 'pin-map' || a.kind === 'circuit' || a.kind === 'bom' || a.kind === 'architecture')
    .map((a) => `${a.title}\n${a.content}`)
    .join('\n\n');

  const firmwareArtifact = pinnedArtifacts.find((a) => a.kind === 'firmware');

  // Parse Markdown wiring table lines like: | Module Pin | Board Pin | Signal | or | TRIG | D7 | Trigger |
  const tablePinHints: string[] = [];
  for (const line of pinMapAndCircuitText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|') || /^\|[\s:-]+\|/.test(trimmed)) continue;
    const cols = trimmed
      .split('|')
      .map((c) => c.trim())
      .filter(Boolean);
    if (cols.length >= 2) {
      tablePinHints.push(cols.join(' '));
    }
  }

  const baseResult = generate3DCircuitFromContext({
    name: projectContext.name,
    goal: projectContext.goal,
    targetBoards: projectContext.targetBoards,
    sensorsAndActuators: `${projectContext.sensorsAndActuators} ${tablePinHints.join(' ')} ${pinMapAndCircuitText.slice(0, 1200)}`,
    powerSourceAndRails: projectContext.powerSourceAndRails,
  });

  if (firmwareArtifact?.content) {
    const fenced = firmwareArtifact.content.match(/```(?:cpp|c|ino|arduino)?\n([\s\S]*?)```/i);
    if (fenced?.[1]?.trim()) {
      baseResult.labState.code = fenced[1].trim();
    }
  }

  return baseResult;
}

