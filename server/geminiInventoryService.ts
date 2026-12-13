import { GoogleGenAI, Type } from '@google/genai';
import { PinnedArtifact, Project, ProjectContext } from '../src/types/workspace';
import {
  buildCompleteProjectPackageFromInventory,
  computeProjectReadiness,
  createBomRecordFromSpec,
  generateDeterministicProjectBom,
  InventoryAllocation,
  InventoryBuildPackage,
  InventoryEventRecord,
  InventoryEventType,
  InventoryRecord,
  InventoryVerificationSource,
  matchBomToInventory,
  ProjectBomRecord,
  ProjectReadinessSummary,
} from '../src/lib/inventoryEngine';
import { runCircuitDiagnostics } from '../src/lib/virtualLabEngine';
import { COMPONENT_DEF_MAP, VirtualComponentType, VirtualLabWorkspaceState } from '../src/lib/virtualLabLibrary';
import {
  COMPONENT_ESTIMATED_PKR,
  CustomComponentRecord,
  customRecordToTrustedSpec,
  matchCustomComponentRecord,
  matchTrustedComponentId,
  normalizeTrustedCategory,
  safeDatasheetUrl,
  slugifyComponentId,
  TRUSTED_COMPONENT_SPECS,
} from '../src/lib/visionComponentDb';
import { FallbackConfig, ModelAvailabilityTracker } from './geminiService';
import { invokeStructuredGeminiWithFallback } from './geminiCircuitRepairService';
import { VisionTimeoutOptions } from './geminiVisionService';

export interface GeneratedBomServiceResponse {
  bomItems: ProjectBomRecord[];
  modelUsed: string;
  groundedCount: number;
  unverifiedCount: number;
}

export interface GeneratedBuildServiceResponse {
  buildPackage: InventoryBuildPackage;
  readiness: ProjectReadinessSummary;
  modelUsed: string;
}

function sanitizeProjectContext(raw: unknown): ProjectContext {
  const pc = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const exp =
    pc.experienceLevel === 'Beginner' || pc.experienceLevel === 'Advanced'
      ? pc.experienceLevel
      : 'Intermediate';
  return {
    name: typeof pc.name === 'string' && pc.name.trim() ? pc.name.trim().slice(0, 120) : 'Untitled Robotics Project',
    goal: typeof pc.goal === 'string' ? pc.goal.slice(0, 800) : '',
    targetBoards: typeof pc.targetBoards === 'string' ? pc.targetBoards.slice(0, 200) : '',
    powerSourceAndRails:
      typeof pc.powerSourceAndRails === 'string' ? pc.powerSourceAndRails.slice(0, 240) : '',
    sensorsAndActuators:
      typeof pc.sensorsAndActuators === 'string' ? pc.sensorsAndActuators.slice(0, 500) : '',
    constraints: typeof pc.constraints === 'string' ? pc.constraints.slice(0, 400) : '',
    experienceLevel: exp,
    toolchain: typeof pc.toolchain === 'string' ? pc.toolchain.slice(0, 120) : 'Arduino IDE',
  };
}

