import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessCartInventory,
  buildCartBomMarkdown,
  cartItemFromDetection,
  mergeOrAddCartItem,
  ScannedCartItem,
  verifyAndMaterializeProjectSpec,
} from './visionProjectBuilder';
import { DetectedComponentResult } from './visionComponentDb';

function makeDetection(overrides: Partial<DetectedComponentResult>): DetectedComponentResult {
  return {
    localId: 'det-1',
    componentName: 'Arduino UNO R3',
    modelNumber: 'UNO R3',
    matchedCatalogId: 'arduino-uno',
    category: 'Microcontroller',
    manufacturer: 'Arduino',
    pinCount: 8,
    pinNames: ['5V', 'GND', 'D13'],
    pinFunctions: [{ pinName: 'D13', pinFunction: 'Digital I/O', voltage: '5V' }],
    operatingVoltage: '5V',
    electricalSpecs: '20mA max/pin',
    confidence: 95,
    estimatedPricePkr: 1450,
    isUncertain: false,
    isUnknown: false,
    needsUserConfirmation: false,
    confirmationPrompt: '',
    visuallySimilarVariants: [],
    externalPowerRequired: false,
    safetyNotes: [],
    notes: '5V MCU board',
    ...overrides,
  };
}

test('mergeOrAddCartItem prevents duplicate rows and increments quantity when scanning same component twice', () => {
  const uno1 = cartItemFromDetection(makeDetection({ matchedCatalogId: 'arduino-uno', componentName: 'Arduino UNO R3' }), {
    quantity: 1,
  });
  const res1 = mergeOrAddCartItem([], uno1);
  assert.equal(res1.merged, false);
  assert.equal(res1.nextCart.length, 1);
  assert.equal(res1.nextCart[0].quantity, 1);

  const led1 = cartItemFromDetection(
    makeDetection({ matchedCatalogId: 'led', componentName: '5mm Light Emitting Diode (LED)', category: 'Discrete / Passive' }),
    { quantity: 1 }
  );
  const res2 = mergeOrAddCartItem(res1.nextCart, led1);
  assert.equal(res2.merged, false);
  assert.equal(res2.nextCart.length, 2);

  // Scan another Red LED -> should merge into existing LED item
  const led2 = cartItemFromDetection(
    makeDetection({ matchedCatalogId: 'led', componentName: 'Red LED 5mm', category: 'Discrete / Passive' }),
    { quantity: 2 }
  );
  const res3 = mergeOrAddCartItem(res2.nextCart, led2);
  assert.equal(res3.merged, true);
  assert.equal(res3.nextCart.length, 2);
  const mergedLed = res3.nextCart.find((i) => i.catalogId === 'led');
  assert.equal(mergedLed?.quantity, 3);
});

test('assessCartInventory flags critical missing safety components for LED without resistor and DC motor without driver', () => {
  const uno = cartItemFromDetection(makeDetection({ matchedCatalogId: 'arduino-uno' }));
  const led = cartItemFromDetection(makeDetection({ matchedCatalogId: 'led', componentName: 'Red LED', category: 'Discrete / Passive' }));
  const assessmentLed = assessCartInventory([uno, led]);

  assert.ok(
    assessmentLed.missingEssentials.some((m) => m.id === 'resistor-220' && m.criticalForSafety),
    'LED in cart without resistor must report a critical safety missing essential'
  );

  const motor = cartItemFromDetection(makeDetection({ matchedCatalogId: 'dc-motor', componentName: 'TT DC Motor', category: 'Actuator' }));
  const assessmentMotor = assessCartInventory([uno, motor]);

  assert.ok(
    assessmentMotor.missingEssentials.some((m) => m.id === 'l298n-driver' && m.criticalForSafety),
    'DC motor in cart without driver must flag L298N safety requirement'
  );
  assert.ok(
    assessmentMotor.missingEssentials.some((m) => m.id === 'battery-pack' && m.criticalForSafety),
    'DC motor in cart without battery pack must flag external power requirement'
  );
});

