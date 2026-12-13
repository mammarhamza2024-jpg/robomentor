import assert from 'node:assert/strict';
import test from 'node:test';
import { GoogleGenAI } from '@google/genai';
import { ModelAvailabilityTracker } from './geminiService';
import {
  analyzeVisionComponentWithFallback,
  lookupComponentSpecsWithFallback,
  validateVisionLookupPayload,
  validateVisionPayload,
} from './geminiVisionService';

const SAMPLE_BASE64 = Buffer.from('fake-jpeg-binary-payload-for-vision-unit-testing-123456').toString('base64');

test('validateVisionPayload enforces format, size, and base64 integrity', () => {
  const empty = validateVisionPayload({ imageBase64: '', mimeType: 'image/jpeg' });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.statusCode, 400);

  const badMime = validateVisionPayload({ imageBase64: SAMPLE_BASE64, mimeType: 'image/gif' });
  assert.equal(badMime.ok, false);

  const badBase64 = validateVisionPayload({
    imageBase64: 'not!valid!base64!payload!data!here!12345',
    mimeType: 'image/jpeg',
  });
  assert.equal(badBase64.ok, false);

  const valid = validateVisionPayload({
    imageBase64: `data:image/png;base64,${SAMPLE_BASE64}`,
    mimeType: 'image/png',
    language: 'ur-latn',
    userHint: 'L298N motor board',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.imageBase64, SAMPLE_BASE64);
    assert.equal(valid.language, 'ur-latn');
    assert.equal(valid.userHint, 'L298N motor board');
  }
});

test('analyzeVisionComponentWithFallback identifies UNO, ESP32, L298N, HC-SR04 and multi-component scenes with verified pinouts', async () => {
  const calls: Array<{ model: string; config: Record<string, unknown> }> = [];
  const fakeAi = {
    models: {
      generateContent: async (req: { model: string; config: Record<string, unknown> }) => {
        calls.push({ model: req.model, config: req.config });
        return {
          text: `\`\`\`json
          {
            "imageQuality": {
              "acceptable": true,
              "lighting": "good",
              "sharpness": "sharp",
              "framing": "clear",
              "issues": []
            },
            "detectedComponents": [
              {
                "localId": "c1",
                "componentName": "L298N Motor Driver",
                "modelNumber": "L298N",
                "matchedCatalogId": "l298n-driver",
                "category": "Motor Driver",
                "confidence": 94,
                "isUncertain": false,
                "isUnknown": false
              },
              {
                "localId": "c2",
                "componentName": "HC-SR04",
                "modelNumber": "HC-SR04",
                "matchedCatalogId": "ultrasonic-hcsr04",
                "category": "Sensor",
                "confidence": 89,
                "isUncertain": false,
                "isUnknown": false
              },
              {
                "localId": "c3",
                "componentName": "ESP32",
                "modelNumber": "ESP32 DevKit",
                "matchedCatalogId": "esp32-devkit",
                "category": "Microcontroller",
                "confidence": 85,
                "isUncertain": false,
                "isUnknown": false
              },
              {
                "localId": "c4",
                "componentName": "Arduino UNO",
                "modelNumber": "UNO R3",
                "matchedCatalogId": "arduino-uno",
                "category": "Microcontroller",
                "confidence": 96,
                "isUncertain": false,
                "isUnknown": false
              }
            ],
            "overallSummary": "Detected Arduino UNO, ESP32, L298N driver, and HC-SR04."
          }
          \`\`\``,
        };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await analyzeVisionComponentWithFallback({
    ai: fakeAi,
    imageBase64: SAMPLE_BASE64,
    mimeType: 'image/jpeg',
    language: 'en',
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => undefined,
  });

  assert.equal(calls[0].model, 'gemini-4-hydrogen');
  assert.equal(calls[0].config.responseMimeType, 'application/json');
  assert.equal(res.detectedComponents.length, 4);
  assert.ok(res.detectedComponents.every((c) => c.pinNames.length > 0 && !c.needsUserConfirmation));
  assert.equal(res.imageQuality.acceptable, true);
});

test('analyzeVisionComponentWithFallback flags low-quality unknown images and asks user confirmation', async () => {
  const fakeAi = {
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          imageQuality: {
            acceptable: false,
            lighting: 'dim',
            sharpness: 'blurry',
            framing: 'partial',
            issues: ['Board markings are out of focus and dark.'],
          },
          detectedComponents: [
            {
              localId: 'u1',
              componentName: 'Unidentified Black PCB',
              modelNumber: 'Unknown',
              matchedCatalogId: 'unknown',
              category: 'Unknown',
              confidence: 31,
              isUncertain: true,
              isUnknown: true,
              confirmationPrompt: 'Markings unreadable — confirm module manually.',
            },
          ],
          overallSummary: 'Tasveer dhundli hai — exact model confirm karein.',
        }),
      }),
    },
  } as unknown as GoogleGenAI;

  const res = await analyzeVisionComponentWithFallback({
    ai: fakeAi,
    imageBase64: SAMPLE_BASE64,
    mimeType: 'image/jpeg',
    language: 'ur-latn',
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => undefined,
  });

  assert.equal(res.imageQuality.acceptable, false);
  assert.equal(res.imageQuality.lighting, 'dim');
  assert.equal(res.detectedComponents[0].isUnknown, true);
  assert.equal(res.detectedComponents[0].needsUserConfirmation, true);
  assert.equal(res.detectedComponents[0].pinNames.length, 0);
  assert.match(res.disclaimer, /multimeter/i);
});

