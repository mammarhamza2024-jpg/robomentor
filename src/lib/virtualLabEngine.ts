import {
  getPlacedComponentDef,
  PlacedComponent,
  VirtualLabWorkspaceState,
  VirtualWire,
} from './virtualLabLibrary';

export type CircuitIssueSeverity = 'error' | 'warning';

export interface CircuitIssue {
  id: string;
  severity: CircuitIssueSeverity;
  category:
    | 'voltage'
    | 'current'
    | 'resistor'
    | 'ground'
    | 'power'
    | 'short'
    | 'pin-safety'
    | 'gpio-conflict'
    | 'gpio-assignment'
    | 'unconnected'
    | 'mapping'
    | 'missing-component';
  title: string;
  detail: string;
  fixSuggestion: string;
  componentIds: string[];
  wireIds: string[];
  autoFixAction?: {
    type: 'insert-led-resistor' | 'connect-ground';
    targetComponentId: string;
  };
}

export interface CircuitCheckReport {
  issues: CircuitIssue[];
  estimatedCurrentMa: number;
  maxRailCurrentMa: number;
  mcuVoltage: 3.3 | 5 | null;
  passed: boolean;
}

export interface WireConnectionCheckResult {
  allowed: boolean;
  severity: 'ok' | 'warning' | 'error';
  code:
    | 'ok'
    | 'missing-pin'
    | 'same-component'
    | 'duplicate-wire'
    | 'power-gnd-short'
    | 'overvoltage-vcc'
    | 'voltage-mismatch'
    | 'direct-motor'
    | 'mcu-gpio-short'
    | 'i2c-mismatch'
    | 'analog-on-digital'
    | 'gpio-conflict'
    | 'input-only-output'
    | 'led-no-resistor'
    | 'non-pwm-servo'
    | 'strapping-pin';
  title: string;
  reason: string;
  suggestion: string;
}

const STRICTLY_3V3_MODULES = new Set([
  'oled-ssd1306',
  'sd-card-spi',
  'esp32-devkit',
  'esp32-cam',
  'raspberry-pi',
]);

const ESP32_INPUT_ONLY_PINS = new Set(['GPIO34', 'GPIO35', 'GPIO36', 'GPIO39']);
const OUTPUT_ACTUATOR_TYPES = new Set([
  'led',
  'rgb-led',
  'buzzer',
  'servo-sg90',
  'relay-module',
  'l298n-driver',
  'dc-motor',
  'stepper-28byj',
]);

/**
 * Deterministic pre-wire validation check that prevents incorrect or hazardous
 * pin-to-pin connections before a wire is added to the circuit.
 */
export function validateProposedWireConnection(
  components: PlacedComponent[],
  wires: VirtualWire[],
  fromRef: { componentId: string; pinId: string },
  toRef: { componentId: string; pinId: string }
): WireConnectionCheckResult {
  const compA = components.find((c) => c.id === fromRef.componentId);
  const compB = components.find((c) => c.id === toRef.componentId);
  const defA = compA ? getPlacedComponentDef(compA) : undefined;
  const defB = compB ? getPlacedComponentDef(compB) : undefined;
  const pinA = defA?.pins.find((p) => p.id === fromRef.pinId);
  const pinB = defB?.pins.find((p) => p.id === toRef.pinId);

  if (!compA || !compB || !defA || !defB || !pinA || !pinB) {
    return {
      allowed: false,
      severity: 'error',
      code: 'missing-pin',
      title: 'Invalid Pin Reference',
      reason: 'One or both selected component pins no longer exist in this circuit.',
      suggestion: 'Select valid pins on active components.',
    };
  }

  if (compA.id === compB.id) {
    return {
      allowed: false,
      severity: 'error',
      code: 'same-component',
      title: 'Self-Component Bridge Blocked',
      reason: `Cannot connect ${compA.label}:${pinA.label} back to ${compA.label}:${pinB.label} on the same component.`,
      suggestion: 'Wire between two separate components.',
    };
  }

  const duplicate = wires.some(
    (w) =>
      (w.fromComponentId === compA.id &&
        w.fromPinId === pinA.id &&
        w.toComponentId === compB.id &&
        w.toPinId === pinB.id) ||
      (w.fromComponentId === compB.id &&
        w.fromPinId === pinB.id &&
        w.toComponentId === compA.id &&
        w.toPinId === pinA.id)
  );
  if (duplicate) {
    return {
      allowed: false,
      severity: 'error',
      code: 'duplicate-wire',
      title: 'Duplicate Connection',
      reason: `${compA.label}:${pinA.label} is already connected to ${compB.label}:${pinB.label}.`,
      suggestion: 'Select the existing wire to highlight or remove it.',
    };
  }

  if ((pinA.role === 'power' && pinB.role === 'gnd') || (pinB.role === 'power' && pinA.role === 'gnd')) {
    return {
      allowed: false,
      severity: 'error',
      code: 'power-gnd-short',
      title: 'Direct Power-to-GND Short Blocked',
      reason: `Wiring ${compA.label}:${pinA.label} directly to ${compB.label}:${pinB.label} creates a zero-ohm short circuit across the supply rail.`,
      suggestion: 'Connect Power pins only to matching VCC inputs and GND pins only to GND.',
    };
  }

  if (
    defA.category === 'mcu' &&
    defB.category === 'mcu' &&
    pinA.role !== 'power' &&
    pinA.role !== 'gnd' &&
    pinB.role !== 'power' &&
    pinB.role !== 'gnd' &&
    pinA.role !== 'uart' &&
    pinA.role !== 'i2c' &&
    pinA.role !== 'spi'
  ) {
    return {
      allowed: false,
      severity: 'error',
      code: 'mcu-gpio-short',
      title: 'Direct MCU GPIO-to-GPIO Short Blocked',
      reason: `Directly shorting ${compA.label}:${pinA.label} to ${compB.label}:${pinB.label} risks burning out both output drivers if driven to opposite states.`,
      suggestion: 'Use a current-limiting resistor or UART/I2C/SPI bus interface.',
    };
  }

  const isAMcu = defA.category === 'mcu';
  const isBMcu = defB.category === 'mcu';
  if (isAMcu !== isBMcu) {
    const mcu = isAMcu ? compA : compB;
    const mcuDef = isAMcu ? defA : defB;
    const mcuPin = isAMcu ? pinA : pinB;
    const dev = isAMcu ? compB : compA;
    const devDef = isAMcu ? defB : defA;
    const devPin = isAMcu ? pinB : pinA;

    const devStrictly3v3 =
      STRICTLY_3V3_MODULES.has(dev.type) || (dev.type === 'custom-module' && devDef.operatingVoltage === 3.3);
    if (devStrictly3v3 && devPin.role === 'power' && (mcuPin.id === '5V' || mcuPin.id === 'VIN')) {
      return {
        allowed: false,
        severity: 'error',
        code: 'overvoltage-vcc',
        title: 'Overvoltage Protection: 5V Supply → 3.3V Device',
        reason: `${dev.label}:${devPin.label} is strictly rated for 3.3V and would be permanently damaged by ${mcu.label}:${mcuPin.label} (${mcuPin.voltage ?? 5}V).`,
        suggestion: `Connect ${dev.label}:${devPin.label} to ${mcu.label}:3V3 instead.`,
      };
    }

    if ((dev.type === 'dc-motor' || dev.type === 'stepper-28byj') && mcuPin.role !== 'gnd') {
      return {
        allowed: false,
        severity: 'error',
        code: 'direct-motor',
        title: 'Direct Motor Drive Blocked (Overcurrent)',
        reason: `${dev.label} draws up to ${devDef.maxCurrentMa} mA plus inductive spikes, far exceeding the ~20–40 mA GPIO limit on ${mcu.label}:${mcuPin.label}.`,
        suggestion: 'Insert an L298N H-Bridge Driver or MOSFET stage and drive its control pins from the MCU.',
      };
    }

    if (
      (mcu.type === 'esp32-devkit' || mcu.type === 'esp32-cam' || mcu.type === 'raspberry-pi') &&
      mcuPin.role !== 'power' &&
      mcuPin.role !== 'gnd' &&
      devDef.operatingVoltage === 5 &&
      dev.type !== 'resistor-220' &&
      dev.type !== 'resistor-10k' &&
      dev.type !== 'capacitor-electrolytic' &&
      dev.type !== 'breadboard' &&
      dev.type !== 'battery-pack' &&
      dev.type !== 'led' &&
      dev.type !== 'pushbutton' &&
      dev.type !== 'toggle-switch' &&
      (devPin.voltage === 5 || devPin.role === 'digital' || devPin.role === 'analog' || devPin.role === 'i2c')
    ) {
      return {
        allowed: false,
        severity: 'error',
        code: 'voltage-mismatch',
        title: '5V → 3.3V Logic Mismatch Blocked',
        reason: `${dev.label}:${devPin.label} uses 5V logic, while ${mcu.label}:${mcuPin.label} is strictly 3.3V and NOT 5V-tolerant.`,
        suggestion: 'Use a bidirectional logic-level shifter or voltage divider resistor before connecting.',
      };
    }

    if (
      mcuDef.operatingVoltage === 5 &&
      dev.type === 'custom-module' &&
      devDef.operatingVoltage === 3.3 &&
      devPin.role !== 'power' &&
      devPin.role !== 'gnd' &&
      mcuPin.role !== 'power' &&
      mcuPin.role !== 'gnd'
    ) {
      return {
        allowed: false,
        severity: 'error',
        code: 'voltage-mismatch',
        title: '5V → 3.3V Module Signal Mismatch Blocked',
        reason: `${mcu.label}:${mcuPin.label} outputs 5V logic into ${dev.label}:${devPin.label} (3.3V max).`,
        suggestion: 'Use a 5V ↔ 3.3V logic-level shifter or voltage divider.',
      };
    }

    if (
      (mcu.type === 'esp32-devkit' || mcu.type === 'esp32-cam') &&
      ESP32_INPUT_ONLY_PINS.has(mcuPin.id.toUpperCase()) &&
      OUTPUT_ACTUATOR_TYPES.has(dev.type) &&
      devPin.role !== 'power' &&
      devPin.role !== 'gnd'
    ) {
      return {
        allowed: false,
        severity: 'error',
        code: 'input-only-output',
        title: `Input-Only Pin Blocked (${mcuPin.label})`,
        reason: `${mcu.label}:${mcuPin.label} is an input-only pin without output drivers and cannot control ${dev.label}:${devPin.label}.`,
        suggestion: 'Select an output-capable GPIO pin such as GPIO4, GPIO18, GPIO19, or GPIO25.',
      };
    }

    const mcuHasI2c = mcuDef.pins.some((p) => p.role === 'i2c');
    if ((dev.type === 'lcd-16x2-i2c' || dev.type === 'oled-ssd1306') && devPin.role === 'i2c' && mcuHasI2c) {
      if (mcuPin.role !== 'i2c') {
        return {
          allowed: false,
          severity: 'error',
          code: 'i2c-mismatch',
          title: 'Invalid I2C Pin Assignment',
          reason: `${dev.label}:${devPin.label} requires a hardware I2C pin, but ${mcu.label}:${mcuPin.label} does not carry hardware I2C.`,
          suggestion:
            mcu.type === 'esp32-devkit'
              ? 'Connect SDA → GPIO21 and SCL → GPIO22.'
              : mcu.type === 'arduino-mega'
              ? 'Connect SDA → D20 and SCL → D21.'
              : 'Connect SDA → A4 and SCL → A5.',
        };
      }
      const devIsSda = devPin.id.includes('SDA');
      const mcuIsScl = mcuPin.id.includes('SCL') || mcuPin.label.includes('SCL');
      const mcuIsSda = mcuPin.id.includes('SDA') || mcuPin.label.includes('SDA');
      if ((devIsSda && mcuIsScl) || (!devIsSda && mcuIsSda)) {
        return {
          allowed: false,
          severity: 'error',
          code: 'i2c-mismatch',
          title: 'Swapped I2C Bus Lines Blocked',
          reason: `Cannot connect ${dev.label}:${devPin.label} onto ${mcu.label}:${mcuPin.label} — SDA must match SDA and SCL must match SCL.`,
          suggestion: 'Connect SDA to SDA and SCL to SCL.',
        };
      }
    }

    const mcuHasAnalog = mcuDef.pins.some((p) => p.role === 'analog');
    if (
      devPin.role === 'analog' &&
      mcuHasAnalog &&
      mcuPin.role !== 'analog' &&
      mcuPin.role !== 'power' &&
      mcuPin.role !== 'gnd' &&
      !/^A\d+$/i.test(mcuPin.id)
    ) {
      return {
        allowed: false,
        severity: 'error',
        code: 'analog-on-digital',
        title: 'Analog Signal on Digital Pin Blocked',
        reason: `${dev.label}:${devPin.label} outputs a continuous analog voltage, but ${mcu.label}:${mcuPin.label} has no ADC converter.`,
        suggestion: 'Connect to an analog ADC pin (e.g., A0–A5 on Arduino or GPIO32–35 on ESP32).',
      };
    }

    if (mcuPin.role !== 'power' && mcuPin.role !== 'gnd' && mcuPin.role !== 'i2c') {
      const existingOnPin = wires.find(
        (w) =>
          (w.fromComponentId === mcu.id && w.fromPinId === mcuPin.id) ||
          (w.toComponentId === mcu.id && w.toPinId === mcuPin.id)
      );
      if (existingOnPin) {
        return {
          allowed: false,
          severity: 'error',
          code: 'gpio-conflict',
          title: `GPIO Conflict on ${mcu.label}:${mcuPin.label}`,
          reason: `${mcu.label}:${mcuPin.label} is already assigned to another signal wire. Sharing a GPIO output causes bus contention.`,
          suggestion: 'Pick an unused digital/PWM/analog pin on the microcontroller.',
        };
      }
    }

    if (dev.type === 'led' && devPin.id === 'A' && mcuPin.role !== 'gnd') {
      return {
        allowed: true,
        severity: 'warning',
        code: 'led-no-resistor',
        title: 'LED Connected Without Series Resistor',
        reason: `${dev.label} anode connected directly to ${mcu.label}:${mcuPin.label} without a 220Ω resistor may overdraw current.`,
        suggestion: 'Route GPIO → 220Ω Resistor → LED Anode, or use AI Auto Fix.',
      };
    }

    const isAvrBoard =
      mcu.type === 'arduino-uno' ||
      mcu.type === 'arduino-nano' ||
      mcu.type === 'arduino-mini' ||
      mcu.type === 'arduino-mega';
    if (isAvrBoard && dev.type === 'servo-sg90' && devPin.id === 'PWM' && mcuPin.role !== 'pwm') {
      return {
        allowed: true,
        severity: 'warning',
        code: 'non-pwm-servo',
        title: 'Non-PWM Pin Selected for Servo',
        reason: `${mcu.label}:${mcuPin.label} is not a hardware Timer PWM (~) pin.`,
        suggestion: 'Prefer D3, D5, D6, D9, D10, or D11 for stable servo timing.',
      };
    }

    if (mcu.type === 'esp32-devkit' && mcuPin.id === 'GPIO12') {
      return {
        allowed: true,
        severity: 'warning',
        code: 'strapping-pin',
        title: 'ESP32 Boot Strapping Pin (GPIO12)',
        reason: 'Pulling GPIO12 HIGH during boot can prevent flash startup.',
        suggestion: 'Prefer GPIO4, GPIO18, GPIO19, or GPIO25.',
      };
    }
  }

  return {
    allowed: true,
    severity: 'ok',
    code: 'ok',
    title: 'Valid Electrical Connection',
    reason: `${compA.label}:${pinA.label} ↔ ${compB.label}:${pinB.label} passes electrical rules.`,
    suggestion: '',
  };
}

