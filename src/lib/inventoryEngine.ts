import { PinnedArtifact, Project, ProjectContext } from '../types/workspace';
import { runCircuitDiagnostics } from './virtualLabEngine';
import {
  COMPONENT_DEF_MAP,
  getPlacedComponentDef,
  PlacedComponent,
  VirtualComponentType,
  VirtualLabWorkspaceState,
} from './virtualLabLibrary';
import {
  COMPONENT_ESTIMATED_PKR,
  CustomComponentRecord,
  customRecordToTrustedSpec,
  DetectedComponentResult,
  inferPinDirection,
  matchCustomComponentRecord,
  matchTrustedComponentId,
  normalizeTrustedCategory,
  safeDatasheetUrl,
  slugifyComponentId,
  TRUSTED_COMPONENT_SPECS,
  TrustedComponentSpec,
  TrustedPinSpec,
  VerificationStatus,
  VisionComponentCategory,
  WiringTableRow,
} from './visionComponentDb';
import { ScannedCartItem } from './visionProjectBuilder';

export type InventoryVerificationSource =
  | 'verified-catalog'
  | 'verified-saved-db'
  | 'ai-lookup'
  | 'user-confirmed'
  | 'manual-entry'
  | 'unverified-estimate';

export type BomMatchStatus = 'available' | 'missing' | 'insufficient' | 'incompatible';

export type InventoryEventType =
  | 'scan'
  | 'add'
  | 'adjust'
  | 'edit'
  | 'remove'
  | 'allocate'
  | 'release'
  | 'purchase'
  | 'substitute';

export interface InventoryRecord {
  id: string;
  componentKey: string;
  customComponentId: string;
  name: string;
  modelNumber: string;
  category: VisionComponentCategory;
  manufacturer: string;
  operatingVoltage: string;
  logicVoltage: string;
  currentRating: string;
  specifications: string;
  pins: TrustedPinSpec[];
  pinNames: string[];
  totalQuantity: number;
  estimatedPricePkr: number;
  compatibleAlternatives: string[];
  datasheetUrl: string;
  visibleMarkings: string[];
  verificationSource: InventoryVerificationSource;
  virtualLabType: VirtualComponentType | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBomRecord {
  id: string;
  projectId: string;
  componentKey: string;
  name: string;
  modelNumber: string;
  category: VisionComponentCategory;
  requiredQuantity: number;
  specifications: string;
  voltageRating: string;
  currentRating: string;
  pinNames: string[];
  estimatedPricePkr: number;
  compatibleAlternatives: string[];
  datasheetUrl: string;
  virtualLabType: VirtualComponentType | null;
  isEssential: boolean;
  verificationStatus: VerificationStatus;
  substitutedInventoryId: string;
  substitutedName: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryAllocation {
  id: string;
  projectId: string;
  inventoryItemId: string;
  bomItemId: string;
  componentName: string;
  quantityAllocated: number;
  status: 'allocated' | 'released';
  createdAt: string;
  updatedAt: string;
}

export interface InventoryEventRecord {
  id: string;
  eventType: InventoryEventType;
  inventoryItemId: string;
  projectId: string;
  projectName: string;
  componentName: string;
  modelNumber: string;
  quantityDelta: number;
  unitPricePkr: number;
  totalCostPkr: number;
  supplier: string;
  note: string;
  createdAt: string;
}

export interface InventoryAvailabilityEntry {
  inventoryItemId: string;
  totalQuantity: number;
  allocatedActiveTotal: number;
  allocatedToOtherProjects: number;
  allocatedToCurrentProject: number;
  availableQuantity: number;
  otherProjectIds: string[];
}

export interface AlternativeStockOption {
  inventoryItem: InventoryRecord;
  availableQty: number;
  reason: string;
}

export interface InventoryMatchRow {
  bomItem: ProjectBomRecord;
  matchedInventory?: InventoryRecord;
  status: BomMatchStatus;
  requiredQty: number;
  ownedTotalQty: number;
  allocatedToOtherProjectsQty: number;
  allocatedToThisProjectQty: number;
  availableUnreservedQty: number;
  effectiveAvailableForProject: number;
  remainingToAcquireQty: number;
  remainingAfterUseQty: number;
  compatibilityNote?: string;
  alternativesInInventory: AlternativeStockOption[];
  catalogAlternatives: string[];
  estimatedMissingCostPkr: number;
}

export interface ProjectReadinessSummary {
  totalRequiredComponents: number;
  totalRequiredUnits: number;
  availableComponentsCount: number;
  missingComponentsCount: number;
  insufficientComponentsCount: number;
  incompatibleComponentsCount: number;
  allocatedUnitsCount: number;
  essentialMissingCount: number;
  estimatedPurchaseCostPkr: number;
  readinessPercent: number;
  isReady: boolean;
  hasAllAllocated: boolean;
  blockingReasons: string[];
  compatibleAlternativesCount: number;
}

export interface InventoryBuildPackage {
  projectTitle: string;
  overview: string;
  readinessNote: string;
  labState: VirtualLabWorkspaceState;
  wiringTable: WiringTableRow[];
  pinMapMarkdown: string;
  firmwareCode: string;
  firmwareFilename: string;
  installationGuide: string[];
  assemblyInstructions: string[];
  testingInstructions: string[];
  troubleshootingGuide: Array<{ issue: string; cause: string; solution: string }>;
  ercPassed: boolean;
  ercIssues: string[];
  substitutedComponents: Array<{ from: string; to: string; reason: string }>;
}

const KNOWN_ALTERNATIVE_GROUPS: Record<string, string[]> = {
  'arduino-uno': ['arduino-nano', 'arduino-mega', 'esp32-devkit'],
  'arduino-nano': ['arduino-uno', 'arduino-mega', 'esp32-devkit'],
  'arduino-mega': ['arduino-uno', 'arduino-nano'],
  'esp32-devkit': ['esp32-cam', 'arduino-uno', 'arduino-nano'],
  led: ['led-red', 'led-green', 'led-yellow', 'led-blue'],
  'led-red': ['led-green', 'led-yellow', 'led-blue', 'led'],
  'led-green': ['led-red', 'led-yellow', 'led-blue', 'led'],
  'led-yellow': ['led-red', 'led-green', 'led-blue', 'led'],
  'led-blue': ['led-red', 'led-green', 'led-yellow', 'led'],
  'resistor-220': ['resistor-1k', 'resistor-10k'],
  'resistor-1k': ['resistor-220', 'resistor-10k'],
  dht11: ['dht22', 'bme280'],
  dht22: ['dht11', 'bme280'],
  'relay-module': ['npn-transistor'],
  'npn-transistor': ['relay-module'],
  'oled-ssd1306': ['lcd-16x2-i2c', 'lcd-16x2'],
  'lcd-16x2-i2c': ['oled-ssd1306'],
  'lcd-16x2': ['oled-ssd1306'],
  'ultrasonic-hcsr04': ['ir-sensor'],
  hcsr04: ['ir-sensor'],
  'ir-sensor': ['ultrasonic-hcsr04', 'pir-sensor'],
  'l298n-driver': ['l293d-driver', 'tb6612fng-driver'],
  l298n: ['l293d-driver', 'tb6612fng-driver'],
};

const CANONICAL_KEY_ALIASES: Record<string, string> = {
  hcsr04: 'ultrasonic-hcsr04',
  l298n: 'l298n-driver',
  'lcd-16x2': 'lcd-16x2-i2c',
};

function canonicalKey(raw: string | undefined | null): string {
  const k = (raw || '').toLowerCase().trim();
  return CANONICAL_KEY_ALIASES[k] || k;
}

function normText(s: string | undefined | null): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildAllocationDocId(projectId: string, bomItemId: string): string {
  const p = projectId.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 60) || 'proj';
  const b = bomItemId.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 60) || 'bom';
  return `${p}__${b}`;
}

