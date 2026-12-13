import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPONENT_DEF_MAP, VirtualComponentType } from './virtualLabLibrary';
import { runCircuitDiagnostics } from './virtualLabEngine';
import {
  generateVisionCircuitPackage,
  hydrateAndDeduplicateDetections,
  matchTrustedComponentId,
  TRUSTED_COMPONENT_LIST,
} from './visionComponentDb';

test('matchTrustedComponentId accurately maps physical PCB markings and refuses unknown clutter', () => {
  assert.equal(matchTrustedComponentId('Arduino UNO R3 ATmega328P'), 'arduino-uno');
  assert.equal(matchTrustedComponentId('ESP32-CAM OV2640'), 'esp32-cam');
  assert.equal(matchTrustedComponentId('ESP32 DevKit V1'), 'esp32-devkit');
  assert.equal(matchTrustedComponentId('L298N Dual H-Bridge'), 'l298n-driver');
  assert.equal(matchTrustedComponentId('HC-SR04 Ultrasonic'), 'ultrasonic-hcsr04');
  assert.equal(matchTrustedComponentId('SSD1306 128x64 OLED'), 'oled-ssd1306');
  assert.equal(matchTrustedComponentId('Coffee mug on desk'), null);
});

test('Arduino UNO + L298N circuit package includes 2 DC motors, 7.4V battery, ENA/IN1-IN3, and Common GND', () => {
  const pkgEn = generateVisionCircuitPackage('l298n-driver', 'arduino-uno', 'en');
  const pkgUr = generateVisionCircuitPackage('l298n-driver', 'arduino-uno', 'ur-latn');

  assert.equal(pkgEn.ercPassed, true, 'L298N + Arduino UNO circuit must pass ERC cleanly');
  const types = pkgEn.labState.components.map((c) => c.type);
  assert.ok(types.includes('arduino-uno'));
  assert.ok(types.includes('l298n-driver'));
  assert.ok(types.includes('battery-pack'));
  assert.equal(types.filter((t) => t === 'dc-motor').length, 2);

  const wirePairs = pkgEn.labState.wires.map(
    (w) => `${w.fromComponentId}:${w.fromPinId}->${w.toComponentId}:${w.toPinId}`
  );
  assert.ok(wirePairs.some((w) => w.includes(':ENA')));
  assert.ok(wirePairs.some((w) => w.includes(':IN1')));
  assert.ok(wirePairs.some((w) => w.includes(':IN2')));
  assert.ok(wirePairs.some((w) => w.includes(':IN3')));
  assert.ok(wirePairs.some((w) => w.startsWith('vis-bat:GND->vis-bb:GND_IN')));
  assert.ok(wirePairs.some((w) => w.includes('vis-drv:GND')));
  assert.match(pkgEn.safetyWarnings.join(' '), /disconnect all power/i);
  assert.match(pkgUr.stepByStepInstructions.join(' '), /Common Ground/i);
});

test('HC-SR04 with ESP32 automatically inserts 3.3V protection resistor on ECHO line', () => {
  const pkg = generateVisionCircuitPackage('ultrasonic-hcsr04', 'esp32-devkit', 'en');
  assert.equal(pkg.ercPassed, true);
  assert.ok(
    pkg.labState.components.some((c) => c.type === 'resistor-10k'),
    'ESP32 3.3V board should protect 5V HC-SR04 ECHO pin with series/divider resistor'
  );
  assert.ok(
    pkg.labState.wires.some((w) => w.fromPinId === 'ECHO' && w.toComponentId === 'vis-rlvl')
  );
});

