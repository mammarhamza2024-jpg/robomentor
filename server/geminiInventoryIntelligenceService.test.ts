import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleGenAI } from '@google/genai';
import {
  generateAiInventoryIntelligenceWithFallback,
  validateInventoryIntelligencePayload,
} from './geminiInventoryIntelligenceService';
import { InventoryRecord } from '../src/lib/inventoryEngine';
import { TRUSTED_COMPONENT_SPECS } from '../src/lib/visionComponentDb';

function makeInv(specId: string, qty: number): InventoryRecord {
  const spec = TRUSTED_COMPONENT_SPECS[specId];
  assert.ok(spec);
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
    verificationSource: 'ai-lookup',
    virtualLabType: spec.virtualLabType,
    notes: '',
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
  };
}

test('validateInventoryIntelligencePayload preserves verificationSource and sanitizes fields cleanly', () => {
  const ok = validateInventoryIntelligencePayload({
    inventory: [makeInv('arduino-uno', 1)],
    allocations: [],
    inventoryEvents: [
      {
        id: 'ev-1',
        eventType: 'scan',
        inventoryItemId: 'inv-arduino-uno',
        componentName: 'Arduino UNO R3',
        modelNumber: 'UNO R3',
        quantityDelta: 1,
        note: 'Scanned via Vision',
      },
    ],
    focusGoal: 'rover',
    language: 'ur',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.inventory.length, 1);
    assert.equal(ok.inventory[0].verificationSource, 'ai-lookup');
    assert.equal(ok.inventoryEvents.length, 1);
    assert.equal(ok.focusGoal, 'rover');
    assert.equal(ok.language, 'ur');
  }
});

test('generateAiInventoryIntelligenceWithFallback handles empty inventory without calling Gemini', async () => {
  let called = false;
  const fakeAi = {
    models: {
      generateContent: async () => {
        called = true;
        return { text: '{}' };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await generateAiInventoryIntelligenceWithFallback({
    ai: fakeAi,
    inventory: [],
    allocations: [],
  });
  assert.equal(called, false);
  assert.equal(res.summary.possibleProjectsCount, 0);
  assert.equal(res.summary.buildReadyCount, 0);
});

test('generateAiInventoryIntelligenceWithFallback grounds AI suggestions against actual inventory quantities', async () => {
  const fakeAi = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          advisorSummary: 'You can build simple servo or distance projects right away.',
          projects: [
            {
              title: 'Ultrasonic Security Latch',
              category: 'Security',
              board: 'Arduino UNO',
              difficulty: 'Beginner',
              summary: 'Uses owned UNO and HC-SR04 plus missing buzzer.',
              parts: [
                { name: 'Arduino UNO R3', quantity: 1, isEssential: true },
                { name: 'HC-SR04 Ultrasonic Sensor', quantity: 1, isEssential: true },
                { name: 'Active Buzzer', quantity: 1, isEssential: true, estimatedPricePkr: 90 },
              ],
            },
          ],
        }),
      }),
    },
  } as unknown as GoogleGenAI;

  const validated = validateInventoryIntelligencePayload({
    inventory: [makeInv('arduino-uno', 1), makeInv('ultrasonic-hcsr04', 1)],
    allocations: [],
  });
  assert.equal(validated.ok, true);
  if (!validated.ok) return;

  const res = await generateAiInventoryIntelligenceWithFallback({
    ai: fakeAi,
    inventory: validated.inventory,
    allocations: validated.allocations,
    inventoryEvents: validated.inventoryEvents,
  });

  const aiProj = res.aiRecommendations.find((p) => p.title === 'Ultrasonic Security Latch');
  assert.ok(aiProj, 'AI project should be included');
  assert.equal(
    aiProj.status,
    'needs-parts',
    'Missing Active Buzzer must prevent AI project from being marked build-ready'
  );
  assert.equal(aiProj.additionalNeededNames.length, 1);
  assert.equal(res.summary.scannedComponentsCount, 2);
  assert.equal(
    res.summary.possibleProjectsCount,
    res.summary.buildReadyCount + res.summary.needsAdditionalCount
  );
});
