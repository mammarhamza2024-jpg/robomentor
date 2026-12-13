import {
  Content,
  FunctionCall,
  FunctionDeclaration,
  GoogleGenAI,
  Part,
  ThinkingLevel,
} from '@google/genai';

export type AiErrorCode =
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'RATE_LIMIT'
  | 'MODEL_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'REQUEST_TIMEOUT'
  | 'BAD_REQUEST'
  | 'SERVER_ERROR'
  | 'CANCELLED';

export interface ClassifiedAiError {
  code: AiErrorCode;
  statusCode: number;
  retryable: boolean;
  allowFallbackModel: boolean;
  shouldCooldownModel: boolean;
  cooldownMs: number;
  userMessage: string;
  rawMessage: string;
  modelName?: string;
}

export interface GeminiModelProfile {
  id: string;
  tier: 'primary' | 'secondary';
  supportsThinkingLevel: boolean;
  defaultThinkingLevel?: ThinkingLevel;
  supportsFunctionCalling: boolean;
  supportsSystemInstruction: boolean;
  supportsStreaming: boolean;
  requiresPaidKey: boolean;
  firstChunkTimeoutMs: number;
  totalTimeoutMs: number;
}

/**
 * Supported, non-deprecated @google/genai models validated for free-tier & full-stack usage.
 * Paid-only models (gemini-4-neon, gemini-4-carbon, gemini-4-argon) are intentionally excluded
 * from automatic fallback unless explicitly authorized by the paid key flow.
 */
export const SUPPORTED_GEMINI_MODELS: Record<string, GeminiModelProfile> = {
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    tier: 'primary',
    supportsThinkingLevel: true,
    defaultThinkingLevel: ThinkingLevel.LOW,
    supportsFunctionCalling: true,
    supportsSystemInstruction: true,
    supportsStreaming: true,
    requiresPaidKey: false,
    firstChunkTimeoutMs: 22_000,
    totalTimeoutMs: 65_000,
  },
  'gemini-3.5-flash-lite': {
    id: 'gemini-3.5-flash-lite',
    tier: 'secondary',
    supportsThinkingLevel: false,
    supportsFunctionCalling: true,
    supportsSystemInstruction: true,
    supportsStreaming: true,
    requiresPaidKey: false,
    firstChunkTimeoutMs: 18_000,
    totalTimeoutMs: 60_000,
  },
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    tier: 'secondary',
    supportsThinkingLevel: false,
    supportsFunctionCalling: true,
    supportsSystemInstruction: true,
    supportsStreaming: true,
    requiresPaidKey: false,
    firstChunkTimeoutMs: 18_000,
    totalTimeoutMs: 60_000,
  },
};

export interface FallbackConfig {
  primaryModel: string;
  fallbackModels: string[];
  maxAttempts: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
}

export function getFallbackConfig(): FallbackConfig {
  const envPrimary = (process.env.GEMINI_PRIMARY_MODEL || '').trim();
  const envFallbacks = (process.env.GEMINI_FALLBACK_MODELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const primaryModel = envPrimary || 'gemini-4-hydrogen';
  const fallbackModels =
    envFallbacks.length > 0 ? envFallbacks : ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

  return {
    primaryModel,
    fallbackModels,
    maxAttempts: 4,
    baseBackoffMs: 700,
    maxBackoffMs: 3600,
  };
}

export function isApiKeyConfigured(apiKey = process.env.GEMINI_API_KEY): boolean {
  if (!apiKey) return false;
  const trimmed = apiKey.trim();
  if (!trimmed || trimmed === 'MY_GEMINI_API_KEY' || trimmed.length < 10) {
    return false;
  }
  return true;
}

export function createGeminiClient(apiKeyOverride?: string): GoogleGenAI {
  const apiKey = (apiKeyOverride ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!isApiKeyConfigured(apiKey)) {
    const err = new Error('GEMINI_API_KEY is missing or unconfigured.');
    (err as Error & { aiCode?: AiErrorCode }).aiCode = 'INVALID_API_KEY';
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function extractRawErrorMessage(err: unknown): string {
  let message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err);

  for (let depth = 0; depth < 3; depth++) {
    const trimmed = message.trim();
    const jsonStart = trimmed.indexOf('{');
    const jsonEnd = trimmed.lastIndexOf('}');
    if (jsonStart < 0 || jsonEnd <= jsonStart) break;
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1)) as {
        message?: string;
        error?: { message?: string; status?: string; code?: number };
      };
      const inner = parsed?.error?.message || parsed?.message;
      if (typeof inner === 'string' && inner.trim()) {
        message = inner.trim();
      } else {
        break;
      }
    } catch {
      const match = trimmed.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/);
      if (match?.[1]) {
        try {
          message = JSON.parse(`"${match[1]}"`);
        } catch {
          message = match[1];
        }
      }
      break;
    }
  }
  return message;
}

