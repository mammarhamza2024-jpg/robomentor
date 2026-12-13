import { GoogleGenAI, Type } from '@google/genai';
import { ProjectContext } from '../src/types/workspace';
import {
  AiRepairOverlay,
  buildCircuitNetlistSummary,
  buildVerifiedRepairPlan,
  CircuitRepairPlan,
  classifyProjectComponents,
} from '../src/lib/circuitRepairEngine';
import {
  CircuitIssue,
  runCircuitDiagnostics,
} from '../src/lib/virtualLabEngine';
import {
  COMPONENT_DEF_MAP,
  COMPONENT_LIBRARY,
  PlacedComponent,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualWire,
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

export type CircuitRepairRequestMode = 'auto_fix' | 'explain_error';

export interface CircuitErrorExplanation {
  whatIsWrong: string;
  electricalRisk: string;
  whyItMatters: string;
  howToFix: string;
}

export interface AutoFixServiceResponse {
  mode: 'auto_fix';
  plan: CircuitRepairPlan;
  aiOverlay: AiRepairOverlay;
  modelUsed: string;
}

export interface ExplainErrorServiceResponse {
  mode: 'explain_error';
  issueId: string;
  explanation: CircuitErrorExplanation;
  modelUsed: string;
}

function sanitizeLabState(raw: unknown): VirtualLabWorkspaceState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.components) || !Array.isArray(obj.wires)) return null;

  const components: PlacedComponent[] = [];
  for (let i = 0; i < Math.min(obj.components.length, 64); i++) {
    const c = obj.components[i] as Record<string, unknown> | null;
    if (!c || typeof c !== 'object') continue;
    const rawType = typeof c.type === 'string' ? c.type.trim() : '';
    if (!(rawType in COMPONENT_DEF_MAP)) continue;
    const id = typeof c.id === 'string' && c.id.trim() ? c.id.trim().slice(0, 80) : `comp-${i + 1}`;
    const def = COMPONENT_DEF_MAP[rawType as VirtualComponentType];
    components.push({
      id,
      type: rawType as VirtualComponentType,
      label: typeof c.label === 'string' && c.label.trim() ? c.label.trim().slice(0, 60) : def.shortLabel,
      x: Number.isFinite(Number(c.x)) ? Number(c.x) : 100 + i * 40,
      y: Number.isFinite(Number(c.y)) ? Number(c.y) : 100,
      color: typeof c.color === 'string' ? c.color.slice(0, 24) : undefined,
      sensorValue: Number.isFinite(Number(c.sensorValue)) ? Number(c.sensorValue) : undefined,
      secondaryValue: Number.isFinite(Number(c.secondaryValue)) ? Number(c.secondaryValue) : undefined,
      pressed: typeof c.pressed === 'boolean' ? c.pressed : undefined,
    });
  }

  const compSet = new Set(components.map((c) => c.id));
  const wires: VirtualWire[] = [];
  for (let i = 0; i < Math.min(obj.wires.length, 160); i++) {
    const w = obj.wires[i] as Record<string, unknown> | null;
    if (!w || typeof w !== 'object') continue;
    const fromComponentId = typeof w.fromComponentId === 'string' ? w.fromComponentId.trim() : '';
    const toComponentId = typeof w.toComponentId === 'string' ? w.toComponentId.trim() : '';
    const fromPinId = typeof w.fromPinId === 'string' ? w.fromPinId.trim() : '';
    const toPinId = typeof w.toPinId === 'string' ? w.toPinId.trim() : '';
    if (!compSet.has(fromComponentId) || !compSet.has(toComponentId)) continue;
    if (!fromPinId || !toPinId) continue;
    wires.push({
      id: typeof w.id === 'string' && w.id.trim() ? w.id.trim().slice(0, 80) : `w-${i + 1}`,
      fromComponentId,
      fromPinId,
      toComponentId,
      toPinId,
      color: typeof w.color === 'string' ? w.color.slice(0, 24) : '#0284c7',
      label: typeof w.label === 'string' ? w.label.slice(0, 40) : undefined,
    });
  }

  return {
    presetId: typeof obj.presetId === 'string' ? obj.presetId.slice(0, 80) : 'custom',
    components,
    wires,
    code: typeof obj.code === 'string' ? obj.code.slice(0, 25_000) : '',
    hexMeta: null,
  };
}