export interface IntelHexParseResult {
  valid: boolean;
  byteCount: number;
  recordCount: number;
  errors: string[];
  summary: string;
}

export interface ComponentRuntimeState {
  powered: boolean;
  grounded: boolean;
  ledBrightness: number; // 0..1
  rgb: [number, number, number]; // 0..255
  motorDirection: 'FWD' | 'REV' | 'STOP';
  motorSpeedPct: number; // 0..100
  servoAngle: number; // 0..180
  stepperAngle: number; // 0..360
  buzzerActive: boolean;
  buzzerHz: number;
  relayClosed: boolean;
  displayLines: string[];
  sevenSegChar: string;
  faultFlag?: string;
}

export interface PinRuntimeTelemetry {
  pinKey: string; // `${componentId}:${pinId}`
  label: string;
  mode: 'INPUT' | 'OUTPUT' | 'PWM' | 'ANALOG' | 'POWER' | 'GND' | 'BUS';
  digitalHigh: boolean;
  pwmDutyPct: number;
  voltage: number;
}

export interface SimulationTickOutput {
  tick: number;
  componentStates: Record<string, ComponentRuntimeState>;
  pinTelemetry: PinRuntimeTelemetry[];
  serialLogs: string[];
  totalDrawMa: number;
}

function pinRefMatches(wire: VirtualWire, compId: string, pinId: string): { otherCompId: string; otherPinId: string } | null {
  if (wire.fromComponentId === compId && wire.fromPinId === pinId) {
    return { otherCompId: wire.toComponentId, otherPinId: wire.toPinId };
  }
  if (wire.toComponentId === compId && wire.toPinId === pinId) {
    return { otherCompId: wire.fromComponentId, otherPinId: wire.fromPinId };
  }
  return null;
}

function getAllConnectedNeighbors(
  wires: VirtualWire[],
  compId: string,
  pinId?: string
): Array<{ compId: string; pinId: string; wireId: string; localPinId: string }> {
  const out: Array<{ compId: string; pinId: string; wireId: string; localPinId: string }> = [];
  for (const w of wires) {
    if (w.fromComponentId === compId && (!pinId || w.fromPinId === pinId)) {
      out.push({ compId: w.toComponentId, pinId: w.toPinId, wireId: w.id, localPinId: w.fromPinId });
    } else if (w.toComponentId === compId && (!pinId || w.toPinId === pinId)) {
      out.push({ compId: w.fromComponentId, pinId: w.fromPinId, wireId: w.id, localPinId: w.toPinId });
    }
  }
  return out;
}

/**
 * Traverses passive series resistors and switches to find connected signal/power nodes.
 */
function traceConnectedPin(
  components: PlacedComponent[],
  wires: VirtualWire[],
  startCompId: string,
  startPinId: string
): {
  nodes: Array<{ comp: PlacedComponent; pinId: string }>;
  passedThroughResistor: boolean;
  passedThroughDriver: boolean;
} {
  const compMap = new Map(components.map((c) => [c.id, c]));
  const visited = new Set<string>([`${startCompId}:${startPinId}`]);
  const queue: Array<{ compId: string; pinId: string }> = [{ compId: startCompId, pinId: startPinId }];
  const nodes: Array<{ comp: PlacedComponent; pinId: string }> = [];
  let passedThroughResistor = false;
  let passedThroughDriver = false;

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const edge of getAllConnectedNeighbors(wires, curr.compId, curr.pinId)) {
      const targetComp = compMap.get(edge.compId);
      if (!targetComp) continue;
      const key = `${edge.compId}:${edge.pinId}`;
      if (visited.has(key)) continue;
      visited.add(key);

      nodes.push({ comp: targetComp, pinId: edge.pinId });

      if (targetComp.type === 'resistor-220' || targetComp.type === 'resistor-10k') {
        passedThroughResistor = true;
        const otherPin = edge.pinId === 'P1' ? 'P2' : 'P1';
        const otherKey = `${targetComp.id}:${otherPin}`;
        if (!visited.has(otherKey)) {
          visited.add(otherKey);
          queue.push({ compId: targetComp.id, pinId: otherPin });
        }
      } else if (targetComp.type === 'breadboard') {
        const railMate =
          edge.pinId === 'VCC_IN'
            ? 'VCC_OUT'
            : edge.pinId === 'VCC_OUT'
            ? 'VCC_IN'
            : edge.pinId === 'GND_IN'
            ? 'GND_OUT'
            : edge.pinId === 'GND_OUT'
            ? 'GND_IN'
            : null;
        if (railMate) {
          const otherKey = `${targetComp.id}:${railMate}`;
          if (!visited.has(otherKey)) {
            visited.add(otherKey);
            queue.push({ compId: targetComp.id, pinId: railMate });
          }
        }
      } else if (targetComp.type === 'l298n-driver') {
        passedThroughDriver = true;
      } else if (targetComp.type === 'pushbutton' || targetComp.type === 'toggle-switch') {
        if (targetComp.pressed) {
          const def = getPlacedComponentDef(targetComp);
          const otherPin = def?.pins.find((p) => p.id !== edge.pinId);
          if (otherPin) {
            const otherKey = `${targetComp.id}:${otherPin.id}`;
            if (!visited.has(otherKey)) {
              visited.add(otherKey);
              queue.push({ compId: targetComp.id, pinId: otherPin.id });
            }
          }
        }
      }
    }
  }

  return { nodes, passedThroughResistor, passedThroughDriver };
}

function normalizePinIdentifier(rawPin: string, mcuType?: string): string {
  const clean = rawPin.trim().toUpperCase();
  if (/^A\d+$/.test(clean) || /^D\d+$/.test(clean) || /^GPIO\d+$/.test(clean)) {
    return clean;
  }
  const numMatch = clean.match(/^\d+$/);
  if (numMatch) {
    if (mcuType === 'esp32-devkit' || mcuType === 'esp32-cam' || mcuType === 'raspberry-pi') {
      return `GPIO${clean}`;
    }
    return `D${clean}`;
  }
  return clean;
}

/**
 * Runs deterministic Electrical Rules Check (ERC) for 5V/3.3V logic mismatches,
 * missing current-limiting resistors, direct-driven motor overcurrent, missing grounds,
 * power shorts, and ESP32 strapping/input-only pin conflicts.
 */
