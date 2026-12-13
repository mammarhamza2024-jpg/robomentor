import { GoogleGenAI, Type } from '@google/genai';
import {
  computeInventoryAvailability,
  InventoryAllocation,
  InventoryEventRecord,
  InventoryRecord,
} from '../src/lib/inventoryEngine';
import {
  analyzeInventoryIntelligence,
  BlueprintPartSpec,
  evaluateBlueprintFeasibility,
  InventoryIntelligenceSummary,
  InventoryProjectFeasibility,
  ProjectBlueprintDefinition,
} from '../src/lib/inventoryIntelligence';
import { CatalogProject } from '../src/lib/projectCatalog';
import {
  CustomComponentRecord,
  customRecordToTrustedSpec,
  matchTrustedComponentId,
  normalizeTrustedCategory,
  slugifyComponentId,
  TrustedComponentSpec,
} from '../src/lib/visionComponentDb';
import { ExperienceLevel } from '../src/types/workspace';
import { invokeStructuredGeminiWithFallback } from './geminiCircuitRepairService';
import {
  sanitizeAllocationsArray,
  sanitizeCustomCatalog,
  sanitizeInventoryArray,
  sanitizeInventoryEventsArray,
} from './geminiInventoryService';
import { FallbackConfig, ModelAvailabilityTracker } from './geminiService';
import { VisionTimeoutOptions } from './geminiVisionService';

export interface AiInventoryIntelligenceResponse {
  summary: InventoryIntelligenceSummary;
  aiRecommendations: InventoryProjectFeasibility[];
  advisorSummary: string;
  modelUsed: string;
}

export function validateInventoryIntelligencePayload(body: Record<string, unknown>):
  | {
      ok: true;
      inventory: InventoryRecord[];
      allocations: InventoryAllocation[];
      inventoryEvents: InventoryEventRecord[];
      customCatalog: CustomComponentRecord[];
      focusGoal: string;
      language: 'en' | 'ur';
    }
  | {
      ok: false;
      error: string;
      statusCode: number;
    } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Missing request payload.', statusCode: 400 };
  }

  return {
    ok: true,
    inventory: sanitizeInventoryArray(body.inventory),
    allocations: sanitizeAllocationsArray(body.allocations),
    inventoryEvents: sanitizeInventoryEventsArray(body.inventoryEvents),
    customCatalog: sanitizeCustomCatalog(body.customCatalog),
    focusGoal: typeof body.focusGoal === 'string' ? body.focusGoal.trim().slice(0, 260) : '',
    language: body.language === 'ur' ? 'ur' : 'en',
  };
}

const INVENTORY_INTELLIGENCE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    advisorSummary: { type: Type.STRING },
    projects: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          category: { type: Type.STRING },
          board: { type: Type.STRING },
          difficulty: { type: Type.STRING },
          summary: { type: Type.STRING },
          toolchain: { type: Type.STRING },
          powerRails: { type: Type.STRING },
          parts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                modelNumber: { type: Type.STRING },
                category: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                isEssential: { type: Type.BOOLEAN },
                estimatedPricePkr: { type: Type.NUMBER },
              },
              required: ['name', 'quantity', 'isEssential'],
            },
          },
        },
        required: ['title', 'category', 'board', 'difficulty', 'summary', 'parts'],
      },
    },
  },
  required: ['advisorSummary', 'projects'],
};

interface RawAiRecommendedProject {
  title?: string;
  category?: string;
  board?: string;
  difficulty?: string;
  summary?: string;
  toolchain?: string;
  powerRails?: string;
  parts?: Array<{
    name?: string;
    modelNumber?: string;
    category?: string;
    quantity?: number;
    isEssential?: boolean;
    estimatedPricePkr?: number;
  }>;
}

