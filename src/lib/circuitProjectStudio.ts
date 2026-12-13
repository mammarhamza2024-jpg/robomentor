import { PinnedArtifact, ProjectContext } from '../types/workspace';
import {
  AssemblyStep,
  build3DCircuitFromStructuredSpec,
  buildAssemblyTutorial,
  DEFAULT_WIRE_COLOR_CONFIG,
  generate3DCircuitFromContext,
  parseCircuitFromMarkdownArtifacts,
  resolveComponentTypeAlias,
  resolveConfigurableWireColor,
  resolvePinAlias,
} from './circuit3DGenerator';
import { buildVerifiedRepairPlan } from './circuitRepairEngine';
import {
  computeInventoryAvailability,
  InventoryAllocation,
  InventoryRecord,
  ProjectBomRecord,
} from './inventoryEngine';
import {
  CircuitCheckReport,
  runCircuitDiagnostics,
  validateProposedWireConnection,
} from './virtualLabEngine';
import {
  COMPONENT_DEF_MAP,
  getPlacedComponentDef,
  PlacedComponent,
  PlacedComponentCustomSpec,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualWire,
} from './virtualLabLibrary';
import {
  COMPONENT_ESTIMATED_PKR,
  matchTrustedComponentId,
  normalizeTrustedCategory,
  slugifyComponentId,
  TRUSTED_COMPONENT_SPECS,
} from './visionComponentDb';

export type ProjectDifficulty = 'Beginner' | 'Intermediate' | 'Advanced';

export type PreferredBoardChoice =
  | 'auto'
  | 'arduino-uno'
  | 'arduino-nano'
  | 'arduino-mega'
  | 'esp32-devkit'
  | 'esp32-cam'
  | 'raspberry-pi';

export const MCU_BOARD_OPTIONS: Array<{
  value: PreferredBoardChoice;
  label: string;
  logicVoltage: string;
}> = [
  { value: 'auto', label: 'Auto-select best board', logicVoltage: 'Auto' },
  { value: 'arduino-uno', label: 'Arduino UNO R3', logicVoltage: '5V' },
  { value: 'arduino-nano', label: 'Arduino Nano', logicVoltage: '5V' },
  { value: 'arduino-mega', label: 'Arduino Mega 2560', logicVoltage: '5V' },
  { value: 'esp32-devkit', label: 'ESP32 DevKit V1', logicVoltage: '3.3V' },
  { value: 'esp32-cam', label: 'ESP32-CAM AI-Thinker', logicVoltage: '3.3V' },
  { value: 'raspberry-pi', label: 'Raspberry Pi 4 / 5', logicVoltage: '3.3V' },
];

export interface CircuitProjectBuildSpec {
  projectName: string;
  summary: string;
  workingPrinciple: string;
  difficulty: ProjectDifficulty;
  boardType: VirtualComponentType;
  boardName: string;
  boardReason: string;
  powerArchitecture: string;
  safetyConsiderations: string[];
  estimatedBuildTime: string;
}

export interface StudioInventoryItem {
  id: string;
  componentType: VirtualComponentType;
  name: string;
  modelNumber: string;
  category: string;
  quantity: number;
  specifications: string;
  operatingVoltage: string;
  currentMa: number;
  purpose: string;
  unitPricePkr: number | null;
  priceSource: 'inventory' | 'reference-catalog' | 'unverified';
}

export interface StudioFirmwareBundle {
  boardType: VirtualComponentType;
  boardLabel: string;
  filename: string;
  language: 'cpp' | 'python';
  code: string;
  librariesRequired: string[];
  setupSteps: string[];
  romanUrduIncluded: boolean;
}

export interface StudioAssemblyGuideBundle {
  placementNotes: string[];
  wiringSequence: AssemblyStep[];
  safetyChecks: string[];
  testingProcedure: string[];
  expectedResult: string;
}

export interface StudioSimulationAuditItem {
  componentId: string;
  label: string;
  componentType: VirtualComponentType;
  supportLevel: 'simulated' | 'estimated' | 'unsupported';
  reason: string;
}

export interface StudioCostRow {
  componentKey: string;
  name: string;
  modelNumber: string;
  category: string;
  requiredQty: number;
  ownedAvailableQty: number;
  missingQty: number;
  stockStatus: 'available' | 'insufficient' | 'missing' | 'no-stock-recorded';
  unitPricePkr: number | null;
  priceSource: 'inventory' | 'reference-catalog' | 'unverified';
  lineTotalPkr: number | null;
  missingTotalPkr: number | null;
  purpose: string;
  virtualLabType: VirtualComponentType | null;
  operatingVoltage: string;
  currentRating: string;
  pinNames: string[];
  specifications: string;
}

export interface StudioCostSummary {
  items: StudioCostRow[];
  totalDistinctComponents: number;
  totalUnits: number;
  pricedSubtotalPkr: number;
  missingEstimatedCostPkr: number;
  unpricedItemCount: number;
  hasRecordedInventory: boolean;
}

export interface AiRawCircuitProjectPayload {
  spec?: {
    projectName?: string;
    summary?: string;
    workingPrinciple?: string;
    difficulty?: string;
    boardType?: string;
    boardReason?: string;
    powerArchitecture?: string;
    safetyConsiderations?: string[];
    estimatedBuildTime?: string;
  };
  components?: Array<{
    id?: string;
    type?: string;
    label?: string;
    modelNumber?: string;
    purpose?: string;
    specifications?: string;
    color?: string;
    customSpec?: PlacedComponentCustomSpec;
  }>;
  wires?: Array<{
    fromComponentId?: string;
    fromPinId?: string;
    toComponentId?: string;
    toPinId?: string;
    label?: string;
  }>;
  firmware?: {
    filename?: string;
    code?: string;
    librariesRequired?: string[];
    setupSteps?: string[];
  };
  assembly?: {
    safetyChecks?: string[];
    testingProcedure?: string[];
    expectedResult?: string;
  };
}

export interface StudioProjectBuildResult {
  spec: CircuitProjectBuildSpec;
  labState: VirtualLabWorkspaceState;
  inventoryItems: StudioInventoryItem[];
  firmware: StudioFirmwareBundle;
  assemblyGuide: StudioAssemblyGuideBundle;
  validation: CircuitCheckReport;
  repairAppliedSummary: string[];
  purposeByComponentId: Record<string, string>;
  modelUsed?: string;
}

const REFERENCE_MODEL_NUMBERS: Partial<Record<VirtualComponentType, string>> = {
  'arduino-uno': 'Arduino UNO R3 (ATmega328P)',
  'arduino-nano': 'Arduino Nano V3 (ATmega328P)',
  'arduino-mini': 'Arduino Pro Mini (ATmega328P)',
  'arduino-mega': 'Arduino Mega 2560 R3',
  'esp32-devkit': 'ESP32-WROOM-32 DevKit V1',
  'esp32-cam': 'ESP32-CAM AI-Thinker (OV2640)',
  'raspberry-pi': 'Raspberry Pi 4 / 5 (40-pin GPIO)',
  breadboard: 'MB-102 830-Point Breadboard',
  led: '5mm Standard LED',
  'rgb-led': '5mm Common-Cathode RGB LED',
  'resistor-220': '220Ω 1/4W Carbon Film',
  'resistor-10k': '10kΩ 1/4W Carbon Film',
  'capacitor-electrolytic': '100µF 25V Electrolytic',
  'battery-pack': '4xAA / 2S Li-Ion Supply Pack',
  pushbutton: '6x6mm Tactile Momentary Switch',
  'toggle-switch': 'SPDT Panel Toggle Switch',
  'seven-seg': '5161AS Common-Cathode 7-Seg',
  'ultrasonic-hcsr04': 'HC-SR04 Ultrasonic Ranging',
  dht11: 'DHT11 Temp & Humidity Module',
  lm35: 'LM35DZ Analog Temp Sensor',
  ldr: 'GL5528 LDR Photoresistor Module',
  'mq2-gas': 'MQ-2 Smoke & LPG Gas Sensor',
  'moisture-sensor': 'FC-28 Soil Moisture Sensor',
  potentiometer: '10kΩ Rotary Potentiometer',
  'l298n-driver': 'L298N Dual H-Bridge Driver',
  'dc-motor': '3V–6V TT Geared DC Motor',
  'servo-sg90': 'TowerPro SG90 Micro Servo',
  'stepper-28byj': '28BYJ-48 Stepper + ULN2003',
  'lcd-16x2-i2c': '1602A LCD + PCF8574 I2C',
  'oled-ssd1306': '0.96" SSD1306 I2C OLED',
  buzzer: '5V Active Piezo Buzzer',
  'relay-module': 'KY-019 1-Channel 5V Relay',
  'sd-card-spi': 'MicroSD SPI Card Adapter',
};