test('verifyAndMaterializeProjectSpec creates ready, ERC-clean LED Blinking Project when safe parts exist in cart', () => {
  const cart: ScannedCartItem[] = [
    cartItemFromDetection(makeDetection({ matchedCatalogId: 'arduino-uno', componentName: 'Arduino UNO' })),
    cartItemFromDetection(makeDetection({ matchedCatalogId: 'led', componentName: 'Red LED', category: 'Discrete / Passive' })),
    cartItemFromDetection(makeDetection({ matchedCatalogId: 'resistor-220', componentName: '220Ω Resistor', category: 'Discrete / Passive' })),
    cartItemFromDetection(makeDetection({ matchedCatalogId: 'breadboard', componentName: 'Breadboard', category: 'Power & Prototyping' })),
    cartItemFromDetection(makeDetection({ matchedCatalogId: 'jumper-wires', componentName: 'Dupont Jumper Wires', category: 'Power & Prototyping' }), { quantity: 3 }),
  ];

  const project = verifyAndMaterializeProjectSpec({
    index: 0,
    cart,
    language: 'en',
    raw: {
      id: 'led-blink',
      rank: 1,
      readinessStatus: 'ready',
      overview: {
        name: 'LED Blinking Project',
        description: 'Blinks an external Red LED safely via D13 and a 220Ω resistor.',
        workingPrinciple: 'D13 toggles HIGH/LOW every 500ms while the 220Ω resistor limits LED current to ~13mA.',
        difficulty: 'Beginner',
        learningObjectives: ['Digital output', 'Current-limiting resistors'],
      },
      bom: [
        { catalogId: 'arduino-uno', name: 'Arduino UNO R3', quantity: 1, specifications: '5V ATmega328P', purpose: 'Controller', estimatedUnitPricePkr: 1450 },
        { catalogId: 'led', name: '5mm Light Emitting Diode (LED)', quantity: 1, specifications: 'Red 2V 20mA', purpose: 'Indicator output', estimatedUnitPricePkr: 15 },
        { catalogId: 'resistor-220', name: '220Ω Resistor', quantity: 1, specifications: '1/4W Carbon Film', purpose: 'Current limiter', estimatedUnitPricePkr: 10 },
      ],
      missingComponents: [],
      circuitSpec: {
        controllerType: 'arduino-uno',
        components: [
          { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO' },
          { id: 'r-1', type: 'resistor-220', label: '220Ω Resistor' },
          { id: 'led-1', type: 'led', label: 'Red LED', color: '#ef4444' },
        ],
        wires: [
          { fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'r-1', toPinId: 'P1', label: 'D13 -> 220Ω' },
          { fromComponentId: 'r-1', fromPinId: 'P2', toComponentId: 'led-1', toPinId: 'A', label: '220Ω -> LED Anode' },
          { fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', label: 'LED Cathode -> GND' },
        ],
      },
      arduinoCode: {
        filename: 'led_blink.ino',
        code: 'void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); }',
        beginnerExplanation: 'Configures pin 13 and toggles it every 500ms.',
        librariesRequired: [],
      },
      assemblyGuide: ['Insert LED and 220Ω resistor on breadboard.', 'Connect D13 and GND.'],
      troubleshooting: [{ issue: 'LED off', cause: 'Reversed polarity', solution: 'Flip LED anode/cathode.' }],
    },
  });

  assert.equal(project.ercPassed, true);
  assert.equal(project.circuitSafeToBuild, true);
  assert.equal(project.readinessStatus, 'ready');
  assert.equal(project.missingComponents.length, 0);
  assert.equal(project.readinessScore, 100);
  assert.ok(project.totalCostPkr >= 1475);
  assert.equal(project.wiringTable.length, 3);
});

test('verifyAndMaterializeProjectSpec blocks unsafe LED without series resistor and marks missing resistor criticalForSafety', () => {
  const uno = cartItemFromDetection(makeDetection({ matchedCatalogId: 'arduino-uno' }));
  const led = cartItemFromDetection(makeDetection({ matchedCatalogId: 'led', componentName: 'Red LED', category: 'Discrete / Passive' }));

  const unsafeProject = verifyAndMaterializeProjectSpec({
    index: 0,
    cart: [uno, led],
    language: 'en',
    raw: {
      id: 'unsafe-led',
      rank: 1,
      readinessStatus: 'ready',
      overview: { name: 'Direct LED Hazard' },
      bom: [
        { catalogId: 'arduino-uno', name: 'Arduino UNO R3', quantity: 1, estimatedUnitPricePkr: 1450 },
        { catalogId: 'led', name: 'Red LED', quantity: 1, estimatedUnitPricePkr: 15 },
      ],
      missingComponents: [],
      circuitSpec: {
        controllerType: 'arduino-uno',
        components: [
          { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO' },
          { id: 'led-1', type: 'led', label: 'Red LED' },
        ],
        wires: [
          { fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'led-1', toPinId: 'A', label: 'Direct GPIO' },
          { fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', label: 'GND' },
        ],
      },
    },
  });

  assert.equal(unsafeProject.ercPassed, false);
  assert.equal(unsafeProject.circuitSafeToBuild, false);
  assert.equal(unsafeProject.readinessStatus, 'missing-parts');
  assert.ok(unsafeProject.safetyBlockReason);
  assert.ok(
    unsafeProject.missingComponents.some((m) => m.criticalForSafety && /resistor/i.test(m.name)),
    'Missing 220Ω resistor should be surfaced automatically as criticalForSafety'
  );
});

test('buildCartBomMarkdown strips base64 thumbnails and produces compact Markdown table under Firestore 32KB cap', () => {
  const hugeDataUrl = 'data:image/jpeg;base64,' + 'A'.repeat(40000);
  const uno = cartItemFromDetection(makeDetection({ matchedCatalogId: 'arduino-uno' }), {
    thumbnailDataUrl: hugeDataUrl,
  });

  const md = buildCartBomMarkdown([uno], 'Test Rover');
  assert.ok(md.length < 30_000);
  assert.equal(md.includes('data:image/'), false);
  assert.match(md, /Arduino UNO R3/);
  assert.match(md, /PKR/);
});

test('verifyAndMaterializeProjectSpec materializes non-catalog universal modules via custom-module + customSpec', () => {
  const uno = cartItemFromDetection(makeDetection({ matchedCatalogId: 'arduino-uno' }));
  const tcs34725 = cartItemFromDetection(
    makeDetection({
      localId: 'det-rgb',
      componentName: 'TCS34725 RGB Color Sensor',
      modelNumber: 'TCS34725',
      matchedCatalogId: 'tcs34725',
      category: 'Sensor',
      operatingVoltage: '5V / 3.3V (onboard regulator)',
      pinCount: 4,
      pinNames: ['VIN', 'GND', 'SDA', 'SCL'],
      pinFunctions: [
        { pinName: 'VIN', pinFunction: 'Supply input', voltage: '5V' },
        { pinName: 'GND', pinFunction: 'Ground', voltage: '0V' },
        { pinName: 'SDA', pinFunction: 'I2C Data', voltage: '5V' },
        { pinName: 'SCL', pinFunction: 'I2C Clock', voltage: '5V' },
      ],
    })
  );

  assert.equal(tcs34725.virtualLabType, 'custom-module');

  const project = verifyAndMaterializeProjectSpec({
    index: 0,
    cart: [uno, tcs34725],
    language: 'en',
    raw: {
      id: 'rgb-sorter',
      rank: 1,
      readinessStatus: 'ready',
      overview: {
        name: 'TCS34725 RGB Color Reader',
        description: 'Reads RGB color reflectance over I2C using the scanned TCS34725 module.',
      },
      bom: [
        { catalogId: 'arduino-uno', name: 'Arduino UNO R3', quantity: 1, estimatedUnitPricePkr: 1450 },
        { catalogId: 'tcs34725', name: 'TCS34725 RGB Color Sensor', quantity: 1, estimatedUnitPricePkr: 550 },
      ],
      missingComponents: [],
      circuitSpec: {
        controllerType: 'arduino-uno',
        components: [
          { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO' },
          {
            id: 'rgb-1',
            type: 'custom-module',
            modelNumber: 'TCS34725',
            label: 'TCS34725 RGB Sensor',
          },
        ],
        wires: [
          { fromComponentId: 'mcu-1', fromPinId: '5V', toComponentId: 'rgb-1', toPinId: 'VIN', label: 'VCC' },
          { fromComponentId: 'mcu-1', fromPinId: 'GND1', toComponentId: 'rgb-1', toPinId: 'GND', label: 'GND' },
          { fromComponentId: 'mcu-1', fromPinId: 'A4', toComponentId: 'rgb-1', toPinId: 'SDA', label: 'SDA' },
          { fromComponentId: 'mcu-1', fromPinId: 'A5', toComponentId: 'rgb-1', toPinId: 'SCL', label: 'SCL' },
        ],
      },
      arduinoCode: {
        filename: 'tcs34725_reader.ino',
        code: '#include <Wire.h>\nvoid setup(){ Wire.begin(); }\nvoid loop(){}',
        beginnerExplanation: 'Initializes I2C bus.',
        librariesRequired: ['Wire.h'],
      },
    },
  });

  const placedRgb = project.labState.components.find((c) => c.id === 'rgb-1');
  assert.ok(placedRgb);
  assert.equal(placedRgb.type, 'custom-module');
  assert.ok(placedRgb.customSpec?.pins.length === 4);
  assert.equal(project.ercPassed, true, `Expected ERC pass for custom-module, issues: ${project.ercIssues.join('; ')}`);
  assert.equal(project.wiringTable.length, 4);
});

