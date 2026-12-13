import { GoogleGenAI, Type } from '@google/genai';
import {
  AiRawCircuitProjectPayload,
  materializeAiProjectBuild,
  PreferredBoardChoice,
  ProjectDifficulty,
  StudioProjectBuildResult,
} from '../src/lib/circuitProjectStudio';
import { InventoryRecord } from '../src/lib/inventoryEngine';
import {
  COMPONENT_DEF_MAP,
  COMPONENT_LIBRARY,
  VirtualComponentType,
} from '../src/lib/virtualLabLibrary';
import {
  AttemptFailureTrace,
  classifyGeminiError,
  ClassifiedAiError,
  FallbackConfig,
  GeminiModelProfile,
  getFallbackConfig,
  ModelAvailabilityTracker,
  sharedModelTracker,
} from './geminiService';
import { VisionTimeoutOptions } from './geminiVisionService';

const ALLOWED_BOARD_CHOICES = new Set<string>([
  'auto',
  'arduino-uno',
  'arduino-nano',
  'arduino-mini',
  'arduino-mega',
  'esp32-devkit',
  'esp32-cam',
  'raspberry-pi',
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export interface ValidatedCircuitBuildRequest {
  prompt: string;
  preferredBoard: PreferredBoardChoice;
  difficulty: ProjectDifficulty;
  availableComponents: string[];
  includeRomanUrdu: boolean;
  inventory: InventoryRecord[];
  referenceImage?: {
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    data: string;
  };
}

export function validateCircuitProjectBuildPayload(
  body: Record<string, unknown>
):
  | { ok: true; data: ValidatedCircuitBuildRequest }
  | { ok: false; error: string; statusCode: number } {
  if (!body || typeof body !== 'object') {
    return {
      ok: false,
      error: 'Request payload must be a JSON object.',
      statusCode: 400,
    };
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1500) : '';
  if (prompt.length < 3) {
    return {
      ok: false,
      error: 'Describe what you want to build (at least 3 characters) before running AI Project Builder.',
      statusCode: 400,
    };
  }

  const rawBoard = typeof body.preferredBoard === 'string' ? body.preferredBoard.trim() : 'auto';
  const preferredBoard: PreferredBoardChoice = ALLOWED_BOARD_CHOICES.has(rawBoard)
    ? (rawBoard as PreferredBoardChoice)
    : 'auto';

  const rawDifficulty = typeof body.difficulty === 'string' ? body.difficulty.trim().toLowerCase() : '';
  const difficulty: ProjectDifficulty =
    rawDifficulty === 'advanced'
      ? 'Advanced'
      : rawDifficulty === 'intermediate'
      ? 'Intermediate'
      : 'Beginner';

  const availableComponents = Array.isArray(body.availableComponents)
    ? body.availableComponents
        .filter((item): item is string => typeof item === 'string')
        .map((s) => s.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 40)
    : [];

  const includeRomanUrdu = Boolean(body.includeRomanUrdu);

  const inventory = Array.isArray(body.inventory)
    ? (body.inventory as InventoryRecord[])
        .filter((rec) => Boolean(rec && typeof rec === 'object' && typeof rec.name === 'string'))
        .slice(0, 80)
    : [];

  let referenceImage: ValidatedCircuitBuildRequest['referenceImage'];
  if (body.referenceImage && typeof body.referenceImage === 'object') {
    const imgObj = body.referenceImage as Record<string, unknown>;
    const rawMime = typeof imgObj.mimeType === 'string' ? imgObj.mimeType.trim().toLowerCase() : '';
    const rawData = typeof imgObj.data === 'string' ? imgObj.data.trim() : '';
    const cleanBase64 = rawData.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').trim();

    if (!ALLOWED_IMAGE_MIME_TYPES.has(rawMime)) {
      return {
        ok: false,
        error: 'Reference image must be PNG, JPEG, or WebP.',
        statusCode: 400,
      };
    }
    if (!cleanBase64 || cleanBase64.length > 8_200_000) {
      return {
        ok: false,
        error: 'Reference image is empty or exceeds the 6MB upload limit.',
        statusCode: 400,
      };
    }
    referenceImage = {
      mimeType: rawMime as 'image/png' | 'image/jpeg' | 'image/webp',
      data: cleanBase64,
    };
  }

  return {
    ok: true,
    data: {
      prompt,
      preferredBoard,
      difficulty,
      availableComponents,
      includeRomanUrdu,
      inventory,
      referenceImage,
    },
  };
}

const CIRCUIT_PROJECT_BUILD_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    spec: {
      type: Type.OBJECT,
      properties: {
        projectName: { type: Type.STRING },
        summary: { type: Type.STRING },
        workingPrinciple: { type: Type.STRING },
        difficulty: { type: Type.STRING },
        boardType: { type: Type.STRING },
        boardReason: { type: Type.STRING },
        powerArchitecture: { type: Type.STRING },
        safetyConsiderations: { type: Type.ARRAY, items: { type: Type.STRING } },
        estimatedBuildTime: { type: Type.STRING },
      },
      required: [
        'projectName',
        'summary',
        'workingPrinciple',
        'difficulty',
        'boardType',
        'boardReason',
        'powerArchitecture',
        'safetyConsiderations',
        'estimatedBuildTime',
      ],
    },
    components: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          type: { type: Type.STRING },
          label: { type: Type.STRING },
          modelNumber: { type: Type.STRING },
          purpose: { type: Type.STRING },
          specifications: { type: Type.STRING },
          color: { type: Type.STRING },
          customSpec: {
            type: Type.OBJECT,
            properties: {
              modelNumber: { type: Type.STRING },
              category: { type: Type.STRING },
              description: { type: Type.STRING },
              operatingVoltage: { type: Type.NUMBER },
              maxCurrentMa: { type: Type.NUMBER },
              packageStyle: { type: Type.STRING },
              pins: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    role: { type: Type.STRING },
                    voltage: { type: Type.NUMBER },
                  },
                  required: ['id', 'label', 'role'],
                },
              },
            },
          },
        },
        required: ['id', 'type', 'label', 'modelNumber', 'purpose'],
      },
    },
    wires: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          fromComponentId: { type: Type.STRING },
          fromPinId: { type: Type.STRING },
          toComponentId: { type: Type.STRING },
          toPinId: { type: Type.STRING },
          label: { type: Type.STRING },
        },
        required: ['fromComponentId', 'fromPinId', 'toComponentId', 'toPinId'],
      },
    },
    firmware: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING },
        code: { type: Type.STRING },
        librariesRequired: { type: Type.ARRAY, items: { type: Type.STRING } },
        setupSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['filename', 'code', 'librariesRequired', 'setupSteps'],
    },
    assembly: {
      type: Type.OBJECT,
      properties: {
        safetyChecks: { type: Type.ARRAY, items: { type: Type.STRING } },
        testingProcedure: { type: Type.ARRAY, items: { type: Type.STRING } },
        expectedResult: { type: Type.STRING },
      },
      required: ['safetyChecks', 'testingProcedure', 'expectedResult'],
    },
  },
  required: ['spec', 'components', 'wires', 'firmware', 'assembly'],
};

