import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateBomWithFallback,
  generateBuildFromInventoryWithFallback,
  validateInventoryBomPayload,
  validateInventoryBuildPayload,
} from './geminiInventoryService';
import { createBomRecordFromSpec, InventoryRecord } from '../src/lib/inventoryEngine';
import { TRUSTED_COMPONENT_SPECS } from '../src/lib/visionComponentDb';

test('validateInventoryBomPayload rejects missing or empty projectContext', () => {
  const bad1 = validateInventoryBomPayload({});
  assert.equal(bad1.ok, false);

  const bad2 = validateInventoryBomPayload({ projectContext: { name: '   ', goal: '' } });
  assert.equal(bad2.ok, false);

  const good = validateInventoryBomPayload({
    projectId: 'proj-1',
    projectContext: { name: 'Smart Plant Waterer', goal: 'Soil moisture monitor + pump' },
    inventory: [],
  });
  assert.equal(good.ok, true);
});

test('validateInventoryBuildPayload requires non-empty bomItems', () => {
  const bad = validateInventoryBuildPayload({
    projectId: 'proj-1',
    projectContext: { name: 'Bot' },
    bomItems: [],
  });
  assert.equal(bad.ok, false);

  const good = validateInventoryBuildPayload({
    projectId: 'proj-1',
    projectContext: { name: 'Bot' },
    bomItems: [
      {
        id: 'arduino-uno',
        projectId: 'proj-1',
        componentKey: 'arduino-uno',
        name: 'Arduino UNO R3',
        requiredQuantity: 1,
      },
    ],
  });
  assert.equal(good.ok, true);
});

test('generateBomWithFallback grounds catalog parts and flags unknown specs honestly without fabricating ratings', async () => {
  const mockAi = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          bomItems: [
            {
              componentName: 'Arduino UNO',
              modelNumber: 'UNO R3',
              category: 'Microcontroller',
              requiredQuantity: 1,
              specifications: '8-bit AVR MCU',
              voltageRating: '5V',
              currentRating: '500mA',
              pinNames: ['D13', 'GND'],
              estimatedPricePkr: 1500,
              compatibleAlternatives: ['Arduino Nano'],
              datasheetUrl: 'https://fake-guessed-url.example/uno',
              isEssential: true,
              isUnknownSpec: false,
              notes: 'Main controller',
            },
            {
              componentName: 'Proprietary Quantum Flux Board XYZ-999',
              modelNumber: 'XYZ-999',
              category: 'IC / Logic',
              requiredQuantity: 2,
              specifications: 'Made up specs',
              voltageRating: '99V',
              currentRating: '50A',
              pinNames: ['FAKE1'],
              estimatedPricePkr: 500,
              compatibleAlternatives: [],
              datasheetUrl: 'https://evil.invalid/xyz',
              isEssential: true,
              isUnknownSpec: true,
              notes: 'Unknown custom sensor module',
            },
          ],
        }),
      }),
    },
  } as unknown as Parameters<typeof generateBomWithFallback>[0]['ai'];

  const res = await generateBomWithFallback({
    ai: mockAi,
    projectId: 'proj-test',
    projectContext: {
      name: 'Test Rig',
      goal: 'Blink LED with custom module',
      targetBoards: 'Arduino UNO',
      powerSourceAndRails: '5V USB',
      sensorsAndActuators: 'LED',
      constraints: '',
      experienceLevel: 'Beginner',
      toolchain: 'Arduino IDE',
    },
    inventory: [],
    customCatalog: [],
    pinnedArtifacts: [],
  });

  const uno = res.bomItems.find((b) => b.componentKey === 'arduino-uno');
  assert.ok(uno);
  assert.equal(uno.verificationStatus, 'verified-catalog');
  assert.equal(uno.datasheetUrl, TRUSTED_COMPONENT_SPECS['arduino-uno'].datasheetUrl || '');

  const unknown = res.bomItems.find((b) => b.componentKey === 'xyz-999');
  assert.ok(unknown);
  assert.equal(unknown.verificationStatus, 'unverified-estimate');
  assert.equal(unknown.voltageRating, '');
  assert.deepEqual(unknown.pinNames, []);
  assert.equal(unknown.datasheetUrl, '');
  assert.ok(res.unverifiedCount >= 1);
});

