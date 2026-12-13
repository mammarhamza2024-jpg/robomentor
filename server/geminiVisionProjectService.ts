import { GoogleGenAI, Type } from '@google/genai';
import {
  COMPONENT_DEF_MAP,
  COMPONENT_LIBRARY,
  VirtualComponentType,
} from '../src/lib/virtualLabLibrary';
import {
  CustomComponentRecord,
  safeDatasheetUrl,
  VerificationStatus,
  VisionLanguage,
} from '../src/lib/visionComponentDb';
import {
  assessCartInventory,
  GeneratedScannedProject,
  MissingComponentReport,
  RawAiGeneratedProjectInput,
  ScannedCartItem,
  verifyAndMaterializeProjectSpec,
  VisionProjectGenerationResponse,
} from '../src/lib/visionProjectBuilder';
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

export interface ValidatedProjectCartItemInput {
  id: string;
  catalogId: string;
  name: string;
  modelNumber: string;
  category: string;
  manufacturer: string;
  quantity: number;
  specifications: string;
  pinCount: number;
  pinNames: string[];
  pinFunctions: Array<{ pinName: string; pinFunction: string; voltage: string }>;
  operatingVoltage: string;
  currentRating?: string;
  electricalCharacteristics: string;
  datasheetUrl?: string;
  compatibilityNotes?: string;
  visibleMarkings?: string[];
  verificationStatus?: VerificationStatus;
  isCustomCatalog?: boolean;
  confidence: number;
  estimatedPricePkr: number;
  virtualLabType: VirtualComponentType | null;
  addedAt: string;
}

export function validateProjectGenerationPayload(body: Record<string, unknown>):
  | {
      ok: true;
      cartItems: ScannedCartItem[];
      language: VisionLanguage;
      preferredBoard?: VirtualComponentType;
      goalHint: string;
      customCatalog: CustomComponentRecord[];
    }
  | {
      ok: false;
      error: string;
      statusCode: number;
    } {
  if (!body || !Array.isArray(body.cartItems) || body.cartItems.length === 0) {
    return {
      ok: false,
      error: 'Add at least one scanned or verified component to your cart before generating projects.',
      statusCode: 400,
    };
  }

  if (body.cartItems.length > 35) {
    return {
      ok: false,
      error: 'Component cart exceeds the maximum of 35 distinct entries per request.',
      statusCode: 400,
    };
  }

  const cartItems: ScannedCartItem[] = [];
  for (let i = 0; i < body.cartItems.length; i++) {
    const raw = body.cartItems[i] as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') continue;
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
    if (!name) continue;
    const qty = Math.max(1, Math.min(99, Math.round(Number(raw.quantity ?? 1) || 1)));
    const catalogId = typeof raw.catalogId === 'string' ? raw.catalogId.trim().slice(0, 80) : 'custom';
    const rawLabType = typeof raw.virtualLabType === 'string' ? raw.virtualLabType.trim() : '';
    const virtualLabType =
      rawLabType && rawLabType in COMPONENT_DEF_MAP ? (rawLabType as VirtualComponentType) : null;

    cartItems.push({
      id: typeof raw.id === 'string' ? raw.id.slice(0, 80) : `item-${i + 1}`,
      catalogId,
      name,
      modelNumber: typeof raw.modelNumber === 'string' ? raw.modelNumber.trim().slice(0, 80) : 'Generic',
      category: typeof raw.category === 'string' ? raw.category.trim().slice(0, 60) : 'Hardware',
      manufacturer: typeof raw.manufacturer === 'string' ? raw.manufacturer.trim().slice(0, 80) : 'Generic',
      quantity: qty,
      specifications: typeof raw.specifications === 'string' ? raw.specifications.trim().slice(0, 260) : '',
      pinCount: Math.max(0, Math.min(120, Math.round(Number(raw.pinCount ?? 0) || 0))),
      pinNames: Array.isArray(raw.pinNames)
        ? raw.pinNames.filter((s): s is string => typeof s === 'string').slice(0, 32)
        : [],
      pinFunctions: Array.isArray(raw.pinFunctions)
        ? (raw.pinFunctions as Array<{ pinName: string; pinFunction: string; voltage: string }>).slice(0, 32)
        : [],
      operatingVoltage: typeof raw.operatingVoltage === 'string' ? raw.operatingVoltage.trim().slice(0, 80) : '5V',
      currentRating:
        typeof raw.currentRating === 'string' && raw.currentRating.trim()
          ? raw.currentRating.trim().slice(0, 80)
          : undefined,
      electricalCharacteristics:
        typeof raw.electricalCharacteristics === 'string'
          ? raw.electricalCharacteristics.trim().slice(0, 260)
          : '',
      datasheetUrl: safeDatasheetUrl(raw.datasheetUrl),
      compatibilityNotes:
        typeof raw.compatibilityNotes === 'string' && raw.compatibilityNotes.trim()
          ? raw.compatibilityNotes.trim().slice(0, 240)
          : undefined,
      visibleMarkings: Array.isArray(raw.visibleMarkings)
        ? raw.visibleMarkings.filter((s): s is string => typeof s === 'string').slice(0, 16)
        : undefined,
      verificationStatus:
        typeof raw.verificationStatus === 'string'
          ? (raw.verificationStatus as VerificationStatus)
          : undefined,
      isCustomCatalog: Boolean(raw.isCustomCatalog),
      confidence: Math.max(0, Math.min(100, Math.round(Number(raw.confidence ?? 85) || 85))),
      estimatedPricePkr: Math.max(0, Math.round(Number(raw.estimatedPricePkr ?? 150) || 150)),
      virtualLabType,
      addedAt: typeof raw.addedAt === 'string' ? raw.addedAt : new Date().toISOString(),
    });
  }

  if (cartItems.length === 0) {
    return {
      ok: false,
      error: 'No valid component entries were found in the submitted cart.',
      statusCode: 400,
    };
  }

  const language: VisionLanguage = body.language === 'ur-latn' ? 'ur-latn' : 'en';
  const rawBoard = typeof body.preferredBoard === 'string' ? body.preferredBoard.trim() : '';
  const preferredBoard =
    rawBoard && rawBoard in COMPONENT_DEF_MAP ? (rawBoard as VirtualComponentType) : undefined;
  const goalHint = typeof body.goalHint === 'string' ? body.goalHint.trim().slice(0, 240) : '';
  const customCatalog = Array.isArray(body.customCatalog)
    ? (body.customCatalog as CustomComponentRecord[])
        .filter((c) => Boolean(c && typeof c === 'object' && typeof c.name === 'string'))
        .slice(0, 60)
    : [];

  return {
    ok: true,
    cartItems,
    language,
    preferredBoard,
    goalHint,
    customCatalog,
  };
}

