import { GoogleGenAI, Type } from '@google/genai';
import {
  CustomComponentRecord,
  DetectedComponentResult,
  hydrateAndDeduplicateDetections,
  matchCustomComponentRecord,
  matchTrustedComponentId,
  customRecordToTrustedSpec,
  safeDatasheetUrl,
  TRUSTED_COMPONENT_LIST,
  TRUSTED_COMPONENT_SPECS,
  VisionLanguage,
  VisionScanResponse,
} from '../src/lib/visionComponentDb';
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

const ALLOWED_VISION_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_VISION_IMAGE_BASE64_LEN = 6_500_000; // ~4.8MB binary cap

// Avoid repeated 429 Search grounding calls when key quota disallows Search tool
let searchGroundingCooldownUntilMs = 0;

export function resetSearchGroundingCooldownForTests(): void {
  searchGroundingCooldownUntilMs = 0;
}

export interface VisionAnalyzeInput {
  imageBase64: string;
  mimeType: string;
  language?: 'en' | 'ur-latn';
  userHint?: string;
  customCatalog?: CustomComponentRecord[];
}

export interface VisionLookupInput {
  query: string;
  visibleMarkings?: string[];
  categoryHint?: string;
  language?: 'en' | 'ur-latn';
  customCatalog?: CustomComponentRecord[];
}

export interface VisionLookupResponse {
  found: boolean;
  component: DetectedComponentResult | null;
  sources: Array<{ title: string; url: string }>;
  searchGrounded: boolean;
  modelUsed?: string;
  message: string;
}

function sanitizeCustomCatalogInput(rawList: unknown): CustomComponentRecord[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item): item is CustomComponentRecord => Boolean(item && typeof item === 'object' && typeof (item as CustomComponentRecord).name === 'string'))
    .slice(0, 80);
}

export function validateVisionPayload(input: Partial<VisionAnalyzeInput>): {
  ok: true;
  imageBase64: string;
  mimeType: string;
  language: 'en' | 'ur-latn';
  userHint: string;
  customCatalog: CustomComponentRecord[];
} | {
  ok: false;
  error: string;
  statusCode: number;
} {
  const rawBase64 = typeof input.imageBase64 === 'string' ? input.imageBase64.trim() : '';
  const stripped = rawBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
  const mimeType = typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase() : '';

  if (!stripped || stripped.length < 32) {
    return {
      ok: false,
      error: 'A captured or uploaded component image is required before scanning.',
      statusCode: 400,
    };
  }
  if (!ALLOWED_VISION_MIMES.has(mimeType)) {
    return {
      ok: false,
      error: 'Unsupported image format. Please capture or upload a JPEG, PNG, or WebP image.',
      statusCode: 400,
    };
  }
  if (stripped.length > MAX_VISION_IMAGE_BASE64_LEN) {
    return {
      ok: false,
      error: 'Captured image is too large. Please compress or crop below 4.5 MB.',
      statusCode: 400,
    };
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return {
      ok: false,
      error: 'Malformed base64 image data.',
      statusCode: 400,
    };
  }

  return {
    ok: true,
    imageBase64: stripped,
    mimeType,
    language: input.language === 'ur-latn' ? 'ur-latn' : 'en',
    userHint: typeof input.userHint === 'string' ? input.userHint.trim().slice(0, 240) : '',
    customCatalog: sanitizeCustomCatalogInput(input.customCatalog),
  };
}

