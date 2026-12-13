import {
  ExperienceLevel,
  MemoryCategory,
  MemoryConfidence,
  PinnedArtifact,
  ProjectContext,
  SectionId,
  SnapshotTrigger,
  UserPreferences,
} from '../types/workspace';

// Synchronized directly with firebase-blueprint.json
export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const ACTIVE_PROJECT_ID_PATTERN = /^[a-zA-Z0-9_\-]*$/;

export const BLUEPRINT_LIMITS = {
  uidMax: 128,
  emailMax: 320,
  displayNameMax: 120,
  photoUrlMax: 1024,
  activeProjectIdMax: 128,
  projectNameMax: 140,
  projectGoalMax: 2000,
  targetBoardsMax: 400,
  powerSourceMax: 400,
  sensorsMax: 800,
  constraintsMax: 800,
  toolchainMax: 200,
  artifactTitleMax: 160,
  artifactContentMax: 32000,
  changeSummaryMax: 500,
  customPromptMax: 12000,
  seenVersionsMaxKeys: 100,
  messageContentMax: 64000,
  clientTimestampMax: 64,
  memoryTitleMax: 140,
  memoryContentMax: 2000,
  memoryUseCountMax: 1000000,
  snapshotLabelMax: 160,
  snapshotMaxArtifacts: 40,
  preferredBoardsMax: 200,
  preferredToolchainMax: 120,
  primaryFocusMax: 120,
  customCompNameMax: 140,
  customCompModelMax: 120,
  customCompManufacturerMax: 120,
  customCompVoltageMax: 120,
  customCompSpecsMax: 1000,
  customCompDatasheetMax: 512,
  customCompCompatMax: 500,
  customCompPinsMax: 40,
  customCompMarkingsMax: 20,
  inventoryKeyMax: 120,
  inventoryNotesMax: 500,
  inventoryLabTypeMax: 80,
  inventoryAltsMax: 12,
  inventoryQtyMax: 100000,
  inventoryPriceMax: 10000000,
  supplierMax: 120,
  eventNoteMax: 500,
} as const;

export const VALID_SECTION_IDS: readonly SectionId[] = [
  'project-brief',
  'system-architecture',
  'components-bom',
  'circuit-design',
  'firmware',
  'robotics-control',
  'debugging',
  'test-bringup',
  'pcb-manufacturing',
] as const;

export const VALID_MEMORY_SOURCES: readonly (SectionId | 'global')[] = [
  'global',
  ...VALID_SECTION_IDS,
] as const;

export const VALID_MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  'preference',
  'hardware-decision',
  'pinout',
  'constraint',
  'lesson-learned',
] as const;

export const VALID_MEMORY_CONFIDENCES: readonly MemoryConfidence[] = [
  'explicit',
  'inferred',
] as const;

export const VALID_EXPERIENCE_LEVELS: readonly ExperienceLevel[] = [
  'Beginner',
  'Intermediate',
  'Advanced',
] as const;

export const VALID_ARTIFACT_KINDS: readonly PinnedArtifact['kind'][] = [
  'architecture',
  'pin-map',
  'power-budget',
  'bom',
  'circuit',
  'firmware',
  'notes',
  'kicad_pcb',
  'kicad_sch',
] as const;

export const VALID_SNAPSHOT_TRIGGERS: readonly SnapshotTrigger[] = [
  'initial',
  'context-edit',
  'pin-create',
  'pin-update',
  'pin-delete',
  'revert',
] as const;

export const VALID_CUSTOM_COMPONENT_CATEGORIES = [
  'Microcontroller',
  'Motor Driver',
  'Sensor',
  'Actuator',
  'Display',
  'Discrete / Passive',
  'Power & Prototyping',
  'Switching',
  'Communication',
  'Connector',
  'IC / Logic',
] as const;

export const VALID_CUSTOM_VERIFICATION_SOURCES = [
  'user-confirmed',
  'ai-lookup',
  'manual-entry',
] as const;

export const VALID_INVENTORY_VERIFICATION_SOURCES = [
  'verified-catalog',
  'verified-saved-db',
  'ai-lookup',
  'user-confirmed',
  'manual-entry',
  'unverified-estimate',
] as const;

export const VALID_BOM_VERIFICATION_STATUSES = [
  'verified-catalog',
  'verified-saved-db',
  'ai-search-grounded',
  'ai-knowledge-verify',
  'user-confirmed',
  'unverified-estimate',
] as const;

export const VALID_ALLOCATION_STATUSES = ['allocated', 'released'] as const;

export const VALID_INVENTORY_EVENT_TYPES = [
  'scan',
  'add',
  'adjust',
  'edit',
  'remove',
  'allocate',
  'release',
  'purchase',
  'substitute',
] as const;