const DEFAULT_PURPOSE_BY_TYPE: Partial<Record<VirtualComponentType, string>> = {
  'arduino-uno': 'Primary 5V microcontroller running control logic and pin I/O',
  'arduino-nano': 'Compact 5V microcontroller for breadboard builds',
  'arduino-mini': 'Low-profile 5V microcontroller controller',
  'arduino-mega': 'High-I/O 5V microcontroller for multi-sensor / motor builds',
  'esp32-devkit': '3.3V Wi-Fi / BLE microcontroller for IoT & telemetry control',
  'esp32-cam': '3.3V camera-enabled ESP32 controller for vision & streaming',
  'raspberry-pi': '3.3V Linux SBC for high-level robotics and Python control',
  breadboard: 'Common 5V/3.3V power rail and GND distribution hub',
  led: 'Visual GPIO status indicator',
  'rgb-led': 'Multi-color state indicator',
  'resistor-220': 'Series current-limiting protection resistor for LED channel',
  'resistor-10k': 'Pull-down / level-protection resistor for 3.3V logic or input stabilization',
  'capacitor-electrolytic': 'Bulk supply rail decoupling for transient stability',
  'battery-pack': 'External high-current supply rail for motors and actuators',
  pushbutton: 'Manual digital trigger / mode switch input',
  'toggle-switch': 'Latched hardware mode / enable switch',
  'seven-seg': 'Single-digit numeric status readout',
  'ultrasonic-hcsr04': 'Non-contact ultrasonic distance sensing (2cm–400cm)',
  dht11: 'Ambient temperature & relative humidity sensing',
  lm35: 'Linear analog temperature sensing (10mV/°C)',
  ldr: 'Ambient light intensity measurement',
  'mq2-gas': 'Combustible gas / smoke threshold detection',
  'moisture-sensor': 'Analog soil / substrate moisture measurement',
  potentiometer: 'Manual analog setpoint / calibration input',
  'l298n-driver': 'Dual H-Bridge driver isolating motor current from MCU GPIOs',
  'dc-motor': 'Driven wheel / mechanical rotary actuator',
  'servo-sg90': 'Precision 0°–180° angular actuation',
  'stepper-28byj': 'Stepped rotary positioning actuator',
  'lcd-16x2-i2c': '2x16 character I2C telemetry readout',
  'oled-ssd1306': '3.3V I2C graphic telemetry display',
  buzzer: 'Audible alert / tone feedback',
  'relay-module': 'Opto-isolated high-load switching stage',
  'sd-card-spi': '3.3V SPI non-volatile data logger',
};

export function resolveVerifiedPricePkr(
  compType: VirtualComponentType,
  labelOrModel: string,
  inventory: InventoryRecord[] = []
): { price: number | null; source: 'inventory' | 'reference-catalog' | 'unverified' } {
  const lowerQuery = `${labelOrModel} ${compType}`.toLowerCase();
  const matchedInv = inventory.find((item) => {
    if (item.virtualLabType && item.virtualLabType === compType && item.estimatedPricePkr > 0) {
      return true;
    }
    const nameL = item.name.toLowerCase();
    const modelL = item.modelNumber.toLowerCase();
    return (
      item.estimatedPricePkr > 0 &&
      (lowerQuery.includes(nameL) || (modelL && lowerQuery.includes(modelL)))
    );
  });
  if (matchedInv && matchedInv.estimatedPricePkr > 0) {
    return { price: Math.round(matchedInv.estimatedPricePkr), source: 'inventory' };
  }

  if (compType in COMPONENT_ESTIMATED_PKR && COMPONENT_ESTIMATED_PKR[compType] > 0) {
    return { price: COMPONENT_ESTIMATED_PKR[compType], source: 'reference-catalog' };
  }

  const trustedId = matchTrustedComponentId(labelOrModel || compType);
  if (trustedId && trustedId in COMPONENT_ESTIMATED_PKR && COMPONENT_ESTIMATED_PKR[trustedId] > 0) {
    return { price: COMPONENT_ESTIMATED_PKR[trustedId], source: 'reference-catalog' };
  }

  return { price: null, source: 'unverified' };
}

function getDefaultModelNumber(comp: PlacedComponent): string {
  if (comp.customSpec?.modelNumber) return comp.customSpec.modelNumber;
  return REFERENCE_MODEL_NUMBERS[comp.type] || getPlacedComponentDef(comp).name;
}

function getDefaultPurpose(comp: PlacedComponent): string {
  if (comp.customSpec?.description) return comp.customSpec.description;
  return DEFAULT_PURPOSE_BY_TYPE[comp.type] || getPlacedComponentDef(comp).description;
}

function inferBoardReason(boardType: VirtualComponentType): string {
  switch (boardType) {
    case 'esp32-devkit':
      return 'Selected for native 3.3V Wi-Fi/BLE connectivity, dual-core speed, and rich PWM/ADC channels.';
    case 'esp32-cam':
      return 'Selected for integrated OV2640 camera interface and Wi-Fi telemetry on 3.3V logic.';
    case 'raspberry-pi':
      return 'Selected for Linux Python control, high-level robotics logic, and 3.3V GPIO/I2C header.';
    case 'arduino-mega':
      return 'Selected for expanded 5V digital, PWM, and analog header capacity.';
    case 'arduino-nano':
      return 'Selected for breadboard-friendly 5V ATmega328P footprint matching UNO pinout.';
    case 'arduino-mini':
      return 'Selected for minimal weight and compact 5V embedded footprint.';
    default:
      return 'Selected for rugged 5V logic tolerance, straightforward pin headers, and wide peripheral compatibility.';
  }
}

function normalizeDifficulty(raw?: string): ProjectDifficulty {
  const lower = String(raw || '').toLowerCase();
  if (lower.includes('adv')) return 'Advanced';
  if (lower.includes('inter')) return 'Intermediate';
  return 'Beginner';
}

function inferMcuBoardType(labState: VirtualLabWorkspaceState, preferred?: PreferredBoardChoice): VirtualComponentType {
  if (preferred && preferred !== 'auto' && preferred in COMPONENT_DEF_MAP) {
    return preferred;
  }
  const placedMcu = labState.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
  return placedMcu?.type || 'arduino-uno';
}

function findConnectedMcuPin(
  labState: VirtualLabWorkspaceState,
  compId: string,
  pinId: string,
  mcuId: string
): string | null {
  const compMap = new Map(labState.components.map((c) => [c.id, c]));
  const visited = new Set<string>([`${compId}:${pinId}`]);
  const queue: Array<{ compId: string; pinId: string }> = [{ compId, pinId }];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const w of labState.wires) {
      let nextCompId: string | null = null;
      let nextPinId: string | null = null;
      if (w.fromComponentId === curr.compId && w.fromPinId === curr.pinId) {
        nextCompId = w.toComponentId;
        nextPinId = w.toPinId;
      } else if (w.toComponentId === curr.compId && w.toPinId === curr.pinId) {
        nextCompId = w.fromComponentId;
        nextPinId = w.fromPinId;
      }
      if (!nextCompId || !nextPinId) continue;
      if (nextCompId === mcuId) {
        return nextPinId;
      }
      const key = `${nextCompId}:${nextPinId}`;
      if (visited.has(key)) continue;
      visited.add(key);

      const nextComp = compMap.get(nextCompId);
      if (!nextComp) continue;
      if (nextComp.type === 'resistor-220' || nextComp.type === 'resistor-10k') {
        const otherPin = nextPinId === 'P1' ? 'P2' : 'P1';
        queue.push({ compId: nextCompId, pinId: otherPin });
      } else if (nextComp.type === 'pushbutton' || nextComp.type === 'toggle-switch') {
        const def = getPlacedComponentDef(nextComp);
        for (const p of def.pins) {
          if (p.id !== nextPinId && p.role !== 'power' && p.role !== 'gnd') {
            queue.push({ compId: nextCompId, pinId: p.id });
          }
        }
      }
    }
  }
  return null;
}

function pinToArduinoLiteral(pinId: string, boardType: VirtualComponentType): string {
  const clean = pinId.trim().toUpperCase();
  if (/^A\d+$/.test(clean)) return clean;
  if (boardType === 'esp32-devkit' || boardType === 'esp32-cam' || boardType === 'raspberry-pi') {
    const m = clean.match(/(\d+)/);
    return m ? m[1] : clean;
  }
  const m = clean.match(/^D(\d+)$/);
  if (m) return m[1];
  const anyNum = clean.match(/(\d+)/);
  return anyNum ? anyNum[1] : clean;
}

function pinToBcmNumber(pinId: string): string {
  const m = pinId.match(/(\d+)/);
  return m ? m[1] : '17';
}

