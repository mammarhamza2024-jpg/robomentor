import { ExperienceLevel, Project, ProjectContext } from '../types/workspace';
import {
  computeInventoryAvailability,
  createBomRecordFromSpec,
  detectHardwareCompatibility,
  findCompatibleInventoryAlternatives,
  getCatalogCompatibleAlternatives,
  InventoryAllocation,
  InventoryAvailabilityEntry,
  InventoryEventRecord,
  InventoryRecord,
  matchInventoryRecordForBomItem,
  ProjectBomRecord,
} from './inventoryEngine';
import { buildCatalogProjectDetails, CatalogProject } from './projectCatalog';
import { VirtualComponentType } from './virtualLabLibrary';
import {
  COMPONENT_ESTIMATED_PKR,
  CustomComponentRecord,
  customRecordToTrustedSpec,
  matchTrustedComponentId,
  slugifyComponentId,
  TRUSTED_COMPONENT_SPECS,
  TrustedComponentSpec,
  VisionComponentCategory,
} from './visionComponentDb';

export interface BlueprintPartSpec {
  /** Trusted spec ID or readable component name */
  specId?: string;
  name: string;
  modelNumber?: string;
  category?: VisionComponentCategory;
  quantity: number;
  isEssential: boolean;
  /** Alternative trusted spec IDs or names that satisfy this slot equally */
  alternativeSpecIds?: string[];
  alternativeNames?: string[];
  estimatedPricePkr?: number;
}

export interface ProjectBlueprintDefinition {
  id: string;
  source: 'blueprint' | 'catalog';
  catalogId?: number;
  title: string;
  category: string;
  board: string;
  difficulty: ExperienceLevel;
  summary: string;
  toolchain: string;
  powerRails: string;
  virtualLabPresetId?: string;
  parts: BlueprintPartSpec[];
}

export type FeasibilityCategory = 'build-ready' | 'needs-parts';

export interface FeasibilityPartDetail {
  requirementName: string;
  requiredQty: number;
  availableQty: number;
  isEssential: boolean;
  status: 'available' | 'missing' | 'insufficient' | 'incompatible' | 'substitute-available';
  matchedInventoryName?: string;
  matchedInventoryId?: string;
  alternativeInStockName?: string;
  compatibilityNote?: string;
  estimatedMissingCostPkr: number;
  bomSeed: ProjectBomRecord;
}

export interface InventoryProjectFeasibility {
  id: string;
  source: 'blueprint' | 'catalog' | 'ai';
  catalogId?: number;
  title: string;
  category: string;
  board: string;
  difficulty: ExperienceLevel;
  summary: string;
  toolchain: string;
  powerRails: string;
  virtualLabPresetId?: string;
  status: FeasibilityCategory;
  readinessPercent: number;
  totalRequiredParts: number;
  essentialRequiredParts: number;
  ownedMatchedPartsCount: number;
  missingOrBlockedEssentialCount: number;
  incompatibleCount: number;
  estimatedMissingCostPkr: number;
  ownedMatchedNames: string[];
  additionalNeededNames: string[];
  compatibleAlternativesUsed: string[];
  blockingNotes: string[];
  partDetails: FeasibilityPartDetail[];
  projectContext: ProjectContext;
  bomSeeds: ProjectBomRecord[];
}

export interface InventoryIntelligenceSummary {
  ownedComponentTypes: number;
  ownedTotalUnits: number;
  allocatedUnits: number;
  freeAvailableUnits: number;
  scannedComponentsCount: number;
  scannedUnitsCount: number;
  possibleProjectsCount: number;
  buildReadyCount: number;
  needsAdditionalCount: number;
  ownedComponentNames: string[];
  recommendations: InventoryProjectFeasibility[];
  buildReadyProjects: InventoryProjectFeasibility[];
  needsAdditionalProjects: InventoryProjectFeasibility[];
}