export function clampString(value: string | undefined | null, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, BLUEPRINT_LIMITS.uidMax);
  if (cleaned.length >= 1 && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`;
}

export function sanitizeProjectContext(ctx: ProjectContext): ProjectContext {
  const level: ExperienceLevel = VALID_EXPERIENCE_LEVELS.includes(ctx.experienceLevel)
    ? ctx.experienceLevel
    : 'Intermediate';
  const name = clampString(ctx.name.trim(), BLUEPRINT_LIMITS.projectNameMax);
  const goal = clampString(ctx.goal.trim(), BLUEPRINT_LIMITS.projectGoalMax);
  return {
    name: name || 'Untitled Hardware Project',
    goal: goal || 'Hardware engineering workspace',
    targetBoards: clampString(ctx.targetBoards, BLUEPRINT_LIMITS.targetBoardsMax),
    powerSourceAndRails: clampString(ctx.powerSourceAndRails, BLUEPRINT_LIMITS.powerSourceMax),
    sensorsAndActuators: clampString(ctx.sensorsAndActuators, BLUEPRINT_LIMITS.sensorsMax),
    constraints: clampString(ctx.constraints, BLUEPRINT_LIMITS.constraintsMax),
    experienceLevel: level,
    toolchain: clampString(ctx.toolchain, BLUEPRINT_LIMITS.toolchainMax),
  };
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  defaultDifficulty: 'Intermediate',
  preferredBoards: 'ESP32, Arduino',
  preferredToolchain: 'PlatformIO / Arduino IDE',
  primaryFocus: 'Autonomous Robotics & Sensor Systems',
  onboardingCompleted: false,
};

export function sanitizeUserPreferences(
  prefs: Partial<UserPreferences> | undefined | null
): UserPreferences {
  const level: ExperienceLevel =
    prefs?.defaultDifficulty && VALID_EXPERIENCE_LEVELS.includes(prefs.defaultDifficulty)
      ? prefs.defaultDifficulty
      : DEFAULT_USER_PREFERENCES.defaultDifficulty;
  return {
    defaultDifficulty: level,
    preferredBoards: clampString(
      (prefs?.preferredBoards ?? DEFAULT_USER_PREFERENCES.preferredBoards).trim(),
      BLUEPRINT_LIMITS.preferredBoardsMax
    ),
    preferredToolchain: clampString(
      (prefs?.preferredToolchain ?? DEFAULT_USER_PREFERENCES.preferredToolchain).trim(),
      BLUEPRINT_LIMITS.preferredToolchainMax
    ),
    primaryFocus: clampString(
      (prefs?.primaryFocus ?? DEFAULT_USER_PREFERENCES.primaryFocus).trim(),
      BLUEPRINT_LIMITS.primaryFocusMax
    ),
    onboardingCompleted: Boolean(prefs?.onboardingCompleted),
  };
}

export function validateProjectContextInput(ctx: ProjectContext): string | null {
  if (!ctx.name.trim() || !ctx.goal.trim()) {
    return 'Project name and goal are required.';
  }
  if (ctx.name.trim().length > BLUEPRINT_LIMITS.projectNameMax) {
    return `Project name must be ${BLUEPRINT_LIMITS.projectNameMax} characters or fewer.`;
  }
  if (ctx.goal.trim().length > BLUEPRINT_LIMITS.projectGoalMax) {
    return `Project goal must be ${BLUEPRINT_LIMITS.projectGoalMax} characters or fewer.`;
  }
  if (ctx.targetBoards.length > BLUEPRINT_LIMITS.targetBoardsMax) {
    return `Target boards must be ${BLUEPRINT_LIMITS.targetBoardsMax} characters or fewer.`;
  }
  if (ctx.powerSourceAndRails.length > BLUEPRINT_LIMITS.powerSourceMax) {
    return `Power source & rails must be ${BLUEPRINT_LIMITS.powerSourceMax} characters or fewer.`;
  }
  if (ctx.sensorsAndActuators.length > BLUEPRINT_LIMITS.sensorsMax) {
    return `Sensors & actuators must be ${BLUEPRINT_LIMITS.sensorsMax} characters or fewer.`;
  }
  if (ctx.constraints.length > BLUEPRINT_LIMITS.constraintsMax) {
    return `Constraints must be ${BLUEPRINT_LIMITS.constraintsMax} characters or fewer.`;
  }
  if (ctx.toolchain.length > BLUEPRINT_LIMITS.toolchainMax) {
    return `Toolchain must be ${BLUEPRINT_LIMITS.toolchainMax} characters or fewer.`;
  }
  if (!VALID_EXPERIENCE_LEVELS.includes(ctx.experienceLevel)) {
    return 'Invalid experience level.';
  }
  return null;
}

export function validateMemoryInput(input: {
  title: string;
  content: string;
  category: MemoryCategory;
}): string | null {
  if (!input.title.trim() || !input.content.trim()) {
    return 'Memory title and details are required.';
  }
  if (input.title.trim().length > BLUEPRINT_LIMITS.memoryTitleMax) {
    return `Memory title must be ${BLUEPRINT_LIMITS.memoryTitleMax} characters or fewer.`;
  }
  if (input.content.trim().length > BLUEPRINT_LIMITS.memoryContentMax) {
    return `Memory details must be ${BLUEPRINT_LIMITS.memoryContentMax} characters or fewer.`;
  }
  if (!VALID_MEMORY_CATEGORIES.includes(input.category)) {
    return 'Invalid memory category.';
  }
  return null;
}

export function clampSeenArtifactVersions(
  versions: Record<string, number>
): Record<string, number> {
  const entries = Object.entries(versions)
    .filter(([k, v]) => ID_PATTERN.test(k) && typeof v === 'number' && Number.isFinite(v))
    .slice(0, BLUEPRINT_LIMITS.seenVersionsMaxKeys);
  return Object.fromEntries(entries);
}