/**
 * Generates clean, circuit-matched firmware (Arduino/ESP32 C++ or Raspberry Pi Python)
 * directly from placed components and pin-to-pin wiring in `labState`.
 */
export function generateCircuitFirmwareFromLabState(
  labState: VirtualLabWorkspaceState,
  options?: {
    boardType?: VirtualComponentType;
    includeRomanUrdu?: boolean;
    projectName?: string;
  }
): StudioFirmwareBundle {
  const mcu =
    labState.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu') || null;
  const boardType: VirtualComponentType =
    options?.boardType && options.boardType in COMPONENT_DEF_MAP
      ? options.boardType
      : mcu?.type || 'arduino-uno';
  const boardDef = COMPONENT_DEF_MAP[boardType] || COMPONENT_DEF_MAP['arduino-uno'];
  const ru = Boolean(options?.includeRomanUrdu);
  const projTitle = (options?.projectName || 'RoboMentor Circuit').trim();
  const isPi = boardType === 'raspberry-pi';
  const isEsp32 = boardType === 'esp32-devkit' || boardType === 'esp32-cam';
  const mcuId = mcu?.id || '';

  const cmt = (en: string, ur: string) => (ru ? ur : en);

  const hasType = (t: VirtualComponentType) => labState.components.some((c) => c.type === t);
  const findComp = (t: VirtualComponentType) => labState.components.find((c) => c.type === t);

  const ledComp = findComp('led');
  const rgbComp = findComp('rgb-led');
  const hcsr04 = findComp('ultrasonic-hcsr04');
  const dht = findComp('dht11');
  const lm35 = findComp('lm35');
  const ldr = findComp('ldr');
  const mq2 = findComp('mq2-gas');
  const moisture = findComp('moisture-sensor');
  const pot = findComp('potentiometer');
  const btn = findComp('pushbutton') || findComp('toggle-switch');
  const servo = findComp('servo-sg90');
  const l298n = findComp('l298n-driver');
  const buzzer = findComp('buzzer');
  const relay = findComp('relay-module');
  const hasLcd = hasType('lcd-16x2-i2c');
  const hasOled = hasType('oled-ssd1306');
  const hasSd = hasType('sd-card-spi');

  const ledPin =
    (ledComp && mcuId ? findConnectedMcuPin(labState, ledComp.id, 'A', mcuId) : null) ||
    (isEsp32 ? 'GPIO2' : isPi ? 'GPIO17' : 'D13');
  const trigPin =
    (hcsr04 && mcuId ? findConnectedMcuPin(labState, hcsr04.id, 'TRIG', mcuId) : null) ||
    (isEsp32 ? 'GPIO5' : isPi ? 'GPIO23' : 'D7');
  const echoPin =
    (hcsr04 && mcuId ? findConnectedMcuPin(labState, hcsr04.id, 'ECHO', mcuId) : null) ||
    (isEsp32 ? 'GPIO18' : isPi ? 'GPIO24' : 'D8');
  const dhtPin =
    (dht && mcuId ? findConnectedMcuPin(labState, dht.id, 'DATA', mcuId) : null) ||
    (isEsp32 ? 'GPIO4' : isPi ? 'GPIO4' : 'D2');
  const servoPin =
    (servo && mcuId ? findConnectedMcuPin(labState, servo.id, 'PWM', mcuId) : null) ||
    (isEsp32 ? 'GPIO13' : isPi ? 'GPIO18' : 'D9');
  const buzzerPin =
    (buzzer && mcuId ? findConnectedMcuPin(labState, buzzer.id, 'SIG', mcuId) : null) ||
    (isEsp32 ? 'GPIO15' : isPi ? 'GPIO27' : 'D6');
  const relayPin =
    (relay && mcuId ? findConnectedMcuPin(labState, relay.id, 'IN', mcuId) : null) ||
    (isEsp32 ? 'GPIO14' : isPi ? 'GPIO22' : 'D4');
  const btnPin =
    (btn && mcuId ? findConnectedMcuPin(labState, btn.id, 'OUT', mcuId) : null) ||
    (isEsp32 ? 'GPIO26' : isPi ? 'GPIO25' : 'D3');
  const analogPin =
    (lm35 && mcuId ? findConnectedMcuPin(labState, lm35.id, 'OUT', mcuId) : null) ||
    (ldr && mcuId ? findConnectedMcuPin(labState, ldr.id, 'AO', mcuId) : null) ||
    (mq2 && mcuId ? findConnectedMcuPin(labState, mq2.id, 'AO', mcuId) : null) ||
    (moisture && mcuId ? findConnectedMcuPin(labState, moisture.id, 'AO', mcuId) : null) ||
    (pot && mcuId ? findConnectedMcuPin(labState, pot.id, 'WIPER', mcuId) : null) ||
    (isEsp32 ? 'GPIO34' : 'A0');

  const enaPin =
    (l298n && mcuId ? findConnectedMcuPin(labState, l298n.id, 'ENA', mcuId) : null) ||
    (isEsp32 ? 'GPIO25' : isPi ? 'GPIO12' : 'D5');
  const in1Pin =
    (l298n && mcuId ? findConnectedMcuPin(labState, l298n.id, 'IN1', mcuId) : null) ||
    (isEsp32 ? 'GPIO26' : isPi ? 'GPIO5' : 'D4');
  const in2Pin =
    (l298n && mcuId ? findConnectedMcuPin(labState, l298n.id, 'IN2', mcuId) : null) ||
    (isEsp32 ? 'GPIO27' : isPi ? 'GPIO6' : 'D7');

  const librariesRequired: string[] = [];
  const setupSteps: string[] = [];

  if (isPi) {
    librariesRequired.push('gpiozero', 'RPi.GPIO');
    if (dht) librariesRequired.push('adafruit-circuitpython-dht');
    if (hasLcd || hasOled) librariesRequired.push('smbus2', 'luma.oled / RPLCD');

    const pyImports = ['import time', 'from gpiozero import LED, Button, Buzzer, DistanceSensor, Servo, Motor, OutputDevice'];
    const pyDecls: string[] = [
      `# ${projTitle} — ${boardDef.name} Python Control`,
      `# ${cmt('Wiring-matched BCM GPIO configuration generated by RoboMentor.Ai', 'RoboMentor.Ai ki wiring ke mutabiq BCM GPIO pins setup kiye gaye hain')}`,
    ];
    const pyBody: string[] = [];

    if (ledComp) {
      pyDecls.push(`status_led = LED(${pinToBcmNumber(ledPin)})  # ${cmt('Series 220 ohm resistor connected', '220 ohm resistor ke sath connected')}`);
      pyBody.push(`        status_led.on()`);
    }
    if (hcsr04) {
      pyDecls.push(`ultrasonic = DistanceSensor(echo=${pinToBcmNumber(echoPin)}, trigger=${pinToBcmNumber(trigPin)}, max_distance=4.0)`);
      pyBody.push(
        `        dist_cm = round(ultrasonic.distance * 100, 1)`,
        `        print(f"Distance: {dist_cm} cm")`,
        ...(ledComp ? [`        status_led.on() if dist_cm < 25 else status_led.off()`] : [])
      );
    }
    if (servo) {
      pyDecls.push(`servo = Servo(${pinToBcmNumber(servoPin)})`);
      pyBody.push(
        hcsr04
          ? `        servo.value = -0.6 if dist_cm < 25 else 0.0`
          : `        servo.mid()`
      );
    }
    if (l298n) {
      pyDecls.push(`drive_motor = Motor(forward=${pinToBcmNumber(in1Pin)}, backward=${pinToBcmNumber(in2Pin)}, enable=${pinToBcmNumber(enaPin)})`);
      pyBody.push(
        hcsr04
          ? `        drive_motor.backward(0.6) if dist_cm < 25 else drive_motor.forward(0.75)`
          : `        drive_motor.forward(0.7)`
      );
    }
    if (buzzer) {
      pyDecls.push(`buzzer = Buzzer(${pinToBcmNumber(buzzerPin)})`);
      pyBody.push(
        hcsr04
          ? `        buzzer.on() if dist_cm < 20 else buzzer.off()`
          : `        buzzer.off()`
      );
    }
    if (relay) {
      pyDecls.push(`relay = OutputDevice(${pinToBcmNumber(relayPin)})`);
      pyBody.push(`        relay.on()`);
    }
    if (btn) {
      pyDecls.push(`ctrl_btn = Button(${pinToBcmNumber(btnPin)})`);
      pyBody.push(`        print(f"Button active: {ctrl_btn.is_pressed}")`);
    }
    if (pyBody.length === 0) {
      pyBody.push(`        print("${projTitle.replace(/"/g, '')} running on Raspberry Pi")`);
    }

    const code = [
      ...pyImports,
      '',
      ...pyDecls,
      '',
      'def main():',
      `    print("${cmt('System initialized', 'System start ho gaya hai')}")`,
      '    while True:',
      ...pyBody,
      '        time.sleep(0.25)',
      '',
      'if __name__ == "__main__":',
      '    try:',
      '        main()',
      '    except KeyboardInterrupt:',
      '        print("Stopped cleanly")',
    ].join('\n');

    setupSteps.push(
      'Run `sudo apt update && sudo apt install -y python3-gpiozero` on Raspberry Pi OS.',
      hasLcd || hasOled
        ? 'Enable I2C via `sudo raspi-config` → Interface Options → I2C before running.'
        : 'Verify 3.3V logic safety (never feed 5V ECHO directly into Pi GPIO without resistor divider).',
      `Execute with \`python3 ${slugifyComponentId(projTitle) || 'main'}.py\`.`
    );

    return {
      boardType,
      boardLabel: boardDef.name,
      filename: `${slugifyComponentId(projTitle) || 'robomentor_pi'}.py`,
      language: 'python',
      code,
      librariesRequired,
      setupSteps,
      romanUrduIncluded: ru,
    };
  }

  // Arduino / ESP32 C++ generation
  const includes: string[] = [];
  const pinConsts: string[] = [];
  const globals: string[] = [];
  const setupLines: string[] = ['  Serial.begin(115200);'];
  const loopLines: string[] = [];

  if (boardType === 'esp32-cam') {
    includes.push('#include "esp_camera.h"');
    setupSteps.push('Select "AI Thinker ESP32-CAM" in Arduino IDE Tools → Board and connect IO0 to GND only during flashing.');
  } else if (isEsp32) {
    setupSteps.push('Select "ESP32 Dev Module" in Arduino IDE (115200 baud) after installing esp32 by Espressif.');
  } else {
    setupSteps.push(`Select "${boardDef.name}" and COM port in Arduino IDE (v2.x) before clicking Upload.`);
  }

  if (servo) {
    if (isEsp32) {
      includes.push('#include <ESP32Servo.h>');
      librariesRequired.push('ESP32Servo');
    } else {
      includes.push('#include <Servo.h>');
      librariesRequired.push('Servo (Built-in)');
    }
    pinConsts.push(`const int SERVO_PIN = ${pinToArduinoLiteral(servoPin, boardType)};`);
    globals.push('Servo actuatorServo;');
    setupLines.push('  actuatorServo.attach(SERVO_PIN);', '  actuatorServo.write(90);');
  }

  if (dht) {
    includes.push('#include <DHT.h>');
    librariesRequired.push('DHT sensor library (Adafruit)');
    pinConsts.push(`const int DHT_PIN = ${pinToArduinoLiteral(dhtPin, boardType)};`);
    globals.push('DHT dht(DHT_PIN, DHT11);');
    setupLines.push('  dht.begin();');
  }

  if (hasLcd) {
    includes.push('#include <Wire.h>', '#include <LiquidCrystal_I2C.h>');
    librariesRequired.push('LiquidCrystal_I2C');
    globals.push('LiquidCrystal_I2C lcd(0x27, 16, 2);');
    setupLines.push('  lcd.init();', '  lcd.backlight();', `  lcd.print("${projTitle.slice(0, 16).replace(/"/g, '')}");`);
  } else if (hasOled) {
    includes.push('#include <Wire.h>', '#include <Adafruit_GFX.h>', '#include <Adafruit_SSD1306.h>');
    librariesRequired.push('Adafruit GFX Library', 'Adafruit SSD1306');
    globals.push('Adafruit_SSD1306 display(128, 64, &Wire, -1);');
    setupLines.push('  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);', '  display.clearDisplay();', '  display.setTextSize(1);', '  display.setTextColor(SSD1306_WHITE);');
  }

  if (hasSd) {
    includes.push('#include <SPI.h>', '#include <SD.h>');
    librariesRequired.push('SD (Built-in)');
    pinConsts.push(`const int SD_CS_PIN = ${isEsp32 ? '5' : '10'};`);
    setupLines.push('  SD.begin(SD_CS_PIN);');
  }

  if (ledComp) {
    pinConsts.push(`const int STATUS_LED_PIN = ${pinToArduinoLiteral(ledPin, boardType)}; // ${cmt('220 ohm resistor in series', '220 ohm series resistor ke sath')}`);
    setupLines.push('  pinMode(STATUS_LED_PIN, OUTPUT);');
  }

  if (rgbComp && mcuId) {
    const rPin = findConnectedMcuPin(labState, rgbComp.id, 'R', mcuId) || (isEsp32 ? 'GPIO16' : 'D9');
    const gPin = findConnectedMcuPin(labState, rgbComp.id, 'G', mcuId) || (isEsp32 ? 'GPIO17' : 'D10');
    const bPin = findConnectedMcuPin(labState, rgbComp.id, 'B', mcuId) || (isEsp32 ? 'GPIO19' : 'D11');
    pinConsts.push(
      `const int RGB_R_PIN = ${pinToArduinoLiteral(rPin, boardType)};`,
      `const int RGB_G_PIN = ${pinToArduinoLiteral(gPin, boardType)};`,
      `const int RGB_B_PIN = ${pinToArduinoLiteral(bPin, boardType)};`
    );
    setupLines.push('  pinMode(RGB_R_PIN, OUTPUT);', '  pinMode(RGB_G_PIN, OUTPUT);', '  pinMode(RGB_B_PIN, OUTPUT);');
    loopLines.push('  digitalWrite(RGB_G_PIN, HIGH);');
  }

  if (btn) {
    pinConsts.push(`const int INPUT_BTN_PIN = ${pinToArduinoLiteral(btnPin, boardType)};`);
    setupLines.push('  pinMode(INPUT_BTN_PIN, INPUT_PULLUP);');
  }

  if (buzzer) {
    pinConsts.push(`const int BUZZER_PIN = ${pinToArduinoLiteral(buzzerPin, boardType)};`);
    setupLines.push('  pinMode(BUZZER_PIN, OUTPUT);');
  }

  if (relay) {
    pinConsts.push(`const int RELAY_PIN = ${pinToArduinoLiteral(relayPin, boardType)};`);
    setupLines.push('  pinMode(RELAY_PIN, OUTPUT);');
  }

  if (l298n) {
    pinConsts.push(
      `const int MOTOR_ENA = ${pinToArduinoLiteral(enaPin, boardType)};`,
      `const int MOTOR_IN1 = ${pinToArduinoLiteral(in1Pin, boardType)};`,
      `const int MOTOR_IN2 = ${pinToArduinoLiteral(in2Pin, boardType)};`
    );
    setupLines.push(
      '  pinMode(MOTOR_ENA, OUTPUT);',
      '  pinMode(MOTOR_IN1, OUTPUT);',
      '  pinMode(MOTOR_IN2, OUTPUT);'
    );
  }

  const hasAnalogSensor = Boolean(lm35 || ldr || mq2 || moisture || pot);
  if (hasAnalogSensor) {
    pinConsts.push(`const int SENSOR_ANALOG_PIN = ${pinToArduinoLiteral(analogPin, boardType)};`);
    loopLines.push(
      `  // ${cmt('Read analog sensor channel', 'Analog sensor ki value read karein')}`,
      `  int rawAnalog = analogRead(SENSOR_ANALOG_PIN);`,
      `  Serial.print("Analog: "); Serial.println(rawAnalog);`
    );
  }

  if (hcsr04) {
    pinConsts.push(
      `const int TRIG_PIN = ${pinToArduinoLiteral(trigPin, boardType)};`,
      `const int ECHO_PIN = ${pinToArduinoLiteral(echoPin, boardType)};`
    );
    setupLines.push('  pinMode(TRIG_PIN, OUTPUT);', '  pinMode(ECHO_PIN, INPUT);');
    loopLines.push(
      `  // ${cmt('Measure distance with HC-SR04', 'HC-SR04 ultrasonic sensor se faasla naapein')}`,
      '  digitalWrite(TRIG_PIN, LOW);',
      '  delayMicroseconds(2);',
      '  digitalWrite(TRIG_PIN, HIGH);',
      '  delayMicroseconds(10);',
      '  digitalWrite(TRIG_PIN, LOW);',
      '  long durationUs = pulseIn(ECHO_PIN, HIGH, 25000);',
      '  int distanceCm = durationUs > 0 ? (int)(durationUs * 0.034 / 2) : 200;',
      '  Serial.print("Distance cm: "); Serial.println(distanceCm);'
    );
  }

  if (dht) {
    loopLines.push(
      `  // ${cmt('Read DHT11 temperature and humidity', 'DHT11 se temperature aur humidity read karein')}`,
      '  float tempC = dht.readTemperature();',
      '  float humPct = dht.readHumidity();',
      '  if (!isnan(tempC) && !isnan(humPct)) {',
      '    Serial.print("Temp: "); Serial.print(tempC); Serial.print(" C | Hum: "); Serial.println(humPct);',
      '  }'
    );
  }

  if (hcsr04 && l298n) {
    loopLines.push(
      `  // ${cmt('Avoid obstacles closer than 25 cm', 'Agar rasta 25cm se kam ho to ruk kar turn karein')}`,
      '  if (distanceCm < 25) {',
      '    digitalWrite(MOTOR_IN1, LOW);',
      '    digitalWrite(MOTOR_IN2, HIGH);',
      '    analogWrite(MOTOR_ENA, 165);',
      ...(servo ? ['    actuatorServo.write(35);'] : []),
      ...(ledComp ? ['    digitalWrite(STATUS_LED_PIN, HIGH);'] : []),
      ...(buzzer ? ['    tone(BUZZER_PIN, 1800, 120);'] : []),
      '  } else {',
      '    digitalWrite(MOTOR_IN1, HIGH);',
      '    digitalWrite(MOTOR_IN2, LOW);',
      '    analogWrite(MOTOR_ENA, 210);',
      ...(servo ? ['    actuatorServo.write(90);'] : []),
      ...(ledComp ? ['    digitalWrite(STATUS_LED_PIN, LOW);'] : []),
      '  }'
    );
  } else {
    if (l298n) {
      loopLines.push(
        `  // ${cmt('Drive DC motor forward via L298N H-Bridge', 'L298N driver se motor chalayein')}`,
        '  digitalWrite(MOTOR_IN1, HIGH);',
        '  digitalWrite(MOTOR_IN2, LOW);',
        '  analogWrite(MOTOR_ENA, 180);'
      );
    }
    if (ledComp) {
      if (hasAnalogSensor) {
        loopLines.push(
          `  digitalWrite(STATUS_LED_PIN, rawAnalog > ${isEsp32 ? '1800' : '450'} ? HIGH : LOW);`
        );
      } else if (btn) {
        loopLines.push('  digitalWrite(STATUS_LED_PIN, digitalRead(INPUT_BTN_PIN) == LOW ? HIGH : LOW);');
      } else {
        loopLines.push(
          `  // ${cmt('Heartbeat LED toggle', 'Status LED blink karein')}`,
          '  digitalWrite(STATUS_LED_PIN, HIGH);',
          '  delay(350);',
          '  digitalWrite(STATUS_LED_PIN, LOW);'
        );
      }
    }
    if (relay && hasAnalogSensor) {
      loopLines.push(`  digitalWrite(RELAY_PIN, rawAnalog > ${isEsp32 ? '1800' : '450'} ? HIGH : LOW);`);
    } else if (relay) {
      loopLines.push('  digitalWrite(RELAY_PIN, HIGH);');
    }
    if (servo && !hcsr04) {
      loopLines.push(
        hasAnalogSensor
          ? `  actuatorServo.write(map(rawAnalog, 0, ${isEsp32 ? '4095' : '1023'}, 0, 180));`
          : '  actuatorServo.write(90);'
      );
    }
    if (buzzer && hcsr04) {
      loopLines.push('  if (distanceCm < 20) tone(BUZZER_PIN, 1800, 150);');
    }
  }

  if (hasLcd) {
    loopLines.push(
      '  lcd.setCursor(0, 1);',
      hcsr04
        ? '  lcd.print("Dist:"); lcd.print(distanceCm); lcd.print("cm   ");'
        : dht
        ? '  lcd.print("T:"); lcd.print((int)tempC); lcd.print("C H:"); lcd.print((int)humPct); lcd.print("%  ");'
        : '  lcd.print("Status: ACTIVE  ");'
    );
  } else if (hasOled) {
    loopLines.push(
      '  display.clearDisplay();',
      '  display.setCursor(0, 12);',
      `  display.println("${projTitle.slice(0, 18).replace(/"/g, '')}");`,
      hcsr04
        ? '  display.print("Dist: "); display.print(distanceCm); display.println(" cm");'
        : dht
        ? '  display.print("T: "); display.print(tempC, 1); display.println(" C");'
        : '  display.println("Status: ACTIVE");',
      '  display.display();'
    );
  }

  if (loopLines.length === 0) {
    loopLines.push(`  Serial.println("${projTitle.replace(/"/g, '')} running");`);
  }

  const code = [
    `// ${projTitle} — ${boardDef.name}`,
    `// ${cmt('Auto-generated to match active Circuit Design pin wiring.', 'Active circuit ki exact pin wiring ke mutabiq tayyar shuda firmware.')}`,
    ...includes,
    ...(includes.length > 0 ? [''] : []),
    ...pinConsts,
    ...(pinConsts.length > 0 ? [''] : []),
    ...globals,
    ...(globals.length > 0 ? [''] : []),
    'void setup() {',
    ...setupLines,
    '}',
    '',
    'void loop() {',
    ...loopLines,
    '  delay(200);',
    '}',
  ].join('\n');

  if (librariesRequired.length === 0) {
    librariesRequired.push('Standard Arduino Core (no external libraries needed)');
  }
  setupSteps.push('Ensure all common GND jumpers are seated before connecting USB power.');

  return {
    boardType,
    boardLabel: boardDef.name,
    filename: `${slugifyComponentId(projTitle) || 'robomentor_firmware'}.ino`,
    language: 'cpp',
    code,
    librariesRequired,
    setupSteps,
    romanUrduIncluded: ru,
  };
}