export function classifyGeminiError(
  err: unknown,
  modelName?: string
): ClassifiedAiError {
  const forcedCode = (err as { aiCode?: AiErrorCode } | null)?.aiCode;
  const statusFromErr = Number(
    (err as { status?: number; statusCode?: number; code?: number } | null)
      ?.status ??
      (err as { statusCode?: number } | null)?.statusCode ??
      0
  );
  const fullText = err instanceof Error ? err.message : String(err);
  const rawMessage = extractRawErrorMessage(err);
  const lower = `${fullText} ${rawMessage}`.toLowerCase();

  if (forcedCode === 'CANCELLED' || lower.includes('client disconnected')) {
    return {
      code: 'CANCELLED',
      statusCode: 499,
      retryable: false,
      allowFallbackModel: false,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage: 'Request cancelled.',
      rawMessage,
      modelName,
    };
  }

  if (
    forcedCode === 'INVALID_API_KEY' ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key is missing') ||
    lower.includes('gemini_api_key is missing') ||
    lower.includes('gemini_api_key is not configured') ||
    lower.includes('permission_denied') ||
    lower.includes('access_token_scope_insufficient') ||
    statusFromErr === 401 ||
    statusFromErr === 403
  ) {
    return {
      code: 'INVALID_API_KEY',
      statusCode: statusFromErr || 401,
      retryable: false,
      allowFallbackModel: false,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage:
        'Invalid or unauthorized Gemini API key. Verify GEMINI_API_KEY in Settings > Secrets.',
      rawMessage,
      modelName,
    };
  }

  const is429 =
    statusFromErr === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests');

  const hasZeroQuotaLimit = /limit:\s*0\b/.test(lower);
  const cleanLowerNoUrls = lower.replace(/https?:\/\/\S+/g, ' ');

  const isHardOrDailyQuota =
    forcedCode === 'QUOTA_EXCEEDED' ||
    (is429 &&
      (hasZeroQuotaLimit ||
        cleanLowerNoUrls.includes('per day') ||
        cleanLowerNoUrls.includes('perday') ||
        cleanLowerNoUrls.includes('requests per day') ||
        cleanLowerNoUrls.includes('daily') ||
        /retry in \d+h/.test(cleanLowerNoUrls) ||
        (cleanLowerNoUrls.includes('billing') &&
          !cleanLowerNoUrls.includes('per minute') &&
          !cleanLowerNoUrls.includes('perminute'))));

  const isPerMinuteRateLimit =
    forcedCode === 'RATE_LIMIT' ||
    (is429 &&
      !isHardOrDailyQuota &&
      (cleanLowerNoUrls.includes('perminute') ||
        cleanLowerNoUrls.includes('per_minute') ||
        cleanLowerNoUrls.includes('per minute') ||
        cleanLowerNoUrls.includes('too many requests') ||
        /\brate limit(?:s)?(?: exceeded| reached)?\b/.test(cleanLowerNoUrls) ||
        /retry in \d+(?:\.\d+)?s\b/.test(cleanLowerNoUrls)));

  if (isPerMinuteRateLimit) {
    return {
      code: 'RATE_LIMIT',
      statusCode: 429,
      retryable: true,
      allowFallbackModel: true,
      shouldCooldownModel: true,
      cooldownMs: 25_000,
      userMessage:
        'Gemini API rate limit reached across active models. Please wait a few seconds before sending another request.',
      rawMessage,
      modelName,
    };
  }

  if (
    isHardOrDailyQuota ||
    (is429 &&
      (cleanLowerNoUrls.includes('quota') ||
        cleanLowerNoUrls.includes('billing') ||
        cleanLowerNoUrls.includes('free_tier') ||
        cleanLowerNoUrls.includes('exceeded your current')))
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      statusCode: 429,
      retryable: false,
      allowFallbackModel: true,
      shouldCooldownModel: true,
      cooldownMs: 300_000,
      userMessage:
        'Gemini API quota exceeded for the active models/key. Check your quota or billing settings in Settings > Secrets and try again.',
      rawMessage,
      modelName,
    };
  }

  if (is429) {
    return {
      code: 'RATE_LIMIT',
      statusCode: 429,
      retryable: true,
      allowFallbackModel: true,
      shouldCooldownModel: true,
      cooldownMs: 25_000,
      userMessage:
        'Gemini API rate limit reached across active models. Please wait a few seconds before sending another request.',
      rawMessage,
      modelName,
    };
  }

  if (
    forcedCode === 'REQUEST_TIMEOUT' ||
    statusFromErr === 504 ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('etimedout') ||
    lower.includes('deadline_exceeded') ||
    (lower.includes('abort') && !lower.includes('client disconnected'))
  ) {
    return {
      code: 'REQUEST_TIMEOUT',
      statusCode: 504,
      retryable: true,
      allowFallbackModel: true,
      shouldCooldownModel: true,
      cooldownMs: 30_000,
      userMessage:
        'The AI request timed out waiting for Gemini to respond. Please retry or shorten the prompt.',
      rawMessage,
      modelName,
    };
  }

  if (
    forcedCode === 'NETWORK_ERROR' ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('eai_again') ||
    lower.includes('socket hang up') ||
    lower.includes('network error')
  ) {
    return {
      code: 'NETWORK_ERROR',
      statusCode: 502,
      retryable: true,
      allowFallbackModel: true,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage:
        'Network error communicating with the Gemini API endpoint. Check connectivity and retry.',
      rawMessage,
      modelName,
    };
  }

  if (
    statusFromErr === 404 ||
    lower.includes('not_found') ||
    lower.includes('is not found for api version') ||
    lower.includes('not supported for generatecontent') ||
    lower.includes('unsupported model')
  ) {
    return {
      code: 'MODEL_UNAVAILABLE',
      statusCode: 404,
      retryable: false,
      allowFallbackModel: true,
      shouldCooldownModel: true,
      cooldownMs: 300_000,
      userMessage: `The requested Gemini model${modelName ? ` (${modelName})` : ''} is unavailable or unsupported.`,
      rawMessage,
      modelName,
    };
  }

  if (
    statusFromErr === 503 ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('capacity')
  ) {
    return {
      code: 'MODEL_UNAVAILABLE',
      statusCode: 503,
      retryable: true,
      allowFallbackModel: true,
      shouldCooldownModel: true,
      cooldownMs: 45_000,
      userMessage:
        'Gemini models are temporarily unavailable due to upstream capacity limits. Please retry in a few seconds.',
      rawMessage,
      modelName,
    };
  }

  if (
    statusFromErr === 400 ||
    lower.includes('invalid_argument') ||
    lower.includes('invalid argument')
  ) {
    return {
      code: 'BAD_REQUEST',
      statusCode: 400,
      retryable: false,
      allowFallbackModel: false,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage: `Request could not be processed by Gemini: ${rawMessage}`,
      rawMessage,
      modelName,
    };
  }

  if (
    statusFromErr === 500 ||
    statusFromErr === 502 ||
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('internal')
  ) {
    return {
      code: 'SERVER_ERROR',
      statusCode: statusFromErr || 500,
      retryable: true,
      allowFallbackModel: true,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage: `Gemini server returned an upstream error (${rawMessage || 'Internal error'}). Please retry shortly.`,
      rawMessage,
      modelName,
    };
  }

  return {
    code: 'SERVER_ERROR',
    statusCode: statusFromErr || 500,
    retryable: false,
    allowFallbackModel: false,
    shouldCooldownModel: false,
    cooldownMs: 0,
    userMessage: rawMessage || 'Unexpected error communicating with Gemini API.',
    rawMessage,
    modelName,
  };
}