test('Every trusted scanned component generates valid pins and passes ERC on Arduino UNO and ESP32', () => {
  const boards: VirtualComponentType[] = ['arduino-uno', 'esp32-devkit'];

  for (const spec of TRUSTED_COMPONENT_LIST) {
    for (const board of boards) {
      for (const lang of ['en', 'ur-latn'] as const) {
        const bundle = generateVisionCircuitPackage(spec.id, board, lang);
        const compMap = new Map(bundle.labState.components.map((c) => [c.id, c]));

        assert.ok(bundle.labState.components.length >= 2, `${spec.id} (${board}) should have >=2 parts`);
        assert.ok(bundle.labState.wires.length >= 2, `${spec.id} (${board}) should have >=2 wires`);
        assert.ok(bundle.wiringTable.length === bundle.labState.wires.length);
        assert.ok(bundle.stepByStepInstructions.length > 0);
        assert.ok(bundle.safetyWarnings.length > 0);
        assert.ok(bundle.troubleshootingGuide.length > 0);
        assert.ok(bundle.labState.code.trim().length > 20);

        for (const w of bundle.labState.wires) {
          const fromC = compMap.get(w.fromComponentId);
          const toC = compMap.get(w.toComponentId);
          assert.ok(fromC, `Missing fromComponent ${w.fromComponentId} in ${spec.id}`);
          assert.ok(toC, `Missing toComponent ${w.toComponentId} in ${spec.id}`);
          const fromPins = COMPONENT_DEF_MAP[fromC.type].pins.map((p) => p.id);
          const toPins = COMPONENT_DEF_MAP[toC.type].pins.map((p) => p.id);
          assert.ok(
            fromPins.includes(w.fromPinId),
            `Invalid pin ${fromC.type}.${w.fromPinId} in ${spec.id} (${board})`
          );
          assert.ok(
            toPins.includes(w.toPinId),
            `Invalid pin ${toC.type}.${w.toPinId} in ${spec.id} (${board})`
          );
        }

        const diag = runCircuitDiagnostics(
          bundle.labState.components,
          bundle.labState.wires,
          bundle.labState.code
        );
        const errors = diag.issues.filter((i) => i.severity === 'error');
        assert.equal(
          errors.length,
          0,
          `Expected 0 ERC errors for ${spec.id} on ${board}, got: ${errors.map((e) => e.title).join('; ')}`
        );
      }
    }
  }
});

test('hydrateAndDeduplicateDetections deduplicates multiple hits and withholds pinouts for uncertain/unknown parts', () => {
  const results = hydrateAndDeduplicateDetections([
    {
      localId: 'd1',
      componentName: 'Arduino UNO R3',
      matchedCatalogId: 'arduino-uno',
      confidence: 92,
      isUncertain: false,
      isUnknown: false,
    },
    {
      localId: 'd2',
      componentName: 'Arduino UNO clone duplicate',
      matchedCatalogId: 'arduino-uno',
      confidence: 78,
      isUncertain: false,
      isUnknown: false,
    },
    {
      localId: 'd3',
      componentName: 'HC-SR04',
      matchedCatalogId: 'ultrasonic-hcsr04',
      confidence: 88,
      isUncertain: false,
      isUnknown: false,
    },
    {
      localId: 'd4',
      componentName: 'Blurry Black IC Module',
      matchedCatalogId: 'unknown',
      confidence: 28,
      isUncertain: true,
      isUnknown: true,
    },
    {
      localId: 'd5',
      componentName: 'DHT11 or DHT22 maybe',
      matchedCatalogId: 'dht11',
      confidence: 55,
      isUncertain: true,
      isUnknown: false,
    },
  ]);

  // Duplicate Arduino UNO collapsed to single highest-confidence match
  assert.equal(results.filter((r) => r.matchedCatalogId === 'arduino-uno').length, 1);
  assert.equal(results.find((r) => r.matchedCatalogId === 'arduino-uno')?.confidence, 92);

  // HC-SR04 auto-verified
  const us = results.find((r) => r.matchedCatalogId === 'ultrasonic-hcsr04');
  assert.ok(us);
  assert.equal(us.needsUserConfirmation, false);
  assert.equal(us.pinNames.length, 4);

  // Unknown item refuses guessed pinouts and asks user confirmation
  const unk = results.find((r) => r.matchedCatalogId === 'unknown');
  assert.ok(unk);
  assert.equal(unk.isUnknown, true);
  assert.equal(unk.needsUserConfirmation, true);
  assert.equal(unk.pinNames.length, 0);
  assert.equal(unk.pinFunctions.length, 0);

  // Low-confidence DHT11 requires confirmation before circuit generation
  const dht = results.find((r) => r.matchedCatalogId === 'dht11');
  assert.ok(dht);
  assert.equal(dht.needsUserConfirmation, true);
});