export function getCatalogCompatibleAlternatives(componentKey: string, name: string): string[] {
  const matchedKey =
    componentKey in TRUSTED_COMPONENT_SPECS
      ? componentKey
      : canonicalKey(componentKey) in TRUSTED_COMPONENT_SPECS
      ? canonicalKey(componentKey)
      : matchTrustedComponentId(name || componentKey) || '';
  if (!matchedKey) return [];
  const altKeys = KNOWN_ALTERNATIVE_GROUPS[matchedKey] || [];
  return altKeys
    .map((k) => TRUSTED_COMPONENT_SPECS[k]?.name || k)
    .filter(Boolean)
    .slice(0, 8);
}

export function computeInventoryAvailability(
  inventory: InventoryRecord[],
  allocations: InventoryAllocation[],
  currentProjectId?: string
): Map<string, InventoryAvailabilityEntry> {
  const map = new Map<string, InventoryAvailabilityEntry>();

  const activeByItem = new Map<string, InventoryAllocation[]>();
  for (const alloc of allocations) {
    if (alloc.status !== 'allocated' || alloc.quantityAllocated <= 0) continue;
    const arr = activeByItem.get(alloc.inventoryItemId) || [];
    arr.push(alloc);
    activeByItem.set(alloc.inventoryItemId, arr);
  }

  for (const item of inventory) {
    const itemAllocs = activeByItem.get(item.id) || [];
    let allocatedActiveTotal = 0;
    let allocatedToOtherProjects = 0;
    let allocatedToCurrentProject = 0;
    const otherProjectIds = new Set<string>();

    for (const alloc of itemAllocs) {
      allocatedActiveTotal += alloc.quantityAllocated;
      if (currentProjectId && alloc.projectId === currentProjectId) {
        allocatedToCurrentProject += alloc.quantityAllocated;
      } else {
        allocatedToOtherProjects += alloc.quantityAllocated;
        otherProjectIds.add(alloc.projectId);
      }
    }

    const total = Math.max(0, Math.floor(item.totalQuantity || 0));
    const availableQuantity = Math.max(0, total - allocatedActiveTotal);

    map.set(item.id, {
      inventoryItemId: item.id,
      totalQuantity: total,
      allocatedActiveTotal,
      allocatedToOtherProjects,
      allocatedToCurrentProject,
      availableQuantity,
      otherProjectIds: Array.from(otherProjectIds),
    });
  }

  return map;
}

export function matchInventoryRecordForBomItem(
  bomItem: Pick<
    ProjectBomRecord,
    'componentKey' | 'name' | 'modelNumber' | 'substitutedInventoryId'
  >,
  inventory: InventoryRecord[]
): InventoryRecord | undefined {
  if (bomItem.substitutedInventoryId) {
    const directSub = inventory.find((inv) => inv.id === bomItem.substitutedInventoryId);
    if (directSub) return directSub;
  }

  const keyLower = canonicalKey(bomItem.componentKey);
  const modelNorm = normText(bomItem.modelNumber);
  const nameNorm = normText(bomItem.name);

  if (keyLower && keyLower !== 'custom' && keyLower !== 'unknown') {
    const byKey = inventory.find((inv) => {
      const invKey = canonicalKey(inv.componentKey);
      return (
        invKey === keyLower ||
        inv.id.toLowerCase() === keyLower ||
        inv.customComponentId.toLowerCase() === keyLower
      );
    });
    if (byKey) return byKey;
  }

  if (modelNorm && modelNorm !== 'generic' && modelNorm !== 'uncertain unconfirmed' && modelNorm !== 'verify model manually') {
    const byModel = inventory.find((inv) => {
      const invModel = normText(inv.modelNumber);
      return (
        invModel.length >= 3 &&
        (invModel === modelNorm || (modelNorm.length >= 4 && invModel.includes(modelNorm)))
      );
    });
    if (byModel) return byModel;
  }

  if (nameNorm) {
    const byName = inventory.find((inv) => {
      const invName = normText(inv.name);
      return (
        invName === nameNorm ||
        (nameNorm.length >= 4 && (invName.includes(nameNorm) || nameNorm.includes(invName)))
      );
    });
    if (byName) return byName;
  }

  // Only match generic LEDs / catalog synonyms via trusted matcher when componentKey matches too
  const trustedBomId =
    keyLower in TRUSTED_COMPONENT_SPECS
      ? keyLower
      : matchTrustedComponentId(`${bomItem.name}`);
  if (trustedBomId) {
    const byTrusted = inventory.find((inv) => {
      const invCanon = canonicalKey(inv.componentKey);
      if (invCanon && invCanon !== trustedBomId && invCanon in TRUSTED_COMPONENT_SPECS) {
        return false;
      }
      // Do not conflate explicitly colored LEDs unless generic 'led' is requested
      if (
        trustedBomId.startsWith('led-') &&
        invCanon.startsWith('led-') &&
        invCanon !== trustedBomId
      ) {
        return false;
      }
      return (
        invCanon === trustedBomId ||
        matchTrustedComponentId(inv.name) === trustedBomId
      );
    });
    if (byTrusted) return byTrusted;
  }

  return undefined;
}

function parseVoltageNumbers(raw: string): { supports33: boolean; supports5: boolean; requiresHigher: boolean } {
  const txt = (raw || '').toLowerCase();
  const has33 = /3\.3\s*v|3v3|1\.8\s*[-–]\s*5|3\.0\s*[-–]\s*5|3\.3\s*[-–]\s*5/.test(txt);
  const has5 = /\b5\s*v|5\.0\s*v|ttl|3\.3\s*[-–]\s*5|4\.5|4\.8/.test(txt);
  const requiresHigher = /\b(12\s*v|24\s*v|7\s*[-–]\s*12\s*v)\b/.test(txt) && !has33 && !has5;
  return { supports33: has33, supports5: has5, requiresHigher };
}

