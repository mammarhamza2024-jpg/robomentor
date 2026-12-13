import assert from 'node:assert/strict';
import test from 'node:test';
import { ThinkingLevel } from '@google/genai';
import {
  buildModelRequestConfig,
  classifyGeminiError,
  executeStreamingStepWithFallback,
  ModelAvailabilityTracker,
  sanitizeConversationTurns,
  SUPPORTED_GEMINI_MODELS,
} from './geminiService';

test('classifyGeminiError distinguishes API key, quota, rate limit, model unavailable, timeout, network, and server errors', () => {
  assert.equal(classifyGeminiError(new Error('API_KEY_INVALID: API key not valid')).code, 'INVALID_API_KEY');
  assert.equal(classifyGeminiError(Object.assign(new Error('PERMISSION_DENIED'), { status: 403 })).code, 'INVALID_API_KEY');
  assert.equal(
    classifyGeminiError(Object.assign(new Error('You exceeded your current quota, check billing'), { status: 429 })).code,
    'QUOTA_EXCEEDED'
  );
  assert.equal(
    classifyGeminiError(Object.assign(new Error('Rate limit exceeded: too many requests per minute'), { status: 429 })).code,
    'RATE_LIMIT'
  );
  assert.equal(
    classifyGeminiError(Object.assign(new Error('models/gemini-x is not found'), { status: 404 }), 'gemini-x').code,
    'MODEL_UNAVAILABLE'
  );
  assert.equal(
    classifyGeminiError(Object.assign(new Error('503 Service Unavailable: high demand'), { status: 503 }), 'gemini-4-hydrogen').code,
    'MODEL_UNAVAILABLE'
  );
  assert.equal(classifyGeminiError(new Error('Model first-chunk timed out after 22000ms')).code, 'REQUEST_TIMEOUT');
  assert.equal(classifyGeminiError(new Error('fetch failed ECONNRESET')).code, 'NETWORK_ERROR');
  assert.equal(classifyGeminiError(Object.assign(new Error('Internal error encountered'), { status: 500 })).code, 'SERVER_ERROR');

  // Ensure none collapse into generic high-demand copy when the cause is different
  const timeoutErr = classifyGeminiError(new Error('ETIMEDOUT'));
  assert.match(timeoutErr.userMessage, /timed out/i);
  const quotaErr = classifyGeminiError(new Error('429 quota exceeded'));
  assert.match(quotaErr.userMessage, /quota/i);
});

test('ModelAvailabilityTracker prioritizes healthy secondary fallback when primary is cooling down and adapts model capabilities', () => {
  const tracker = new ModelAvailabilityTracker();
  const cfg = {
    primaryModel: 'gemini-4-hydrogen',
    fallbackModels: ['gemini-3.1-flash-lite'],
    maxAttempts: 4,
    baseBackoffMs: 100,
    maxBackoffMs: 500,
  };

  const initialPlan = tracker.buildAttemptPlan(cfg, 1000);
  assert.equal(initialPlan[0].id, 'gemini-4-hydrogen');
  assert.equal(initialPlan[1].id, 'gemini-3.1-flash-lite');

  tracker.markCooldown('gemini-4-hydrogen', 30_000, 1000);
  const degradedPlan = tracker.buildAttemptPlan(cfg, 5000);
  assert.equal(degradedPlan[0].id, 'gemini-3.1-flash-lite');

  const hCfg = buildModelRequestConfig({
    profile: SUPPORTED_GEMINI_MODELS['gemini-4-hydrogen'],
    systemInstruction: 'System A',
    includeTools: true,
    tools: [{ name: 't1', description: 'tool' }],
  });
  assert.equal((hCfg.thinkingConfig as { thinkingLevel: ThinkingLevel }).thinkingLevel, ThinkingLevel.LOW);
  assert.ok(Array.isArray(hCfg.tools));

  const liteCfg = buildModelRequestConfig({
    profile: SUPPORTED_GEMINI_MODELS['gemini-3.1-flash-lite'],
    systemInstruction: 'System B',
    includeTools: true,
    tools: [{ name: 't1', description: 'tool' }],
  });
  assert.equal(liteCfg.thinkingConfig, undefined, 'Flash-lite should not receive Gemini-4 thinkingConfig');
  assert.equal(liteCfg.systemInstruction, 'System B');
});

