import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Box,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Cpu,
  FileCode2,
  Focus,
  GripVertical,
  HelpCircle,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Table2,
  Terminal,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { PinnedArtifact, Project } from '../types/workspace';
import {
  buildCircuitDocumentation,
  describeWireColorName,
} from '../lib/circuitDocumentation';
import {
  buildOfflineCircuitProjectPackage,
  buildProjectBomRecordsFromStudioCost,
  CircuitProjectBuildSpec,
  computeStudioCostAndInventory,
  deriveInitialSpecFromProject,
  PreferredBoardChoice,
  ProjectDifficulty,
  StudioAssemblyGuideBundle,
  StudioFirmwareBundle,
} from '../lib/circuitProjectStudio';
import {
  CircuitRepairPlan,
  SimulationVerificationResult,
  buildVerifiedRepairPlan,
  verifyCircuitAndSimulation,
} from '../lib/circuitRepairEngine';
import {
  requestAiCircuitRepair,
  requestCircuitProjectBuild,
  requestExplainCircuitError,
} from '../lib/circuitRepairClient';
import {
  classifyWireSemanticRole,
  DEFAULT_WIRE_COLOR_CONFIG,
  parseCircuitFromMarkdownArtifacts,
  resolveConfigurableWireColor,
  WireSemanticRole,
} from '../lib/circuit3DGenerator';
import {
  CircuitCheckReport,
  CircuitIssue,
  SimulationTickOutput,
  WireConnectionCheckResult,
  exportCircuitToSvg,
  runCircuitDiagnostics,
  stepVirtualSimulation,
  validateProposedWireConnection,
} from '../lib/virtualLabEngine';
import {
  CATEGORY_LABELS,
  COMPONENT_DEF_MAP,
  COMPONENT_LIBRARY,
  getPlacedComponentDef,
  getSuggestedWireColor,
  PlacedComponent,
  resolvePinMetadata,
  VirtualComponentCategory,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualWire,
} from '../lib/virtualLabLibrary';
import { InventoryAllocation, InventoryRecord, ProjectBomRecord } from '../lib/inventoryEngine';
import {
  CircuitBench2DCanvas,
  generateLiveSparklinePoints,
  HardwareComponentThumb,
  PALETTE_ROLE_TAGLINE,
} from './CircuitBench2DCanvas';
import {
  StudioAiProjectBuilderDrawer,
  StudioAssemblyAndCostTab,
  StudioFirmwareTab,
  StudioSimulationTab,
} from './CircuitStudioPanels';
import { VirtualLabRepairModal } from './VirtualLabRepairModal';
import type { SelectedPinRef } from './Circuit3DViewport';

const LazyCircuit3DViewport = lazy(() => import('./Circuit3DViewport'));

type StudioTab = 'circuit' | 'simulation' | 'validation' | 'firmware' | 'assembly-cost';