export const CURATED_PROJECT_BLUEPRINTS: ProjectBlueprintDefinition[] = [
  {
    id: 'bp-led-blink',
    source: 'blueprint',
    title: 'LED Blink & Digital Output Bench',
    category: 'Starter Digital Output',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Fundamental current-limited GPIO output circuit with non-blocking millis() blink timing and serial heartbeat telemetry.',
    toolchain: 'Arduino IDE / Virtual Lab',
    powerRails: '5V USB / 5V GPIO logic',
    virtualLabPresetId: 'traffic-light',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano', 'esp32-devkit'],
      },
      {
        specId: 'led',
        name: '5mm LED',
        quantity: 1,
        isEssential: true,
      },
      {
        specId: 'resistor-220',
        name: '220Ω Current-Limiting Resistor',
        quantity: 1,
        isEssential: true,
      },
      { specId: 'breadboard', name: 'Half-Size Breadboard', quantity: 1, isEssential: false },
    ],
  },
  {
    id: 'bp-traffic-light',
    source: 'blueprint',
    title: 'Dual LED Traffic Signal Controller',
    category: 'Starter Automation',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'State-machine traffic signal sequencer driving multiple current-limited LEDs with deterministic timing.',
    toolchain: 'Arduino IDE / Virtual Lab',
    powerRails: '5V USB',
    virtualLabPresetId: 'traffic-light',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano', 'esp32-devkit'],
      },
      { specId: 'led', name: '5mm LED (Traffic Stage)', quantity: 2, isEssential: true },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 2, isEssential: true },
      { specId: 'breadboard', name: 'Breadboard', quantity: 1, isEssential: false },
    ],
  },
  {
    id: 'bp-pushbutton-led',
    source: 'blueprint',
    title: 'Debounced Pushbutton Toggle Switch',
    category: 'Starter Digital Input',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Hardware/software debounced tactile input controlling an indicator LED with internal or external pull-up.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano', 'esp32-devkit'],
      },
      { name: 'Tactile Pushbutton Switch', modelNumber: '6x6mm Tactile Switch', category: 'Switching', quantity: 1, isEssential: true },
      { specId: 'led', name: '5mm LED', quantity: 1, isEssential: true },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: true },
      { name: '10kΩ Pull-Down Resistor', modelNumber: '10kΩ 1/4W', category: 'Discrete / Passive', quantity: 1, isEssential: false },
    ],
  },
  {
    id: 'bp-ultrasonic-meter',
    source: 'blueprint',
    title: 'Ultrasonic Distance Rangefinder',
    category: 'Distance & Ranging',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Non-contact acoustic rangefinder reading centimetre distance via HC-SR04 with median filtering over USB serial.',
    toolchain: 'Arduino IDE / Serial Monitor',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
      { specId: 'breadboard', name: 'Breadboard', quantity: 1, isEssential: false },
    ],
  },
  {
    id: 'bp-ultrasonic-alert-led',
    source: 'blueprint',
    title: 'Proximity Warning LED Indicator',
    category: 'Safety & Sensing',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Visual proximity alarm that blinks faster or locks solid red whenever an obstacle enters the 25 cm threshold.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
      { specId: 'led', name: '5mm LED', quantity: 1, isEssential: true },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-ultrasonic-buzzer-alarm',
    source: 'blueprint',
    title: 'Ultrasonic Parking & Perimeter Alarm',
    category: 'Safety & Sensing',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Reverse-parking style ultrasonic beeper with distance-modulated buzzer cadence and LED warning indicator.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
      { name: '5V Active Buzzer', modelNumber: '5V Piezo Buzzer', category: 'Actuator', quantity: 1, isEssential: true },
      { specId: 'led', name: '5mm LED', quantity: 1, isEssential: false },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: false },
    ],
  },
  {
    id: 'bp-servo-sweep',
    source: 'blueprint',
    title: 'SG90 Servo Angle Sweep Controller',
    category: 'Actuators & Motion',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Smooth 0–180° PWM servo motion controller with serial angle command interface and sweep limits.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB / 5V Servo Supply',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano', 'esp32-devkit'],
      },
      { specId: 'servo-sg90', name: 'SG90 Micro Servo', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-ultrasonic-radar',
    source: 'blueprint',
    title: '180° Ultrasonic Radar Scanner',
    category: 'Robotics & Mapping',
    board: 'Arduino UNO',
    difficulty: 'Intermediate',
    summary:
      'Rotating servo turret sweeping an HC-SR04 ultrasonic module across 15°–165° and streaming angle-distance pairs.',
    toolchain: 'Arduino IDE',
    powerRails: '5V Regulated Supply',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
      { specId: 'servo-sg90', name: 'SG90 Micro Servo', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-pot-servo-arm',
    source: 'blueprint',
    title: 'Analog Knob Servo Positioner',
    category: 'Actuators & Motion',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Real-time ADC potentiometer dial mapped to 0–180° servo shaft position with exponential smoothing.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { name: '10kΩ Potentiometer', modelNumber: 'B10K Rotary Pot', category: 'Discrete / Passive', quantity: 1, isEssential: true },
      { specId: 'servo-sg90', name: 'SG90 Micro Servo', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-ldr-night-lamp',
    source: 'blueprint',
    title: 'Automatic Dusk-to-Dawn Night Lamp',
    category: 'Smart Lighting',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Photoresistor voltage divider measuring ambient lux and driving an LED stage with hysteresis.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { name: 'Photoresistor (LDR)', modelNumber: 'GL5528 LDR', category: 'Sensor', quantity: 1, isEssential: true },
      { name: '10kΩ Divider Resistor', modelNumber: '10kΩ 1/4W', category: 'Discrete / Passive', quantity: 1, isEssential: true },
      { specId: 'led', name: '5mm LED', quantity: 1, isEssential: true },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-dht11-logger',
    source: 'blueprint',
    title: 'Temperature & Humidity Serial Logger',
    category: 'Environmental Sensing',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Periodic DHT11/DHT22 environmental reader reporting calibrated Celsius and relative humidity frames.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano', 'esp32-devkit'],
      },
      {
        specId: 'dht11',
        name: 'DHT11 Temperature & Humidity Sensor',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['dht22'],
      },
    ],
  },
  {
    id: 'bp-dht11-oled-station',
    source: 'blueprint',
    title: 'Desktop OLED Weather Station',
    category: 'Environmental Sensing',
    board: 'ESP32',
    difficulty: 'Intermediate',
    summary:
      'Compact I2C OLED weather station rendering live temperature, humidity, and comfort index graphs.',
    toolchain: 'Arduino IDE / ESP32',
    powerRails: '5V USB -> 3.3V Regulated',
    virtualLabPresetId: 'esp32-env-monitor',
    parts: [
      {
        specId: 'esp32-devkit',
        name: 'ESP32 DevKit V1',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-uno', 'arduino-nano'],
      },
      {
        specId: 'dht11',
        name: 'DHT11 Sensor',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['dht22'],
      },
      {
        specId: 'oled-ssd1306',
        name: '0.96" SSD1306 I2C OLED',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['lcd-16x2-i2c'],
      },
    ],
  },
  {
    id: 'bp-ultrasonic-oled-meter',
    source: 'blueprint',
    title: 'Digital OLED Ultrasonic Tape Measure',
    category: 'Measurement Tools',
    board: 'Arduino UNO',
    difficulty: 'Intermediate',
    summary:
      'Portable digital ruler displaying centimetre and millimetre distance readings live on an I2C screen.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
      {
        specId: 'oled-ssd1306',
        name: 'SSD1306 I2C OLED Display',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['lcd-16x2-i2c'],
      },
    ],
  },
  {
    id: 'bp-pir-security-alarm',
    source: 'blueprint',
    title: 'PIR Motion Intruder Alarm',
    category: 'Security & Automation',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Passive infrared motion detector triggering audible buzzer and warning LED latch when movement is detected.',
    toolchain: 'Arduino IDE',
    powerRails: '5V USB',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano', 'esp32-devkit'],
      },
      { specId: 'pir-sensor', name: 'HC-SR501 PIR Motion Sensor', quantity: 1, isEssential: true },
      { name: '5V Active Buzzer', modelNumber: '5V Piezo Buzzer', category: 'Actuator', quantity: 1, isEssential: true },
      { specId: 'led', name: '5mm LED', quantity: 1, isEssential: true },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-smart-barrier-gate',
    source: 'blueprint',
    title: 'Automated Ultrasonic Boom Barrier Gate',
    category: 'Smart Access & Robotics',
    board: 'Arduino UNO',
    difficulty: 'Intermediate',
    summary:
      'Entry gate that detects approaching vehicles with HC-SR04, raises a servo barrier arm, and toggles status LEDs.',
    toolchain: 'Arduino IDE',
    powerRails: '5V External Supply',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
      { specId: 'servo-sg90', name: 'SG90 Micro Servo', quantity: 1, isEssential: true },
      { specId: 'led', name: 'Status LED', quantity: 1, isEssential: true },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-motor-driver-bench',
    source: 'blueprint',
    title: '2WD Dual DC Motor PWM Driver Bench',
    category: 'Robotics Drive',
    board: 'Arduino UNO',
    difficulty: 'Intermediate',
    summary:
      'Closed-bench dual H-bridge PWM speed and direction testbed for differential-drive robot motors.',
    toolchain: 'Arduino IDE',
    powerRails: '7.4V 2S Li-ion Motor Rail + 5V Logic',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      {
        specId: 'l298n-driver',
        name: 'L298N Dual H-Bridge Driver',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['tb6612fng-driver', 'l293d-driver'],
      },
      { specId: 'dc-motor', name: 'TT DC Gear Motor', quantity: 2, isEssential: true },
    ],
  },
  {
    id: 'bp-obstacle-rover',
    source: 'blueprint',
    title: 'Ultrasonic Obstacle Avoiding Robot',
    category: 'Autonomous Robotics',
    board: 'Arduino UNO',
    difficulty: 'Intermediate',
    summary:
      'Autonomous 2WD differential rover scanning ahead with an ultrasonic servo head and steering around obstacles.',
    toolchain: 'Arduino IDE / Virtual Lab',
    powerRails: '7.4V Li-ion + 5V Regulated',
    virtualLabPresetId: 'obstacle-robot',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
      {
        specId: 'l298n-driver',
        name: 'L298N Motor Driver',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['tb6612fng-driver', 'l293d-driver'],
      },
      { specId: 'dc-motor', name: 'TT DC Gear Motor', quantity: 2, isEssential: true },
      { specId: 'servo-sg90', name: 'SG90 Pan Servo', quantity: 1, isEssential: false },
    ],
  },
  {
    id: 'bp-ir-line-follower',
    source: 'blueprint',
    title: 'Dual-Sensor IR Line Follower Robot',
    category: 'Autonomous Robotics',
    board: 'Arduino UNO',
    difficulty: 'Intermediate',
    summary:
      'Track-following differential rover using left/right infrared reflectance sensors and differential PWM steering.',
    toolchain: 'Arduino IDE',
    powerRails: '7.4V Li-ion + 5V Logic',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'ir-sensor', name: 'IR Obstacle / Line Sensor', quantity: 2, isEssential: true },
      {
        specId: 'l298n-driver',
        name: 'L298N Motor Driver',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['tb6612fng-driver', 'l293d-driver'],
      },
      { specId: 'dc-motor', name: 'TT DC Gear Motor', quantity: 2, isEssential: true },
    ],
  },
  {
    id: 'bp-soil-irrigation',
    source: 'blueprint',
    title: 'Automated Soil Moisture Irrigation Controller',
    category: 'Smart Agriculture',
    board: 'Arduino UNO',
    difficulty: 'Intermediate',
    summary:
      'Moisture-threshold pump relay controller with hysteresis and dry-soil status indicator LED.',
    toolchain: 'Arduino IDE',
    powerRails: '5V Regulated Supply',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { specId: 'moisture-sensor', name: 'Soil Moisture Sensor', quantity: 1, isEssential: true },
      { specId: 'relay-module', name: '5V 1-Channel Relay Module', quantity: 1, isEssential: true },
      { specId: 'led', name: 'Pump Active LED', quantity: 1, isEssential: false },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: false },
    ],
  },
  {
    id: 'bp-esp32-smart-relay',
    source: 'blueprint',
    title: 'ESP32 Wi-Fi Smart Switch & Manual Override',
    category: 'IoT & Smart Home',
    board: 'ESP32',
    difficulty: 'Intermediate',
    summary:
      'Wi-Fi web/MQTT controlled relay switch with physical pushbutton local toggle and safe boot pin assignment.',
    toolchain: 'Arduino IDE / ESP32',
    powerRails: '5V USB -> 3.3V Logic',
    parts: [
      { specId: 'esp32-devkit', name: 'ESP32 DevKit V1', quantity: 1, isEssential: true },
      { specId: 'relay-module', name: 'Relay Module', quantity: 1, isEssential: true },
      { name: 'Tactile Pushbutton', modelNumber: '6x6mm Tactile Switch', category: 'Switching', quantity: 1, isEssential: true },
    ],
  },
  {
    id: 'bp-gas-leak-detector',
    source: 'blueprint',
    title: 'MQ-2 Gas & Smoke Safety Alarm',
    category: 'Safety & Sensing',
    board: 'Arduino UNO',
    difficulty: 'Beginner',
    summary:
      'Analog gas concentration monitor with warm-up delay, threshold alarm buzzer, and fault indicator LED.',
    toolchain: 'Arduino IDE',
    powerRails: '5V Regulated Supply',
    parts: [
      {
        specId: 'arduino-uno',
        name: 'Arduino UNO R3',
        quantity: 1,
        isEssential: true,
        alternativeSpecIds: ['arduino-nano'],
      },
      { name: 'MQ-2 Gas / Smoke Sensor', modelNumber: 'MQ-2', category: 'Sensor', quantity: 1, isEssential: true },
      { name: '5V Active Buzzer', modelNumber: '5V Piezo Buzzer', category: 'Actuator', quantity: 1, isEssential: true },
      { specId: 'led', name: 'Alarm LED', quantity: 1, isEssential: true },
      { specId: 'resistor-220', name: '220Ω Resistor', quantity: 1, isEssential: true },
    ],
  },
];