export function validateCircuitRepairPayload(body: Record<string, unknown>):
  | {
      ok: true;
      mode: CircuitRepairRequestMode;
      labState: VirtualLabWorkspaceState;
      projectContext?: Partial<ProjectContext>;
      selectedRemovalIds?: string[];
      issue?: CircuitIssue;
    }
  | {
      ok: false;
      error: string;
      statusCode: number;
    } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Missing request payload.', statusCode: 400 };
  }

  const mode: CircuitRepairRequestMode =
    body.mode === 'explain_error' ? 'explain_error' : 'auto_fix';

  const labState = sanitizeLabState(body.labState);
  if (!labState || labState.components.length === 0) {
    return {
      ok: false,
      error: 'Virtual Lab circuit must contain at least one placed component.',
      statusCode: 400,
    };
  }

  let projectContext: Partial<ProjectContext> | undefined;
  if (body.projectContext && typeof body.projectContext === 'object') {
    const pc = body.projectContext as Record<string, unknown>;
    projectContext = {
      name: typeof pc.name === 'string' ? pc.name.slice(0, 120) : undefined,
      goal: typeof pc.goal === 'string' ? pc.goal.slice(0, 500) : undefined,
      targetBoards: typeof pc.targetBoards === 'string' ? pc.targetBoards.slice(0, 160) : undefined,
      powerSourceAndRails:
        typeof pc.powerSourceAndRails === 'string' ? pc.powerSourceAndRails.slice(0, 200) : undefined,
      sensorsAndActuators:
        typeof pc.sensorsAndActuators === 'string' ? pc.sensorsAndActuators.slice(0, 300) : undefined,
    };
  }

  const selectedRemovalIds = Array.isArray(body.selectedRemovalIds)
    ? body.selectedRemovalIds.filter((s): s is string => typeof s === 'string').slice(0, 64)
    : undefined;

  let issue: CircuitIssue | undefined;
  if (mode === 'explain_error') {
    const rawIssue = body.issue as Record<string, unknown> | null;
    if (!rawIssue || typeof rawIssue !== 'object' || typeof rawIssue.title !== 'string') {
      return {
        ok: false,
        error: 'An electrical issue object with title and detail is required for explain_error.',
        statusCode: 400,
      };
    }
    issue = {
      id: typeof rawIssue.id === 'string' ? rawIssue.id.slice(0, 80) : 'issue-1',
      severity: rawIssue.severity === 'warning' ? 'warning' : 'error',
      category: 'short',
      title: rawIssue.title.slice(0, 180),
      detail: typeof rawIssue.detail === 'string' ? rawIssue.detail.slice(0, 600) : '',
      fixSuggestion:
        typeof rawIssue.fixSuggestion === 'string' ? rawIssue.fixSuggestion.slice(0, 400) : '',
      componentIds: Array.isArray(rawIssue.componentIds)
        ? rawIssue.componentIds.filter((s): s is string => typeof s === 'string')
        : [],
      wireIds: Array.isArray(rawIssue.wireIds)
        ? rawIssue.wireIds.filter((s): s is string => typeof s === 'string')
        : [],
    };
  }

  return {
    ok: true,
    mode,
    labState,
    projectContext,
    selectedRemovalIds,
    issue,
  };
}

const AUTO_FIX_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    rootCauseSummary: { type: Type.STRING },
    repairSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
    unnecessaryReasoning: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          componentId: { type: Type.STRING },
          label: { type: Type.STRING },
          unnecessary: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
        },
        required: ['label', 'unnecessary', 'reason'],
      },
    },
    pinRecommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          componentLabel: { type: Type.STRING },
          pinId: { type: Type.STRING },
          targetMcuPin: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['componentLabel', 'pinId', 'targetMcuPin', 'reason'],
      },
    },
  },
  required: ['rootCauseSummary', 'repairSuggestions', 'unnecessaryReasoning', 'pinRecommendations'],
};

const EXPLAIN_ERROR_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    whatIsWrong: { type: Type.STRING },
    electricalRisk: { type: Type.STRING },
    whyItMatters: { type: Type.STRING },
    howToFix: { type: Type.STRING },
  },
  required: ['whatIsWrong', 'electricalRisk', 'whyItMatters', 'howToFix'],
};