export function validateVisionLookupPayload(input: Partial<VisionLookupInput>):
  | {
      ok: true;
      query: string;
      visibleMarkings: string[];
      categoryHint: string;
      language: VisionLanguage;
      customCatalog: CustomComponentRecord[];
    }
  | {
      ok: false;
      error: string;
      statusCode: number;
    } {
  const query = typeof input.query === 'string' ? input.query.trim().slice(0, 160) : '';
  if (query.length < 2) {
    return {
      ok: false,
      error: 'Enter a component name or model marking (at least 2 characters) to look up specs.',
      statusCode: 400,
    };
  }
  const visibleMarkings = Array.isArray(input.visibleMarkings)
    ? input.visibleMarkings.filter((m): m is string => typeof m === 'string' && m.trim().length > 0).slice(0, 16)
    : [];
  return {
    ok: true,
    query,
    visibleMarkings,
    categoryHint: typeof input.categoryHint === 'string' ? input.categoryHint.trim().slice(0, 80) : '',
    language: input.language === 'ur-latn' ? 'ur-latn' : 'en',
    customCatalog: sanitizeCustomCatalogInput(input.customCatalog),
  };
}

const VISION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    imageQuality: {
      type: Type.OBJECT,
      properties: {
        acceptable: { type: Type.BOOLEAN },
        lighting: { type: Type.STRING },
        sharpness: { type: Type.STRING },
        framing: { type: Type.STRING },
        issues: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['acceptable', 'lighting', 'sharpness', 'framing', 'issues'],
    },
    detectedComponents: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          localId: { type: Type.STRING },
          componentName: { type: Type.STRING },
          modelNumber: { type: Type.STRING },
          matchedCatalogId: { type: Type.STRING },
          category: { type: Type.STRING },
          manufacturer: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
          isUncertain: { type: Type.BOOLEAN },
          isUnknown: { type: Type.BOOLEAN },
          confirmationPrompt: { type: Type.STRING },
          visuallySimilarVariants: { type: Type.ARRAY, items: { type: Type.STRING } },
          visibleMarkings: { type: Type.ARRAY, items: { type: Type.STRING } },
          visualFeatures: { type: Type.STRING },
          operatingVoltage: { type: Type.STRING },
          currentRating: { type: Type.STRING },
          electricalSpecs: { type: Type.STRING },
          compatibilityNotes: { type: Type.STRING },
          datasheetUrl: { type: Type.STRING },
          pinCount: { type: Type.NUMBER },
          pinNames: { type: Type.ARRAY, items: { type: Type.STRING } },
          pinFunctions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                pinName: { type: Type.STRING },
                pinFunction: { type: Type.STRING },
                voltage: { type: Type.STRING },
              },
              required: ['pinName', 'pinFunction', 'voltage'],
            },
          },
          externalPowerRequired: { type: Type.BOOLEAN },
          notes: { type: Type.STRING },
        },
        required: [
          'localId',
          'componentName',
          'modelNumber',
          'matchedCatalogId',
          'category',
          'confidence',
          'isUncertain',
          'isUnknown',
        ],
      },
    },
    overallSummary: { type: Type.STRING },
  },
  required: ['imageQuality', 'detectedComponents', 'overallSummary'],
};

const VISION_LOOKUP_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    found: { type: Type.BOOLEAN },
    componentName: { type: Type.STRING },
    modelNumber: { type: Type.STRING },
    category: { type: Type.STRING },
    manufacturer: { type: Type.STRING },
    confidence: { type: Type.NUMBER },
    isUncertain: { type: Type.BOOLEAN },
    operatingVoltage: { type: Type.STRING },
    currentRating: { type: Type.STRING },
    electricalSpecs: { type: Type.STRING },
    compatibilityNotes: { type: Type.STRING },
    datasheetUrl: { type: Type.STRING },
    externalPowerRequired: { type: Type.BOOLEAN },
    estimatedPricePkr: { type: Type.NUMBER },
    visuallySimilarVariants: { type: Type.ARRAY, items: { type: Type.STRING } },
    pinCount: { type: Type.NUMBER },
    pinFunctions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pinName: { type: Type.STRING },
          pinFunction: { type: Type.STRING },
          voltage: { type: Type.STRING },
        },
        required: ['pinName', 'pinFunction', 'voltage'],
      },
    },
    notes: { type: Type.STRING },
  },
  required: [
    'found',
    'componentName',
    'modelNumber',
    'category',
    'manufacturer',
    'confidence',
    'isUncertain',
    'operatingVoltage',
    'electricalSpecs',
    'pinCount',
    'pinFunctions',
  ],
};

