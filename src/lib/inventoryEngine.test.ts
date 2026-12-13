import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlankProject } from './seedData';
import {
  buildAllocationPlan,
  buildCompleteProjectPackageFromInventory,
  canAllocateQuantity,
  computeInventoryAvailability,
  computeProjectReadiness,
  generateDeterministicProjectBom,
  InventoryAllocation,
  InventoryRecord,
  matchBomToInventory,
  ProjectBomRecord,
} from './inventoryEngine';

function makeInv(overrides: Partial<InventoryRecord>): InventoryRecord {
  const now = '2026-12-10T00:00:00.000Z';
  return {
    id: 'inv-1',
    componentKey: 'arduino-uno',
    customComponentId: '',
    name: 'Arduino UNO R3',
    modelNumber: 'ATmega328P / A000066',
    category: 'Microcontroller',
    manufacturer: 'Arduino',
    operatingVoltage: '5V',
    logicVoltage: '5V TTL',
    currentRating: '500mA USB',
    specifications: '14 Digital I/O, 6 Analog',
    pins: [],
    pinNames: ['5V', 'GND', 'D13'],
    totalQuantity: 1,
    estimatedPricePkr: 1650,
    compatibleAlternatives: ['Arduino Nano'],
    datasheetUrl: '',
    visibleMarkings: [],
    verificationSource: 'verified-catalog',
    virtualLabType: 'arduino-uno',
    notes: '',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeBom(overrides: Partial<ProjectBomRecord>): ProjectBomRecord {
  const now = '2026-12-10T00:00:00.000Z';
  return {
    id: 'bom-1',
    projectId: 'proj-a',
    componentKey: 'arduino-uno',
    name: 'Arduino UNO R3',
    modelNumber: 'Generic',
    category: 'Microcontroller',
    requiredQuantity: 1,
    specifications: '5V MCU',
    voltageRating: '5V',
    currentRating: '500mA',
    pinNames: ['5V', 'GND1', 'D13'],
    estimatedPricePkr: 1650,
    compatibleAlternatives: [],
    datasheetUrl: '',
    virtualLabType: 'arduino-uno',
    isEssential: true,
    verificationStatus: 'verified-catalog',
    substitutedInventoryId: '',
    substitutedName: '',
    notes: '',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('multi-project inventory prevents double-counting and releases stock back to pool', () => {
  const uno = makeInv({ id: 'inv-uno', componentKey: 'arduino-uno', totalQuantity: 1 });
  const leds = makeInv({
    id: 'inv-led',
    componentKey: 'led-red',
    name: '5mm Red LED',
    modelNumber: 'Red LED 5mm',
    category: 'Discrete / Passive',
    totalQuantity: 3,
    virtualLabType: 'led',
  });

  const activeAllocations: InventoryAllocation[] = [
    {
      id: 'proj-1__bom-uno',
      projectId: 'proj-1',
      inventoryItemId: 'inv-uno',
      bomItemId: 'bom-uno',
      componentName: 'Arduino UNO R3',
      quantityAllocated: 1,
      status: 'allocated',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
    {
      id: 'proj-1__bom-led',
      projectId: 'proj-1',
      inventoryItemId: 'inv-led',
      bomItemId: 'bom-led',
      componentName: '5mm Red LED',
      quantityAllocated: 2,
      status: 'allocated',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  ];

  // For Project 2, Arduino UNO is unavailable (0 left) and only 1 Red LED remains
  const availProj2 = computeInventoryAvailability([uno, leds], activeAllocations, 'proj-2');
  assert.equal(availProj2.get('inv-uno')?.availableQuantity, 0);
  assert.equal(availProj2.get('inv-uno')?.allocatedToOtherProjects, 1);
  assert.equal(availProj2.get('inv-led')?.availableQuantity, 1);

  // Attempting to allocate Arduino UNO to Project 2 must be blocked
  const checkUno = canAllocateQuantity(uno, 1, activeAllocations);
  assert.equal(checkUno.allowed, false);
  assert.equal(checkUno.availableBefore, 0);

  // Releasing Project 1 restores UNO back to Project 2
  const releasedAllocations = activeAllocations.map((a) => ({ ...a, status: 'released' as const }));
  const availAfterRelease = computeInventoryAvailability([uno, leds], releasedAllocations, 'proj-2');
  assert.equal(availAfterRelease.get('inv-uno')?.availableQuantity, 1);
  assert.equal(availAfterRelease.get('inv-led')?.availableQuantity, 3);
});

test('matchBomToInventory classifies available, missing, insufficient, incompatible, and computes readiness', () => {
  const uno = makeInv({ id: 'inv-uno', componentKey: 'arduino-uno', totalQuantity: 1 });
  const leds = makeInv({
    id: 'inv-led',
    componentKey: 'led-red',
    name: '5mm Red LED',
    category: 'Discrete / Passive',
    totalQuantity: 1,
    virtualLabType: 'led',
  });
  const sensor5v = makeInv({
    id: 'inv-hcsr04',
    componentKey: 'ultrasonic-hcsr04',
    name: 'HC-SR04 Ultrasonic Sensor',
    modelNumber: 'HC-SR04',
    category: 'Sensor',
    operatingVoltage: '5V DC',
    logicVoltage: '5V TTL',
    totalQuantity: 1,
    virtualLabType: 'ultrasonic-hcsr04',
  });
  const greenLedAlt = makeInv({
    id: 'inv-led-green',
    componentKey: 'led-green',
    name: '5mm Green LED',
    category: 'Discrete / Passive',
    totalQuantity: 4,
    virtualLabType: 'led',
  });

  const bom: ProjectBomRecord[] = [
    makeBom({ id: 'b-uno', projectId: 'proj-x', componentKey: 'arduino-uno', name: 'Arduino UNO R3', requiredQuantity: 1 }),
    makeBom({ id: 'b-led', projectId: 'proj-x', componentKey: 'led-red', name: '5mm Red LED', category: 'Discrete / Passive', requiredQuantity: 3, estimatedPricePkr: 15 }),
    makeBom({ id: 'b-res', projectId: 'proj-x', componentKey: 'resistor-220', name: '220Ω Resistor', category: 'Discrete / Passive', requiredQuantity: 2, estimatedPricePkr: 10 }),
    makeBom({ id: 'b-ultra', projectId: 'proj-x', componentKey: 'ultrasonic-hcsr04', name: 'HC-SR04 Ultrasonic Sensor', category: 'Sensor', requiredQuantity: 1, estimatedPricePkr: 280 }),
  ];

  const rows = matchBomToInventory(bom, [uno, leds, sensor5v, greenLedAlt], [], 'proj-x', {
    targetBoards: 'ESP32 DevKit V1 (3.3V logic)',
    powerSourceAndRails: '3.3V rail',
  });

  assert.equal(rows[0].status, 'available');
  assert.equal(rows[1].status, 'insufficient');
  assert.equal(rows[1].remainingToAcquireQty, 2);
  assert.ok(rows[1].alternativesInInventory.some((a) => a.inventoryItem.componentKey === 'led-green'));
  assert.equal(rows[2].status, 'missing');
  assert.equal(rows[2].remainingToAcquireQty, 2);
  assert.equal(rows[3].status, 'incompatible');

  const readiness = computeProjectReadiness(rows, [], bom);
  assert.equal(readiness.isReady, false);
  assert.equal(readiness.availableComponentsCount, 1);
  assert.equal(readiness.insufficientComponentsCount, 1);
  assert.equal(readiness.missingComponentsCount, 1);
  assert.equal(readiness.incompatibleComponentsCount, 1);
  assert.ok(readiness.blockingReasons.length >= 3);
  assert.ok(readiness.estimatedPurchaseCostPkr > 0);
});

test('generateDeterministicProjectBom extracts grounded parts without inventing specs for unseen items', () => {
  const proj = createBlankProject({
    name: 'LED + Unknown LiDAR Test',
    goal: 'Blink a Red LED and interface TF-Luna Custom LiDAR',
    targetBoards: 'Arduino UNO R3',
    powerSourceAndRails: '5V USB',
    sensorsAndActuators: 'Red LED, TF-Luna Custom LiDAR',
    constraints: 'Low power',
    experienceLevel: 'Beginner',
    toolchain: 'Arduino IDE',
  });

  proj.pinnedArtifacts.push({
    id: 'pin-bom-1',
    title: 'Initial BOM',
    kind: 'bom',
    sourceSection: 'components-bom',
    content: '| Component | Qty | Notes |\n|---|---|---|\n| Arduino UNO R3 | 1 | Controller |\n| TF-Luna Custom LiDAR | 1 | Distance |\n',
    version: 1,
    updatedAt: '2026-12-10T00:00:00.000Z',
  });

  const bom = generateDeterministicProjectBom(proj, []);
  const uno = bom.find((b) => b.componentKey === 'arduino-uno');
  const led = bom.find((b) => b.componentKey === 'led');
  const unknown = bom.find((b) => b.name.includes('TF-Luna'));

  assert.ok(uno);
  assert.equal(uno.verificationStatus, 'verified-catalog');
  assert.ok(led);
  assert.ok(unknown);
  assert.equal(unknown.verificationStatus, 'unverified-estimate');
  assert.equal(unknown.voltageRating, '');
  assert.deepEqual(unknown.pinNames, []);
});

test('buildAllocationPlan and buildCompleteProjectPackageFromInventory produce working ERC-verified build', () => {
  const proj = createBlankProject({
    name: 'Ready LED Blinker',
    goal: 'Blink an LED safely on Arduino UNO',
    targetBoards: 'Arduino UNO R3',
    powerSourceAndRails: '5V USB',
    sensorsAndActuators: 'Red LED, 220Ω Resistor',
    constraints: 'Beginner safe',
    experienceLevel: 'Beginner',
    toolchain: 'Arduino IDE',
  });

  const inv: InventoryRecord[] = [
    makeInv({ id: 'inv-uno', componentKey: 'arduino-uno', totalQuantity: 2 }),
    makeInv({
      id: 'inv-led',
      componentKey: 'led',
      name: '5mm Light Emitting Diode (LED)',
      category: 'Discrete / Passive',
      operatingVoltage: '2.0V',
      logicVoltage: '2.0V',
      totalQuantity: 5,
      virtualLabType: 'led',
    }),
    makeInv({
      id: 'inv-res',
      componentKey: 'resistor-220',
      name: '220Ω Resistor',
      category: 'Discrete / Passive',
      operatingVoltage: 'Passive',
      logicVoltage: 'Passive',
      totalQuantity: 10,
      virtualLabType: 'resistor-220',
    }),
    makeInv({
      id: 'inv-wire',
      componentKey: 'jumper-wires',
      name: 'Dupont Jumper Wires',
      category: 'Power & Prototyping',
      operatingVoltage: 'Passive',
      logicVoltage: 'Passive',
      totalQuantity: 2,
      virtualLabType: null,
    }),
  ];

  const bom = generateDeterministicProjectBom(proj);
  const plan = buildAllocationPlan(bom, inv, [], proj.id);
  assert.equal(plan.shortages.length, 0);
  assert.ok(plan.allocationsToWrite.length >= 3);

  const pkg = buildCompleteProjectPackageFromInventory(proj, bom, inv, plan.allocationsToWrite);
  assert.equal(pkg.ercPassed, true);
  assert.ok(pkg.wiringTable.length >= 2);
  assert.ok(pkg.firmwareCode.includes('pinMode'));
  assert.ok(pkg.assemblyInstructions.length >= 2);
  assert.ok(pkg.testingInstructions.length >= 2);
});