function buildHardwareLibraryReference(): string {
  return COMPONENT_LIBRARY.filter((def) => def.type !== 'custom-module')
    .map((def) => {
      const pins = def.pins.map((p) => p.id).join(', ');
      return `- ${def.type} (${def.operatingVoltage}V, ${def.maxCurrentMa}mA): [${pins}]`;
    })
    .join('\n');
}

function buildCircuitStudioSystemInstruction(includeRomanUrdu: boolean): string {
  return [
    'You are RoboMentor.Ai Principal Circuit Engineering Architect.',
    'Convert the user natural-language robotics/electronics project prompt into a complete, electrically safe, pin-accurate hardware specification, component list, wire netlist, matching firmware, and assembly test plan.',
    '',
    'SUPPORTED CIRCUIT COMPONENT TYPES & EXACT PIN IDS:',
    buildHardwareLibraryReference(),
    '',
    'CRITICAL ENGINEERING RULES:',
    '1. Always include one primary controller (`arduino-uno`, `arduino-nano`, `arduino-mega`, `esp32-devkit`, `esp32-cam`, or `raspberry-pi`) and a `breadboard` for clean power/GND rail sharing.',
    '2. If a user requires a specialized component not in the supported list above, use `type: "custom-module"` with accurate `customSpec` (`modelNumber`, `category`, `operatingVoltage`: 3.3 or 5, `maxCurrentMa`, `packageStyle`, `pins`). NEVER invent unrealistic voltages or pins.',
    '3. ELECTRICAL SAFETY (MANDATORY):',
    '   - Every LED (`led` or `rgb-led`) MUST route through a 220Ω resistor (`resistor-220`, pin `P1` to MCU GPIO, `P2` to LED `A`, LED `K` to GND). NEVER wire an LED straight from GPIO to LED.',
    '   - Every DC motor (`dc-motor`) MUST be driven by `l298n-driver` + `battery-pack`, with `battery-pack:GND` sharing Common GND with the controller.',
    '   - On 3.3V controllers (`esp32-devkit`, `esp32-cam`, `raspberry-pi`), power 3.3V sensors/displays from `3V3` (never `5V`), avoid input-only GPIOs (GPIO34/35/36/39) for outputs, and avoid strapping GPIO12/GPIO0 where possible.',
    '   - Wire every powered module VCC and GND cleanly — zero floating grounds or missing power.',
    '4. PIN-MATCHED FIRMWARE:',
    '   - For Arduino/ESP32 targets: output complete, compilable `.ino` C++ whose GPIO numbers match `wires` 1-to-1.',
    '   - For `raspberry-pi`: output clean Python `.py` using `gpiozero` with BCM pin numbers matching `wires` (`GPIO17` -> `17`).',
    includeRomanUrdu
      ? '   - Write clear beginner-friendly Roman Urdu inline comments inside the firmware code while keeping all code identifiers and pin constants valid.'
      : '   - Write concise, educational English inline comments inside the firmware code.',
  ].join('\n');
}