export function runCircuitDiagnostics(
  components: PlacedComponent[],
  wires: VirtualWire[],
  code = ''
): CircuitCheckReport {
  const issues: CircuitIssue[] = [];
  const compMap = new Map(components.map((c) => [c.id, c]));
  const mcus = components.filter((c) => getPlacedComponentDef(c)?.category === 'mcu');
  const primaryMcu = mcus[0];
  const mcuDef = primaryMcu ? getPlacedComponentDef(primaryMcu) : undefined;

  let estimatedCurrentMa = primaryMcu ? 45 : 0;

  // 1. Direct & breadboard-through Power-to-GND short circuit + MCU pin-to-pin short detection
  const seenShortWireIds = new Set<string>();
  for (const w of wires) {
    const a = compMap.get(w.fromComponentId);
    const b = compMap.get(w.toComponentId);
    if (!a || !b) continue;
    const defA = getPlacedComponentDef(a);
    const defB = getPlacedComponentDef(b);
    const pinA = defA?.pins.find((p) => p.id === w.fromPinId);
    const pinB = defB?.pins.find((p) => p.id === w.toPinId);
    if (!pinA || !pinB) continue;

    if ((pinA.role === 'power' && pinB.role === 'gnd') || (pinB.role === 'power' && pinA.role === 'gnd')) {
      seenShortWireIds.add(w.id);
      issues.push({
        id: `short-${w.id}`,
        severity: 'error',
        category: 'short',
        title: `Direct Power-to-Ground Short (${a.label}:${pinA.label} → ${b.label}:${pinB.label})`,
        detail: 'Connecting a supply rail directly to GND creates a zero-ohm short circuit that trips USB overcurrent protection or damages the regulator.',
        fixSuggestion: 'Remove this wire or insert a resistive load / proper component pins.',
        componentIds: [a.id, b.id],
        wireIds: [w.id],
      });
    } else if (
      defA?.category === 'mcu' &&
      defB?.category === 'mcu' &&
      pinA.role !== 'power' &&
      pinA.role !== 'gnd' &&
      pinB.role !== 'power' &&
      pinB.role !== 'gnd' &&
      pinA.role !== 'uart' &&
      pinA.role !== 'i2c' &&
      pinA.role !== 'spi'
    ) {
      seenShortWireIds.add(w.id);
      issues.push({
        id: `short-mcu-io-${w.id}`,
        severity: 'error',
        category: 'short',
        title: `GPIO Output-to-Output Short (${a.label}:${pinA.label} → ${b.label}:${pinB.label})`,
        detail: 'Two microcontroller GPIO pins are shorted together directly without a current-limiting resistor, risking pin driver damage if driven to opposite logic levels.',
        fixSuggestion: 'Remove the direct GPIO bridge or place a series resistor between nodes.',
        componentIds: [a.id, b.id],
        wireIds: [w.id],
      });
    }
  }

  // Indirect Power-to-GND short via breadboard rails / closed switches without resistive load
  for (const mcu of mcus) {
    const def = getPlacedComponentDef(mcu);
    if (!def) continue;
    for (const pwrPin of def.pins.filter((p) => p.role === 'power')) {
      const trace = traceConnectedPin(components, wires, mcu.id, pwrPin.id);
      if (trace.passedThroughResistor) continue;
      const shortedGndNode = trace.nodes.find((n) => {
        if (n.comp.id !== mcu.id && n.comp.type !== 'battery-pack') return false;
        const nPin = getPlacedComponentDef(n.comp)?.pins.find((p) => p.id === n.pinId);
        return nPin?.role === 'gnd';
      });
      if (shortedGndNode) {
        const directAlready = wires.some(
          (w) =>
            seenShortWireIds.has(w.id) &&
            ((w.fromComponentId === mcu.id && w.fromPinId === pwrPin.id) ||
              (w.toComponentId === mcu.id && w.toPinId === pwrPin.id))
        );
        if (!directAlready) {
          issues.push({
            id: `short-rail-${mcu.id}-${pwrPin.id}`,
            severity: 'error',
            category: 'short',
            title: `Power Rail Shorted to Ground (${mcu.label}:${pwrPin.label} → ${shortedGndNode.comp.label}:${shortedGndNode.pinId})`,
            detail: 'The supply rail traces directly back to a Ground pin across a breadboard rail or closed switch without passing through a load.',
            fixSuggestion: 'Disconnect the shorted rail jumper wire and separate +VCC and -GND rails.',
            componentIds: [mcu.id, shortedGndNode.comp.id],
            wireIds: [],
          });
        }
      }
    }
  }

  // 2. Per-component checks
  for (const comp of components) {
    const def = getPlacedComponentDef(comp);
    if (!def || def.category === 'mcu') continue;

    const compWires = wires.filter(
      (w) => w.fromComponentId === comp.id || w.toComponentId === comp.id
    );
    if (
      compWires.length > 0 &&
      comp.type !== 'breadboard' &&
      comp.type !== 'battery-pack'
    ) {
      estimatedCurrentMa += def.maxCurrentMa;
    }

    // Check missing GND on multi-pin active devices
    const gndPin = def.pins.find((p) => p.role === 'gnd');
    if (gndPin && compWires.length > 0) {
      const gndConnected = compWires.some(
        (w) =>
          (w.fromComponentId === comp.id && w.fromPinId === gndPin.id) ||
          (w.toComponentId === comp.id && w.toPinId === gndPin.id) ||
          (comp.type === 'breadboard' &&
            ((w.fromComponentId === comp.id && w.fromPinId.startsWith('GND')) ||
              (w.toComponentId === comp.id && w.toPinId.startsWith('GND'))))
      );
      if (
        !gndConnected &&
        comp.type !== 'resistor-220' &&
        comp.type !== 'resistor-10k' &&
        comp.type !== 'capacitor-electrolytic' &&
        comp.type !== 'breadboard'
      ) {
        issues.push({
          id: `missing-gnd-${comp.id}`,
          severity: 'error',
          category: 'ground',
          title: `Missing Ground Reference on ${comp.label}`,
          detail: `${comp.label} has active signal/power connections but its ${gndPin.label} pin is floating.`,
          fixSuggestion: `Wire ${comp.label}:${gndPin.label} to the controller GND pin to complete the return path.`,
          componentIds: [comp.id],
          wireIds: [],
          autoFixAction: primaryMcu
            ? { type: 'connect-ground', targetComponentId: comp.id }
            : undefined,
        });
      } else if (comp.type === 'battery-pack' && primaryMcu && mcuDef) {
        // Verify battery-pack GND shares common ground with primary MCU (directly or via breadboard/driver)
        const mcuGndIds = new Set(mcuDef.pins.filter((p) => p.role === 'gnd').map((p) => `${primaryMcu.id}:${p.id}`));
        const visitedGnd = new Set<string>([`${comp.id}:${gndPin.id}`]);
        const gndQueue: Array<{ compId: string; pinId: string }> = [{ compId: comp.id, pinId: gndPin.id }];
        let sharesCommonGround = false;

        while (gndQueue.length > 0) {
          const curr = gndQueue.shift()!;
          if (mcuGndIds.has(`${curr.compId}:${curr.pinId}`)) {
            sharesCommonGround = true;
            break;
          }
          for (const edge of getAllConnectedNeighbors(wires, curr.compId, curr.pinId)) {
            const target = compMap.get(edge.compId);
            const targetDef = target ? getPlacedComponentDef(target) : undefined;
            const targetPin = targetDef?.pins.find((p) => p.id === edge.pinId);
            if (!target || !targetPin || targetPin.role !== 'gnd') continue;
            const key = `${target.id}:${targetPin.id}`;
            if (!visitedGnd.has(key)) {
              visitedGnd.add(key);
              gndQueue.push({ compId: target.id, pinId: targetPin.id });
            }
            if (target.type === 'breadboard') {
              const mate = edge.pinId === 'GND_IN' ? 'GND_OUT' : edge.pinId === 'GND_OUT' ? 'GND_IN' : null;
              if (mate && !visitedGnd.has(`${target.id}:${mate}`)) {
                visitedGnd.add(`${target.id}:${mate}`);
                gndQueue.push({ compId: target.id, pinId: mate });
              }
            }
          }
        }

        if (!sharesCommonGround) {
          issues.push({
            id: `missing-common-gnd-${comp.id}`,
            severity: 'error',
            category: 'ground',
            title: `Missing Common Ground Between ${comp.label} and ${primaryMcu.label}`,
            detail: `${comp.label} supplies external power without a common ground return to ${primaryMcu.label}, leaving motor/driver logic references floating.`,
            fixSuggestion: `Connect ${comp.label}:GND to ${primaryMcu.label} GND (or shared breadboard -RAIL).`,
            componentIds: [comp.id, primaryMcu.id],
            wireIds: [],
            autoFixAction: { type: 'connect-ground', targetComponentId: comp.id },
          });
        }
      }
    }

    // Check missing VCC / Power supply on active powered peripherals
    const powerPin = def.pins.find((p) => p.role === 'power');
    if (
      powerPin &&
      compWires.length > 0 &&
      comp.type !== 'resistor-220' &&
      comp.type !== 'resistor-10k' &&
      comp.type !== 'capacitor-electrolytic' &&
      comp.type !== 'breadboard' &&
      comp.type !== 'battery-pack' &&
      comp.type !== 'led' &&
      comp.type !== 'rgb-led' &&
      comp.type !== 'buzzer' &&
      comp.type !== 'seven-seg' &&
      comp.type !== 'dc-motor' &&
      comp.type !== 'pushbutton' &&
      comp.type !== 'toggle-switch'
    ) {
      const powerConnected = compWires.some(
        (w) =>
          (w.fromComponentId === comp.id && w.fromPinId === powerPin.id) ||
          (w.toComponentId === comp.id && w.toPinId === powerPin.id)
      );
      if (!powerConnected) {
        issues.push({
          id: `missing-power-${comp.id}`,
          severity: 'error',
          category: 'power',
          title: `Missing Power Supply Connection on ${comp.label}`,
          detail: `${comp.label} has signal/ground wiring but its ${powerPin.label} supply pin is unconnected, so the module will remain unpowered.`,
          fixSuggestion: `Connect ${comp.label}:${powerPin.label} to a matching ${def.operatingVoltage}V supply rail.`,
          componentIds: [comp.id],
          wireIds: [],
        });
      }
    }

    // Check incorrect resistor placement (shunt across Power & GND or shorted pins)
    if (comp.type === 'resistor-220' || comp.type === 'resistor-10k') {
      const p1Neighbors = getAllConnectedNeighbors(wires, comp.id, 'P1');
      const p2Neighbors = getAllConnectedNeighbors(wires, comp.id, 'P2');
      const p1IsSameAsP2 = p1Neighbors.some((n1) =>
        p2Neighbors.some((n2) => n1.compId === n2.compId && n1.pinId === n2.pinId)
      );
      if (p1IsSameAsP2) {
        issues.push({
          id: `resistor-shorted-${comp.id}`,
          severity: 'error',
          category: 'resistor',
          title: `Incorrect Resistor Placement: Shorted Terminals on ${comp.label}`,
          detail: `Both ends of ${comp.label} connect to the exact same node, bypassing its resistance.`,
          fixSuggestion: `Place ${comp.label} in series between the signal source (P1) and load (P2).`,
          componentIds: [comp.id],
          wireIds: compWires.map((w) => w.id),
        });
      } else if (p1Neighbors.length > 0 && p2Neighbors.length > 0) {
        const roleOf = (n: { compId: string; pinId: string }) => {
          const c = compMap.get(n.compId);
          return c ? getPlacedComponentDef(c)?.pins.find((p) => p.id === n.pinId)?.role : undefined;
        };
        const p1Roles = p1Neighbors.map(roleOf);
        const p2Roles = p2Neighbors.map(roleOf);
        const purelyPowerToGnd =
          ((p1Roles.every((r) => r === 'power') && p2Roles.every((r) => r === 'gnd')) ||
            (p2Roles.every((r) => r === 'power') && p1Roles.every((r) => r === 'gnd')));
        if (purelyPowerToGnd) {
          issues.push({
            id: `resistor-shunt-${comp.id}`,
            severity: 'warning',
            category: 'resistor',
            title: `Incorrect Resistor Placement: Shunt Across Power & GND (${comp.label})`,
            detail: `${comp.label} is wired directly across VCC and GND instead of in series with an LED, button, or sensor signal.`,
            fixSuggestion: `Move ${comp.label} in series with the LED anode or signal line that requires current limiting.`,
            componentIds: [comp.id],
            wireIds: compWires.map((w) => w.id),
          });
        }
      }
    }

    // Check LED missing current-limiting resistor
    if (comp.type === 'led') {
      const anodeTrace = traceConnectedPin(components, wires, comp.id, 'A');
      const connectedToSource = anodeTrace.nodes.some((n) => {
        const nDef = getPlacedComponentDef(n.comp);
        return nDef?.category === 'mcu' || n.comp.type === 'pushbutton' || n.comp.type === 'toggle-switch';
      });
      if (connectedToSource && !anodeTrace.passedThroughResistor) {
        const directWire = compWires.find(
          (w) =>
            (w.fromComponentId === comp.id && w.fromPinId === 'A') ||
            (w.toComponentId === comp.id && w.toPinId === 'A')
        );
        issues.push({
          id: `led-no-resistor-${comp.id}`,
          severity: 'error',
          category: 'resistor',
          title: `Missing Current-Limiting Resistor on ${comp.label}`,
          detail: `${comp.label} anode is wired directly to a 3.3V/5V GPIO output without a series resistor. Forward current can exceed 40 mA and burn out the LED or MCU pin.`,
          fixSuggestion: 'Insert a 220Ω resistor in series with the LED anode (GPIO → 220Ω → LED A).',
          componentIds: [comp.id],
          wireIds: directWire ? [directWire.id] : [],
          autoFixAction: { type: 'insert-led-resistor', targetComponentId: comp.id },
        });
      }
    }

    // Check RGB LED channels missing series resistors
    if (comp.type === 'rgb-led') {
      for (const ch of ['R', 'G', 'B'] as const) {
        const chTrace = traceConnectedPin(components, wires, comp.id, ch);
        const driven = chTrace.nodes.some((n) => getPlacedComponentDef(n.comp)?.category === 'mcu');
        if (driven && !chTrace.passedThroughResistor) {
          const directWire = compWires.find(
            (w) =>
              (w.fromComponentId === comp.id && w.fromPinId === ch) ||
              (w.toComponentId === comp.id && w.toPinId === ch)
          );
          issues.push({
            id: `rgb-no-resistor-${comp.id}-${ch}`,
            severity: 'error',
            category: 'resistor',
            title: `Missing Current-Limiting Resistor on ${comp.label} (${ch} Channel)`,
            detail: `RGB channel ${ch} is wired directly to an MCU GPIO without a 220Ω series resistor.`,
            fixSuggestion: `Insert a 220Ω series resistor on channel ${ch} before connecting to ${comp.label}.`,
            componentIds: [comp.id],
            wireIds: directWire ? [directWire.id] : [],
          });
        }
      }
    }

    // Check DC motor or stepper wired directly to MCU pin without driver
    if (comp.type === 'dc-motor' || comp.type === 'stepper-28byj') {
      for (const w of compWires) {
        const otherId = w.fromComponentId === comp.id ? w.toComponentId : w.fromComponentId;
        const other = compMap.get(otherId);
        if (!other) continue;
        const otherDef = getPlacedComponentDef(other);
        const otherPinId = w.fromComponentId === comp.id ? w.toPinId : w.fromPinId;
        const otherPin = otherDef?.pins.find((p) => p.id === otherPinId);
        if (otherDef?.category === 'mcu' && otherPin && otherPin.role !== 'gnd') {
          issues.push({
            id: `motor-direct-${w.id}`,
            severity: 'error',
            category: 'current',
            title: `Overcurrent Hazard: ${comp.label} Driven Directly by ${other.label} (${otherPin.label})`,
            detail: `${comp.label} draws up to ${def.maxCurrentMa} mA plus inductive back-EMF spikes, far exceeding the ~20–40 mA MCU GPIO limit.`,
            fixSuggestion: 'Route motor control through an L298N H-bridge driver or MOSFET stage with a flyback diode.',
            componentIds: [comp.id, other.id],
            wireIds: [w.id],
          });
        }
      }
    }

    // Check 3.3V-only modules wired to 5V / VIN on ANY controller
    const strictly3v3Module =
      comp.type === 'oled-ssd1306' ||
      comp.type === 'sd-card-spi' ||
      comp.type === 'esp32-devkit' ||
      comp.type === 'esp32-cam' ||
      comp.type === 'raspberry-pi' ||
      (comp.type === 'custom-module' && def.operatingVoltage === 3.3);

    if (primaryMcu && strictly3v3Module) {
      for (const w of compWires) {
        const otherId = w.fromComponentId === comp.id ? w.toComponentId : w.fromComponentId;
        if (otherId !== primaryMcu.id) continue;
        const localPinId = w.fromComponentId === comp.id ? w.fromPinId : w.toPinId;
        const mcuPinId = w.fromComponentId === comp.id ? w.toPinId : w.fromPinId;
        const localPin = def.pins.find((p) => p.id === localPinId);
        const mcuPin = mcuDef?.pins.find((p) => p.id === mcuPinId);
        if (localPin?.role === 'power' && (mcuPin?.id === 'VIN' || mcuPin?.id === '5V')) {
          issues.push({
            id: `overvoltage-vcc-${w.id}`,
            severity: 'error',
            category: 'voltage',
            title: `Overvoltage on ${comp.label}: Wired 3.3V Device to ${mcuPin.label}`,
            detail: `${comp.label} is rated for 3.3V supply and can be permanently damaged by 5V from ${mcuPin.label}.`,
            fixSuggestion: `Move the VCC wire from ${primaryMcu.label}:${mcuPin.label} to ${primaryMcu.label}:3V3.`,
            componentIds: [comp.id, primaryMcu.id],
            wireIds: [w.id],
          });
        }
      }
    }

    // Check 5V vs 3.3V signal compatibility with 3.3V controllers (ESP32, ESP32-CAM, Raspberry Pi)
    if (
      primaryMcu &&
      (primaryMcu.type === 'esp32-devkit' ||
        primaryMcu.type === 'esp32-cam' ||
        primaryMcu.type === 'raspberry-pi')
    ) {
      for (const w of compWires) {
        const otherId = w.fromComponentId === comp.id ? w.toComponentId : w.fromComponentId;
        if (otherId !== primaryMcu.id) continue;
        const localPinId = w.fromComponentId === comp.id ? w.fromPinId : w.toPinId;
        const mcuPinId = w.fromComponentId === comp.id ? w.toPinId : w.fromPinId;
        const localPin = def.pins.find((p) => p.id === localPinId);
        const mcuPin = mcuDef?.pins.find((p) => p.id === mcuPinId);

        if (
          localPin &&
          mcuPin &&
          mcuPin.role !== 'power' &&
          mcuPin.role !== 'gnd' &&
          (localPin.voltage === 5 || def.operatingVoltage === 5) &&
          comp.type !== 'resistor-220' &&
          comp.type !== 'resistor-10k' &&
          comp.type !== 'capacitor-electrolytic' &&
          comp.type !== 'breadboard' &&
          comp.type !== 'battery-pack' &&
          comp.type !== 'led' &&
          comp.type !== 'pushbutton' &&
          comp.type !== 'toggle-switch'
        ) {
          if (def.operatingVoltage === 5) {
            issues.push({
              id: `voltage-mismatch-${w.id}`,
              severity: 'error',
              category: 'voltage',
              title: `5V → 3.3V Logic Level Mismatch (${comp.label}:${localPin.label} → ${primaryMcu.label}:${mcuPin.label})`,
              detail: `${comp.label} operates at 5V logic, while ${primaryMcu.label} ${mcuPin.label} is strictly 3.3V and NOT 5V-tolerant.`,
              fixSuggestion: 'Add a 1kΩ/2kΩ voltage divider on sensor outputs (like HC-SR04 ECHO) or use a bidirectional logic-level shifter.',
              componentIds: [comp.id, primaryMcu.id],
              wireIds: [w.id],
            });
          }
        }
      }
    }

    // Check 5V controller driving 3.3V custom-module signal pins directly
    if (
      primaryMcu &&
      mcuDef?.operatingVoltage === 5 &&
      comp.type === 'custom-module' &&
      def.operatingVoltage === 3.3
    ) {
      for (const w of compWires) {
        const otherId = w.fromComponentId === comp.id ? w.toComponentId : w.fromComponentId;
        if (otherId !== primaryMcu.id) continue;
        const localPinId = w.fromComponentId === comp.id ? w.fromPinId : w.toPinId;
        const mcuPinId = w.fromComponentId === comp.id ? w.toPinId : w.fromPinId;
        const localPin = def.pins.find((p) => p.id === localPinId);
        const mcuPin = mcuDef.pins.find((p) => p.id === mcuPinId);

        if (
          localPin &&
          mcuPin &&
          localPin.role !== 'power' &&
          localPin.role !== 'gnd' &&
          mcuPin.role !== 'power' &&
          mcuPin.role !== 'gnd' &&
          (localPin.voltage ?? def.operatingVoltage) <= 3.3
        ) {
          issues.push({
            id: `voltage-mismatch-5v-to-3v3-${w.id}`,
            severity: 'error',
            category: 'voltage',
            title: `5V → 3.3V Logic Level Mismatch (${primaryMcu.label}:${mcuPin.label} → ${comp.label}:${localPin.label})`,
            detail: `${primaryMcu.label} outputs 5V logic on ${mcuPin.label}, while ${comp.label} ${localPin.label} is rated for 3.3V and may be damaged without a level shifter.`,
            fixSuggestion: 'Insert a bidirectional 5V ↔ 3.3V logic-level shifter or voltage divider on outputs to the 3.3V module.',
            componentIds: [comp.id, primaryMcu.id],
            wireIds: [w.id],
          });
        }
      }
    }

    // Check incorrect GPIO assignments (Analog sensor on digital-only pin, I2C on non-I2C pin, Servo on non-PWM AVR pin)
    if (primaryMcu && mcuDef) {
      const mcuHasAnalogPins = mcuDef.pins.some((p) => p.role === 'analog');
      const mcuHasI2cPins = mcuDef.pins.some((p) => p.role === 'i2c');
      const isAvrBoard =
        primaryMcu.type === 'arduino-uno' ||
        primaryMcu.type === 'arduino-nano' ||
        primaryMcu.type === 'arduino-mini' ||
        primaryMcu.type === 'arduino-mega';

      for (const w of compWires) {
        const otherId = w.fromComponentId === comp.id ? w.toComponentId : w.fromComponentId;
        if (otherId !== primaryMcu.id) continue;
        const localPinId = w.fromComponentId === comp.id ? w.fromPinId : w.toPinId;
        const mcuPinId = w.fromComponentId === comp.id ? w.toPinId : w.fromPinId;
        const localPin = def.pins.find((p) => p.id === localPinId);
        const mcuPin = mcuDef.pins.find((p) => p.id === mcuPinId);
        if (!localPin || !mcuPin) continue;

        if (
          localPin.role === 'analog' &&
          mcuHasAnalogPins &&
          mcuPin.role !== 'analog' &&
          mcuPin.role !== 'power' &&
          mcuPin.role !== 'gnd' &&
          // On AVR, A4/A5 carry role 'i2c' in library definitions even though they are also analog ADC inputs
          !/^A\d+$/i.test(mcuPin.id)
        ) {
          issues.push({
            id: `gpio-analog-${w.id}`,
            severity: 'error',
            category: 'gpio-assignment',
            title: `Incorrect GPIO Assignment: Analog Signal Wired to Digital Pin (${comp.label}:${localPin.label} → ${mcuPin.label})`,
            detail: `${comp.label} outputs an analog voltage on ${localPin.label}, but ${primaryMcu.label}:${mcuPin.label} lacks an ADC channel.`,
            fixSuggestion: `Move ${comp.label}:${localPin.label} to an analog ADC pin (e.g., A0 on Arduino or GPIO34 on ESP32).`,
            componentIds: [comp.id, primaryMcu.id],
            wireIds: [w.id],
          });
        }

        if (
          (comp.type === 'lcd-16x2-i2c' || comp.type === 'oled-ssd1306') &&
          localPin.role === 'i2c' &&
          mcuHasI2cPins
        ) {
          if (mcuPin.role !== 'i2c') {
            issues.push({
              id: `gpio-i2c-${w.id}`,
              severity: 'error',
              category: 'gpio-assignment',
              title: `Incorrect GPIO Assignment: I2C ${localPin.label} Wired to Non-I2C Pin (${mcuPin.label})`,
              detail: `${comp.label}:${localPin.label} must connect to the hardware I2C bus pins on ${primaryMcu.label}.`,
              fixSuggestion: `Reconnect ${comp.label} SDA/SCL to hardware I2C pins (${primaryMcu.type === 'esp32-devkit' ? 'GPIO21/GPIO22' : 'A4/A5'}).`,
              componentIds: [comp.id, primaryMcu.id],
              wireIds: [w.id],
            });
          } else {
            const localIsSda = localPin.id.includes('SDA');
            const mcuIsSda = mcuPin.id.includes('SDA') || mcuPin.label.includes('SDA');
            const mcuIsScl = mcuPin.id.includes('SCL') || mcuPin.label.includes('SCL');
            if ((localIsSda && mcuIsScl) || (!localIsSda && mcuIsSda)) {
              issues.push({
                id: `gpio-i2c-swap-${w.id}`,
                severity: 'error',
                category: 'gpio-assignment',
                title: `Swapped I2C Bus Lines (${comp.label}:${localPin.label} → ${mcuPin.label})`,
                detail: `${comp.label} ${localPin.label} is crossed onto ${mcuPin.label}, preventing I2C clock/data synchronization.`,
                fixSuggestion: 'Match SDA to SDA and SCL to SCL.',
                componentIds: [comp.id, primaryMcu.id],
                wireIds: [w.id],
              });
            }
          }
        }

        if (isAvrBoard && comp.type === 'servo-sg90' && localPin.id === 'PWM' && mcuPin.role !== 'pwm') {
          issues.push({
            id: `gpio-pwm-${w.id}`,
            severity: 'warning',
            category: 'gpio-assignment',
            title: `Non-PWM Pin Assigned to ${comp.label} (${mcuPin.label})`,
            detail: `${primaryMcu.label}:${mcuPin.label} is not a hardware Timer PWM pin (~), which can cause servo jitter under heavy interrupts.`,
            fixSuggestion: 'Assign servo control to a hardware PWM pin (D3, D5, D6, D9, D10, or D11).',
            componentIds: [comp.id, primaryMcu.id],
            wireIds: [w.id],
          });
        }
      }
    }
  }

  // 3. ESP32 / ESP32-CAM strapping, input-only pin & UART checks from code or wiring
  if (primaryMcu && (primaryMcu.type === 'esp32-devkit' || primaryMcu.type === 'esp32-cam')) {
    const io12Wired = wires.some(
      (w) =>
        (w.fromComponentId === primaryMcu.id && w.fromPinId === 'GPIO12') ||
        (w.toComponentId === primaryMcu.id && w.toPinId === 'GPIO12')
    );
    if (io12Wired) {
      issues.push({
        id: 'esp32-gpio12-strap',
        severity: 'warning',
        category: 'pin-safety',
        title: 'ESP32 Boot Strapping Pin Used (GPIO12 / MTDI)',
        detail: 'GPIO12 sets the internal flash voltage (3.3V vs 1.8V) at boot. Pulling it HIGH during reset can prevent the ESP32 from booting.',
        fixSuggestion: 'Prefer GPIO4, GPIO18, GPIO19, or GPIO25 for general peripherals.',
        componentIds: [primaryMcu.id],
        wireIds: [],
      });
    }

    if (primaryMcu.type === 'esp32-cam') {
      const io0Wired = wires.some(
        (w) =>
          (w.fromComponentId === primaryMcu.id && w.fromPinId === 'GPIO0') ||
          (w.toComponentId === primaryMcu.id && w.toPinId === 'GPIO0')
      );
      if (io0Wired) {
        issues.push({
          id: 'esp32cam-gpio0-boot',
          severity: 'warning',
          category: 'pin-safety',
          title: 'ESP32-CAM Boot Mode Pin Wired (GPIO0)',
          detail: 'GPIO0 enters UART flashing mode if held LOW at boot. Leave floating or ensure HIGH during normal operation.',
          fixSuggestion: 'Use GPIO12–GPIO15 for general peripherals when SD/flash boot is active.',
          componentIds: [primaryMcu.id],
          wireIds: [],
        });
      }
    }

    for (const w of wires) {
      if (w.fromComponentId !== primaryMcu.id && w.toComponentId !== primaryMcu.id) continue;
      const mcuPinId = w.fromComponentId === primaryMcu.id ? w.fromPinId : w.toPinId;
      if (!ESP32_INPUT_ONLY_PINS.has(mcuPinId.toUpperCase())) continue;

      const trace = traceConnectedPin(components, wires, primaryMcu.id, mcuPinId);
      const drivenOutput = trace.nodes.find(
        (n) => n.comp.id !== primaryMcu.id && OUTPUT_ACTUATOR_TYPES.has(n.comp.type)
      );
      if (drivenOutput) {
        issues.push({
          id: `esp32-input-only-pin-${w.id}`,
          severity: 'error',
          category: 'pin-safety',
          title: `Input-Only Pin ${mcuPinId} Wired to Output (${drivenOutput.comp.label})`,
          detail: `${primaryMcu.label}:${mcuPinId} is hardware input-only (no output driver stage) and cannot drive ${drivenOutput.comp.label}.`,
          fixSuggestion: `Move the wire off ${mcuPinId} to an output-capable GPIO such as GPIO4, GPIO18, GPIO19, or GPIO25.`,
          componentIds: [primaryMcu.id, drivenOutput.comp.id],
          wireIds: [w.id],
        });
      }
    }

    if (/\bpinMode\s*\(\s*(34|35|36|39)\s*,\s*OUTPUT\s*\)/i.test(code) || /\bdigitalWrite\s*\(\s*(34|35|36|39)\s*,/i.test(code)) {
      issues.push({
        id: 'esp32-input-only-write',
        severity: 'error',
        category: 'pin-safety',
        title: 'ESP32 Input-Only Pin Driven as Output (GPIO34/35)',
        detail: 'GPIO34 and GPIO35 on ESP32 lack output drivers and internal pull-ups—they can only read analog/digital inputs.',
        fixSuggestion: 'Move output signals to GPIO2, GPIO4, GPIO18, GPIO19, or GPIO25.',
        componentIds: [primaryMcu.id],
        wireIds: [],
      });
    }
  }

  if (primaryMcu && /Serial\.begin\s*\(/i.test(code)) {
    const uartConflictWires = wires.filter((w) => {
      if (w.fromComponentId !== primaryMcu.id && w.toComponentId !== primaryMcu.id) return false;
      const pinId = w.fromComponentId === primaryMcu.id ? w.fromPinId : w.toPinId;
      const pinDef = mcuDef?.pins.find((p) => p.id === pinId);
      return pinDef?.role === 'uart';
    });
    if (uartConflictWires.length > 0) {
      issues.push({
        id: `uart-serial-conflict-${primaryMcu.id}`,
        severity: 'warning',
        category: 'pin-safety',
        title: 'Hardware UART Pins Used While Serial Monitor Active',
        detail: `Peripherals wired to hardware TX/RX on ${primaryMcu.label} can conflict with Serial.begin() debugging or USB firmware flashing.`,
        fixSuggestion: 'Prefer another digital/PWM GPIO or use SoftwareSerial / Serial2.',
        componentIds: [primaryMcu.id],
        wireIds: uartConflictWires.map((w) => w.id),
      });
    }
  }

  for (const comp of components) {
    if (comp.type === 'custom-module') {
      const spec = comp.customSpec;
      if (!spec || (!spec.modelNumber && !spec.description)) {
        issues.push({
          id: `custom-unverified-${comp.id}`,
          severity: 'warning',
          category: 'missing-component',
          title: `Unverified Custom Module Ratings (${comp.label})`,
          detail: `${comp.label} does not have a verified model number or specification attached. Verify its voltage & pinout manually before powering.`,
          fixSuggestion: 'Verify component voltage/current ratings in Inventory or inspect pinout labels.',
          componentIds: [comp.id],
          wireIds: [],
        });
      }
    }
    if (
      primaryMcu &&
      mcuDef &&
      mcuDef.operatingVoltage === 3.3 &&
      !mcuDef.pins.some((p) => p.id === '5V')
    ) {
      const devDef = getPlacedComponentDef(comp);
      const has3v3SupplyWire = wires.some(
        (w) =>
          (w.fromComponentId === comp.id && w.toComponentId === primaryMcu.id && w.toPinId === '3V3') ||
          (w.toComponentId === comp.id && w.fromComponentId === primaryMcu.id && w.fromPinId === '3V3')
      );
      if (
        devDef &&
        devDef.operatingVoltage === 5 &&
        has3v3SupplyWire &&
        (comp.type === 'relay-module' ||
          comp.type === 'ultrasonic-hcsr04' ||
          comp.type === 'lcd-16x2-i2c' ||
          comp.type === 'l298n-driver')
      ) {
        issues.push({
          id: `undervoltage-compat-${comp.id}`,
          severity: 'warning',
          category: 'voltage',
          title: `5V Peripheral Powered from 3.3V Rail (${comp.label})`,
          detail: `${comp.label} is rated for 5V operation and may brown out or fail to trigger reliably on a 3.3V rail.`,
          fixSuggestion: 'Provide a regulated 5V supply rail with common GND (and logic-level shifting on signal lines).',
          componentIds: [comp.id, primaryMcu.id],
          wireIds: [],
        });
      }
    }
  }

  // 4. GPIO conflict detection (duplicate signal wires on the same MCU non-bus pin)
  for (const mcu of mcus) {
    const def = getPlacedComponentDef(mcu);
    if (!def) continue;
    const wiresPerPin = new Map<string, VirtualWire[]>();
    for (const w of wires) {
      if (w.fromComponentId === mcu.id) {
        const list = wiresPerPin.get(w.fromPinId) || [];
        list.push(w);
        wiresPerPin.set(w.fromPinId, list);
      }
      if (w.toComponentId === mcu.id) {
        const list = wiresPerPin.get(w.toPinId) || [];
        list.push(w);
        wiresPerPin.set(w.toPinId, list);
      }
    }
    for (const [pinId, pinWires] of wiresPerPin) {
      if (pinWires.length < 2) continue;
      const pinDef = def.pins.find((p) => p.id === pinId);
      if (!pinDef) continue;
      // Power rails, GND, and shared I2C buses legitimately fan out to multiple devices
      if (pinDef.role === 'power' || pinDef.role === 'gnd' || pinDef.role === 'i2c') continue;
      issues.push({
        id: `gpio-conflict-${mcu.id}-${pinId}`,
        severity: 'error',
        category: 'gpio-conflict',
        title: `GPIO Pin Conflict on ${mcu.label}:${pinDef.label} (${pinWires.length} wires)`,
        detail: `${pinWires.length} separate signal lines are connected to ${mcu.label} ${pinDef.label}. Sharing a non-bus GPIO pin causes bus contention and undefined logic levels.`,
        fixSuggestion: `Move one of the peripherals onto a free digital/PWM/analog pin on ${mcu.label}.`,
        componentIds: [mcu.id],
        wireIds: pinWires.map((w) => w.id),
      });
    }
  }

  // 5. Unconnected placed components & missing controller / driver checks
  if (wires.length > 0 || components.length > 2) {
    for (const comp of components) {
      const hasAnyWire = wires.some(
        (w) => w.fromComponentId === comp.id || w.toComponentId === comp.id
      );
      if (!hasAnyWire) {
        issues.push({
          id: `unconnected-${comp.id}`,
          severity: 'warning',
          category: 'unconnected',
          title: `Unconnected Component: ${comp.label}`,
          detail: `${comp.label} is placed on the workbench with zero wire connections.`,
          fixSuggestion: `Connect ${comp.label} power, GND, and signal pins or remove it if unused.`,
          componentIds: [comp.id],
          wireIds: [],
        });
      }
    }
  }

  if (wires.length > 0 && mcus.length === 0) {
    issues.push({
      id: 'missing-controller-mcu',
      severity: 'warning',
      category: 'missing-component',
      title: 'Missing Controller Board (MCU/SBC)',
      detail: 'The circuit contains wired peripherals without an Arduino, ESP32, or Raspberry Pi controller.',
      fixSuggestion: 'Add a microcontroller from the Component Library to drive and read your peripherals.',
      componentIds: [],
      wireIds: [],
    });
  }

  const hasDcMotor = components.some((c) => c.type === 'dc-motor');
  const hasMotorDriver = components.some(
    (c) => c.type === 'l298n-driver' || c.type === 'relay-module'
  );
  if (hasDcMotor && !hasMotorDriver) {
    const motorIds = components.filter((c) => c.type === 'dc-motor').map((c) => c.id);
    issues.push({
      id: 'missing-motor-driver',
      severity: 'warning',
      category: 'missing-component',
      title: 'Missing Motor Driver Stage (L298N / MOSFET)',
      detail: 'A DC motor is present without a dedicated H-bridge motor driver or relay stage.',
      fixSuggestion: 'Add an L298N Motor Driver from the library and wire motor terminals to OUT1–OUT4.',
      componentIds: motorIds,
      wireIds: [],
    });
  }

  // 6. Firmware-to-wiring pin mapping verification
  if (primaryMcu && wires.length > 0 && code.trim().length > 0) {
    const cleanCodeLines = code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.replace(/\/\/.*$/, '').trim())
      .filter(Boolean);

    const codeVars: Record<string, string> = {};
    for (const line of cleanCodeLines) {
      const defM = line.match(/^#define\s+([A-Za-z_]\w*)\s+([A-Za-z0-9_]+)/);
      if (defM) {
        codeVars[defM[1]] = defM[2];
        continue;
      }
      const constM = line.match(/^(?:const\s+)?(?:int|uint8_t)\s+([A-Za-z_]\w*)\s*=\s*([A-Za-z0-9_]+)\s*;/);
      if (constM) {
        codeVars[constM[1]] = constM[2];
      }
    }

    const wiredMcuPins = new Set<string>();
    for (const w of wires) {
      if (w.fromComponentId === primaryMcu.id) wiredMcuPins.add(w.fromPinId.toUpperCase());
      if (w.toComponentId === primaryMcu.id) wiredMcuPins.add(w.toPinId.toUpperCase());
    }

    const referencedCodePins = new Set<string>();
    for (const line of cleanCodeLines) {
      const callMatch = line.match(/(?:pinMode|digitalWrite|analogWrite)\s*\(\s*([^,]+)\s*,/);
      if (!callMatch) continue;
      const rawArg = callMatch[1].trim();
      if (/^LED_BUILTIN$/i.test(rawArg)) continue;
      const resolvedArg = codeVars[rawArg] ?? rawArg;
      const norm = normalizePinIdentifier(resolvedArg, primaryMcu.type);
      if (/^(D|A|GPIO)\d+$/.test(norm)) {
        referencedCodePins.add(norm);
      }
    }

    for (const codePin of referencedCodePins) {
      // Only warn if the MCU actually defines this pin and it has no connected wire
      const mcuHasPin = mcuDef?.pins.some((p) => p.id.toUpperCase() === codePin);
      if (mcuHasPin && !wiredMcuPins.has(codePin)) {
        issues.push({
          id: `mapping-unwired-${codePin}`,
          severity: 'warning',
          category: 'mapping',
          title: `Firmware Pin ${codePin} Not Wired on ${primaryMcu.label}`,
          detail: `Your sketch configures or writes to ${codePin}, but no wire is connected to ${primaryMcu.label}:${codePin} on the workbench.`,
          fixSuggestion: `Wire ${primaryMcu.label}:${codePin} to the target peripheral or update the pin constant in your sketch.`,
          componentIds: [primaryMcu.id],
          wireIds: [],
        });
      }
    }
  }

  // 7. Total supply budget warning
  const maxRailCurrentMa = mcuDef?.maxCurrentMa ?? 500;
  if (estimatedCurrentMa > maxRailCurrentMa) {
    issues.push({
      id: 'rail-current-budget',
      severity: 'warning',
      category: 'current',
      title: `Peak Current Budget Exceeds Controller Rail (${estimatedCurrentMa} mA > ${maxRailCurrentMa} mA)`,
      detail: 'High-draw actuators (motors, servos, relays) should be powered from an external battery or 5V buck converter sharing a common GND.',
      fixSuggestion: 'Power motors/servos from an external 5V/7.4V rail and keep only logic signal & GND connected to the MCU.',
      componentIds: primaryMcu ? [primaryMcu.id] : [],
      wireIds: [],
    });
  }

  return {
    issues,
    estimatedCurrentMa,
    maxRailCurrentMa,
    mcuVoltage: mcuDef?.operatingVoltage ?? null,
    passed: issues.every((i) => i.severity !== 'error'),
  };
}

/**
 * Validates and parses uploaded Arduino .hex (Intel HEX) files.
 */
export function parseIntelHex(raw: string, filename = 'firmware.hex'): IntelHexParseResult {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      valid: false,
      byteCount: 0,
      recordCount: 0,
      errors: ['Uploaded .hex file is empty.'],
      summary: 'Empty Intel HEX file.',
    };
  }

  let byteCount = 0;
  let recordCount = 0;
  let hasEof = false;
  const errors: string[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (!line.startsWith(':')) {
      errors.push(`Line ${idx + 1}: Missing ':' record prefix.`);
      continue;
    }
    const hexBody = line.slice(1);
    if (!/^[0-9a-fA-F]+$/.test(hexBody) || hexBody.length < 10 || hexBody.length % 2 !== 0) {
      errors.push(`Line ${idx + 1}: Malformed Intel HEX record.`);
      continue;
    }

    const bytes: number[] = [];
    for (let i = 0; i < hexBody.length; i += 2) {
      bytes.push(parseInt(hexBody.slice(i, i + 2), 16));
    }

    const len = bytes[0];
    if (bytes.length !== len + 5) {
      errors.push(`Line ${idx + 1}: Declared byte count (${len}) does not match record length.`);
      continue;
    }

    const sum = bytes.reduce((acc, b) => (acc + b) & 0xff, 0);
    if (sum !== 0) {
      errors.push(`Line ${idx + 1}: Checksum verification failed.`);
      continue;
    }

    const recordType = bytes[3];
    if (recordType === 0x00) {
      byteCount += len;
    } else if (recordType === 0x01) {
      hasEof = true;
    }
    recordCount += 1;
  }

  if (!hasEof && errors.length === 0) {
    errors.push('Missing Intel HEX End-Of-File record (:00000001FF).');
  }

  const valid = errors.length === 0 && recordCount > 0;
  return {
    valid,
    byteCount,
    recordCount,
    errors,
    summary: valid
      ? `Verified Intel HEX image (${filename}): ${byteCount} program bytes across ${recordCount} records.`
      : `Intel HEX validation warning (${filename}): ${errors[0] || 'Invalid format'}`,
  };
}

interface ParsedCodeRuntime {
  pinValues: Record<string, number>; // normalized pin -> 0..255 (HIGH=255, LOW=0)
  pinModes: Record<string, 'INPUT' | 'OUTPUT'>;
  servoAngle: number | null;
  buzzerHz: number | null;
  lcdLines: string[];
  serialLogs: string[];
}

function resolveNumericExpr(expr: string, vars: Record<string, number>): number | null {
  const trimmed = expr.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (/^HIGH$/i.test(trimmed)) return 255;
  if (/^LOW$/i.test(trimmed)) return 0;
  if (trimmed in vars) return vars[trimmed];
  return null;
}

function evaluateArduinoCode(
  code: string,
  mcuType: string | undefined,
  sensorBindings: {
    distanceCm: number;
    tempC: number;
    humidityPct: number;
    lux: number;
    gasPpm: number;
    moisturePct: number;
    potPct: number;
    buttonPressed: boolean;
  },
  tick: number
): ParsedCodeRuntime {
  const vars: Record<string, number> = {
    HIGH: 255,
    LOW: 0,
    distanceCm: sensorBindings.distanceCm,
    distance: sensorBindings.distanceCm,
    cm: sensorBindings.distanceCm,
    tempC: sensorBindings.tempC,
    temp: sensorBindings.tempC,
    temperature: sensorBindings.tempC,
    humidity: sensorBindings.humidityPct,
    lux: sensorBindings.lux,
    gas: sensorBindings.gasPpm,
    moisture: sensorBindings.moisturePct,
    pot: Math.round((sensorBindings.potPct / 100) * 1023),
  };

  const pinValues: Record<string, number> = {};
  const pinModes: Record<string, 'INPUT' | 'OUTPUT'> = {};
  let servoAngle: number | null = null;
  let buzzerHz: number | null = null;
  const lcdLines: string[] = [];
  const serialLogs: string[] = [];

  const cleanLines = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, '').trim())
    .filter(Boolean);

  // Pass 1: extract constants & analog/sensor assignments
  for (const line of cleanLines) {
    const defMatch = line.match(/^#define\s+([A-Za-z_]\w*)\s+([A-Za-z0-9_]+)/);
    if (defMatch) {
      const val = resolveNumericExpr(defMatch[2], vars);
      if (val !== null) vars[defMatch[1]] = val;
      continue;
    }
    const constMatch = line.match(/^(?:const\s+)?(?:int|long|float|uint8_t)\s+([A-Za-z_]\w*)\s*=\s*([^;]+);?/);
    if (constMatch) {
      const rhs = constMatch[2].trim();
      if (/readUltrasonic|pulseIn/i.test(rhs)) {
        vars[constMatch[1]] = sensorBindings.distanceCm;
      } else if (/readTemp|dht/i.test(rhs)) {
        vars[constMatch[1]] = sensorBindings.tempC;
      } else if (/analogRead/i.test(rhs)) {
        vars[constMatch[1]] = Math.round((sensorBindings.potPct / 100) * 1023);
      } else {
        const val = resolveNumericExpr(rhs, vars);
        if (val !== null) vars[constMatch[1]] = val;
      }
    }
  }

  // Pass 2: simple block-aware execution for pinMode, digitalWrite, analogWrite, servo, lcd, tone, Serial
  let activeBranch: 'run' | 'skip' = 'run';
  let inIfBlock = false;
  let ifTaken = false;

  const evalCondition = (condRaw: string): boolean => {
    const parts = condRaw.split('&&').map((p) => p.trim());
    return parts.every((part) => {
      if (/digitalRead\([^)]+\)\s*==\s*HIGH/i.test(part)) return sensorBindings.buttonPressed;
      if (/digitalRead\([^)]+\)\s*==\s*LOW/i.test(part)) return !sensorBindings.buttonPressed;
      const cmp = part.match(/^([A-Za-z_]\w*|\d+)\s*(<=|>=|==|!=|<|>)\s*([A-Za-z_]\w*|\d+)$/);
      if (!cmp) return true;
      const left = resolveNumericExpr(cmp[1], vars) ?? 0;
      const right = resolveNumericExpr(cmp[3], vars) ?? 0;
      switch (cmp[2]) {
        case '<': return left < right;
        case '<=': return left <= right;
        case '>': return left > right;
        case '>=': return left >= right;
        case '==': return left === right;
        case '!=': return left !== right;
        default: return true;
      }
    });
  };

  // Support sequential delay(ms) phases inside active block (e.g., Traffic Light Red->Yellow->Green or Blink)
  const executedBlockLines: string[] = [];
  for (const line of cleanLines) {
    if (/^}\s*else\s*{/.test(line)) {
      if (inIfBlock) {
        activeBranch = ifTaken ? 'skip' : 'run';
      }
      continue;
    }
    const ifMatch = line.match(/^if\s*\((.+)\)\s*{/);
    if (ifMatch) {
      inIfBlock = true;
      ifTaken = evalCondition(ifMatch[1]);
      activeBranch = ifTaken ? 'run' : 'skip';
      continue;
    }
    if (line === '}') {
      if (inIfBlock) {
        inIfBlock = false;
        activeBranch = 'run';
      }
      continue;
    }
    if (activeBranch === 'skip') continue;
    executedBlockLines.push(line);
  }

  // Group lines into sequential stages separated by meaningful delay(>= 200ms) calls
  const stages: string[][] = [[]];
  for (const line of executedBlockLines) {
    const delayMatch = line.match(/^delay\s*\(\s*(\d+)\s*\)/);
    if (delayMatch && Number(delayMatch[1]) >= 200) {
      stages.push([]);
      continue;
    }
    stages[stages.length - 1].push(line);
  }
  const nonEmptyStages = stages.filter((s) => s.some((l) => /digitalWrite|analogWrite|tone|servo|lcd|Serial/.test(l)));
  const activeStageIdx = nonEmptyStages.length > 1 ? Math.floor(Math.max(0, tick - 1) / 4) % nonEmptyStages.length : 0;

  // Always apply pinMode and setup statements + up through activeStageIdx (or exact stage updates)
  const activeLinesToEval =
    nonEmptyStages.length > 1
      ? [
          ...executedBlockLines.filter((l) => /^pinMode\b/.test(l)),
          ...nonEmptyStages.slice(0, activeStageIdx + 1).flat(),
        ]
      : executedBlockLines;

  for (const line of activeLinesToEval) {
    const pmMatch = line.match(/pinMode\s*\(\s*([^,]+)\s*,\s*(INPUT|INPUT_PULLUP|OUTPUT)\s*\)/i);
    if (pmMatch) {
      const resolved = resolveNumericExpr(pmMatch[1], vars);
      const pinName = normalizePinIdentifier(resolved !== null ? String(resolved) : pmMatch[1], mcuType);
      pinModes[pinName] = pmMatch[2].toUpperCase() === 'OUTPUT' ? 'OUTPUT' : 'INPUT';
      continue;
    }

    const dwMatch = line.match(/digitalWrite\s*\(\s*([^,]+)\s*,\s*([^)]+)\)/);
    if (dwMatch) {
      const resolvedPin = resolveNumericExpr(dwMatch[1], vars);
      const pinName = normalizePinIdentifier(resolvedPin !== null ? String(resolvedPin) : dwMatch[1], mcuType);
      const val = resolveNumericExpr(dwMatch[2], vars);
      if (val !== null) {
        pinValues[pinName] = val > 0 ? 255 : 0;
      }
      continue;
    }

    const awMatch = line.match(/analogWrite\s*\(\s*([^,]+)\s*,\s*([^)]+)\)/);
    if (awMatch) {
      const resolvedPin = resolveNumericExpr(awMatch[1], vars);
      const pinName = normalizePinIdentifier(resolvedPin !== null ? String(resolvedPin) : awMatch[1], mcuType);
      const val = resolveNumericExpr(awMatch[2], vars);
      if (val !== null) {
        pinValues[pinName] = Math.max(0, Math.min(255, Math.round(val)));
      }
      continue;
    }

    const servoMatch = line.match(/[A-Za-z_]\w*\.write\s*\(\s*([^)]+)\)/);
    if (servoMatch) {
      const angle = resolveNumericExpr(servoMatch[1], vars);
      if (angle !== null) {
        servoAngle = Math.max(0, Math.min(180, angle));
      }
      continue;
    }

    const toneMatch = line.match(/tone\s*\(\s*[^,]+\s*,\s*([^,)]+)/);
    if (toneMatch) {
      const hz = resolveNumericExpr(toneMatch[1], vars);
      buzzerHz = hz ?? 1800;
      continue;
    }
    if (/noTone\s*\(/i.test(line)) {
      buzzerHz = 0;
      continue;
    }

    const lcdMatch = line.match(/(?:lcd|oled|display)\.(?:print|println)\s*\(\s*"([^"]*)"\s*\)/i);
    if (lcdMatch) {
      lcdLines.push(lcdMatch[1]);
      continue;
    }

    const serialMatch = line.match(/Serial\.println\s*\(\s*"([^"]*)"\s*\)/);
    if (serialMatch) {
      const stageLines = nonEmptyStages.length > 1 ? nonEmptyStages[activeStageIdx] || [] : null;
      if (stageLines) {
        if ((tick - 1) % 4 === 0 && stageLines.includes(line)) {
          serialLogs.push(serialMatch[1]);
        }
      } else if (tick % 5 === 0) {
        serialLogs.push(serialMatch[1]);
      }
    }
  }

  return { pinValues, pinModes, servoAngle, buzzerHz, lcdLines, serialLogs };
}