/**
 * Tracks per-model cooldowns so unhealthy/throttled models are skipped in favor
 * of healthy supported fallback models without losing context.
 */
export class ModelAvailabilityTracker {
  private cooldownUntil = new Map<string, number>();

  isCoolingDown(modelId: string, now = Date.now()): boolean {
    const until = this.cooldownUntil.get(modelId) || 0;
    return now < until;
  }

  markCooldown(modelId: string, durationMs: number, now = Date.now()): void {
    if (durationMs <= 0) return;
    this.cooldownUntil.set(modelId, now + durationMs);
  }

  clearCooldown(modelId: string): void {
    this.cooldownUntil.delete(modelId);
  }

  reset(): void {
    this.cooldownUntil.clear();
  }

  /**
   * Builds an ordered sequence of supported candidate models for an execution cycle.
   * Healthy models are prioritized before cooling-down models, while preserving
   * bounded retry attempts across primary and fallback models.
   */
  buildAttemptPlan(config: FallbackConfig, now = Date.now()): GeminiModelProfile[] {
    const uniqueIds: string[] = [];
    for (const id of [config.primaryModel, ...config.fallbackModels]) {
      if (id && SUPPORTED_GEMINI_MODELS[id] && !uniqueIds.includes(id)) {
        uniqueIds.push(id);
      }
    }
    if (uniqueIds.length === 0) {
      return [];
    }

    const healthy = uniqueIds.filter((id) => !this.isCoolingDown(id, now));
    const cooling = uniqueIds
      .filter((id) => this.isCoolingDown(id, now))
      .sort((a, b) => (this.cooldownUntil.get(a) || 0) - (this.cooldownUntil.get(b) || 0));
    const orderedIds = [...healthy, ...cooling];

    const plan: GeminiModelProfile[] = [];
    for (let i = 0; i < config.maxAttempts; i++) {
      const chosenId = orderedIds[i % orderedIds.length];
      plan.push(SUPPORTED_GEMINI_MODELS[chosenId]);
    }
    return plan;
  }
}