test('hydrateAndDeduplicateDetections safely ignores null/malformed entries and normalizes missing arrays', () => {
  const results = hydrateAndDeduplicateDetections([
    null as unknown as Record<string, unknown>,
    undefined as unknown as Record<string, unknown>,
    { componentName: 123 as unknown as string, confidence: Number.NaN },
  ]);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].pinFunctions, []);
  assert.deepEqual(results[0].pinNames, []);
  assert.deepEqual(results[0].visuallySimilarVariants, []);
  assert.equal(results[0].confidence, 0);
});

test('Universal recognition preserves non-catalog IC/sensor pinouts, markings, ratings, and matches saved CustomComponentRecord entries', () => {
  const savedBme: import('./visionComponentDb').CustomComponentRecord = {
    id: 'bme280-breakout',
    name: 'BME280 Environmental Sensor',
    modelNumber: 'BME280',
    category: 'Sensor',
    manufacturer: 'Bosch Sensortec',
    operatingVoltage: '3.3V',
    logicVoltage: '3.3V I2C / SPI',
    currentRating: '3.6µA @ 1Hz',
    electricalSpecs: 'Barometric pressure, humidity, and temperature I2C/SPI sensor (addr 0x76/0x77)',
    pins: [
      { pinName: 'VCC', pinFunction: '3.3V Supply', voltage: '3.3V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Ground', voltage: '0V', direction: 'ground' },
      { pinName: 'SCL', pinFunction: 'I2C Clock', voltage: '3.3V', direction: 'bus' },
      { pinName: 'SDA', pinFunction: 'I2C Data', voltage: '3.3V', direction: 'bus' },
    ],
    datasheetUrl: 'https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf',
    compatibilityNotes: '3.3V logic only; use level shifter on 5V Arduino.',
    visibleMarkings: ['BME280', 'GY-BME280'],
    visuallySimilarVariants: ['BMP280 (no humidity)', 'BME680 (gas sensor)'],
    requiredLibraries: ['Adafruit_BME280'],
    externalPowerRequired: false,
    estimatedPricePkr: 650,
    verificationSource: 'ai-lookup',
    createdAt: '2026-12-10T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
  };

  // Unsaved universal IC (DRV8825) keeps AI-extracted pins & OCR markings without failing back to catalog
  const universalOnly = hydrateAndDeduplicateDetections([
    {
      localId: 'univ-1',
      componentName: 'DRV8825 Stepper Motor Driver',
      modelNumber: 'DRV8825',
      matchedCatalogId: 'drv8825',
      category: 'Motor Driver',
      manufacturer: 'Texas Instruments',
      confidence: 88,
      isUncertain: false,
      isUnknown: false,
      operatingVoltage: '8.2V–45V VMOT (3.3V–5V logic)',
      currentRating: '2.5A max',
      electricalSpecs: 'Microstepping bipolar stepper driver up to 1/32 step',
      visibleMarkings: ['DRV8825', 'STEP', 'DIR', 'EN'],
      datasheetUrl: 'https://www.ti.com/lit/ds/symlink/drv8825.pdf',
      pinFunctions: [
        { pinName: 'STEP', pinFunction: 'Step pulse input', voltage: '3.3–5V' },
        { pinName: 'DIR', pinFunction: 'Direction input', voltage: '3.3–5V' },
        { pinName: 'GND', pinFunction: 'Ground', voltage: '0V' },
      ],
    },
  ]);

  assert.equal(universalOnly.length, 1);
  assert.equal(universalOnly[0].verificationStatus, 'ai-knowledge-verify');
  assert.equal(universalOnly[0].pinFunctions.length, 3);
  assert.deepEqual(universalOnly[0].visibleMarkings, ['DRV8825', 'STEP', 'DIR', 'EN']);

  // Saved DB record matches automatically by marking/model
  const matchedSaved = hydrateAndDeduplicateDetections(
    [
      {
        localId: 'saved-1',
        componentName: 'GY-BME280 Module',
        modelNumber: 'BME280',
        matchedCatalogId: 'bme280',
        confidence: 91,
        isUncertain: false,
        isUnknown: false,
      },
    ],
    [savedBme]
  );

  assert.equal(matchedSaved.length, 1);
  assert.equal(matchedSaved[0].verificationStatus, 'verified-saved-db');
  assert.equal(matchedSaved[0].isCustomCatalog, true);
  assert.equal(matchedSaved[0].pinFunctions.length, 4);
  assert.equal(matchedSaved[0].needsUserConfirmation, false);
});