/**
 * Advances live circuit simulation by one tick based on wiring, code, and interactive sensor values.
 */
export function stepVirtualSimulation(
  state: VirtualLabWorkspaceState,
  tick: number
): SimulationTickOutput {
  const { components, wires, code } = state;
  const compMap = new Map(components.map((c) => [c.id, c]));
  const mcus = components.filter((c) => getPlacedComponentDef(c)?.category === 'mcu');
  const primaryMcu = mcus[0];

  // Gather interactive virtual sensor values
  const hcSr04 = components.find((c) => c.type === 'ultrasonic-hcsr04');
  const dht = components.find((c) => c.type === 'dht11');
  const lm35 = components.find((c) => c.type === 'lm35');
  const ldr = components.find((c) => c.type === 'ldr');
  const mq2 = components.find((c) => c.type === 'mq2-gas');
  const moisture = components.find((c) => c.type === 'moisture-sensor');
  const pot = components.find((c) => c.type === 'potentiometer');
  const buttonOrSwitch = components.find(
    (c) => (c.type === 'pushbutton' || c.type === 'toggle-switch') && c.pressed
  );

  const sensorBindings = {
    distanceCm: hcSr04?.sensorValue ?? 65,
    tempC: dht?.sensorValue ?? lm35?.sensorValue ?? 26,
    humidityPct: dht?.secondaryValue ?? 54,
    lux: ldr?.sensorValue ?? 420,
    gasPpm: mq2?.sensorValue ?? 180,
    moisturePct: moisture?.sensorValue ?? 48,
    potPct: pot?.sensorValue ?? 50,
    buttonPressed: Boolean(buttonOrSwitch),
  };

  const evaluated = evaluateArduinoCode(code, primaryMcu?.type, sensorBindings, tick);
  const erc = runCircuitDiagnostics(components, wires, code);
  const errorCompIds = new Set(erc.issues.filter((i) => i.severity === 'error').flatMap((i) => i.componentIds));

  // Build MCU pin output levels (0..255)
  const mcuPinLevel: Record<string, number> = { ...evaluated.pinValues };
  if (primaryMcu) {
    // Allow interactive button / switch to inject HIGH onto wired digital pins
    for (const comp of components) {
      if ((comp.type === 'pushbutton' || comp.type === 'toggle-switch') && comp.pressed) {
        const trace = traceConnectedPin(components, wires, comp.id, comp.type === 'pushbutton' ? 'OUT' : 'NO');
        for (const n of trace.nodes) {
          if (n.comp.id === primaryMcu.id) {
            mcuPinLevel[n.pinId] = 255;
          }
        }
      }
    }
    // Synthesize live digital/PWM timing pulses for wired sensors & servos when not explicitly overridden
    if (hcSr04) {
      const trigEdge = getAllConnectedNeighbors(wires, hcSr04.id, 'TRIG').find(
        (n) => n.compId === primaryMcu.id
      );
      if (trigEdge && !(trigEdge.pinId in mcuPinLevel)) {
        mcuPinLevel[trigEdge.pinId] = tick % 2 === 1 ? 255 : 0;
      }
      const echoEdge = getAllConnectedNeighbors(wires, hcSr04.id, 'ECHO').find(
        (n) => n.compId === primaryMcu.id
      );
      if (echoEdge && !(echoEdge.pinId in mcuPinLevel)) {
        const echoDuty = Math.round(
          Math.min(230, Math.max(24, (sensorBindings.distanceCm / 180) * 230))
        );
        mcuPinLevel[echoEdge.pinId] = tick % 2 === 1 ? echoDuty : 0;
      }
    }

    if (dht) {
      const dataEdge = getAllConnectedNeighbors(wires, dht.id, 'DATA').find(
        (n) => n.compId === primaryMcu.id
      );
      if (dataEdge && !(dataEdge.pinId in mcuPinLevel)) {
        mcuPinLevel[dataEdge.pinId] = tick % 3 === 0 ? 128 : 255;
      }
    }

    if (evaluated.servoAngle !== null) {
      for (const srv of components) {
        if (srv.type !== 'servo-sg90') continue;
        const pwmEdge = getAllConnectedNeighbors(wires, srv.id, 'PWM').find(
          (n) => n.compId === primaryMcu.id
        );
        if (pwmEdge && !(pwmEdge.pinId in mcuPinLevel)) {
          mcuPinLevel[pwmEdge.pinId] = Math.round(
            24 + (evaluated.servoAngle / 180) * 195
          );
        }
      }
    }
  }

  const componentStates: Record<string, ComponentRuntimeState> = {};

  for (const comp of components) {
    const def = getPlacedComponentDef(comp);
    const compWires = wires.filter((w) => w.fromComponentId === comp.id || w.toComponentId === comp.id);
    const gndPinDef = def.pins.find((p) => p.role === 'gnd');
    const pwrPinDef = def.pins.find((p) => p.role === 'power' || p.id === 'A');
    const hasDirectPower = compWires.some((w) => {
      const localPin = w.fromComponentId === comp.id ? w.fromPinId : w.toPinId;
      return localPin === 'VCC' || localPin === '5V' || localPin === '3V3' || localPin === 'A' || localPin === 'VCC_IN' || localPin === 'VCC_OUT' || localPin === 'POS';
    });
    const hasDirectGnd = compWires.some((w) => {
      const localPin = w.fromComponentId === comp.id ? w.fromPinId : w.toPinId;
      return localPin === 'GND' || localPin === 'GND1' || localPin === 'K' || localPin === 'M_NEG' || localPin === 'GND_IN' || localPin === 'GND_OUT' || localPin === 'NEG';
    });
    const hasPower =
      hasDirectPower ||
      (pwrPinDef
        ? traceConnectedPin(components, wires, comp.id, pwrPinDef.id).nodes.some(
            (n) => getPlacedComponentDef(n.comp)?.category === 'mcu' || n.comp.type === 'battery-pack'
          )
        : false);
    const hasGnd =
      hasDirectGnd ||
      (gndPinDef
        ? traceConnectedPin(components, wires, comp.id, gndPinDef.id).nodes.some(
            (n) => getPlacedComponentDef(n.comp)?.category === 'mcu' || n.comp.type === 'battery-pack'
          )
        : false);

    const baseState: ComponentRuntimeState = {
      powered: def.category === 'mcu' ? true : hasPower || compWires.length > 0,
      grounded: def.category === 'mcu' ? true : hasGnd,
      ledBrightness: 0,
      rgb: [0, 0, 0],
      motorDirection: 'STOP',
      motorSpeedPct: 0,
      servoAngle: 90,
      stepperAngle: (tick * 15) % 360,
      buzzerActive: false,
      buzzerHz: 0,
      relayClosed: false,
      displayLines: [],
      sevenSegChar: String((tick >> 2) % 10),
      faultFlag: errorCompIds.has(comp.id) ? 'ERC FAULT' : undefined,
    };

    if (comp.type === 'led') {
      const anodeTrace = traceConnectedPin(components, wires, comp.id, 'A');
      let maxDrive = 0;
      for (const n of anodeTrace.nodes) {
        if (n.comp.id === primaryMcu?.id) {
          const val = mcuPinLevel[n.pinId] ?? 0;
          maxDrive = Math.max(maxDrive, val);
        } else if (n.comp.type === 'pushbutton' || n.comp.type === 'toggle-switch') {
          if (n.comp.pressed) maxDrive = 255;
        }
      }
      if (hasGnd) {
        baseState.ledBrightness = maxDrive / 255;
      }
    }

    if (comp.type === 'rgb-led') {
      const readChan = (pinId: string) => {
        const t = traceConnectedPin(components, wires, comp.id, pinId);
        for (const n of t.nodes) {
          if (n.comp.id === primaryMcu?.id) return mcuPinLevel[n.pinId] ?? 0;
        }
        return 0;
      };
      if (hasGnd) {
        baseState.rgb = [readChan('R'), readChan('G'), readChan('B')];
        baseState.ledBrightness = Math.max(...baseState.rgb) / 255;
      }
    }

    const readMcuDriveLevel = (compId: string, pinId: string): { connectedToMcu: boolean; level: number } => {
      const trace = traceConnectedPin(components, wires, compId, pinId);
      for (const n of trace.nodes) {
        if (n.comp.id === primaryMcu?.id) {
          return { connectedToMcu: true, level: mcuPinLevel[n.pinId] ?? 0 };
        }
      }
      const direct = getAllConnectedNeighbors(wires, compId, pinId)[0];
      if (direct) {
        return { connectedToMcu: false, level: mcuPinLevel[direct.pinId] ?? 0 };
      }
      return { connectedToMcu: false, level: 0 };
    };

    if (comp.type === 'l298n-driver') {
      const ena = readMcuDriveLevel(comp.id, 'ENA').level || 200;
      const in1 = readMcuDriveLevel(comp.id, 'IN1').level;
      const in2 = readMcuDriveLevel(comp.id, 'IN2').level;
      if (hasPower && hasGnd) {
        if (in1 > 0 && in2 === 0) {
          baseState.motorDirection = 'FWD';
          baseState.motorSpeedPct = Math.round((ena / 255) * 100);
        } else if (in2 > 0 && in1 === 0) {
          baseState.motorDirection = 'REV';
          baseState.motorSpeedPct = Math.round((ena / 255) * 100);
        }
      }
    }

    if (comp.type === 'dc-motor') {
      const mPos = getAllConnectedNeighbors(wires, comp.id, 'M_POS')[0];
      if (mPos) {
        const driver = compMap.get(mPos.compId);
        if (driver?.type === 'l298n-driver') {
          const ena = readMcuDriveLevel(driver.id, 'ENA').level || 200;
          const in1 = readMcuDriveLevel(driver.id, 'IN1').level;
          const in2 = readMcuDriveLevel(driver.id, 'IN2').level;
          const in3 = readMcuDriveLevel(driver.id, 'IN3').level;
          if (mPos.pinId === 'OUT1') {
            if (in1 > 0 && in2 === 0) {
              baseState.motorDirection = 'FWD';
              baseState.motorSpeedPct = Math.round((ena / 255) * 100);
            } else if (in2 > 0 && in1 === 0) {
              baseState.motorDirection = 'REV';
              baseState.motorSpeedPct = Math.round((ena / 255) * 100);
            }
          } else if (mPos.pinId === 'OUT3') {
            if (in3 > 0) {
              baseState.motorDirection = 'FWD';
              baseState.motorSpeedPct = Math.round((ena / 255) * 100);
            } else if (in2 > 0) {
              baseState.motorDirection = 'REV';
              baseState.motorSpeedPct = Math.round((ena / 255) * 100);
            }
          }
        }
      }
    }

    if (comp.type === 'servo-sg90') {
      const sig = readMcuDriveLevel(comp.id, 'PWM');
      if (sig.connectedToMcu && hasPower && hasGnd) {
        if (evaluated.servoAngle !== null) {
          baseState.servoAngle = evaluated.servoAngle;
        } else {
          baseState.servoAngle = Math.round(((sig.level || 128) / 255) * 180);
        }
      }
    }

    if (comp.type === 'buzzer') {
      const sig = readMcuDriveLevel(comp.id, 'SIG');
      if (hasGnd && ((evaluated.buzzerHz && evaluated.buzzerHz > 0) || sig.level > 0)) {
        baseState.buzzerActive = true;
        baseState.buzzerHz = evaluated.buzzerHz || 1800;
      }
    }

    if (comp.type === 'relay-module') {
      const sig = readMcuDriveLevel(comp.id, 'IN');
      if (hasPower && hasGnd && sig.level > 0) {
        baseState.relayClosed = true;
      }
    }

    if (comp.type === 'lcd-16x2-i2c' || comp.type === 'oled-ssd1306') {
      const sda = getAllConnectedNeighbors(wires, comp.id, 'SDA')[0];
      const scl = getAllConnectedNeighbors(wires, comp.id, 'SCL')[0];
      if (hasPower && hasGnd && sda && scl) {
        if (evaluated.lcdLines.length > 0) {
          const secondLine = hcSr04
            ? `DIST: ${sensorBindings.distanceCm}cm`
            : dht
            ? `T:${sensorBindings.tempC}C H:${sensorBindings.humidityPct}%`
            : `POT: ${sensorBindings.potPct}%`;
          baseState.displayLines = [evaluated.lcdLines[0].slice(0, 16), secondLine];
        } else if (dht) {
          baseState.displayLines = [
            `TEMP: ${sensorBindings.tempC} C`,
            `HUM : ${sensorBindings.humidityPct} %  LUX:${sensorBindings.lux}`,
          ];
        } else {
          baseState.displayLines = [
            `I2C BUS ACTIVE`,
            `POT:${sensorBindings.potPct}% DIST:${sensorBindings.distanceCm}cm`,
          ];
        }
      } else {
        baseState.displayLines = ['NO I2C / PWR', 'CHECK SDA & SCL'];
      }
    }

    if (comp.type === 'seven-seg') {
      const digit = Math.min(9, Math.max(0, Math.round((sensorBindings.potPct / 100) * 9)));
      baseState.sevenSegChar = String(digit);
    }

    componentStates[comp.id] = baseState;
  }

  // Pin telemetry table for active MCU
  const pinTelemetry: PinRuntimeTelemetry[] = [];
  if (primaryMcu) {
    const def = getPlacedComponentDef(primaryMcu);
    const vMax = def.operatingVoltage;
    for (const pin of def.pins) {
      const wired = wires.some((w) => pinRefMatches(w, primaryMcu.id, pin.id));
      if (!wired && !(pin.id in mcuPinLevel)) continue;
      const level = mcuPinLevel[pin.id] ?? (pin.role === 'power' ? 255 : 0);
      const explicitFirmwarePin =
        pin.id in evaluated.pinModes || pin.id in evaluated.pinValues;
      const mode: PinRuntimeTelemetry['mode'] =
        pin.role === 'power'
          ? 'POWER'
          : pin.role === 'gnd'
          ? 'GND'
          : explicitFirmwarePin
          ? level > 0 && level < 255
            ? 'PWM'
            : evaluated.pinModes[pin.id] || 'OUTPUT'
          : pin.role === 'i2c' || pin.role === 'spi' || pin.role === 'uart'
          ? 'BUS'
          : pin.role === 'analog'
          ? 'ANALOG'
          : level > 0 && level < 255
          ? 'PWM'
          : 'OUTPUT';
      const voltage =
        pin.role === 'gnd'
          ? 0
          : pin.role === 'power'
          ? pin.voltage ?? vMax
          : pin.role === 'analog'
          ? Number((((pot?.sensorValue ?? 50) / 100) * vMax).toFixed(2))
          : Number(((level / 255) * vMax).toFixed(2));
      pinTelemetry.push({
        pinKey: `${primaryMcu.id}:${pin.id}`,
        label: pin.label,
        mode,
        digitalHigh: level > 127,
        pwmDutyPct: Math.round((level / 255) * 100),
        voltage,
      });
    }
  }

  // Serial output lines
  const serialLogs: string[] = [...evaluated.serialLogs];
  if (tick === 1) {
    serialLogs.unshift(
      `[SIM] Booted ${primaryMcu?.label || 'Controller'} (${erc.mcuVoltage ?? 5}V) · ${components.length} parts · ${wires.length} wires`
    );
  } else if (tick % 8 === 0) {
    const telemetryParts: string[] = [];
    if (hcSr04) telemetryParts.push(`dist=${sensorBindings.distanceCm}cm`);
    if (dht) telemetryParts.push(`T=${sensorBindings.tempC}C H=${sensorBindings.humidityPct}%`);
    if (ldr) telemetryParts.push(`lux=${sensorBindings.lux}`);
    if (mq2) telemetryParts.push(`gas=${sensorBindings.gasPpm}ppm`);
    if (pot) telemetryParts.push(`pot=${sensorBindings.potPct}%`);
    if (telemetryParts.length > 0) {
      serialLogs.push(`[TELEMETRY] ${telemetryParts.join(' | ')}`);
    }
  }

  return {
    tick,
    componentStates,
    pinTelemetry,
    serialLogs,
    totalDrawMa: erc.estimatedCurrentMa,
  };
}