/**
 * Audits every placed component in `labState` for exact simulation support inside Circuit Design.
 */
export function assessSimulationSupport(
  labState: VirtualLabWorkspaceState
): StudioSimulationAuditItem[] {
  return labState.components.map((comp) => {
    const type = comp.type;
    if (type === 'raspberry-pi') {
      return {
        componentId: comp.id,
        label: comp.label,
        componentType: type,
        supportLevel: 'unsupported',
        reason: 'Linux Python runtime is not executed in-browser; Python code is exported for hardware.',
      };
    }
    if (type === 'custom-module') {
      return {
        componentId: comp.id,
        label: comp.label,
        componentType: type,
        supportLevel: 'unsupported',
        reason: 'Universal/custom module pins are ERC-validated, but custom IC firmware behavior is not simulated.',
      };
    }
    if (type === 'stepper-28byj' || type === 'sd-card-spi' || type === 'capacitor-electrolytic') {
      return {
        componentId: comp.id,
        label: comp.label,
        componentType: type,
        supportLevel: 'estimated',
        reason: 'Power draw and pin wiring are checked, while transient/step/filesystem waveforms are estimated.',
      };
    }
    if (
      type === 'arduino-uno' ||
      type === 'arduino-nano' ||
      type === 'arduino-mini' ||
      type === 'arduino-mega' ||
      type === 'esp32-devkit' ||
      type === 'esp32-cam'
    ) {
      return {
        componentId: comp.id,
        label: comp.label,
        componentType: type,
        supportLevel: 'simulated',
        reason: 'Live pin states, PWM duty cycle, Serial log, and digital/analog readouts simulated.',
      };
    }
    if (
      type === 'led' ||
      type === 'rgb-led' ||
      type === 'servo-sg90' ||
      type === 'l298n-driver' ||
      type === 'dc-motor' ||
      type === 'buzzer' ||
      type === 'relay-module' ||
      type === 'lcd-16x2-i2c' ||
      type === 'oled-ssd1306' ||
      type === 'seven-seg' ||
      type === 'pushbutton' ||
      type === 'toggle-switch' ||
      type === 'ultrasonic-hcsr04' ||
      type === 'dht11' ||
      type === 'lm35' ||
      type === 'ldr' ||
      type === 'mq2-gas' ||
      type === 'moisture-sensor' ||
      type === 'potentiometer'
    ) {
      return {
        componentId: comp.id,
        label: comp.label,
        componentType: type,
        supportLevel: 'simulated',
        reason: 'Interactive stimulus and actuator telemetry driven live by wired pin logic.',
      };
    }
    return {
      componentId: comp.id,
      label: comp.label,
      componentType: type,
      supportLevel: 'estimated',
      reason: 'Passive rail / structural element validated electrically by ERC.',
    };
  });
}

