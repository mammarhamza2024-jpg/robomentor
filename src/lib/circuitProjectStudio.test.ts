import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessSimulationSupport,
  buildOfflineCircuitProjectPackage,
  buildProjectBomRecordsFromStudioCost,
  computeStudioCostAndInventory,
  generateCircuitFirmwareFromLabState,
  materializeAiProjectBuild,
} from './circuitProjectStudio';
import { InventoryRecord } from './inventoryEngine';
import { runCircuitDiagnostics } from './virtualLabEngine';
import { VirtualLabWorkspaceState } from './virtualLabLibrary';

test('materializeAiProjectBuild resolves AI circuit and auto-repairs missing LED resistor', () => {
  const result = materializeAiProjectBuild(
    {
      spec: {
        projectName: 'Smart Blink Alert',
        summary: 'LED alert driven by Arduino UNO D13.',
        workingPrinciple: 'MCU toggles D13 safely.',
        difficulty: 'Beginner',
        boardType: 'arduino-uno',
      },
      components: [
        { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO', modelNumber: 'UNO R3', purpose: 'Controller' },
        { id: 'led-1', type: 'led', label: 'Status LED', modelNumber: '5mm Red', purpose: 'Indicator' },
      ],
      wires: [
        { fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'led-1', toPinId: 'A', label: 'LED' },
        { fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', label: 'GND' },
      ],
    },
    { preferredBoard: 'arduino-uno', difficulty: 'Beginner' }
  );

  assert.equal(result.spec.boardType, 'arduino-uno');
  assert.ok(result.labState.components.some((c) => c.type === 'resistor-220'));
  assert.equal(
    result.validation.issues.filter((i) => i.severity === 'error').length,
    0
  );
  assert.ok(result.repairAppliedSummary.length >= 1);
  assert.ok(result.assemblyGuide.wiringSequence.length > 0);
});

test('buildOfflineCircuitProjectPackage creates ERC-clean obstacle robot', () => {
  const pkg = buildOfflineCircuitProjectPackage({
    prompt: 'Create an obstacle avoiding robot using Arduino UNO with ultrasonic and motor driver',
    preferredBoard: 'arduino-uno',
    difficulty: 'Intermediate',
  });

  assert.equal(pkg.spec.boardType, 'arduino-uno');
  assert.ok(pkg.labState.components.some((c) => c.type === 'ultrasonic-hcsr04'));
  assert.ok(pkg.labState.components.some((c) => c.type === 'l298n-driver'));
  assert.equal(pkg.validation.passed, true);
  assert.ok(pkg.firmware.code.includes('TRIG_PIN'));
});

test('generateCircuitFirmwareFromLabState supports UNO, ESP32, Raspberry Pi Python, and Roman Urdu comments', () => {
  const unoState: VirtualLabWorkspaceState = {
    presetId: 'test',
    components: [
      { id: 'mcu-1', type: 'arduino-uno', label: 'UNO', x: 100, y: 100 },
      { id: 'r-1', type: 'resistor-220', label: 'R220', x: 260, y: 100 },
      { id: 'led-1', type: 'led', label: 'LED', x: 380, y: 100 },
    ],
    wires: [
      { id: 'w1', fromComponentId: 'mcu-1', fromPinId: 'D9', toComponentId: 'r-1', toPinId: 'P1', color: '#eab308' },
      { id: 'w2', fromComponentId: 'r-1', fromPinId: 'P2', toComponentId: 'led-1', toPinId: 'A', color: '#eab308' },
      { id: 'w3', fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', color: '#1e293b' },
    ],
    code: '',
  };

  const cppEn = generateCircuitFirmwareFromLabState(unoState, {
    boardType: 'arduino-uno',
    includeRomanUrdu: false,
    projectName: 'Signal Test',
  });
  assert.equal(cppEn.language, 'cpp');
  assert.match(cppEn.code, /const int STATUS_LED_PIN = 9;/);

  const cppUr = generateCircuitFirmwareFromLabState(unoState, {
    boardType: 'esp32-devkit',
    includeRomanUrdu: true,
    projectName: 'Signal Test',
  });
  assert.match(cppUr.code, /Active circuit ki exact pin wiring/);

  const piState: VirtualLabWorkspaceState = {
    presetId: 'pi-test',
    components: [
      { id: 'pi-1', type: 'raspberry-pi', label: 'RPi', x: 100, y: 100 },
      { id: 'r-1', type: 'resistor-220', label: 'R220', x: 260, y: 100 },
      { id: 'led-1', type: 'led', label: 'LED', x: 380, y: 100 },
    ],
    wires: [
      { id: 'w1', fromComponentId: 'pi-1', fromPinId: 'GPIO17', toComponentId: 'r-1', toPinId: 'P1', color: '#eab308' },
      { id: 'w2', fromComponentId: 'r-1', fromPinId: 'P2', toComponentId: 'led-1', toPinId: 'A', color: '#eab308' },
      { id: 'w3', fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'pi-1', toPinId: 'GND', color: '#1e293b' },
    ],
    code: '',
  };

  const piPy = generateCircuitFirmwareFromLabState(piState, {
    boardType: 'raspberry-pi',
    projectName: 'Pi LED Node',
  });
  assert.equal(piPy.language, 'python');
  assert.ok(piPy.filename.endsWith('.py'));
  assert.match(piPy.code, /from gpiozero import/);
  assert.match(piPy.code, /LED\(17\)/);
});

test('assessSimulationSupport truthfully distinguishes simulated, estimated, and unsupported parts', () => {
  const mixedState: VirtualLabWorkspaceState = {
    presetId: 'mixed',
    components: [
      { id: 'pi-1', type: 'raspberry-pi', label: 'Raspberry Pi 4', x: 80, y: 80 },
      { id: 'cap-1', type: 'capacitor-electrolytic', label: '100uF Cap', x: 280, y: 80 },
      { id: 'led-1', type: 'led', label: 'Status LED', x: 420, y: 80 },
      {
        id: 'cust-1',
        type: 'custom-module',
        label: 'BME280',
        x: 560,
        y: 80,
        customSpec: {
          modelNumber: 'BME280',
          pins: [{ id: 'VCC', label: 'VCC', role: 'power', voltage: 3.3 }],
        },
      },
    ],
    wires: [],
    code: '',
  };

  const audit = assessSimulationSupport(mixedState);
  const byId = new Map(audit.map((a) => [a.componentId, a.supportLevel]));
  assert.equal(byId.get('pi-1'), 'unsupported');
  assert.equal(byId.get('cust-1'), 'unsupported');
  assert.equal(byId.get('cap-1'), 'estimated');
  assert.equal(byId.get('led-1'), 'simulated');
});

test('computeStudioCostAndInventory never invents prices or inventory stock', () => {
  const state: VirtualLabWorkspaceState = {
    presetId: 'cost-test',
    components: [
      { id: 'mcu-1', type: 'arduino-uno', label: 'UNO', x: 80, y: 80 },
      { id: 'pot-1', type: 'potentiometer', label: '10k Pot', x: 280, y: 80 },
      { id: 'led-1', type: 'led', label: 'LED 1', x: 420, y: 80 },
      { id: 'led-2', type: 'led', label: 'LED 2', x: 480, y: 80 },
    ],
    wires: [],
    code: '',
  };

  const emptySummary = computeStudioCostAndInventory(state, [], [], [], 'proj-1');
  assert.equal(emptySummary.hasRecordedInventory, false);
  const potRow = emptySummary.items.find((r) => r.virtualLabType === 'potentiometer');
  assert.ok(potRow);
  assert.equal(potRow.unitPricePkr, null);
  assert.equal(potRow.priceSource, 'unverified');
  assert.equal(potRow.stockStatus, 'no-stock-recorded');
  assert.equal(potRow.ownedAvailableQty, 0);

  const realInventory: InventoryRecord[] = [
    {
      id: 'inv-uno',
      componentKey: 'arduino-uno',
      customComponentId: '',
      name: 'Arduino UNO R3',
      modelNumber: 'A000066',
      category: 'Microcontroller',
      manufacturer: 'Arduino',
      operatingVoltage: '5V',
      logicVoltage: '5V',
      currentRating: '500 mA',
      specifications: 'ATmega328P',
      pins: [],
      pinNames: [],
      totalQuantity: 1,
      estimatedPricePkr: 1500,
      compatibleAlternatives: [],
      datasheetUrl: '',
      visibleMarkings: [],
      verificationSource: 'verified-catalog',
      virtualLabType: 'arduino-uno',
      notes: '',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const stockedSummary = computeStudioCostAndInventory(state, [], realInventory, [], 'proj-1');
  assert.equal(stockedSummary.hasRecordedInventory, true);
  const unoRow = stockedSummary.items.find((r) => r.virtualLabType === 'arduino-uno');
  assert.equal(unoRow?.stockStatus, 'available');
  assert.equal(unoRow?.unitPricePkr, 1500);
  const ledRow = stockedSummary.items.find((r) => r.virtualLabType === 'led');
  assert.equal(ledRow?.requiredQty, 2);
  assert.equal(ledRow?.missingQty, 2);
  assert.equal(ledRow?.stockStatus, 'missing');

  const bomRecords = buildProjectBomRecordsFromStudioCost('proj-1', stockedSummary);
  assert.equal(bomRecords.length, stockedSummary.items.length);
});

test('runCircuitDiagnostics flags battery-pack missing common ground to controller', () => {
  const isolatedBatteryState: VirtualLabWorkspaceState = {
    presetId: 'batt-gnd-test',
    components: [
      { id: 'mcu-1', type: 'arduino-uno', label: 'UNO', x: 300, y: 100 },
      { id: 'drv-1', type: 'l298n-driver', label: 'L298N', x: 600, y: 100 },
      { id: 'bat-1', type: 'battery-pack', label: '7.4V Battery', x: 600, y: 320 },
    ],
    wires: [
      { id: 'w1', fromComponentId: 'bat-1', fromPinId: 'VCC', toComponentId: 'drv-1', toPinId: 'VCC', color: '#ef4444' },
      { id: 'w2', fromComponentId: 'bat-1', fromPinId: 'GND', toComponentId: 'drv-1', toPinId: 'GND', color: '#1e293b' },
      { id: 'w3', fromComponentId: 'mcu-1', fromPinId: 'D5', toComponentId: 'drv-1', toPinId: 'ENA', color: '#eab308' },
    ],
    code: '',
  };

  const report = runCircuitDiagnostics(
    isolatedBatteryState.components,
    isolatedBatteryState.wires,
    ''
  );
  assert.ok(report.issues.some((i) => i.id.startsWith('missing-common-gnd-bat-1')));
});