/**
 * Generates clean, valid tscircuit JSX from the Virtual Lab circuit graph.
 */
export function exportCircuitToTscircuit(
  components: PlacedComponent[],
  wires: VirtualWire[],
  projectName = 'VirtualLabBoard'
): string {
  const safeName = projectName.replace(/[^a-zA-Z0-9_]/g, '') || 'VirtualLabBoard';
  const lines: string[] = [
    `export default function ${safeName}() {`,
    `  return (`,
    `    <board width='90mm' height='65mm'>`,
  ];

  const mcu = components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
  if (mcu) {
    lines.push(
      `      <chip name='U1' footprint='dip28' schX={0} schY={0} pcbX={0} pcbY={0} />`
    );
  }

  let resIdx = 1;
  let ledIdx = 1;
  let modIdx = 2;
  for (const comp of components) {
    if (comp.id === mcu?.id) continue;
    const xMm = Math.round((comp.x - 360) / 15);
    const yMm = Math.round((comp.y - 200) / 15);
    if (comp.type === 'resistor-220' || comp.type === 'resistor-10k') {
      const val = comp.type === 'resistor-220' ? '220ohm' : '10kohm';
      lines.push(
        `      <resistor name='R${resIdx++}' resistance='${val}' footprint='0805' pcbX={${xMm}} pcbY={${yMm}} />`
      );
    } else if (comp.type === 'capacitor-electrolytic') {
      lines.push(
        `      <capacitor name='C${resIdx++}' capacitance='100uF' footprint='0805' pcbX={${xMm}} pcbY={${yMm}} />`
      );
    } else if (comp.type === 'led' || comp.type === 'rgb-led') {
      lines.push(
        `      <led name='D${ledIdx++}' color='red' footprint='0805' pcbX={${xMm}} pcbY={${yMm}} />`
      );
    } else {
      lines.push(
        `      <pinheader name='J${modIdx++}' pinCount={4} footprint='pinrow4' pcbX={${xMm}} pcbY={${yMm}} />`
      );
    }
  }

  // Emit net traces for key connections
  wires.slice(0, 12).forEach((w, idx) => {
    const a = components.find((c) => c.id === w.fromComponentId);
    const b = components.find((c) => c.id === w.toComponentId);
    if (!a || !b) return;
    lines.push(
      `      {/* Net ${idx + 1}: ${a.label}.${w.fromPinId} -> ${b.label}.${w.toPinId} */}`
    );
  });

  lines.push(`    </board>`);
  lines.push(`  );`);
  lines.push(`}`);
  return lines.join('\n');
}

