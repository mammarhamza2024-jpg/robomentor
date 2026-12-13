import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Boxes,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Info,
  Layers,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { Project } from '../types/workspace';
import { VIRTUAL_LAB_PRESETS, VirtualLabWorkspaceState } from '../lib/virtualLabLibrary';
import { CatalogProject } from '../lib/projectCatalog';
import {
  COMPONENT_ESTIMATED_PKR,
  CustomComponentRecord,
  DetectedComponentResult,
  inferPinDirection,
  safeDatasheetUrl,
  slugifyComponentId,
  TRUSTED_COMPONENT_SPECS,
  TrustedPinSpec,
  VerificationStatus,
  VisionComponentCategory,
} from '../lib/visionComponentDb';
import { loadAndCompressUploadedImage, scanComponentImage } from '../lib/visionScannerClient';
import {
  AlternativeStockOption,
  BomMatchStatus,
  buildAllocationPlan,
  buildCompleteProjectPackageFromInventory,
  computeInventoryAvailability,
  computeProjectReadiness,
  createBomRecordFromSpec,
  generateDeterministicProjectBom,
  getCatalogCompatibleAlternatives,
  InventoryAllocation,
  InventoryBuildPackage,
  InventoryEventRecord,
  InventoryEventType,
  InventoryMatchRow,
  InventoryRecord,
  InventoryVerificationSource,
  inventoryRecordFromDetection,
  matchBomToInventory,
  ProjectBomRecord,
  ProjectReadinessSummary,
} from '../lib/inventoryEngine';
import {
  analyzeInventoryIntelligence,
  InventoryIntelligenceSummary,
  InventoryProjectFeasibility,
} from '../lib/inventoryIntelligence';
import {
  requestAiGeneratedBom,
  requestAiInventoryIntelligence,
  requestInventoryBuildPackage,
} from '../lib/inventoryClient';

export type InventorySubTab =
  | 'inventory'
  | 'intelligence'
  | 'scan'
  | 'bom'
  | 'missing'
  | 'readiness'
  | 'details'
  | 'history';

interface InventoryWorkspaceProps {
  projects: Project[];
  activeProject?: Project;
  onSelectProject: (projectId: string) => void;
  onCreateProjectRequest: () => void;
  labState: VirtualLabWorkspaceState;
  catalogProjects?: CatalogProject[];
  customComponents: CustomComponentRecord[];
  inventory: InventoryRecord[];
  allocations: InventoryAllocation[];
  bomItems: ProjectBomRecord[];
  inventoryEvents: InventoryEventRecord[];
  onUpsertInventoryItem: (
    item: InventoryRecord,
    event?: Partial<InventoryEventRecord>
  ) => Promise<void> | void;
  onDeleteInventoryItem: (item: InventoryRecord) => Promise<void> | void;
  onSaveBomItems: (projectId: string, items: ProjectBomRecord[]) => Promise<void> | void;
  onUpsertBomItem: (projectId: string, item: ProjectBomRecord) => Promise<void> | void;
  onDeleteBomItem: (projectId: string, bomItemId: string) => Promise<void> | void;
  onAllocateProjectStock: (
    projectId: string,
    allocationsToWrite: InventoryAllocation[],
    note?: string
  ) => Promise<void> | void;
  onReleaseProjectStock: (projectId: string, note?: string) => Promise<void> | void;
  onLogInventoryEvent: (event: InventoryEventRecord) => Promise<void> | void;
  onMarkProjectReady?: (
    projectId: string,
    readiness: ProjectReadinessSummary
  ) => Promise<void> | void;
  onOpenVisionScanner: () => void;
  onOpenInVirtualLab: (nextLabState: VirtualLabWorkspaceState) => void;
  onSaveBuildArtifactsToProject: (
    projectId: string,
    pkg: InventoryBuildPackage
  ) => Promise<void> | void;
  onStartProjectFromIntelligence?: (
    feasibility: InventoryProjectFeasibility
  ) => Promise<void> | void;
  onAskRoboMentorWithPrompt?: (prompt: string) => void;
}

const INVENTORY_CATEGORIES: VisionComponentCategory[] = [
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
];

const SUB_TABS: Array<{ id: InventorySubTab; label: string }> = [
  { id: 'inventory', label: 'My Inventory' },
  { id: 'intelligence', label: 'AI Intelligence' },
  { id: 'scan', label: 'Scan Component' },
  { id: 'bom', label: 'Project BOM' },
  { id: 'missing', label: 'Missing Components' },
  { id: 'readiness', label: 'Project Readiness' },
  { id: 'details', label: 'Component Details' },
  { id: 'history', label: 'Inventory History' },
];

const HISTORY_FILTER_OPTIONS: Array<{ id: 'all' | InventoryEventType; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'scan', label: 'Scanned' },
  { id: 'add', label: 'Added' },
  { id: 'purchase', label: 'Purchased' },
  { id: 'allocate', label: 'Allocated' },
  { id: 'release', label: 'Released' },
  { id: 'substitute', label: 'Substituted' },
  { id: 'adjust', label: 'Adjusted' },
  { id: 'remove', label: 'Removed' },
];