function buildVisionSystemInstruction(
  language: 'en' | 'ur-latn',
  customCatalog: CustomComponentRecord[] = []
): string {
  const catalogList = TRUSTED_COMPONENT_LIST.map(
    (c) => `- ${c.id}: ${c.name} (${c.modelNumber}) [${c.category}]`
  ).join('\n');

  const customList =
    customCatalog.length > 0
      ? [
          '',
          'USER SAVED CUSTOM COMPONENT DATABASE (use exact id in matchedCatalogId when recognized):',
          ...customCatalog.slice(0, 40).map((c) => `- ${c.id}: ${c.name} (${c.modelNumber}) [${c.category}]`),
        ].join('\n')
      : '';

  return [
    'You are RoboMentor.AI Universal Electronic Component Vision & OCR Engine — a senior computer vision & embedded electronics engineer.',
    'Identify ANY visible electronic, robotics, IC, sensor, power, passive, or custom PCB component — you are NOT limited to the reference catalog below.',
    '',
    'STEP 1 — OCR & VISUAL FEATURE INSPECTION:',
    '- Read ALL visible silkscreen text, pin header labels (e.g. VCC, GND, SDA, SCL, CSB, SDO, IN, OUT), IC laser markings (e.g. BME280, NE555, LM358, ATmega328P, AMS1117, A4988, TP4056, 2N2222, IRF540N), or resistor color bands into visibleMarkings.',
    '- Describe physical features in visualFeatures (PCB color, package shape like DIP-8 / TO-220 / QFN / SOT-23, pin count, connectors, trimpots, inductors, LEDs).',
    '',
    'BUILT-IN FAST-MATCH CATALOG IDS (use exact matchedCatalogId if it matches one of these; otherwise use a clean lowercase slug like "bme280", "tp4056", "ne555", "a4988", or "unknown" ONLY if truly unidentifiable):',
    catalogList,
    customList,
    '',
    'CRITICAL ENGINEERING ACCURACY RULES:',
    '1. NEVER restrict identification to the 27 reference items. If you see a BME280, VL53L0X, INA219, A4988, TP4056, NE555, 74HC595, LM358, 2N2222, IRF540N, NEO-6M GPS, MAX30102, SX1278 LoRa, etc., recognize it accurately by name, modelNumber, category, manufacturer, voltage/current ratings, and compatibilityNotes!',
    '2. NEVER invent or guess pinouts or ratings when you cannot read them cleanly. Report pinNames / pinFunctions ONLY when clearly legible on PCB silkscreen OR firmly established for that exact standard IC/module package; otherwise leave pinFunctions=[] and set isUncertain=true.',
    '3. If the object is NOT electronic clutter or markings are unreadable/blurry, set matchedCatalogId="unknown", isUnknown=true, isUncertain=true, confidence<35, and explain what photo angle/lighting would clarify it.',
    '4. If MULTIPLE distinct electronic components are visible in the same photo, list EACH unique component once in detectedComponents. Never duplicate the same physical module twice.',
    '5. Populate datasheetUrl ONLY if you know the real official manufacturer/product datasheet URL with certainty; otherwise leave datasheetUrl="".',
    '6. Assess imageQuality honestly: lighting ("good" | "dim" | "overexposed"), sharpness ("sharp" | "slightly-blurry" | "blurry"), framing ("clear" | "partial" | "cluttered").',
    language === 'ur-latn'
      ? '7. Write overallSummary, notes, confirmationPrompt, and compatibilityNotes in clear, concise Roman Urdu (1-2 short sentences; keep pin symbols like VCC, GND, SDA, SCL in English).'
      : '7. Write overallSummary, notes, confirmationPrompt, and compatibilityNotes in clear, concise engineering English (1-2 short sentences).',
  ]
    .filter(Boolean)
    .join('\n');
}

