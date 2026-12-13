import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeInventoryIntelligence,
  formatInventoryContextSnapshotForPrompt,
} from './inventoryIntelligence';
import { InventoryAllocation, InventoryRecord } from './inventoryEngine';
import { TRUSTED_COMPONENT_SPECS } from './visionComponentDb';

function makeInvFromSpec(specId: string, qty: number, scanned = true): InventoryRecord {
  const spec = TRUSTED_COMPONENT_SPECS[specId];
  assert.ok(spec, `Missing spec ${specId}`);
  const now = '2026-12-11T00:00:00.000Z';
  return {
    id: `inv-${spec.id}`,
    componentKey: spec.id,
    customComponentId: '',
    name: spec.name,
    modelNumber: spec.modelNumber,
    category: spec.category,
    manufacturer: spec.manufacturer,
    operatingVoltage: spec.operatingVoltage,
    logicVoltage: spec.logicVoltage,
    currentRating: spec.currentRating || '',
    specifications: spec.electricalSpecs,
    pins: spec.pins,
    pinNames: spec.pins.map((p) => p.pinName),
    totalQuantity: qty,
    estimatedPricePkr: spec.estimatedPricePkr ?? 150,
    compatibleAlternatives: [],
    datasheetUrl: spec.datasheetUrl || '',
    visibleMarkings: spec.visibleMarkings || [],
    verificationSource: scanned ? 'ai-lookup' : 'verified-catalog',
    virtualLabType: spec.virtualLabType,
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
}

test('empty inventory reports zero owned, zero build-ready, zero possible projects honestly', () => {
  const summary = analyzeInventoryIntelligence({ inventory: [] });
  assert.equal(summary.ownedComponentTypes, 0);
  assert.equal(summary.scannedComponentsCount, 0);
  assert.equal(summary.possibleProjectsCount, 0);
  assert.equal(summary.buildReadyCount, 0);
  assert.equal(summary.needsAdditionalCount, 0);
  assert.equal(summary.recommendations.length, 0);
  const promptText = formatInventoryContextSnapshotForPrompt(summary, []);
  assert.match(promptText, /0 components/);
});

test('5 scanned components identify build-ready projects and projects needing additional parts accurately', () => {
  const inv = [
    makeInvFromSpec('arduino-uno', 1, true),
    makeInvFromSpec('led', 2, true),
    makeInvFromSpec('resistor-220', 5, true),
    makeInvFromSpec('ultrasonic-hcsr04', 1, true),
    makeInvFromSpec('servo-sg90', 1, true),
  ];

  const summary = analyzeInventoryIntelligence({ inventory: inv });
  assert.equal(summary.ownedComponentTypes, 5);
  assert.equal(summary.scannedComponentsCount, 5);
  assert.equal(
    summary.possibleProjectsCount,
    summary.buildReadyCount + summary.needsAdditionalCount
  );
  assert.ok(summary.buildReadyCount >= 4, `Expected >=4 build-ready projects, got ${summary.buildReadyCount}`);
  assert.ok(summary.needsAdditionalCount >= 3, `Expected >=3 needs-parts projects, got ${summary.needsAdditionalCount}`);

  const readyTitles = summary.buildReadyProjects.map((p) => p.title);
  assert.ok(readyTitles.includes('LED Blink & Digital Output Bench'));
  assert.ok(readyTitles.includes('Ultrasonic Distance Rangefinder'));
  assert.ok(readyTitles.includes('180° Ultrasonic Radar Scanner'));
  assert.ok(readyTitles.includes('SG90 Servo Angle Sweep Controller'));

  for (const readyProj of summary.buildReadyProjects) {
    assert.equal(readyProj.readinessPercent, 100);
    assert.equal(readyProj.missingOrBlockedEssentialCount, 0);
    assert.equal(readyProj.estimatedMissingCostPkr, 0);
  }

  for (const extraProj of summary.needsAdditionalProjects) {
    assert.ok(extraProj.missingOrBlockedEssentialCount >= 1);
    assert.ok(extraProj.additionalNeededNames.length >= 1);
  }
});

test('multi-project stock allocations reduce free pool and transition build-ready project to needs-parts', () => {
  const inv = [
    makeInvFromSpec('arduino-uno', 1, true),
    makeInvFromSpec('ultrasonic-hcsr04', 1, true),
  ];

  const before = analyzeInventoryIntelligence({ inventory: inv, allocations: [] });
  assert.ok(
    before.buildReadyProjects.some((p) => p.id === 'bp-ultrasonic-meter'),
    'Ultrasonic Distance Rangefinder should be build-ready before allocation'
  );

  const allocs: InventoryAllocation[] = [
    {
      id: 'proj-other__bom-hcsr04',
      projectId: 'proj-other',
      inventoryItemId: 'inv-ultrasonic-hcsr04',
      bomItemId: 'bom-hcsr04',
      componentName: 'HC-SR04 Ultrasonic Sensor',
      quantityAllocated: 1,
      status: 'allocated',
      createdAt: '2026-12-11T00:00:00.000Z',
      updatedAt: '2026-12-11T00:00:00.000Z',
    },
  ];

  const after = analyzeInventoryIntelligence({ inventory: inv, allocations: allocs });
  assert.equal(after.allocatedUnits, 1);
  assert.equal(after.freeAvailableUnits, 1);
  assert.ok(
    !after.buildReadyProjects.some((p) => p.id === 'bp-ultrasonic-meter'),
    'Allocated HC-SR04 must no longer appear as build-ready'
  );
});

test('voltage incompatibility prevents 5V HC-SR04 + 3.3V ESP32 from being marked build-ready', () => {
  const inv = [
    makeInvFromSpec('esp32-devkit', 1, true),
    makeInvFromSpec('ultrasonic-hcsr04', 1, true),
    makeInvFromSpec('oled-ssd1306', 1, true),
  ];

  const summary = analyzeInventoryIntelligence({ inventory: inv });
  const espUltrasonic = summary.recommendations.find(
    (r) => r.board.toLowerCase().includes('esp32') && r.partDetails.some((d) => /hc-sr04/i.test(d.requirementName))
  );
  if (espUltrasonic) {
    assert.notEqual(espUltrasonic.status, 'build-ready');
  }
});