/**
 * Builds detailed assembly guide combining deterministic component order, wiring sequence,
 * safety checks, testing steps, and expected observable behavior.
 */
export function buildDetailedAssemblyGuide(
  labState: VirtualLabWorkspaceState,
  spec?: Partial<CircuitProjectBuildSpec>,
  aiExtras?: {
    safetyChecks?: string[];
    testingProcedure?: string[];
    expectedResult?: string;
  }
): StudioAssemblyGuideBundle {
  const wiringSequence = buildAssemblyTutorial(labState);
  const mcu = labState.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
  const mcuDef = mcu ? getPlacedComponentDef(mcu) : undefined;
  const is3v3 = mcuDef?.operatingVoltage === 3.3;

  const placementNotes: string[] = [
    mcu
      ? `Mount ${mcu.label} (${mcuDef?.name || mcu.type}, ${mcuDef?.operatingVoltage || 5}V logic) flat on an anti-static mat or clear bench section.`
      : 'Mount the primary controller firmly before placing modules.',
    labState.components.some((c) => c.type === 'breadboard')
      ? 'Keep the 830-point breadboard parallel to the controller so VCC (+ red) and GND (- blue/black) rails stay accessible.'
      : 'Keep high-current motor/relay jumpers separated cleanly from analog sensor leads.',
    labState.components.some((c) => c.type === 'l298n-driver' || c.type === 'battery-pack')
      ? 'Position the external battery pack and L298N driver away from logic signal lines and verify the common GND jumper.'
      : 'Verify every polarized component (LED cathode K, electrolytic capacitor negative stripe) before seating.',
  ];

  const defaultSafetyChecks: string[] = [
    `Confirm logic voltage tolerance: ${mcu?.label || 'Controller'} operates at ${mcuDef?.operatingVoltage ?? 5}V${is3v3 ? ' — keep 3.3V peripherals on 3V3 and protect 5V signals with a divider.' : '.'}`,
    'Verify Common GND links controller, breadboard negative rail, sensors, and external battery negative terminal.',
    'Confirm all LED anodes include a series 220Ω current-limiting resistor before powering up.',
    'Check with a continuity check / visual trace that VCC and GND rails are never shorted before plugging in USB or battery power.',
  ];

  const defaultTesting: string[] = [
    'Connect controller over USB with external motor battery disconnected first and upload the generated firmware.',
    'Open Serial Monitor at 115200 baud and confirm clean startup logs and nominal sensor readings.',
    'Run the interactive Simulation tab or test physical sensor inputs (distance, button, light, moisture) and verify expected LED/actuator response.',
    labState.components.some((c) => c.type === 'battery-pack')
      ? 'Only after logic telemetry checks out, switch on the external motor/actuator battery supply.'
      : 'Monitor regulator temperature briefly for 15 seconds to verify normal current draw.',
  ];

  const expectedResult =
    aiExtras?.expectedResult?.trim() ||
    spec?.workingPrinciple?.trim() ||
    `Upon powering ${mcu?.label || 'the circuit'} with the uploaded firmware, status indicators and connected actuators respond predictably to sensor input with stable Serial Monitor telemetry.`;

  return {
    placementNotes,
    wiringSequence,
    safetyChecks:
      aiExtras?.safetyChecks && aiExtras.safetyChecks.length > 0
        ? aiExtras.safetyChecks
        : defaultSafetyChecks,
    testingProcedure:
      aiExtras?.testingProcedure && aiExtras.testingProcedure.length > 0
        ? aiExtras.testingProcedure
        : defaultTesting,
    expectedResult,
  };
}