/**
 * Generates a standalone vector SVG export of the Virtual Lab wiring diagram.
 */
export function exportCircuitToSvg(
  components: PlacedComponent[],
  wires: VirtualWire[],
  title = 'RoboMentor.Ai Virtual Lab Circuit'
): string {
  const compMap = new Map(components.map((c) => [c.id, c]));
  const width = 1040;
  const height = 560;

  const wirePaths = wires
    .map((w) => {
      const a = compMap.get(w.fromComponentId);
      const b = compMap.get(w.toComponentId);
      if (!a || !b) return '';
      const pA = getPlacedComponentDef(a)?.pins.find((p) => p.id === w.fromPinId);
      const pB = getPlacedComponentDef(b)?.pins.find((p) => p.id === w.toPinId);
      if (!pA || !pB) return '';
      const x1 = a.x + pA.x;
      const y1 = a.y + pA.y;
      const x2 = b.x + pB.x;
      const y2 = b.y + pB.y;
      const mx = (x1 + x2) / 2;
      return `<path d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${w.color}" stroke-width="2.5" stroke-linecap="round" />`;
    })
    .join('\n');

  const compBoxes = components
    .map((c) => {
      const def = getPlacedComponentDef(c);
      if (!def) return '';
      const isMcu = def.category === 'mcu';
      const fill = isMcu ? '#0f172a' : '#ffffff';
      const stroke = isMcu ? '#0284c7' : '#cbd5e1';
      const textFill = isMcu ? '#f8fafc' : '#0f172a';
      const pinsSvg = def.pins
        .map(
          (p) =>
            `<circle cx="${c.x + p.x}" cy="${c.y + p.y}" r="4.5" fill="#0284c7" stroke="#ffffff" stroke-width="1.5" />`
        )
        .join('');
      return `
        <rect x="${c.x}" y="${c.y}" width="${def.width}" height="${def.height}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5" />
        <text x="${c.x + 12}" y="${c.y + 20}" font-family="monospace" font-size="12" font-weight="bold" fill="${textFill}">${c.label}</text>
        ${pinsSvg}
      `;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect width="${width}" height="${height}" fill="#f8fafc" />
  <text x="20" y="26" font-family="sans-serif" font-size="14" font-weight="bold" fill="#0f172a">${title}</text>
  ${wirePaths}
  ${compBoxes}
</svg>`;
}

/**
 * Formats the live Virtual Lab circuit, ERC diagnostics, and code for RoboMentor.Ai analysis.
 */
export function formatCircuitForAiPrompt(
  state: VirtualLabWorkspaceState,
  report: CircuitCheckReport
): string {
  const compMap = new Map(state.components.map((c) => [c.id, c]));
  const compLines = state.components.map((c) => {
    const def = getPlacedComponentDef(c);
    return `- ${c.label} (${def?.name || c.type}, ${def?.operatingVoltage || 5}V)`;
  });
  const wireLines = state.wires.map((w) => {
    const a = compMap.get(w.fromComponentId);
    const b = compMap.get(w.toComponentId);
    return `- ${a?.label || w.fromComponentId}:${w.fromPinId}  <-->  ${b?.label || w.toComponentId}:${w.toPinId}`;
  });
  const issueLines =
    report.issues.length === 0
      ? ['- No deterministic ERC errors detected.']
      : report.issues.map(
          (i) => `- [${i.severity.toUpperCase()}] ${i.title}: ${i.detail}`
        );

  return `Analyze this Virtual Lab circuit design, verify logic levels (3.3V vs 5V), current limits, and wiring correctness, and suggest concrete fixes or improvements:

### Placed Components (${state.components.length})
${compLines.join('\n')}

### Wiring Netlist (${state.wires.length} connections)
${wireLines.length > 0 ? wireLines.join('\n') : '- (No wires connected)'}

### Automated ERC Report (Est. ${report.estimatedCurrentMa} mA / ${report.maxRailCurrentMa} mA rail)
${issueLines.join('\n')}

### Sketch / Firmware
\`\`\`cpp
${state.code.slice(0, 3000)}
\`\`\``;
}

export function applyVirtualLabAutoFixes(state: VirtualLabWorkspaceState): {
  nextState: VirtualLabWorkspaceState;
  fixedCount: number;
  appliedFixes: string[];
} {
  let current: VirtualLabWorkspaceState = {
    ...state,
    components: [...state.components],
    wires: [...state.wires],
  };
  const appliedFixes: string[] = [];

  for (let pass = 0; pass < 6; pass++) {
    const report = runCircuitDiagnostics(current.components, current.wires, current.code);
    const fixable = report.issues.find((i) => Boolean(i.autoFixAction));
    if (!fixable || !fixable.autoFixAction) break;

    const action = fixable.autoFixAction;
    if (action.type === 'connect-ground') {
      const target = current.components.find((c) => c.id === action.targetComponentId);
      const mcu = current.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
      const targetGnd = target ? getPlacedComponentDef(target)?.pins.find((p) => p.role === 'gnd') : undefined;
      const mcuGnd = mcu ? getPlacedComponentDef(mcu)?.pins.find((p) => p.role === 'gnd') : undefined;
      if (!target || !mcu || !targetGnd || !mcuGnd) break;

      current = {
        ...current,
        wires: [
          ...current.wires,
          {
            id: `wire-autofix-${pass}-${Date.now().toString(36)}`,
            fromComponentId: mcu.id,
            fromPinId: mcuGnd.id,
            toComponentId: target.id,
            toPinId: targetGnd.id,
            color: '#1e293b',
            label: 'GND',
          },
        ],
      };
      appliedFixes.push(`Connected common GND to ${target.label}`);
    } else if (action.type === 'insert-led-resistor') {
      const led = current.components.find((c) => c.id === action.targetComponentId);
      if (!led) break;
      const anodeWire = current.wires.find(
        (w) =>
          (w.fromComponentId === led.id && w.fromPinId === 'A') ||
          (w.toComponentId === led.id && w.toPinId === 'A')
      );
      if (!anodeWire) break;

      const sourceCompId =
        anodeWire.fromComponentId === led.id ? anodeWire.toComponentId : anodeWire.fromComponentId;
      const sourcePinId =
        anodeWire.fromComponentId === led.id ? anodeWire.toPinId : anodeWire.fromPinId;

      const resistorId = `res220-autofix-${pass}-${Date.now().toString(36)}`;
      const resistorComp: PlacedComponent = {
        id: resistorId,
        type: 'resistor-220',
        label: 'R_LED 220Ω',
        x: Math.max(20, Math.round((led.x - 130) / 20) * 20),
        y: Math.round((led.y + 10) / 20) * 20,
      };
      current = {
        ...current,
        components: [...current.components, resistorComp],
        wires: [
          ...current.wires.filter((w) => w.id !== anodeWire.id),
          {
            id: `w-r1-${pass}-${Date.now().toString(36)}`,
            fromComponentId: sourceCompId,
            fromPinId: sourcePinId,
            toComponentId: resistorId,
            toPinId: 'P1',
            color: '#0284c7',
          },
          {
            id: `w-r2-${pass}-${Date.now().toString(36)}`,
            fromComponentId: resistorId,
            fromPinId: 'P2',
            toComponentId: led.id,
            toPinId: 'A',
            color: '#0284c7',
          },
        ],
      };
      appliedFixes.push(`Inserted 220Ω series resistor for ${led.label}`);
    }
  }

  return {
    nextState: current,
    fixedCount: appliedFixes.length,
    appliedFixes,
  };
}