interface RawGeminiVisionJson {
  imageQuality?: {
    acceptable?: boolean;
    lighting?: string;
    sharpness?: string;
    framing?: string;
    issues?: string[];
  };
  detectedComponents?: Array<Partial<DetectedComponentResult>>;
  overallSummary?: string;
}

export interface VisionTimeoutOptions {
  firstChunkMs?: number;
  attemptMs?: number;
  totalBudgetMs?: number;
}

export async function analyzeVisionComponentWithFallback(params: {
  ai: GoogleGenAI;
  imageBase64: string;
  mimeType: string;
  language: 'en' | 'ur-latn';
  userHint?: string;
  customCatalog?: CustomComponentRecord[];
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<VisionScanResponse> {
  const {
    ai,
    imageBase64,
    mimeType,
    language,
    userHint,
    customCatalog = [],
    abortSignal: externalSignal,
    isClientDisconnected = () => Boolean(externalSignal?.aborted),
    timeouts,
    fallbackConfig = getFallbackConfig(),
    tracker = sharedModelTracker,
    sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    logger = console,
  } = params;

  const firstChunkLimitMs = Math.max(10, timeouts?.firstChunkMs ?? 20_000);
  const perAttemptLimitMs = Math.max(firstChunkLimitMs, timeouts?.attemptMs ?? 50_000);
  const totalBudgetMs = Math.max(perAttemptLimitMs, timeouts?.totalBudgetMs ?? 88_000);
  const overallStartMs = Date.now();

  const initialPlan = tracker.buildAttemptPlan(fallbackConfig);
  if (initialPlan.length === 0) {
    const err = new Error('No supported Gemini vision models configured.');
    (err as Error & { classified?: ClassifiedAiError }).classified = {
      code: 'MODEL_UNAVAILABLE',
      statusCode: 404,
      retryable: false,
      allowFallbackModel: false,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage: 'No supported Gemini vision models are configured on the server.',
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

  const systemInstruction = buildVisionSystemInstruction(language, customCatalog);
  const promptText = userHint
    ? `Inspect this hardware image using OCR + visual feature recognition and identify every visible electronic component (not limited to preset lists). User note: ${userHint}`
    : 'Inspect this hardware image, read all visible IC/PCB markings & pin labels, evaluate image quality, and identify every electronic component with verified specifications.';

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
        timeoutReason = `Vision model ${profile.id} first-chunk timed out after ${effectiveFirstChunkMs}ms`;
        controller.abort(new Error(timeoutReason));
      }
    }, effectiveFirstChunkMs);

    const attemptTimer = setTimeout(() => {
      timeoutReason = `Vision model ${profile.id} timed out after ${attemptTimeoutMs}ms`;
      controller.abort(new Error(timeoutReason));
    }, attemptTimeoutMs);

    try {
      const config: Record<string, unknown> = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: VISION_RESPONSE_SCHEMA,
        abortSignal: controller.signal,
      };
      if (profile.supportsThinkingLevel && profile.defaultThinkingLevel) {
        config.thinkingConfig = { thinkingLevel: profile.defaultThinkingLevel };
      }

      const contents = {
        parts: [
          { inlineData: { mimeType, data: imageBase64 } },
          { text: promptText },
        ],
      };

      let rawOutputText = '';
      const modelsApi = ai.models as unknown as {
        generateContentStream?: (req: Record<string, unknown>) => Promise<AsyncIterable<{
          text?: string;
          candidates?: Array<{ content?: { parts?: unknown[] } }>;
        }>>;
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
        throw Object.assign(new Error(`Vision model ${profile.id} returned an empty response.`), {
          status: 502,
        });
      }
      let parsed: RawGeminiVisionJson;
      try {
        parsed = JSON.parse(rawText) as RawGeminiVisionJson;
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : 'Invalid JSON';
        throw Object.assign(new Error(`Vision model ${profile.id} returned malformed JSON (${msg}).`), {
          status: 502,
        });
      }

      const rawQuality = parsed.imageQuality || {};
      const lighting =
        rawQuality.lighting === 'dim' || rawQuality.lighting === 'overexposed'
          ? rawQuality.lighting
          : 'good';
      const sharpness =
        rawQuality.sharpness === 'blurry' || rawQuality.sharpness === 'slightly-blurry'
          ? rawQuality.sharpness
          : 'sharp';
      const framing =
        rawQuality.framing === 'partial' || rawQuality.framing === 'cluttered'
          ? rawQuality.framing
          : 'clear';
      const issues = Array.isArray(rawQuality.issues)
        ? rawQuality.issues.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : [];
      const acceptable =
        typeof rawQuality.acceptable === 'boolean'
          ? rawQuality.acceptable
          : sharpness !== 'blurry' && lighting !== 'dim';

      const hydrated = hydrateAndDeduplicateDetections(
        Array.isArray(parsed.detectedComponents) ? parsed.detectedComponents : [],
        customCatalog
      );

      return {
        imageQuality: {
          acceptable,
          lighting,
          sharpness,
          framing,
          issues,
        },
        detectedComponents: hydrated,
        overallSummary:
          typeof parsed.overallSummary === 'string' && parsed.overallSummary.trim()
            ? parsed.overallSummary.trim()
            : hydrated.length > 0
            ? `Identified ${hydrated.length} component(s). Verify pin markings before wiring.`
            : 'No electronic components could be identified reliably from this image.',
        modelUsed: profile.id,
        disclaimer:
          language === 'ur-latn'
            ? 'Camera pehchan sirf component ka model andaza lagati hai — yeh electrical functionality ya sahi hone ki tasdeeq nahi karti. Power lagane se pehle pins aur multimeter se zaroor check karein.'
            : 'Visual recognition estimates probable hardware models only and does not verify electrical functionality. Always confirm physical pin labels and disconnect power before wiring.',
      };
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

      const effectiveErr =
        timeoutReason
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
          (effectiveErr as Error & { classified?: ClassifiedAiError; attemptTrace?: AttemptFailureTrace[] }).classified = classified;
          (effectiveErr as Error & { attemptTrace?: AttemptFailureTrace[] }).attemptTrace = attemptTrace;
        }
        throw effectiveErr;
      }

      if (!classified.retryable) cursor = 0;
      const nextProfile = remaining[cursor % remaining.length];
      const switchingModelNow = Boolean(nextProfile && nextProfile.id !== profile.id);

      logger.info(
        `[GeminiVision] ${profile.id} attempt ${attemptsExecuted + 1}/${fallbackConfig.maxAttempts} incomplete (${classified.code} in ${durationMs}ms); ${switchingModelNow ? `switching to ${nextProfile.id}` : 'retrying'}.`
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
    (lastError as Error & { classified?: ClassifiedAiError; attemptTrace?: AttemptFailureTrace[] }).classified = lastClassified;
    (lastError as Error & { attemptTrace?: AttemptFailureTrace[] }).attemptTrace = attemptTrace;
  }
  throw lastError || new Error('Vision component recognition failed across available models.');
}