test('executeStreamingStepWithFallback preserves prompt/context when falling back with exponential backoff', async () => {
  const tracker = new ModelAvailabilityTracker();
  const attemptedModels: string[] = [];
  const sleepDurations: number[] = [];
  const capturedSystems: Array<string | undefined> = [];

  const mockAi = {
    models: {
      generateContentStream: async (req: { model: string; config?: { systemInstruction?: string } }) => {
        attemptedModels.push(req.model);
        capturedSystems.push(req.config?.systemInstruction);
        if (req.model === 'gemini-4-hydrogen') {
          throw Object.assign(new Error('503 UNAVAILABLE: high demand'), { status: 503 });
        }
        return (async function* () {
          yield {
            text: 'Robotics PID response',
            candidates: [{ content: { parts: [{ text: 'Robotics PID response' }] } }],
          };
        })();
      },
    },
  };

  let streamed = '';
  const result = await executeStreamingStepWithFallback({
    ai: mockAi as never,
    contents: [{ role: 'user', parts: [{ text: 'Design a PID loop' }] }],
    systemInstruction: 'SECTION: ROBOTICS & CONTROL',
    includeTools: true,
    tools: [],
    isClientDisconnected: () => false,
    onActiveControllerChange: () => {},
    onTextChunk: (t) => {
      streamed += t;
    },
    tracker,
    sleepFn: async (ms) => {
      sleepDurations.push(ms);
    },
    logger: { warn: () => {}, error: () => {}, info: () => {} },
  });

  assert.deepEqual(attemptedModels, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.deepEqual(capturedSystems, ['SECTION: ROBOTICS & CONTROL', 'SECTION: ROBOTICS & CONTROL']);
  assert.equal(sleepDurations.length, 1);
  assert.equal(result.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(streamed, 'Robotics PID response');
});

test('executeStreamingStepWithFallback fails fast on non-retryable INVALID_API_KEY without retrying', async () => {
  const tracker = new ModelAvailabilityTracker();
  let calls = 0;
  const mockAi = {
    models: {
      generateContentStream: async () => {
        calls++;
        throw Object.assign(new Error('API_KEY_INVALID'), { status: 400 });
      },
    },
  };

  await assert.rejects(
    () =>
      executeStreamingStepWithFallback({
        ai: mockAi as never,
        contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
        systemInstruction: 'sys',
        includeTools: false,
        tools: [],
        isClientDisconnected: () => false,
        onActiveControllerChange: () => {},
        onTextChunk: () => {},
        tracker,
        sleepFn: async () => {},
        logger: { warn: () => {}, error: () => {}, info: () => {} },
      }),
    /API_KEY_INVALID/
  );
  assert.equal(calls, 1, 'Non-retryable auth errors must fail immediately');
});

test('classifyGeminiError distinguishes Google 429 per-minute rate limits from zero-limit quota exhaustion', () => {
  const rpmErr = classifyGeminiError(
    Object.assign(
      new Error(
        '{"error":{"code":429,"message":"Quota exceeded for quota metric \'Generate Content API requests per minute\', limit: 15, model: gemini-4-hydrogen. Please retry in 12s.","status":"RESOURCE_EXHAUSTED"}}'
      ),
      { status: 429 }
    ),
    'gemini-4-hydrogen'
  );
  assert.equal(rpmErr.code, 'RATE_LIMIT');
  assert.equal(rpmErr.retryable, true);
  assert.equal(rpmErr.allowFallbackModel, true);

  const zeroLimitErr = classifyGeminiError(
    Object.assign(
      new Error(
        '{"error":{"code":429,"message":"Quota exceeded for quota metric \'RequestsPerMinute\', limit: 0, model: gemini-3.1-flash-lite.","status":"RESOURCE_EXHAUSTED"}}'
      ),
      { status: 429 }
    ),
    'gemini-3.1-flash-lite'
  );
  assert.equal(zeroLimitErr.code, 'QUOTA_EXCEEDED');
  assert.equal(zeroLimitErr.retryable, false);
  assert.equal(zeroLimitErr.allowFallbackModel, true);

  const realDailyFreeTierErr = classifyGeminiError(
    Object.assign(
      new Error(
        'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-4-hydrogen, description: Generate content requests per day limit exceeded on Free Tier. Please retry in 16h31m11s.'
      ),
      { status: 429 }
    ),
    'gemini-4-hydrogen'
  );
  assert.equal(realDailyFreeTierErr.code, 'QUOTA_EXCEEDED');
  assert.equal(realDailyFreeTierErr.retryable, false);
  assert.equal(realDailyFreeTierErr.allowFallbackModel, true);
});

test('executeStreamingStepWithFallback falls back once to untried secondary model on per-model 429 QUOTA_EXCEEDED and reallocates remaining retries cleanly', async () => {
  const tracker = new ModelAvailabilityTracker();
  const attempted: string[] = [];
  let flashLiteCalls = 0;
  const mockAi = {
    models: {
      generateContentStream: async (req: { model: string }) => {
        attempted.push(req.model);
        if (req.model === 'gemini-4-hydrogen') {
          throw Object.assign(
            new Error('You exceeded your current quota, limit: 0 for model gemini-4-hydrogen'),
            { status: 429 }
          );
        }
        flashLiteCalls++;
        if (flashLiteCalls === 1) {
          throw Object.assign(new Error('503 Service Unavailable'), { status: 503 });
        }
        return (async function* () {
          yield {
            text: 'Recovered on secondary model',
            candidates: [{ content: { parts: [{ text: 'Recovered on secondary model' }] } }],
          };
        })();
      },
    },
  };

  let out = '';
  const res = await executeStreamingStepWithFallback({
    ai: mockAi as never,
    contents: [{ role: 'user', parts: [{ text: 'Check BOM' }] }],
    systemInstruction: 'SECTION: COMPONENTS & BOM',
    includeTools: false,
    tools: [],
    isClientDisconnected: () => false,
    onActiveControllerChange: () => {},
    onTextChunk: (t) => {
      out += t;
    },
    tracker,
    sleepFn: async () => {},
    logger: { warn: () => {}, error: () => {}, info: () => {} },
  });

  assert.deepEqual(attempted, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
  assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
  assert.equal(out, 'Recovered on secondary model');
});

test('executeStreamingStepWithFallback stops after trying each distinct model once when all models report QUOTA_EXCEEDED', async () => {
  const tracker = new ModelAvailabilityTracker();
  const attempted: string[] = [];
  const mockAi = {
    models: {
      generateContentStream: async (req: { model: string }) => {
        attempted.push(req.model);
        throw Object.assign(
          new Error(`Quota exceeded for ${req.model}, limit: 0`),
          { status: 429 }
        );
      },
    },
  };

  let capturedErr: unknown;
  try {
    await executeStreamingStepWithFallback({
      ai: mockAi as never,
      contents: [{ role: 'user', parts: [{ text: 'Check system' }] }],
      systemInstruction: 'SECTION: SYSTEM ARCHITECTURE',
      includeTools: false,
      tools: [],
      isClientDisconnected: () => false,
      onActiveControllerChange: () => {},
      onTextChunk: () => {},
      tracker,
      sleepFn: async () => {},
      logger: { warn: () => {}, error: () => {}, info: () => {} },
    });
  } catch (err) {
    capturedErr = err;
  }

  assert.deepEqual(attempted, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
  const classified = (capturedErr as { classified?: { code: string; userMessage: string } })?.classified;
  assert.equal(classified?.code, 'QUOTA_EXCEEDED');
  assert.doesNotMatch(classified?.userMessage || '', /high demand/i);
});

test('ModelAvailabilityTracker orders shorter transient cooldowns ahead of longer quota cooldowns and preserves combined error summary', async () => {
  const tracker = new ModelAvailabilityTracker();
  const cfg = {
    primaryModel: 'gemini-4-hydrogen',
    fallbackModels: ['gemini-3.1-flash-lite'],
    maxAttempts: 4,
    baseBackoffMs: 50,
    maxBackoffMs: 100,
  };
  tracker.markCooldown('gemini-4-hydrogen', 300_000, 1000);
  tracker.markCooldown('gemini-3.1-flash-lite', 45_000, 1000);
  const planWhileBothCooling = tracker.buildAttemptPlan(cfg, 2000);
  assert.equal(planWhileBothCooling[0].id, 'gemini-3.1-flash-lite');

  const freshTracker = new ModelAvailabilityTracker();
  const mockAi = {
    models: {
      generateContentStream: async (req: { model: string }) => {
        if (req.model === 'gemini-4-hydrogen') {
          throw Object.assign(new Error('Quota exceeded per day limit exceeded'), { status: 429 });
        }
        throw Object.assign(new Error('503 Service Unavailable'), { status: 503 });
      },
    },
  };

  let capturedErr: unknown;
  try {
    await executeStreamingStepWithFallback({
      ai: mockAi as never,
      contents: [{ role: 'user', parts: [{ text: 'Check motors' }] }],
      systemInstruction: 'SECTION: ROBOTICS & CONTROL',
      includeTools: false,
      tools: [],
      isClientDisconnected: () => false,
      onActiveControllerChange: () => {},
      onTextChunk: () => {},
      tracker: freshTracker,
      sleepFn: async () => {},
      logger: { warn: () => {}, error: () => {}, info: () => {} },
    });
  } catch (err) {
    capturedErr = err;
  }

  const classified = (capturedErr as { classified?: { code: string; userMessage: string } })?.classified;
  assert.equal(classified?.code, 'MODEL_UNAVAILABLE');
  assert.match(classified?.userMessage || '', /gemini-4-hydrogen.*quota/i);
  assert.match(classified?.userMessage || '', /gemini-3\.5-flash-lite.*unavailable/i);
});

test('executeStreamingStepWithFallback converts generic AbortError into explicit timeout reason when first-chunk timer fires', async () => {
  const originalFirstChunk = SUPPORTED_GEMINI_MODELS['gemini-4-hydrogen'].firstChunkTimeoutMs;
  const originalSecondChunk = SUPPORTED_GEMINI_MODELS['gemini-3.1-flash-lite'].firstChunkTimeoutMs;
  SUPPORTED_GEMINI_MODELS['gemini-4-hydrogen'].firstChunkTimeoutMs = 20;
  SUPPORTED_GEMINI_MODELS['gemini-3.1-flash-lite'].firstChunkTimeoutMs = 20;

  const infoLogs: string[] = [];
  const warnLogs: string[] = [];

  try {
    const tracker = new ModelAvailabilityTracker();
    const mockAi = {
      models: {
        generateContentStream: async (req: { config?: { abortSignal?: AbortSignal } }) => {
          return (async function* () {
            await new Promise((_resolve, reject) => {
              req.config?.abortSignal?.addEventListener(
                'abort',
                () => reject(new DOMException('This operation was aborted', 'AbortError')),
                { once: true }
              );
            });
            yield { text: 'unreachable' };
          })();
        },
      },
    };

    let capturedErr: unknown;
    try {
      await executeStreamingStepWithFallback({
        ai: mockAi as never,
        contents: [{ role: 'user', parts: [{ text: 'Timeout check' }] }],
        systemInstruction: 'sys',
        includeTools: false,
        tools: [],
        isClientDisconnected: () => false,
        onActiveControllerChange: () => {},
        onTextChunk: () => {},
        fallbackConfig: {
          primaryModel: 'gemini-4-hydrogen',
          fallbackModels: ['gemini-3.1-flash-lite'],
          maxAttempts: 2,
          baseBackoffMs: 10,
          maxBackoffMs: 20,
        },
        tracker,
        sleepFn: async () => {},
        logger: {
          info: (msg?: unknown) => infoLogs.push(String(msg || '')),
          warn: (msg?: unknown) => warnLogs.push(String(msg || '')),
          error: () => {},
        },
      });
    } catch (err) {
      capturedErr = err;
    }

    const meta = capturedErr as {
      message?: string;
      classified?: { code: string; rawMessage: string };
      attemptTrace?: Array<{ detail: string }>;
    };
    assert.equal(meta.classified?.code, 'REQUEST_TIMEOUT');
    assert.match(meta.classified?.rawMessage || '', /timed out after 20ms/i);
    assert.equal(warnLogs.length, 0, 'Intermediate retries should log at info rather than triggering warn alerts');
    assert.equal(infoLogs.length, 1, 'Only intermediate failover attempts log at info before throwing final error');
  } finally {
    SUPPORTED_GEMINI_MODELS['gemini-4-hydrogen'].firstChunkTimeoutMs = originalFirstChunk;
    SUPPORTED_GEMINI_MODELS['gemini-3.1-flash-lite'].firstChunkTimeoutMs = originalSecondChunk;
  }
});

test('executeStreamingStepWithFallback does not re-attempt a model that timed out on first chunk within the same cycle', async () => {
  const originalFirstChunk = SUPPORTED_GEMINI_MODELS['gemini-4-hydrogen'].firstChunkTimeoutMs;
  const originalSecondChunk = SUPPORTED_GEMINI_MODELS['gemini-3.5-flash-lite'].firstChunkTimeoutMs;
  SUPPORTED_GEMINI_MODELS['gemini-4-hydrogen'].firstChunkTimeoutMs = 20;
  SUPPORTED_GEMINI_MODELS['gemini-3.5-flash-lite'].firstChunkTimeoutMs = 20;

  try {
    const tracker = new ModelAvailabilityTracker();
    // Simulate primary cooling down so fallback starts first
    tracker.markCooldown('gemini-4-hydrogen', 30_000);
    const attempted: string[] = [];

    const mockAi = {
      models: {
        generateContentStream: async (req: { model: string; config?: { abortSignal?: AbortSignal } }) => {
          attempted.push(req.model);
          if (req.model === 'gemini-3.5-flash-lite') {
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
          throw Object.assign(new Error('503 Service Unavailable'), { status: 503 });
        },
      },
    };

    await assert.rejects(
      () =>
        executeStreamingStepWithFallback({
          ai: mockAi as never,
          contents: [{ role: 'user', parts: [{ text: 'Circuit check' }] }],
          systemInstruction: 'sys',
          includeTools: false,
          tools: [],
          isClientDisconnected: () => false,
          onActiveControllerChange: () => {},
          onTextChunk: () => {},
          tracker,
          sleepFn: async () => {},
          logger: { warn: () => {}, error: () => {}, info: () => {} },
        }),
      (err: Error & { classified?: { code: string } }) => Boolean(err.classified)
    );

    assert.equal(
      attempted.filter((m) => m === 'gemini-3.5-flash-lite').length,
      1,
      'Stalled model must never be re-tried for a second full timeout inside the same request cycle'
    );
  } finally {
    SUPPORTED_GEMINI_MODELS['gemini-4-hydrogen'].firstChunkTimeoutMs = originalFirstChunk;
    SUPPORTED_GEMINI_MODELS['gemini-3.5-flash-lite'].firstChunkTimeoutMs = originalSecondChunk;
  }
});

test('sanitizeConversationTurns drops failed warning turns and merges adjacent same-role turns', () => {
  const sanitized = sanitizeConversationTurns([
    { role: 'user', parts: [{ text: 'First question' }] },
    { role: 'model', parts: [{ text: '> [!WARNING]\n> **Request failed:** Timeout' }] },
    { role: 'model', parts: [{ text: '   ' }] },
    { role: 'user', parts: [{ text: 'Retry question' }] },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].role, 'user');
  assert.equal(sanitized[0].parts?.length, 2);
});