export async function invokeStructuredGeminiWithFallback<T>(params: {
  ai: GoogleGenAI;
  systemInstruction: string;
  userPrompt: string;
  schema: Record<string, unknown>;
  logPrefix: string;
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<{ data: T; modelUsed: string }> {
  const {
    ai,
    systemInstruction,
    userPrompt,
    schema,
    logPrefix,
    abortSignal: externalSignal,
    isClientDisconnected = () => Boolean(externalSignal?.aborted),
    timeouts,
    fallbackConfig = getFallbackConfig(),
    tracker = sharedModelTracker,
    sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    logger = console,
  } = params;

  const firstChunkLimitMs = Math.max(10, timeouts?.firstChunkMs ?? 18_000);
  const perAttemptLimitMs = Math.max(firstChunkLimitMs, timeouts?.attemptMs ?? 40_000);
  const totalBudgetMs = Math.max(perAttemptLimitMs, timeouts?.totalBudgetMs ?? 72_000);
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
    const minRetryBudgetMs = Math.min(6_000, firstChunkLimitMs);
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
        timeoutReason = `Model ${profile.id} first-chunk timed out after ${effectiveFirstChunkMs}ms`;
        controller.abort(new Error(timeoutReason));
      }
    }, effectiveFirstChunkMs);

    const attemptTimer = setTimeout(() => {
      timeoutReason = `Model ${profile.id} timed out after ${attemptTimeoutMs}ms`;
      controller.abort(new Error(timeoutReason));
    }, attemptTimeoutMs);

    try {
      const config: Record<string, unknown> = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: schema,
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
          contents: userPrompt,
          config,
        });
        for await (const chunk of stream) {
          const hasParts = Boolean(chunk.candidates?.[0]?.content?.parts?.length);
          const chunkText = chunk.text || '';
          if (hasParts || chunkText) {
            sawAnyChunk = true;
            clearTimeout(firstChunkTimer);
          }
          if (chunkText) rawOutputText += chunkText;
        }
      } else {
        const response = await modelsApi.generateContent({
          model: profile.id,
          contents: userPrompt,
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

      const cleanText = rawOutputText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      if (!cleanText) {
        throw Object.assign(new Error(`${logPrefix} model ${profile.id} returned an empty response.`), {
          status: 502,
        });
      }

      let parsed: T;
      try {
        parsed = JSON.parse(cleanText) as T;
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message : 'Invalid JSON';
        throw Object.assign(new Error(`${logPrefix} model ${profile.id} returned malformed JSON (${msg}).`), {
          status: 502,
        });
      }

      return { data: parsed, modelUsed: profile.id };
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
        budgetRemainingAfterAttempt >= Math.min(6_000, firstChunkLimitMs);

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
        `[${logPrefix}] ${profile.id} attempt ${attemptsExecuted + 1}/${fallbackConfig.maxAttempts} incomplete (${classified.code} in ${durationMs}ms); ${switchingModelNow ? `switching to ${nextProfile.id}` : 'retrying'}.`
      );

      const jitter = Math.floor(Math.random() * 140);
      const backoffMs =
        switchingModelNow && (!classified.retryable || classified.code === 'REQUEST_TIMEOUT')
          ? 140
          : Math.min(
              fallbackConfig.maxBackoffMs,
              Math.round(fallbackConfig.baseBackoffMs * Math.pow(1.6, attemptsExecuted))
            ) + jitter;
      await sleepFn(backoffMs);
    }
  }

  if (lastError instanceof Error && lastClassified) {
    (lastError as Error & { classified?: ClassifiedAiError; attemptTrace?: AttemptFailureTrace[] }).classified =
      lastClassified;
    (lastError as Error & { attemptTrace?: AttemptFailureTrace[] }).attemptTrace = attemptTrace;
  }
  throw lastError || new Error(`${logPrefix} failed across available Gemini models.`);
}