const VISION_PROJECT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    cartSummary: { type: Type.STRING },
    cartReadinessOverview: { type: Type.STRING },
    projects: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          rank: { type: Type.NUMBER },
          readinessStatus: { type: Type.STRING },
          overview: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              description: { type: Type.STRING },
              workingPrinciple: { type: Type.STRING },
              difficulty: { type: Type.STRING },
              learningObjectives: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['name', 'description', 'workingPrinciple', 'difficulty', 'learningObjectives'],
          },
          bom: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                catalogId: { type: Type.STRING },
                name: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                specifications: { type: Type.STRING },
                purpose: { type: Type.STRING },
                estimatedUnitPricePkr: { type: Type.NUMBER },
              },
              required: ['name', 'quantity', 'specifications', 'purpose', 'estimatedUnitPricePkr'],
            },
          },
          missingComponents: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                catalogId: { type: Type.STRING },
                name: { type: Type.STRING },
                quantityNeeded: { type: Type.NUMBER },
                reason: { type: Type.STRING },
                compatibleAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
                estimatedPricePkr: { type: Type.NUMBER },
                criticalForSafety: { type: Type.BOOLEAN },
              },
              required: ['name', 'quantityNeeded', 'reason', 'estimatedPricePkr', 'criticalForSafety'],
            },
          },
          circuitSpec: {
            type: Type.OBJECT,
            properties: {
              controllerType: { type: Type.STRING },
              components: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    type: { type: Type.STRING },
                    label: { type: Type.STRING },
                    color: { type: Type.STRING },
                    modelNumber: { type: Type.STRING },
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
                  required: ['id', 'type', 'label'],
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
            },
            required: ['controllerType', 'components', 'wires'],
          },
          arduinoCode: {
            type: Type.OBJECT,
            properties: {
              filename: { type: Type.STRING },
              code: { type: Type.STRING },
              beginnerExplanation: { type: Type.STRING },
              librariesRequired: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['filename', 'code', 'beginnerExplanation', 'librariesRequired'],
          },
          assemblyGuide: { type: Type.ARRAY, items: { type: Type.STRING } },
          troubleshooting: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                issue: { type: Type.STRING },
                cause: { type: Type.STRING },
                solution: { type: Type.STRING },
              },
              required: ['issue', 'cause', 'solution'],
            },
          },
        },
        required: [
          'id',
          'rank',
          'readinessStatus',
          'overview',
          'bom',
          'missingComponents',
          'circuitSpec',
          'arduinoCode',
          'assemblyGuide',
          'troubleshooting',
        ],
      },
    },
  },
  required: ['cartSummary', 'cartReadinessOverview', 'projects'],
};