test('analyzeVisionComponentWithFallback falls back on 429 quota error and fast-fails on invalid API key', async () => {
  const modelsCalled: string[] = [];
  const quotaFallbackAi = {
    models: {
      generateContent: async (req: { model: string }) => {
        modelsCalled.push(req.model);
        if (req.model === 'gemini-4-hydrogen') {
          const err = new Error('Quota exceeded for quota metric') as Error & { status: number };
          err.status = 429;
          throw err;
        }
        return {
          text: JSON.stringify({
            imageQuality: {
              acceptable: true,
              lighting: 'good',
              sharpness: 'sharp',
              framing: 'clear',
              issues: [],
            },
            detectedComponents: [
              {
                localId: 'c1',
                componentName: 'Arduino UNO R3',
                modelNumber: 'UNO R3',
                matchedCatalogId: 'arduino-uno',
                category: 'Microcontroller',
                confidence: 95,
                isUncertain: false,
                isUnknown: false,
              },
            ],
            overallSummary: 'Detected Arduino UNO R3 via fallback model.',
          }),
        };
      },
    },
  } as unknown as GoogleGenAI;

  const res = await analyzeVisionComponentWithFallback({
    ai: quotaFallbackAi,
    imageBase64: SAMPLE_BASE64,
    mimeType: 'image/jpeg',
    language: 'en',
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => undefined,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  });

  assert.deepEqual(modelsCalled, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(res.modelUsed, 'gemini-3.5-flash-lite');

  // Invalid API key fast-fail check
  let authAttempts = 0;
  const badKeyAi = {
    models: {
      generateContent: async () => {
        authAttempts++;
        const err = new Error('API key not valid. Please pass a valid API key.') as Error & {
          status: number;
        };
        err.status = 400;
        throw err;
      },
    },
  } as unknown as GoogleGenAI;

  await assert.rejects(
    () =>
      analyzeVisionComponentWithFallback({
        ai: badKeyAi,
        imageBase64: SAMPLE_BASE64,
        mimeType: 'image/jpeg',
        language: 'en',
        tracker: new ModelAvailabilityTracker(),
        sleepFn: async () => undefined,
        logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      }),
    (err: Error & { classified?: { code: string } }) =>
      err.classified?.code === 'INVALID_API_KEY'
  );
  assert.equal(authAttempts, 1);
});

test('analyzeVisionComponentWithFallback streams chunks, fails over rapidly on first-chunk timeout, and cools down stalled model', async () => {
  const tracker = new ModelAvailabilityTracker();
  const attempted: string[] = [];
  const sleepDurations: number[] = [];

  const streamingFallbackAi = {
    models: {
      generateContentStream: async (req: {
        model: string;
        config?: { abortSignal?: AbortSignal };
      }) => {
        attempted.push(req.model);
        if (req.model === 'gemini-4-hydrogen') {
          return (async function* () {
            await new Promise((_resolve, reject) => {
              req.config?.abortSignal?.addEventListener(
                'abort',
                () => reject(new DOMException('This operation was aborted', 'AbortError')),
                { once: true }
              );
            });
            yield { text: '' };
          })();
        }
        return (async function* () {
          yield {
            candidates: [{ content: { parts: [{ thought: true, text: 'checking silkscreen' }] } }],
          };
          yield {
            text: '{"imageQuality":{"acceptable":true,"lighting":"good","sharpness":"sharp","framing":"clear","issues":[]},',
          };
          yield {
            text: '"detectedComponents":[{"localId":"c1","componentName":"L298N Motor Driver","modelNumber":"L298N","matchedCatalogId":"l298n-driver","category":"Motor Driver","confidence":93,"isUncertain":false,"isUnknown":false}],"overallSummary":"Identified L298N."}',
          };
        })();
      },
      generateContent: async () => {
        throw new Error('Should prefer generateContentStream when available');
      },
    },
  } as unknown as GoogleGenAI;

  const res = await analyzeVisionComponentWithFallback({
    ai: streamingFallbackAi,
    imageBase64: SAMPLE_BASE64,
    mimeType: 'image/jpeg',
    language: 'en',
    timeouts: { firstChunkMs: 25, attemptMs: 80, totalBudgetMs: 400 },
    tracker,
    sleepFn: async (ms) => {
      sleepDurations.push(ms);
    },
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  });

  assert.deepEqual(attempted, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(sleepDurations[0], 150, 'Timeout failover to different model should switch immediately');
  assert.equal(res.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(res.detectedComponents[0].matchedCatalogId, 'l298n-driver');
  assert.equal(tracker.isCoolingDown('gemini-4-hydrogen'), true);
});

test('analyzeVisionComponentWithFallback cancels immediately on client abort without retrying', async () => {
  let calls = 0;
  const externalController = new AbortController();
  const abortingAi = {
    models: {
      generateContentStream: async (req: { config?: { abortSignal?: AbortSignal } }) => {
        calls++;
        return (async function* () {
          setTimeout(() => externalController.abort(new Error('Client disconnected')), 10);
          await new Promise((_resolve, reject) => {
            req.config?.abortSignal?.addEventListener(
              'abort',
              () => reject(new DOMException('Client disconnected', 'AbortError')),
              { once: true }
            );
          });
          yield { text: '{}' };
        })();
      },
    },
  } as unknown as GoogleGenAI;

  await assert.rejects(
    () =>
      analyzeVisionComponentWithFallback({
        ai: abortingAi,
        imageBase64: SAMPLE_BASE64,
        mimeType: 'image/jpeg',
        language: 'en',
        abortSignal: externalController.signal,
        timeouts: { firstChunkMs: 500, attemptMs: 1000, totalBudgetMs: 2000 },
        tracker: new ModelAvailabilityTracker(),
        sleepFn: async () => undefined,
        logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      }),
    (err: Error & { aiCode?: string }) => err.aiCode === 'CANCELLED'
  );
  assert.equal(calls, 1);
});

test('analyzeVisionComponentWithFallback retries on empty vision output and succeeds on fallback', async () => {
  const models: string[] = [];
  const ai = {
    models: {
      generateContentStream: async (req: { model: string }) => {
        models.push(req.model);
        if (req.model === 'gemini-4-hydrogen') {
          return (async function* () {
            yield { text: '   ' };
          })();
        }
        return (async function* () {
          yield {
            text: JSON.stringify({
              imageQuality: { acceptable: true, lighting: 'good', sharpness: 'sharp', framing: 'clear', issues: [] },
              detectedComponents: [],
              overallSummary: 'No components visible.',
            }),
          };
        })();
      },
    },
  } as unknown as GoogleGenAI;

  const res = await analyzeVisionComponentWithFallback({
    ai,
    imageBase64: SAMPLE_BASE64,
    mimeType: 'image/jpeg',
    language: 'en',
    tracker: new ModelAvailabilityTracker(),
    sleepFn: async () => undefined,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  });

  assert.deepEqual(models, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(res.modelUsed, 'gemini-3.5-flash-lite');
});

test('validateVisionLookupPayload validates query length and sanitizes markings', () => {
  const shortRes = validateVisionLookupPayload({ query: 'a' });
  assert.equal(shortRes.ok, false);

  const okRes = validateVisionLookupPayload({
    query: 'BME280',
    visibleMarkings: ['BME280', 'GYB280'],
    language: 'en',
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.query, 'BME280');
    assert.deepEqual(okRes.visibleMarkings, ['BME280', 'GYB280']);
  }
});

test('lookupComponentSpecsWithFallback resolves custom DB immediately and degrades gracefully when Search grounding hits 429', async () => {
  let apiCalls = 0;
  const fakeAi = {
    models: {
      generateContent: async (req: { config?: { tools?: unknown[] } }) => {
        apiCalls++;
        if (req.config?.tools) {
          const err = new Error('Search grounding rate limit exceeded') as Error & { status: number };
          err.status = 429;
          throw err;
        }
        return {
          text: JSON.stringify({
            found: true,
            componentName: 'BME280 Environmental Sensor',
            modelNumber: 'BME280',
            category: 'Sensor',
            manufacturer: 'Bosch Sensortec',
            confidence: 92,
            isUncertain: false,
            operatingVoltage: '3.3V',
            currentRating: '3.6uA @ 1Hz',
            electricalSpecs: 'I2C/SPI pressure, humidity, temperature sensor',
            compatibilityNotes: '3.3V logic only',
            datasheetUrl: 'https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf',
            pinCount: 4,
            pinFunctions: [
              { pinName: 'VCC', pinFunction: '3.3V power', voltage: '3.3V' },
              { pinName: 'GND', pinFunction: 'Ground', voltage: '0V' },
              { pinName: 'SCL', pinFunction: 'I2C Clock', voltage: '3.3V' },
              { pinName: 'SDA', pinFunction: 'I2C Data', voltage: '3.3V' },
            ],
            notes: 'Verified Bosch BME280 breakout.',
          }),
        };
      },
    },
  } as unknown as GoogleGenAI;

  // Custom catalog short-circuits without any Gemini call
  const customHit = await lookupComponentSpecsWithFallback({
    ai: fakeAi,
    query: 'DRV8825',
    language: 'en',
    customCatalog: [
      {
        id: 'drv8825-custom',
        name: 'DRV8825 Stepper Driver',
        modelNumber: 'DRV8825',
        category: 'Motor Driver',
        manufacturer: 'TI',
        operatingVoltage: '8.2V-45V',
        logicVoltage: '3.3V-5V',
        currentRating: '2.5A',
        electricalSpecs: 'Stepper driver',
        pins: [{ pinName: 'STEP', pinFunction: 'Step pulse', voltage: '5V', direction: 'input' }],
        datasheetUrl: 'https://www.ti.com/lit/ds/symlink/drv8825.pdf',
        compatibilityNotes: 'Requires heatsink',
        visibleMarkings: ['DRV8825'],
        visuallySimilarVariants: [],
        requiredLibraries: [],
        externalPowerRequired: true,
        estimatedPricePkr: 320,
        verificationSource: 'user-confirmed',
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
    ],
    tracker: new ModelAvailabilityTracker(),
  });
  assert.equal(customHit.found, true);
  assert.equal(apiCalls, 0);
  assert.equal(customHit.component?.verificationStatus, 'verified-saved-db');

  // Unknown-to-local part tries Search grounding -> falls back cleanly on 429 to structured Gemini schema
  const fallbackHit = await lookupComponentSpecsWithFallback({
    ai: fakeAi,
    query: 'BME280',
    language: 'en',
    tracker: new ModelAvailabilityTracker(),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  });
  assert.equal(fallbackHit.found, true);
  assert.equal(fallbackHit.searchGrounded, false);
  assert.equal(fallbackHit.component?.modelNumber, 'BME280');
  assert.equal(fallbackHit.component?.pinFunctions.length, 4);
  assert.equal(apiCalls, 2);
});