export function detectHardwareCompatibility(
  bomItem: ProjectBomRecord,
  matchedInv: InventoryRecord | undefined,
  projectContext?: Partial<ProjectContext>
): { compatible: boolean; reason?: string } {
  if (!matchedInv) return { compatible: true };

  const targetBoardStr = `${projectContext?.targetBoards || ''} ${projectContext?.powerSourceAndRails || ''}`.toLowerCase();
  const boardIs33Only =
    /(esp32|raspberry\s*pi|pico|stm32|3\.3v logic|not 5v tolerant)/i.test(targetBoardStr) &&
    !/(arduino\s*uno|arduino\s*nano|arduino\s*mega)/i.test(targetBoardStr);

  const invLogic = `${matchedInv.logicVoltage} ${matchedInv.operatingVoltage} ${matchedInv.specifications}`;
  const vInfo = parseVoltageNumbers(invLogic);

  if (
    boardIs33Only &&
    matchedInv.category !== 'Microcontroller' &&
    matchedInv.category !== 'Power & Prototyping' &&
    matchedInv.category !== 'Discrete / Passive' &&
    vInfo.supports5 &&
    !vInfo.supports33 &&
    !/3\.3v|level shifter|voltage divider/i.test(invLogic)
  ) {
    return {
      compatible: false,
      reason: `${matchedInv.name} uses ${matchedInv.operatingVoltage || '5V'} logic while target board is 3.3V (${projectContext?.targetBoards || 'ESP32/Pi'}). Requires a level shifter or 3.3V-compatible variant.`,
    };
  }

  const isPassiveOrForwardDrop =
    matchedInv.category === 'Discrete / Passive' ||
    matchedInv.category === 'Power & Prototyping' ||
    /\b(led|diode|resistor|capacitor|breadboard|jumper)\b/i.test(`${bomItem.name} ${matchedInv.name}`) ||
    /forward\s*drop/i.test(bomItem.voltageRating);

  if (isPassiveOrForwardDrop) {
    return { compatible: true };
  }

  const bomVoltage = parseVoltageNumbers(bomItem.voltageRating);
  if (
    bomItem.voltageRating &&
    bomVoltage.supports33 &&
    !bomVoltage.supports5 &&
    vInfo.supports5 &&
    !vInfo.supports33
  ) {
    return {
      compatible: false,
      reason: `Voltage mismatch: project requires ${bomItem.voltageRating}, but inventory item is ${matchedInv.operatingVoltage}.`,
    };
  }

  return { compatible: true };
}

export function findCompatibleInventoryAlternatives(
  bomItem: ProjectBomRecord,
  inventory: InventoryRecord[],
  availabilityMap: Map<string, InventoryAvailabilityEntry>,
  excludeInventoryId?: string
): AlternativeStockOption[] {
  const candidates: AlternativeStockOption[] = [];
  const seen = new Set<string>();
  const keyLower = (bomItem.componentKey || '').toLowerCase();
  const knownAltKeys = new Set(KNOWN_ALTERNATIVE_GROUPS[keyLower] || []);
  const explicitAltNames = bomItem.compatibleAlternatives.map((a) => normText(a));

  for (const inv of inventory) {
    if (inv.id === excludeInventoryId) continue;
    const avail = availabilityMap.get(inv.id)?.availableQuantity ?? 0;
    if (avail <= 0) continue;

    let reason = '';
    const invKey = inv.componentKey.toLowerCase();
    const invNorm = normText(`${inv.name} ${inv.modelNumber}`);

    if (knownAltKeys.has(invKey)) {
      reason = `Compatible catalog alternative in stock (${inv.operatingVoltage || 'verified'})`;
    } else if (
      explicitAltNames.some((alt) => alt.length >= 3 && (invNorm.includes(alt) || alt.includes(invNorm)))
    ) {
      reason = `Matches listed compatible alternative (${inv.name})`;
    } else if (
      inv.compatibleAlternatives.some((a) => normText(a).includes(normText(bomItem.name)))
    ) {
      reason = `Cross-listed compatible part (${inv.name})`;
    } else if (
      inv.category === bomItem.category &&
      bomItem.category === 'Discrete / Passive' &&
      /resistor/i.test(bomItem.name) &&
      /resistor/i.test(inv.name)
    ) {
      reason = `Substitute resistor value available in inventory (${inv.name})`;
    }

    if (reason && !seen.has(inv.id)) {
      seen.add(inv.id);
      candidates.push({ inventoryItem: inv, availableQty: avail, reason });
    }
  }

  return candidates.sort((a, b) => b.availableQty - a.availableQty);
}

export function matchBomToInventory(
  bomItems: ProjectBomRecord[],
  inventory: InventoryRecord[],
  allocations: InventoryAllocation[],
  projectId: string,
  projectContext?: Partial<ProjectContext>
): InventoryMatchRow[] {
  const availabilityMap = computeInventoryAvailability(inventory, allocations, projectId);

  return bomItems.map((bomItem) => {
    const matchedInventory = matchInventoryRecordForBomItem(bomItem, inventory);
    const availEntry = matchedInventory ? availabilityMap.get(matchedInventory.id) : undefined;
    const ownedTotalQty = availEntry?.totalQuantity ?? 0;
    const allocatedToOtherProjectsQty = availEntry?.allocatedToOtherProjects ?? 0;
    const allocatedToThisProjectQty = matchedInventory
      ? allocations
          .filter(
            (a) =>
              a.status === 'allocated' &&
              a.projectId === projectId &&
              (a.bomItemId === bomItem.id || a.inventoryItemId === matchedInventory.id)
          )
          .reduce((sum, a) => sum + a.quantityAllocated, 0)
      : 0;
    const availableUnreservedQty = availEntry?.availableQuantity ?? 0;
    const effectiveAvailableForProject = availableUnreservedQty + allocatedToThisProjectQty;
    const requiredQty = Math.max(1, Math.floor(bomItem.requiredQuantity || 1));

    const compat = detectHardwareCompatibility(bomItem, matchedInventory, projectContext);

    let status: BomMatchStatus;
    if (!matchedInventory || effectiveAvailableForProject === 0) {
      status = 'missing';
    } else if (!compat.compatible) {
      status = 'incompatible';
    } else if (effectiveAvailableForProject < requiredQty) {
      status = 'insufficient';
    } else {
      status = 'available';
    }

    const remainingToAcquireQty =
      status === 'incompatible'
        ? requiredQty
        : Math.max(0, requiredQty - effectiveAvailableForProject);
    const additionalNeededFromPool = Math.max(0, requiredQty - allocatedToThisProjectQty);
    const remainingAfterUseQty =
      status === 'available'
        ? Math.max(0, availableUnreservedQty - additionalNeededFromPool)
        : availableUnreservedQty;

    const unitPrice = Math.max(
      0,
      bomItem.estimatedPricePkr || matchedInventory?.estimatedPricePkr || 150
    );
    const estimatedMissingCostPkr = remainingToAcquireQty * unitPrice;

    const alternativesInInventory = findCompatibleInventoryAlternatives(
      bomItem,
      inventory,
      availabilityMap,
      matchedInventory?.id
    );
    const catalogAlternatives =
      bomItem.compatibleAlternatives.length > 0
        ? bomItem.compatibleAlternatives
        : getCatalogCompatibleAlternatives(bomItem.componentKey, bomItem.name);

    return {
      bomItem,
      matchedInventory,
      status,
      requiredQty,
      ownedTotalQty,
      allocatedToOtherProjectsQty,
      allocatedToThisProjectQty,
      availableUnreservedQty,
      effectiveAvailableForProject,
      remainingToAcquireQty,
      remainingAfterUseQty,
      compatibilityNote: compat.reason,
      alternativesInInventory,
      catalogAlternatives,
      estimatedMissingCostPkr,
    };
  });
}