function buildVirtualLabPinReference(): string {
  return COMPONENT_LIBRARY.filter((d) => d.type !== 'custom-module')
    .map((def) => {
      const pins = def.pins.map((p) => p.id).join(', ');
      return `- ${def.type} (${def.operatingVoltage}V): [${pins}]`;
    })
    .join('\n');
}

function buildProjectGenerationSystemInstruction(language: VisionLanguage): string {
  return [
    'You are RoboMentor.Ai Smart Project Builder — a senior Embedded Systems Engineer, Robotics Architect, and Electronics Educator.',
    'Given a physical hardware Component Cart scanned by the user (which may include built-in components OR ANY universal electronic module such as BME280, VL53L0X, TP4056, A4988, SX1278 LoRa, MOSFETs, NE555, etc.), synthesize 2 to 3 practical, electrically safe robotics/electronics projects ranked by readiness.',
    '',
    'CRITICAL ENGINEERING & ELECTRICAL SAFETY RULES:',
    '1. NEVER generate an electrically unsafe circuit:',
    '   - Every LED MUST have a series 220Ω resistor (type: "resistor-220", pin "P1" to GPIO, "P2" to LED "A", LED "K" to GND). NEVER wire an LED directly to a 3.3V or 5V GPIO pin.',
    '   - Every DC motor MUST go through an H-Bridge driver ("l298n-driver") and external "battery-pack" with Common GND. NEVER wire a DC motor directly to MCU GPIO pins.',
    '   - Every 3.3V MCU ("esp32-devkit", "esp32-cam", "raspberry-pi") MUST protect 5V ECHO/outputs via series/divider resistor ("resistor-10k") and connect 3.3V peripherals strictly to "3V3".',
    '   - Every powered module MUST connect its ground pin to MCU/Breadboard Common GND.',
    '   - Respect universal module operating voltage: if a universal cart item states 3.3V only, power it from 3.3V (NOT 5V) or note level shifting.',
    '2. READINESS RANKING:',
    '   - Rank 1 (readinessStatus="ready" if all electrical & safety parts exist in cart, otherwise "missing-parts"): Design the best complete project buildable IMMEDIATELY with the exact components in the user cart (including universal scanned modules).',
    '   - Ranks 2–3: Design awesome upgrade / expansion projects and accurately list ONLY the extra needed items inside missingComponents with PKR cost estimates and compatible alternatives.',
    '3. UNIVERSAL + BUILT-IN VIRTUAL LAB COMPONENT & PIN ACCURACY (CRITICAL):',
    '   - For built-in parts, use ONLY these exact types and pin IDs:',
    buildVirtualLabPinReference(),
    '   - For ANY universal scanned component NOT in the built-in list above (sensors, drivers, ICs, power boards, wireless modules), set `type: "custom-module"` AND populate `customSpec` (`modelNumber`, `category`, `operatingVoltage`: 3.3 or 5, `maxCurrentMa`, `packageStyle`: "breakout"|"ic"|"sensor"|"driver"|"power"|"discrete", `pins`: array of {id, label, role, voltage}) matching the verified pins from the user cart!',
    '   - Every wire in `circuitSpec.wires` MUST reference exact pin IDs present on that built-in type or in `customSpec.pins`.',
    '4. CODE QUALITY:',
    '   - Output complete, compilable Arduino C++ (.ino) code whose pin numbers match circuitSpec.wires 1-to-1.',
    language === 'ur-latn'
      ? '   - Write descriptions, workingPrinciple, beginnerExplanation, assemblyGuide, troubleshooting, and code comments in clear, beginner-friendly Roman Urdu (keeping pin symbols like D13, VCC, GND intact).'
      : '   - Write descriptions, workingPrinciple, beginnerExplanation, assemblyGuide, troubleshooting, and clear educational inline code comments in beginner-friendly English.',
    '5. CURRENCY: Estimate realistic Pakistani Rupee (PKR) component prices in estimatedUnitPricePkr / estimatedPricePkr.',
  ].join('\n');
}