export async function buildProjectToCircuitWithFallback(params: {
  ai: GoogleGenAI;
  request: ValidatedCircuitBuildRequest;
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<StudioProjectBuildResult> {
  const {
    ai,
    request,
    abortSignal: externalSignal,
    isClientDisconnected = () => Boolean(externalSignal?.aborted),
    timeouts,
    fallbackConfig = getFallbackConfig(),
    tracker = sharedModelTracker,
    sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    logger = console,
  } = params;

  const firstChunkLimitMs = Math.max(10, timeouts?.firstChunkMs ?? 20_000);
  const perAttemptLimitMs = Math.max(firstChunkLimitMs, timeouts?.attemptMs ?? 55_000);
  const totalBudgetMs = Math.max(perAttemptLimitMs, timeouts?.totalBudgetMs ?? 92_000);
  const overallStartMs = Date.now();

  const initialPlan = tracker.buildAttemptPlan(fallbackConfig);
  if (initialPlan.length === 0) {
    const err = new Error('No supported Gemini models configured.');
    (err as Error & { classified?: ClassifiedAiError }).classified = {
      code: 'MODEL_UNAVAILABLE',
      statusCode: 404,
      retryable: false,
      allowFallbackModel: false,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage: 'No supported Gemini models are configured on the server.',
      rawMessage: err.message,
    };
    throw err;
  }

  const candidateProfiles: GeminiModelProfile[] = [];
  for (const p of initialPlan) {
    if (!candidateProfiles.some((x) => x.id === p.id)) {
      candidateProfiles.push(p);
    }
  }

  const systemInstruction = buildCircuitStudioSystemInstruction(request.includeRomanUrdu);
  const preferredBoardLabel =
    request.preferredBoard === 'auto'
      ? 'Auto-select best microcontroller for requirements'
      : `${COMPONENT_DEF_MAP[request.preferredBoard as VirtualComponentType]?.name || request.preferredBoard} (${request.preferredBoard})`;

  const textPrompt = [
    `USER PROJECT GOAL: ${request.prompt}`,
    `PREFERRED MICROCONTROLLER: ${preferredBoardLabel}`,
    `TARGET DIFFICULTY: ${request.difficulty}`,
    request.availableComponents.length > 0
      ? `USER AVAILABLE / OWNED COMPONENTS TO PRIORITIZE: ${request.availableComponents.join(', ')}`
      : 'USER AVAILABLE COMPONENTS: None specified — select the best standard components for the build.',
    request.referenceImage
      ? 'REFERENCE IMAGE ATTACHED: Inspect the attached reference image carefully and incorporate visible components, layout cues, or circuit structure.'
      : '',
    'Generate the complete structured project specification, BOM components with exact library types, pin-to-pin wires, matching firmware, and safety/testing guide.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const contents = request.referenceImage
    ? [
        {
          role: 'user',
          parts: [
            { text: textPrompt },
            {
              inlineData: {
                mimeType: request.referenceImage.mimeType,
                data: request.referenceImage.data,
              },
            },
          ],
        },
      ]
    : textPrompt;

  let lastClassified: ClassifiedAiError | null = null;
  let lastError: unknown = null;
  const nonRetryableModels = new Set<string>();
  const attemptTrace: AttemptFailureTrace[] = [];
  let cursor = 0;

  for (let attemptsExecuted = 0; attemptsExecuted < fallbackConfig.maxAttempts; attemptsExecuted++) {
    if (isClientDisconnected()) {
      const cancelErr = new Error('Client disconnected');
      (cancelErr as Error & { aiCode?: 'CANCELLED' }).aiCode = 'CANCELLED';
      throw cancelErr;
    }

    const elapsedMs = Date.now() - overallStartMs;
    const remainingBudgetMs = totalBudgetMs - elapsedMs;
    const minRetryBudgetMs = Math.min(8_000, firstChunkLimitMs);
    if (attemptsExecuted > 0 && remainingBudgetMs < minRetryBudgetMs) {
      break;
    }

    const viable = candidateProfiles.filter((p) => !nonRetryableModels.has(p.id));
    if (viable.length === 0) break;

    const profile = viable[cursor % viable.length];
    cursor++;
    const attemptStart = Date.now();
    const attemptTimeoutMs = Math.min(perAttemptLimitMs, Math.max(firstChunkLimitMs, remainingBudgetMs));
    const effectiveFirstChunkMs = Math.min(firstChunkLimitMs, attemptTimeoutMs);

    const controller = new AbortController();
    const onExternalAbort = () => {
      controller.abort(externalSignal?.reason || new Error('Client disconnected'));
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        onExternalAbort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    let sawAnyChunk = false;
    let timeoutReason: string | null = null;
    const firstChunkTimer = setTimeout(() => {
      if (!sawAnyChunk) {
        timeoutReason = `Circuit builder model ${profile.id} first-chunk timed out after ${effectiveFirstChunkMs}ms`;
        controller.abort(new Error(timeoutReason));
      }
    }, effectiveFirstChunkMs);

    const attemptTimer = setTimeout(() => {
      timeoutReason = `Circuit builder model ${profile.id} timed out after ${attemptTimeoutMs}ms`;
      controller.abort(new Error(timeoutReason));
    }, attemptTimeoutMs);

    try {
      const config: Record<string, unknown> = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: CIRCUIT_PROJECT_BUILD_SCHEMA,
        abortSignal: controller.signal,
      };
      if (profile.supportsThinkingLevel && profile.defaultThinkingLevel) {
        config.thinkingConfig = { thinkingLevel: profile.defaultThinkingLevel };
      }

      let rawOutputText = '';
      const modelsApi = ai.models as unknown as {
        generateContentStream?: (req: Record<string, unknown>) => Promise<
          AsyncIterable<{
            text?: string;
            candidates?: Array<{ content?: { parts?: unknown[] } }>;
          }>
        >;
        generateContent: (req: Record<string, unknown>) => Promise<{ text?: string }>;
      };

      if (typeof modelsApi.generateContentStream === 'function') {
        const stream = await modelsApi.generateContentStream({
          model: profile.id,
          contents,
          config,
        });
        for await (const chunk of stream) {
          const hasParts = Boolean(chunk.candidates?.[0]?.content?.parts?.length);
          const chunkText = chunk.text || '';
          if (hasParts || chunkText) {
            sawAnyChunk = true;
            clearTimeout(firstChunkTimer);
          }
          if (chunkText) {
            rawOutputText += chunkText;
          }
        }
      } else {
        const response = await modelsApi.generateContent({
          model: profile.id,
          contents,
          config,
        });
        sawAnyChunk = true;
        rawOutputText = response.text || '';
      }

      clearTimeout(firstChunkTimer);
      clearTimeout(attemptTimer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
      tracker.clearCooldown(profile.id);

      const rawText = rawOutputText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      if (!rawText) {
        throw Object.assign(
          new Error(`Circuit builder model ${profile.id} returned an empty response.`),
          { status: 502 }
        );
      }

      let parsed: AiRawCircuitProjectPayload;
      try {
        parsed = JSON.parse(rawText) as AiRawCircuitProjectPayload;
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : 'Invalid JSON';
        throw Object.assign(
          new Error(`Circuit builder model ${profile.id} returned malformed JSON (${msg}).`),
          { status: 502 }
        );
      }

      return materializeAiProjectBuild(parsed, {
        preferredBoard: request.preferredBoard,
        difficulty: request.difficulty,
        includeRomanUrdu: request.includeRomanUrdu,
        inventory: request.inventory,
        modelUsed: profile.id,
      });
    } catch (err) {
      clearTimeout(firstChunkTimer);
      clearTimeout(attemptTimer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }

      if (isClientDisconnected()) {
        const cancelErr = new Error('Client disconnected');
        (cancelErr as Error & { aiCode?: 'CANCELLED' }).aiCode = 'CANCELLED';
        throw cancelErr;
      }

      const effectiveErr = timeoutReason
        ? Object.assign(new Error(timeoutReason), { aiCode: 'REQUEST_TIMEOUT' as const })
        : err;
      const classified = classifyGeminiError(effectiveErr, profile.id);
      lastClassified = classified;
      lastError = effectiveErr;
      const durationMs = Date.now() - attemptStart;
      attemptTrace.push({
        attempt: attemptsExecuted + 1,
        model: profile.id,
        code: classified.code,
        statusCode: classified.statusCode,
        durationMs,
        detail: classified.rawMessage.slice(0, 320),
      });

      if (classified.shouldCooldownModel) {
        tracker.markCooldown(profile.id, classified.cooldownMs);
      }
      if (!classified.retryable) {
        nonRetryableModels.add(profile.id);
      }

      const remaining = candidateProfiles.filter((p) => !nonRetryableModels.has(p.id));
      const budgetRemainingAfterAttempt = totalBudgetMs - (Date.now() - overallStartMs);
      const hasBudget =
        attemptsExecuted + 1 < fallbackConfig.maxAttempts &&
        budgetRemainingAfterAttempt >= Math.min(8_000, firstChunkLimitMs);

      if ((!classified.retryable && !classified.allowFallbackModel) || remaining.length === 0 || !hasBudget) {
        if (effectiveErr instanceof Error) {
          (effectiveErr as Error & { classified?: ClassifiedAiError; attemptTrace?: AttemptFailureTrace[] }).classified =
            classified;
          (effectiveErr as Error & { attemptTrace?: AttemptFailureTrace[] }).attemptTrace = attemptTrace;
        }
        throw effectiveErr;
      }

      if (!classified.retryable) cursor = 0;
      const nextProfile = remaining[cursor % remaining.length];
      const switchingModelNow = Boolean(nextProfile && nextProfile.id !== profile.id);

      logger.info(
        `[GeminiCircuitBuilder] ${profile.id} attempt ${attemptsExecuted + 1}/${fallbackConfig.maxAttempts} incomplete (${classified.code} in ${durationMs}ms); ${switchingModelNow ? `switching to ${nextProfile.id}` : 'retrying'}.`
      );

      const jitter = Math.floor(Math.random() * 160);
      const backoffMs =
        switchingModelNow && (!classified.retryable || classified.code === 'REQUEST_TIMEOUT')
          ? 150
          : Math.min(
              fallbackConfig.maxBackoffMs,
              Math.round(fallbackConfig.baseBackoffMs * Math.pow(1.65, attemptsExecuted))
            ) + jitter;
      await sleepFn(backoffMs);
    }
  }

  if (lastError instanceof Error && lastClassified) {
    (lastError as Error & { classified?: ClassifiedAiError; attemptTrace?: AttemptFailureTrace[] }).classified =
      lastClassified;
    (lastError as Error & { attemptTrace?: AttemptFailureTrace[] }).attemptTrace = attemptTrace;
  }
  throw lastError || new Error('AI circuit project builder failed across available models.');
}