export function computeProjectReadiness(
  matchRows: InventoryMatchRow[],
  allocations: InventoryAllocation[],
  bomItems: ProjectBomRecord[]
): ProjectReadinessSummary {
  const totalRequiredComponents = bomItems.length;
  let totalRequiredUnits = 0;
  let availableComponentsCount = 0;
  let missingComponentsCount = 0;
  let insufficientComponentsCount = 0;
  let incompatibleComponentsCount = 0;
  let essentialMissingCount = 0;
  let estimatedPurchaseCostPkr = 0;
  let compatibleAlternativesCount = 0;
  let satisfiedUnits = 0;

  const blockingReasons: string[] = [];

  for (const row of matchRows) {
    totalRequiredUnits += row.requiredQty;
    if (row.alternativesInInventory.length > 0) {
      compatibleAlternativesCount += row.alternativesInInventory.length;
    }

    if (row.status === 'available') {
      availableComponentsCount++;
      satisfiedUnits += row.requiredQty;
    } else {
      if (row.status === 'missing') missingComponentsCount++;
      if (row.status === 'insufficient') insufficientComponentsCount++;
      if (row.status === 'incompatible') incompatibleComponentsCount++;

      const covered =
        row.status === 'incompatible'
          ? 0
          : Math.min(row.requiredQty, row.effectiveAvailableForProject);
      satisfiedUnits += covered;
      estimatedPurchaseCostPkr += row.estimatedMissingCostPkr;

      if (row.bomItem.isEssential) {
        essentialMissingCount++;
        if (row.status === 'missing') {
          blockingReasons.push(`Missing essential component: ${row.bomItem.name} (need ×${row.requiredQty})`);
        } else if (row.status === 'insufficient') {
          blockingReasons.push(
            `Insufficient stock for ${row.bomItem.name}: have ${row.effectiveAvailableForProject}, need ${row.requiredQty}`
          );
        } else if (row.status === 'incompatible') {
          blockingReasons.push(
            `Incompatible part for ${row.bomItem.name}: ${row.compatibilityNote || 'Voltage/interface mismatch'}`
          );
        }
      }
    }
  }

  const allocatedUnitsCount = allocations
    .filter((a) => a.status === 'allocated')
    .reduce((sum, a) => sum + Math.max(0, a.quantityAllocated), 0);

  const readinessPercent =
    totalRequiredUnits > 0
      ? Math.round((satisfiedUnits / totalRequiredUnits) * 100)
      : 0;

  const hasAllAllocated =
    matchRows.length > 0 &&
    matchRows.every((r) => !r.bomItem.isEssential || r.allocatedToThisProjectQty >= r.requiredQty);

  const isReady =
    totalRequiredComponents > 0 &&
    essentialMissingCount === 0 &&
    incompatibleComponentsCount === 0 &&
    missingComponentsCount === 0 &&
    insufficientComponentsCount === 0;

  return {
    totalRequiredComponents,
    totalRequiredUnits,
    availableComponentsCount,
    missingComponentsCount,
    insufficientComponentsCount,
    incompatibleComponentsCount,
    allocatedUnitsCount,
    essentialMissingCount,
    estimatedPurchaseCostPkr,
    readinessPercent,
    isReady,
    hasAllAllocated,
    blockingReasons,
    compatibleAlternativesCount,
  };
}

export function canAllocateQuantity(
  inventoryItem: InventoryRecord,
  requestedDelta: number,
  allocations: InventoryAllocation[]
): { allowed: boolean; availableBefore: number; reason?: string } {
  const activeAllocated = allocations
    .filter((a) => a.status === 'allocated' && a.inventoryItemId === inventoryItem.id)
    .reduce((sum, a) => sum + a.quantityAllocated, 0);
  const availableBefore = Math.max(0, inventoryItem.totalQuantity - activeAllocated);
  if (requestedDelta <= 0) {
    return { allowed: true, availableBefore };
  }
  if (requestedDelta > availableBefore) {
    return {
      allowed: false,
      availableBefore,
      reason: `Cannot allocate ×${requestedDelta} of ${inventoryItem.name}; only ×${availableBefore} unallocated unit(s) remain.`,
    };
  }
  return { allowed: true, availableBefore };
}