export async function generateProjectsFromCartWithFallback(params: {
  ai: GoogleGenAI;
  cartItems: ScannedCartItem[];
  language: VisionLanguage;
  preferredBoard?: VirtualComponentType;
  goalHint?: string;
  customCatalog?: CustomComponentRecord[];
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<VisionProjectGenerationResponse> {
  const {
    ai,
    cartItems,
    language,
    preferredBoard,
    goalHint,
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

  const assessment = assessCartInventory(cartItems);
  const systemInstruction = buildProjectGenerationSystemInstruction(language);

  const inventoryPrompt = [
    'USER SCANNED COMPONENT CART:',
    ...cartItems.map((item, idx) => {
      const pinList =
        item.pinFunctions && item.pinFunctions.length > 0
          ? item.pinFunctions.map((p) => `${p.pinName}(${p.voltage})`).join(', ')
          : item.pinNames?.join(', ') || 'Verify pins';
      return `${idx + 1}. ${item.name} (${item.modelNumber}) × ${item.quantity} | catalogId=${item.catalogId} | virtualLabType=${item.virtualLabType || 'custom-module'} | category=${item.category} | voltage=${item.operatingVoltage}${item.currentRating ? ` | current=${item.currentRating}` : ''} | specs=${item.specifications}${item.compatibilityNotes ? ` | compatibility=${item.compatibilityNotes}` : ''} | pins=[${pinList}]`;
    }),
    '',
    preferredBoard ? `Preferred controller if board is needed: ${preferredBoard}` : '',
    goalHint ? `User project preference: ${goalHint}` : '',
    assessment.missingEssentials.length > 0
      ? `Pre-detected cart gaps:\n${assessment.missingEssentials
          .map((m) => `- ${m.name} (x${m.quantityNeeded}): ${m.reason}`)
          .join('\n')}`
      : 'Cart has no critical electrical safety gaps for basic builds.',
    '',
    'Generate 2 to 3 complete projects ranked with the most buildable project first. Ensure Rank 1 uses every compatible item in the cart cleanly and safely (using custom-module with accurate customSpec.pins for any component not in the built-in 33-part list).',
  ]
    .filter(Boolean)
    .join('\n');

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
        timeoutReason = `Project model ${profile.id} first-chunk timed out after ${effectiveFirstChunkMs}ms`;
        controller.abort(new Error(timeoutReason));
      }
    }, effectiveFirstChunkMs);

    const attemptTimer = setTimeout(() => {
      timeoutReason = `Project model ${profile.id} timed out after ${attemptTimeoutMs}ms`;
      controller.abort(new Error(timeoutReason));
    }, attemptTimeoutMs);

    try {
      const config: Record<string, unknown> = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: VISION_PROJECT_RESPONSE_SCHEMA,
        abortSignal: controller.signal,
      };
      if (profile.supportsThinkingLevel && profile.defaultThinkingLevel) {
        config.thinkingConfig = { thinkingLevel: profile.defaultThinkingLevel };
      }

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
          contents: inventoryPrompt,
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
          contents: inventoryPrompt,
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
        throw Object.assign(new Error(`Project generator model ${profile.id} returned an empty response.`), {
          status: 502,
        });
      }

      let parsed: {
        cartSummary?: string;
        cartReadinessOverview?: string;
        projects?: RawAiGeneratedProjectInput[];
      };
      try {
        parsed = JSON.parse(rawText);
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : 'Invalid JSON';
        throw Object.assign(new Error(`Project generator ${profile.id} returned malformed JSON (${msg}).`), {
          status: 502,
        });
      }

      const rawProjects = Array.isArray(parsed.projects) ? parsed.projects : [];
      if (rawProjects.length === 0) {
        throw Object.assign(new Error(`Project generator ${profile.id} returned zero project options.`), {
          status: 502,
        });
      }

      const materialized: GeneratedScannedProject[] = rawProjects
        .slice(0, 4)
        .map((rawProj, idx) =>
          verifyAndMaterializeProjectSpec({
            raw: rawProj,
            index: idx,
            cart: cartItems,
            language,
            preferredBoard,
          })
        )
        .sort((a, b) => {
          if (a.readinessStatus !== b.readinessStatus) {
            return a.readinessStatus === 'ready' ? -1 : 1;
          }
          if (b.readinessScore !== a.readinessScore) {
            return b.readinessScore - a.readinessScore;
          }
          return a.rank - b.rank;
        });

      const cartMissingRecommendations: MissingComponentReport[] = [...assessment.missingEssentials];

      return {
        cartSummary:
          typeof parsed.cartSummary === 'string' && parsed.cartSummary.trim()
            ? parsed.cartSummary.trim()
            : `${cartItems.length} component types (${assessment.totalUnits} total parts) analyzed.`,
        cartReadinessOverview:
          typeof parsed.cartReadinessOverview === 'string' && parsed.cartReadinessOverview.trim()
            ? parsed.cartReadinessOverview.trim()
            : assessment.readyNote,
        cartMissingRecommendations,
        projects: materialized,
        modelUsed: profile.id,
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
        `[GeminiVisionProject] ${profile.id} attempt ${attemptsExecuted + 1}/${fallbackConfig.maxAttempts} incomplete (${classified.code} in ${durationMs}ms); ${switchingModelNow ? `switching to ${nextProfile.id}` : 'retrying'}.`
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
  throw lastError || new Error('AI project generation failed across available models.');
}