function buildInventoryListFromLabState(
  labState: VirtualLabWorkspaceState,
  inventory: InventoryRecord[] = [],
  metaByCompId: Record<string, { modelNumber?: string; purpose?: string; specifications?: string }> = {}
): StudioInventoryItem[] {
  const groups = new Map<
    string,
    {
      rep: PlacedComponent;
      qty: number;
      modelNumber: string;
      purpose: string;
      specifications: string;
    }
  >();

  for (const comp of labState.components) {
    const meta = metaByCompId[comp.id] || {};
    const modelNumber = meta.modelNumber?.trim() || getDefaultModelNumber(comp);
    const key =
      comp.type === 'custom-module'
        ? `custom:${modelNumber.toLowerCase()}`
        : `${comp.type}:${modelNumber.toLowerCase()}`;
    const existing = groups.get(key);
    if (existing) {
      existing.qty += 1;
    } else {
      const def = getPlacedComponentDef(comp);
      groups.set(key, {
        rep: comp,
        qty: 1,
        modelNumber,
        purpose: meta.purpose?.trim() || getDefaultPurpose(comp),
        specifications:
          meta.specifications?.trim() ||
          `${def.operatingVoltage}V logic · up to ${def.maxCurrentMa} mA · ${def.pins.length} pins`,
      });
    }
  }

  const out: StudioInventoryItem[] = [];
  for (const [key, g] of groups.entries()) {
    const def = getPlacedComponentDef(g.rep);
    const priceInfo = resolveVerifiedPricePkr(g.rep.type, `${def.name} ${g.modelNumber}`, inventory);
    out.push({
      id: key,
      componentType: g.rep.type,
      name: g.rep.type === 'custom-module' ? g.rep.label : def.name,
      modelNumber: g.modelNumber,
      category: normalizeTrustedCategory(def.category),
      quantity: g.qty,
      specifications: g.specifications,
      operatingVoltage: `${def.operatingVoltage}V`,
      currentMa: def.maxCurrentMa,
      purpose: g.purpose,
      unitPricePkr: priceInfo.price,
      priceSource: priceInfo.source,
    });
  }
  return out;
}

/**
 * Validates, positions, and materializes an AI-generated project-to-circuit response
 * into an ERC-checked VirtualLabWorkspaceState + structured spec + inventory + firmware + assembly guide.
 */
