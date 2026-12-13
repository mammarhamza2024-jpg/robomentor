import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleGenAI } from '@google/genai';
import {
  buildProjectToCircuitWithFallback,
  validateCircuitProjectBuildPayload,
} from './geminiCircuitBuilderService';
import { FallbackConfig, ModelAvailabilityTracker } from './geminiService';

const TEST_CONFIG: FallbackConfig = {
  primaryModel: 'gemini-4-hydrogen',
  fallbackModels: ['gemini-3.5-flash-lite'],
  maxAttempts: 2,
  baseBackoffMs: 1,
  maxBackoffMs: 2,
};

test('validateCircuitProjectBuildPayload enforces prompt and image constraints', () => {
  const badPrompt = validateCircuitProjectBuildPayload({ prompt: 'a' });
  assert.equal(badPrompt.ok, false);

  const badImg = validateCircuitProjectBuildPayload({
    prompt: 'Build an Arduino obstacle robot',
    referenceImage: { mimeType: 'image/gif', data: 'abc' },
  });
  assert.equal(badImg.ok, false);

  const okPayload = validateCircuitProjectBuildPayload({
    prompt: 'Create an obstacle avoiding robot using Arduino UNO.',
    preferredBoard: 'arduino-uno',
    difficulty: 'Intermediate',
    availableComponents: ['HC-SR04', 'L298N'],
    includeRomanUrdu: true,
    referenceImage: { mimeType: 'image/png', data: 'iVBORw0KGgo=' },
  });
  assert.equal(okPayload.ok, true);
  if (okPayload.ok) {
    assert.equal(okPayload.data.preferredBoard, 'arduino-uno');
    assert.equal(okPayload.data.difficulty, 'Intermediate');
    assert.equal(okPayload.data.availableComponents.length, 2);
    assert.equal(okPayload.data.includeRomanUrdu, true);
  }
});

test('buildProjectToCircuitWithFallback parses AI response into verified StudioProjectBuildResult', async () => {
  const sampleAiResponse = JSON.stringify({
    spec: {
      projectName: 'Obstacle Avoiding Robot',
      summary: 'Autonomous rover using HC-SR04 and L298N.',
      workingPrinciple: 'Ultrasonic triggers reverse and turn when obstacle < 25cm.',
      difficulty: 'Beginner',
      boardType: 'arduino-uno',
      boardReason: '5V GPIO compatibility with HC-SR04.',
      powerArchitecture: '5V USB + 7.4V motor battery with common GND.',
      safetyConsiderations: ['Common GND linked between battery and UNO.'],
      estimatedBuildTime: '40 mins',
    },
    components: [
      { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO', modelNumber: 'UNO R3', purpose: 'Controller' },
      { id: 'us-1', type: 'ultrasonic-hcsr04', label: 'HC-SR04', modelNumber: 'HC-SR04', purpose: 'Distance sensing' },
      { id: 'r-1', type: 'resistor-220', label: 'R1 220', modelNumber: '220 ohm', purpose: 'LED current limit' },
      { id: 'led-1', type: 'led', label: 'Alert LED', modelNumber: '5mm Red', purpose: 'Obstacle alert' },
    ],
    wires: [
      { fromComponentId: 'mcu-1', fromPinId: '5V', toComponentId: 'us-1', toPinId: 'VCC', label: '5V' },
      { fromComponentId: 'mcu-1', fromPinId: 'GND1', toComponentId: 'us-1', toPinId: 'GND', label: 'GND' },
      { fromComponentId: 'mcu-1', fromPinId: 'D7', toComponentId: 'us-1', toPinId: 'TRIG', label: 'TRIG' },
      { fromComponentId: 'mcu-1', fromPinId: 'D8', toComponentId: 'us-1', toPinId: 'ECHO', label: 'ECHO' },
      { fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'r-1', toPinId: 'P1', label: 'LED' },
      { fromComponentId: 'r-1', fromPinId: 'P2', toComponentId: 'led-1', toPinId: 'A', label: 'LED_A' },
      { fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', label: 'GND' },
    ],
    firmware: {
      filename: 'obstacle_robot.ino',
      code: 'void setup() {}\nvoid loop() {}',
      librariesRequired: ['Standard Arduino Core'],
      setupSteps: ['Upload via USB'],
    },
    assembly: {
      safetyChecks: ['Verify common ground'],
      testingProcedure: ['Sweep hand in front of HC-SR04'],
      expectedResult: 'LED illuminates under 25 cm.',
    },
  });

  const mockAi = {
    models: {
      generateContent: async () => ({ text: sampleAiResponse }),
    },
  } as unknown as GoogleGenAI;

  const validated = validateCircuitProjectBuildPayload({
    prompt: 'Create an obstacle avoiding robot using Arduino UNO.',
    preferredBoard: 'arduino-uno',
    difficulty: 'Beginner',
  });
  assert.equal(validated.ok, true);
  if (!validated.ok) return;

  const result = await buildProjectToCircuitWithFallback({
    ai: mockAi,
    request: validated.data,
    fallbackConfig: TEST_CONFIG,
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => undefined,
  });

  assert.equal(result.spec.projectName, 'Obstacle Avoiding Robot');
  assert.equal(result.validation.passed, true);
  assert.equal(result.modelUsed, 'gemini-4-hydrogen');
  assert.ok(result.inventoryItems.length >= 4);
});

test('buildProjectToCircuitWithFallback surfaces model API failures honestly without silent fallback', async () => {
  const failingAi = {
    models: {
      generateContent: async () => {
        throw Object.assign(new Error('API key not valid'), { status: 401 });
      },
    },
  } as unknown as GoogleGenAI;

  const validated = validateCircuitProjectBuildPayload({
    prompt: 'Build smart plant monitor',
  });
  assert.equal(validated.ok, true);
  if (!validated.ok) return;

  await assert.rejects(() =>
    buildProjectToCircuitWithFallback({
      ai: failingAi,
      request: validated.data,
      fallbackConfig: TEST_CONFIG,
      tracker: new ModelAvailabilityTracker(),
      sleepFn: async () => undefined,
    })
  );
});