function normTitle(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function generateAiInventoryIntelligenceWithFallback(params: {
  ai: GoogleGenAI;
  inventory: InventoryRecord[];
  allocations: InventoryAllocation[];
  inventoryEvents?: InventoryEventRecord[];
  catalogProjects?: CatalogProject[];
  customCatalog?: CustomComponentRecord[];
  focusGoal?: string;
  language?: 'en' | 'ur';
  fallbackConfig?: FallbackConfig;
  availabilityTracker?: ModelAvailabilityTracker;
  timeoutOptions?: VisionTimeoutOptions;
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
}): Promise<AiInventoryIntelligenceResponse> {
  const {
    ai,
    inventory,
    allocations,
    inventoryEvents = [],
    catalogProjects = [],
    customCatalog = [],
    focusGoal = '',
    language = 'en',
    fallbackConfig,
    availabilityTracker,
    timeoutOptions,
    abortSignal,
    isClientDisconnected,
  } = params;

  const baseSummary = analyzeInventoryIntelligence({
    inventory,
    allocations,
    inventoryEvents,
    catalogProjects,
    customComponents: customCatalog,
  });

  if (inventory.length === 0 || baseSummary.ownedTotalUnits === 0) {
    return {
      summary: baseSummary,
      aiRecommendations: [],
      advisorSummary:
        language === 'ur'
          ? 'Aap ki inventory abhi khaali hai. Camera scanner ya manual add se components shaamil karein taa-ke RoboMentor build-ready projects dikha sake.'
          : 'Your hardware inventory is currently empty. Scan physical parts or add components manually so RoboMentor can compute build-ready projects.',
      modelUsed: 'deterministic-empty',
    };
  }

  const availabilityMap = computeInventoryAvailability(inventory, allocations);
  const ownedLines = inventory.slice(0, 60).map((item) => {
    const free = availabilityMap.get(item.id)?.availableQuantity ?? item.totalQuantity;
    return `- ${item.name} (${item.modelNumber}) | Total: ${item.totalQuantity}, Free unallocated: ${free} | Voltage: ${item.operatingVoltage || 'Check datasheet'} | Key: ${item.componentKey}`;
  });

  const existingTitlesList = baseSummary.recommendations
    .slice(0, 12)
    .map((r) => `- ${r.title} (${r.status})`)
    .join('\n');

  const systemInstruction =
    'You are a Senior Robotics & Embedded Systems Architect advising a maker based strictly on their REAL owned physical hardware inventory. Never fabricate owned stock or suggest unsafe 5V-to-3.3V connections without level shifting.';

  const userPrompt = [
    'Recommend 6 practical, genuinely buildable electronics & robotics project ideas tailored to the user stock below:',
    '- Include at least 2-3 projects that use ONLY components currently available with Free unallocated >= 1 (if physically possible from their stock, always obeying 3.3V vs 5V logic rules and mandatory current-limiting resistors for LEDs).',
    '- Include 3-4 exciting upgrade projects that leverage their owned core parts and clearly list the 1-3 exact additional components they would need to buy.',
    '- NEVER invent fake specs or claim a 5V sensor connects safely to a 3.3V ESP32 without a level shifter.',
    '- Use exact model numbers / standard part names in parts[] so the readiness engine can match them reliably against inventory.',
    focusGoal ? `User Focus / Goal: "${focusGoal}"` : '',
    `Preferred language for summary/advisorSummary: ${language === 'ur' ? 'Natural Roman Urdu mixed with clear English engineering terms' : 'Clear concise English'}.`,
    '',
    'USER OWNED HARDWARE INVENTORY:',
    ...ownedLines,
    '',
    existingTitlesList
      ? `Already computed deterministic projects (suggest NEW distinct project ideas instead of repeating these verbatim):\n${existingTitlesList}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const { data, modelUsed } = await invokeStructuredGeminiWithFallback<{
    advisorSummary?: string;
    projects?: RawAiRecommendedProject[];
  }>({
    ai,
    systemInstruction,
    userPrompt,
    schema: INVENTORY_INTELLIGENCE_SCHEMA,
    logPrefix: 'GeminiInventoryIntelligence',
    fallbackConfig,
    tracker: availabilityTracker,
    timeouts: timeoutOptions,
    abortSignal,
    isClientDisconnected,
  });

  const customSpecMap = new Map<string, TrustedComponentSpec>();
  for (const rec of customCatalog) {
    if (rec?.id) {
      customSpecMap.set(rec.id, customRecordToTrustedSpec(rec));
    }
  }

  const seenTitles = new Set(baseSummary.recommendations.map((r) => normTitle(r.title)));
  const verifiedAiProjects: InventoryProjectFeasibility[] = [];

  for (let i = 0; i < (data.projects || []).slice(0, 8).length; i++) {
    const raw = (data.projects || [])[i];
    const title = String(raw?.title || '').trim();
    if (!title || seenTitles.has(normTitle(title))) continue;
    seenTitles.add(normTitle(title));

    const difficulty: ExperienceLevel =
      raw?.difficulty === 'Beginner' || raw?.difficulty === 'Advanced'
        ? raw.difficulty
        : 'Intermediate';

    const parts: BlueprintPartSpec[] = (raw?.parts || [])
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .slice(0, 14)
      .map((p) => {
        const pName = String(p.name).trim();
        const specId = matchTrustedComponentId(pName) || undefined;
        return {
          specId,
          name: pName,
          modelNumber: typeof p.modelNumber === 'string' ? p.modelNumber.trim() : pName,
          category: normalizeTrustedCategory(typeof p.category === 'string' ? p.category : 'Sensor'),
          quantity: Math.max(1, Math.min(20, Math.floor(Number(p.quantity) || 1))),
          isEssential: typeof p.isEssential === 'boolean' ? p.isEssential : true,
          estimatedPricePkr:
            typeof p.estimatedPricePkr === 'number' && p.estimatedPricePkr > 0
              ? Math.round(p.estimatedPricePkr)
              : undefined,
        };
      });

    if (parts.length === 0) continue;

    const blueprint: ProjectBlueprintDefinition = {
      id: `ai-intel-${slugifyComponentId(title).slice(0, 40)}-${i + 1}`,
      source: 'blueprint',
      title,
      category: String(raw?.category || 'AI Recommended Build').trim(),
      board: String(raw?.board || 'Arduino UNO').trim(),
      difficulty,
      summary: String(raw?.summary || 'Custom AI-recommended build from owned inventory.').trim(),
      toolchain: String(raw?.toolchain || 'Arduino IDE').trim(),
      powerRails: String(raw?.powerRails || '5V Regulated Supply').trim(),
      parts,
    };

    // Ground AI recommendation against real inventory & voltage rules!
    const evaluated = evaluateBlueprintFeasibility(
      blueprint,
      inventory,
      availabilityMap,
      customSpecMap
    );
    if (evaluated.ownedMatchedPartsCount > 0) {
      verifiedAiProjects.push({
        ...evaluated,
        source: 'ai',
      });
    }
  }

  const mergedRecommendations = [...verifiedAiProjects, ...baseSummary.recommendations].sort(
    (a, b) => {
      if (a.status !== b.status) return a.status === 'build-ready' ? -1 : 1;
      if (b.readinessPercent !== a.readinessPercent) return b.readinessPercent - a.readinessPercent;
      if (a.missingOrBlockedEssentialCount !== b.missingOrBlockedEssentialCount) {
        return a.missingOrBlockedEssentialCount - b.missingOrBlockedEssentialCount;
      }
      return a.estimatedMissingCostPkr - b.estimatedMissingCostPkr;
    }
  );

  const buildReadyProjects = mergedRecommendations.filter((p) => p.status === 'build-ready');
  const needsAdditionalProjects = mergedRecommendations.filter((p) => p.status === 'needs-parts');

  const mergedSummary: InventoryIntelligenceSummary = {
    ...baseSummary,
    possibleProjectsCount: mergedRecommendations.length,
    buildReadyCount: buildReadyProjects.length,
    needsAdditionalCount: needsAdditionalProjects.length,
    recommendations: mergedRecommendations,
    buildReadyProjects,
    needsAdditionalProjects,
  };

  return {
    summary: mergedSummary,
    aiRecommendations: verifiedAiProjects,
    advisorSummary:
      typeof data.advisorSummary === 'string' && data.advisorSummary.trim()
        ? data.advisorSummary.trim()
        : `${mergedSummary.ownedComponentTypes} component types analyzed: ${mergedSummary.buildReadyCount} build-ready right now and ${mergedSummary.needsAdditionalCount} need additional parts.`,
    modelUsed,
  };
}