const ESSENTIAL_GUIDE_CARDS: ReadonlyArray<{
  id: string;
  fn: string;
  title: string;
  snippet: string;
  codeMatch: RegExp;
  accentText: string;
  iconBg: string;
  kind: 'pinmode' | 'digitalwrite' | 'analogread' | 'tone';
}> = [
  {
    id: 'pinmode',
    fn: 'pinMode()',
    title: 'Configure pin as input or output',
    snippet: 'pinMode(13, OUTPUT);\npinMode(2, INPUT_PULLUP);',
    codeMatch: /\bpinMode\s*\(/,
    accentText: 'text-[#38BDF8]',
    iconBg: 'bg-[#087EBA]/15 border-[#38BDF8]/30 text-[#38BDF8]',
    kind: 'pinmode',
  },
  {
    id: 'digitalwrite',
    fn: 'digitalWrite()',
    title: 'Write HIGH or LOW to a digital pin',
    snippet: 'digitalWrite(13, HIGH);\ndelay(400);\ndigitalWrite(13, LOW);',
    codeMatch: /\bdigitalWrite\s*\(/,
    accentText: 'text-amber-300',
    iconBg: 'bg-amber-500/15 border-amber-400/30 text-amber-300',
    kind: 'digitalwrite',
  },
  {
    id: 'analogread',
    fn: 'analogRead()',
    title: 'Read values from analog pins',
    snippet: 'int val = analogRead(A0);\nSerial.println(val);',
    codeMatch: /\banalogRead\s*\(/,
    accentText: 'text-emerald-300',
    iconBg: 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300',
    kind: 'analogread',
  },
  {
    id: 'tone',
    fn: 'tone()',
    title: 'Generate sound on a PWM pin',
    snippet: 'tone(8, 440, 250);\ndelay(300);',
    codeMatch: /\b(tone|analogWrite)\s*\(/,
    accentText: 'text-violet-300',
    iconBg: 'bg-violet-500/15 border-violet-400/30 text-violet-300',
    kind: 'tone',
  },
];

const FEATURED_PALETTE_ORDER: VirtualComponentType[] = [
  'led',
  'resistor-220',
  'pushbutton',
  'potentiometer',
  'buzzer',
  'arduino-uno',
  'breadboard',
  'ultrasonic-hcsr04',
  'servo-sg90',
  'oled-ssd1306',
  'lcd-16x2-i2c',
  'l298n-driver',
  'dc-motor',
  'dht11',
  'esp32-devkit',
  'relay-module',
  'rgb-led',
  'resistor-10k',
];

interface CircuitDesignWorkbenchProps {
  project: Project;
  labState: VirtualLabWorkspaceState;
  onChangeLabState: (next: VirtualLabWorkspaceState) => void;
  onOpenVirtualLab: () => void;
  onPinArtifact: (draft: { title: string; kind: PinnedArtifact['kind']; content: string }) => void;
  onOpenVisionScanner?: () => void;
  onSaveBomItems?: (projectId: string, items: ProjectBomRecord[]) => void;
  onUpdateProjectContextFromBuild?: (spec: CircuitProjectBuildSpec) => void;
  inventory?: InventoryRecord[];
  allocations?: InventoryAllocation[];
  bomItems?: ProjectBomRecord[];
}

const ROLE_COLOR_CLASSES: Record<string, string> = {
  power: 'text-red-400 border-red-500/30 bg-red-950/30',
  gnd: 'text-slate-300 border-slate-600/50 bg-slate-800/50',
  analog: 'text-emerald-400 border-emerald-500/30 bg-emerald-950/30',
  i2c: 'text-sky-400 border-sky-500/30 bg-sky-950/30',
  spi: 'text-sky-400 border-sky-500/30 bg-sky-950/30',
  uart: 'text-sky-400 border-sky-500/30 bg-sky-950/30',
  pwm: 'text-amber-300 border-amber-500/30 bg-amber-950/30',
  digital: 'text-amber-300 border-amber-500/30 bg-amber-950/30',
};

const QUICK_ADD_GROUPS: Array<{
  label: string;
  types: VirtualComponentType[];
}> = [
  {
    label: 'Controllers & Boards',
    types: [
      'arduino-uno',
      'arduino-nano',
      'arduino-mini',
      'arduino-mega',
      'esp32-devkit',
      'esp32-cam',
      'raspberry-pi',
    ],
  },
  {
    label: 'Passives & Power',
    types: [
      'breadboard',
      'resistor-220',
      'resistor-10k',
      'capacitor-electrolytic',
      'battery-pack',
      'led',
      'rgb-led',
      'pushbutton',
      'toggle-switch',
    ],
  },
  {
    label: 'Sensors & Displays',
    types: [
      'ultrasonic-hcsr04',
      'dht11',
      'lm35',
      'ldr',
      'mq2-gas',
      'moisture-sensor',
      'potentiometer',
      'lcd-16x2-i2c',
      'oled-ssd1306',
      'seven-seg',
      'sd-card-spi',
    ],
  },
  {
    label: 'Motors & Drivers',
    types: ['l298n-driver', 'dc-motor', 'servo-sg90', 'stepper-28byj', 'relay-module', 'buzzer'],
  },
];

export const CircuitDesignWorkbench: React.FC<CircuitDesignWorkbenchProps> = ({
  project,
  labState,
  onChangeLabState,
  onOpenVirtualLab,
  onPinArtifact,
  onOpenVisionScanner,
  onSaveBomItems,
  onUpdateProjectContextFromBuild,
  inventory = [],
  allocations = [],
  bomItems = [],
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('circuit');
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('2d');
  const [isExpandedViewport, setIsExpandedViewport] = useState(false);
  const [showLeftInventoryPanel, setShowLeftInventoryPanel] = useState(true);
  const [leftPanelTab, setLeftPanelTab] = useState<'palette' | 'inventory'>('palette');
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteCategory, setPaletteCategory] = useState<'all' | VirtualComponentCategory>('all');
  const [draggingPaletteType, setDraggingPaletteType] = useState<VirtualComponentType | null>(null);
  const [rightPanelTab, setRightPanelTab] = useState<'essentials' | 'inspector'>('essentials');
  const [activeEssentialId, setActiveEssentialId] = useState<string>('pinmode');
  const [showConnectionTable, setShowConnectionTable] = useState(false);
  const [showSpecDetails, setShowSpecDetails] = useState(false);

  // Module 1: AI Project Builder state
  const [builderOpen, setBuilderOpen] = useState<boolean>(
    () => labState.components.length === 0
  );
  const [builderPrompt, setBuilderPrompt] = useState<string>(
    () => project.context.goal || project.context.name || ''
  );
  const [preferredBoard, setPreferredBoard] = useState<PreferredBoardChoice>('auto');
  const [difficulty, setDifficulty] = useState<ProjectDifficulty>(() => {
    const lvl = (project.context.experienceLevel || '').toLowerCase();
    if (lvl.includes('adv')) return 'Advanced';
    if (lvl.includes('inter')) return 'Intermediate';
    return 'Beginner';
  });
  const [availablePartsText, setAvailablePartsText] = useState<string>(
    () => project.context.sensorsAndActuators || ''
  );
  const [useOwnedInventory, setUseOwnedInventory] = useState(true);
  const [includeRomanUrdu, setIncludeRomanUrdu] = useState(false);
  const [referenceImage, setReferenceImage] = useState<{
    name: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    data: string;
    previewUrl: string;
  } | null>(null);
  const [builderLoading, setBuilderLoading] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [generatedSpec, setGeneratedSpec] = useState<CircuitProjectBuildSpec | null>(null);
  const [firmwareMeta, setFirmwareMeta] = useState<StudioFirmwareBundle | null>(null);
  const [assemblyOverride, setAssemblyOverride] = useState<StudioAssemblyGuideBundle | null>(null);
  const [purposeMap, setPurposeMap] = useState<Record<string, string>>({});
  const [repairAppliedNotes, setRepairAppliedNotes] = useState<string[]>([]);

  // Circuit interaction state
  const [selectedCompId, setSelectedCompId] = useState<string | null>(
    () => labState.components[0]?.id ?? null
  );
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [selectedPin, setSelectedPin] = useState<SelectedPinRef | null>(null);
  const [wiringFrom, setWiringFrom] = useState<SelectedPinRef | null>(null);
  const [wiringFeedback, setWiringFeedback] = useState<WireConnectionCheckResult | null>(null);

  const [focusRequestNonce, setFocusRequestNonce] = useState(0);
  const [zoomPinRequestNonce, setZoomPinRequestNonce] = useState(0);
  const [fitAllRequestNonce, setFitAllRequestNonce] = useState(0);

  const [quickAddType, setQuickAddType] = useState<VirtualComponentType>('led');
  const [replacingCompId, setReplacingCompId] = useState<string | null>(null);
  const [wireSearchQuery, setWireSearchQuery] = useState('');
  const [wireRoleFilter, setWireRoleFilter] = useState<'all' | WireSemanticRole>('all');

  // Module 6: Live Simulation state
  const [simRunning, setSimRunning] = useState(false);
  const [simTick, setSimTick] = useState(1);

  // Repair / Validation state
  const [repairModalOpen, setRepairModalOpen] = useState(false);
  const [repairLoading, setRepairLoading] = useState(false);
  const [repairError, setRepairError] = useState<string | null>(null);
  const [repairModelUsed, setRepairModelUsed] = useState<string | null>(null);
  const [repairOverlay, setRepairOverlay] = useState<
    Parameters<typeof buildVerifiedRepairPlan>[0]['aiOverlay'] | null
  >(null);
  const [repairPlan, setRepairPlan] = useState<CircuitRepairPlan | null>(null);
  const [repairVerification, setRepairVerification] =
    useState<SimulationVerificationResult | null>(null);
  const [verifiedFingerprint, setVerifiedFingerprint] = useState<string | null>(null);
  const [repairUndoStack, setRepairUndoStack] = useState<VirtualLabWorkspaceState[]>([]);
  const [approvedRepairSubs, setApprovedRepairSubs] = useState<Record<string, string>>({});
  const [issueExplanations, setIssueExplanations] = useState<
    Record<
      string,
      {
        loading: boolean;
        error?: string;
        modelUsed?: string;
        data?: {
          whatIsWrong: string;
          electricalRisk: string;
          whyItMatters: string;
          howToFix: string;
        };
      }
    >
  >({});

  // Keep selected component valid when project/lab switches
  useEffect(() => {
    if (selectedCompId && !labState.components.some((c) => c.id === selectedCompId)) {
      setSelectedCompId(labState.components[0]?.id ?? null);
    }
    if (selectedWireId && !labState.wires.some((w) => w.id === selectedWireId)) {
      setSelectedWireId(null);
    }
  }, [labState.components, labState.wires, selectedCompId, selectedWireId]);

  // Simulation interval loop when running
  useEffect(() => {
    if (!simRunning) return;
    const timer = window.setInterval(() => {
      setSimTick((t) => t + 1);
    }, 320);
    return () => window.clearInterval(timer);
  }, [simRunning]);

  const compMap = useMemo(
    () => new Map(labState.components.map((c) => [c.id, c])),
    [labState.components]
  );

  const ercReport: CircuitCheckReport = useMemo(
    () => runCircuitDiagnostics(labState.components, labState.wires, labState.code),
    [labState.components, labState.wires, labState.code]
  );

  const simOutput: SimulationTickOutput = useMemo(
    () => stepVirtualSimulation(labState, simTick),
    [labState, simTick]
  );

  const errorIssues = useMemo(
    () => ercReport.issues.filter((i) => i.severity === 'error'),
    [ercReport.issues]
  );
  const warningIssues = useMemo(
    () => ercReport.issues.filter((i) => i.severity === 'warning'),
    [ercReport.issues]
  );

  const faultComponentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const issue of errorIssues) {
      for (const cid of issue.componentIds) ids.add(cid);
    }
    return ids;
  }, [errorIssues]);

  const faultWireIds = useMemo(() => {
    const ids = new Set<string>();
    for (const issue of errorIssues) {
      for (const wid of issue.wireIds) ids.add(wid);
    }
    return ids;
  }, [errorIssues]);

  const activeSpec = useMemo(
    () =>
      generatedSpec ||
      deriveInitialSpecFromProject(project.context, project.pinnedArtifacts, labState),
    [generatedSpec, project.context, project.pinnedArtifacts, labState]
  );

  const docBundle = useMemo(
    () => buildCircuitDocumentation(labState, ercReport, project.context),
    [labState, ercReport, project.context]
  );

  const studioCostSummary = useMemo(
    () =>
      computeStudioCostAndInventory(
        labState,
        bomItems,
        inventory,
        allocations,
        project.id,
        purposeMap
      ),
    [labState, bomItems, inventory, allocations, project.id, purposeMap]
  );

  const currentFingerprint = useMemo(
    () =>
      JSON.stringify({
        c: labState.components.map((c) => [c.id, c.type, c.label]),
        w: labState.wires.map((w) => [w.fromComponentId, w.fromPinId, w.toComponentId, w.toPinId]),
        code: labState.code,
      }),
    [labState.components, labState.wires, labState.code]
  );

  const isPostFixVerified =
    Boolean(repairVerification?.verified) &&
    ercReport.passed &&
    verifiedFingerprint === currentFingerprint;

  const selectedComp = selectedCompId ? compMap.get(selectedCompId) : undefined;
  const selectedCompDef = selectedComp ? getPlacedComponentDef(selectedComp) : undefined;
  const selectedWire = selectedWireId
    ? labState.wires.find((w) => w.id === selectedWireId)
    : undefined;

  const collectAvailableComponentNames = useCallback((): string[] => {
    const manual = availablePartsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const invNames =
      useOwnedInventory && inventory.length > 0
        ? inventory
            .filter((item) => item.totalQuantity > 0)
            .map((item) => `${item.name}${item.modelNumber ? ` (${item.modelNumber})` : ''}`)
        : [];
    return Array.from(new Set([...manual, ...invNames])).slice(0, 40);
  }, [availablePartsText, inventory, useOwnedInventory]);

  const applyStudioBuildResult = useCallback(
    (result: ReturnType<typeof buildOfflineCircuitProjectPackage>) => {
      onChangeLabState(result.labState);
      setGeneratedSpec(result.spec);
      setFirmwareMeta(result.firmware);
      setAssemblyOverride(result.assemblyGuide);
      setPurposeMap(result.purposeByComponentId);
      setRepairAppliedNotes(result.repairAppliedSummary);
      setSelectedCompId(result.labState.components[0]?.id ?? null);
      setSelectedWireId(null);
      setSelectedPin(null);
      setWiringFrom(null);
      setWiringFeedback(null);
      setRepairVerification(null);
      setBuilderOpen(false);
      setShowSpecDetails(true);
      setActiveTab('circuit');
      setFitAllRequestNonce((n) => n + 1);
      onUpdateProjectContextFromBuild?.(result.spec);
    },
    [onChangeLabState, onUpdateProjectContextFromBuild]
  );

  const handleSubmitAiProjectBuild = async () => {
    const trimmed = builderPrompt.trim();
    if (trimmed.length < 3) return;
    setBuilderLoading(true);
    setBuilderError(null);
    try {
      const result = await requestCircuitProjectBuild({
        prompt: trimmed,
        preferredBoard,
        difficulty,
        availableComponents: collectAvailableComponentNames(),
        includeRomanUrdu,
        inventory,
        referenceImage: referenceImage
          ? { mimeType: referenceImage.mimeType, data: referenceImage.data }
          : undefined,
      });
      applyStudioBuildResult(result);
    } catch (err) {
      setBuilderError(
        err instanceof Error ? err.message : 'Unable to reach AI Project Builder right now.'
      );
    } finally {
      setBuilderLoading(false);
    }
  };

  const handleSubmitOfflineTemplate = () => {
    const trimmed = builderPrompt.trim() || project.context.goal || project.context.name || 'LED Blinker';
    setBuilderError(null);
    const offline = buildOfflineCircuitProjectPackage({
      prompt: trimmed,
      preferredBoard,
      difficulty,
      availableComponentNames: collectAvailableComponentNames(),
      includeRomanUrdu,
      inventory,
    });
    applyStudioBuildResult(offline);
  };

  const handlePinConnectClick = useCallback(
    (componentId: string, pinId: string) => {
      const targetComp = compMap.get(componentId);
      const targetPin = targetComp
        ? getPlacedComponentDef(targetComp).pins.find((p) => p.id === pinId)
        : undefined;
      if (!targetComp || !targetPin) return;

      setSelectedWireId(null);
      setSelectedCompId(componentId);
      setSelectedPin({ componentId, pinId });

      if (!wiringFrom) {
        setWiringFrom({ componentId, pinId });
        setWiringFeedback(null);
        return;
      }

      if (wiringFrom.componentId === componentId && wiringFrom.pinId === pinId) {
        setWiringFrom(null);
        setWiringFeedback(null);
        return;
      }

      const check = validateProposedWireConnection(
        labState.components,
        labState.wires,
        wiringFrom,
        { componentId, pinId }
      );

      if (!check.allowed) {
        setWiringFeedback(check);
        if (check.code !== 'same-component') {
          setWiringFrom(null);
        }
        return;
      }

      const fromComp = compMap.get(wiringFrom.componentId);
      const fromPin = fromComp
        ? getPlacedComponentDef(fromComp).pins.find((p) => p.id === wiringFrom.pinId)
        : undefined;
      if (!fromPin) {
        setWiringFrom(null);
        return;
      }

      const color = getSuggestedWireColor(
        fromPin.role,
        targetPin.role,
        fromPin.voltage,
        targetPin.voltage
      );

      const newWire: VirtualWire = {
        id: `wire-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        fromComponentId: wiringFrom.componentId,
        fromPinId: wiringFrom.pinId,
        toComponentId: componentId,
        toPinId: pinId,
        color,
      };

      onChangeLabState({
        ...labState,
        wires: [...labState.wires, newWire],
      });
      setSelectedWireId(newWire.id);
      setWiringFrom(null);
      setWiringFeedback(check.severity === 'warning' ? check : null);
    },
    [compMap, labState, onChangeLabState, wiringFrom]
  );

  const handleMoveComponent = useCallback(
    (compId: string, nextX: number, nextY: number) => {
      onChangeLabState({
        ...labState,
        components: labState.components.map((c) =>
          c.id === compId ? { ...c, x: nextX, y: nextY } : c
        ),
      });
    },
    [labState, onChangeLabState]
  );

  const handleAddComponent = useCallback(
    (type: VirtualComponentType, customX?: number, customY?: number) => {
      const def = COMPONENT_DEF_MAP[type];
      if (!def) return;
      const existingSame = labState.components.filter((c) => c.type === type).length;
      const idx = labState.components.length;
      const fallbackX = Math.min(820, 80 + (idx % 4) * 210);
      const fallbackY = Math.min(400, 60 + Math.floor(idx / 4) * 140);
      const newComp: PlacedComponent = {
        id: `${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        type,
        label: existingSame > 0 ? `${def.shortLabel} #${existingSame + 1}` : def.shortLabel,
        x: Math.round((customX ?? fallbackX) / 20) * 20,
        y: Math.round((customY ?? fallbackY) / 20) * 20,
        color: type === 'led' ? '#ef4444' : undefined,
        sensorValue: def.hasSlider?.defaultValue,
        secondaryValue: def.hasSecondarySlider?.defaultValue,
      };
      onChangeLabState({
        ...labState,
        components: [...labState.components, newComp],
      });
      setSelectedCompId(newComp.id);
      setSelectedWireId(null);
      setSelectedPin(null);
    },
    [labState, onChangeLabState]
  );

  const handleReplaceComponent = useCallback(
    (compId: string, newType: VirtualComponentType) => {
      const existing = labState.components.find((c) => c.id === compId);
      const newDef = COMPONENT_DEF_MAP[newType];
      if (!existing || !newDef || existing.type === newType) {
        setReplacingCompId(null);
        return;
      }
      const validPinIds = new Set(newDef.pins.map((p) => p.id));
      const updatedComps = labState.components.map((c) =>
        c.id === compId
          ? {
              ...c,
              type: newType,
              label: newDef.shortLabel,
              sensorValue: newDef.hasSlider?.defaultValue,
              secondaryValue: newDef.hasSecondarySlider?.defaultValue,
              customSpec: undefined,
            }
          : c
      );
      const updatedWires = labState.wires.filter((w) => {
        if (w.fromComponentId === compId && !validPinIds.has(w.fromPinId)) return false;
        if (w.toComponentId === compId && !validPinIds.has(w.toPinId)) return false;
        return true;
      });
      onChangeLabState({
        ...labState,
        components: updatedComps,
        wires: updatedWires,
      });
      setReplacingCompId(null);
      setSelectedCompId(compId);
      setSelectedPin(null);
    },
    [labState, onChangeLabState]
  );

  const handleDeleteWire = useCallback(
    (wireId: string) => {
      onChangeLabState({
        ...labState,
        wires: labState.wires.filter((w) => w.id !== wireId),
      });
      if (selectedWireId === wireId) setSelectedWireId(null);
    },
    [labState, onChangeLabState, selectedWireId]
  );

  const handleDeleteComponentById = useCallback(
    (compId: string) => {
      onChangeLabState({
        ...labState,
        components: labState.components.filter((c) => c.id !== compId),
        wires: labState.wires.filter(
          (w) => w.fromComponentId !== compId && w.toComponentId !== compId
        ),
      });
      if (selectedCompId === compId) {
        setSelectedCompId(null);
        setSelectedPin(null);
        setWiringFrom(null);
      }
    },
    [labState, onChangeLabState, selectedCompId]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedWireId) {
      handleDeleteWire(selectedWireId);
      return;
    }
    if (selectedCompId) {
      handleDeleteComponentById(selectedCompId);
    }
  }, [handleDeleteComponentById, handleDeleteWire, selectedCompId, selectedWireId]);

  const inventoryRepairCtx = useMemo(
    () => ({
      projectId: project.id,
      inventory,
      allocations,
      bomItems,
      approvedSubstitutions: approvedRepairSubs,
    }),
    [project.id, inventory, allocations, bomItems, approvedRepairSubs]
  );

  const handleOpenAiAutoFix = async () => {
    setRepairModalOpen(true);
    setRepairLoading(true);
    setRepairError(null);
    setRepairVerification(null);

    try {
      const res = await requestAiCircuitRepair({
        labState,
        projectContext: project.context,
      });
      setRepairOverlay(res.aiOverlay);
      const mergedPlan = buildVerifiedRepairPlan({
        state: labState,
        projectContext: project.context,
        aiOverlay: res.aiOverlay,
        inventoryContext: inventoryRepairCtx,
      });
      setRepairPlan(mergedPlan);
      setRepairModelUsed(res.modelUsed);
    } catch (err) {
      setRepairError(
        err instanceof Error ? err.message : 'Unable to reach AI repair service right now.'
      );
    } finally {
      setRepairLoading(false);
    }
  };

  const handleUseDeterministicRepair = () => {
    setRepairError(null);
    setRepairModelUsed(null);
    setRepairOverlay(null);
    const plan = buildVerifiedRepairPlan({
      state: labState,
      projectContext: project.context,
      inventoryContext: inventoryRepairCtx,
    });
    setRepairPlan(plan);
    setRepairVerification(null);
  };

  const handleToggleRemovalCandidate = (componentId: string) => {
    if (!repairPlan) return;
    const prevIds = repairPlan.selectedRemovalIds;
    const nextIds = prevIds.includes(componentId)
      ? prevIds.filter((id) => id !== componentId)
      : [...prevIds, componentId];

    setRepairPlan(
      buildVerifiedRepairPlan({
        state: repairPlan.beforeState,
        projectContext: project.context,
        selectedRemovalIds: nextIds,
        aiOverlay: repairOverlay || undefined,
        inventoryContext: inventoryRepairCtx,
      })
    );
    setRepairVerification(null);
  };

  const handleSelectRepairSubstitution = (
    proposalKey: string,
    inventoryItemId: string | undefined
  ) => {
    if (!repairPlan) return;
    const nextSubs = { ...approvedRepairSubs };
    if (inventoryItemId) nextSubs[proposalKey] = inventoryItemId;
    else delete nextSubs[proposalKey];
    setApprovedRepairSubs(nextSubs);

    setRepairPlan(
      buildVerifiedRepairPlan({
        state: repairPlan.beforeState,
        projectContext: project.context,
        selectedRemovalIds: repairPlan.selectedRemovalIds,
        aiOverlay: repairOverlay || undefined,
        inventoryContext: {
          projectId: project.id,
          inventory,
          allocations,
          bomItems,
          approvedSubstitutions: nextSubs,
        },
      })
    );
    setRepairVerification(null);
  };

  const handleApplyRepairFix = () => {
    if (!repairPlan) return;
    const snapshot = JSON.parse(JSON.stringify(labState)) as VirtualLabWorkspaceState;
    setRepairUndoStack((prev) => [...prev.slice(-9), snapshot]);

    const appliedState = JSON.parse(
      JSON.stringify(repairPlan.afterState)
    ) as VirtualLabWorkspaceState;
    onChangeLabState(appliedState);

    const ver = verifyCircuitAndSimulation(appliedState, project.context, 16);
    setRepairVerification(ver);

    const appliedFp = JSON.stringify({
      c: appliedState.components.map((c) => [c.id, c.type, c.label]),
      w: appliedState.wires.map((w) => [w.fromComponentId, w.fromPinId, w.toComponentId, w.toPinId]),
      code: appliedState.code,
    });
    setVerifiedFingerprint(ver.verified ? appliedFp : null);
    setWiringFeedback(null);
    setFitAllRequestNonce((n) => n + 1);
  };

  const handleUndoRepair = () => {
    if (repairUndoStack.length === 0) return;
    const previous = repairUndoStack[repairUndoStack.length - 1];
    setRepairUndoStack((prev) => prev.slice(0, -1));
    setRepairVerification(null);
    setVerifiedFingerprint(null);
    setRepairPlan(null);
    setRepairModalOpen(false);
    onChangeLabState(previous);
  };

  const handleExplainIssue = async (issue: CircuitIssue) => {
    setIssueExplanations((prev) => ({
      ...prev,
      [issue.id]: { ...prev[issue.id], loading: true, error: undefined },
    }));
    try {
      const res = await requestExplainCircuitError({
        labState,
        issue,
        projectContext: project.context,
      });
      setIssueExplanations((prev) => ({
        ...prev,
        [issue.id]: {
          loading: false,
          data: res.explanation,
          modelUsed: res.modelUsed,
        },
      }));
    } catch (err) {
      setIssueExplanations((prev) => ({
        ...prev,
        [issue.id]: {
          loading: false,
          error: err instanceof Error ? err.message : 'Unable to explain error right now.',
        },
      }));
    }
  };

  const handleDownloadSvg = () => {
    const svg = exportCircuitToSvg(
      labState.components,
      labState.wires,
      `${project.context.name || 'RoboMentor'} — Wiring Diagram`
    );
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(project.context.name || 'circuit')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-schematic.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const filteredNetlist = useMemo(() => {
    const q = wireSearchQuery.trim().toLowerCase();
    return docBundle.netlist.filter((row) => {
      if (wireRoleFilter !== 'all' && row.semanticRole !== wireRoleFilter) return false;
      if (!q) return true;
      return (
        row.fromComponentLabel.toLowerCase().includes(q) ||
        row.fromPinLabel.toLowerCase().includes(q) ||
        row.toComponentLabel.toLowerCase().includes(q) ||
        row.toPinLabel.toLowerCase().includes(q) ||
        row.signalTypeLabel.toLowerCase().includes(q)
      );
    });
  }, [docBundle.netlist, wireRoleFilter, wireSearchQuery]);

  const orderedPaletteDefs = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    const orderRank = new Map<VirtualComponentType, number>(
      FEATURED_PALETTE_ORDER.map((t, i) => [t, i])
    );
    return COMPONENT_LIBRARY.filter((def) => {
      if (def.type === 'custom-module') return false;
      if (paletteCategory !== 'all' && def.category !== paletteCategory) return false;
      if (!q) return true;
      return (
        def.name.toLowerCase().includes(q) ||
        def.shortLabel.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q)
      );
    }).sort((a, b) => {
      const ra = orderRank.get(a.type) ?? 999;
      const rb = orderRank.get(b.type) ?? 999;
      return ra - rb;
    });
  }, [paletteCategory, paletteQuery]);

  const sparklinePoints = useMemo(
    () => generateLiveSparklinePoints(simTick, simOutput.totalDrawMa, simRunning),
    [simOutput.totalDrawMa, simRunning, simTick]
  );

  const latestSerialLine =
    simOutput.serialLogs[simOutput.serialLogs.length - 1] || 'No output yet';

  return (
    <section
      className="rounded-xl border border-[#1E293B] bg-[#0B1018] text-slate-100 overflow-hidden shadow-lg"
      data-testid="circuit-design-3d-panel"
    >
      {/* Top Simulator Title Bar */}
      <div className="px-3.5 py-2.5 bg-[#0F1622] border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#162030] border border-[#263347] flex items-center justify-center shrink-0">
              <Box className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs font-semibold text-slate-100 leading-tight truncate">
                Circuit Simulator · {activeSpec.projectName}
              </h2>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
                {docBundle.specs.boardModel} · {labState.components.length} parts ·{' '}
                {labState.wires.length} wires · {ercReport.estimatedCurrentMa}/
                {ercReport.maxRailCurrentMa} mA
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('validation')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              errorIssues.length > 0
                ? 'bg-red-950/50 border-red-500/40 text-red-300 hover:bg-red-950/80'
                : warningIssues.length > 0
                ? 'bg-amber-950/50 border-amber-500/40 text-amber-300 hover:bg-amber-950/80'
                : 'bg-emerald-950/40 border-emerald-500/35 text-emerald-300 hover:bg-emerald-950/70'
            }`}
          >
            {errorIssues.length > 0 ? (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            ) : warningIssues.length > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {errorIssues.length > 0
                ? `${errorIssues.length} Error${errorIssues.length === 1 ? '' : 's'}`
                : warningIssues.length > 0
                ? `${warningIssues.length} Warning${warningIssues.length === 1 ? '' : 's'}`
                : isPostFixVerified
                ? 'Verified & Sim Passed'
                : 'ERC Validated'}
            </span>
          </button>
        </div>

        {/* Right Primary Studio Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBuilderOpen((v) => !v)}
            data-testid="cd-toggle-ai-builder-btn"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              builderOpen
                ? 'bg-[#087EBA] text-white border-[#38BDF8]/50'
                : 'bg-[#141C28] text-slate-200 hover:bg-[#1A2435] border-[#263347]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>AI Build</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAiAutoFix}
            data-testid="circuit-design-ai-autofix-btn"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>AI AUTO FIX</span>
          </button>

          {repairUndoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndoRepair}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-amber-300 bg-[#141C28] hover:bg-[#1A2435] border border-[#263347] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Undo Fix</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const regenerated = parseCircuitFromMarkdownArtifacts(
                project.context,
                project.pinnedArtifacts
              );
              onChangeLabState(regenerated.labState);
              setWiringFrom(null);
              setWiringFeedback(null);
              setFitAllRequestNonce((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-300 bg-[#141C28] hover:bg-[#1A2435] border border-[#263347] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Sync</span>
          </button>

          <button
            type="button"
            onClick={() => setSimRunning((v) => !v)}
            data-testid="cd-header-run-btn"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              simRunning
                ? 'bg-amber-600 hover:bg-amber-500 border-amber-400/50 text-white'
                : 'bg-[#132922] hover:bg-[#18382E] border-emerald-500/45 text-emerald-300'
            }`}
          >
            {simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{simRunning ? 'Pause' : 'Run'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab((t) => (t === 'firmware' ? 'circuit' : 'firmware'))}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'firmware'
                ? 'bg-[#087EBA]/20 text-[#38BDF8] border-[#38BDF8]/45'
                : 'bg-[#141C28] text-slate-200 hover:bg-[#1A2435] border-[#263347]'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Code</span>
          </button>

          <button
            type="button"
            onClick={onOpenVirtualLab}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-white bg-[#087EBA] hover:bg-[#0A8FD3] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Full Lab</span>
          </button>
        </div>
      </div>

      {/* MODULE 1: AI Project-to-Circuit Builder Drawer */}
      <StudioAiProjectBuilderDrawer
        open={builderOpen}
        prompt={builderPrompt}
        onChangePrompt={setBuilderPrompt}
        preferredBoard={preferredBoard}
        onChangePreferredBoard={setPreferredBoard}
        difficulty={difficulty}
        onChangeDifficulty={setDifficulty}
        availablePartsText={availablePartsText}
        onChangeAvailablePartsText={setAvailablePartsText}
        useOwnedInventory={useOwnedInventory}
        onToggleOwnedInventory={setUseOwnedInventory}
        ownedInventoryCount={inventory.length}
        includeRomanUrdu={includeRomanUrdu}
        onToggleRomanUrdu={setIncludeRomanUrdu}
        referenceImage={referenceImage}
        onChangeReferenceImage={setReferenceImage}
        building={builderLoading}
        buildError={builderError}
        onSubmitAiBuild={handleSubmitAiProjectBuild}
        onSubmitOfflineTemplate={handleSubmitOfflineTemplate}
        onClose={() => setBuilderOpen(false)}
      />

      {/* Compact System Specification Strip */}
      <div className="px-3.5 py-1.5 bg-[#0D131D] border-b border-[#1E293B] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-mono text-[#38BDF8]">{activeSpec.difficulty}</span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-300 truncate max-w-2xl">{activeSpec.summary}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowSpecDetails((v) => !v)}
            data-testid="cd-spec-toggle-btn"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38BDF8] hover:underline shrink-0 whitespace-nowrap"
          >
            <span>{showSpecDetails ? 'Hide System Spec' : 'System Spec'}</span>
            {showSpecDetails ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {showSpecDetails && (
          <div
            className="p-2.5 rounded-md bg-[#121A26] border border-[#1E293B] grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]"
            data-testid="cd-structured-spec-details"
          >
            <div>
              <div className="font-semibold text-slate-100">Controller &amp; Working Principle</div>
              <p className="text-slate-400 mt-0.5">{activeSpec.boardReason}</p>
              <p className="text-slate-400 mt-1">{activeSpec.workingPrinciple}</p>
            </div>
            <div>
              <div className="font-semibold text-slate-100">Power Architecture</div>
              <p className="text-slate-400 mt-0.5">{activeSpec.powerArchitecture}</p>
              <div className="mt-1 text-[10px] font-mono text-slate-500">
                Est. Build Time: {activeSpec.estimatedBuildTime}
              </div>
            </div>
            <div>
              <div className="font-semibold text-slate-100">Safety Considerations</div>
              <ul className="mt-0.5 space-y-0.5 text-slate-400">
                {activeSpec.safetyConsiderations.map((note, idx) => (
                  <li key={idx}>• {note}</li>
                ))}
                {repairAppliedNotes.map((rep, idx) => (
                  <li key={`rep-${idx}`} className="text-emerald-400 font-medium">
                    • Auto-hardened: {rep}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Unified Studio Navigation Tabs + View Mode Switch */}
      <div className="px-3.5 py-2 bg-[#0F1622] border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-1 bg-[#090D14] p-0.5 rounded-md border border-[#1E293B]">
          {(
            [
              { id: 'circuit', label: 'Circuit Bench', icon: Box },
              {
                id: 'simulation',
                label: simRunning ? 'Simulation (Running)' : 'Simulation',
                icon: Play,
              },
              {
                id: 'validation',
                label: `Validation (${errorIssues.length + warningIssues.length})`,
                icon: ShieldAlert,
              },
              { id: 'firmware', label: 'Firmware', icon: FileCode2 },
              {
                id: 'assembly-cost',
                label: 'Assembly & Cost',
                icon: BookOpen,
              },
            ] as Array<{
              id: StudioTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
            }>
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                data-testid={`cd-tab-${tab.id}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#162030] text-white border border-[#2C3A52]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Bench Perspective (2D Hardware Bench / 3D Orbit) + Quick Add */}
        <div className="flex flex-wrap items-center gap-1.5">
          {activeTab === 'circuit' && (
            <>
              <div className="inline-flex rounded-md border border-[#1E293B] bg-[#090D14] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setViewMode('2d')}
                  data-testid="cd-viewmode-2d"
                  className={`px-2.5 py-0.5 rounded font-medium whitespace-nowrap ${
                    viewMode === '2d'
                      ? 'bg-[#087EBA] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  2D Bench
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('3d')}
                  data-testid="cd-viewmode-3d"
                  className={`px-2.5 py-0.5 rounded font-medium whitespace-nowrap ${
                    viewMode === '3d'
                      ? 'bg-[#087EBA] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  3D Orbit
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowLeftInventoryPanel((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-[#141C28] border border-[#263347] rounded-md whitespace-nowrap"
                title={showLeftInventoryPanel ? 'Hide component palette' : 'Show component palette'}
              >
                {showLeftInventoryPanel ? (
                  <PanelLeftClose className="w-3.5 h-3.5 text-[#38BDF8]" />
                ) : (
                  <PanelLeftOpen className="w-3.5 h-3.5 text-[#38BDF8]" />
                )}
                <span>Components</span>
              </button>
            </>
          )}

          <select
            aria-label="Select component to add"
            value={quickAddType}
            onChange={(e) => setQuickAddType(e.target.value as VirtualComponentType)}
            className="text-[11px] border border-[#263347] rounded-md px-2 py-1 bg-[#141C28] text-slate-200 focus:outline-none focus:border-[#38BDF8]"
          >
            {QUICK_ADD_GROUPS.map((grp) => (
              <optgroup key={grp.label} label={grp.label} className="bg-[#0F1622] text-slate-400">
                {grp.types.map((t) => {
                  const def = COMPONENT_DEF_MAP[t];
                  if (!def) return null;
                  return (
                    <option key={t} value={t} className="bg-[#0F1622] text-slate-100">
                      {def.name} ({def.operatingVoltage}V)
                    </option>
                  );
                })}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            onClick={() => handleAddComponent(quickAddType)}
            data-testid="cd-add-component-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-100 bg-[#141C28] hover:bg-[#1C2636] border border-[#263347] rounded-md transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Add</span>
          </button>

          {activeTab === 'circuit' && (
            <button
              type="button"
              onClick={() => setIsExpandedViewport((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-[#141C28] border border-[#263347] rounded-md transition-colors whitespace-nowrap"
            >
              {isExpandedViewport ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span>{isExpandedViewport ? 'Compact' : 'Expand'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Smart Wiring Guardrail / Origin Feedback Banner */}
      {(wiringFrom || wiringFeedback) && (
        <div
          className={`px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
            wiringFeedback && !wiringFeedback.allowed
              ? 'bg-red-950/60 border-red-500/40 text-red-200'
              : wiringFeedback?.severity === 'warning'
              ? 'bg-amber-950/60 border-amber-500/40 text-amber-200'
              : 'bg-sky-950/60 border-sky-500/40 text-sky-200'
          }`}
          data-testid="cd-wiring-feedback-banner"
        >
          {wiringFeedback ? (
            <div className="flex items-start gap-2 min-w-0">
              {wiringFeedback.allowed ? (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="font-semibold">{wiringFeedback.title}</div>
                <div className="text-[11px] opacity-90">
                  {wiringFeedback.reason} {wiringFeedback.suggestion}
                </div>
              </div>
            </div>
          ) : wiringFrom ? (
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#38BDF8] shrink-0" />
              <span>
                Wiring active from{' '}
                <strong className="font-mono text-white">
                  {compMap.get(wiringFrom.componentId)?.label || wiringFrom.componentId}:
                  {wiringFrom.pinId}
                </strong>{' '}
                — click a destination pin on the bench, 3D model, or Pinout Inspector.
              </span>
            </div>
          ) : null}

          <div className="flex items-center gap-1.5 shrink-0">
            {wiringFeedback?.code === 'led-no-resistor' && (
              <button
                type="button"
                onClick={handleOpenAiAutoFix}
                className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-500"
              >
                Auto-Insert 220Ω Resistor
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setWiringFrom(null);
                setWiringFeedback(null);
              }}
              className="px-2 py-0.5 rounded bg-[#141C28] hover:bg-[#1E293B] border border-white/15 text-[11px] font-medium text-slate-200"
            >
              {wiringFrom ? 'Cancel Wire' : 'Dismiss'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: Circuit Simulator 3-Pane Bench + Bottom Status Strip + Connection Table */}
      {activeTab === 'circuit' && (
        <div>
          <div
            className={`grid grid-cols-1 border-b border-[#1E293B] ${
              showLeftInventoryPanel
                ? 'lg:grid-cols-[264px_1fr_308px]'
                : 'lg:grid-cols-[1fr_308px]'
            }`}
          >
            {/* LEFT PANEL: COMPONENTS (Tactile Draggable Cards + In-Circuit Parts) */}
            {showLeftInventoryPanel && (
              <aside
                className="bg-[#0D131D] border-b lg:border-b-0 lg:border-r border-[#1E293B] flex flex-col max-h-[600px] overflow-hidden"
                data-testid="cd-inventory-panel"
              >
                <div className="p-3 border-b border-[#1E293B] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-bold tracking-wider uppercase text-[#38BDF8]">
                        Components
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Drag components to workspace
                      </div>
                    </div>
                    {onOpenVisionScanner && (
                      <button
                        type="button"
                        onClick={onOpenVisionScanner}
                        data-testid="cd-open-vision-scanner-btn"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#141C28] hover:bg-[#1C2738] border border-[#263347] text-[10px] font-medium text-[#38BDF8] whitespace-nowrap"
                      >
                        <Camera className="w-3 h-3" />
                        <span>Scan</span>
                      </button>
                    )}
                  </div>

                  {/* Palette vs Placed Parts Switcher */}
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#070B11] border border-[#1E293B] text-[11px]">
                    <button
                      type="button"
                      onClick={() => setLeftPanelTab('palette')}
                      className={`py-1 rounded font-medium transition-colors ${
                        leftPanelTab === 'palette'
                          ? 'bg-[#162030] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Add Parts
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeftPanelTab('inventory')}
                      className={`py-1 rounded font-medium transition-colors ${
                        leftPanelTab === 'inventory'
                          ? 'bg-[#162030] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      In Circuit ({labState.components.length})
                    </button>
                  </div>

                  {leftPanelTab === 'palette' && (
                    <div className="space-y-1.5">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                        <input
                          type="text"
                          value={paletteQuery}
                          onChange={(e) => setPaletteQuery(e.target.value)}
                          placeholder="Search LED, Arduino, sensor..."
                          className="w-full pl-8 pr-2 py-1.5 text-[11px] bg-[#090D14] text-slate-100 placeholder:text-slate-500 border border-[#1E293B] rounded-md focus:outline-none focus:border-[#38BDF8]"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'digital', label: 'Basic' },
                            { id: 'mcu', label: 'MCUs' },
                            { id: 'sensor', label: 'Sensors' },
                            { id: 'motor', label: 'Motors' },
                          ] as const
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setPaletteCategory(cat.id)}
                            className={`px-1.5 py-0.5 text-[10px] rounded border transition-colors ${
                              paletteCategory === cat.id
                                ? 'bg-[#087EBA] border-[#38BDF8]/50 text-white font-medium'
                                : 'bg-[#121923] border-[#1E293B] text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Left Scrollable Cards */}
                <div className="flex-1 overflow-y-auto dark-scrollbar p-2.5 space-y-2">
                  {leftPanelTab === 'palette' ? (
                    orderedPaletteDefs.length === 0 ? (
                      <div className="py-6 text-center text-[11px] text-slate-500">
                        No components match &ldquo;{paletteQuery}&rdquo;.
                      </div>
                    ) : (
                      orderedPaletteDefs.map((def) => (
                        <div
                          key={def.type}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('application/benchforge-component', def.type);
                            e.dataTransfer.setData('text/plain', def.type);
                            e.dataTransfer.effectAllowed = 'copy';
                            setDraggingPaletteType(def.type);
                          }}
                          onDragEnd={() => setDraggingPaletteType(null)}
                          onClick={() => handleAddComponent(def.type)}
                          data-testid={`cd-palette-item-${def.type}`}
                          className="group flex items-center gap-2.5 p-2 rounded-lg border border-[#1E293B] bg-[#121923] hover:bg-[#172130] hover:border-[#38BDF8]/55 cursor-grab active:cursor-grabbing transition-colors"
                          title={`Drag ${def.name} onto the bench or click to add`}
                        >
                          <div className="w-11 h-11 rounded-lg bg-[#080C12] border border-[#1E293B] flex items-center justify-center shrink-0">
                            <HardwareComponentThumb type={def.type} className="w-8 h-8" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {def.shortLabel}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {PALETTE_ROLE_TAGLINE[def.type] || def.description}
                            </div>
                          </div>
                          <GripVertical className="w-3.5 h-3.5 text-slate-600 group-hover:text-[#38BDF8] shrink-0" />
                        </div>
                      ))
                    )
                  ) : labState.components.length === 0 ? (
                    <div className="p-3 text-center text-[11px] text-slate-500">
                      Drag parts from Add Parts or click AI Build to populate your circuit.
                    </div>
                  ) : (
                    labState.components.map((comp) => {
                      const def = getPlacedComponentDef(comp);
                      const isSel = selectedCompId === comp.id;
                      const isFault = faultComponentIds.has(comp.id);
                      const matchedCost = studioCostSummary.items.find(
                        (r) => r.virtualLabType === comp.type
                      );
                      const isReplacing = replacingCompId === comp.id;

                      return (
                        <div
                          key={comp.id}
                          onClick={() => {
                            setSelectedCompId(comp.id);
                            setSelectedWireId(null);
                            setRightPanelTab('inspector');
                            setFocusRequestNonce((n) => n + 1);
                          }}
                          className={`p-2 rounded-lg border text-[11px] cursor-pointer transition-colors space-y-1 ${
                            isFault
                              ? 'border-red-500/60 bg-red-950/35'
                              : isSel
                              ? 'border-[#38BDF8] bg-[#162336]'
                              : 'border-[#1E293B] bg-[#121923] hover:bg-[#172130]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-8 h-8 rounded bg-[#080C12] border border-[#1E293B] flex items-center justify-center shrink-0">
                                <HardwareComponentThumb type={comp.type} className="w-6 h-6" />
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-100 truncate">
                                  {comp.label}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 truncate">
                                  {comp.customSpec?.modelNumber || def.shortLabel} ·{' '}
                                  {def.operatingVoltage}V · {def.maxCurrentMa}mA
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setReplacingCompId(isReplacing ? null : comp.id);
                                }}
                                title="Replace component"
                                className="p-1 rounded text-slate-400 hover:text-[#38BDF8] hover:bg-[#0B1018]"
                              >
                                <RefreshCw className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteComponentById(comp.id);
                                }}
                                title="Remove component"
                                className="p-1 rounded text-slate-400 hover:text-red-400 hover:bg-[#0B1018]"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
                            <span className="truncate max-w-[135px]">
                              {purposeMap[comp.id] || CATEGORY_LABELS[def.category]}
                            </span>
                            <span className="text-slate-300">
                              {matchedCost?.unitPricePkr !== null &&
                              matchedCost?.unitPricePkr !== undefined
                                ? `PKR ${matchedCost.unitPricePkr}`
                                : 'Unverified'}
                            </span>
                          </div>

                          {isReplacing && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="pt-1 border-t border-[#1E293B]"
                            >
                              <select
                                aria-label={`Replace ${comp.label}`}
                                value={comp.type}
                                onChange={(e) =>
                                  handleReplaceComponent(
                                    comp.id,
                                    e.target.value as VirtualComponentType
                                  )
                                }
                                className="w-full text-[10px] px-1.5 py-1 rounded border border-[#263347] bg-[#090D14] text-slate-200"
                              >
                                {QUICK_ADD_GROUPS.map((grp) => (
                                  <optgroup key={grp.label} label={grp.label} className="bg-[#0F1622] text-slate-400">
                                    {grp.types.map((t) => {
                                      const d = COMPONENT_DEF_MAP[t];
                                      if (!d) return null;
                                      return (
                                        <option key={t} value={t} className="bg-[#0F1622] text-slate-100">
                                          Swap to: {d.name}
                                        </option>
                                      );
                                    })}
                                  </optgroup>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Cost Summary Footer */}
                <div className="px-3 py-2 bg-[#090D14] border-t border-[#1E293B] flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-slate-400">Est. Parts Cost</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('assembly-cost')}
                    className="font-semibold text-[#38BDF8] hover:underline"
                  >
                    PKR {studioCostSummary.pricedSubtotalPkr.toLocaleString()}
                    {studioCostSummary.unpricedItemCount > 0 ? '+' : ''} →
                  </button>
                </div>
              </aside>
            )}

            {/* CENTER STAGE: Photorealistic 2D Hardware Bench (Default) or Synced 3D Orbit */}
            <div className="bg-[#070B11] min-w-0">
              {viewMode === '3d' ? (
                <div className="p-2">
                  <Suspense
                    fallback={
                      <div className="h-[540px] flex items-center justify-center text-xs font-mono text-sky-300 gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Loading 3D Circuit Studio...</span>
                      </div>
                    }
                  >
                    <LazyCircuit3DViewport
                      key={`cd-3d-${project.id}-${labState.presetId}`}
                      labState={labState}
                      simOutput={simOutput}
                      isSimRunning={simRunning}
                      interactiveMode={true}
                      selectedCompId={selectedCompId}
                      selectedWireId={selectedWireId}
                      selectedPin={selectedPin}
                      wiringFrom={wiringFrom}
                      faultComponentIds={faultComponentIds}
                      faultWireIds={faultWireIds}
                      focusRequestNonce={focusRequestNonce}
                      zoomPinRequestNonce={zoomPinRequestNonce}
                      fitAllRequestNonce={fitAllRequestNonce}
                      heightClassName={
                        isExpandedViewport
                          ? 'h-[70vh] min-h-[520px]'
                          : 'h-[500px] lg:h-[580px]'
                      }
                      borderless={true}
                      onSelectComponent={(id) => {
                        setSelectedCompId(id);
                        if (id) {
                          setSelectedWireId(null);
                          setRightPanelTab('inspector');
                        }
                      }}
                      onSelectWire={(wid) => {
                        setSelectedWireId(wid);
                        if (wid) {
                          setSelectedCompId(null);
                          setSelectedPin(null);
                          setRightPanelTab('inspector');
                        }
                      }}
                      onSelectPin={(pin) => setSelectedPin(pin)}
                      onPinClick={handlePinConnectClick}
                      onMoveComponent={handleMoveComponent}
                      onDropComponent={(type, cx, cy) => handleAddComponent(type, cx, cy)}
                      onToggleInteractivePart={(compId) => {
                        onChangeLabState({
                          ...labState,
                          components: labState.components.map((c) =>
                            c.id === compId ? { ...c, pressed: !c.pressed } : c
                          ),
                        });
                      }}
                      onDeleteSelected={handleDeleteSelected}
                    />
                  </Suspense>
                </div>
              ) : (
                <CircuitBench2DCanvas
                  labState={labState}
                  simOutput={simOutput}
                  isSimRunning={simRunning}
                  simTick={simTick}
                  selectedCompId={selectedCompId}
                  selectedWireId={selectedWireId}
                  selectedPin={selectedPin}
                  wiringFrom={wiringFrom}
                  faultComponentIds={faultComponentIds}
                  faultWireIds={faultWireIds}
                  isExpanded={isExpandedViewport}
                  isDraggingCatalogType={draggingPaletteType}
                  onSelectComponent={(id) => {
                    setSelectedCompId(id);
                    if (id) {
                      setSelectedWireId(null);
                      setRightPanelTab('inspector');
                    }
                  }}
                  onSelectWire={(wid) => {
                    setSelectedWireId(wid);
                    if (wid) {
                      setSelectedCompId(null);
                      setSelectedPin(null);
                      setRightPanelTab('inspector');
                    }
                  }}
                  onSelectPin={(pin) => setSelectedPin(pin)}
                  onPinClick={handlePinConnectClick}
                  onMoveComponent={handleMoveComponent}
                  onDropComponent={(type, cx, cy) => {
                    setDraggingPaletteType(null);
                    handleAddComponent(type, cx, cy);
                  }}
                  onToggleInteractivePart={(compId) => {
                    onChangeLabState({
                      ...labState,
                      components: labState.components.map((c) =>
                        c.id === compId ? { ...c, pressed: !c.pressed } : c
                      ),
                    });
                  }}
                  onUpdateSensorValue={(compId, value) => {
                    onChangeLabState({
                      ...labState,
                      components: labState.components.map((c) =>
                        c.id === compId ? { ...c, sensorValue: value } : c
                      ),
                    });
                  }}
                  onExportSvg={handleDownloadSvg}
                />
              )}
            </div>

            {/* RIGHT PANEL: ESSENTIALS GUIDE CARDS + PIN & SPEC INSPECTOR */}
            <aside
              className="bg-[#0D131D] border-t lg:border-t-0 lg:border-l border-[#1E293B] flex flex-col max-h-[600px] overflow-hidden"
              data-testid="cd-component-inspector"
            >
              <div className="p-2.5 bg-[#0F1622] border-b border-[#1E293B] space-y-2">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#070B11] border border-[#1E293B] text-[11px]">
                  <button
                    type="button"
                    onClick={() => setRightPanelTab('essentials')}
                    className={`py-1 rounded font-medium transition-colors ${
                      rightPanelTab === 'essentials'
                        ? 'bg-[#162030] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Essentials
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab('inspector')}
                    className={`py-1 rounded font-medium transition-colors ${
                      rightPanelTab === 'inspector'
                        ? 'bg-[#162030] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Inspector
                  </button>
                </div>

                {rightPanelTab === 'inspector' && (selectedComp || selectedWire) && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-300 truncate">
                      {selectedWire ? 'Selected Wire' : selectedComp?.label}
                    </span>
                    <button
                      type="button"
                      onClick={handleDeleteSelected}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium text-red-300 hover:bg-red-950/60 rounded border border-red-500/35 shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto dark-scrollbar p-3 space-y-2.5">
                {rightPanelTab === 'essentials' ? (
                  <>
                    <div>
                      <div className="text-[11px] font-bold tracking-wider uppercase text-emerald-400">
                        Get Started
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Complete the essentials
                      </div>
                    </div>

                    <div className="space-y-2">
                      {ESSENTIAL_GUIDE_CARDS.map((card) => {
                        const isPresent = card.codeMatch.test(labState.code || '');
                        const isOpen = activeEssentialId === card.id;
                        return (
                          <div
                            key={card.id}
                            className={`rounded-lg border transition-colors ${
                              isOpen
                                ? 'bg-[#141E2E] border-[#38BDF8]/45'
                                : 'bg-[#121923] border-[#1E293B] hover:border-[#2C3B52]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setActiveEssentialId((prev) => (prev === card.id ? '' : card.id))
                              }
                              className="w-full p-2.5 flex items-center gap-2.5 text-left"
                            >
                              <div
                                className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${card.iconBg}`}
                              >
                                {card.kind === 'pinmode' ? (
                                  <Settings className="w-4 h-4" />
                                ) : card.kind === 'digitalwrite' ? (
                                  <Lightbulb className="w-4 h-4" />
                                ) : card.kind === 'analogread' ? (
                                  <Activity className="w-4 h-4" />
                                ) : (
                                  <Music className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className={`text-xs font-mono font-semibold ${card.accentText}`}>
                                  {card.fn}
                                </div>
                                <div className="text-[11px] text-slate-400 leading-snug">
                                  {card.title}
                                </div>
                              </div>
                              <span
                                className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                                  isPresent
                                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-400'
                                    : 'bg-[#0B1018] border-[#263347] text-slate-600'
                                }`}
                                title={
                                  isPresent
                                    ? 'Active in current project firmware'
                                    : 'Not yet added to firmware'
                                }
                              >
                                <Check className="w-3 h-3" />
                              </span>
                            </button>

                            {isOpen && (
                              <div className="px-2.5 pb-2.5 pt-1 border-t border-[#1E293B] space-y-2">
                                <pre className="p-2 rounded bg-[#070B11] border border-[#1E293B] font-mono text-[10.5px] text-slate-200 overflow-x-auto">
                                  {card.snippet}
                                </pre>
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setActiveTab('firmware')}
                                    className="text-[10.5px] font-medium text-[#38BDF8] hover:underline"
                                  >
                                    Open Firmware Editor →
                                  </button>
                                  {!isPresent && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onChangeLabState({
                                          ...labState,
                                          code: `${labState.code}\n// Added ${card.fn}\n${card.snippet}\n`,
                                        })
                                      }
                                      className="px-2 py-0.5 rounded bg-[#087EBA] hover:bg-[#0A8FD3] text-white text-[10px] font-medium"
                                    >
                                      Insert Snippet
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#121923] border border-[#1E293B] flex items-start gap-2.5 text-[11px] text-slate-400">
                      <Lightbulb className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        Drag components, wire pins together, and press{' '}
                        <strong className="text-slate-200">Run</strong> to watch LEDs, servos, sensors, and buzzers come alive.
                      </span>
                    </div>
                  </>
                ) : selectedWire ? (
                  (() => {
                    const compA = compMap.get(selectedWire.fromComponentId);
                    const compB = compMap.get(selectedWire.toComponentId);
                    const role = classifyWireSemanticRole(selectedWire, compMap);
                    const colorHex = resolveConfigurableWireColor(
                      selectedWire,
                      compMap,
                      DEFAULT_WIRE_COLOR_CONFIG
                    );
                    const hasFault = faultWireIds.has(selectedWire.id);
                    return (
                      <div className="space-y-3">
                        <div className="p-2.5 rounded-lg bg-[#121923] border border-[#1E293B] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-3 h-3 rounded-sm border border-slate-500 shrink-0"
                                style={{ backgroundColor: colorHex }}
                              />
                              <span className="text-xs font-semibold text-slate-100">
                                {describeWireColorName(colorHex)} Wire ({colorHex.toUpperCase()})
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedWireId(null)}
                              className="text-slate-400 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="text-xs font-mono bg-[#070B11] border border-[#1E293B] rounded p-2 flex items-center justify-between gap-1.5">
                            <span className="truncate font-semibold text-slate-100">
                              {compA?.label || selectedWire.fromComponentId}:
                              {selectedWire.fromPinId}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                            <span className="truncate font-semibold text-slate-100">
                              {compB?.label || selectedWire.toComponentId}:{selectedWire.toPinId}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Signal Class:{' '}
                            <strong className="text-slate-200">{role.toUpperCase()}</strong>
                          </div>
                          {hasFault && (
                            <div className="p-2 rounded bg-red-950/50 border border-red-500/40 text-[11px] text-red-200">
                              Electrical fault flagged on this wire. Run AI Auto Fix or inspect
                              Validation tab.
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()
                ) : selectedComp && selectedCompDef ? (
                  <>
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Inspect Placed Part ({labState.components.length})
                      </label>
                      <select
                        value={selectedComp.id}
                        onChange={(e) => {
                          setSelectedCompId(e.target.value);
                          setSelectedPin(null);
                          setFocusRequestNonce((n) => n + 1);
                        }}
                        className="w-full text-xs border border-[#263347] rounded-md px-2 py-1.5 bg-[#121923] text-slate-100 font-medium"
                      >
                        {labState.components.map((c) => {
                          const d = getPlacedComponentDef(c);
                          return (
                            <option key={c.id} value={c.id} className="bg-[#0F1622] text-slate-100">
                              {c.label} — {d.name}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="p-2.5 rounded-lg bg-[#121923] border border-[#1E293B] space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {selectedComp.label}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            Model:{' '}
                            <span className="font-mono text-slate-200">
                              {selectedComp.customSpec?.modelNumber || selectedCompDef.name}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFocusRequestNonce((n) => n + 1)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#070B11] border border-[#263347] text-[11px] font-medium text-[#38BDF8] hover:bg-[#162030] shrink-0"
                        >
                          <Focus className="w-3 h-3" />
                          <span>Focus</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                        <div className="bg-[#090D14] border border-[#1E293B] rounded p-1.5">
                          <div className="text-[10px] text-slate-400">Voltage</div>
                          <div className="font-mono font-semibold text-slate-100 tabular-nums">
                            {selectedCompDef.operatingVoltage}V
                          </div>
                        </div>
                        <div className="bg-[#090D14] border border-[#1E293B] rounded p-1.5">
                          <div className="text-[10px] text-slate-400">Max Draw</div>
                          <div className="font-mono font-semibold text-slate-100 tabular-nums">
                            {selectedCompDef.maxCurrentMa} mA
                          </div>
                        </div>
                        <div className="bg-[#090D14] border border-[#1E293B] rounded p-1.5">
                          <div className="text-[10px] text-slate-400">Category</div>
                          <div className="font-medium text-slate-200 truncate">
                            {CATEGORY_LABELS[selectedCompDef.category]}
                          </div>
                        </div>
                      </div>

                      {/* Quick Live Stimulus inside Inspector for Selected Sensor / Button */}
                      {selectedCompDef.hasToggleAction && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeLabState({
                              ...labState,
                              components: labState.components.map((c) =>
                                c.id === selectedComp.id ? { ...c, pressed: !c.pressed } : c
                              ),
                            })
                          }
                          className={`w-full py-1.5 rounded text-xs font-mono font-semibold border transition-colors ${
                            selectedComp.pressed
                              ? 'bg-emerald-600 border-emerald-400 text-white'
                              : 'bg-[#090D14] border-[#263347] text-slate-200 hover:border-[#38BDF8]'
                          }`}
                        >
                          {selectedComp.pressed ? 'SWITCH CLOSED (ACTIVE)' : 'PRESS SWITCH'}
                        </button>
                      )}

                      {selectedCompDef.hasSlider && (
                        <div className="p-2 rounded bg-[#090D14] border border-[#1E293B] space-y-1">
                          <div className="flex justify-between text-[10px] text-slate-400">
                            <span>{selectedCompDef.hasSlider.label}</span>
                            <span className="font-mono text-[#38BDF8] tabular-nums">
                              {selectedComp.sensorValue ?? selectedCompDef.hasSlider.defaultValue}{' '}
                              {selectedCompDef.hasSlider.unit}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={selectedCompDef.hasSlider.min}
                            max={selectedCompDef.hasSlider.max}
                            step={selectedCompDef.hasSlider.step}
                            value={
                              selectedComp.sensorValue ?? selectedCompDef.hasSlider.defaultValue
                            }
                            onChange={(e) =>
                              onChangeLabState({
                                ...labState,
                                components: labState.components.map((c) =>
                                  c.id === selectedComp.id
                                    ? { ...c, sensorValue: Number(e.target.value) }
                                    : c
                                ),
                              })
                            }
                            className="w-full accent-[#38BDF8]"
                          />
                        </div>
                      )}

                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {purposeMap[selectedComp.id] || selectedCompDef.description}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Pinout &amp; Smart Wiring ({selectedCompDef.pins.length} pins)
                        </span>
                        <span className="text-[10px] text-slate-500">Click pin to wire</span>
                      </div>
                      <div className="space-y-1">
                        {selectedCompDef.pins.map((pin) => {
                          const meta = resolvePinMetadata(
                            selectedComp.type,
                            pin,
                            selectedComp
                          );
                          const isOrigin =
                            wiringFrom?.componentId === selectedComp.id &&
                            wiringFrom?.pinId === pin.id;
                          const isSelectedPin =
                            selectedPin?.componentId === selectedComp.id &&
                            selectedPin?.pinId === pin.id;
                          const wiredPeers = labState.wires.filter(
                            (w) =>
                              (w.fromComponentId === selectedComp.id &&
                                w.fromPinId === pin.id) ||
                              (w.toComponentId === selectedComp.id && w.toPinId === pin.id)
                          );

                          return (
                            <div
                              key={pin.id}
                              className={`p-1.5 rounded border text-[11px] transition-colors ${
                                isOrigin
                                  ? 'bg-[#087EBA]/25 border-[#38BDF8]'
                                  : isSelectedPin
                                  ? 'bg-[#172130] border-[#38BDF8]/50'
                                  : 'bg-[#121923] border-[#1E293B] hover:bg-[#161F2D]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handlePinConnectClick(selectedComp.id, pin.id)
                                  }
                                  className="flex items-center gap-1.5 text-left min-w-0 flex-1"
                                  title="Click to start or complete a smart wire connection"
                                >
                                  <span className="font-mono font-semibold text-slate-100">
                                    {pin.label}
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-400">
                                    ({meta.pinNumber})
                                  </span>
                                  <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-[#070B11] text-slate-300 border border-[#263347]">
                                    {pin.role.toUpperCase()} · {meta.voltageText}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedPin({
                                      componentId: selectedComp.id,
                                      pinId: pin.id,
                                    });
                                    setZoomPinRequestNonce((n) => n + 1);
                                  }}
                                  className="text-[10px] text-[#38BDF8] hover:underline shrink-0"
                                >
                                  Zoom
                                </button>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-slate-400">
                                <span className="truncate">
                                  {meta.functions.slice(0, 3).join(' · ')}
                                </span>
                                {wiredPeers.length > 0 ? (
                                  <span className="font-mono text-emerald-400 font-medium shrink-0">
                                    →{' '}
                                    {wiredPeers
                                      .map((w) => {
                                        const isFrom =
                                          w.fromComponentId === selectedComp.id &&
                                          w.fromPinId === pin.id;
                                        const peerComp = compMap.get(
                                          isFrom ? w.toComponentId : w.fromComponentId
                                        );
                                        const peerPin = isFrom ? w.toPinId : w.fromPinId;
                                        return `${peerComp?.label || ''}:${peerPin}`;
                                      })
                                      .join(', ')}
                                  </span>
                                ) : (
                                  <span className="font-mono text-slate-600 shrink-0">
                                    Free
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="p-4 text-center text-xs text-slate-400 space-y-2">
                    <Cpu className="w-6 h-6 text-[#38BDF8] mx-auto" />
                    <div className="font-medium text-slate-200">
                      Click any component or pin on the bench
                    </div>
                    <p className="text-[11px]">
                      Inspect board specifications, voltage ratings, and click pins to connect
                      validated wires.
                    </p>
                  </div>
                )}
              </div>
            </aside>
          </div>

          {/* BOTTOM SIMULATOR CONTROL STRIP (Simulator · ERC · Serial Monitor · Reset · Run/Pause) */}
          <div
            className="p-2.5 bg-[#0D131D] border-b border-[#1E293B] grid grid-cols-1 md:grid-cols-[1.2fr_1fr_1.15fr_auto_auto] gap-2 items-stretch"
            data-testid="cd-compact-validation-strip"
          >
            {/* Tile 1: Simulator + Live Waveform */}
            <button
              type="button"
              onClick={() => setActiveTab('simulation')}
              className="p-2.5 rounded-lg bg-[#121923] hover:bg-[#162030] border border-[#1E293B] flex items-center justify-between gap-2 text-left transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Play
                  className={`w-4 h-4 shrink-0 ${
                    simRunning ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-400">Simulator</div>
                  <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
                    {simRunning ? `Running · Tick ${simTick}` : 'Standby'}
                  </div>
                </div>
              </div>
              <svg viewBox="0 0 96 28" className="w-24 h-7 shrink-0" aria-hidden="true">
                <polyline
                  fill="none"
                  stroke={simRunning ? '#22C55E' : '#334155'}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={sparklinePoints}
                />
              </svg>
            </button>

            {/* Tile 2: Real ERC Validation Check */}
            <button
              type="button"
              onClick={() => setActiveTab('validation')}
              className="p-2.5 rounded-lg bg-[#121923] hover:bg-[#162030] border border-[#1E293B] flex items-center gap-2.5 text-left transition-colors"
            >
              {errorIssues.length > 0 ? (
                <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#38BDF8] shrink-0" />
              )}
              <div className="min-w-0">
                <div
                  className={`text-xs font-semibold ${
                    errorIssues.length > 0 ? 'text-red-400' : 'text-[#38BDF8]'
                  }`}
                >
                  ERC Validation
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {errorIssues.length > 0
                    ? `${errorIssues.length} fault${errorIssues.length === 1 ? '' : 's'} detected`
                    : warningIssues.length > 0
                    ? `${warningIssues.length} warning${warningIssues.length === 1 ? '' : 's'}`
                    : 'All power & GPIO checks passed'}
                </div>
              </div>
            </button>

            {/* Tile 3: Serial Monitor */}
            <button
              type="button"
              onClick={() => setActiveTab('simulation')}
              className="p-2.5 rounded-lg bg-[#121923] hover:bg-[#162030] border border-[#1E293B] flex items-center gap-2.5 text-left transition-colors"
            >
              <div className="w-7 h-7 rounded bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-400">Serial Monitor</div>
                <div className="text-[11px] font-mono text-slate-400 truncate">
                  {latestSerialLine}
                </div>
              </div>
            </button>

            {/* Tile 4: Reset */}
            <button
              type="button"
              onClick={() => {
                setSimRunning(false);
                setSimTick(1);
              }}
              className="px-4 py-2 rounded-lg bg-[#121923] hover:bg-[#1A2433] border border-[#263347] inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>Reset</span>
            </button>

            {/* Tile 5: Run / Pause Primary Button */}
            <button
              type="button"
              onClick={() => setSimRunning((v) => !v)}
              className={`px-5 py-2 rounded-lg border inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                simRunning
                  ? 'bg-[#2A1D12] hover:bg-[#382616] border-amber-500/50 text-amber-300'
                  : 'bg-[#122B22] hover:bg-[#173A2E] border-emerald-500/50 text-emerald-300'
              }`}
            >
              {simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{simRunning ? 'Pause' : 'Run'}</span>
            </button>
          </div>

          {/* Collapsible Complete Pin-to-Pin Connection Table */}
          <div className="bg-[#0B1018]" data-testid="cd-pin-to-pin-table">
            <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B]">
              <button
                type="button"
                onClick={() => setShowConnectionTable((v) => !v)}
                className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200 hover:text-white"
              >
                <Table2 className="w-4 h-4 text-[#38BDF8]" />
                <span>
                  Pin-to-Pin Connection Table ({filteredNetlist.length} of{' '}
                  {docBundle.netlist.length})
                </span>
                {showConnectionTable ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>

              {showConnectionTable && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={wireSearchQuery}
                    onChange={(e) => setWireSearchQuery(e.target.value)}
                    placeholder="Filter pins or parts..."
                    className="text-[11px] px-2 py-1 rounded border border-[#263347] bg-[#121923] text-slate-100 w-44 focus:outline-none focus:border-[#38BDF8]"
                  />
                  <select
                    aria-label="Filter wire signal class"
                    value={wireRoleFilter}
                    onChange={(e) =>
                      setWireRoleFilter(e.target.value as 'all' | WireSemanticRole)
                    }
                    className="text-[11px] px-2 py-1 rounded border border-[#263347] bg-[#121923] text-slate-200"
                  >
                    <option value="all" className="bg-[#0F1622] text-slate-100">All Signal Types</option>
                    <option value="vcc" className="bg-[#0F1622] text-slate-100">Power (VCC)</option>
                    <option value="gnd" className="bg-[#0F1622] text-slate-100">Ground (GND)</option>
                    <option value="comm" className="bg-[#0F1622] text-slate-100">Comm (I2C/SPI/UART)</option>
                    <option value="data" className="bg-[#0F1622] text-slate-100">Analog / Data</option>
                    <option value="signal" className="bg-[#0F1622] text-slate-100">Digital / PWM</option>
                  </select>
                </div>
              )}
            </div>

            {showConnectionTable && (
              <div className="overflow-x-auto max-h-60 overflow-y-auto dark-scrollbar">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="sticky top-0 bg-[#0F1622] border-b border-[#1E293B] text-slate-400 font-semibold">
                    <tr>
                      <th className="py-1.5 px-2.5">Source</th>
                      <th className="py-1.5 px-2.5">Pin</th>
                      <th className="py-1.5 px-2.5">Target</th>
                      <th className="py-1.5 px-2.5">Pin</th>
                      <th className="py-1.5 px-2.5">Signal</th>
                      <th className="py-1.5 px-2.5">Wire Color</th>
                      <th className="py-1.5 px-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredNetlist.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-4 px-3 text-center text-slate-500">
                          No matching wire connections found. Click any two pins on the bench to
                          connect them.
                        </td>
                      </tr>
                    ) : (
                      filteredNetlist.map((row) => {
                        const isSel = selectedWireId === row.wireId;
                        const isFault = faultWireIds.has(row.wireId);
                        return (
                          <tr
                            key={row.wireId}
                            onClick={() => {
                              setSelectedWireId(row.wireId);
                              setSelectedCompId(null);
                              setRightPanelTab('inspector');
                            }}
                            className={`border-b last:border-b-0 border-[#1E293B] cursor-pointer transition-colors ${
                              isFault
                                ? 'bg-red-950/40 hover:bg-red-950/60'
                                : isSel
                                ? 'bg-[#162336]'
                                : 'hover:bg-[#121923]'
                            }`}
                          >
                            <td className="py-1.5 px-2.5 font-medium text-slate-100">
                              {row.fromComponentLabel}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono font-semibold text-[#38BDF8]">
                              {row.fromPinLabel}
                            </td>
                            <td className="py-1.5 px-2.5 font-medium text-slate-100">
                              {row.toComponentLabel}
                            </td>
                            <td className="py-1.5 px-2.5 font-mono font-semibold text-[#38BDF8]">
                              {row.toPinLabel}
                            </td>
                            <td className="py-1.5 px-2.5">
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                                  ROLE_COLOR_CLASSES[
                                    row.semanticRole === 'vcc'
                                      ? 'power'
                                      : row.semanticRole === 'comm'
                                      ? 'i2c'
                                      : row.semanticRole === 'data'
                                      ? 'analog'
                                      : row.semanticRole === 'gnd'
                                      ? 'gnd'
                                      : 'digital'
                                  ] || 'text-slate-300 border-slate-700 bg-slate-800/40'
                                }`}
                              >
                                {row.signalTypeLabel}
                              </span>
                            </td>
                            <td className="py-1.5 px-2.5 font-mono text-slate-300">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="w-2.5 h-2.5 rounded-sm border border-slate-500 inline-block"
                                  style={{ backgroundColor: row.colorHex }}
                                />
                                <span>{row.colorName}</span>
                              </span>
                            </td>
                            <td className="py-1.5 px-2.5 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteWire(row.wireId);
                                }}
                                className="p-1 text-slate-400 hover:text-red-400 rounded"
                                aria-label={`Delete wire ${row.fromComponentLabel}:${row.fromPinLabel}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Live Interactive Simulation */}
      {activeTab === 'simulation' && (
        <StudioSimulationTab
          labState={labState}
          ercReport={ercReport}
          simRunning={simRunning}
          simOutput={simOutput}
          onToggleRun={() => setSimRunning((v) => !v)}
          onStepOnce={() => {
            setSimRunning(false);
            setSimTick((t) => t + 1);
          }}
          onResetSim={() => {
            setSimRunning(false);
            setSimTick(1);
          }}
          onUpdateSensorValue={(compId, value, secondary) => {
            onChangeLabState({
              ...labState,
              components: labState.components.map((c) =>
                c.id === compId
                  ? {
                      ...c,
                      sensorValue: value,
                      ...(typeof secondary === 'number' ? { secondaryValue: secondary } : {}),
                    }
                  : c
              ),
            });
          }}
          onToggleSwitch={(compId) => {
            onChangeLabState({
              ...labState,
              components: labState.components.map((c) =>
                c.id === compId ? { ...c, pressed: !c.pressed } : c
              ),
            });
          }}
          onOpenAiAutoFix={handleOpenAiAutoFix}
        />
      )}

      {/* TAB 3: Engineering Validation & Explain Error + AI Auto Fix */}
      {activeTab === 'validation' && (
        <div className="p-3.5 space-y-3 bg-[#0D131D]" data-testid="cd-validation-panel">
          <div className="p-3 rounded-lg bg-[#121923] border border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                {ercReport.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-red-400" />
                )}
                <span className="text-xs font-semibold text-slate-100">
                  {ercReport.passed
                    ? 'Electrical Rules Check Passed (0 Critical Errors)'
                    : `Detected ${errorIssues.length} Critical Error${
                        errorIssues.length === 1 ? '' : 's'
                      } & ${warningIssues.length} Warning${
                        warningIssues.length === 1 ? '' : 's'
                      }`}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Checks shorts, missing GND/VCC/common-ground, 3.3V/5V mismatches, overcurrent
                drivers, GPIO conflicts, analog/I2C/PWM assignments, and strapping/input-only
                pins.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenAiAutoFix}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Run AI Auto Fix &amp; Before/After Diff</span>
            </button>
          </div>

          {repairVerification && (
            <div
              className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                repairVerification.verified
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                  : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
              }`}
              data-testid="cd-post-repair-verification"
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>
                  {repairVerification.verified
                    ? 'Post-Repair Verification Passed'
                    : 'Verification Incomplete — Additional Checks Needed'}
                </span>
                <span className="font-mono text-[11px] tabular-nums">
                  {repairVerification.ticksSimulated} sim ticks ·{' '}
                  {repairVerification.serialOutputs.length} serial lines
                </span>
              </div>
              <p className="text-[11px]">{repairVerification.summary}</p>
            </div>
          )}

          {ercReport.issues.length === 0 ? (
            <div className="p-6 rounded-lg border border-emerald-500/35 bg-emerald-950/25 text-center space-y-1.5">
              <ShieldCheck className="w-7 h-7 text-emerald-400 mx-auto" />
              <div className="text-xs font-semibold text-slate-100">
                No critical electrical errors or important warnings found
              </div>
              <p className="text-[11px] text-slate-400">
                All connected power rails, common ground paths, GPIO pin assignments, and current
                limits pass deterministic engineering rules.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {ercReport.issues.map((issue) => {
                const exp = issueExplanations[issue.id];
                const isErr = issue.severity === 'error';
                return (
                  <div
                    key={issue.id}
                    className={`p-3 rounded-lg border space-y-2 ${
                      isErr
                        ? 'bg-red-950/35 border-red-500/40'
                        : 'bg-amber-950/30 border-amber-500/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                              isErr
                                ? 'bg-red-600 text-white'
                                : 'bg-amber-600 text-white'
                            }`}
                          >
                            {issue.severity}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-[#070B11] border border-[#263347] text-[10px] font-mono text-slate-300">
                            {issue.category}
                          </span>
                          <span className="text-xs font-semibold text-slate-100">
                            {issue.title}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          {issue.detail}
                        </p>
                        <p className="text-[11px] text-[#38BDF8] font-medium">
                          Recommended Fix: {issue.fixSuggestion}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {issue.componentIds[0] && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCompId(issue.componentIds[0]);
                              setRightPanelTab('inspector');
                              setActiveTab('circuit');
                              setFocusRequestNonce((n) => n + 1);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#141C28] border border-[#263347] text-[11px] font-medium text-slate-200 hover:bg-[#1C2738]"
                          >
                            <Focus className="w-3 h-3 text-[#38BDF8]" />
                            <span>Inspect</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExplainIssue(issue)}
                          disabled={exp?.loading}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#141C28] border border-[#263347] text-[11px] font-medium text-slate-200 hover:bg-[#1C2738]"
                        >
                          {exp?.loading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <HelpCircle className="w-3 h-3 text-[#38BDF8]" />
                          )}
                          <span>Explain Error</span>
                        </button>
                      </div>
                    </div>

                    {exp?.error && (
                      <div className="p-2 rounded bg-[#070B11] border border-red-500/40 text-[11px] text-red-300">
                        {exp.error}
                      </div>
                    )}
                    {exp?.data && (
                      <div className="p-2.5 rounded bg-[#070B11] border border-[#1E293B] text-[11px] space-y-1">
                        <div className="font-semibold text-slate-100">
                          Root Cause Analysis {exp.modelUsed ? `(${exp.modelUsed})` : ''}
                        </div>
                        <p className="text-slate-300">
                          <strong>Issue:</strong> {exp.data.whatIsWrong}
                        </p>
                        <p className="text-slate-300">
                          <strong>Risk:</strong> {exp.data.electricalRisk}
                        </p>
                        <p className="text-emerald-400">
                          <strong>Correction:</strong> {exp.data.howToFix}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Circuit-Matched Firmware Generator */}
      {activeTab === 'firmware' && (
        <StudioFirmwareTab
          project={project.context}
          labState={labState}
          firmwareMeta={firmwareMeta}
          includeRomanUrdu={includeRomanUrdu}
          onToggleRomanUrdu={setIncludeRomanUrdu}
          onUpdateCode={(nextCode, nextBundle) => {
            onChangeLabState({ ...labState, code: nextCode });
            setFirmwareMeta(nextBundle);
          }}
          onPinArtifact={onPinArtifact}
        />
      )}

      {/* TAB 5: Step-by-Step Assembly Guide & Project Cost */}
      {activeTab === 'assembly-cost' && (
        <StudioAssemblyAndCostTab
          projectId={project.id}
          projectContext={project.context}
          labState={labState}
          docBundle={docBundle}
          spec={activeSpec}
          assemblyOverride={assemblyOverride}
          purposeMap={purposeMap}
          inventory={inventory}
          allocations={allocations}
          bomItems={bomItems}
          onInspectIn3D={(ids) => {
            if (ids[0]) setSelectedCompId(ids[0]);
            setRightPanelTab('inspector');
            setActiveTab('circuit');
            setFocusRequestNonce((n) => n + 1);
          }}
          onSyncToBom={
            onSaveBomItems
              ? (summary) => {
                  const bomRecords = buildProjectBomRecordsFromStudioCost(
                    project.id,
                    summary
                  );
                  onSaveBomItems(project.id, bomRecords);
                }
              : undefined
          }
          onOpenVisionScanner={onOpenVisionScanner}
          onPinArtifact={onPinArtifact}
        />
      )}

      {/* AI Auto-Fix + Before/After Diff + Simulation Verification Modal */}
      <VirtualLabRepairModal
        isOpen={repairModalOpen}
        isLoading={repairLoading}
        error={repairError}
        modelUsed={repairModelUsed}
        plan={repairPlan}
        verification={repairVerification}
        canUndo={repairUndoStack.length > 0}
        onClose={() => setRepairModalOpen(false)}
        onToggleRemovalId={handleToggleRemovalCandidate}
        onSelectSubstitution={handleSelectRepairSubstitution}
        onApplyFix={handleApplyRepairFix}
        onUndoRepair={handleUndoRepair}
        onRetry={handleOpenAiAutoFix}
        onUseDeterministicRepair={handleUseDeterministicRepair}
      />
    </section>
  );
};