export function sanitizeCustomCatalog(raw: unknown): CustomComponentRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomComponentRecord[] = [];
  for (let i = 0; i < Math.min(raw.length, 60); i++) {
    const r = raw[i] as Record<string, unknown> | null;
    if (!r || typeof r !== 'object' || typeof r.name !== 'string') continue;
    out.push({
      id: typeof r.id === 'string' ? r.id.slice(0, 80) : slugifyComponentId(r.name),
      name: r.name.slice(0, 120),
      modelNumber: typeof r.modelNumber === 'string' ? r.modelNumber.slice(0, 120) : r.name.slice(0, 120),
      category: normalizeTrustedCategory(typeof r.category === 'string' ? r.category : 'IC / Logic'),
      manufacturer: typeof r.manufacturer === 'string' ? r.manufacturer.slice(0, 80) : 'Generic',
      operatingVoltage: typeof r.operatingVoltage === 'string' ? r.operatingVoltage.slice(0, 60) : '',
      logicVoltage: typeof r.logicVoltage === 'string' ? r.logicVoltage.slice(0, 60) : '',
      currentRating: typeof r.currentRating === 'string' ? r.currentRating.slice(0, 60) : '',
      electricalSpecs: typeof r.electricalSpecs === 'string' ? r.electricalSpecs.slice(0, 400) : '',
      pins: Array.isArray(r.pins)
        ? r.pins.slice(0, 40).map((p: Record<string, unknown>) => ({
            pinName: String(p?.pinName || '').slice(0, 32),
            pinFunction: String(p?.pinFunction || '').slice(0, 120),
            voltage: String(p?.voltage || '').slice(0, 32),
            direction: 'bidirectional',
          }))
        : [],
      datasheetUrl: safeDatasheetUrl(typeof r.datasheetUrl === 'string' ? r.datasheetUrl : '') || '',
      compatibilityNotes: typeof r.compatibilityNotes === 'string' ? r.compatibilityNotes.slice(0, 240) : '',
      visibleMarkings: Array.isArray(r.visibleMarkings)
        ? r.visibleMarkings.filter((x): x is string => typeof x === 'string').slice(0, 20)
        : [],
      visuallySimilarVariants: Array.isArray(r.visuallySimilarVariants)
        ? r.visuallySimilarVariants.filter((x): x is string => typeof x === 'string').slice(0, 10)
        : [],
      requiredLibraries: Array.isArray(r.requiredLibraries)
        ? r.requiredLibraries.filter((x): x is string => typeof x === 'string').slice(0, 10)
        : [],
      externalPowerRequired: Boolean(r.externalPowerRequired),
      estimatedPricePkr: Math.max(0, Math.round(Number(r.estimatedPricePkr) || 0)),
      verificationSource: 'user-confirmed',
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

const ALLOWED_VERIFICATION_SOURCES = new Set<InventoryVerificationSource>([
  'verified-catalog',
  'verified-saved-db',
  'ai-lookup',
  'user-confirmed',
  'manual-entry',
  'unverified-estimate',
]);

export function sanitizeInventoryArray(raw: unknown): InventoryRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: InventoryRecord[] = [];
  for (let i = 0; i < Math.min(raw.length, 150); i++) {
    const r = raw[i] as Record<string, unknown> | null;
    if (!r || typeof r !== 'object' || typeof r.name !== 'string') continue;
    const rawLab = typeof r.virtualLabType === 'string' && r.virtualLabType in COMPONENT_DEF_MAP
      ? (r.virtualLabType as VirtualComponentType)
      : null;
    const rawVerificationSource =
      typeof r.verificationSource === 'string' &&
      ALLOWED_VERIFICATION_SOURCES.has(r.verificationSource as InventoryVerificationSource)
        ? (r.verificationSource as InventoryVerificationSource)
        : 'user-confirmed';
    out.push({
      id: typeof r.id === 'string' ? r.id.slice(0, 120) : `inv-${i + 1}`,
      componentKey: typeof r.componentKey === 'string' ? r.componentKey.slice(0, 120) : slugifyComponentId(r.name),
      customComponentId: typeof r.customComponentId === 'string' ? r.customComponentId.slice(0, 120) : '',
      name: r.name.slice(0, 140),
      modelNumber: typeof r.modelNumber === 'string' ? r.modelNumber.slice(0, 120) : r.name.slice(0, 120),
      category: normalizeTrustedCategory(typeof r.category === 'string' ? r.category : 'IC / Logic'),
      manufacturer: typeof r.manufacturer === 'string' ? r.manufacturer.slice(0, 80) : 'Generic',
      operatingVoltage: typeof r.operatingVoltage === 'string' ? r.operatingVoltage.slice(0, 60) : '',
      logicVoltage: typeof r.logicVoltage === 'string' ? r.logicVoltage.slice(0, 60) : '',
      currentRating: typeof r.currentRating === 'string' ? r.currentRating.slice(0, 60) : '',
      specifications: typeof r.specifications === 'string' ? r.specifications.slice(0, 500) : '',
      pins: [],
      pinNames: Array.isArray(r.pinNames)
        ? r.pinNames.filter((x): x is string => typeof x === 'string').slice(0, 40)
        : [],
      totalQuantity: Math.max(0, Math.min(100000, Math.floor(Number(r.totalQuantity) || 0))),
      estimatedPricePkr: Math.max(0, Math.round(Number(r.estimatedPricePkr) || 0)),
      compatibleAlternatives: Array.isArray(r.compatibleAlternatives)
        ? r.compatibleAlternatives.filter((x): x is string => typeof x === 'string').slice(0, 12)
        : [],
      datasheetUrl: safeDatasheetUrl(typeof r.datasheetUrl === 'string' ? r.datasheetUrl : '') || '',
      visibleMarkings: Array.isArray(r.visibleMarkings)
        ? r.visibleMarkings.filter((x): x is string => typeof x === 'string').slice(0, 20)
        : [],
      verificationSource: rawVerificationSource,
      virtualLabType: rawLab,
      notes: typeof r.notes === 'string' ? r.notes.slice(0, 500) : '',
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

function sanitizeBomArray(raw: unknown, projectId: string): ProjectBomRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectBomRecord[] = [];
  for (let i = 0; i < Math.min(raw.length, 60); i++) {
    const b = raw[i] as Record<string, unknown> | null;
    if (!b || typeof b !== 'object' || typeof b.name !== 'string') continue;
    const rawLab = typeof b.virtualLabType === 'string' && b.virtualLabType in COMPONENT_DEF_MAP
      ? (b.virtualLabType as VirtualComponentType)
      : null;
    out.push({
      id: typeof b.id === 'string' && b.id.trim() ? b.id.slice(0, 120) : `bom-${i + 1}`,
      projectId,
      componentKey:
        typeof b.componentKey === 'string' && b.componentKey.trim()
          ? b.componentKey.slice(0, 120)
          : slugifyComponentId(b.name),
      name: b.name.slice(0, 140),
      modelNumber: typeof b.modelNumber === 'string' ? b.modelNumber.slice(0, 120) : b.name.slice(0, 120),
      category: normalizeTrustedCategory(typeof b.category === 'string' ? b.category : 'IC / Logic'),
      requiredQuantity: Math.max(1, Math.min(1000, Math.floor(Number(b.requiredQuantity) || 1))),
      specifications: typeof b.specifications === 'string' ? b.specifications.slice(0, 500) : '',
      voltageRating: typeof b.voltageRating === 'string' ? b.voltageRating.slice(0, 60) : '',
      currentRating: typeof b.currentRating === 'string' ? b.currentRating.slice(0, 60) : '',
      pinNames: Array.isArray(b.pinNames)
        ? b.pinNames.filter((x): x is string => typeof x === 'string').slice(0, 40)
        : [],
      estimatedPricePkr: Math.max(0, Math.round(Number(b.estimatedPricePkr) || 0)),
      compatibleAlternatives: Array.isArray(b.compatibleAlternatives)
        ? b.compatibleAlternatives.filter((x): x is string => typeof x === 'string').slice(0, 12)
        : [],
      datasheetUrl: safeDatasheetUrl(typeof b.datasheetUrl === 'string' ? b.datasheetUrl : '') || '',
      virtualLabType: rawLab,
      isEssential: typeof b.isEssential === 'boolean' ? b.isEssential : true,
      verificationStatus:
        b.verificationStatus === 'verified-catalog' ||
        b.verificationStatus === 'verified-saved-db' ||
        b.verificationStatus === 'ai-search-grounded' ||
        b.verificationStatus === 'ai-knowledge-verify' ||
        b.verificationStatus === 'user-confirmed' ||
        b.verificationStatus === 'unverified-estimate'
          ? b.verificationStatus
          : 'user-confirmed',
      substitutedInventoryId:
        typeof b.substitutedInventoryId === 'string' ? b.substitutedInventoryId.slice(0, 120) : '',
      substitutedName: typeof b.substitutedName === 'string' ? b.substitutedName.slice(0, 140) : '',
      notes: typeof b.notes === 'string' ? b.notes.slice(0, 500) : '',
      createdAt: typeof b.createdAt === 'string' ? b.createdAt : new Date().toISOString(),
      updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

export function sanitizeAllocationsArray(raw: unknown): InventoryAllocation[] {
  if (!Array.isArray(raw)) return [];
  const out: InventoryAllocation[] = [];
  for (let i = 0; i < Math.min(raw.length, 200); i++) {
    const a = raw[i] as Record<string, unknown> | null;
    if (!a || typeof a !== 'object') continue;
    if (typeof a.projectId !== 'string' || typeof a.inventoryItemId !== 'string' || typeof a.bomItemId !== 'string') {
      continue;
    }
    out.push({
      id: typeof a.id === 'string' ? a.id.slice(0, 140) : `${a.projectId}__${a.bomItemId}`,
      projectId: a.projectId.slice(0, 120),
      inventoryItemId: a.inventoryItemId.slice(0, 120),
      bomItemId: a.bomItemId.slice(0, 120),
      componentName: typeof a.componentName === 'string' ? a.componentName.slice(0, 140) : '',
      quantityAllocated: Math.max(0, Math.floor(Number(a.quantityAllocated) || 0)),
      status: a.status === 'released' ? 'released' : 'allocated',
      createdAt: typeof a.createdAt === 'string' ? a.createdAt : new Date().toISOString(),
      updatedAt: typeof a.updatedAt === 'string' ? a.updatedAt : new Date().toISOString(),
    });
  }
  return out;
}

const ALLOWED_INVENTORY_EVENTS = new Set<InventoryEventType>([
  'scan',
  'add',
  'adjust',
  'edit',
  'remove',
  'allocate',
  'release',
  'purchase',
  'substitute',
]);

export function sanitizeInventoryEventsArray(raw: unknown): InventoryEventRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: InventoryEventRecord[] = [];
  for (let i = 0; i < Math.min(raw.length, 100); i++) {
    const ev = raw[i] as Record<string, unknown> | null;
    if (!ev || typeof ev !== 'object') continue;
    const eventType =
      typeof ev.eventType === 'string' && ALLOWED_INVENTORY_EVENTS.has(ev.eventType as InventoryEventType)
        ? (ev.eventType as InventoryEventType)
        : 'add';
    const componentName = typeof ev.componentName === 'string' ? ev.componentName.slice(0, 140) : '';
    if (!componentName && typeof ev.inventoryItemId !== 'string') continue;
    out.push({
      id: typeof ev.id === 'string' ? ev.id.slice(0, 120) : `ev-${i + 1}`,
      eventType,
      inventoryItemId: typeof ev.inventoryItemId === 'string' ? ev.inventoryItemId.slice(0, 120) : '',
      projectId: typeof ev.projectId === 'string' ? ev.projectId.slice(0, 120) : '',
      projectName: typeof ev.projectName === 'string' ? ev.projectName.slice(0, 140) : '',
      componentName,
      modelNumber: typeof ev.modelNumber === 'string' ? ev.modelNumber.slice(0, 120) : '',
      quantityDelta: Math.trunc(Number(ev.quantityDelta) || 0),
      unitPricePkr: Math.max(0, Math.round(Number(ev.unitPricePkr) || 0)),
      totalCostPkr: Math.max(0, Math.round(Number(ev.totalCostPkr) || 0)),
      supplier: typeof ev.supplier === 'string' ? ev.supplier.slice(0, 120) : '',
      note: typeof ev.note === 'string' ? ev.note.slice(0, 300) : '',
      createdAt: typeof ev.createdAt === 'string' ? ev.createdAt : new Date().toISOString(),
    });
  }
  return out;
}

export function validateInventoryBomPayload(body: Record<string, unknown>):
  | {
      ok: true;
      projectId: string;
      projectContext: ProjectContext;
      inventory: InventoryRecord[];
      customCatalog: CustomComponentRecord[];
      pinnedArtifacts: PinnedArtifact[];
      labState?: VirtualLabWorkspaceState;
    }
  | {
      ok: false;
      error: string;
      statusCode: number;
    } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Missing request payload.', statusCode: 400 };
  }
  const pcRaw = body.projectContext as Record<string, unknown> | undefined;
  if (!pcRaw || typeof pcRaw !== 'object') {
    return { ok: false, error: 'projectContext object is required to generate a project BOM.', statusCode: 400 };
  }
  const rawName = typeof pcRaw.name === 'string' ? pcRaw.name.trim() : '';
  const rawGoal = typeof pcRaw.goal === 'string' ? pcRaw.goal.trim() : '';
  const rawSensors = typeof pcRaw.sensorsAndActuators === 'string' ? pcRaw.sensorsAndActuators.trim() : '';
  const rawBoards = typeof pcRaw.targetBoards === 'string' ? pcRaw.targetBoards.trim() : '';
  if (!rawName && !rawGoal && !rawSensors && !rawBoards) {
    return {
      ok: false,
      error: 'Provide a project name, engineering goal, or hardware requirements before generating a BOM.',
      statusCode: 400,
    };
  }
  const projectContext = sanitizeProjectContext(pcRaw);

  const projectId =
    typeof body.projectId === 'string' && body.projectId.trim()
      ? body.projectId.trim().slice(0, 120)
      : 'active-project';

  const pinnedArtifacts: PinnedArtifact[] = Array.isArray(body.pinnedArtifacts)
    ? body.pinnedArtifacts
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object' && typeof (p as Record<string, unknown>).content === 'string'))
        .slice(0, 12)
        .map((p, idx) => ({
          id: typeof p.id === 'string' ? p.id.slice(0, 80) : `pin-${idx + 1}`,
          title: typeof p.title === 'string' ? p.title.slice(0, 140) : 'Artifact',
          kind: 'bom' as const,
          sourceSection: 'components-bom' as const,
          content: String(p.content).slice(0, 2500),
          version: typeof p.version === 'number' ? p.version : 1,
          updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString(),
        }))
    : [];

  let labState: VirtualLabWorkspaceState | undefined;
  if (body.labState && typeof body.labState === 'object') {
    const rawLab = body.labState as Record<string, unknown>;
    if (Array.isArray(rawLab.components)) {
      labState = {
        presetId: typeof rawLab.presetId === 'string' ? rawLab.presetId : 'custom',
        components: rawLab.components.slice(0, 40) as VirtualLabWorkspaceState['components'],
        wires: Array.isArray(rawLab.wires) ? (rawLab.wires.slice(0, 120) as VirtualLabWorkspaceState['wires']) : [],
        code: typeof rawLab.code === 'string' ? rawLab.code.slice(0, 8000) : '',
        hexMeta: null,
      };
    }
  }

  return {
    ok: true,
    projectId,
    projectContext,
    inventory: sanitizeInventoryArray(body.inventory),
    customCatalog: sanitizeCustomCatalog(body.customCatalog),
    pinnedArtifacts,
    labState,
  };
}

export function validateInventoryBuildPayload(body: Record<string, unknown>):
  | {
      ok: true;
      projectId: string;
      projectContext: ProjectContext;
      bomItems: ProjectBomRecord[];
      inventory: InventoryRecord[];
      allocations: InventoryAllocation[];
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
  const projectId =
    typeof body.projectId === 'string' && body.projectId.trim()
      ? body.projectId.trim().slice(0, 120)
      : 'active-project';
  const projectContext = sanitizeProjectContext(body.projectContext);
  const bomItems = sanitizeBomArray(body.bomItems, projectId);
  if (bomItems.length === 0) {
    return {
      ok: false,
      error: 'Generate or add at least one BOM component before building the project package.',
      statusCode: 400,
    };
  }

  return {
    ok: true,
    projectId,
    projectContext,
    bomItems,
    inventory: sanitizeInventoryArray(body.inventory),
    allocations: sanitizeAllocationsArray(body.allocations),
    language: body.language === 'ur' ? 'ur' : 'en',
  };
}

const BOM_GENERATOR_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    bomItems: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          componentName: { type: Type.STRING },
          modelNumber: { type: Type.STRING },
          category: { type: Type.STRING },
          requiredQuantity: { type: Type.INTEGER },
          specifications: { type: Type.STRING },
          voltageRating: { type: Type.STRING },
          currentRating: { type: Type.STRING },
          pinNames: { type: Type.ARRAY, items: { type: Type.STRING } },
          estimatedPricePkr: { type: Type.NUMBER },
          compatibleAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
          datasheetUrl: { type: Type.STRING },
          isEssential: { type: Type.BOOLEAN },
          isUnknownSpec: { type: Type.BOOLEAN },
          notes: { type: Type.STRING },
        },
        required: [
          'componentName',
          'modelNumber',
          'category',
          'requiredQuantity',
          'specifications',
          'voltageRating',
          'currentRating',
          'pinNames',
          'estimatedPricePkr',
          'compatibleAlternatives',
          'isEssential',
          'isUnknownSpec',
          'notes',
        ],
      },
    },
  },
  required: ['bomItems'],
};

const BUILD_PACKAGE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    overview: { type: Type.STRING },
    firmwareCode: { type: Type.STRING },
    installationGuide: { type: Type.ARRAY, items: { type: Type.STRING } },
    assemblyInstructions: { type: Type.ARRAY, items: { type: Type.STRING } },
    testingInstructions: { type: Type.ARRAY, items: { type: Type.STRING } },
    troubleshootingGuide: {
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
    'overview',
    'firmwareCode',
    'installationGuide',
    'assemblyInstructions',
    'testingInstructions',
    'troubleshootingGuide',
  ],
};