function makeEventId(prefix = 'evt'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function verificationLabel(src: InventoryVerificationSource | VerificationStatus): string {
  switch (src) {
    case 'verified-catalog':
      return 'Catalog Verified';
    case 'verified-saved-db':
      return 'Saved Spec Verified';
    case 'ai-lookup':
    case 'ai-search-grounded':
      return 'AI Verified';
    case 'ai-knowledge-verify':
      return 'AI Estimate (Verify)';
    case 'user-confirmed':
      return 'User Confirmed';
    case 'manual-entry':
      return 'Manual Entry';
    default:
      return 'Needs Verification';
  }
}

function verificationBadgeClass(src: InventoryVerificationSource | VerificationStatus): string {
  if (src === 'verified-catalog' || src === 'verified-saved-db' || src === 'ai-search-grounded') {
    return 'bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]';
  }
  if (src === 'user-confirmed' || src === 'ai-lookup' || src === 'manual-entry') {
    return 'bg-[#EFF8FF] text-[#087EBA] border-[#BAE6FD]';
  }
  return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
}

function matchStatusMeta(status: BomMatchStatus): { label: string; cls: string } {
  switch (status) {
    case 'available':
      return {
        label: 'Available',
        cls: 'bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]',
      };
    case 'insufficient':
      return {
        label: 'Insufficient Qty',
        cls: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
      };
    case 'incompatible':
      return {
        label: 'Incompatible',
        cls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
      };
    default:
      return {
        label: 'Missing',
        cls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
      };
  }
}

interface InventoryDraft {
  id?: string;
  catalogPresetId: string;
  name: string;
  modelNumber: string;
  category: VisionComponentCategory;
  manufacturer: string;
  operatingVoltage: string;
  logicVoltage: string;
  currentRating: string;
  specifications: string;
  pinsText: string;
  totalQuantity: number;
  estimatedPricePkr: number;
  compatibleAlternativesText: string;
  datasheetUrl: string;
  notes: string;
  verificationSource: InventoryVerificationSource;
}

function emptyInventoryDraft(): InventoryDraft {
  return {
    catalogPresetId: '',
    name: '',
    modelNumber: '',
    category: 'Sensor',
    manufacturer: '',
    operatingVoltage: '',
    logicVoltage: '',
    currentRating: '',
    specifications: '',
    pinsText: '',
    totalQuantity: 1,
    estimatedPricePkr: 200,
    compatibleAlternativesText: '',
    datasheetUrl: '',
    notes: '',
    verificationSource: 'manual-entry',
  };
}

function draftFromInventoryRecord(rec: InventoryRecord): InventoryDraft {
  return {
    id: rec.id,
    catalogPresetId: '',
    name: rec.name,
    modelNumber: rec.modelNumber,
    category: rec.category,
    manufacturer: rec.manufacturer,
    operatingVoltage: rec.operatingVoltage,
    logicVoltage: rec.logicVoltage,
    currentRating: rec.currentRating,
    specifications: rec.specifications,
    pinsText: rec.pinNames.join(', '),
    totalQuantity: rec.totalQuantity,
    estimatedPricePkr: rec.estimatedPricePkr,
    compatibleAlternativesText: rec.compatibleAlternatives.join(', '),
    datasheetUrl: rec.datasheetUrl,
    notes: rec.notes,
    verificationSource: rec.verificationSource,
  };
}

export const InventoryWorkspace: React.FC<InventoryWorkspaceProps> = ({
  projects,
  activeProject,
  onSelectProject,
  onCreateProjectRequest,
  labState,
  catalogProjects = [],
  customComponents,
  inventory,
  allocations,
  bomItems,
  inventoryEvents,
  onUpsertInventoryItem,
  onDeleteInventoryItem,
  onSaveBomItems,
  onUpsertBomItem,
  onDeleteBomItem,
  onAllocateProjectStock,
  onReleaseProjectStock,
  onLogInventoryEvent,
  onMarkProjectReady,
  onOpenVisionScanner,
  onOpenInVirtualLab,
  onSaveBuildArtifactsToProject,
  onStartProjectFromIntelligence,
  onAskRoboMentorWithPrompt,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<InventorySubTab>('inventory');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | VisionComponentCategory>('all');
  const [verificationFilter, setVerificationFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [historyFilter, setHistoryFilter] = useState<'all' | InventoryEventType>('all');
  const [statusNotice, setStatusNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);

  // AI Inventory Intelligence state
  const [intelFilterStatus, setIntelFilterStatus] = useState<'all' | 'build-ready' | 'needs-parts'>('all');
  const [intelBoardFilter, setIntelBoardFilter] = useState<string>('All');
  const [intelSearch, setIntelSearch] = useState('');
  const [intelFocusGoal, setIntelFocusGoal] = useState('');
  const [intelLang, setIntelLang] = useState<'en' | 'ur'>('en');
  const [intelAiLoading, setIntelAiLoading] = useState(false);
  const [intelAiError, setIntelAiError] = useState<string | null>(null);
  const [intelAiResult, setIntelAiResult] = useState<{
    summary: InventoryIntelligenceSummary;
    advisorSummary: string;
    modelUsed: string;
    inventorySignature: string;
  } | null>(null);
  const [startingProjectId, setStartingProjectId] = useState<string | null>(null);

  // Component Add/Edit Modal
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invDraft, setInvDraft] = useState<InventoryDraft>(() => emptyInventoryDraft());

  // Details inspector selection
  const [inspectTarget, setInspectTarget] = useState<
    { kind: 'inventory'; item: InventoryRecord } | { kind: 'bom'; item: ProjectBomRecord } | null
  >(null);

  // Quick Scan inside Inventory workspace
  const scanFileInputRef = useRef<HTMLInputElement | null>(null);
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [detectedCandidates, setDetectedCandidates] = useState<DetectedComponentResult[]>([]);
  const [selectedScanIdx, setSelectedScanIdx] = useState(0);
  const [scanQty, setScanQty] = useState(1);

  // BOM generation / editing state
  const [bomGeneratingAi, setBomGeneratingAi] = useState(false);
  const [bomEditModalOpen, setBomEditModalOpen] = useState(false);
  const [editingBomItem, setEditingBomItem] = useState<ProjectBomRecord | null>(null);
  const [bomPresetId, setBomPresetId] = useState('');
  const [bomFormName, setBomFormName] = useState('');
  const [bomFormModel, setBomFormModel] = useState('');
  const [bomFormCategory, setBomFormCategory] = useState<VisionComponentCategory>('Sensor');
  const [bomFormQty, setBomFormQty] = useState(1);
  const [bomFormVoltage, setBomFormVoltage] = useState('');
  const [bomFormCurrent, setBomFormCurrent] = useState('');
  const [bomFormSpecs, setBomFormSpecs] = useState('');
  const [bomFormPins, setBomFormPins] = useState('');
  const [bomFormPrice, setBomFormPrice] = useState(150);
  const [bomFormEssential, setBomFormEssential] = useState(true);

  // Purchase Recording modal
  const [purchaseTarget, setPurchaseTarget] = useState<InventoryMatchRow | null>(null);
  const [purchaseQty, setPurchaseQty] = useState(1);
  const [purchaseUnitCost, setPurchaseUnitCost] = useState(0);
  const [purchaseSupplier, setPurchaseSupplier] = useState('');
  const [purchaseNote, setPurchaseNote] = useState('');

  // Complete Project Build Package generation
  const [buildLoading, setBuildLoading] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [buildPackage, setBuildPackage] = useState<InventoryBuildPackage | null>(null);
  const [buildSection, setBuildSection] = useState<
    'overview' | 'wiring' | 'firmware' | 'guides'
  >('overview');
  const [readyConfirmedMap, setReadyConfirmedMap] = useState<Record<string, boolean>>({});

  const projectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) {
      map.set(p.id, p.context.name);
    }
    return map;
  }, [projects]);

  const availabilityMap = useMemo(
    () => computeInventoryAvailability(inventory, allocations, activeProject?.id),
    [inventory, allocations, activeProject?.id]
  );

  const matchRows = useMemo(() => {
    if (!activeProject) return [];
    return matchBomToInventory(bomItems, inventory, allocations, activeProject.id, activeProject.context);
  }, [activeProject, bomItems, inventory, allocations]);

  const activeProjectAllocations = useMemo(
    () =>
      activeProject
        ? allocations.filter((a) => a.status === 'allocated' && a.projectId === activeProject.id)
        : [],
    [allocations, activeProject]
  );

  const readiness = useMemo(
    () => computeProjectReadiness(matchRows, activeProjectAllocations, bomItems),
    [matchRows, activeProjectAllocations, bomItems]
  );

  const missingOrBlockedRows = useMemo(
    () => matchRows.filter((r) => r.status !== 'available'),
    [matchRows]
  );

  const totals = useMemo(() => {
    let totalUnits = 0;
    let totalAllocatedUnits = 0;
    let totalEstimatedValuePkr = 0;
    for (const item of inventory) {
      totalUnits += Math.max(0, item.totalQuantity);
      totalEstimatedValuePkr += Math.max(0, item.totalQuantity) * Math.max(0, item.estimatedPricePkr);
      const av = availabilityMap.get(item.id);
      if (av) totalAllocatedUnits += av.allocatedActiveTotal;
    }
    return {
      typesCount: inventory.length,
      totalUnits,
      totalAllocatedUnits,
      totalEstimatedValuePkr,
    };
  }, [inventory, availabilityMap]);

  const filteredInventory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return inventory.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      const isVerified =
        item.verificationSource === 'verified-catalog' ||
        item.verificationSource === 'verified-saved-db' ||
        item.verificationSource === 'user-confirmed' ||
        item.verificationSource === 'ai-lookup';
      if (verificationFilter === 'verified' && !isVerified) return false;
      if (verificationFilter === 'unverified' && isVerified) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.modelNumber.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.specifications.toLowerCase().includes(q) ||
        item.visibleMarkings.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [inventory, searchQuery, categoryFilter, verificationFilter]);

  const filteredEvents = useMemo(() => {
    if (historyFilter === 'all') return inventoryEvents;
    return inventoryEvents.filter((e) => e.eventType === historyFilter);
  }, [inventoryEvents, historyFilter]);

  const trustedCatalogList = useMemo(
    () => Object.values(TRUSTED_COMPONENT_SPECS).sort((a, b) => a.name.localeCompare(b.name)),
    []
  );

  const inventorySignature = useMemo(
    () =>
      inventory
        .map((i) => `${i.id}:${i.totalQuantity}`)
        .sort()
        .join('|') +
      '::' +
      allocations
        .filter((a) => a.status === 'allocated')
        .map((a) => `${a.id}:${a.quantityAllocated}`)
        .sort()
        .join('|'),
    [inventory, allocations]
  );

  const deterministicIntelSummary = useMemo(
    () =>
      analyzeInventoryIntelligence({
        inventory,
        allocations,
        inventoryEvents,
        catalogProjects,
        customComponents,
        existingProjects: projects,
      }),
    [inventory, allocations, inventoryEvents, catalogProjects, customComponents, projects]
  );

  const intelSummary = useMemo(() => {
    if (intelAiResult && intelAiResult.inventorySignature === inventorySignature) {
      return intelAiResult.summary;
    }
    return deterministicIntelSummary;
  }, [intelAiResult, inventorySignature, deterministicIntelSummary]);

  const filteredIntelProjects = useMemo(() => {
    const q = intelSearch.trim().toLowerCase();
    return intelSummary.recommendations.filter((proj) => {
      if (intelFilterStatus !== 'all' && proj.status !== intelFilterStatus) return false;
      if (
        intelBoardFilter !== 'All' &&
        !proj.board.toLowerCase().includes(intelBoardFilter.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      return `${proj.title} ${proj.category} ${proj.board} ${proj.summary} ${proj.ownedMatchedNames.join(' ')} ${proj.additionalNeededNames.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [intelSummary, intelFilterStatus, intelBoardFilter, intelSearch]);

  const handleRunAiInventoryIntelligence = async () => {
    if (inventory.length === 0) return;
    setIntelAiLoading(true);
    setIntelAiError(null);
    try {
      const res = await requestAiInventoryIntelligence({
        inventory,
        allocations,
        inventoryEvents,
        customCatalog: customComponents,
        focusGoal: intelFocusGoal,
        language: intelLang,
      });
      setIntelAiResult({
        summary: res.summary,
        advisorSummary: res.advisorSummary,
        modelUsed: res.modelUsed,
        inventorySignature,
      });
      notify(
        'success',
        `AI Inventory Intelligence found ${res.summary.possibleProjectsCount} project ideas (${res.summary.buildReadyCount} build-ready).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze inventory with AI.';
      setIntelAiError(msg);
    } finally {
      setIntelAiLoading(false);
    }
  };

  const handleStartIntelligenceProject = async (proj: InventoryProjectFeasibility) => {
    if (!onStartProjectFromIntelligence) return;
    setStartingProjectId(proj.id);
    try {
      await onStartProjectFromIntelligence(proj);
      setActiveSubTab('readiness');
      notify(
        'success',
        `Created "${proj.title}" with ${proj.bomSeeds.length} BOM components and switched to Project Readiness.`
      );
    } finally {
      setStartingProjectId(null);
    }
  };

  const notify = (tone: 'info' | 'success' | 'error', text: string) => {
    setStatusNotice({ tone, text });
  };

  // ==================== Inventory CRUD Handlers ====================
  const openAddInventoryModal = () => {
    setInvDraft(emptyInventoryDraft());
    setInvModalOpen(true);
  };

  const openEditInventoryModal = (rec: InventoryRecord) => {
    setInvDraft(draftFromInventoryRecord(rec));
    setInvModalOpen(true);
  };

  const applyCatalogPresetToDraft = (specId: string) => {
    const spec = TRUSTED_COMPONENT_SPECS[specId];
    if (!spec) {
      setInvDraft((prev) => ({ ...prev, catalogPresetId: '' }));
      return;
    }
    setInvDraft((prev) => ({
      ...prev,
      catalogPresetId: spec.id,
      name: spec.name,
      modelNumber: spec.modelNumber,
      category: spec.category,
      manufacturer: spec.manufacturer,
      operatingVoltage: spec.operatingVoltage,
      logicVoltage: spec.logicVoltage,
      currentRating: spec.currentRating || '',
      specifications: spec.electricalSpecs,
      pinsText: spec.pins.map((p) => p.pinName).join(', '),
      estimatedPricePkr: spec.estimatedPricePkr ?? COMPONENT_ESTIMATED_PKR[spec.id] ?? 200,
      compatibleAlternativesText: getCatalogCompatibleAlternatives(spec.id, spec.name).join(', '),
      datasheetUrl: spec.datasheetUrl || '',
      notes: spec.compatibilityNotes || '',
      verificationSource: 'verified-catalog',
    }));
  };

  const handleSaveInventoryDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = invDraft.name.trim();
    if (!cleanName) return;

    const nowIso = new Date().toISOString();
    const existing = invDraft.id ? inventory.find((r) => r.id === invDraft.id) : undefined;
    const preset = invDraft.catalogPresetId
      ? TRUSTED_COMPONENT_SPECS[invDraft.catalogPresetId]
      : undefined;

    const pinNames = invDraft.pinsText
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 40);

    const pins: TrustedPinSpec[] =
      preset && pinNames.join(',') === preset.pins.map((p) => p.pinName).join(',')
        ? preset.pins
        : pinNames.map((pinName) => ({
            pinName,
            pinFunction: 'User-confirmed pin',
            voltage: invDraft.operatingVoltage.trim() || 'Verify datasheet',
            direction: inferPinDirection(pinName, ''),
          }));

    const key =
      preset?.id ||
      existing?.componentKey ||
      slugifyComponentId(invDraft.modelNumber.trim() || cleanName);

    const hasSpecs =
      invDraft.operatingVoltage.trim().length > 0 && invDraft.specifications.trim().length > 0;
    const resolvedSource: InventoryVerificationSource = preset
      ? 'verified-catalog'
      : existing
      ? hasSpecs
        ? existing.verificationSource === 'unverified-estimate'
          ? 'user-confirmed'
          : existing.verificationSource
        : 'unverified-estimate'
      : hasSpecs
      ? 'manual-entry'
      : 'unverified-estimate';

    const nextRecord: InventoryRecord = {
      id: existing?.id || slugifyComponentId(`inv-${key}-${Date.now().toString(36).slice(-4)}`),
      componentKey: key,
      customComponentId: existing?.customComponentId || '',
      name: cleanName,
      modelNumber: invDraft.modelNumber.trim() || 'Verify model manually',
      category: invDraft.category,
      manufacturer: invDraft.manufacturer.trim() || 'Verify manufacturer',
      operatingVoltage: invDraft.operatingVoltage.trim(),
      logicVoltage: invDraft.logicVoltage.trim() || invDraft.operatingVoltage.trim(),
      currentRating: invDraft.currentRating.trim(),
      specifications:
        invDraft.specifications.trim() ||
        'Specs not yet entered — verify voltage, pinout, and current rating before connecting.',
      pins,
      pinNames,
      totalQuantity: Math.max(0, Math.floor(Number(invDraft.totalQuantity) || 0)),
      estimatedPricePkr: Math.max(0, Math.round(Number(invDraft.estimatedPricePkr) || 0)),
      compatibleAlternatives: invDraft.compatibleAlternativesText
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12),
      datasheetUrl: safeDatasheetUrl(invDraft.datasheetUrl) || '',
      visibleMarkings: existing?.visibleMarkings || [],
      verificationSource: resolvedSource,
      virtualLabType: preset?.virtualLabType ?? existing?.virtualLabType ?? null,
      notes: invDraft.notes.trim(),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const qtyDelta = existing ? nextRecord.totalQuantity - existing.totalQuantity : nextRecord.totalQuantity;
    await onUpsertInventoryItem(nextRecord, {
      id: makeEventId(),
      eventType: existing ? (qtyDelta !== 0 ? 'adjust' : 'edit') : 'add',
      inventoryItemId: nextRecord.id,
      projectId: activeProject?.id || '',
      projectName: activeProject?.context.name || '',
      componentName: nextRecord.name,
      modelNumber: nextRecord.modelNumber,
      quantityDelta: qtyDelta,
      unitPricePkr: nextRecord.estimatedPricePkr,
      totalCostPkr: qtyDelta > 0 ? qtyDelta * nextRecord.estimatedPricePkr : 0,
      supplier: '',
      note: existing ? 'Updated inventory item details' : 'Added component to inventory',
      createdAt: nowIso,
    });

    setInvModalOpen(false);
    notify(
      'success',
      existing
        ? `Updated ${nextRecord.name} (×${nextRecord.totalQuantity} owned).`
        : `Added ${nextRecord.name} ×${nextRecord.totalQuantity} to your inventory.`
    );
  };

  const handleAdjustQuantity = async (rec: InventoryRecord, delta: number) => {
    const nextQty = Math.max(0, rec.totalQuantity + delta);
    if (nextQty === rec.totalQuantity) return;
    const av = availabilityMap.get(rec.id);
    if (av && nextQty < av.allocatedActiveTotal) {
      notify(
        'error',
        `Cannot reduce ${rec.name} below ×${av.allocatedActiveTotal} currently allocated across active projects. Release project allocations first.`
      );
      return;
    }
    const updated: InventoryRecord = {
      ...rec,
      totalQuantity: nextQty,
      updatedAt: new Date().toISOString(),
    };
    await onUpsertInventoryItem(updated, {
      id: makeEventId(),
      eventType: 'adjust',
      inventoryItemId: rec.id,
      projectId: activeProject?.id || '',
      projectName: activeProject?.context.name || '',
      componentName: rec.name,
      modelNumber: rec.modelNumber,
      quantityDelta: nextQty - rec.totalQuantity,
      unitPricePkr: rec.estimatedPricePkr,
      totalCostPkr: 0,
      supplier: '',
      note: `Manual stock adjustment (${rec.totalQuantity} -> ${nextQty})`,
      createdAt: new Date().toISOString(),
    });
  };

  const handleDeleteItem = async (rec: InventoryRecord) => {
    const av = availabilityMap.get(rec.id);
    if (av && av.allocatedActiveTotal > 0) {
      notify(
        'error',
        `${rec.name} has ×${av.allocatedActiveTotal} allocated to active projects. Release those project allocations before removing.`
      );
      return;
    }
    await onDeleteInventoryItem(rec);
    if (inspectTarget?.kind === 'inventory' && inspectTarget.item.id === rec.id) {
      setInspectTarget(null);
    }
    notify('info', `Removed ${rec.name} from inventory.`);
  };

  // ==================== Inline Scan Upload Handler ====================
  const handleUploadComponentPhoto = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setScanError(null);
    setDetectedCandidates([]);
    setScanning(true);
    try {
      const compressed = await loadAndCompressUploadedImage(file);
      setScanPreviewUrl(compressed.dataUrl);
      const res = await scanComponentImage({
        imageBase64: compressed.base64,
        mimeType: compressed.mimeType,
        userHint: scanHint.trim() || undefined,
        language: 'en',
        customCatalog: customComponents,
      });
      setDetectedCandidates(res.detectedComponents);
      setSelectedScanIdx(0);
      setScanQty(1);
      if (res.detectedComponents.length === 0) {
        setScanError(
          'No electronic component was clearly recognized. Retake with better lighting or enter the component manually.'
        );
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to scan image. Please retry.');
    } finally {
      setScanning(false);
    }
  };

  const activeScanCandidate = detectedCandidates[selectedScanIdx];

  const handleConfirmScannedToInventory = async () => {
    if (!activeScanCandidate) return;
    const draftInv = inventoryRecordFromDetection(activeScanCandidate, scanQty, customComponents);
    const existing = inventory.find(
      (r) => r.componentKey === draftInv.componentKey || r.id === draftInv.id
    );
    const nowIso = new Date().toISOString();
    const merged: InventoryRecord = existing
      ? {
          ...existing,
          totalQuantity: existing.totalQuantity + Math.max(1, scanQty),
          updatedAt: nowIso,
          notes: draftInv.notes || existing.notes,
          visibleMarkings:
            draftInv.visibleMarkings.length > 0 ? draftInv.visibleMarkings : existing.visibleMarkings,
        }
      : draftInv;

    await onUpsertInventoryItem(merged, {
      id: makeEventId('scan'),
      eventType: 'scan',
      inventoryItemId: merged.id,
      projectId: activeProject?.id || '',
      projectName: activeProject?.context.name || '',
      componentName: merged.name,
      modelNumber: merged.modelNumber,
      quantityDelta: Math.max(1, scanQty),
      unitPricePkr: merged.estimatedPricePkr,
      totalCostPkr: 0,
      supplier: 'AI Vision Scan',
      note:
        activeScanCandidate.isUnknown || activeScanCandidate.isUncertain
          ? 'Scanned unknown/uncertain part — confirmed by user for manual spec verification'
          : `Confirmed AI Vision scan (${activeScanCandidate.confidence}% confidence)`,
      createdAt: nowIso,
    });

    notify(
      'success',
      `Added ${merged.name} ×${Math.max(1, scanQty)} to your persistent inventory (now ×${merged.totalQuantity}).`
    );
    setDetectedCandidates([]);
    setScanPreviewUrl(null);
    setScanHint('');
    setScanQty(1);
    setActiveSubTab('inventory');
  };

  // ==================== BOM & Allocation Handlers ====================
  const handleSyncDeterministicBom = async () => {
    if (!activeProject) return;
    const generated = generateDeterministicProjectBom(activeProject, customComponents, labState);
    await onSaveBomItems(activeProject.id, generated);
    notify(
      'success',
      `Synchronized ${generated.length} BOM requirement(s) for "${activeProject.context.name}".`
    );
  };

  const handleGenerateAiBom = async () => {
    if (!activeProject || bomGeneratingAi) return;
    setBomGeneratingAi(true);
    setStatusNotice(null);
    try {
      const res = await requestAiGeneratedBom({
        projectId: activeProject.id,
        projectContext: activeProject.context,
        inventory,
        customCatalog: customComponents,
        pinnedArtifacts: activeProject.pinnedArtifacts,
        labState,
      });
      await onSaveBomItems(activeProject.id, res.bomItems);
      notify(
        'success',
        `AI generated ${res.bomItems.length} BOM item(s) (${res.groundedCount} grounded, ${res.unverifiedCount} marked for verification).`
      );
    } catch (err) {
      const fallback = generateDeterministicProjectBom(activeProject, customComponents, labState);
      await onSaveBomItems(activeProject.id, fallback);
      notify(
        'info',
        `AI BOM service unavailable (${err instanceof Error ? err.message : 'offline'}) — synchronized ${fallback.length} catalog-verified BOM item(s) locally.`
      );
    } finally {
      setBomGeneratingAi(false);
    }
  };

  const handleAllocateAvailableStock = async () => {
    if (!activeProject) return;
    const plan = buildAllocationPlan(bomItems, inventory, allocations, activeProject.id);
    if (plan.allocationsToWrite.length === 0) {
      notify('error', 'No matching unallocated components are currently available in your inventory.');
      return;
    }
    await onAllocateProjectStock(
      activeProject.id,
      plan.allocationsToWrite,
      `Allocated stock for ${activeProject.context.name} (${plan.shortages.length} shortage(s) remaining)`
    );
    notify(
      plan.shortages.length === 0 ? 'success' : 'info',
      plan.shortages.length === 0
        ? `All ${plan.allocationsToWrite.length} BOM line(s) allocated exclusively to "${activeProject.context.name}".`
        : `Allocated ${plan.allocationsToWrite.length} item(s); ${plan.shortages.length} BOM line(s) still short.`
    );
  };

  const handleReleaseAllocations = async () => {
    if (!activeProject) return;
    await onReleaseProjectStock(
      activeProject.id,
      `Released stock allocations from "${activeProject.context.name}" back to shared pool`
    );
    notify('info', `Released allocated parts from "${activeProject.context.name}" back into available stock.`);
  };

  const handleApproveSubstitution = async (
    row: InventoryMatchRow,
    alt: AlternativeStockOption
  ) => {
    if (!activeProject) return;
    const nowIso = new Date().toISOString();
    const updatedBom: ProjectBomRecord = {
      ...row.bomItem,
      substitutedInventoryId: alt.inventoryItem.id,
      substitutedName: alt.inventoryItem.name,
      notes: `${row.bomItem.notes ? row.bomItem.notes + ' · ' : ''}User approved substitution: ${row.bomItem.name} -> ${alt.inventoryItem.name}`,
      updatedAt: nowIso,
    };
    await onUpsertBomItem(activeProject.id, updatedBom);

    const nextBoms = bomItems.map((b) => (b.id === updatedBom.id ? updatedBom : b));
    const plan = buildAllocationPlan(nextBoms, inventory, allocations, activeProject.id);
    const matchingAlloc = plan.allocationsToWrite.find((a) => a.bomItemId === updatedBom.id);
    if (matchingAlloc) {
      await onAllocateProjectStock(
        activeProject.id,
        [matchingAlloc],
        `Allocated approved substitute ${alt.inventoryItem.name}`
      );
    }
    await onLogInventoryEvent({
      id: makeEventId('sub'),
      eventType: 'substitute',
      inventoryItemId: alt.inventoryItem.id,
      projectId: activeProject.id,
      projectName: activeProject.context.name,
      componentName: `${row.bomItem.name} -> ${alt.inventoryItem.name}`,
      modelNumber: alt.inventoryItem.modelNumber,
      quantityDelta: 0,
      unitPricePkr: alt.inventoryItem.estimatedPricePkr,
      totalCostPkr: 0,
      supplier: 'User Approved Alternative',
      note: alt.reason,
      createdAt: nowIso,
    });
    notify(
      'success',
      `Substituted "${row.bomItem.name}" with "${alt.inventoryItem.name}" (confirmed by user).`
    );
  };

  const handleClearSubstitution = async (bomItem: ProjectBomRecord) => {
    if (!activeProject) return;
    await onUpsertBomItem(activeProject.id, {
      ...bomItem,
      substitutedInventoryId: '',
      substitutedName: '',
      updatedAt: new Date().toISOString(),
    });
    notify('info', `Cleared substitution on "${bomItem.name}".`);
  };

  const openAddBomModal = () => {
    setEditingBomItem(null);
    setBomPresetId('');
    setBomFormName('');
    setBomFormModel('');
    setBomFormCategory('Sensor');
    setBomFormQty(1);
    setBomFormVoltage('');
    setBomFormCurrent('');
    setBomFormSpecs('');
    setBomFormPins('');
    setBomFormPrice(150);
    setBomFormEssential(true);
    setBomEditModalOpen(true);
  };

  const openEditBomModal = (item: ProjectBomRecord) => {
    setEditingBomItem(item);
    setBomPresetId('');
    setBomFormName(item.name);
    setBomFormModel(item.modelNumber);
    setBomFormCategory(item.category);
    setBomFormQty(item.requiredQuantity);
    setBomFormVoltage(item.voltageRating);
    setBomFormCurrent(item.currentRating);
    setBomFormSpecs(item.specifications);
    setBomFormPins(item.pinNames.join(', '));
    setBomFormPrice(item.estimatedPricePkr);
    setBomFormEssential(item.isEssential);
    setBomEditModalOpen(true);
  };

  const applyBomPreset = (specId: string) => {
    const spec = TRUSTED_COMPONENT_SPECS[specId];
    if (!spec) {
      setBomPresetId('');
      return;
    }
    setBomPresetId(specId);
    setBomFormName(spec.name);
    setBomFormModel(spec.modelNumber);
    setBomFormCategory(spec.category);
    setBomFormVoltage(spec.operatingVoltage);
    setBomFormCurrent(spec.currentRating || '');
    setBomFormSpecs(spec.electricalSpecs);
    setBomFormPins(spec.pins.map((p) => p.pinName).join(', '));
    setBomFormPrice(spec.estimatedPricePkr ?? COMPONENT_ESTIMATED_PKR[spec.id] ?? 200);
  };

  const handleSaveBomModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !bomFormName.trim()) return;
    const nowIso = new Date().toISOString();
    const preset = bomPresetId ? TRUSTED_COMPONENT_SPECS[bomPresetId] : undefined;

    let record: ProjectBomRecord;
    if (preset && !editingBomItem) {
      record = createBomRecordFromSpec(activeProject.id, preset, bomFormQty, {
        isEssential: bomFormEssential,
        idSuffix: Date.now().toString(36).slice(-4),
      });
    } else {
      const pins = bomFormPins
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 40);
      const hasSpecs = bomFormVoltage.trim().length > 0 && bomFormSpecs.trim().length > 0;
      record = {
        id: editingBomItem?.id || slugifyComponentId(`${bomFormName}-${Date.now().toString(36).slice(-4)}`),
        projectId: activeProject.id,
        componentKey: editingBomItem?.componentKey || preset?.id || slugifyComponentId(bomFormModel || bomFormName),
        name: bomFormName.trim(),
        modelNumber: bomFormModel.trim() || 'Verify model manually',
        category: bomFormCategory,
        requiredQuantity: Math.max(1, Math.floor(bomFormQty || 1)),
        specifications:
          bomFormSpecs.trim() || 'Custom BOM item — verify electrical datasheet before assembly.',
        voltageRating: bomFormVoltage.trim(),
        currentRating: bomFormCurrent.trim(),
        pinNames: pins,
        estimatedPricePkr: Math.max(0, Math.round(bomFormPrice || 0)),
        compatibleAlternatives:
          editingBomItem?.compatibleAlternatives ||
          getCatalogCompatibleAlternatives(preset?.id || '', bomFormName),
        datasheetUrl: editingBomItem?.datasheetUrl || preset?.datasheetUrl || '',
        virtualLabType: editingBomItem?.virtualLabType ?? preset?.virtualLabType ?? null,
        isEssential: bomFormEssential,
        verificationStatus: preset
          ? 'verified-catalog'
          : hasSpecs
          ? 'user-confirmed'
          : 'unverified-estimate',
        substitutedInventoryId: editingBomItem?.substitutedInventoryId || '',
        substitutedName: editingBomItem?.substitutedName || '',
        notes: editingBomItem?.notes || '',
        createdAt: editingBomItem?.createdAt || nowIso,
        updatedAt: nowIso,
      };
    }

    await onUpsertBomItem(activeProject.id, record);
    setBomEditModalOpen(false);
    notify('success', `${editingBomItem ? 'Updated' : 'Added'} BOM requirement: ${record.name} ×${record.requiredQuantity}.`);
  };

  // ==================== Purchase Recording Handler ====================
  const openPurchaseModal = (row: InventoryMatchRow) => {
    setPurchaseTarget(row);
    setPurchaseQty(Math.max(1, row.remainingToAcquireQty || row.requiredQty));
    setPurchaseUnitCost(row.bomItem.estimatedPricePkr || 150);
    setPurchaseSupplier('');
    setPurchaseNote(`Purchased for ${activeProject?.context.name || 'project'}`);
  };

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseTarget) return;
    const qty = Math.max(1, Math.floor(purchaseQty || 1));
    const unitPrice = Math.max(0, Math.round(purchaseUnitCost || 0));
    const nowIso = new Date().toISOString();
    const existing = purchaseTarget.matchedInventory;
    const bom = purchaseTarget.bomItem;
    const key = existing?.componentKey || bom.componentKey || slugifyComponentId(bom.name);

    const nextInv: InventoryRecord = existing
      ? {
          ...existing,
          totalQuantity: existing.totalQuantity + qty,
          estimatedPricePkr: unitPrice > 0 ? unitPrice : existing.estimatedPricePkr,
          updatedAt: nowIso,
        }
      : {
          id: slugifyComponentId(`inv-${key}-${Date.now().toString(36).slice(-4)}`),
          componentKey: key,
          customComponentId: '',
          name: bom.name,
          modelNumber: bom.modelNumber || bom.name,
          category: bom.category,
          manufacturer: 'Purchased Stock',
          operatingVoltage: bom.voltageRating,
          logicVoltage: bom.voltageRating,
          currentRating: bom.currentRating,
          specifications: bom.specifications,
          pins: bom.pinNames.map((pinName) => ({
            pinName,
            pinFunction: 'Signal / Power',
            voltage: bom.voltageRating || 'Verify',
            direction: inferPinDirection(pinName, ''),
          })),
          pinNames: bom.pinNames,
          totalQuantity: qty,
          estimatedPricePkr: unitPrice,
          compatibleAlternatives: bom.compatibleAlternatives,
          datasheetUrl: bom.datasheetUrl,
          visibleMarkings: [],
          verificationSource:
            bom.verificationStatus === 'verified-catalog'
              ? 'verified-catalog'
              : bom.verificationStatus === 'verified-saved-db'
              ? 'verified-saved-db'
              : bom.verificationStatus === 'unverified-estimate'
              ? 'unverified-estimate'
              : 'user-confirmed',
          virtualLabType: bom.virtualLabType,
          notes: purchaseNote.trim() || bom.notes,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

    await onUpsertInventoryItem(nextInv, {
      id: makeEventId('buy'),
      eventType: 'purchase',
      inventoryItemId: nextInv.id,
      projectId: activeProject?.id || '',
      projectName: activeProject?.context.name || '',
      componentName: nextInv.name,
      modelNumber: nextInv.modelNumber,
      quantityDelta: qty,
      unitPricePkr: unitPrice,
      totalCostPkr: qty * unitPrice,
      supplier: purchaseSupplier.trim() || 'Local Electronics Store',
      note: purchaseNote.trim() || 'Recorded stock purchase',
      createdAt: nowIso,
    });

    setPurchaseTarget(null);
    notify(
      'success',
      `Recorded purchase of ${nextInv.name} ×${qty} (PKR ${(qty * unitPrice).toLocaleString()}). Inventory updated.`
    );
  };

  // ==================== Build Package Generation ====================
  const handleGenerateBuildPackage = async (forceDeterministic = false) => {
    if (!activeProject) return;
    setBuildLoading(true);
    setBuildError(null);
    try {
      if (forceDeterministic) {
        const pkg = buildCompleteProjectPackageFromInventory(
          activeProject,
          bomItems,
          inventory,
          allocations
        );
        setBuildPackage(pkg);
        setBuildSection('overview');
        notify('success', `Built verified circuit & firmware package locally for "${activeProject.context.name}".`);
        return;
      }

      const res = await requestInventoryBuildPackage({
        projectId: activeProject.id,
        projectContext: activeProject.context,
        bomItems,
        inventory,
        allocations,
        language: 'en',
      });
      setBuildPackage(res.buildPackage);
      setBuildSection('overview');
      notify('success', `Generated complete project build package using ${res.modelUsed}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI build service.';
      setBuildError(msg);
    } finally {
      setBuildLoading(false);
    }
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col bg-[#F7F8FA] text-[#172033] overflow-hidden"
      data-testid="inventory-workspace"
    >
      {/* Top KPI & Active Project Header Strip */}
      <div className="shrink-0 bg-[#FFFFFF] border-b border-[#E8ECF1] px-4 lg:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#087EBA]">
                AI Smart Component Inventory &amp; Universal BOM Manager
              </div>
              <div className="flex flex-wrap items-center gap-2.5 mt-0.5">
                <h2 className="font-display text-base font-semibold text-[#172033]">
                  Hardware Stock, Multi-Project Allocations &amp; Build Readiness
                </h2>
                {projects.length > 0 ? (
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                    <span>Active Project:</span>
                    <select
                      value={activeProject?.id || ''}
                      onChange={(e) => onSelectProject(e.target.value)}
                      data-testid="inventory-project-selector"
                      className="px-2 py-1 text-xs font-medium text-[#172033] bg-[#F7F8FA] border border-[#E8ECF1] rounded-md focus:outline-none focus:border-[#087EBA]"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.context.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={onCreateProjectRequest}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#087EBA] bg-[#EFF8FF] border border-[#BAE6FD] rounded-md hover:bg-[#E0F2FE] transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Project</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenVisionScanner}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors"
              >
                <Camera className="w-3.5 h-3.5 text-[#087EBA]" />
                <span>Open Camera Scanner</span>
              </button>
              <button
                type="button"
                onClick={openAddInventoryModal}
                data-testid="inventory-add-component-btn"
                className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white rounded-md"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Component</span>
              </button>
            </div>
          </div>

          {/* 4-Cell Telemetry Strip (Tabular-Nums) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="bg-[#F7F8FA] border border-[#E8ECF1] rounded-md px-3 py-2">
              <div className="text-[11px] font-medium text-[#64748B]">Owned Components</div>
              <div className="mt-0.5 text-sm font-semibold text-[#172033] tabular-nums">
                {totals.typesCount} types · {totals.totalUnits} pcs
              </div>
              <div className="text-[11px] text-[#8490A3] tabular-nums">
                Est. Value PKR {totals.totalEstimatedValuePkr.toLocaleString()}
              </div>
            </div>

            <div className="bg-[#F7F8FA] border border-[#E8ECF1] rounded-md px-3 py-2">
              <div className="text-[11px] font-medium text-[#64748B]">Allocated Across Projects</div>
              <div className="mt-0.5 text-sm font-semibold text-[#172033] tabular-nums">
                {totals.totalAllocatedUnits} units reserved
              </div>
              <div className="text-[11px] text-[#8490A3] tabular-nums">
                {Math.max(0, totals.totalUnits - totals.totalAllocatedUnits)} free in shared pool
              </div>
            </div>

            <div className="bg-[#F7F8FA] border border-[#E8ECF1] rounded-md px-3 py-2">
              <div className="text-[11px] font-medium text-[#64748B]">Active Project Readiness</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span
                  className={`text-sm font-semibold tabular-nums ${
                    readiness.isReady
                      ? 'text-[#15803D]'
                      : readiness.readinessPercent >= 60
                      ? 'text-[#B45309]'
                      : 'text-[#172033]'
                  }`}
                >
                  {activeProject ? `${readiness.readinessPercent}%` : '—'}
                </span>
                <span className="text-[11px] text-[#8490A3] tabular-nums">
                  {activeProject
                    ? `${readiness.availableComponentsCount}/${readiness.totalRequiredComponents} BOM parts ready`
                    : 'Select a project'}
                </span>
              </div>
            </div>

            <div className="bg-[#F7F8FA] border border-[#E8ECF1] rounded-md px-3 py-2">
              <div className="text-[11px] font-medium text-[#64748B]">Build Possibilities (AI)</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-sm font-semibold text-[#15803D] tabular-nums">
                  {intelSummary.buildReadyCount} ready
                </span>
                <span className="text-[11px] text-[#64748B] tabular-nums">
                  / {intelSummary.possibleProjectsCount} ideas
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubTab('intelligence')}
                className="text-[11px] font-medium text-[#087EBA] hover:underline tabular-nums mt-0.5"
              >
                {intelSummary.scannedComponentsCount > 0
                  ? `${intelSummary.scannedComponentsCount} scanned · View ideas`
                  : 'Open AI Intelligence'}
              </button>
            </div>
          </div>

          {/* Clean Sub-Navigation Bar */}
          <div
            className="flex items-center gap-1 overflow-x-auto pb-0.5"
            role="tablist"
            aria-label="Inventory workspace sections"
          >
            {SUB_TABS.map((tab) => {
              const active = activeSubTab === tab.id;
              let countHint: string | null = null;
              if (tab.id === 'inventory') countHint = String(inventory.length);
              if (tab.id === 'intelligence') {
                countHint =
                  intelSummary.possibleProjectsCount > 0
                    ? `${intelSummary.buildReadyCount}/${intelSummary.possibleProjectsCount}`
                    : '0';
              }
              if (tab.id === 'bom' && activeProject) countHint = String(bomItems.length);
              if (tab.id === 'missing' && activeProject && missingOrBlockedRows.length > 0) {
                countHint = String(missingOrBlockedRows.length);
              }
              if (tab.id === 'history' && inventoryEvents.length > 0) {
                countHint = String(inventoryEvents.length);
              }

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveSubTab(tab.id)}
                  data-testid={`inventory-subtab-${tab.id}`}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#172033] text-white border-[#172033]'
                      : 'bg-[#FFFFFF] text-[#64748B] border-[#E8ECF1] hover:text-[#172033] hover:bg-[#F7F8FA]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {countHint !== null && (
                    <span
                      className={`text-[10px] tabular-nums px-1.5 py-0.2 rounded ${
                        active ? 'bg-white/20 text-white' : 'bg-[#F7F8FA] text-[#64748B]'
                      }`}
                    >
                      {countHint}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Inline Status Notice */}
      {statusNotice && (
        <div
          className={`shrink-0 px-4 lg:px-6 py-2 text-xs border-b flex items-center justify-between gap-3 ${
            statusNotice.tone === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              : statusNotice.tone === 'success'
              ? 'bg-[#ECFDF3] border-[#BBF7D0] text-[#15803D]'
              : 'bg-[#EFF8FF] border-[#BAE6FD] text-[#087EBA]'
          }`}
        >
          <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-3">
            <span>{statusNotice.text}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="p-0.5 rounded hover:bg-black/5"
              aria-label="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Workspace Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 lg:px-6 py-5">
        <div className="max-w-7xl mx-auto space-y-5">
          {/* ==================== TAB 1: MY INVENTORY ==================== */}
          {activeSubTab === 'inventory' && (
            <section className="space-y-4">
              <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="w-3.5 h-3.5 text-[#8490A3] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by name, model, marking, or spec..."
                      data-testid="inventory-search-input"
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033] placeholder-[#8490A3] focus:outline-none focus:border-[#087EBA]"
                    />
                  </div>

                  <select
                    value={categoryFilter}
                    onChange={(e) =>
                      setCategoryFilter(e.target.value as 'all' | VisionComponentCategory)
                    }
                    className="px-2.5 py-1.5 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033]"
                  >
                    <option value="all">All Categories</option>
                    {INVENTORY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={verificationFilter}
                    onChange={(e) =>
                      setVerificationFilter(e.target.value as 'all' | 'verified' | 'unverified')
                    }
                    className="px-2.5 py-1.5 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033]"
                  >
                    <option value="all">All Verification States</option>
                    <option value="verified">Verified / Confirmed</option>
                    <option value="unverified">Needs Verification</option>
                  </select>
                </div>

                <div className="text-xs text-[#64748B] tabular-nums">
                  Showing {filteredInventory.length} of {inventory.length} owned items
                </div>
              </div>

              {inventory.length === 0 ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-10 text-center max-w-2xl mx-auto">
                  <Boxes className="w-9 h-9 text-[#087EBA] mx-auto mb-3" />
                  <h3 className="text-sm font-semibold text-[#172033]">
                    Your Hardware Inventory Is Empty
                  </h3>
                  <p className="mt-1.5 text-xs text-[#64748B] leading-relaxed">
                    No pre-seeded placeholder components are injected. Scan physical electronics
                    with AI Vision, upload component photos, or add components manually to track real
                    stock across your robotics projects.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('scan')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#EFF8FF] border border-[#E8ECF1] rounded-md"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#087EBA]" />
                      <span>Scan or Upload Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={openAddInventoryModal}
                      className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-md"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Component Manually</span>
                    </button>
                  </div>
                </div>
              ) : filteredInventory.length === 0 ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center text-xs text-[#64748B]">
                  No inventory items match your current search or filters.
                </div>
              ) : (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                          <th className="py-2.5 px-3.5">Component &amp; Model</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3">Electrical Specs</th>
                          <th className="py-2.5 px-3">Stock &amp; Allocations</th>
                          <th className="py-2.5 px-3">Verification</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8ECF1] text-xs">
                        {filteredInventory.map((item) => {
                          const av = availabilityMap.get(item.id);
                          const freeQty = av?.availableQuantity ?? item.totalQuantity;
                          const otherProjectsLabel =
                            av && av.otherProjectIds.length > 0
                              ? av.otherProjectIds
                                  .map((pid) => projectNameById.get(pid) || pid)
                                  .join(', ')
                              : '';
                          return (
                            <tr key={item.id} className="hover:bg-[#F7F8FA]/70 transition-colors">
                              <td className="py-3 px-3.5 align-top">
                                <div className="font-semibold text-[#172033]">{item.name}</div>
                                <div className="text-[11px] text-[#64748B] font-mono">
                                  {item.modelNumber}
                                </div>
                                {item.manufacturer && (
                                  <div className="text-[11px] text-[#8490A3]">
                                    {item.manufacturer}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 align-top text-[#475569] whitespace-nowrap">
                                {item.category}
                              </td>
                              <td className="py-3 px-3 align-top max-w-[260px]">
                                <div className="text-[#172033]">
                                  {item.operatingVoltage || 'Voltage unverified'}
                                  {item.currentRating ? ` · ${item.currentRating}` : ''}
                                </div>
                                <div className="text-[11px] text-[#64748B] line-clamp-2 mt-0.5">
                                  {item.specifications}
                                </div>
                              </td>
                              <td className="py-3 px-3 align-top whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleAdjustQuantity(item, -1)}
                                    disabled={item.totalQuantity <= 0}
                                    className="w-6 h-6 rounded border border-[#E8ECF1] bg-[#FFFFFF] hover:bg-[#F7F8FA] text-[#172033] font-medium disabled:opacity-40"
                                    aria-label={`Decrease quantity for ${item.name}`}
                                  >
                                    -
                                  </button>
                                  <span className="w-8 text-center font-semibold tabular-nums text-[#172033]">
                                    ×{item.totalQuantity}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleAdjustQuantity(item, 1)}
                                    className="w-6 h-6 rounded border border-[#E8ECF1] bg-[#FFFFFF] hover:bg-[#F7F8FA] text-[#172033] font-medium"
                                    aria-label={`Increase quantity for ${item.name}`}
                                  >
                                    +
                                  </button>
                                </div>
                                <div className="text-[11px] text-[#64748B] tabular-nums mt-1">
                                  {freeQty} free · {av?.allocatedToCurrentProject ?? 0} this proj
                                  {av && av.allocatedToOtherProjects > 0
                                    ? ` · ${av.allocatedToOtherProjects} reserved (${otherProjectsLabel})`
                                    : ''}
                                </div>
                              </td>
                              <td className="py-3 px-3 align-top whitespace-nowrap">
                                <span
                                  className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded border ${verificationBadgeClass(
                                    item.verificationSource
                                  )}`}
                                >
                                  {verificationLabel(item.verificationSource)}
                                </span>
                                <div className="text-[11px] text-[#8490A3] tabular-nums mt-1">
                                  PKR {item.estimatedPricePkr.toLocaleString()} ea
                                </div>
                              </td>
                              <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInspectTarget({ kind: 'inventory', item });
                                      setActiveSubTab('details');
                                    }}
                                    className="px-2 py-1 text-[11px] font-medium text-[#087EBA] hover:bg-[#EFF8FF] rounded"
                                  >
                                    Details
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditInventoryModal(item)}
                                    className="p-1.5 text-[#64748B] hover:text-[#172033] hover:bg-[#F7F8FA] rounded"
                                    title="Edit specifications"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteItem(item)}
                                    className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                                    title="Delete from inventory"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ==================== TAB 2: SCAN COMPONENT ==================== */}
          {activeSubTab === 'scan' && (
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#172033]">
                      Upload Photo or Launch Live AI Camera
                    </h3>
                    <p className="text-xs text-[#64748B] mt-1">
                      Identify Arduino, ESP32, IC markings, resistors, sensors, or custom PCBs.
                      Unfamiliar parts are flagged for manual verification rather than assigned
                      invented specs.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Optional label/marking hint (helps OCR on worn ICs)
                  </label>
                  <input
                    type="text"
                    value={scanHint}
                    onChange={(e) => setScanHint(e.target.value)}
                    placeholder="e.g. L298N, 10k resistor, ESP32-WROOM-32"
                    className="w-full px-3 py-1.5 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033]"
                  />
                </div>

                <input
                  ref={scanFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleUploadComponentPhoto(e.target.files)}
                />

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => scanFileInputRef.current?.click()}
                    className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-md disabled:opacity-50"
                  >
                    {scanning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{scanning ? 'Analyzing Photo...' : 'Upload Component Photo'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenVisionScanner}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#EFF8FF] border border-[#E8ECF1] rounded-md"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#087EBA]" />
                    <span>Open Live Camera Scanner</span>
                  </button>
                </div>

                {scanPreviewUrl && (
                  <div className="border border-[#E8ECF1] rounded-md overflow-hidden bg-[#0F172A]">
                    <img
                      src={scanPreviewUrl}
                      alt="Uploaded component preview"
                      className="w-full max-h-64 object-contain mx-auto"
                    />
                  </div>
                )}

                {scanError && (
                  <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                    {scanError}
                  </div>
                )}
              </div>

              <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-5 space-y-4">
                <h3 className="text-sm font-semibold text-[#172033]">
                  Recognition Confirmation
                </h3>

                {!activeScanCandidate ? (
                  <div className="py-10 text-center text-xs text-[#64748B] border border-dashed border-[#E8ECF1] rounded-md">
                    Upload a component image on the left to inspect its detected model, markings,
                    voltage rating, and pinout before adding it to inventory.
                  </div>
                ) : (
                  <div className="space-y-3.5 text-xs">
                    {detectedCandidates.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {detectedCandidates.map((cand, idx) => (
                          <button
                            key={cand.localId}
                            type="button"
                            onClick={() => setSelectedScanIdx(idx)}
                            className={`px-2.5 py-1 rounded border text-[11px] font-medium ${
                              idx === selectedScanIdx
                                ? 'bg-[#172033] text-white border-[#172033]'
                                : 'bg-[#F7F8FA] text-[#475569] border-[#E8ECF1]'
                            }`}
                          >
                            {cand.componentName} ({cand.confidence}%)
                          </button>
                        ))}
                      </div>
                    )}

                    {(activeScanCandidate.isUnknown || activeScanCandidate.isUncertain) && (
                      <div className="p-2.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Low confidence or unrecognized custom component. Verify model &amp;
                          electrical ratings manually after adding — no specs were invented.
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded-md p-3">
                      <div>
                        <div className="text-[11px] text-[#64748B]">Name</div>
                        <div className="font-semibold text-[#172033]">
                          {activeScanCandidate.componentName}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#64748B]">Model / Marking</div>
                        <div className="font-mono text-[#172033]">
                          {activeScanCandidate.modelNumber}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#64748B]">Operating Voltage</div>
                        <div className="text-[#172033]">
                          {activeScanCandidate.operatingVoltage || 'Verify datasheet'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#64748B]">Confidence</div>
                        <div className="font-semibold tabular-nums text-[#087EBA]">
                          {activeScanCandidate.confidence}%
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] font-medium text-[#64748B] mb-1">
                        Specifications &amp; Compatibility
                      </div>
                      <p className="text-[#475569] leading-relaxed">
                        {activeScanCandidate.electricalSpecs || 'Manual verification recommended.'}
                      </p>
                    </div>

                    {activeScanCandidate.pinNames.length > 0 && (
                      <div>
                        <div className="text-[11px] font-medium text-[#64748B] mb-1">
                          Pinout ({activeScanCandidate.pinNames.length} pins)
                        </div>
                        <div className="font-mono text-[11px] text-[#172033] bg-[#F7F8FA] border border-[#E8ECF1] rounded p-2">
                          {activeScanCandidate.pinNames.join(' · ')}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E8ECF1]">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-[#172033]">
                        <span>Quantity:</span>
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={scanQty}
                          onChange={(e) => setScanQty(Math.max(1, Number(e.target.value) || 1))}
                          className="w-20 px-2 py-1 border border-[#E8ECF1] rounded bg-[#F7F8FA] tabular-nums"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleConfirmScannedToInventory()}
                        className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-md"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Confirm &amp; Add to Inventory</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ==================== TAB 3: PROJECT BOM ==================== */}
          {activeSubTab === 'bom' && (
            <section className="space-y-4">
              {!activeProject ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center">
                  <p className="text-xs text-[#64748B]">
                    Create or select a project to manage its Bill of Materials and inventory match.
                  </p>
                  <button
                    type="button"
                    onClick={onCreateProjectRequest}
                    className="btn-3d-primary mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-md"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Project</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div>
                      <div className="text-xs font-semibold text-[#172033]">
                        BOM for: {activeProject.context.name}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        Board: {activeProject.context.targetBoards || 'Not set'} · Power:{' '}
                        {activeProject.context.powerSourceAndRails || 'Not set'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={bomGeneratingAi}
                        onClick={() => void handleGenerateAiBom()}
                        data-testid="inventory-generate-ai-bom-btn"
                        className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white rounded-md disabled:opacity-50"
                      >
                        {bomGeneratingAi ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{bomGeneratingAi ? 'Generating BOM...' : 'Generate BOM (AI)'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleSyncDeterministicBom()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#EFF8FF] border border-[#E8ECF1] rounded-md"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-[#087EBA]" />
                        <span>Sync from Lab &amp; Context</span>
                      </button>

                      <button
                        type="button"
                        onClick={openAddBomModal}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add BOM Line</span>
                      </button>

                      <button
                        type="button"
                        disabled={bomItems.length === 0 || inventory.length === 0}
                        onClick={() => void handleAllocateAvailableStock()}
                        data-testid="inventory-allocate-stock-btn"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#15803D] bg-[#ECFDF3] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-md disabled:opacity-40"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>Allocate Stock</span>
                      </button>

                      {activeProjectAllocations.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleReleaseAllocations()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#64748B] hover:text-[#B91C1C] bg-[#FFFFFF] border border-[#E8ECF1] rounded-md"
                        >
                          <span>Release ({readiness.allocatedUnitsCount})</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {matchRows.length === 0 ? (
                    <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center text-xs text-[#64748B]">
                      No BOM lines yet for "{activeProject.context.name}". Click{' '}
                      <strong>Generate BOM (AI)</strong> or{' '}
                      <strong>Sync from Lab &amp; Context</strong> above.
                    </div>
                  ) : (
                    <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                              <th className="py-2.5 px-3.5">Required Part</th>
                              <th className="py-2.5 px-3">Specs &amp; Pins</th>
                              <th className="py-2.5 px-3">Qty Breakdown</th>
                              <th className="py-2.5 px-3">Match Status</th>
                              <th className="py-2.5 px-3">Alternatives / Est.</th>
                              <th className="py-2.5 px-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E8ECF1] text-xs">
                            {matchRows.map((row) => {
                              const meta = matchStatusMeta(row.status);
                              const safeUrl = safeDatasheetUrl(row.bomItem.datasheetUrl);
                              return (
                                <tr key={row.bomItem.id} className="hover:bg-[#F7F8FA]/70">
                                  <td className="py-3 px-3.5 align-top">
                                    <div className="font-semibold text-[#172033]">
                                      {row.bomItem.name}
                                    </div>
                                    <div className="text-[11px] text-[#64748B] font-mono">
                                      {row.bomItem.modelNumber}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                      <span className="text-[10px] text-[#64748B]">
                                        {row.bomItem.category}
                                      </span>
                                      {row.bomItem.isEssential && (
                                        <span className="text-[10px] font-medium text-[#087EBA]">
                                          Essential
                                        </span>
                                      )}
                                      <span
                                        className={`px-1.5 py-0.2 text-[10px] rounded border ${verificationBadgeClass(
                                          row.bomItem.verificationStatus
                                        )}`}
                                      >
                                        {verificationLabel(row.bomItem.verificationStatus)}
                                      </span>
                                    </div>
                                    {row.bomItem.substitutedName && (
                                      <div className="mt-1 text-[11px] text-[#087EBA] flex items-center gap-1.5">
                                        <span>Substituted: {row.bomItem.substitutedName}</span>
                                        <button
                                          type="button"
                                          onClick={() => void handleClearSubstitution(row.bomItem)}
                                          className="underline text-[#64748B] hover:text-[#172033]"
                                        >
                                          Revert
                                        </button>
                                      </div>
                                    )}
                                  </td>

                                  <td className="py-3 px-3 align-top max-w-[260px]">
                                    <div className="text-[#172033]">
                                      {row.bomItem.voltageRating || 'Verify voltage'}
                                      {row.bomItem.currentRating
                                        ? ` · ${row.bomItem.currentRating}`
                                        : ''}
                                    </div>
                                    <div className="text-[11px] text-[#64748B] line-clamp-2 mt-0.5">
                                      {row.bomItem.specifications}
                                    </div>
                                    {row.bomItem.pinNames.length > 0 && (
                                      <div className="text-[10px] font-mono text-[#8490A3] mt-1 truncate">
                                        Pins: {row.bomItem.pinNames.slice(0, 6).join(', ')}
                                        {row.bomItem.pinNames.length > 6 ? '…' : ''}
                                      </div>
                                    )}
                                  </td>

                                  <td className="py-3 px-3 align-top whitespace-nowrap tabular-nums">
                                    <div className="font-semibold text-[#172033]">
                                      Need ×{row.requiredQty}
                                    </div>
                                    <div className="text-[11px] text-[#64748B]">
                                      Avail {row.effectiveAvailableForProject} (Free{' '}
                                      {row.availableUnreservedQty}
                                      {row.allocatedToThisProjectQty > 0
                                        ? `, Alloc ${row.allocatedToThisProjectQty}`
                                        : ''}
                                      )
                                    </div>
                                    {row.allocatedToOtherProjectsQty > 0 && (
                                      <div className="text-[11px] text-[#B45309]">
                                        {row.allocatedToOtherProjectsQty} reserved elsewhere
                                      </div>
                                    )}
                                    {row.remainingToAcquireQty > 0 && (
                                      <div className="text-[11px] font-medium text-[#B91C1C]">
                                        Acquire ×{row.remainingToAcquireQty}
                                      </div>
                                    )}
                                  </td>

                                  <td className="py-3 px-3 align-top">
                                    <span
                                      className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap ${meta.cls}`}
                                    >
                                      {meta.label}
                                    </span>
                                    {row.compatibilityNote && (
                                      <div className="text-[11px] text-[#B91C1C] mt-1 max-w-[200px]">
                                        {row.compatibilityNote}
                                      </div>
                                    )}
                                  </td>

                                  <td className="py-3 px-3 align-top max-w-[220px]">
                                    <div className="text-[11px] text-[#172033] tabular-nums">
                                      Est. PKR {row.bomItem.estimatedPricePkr.toLocaleString()} ea
                                    </div>
                                    {row.alternativesInInventory.length > 0 && (
                                      <div className="mt-1 space-y-1">
                                        {row.alternativesInInventory.slice(0, 2).map((alt) => (
                                          <button
                                            key={alt.inventoryItem.id}
                                            type="button"
                                            onClick={() => void handleApproveSubstitution(row, alt)}
                                            className="block w-full text-left px-2 py-1 text-[11px] rounded bg-[#EFF8FF] hover:bg-[#E0F2FE] text-[#087EBA] border border-[#BAE6FD]"
                                          >
                                            Use {alt.inventoryItem.name} (×{alt.availableQty} free)
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                    {row.catalogAlternatives.length > 0 && (
                                      <div className="text-[10px] text-[#8490A3] mt-1">
                                        Alt: {row.catalogAlternatives.slice(0, 3).join(', ')}
                                      </div>
                                    )}
                                    {safeUrl && (
                                      <a
                                        href={safeUrl}
                                        target="_blank"
                                        rel="noreferrer noopener"
                                        className="inline-flex items-center gap-1 text-[11px] text-[#087EBA] hover:underline mt-1"
                                      >
                                        <span>Datasheet</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </td>

                                  <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInspectTarget({ kind: 'bom', item: row.bomItem });
                                          setActiveSubTab('details');
                                        }}
                                        className="px-2 py-1 text-[11px] font-medium text-[#087EBA] hover:bg-[#EFF8FF] rounded"
                                      >
                                        Details
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openEditBomModal(row.bomItem)}
                                        className="p-1.5 text-[#64748B] hover:text-[#172033] hover:bg-[#F7F8FA] rounded"
                                        title="Edit BOM item"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void onDeleteBomItem(activeProject.id, row.bomItem.id)
                                        }
                                        className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded"
                                        title="Remove BOM item"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* ==================== TAB 4: MISSING COMPONENTS ==================== */}
          {activeSubTab === 'missing' && (
            <section className="space-y-4">
              {!activeProject ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center text-xs text-[#64748B]">
                  Select a project to inspect missing, insufficient, or incompatible parts.
                </div>
              ) : missingOrBlockedRows.length === 0 ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center">
                  <CheckCircle2 className="w-8 h-8 text-[#16A36A] mx-auto mb-2" />
                  <h3 className="text-sm font-semibold text-[#172033]">
                    No Missing or Incompatible Components
                  </h3>
                  <p className="text-xs text-[#64748B] mt-1">
                    Every BOM requirement for "{activeProject.context.name}" is satisfied by your
                    current compatible stock.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[#475569]">
                      Showing <strong>{missingOrBlockedRows.length}</strong> unresolved BOM item(s)
                      for <strong>{activeProject.context.name}</strong> · Estimated acquisition
                      cost:{' '}
                      <strong className="tabular-nums text-[#172033]">
                        PKR {readiness.estimatedPurchaseCostPkr.toLocaleString()}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('scan')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#087EBA] bg-[#EFF8FF] border border-[#BAE6FD] rounded-md"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Scan Newly Acquired Part</span>
                    </button>
                  </div>

                  {missingOrBlockedRows.map((row) => {
                    const meta = matchStatusMeta(row.status);
                    return (
                      <div
                        key={row.bomItem.id}
                        className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#172033]">
                              {row.bomItem.name}
                            </span>
                            <span className="text-xs font-mono text-[#64748B]">
                              {row.bomItem.modelNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 text-[11px] font-medium rounded border ${meta.cls}`}
                            >
                              {meta.label}
                            </span>
                          </div>
                          <div className="text-xs text-[#64748B] tabular-nums">
                            Required: ×{row.requiredQty} · Available for project:{' '}
                            {row.effectiveAvailableForProject} · Need to acquire:{' '}
                            <strong className="text-[#B91C1C]">
                              ×{row.remainingToAcquireQty}
                            </strong>{' '}
                            (~PKR {row.estimatedMissingCostPkr.toLocaleString()})
                          </div>
                          {row.compatibilityNote && (
                            <div className="text-xs text-[#B91C1C]">{row.compatibilityNote}</div>
                          )}
                          {row.catalogAlternatives.length > 0 && (
                            <div className="text-[11px] text-[#64748B]">
                              Compatible catalog alternatives:{' '}
                              {row.catalogAlternatives.join(', ')}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {row.alternativesInInventory.map((alt) => (
                            <button
                              key={alt.inventoryItem.id}
                              type="button"
                              onClick={() => void handleApproveSubstitution(row, alt)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#087EBA] bg-[#EFF8FF] hover:bg-[#E0F2FE] border border-[#BAE6FD] rounded-md"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>
                                Approve &amp; Use {alt.inventoryItem.name} (×{alt.availableQty})
                              </span>
                            </button>
                          ))}

                          <button
                            type="button"
                            onClick={() => openPurchaseModal(row)}
                            data-testid={`record-purchase-${row.bomItem.id}`}
                            className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white rounded-md"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            <span>Record Purchase</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* ==================== TAB 5: PROJECT READINESS & BUILD PACKAGE ==================== */}
          {activeSubTab === 'readiness' && (
            <section className="space-y-5">
              {!activeProject ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center text-xs text-[#64748B]">
                  Select or create a project to run hardware readiness checks and build deliverables.
                </div>
              ) : (
                <>
                  <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <h3 className="text-sm font-semibold text-[#172033]">
                          Hardware Readiness Gate — {activeProject.context.name}
                        </h3>
                        <p className="text-xs text-[#64748B] mt-0.5">
                          Projects cannot be marked Ready until all essential compatible
                          components are available without voltage or logic mismatches.
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-2xl font-bold text-[#172033]">
                          {readiness.readinessPercent}%
                        </div>
                        <div className="text-[11px] text-[#64748B]">
                          {readiness.availableComponentsCount}/{readiness.totalRequiredComponents}{' '}
                          items satisfied
                        </div>
                      </div>
                    </div>

                    <div className="w-full h-2.5 bg-[#F1F5F9] rounded-full overflow-hidden border border-[#E8ECF1]">
                      <div
                        className={`h-full transition-all duration-300 ${
                          readiness.isReady ? 'bg-[#16A36A]' : 'bg-[#087EBA]'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, readiness.readinessPercent))}%` }}
                      />
                    </div>

                    {readiness.blockingReasons.length > 0 ? (
                      <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] space-y-1">
                        <div className="text-xs font-semibold text-[#B91C1C] flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4" />
                          <span>Readiness Gate Blocked ({readiness.blockingReasons.length})</span>
                        </div>
                        <ul className="list-disc pl-5 text-xs text-[#991B1B] space-y-0.5">
                          {readiness.blockingReasons.map((reason, idx) => (
                            <li key={idx}>{reason}</li>
                          ))}
                        </ul>
                      </div>
                    ) : readiness.totalRequiredComponents > 0 ? (
                      <div className="p-3 rounded-md bg-[#ECFDF3] border border-[#BBF7D0] text-xs text-[#15803D] flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>
                          All essential hardware components verified compatible and present in
                          inventory.
                        </span>
                      </div>
                    ) : (
                      <div className="p-3 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#B45309]">
                        Generate or sync the Project BOM first so readiness can be evaluated.
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E8ECF1]">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!readiness.isReady}
                          data-testid="mark-project-ready-btn"
                          onClick={() => {
                            if (!readiness.isReady) return;
                            setReadyConfirmedMap((prev) => ({
                              ...prev,
                              [activeProject.id]: true,
                            }));
                            void onMarkProjectReady?.(activeProject.id, readiness);
                            notify(
                              'success',
                              `Confirmed "${activeProject.context.name}" is Ready for Hardware Build (${readiness.readinessPercent}%).`
                            );
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors disabled:opacity-40 disabled:cursor-not-allowed bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0] hover:bg-[#DCFCE7]"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>
                            {readyConfirmedMap[activeProject.id]
                              ? 'Project Marked Ready'
                              : 'Confirm Project Ready'}
                          </span>
                        </button>

                        {!readiness.hasAllAllocated && bomItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleAllocateAvailableStock()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#EFF8FF] border border-[#E8ECF1] rounded-md"
                          >
                            <PackageCheck className="w-3.5 h-3.5 text-[#087EBA]" />
                            <span>Reserve Project Stock Now</span>
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={buildLoading || bomItems.length === 0}
                          onClick={() => void handleGenerateBuildPackage(false)}
                          data-testid="generate-build-from-inventory-btn"
                          className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-md disabled:opacity-50"
                        >
                          {buildLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {buildLoading
                              ? 'Generating Build Package...'
                              : 'Generate Complete Project Build'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {buildError && (
                      <div className="p-3 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#B45309] flex flex-wrap items-center justify-between gap-2">
                        <span>AI build backend notice: {buildError}</span>
                        <button
                          type="button"
                          onClick={() => void handleGenerateBuildPackage(true)}
                          className="px-2.5 py-1 rounded bg-[#FFFFFF] border border-[#FDE68A] text-[#172033] font-medium hover:bg-[#FEF3C7]"
                        >
                          Use Verified Deterministic Builder
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Generated Build Deliverables */}
                  {buildPackage && (
                    <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-[#E8ECF1] flex flex-wrap items-center justify-between gap-3 bg-[#F7F8FA]">
                        <div>
                          <div className="text-sm font-semibold text-[#172033]">
                            {buildPackage.projectTitle} — Build Deliverables
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {buildPackage.readinessNote} · ERC Check:{' '}
                            {buildPackage.ercPassed
                              ? 'Passed'
                              : `${buildPackage.ercIssues.length} warning(s)`}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void onSaveBuildArtifactsToProject(activeProject.id, buildPackage);
                              notify(
                                'success',
                                'Pinned wiring table & firmware to project workspace.'
                              );
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#087EBA]" />
                            <span>Pin Wiring &amp; Code to Project</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenInVirtualLab(buildPackage.labState)}
                            className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white rounded-md"
                          >
                            <Cpu className="w-3.5 h-3.5" />
                            <span>Open in 3D Virtual Lab</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="px-5 pt-3 border-b border-[#E8ECF1] flex items-center gap-2">
                        {(
                          [
                            { id: 'overview', label: 'Overview & Substitutions' },
                            { id: 'wiring', label: `Wiring Table (${buildPackage.wiringTable.length})` },
                            { id: 'firmware', label: buildPackage.firmwareFilename },
                            { id: 'guides', label: 'Setup, Assembly, Test & Debug' },
                          ] as const
                        ).map((sec) => (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => setBuildSection(sec.id)}
                            className={`px-3 py-1.5 text-xs font-medium border-b-2 transition-colors ${
                              buildSection === sec.id
                                ? 'border-[#087EBA] text-[#087EBA]'
                                : 'border-transparent text-[#64748B] hover:text-[#172033]'
                            }`}
                          >
                            {sec.label}
                          </button>
                        ))}
                      </div>

                      <div className="p-5 text-xs space-y-4">
                        {buildSection === 'overview' && (
                          <div className="space-y-3">
                            <p className="text-[#475569] leading-relaxed">{buildPackage.overview}</p>
                            {buildPackage.substitutedComponents.length > 0 && (
                              <div className="bg-[#EFF8FF] border border-[#BAE6FD] rounded-md p-3">
                                <div className="font-semibold text-[#087EBA] mb-1">
                                  Substitutions Applied in This Build
                                </div>
                                <ul className="space-y-1 text-[#172033]">
                                  {buildPackage.substitutedComponents.map((sub, i) => (
                                    <li key={i}>
                                      <strong>{sub.from}</strong> → <strong>{sub.to}</strong>:{' '}
                                      {sub.reason}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {buildPackage.ercIssues.length > 0 && (
                              <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-md p-3 text-[#B45309]">
                                <div className="font-semibold mb-1">ERC Checks</div>
                                <ul className="list-disc pl-4 space-y-0.5">
                                  {buildPackage.ercIssues.map((iss, i) => (
                                    <li key={i}>{iss}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                        {buildSection === 'wiring' && (
                          <div className="overflow-x-auto border border-[#E8ECF1] rounded-md">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[11px] text-[#64748B]">
                                  <th className="py-2 px-3">From</th>
                                  <th className="py-2 px-3">Pin</th>
                                  <th className="py-2 px-3">To</th>
                                  <th className="py-2 px-3">Pin</th>
                                  <th className="py-2 px-3">Wire</th>
                                  <th className="py-2 px-3">Signal Note</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E8ECF1]">
                                {buildPackage.wiringTable.map((w, idx) => (
                                  <tr key={idx}>
                                    <td className="py-2 px-3 font-medium text-[#172033]">
                                      {w.fromDevice}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-[#087EBA]">
                                      {w.fromPin}
                                    </td>
                                    <td className="py-2 px-3 font-medium text-[#172033]">
                                      {w.toDevice}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-[#087EBA]">
                                      {w.toPin}
                                    </td>
                                    <td className="py-2 px-3">{w.wireColorName}</td>
                                    <td className="py-2 px-3 text-[#64748B]">{w.note}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {buildSection === 'firmware' && (
                          <pre className="p-4 bg-[#0F172A] text-[#E2E8F0] rounded-md overflow-x-auto font-mono text-[11px] leading-relaxed">
                            {buildPackage.firmwareCode}
                          </pre>
                        )}

                        {buildSection === 'guides' && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="border border-[#E8ECF1] rounded-md p-3.5 space-y-1.5">
                              <div className="font-semibold text-[#172033]">
                                1. Installation &amp; Libraries
                              </div>
                              <ol className="list-decimal pl-4 space-y-1 text-[#475569]">
                                {buildPackage.installationGuide.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ol>
                            </div>

                            <div className="border border-[#E8ECF1] rounded-md p-3.5 space-y-1.5">
                              <div className="font-semibold text-[#172033]">
                                2. Assembly Steps
                              </div>
                              <ol className="list-decimal pl-4 space-y-1 text-[#475569]">
                                {buildPackage.assemblyInstructions.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ol>
                            </div>

                            <div className="border border-[#E8ECF1] rounded-md p-3.5 space-y-1.5">
                              <div className="font-semibold text-[#172033]">
                                3. Testing &amp; Bring-up
                              </div>
                              <ol className="list-decimal pl-4 space-y-1 text-[#475569]">
                                {buildPackage.testingInstructions.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ol>
                            </div>

                            <div className="border border-[#E8ECF1] rounded-md p-3.5 space-y-2">
                              <div className="font-semibold text-[#172033]">
                                4. Troubleshooting Guide
                              </div>
                              {buildPackage.troubleshootingGuide.map((t, i) => (
                                <div key={i} className="text-[11px] space-y-0.5">
                                  <div className="font-semibold text-[#172033]">{t.issue}</div>
                                  <div className="text-[#64748B]">Cause: {t.cause}</div>
                                  <div className="text-[#087EBA]">Fix: {t.solution}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* ==================== TAB 6: COMPONENT DETAILS ==================== */}
          {activeSubTab === 'details' && (
            <section className="space-y-4">
              {!inspectTarget ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center text-xs text-[#64748B]">
                  <Info className="w-7 h-7 text-[#087EBA] mx-auto mb-2" />
                  Select <strong>Details</strong> on any component in My Inventory or Project BOM to
                  inspect its pin configuration, voltage/current limits, datasheet link, and project
                  allocations.
                </div>
              ) : inspectTarget.kind === 'inventory' ? (
                (() => {
                  const rec = inspectTarget.item;
                  const av = availabilityMap.get(rec.id);
                  const safeUrl = safeDatasheetUrl(rec.datasheetUrl);
                  const recAllocs = allocations.filter(
                    (a) => a.status === 'allocated' && a.inventoryItemId === rec.id
                  );
                  return (
                    <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-5 space-y-5 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E8ECF1]">
                        <div>
                          <h3 className="text-base font-semibold text-[#172033]">{rec.name}</h3>
                          <div className="font-mono text-[#64748B] mt-0.5">
                            {rec.modelNumber} · {rec.category} · {rec.manufacturer}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 text-[11px] font-medium rounded border ${verificationBadgeClass(
                              rec.verificationSource
                            )}`}
                          >
                            {verificationLabel(rec.verificationSource)}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEditInventoryModal(rec)}
                            className="px-3 py-1.5 rounded border border-[#E8ECF1] bg-[#F7F8FA] hover:bg-[#EFF8FF] font-medium text-[#172033]"
                          >
                            Edit Component
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded">
                          <div className="text-[#64748B]">Operating Voltage</div>
                          <div className="font-semibold text-[#172033] mt-0.5">
                            {rec.operatingVoltage || 'Not verified'}
                          </div>
                        </div>
                        <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded">
                          <div className="text-[#64748B]">Current Rating</div>
                          <div className="font-semibold text-[#172033] mt-0.5">
                            {rec.currentRating || 'Verify datasheet'}
                          </div>
                        </div>
                        <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded tabular-nums">
                          <div className="text-[#64748B]">Stock Owned / Free</div>
                          <div className="font-semibold text-[#172033] mt-0.5">
                            ×{rec.totalQuantity} owned · ×{av?.availableQuantity ?? rec.totalQuantity}{' '}
                            free
                          </div>
                        </div>
                        <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded tabular-nums">
                          <div className="text-[#64748B]">Estimated Price</div>
                          <div className="font-semibold text-[#172033] mt-0.5">
                            PKR {rec.estimatedPricePkr.toLocaleString()}
                          </div>
                        </div>
                      </div>

                      <div>
                        <div className="font-semibold text-[#172033] mb-1">
                          Technical Specifications &amp; Notes
                        </div>
                        <p className="text-[#475569] leading-relaxed">{rec.specifications}</p>
                        {rec.notes && <p className="text-[#64748B] mt-1">{rec.notes}</p>}
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="inline-flex items-center gap-1 text-[#087EBA] hover:underline mt-2"
                          >
                            <span>Open Datasheet Reference</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>

                      {rec.pins.length > 0 && (
                        <div>
                          <div className="font-semibold text-[#172033] mb-2">
                            Pin Configuration ({rec.pins.length})
                          </div>
                          <div className="overflow-x-auto border border-[#E8ECF1] rounded">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[11px] text-[#64748B]">
                                  <th className="py-2 px-3">Pin</th>
                                  <th className="py-2 px-3">Function</th>
                                  <th className="py-2 px-3">Voltage</th>
                                  <th className="py-2 px-3">Direction</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E8ECF1]">
                                {rec.pins.map((p, idx) => (
                                  <tr key={idx}>
                                    <td className="py-2 px-3 font-mono font-semibold text-[#087EBA]">
                                      {p.pinName}
                                    </td>
                                    <td className="py-2 px-3 text-[#172033]">{p.pinFunction}</td>
                                    <td className="py-2 px-3 text-[#475569]">{p.voltage}</td>
                                    <td className="py-2 px-3 text-[#64748B]">{p.direction}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="font-semibold text-[#172033] mb-1">
                          Active Project Allocations ({recAllocs.length})
                        </div>
                        {recAllocs.length === 0 ? (
                          <div className="text-[#64748B]">
                            Not currently reserved by any project.
                          </div>
                        ) : (
                          <div className="space-y-1">
                            {recAllocs.map((a) => (
                              <div
                                key={a.id}
                                className="flex items-center justify-between px-3 py-2 bg-[#F7F8FA] border border-[#E8ECF1] rounded"
                              >
                                <span className="font-medium text-[#172033]">
                                  {projectNameById.get(a.projectId) || a.projectId}
                                </span>
                                <span className="tabular-nums text-[#087EBA] font-semibold">
                                  ×{a.quantityAllocated} allocated
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
              ) : (
                (() => {
                  const bom = inspectTarget.item;
                  const safeUrl = safeDatasheetUrl(bom.datasheetUrl);
                  return (
                    <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-5 space-y-4 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E8ECF1]">
                        <div>
                          <h3 className="text-base font-semibold text-[#172033]">{bom.name}</h3>
                          <div className="font-mono text-[#64748B]">
                            {bom.modelNumber} · {bom.category} · Required ×{bom.requiredQuantity}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-medium rounded border ${verificationBadgeClass(
                            bom.verificationStatus
                          )}`}
                        >
                          {verificationLabel(bom.verificationStatus)}
                        </span>
                      </div>
                      <p className="text-[#475569] leading-relaxed">{bom.specifications}</p>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                        <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded">
                          <div className="text-[#64748B]">Voltage Rating</div>
                          <div className="font-semibold text-[#172033]">
                            {bom.voltageRating || 'Verify datasheet'}
                          </div>
                        </div>
                        <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded">
                          <div className="text-[#64748B]">Current Rating</div>
                          <div className="font-semibold text-[#172033]">
                            {bom.currentRating || 'Verify datasheet'}
                          </div>
                        </div>
                        <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded tabular-nums">
                          <div className="text-[#64748B]">Estimated Price</div>
                          <div className="font-semibold text-[#172033]">
                            PKR {bom.estimatedPricePkr.toLocaleString()}
                          </div>
                        </div>
                      </div>
                      {bom.pinNames.length > 0 && (
                        <div>
                          <div className="font-semibold text-[#172033] mb-1">Pin Configuration</div>
                          <div className="p-2.5 bg-[#F7F8FA] border border-[#E8ECF1] rounded font-mono">
                            {bom.pinNames.join(' · ')}
                          </div>
                        </div>
                      )}
                      {bom.compatibleAlternatives.length > 0 && (
                        <div className="text-[#475569]">
                          <strong>Compatible Alternatives:</strong>{' '}
                          {bom.compatibleAlternatives.join(', ')}
                        </div>
                      )}
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="inline-flex items-center gap-1 text-[#087EBA] hover:underline"
                        >
                          <span>Open Datasheet Reference</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  );
                })()
              )}
            </section>
          )}

          {/* ==================== TAB 7: INVENTORY HISTORY ==================== */}
          {activeSubTab === 'history' && (
            <section className="space-y-4">
              <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#172033]">
                  <History className="w-4 h-4 text-[#087EBA]" />
                  <span>Immutable Inventory &amp; Purchase Audit Log</span>
                </div>
                <select
                  value={historyFilter}
                  onChange={(e) =>
                    setHistoryFilter(e.target.value as 'all' | InventoryEventType)
                  }
                  className="px-2.5 py-1.5 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033]"
                >
                  {HISTORY_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {filteredEvents.length === 0 ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center text-xs text-[#64748B]">
                  No inventory events recorded yet. Scans, additions, allocations, substitutions,
                  and purchases are logged here automatically.
                </div>
              ) : (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[11px] font-medium text-[#64748B] uppercase tracking-wider">
                          <th className="py-2.5 px-3.5">Event</th>
                          <th className="py-2.5 px-3">Component</th>
                          <th className="py-2.5 px-3">Qty Change</th>
                          <th className="py-2.5 px-3">Cost / Supplier</th>
                          <th className="py-2.5 px-3">Project / Notes</th>
                          <th className="py-2.5 px-3 text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E8ECF1] text-xs">
                        {filteredEvents.map((ev) => (
                          <tr key={ev.id} className="hover:bg-[#F7F8FA]/70">
                            <td className="py-2.5 px-3.5 font-medium uppercase text-[11px] text-[#087EBA]">
                              {ev.eventType}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-[#172033]">{ev.componentName}</div>
                              {ev.modelNumber && (
                                <div className="text-[11px] font-mono text-[#8490A3]">
                                  {ev.modelNumber}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums font-semibold">
                              {ev.quantityDelta > 0 ? (
                                <span className="text-[#15803D]">+{ev.quantityDelta}</span>
                              ) : ev.quantityDelta < 0 ? (
                                <span className="text-[#B91C1C]">{ev.quantityDelta}</span>
                              ) : (
                                <span className="text-[#64748B]">0</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums">
                              {ev.totalCostPkr > 0 ? (
                                <div className="text-[#172033]">
                                  PKR {ev.totalCostPkr.toLocaleString()}
                                </div>
                              ) : (
                                <div className="text-[#8490A3]">—</div>
                              )}
                              {ev.supplier && (
                                <div className="text-[11px] text-[#64748B]">{ev.supplier}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-[#475569] max-w-[260px]">
                              {ev.projectName && (
                                <div className="font-medium text-[#172033]">{ev.projectName}</div>
                              )}
                              <div className="text-[11px] text-[#64748B]">{ev.note}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right text-[11px] text-[#8490A3] tabular-nums whitespace-nowrap">
                              {new Date(ev.createdAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ==================== TAB 8: AI INVENTORY INTELLIGENCE ==================== */}
          {activeSubTab === 'intelligence' && (
            <section className="space-y-4" data-testid="inventory-intelligence-view">
              {/* 4 Headline Inventory Intelligence Telemetry Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B]">
                    <span>Components Available / Scanned</span>
                    <Boxes className="w-3.5 h-3.5 text-[#087EBA]" />
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#172033] tabular-nums">
                    {intelSummary.ownedComponentTypes}{' '}
                    <span className="text-xs font-medium text-[#64748B]">
                      ({intelSummary.scannedComponentsCount} scanned)
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8490A3] tabular-nums">
                    {intelSummary.freeAvailableUnits} free units across {intelSummary.ownedTotalUnits} total pcs
                  </div>
                </div>

                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#64748B]">
                    <span>Possible Project Ideas</span>
                    <Layers className="w-3.5 h-3.5 text-[#087EBA]" />
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#172033] tabular-nums">
                    {intelSummary.possibleProjectsCount}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#8490A3]">
                    Matched from blueprints, 400-catalog &amp; AI
                  </div>
                </div>

                <div className="bg-[#ECFDF3]/70 border border-[#BBF7D0] rounded-lg p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#15803D]">
                    <span>Build-Ready Right Now</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D]" />
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#15803D] tabular-nums">
                    {intelSummary.buildReadyCount}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#15803D]/80">
                    100% stocked &amp; voltage-compatible
                  </div>
                </div>

                <div className="bg-[#FFFBEB]/80 border border-[#FDE68A] rounded-lg p-3.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#B45309]">
                    <span>Need Additional Components</span>
                    <ShoppingCart className="w-3.5 h-3.5 text-[#B45309]" />
                  </div>
                  <div className="mt-1 text-xl font-bold text-[#B45309] tabular-nums">
                    {intelSummary.needsAdditionalCount}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#B45309]/80">
                    Core parts owned — missing items itemized
                  </div>
                </div>
              </div>

              {/* AI Discovery & RoboMentor Prompt Bar */}
              <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#172033]">
                      AI Project Feasibility &amp; Build-Readiness Engine
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Evaluates your unallocated stock, compatible substitutes, and 3.3V/5V rules across robotics projects.
                    </p>
                  </div>
                  {onAskRoboMentorWithPrompt && (
                    <button
                      type="button"
                      onClick={() =>
                        onAskRoboMentorWithPrompt(
                          'Analyze my scanned and owned hardware inventory. Tell me exactly how many components I have, how many total project ideas are possible, which projects are build-ready right now, and what additional components are needed for the rest.'
                        )
                      }
                      data-testid="intel-ask-robomentor-btn"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#087EBA] bg-[#EFF8FF] hover:bg-[#E0F2FE] border border-[#BAE6FD] rounded-md transition-colors"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>Ask RoboMentor About My Stock</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={intelFocusGoal}
                    onChange={(e) => setIntelFocusGoal(e.target.value)}
                    placeholder="Optional goal (e.g. obstacle rover, smart home, beginner LED, greenhouse)..."
                    className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033] placeholder-[#8490A3] focus:outline-none focus:border-[#087EBA]"
                  />

                  <div className="inline-flex rounded-md border border-[#E8ECF1] overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => setIntelLang('en')}
                      className={`px-2.5 py-1.5 font-medium ${
                        intelLang === 'en'
                          ? 'bg-[#172033] text-white'
                          : 'bg-[#FFFFFF] text-[#64748B] hover:text-[#172033]'
                      }`}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      onClick={() => setIntelLang('ur')}
                      className={`px-2.5 py-1.5 font-medium ${
                        intelLang === 'ur'
                          ? 'bg-[#172033] text-white'
                          : 'bg-[#FFFFFF] text-[#64748B] hover:text-[#172033]'
                      }`}
                    >
                      Roman Urdu
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={intelAiLoading || inventory.length === 0}
                    onClick={() => void handleRunAiInventoryIntelligence()}
                    data-testid="intel-discover-ai-btn"
                    className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white rounded-md disabled:opacity-50"
                  >
                    {intelAiLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {intelAiLoading ? 'Analyzing Stock...' : 'Discover AI Project Ideas'}
                    </span>
                  </button>
                </div>

                {intelAiError && (
                  <div className="p-2.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                    {intelAiError}
                  </div>
                )}

                {intelAiResult && intelAiResult.inventorySignature === inventorySignature && (
                  <div className="p-3 rounded-md bg-[#EFF8FF] border border-[#BAE6FD] text-xs text-[#172033] flex items-start gap-2">
                    <Sparkles className="w-4 h-4 text-[#087EBA] shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#087EBA]">
                        AI Inventory Advisor ({intelAiResult.modelUsed})
                      </div>
                      <p className="mt-0.5 text-[#334155] leading-relaxed">
                        {intelAiResult.advisorSummary}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Filter Strip */}
              {inventory.length > 0 && (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `All Ideas (${intelSummary.possibleProjectsCount})` },
                        { id: 'build-ready', label: `Build-Ready (${intelSummary.buildReadyCount})` },
                        {
                          id: 'needs-parts',
                          label: `Needs Parts (${intelSummary.needsAdditionalCount})`,
                        },
                      ] as const
                    ).map((seg) => (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setIntelFilterStatus(seg.id)}
                        data-testid={`intel-filter-${seg.id}`}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border tabular-nums transition-colors ${
                          intelFilterStatus === seg.id
                            ? 'bg-[#172033] text-white border-[#172033]'
                            : 'bg-[#F7F8FA] text-[#64748B] border-[#E8ECF1] hover:text-[#172033]'
                        }`}
                      >
                        {seg.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={intelBoardFilter}
                      onChange={(e) => setIntelBoardFilter(e.target.value)}
                      className="px-2.5 py-1 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033]"
                    >
                      <option value="All">All Boards</option>
                      <option value="Arduino">Arduino</option>
                      <option value="ESP32">ESP32</option>
                      <option value="Raspberry Pi">Raspberry Pi</option>
                    </select>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#8490A3] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={intelSearch}
                        onChange={(e) => setIntelSearch(e.target.value)}
                        placeholder="Filter project ideas or parts..."
                        className="pl-8 pr-3 py-1 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded-md text-[#172033] placeholder-[#8490A3] focus:outline-none focus:border-[#087EBA]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Honest Empty State vs Recommended Project Feasibility Grid */}
              {inventory.length === 0 ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-10 text-center max-w-2xl mx-auto">
                  <Zap className="w-9 h-9 text-[#087EBA] mx-auto mb-3" />
                  <h3 className="text-sm font-semibold text-[#172033]">
                    0 Components Scanned or Added Yet
                  </h3>
                  <p className="mt-1.5 text-xs text-[#64748B] leading-relaxed">
                    Scan physical electronics with AI Vision or add your boards, sensors, resistors, and motors to inventory. RoboMentor will immediately calculate how many projects are build-ready and which additional parts unlock more builds.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('scan')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#EFF8FF] border border-[#E8ECF1] rounded-md"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#087EBA]" />
                      <span>Scan Component Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={openAddInventoryModal}
                      className="btn-3d-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-md"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Component Manually</span>
                    </button>
                  </div>
                </div>
              ) : filteredIntelProjects.length === 0 ? (
                <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-8 text-center text-xs text-[#64748B]">
                  No project ideas match the current filter. Try clearing filters or clicking{' '}
                  <strong className="text-[#172033]">Discover AI Project Ideas</strong> above.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {filteredIntelProjects.map((proj) => {
                    const isReady = proj.status === 'build-ready';
                    const matchedPreset = proj.virtualLabPresetId
                      ? VIRTUAL_LAB_PRESETS.find((p) => p.id === proj.virtualLabPresetId)
                      : undefined;

                    return (
                      <article
                        key={proj.id}
                        data-testid={`intel-project-card-${proj.id}`}
                        className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-4 flex flex-col justify-between gap-3 hover:border-[#BAE6FD] transition-colors"
                      >
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[#64748B]">
                              <span className="text-[#087EBA]">{proj.board}</span>
                              <span>·</span>
                              <span>{proj.difficulty}</span>
                              <span>·</span>
                              <span>
                                {proj.source === 'ai'
                                  ? 'AI Suggested'
                                  : proj.catalogId
                                  ? `Catalog #${proj.catalogId}`
                                  : proj.category}
                              </span>
                            </div>

                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border tabular-nums ${
                                isReady
                                  ? 'bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]'
                                  : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                              }`}
                            >
                              {isReady ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Build-Ready · 100%</span>
                                </>
                              ) : (
                                <>
                                  <ShoppingCart className="w-3 h-3" />
                                  <span>
                                    Needs +{proj.missingOrBlockedEssentialCount} Part(s) ·{' '}
                                    {proj.readinessPercent}%
                                  </span>
                                </>
                              )}
                            </span>
                          </div>

                          <div>
                            <h4 className="text-sm font-semibold text-[#172033]">{proj.title}</h4>
                            <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                              {proj.summary}
                            </p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            <div className="rounded-md bg-[#F7F8FA] border border-[#E8ECF1] p-2.5">
                              <div className="text-[11px] font-semibold text-[#15803D] mb-1">
                                In Your Inventory ({proj.ownedMatchedNames.length})
                              </div>
                              <ul className="space-y-0.5 text-[11px] text-[#334155]">
                                {proj.ownedMatchedNames.map((n, idx) => (
                                  <li key={idx} className="flex items-start gap-1">
                                    <Check className="w-3 h-3 text-[#15803D] shrink-0 mt-0.5" />
                                    <span>{n}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>

                            <div className="rounded-md bg-[#F7F8FA] border border-[#E8ECF1] p-2.5">
                              <div
                                className={`text-[11px] font-semibold mb-1 ${
                                  isReady ? 'text-[#15803D]' : 'text-[#B45309]'
                                }`}
                              >
                                {isReady
                                  ? 'Additional Parts Needed (0)'
                                  : `Additional Needed (${proj.additionalNeededNames.length}) · Est. PKR ${proj.estimatedMissingCostPkr.toLocaleString()}`}
                              </div>
                              {isReady ? (
                                <div className="text-[11px] text-[#64748B]">
                                  All essential parts are free in stock and compatible.
                                </div>
                              ) : (
                                <ul className="space-y-0.5 text-[11px] text-[#334155]">
                                  {proj.additionalNeededNames.map((n, idx) => (
                                    <li key={idx} className="flex items-start gap-1">
                                      <ArrowRight className="w-3 h-3 text-[#B45309] shrink-0 mt-0.5" />
                                      <span>{n}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>

                          {proj.blockingNotes.length > 0 && (
                            <div className="p-2 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-[11px] text-[#B91C1C]">
                              {proj.blockingNotes[0]}
                            </div>
                          )}
                        </div>

                        <div className="pt-2.5 border-t border-[#E8ECF1] flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {onStartProjectFromIntelligence && (
                              <button
                                type="button"
                                disabled={startingProjectId === proj.id}
                                onClick={() => void handleStartIntelligenceProject(proj)}
                                data-testid={`intel-start-btn-${proj.id}`}
                                className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white rounded-md disabled:opacity-50"
                              >
                                {startingProjectId === proj.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <PackageCheck className="w-3.5 h-3.5" />
                                )}
                                <span>Start Project &amp; BOM</span>
                              </button>
                            )}

                            {matchedPreset && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenInVirtualLab(
                                    JSON.parse(
                                      JSON.stringify(matchedPreset.state)
                                    ) as VirtualLabWorkspaceState
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#EFF8FF] border border-[#E8ECF1] rounded-md"
                              >
                                <Cpu className="w-3.5 h-3.5 text-[#087EBA]" />
                                <span>Virtual Lab</span>
                              </button>
                            )}
                          </div>

                          {onAskRoboMentorWithPrompt && (
                            <button
                              type="button"
                              onClick={() =>
                                onAskRoboMentorWithPrompt(
                                  `Help me build "${proj.title}" (${proj.board}). Owned in stock: ${proj.ownedMatchedNames.join(', ')}. ${
                                    proj.additionalNeededNames.length > 0
                                      ? `Missing: ${proj.additionalNeededNames.join(', ')}.`
                                      : 'All essential parts are in stock.'
                                  } Provide the verified pin wiring, code, and circuit design.`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#087EBA] hover:bg-[#EFF8FF] rounded-md"
                            >
                              <Bot className="w-3.5 h-3.5" />
                              <span>Ask RoboMentor</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* ==================== MODAL: ADD / EDIT INVENTORY COMPONENT ==================== */}
      {invModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-3.5 border-b border-[#E8ECF1] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#172033]">
                {invDraft.id ? 'Edit Inventory Component' : 'Add Component to Inventory'}
              </h3>
              <button
                type="button"
                onClick={() => setInvModalOpen(false)}
                className="p-1 text-[#64748B] hover:text-[#172033]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveInventoryDraft(e)} className="p-5 space-y-3.5 text-xs">
              {!invDraft.id && (
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Prefill from Verified Catalog (or leave blank for custom/unknown part)
                  </label>
                  <select
                    value={invDraft.catalogPresetId}
                    onChange={(e) => applyCatalogPresetToDraft(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#F7F8FA] text-[#172033]"
                  >
                    <option value="">Custom / Manual Entry (No Catalog Preset)</option>
                    {trustedCatalogList.map((spec) => (
                      <option key={spec.id} value={spec.id}>
                        {spec.name} ({spec.modelNumber})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Component Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={invDraft.name}
                    onChange={(e) => setInvDraft({ ...invDraft, name: e.target.value })}
                    placeholder="e.g. MPU6050 6-Axis IMU"
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Model Number / Marking
                  </label>
                  <input
                    type="text"
                    value={invDraft.modelNumber}
                    onChange={(e) => setInvDraft({ ...invDraft, modelNumber: e.target.value })}
                    placeholder="e.g. GY-521 / MPU-6050"
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Category
                  </label>
                  <select
                    value={invDraft.category}
                    onChange={(e) =>
                      setInvDraft({
                        ...invDraft,
                        category: e.target.value as VisionComponentCategory,
                      })
                    }
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                  >
                    {INVENTORY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Manufacturer
                  </label>
                  <input
                    type="text"
                    value={invDraft.manufacturer}
                    onChange={(e) => setInvDraft({ ...invDraft, manufacturer: e.target.value })}
                    placeholder="e.g. Espressif / InvenSense"
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Operating Voltage
                  </label>
                  <input
                    type="text"
                    value={invDraft.operatingVoltage}
                    onChange={(e) =>
                      setInvDraft({ ...invDraft, operatingVoltage: e.target.value })
                    }
                    placeholder="e.g. 3.3V–5V"
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Current Rating
                  </label>
                  <input
                    type="text"
                    value={invDraft.currentRating}
                    onChange={(e) => setInvDraft({ ...invDraft, currentRating: e.target.value })}
                    placeholder="e.g. 40 mA max"
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Quantity Owned *
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    max={9999}
                    value={invDraft.totalQuantity}
                    onChange={(e) =>
                      setInvDraft({ ...invDraft, totalQuantity: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Estimated Price (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999999}
                    value={invDraft.estimatedPricePkr}
                    onChange={(e) =>
                      setInvDraft({ ...invDraft, estimatedPricePkr: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Technical Specifications
                </label>
                <textarea
                  rows={2}
                  value={invDraft.specifications}
                  onChange={(e) => setInvDraft({ ...invDraft, specifications: e.target.value })}
                  placeholder="Enter verified electrical specs or leave blank to flag for manual verification..."
                  className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Pins (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={invDraft.pinsText}
                    onChange={(e) => setInvDraft({ ...invDraft, pinsText: e.target.value })}
                    placeholder="VCC, GND, SCL, SDA"
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Datasheet URL (https://)
                  </label>
                  <input
                    type="url"
                    value={invDraft.datasheetUrl}
                    onChange={(e) => setInvDraft({ ...invDraft, datasheetUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#FFFFFF]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E8ECF1]">
                <button
                  type="button"
                  onClick={() => setInvModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-md border border-[#E8ECF1] text-[#64748B] hover:text-[#172033]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-3d-primary px-4 py-1.5 rounded-md text-white font-medium"
                >
                  {invDraft.id ? 'Save Changes' : 'Add to Inventory'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: ADD / EDIT BOM ITEM ==================== */}
      {bomEditModalOpen && activeProject && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-xl shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-3.5 border-b border-[#E8ECF1] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#172033]">
                {editingBomItem ? 'Edit Project BOM Requirement' : 'Add BOM Requirement'}
              </h3>
              <button
                type="button"
                onClick={() => setBomEditModalOpen(false)}
                className="p-1 text-[#64748B] hover:text-[#172033]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveBomModal(e)} className="p-5 space-y-3 text-xs">
              {!editingBomItem && (
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Select from Verified Catalog (optional)
                  </label>
                  <select
                    value={bomPresetId}
                    onChange={(e) => applyBomPreset(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md bg-[#F7F8FA]"
                  >
                    <option value="">Custom Component</option>
                    {trustedCatalogList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.modelNumber})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={bomFormName}
                    onChange={(e) => setBomFormName(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Model Number
                  </label>
                  <input
                    type="text"
                    value={bomFormModel}
                    onChange={(e) => setBomFormModel(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Required Quantity *
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={500}
                    value={bomFormQty}
                    onChange={(e) => setBomFormQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Voltage Rating
                  </label>
                  <input
                    type="text"
                    value={bomFormVoltage}
                    onChange={(e) => setBomFormVoltage(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Specifications
                </label>
                <textarea
                  rows={2}
                  value={bomFormSpecs}
                  onChange={(e) => setBomFormSpecs(e.target.value)}
                  className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#172033]">
                <input
                  type="checkbox"
                  checked={bomFormEssential}
                  onChange={(e) => setBomFormEssential(e.target.checked)}
                />
                <span>Essential for project readiness gate</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E8ECF1]">
                <button
                  type="button"
                  onClick={() => setBomEditModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-md border border-[#E8ECF1] text-[#64748B]"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-3d-primary px-4 py-1.5 rounded-md text-white">
                  Save BOM Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: RECORD PURCHASE ==================== */}
      {purchaseTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-xl shadow-xl w-full max-w-md">
            <div className="px-5 py-3.5 border-b border-[#E8ECF1] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#172033]">
                Record Component Purchase
              </h3>
              <button
                type="button"
                onClick={() => setPurchaseTarget(null)}
                className="p-1 text-[#64748B] hover:text-[#172033]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleConfirmPurchase(e)} className="p-5 space-y-3 text-xs">
              <div className="p-3 bg-[#F7F8FA] border border-[#E8ECF1] rounded-md">
                <div className="font-semibold text-[#172033]">{purchaseTarget.bomItem.name}</div>
                <div className="text-[11px] text-[#64748B]">
                  {purchaseTarget.bomItem.modelNumber} · Still need ×
                  {purchaseTarget.remainingToAcquireQty}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Purchased Qty *
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={999}
                    value={purchaseQty}
                    onChange={(e) => setPurchaseQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                    Unit Cost (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999999}
                    value={purchaseUnitCost}
                    onChange={(e) => setPurchaseUnitCost(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Supplier / Vendor
                </label>
                <input
                  type="text"
                  value={purchaseSupplier}
                  onChange={(e) => setPurchaseSupplier(e.target.value)}
                  placeholder="e.g. Hall Road Electronics / Daraz / Digikey"
                  className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                  Purchase Note
                </label>
                <input
                  type="text"
                  value={purchaseNote}
                  onChange={(e) => setPurchaseNote(e.target.value)}
                  className="w-full px-3 py-1.5 border border-[#E8ECF1] rounded-md"
                />
              </div>

              <div className="text-[11px] text-[#64748B] tabular-nums">
                Total Purchase Cost:{' '}
                <strong className="text-[#172033]">
                  PKR {(purchaseQty * purchaseUnitCost).toLocaleString()}
                </strong>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E8ECF1]">
                <button
                  type="button"
                  onClick={() => setPurchaseTarget(null)}
                  className="px-3.5 py-1.5 rounded-md border border-[#E8ECF1] text-[#64748B]"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-3d-primary px-4 py-1.5 rounded-md text-white">
                  Add Stock &amp; Log Purchase
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