export function buildAllocationPlan(
  bomItems: ProjectBomRecord[],
  inventory: InventoryRecord[],
  allocations: InventoryAllocation[],
  projectId: string
): {
  allocationsToWrite: InventoryAllocation[];
  shortages: Array<{ bomItem: ProjectBomRecord; needed: number; available: number }>;
} {
  const nowIso = new Date().toISOString();
  const availabilityMap = computeInventoryAvailability(inventory, allocations, projectId);
  const runningRemaining = new Map<string, number>();
  for (const [id, entry] of availabilityMap.entries()) {
    runningRemaining.set(id, entry.availableQuantity);
  }

  const allocationsToWrite: InventoryAllocation[] = [];
  const shortages: Array<{ bomItem: ProjectBomRecord; needed: number; available: number }> = [];

  for (const bomItem of bomItems) {
    const matched = matchInventoryRecordForBomItem(bomItem, inventory);
    if (!matched) {
      shortages.push({ bomItem, needed: bomItem.requiredQuantity, available: 0 });
      continue;
    }

    const existingForBom = allocations.find(
      (a) => a.status === 'allocated' && a.projectId === projectId && a.bomItemId === bomItem.id
    );
    const alreadyForBom = existingForBom?.quantityAllocated ?? 0;
    const poolAvailable = runningRemaining.get(matched.id) ?? 0;
    const maxForThisBom = alreadyForBom + poolAvailable;
    const targetAlloc = Math.min(bomItem.requiredQuantity, maxForThisBom);

    if (targetAlloc < bomItem.requiredQuantity) {
      shortages.push({
        bomItem,
        needed: bomItem.requiredQuantity,
        available: maxForThisBom,
      });
    }

    if (targetAlloc > 0) {
      const deltaFromPool = Math.max(0, targetAlloc - alreadyForBom);
      runningRemaining.set(matched.id, Math.max(0, poolAvailable - deltaFromPool));
      allocationsToWrite.push({
        id: buildAllocationDocId(projectId, bomItem.id),
        projectId,
        inventoryItemId: matched.id,
        bomItemId: bomItem.id,
        componentName: matched.name,
        quantityAllocated: targetAlloc,
        status: 'allocated',
        createdAt: existingForBom?.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }
  }

  return { allocationsToWrite, shortages };
}

function buildSpecLookupList(customComponents: CustomComponentRecord[]): TrustedComponentSpec[] {
  const map = new Map<string, TrustedComponentSpec>();
  for (const [id, spec] of Object.entries(TRUSTED_COMPONENT_SPECS)) {
    map.set(id, spec);
  }
  for (const rec of customComponents) {
    if (rec?.id && !map.has(rec.id)) {
      map.set(rec.id, customRecordToTrustedSpec(rec));
    }
  }
  return Array.from(map.values());
}

export function createBomRecordFromSpec(
  projectId: string,
  spec: TrustedComponentSpec,
  requiredQuantity: number,
  options?: { isEssential?: boolean; notes?: string; idSuffix?: string }
): ProjectBomRecord {
  const nowIso = new Date().toISOString();
  const baseSlug = slugifyComponentId(spec.id || spec.modelNumber || spec.name);
  const id = options?.idSuffix ? `${baseSlug}-${options.idSuffix}` : baseSlug;
  return {
    id,
    projectId,
    componentKey: spec.id,
    name: spec.name,
    modelNumber: spec.modelNumber || spec.name,
    category: normalizeTrustedCategory(spec.category),
    requiredQuantity: Math.max(1, Math.floor(requiredQuantity || 1)),
    specifications: spec.electricalSpecs || spec.description.en,
    voltageRating: spec.operatingVoltage || spec.logicVoltage || 'Verify datasheet',
    currentRating: spec.currentRating || '',
    pinNames: spec.pins.map((p) => p.pinName).slice(0, 40),
    estimatedPricePkr: spec.estimatedPricePkr ?? COMPONENT_ESTIMATED_PKR[spec.id] ?? 200,
    compatibleAlternatives: getCatalogCompatibleAlternatives(spec.id, spec.name),
    datasheetUrl: safeDatasheetUrl(spec.datasheetUrl) || '',
    virtualLabType: spec.virtualLabType ?? null,
    isEssential: options?.isEssential ?? true,
    verificationStatus: spec.isCustomCatalog ? 'verified-saved-db' : 'verified-catalog',
    substitutedInventoryId: '',
    substitutedName: '',
    notes: options?.notes || spec.compatibilityNotes || spec.externalPowerNote || '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function generateDeterministicProjectBom(
  project: Project,
  customComponents: CustomComponentRecord[] = [],
  labState?: VirtualLabWorkspaceState
): ProjectBomRecord[] {
  const nowIso = new Date().toISOString();
  const byKey = new Map<string, ProjectBomRecord>();

  const addSpecItem = (spec: TrustedComponentSpec, qty: number, essential: boolean, notes = '') => {
    const existing = byKey.get(spec.id);
    if (existing) {
      existing.requiredQuantity = Math.max(existing.requiredQuantity, qty);
      if (essential) existing.isEssential = true;
      return;
    }
    byKey.set(spec.id, createBomRecordFromSpec(project.id, spec, qty, { isEssential: essential, notes }));
  };

  const addUnknownItem = (rawName: string, qty: number, essential: boolean, notes = '') => {
    const cleanName = rawName.trim().slice(0, 140);
    if (!cleanName || cleanName.length < 2) return;
    const slug = slugifyComponentId(cleanName);
    const existing = byKey.get(slug);
    if (existing) {
      existing.requiredQuantity = Math.max(existing.requiredQuantity, qty);
      return;
    }
    byKey.set(slug, {
      id: slug,
      projectId: project.id,
      componentKey: slug,
      name: cleanName,
      modelNumber: 'Verify model manually',
      category: 'IC / Logic',
      requiredQuantity: Math.max(1, qty),
      specifications: 'Unverified custom/non-catalog item — verify datasheet & electrical specs before wiring.',
      voltageRating: '',
      currentRating: '',
      pinNames: [],
      estimatedPricePkr: 0,
      compatibleAlternatives: [],
      datasheetUrl: '',
      virtualLabType: null,
      isEssential: essential,
      verificationStatus: 'unverified-estimate',
      substitutedInventoryId: '',
      substitutedName: '',
      notes: notes || 'Added from project requirements — requires manual verification.',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  };

  // 1. Extract placed components from the active Virtual Lab when available
  if (labState && Array.isArray(labState.components) && labState.components.length > 0) {
    const counts = new Map<string, { comp: PlacedComponent; count: number }>();
    for (const comp of labState.components) {
      const def = getPlacedComponentDef(comp);
      const key = def.type === 'custom-module' ? slugifyComponentId(comp.label) : comp.type;
      const entry = counts.get(key);
      if (entry) {
        entry.count++;
      } else {
        counts.set(key, { comp, count: 1 });
      }
    }

    for (const { comp, count } of counts.values()) {
      const trustedId = matchTrustedComponentId(`${comp.type} ${comp.label}`);
      if (trustedId && TRUSTED_COMPONENT_SPECS[trustedId]) {
        addSpecItem(
          TRUSTED_COMPONENT_SPECS[trustedId],
          count,
          comp.type !== 'breadboard',
          'Required by Virtual Lab schematic'
        );
      } else {
        const customRec = matchCustomComponentRecord(comp.label, customComponents);
        if (customRec) {
          addSpecItem(customRecordToTrustedSpec(customRec), count, true, 'Matched custom saved component');
        } else if (comp.customSpec) {
          addUnknownItem(comp.label, count, true, comp.customSpec.description);
        } else {
          addUnknownItem(comp.label, count, true, 'Placed in Virtual Lab');
        }
      }
    }
  }

  // 2. Parse project context fields (targetBoards, sensorsAndActuators, powerSourceAndRails, goal)
  const corpusParts = [
    project.context.targetBoards,
    project.context.sensorsAndActuators,
    project.context.powerSourceAndRails,
    project.context.goal,
  ].filter(Boolean);

  const tokens = corpusParts
    .join(',')
    .split(/[,;\n/+]+/)
    .map((t) => t.replace(/\([^)]*\)/g, '').trim())
    .filter((t) => t.length >= 2 && t.length <= 70);

  const allSpecs = buildSpecLookupList(customComponents);

  for (const token of tokens) {
    const qtyMatch = token.match(/(?:x|×|\*)\s*(\d+)/i) || token.match(/^(\d+)\s*x\s+/i);
    const qty = qtyMatch ? Math.max(1, Math.min(50, Number(qtyMatch[1]))) : 1;
    const cleanToken = token
      .replace(/(?:x|×|\*)\s*\d+/gi, '')
      .replace(/^\d+\s*x\s+/i, '')
      .trim();

    const matchedId = matchTrustedComponentId(cleanToken);
    if (matchedId && TRUSTED_COMPONENT_SPECS[matchedId]) {
      addSpecItem(TRUSTED_COMPONENT_SPECS[matchedId], qty, true, 'From project context');
      continue;
    }

    const customRec = matchCustomComponentRecord(cleanToken, customComponents);
    if (customRec) {
      addSpecItem(customRecordToTrustedSpec(customRec), qty, true, 'From saved component DB');
      continue;
    }

    // Substring match against catalog names for phrases
    const normTok = normText(cleanToken);
    const specHit = allSpecs.find(
      (s) => normTok.includes(normText(s.name)) || normTok.includes(normText(s.modelNumber))
    );
    if (specHit) {
      addSpecItem(specHit, qty, true, 'Matched project specification');
    }
  }

  // 3. Parse any markdown BOM / Pinned Artifacts tables if present
  const bomPins = project.pinnedArtifacts.filter((p) => p.kind === 'bom' || p.kind === 'pin-map');
  for (const pin of bomPins) {
    const lines = pin.content.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim().startsWith('|') || /^\|[-\s:|]+\|$/.test(line.trim())) continue;
      const cols = line
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      if (cols.length < 2 || /^(component|item|part|device|from)$/i.test(cols[0])) continue;
      const cellName = cols[0].replace(/[*`]/g, '').trim();
      if (!cellName || cellName.length < 2) continue;
      const qtyCol = cols[1]?.match(/\d+/)?.[0];
      const qty = qtyCol ? Math.max(1, Math.min(50, Number(qtyCol))) : 1;

      const matchedId = matchTrustedComponentId(cellName);
      if (matchedId && TRUSTED_COMPONENT_SPECS[matchedId]) {
        addSpecItem(TRUSTED_COMPONENT_SPECS[matchedId], qty, true, `From pinned ${pin.title}`);
      } else {
        const customRec = matchCustomComponentRecord(cellName, customComponents);
        if (customRec) {
          addSpecItem(customRecordToTrustedSpec(customRec), qty, true, `From pinned ${pin.title}`);
        } else if (pin.kind === 'bom' && byKey.size < 25) {
          addUnknownItem(cellName, qty, true, `Referenced in pinned ${pin.title}`);
        }
      }
    }
  }

  // Ensure at least MCU + prototyping essentials if LED/sensor project has no resistor/breadboard yet
  if (byKey.size === 0) {
    addSpecItem(TRUSTED_COMPONENT_SPECS['arduino-uno'], 1, true, 'Default controller baseline');
  }
  const hasLed = Array.from(byKey.keys()).some((k) => k === 'led' || k.startsWith('led-'));
  if (hasLed && !byKey.has('resistor-220')) {
    addSpecItem(TRUSTED_COMPONENT_SPECS['resistor-220'], 1, true, 'Current limiting for LED');
  }
  if (!byKey.has('jumper-wires')) {
    addSpecItem(TRUSTED_COMPONENT_SPECS['jumper-wires'], 1, false, 'Prototyping interconnections');
  }

  return Array.from(byKey.values()).slice(0, 40);
}

export function inventoryRecordFromCartItem(item: ScannedCartItem): InventoryRecord {
  const nowIso = new Date().toISOString();
  const matchedSpec =
    item.catalogId in TRUSTED_COMPONENT_SPECS
      ? TRUSTED_COMPONENT_SPECS[item.catalogId]
      : undefined;

  const pins: TrustedPinSpec[] =
    item.pinFunctions && item.pinFunctions.length > 0
      ? item.pinFunctions.slice(0, 40).map((p) => ({
          pinName: p.pinName,
          pinFunction: p.pinFunction || 'Signal / I/O',
          voltage: p.voltage || item.operatingVoltage || 'Verify datasheet',
          direction: inferPinDirection(p.pinName, p.pinFunction),
        }))
      : matchedSpec?.pins || [];

  const verificationSource: InventoryVerificationSource =
    item.verificationStatus === 'verified-catalog'
      ? 'verified-catalog'
      : item.verificationStatus === 'verified-saved-db'
      ? 'verified-saved-db'
      : item.verificationStatus === 'ai-search-grounded' ||
        item.verificationStatus === 'ai-knowledge-verify'
      ? 'ai-lookup'
      : item.verificationStatus === 'unverified-estimate'
      ? 'unverified-estimate'
      : 'user-confirmed';

  const key = item.catalogId && item.catalogId !== 'custom'
    ? slugifyComponentId(item.catalogId)
    : slugifyComponentId(item.modelNumber !== 'Generic' ? item.modelNumber : item.name);

  return {
    id: slugifyComponentId(`inv-${key}`),
    componentKey: key,
    customComponentId: item.isCustomCatalog ? key : '',
    name: item.name,
    modelNumber: item.modelNumber || item.name,
    category: normalizeTrustedCategory(item.category),
    manufacturer: item.manufacturer || 'Generic',
    operatingVoltage: item.operatingVoltage || matchedSpec?.operatingVoltage || '',
    logicVoltage: matchedSpec?.logicVoltage || item.operatingVoltage || '',
    currentRating: item.currentRating || matchedSpec?.currentRating || '',
    specifications: item.specifications || item.electricalCharacteristics || '',
    pins,
    pinNames: pins.map((p) => p.pinName),
    totalQuantity: Math.max(1, Math.floor(item.quantity || 1)),
    estimatedPricePkr: Math.max(0, Math.round(item.estimatedPricePkr || 150)),
    compatibleAlternatives: getCatalogCompatibleAlternatives(key, item.name),
    datasheetUrl: safeDatasheetUrl(item.datasheetUrl) || matchedSpec?.datasheetUrl || '',
    visibleMarkings: (item.visibleMarkings || []).slice(0, 20),
    verificationSource,
    virtualLabType: item.virtualLabType ?? matchedSpec?.virtualLabType ?? null,
    notes: item.compatibilityNotes || matchedSpec?.compatibilityNotes || '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function inventoryRecordFromDetection(
  det: DetectedComponentResult,
  qty = 1,
  customCatalog: CustomComponentRecord[] = []
): InventoryRecord {
  const nowIso = new Date().toISOString();
  const matchedId = det.matchedCatalogId || matchTrustedComponentId(`${det.componentName} ${det.modelNumber}`) || '';
  const spec = matchedId && matchedId in TRUSTED_COMPONENT_SPECS ? TRUSTED_COMPONENT_SPECS[matchedId] : undefined;
  const custom = !spec ? matchCustomComponentRecord(`${det.modelNumber} ${det.componentName}`, customCatalog) : undefined;

  const pins: TrustedPinSpec[] =
    det.pinFunctions && det.pinFunctions.length > 0
      ? det.pinFunctions.slice(0, 40).map((p) => ({
          pinName: p.pinName,
          pinFunction: p.pinFunction || 'Signal / I/O',
          voltage: p.voltage || det.operatingVoltage || 'Verify datasheet',
          direction: inferPinDirection(p.pinName, p.pinFunction),
        }))
      : spec?.pins || custom?.pins || [];

  const verificationSource: InventoryVerificationSource = spec
    ? 'verified-catalog'
    : custom
    ? 'verified-saved-db'
    : det.verificationStatus === 'ai-search-grounded' ||
      det.verificationStatus === 'ai-knowledge-verify'
    ? 'ai-lookup'
    : det.isUnknown || det.isUncertain
    ? 'unverified-estimate'
    : 'user-confirmed';

  const key = slugifyComponentId(spec?.id || custom?.id || det.modelNumber || det.componentName);

  return {
    id: slugifyComponentId(`inv-${key}`),
    componentKey: key,
    customComponentId: custom?.id || '',
    name: spec?.name || det.componentName,
    modelNumber: spec?.modelNumber || det.modelNumber || det.componentName,
    category: normalizeTrustedCategory(spec?.category || det.category),
    manufacturer: spec?.manufacturer || det.manufacturer || 'Verify manufacturer',
    operatingVoltage: spec?.operatingVoltage || det.operatingVoltage || '',
    logicVoltage: spec?.logicVoltage || det.operatingVoltage || '',
    currentRating: spec?.currentRating || det.currentRating || '',
    specifications: spec?.electricalSpecs || det.electricalSpecs || '',
    pins,
    pinNames: pins.map((p) => p.pinName),
    totalQuantity: Math.max(1, Math.floor(qty || 1)),
    estimatedPricePkr:
      det.estimatedPricePkr ?? spec?.estimatedPricePkr ?? COMPONENT_ESTIMATED_PKR[key] ?? 200,
    compatibleAlternatives: getCatalogCompatibleAlternatives(key, det.componentName),
    datasheetUrl: safeDatasheetUrl(det.datasheetUrl) || spec?.datasheetUrl || custom?.datasheetUrl || '',
    visibleMarkings: (det.visibleMarkings || []).slice(0, 20),
    verificationSource,
    virtualLabType: spec?.virtualLabType ?? null,
    notes: det.compatibilityNotes || spec?.compatibilityNotes || '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Deterministically builds a complete, runnable project package (3D circuit, wiring table,
 * firmware, installation/assembly/testing/troubleshooting guides) grounded in the user's
 * verified available inventory + project BOM.
 */
export function buildCompleteProjectPackageFromInventory(
  project: Project,
  bomItems: ProjectBomRecord[],
  inventory: InventoryRecord[],
  allocations: InventoryAllocation[]
): InventoryBuildPackage {
  const matchRows = matchBomToInventory(bomItems, inventory, allocations, project.id, project.context);
  const readiness = computeProjectReadiness(matchRows, allocations, bomItems);
  const substitutedComponents: Array<{ from: string; to: string; reason: string }> = [];

  // Resolve effective components per BOM slot (using owned or compatible owned alternative if available)
  const resolvedItems: Array<{ label: string; labType: VirtualComponentType | null; qty: number; pins: string[] }> = [];
  for (const row of matchRows) {
    if (row.status === 'available' || row.status === 'insufficient') {
      const inv = row.matchedInventory;
      const labType = inv?.virtualLabType || row.bomItem.virtualLabType || null;
      resolvedItems.push({
        label: inv?.name || row.bomItem.name,
        labType,
        qty: row.requiredQty,
        pins: inv?.pinNames.length ? inv.pinNames : row.bomItem.pinNames,
      });
    } else if (row.alternativesInInventory.length > 0) {
      const alt = row.alternativesInInventory[0];
      substitutedComponents.push({
        from: row.bomItem.name,
        to: alt.inventoryItem.name,
        reason: alt.reason,
      });
      resolvedItems.push({
        label: alt.inventoryItem.name,
        labType: alt.inventoryItem.virtualLabType || row.bomItem.virtualLabType || null,
        qty: row.requiredQty,
        pins: alt.inventoryItem.pinNames.length ? alt.inventoryItem.pinNames : row.bomItem.pinNames,
      });
    } else {
      resolvedItems.push({
        label: row.bomItem.name,
        labType: row.bomItem.virtualLabType || null,
        qty: row.requiredQty,
        pins: row.bomItem.pinNames,
      });
    }
  }

  // Select MCU
  const mcuCandidate = resolvedItems.find(
    (r) =>
      r.labType === 'arduino-uno' ||
      r.labType === 'arduino-nano' ||
      r.labType === 'arduino-mega' ||
      r.labType === 'esp32-devkit'
  );
  const mcuType: VirtualComponentType = mcuCandidate?.labType || 'arduino-uno';
  const isEsp32 = mcuType === 'esp32-devkit';
  const mcuDef = COMPONENT_DEF_MAP[mcuType];
  const mcuGndPinId = mcuDef.pins.find((p) => p.role === 'gnd')?.id || 'GND1';
  const mcu5vPinId = mcuDef.pins.find((p) => p.id === '5V')?.id || mcuDef.pins.find((p) => p.role === 'power')?.id || '5V';
  const vccPinId = isEsp32 ? (mcuDef.pins.find((p) => p.id === '3V3')?.id || '3V3') : mcu5vPinId;

  const placedComponents: PlacedComponent[] = [
    { id: 'mcu-1', type: mcuType, label: mcuCandidate?.label || mcuDef.name, x: 100, y: 120 },
  ];
  const wires: VirtualLabWorkspaceState['wires'] = [];
  const wiringTable: WiringTableRow[] = [];

  let nextX = 380;
  let nextY = 80;
  const avoidPins = new Set(['D0', 'D1', 'GPIO0', 'GPIO12', 'GPIO34', 'GPIO35', 'RESET', 'EN']);
  const rawDigitalPool = mcuDef.pins
    .filter((p) => (p.role === 'digital' || p.role === 'pwm') && !avoidPins.has(p.id))
    .map((p) => p.id);
  const preferredPinOrder = isEsp32 ? ['GPIO2', 'GPIO4', 'GPIO18', 'GPIO19', 'GPIO5'] : ['D13', 'D9', 'D10', 'D11', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2'];
  const digitalPool = [
    ...preferredPinOrder.filter((id) => rawDigitalPool.includes(id)),
    ...rawDigitalPool.filter((id) => !preferredPinOrder.includes(id)),
  ];
  const analogPool = mcuDef.pins.filter((p) => p.role === 'analog').map((p) => p.id);
  let dIdx = 0;
  let aIdx = 0;
  const takeDigital = () =>
    digitalPool.length > 0 ? digitalPool[dIdx++ % digitalPool.length] : 'D13';
  const takeAnalog = () =>
    analogPool.length > 0 ? analogPool[aIdx++ % analogPool.length] : takeDigital();

  const addWire = (
    fromComp: PlacedComponent,
    fromPinId: string,
    toComp: PlacedComponent,
    toPinId: string,
    color: string,
    colorName: string,
    note: string
  ) => {
    wires.push({
      id: `w-${wires.length + 1}`,
      fromComponentId: fromComp.id,
      fromPinId,
      toComponentId: toComp.id,
      toPinId,
      color,
    });
    wiringTable.push({
      fromDevice: fromComp.label,
      fromPin: fromPinId,
      toDevice: toComp.label,
      toPin: toPinId,
      signalRole: note.split(' ')[0] || 'Signal',
      wireColorName: colorName,
      note,
    });
  };

  let ledIndex = 0;
  for (const item of resolvedItems) {
    if (!item.labType || item.labType === mcuType || item.labType === 'breadboard') {
      continue;
    }
    if (
      item.labType === 'resistor-220' ||
      item.labType === 'resistor-10k'
    ) {
      continue;
    }

    const labDef = COMPONENT_DEF_MAP[item.labType];
    if (!labDef) continue;

    const count = Math.min(3, item.qty);
    for (let k = 0; k < count; k++) {
      const compId = `part-${placedComponents.length + 1}`;
      const comp: PlacedComponent = {
        id: compId,
        type: item.labType,
        label: count > 1 ? `${item.label} #${k + 1}` : item.label,
        x: nextX,
        y: nextY,
      };
      placedComponents.push(comp);
      nextY += 150;
      if (nextY > 380) {
        nextY = 80;
        nextX += 240;
      }

      if (item.labType === 'led') {
        const resId = `res-${placedComponents.length + 1}`;
        const resComp: PlacedComponent = {
          id: resId,
          type: 'resistor-220',
          label: `R220 #${++ledIndex}`,
          x: comp.x - 110,
          y: comp.y + 10,
        };
        placedComponents.push(resComp);
        const gpio = takeDigital();
        addWire(placedComponents[0], gpio, resComp, 'P1', '#087eba', 'Blue', 'GPIO drive signal through 220Ω resistor');
        addWire(resComp, 'P2', comp, 'A', '#eab308', 'Amber', 'Current-limited anode supply');
        addWire(comp, 'K', placedComponents[0], mcuGndPinId, '#1e293b', 'Black', 'Cathode return to system GND');
      } else if (item.labType === 'ultrasonic-hcsr04') {
        const trigPin = takeDigital();
        const echoPin = takeDigital();
        addWire(placedComponents[0], mcu5vPinId, comp, 'VCC', '#ef4444', 'Red', '5V sensor power');
        addWire(placedComponents[0], mcuGndPinId, comp, 'GND', '#1e293b', 'Black', 'Common GND');
        addWire(placedComponents[0], trigPin, comp, 'TRIG', '#087eba', 'Blue', 'Ultrasonic trigger pulse');
        addWire(placedComponents[0], echoPin, comp, 'ECHO', '#16a34a', 'Green', 'Ultrasonic echo return');
      } else if (item.labType === 'dht11') {
        const dataPin = takeDigital();
        addWire(placedComponents[0], vccPinId, comp, 'VCC', '#ef4444', 'Red', 'Logic rail power');
        addWire(placedComponents[0], mcuGndPinId, comp, 'GND', '#1e293b', 'Black', 'Common GND');
        addWire(placedComponents[0], dataPin, comp, 'DATA', '#16a34a', 'Green', 'Single-wire sensor data');
      } else if (item.labType === 'servo-sg90') {
        const pwmPin = mcuDef.pins.find((p) => p.role === 'pwm')?.id || takeDigital();
        addWire(placedComponents[0], mcu5vPinId, comp, 'VCC', '#ef4444', 'Red', '5V servo power (external 5V recommended for multi-servo)');
        addWire(placedComponents[0], mcuGndPinId, comp, 'GND', '#1e293b', 'Black', 'Common GND');
        addWire(placedComponents[0], pwmPin, comp, 'SIG', '#eab308', 'Amber', '50Hz PWM servo control');
      } else if (item.labType === 'oled-ssd1306') {
        const sdaPin = mcuDef.pins.find((p) => /sda/i.test(p.label))?.id || 'A4';
        const sclPin = mcuDef.pins.find((p) => /scl/i.test(p.label))?.id || 'A5';
        addWire(placedComponents[0], vccPinId, comp, 'VCC', '#ef4444', 'Red', 'Display logic power');
        addWire(placedComponents[0], mcuGndPinId, comp, 'GND', '#1e293b', 'Black', 'Common GND');
        addWire(placedComponents[0], sdaPin, comp, 'SDA', '#087eba', 'Blue', 'I2C data line');
        addWire(placedComponents[0], sclPin, comp, 'SCL', '#16a34a', 'Green', 'I2C clock line');
      } else if (item.labType === 'buzzer' || item.labType === 'relay-module') {
        const sigPin = takeDigital();
        if (item.labType === 'relay-module') {
          addWire(placedComponents[0], mcu5vPinId, comp, 'VCC', '#ef4444', 'Red', 'Relay coil VCC');
          addWire(placedComponents[0], mcuGndPinId, comp, 'GND', '#1e293b', 'Black', 'Relay coil GND');
          addWire(placedComponents[0], sigPin, comp, 'IN', '#eab308', 'Amber', 'Relay trigger input');
        } else {
          addWire(placedComponents[0], sigPin, comp, 'POS', '#eab308', 'Amber', 'Buzzer drive signal');
          addWire(placedComponents[0], mcuGndPinId, comp, 'NEG', '#1e293b', 'Black', 'Buzzer negative GND');
        }
      } else if (item.labType === 'ldr' || item.labType === 'potentiometer') {
        const adcPin = takeAnalog();
        const vPin = labDef.pins.find((p) => p.role === 'power')?.id || 'VCC';
        const gPin = labDef.pins.find((p) => p.role === 'gnd')?.id || 'GND';
        const sPin = labDef.pins.find((p) => p.role === 'analog' || p.role === 'digital')?.id || 'AO';
        addWire(placedComponents[0], vccPinId, comp, vPin, '#ef4444', 'Red', 'Analog reference VCC');
        addWire(placedComponents[0], mcuGndPinId, comp, gPin, '#1e293b', 'Black', 'Analog GND');
        addWire(placedComponents[0], adcPin, comp, sPin, '#16a34a', 'Green', 'Analog ADC signal');
      } else {
        const vccPin = labDef.pins.find((p) => p.role === 'power');
        const gndPin = labDef.pins.find((p) => p.role === 'gnd');
        const sigPin = labDef.pins.find(
          (p) => p.role === 'digital' || p.role === 'pwm' || p.role === 'analog' || p.role === 'i2c'
        );
        if (vccPin) addWire(placedComponents[0], vccPinId, comp, vccPin.id, '#ef4444', 'Red', `${comp.label} power`);
        if (gndPin) addWire(placedComponents[0], mcuGndPinId, comp, gndPin.id, '#1e293b', 'Black', `${comp.label} GND`);
        if (sigPin) addWire(placedComponents[0], takeDigital(), comp, sigPin.id, '#087eba', 'Blue', `${comp.label} signal`);
      }
    }
  }

  const firstSignalWire = wires.find((w) => w.color === '#087eba' || w.color === '#eab308');
  const primaryPinNum = (firstSignalWire?.fromPinId || (isEsp32 ? 'GPIO4' : 'D13')).replace(/^(GPIO|D)/i, '');
  const firmwareCode = [
    `// RoboMentor.Ai Verified Build Firmware — ${project.context.name}`,
    `// Target Board: ${mcuDef.name}`,
    `const int PRIMARY_PIN = ${/^\d+$/.test(primaryPinNum) ? primaryPinNum : 13};`,
    '',
    'void setup() {',
    '  Serial.begin(115200);',
    '  pinMode(PRIMARY_PIN, OUTPUT);',
    `  Serial.println("Booted ${project.context.name.replace(/"/g, "'")} cleanly.");`,
    '}',
    '',
    'void loop() {',
    '  digitalWrite(PRIMARY_PIN, HIGH);',
    '  delay(400);',
    '  digitalWrite(PRIMARY_PIN, LOW);',
    '  delay(400);',
    '}',
  ].join('\n');

  const labState: VirtualLabWorkspaceState = {
    presetId: `inv-${project.id}`,
    components: placedComponents,
    wires,
    code: firmwareCode,
  };

  const erc = runCircuitDiagnostics(labState.components, labState.wires, labState.code);
  const pinMapMarkdown = [
    `# Pin-to-Pin Wiring Table — ${project.context.name}`,
    '',
    '| From Device | From Pin | To Device | To Pin | Wire | Signal / Note |',
    '|---|---|---|---|---|---|',
    ...wiringTable.map(
      (r) => `| ${r.fromDevice} | \`${r.fromPin}\` | ${r.toDevice} | \`${r.toPin}\` | ${r.wireColorName} | ${r.note} |`
    ),
  ].join('\n');

  const slug = slugifyComponentId(project.context.name).replace(/-/g, '_');

  return {
    projectTitle: project.context.name,
    overview: project.context.goal,
    readinessNote: readiness.isReady
      ? `All ${readiness.totalRequiredComponents} required BOM components verified in stock (${readiness.readinessPercent}% ready).`
      : `Readiness at ${readiness.readinessPercent}% — ${readiness.blockingReasons[0] || 'Check missing items before final assembly.'}`,
    labState,
    wiringTable,
    pinMapMarkdown,
    firmwareCode,
    firmwareFilename: `${slug || 'robomentor_build'}.ino`,
    installationGuide: [
      `Install ${project.context.toolchain || 'Arduino IDE 2.x / PlatformIO'} and select board "${COMPONENT_DEF_MAP[mcuType].name}".`,
      'Install required sensor/display libraries via Library Manager before compiling.',
      'Confirm USB serial port driver (CH340 / CP2102 / native USB) is detected by your OS.',
    ],
    assemblyInstructions: [
      'Disconnect all USB and battery power before placing components on the breadboard.',
      `Seat ${COMPONENT_DEF_MAP[mcuType].name} securely and establish common GND rail first.`,
      ...wiringTable.map((w, idx) => `Step ${idx + 1}: Connect ${w.fromDevice} (${w.fromPin}) -> ${w.toDevice} (${w.toPin}) [${w.wireColorName}] — ${w.note}.`),
    ],
    testingInstructions: [
      'Inspect VCC-to-GND continuity with a multimeter before plugging in USB power.',
      'Open Virtual Lab and run ERC + Simulation Verification to confirm logic levels and current draw.',
      'Flash firmware and monitor Serial output at 115200 baud for startup confirmation.',
    ],
    troubleshootingGuide: [
      {
        issue: 'Board fails to boot or resets continuously',
        cause: 'Power rail overload or short between VCC and GND',
        solution: 'Disconnect actuators, verify 5V/3.3V current budget, and power servos/motors from an external supply with shared GND.',
      },
      {
        issue: 'Sensor or display returns zero / no I2C response',
        cause: 'Swapped SDA/SCL or logic voltage mismatch (5V vs 3.3V)',
        solution: 'Verify SDA/SCL wiring against the Pin-to-Pin table and ensure level shifting for 5V devices on 3.3V MCUs.',
      },
    ],
    ercPassed: erc.passed,
    ercIssues: erc.issues.map((i) => `${i.severity.toUpperCase()}: ${i.title}`),
    substitutedComponents,
  };
}