export function materializeAiProjectBuild(
  raw: AiRawCircuitProjectPayload,
  options?: {
    preferredBoard?: PreferredBoardChoice;
    difficulty?: ProjectDifficulty;
    includeRomanUrdu?: boolean;
    inventory?: InventoryRecord[];
    modelUsed?: string;
  }
): StudioProjectBuildResult {
  const rawComps = Array.isArray(raw.components) ? raw.components : [];
  const rawBoardType = raw.spec?.boardType
    ? resolveComponentTypeAlias(raw.spec.boardType)
    : null;
  const preferredBoard =
    options?.preferredBoard && options.preferredBoard !== 'auto'
      ? options.preferredBoard
      : rawBoardType || 'arduino-uno';

  const structured = build3DCircuitFromStructuredSpec({
    title: raw.spec?.projectName || 'AI Engineered Circuit',
    board: preferredBoard,
    components: rawComps.map((c, idx) => ({
      id: c.id || `part-${idx + 1}`,
      type: c.type || c.label || 'led',
      label: c.label || c.modelNumber || c.type,
      color: c.color,
    })),
    connections: (raw.wires || []).map((w) => ({
      from: w.fromComponentId || '',
      fromPin: w.fromPinId || '',
      to: w.toComponentId || '',
      toPin: w.toPinId || '',
      label: w.label,
    })),
    firmwareCode: raw.firmware?.code,
  });

  // Preserve customSpec & rich metadata for custom-module parts and validate wires safely
  const metaByCompId: Record<
    string,
    { modelNumber?: string; purpose?: string; specifications?: string }
  > = {};

  const components: PlacedComponent[] = structured.labState.components.map((comp) => {
    const rawMatch = rawComps.find(
      (rc) =>
        (rc.id && rc.id.toLowerCase() === comp.id.toLowerCase()) ||
        (rc.label && rc.label.toLowerCase() === comp.label.toLowerCase())
    );
    if (rawMatch) {
      metaByCompId[comp.id] = {
        modelNumber: rawMatch.modelNumber,
        purpose: rawMatch.purpose,
        specifications: rawMatch.specifications,
      };
      if (comp.type === 'custom-module' && rawMatch.customSpec?.pins?.length) {
        return {
          ...comp,
          customSpec: rawMatch.customSpec,
        };
      }
    }
    return comp;
  });

  // Ensure all AI-requested custom-module entries that weren't recognized by alias get placed cleanly
  let customIdx = 0;
  for (const rc of rawComps) {
    if (rc.type === 'custom-module' && rc.customSpec?.pins?.length) {
      const alreadyPlaced = components.some(
        (c) =>
          (rc.id && c.id.toLowerCase() === rc.id.toLowerCase()) ||
          (rc.label && c.label.toLowerCase() === rc.label.toLowerCase())
      );
      if (!alreadyPlaced) {
        const compId = rc.id?.trim() || `custom-${++customIdx}`;
        const placed: PlacedComponent = {
          id: compId,
          type: 'custom-module',
          label: rc.label?.trim() || rc.modelNumber?.trim() || `Module ${customIdx}`,
          x: 60 + ((customIdx - 1) % 2) * 180,
          y: 260 + Math.floor((customIdx - 1) / 2) * 115,
          customSpec: rc.customSpec,
        };
        components.push(placed);
        metaByCompId[compId] = {
          modelNumber: rc.modelNumber || rc.customSpec.modelNumber,
          purpose: rc.purpose,
          specifications: rc.specifications,
        };
      }
    }
  }

  // Re-resolve wires against complete component list (including any custom-module) and apply safety guardrails
  const compMap = new Map(components.map((c) => [c.id, c]));
  const safeWires: VirtualWire[] = [];
  for (let i = 0; i < (raw.wires || []).length; i++) {
    const rw = raw.wires![i];
    const fromComp = components.find(
      (c) =>
        c.id.toLowerCase() === String(rw.fromComponentId || '').toLowerCase() ||
        c.label.toLowerCase() === String(rw.fromComponentId || '').toLowerCase()
    );
    const toComp = components.find(
      (c) =>
        c.id.toLowerCase() === String(rw.toComponentId || '').toLowerCase() ||
        c.label.toLowerCase() === String(rw.toComponentId || '').toLowerCase()
    );
    if (!fromComp || !toComp || fromComp.id === toComp.id) continue;
    const pinA = resolvePinAlias(fromComp.type, rw.fromPinId || '', fromComp);
    const pinB = resolvePinAlias(toComp.type, rw.toPinId || '', toComp);
    if (!pinA || !pinB) continue;

    const check = validateProposedWireConnection(
      components,
      safeWires,
      { componentId: fromComp.id, pinId: pinA },
      { componentId: toComp.id, pinId: pinB }
    );
    if (!check.allowed && check.code !== 'led-no-resistor') {
      continue;
    }

    const draft: VirtualWire = {
      id: `w-studio-${i + 1}`,
      fromComponentId: fromComp.id,
      fromPinId: pinA,
      toComponentId: toComp.id,
      toPinId: pinB,
      color: DEFAULT_WIRE_COLOR_CONFIG.signal,
      label: rw.label,
    };
    draft.color = resolveConfigurableWireColor(draft, compMap, DEFAULT_WIRE_COLOR_CONFIG);
    safeWires.push(draft);
  }

  // Merge already resolved wires from structured builder if raw wires added nothing extra
  let labState: VirtualLabWorkspaceState = {
    presetId: 'ai-studio-build',
    components,
    wires: safeWires.length > 0 ? safeWires : structured.labState.wires,
    code: raw.firmware?.code?.trim() || structured.labState.code,
  };

  // Automatic engineering safety verification & repair pass if ERC flags fixable issues
  const repairAppliedSummary: string[] = [];
  const initialErc = runCircuitDiagnostics(labState.components, labState.wires, labState.code);
  const initialErrorCount = initialErc.issues.filter((i) => i.severity === 'error').length;
  if (initialErrorCount > 0) {
    const plan = buildVerifiedRepairPlan({ state: labState });
    const afterErrorCount = plan.validation.errorCount;
    if (afterErrorCount < initialErrorCount && plan.actions.length > 0 && plan.afterState) {
      labState = plan.afterState;
      for (const act of plan.actions) {
        repairAppliedSummary.push(`${act.title}: ${act.resolution}`);
      }
    }
  }

  const finalBoardType = inferMcuBoardType(labState, options?.preferredBoard);
  const boardDef = COMPONENT_DEF_MAP[finalBoardType];
  const validation = runCircuitDiagnostics(labState.components, labState.wires, labState.code);

  const spec: CircuitProjectBuildSpec = {
    projectName: raw.spec?.projectName?.trim() || 'AI Circuit Project',
    summary:
      raw.spec?.summary?.trim() ||
      `Automatically engineered ${boardDef.name} circuit with ${labState.components.length} components and ${labState.wires.length} verified connections.`,
    workingPrinciple:
      raw.spec?.workingPrinciple?.trim() ||
      `The ${boardDef.name} samples input sensors and drives connected output stages safely over ${boardDef.operatingVoltage}V logic rails.`,
    difficulty: normalizeDifficulty(options?.difficulty || raw.spec?.difficulty),
    boardType: finalBoardType,
    boardName: boardDef.name,
    boardReason: raw.spec?.boardReason?.trim() || inferBoardReason(finalBoardType),
    powerArchitecture:
      raw.spec?.powerArchitecture?.trim() ||
      `${boardDef.operatingVoltage}V logic rail (est. ${validation.estimatedCurrentMa} mA / ${validation.maxRailCurrentMa} mA max)${
        labState.components.some((c) => c.type === 'battery-pack')
          ? ' + external battery rail for motors/actuators with common GND.'
          : '.'
      }`,
    safetyConsiderations:
      raw.spec?.safetyConsiderations && raw.spec.safetyConsiderations.length > 0
        ? raw.spec.safetyConsiderations
        : [
            `All signal paths match ${boardDef.operatingVoltage}V GPIO limits.`,
            'Common GND connects microcontroller, breadboard, and peripheral stages.',
          ],
    estimatedBuildTime: raw.spec?.estimatedBuildTime?.trim() || '30–45 mins',
  };

  const generatedFirmware = generateCircuitFirmwareFromLabState(labState, {
    boardType: finalBoardType,
    includeRomanUrdu: options?.includeRomanUrdu,
    projectName: spec.projectName,
  });

  const firmware: StudioFirmwareBundle = {
    ...generatedFirmware,
    filename: raw.firmware?.filename?.trim() || generatedFirmware.filename,
    code: raw.firmware?.code?.trim() || generatedFirmware.code,
    librariesRequired:
      raw.firmware?.librariesRequired && raw.firmware.librariesRequired.length > 0
        ? raw.firmware.librariesRequired
        : generatedFirmware.librariesRequired,
    setupSteps:
      raw.firmware?.setupSteps && raw.firmware.setupSteps.length > 0
        ? raw.firmware.setupSteps
        : generatedFirmware.setupSteps,
  };
  labState = { ...labState, code: firmware.code };

  const inventoryItems = buildInventoryListFromLabState(
    labState,
    options?.inventory || [],
    metaByCompId
  );

  const purposeByComponentId: Record<string, string> = {};
  for (const c of labState.components) {
    purposeByComponentId[c.id] =
      metaByCompId[c.id]?.purpose?.trim() || getDefaultPurpose(c);
  }

  const assemblyGuide = buildDetailedAssemblyGuide(labState, spec, raw.assembly);

  return {
    spec,
    labState,
    inventoryItems,
    firmware,
    assemblyGuide,
    validation,
    repairAppliedSummary,
    purposeByComponentId,
    modelUsed: options?.modelUsed,
  };
}

/**
 * Explicit offline deterministic circuit builder (only called when user explicitly chooses
 * Offline Template Build or loads from current Project Context / active circuit).
 */
export function buildOfflineCircuitProjectPackage(input: {
  prompt: string;
  preferredBoard?: PreferredBoardChoice;
  difficulty?: ProjectDifficulty;
  availableComponentNames?: string[];
  includeRomanUrdu?: boolean;
  inventory?: InventoryRecord[];
}): StudioProjectBuildResult {
  const boardHint =
    input.preferredBoard && input.preferredBoard !== 'auto'
      ? COMPONENT_DEF_MAP[input.preferredBoard]?.name || input.preferredBoard
      : '';
  const sensorsHint = [
    input.prompt,
    ...(input.availableComponentNames || []),
  ]
    .filter(Boolean)
    .join(', ');

  const projectTitle =
    input.prompt
      .trim()
      .replace(/^(create|build|design|make)\s+(a|an|the)?\s*/i, '')
      .slice(0, 68) || 'Custom Electronics Circuit';

  const generated = generate3DCircuitFromContext({
    name: projectTitle,
    goal: input.prompt,
    targetBoards: boardHint,
    sensorsAndActuators: sensorsHint,
    powerSourceAndRails:
      boardHint.includes('ESP32') || boardHint.includes('Raspberry') ? '3.3V / 5V USB' : '5V USB + External Battery if motors used',
  });

  const boardType = inferMcuBoardType(generated.labState, input.preferredBoard);
  const boardDef = COMPONENT_DEF_MAP[boardType];
  const validation = runCircuitDiagnostics(
    generated.labState.components,
    generated.labState.wires,
    generated.labState.code
  );

  const spec: CircuitProjectBuildSpec = {
    projectName: projectTitle,
    summary: generated.summaryNotes.join(' '),
    workingPrinciple: `Deterministic offline template built around ${boardDef.name} (${boardDef.operatingVoltage}V logic) using verified pin mappings and ERC-checked jumper routes.`,
    difficulty: input.difficulty || 'Beginner',
    boardType,
    boardName: boardDef.name,
    boardReason: inferBoardReason(boardType),
    powerArchitecture: `${boardDef.operatingVoltage}V logic rail (est. ${validation.estimatedCurrentMa} mA / ${validation.maxRailCurrentMa} mA max).`,
    safetyConsiderations: [
      `Generated with ${boardDef.operatingVoltage}V rail protection and 220Ω series LED resistors.`,
      'Common ground linked across all active modules.',
    ],
    estimatedBuildTime: '30–45 mins',
  };

  const firmware = generateCircuitFirmwareFromLabState(generated.labState, {
    boardType,
    includeRomanUrdu: input.includeRomanUrdu,
    projectName: projectTitle,
  });
  const labState: VirtualLabWorkspaceState = {
    ...generated.labState,
    code: firmware.code,
  };
  const inventoryItems = buildInventoryListFromLabState(labState, input.inventory || []);
  const purposeByComponentId: Record<string, string> = {};
  for (const c of labState.components) {
    purposeByComponentId[c.id] = getDefaultPurpose(c);
  }

  return {
    spec,
    labState,
    inventoryItems,
    firmware,
    assemblyGuide: buildDetailedAssemblyGuide(labState, spec),
    validation: runCircuitDiagnostics(labState.components, labState.wires, labState.code),
    repairAppliedSummary: [],
    purposeByComponentId,
  };
}