function normText(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const GENERIC_CONSUMABLE_REGEX =
  /\b(breadboard|jumper\s*wire|decoupling\s*capacitor|100\s*nf|usb\s*cable|perfboard|header\s*pin|chassis)\b/i;

function inferBoardFromPartName(boardRaw: string): BlueprintPartSpec | null {
  const b = (boardRaw || '').toLowerCase();
  if (b.includes('esp32-cam') || b.includes('esp32 cam')) {
    return {
      specId: 'esp32-cam',
      name: 'ESP32-CAM Module',
      quantity: 1,
      isEssential: true,
    };
  }
  if (b.includes('esp32')) {
    return {
      specId: 'esp32-devkit',
      name: 'ESP32 DevKit V1',
      quantity: 1,
      isEssential: true,
    };
  }
  if (b.includes('raspberry pi')) {
    return {
      specId: 'raspberry-pi',
      name: 'Raspberry Pi SBC',
      quantity: 1,
      isEssential: true,
    };
  }
  if (b.includes('nano')) {
    return {
      specId: 'arduino-nano',
      name: 'Arduino Nano',
      quantity: 1,
      isEssential: true,
      alternativeSpecIds: ['arduino-uno'],
    };
  }
  if (b.includes('arduino')) {
    return {
      specId: 'arduino-uno',
      name: 'Arduino UNO R3',
      quantity: 1,
      isEssential: true,
      alternativeSpecIds: ['arduino-nano'],
    };
  }
  return null;
}

function parseSingleTokenToPartSpec(rawToken: string): BlueprintPartSpec | null {
  const cleaned = rawToken
    .replace(/\(\s*\d+\s*x\s*\)/gi, '')
    .replace(/^\s*\d+\s*[x×]\s*/i, '')
    .trim();
  if (!cleaned || cleaned.length < 2) return null;

  // Detect multipliers like "2x DC Gear Motor" or "Motor(s)"
  const multMatch = rawToken.match(/^\s*(\d+)\s*[x×]\s+/i);
  const qty = multMatch ? Math.max(1, Math.min(8, Number(multMatch[1]))) : 1;

  // Split "A or B" / "A / B" alternatives
  const alts = cleaned
    .split(/\s+\bor\b\s+|\s+\/\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const primaryLabel = alts[0] || cleaned;
  const trustedPrimary = matchTrustedComponentId(primaryLabel) || undefined;
  const altTrustedIds: string[] = [];
  for (const alt of alts.slice(1)) {
    const tid = matchTrustedComponentId(alt);
    if (tid && tid !== trustedPrimary) {
      altTrustedIds.push(tid);
    }
  }

  // Handle "2WD Chassis + TT Gear Motors" -> extract DC motor spec cleanly
  const normalizedLabel =
    /tt\s*gear\s*motor|dc\s*motor/i.test(primaryLabel) && !trustedPrimary
      ? 'DC Motor'
      : primaryLabel;

  const finalSpecId = trustedPrimary || matchTrustedComponentId(normalizedLabel) || undefined;
  const isConsumable = GENERIC_CONSUMABLE_REGEX.test(cleaned);

  return {
    specId: finalSpecId,
    name: finalSpecId ? TRUSTED_COMPONENT_SPECS[finalSpecId].name : primaryLabel,
    quantity:
      finalSpecId === 'dc-motor' && /\bmotors\b|2wd/i.test(rawToken) ? Math.max(2, qty) : qty,
    isEssential: !isConsumable,
    alternativeSpecIds: altTrustedIds.length > 0 ? altTrustedIds : undefined,
    alternativeNames: alts.length > 1 ? alts.slice(1) : undefined,
  };
}

export function catalogProjectToBlueprint(proj: CatalogProject): ProjectBlueprintDefinition {
  const details = buildCatalogProjectDetails(proj);
  const parts: BlueprintPartSpec[] = [];
  const seenKeys = new Set<string>();

  const pushPart = (p: BlueprintPartSpec | null) => {
    if (!p) return;
    const key = p.specId || slugifyComponentId(p.name);
    if (!key || seenKeys.has(key)) return;
    seenKeys.add(key);
    parts.push(p);
  };

  const inferredBoard = inferBoardFromPartName(proj.board);
  pushPart(inferredBoard);

  for (const rawEntry of details.keyComponents) {
    // Split commas first, then "+" connectors into separate physical items
    const commaChunks = rawEntry.split(/\s*,\s*/);
    for (const chunk of commaChunks) {
      const plusChunks = chunk.split(/\s*\+\s*/);
      for (const piece of plusChunks) {
        pushPart(parseSingleTokenToPartSpec(piece));
      }
    }
  }

  return {
    id: `cat-${proj.id}`,
    source: 'catalog',
    catalogId: proj.id,
    title: proj.name,
    category: proj.category,
    board: proj.board,
    difficulty: details.difficulty,
    summary:
      details.suggestedContext.goal ||
      `${proj.board} ${proj.category} build: ${proj.name}.`,
    toolchain: details.toolchain,
    powerRails: details.voltageRail,
    virtualLabPresetId: details.virtualLabPresetId,
    parts,
  };
}

function resolveSpecForRequirement(
  part: BlueprintPartSpec,
  customSpecMap: Map<string, TrustedComponentSpec>
): TrustedComponentSpec | undefined {
  if (part.specId && TRUSTED_COMPONENT_SPECS[part.specId]) {
    return TRUSTED_COMPONENT_SPECS[part.specId];
  }
  if (part.specId && customSpecMap.has(part.specId)) {
    return customSpecMap.get(part.specId);
  }
  const byName = matchTrustedComponentId(part.name);
  if (byName && TRUSTED_COMPONENT_SPECS[byName]) {
    return TRUSTED_COMPONENT_SPECS[byName];
  }
  return undefined;
}

export function buildBomSeedFromPartSpec(
  projectId: string,
  part: BlueprintPartSpec,
  customSpecMap: Map<string, TrustedComponentSpec>,
  suffix = ''
): ProjectBomRecord {
  const spec = resolveSpecForRequirement(part, customSpecMap);
  if (spec) {
    const bom = createBomRecordFromSpec(projectId, spec, part.quantity, {
      isEssential: part.isEssential,
      idSuffix: suffix,
    });
    if (part.alternativeNames && part.alternativeNames.length > 0) {
      bom.compatibleAlternatives = Array.from(
        new Set([...bom.compatibleAlternatives, ...part.alternativeNames])
      ).slice(0, 8);
    }
    return bom;
  }

  const nowIso = new Date().toISOString();
  const key = part.specId || slugifyComponentId(part.name);
  return {
    id: slugifyComponentId(`bom-${projectId}-${key}${suffix ? `-${suffix}` : ''}`),
    projectId,
    componentKey: key,
    name: part.name,
    modelNumber: part.modelNumber || part.name,
    category: part.category || 'Sensor',
    requiredQuantity: Math.max(1, Math.floor(part.quantity || 1)),
    specifications: 'Catalog project part — verify datasheet ratings before assembly.',
    voltageRating: '',
    currentRating: '',
    pinNames: [],
    estimatedPricePkr: part.estimatedPricePkr ?? COMPONENT_ESTIMATED_PKR[key] ?? 220,
    compatibleAlternatives:
      part.alternativeNames || getCatalogCompatibleAlternatives(key, part.name),
    datasheetUrl: '',
    virtualLabType: (key in TRUSTED_COMPONENT_SPECS
      ? TRUSTED_COMPONENT_SPECS[key].virtualLabType
      : null) as VirtualComponentType | null,
    isEssential: part.isEssential,
    verificationStatus: 'user-confirmed',
    substitutedInventoryId: '',
    substitutedName: '',
    notes: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function evaluateBlueprintFeasibility(
  blueprint: ProjectBlueprintDefinition,
  inventory: InventoryRecord[],
  availabilityMap: Map<string, InventoryAvailabilityEntry>,
  customSpecMap: Map<string, TrustedComponentSpec>
): InventoryProjectFeasibility {
  const tempProjectId = `intel-${blueprint.id}`;
  const projectContext: ProjectContext = {
    name: blueprint.title,
    goal: blueprint.summary,
    targetBoards: blueprint.board,
    powerSourceAndRails: blueprint.powerRails,
    sensorsAndActuators: blueprint.parts.map((p) => `${p.name} x${p.quantity}`).join(', '),
    constraints: `Generated from AI Inventory Intelligence (${blueprint.difficulty})`,
    experienceLevel: blueprint.difficulty,
    toolchain: blueprint.toolchain,
  };

  // Track cumulative reserved consumption within this single candidate project evaluation
  // so duplicate part references don't double-count the same physical component!
  const localRemainingById = new Map<string, number>();
  for (const inv of inventory) {
    localRemainingById.set(inv.id, availabilityMap.get(inv.id)?.availableQuantity ?? 0);
  }

  const partDetails: FeasibilityPartDetail[] = [];
  const ownedMatchedNames: string[] = [];
  const additionalNeededNames: string[] = [];
  const compatibleAlternativesUsed: string[] = [];
  const blockingNotes: string[] = [];

  let totalRequiredUnits = 0;
  let satisfiedUnits = 0;
  let essentialRequiredParts = 0;
  let ownedMatchedPartsCount = 0;
  let missingOrBlockedEssentialCount = 0;
  let incompatibleCount = 0;
  let estimatedMissingCostPkr = 0;
  let matchedNonGenericEssentialCount = 0;

  blueprint.parts.forEach((part, idx) => {
    const bomSeed = buildBomSeedFromPartSpec(tempProjectId, part, customSpecMap, `${idx + 1}`);
    const reqQty = bomSeed.requiredQuantity;
    if (part.isEssential) {
      essentialRequiredParts++;
      totalRequiredUnits += reqQty;
    }

    // Try direct match first
    let matchedInv = matchInventoryRecordForBomItem(bomSeed, inventory);
    let usedAltName: string | undefined;

    // If direct match absent or empty in pool, try explicit alternativeSpecIds from the blueprint
    const directFree = matchedInv ? (localRemainingById.get(matchedInv.id) ?? 0) : 0;
    if ((!matchedInv || directFree <= 0) && part.alternativeSpecIds?.length) {
      for (const altId of part.alternativeSpecIds) {
        const altSpec = TRUSTED_COMPONENT_SPECS[altId];
        if (!altSpec) continue;
        const altProbeBom = createBomRecordFromSpec(tempProjectId, altSpec, reqQty);
        const altMatch = matchInventoryRecordForBomItem(altProbeBom, inventory);
        if (altMatch && (localRemainingById.get(altMatch.id) ?? 0) > 0) {
          matchedInv = altMatch;
          usedAltName = altMatch.name;
          break;
        }
      }
    }

    // Also try catalog compatible alternatives if still missing
    if (!matchedInv || (localRemainingById.get(matchedInv.id) ?? 0) <= 0) {
      const catalogAlts = findCompatibleInventoryAlternatives(
        bomSeed,
        inventory,
        availabilityMap,
        matchedInv?.id
      );
      const viableCatalogAlt = catalogAlts.find(
        (opt) => (localRemainingById.get(opt.inventoryItem.id) ?? 0) >= reqQty
      );
      if (viableCatalogAlt) {
        matchedInv = viableCatalogAlt.inventoryItem;
        usedAltName = viableCatalogAlt.inventoryItem.name;
      }
    }

    const freeQty = matchedInv ? (localRemainingById.get(matchedInv.id) ?? 0) : 0;
    const compat = detectHardwareCompatibility(bomSeed, matchedInv, projectContext);

    let status: FeasibilityPartDetail['status'];
    if (!matchedInv || freeQty === 0) {
      status = 'missing';
    } else if (!compat.compatible) {
      status = 'incompatible';
    } else if (freeQty < reqQty) {
      status = 'insufficient';
    } else {
      status = usedAltName ? 'substitute-available' : 'available';
    }

    if (matchedInv && (status === 'available' || status === 'substitute-available')) {
      localRemainingById.set(matchedInv.id, Math.max(0, freeQty - reqQty));
    }

    const missingQty =
      status === 'incompatible' ? reqQty : Math.max(0, reqQty - freeQty);
    const missingCost = missingQty * Math.max(0, bomSeed.estimatedPricePkr || 150);

    if (part.isEssential) {
      if (status === 'available' || status === 'substitute-available') {
        ownedMatchedPartsCount++;
        satisfiedUnits += reqQty;
        if (
          matchedInv?.category !== 'Discrete / Passive' &&
          matchedInv?.category !== 'Power & Prototyping'
        ) {
          matchedNonGenericEssentialCount++;
        } else if (
          /\b(resistor|led)\b/i.test(bomSeed.name)
        ) {
          matchedNonGenericEssentialCount += 0.5;
        }
        ownedMatchedNames.push(
          usedAltName ? `${matchedInv?.name} (for ${part.name})` : matchedInv?.name || part.name
        );
        if (usedAltName) {
          compatibleAlternativesUsed.push(`${part.name} -> ${usedAltName}`);
          bomSeed.substitutedInventoryId = matchedInv?.id || '';
          bomSeed.substitutedName = usedAltName;
        }
      } else {
        missingOrBlockedEssentialCount++;
        if (freeQty > 0 && status === 'insufficient') {
          satisfiedUnits += freeQty;
        }
        if (status === 'incompatible') {
          incompatibleCount++;
          blockingNotes.push(compat.reason || `${part.name} voltage/logic incompatible`);
        }
        estimatedMissingCostPkr += missingCost;
        additionalNeededNames.push(
          missingQty > 1 ? `${part.name} ×${missingQty}` : part.name
        );
      }
    } else {
      // Non-essential prototyping item (breadboard/jumper): record if already owned
      if (matchedInv && freeQty > 0) {
        ownedMatchedNames.push(matchedInv.name);
      }
    }

    partDetails.push({
      requirementName: part.name,
      requiredQty: reqQty,
      availableQty: freeQty,
      isEssential: part.isEssential,
      status,
      matchedInventoryName: matchedInv?.name,
      matchedInventoryId: matchedInv?.id,
      alternativeInStockName: usedAltName,
      compatibilityNote: compat.reason,
      estimatedMissingCostPkr: part.isEssential ? missingCost : 0,
      bomSeed,
    });
  });

  const readinessPercent =
    totalRequiredUnits > 0 ? Math.round((satisfiedUnits / totalRequiredUnits) * 100) : 0;

  const isBuildReady =
    essentialRequiredParts > 0 &&
    missingOrBlockedEssentialCount === 0 &&
    incompatibleCount === 0;

  return {
    id: blueprint.id,
    source: blueprint.source,
    catalogId: blueprint.catalogId,
    title: blueprint.title,
    category: blueprint.category,
    board: blueprint.board,
    difficulty: blueprint.difficulty,
    summary: blueprint.summary,
    toolchain: blueprint.toolchain,
    powerRails: blueprint.powerRails,
    virtualLabPresetId: blueprint.virtualLabPresetId,
    status: isBuildReady ? 'build-ready' : 'needs-parts',
    readinessPercent,
    totalRequiredParts: partDetails.length,
    essentialRequiredParts,
    ownedMatchedPartsCount,
    missingOrBlockedEssentialCount,
    incompatibleCount,
    estimatedMissingCostPkr,
    ownedMatchedNames: Array.from(new Set(ownedMatchedNames)),
    additionalNeededNames: Array.from(new Set(additionalNeededNames)),
    compatibleAlternativesUsed,
    blockingNotes,
    partDetails,
    projectContext,
    bomSeeds: partDetails.map((d) => d.bomSeed),
  };
}

export function isItemScannedSource(
  item: InventoryRecord,
  inventoryEvents: InventoryEventRecord[] = []
): boolean {
  if (item.verificationSource === 'ai-lookup') return true;
  if (/scanned|vision/i.test(item.notes || '')) return true;
  return inventoryEvents.some(
    (ev) =>
      ev.eventType === 'scan' &&
      (ev.inventoryItemId === item.id ||
        (ev.modelNumber && normText(ev.modelNumber) === normText(item.modelNumber)) ||
        normText(ev.componentName) === normText(item.name))
  );
}

export function analyzeInventoryIntelligence(params: {
  inventory: InventoryRecord[];
  allocations?: InventoryAllocation[];
  inventoryEvents?: InventoryEventRecord[];
  catalogProjects?: CatalogProject[];
  customComponents?: CustomComponentRecord[];
  existingProjects?: Project[];
  maxCatalogRecommendations?: number;
}): InventoryIntelligenceSummary {
  const {
    inventory,
    allocations = [],
    inventoryEvents = [],
    catalogProjects = [],
    customComponents = [],
    maxCatalogRecommendations = 24,
  } = params;

  const availabilityMap = computeInventoryAvailability(inventory, allocations);
  let ownedTotalUnits = 0;
  let allocatedUnits = 0;
  let freeAvailableUnits = 0;
  let scannedComponentsCount = 0;
  let scannedUnitsCount = 0;

  for (const item of inventory) {
    const entry = availabilityMap.get(item.id);
    const total = entry?.totalQuantity ?? Math.max(0, item.totalQuantity || 0);
    const free = entry?.availableQuantity ?? total;
    const alloc = entry?.allocatedActiveTotal ?? 0;

    ownedTotalUnits += total;
    allocatedUnits += alloc;
    freeAvailableUnits += free;

    if (isItemScannedSource(item, inventoryEvents)) {
      scannedComponentsCount++;
      scannedUnitsCount += total;
    }
  }

  const ownedComponentNames = inventory.map((i) =>
    i.totalQuantity > 1 ? `${i.name} ×${i.totalQuantity}` : i.name
  );

  // Honest zero state when inventory has no items
  if (inventory.length === 0 || ownedTotalUnits === 0) {
    return {
      ownedComponentTypes: inventory.length,
      ownedTotalUnits,
      allocatedUnits,
      freeAvailableUnits,
      scannedComponentsCount,
      scannedUnitsCount,
      possibleProjectsCount: 0,
      buildReadyCount: 0,
      needsAdditionalCount: 0,
      ownedComponentNames,
      recommendations: [],
      buildReadyProjects: [],
      needsAdditionalProjects: [],
    };
  }

  const customSpecMap = new Map<string, TrustedComponentSpec>();
  for (const rec of customComponents) {
    if (rec?.id) {
      customSpecMap.set(rec.id, customRecordToTrustedSpec(rec));
    }
  }

  const candidates: ProjectBlueprintDefinition[] = [...CURATED_PROJECT_BLUEPRINTS];
  const seenTitles = new Set(candidates.map((c) => normText(c.title)));

  for (const catProj of catalogProjects) {
    const titleNorm = normText(catProj.name);
    if (!titleNorm || seenTitles.has(titleNorm)) continue;
    const bp = catalogProjectToBlueprint(catProj);
    if (bp.parts.filter((p) => p.isEssential).length >= 2) {
      seenTitles.add(titleNorm);
      candidates.push(bp);
    }
  }

  const evaluatedAll: InventoryProjectFeasibility[] = [];
  for (const bp of candidates) {
    const res = evaluateBlueprintFeasibility(bp, inventory, availabilityMap, customSpecMap);
    // Project must have at least 1 matched essential component in stock to be considered relevant
    if (res.ownedMatchedPartsCount === 0) continue;

    // Filter out ultra-noisy low-relevance matches:
    // Keep all 100% build-ready projects, OR projects where:
    // - at least 2 essential parts match (or at least 1 if user owns <= 2 types total)
    // - and missing essential parts <= 4 so each suggestion is genuinely close & actionable
    const minMatched = inventory.length <= 2 ? 1 : 2;
    const isRelevant =
      res.status === 'build-ready' ||
      (res.ownedMatchedPartsCount >= minMatched &&
        res.missingOrBlockedEssentialCount <= 4 &&
        res.readinessPercent >= 25);

    if (isRelevant) {
      evaluatedAll.push(res);
    }
  }

  // Sort: build-ready first, then highest readinessPercent, fewest missing parts, lowest PKR cost
  evaluatedAll.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'build-ready' ? -1 : 1;
    }
    if (b.readinessPercent !== a.readinessPercent) {
      return b.readinessPercent - a.readinessPercent;
    }
    if (a.missingOrBlockedEssentialCount !== b.missingOrBlockedEssentialCount) {
      return a.missingOrBlockedEssentialCount - b.missingOrBlockedEssentialCount;
    }
    if (b.ownedMatchedPartsCount !== a.ownedMatchedPartsCount) {
      return b.ownedMatchedPartsCount - a.ownedMatchedPartsCount;
    }
    if (a.source !== b.source) {
      return a.source === 'blueprint' ? -1 : 1;
    }
    return a.estimatedMissingCostPkr - b.estimatedMissingCostPkr;
  });

  const buildReadyAll = evaluatedAll.filter((p) => p.status === 'build-ready');
  const needsAdditionalAll = evaluatedAll.filter((p) => p.status === 'needs-parts');

  // Keep all build-ready projects (capped conservatively at 24) plus top actionable needs-parts
  const cappedReady = buildReadyAll.slice(0, maxCatalogRecommendations);
  const remainingSlots = Math.max(6, maxCatalogRecommendations - cappedReady.length);
  const cappedNeeds = needsAdditionalAll.slice(0, remainingSlots);
  const recommendations = [...cappedReady, ...cappedNeeds];

  return {
    ownedComponentTypes: inventory.length,
    ownedTotalUnits,
    allocatedUnits,
    freeAvailableUnits,
    scannedComponentsCount,
    scannedUnitsCount,
    possibleProjectsCount: recommendations.length,
    buildReadyCount: cappedReady.length,
    needsAdditionalCount: cappedNeeds.length,
    ownedComponentNames,
    recommendations,
    buildReadyProjects: cappedReady,
    needsAdditionalProjects: cappedNeeds,
  };
}

export function formatInventoryContextSnapshotForPrompt(
  summary: InventoryIntelligenceSummary,
  inventory: InventoryRecord[]
): string {
  if (inventory.length === 0) {
    return [
      '=== USER HARDWARE INVENTORY SNAPSHOT ===',
      'Owned Inventory: 0 components (inventory is currently empty).',
      'Build-Ready Projects: 0 | Possible Project Ideas: 0',
      'Rule: Do NOT pretend the user owns any components if their inventory is empty; tell them honestly that 0 parts are currently scanned/added.',
    ].join('\n');
  }

  const stockLines = inventory.slice(0, 25).map((item) => {
    const scanFlag = item.verificationSource === 'ai-lookup' ? ' [Scanned]' : '';
    return `- ${item.name} (${item.modelNumber}) ×${item.totalQuantity}${scanFlag} [${item.operatingVoltage || item.category}]`;
  });

  const readyTitles = summary.buildReadyProjects
    .slice(0, 8)
    .map((p) => `${p.title} (${p.board})`)
    .join('; ');
  const almostTitles = summary.needsAdditionalProjects
    .slice(0, 8)
    .map((p) => `${p.title} [needs: ${p.additionalNeededNames.slice(0, 3).join(', ')}]`)
    .join('; ');

  return [
    '=== USER HARDWARE INVENTORY SNAPSHOT ===',
    `Summary: ${summary.ownedComponentTypes} component types (${summary.ownedTotalUnits} total pcs, ${summary.freeAvailableUnits} free/unallocated, ${summary.scannedComponentsCount} scanned via AI Vision).`,
    `Project Feasibility: ${summary.possibleProjectsCount} possible project ideas (${summary.buildReadyCount} build-ready right now, ${summary.needsAdditionalCount} need additional components).`,
    'Owned Stock:',
    ...stockLines,
    readyTitles ? `Build-Ready Projects Now: ${readyTitles}` : 'Build-Ready Projects Now: None yet (missing key parts or MCU).',
    almostTitles ? `Close Projects Needing Extra Parts: ${almostTitles}` : '',
    'Instruction: If the user asks what they have in inventory, what projects they can build, or how many projects are ready, call analyze_inventory_projects for full details and give exact honest counts.',
  ]
    .filter(Boolean)
    .join('\n');
}
