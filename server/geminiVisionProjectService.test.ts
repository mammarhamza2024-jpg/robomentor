import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleGenAI } from '@google/genai';
import { ModelAvailabilityTracker } from './geminiService';
import {
  generateProjectsFromCartWithFallback,
  validateProjectGenerationPayload,
} from './geminiVisionProjectService';
import { ScannedCartItem } from '../src/lib/visionProjectBuilder';

const SAMPLE_CART: ScannedCartItem[] = [
  {
    id: 'c1',
    catalogId: 'arduino-uno',
    name: 'Arduino UNO R3',
    modelNumber: 'ATmega328P',
    category: 'Microcontroller',
    manufacturer: 'Arduino',
    quantity: 1,
    specifications: '5V · 14 Digital I/O',
    pinCount: 8,
    pinNames: ['5V', 'GND', 'D13'],
    pinFunctions: [{ pinName: 'D13', pinFunction: 'Digital I/O', voltage: '5V' }],
    operatingVoltage: '5V',
    electricalCharacteristics: '20mA max/pin',
    confidence: 96,
    estimatedPricePkr: 1450,
    virtualLabType: 'arduino-uno',
    addedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'c2',
    catalogId: 'led',
    name: '5mm Light Emitting Diode (LED)',
    modelNumber: 'Red 5mm',
    category: 'Discrete / Passive',
    manufacturer: 'Generic',
    quantity: 1,
    specifications: '2V forward drop',
    pinCount: 2,
    pinNames: ['Anode (+)', 'Cathode (-)'],
    pinFunctions: [],
    operatingVoltage: '2V',
    electricalCharacteristics: '20mA max',
    confidence: 92,
    estimatedPricePkr: 15,
    virtualLabType: 'led',
    addedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'c3',
    catalogId: 'resistor-220',
    name: '220Ω Current-Limiting Resistor',
    modelNumber: '220Ω 1/4W',
    category: 'Discrete / Passive',
    manufacturer: 'Generic',
    quantity: 1,
    specifications: '220 ohm 1/4W',
    pinCount: 2,
    pinNames: ['P1', 'P2'],
    pinFunctions: [],
    operatingVoltage: 'Passive',
    electricalCharacteristics: '250mW',
    confidence: 90,
    estimatedPricePkr: 10,
    virtualLabType: 'resistor-220',
    addedAt: '2026-12-09T00:00:00.000Z',
  },
];

test('validateProjectGenerationPayload enforces cart presence, limits, and sanitization', () => {
  const empty = validateProjectGenerationPayload({ cartItems: [] });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.statusCode, 400);

  const tooMany = validateProjectGenerationPayload({
    cartItems: Array.from({ length: 40 }, (_, i) => ({ name: `Part ${i}` })),
  });
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) assert.equal(tooMany.statusCode, 400);

  const valid = validateProjectGenerationPayload({
    cartItems: SAMPLE_CART,
    language: 'ur-latn',
    preferredBoard: 'arduino-uno',
    goalHint: 'Beginner blink build',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.cartItems.length, 3);
    assert.equal(valid.language, 'ur-latn');
    assert.equal(valid.preferredBoard, 'arduino-uno');
  }
});

test('generateProjectsFromCartWithFallback streams, materializes ERC-valid projects, and falls back on 429', async () => {
  const attempted: string[] = [];
  const fakeAi = {
    models: {
      generateContentStream: async (req: { model: string }) => {
        attempted.push(req.model);
        if (req.model === 'gemini-4-hydrogen') {
          const err = new Error('Resource exhausted 429') as Error & { status: number };
          err.status = 429;
          throw err;
        }
        return (async function* () {
          yield {
            text: JSON.stringify({
              cartSummary: 'Arduino UNO + Red LED + 220Ω Resistor',
              cartReadinessOverview: 'Ready to build an LED Blinking Project immediately.',
              projects: [
                {
                  id: 'p-blink',
                  rank: 1,
                  readinessStatus: 'ready',
                  overview: {
                    name: 'LED Blinking Project',
                    description: 'Safe LED blink indicator using D13 and 220Ω series resistor.',
                    workingPrinciple: 'GPIO D13 drives current through 220Ω resistor into LED anode.',
                    difficulty: 'Beginner',
                    learningObjectives: ['Digital GPIO control', 'Series current limiting'],
                  },
                  bom: [
                    { catalogId: 'arduino-uno', name: 'Arduino UNO R3', quantity: 1, specifications: '5V', purpose: 'MCU', estimatedUnitPricePkr: 1450 },
                    { catalogId: 'led', name: '5mm Light Emitting Diode (LED)', quantity: 1, specifications: 'Red 5mm', purpose: 'LED', estimatedUnitPricePkr: 15 },
                    { catalogId: 'resistor-220', name: '220Ω Current-Limiting Resistor', quantity: 1, specifications: '220Ω', purpose: 'Limiter', estimatedUnitPricePkr: 10 },
                  ],
                  missingComponents: [],
                  circuitSpec: {
                    controllerType: 'arduino-uno',
                    components: [
                      { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO' },
                      { id: 'r-1', type: 'resistor-220', label: '220Ω Resistor' },
                      { id: 'led-1', type: 'led', label: 'Red LED' },
                    ],
                    wires: [
                      { fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'r-1', toPinId: 'P1', label: 'D13 -> R' },
                      { fromComponentId: 'r-1', fromPinId: 'P2', toComponentId: 'led-1', toPinId: 'A', label: 'R -> LED+' },
                      { fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', label: 'LED- -> GND' },
                    ],
                  },
                  arduinoCode: {
                    filename: 'led_blink.ino',
                    code: 'void setup(){pinMode(13,OUTPUT);}\nvoid loop(){digitalWrite(13,HIGH);delay(500);digitalWrite(13,LOW);delay(500);}',
                    beginnerExplanation: 'Toggles D13 on/off every half second.',
                    librariesRequired: [],
                  },
                  assemblyGuide: ['Place resistor between D13 and LED anode.', 'Connect cathode to GND.'],
                  troubleshooting: [{ issue: 'Not lighting', cause: 'Reversed LED', solution: 'Swap legs.' }],
                },
              ],
            }),
          };
        })();
      },
    },
  } as unknown as GoogleGenAI;

  const res = await generateProjectsFromCartWithFallback({
    ai: fakeAi,
    cartItems: SAMPLE_CART,
    language: 'en',
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => undefined,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  });

  assert.deepEqual(attempted, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(res.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(res.projects.length, 1);
  assert.equal(res.projects[0].overview.name, 'LED Blinking Project');
  assert.equal(res.projects[0].ercPassed, true);
  assert.equal(res.projects[0].circuitSafeToBuild, true);
});

test('generateProjectsFromCartWithFallback fast-fails on invalid API key', async () => {
  let calls = 0;
  const badKeyAi = {
    models: {
      generateContentStream: async () => {
        calls++;
        const err = new Error('API key not valid') as Error & { status: number };
        err.status = 400;
        throw err;
      },
    },
  } as unknown as GoogleGenAI;

  await assert.rejects(
    () =>
      generateProjectsFromCartWithFallback({
        ai: badKeyAi,
        cartItems: SAMPLE_CART,
        language: 'en',
        tracker: new ModelAvailabilityTracker(),
        sleepFn: async () => undefined,
        logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      }),
    (err: Error & { classified?: { code: string } }) => err.classified?.code === 'INVALID_API_KEY'
  );
  assert.equal(calls, 1);
});