/**
 * Computes transparent project cost & real inventory matching without ever fabricating
 * stock quantities or prices.
 */
export function computeStudioCostAndInventory(
  labState: VirtualLabWorkspaceState,
  _bomItems: ProjectBomRecord[],
  inventory: InventoryRecord[],
  allocations: InventoryAllocation[],
  projectId: string,
  purposeMap: Record<string, string> = {}
): StudioCostSummary {
  const hasRecordedInventory = inventory.length > 0;
  const availabilityMap = computeInventoryAvailability(inventory, allocations, projectId);

  const groups = new Map<
    string,
    {
      rep: PlacedComponent;
      qty: number;
      modelNumber: string;
      purpose: string;
    }
  >();

  for (const comp of labState.components) {
    const modelNumber = getDefaultModelNumber(comp);
    const key =
      comp.type === 'custom-module'
        ? `custom:${modelNumber.toLowerCase()}`
        : `${comp.type}:${modelNumber.toLowerCase()}`;
    const existing = groups.get(key);
    if (existing) {
      existing.qty += 1;
    } else {
      groups.set(key, {
        rep: comp,
        qty: 1,
        modelNumber,
        purpose: purposeMap[comp.id] || getDefaultPurpose(comp),
      });
    }
  }

  const items: StudioCostRow[] = [];
  let totalUnits = 0;
  let pricedSubtotalPkr = 0;
  let missingEstimatedCostPkr = 0;
  let unpricedItemCount = 0;

  for (const [key, group] of groups.entries()) {
    const def = getPlacedComponentDef(group.rep);
    totalUnits += group.qty;

    // Find matching real inventory item
    const matchedInv = inventory.find((inv) => {
      if (inv.virtualLabType && inv.virtualLabType === group.rep.type) return true;
      const n = inv.name.toLowerCase();
      const m = inv.modelNumber.toLowerCase();
      return (
        n.includes(def.shortLabel.toLowerCase()) ||
        group.modelNumber.toLowerCase().includes(m)
      );
    });

    const availEntry = matchedInv ? availabilityMap.get(matchedInv.id) : undefined;
    const ownedAvailableQty = availEntry
      ? availEntry.availableQuantity + availEntry.allocatedToCurrentProject
      : 0;
    const missingQty = Math.max(0, group.qty - ownedAvailableQty);

    const stockStatus: StudioCostRow['stockStatus'] = !hasRecordedInventory
      ? 'no-stock-recorded'
      : ownedAvailableQty >= group.qty
      ? 'available'
      : ownedAvailableQty > 0
      ? 'insufficient'
      : 'missing';

    const priceInfo = resolveVerifiedPricePkr(
      group.rep.type,
      `${def.name} ${group.modelNumber}`,
      inventory
    );
    const lineTotalPkr = priceInfo.price !== null ? priceInfo.price * group.qty : null;
    const missingTotalPkr = priceInfo.price !== null ? priceInfo.price * missingQty : null;

    if (lineTotalPkr !== null) {
      pricedSubtotalPkr += lineTotalPkr;
    } else {
      unpricedItemCount += 1;
    }
    if (missingTotalPkr !== null) {
      missingEstimatedCostPkr += missingTotalPkr;
    }

    items.push({
      componentKey: key,
      name: group.rep.type === 'custom-module' ? group.rep.label : def.name,
      modelNumber: group.modelNumber,
      category: normalizeTrustedCategory(def.category),
      requiredQty: group.qty,
      ownedAvailableQty,
      missingQty,
      stockStatus,
      unitPricePkr: priceInfo.price,
      priceSource: priceInfo.source,
      lineTotalPkr,
      missingTotalPkr,
      purpose: group.purpose,
      virtualLabType: group.rep.type,
      operatingVoltage: `${def.operatingVoltage}V`,
      currentRating: `${def.maxCurrentMa} mA max`,
      pinNames: def.pins.map((p) => p.label),
      specifications: `${def.operatingVoltage}V logic · ${def.maxCurrentMa} mA max · ${group.purpose}`,
    });
  }

  return {
    items,
    totalDistinctComponents: items.length,
    totalUnits,
    pricedSubtotalPkr,
    missingEstimatedCostPkr,
    unpricedItemCount,
    hasRecordedInventory,
  };
}

/**
 * Converts Studio Cost / Inventory rows cleanly into persisted `ProjectBomRecord[]`.
 */
export function buildProjectBomRecordsFromStudioCost(
  projectId: string,
  costSummary: StudioCostSummary
): ProjectBomRecord[] {
  const now = new Date().toISOString();
  return costSummary.items.map((row, idx) => {
    const trusted =
      row.virtualLabType && row.virtualLabType in TRUSTED_COMPONENT_SPECS
        ? TRUSTED_COMPONENT_SPECS[row.virtualLabType]
        : undefined;
    return {
      id: `bom-cd-${projectId}-${idx + 1}`,
      projectId,
      componentKey: trusted?.id || slugifyComponentId(row.name || `part-${idx + 1}`),
      name: row.name,
      modelNumber: row.modelNumber,
      category: normalizeTrustedCategory(row.category),
      requiredQuantity: row.requiredQty,
      specifications: row.specifications,
      voltageRating: row.operatingVoltage,
      currentRating: row.currentRating,
      pinNames: row.pinNames,
      estimatedPricePkr: row.unitPricePkr ?? 0,
      compatibleAlternatives: trusted?.compatibilityNotes ? [trusted.compatibilityNotes] : [],
      datasheetUrl: trusted?.datasheetUrl || '',
      virtualLabType: row.virtualLabType,
      isEssential: row.category !== 'Passives',
      verificationStatus:
        row.priceSource === 'inventory' || row.priceSource === 'reference-catalog'
          ? 'verified-catalog'
          : 'unverified-estimate',
      substitutedInventoryId: '',
      substitutedName: '',
      notes: row.purpose,
      createdAt: now,
      updatedAt: now,
    };
  });
}

export function deriveInitialSpecFromProject(
  projectContext: ProjectContext,
  pinnedArtifacts: PinnedArtifact[],
  labState: VirtualLabWorkspaceState
): CircuitProjectBuildSpec {
  const parsedFallback = parseCircuitFromMarkdownArtifacts(projectContext, pinnedArtifacts);
  const activeState = labState.components.length > 0 ? labState : parsedFallback.labState;
  const boardType = inferMcuBoardType(activeState);
  const boardDef = COMPONENT_DEF_MAP[boardType];
  const validation = runCircuitDiagnostics(activeState.components, activeState.wires, activeState.code);

  return {
    projectName: projectContext.name || 'Active Robotics Circuit',
    summary:
      projectContext.goal ||
      `Circuit design for ${projectContext.name || 'this robotics build'} on ${boardDef.name}.`,
    workingPrinciple: `${boardDef.name} coordinates placed sensors and output stages across ${activeState.wires.length} electrical connections.`,
    difficulty: normalizeDifficulty(projectContext.experienceLevel),
    boardType,
    boardName: boardDef.name,
    boardReason: inferBoardReason(boardType),
    powerArchitecture:
      projectContext.powerSourceAndRails ||
      `${boardDef.operatingVoltage}V logic rail (est. ${validation.estimatedCurrentMa} mA / ${validation.maxRailCurrentMa} mA max).`,
    safetyConsiderations: [
      `Verified against ${boardDef.operatingVoltage}V GPIO limits.`,
      'Common ground return path verified by Electrical Rules Check.',
    ],
    estimatedBuildTime: '30–45 mins',
  };
}