export const sharedModelTracker = new ModelAvailabilityTracker();

export function sanitizeConversationTurns(
  turns: Array<{ role: 'user' | 'model'; parts: Part[] }>
): Content[] {
  const cleaned: Content[] = [];
  for (const turn of turns) {
    const validParts = turn.parts.filter((p) => {
      if ('text' in p && typeof p.text === 'string') {
        return p.text.trim().length > 0;
      }
      if ('inlineData' in p && p.inlineData?.data) {
        return true;
      }
      if ('functionCall' in p || 'functionResponse' in p) {
        return true;
      }
      return false;
    });
    if (validParts.length === 0) continue;

    // Skip previously failed warning cards injected into chat history
    if (
      turn.role === 'model' &&
      validParts.length === 1 &&
      'text' in validParts[0] &&
      typeof validParts[0].text === 'string' &&
      validParts[0].text.includes('**Request failed:**')
    ) {
      continue;
    }

    // Merge consecutive same-role turns so Gemini never receives malformed adjacent user turns
    const prev = cleaned[cleaned.length - 1];
    if (prev && prev.role === turn.role && prev.parts) {
      prev.parts.push(...validParts);
    } else {
      cleaned.push({
        role: turn.role,
        parts: [...validParts],
      });
    }
  }
  return cleaned;
}