interface AiBomItemRaw {
  componentName: string;
  modelNumber: string;
  category: string;
  requiredQuantity: number;
  specifications: string;
  voltageRating: string;
  currentRating: string;
  pinNames: string[];
  estimatedPricePkr: number;
  compatibleAlternatives: string[];
  datasheetUrl?: string;
  isEssential: boolean;
  isUnknownSpec: boolean;
  notes: string;
}

export async function generateBomWithFallback(params: {
  ai: GoogleGenAI;
  projectId: string;
  projectContext: ProjectContext;
  inventory: InventoryRecord[];
  customCatalog: CustomComponentRecord[];
  pinnedArtifacts: PinnedArtifact[];
  labState?: VirtualLabWorkspaceState;
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<GeneratedBomServiceResponse> {
  const baselineProject: Project = {
    id: params.projectId,
    context: params.projectContext,
    pinnedArtifacts: params.pinnedArtifacts,
    threads: {} as Project['threads'],
    customSectionPrompts: {},
    sectionSeenVersions: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const deterministicBaseline = generateDeterministicProjectBom(
    baselineProject,
    params.customCatalog,
    params.labState
  );

  const trustedCatalogList = Object.values(TRUSTED_COMPONENT_SPECS)
    .map((s) => `- ${s.id}: ${s.name} (${s.modelNumber}) [${s.operatingVoltage}]`)
    .join('\n');

  const ownedList =
    params.inventory.length > 0
      ? params.inventory
          .map(
            (i) =>
              `- ${i.name} (${i.modelNumber}, key=${i.componentKey}, qty=${i.totalQuantity}, V=${i.operatingVoltage || '?'})`
          )
          .join('\n')
      : '- (Inventory currently empty)';

  const systemInstruction = [
    'You are RoboMentor.Ai Hardware BOM Architect — a senior robotics and embedded systems engineer.',
    'Generate a complete, accurate Bill of Materials (BOM) for the specified hardware project.',
    'STRICT ANTI-HALLUCINATION RULES:',
    '1. NEVER invent technical specifications, voltage ratings, current limits, pin names, or datasheet URLs.',
    '2. If a part is specialized/unknown or you are not 100% certain of exact pins/voltage, set isUnknownSpec=true and leave unverified ratings or datasheetUrl empty strings so the UI flags them for manual datasheet confirmation.',
    '3. Include mandatory supporting components for real electrical safety (e.g., 220 ohm series resistors for LEDs, voltage dividers or logic level shifters for 5V sensors on 3.3V ESP32/Pi, external battery/driver power for motors/servos, breadboard/jumper wires).',
    '4. Reuse components from the TRUSTED CATALOG or USER INVENTORY whenever technically appropriate.',
    '5. Keep datasheetUrl strictly to real official manufacturer domains (or empty string if unsure). Never guess URLs.',
  ].join('\n');

  const userPrompt = [
    `PROJECT TITLE: ${params.projectContext.name}`,
    `GOAL: ${params.projectContext.goal || 'Not specified'}`,
    `TARGET BOARDS: ${params.projectContext.targetBoards || 'Not specified'}`,
    `POWER RAILS: ${params.projectContext.powerSourceAndRails || '5V USB / Standard logic'}`,
    `SENSORS & ACTUATORS: ${params.projectContext.sensorsAndActuators || 'Not specified'}`,
    `CONSTRAINTS: ${params.projectContext.constraints || 'None'}`,
    `TOOLCHAIN: ${params.projectContext.toolchain}`,
    '',
    'USER CURRENT INVENTORY:',
    ownedList,
    '',
    'TRUSTED CATALOG IDS & NAMES:',
    trustedCatalogList,
    '',
    'DETERMINISTIC SEED COMPONENTS ALREADY DETECTED:',
    ...deterministicBaseline.map((b) => `- ${b.componentKey}: ${b.name} ×${b.requiredQuantity}`),
  ].join('\n');

  const { data, modelUsed } = await invokeStructuredGeminiWithFallback<{ bomItems: AiBomItemRaw[] }>({
    ai: params.ai,
    systemInstruction,
    userPrompt,
    schema: BOM_GENERATOR_SCHEMA,
    logPrefix: 'GeminiInventoryBom',
    abortSignal: params.abortSignal,
    isClientDisconnected: params.isClientDisconnected,
    timeouts: params.timeouts,
    fallbackConfig: params.fallbackConfig,
    tracker: params.tracker,
    sleepFn: params.sleepFn,
    logger: params.logger,
  });

  const nowIso = new Date().toISOString();
  const mergedMap = new Map<string, ProjectBomRecord>();
  let groundedCount = 0;
  let unverifiedCount = 0;

  // Merge AI output and strictly ground against trusted catalog / saved custom catalog
  const aiItems = Array.isArray(data?.bomItems) ? data.bomItems.slice(0, 35) : [];
  for (const raw of aiItems) {
    if (!raw?.componentName) continue;
    const qty = Math.max(1, Math.min(200, Math.floor(Number(raw.requiredQuantity) || 1)));
    const matchedTrustedId = matchTrustedComponentId(`${raw.componentName} ${raw.modelNumber || ''}`);
    if (matchedTrustedId && TRUSTED_COMPONENT_SPECS[matchedTrustedId]) {
      const spec = TRUSTED_COMPONENT_SPECS[matchedTrustedId];
      const rec = createBomRecordFromSpec(params.projectId, spec, qty, {
        isEssential: raw.isEssential !== false,
        notes: raw.notes?.slice(0, 500) || spec.compatibilityNotes || '',
      });
      if (raw.compatibleAlternatives?.length) {
        rec.compatibleAlternatives = Array.from(
          new Set([...rec.compatibleAlternatives, ...raw.compatibleAlternatives.slice(0, 6)])
        ).slice(0, 12);
      }
      mergedMap.set(rec.id, rec);
      groundedCount++;
      continue;
    }

    const customMatch = matchCustomComponentRecord(
      `${raw.modelNumber || ''} ${raw.componentName}`,
      params.customCatalog
    );
    if (customMatch) {
      const rec = createBomRecordFromSpec(params.projectId, customRecordToTrustedSpec(customMatch), qty, {
        isEssential: raw.isEssential !== false,
        notes: raw.notes?.slice(0, 500) || customMatch.compatibilityNotes || '',
      });
      mergedMap.set(rec.id, rec);
      groundedCount++;
      continue;
    }

    const slug = slugifyComponentId(raw.modelNumber || raw.componentName);
    const isUnknown = Boolean(raw.isUnknownSpec);
    if (isUnknown) unverifiedCount++;
    else groundedCount++;

    mergedMap.set(slug, {
      id: slug,
      projectId: params.projectId,
      componentKey: slug,
      name: raw.componentName.slice(0, 140),
      modelNumber: (raw.modelNumber || (isUnknown ? 'Verify model manually' : raw.componentName)).slice(0, 120),
      category: normalizeTrustedCategory(raw.category),
      requiredQuantity: qty,
      specifications: isUnknown
        ? 'Unverified custom/specialized item — verify datasheet & electrical specs before wiring.'
        : String(raw.specifications || '').slice(0, 500),
      voltageRating: isUnknown ? '' : String(raw.voltageRating || '').slice(0, 60),
      currentRating: isUnknown ? '' : String(raw.currentRating || '').slice(0, 60),
      pinNames: isUnknown
        ? []
        : Array.isArray(raw.pinNames)
        ? raw.pinNames.filter((p): p is string => typeof p === 'string').slice(0, 40)
        : [],
      estimatedPricePkr: Math.max(
        0,
        Math.round(Number(raw.estimatedPricePkr) || COMPONENT_ESTIMATED_PKR[slug] || 0)
      ),
      compatibleAlternatives: Array.isArray(raw.compatibleAlternatives)
        ? raw.compatibleAlternatives.filter((a): a is string => typeof a === 'string').slice(0, 10)
        : [],
      datasheetUrl: isUnknown ? '' : safeDatasheetUrl(raw.datasheetUrl) || '',
      virtualLabType: null,
      isEssential: raw.isEssential !== false,
      verificationStatus: isUnknown ? 'unverified-estimate' : 'ai-knowledge-verify',
      substitutedInventoryId: '',
      substitutedName: '',
      notes: String(raw.notes || (isUnknown ? 'Flagged for manual verification.' : '')).slice(0, 500),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // Ensure any deterministic Virtual Lab / essential seed items weren't dropped by the model
  for (const seed of deterministicBaseline) {
    if (!mergedMap.has(seed.id) && seed.isEssential) {
      mergedMap.set(seed.id, seed);
    }
  }

  return {
    bomItems: Array.from(mergedMap.values()).slice(0, 40),
    modelUsed,
    groundedCount,
    unverifiedCount,
  };
}

interface AiBuildEnrichmentRaw {
  overview: string;
  firmwareCode: string;
  installationGuide: string[];
  assemblyInstructions: string[];
  testingInstructions: string[];
  troubleshootingGuide: Array<{ issue: string; cause: string; solution: string }>;
}

export async function generateBuildFromInventoryWithFallback(params: {
  ai: GoogleGenAI;
  projectId: string;
  projectContext: ProjectContext;
  bomItems: ProjectBomRecord[];
  inventory: InventoryRecord[];
  allocations: InventoryAllocation[];
  language: 'en' | 'ur';
  abortSignal?: AbortSignal;
  isClientDisconnected?: () => boolean;
  timeouts?: VisionTimeoutOptions;
  fallbackConfig?: FallbackConfig;
  tracker?: ModelAvailabilityTracker;
  sleepFn?: (ms: number) => Promise<void>;
  logger?: Pick<Console, 'warn' | 'error' | 'info'>;
}): Promise<GeneratedBuildServiceResponse> {
  const project: Project = {
    id: params.projectId,
    context: params.projectContext,
    pinnedArtifacts: [],
    threads: {} as Project['threads'],
    customSectionPrompts: {},
    sectionSeenVersions: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const matchRows = matchBomToInventory(
    params.bomItems,
    params.inventory,
    params.allocations,
    params.projectId,
    params.projectContext
  );
  const readiness = computeProjectReadiness(matchRows, params.allocations, params.bomItems);

  // Build deterministic ERC-validated hardware wiring, pinout & baseline firmware first
  const basePackage = buildCompleteProjectPackageFromInventory(
    project,
    params.bomItems,
    params.inventory,
    params.allocations
  );

  const systemInstruction = [
    'You are RoboMentor.Ai Senior Embedded Systems & Robotics Build Architect.',
    'Given a verified pin-to-pin wiring table, BOM match statuses, and 3D lab netlist, generate:',
    '1. Concise project overview reflecting the actual available & substituted inventory.',
    '2. Complete, compilable Arduino/ESP32 .ino firmware whose pin numbers EXACTLY match the provided wiring table.',
    '3. Step-by-step installationGuide (IDE, board cores, libraries).',
    '4. Step-by-step assemblyInstructions matching the wiring table polarity & power rails.',
    '5. testingInstructions (multimeter checks, serial monitor verification, expected outputs).',
    '6. troubleshootingGuide tailored to the exact parts in the circuit.',
    params.language === 'ur'
      ? 'Write explanations/steps in clear Roman Urdu mixed with standard English technical terms.'
      : 'Write crisp, practical engineering English.',
  ].join('\n');

  const userPrompt = [
    `PROJECT: ${params.projectContext.name} | GOAL: ${params.projectContext.goal || 'Robotics project'}`,
    `READINESS: ${readiness.readinessPercent}% (${readiness.isReady ? 'READY' : 'INCOMPLETE'})`,
    '',
    'RESOLVED PIN-TO-PIN WIRING TABLE (MUST MATCH FIRMWARE):',
    ...(basePackage.wiringTable.length > 0
      ? basePackage.wiringTable.map(
          (w) => `- ${w.fromDevice}.${w.fromPin} -> ${w.toDevice}.${w.toPin} (${w.wireColorName}): ${w.note}`
        )
      : ['- No external peripheral wires']),
    '',
    'SUBSTITUTED COMPONENTS FROM INVENTORY:',
    ...(basePackage.substitutedComponents.length > 0
      ? basePackage.substitutedComponents.map((s) => `- ${s.from} -> ${s.to} (${s.reason})`)
      : ['- None']),
    '',
    'BASELINE DETERMINISTIC FIRMWARE TO REFINE FOR PROJECT LOGIC:',
    basePackage.firmwareCode,
  ].join('\n');

  const { data: aiData, modelUsed } = await invokeStructuredGeminiWithFallback<AiBuildEnrichmentRaw>({
    ai: params.ai,
    systemInstruction,
    userPrompt,
    schema: BUILD_PACKAGE_SCHEMA,
    logPrefix: 'GeminiInventoryBuild',
    abortSignal: params.abortSignal,
    isClientDisconnected: params.isClientDisconnected,
    timeouts: params.timeouts,
    fallbackConfig: params.fallbackConfig,
    tracker: params.tracker,
    sleepFn: params.sleepFn,
    logger: params.logger,
  });

  const finalCode =
    aiData?.firmwareCode && aiData.firmwareCode.trim().length > 40
      ? aiData.firmwareCode.trim()
      : basePackage.firmwareCode;

  const updatedLabState: VirtualLabWorkspaceState = {
    ...basePackage.labState,
    code: finalCode,
  };
  const diag = runCircuitDiagnostics(updatedLabState.components, updatedLabState.wires, updatedLabState.code);

  const buildPackage: InventoryBuildPackage = {
    ...basePackage,
    overview: aiData?.overview?.trim() || basePackage.overview,
    labState: updatedLabState,
    firmwareCode: finalCode,
    installationGuide:
      Array.isArray(aiData?.installationGuide) && aiData.installationGuide.length > 0
        ? aiData.installationGuide
        : basePackage.installationGuide,
    assemblyInstructions:
      Array.isArray(aiData?.assemblyInstructions) && aiData.assemblyInstructions.length > 0
        ? aiData.assemblyInstructions
        : basePackage.assemblyInstructions,
    testingInstructions:
      Array.isArray(aiData?.testingInstructions) && aiData.testingInstructions.length > 0
        ? aiData.testingInstructions
        : basePackage.testingInstructions,
    troubleshootingGuide:
      Array.isArray(aiData?.troubleshootingGuide) && aiData.troubleshootingGuide.length > 0
        ? aiData.troubleshootingGuide
        : basePackage.troubleshootingGuide,
    ercPassed: diag.passed,
    ercIssues: diag.issues.map((i) => `[${i.severity.toUpperCase()}] ${i.title}: ${i.detail}`),
  };

  return {
    buildPackage,
    readiness,
    modelUsed,
  };
}