/**
 * Looks up verified electronic component specifications, pinout, electrical ratings,
 * logic-level compatibility, and official datasheet links using:
 * 1) Trusted catalog & saved custom DB
 * 2) Optional Google Search grounding (skipped immediately when Search quota is exhausted)
 * 3) Structured Gemini specification verification fallback
 */
export async function lookupComponentSpecsWithFallback(params: {
  ai: GoogleGenAI;
  query: string;
  visibleMarkings?: string[];
  categoryHint?: string;
  language: VisionLanguage;
  customCatalog?: CustomComponentRecord[];
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  enableSearchGrounding?: boolean;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<VisionLookupResponse> {
  const {
    ai,
    query,
    visibleMarkings = [],
    categoryHint = '',
    language,
    customCatalog = [],
    abortSignal: externalSignal,
    isClientDisconnected = () => Boolean(externalSignal?.aborted),
    timeouts,
    fallbackConfig = getFallbackConfig(),
    tracker = sharedModelTracker,
    enableSearchGrounding = true,
    logger = console,
  } = params;

  // 1. Check built-in catalog & user-saved custom DB first (zero API latency)
  const trustedMatchId = matchTrustedComponentId(query);
  if (trustedMatchId && TRUSTED_COMPONENT_SPECS[trustedMatchId]) {
    const spec = TRUSTED_COMPONENT_SPECS[trustedMatchId];
    const [hydrated] = hydrateAndDeduplicateDetections([
      {
        localId: 'lookup-1',
        matchedCatalogId: spec.id,
        componentName: spec.name,
        modelNumber: spec.modelNumber,
        confidence: 100,
        isUncertain: false,
        isUnknown: false,
        visibleMarkings,
      },
    ]);
    return {
      found: true,
      component: hydrated,
      sources: [],
      searchGrounded: false,
      message: `Matched verified specification for ${spec.name} (${spec.modelNumber}).`,
    };
  }

  const customMatch = matchCustomComponentRecord(query, customCatalog);
  if (customMatch) {
    const spec = customRecordToTrustedSpec(customMatch);
    const [hydrated] = hydrateAndDeduplicateDetections(
      [
        {
          localId: 'lookup-1',
          matchedCatalogId: spec.id,
          componentName: spec.name,
          modelNumber: spec.modelNumber,
          confidence: 100,
          isUncertain: false,
          isUnknown: false,
          visibleMarkings,
        },
      ],
      customCatalog
    );
    return {
      found: true,
      component: hydrated,
      sources: safeDatasheetUrl(customMatch.datasheetUrl)
        ? [{ title: 'Saved Component Datasheet', url: customMatch.datasheetUrl }]
        : [],
      searchGrounded: false,
      message: `Matched saved Component DB entry for ${spec.name} (${spec.modelNumber}).`,
    };
  }

  const initialPlan = tracker.buildAttemptPlan(fallbackConfig);
  if (initialPlan.length === 0) {
    throw new Error('No supported Gemini models are configured for specification lookup.');
  }

  const lookupPrompt = [
    `Look up exact manufacturer datasheet specifications for electronic component: "${query}"`,
    visibleMarkings.length > 0 ? `Visible IC/PCB markings: ${visibleMarkings.join(', ')}` : '',
    categoryHint ? `Category hint: ${categoryHint}` : '',
    '',
    'CRITICAL INTEGRITY RULES:',
    '- Return verified specifications, pin names/functions, voltage range, current rating, and logic compatibility (3.3V vs 5V).',
    '- NEVER invent pinouts or URLs if the part code is ambiguous or unknown. If uncertain, set found=false, isUncertain=true, confidence<50, and leave pinFunctions=[].',
    '- Provide datasheetUrl ONLY if you are certain of a real manufacturer/vendor datasheet URL; otherwise "".',
    language === 'ur-latn'
      ? '- Write notes and compatibilityNotes in clear Roman Urdu (keep electrical symbols like 3.3V, VCC, GND, SDA, SCL in English).'
      : '- Write notes and compatibilityNotes in concise engineering English.',
  ]
    .filter(Boolean)
    .join('\n');

  let groundingSources: Array<{ title: string; url: string }> = [];
  let searchGrounded = false;
  let searchContextSummary = '';

  // 2. Optional Google Search Grounding (auto-bypassed when Search tool quota returns 429)
  const canTrySearch = enableSearchGrounding && Date.now() >= searchGroundingCooldownUntilMs;
  if (canTrySearch) {
    const searchTimeoutMs = Math.min(12_000, timeouts?.firstChunkMs ?? 12_000);
    const searchController = new AbortController();
    const timer = setTimeout(() => searchController.abort(new Error('Search grounding timed out')), searchTimeoutMs);
    const onExt = () => searchController.abort(externalSignal?.reason);
    externalSignal?.addEventListener('abort', onExt, { once: true });

    try {
      const modelsApi = ai.models as unknown as {
        generateContent: (req: Record<string, unknown>) => Promise<{
          text?: string;
          candidates?: Array<{
            groundingMetadata?: {
              groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
            };
          }>;
        }>;
      };
      const searchRes = await modelsApi.generateContent({
        model: initialPlan[0].id,
        contents: `Find the official datasheet URL, pinout, operating voltage, current rating, and MCU logic compatibility for electronic part: ${query} ${visibleMarkings.join(' ')}`,
        config: {
          tools: [{ googleSearch: {} }],
          abortSignal: searchController.signal,
        },
      });
      const chunks = searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const ch of chunks) {
        const safeUrl = safeDatasheetUrl(ch.web?.uri);
        if (safeUrl) {
          groundingSources.push({
            title: String(ch.web?.title || 'Datasheet / Reference').slice(0, 120),
            url: safeUrl,
          });
        }
      }
      if (searchRes.text && searchRes.text.trim()) {
        searchContextSummary = searchRes.text.trim().slice(0, 3000);
        searchGrounded = groundingSources.length > 0 || searchContextSummary.length > 40;
      }
    } catch (searchErr) {
      const classified = classifyGeminiError(searchErr, initialPlan[0].id);
      if (classified.code === 'RATE_LIMIT' || classified.code === 'QUOTA_EXCEEDED' || classified.statusCode === 429) {
        searchGroundingCooldownUntilMs = Date.now() + 5 * 60 * 1000;
        logger.info('[GeminiVisionLookup] Google Search grounding quota exhausted; falling back to structured specification verification.');
      }
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExt);
    }
  }

  // 3. Structured specification verification via Gemini JSON schema + fallback chain
  const attemptTimeoutMs = Math.max(10, timeouts?.attemptMs ?? 30_000);
  const fullPrompt = searchContextSummary
    ? `${lookupPrompt}\n\nVERIFIED WEB SEARCH EXCERPT:\n${searchContextSummary}`
    : lookupPrompt;

  let lastErr: unknown = null;
  let lastClassified: ClassifiedAiError | null = null;
  for (let i = 0; i < Math.min(fallbackConfig.maxAttempts, initialPlan.length); i++) {
    if (isClientDisconnected()) {
      const cancelErr = new Error('Client disconnected');
      (cancelErr as Error & { aiCode?: 'CANCELLED' }).aiCode = 'CANCELLED';
      throw cancelErr;
    }

    const profile = initialPlan[i];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Lookup timed out on ${profile.id}`)), attemptTimeoutMs);
    const onExt = () => controller.abort(externalSignal?.reason);
    externalSignal?.addEventListener('abort', onExt, { once: true });

    try {
      const config: Record<string, unknown> = {
        responseMimeType: 'application/json',
        responseSchema: VISION_LOOKUP_SCHEMA,
        abortSignal: controller.signal,
      };
      if (profile.supportsThinkingLevel && profile.defaultThinkingLevel) {
        config.thinkingConfig = { thinkingLevel: profile.defaultThinkingLevel };
      }

      const modelsApi = ai.models as unknown as {
        generateContent: (req: Record<string, unknown>) => Promise<{ text?: string }>;
      };
      const res = await modelsApi.generateContent({
        model: profile.id,
        contents: fullPrompt,
        config,
      });

      const rawText = (res.text || '')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      if (!rawText) {
        throw Object.assign(new Error(`Lookup model ${profile.id} returned empty response.`), { status: 502 });
      }

      const parsed = JSON.parse(rawText) as {
        found?: boolean;
        componentName?: string;
        modelNumber?: string;
        category?: string;
        manufacturer?: string;
        confidence?: number;
        isUncertain?: boolean;
        operatingVoltage?: string;
        currentRating?: string;
        electricalSpecs?: string;
        compatibilityNotes?: string;
        datasheetUrl?: string;
        externalPowerRequired?: boolean;
        estimatedPricePkr?: number;
        visuallySimilarVariants?: string[];
        pinCount?: number;
        pinFunctions?: Array<{ pinName: string; pinFunction: string; voltage: string }>;
        notes?: string;
      };

      const found = Boolean(parsed.found) && Boolean(parsed.componentName && parsed.componentName.trim());
      if (!found) {
        return {
          found: false,
          component: null,
          sources: groundingSources,
          searchGrounded,
          modelUsed: profile.id,
          message:
            parsed.notes?.trim() ||
            `Could not verify exact datasheet specifications for "${query}". Please check the IC markings or enter specifications manually.`,
        };
      }

      const preferredDatasheet =
        safeDatasheetUrl(parsed.datasheetUrl) || groundingSources[0]?.url;

      const [hydrated] = hydrateAndDeduplicateDetections(
        [
          {
            localId: 'lookup-1',
            componentName: parsed.componentName,
            modelNumber: parsed.modelNumber || query,
            matchedCatalogId: parsed.modelNumber || parsed.componentName || query,
            category: parsed.category || categoryHint || 'IC / Logic',
            manufacturer: parsed.manufacturer || 'Generic',
            confidence: Math.max(45, Math.min(98, Math.round(Number(parsed.confidence ?? 82) || 82))),
            isUncertain: Boolean(parsed.isUncertain),
            isUnknown: false,
            operatingVoltage: parsed.operatingVoltage,
            currentRating: parsed.currentRating,
            electricalSpecs: parsed.electricalSpecs,
            compatibilityNotes: parsed.compatibilityNotes,
            datasheetUrl: preferredDatasheet,
            groundingSources,
            visibleMarkings,
            externalPowerRequired: Boolean(parsed.externalPowerRequired),
            estimatedPricePkr: parsed.estimatedPricePkr,
            visuallySimilarVariants: parsed.visuallySimilarVariants,
            pinCount: parsed.pinCount,
            pinFunctions: parsed.pinFunctions,
            notes: parsed.notes,
          },
        ],
        customCatalog
      );

      if (hydrated) {
        hydrated.verificationStatus = searchGrounded ? 'ai-search-grounded' : 'ai-knowledge-verify';
        if (groundingSources.length > 0) {
          hydrated.groundingSources = groundingSources;
        }
      }

      return {
        found: Boolean(hydrated && !hydrated.isUnknown),
        component: hydrated || null,
        sources: groundingSources,
        searchGrounded,
        modelUsed: profile.id,
        message: hydrated
          ? `Retrieved ${searchGrounded ? 'search-grounded' : 'verified knowledge'} specifications for ${hydrated.componentName} (${hydrated.modelNumber}). Please confirm before saving.`
          : `No verified specification matched "${query}".`,
      };
    } catch (err) {
      const classified = classifyGeminiError(err, profile.id);
      lastErr = err;
      lastClassified = classified;
      if (classified.shouldCooldownModel) {
        tracker.markCooldown(profile.id, classified.cooldownMs);
      }
      if (!classified.retryable && !classified.allowFallbackModel) {
        throw err;
      }
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExt);
    }
  }

  if (lastErr instanceof Error && lastClassified) {
    (lastErr as Error & { classified?: ClassifiedAiError }).classified = lastClassified;
  }
  throw lastErr || new Error('Specification lookup failed across available models.');
}