export function buildModelRequestConfig(params: {
  profile: GeminiModelProfile;
  systemInstruction: string;
  includeTools: boolean;
  tools: FunctionDeclaration[];
  abortSignal?: AbortSignal;
}) {
  const { profile, systemInstruction, includeTools, tools, abortSignal } = params;
  const config: Record<string, unknown> = {};

  if (profile.supportsSystemInstruction && systemInstruction.trim()) {
    config.systemInstruction = systemInstruction;
  }
  if (abortSignal) {
    config.abortSignal = abortSignal;
  }
  if (profile.supportsThinkingLevel && profile.defaultThinkingLevel) {
    config.thinkingConfig = { thinkingLevel: profile.defaultThinkingLevel };
  }
  if (includeTools && profile.supportsFunctionCalling && tools.length > 0) {
    config.tools = [{ functionDeclarations: tools }];
  }
  return config;
}

export interface StreamStepParams {
  ai: GoogleGenAI;
  contents: Content[];
  systemInstruction: string;
  includeTools: boolean;
  tools: FunctionDeclaration[];
  isClientDisconnected: () => boolean;
  onActiveControllerChange: (controller: AbortController | null) => void;
  onTextChunk: (text: string) => void;
  totalBudgetMs?: number;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}

export interface StreamStepResult {
  modelUsed: string;
  modelParts: Part[];
  stepFunctionCalls: FunctionCall[];
  emittedTextInStep: boolean;
}

export interface AttemptFailureTrace {
  attempt: number;
  model: string;
  code: AiErrorCode;
  statusCode: number;
  durationMs: number;
  detail: string;
}

function sanitizeTraceDetail(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .slice(0, 600);
}

function summarizeFinalFailure(
  lastClassified: ClassifiedAiError,
  attemptTrace: AttemptFailureTrace[]
): ClassifiedAiError {
  if (attemptTrace.length <= 1) return lastClassified;
  const quotaModels = Array.from(
    new Set(attemptTrace.filter((a) => a.code === 'QUOTA_EXCEEDED').map((a) => a.model))
  );
  const nonQuotaLast = attemptTrace[attemptTrace.length - 1];
  if (
    quotaModels.length > 0 &&
    nonQuotaLast &&
    nonQuotaLast.code !== 'QUOTA_EXCEEDED'
  ) {
    const reasonText =
      nonQuotaLast.code === 'REQUEST_TIMEOUT'
        ? 'timed out waiting for a response'
        : nonQuotaLast.code === 'RATE_LIMIT'
        ? 'reached its per-minute rate limit'
        : 'is temporarily unavailable due to upstream capacity limits';
    return {
      ...lastClassified,
      userMessage: `Primary model (${quotaModels.join(', ')}) reached its quota limit and fallback model (${nonQuotaLast.model}) ${reasonText}. Please retry in a few seconds or update your API key tier in Settings > Secrets.`,
    };
  }
  return lastClassified;
}

