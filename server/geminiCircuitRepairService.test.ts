import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleGenAI } from '@google/genai';
import { ModelAvailabilityTracker } from './geminiService';
import {
  analyzeAndRepairCircuitWithFallback,
  explainCircuitErrorWithFallback,
  validateCircuitRepairPayload,
} from './geminiCircuitRepairService';
import { VIRTUAL_LAB_PRESETS } from '../src/lib/virtualLabLibrary';

test('validateCircuitRepairPayload validates auto_fix and explain_error payloads cleanly', () => {
  const empty = validateCircuitRepairPayload({});
  assert.equal(empty.ok, false);

  const missingIssue = validateCircuitRepairPayload({
    mode: 'explain_error',
    labState: VIRTUAL_LAB_PRESETS[0].state,
  });
  assert.equal(missingIssue.ok, false);

  const ledPreset = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'led-blinking')!;
  const validFix = validateCircuitRepairPayload({
    mode: 'auto_fix',
    labState: ledPreset.state,
    projectContext: { name: 'LED Blinking Project' },
  });
  assert.equal(validFix.ok, true);
  if (validFix.ok) {
    assert.equal(validFix.mode, 'auto_fix');
    assert.ok(validFix.labState.components.length >= 3);
  }
});

test('analyzeAndRepairCircuitWithFallback falls back on 503 and returns electrically verified LED Blinking repair plan', async () => {
  const attempted: string[] = [];
  const fakeAi = {
    models: {
      generateContentStream: async (req: { model: string }) => {
        attempted.push(req.model);
        if (req.model === 'gemini-4-hydrogen') {
          const err = new Error('503 Service Unavailable') as Error & { status: number };
          err.status = 503;
          throw err;
        }
        return (async function* () {
          yield {
            text: JSON.stringify({
              rootCauseSummary:
                'LED anode was connected directly to Arduino D13 without a 220Ω series resistor, and DHT11 is unused in this LED Blinking project.',
              repairSuggestions: [
                'Place 220Ω resistor in series between D13 and LED anode.',
                'Remove unused DHT11 sensor or keep it disconnected.',
              ],
              unnecessaryReasoning: [
                {
                  componentId: 'dht-1',
                  label: 'Unused DHT11',
                  unnecessary: true,
                  reason: 'Not referenced in LED Blinking project requirements or firmware.',
                },
              ],
              pinRecommendations: [
                {
                  componentLabel: 'Blink LED',
                  pinId: 'A',
                  targetMcuPin: 'D13',
                  reason: 'Drive LED safely through 220Ω resistor from D13.',
                },
              ],
            }),
          };
        })();
      },
    },
  } as unknown as GoogleGenAI;

  const ledState = JSON.parse(
    JSON.stringify(VIRTUAL_LAB_PRESETS.find((p) => p.id === 'led-blinking')!.state)
  );
  // Inject a direct-to-LED fault & an unused DHT11
  ledState.components.push({
    id: 'dht-1',
    type: 'dht11',
    label: 'Unused DHT11',
    x: 680,
    y: 260,
  });
  ledState.wires = [
    { id: 'w-bad', fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'led-1', toPinId: 'A', color: '#0284c7' },
    { id: 'w-k', fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', color: '#1e293b' },
  ];

  const res = await analyzeAndRepairCircuitWithFallback({
    ai: fakeAi,
    labState: ledState,
    projectContext: { name: 'LED Blinking Project', goal: 'Blink LED on D13' },
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => {},
  });

  assert.deepEqual(attempted, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(res.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(res.plan.afterReport.passed, true);
  assert.ok(res.plan.unnecessaryComponents.some((u) => u.componentId === 'dht-1'));
  assert.equal(res.plan.afterState.components.some((c) => c.id === 'dht-1'), false);
});

test('explainCircuitErrorWithFallback returns structured explanation grounded in circuit issue', async () => {
  const fakeAi = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          whatIsWrong: 'LED anode is wired directly to D13 without current limiting.',
          electricalRisk: 'Exceeds 40 mA ATmega328P pin limit and burns the LED.',
          whyItMatters: 'Unprotected diodes act nearly as a short once forward voltage (~2V) is exceeded.',
          howToFix: 'Insert a 220Ω resistor in series between D13 and LED anode.',
        }),
      }),
    },
  } as unknown as GoogleGenAI;

  const res = await explainCircuitErrorWithFallback({
    ai: fakeAi,
    labState: VIRTUAL_LAB_PRESETS.find((p) => p.id === 'led-blinking')!.state,
    issue: {
      id: 'led-no-resistor-led-1',
      severity: 'error',
      category: 'resistor',
      title: 'Missing 220Ω resistor on Blink LED',
      detail: 'Direct 5V GPIO drive without current-limiting resistor.',
      fixSuggestion: 'Add 220Ω resistor in series.',
      componentIds: ['led-1'],
      wireIds: ['w1'],
    },
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => {},
  });

  assert.equal(res.mode, 'explain_error');
  assert.ok(res.explanation.whatIsWrong.toLowerCase().includes('current limiting'));
  assert.ok(res.explanation.howToFix.includes('220Ω'));
});