export async function analyzeAndRepairCircuitWithFallback(params: {
  ai: GoogleGenAI;
  labState: VirtualLabWorkspaceState;
  projectContext?: Partial<ProjectContext>;
  selectedRemovalIds?: string[];
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<AutoFixServiceResponse> {
  const diag = runCircuitDiagnostics(
    params.labState.components,
    params.labState.wires,
    params.labState.code
  );
  const netlist = buildCircuitNetlistSummary(params.labState);
  const preClass = classifyProjectComponents(params.labState, params.projectContext);

  const pinRefText = COMPONENT_LIBRARY.filter((d) =>
    params.labState.components.some((c) => c.type === d.type)
  )
    .map((d) => `- ${d.type} (${d.operatingVoltage}V): [${d.pins.map((p) => p.id).join(', ')}]`)
    .join('\n');

  const systemInstruction = [
    'You are RoboMentor.Ai Circuit Auto-Repair Architect — a senior electronics engineer and embedded debugger.',
    'Analyze the provided circuit netlist, component pinouts, ERC diagnostics, project goal, and Arduino firmware.',
    'RULES:',
    '1. Identify the exact electrical root causes behind every error/warning (shorts, missing 220Ω LED resistors, missing VCC/GND, wrong GPIO assignments, 3.3V/5V mismatches, direct motor GPIO loads).',
    '2. SMART UNCONNECTED HANDLING: Distinguish required-but-unconnected parts from unrelated extraneous parts. For example, in an LED Blinking project, an unconnected DHT11 or unrelated sensor must be marked unnecessary=true with clear reasoning so the user can confirm removing it rather than blindly wiring it.',
    '3. NEVER invent pins outside the provided pin definitions.',
    '4. Provide actionable, plain-English repairSuggestions ordered by electrical safety priority.',
  ].join('\n');

  const userPrompt = [
    `PROJECT CONTEXT: ${params.projectContext?.name || params.labState.presetId} | Goal: ${params.projectContext?.goal || 'Embedded circuit'}`,
    '',
    'AVAILABLE COMPONENT PIN DEFINITIONS IN THIS CIRCUIT:',
    pinRefText,
    '',
    'NETLIST COMPONENTS:',
    ...netlist.components.map(
      (c) =>
        `- ${c.id} (${c.label}, type=${c.type}, ${c.voltage}V): connected=[${c.connectedPins.join(', ')}] unconnected=[${c.unconnectedPins.join(', ')}]`
    ),
    '',
    'NETLIST WIRES:',
    ...(netlist.nets.length > 0
      ? netlist.nets.map((n) => `- ${n.from} <-> ${n.to}${n.label ? ` (${n.label})` : ''}`)
      : ['- (no wires currently connected)']),
    '',
    `DETECTED DIAGNOSTICS (${diag.issues.length} issues, est=${diag.estimatedCurrentMa}/${diag.maxRailCurrentMa} mA):`,
    ...(diag.issues.length > 0
      ? diag.issues.map((i) => `- [${i.severity.toUpperCase()}][${i.category}] ${i.title}: ${i.detail}`)
      : ['- No ERC issues found. Check if required project parts are unconnected or extraneous parts exist.']),
    '',
    `PRE-CLASSIFIED UNCONNECTED CANDIDATES: ${
      preClass.unnecessaryCandidates.map((u) => `${u.componentId} (${u.label})`).join(', ') || 'None'
    }`,
    '',
    'FIRMWARE CODE:',
    params.labState.code.slice(0, 3000) || '// empty',
  ].join('\n');

  const { data: aiOverlay, modelUsed } = await invokeStructuredGeminiWithFallback<AiRepairOverlay>({
    ai: params.ai,
    systemInstruction,
    userPrompt,
    schema: AUTO_FIX_SCHEMA,
    logPrefix: 'GeminiCircuitRepair',
    abortSignal: params.abortSignal,
    isClientDisconnected: params.isClientDisconnected,
    timeouts: params.timeouts,
    fallbackConfig: params.fallbackConfig,
    tracker: params.tracker,
    sleepFn: params.sleepFn,
    logger: params.logger,
  });

  const plan = buildVerifiedRepairPlan({
    state: params.labState,
    projectContext: params.projectContext,
    selectedRemovalIds: params.selectedRemovalIds,
    aiOverlay,
  });

  return {
    mode: 'auto_fix',
    plan,
    aiOverlay,
    modelUsed,
  };
}

export async function explainCircuitErrorWithFallback(params: {
  ai: GoogleGenAI;
  labState: VirtualLabWorkspaceState;
  issue: CircuitIssue;
  projectContext?: Partial<ProjectContext>;
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<ExplainErrorServiceResponse> {
  const netlist = buildCircuitNetlistSummary(params.labState);

  const systemInstruction = [
    'You are RoboMentor.Ai Hardware Diagnostics Mentor.',
    'Explain the selected Virtual Lab electrical rule error/warning clearly and accurately.',
    'Ground every statement in the actual components, pins, voltage rails (3.3V vs 5V), and wires present in the netlist.',
    'Return structured JSON with: whatIsWrong, electricalRisk, whyItMatters, howToFix.',
  ].join('\n');

  const userPrompt = [
    `ISSUE SEVERITY: ${params.issue.severity.toUpperCase()} | CATEGORY: ${params.issue.category}`,
    `TITLE: ${params.issue.title}`,
    `DETAIL: ${params.issue.detail}`,
    `RULE HINT: ${params.issue.fixSuggestion}`,
    `PROJECT: ${params.projectContext?.name || params.labState.presetId}`,
    '',
    'CIRCUIT NETLIST WIRES:',
    ...(netlist.nets.length > 0
      ? netlist.nets.map((n) => `- ${n.from} <-> ${n.to}`)
      : ['- (no wires connected)']),
    '',
    'FIRMWARE EXCERPT:',
    params.labState.code.slice(0, 1500),
  ].join('\n');

  const { data: explanation, modelUsed } =
    await invokeStructuredGeminiWithFallback<CircuitErrorExplanation>({
      ai: params.ai,
      systemInstruction,
      userPrompt,
      schema: EXPLAIN_ERROR_SCHEMA,
      logPrefix: 'GeminiExplainError',
      abortSignal: params.abortSignal,
      isClientDisconnected: params.isClientDisconnected,
      timeouts: params.timeouts,
      fallbackConfig: params.fallbackConfig,
      tracker: params.tracker,
      sleepFn: params.sleepFn,
      logger: params.logger,
    });

  return {
    mode: 'explain_error',
    issueId: params.issue.id,
    explanation,
    modelUsed,
  };
}