export async function executeStreamingStepWithFallback(
  params: StreamStepParams
): Promise<StreamStepResult> {
  const {
    ai,
    contents,
    systemInstruction,
    includeTools,
    tools,
    isClientDisconnected,
    onActiveControllerChange,
    onTextChunk,
    totalBudgetMs = 75_000,
    fallbackConfig = getFallbackConfig(),
    tracker = sharedModelTracker,
    sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    logger = console,
  } = params;

  const overallStartMs = Date.now();
  const initialPlan = tracker.buildAttemptPlan(fallbackConfig);
  if (initialPlan.length === 0) {
    const err = new Error(
      `No supported Gemini models configured (requested: ${fallbackConfig.primaryModel}).`
    );
    (err as Error & { classified?: ClassifiedAiError }).classified = {
      code: 'MODEL_UNAVAILABLE',
      statusCode: 404,
      retryable: false,
      allowFallbackModel: false,
      shouldCooldownModel: false,
      cooldownMs: 0,
      userMessage:
        'No supported Gemini AI models are configured on the server.',
      rawMessage: err.message,
    };
    throw err;
  }

  // Deduplicated ordered candidate profiles (healthy first, then cooling-down)
  const candidateProfiles: GeminiModelProfile[] = [];
  for (const p of initialPlan) {
    if (!candidateProfiles.some((existing) => existing.id === p.id)) {
      candidateProfiles.push(p);
    }
  }

  let lastClassified: ClassifiedAiError | null = null;
  let lastError: unknown = null;
  const nonRetryableModels = new Set<string>();
  const attemptTrace: AttemptFailureTrace[] = [];
  let cursor = 0;

  for (let attemptsExecuted = 0; attemptsExecuted < fallbackConfig.maxAttempts; attemptsExecuted++) {
    if (isClientDisconnected()) {
      const cancelErr = new Error('Client disconnected');
      (cancelErr as Error & { aiCode?: AiErrorCode }).aiCode = 'CANCELLED';
      throw cancelErr;
    }

    const elapsedMs = Date.now() - overallStartMs;
    const remainingBudgetMs = totalBudgetMs - elapsedMs;
    const minRetryBudgetMs = Math.min(8_000, Math.min(...candidateProfiles.map((p) => p.firstChunkTimeoutMs)));
    if (attemptsExecuted > 0 && remainingBudgetMs < minRetryBudgetMs) {
      break;
    }

    const viableCandidates = candidateProfiles.filter((p) => !nonRetryableModels.has(p.id));
    if (viableCandidates.length === 0) {
      break;
    }

    const profile = viableCandidates[cursor % viableCandidates.length];
    cursor++;
    const attemptStart = Date.now();
    const effectiveTotalMs = Math.min(
      profile.totalTimeoutMs,
      Math.max(profile.firstChunkTimeoutMs, remainingBudgetMs)
    );
    const effectiveFirstChunkMs = Math.min(profile.firstChunkTimeoutMs, effectiveTotalMs);

    let emittedInAttempt = false;
    const modelParts: Part[] = [];
    const stepFunctionCalls: FunctionCall[] = [];
    let emittedTextInStep = false;

    const controller = new AbortController();
    onActiveControllerChange(controller);
    let timeoutReason: string | null = null;

    const firstChunkTimer = setTimeout(() => {
      if (!emittedInAttempt) {
        timeoutReason = `Model ${profile.id} first-chunk timed out after ${effectiveFirstChunkMs}ms`;
        controller.abort(new Error(timeoutReason));
      }
    }, effectiveFirstChunkMs);

    const totalTimer = setTimeout(() => {
      timeoutReason = `Model ${profile.id} total request timed out after ${effectiveTotalMs}ms`;
      controller.abort(new Error(timeoutReason));
    }, effectiveTotalMs);

    try {
      const config = buildModelRequestConfig({
        profile,
        systemInstruction,
        includeTools,
        tools,
        abortSignal: controller.signal,
      });

      const stream = await ai.models.generateContentStream({
        model: profile.id,
        contents,
        config,
      });

      for await (const chunk of stream) {
        clearTimeout(firstChunkTimer);

        const candidateParts = chunk.candidates?.[0]?.content?.parts;
        if (candidateParts && candidateParts.length > 0) {
          modelParts.push(...candidateParts);
          emittedInAttempt = true;
        }
        if (chunk.functionCalls && chunk.functionCalls.length > 0) {
          stepFunctionCalls.push(...chunk.functionCalls);
          emittedInAttempt = true;
        }
        const chunkText = chunk.text;
        if (chunkText) {
          onTextChunk(chunkText);
          emittedInAttempt = true;
          emittedTextInStep = true;
        }
      }

      clearTimeout(firstChunkTimer);
      clearTimeout(totalTimer);
      tracker.clearCooldown(profile.id);

      return {
        modelUsed: profile.id,
        modelParts,
        stepFunctionCalls,
        emittedTextInStep,
      };
    } catch (err) {
      clearTimeout(firstChunkTimer);
      clearTimeout(totalTimer);
      onActiveControllerChange(null);

      if (isClientDisconnected()) {
        throw err;
      }

      const effectiveErr =
        timeoutReason && !isClientDisconnected()
          ? Object.assign(new Error(timeoutReason), { aiCode: 'REQUEST_TIMEOUT' as AiErrorCode })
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
        detail: sanitizeTraceDetail(classified.rawMessage),
      });

      if (classified.shouldCooldownModel) {
        tracker.markCooldown(profile.id, classified.cooldownMs);
      }
      // Do not retry the exact same stalled model again within the same request cycle after a timeout
      if (!classified.retryable || classified.code === 'REQUEST_TIMEOUT') {
        nonRetryableModels.add(profile.id);
      }

      const remainingViable = candidateProfiles.filter((p) => !nonRetryableModels.has(p.id));
      const budgetRemainingAfterAttempt = totalBudgetMs - (Date.now() - overallStartMs);
      const hasBudgetLeft =
        attemptsExecuted + 1 < fallbackConfig.maxAttempts &&
        budgetRemainingAfterAttempt >= minRetryBudgetMs;

      // If partial output already streamed, or error forbids fallback, or no viable attempts remain: fail cleanly
      if (
        emittedInAttempt ||
        (!classified.retryable && !classified.allowFallbackModel) ||
        remainingViable.length === 0 ||
        !hasBudgetLeft
      ) {
        const finalClassified = summarizeFinalFailure(classified, attemptTrace);
        if (effectiveErr instanceof Error) {
          (
            effectiveErr as Error & {
              classified?: ClassifiedAiError;
              attemptTrace?: AttemptFailureTrace[];
            }
          ).classified = finalClassified;
          (
            effectiveErr as Error & {
              attemptTrace?: AttemptFailureTrace[];
            }
          ).attemptTrace = attemptTrace;
        }
        throw effectiveErr;
      }

      // Reset cursor when removing a non-retryable or timed-out model so remaining viable models stay balanced
      if (!classified.retryable || classified.code === 'REQUEST_TIMEOUT') {
        cursor = 0;
      }

      const nextProfile = remainingViable[cursor % remainingViable.length];
      const switchingModelNow = nextProfile && nextProfile.id !== profile.id;

      logger.info(
        `[GeminiService] ${profile.id} attempt ${attemptsExecuted + 1}/${fallbackConfig.maxAttempts} incomplete (${classified.code} in ${durationMs}ms); ${switchingModelNow ? `switching to ${nextProfile.id}` : 'retrying'}.`
      );

      const jitter = Math.floor(Math.random() * 200);
      const backoffMs =
        switchingModelNow && (!classified.retryable || classified.code === 'REQUEST_TIMEOUT')
          ? 150
          : Math.min(
              fallbackConfig.maxBackoffMs,
              Math.round(fallbackConfig.baseBackoffMs * Math.pow(1.65, attemptsExecuted))
            ) + jitter;

      await sleepFn(backoffMs);
    } finally {
      clearTimeout(firstChunkTimer);
      clearTimeout(totalTimer);
      onActiveControllerChange(null);
    }
  }

  if (lastError instanceof Error && lastClassified) {
    (
      lastError as Error & {
        classified?: ClassifiedAiError;
        attemptTrace?: AttemptFailureTrace[];
      }
    ).classified = summarizeFinalFailure(lastClassified, attemptTrace);
    (
      lastError as Error & {
        attemptTrace?: AttemptFailureTrace[];
      }
    ).attemptTrace = attemptTrace;
  }
  throw lastError || new Error('All Gemini fallback attempts exhausted.');
}