test('generateBuildFromInventoryWithFallback returns ERC-validated build package', async () => {
  const unoSpec = TRUSTED_COMPONENT_SPECS['arduino-uno'];
  const ledSpec = TRUSTED_COMPONENT_SPECS['led'];
  const resSpec = TRUSTED_COMPONENT_SPECS['resistor-220'];

  const bomItems = [
    createBomRecordFromSpec('proj-blink', unoSpec, 1),
    createBomRecordFromSpec('proj-blink', ledSpec, 1),
    createBomRecordFromSpec('proj-blink', resSpec, 1),
  ];
  const nowIso = new Date().toISOString();
  const inventory: InventoryRecord[] = [
    {
      id: 'inv-uno',
      componentKey: 'arduino-uno',
      customComponentId: '',
      name: unoSpec.name,
      modelNumber: unoSpec.modelNumber,
      category: 'Microcontroller',
      manufacturer: 'Arduino',
      operatingVoltage: '5V',
      logicVoltage: '5V',
      currentRating: '500mA',
      specifications: unoSpec.electricalSpecs,
      pins: unoSpec.pins,
      pinNames: unoSpec.pins.map((p) => p.pinName),
      totalQuantity: 1,
      estimatedPricePkr: 1500,
      compatibleAlternatives: [],
      datasheetUrl: unoSpec.datasheetUrl || '',
      visibleMarkings: [],
      verificationSource: 'verified-catalog',
      virtualLabType: 'arduino-uno',
      notes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'inv-led',
      componentKey: 'led',
      customComponentId: '',
      name: ledSpec.name,
      modelNumber: ledSpec.modelNumber,
      category: 'Actuator',
      manufacturer: 'Generic',
      operatingVoltage: '2.0V',
      logicVoltage: '5V',
      currentRating: '20mA',
      specifications: ledSpec.electricalSpecs,
      pins: ledSpec.pins,
      pinNames: ledSpec.pins.map((p) => p.pinName),
      totalQuantity: 2,
      estimatedPricePkr: 10,
      compatibleAlternatives: [],
      datasheetUrl: '',
      visibleMarkings: [],
      verificationSource: 'verified-catalog',
      virtualLabType: 'led',
      notes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'inv-r220',
      componentKey: 'resistor-220',
      customComponentId: '',
      name: resSpec.name,
      modelNumber: resSpec.modelNumber,
      category: 'Discrete / Passive',
      manufacturer: 'Generic',
      operatingVoltage: 'Any',
      logicVoltage: 'Passive',
      currentRating: '0.25W',
      specifications: resSpec.electricalSpecs,
      pins: resSpec.pins,
      pinNames: resSpec.pins.map((p) => p.pinName),
      totalQuantity: 5,
      estimatedPricePkr: 5,
      compatibleAlternatives: [],
      datasheetUrl: '',
      visibleMarkings: [],
      verificationSource: 'verified-catalog',
      virtualLabType: 'resistor-220',
      notes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const mockAi = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          overview: 'Verified 5V Arduino LED blink circuit built from owned stock.',
          firmwareCode:
            'const int LED_PIN = 13;\nvoid setup() { pinMode(LED_PIN, OUTPUT); Serial.begin(9600); }\nvoid loop() { digitalWrite(LED_PIN, HIGH); delay(500); digitalWrite(LED_PIN, LOW); delay(500); }',
          installationGuide: ['Install Arduino IDE 2.x', 'Select Arduino UNO board'],
          assemblyInstructions: ['Connect D13 -> 220R -> LED Anode -> GND'],
          testingInstructions: ['Verify LED blinks at 1Hz'],
          troubleshootingGuide: [
            { issue: 'LED stays off', cause: 'Reversed polarity', solution: 'Check anode/cathode' },
          ],
        }),
      }),
    },
  } as unknown as Parameters<typeof generateBuildFromInventoryWithFallback>[0]['ai'];

  const res = await generateBuildFromInventoryWithFallback({
    ai: mockAi,
    projectId: 'proj-blink',
    projectContext: {
      name: 'LED Blink',
      goal: 'Blink status LED',
      targetBoards: 'Arduino UNO',
      powerSourceAndRails: '5V USB',
      sensorsAndActuators: 'LED',
      constraints: '',
      experienceLevel: 'Beginner',
      toolchain: 'Arduino IDE',
    },
    bomItems,
    inventory,
    allocations: [],
    language: 'en',
  });

  assert.equal(res.readiness.isReady, true);
  assert.equal(res.buildPackage.ercPassed, true);
  assert.ok(res.buildPackage.wiringTable.length >= 3);
  assert.ok(res.buildPackage.firmwareCode.includes('LED_PIN'));
});
