import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Bot,
  BookmarkPlus,
  Box,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  Crosshair,
  Download,
  FileCode2,
  Flame,
  Focus,
  Gauge,
  HelpCircle,
  Layers,
  Loader2,
  Maximize2,
  MoreHorizontal,
  MousePointer2,
  PanelLeft,
  RotateCcw,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Wrench,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Project } from '../types/workspace';
import {
  POPOVER_VARIANTS,
  SPRING_PILL,
  TRANSITION_DRAWER,
  TRANSITION_FAST,
  TRANSITION_POPOVER,
} from '../lib/motion';
import {
  COMPONENT_DEF_MAP,
  getPlacedComponentDef,
  getSuggestedWireColor,
  PlacedComponent,
  resolvePinMetadata,
  VIRTUAL_LAB_PRESETS,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualPinDef,
  VirtualWire,
} from '../lib/virtualLabLibrary';
import { streamMentorChat } from '../lib/aiMentorClient';
import {
  CircuitCheckReport,
  CircuitIssue,
  exportCircuitToSvg,
  exportCircuitToTscircuit,
  formatCircuitForAiPrompt,
  parseIntelHex,
  runCircuitDiagnostics,
  SimulationTickOutput,
  stepVirtualSimulation,
} from '../lib/virtualLabEngine';
import {
  computeCircuitThermalProfile,
  formatPowerMw,
  formatThermalSeverityLabel,
  THERMAL_SCALE_STOPS,
} from '../lib/thermalHeatmap';
import {
  classifyWireSemanticRole,
  DEFAULT_WIRE_COLOR_CONFIG,
  resolveConfigurableWireColor,
} from '../lib/circuit3DGenerator';
import { triggerFileDownload } from '../lib/exporter';
import {
  captureVirtualLabLogicFrame,
  LogicAnalyzerSnapshot,
} from '../lib/signalPlotter';
import {
  extractAvailableGpioPins,
  getDefaultTracedPinKeys,
  getSimIntervalMs,
  MAX_LOGIC_FRAMES,
  reconcileTracedPins,
  SimPlaybackSpeed,
  toggleTracedPinKey,
} from '../lib/logicAnalyzer';
import type { SelectedPinRef } from './Circuit3DViewport';
import { MarkdownRenderer } from './MarkdownRenderer';
import { VirtualLabLogicScope } from './VirtualLabLogicScope';
import { VirtualLabPlaybackBar } from './VirtualLabPlaybackBar';
import { VirtualLabQuickAddDrawer } from './VirtualLabQuickAddDrawer';
import { VirtualLabRepairModal } from './VirtualLabRepairModal';
import {
  AppliedSubstitutionRecord,
  AiRepairOverlay,
  buildVerifiedRepairPlan,
  CircuitRepairPlan,
  SimulationVerificationResult,
  verifyCircuitAndSimulation,
} from '../lib/circuitRepairEngine';
import {
  requestAiCircuitRepair,
  requestExplainCircuitError,
} from '../lib/circuitRepairClient';
import { InventoryAllocation, InventoryRecord, ProjectBomRecord } from '../lib/inventoryEngine';

const LazyCircuit3DViewport = lazy(() => import('./Circuit3DViewport'));

interface VirtualLabWorkspaceProps {
  project?: Project;
  labState: VirtualLabWorkspaceState;
  onChangeLabState: (next: VirtualLabWorkspaceState) => void;
  onPinCircuit: (draft: { title: string; kind: 'circuit' | 'firmware' | 'notes'; content: string }) => void;
  onSendToSpecialistChat: (prompt: string) => void;
  inventory?: InventoryRecord[];
  allocations?: InventoryAllocation[];
  bomItems?: ProjectBomRecord[];
  onSubstituteBomAndAllocate?: (applied: AppliedSubstitutionRecord[]) => Promise<void> | void;
}

type InspectorTab = 'sim' | 'guide' | 'erc' | 'scope' | 'code';
type BottomDrawerTab = 'connections' | 'validation' | 'status' | 'logic' | 'serial';

const SEVEN_SEG_MAP: Record<string, [boolean, boolean, boolean, boolean, boolean, boolean, boolean]> = {
  '0': [true, true, true, true, true, true, false],
  '1': [false, true, true, false, false, false, false],
  '2': [true, true, false, true, true, false, true],
  '3': [true, true, true, true, false, false, true],
  '4': [false, true, true, false, false, true, true],
  '5': [true, false, true, true, false, true, true],
  '6': [true, false, true, true, true, true, true],
  '7': [true, true, true, false, false, false, false],
  '8': [true, true, true, true, true, true, true],
  '9': [true, true, true, true, false, true, true],
};

function getPinBadgeColor(pin: VirtualPinDef): string {
  switch (pin.role) {
    case 'power':
      return pin.voltage === 3.3 ? '#f97316' : '#ef4444';
    case 'gnd':
      return '#64748b';
    case 'analog':
      return '#f59e0b';
    case 'i2c':
    case 'spi':
    case 'uart':
      return '#10b981';
    default:
      return '#38bdf8';
  }
}

function snapToGrid(val: number, grid = 20): number {
  return Math.round(val / grid) * grid;
}

function buildOrthogonalWirePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  laneOffset = 0
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 18 || Math.abs(dy) < 18) {
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  }
  const midX = snapToGrid((x1 + x2) / 2 + laneOffset, 4);
  const r = Math.min(10, Math.abs(midX - x1) / 2, Math.abs(x2 - midX) / 2, Math.abs(dy) / 2);
  const sx = midX >= x1 ? 1 : -1;
  const sy = dy >= 0 ? 1 : -1;
  const ex = x2 >= midX ? 1 : -1;
  return [
    `M ${x1} ${y1}`,
    `L ${midX - sx * r} ${y1}`,
    `Q ${midX} ${y1} ${midX} ${y1 + sy * r}`,
    `L ${midX} ${y2 - sy * r}`,
    `Q ${midX} ${y2} ${midX + ex * r} ${y2}`,
    `L ${x2} ${y2}`,
  ].join(' ');
}

const ARDUINO_GUIDE_CARDS: ReadonlyArray<{
  id: string;
  fn: string;
  title: string;
  summary: string;
  snippet: string;
  accent: string;
}> = [
  {
    id: 'pinmode',
    fn: 'pinMode()',
    title: 'Configure pin mode',
    summary: 'Set a digital GPIO pin as OUTPUT, INPUT, or INPUT_PULLUP inside setup().',
    snippet: 'pinMode(13, OUTPUT);\npinMode(2, INPUT_PULLUP);',
    accent: 'text-[#38BDF8] border-[#38BDF8]/30 bg-[#38BDF8]/10',
  },
  {
    id: 'digitalwrite',
    fn: 'digitalWrite()',
    title: 'Drive HIGH or LOW',
    summary: 'Switch LEDs, relays, or motor driver direction pins between 5V/3.3V and 0V.',
    snippet: 'digitalWrite(13, HIGH);\ndelay(500);\ndigitalWrite(13, LOW);',
    accent: 'text-amber-400 border-amber-400/30 bg-amber-400/10',
  },
  {
    id: 'analogread',
    fn: 'analogRead()',
    title: 'Read analog voltage',
    summary: 'Sample sensors (potentiometer, LDR, LM35, moisture) via 10-bit ADC (0–1023).',
    snippet: 'int raw = analogRead(A0);\nSerial.println(raw);',
    accent: 'text-emerald-400 border-emerald-400/30 bg-emerald-400/10',
  },
  {
    id: 'tone',
    fn: 'tone()',
    title: 'Generate audio / PWM',
    summary: 'Play audible frequencies on a piezo buzzer or modulate PWM duty cycle.',
    snippet: 'tone(8, 440, 250);\nanalogWrite(9, 180);',
    accent: 'text-violet-400 border-violet-400/30 bg-violet-400/10',
  },
];

export const VirtualLabWorkspace: React.FC<VirtualLabWorkspaceProps> = ({
  project,
  labState,
  onChangeLabState,
  onPinCircuit,
  onSendToSpecialistChat,
  inventory = [],
  allocations = [],
  bomItems = [],
  onSubstituteBomAndAllocate,
}) => {
  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [selectedPin, setSelectedPin] = useState<SelectedPinRef | null>(null);
  const [wiringFrom, setWiringFrom] = useState<{ componentId: string; pinId: string } | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [draggingComp, setDraggingComp] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [focusRequestNonce, setFocusRequestNonce] = useState(0);
  const [zoomPinRequestNonce, setZoomPinRequestNonce] = useState(0);
  const [fitAllRequestNonce, setFitAllRequestNonce] = useState(0);

  const [isSimRunning, setIsSimRunning] = useState(false);
  const [simTick, setSimTick] = useState(0);
  const [simSpeed, setSimSpeed] = useState<SimPlaybackSpeed>(1);
  const [serialLogHistory, setSerialLogHistory] = useState<string[]>([]);
  const [logicFrames, setLogicFrames] = useState<LogicAnalyzerSnapshot[]>([]);
  const [scopePaused, setScopePaused] = useState(false);
  const [is3dBench, setIs3dBench] = useState(true);
  const [heatmapEnabled, setHeatmapEnabled] = useState(false);
  const [showQuickAddDrawer, setShowQuickAddDrawer] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [draggingCatalogType, setDraggingCatalogType] = useState<VirtualComponentType | null>(null);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);
  const [bottomDrawerOpen, setBottomDrawerOpen] = useState(false);
  const [bottomDrawerTab, setBottomDrawerTab] = useState<BottomDrawerTab>('connections');
  const [labMenuOpen, setLabMenuOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('sim');
  const [activeGuideId, setActiveGuideId] = useState<string>('pinmode');
  const [ercCheckedExplicitly, setErcCheckedExplicitly] = useState(false);
  const [zoom2d, setZoom2d] = useState<number>(1);
  const [pan2d, setPan2d] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [aiChecking, setAiChecking] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<string>('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [hexStatusMsg, setHexStatusMsg] = useState<string | null>(null);

  const [repairUndoStack, setRepairUndoStack] = useState<VirtualLabWorkspaceState[]>([]);
  const [repairModalOpen, setRepairModalOpen] = useState(false);
  const [repairLoading, setRepairLoading] = useState(false);
  const [repairError, setRepairError] = useState<string | null>(null);
  const [repairModelUsed, setRepairModelUsed] = useState<string | null>(null);
  const [repairOverlay, setRepairOverlay] = useState<AiRepairOverlay | null>(null);
  const [repairPlan, setRepairPlan] = useState<CircuitRepairPlan | null>(null);
  const [repairVerification, setRepairVerification] = useState<SimulationVerificationResult | null>(null);
  const [verifiedCircuitFingerprint, setVerifiedCircuitFingerprint] = useState<string | null>(null);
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

  const svgRef = useRef<SVGSVGElement | null>(null);
  const hexInputRef = useRef<HTMLInputElement | null>(null);
  const labStateRef = useRef(labState);
  labStateRef.current = labState;
  const scopePausedRef = useRef(scopePaused);
  scopePausedRef.current = scopePaused;

  const ercReport: CircuitCheckReport = useMemo(
    () => runCircuitDiagnostics(labState.components, labState.wires, labState.code),
    [labState.components, labState.wires, labState.code]
  );

  const simOutput: SimulationTickOutput = useMemo(
    () => stepVirtualSimulation(labState, Math.max(1, simTick)),
    [labState, simTick]
  );

  const thermalReport = useMemo(
    () =>
      computeCircuitThermalProfile({
        components: labState.components,
        wires: labState.wires,
        ercReport,
        simOutput,
        isSimRunning,
      }),
    [labState.components, labState.wires, ercReport, simOutput, isSimRunning]
  );

  const faultComponentIds = useMemo(
    () => new Set(ercReport.issues.filter((i) => i.severity === 'error').flatMap((i) => i.componentIds)),
    [ercReport]
  );
  const faultWireIds = useMemo(
    () => new Set(ercReport.issues.filter((i) => i.severity === 'error').flatMap((i) => i.wireIds)),
    [ercReport]
  );

  const availableGpioPins = useMemo(
    () => extractAvailableGpioPins(labState.components, labState.wires),
    [labState.components, labState.wires]
  );

  const [tracedPinKeys, setTracedPinKeys] = useState<string[]>(() =>
    getDefaultTracedPinKeys(extractAvailableGpioPins(labState.components, labState.wires))
  );
  const prevPresetIdRef = useRef(labState.presetId);

  useEffect(() => {
    const presetChanged = prevPresetIdRef.current !== labState.presetId;
    prevPresetIdRef.current = labState.presetId;
    setTracedPinKeys((prev) => reconcileTracedPins(prev, availableGpioPins, presetChanged));
  }, [labState.presetId, availableGpioPins]);

  useEffect(() => {
    if (!isSimRunning) return;
    const intervalMs = getSimIntervalMs(simSpeed);
    const timer = window.setInterval(() => {
      setSimTick((prev) => {
        const nextTick = prev + 1;
        const out = stepVirtualSimulation(labStateRef.current, nextTick);
        if (out.serialLogs.length > 0) {
          setSerialLogHistory((logs) => [...logs.slice(-60), ...out.serialLogs]);
        }
        if (!scopePausedRef.current) {
          const snap = captureVirtualLabLogicFrame(nextTick, out.pinTelemetry, out.totalDrawMa);
          setLogicFrames((frames) => [...frames.slice(-(MAX_LOGIC_FRAMES - 1)), snap]);
        }
        return nextTick;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isSimRunning, simSpeed]);

  const toCanvasCoords = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 200, y: 200 };
    const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    if (ctm && typeof DOMPoint !== 'undefined') {
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return {
        x: Math.max(-40, Math.min(1080, pt.x)),
        y: Math.max(-40, Math.min(600, pt.y)),
      };
    }
    const rect = svg.getBoundingClientRect();
    const scaleX = 1040 / Math.max(1, rect.width);
    const scaleY = 560 / Math.max(1, rect.height);
    return {
      x: Math.max(0, Math.min(1040, (clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(560, (clientY - rect.top) * scaleY)),
    };
  }, []);

  const handleFit2DView = useCallback(() => {
    if (labState.components.length === 0) {
      setZoom2d(1);
      setPan2d({ x: 0, y: 0 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of labState.components) {
      const def = getPlacedComponentDef(c);
      const w = def?.width ?? 120;
      const h = def?.height ?? 80;
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x + w);
      maxY = Math.max(maxY, c.y + h);
    }
    const spanW = Math.max(240, maxX - minX + 120);
    const spanH = Math.max(180, maxY - minY + 120);
    const nextZoom = Math.max(0.65, Math.min(1.5, Math.min(1040 / spanW, 560 / spanH)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setZoom2d(Number(nextZoom.toFixed(2)));
    setPan2d({
      x: cx - 520,
      y: cy - 280,
    });
  }, [labState.components]);

  const viewBox2D = useMemo(() => {
    const vbW = 1040 / zoom2d;
    const vbH = 560 / zoom2d;
    const vbX = 520 + pan2d.x - vbW / 2;
    const vbY = 280 + pan2d.y - vbH / 2;
    return `${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`;
  }, [zoom2d, pan2d]);

  const handleLoadPreset = (presetId: string) => {
    const preset = VIRTUAL_LAB_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setIsSimRunning(false);
    setSimTick(0);
    setSerialLogHistory([]);
    setLogicFrames([]);
    setScopePaused(false);
    setWiringFrom(null);
    setSelectedCompId(null);
    setSelectedWireId(null);
    setSelectedPin(null);
    setAiAnalysis('');
    setAiError(null);
    setHexStatusMsg(null);
    setRepairUndoStack([]);
    setRepairPlan(null);
    setRepairOverlay(null);
    setRepairVerification(null);
    setVerifiedCircuitFingerprint(null);
    setIssueExplanations({});
    setZoom2d(1);
    setPan2d({ x: 0, y: 0 });
    onChangeLabState(JSON.parse(JSON.stringify(preset.state)) as VirtualLabWorkspaceState);
  };

  const handleAddComponent = (type: VirtualComponentType, dropX?: number, dropY?: number) => {
    const def = COMPONENT_DEF_MAP[type];
    if (!def) return;
    const count = labState.components.filter((c) => c.type === type).length + 1;
    const x = snapToGrid(
      dropX !== undefined ? Math.max(20, Math.min(860, dropX - def.width / 2)) : 120 + ((count * 40) % 520)
    );
    const y = snapToGrid(
      dropY !== undefined ? Math.max(20, Math.min(440, dropY - def.height / 2)) : 80 + ((count * 35) % 280)
    );
    const newComp: PlacedComponent = {
      id: `${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      type,
      label: count === 1 ? def.shortLabel : `${def.shortLabel} #${count}`,
      x,
      y,
      color: type === 'led' ? '#ef4444' : undefined,
      sensorValue: def.hasSlider?.defaultValue,
      secondaryValue: def.hasSecondarySlider?.defaultValue,
      pressed: false,
    };
    onChangeLabState({
      ...labState,
      components: [...labState.components, newComp],
    });
    setSelectedCompId(newComp.id);
    setSelectedWireId(null);
  };

  const handleDeleteSelected = () => {
    if (selectedWireId) {
      onChangeLabState({
        ...labState,
        wires: labState.wires.filter((w) => w.id !== selectedWireId),
      });
      setSelectedWireId(null);
      return;
    }
    if (selectedCompId) {
      onChangeLabState({
        ...labState,
        components: labState.components.filter((c) => c.id !== selectedCompId),
        wires: labState.wires.filter(
          (w) => w.fromComponentId !== selectedCompId && w.toComponentId !== selectedCompId
        ),
      });
      setSelectedCompId(null);
    }
  };

  const handleConnectPinById = (componentId: string, pinId: string) => {
    const comp = labState.components.find((c) => c.id === componentId);
    const pin = comp
      ? getPlacedComponentDef(comp).pins.find((p) => p.id === pinId)
      : undefined;
    if (!pin) return;

    setSelectedWireId(null);

    if (!wiringFrom) {
      setWiringFrom({ componentId, pinId: pin.id });
      return;
    }

    if (wiringFrom.componentId === componentId && wiringFrom.pinId === pin.id) {
      setWiringFrom(null);
      return;
    }

    if (wiringFrom.componentId === componentId) {
      setWiringFrom({ componentId, pinId: pin.id });
      return;
    }

    const fromComp = labState.components.find((c) => c.id === wiringFrom.componentId);
    const fromPin = fromComp
      ? getPlacedComponentDef(fromComp).pins.find((p) => p.id === wiringFrom.pinId)
      : undefined;

    const duplicate = labState.wires.some(
      (w) =>
        (w.fromComponentId === wiringFrom.componentId &&
          w.fromPinId === wiringFrom.pinId &&
          w.toComponentId === componentId &&
          w.toPinId === pin.id) ||
        (w.toComponentId === wiringFrom.componentId &&
          w.toPinId === wiringFrom.pinId &&
          w.fromComponentId === componentId &&
          w.fromPinId === pin.id)
    );

    if (!duplicate && fromPin) {
      const wireColor = getSuggestedWireColor(
        fromPin.role,
        pin.role,
        fromPin.voltage,
        pin.voltage
      );
      const newWire: VirtualWire = {
        id: `wire-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        fromComponentId: wiringFrom.componentId,
        fromPinId: wiringFrom.pinId,
        toComponentId: componentId,
        toPinId: pin.id,
        color: wireColor,
      };
      onChangeLabState({
        ...labState,
        wires: [...labState.wires, newWire],
      });
    }
    setWiringFrom(null);
    setPointerPos(null);
  };

  const handlePinClick = (e: React.MouseEvent, componentId: string, pin: VirtualPinDef) => {
    e.stopPropagation();
    handleConnectPinById(componentId, pin.id);
  };

  const handleToggleSimulation = () => {
    if (isSimRunning) {
      setIsSimRunning(false);
    } else {
      setSimTick((t) => {
        const next = t + 1;
        const firstOut = stepVirtualSimulation(labState, next);
        if (firstOut.serialLogs.length > 0) {
          setSerialLogHistory((logs) => [...logs.slice(-40), ...firstOut.serialLogs]);
        }
        if (!scopePausedRef.current) {
          const snap = captureVirtualLabLogicFrame(next, firstOut.pinTelemetry, firstOut.totalDrawMa);
          setLogicFrames((frames) => [...frames.slice(-(MAX_LOGIC_FRAMES - 1)), snap]);
        }
        return next;
      });
      setIsSimRunning(true);
    }
  };

  const handleStepOnce = () => {
    setIsSimRunning(false);
    setSimTick((t) => {
      const next = t + 1;
      const out = stepVirtualSimulation(labState, next);
      if (out.serialLogs.length > 0) {
        setSerialLogHistory((logs) => [...logs.slice(-40), ...out.serialLogs]);
      }
      if (!scopePausedRef.current) {
        const snap = captureVirtualLabLogicFrame(next, out.pinTelemetry, out.totalDrawMa);
        setLogicFrames((frames) => [...frames.slice(-(MAX_LOGIC_FRAMES - 1)), snap]);
      }
      return next;
    });
  };

  const handleResetSim = () => {
    setIsSimRunning(false);
    setSimTick(0);
    setSerialLogHistory([]);
    setLogicFrames([]);
    setScopePaused(false);
  };

  const handleToggleTracedPin = useCallback(
    (pinKey: string) => {
      setTracedPinKeys((prev) => toggleTracedPinKey(prev, pinKey, availableGpioPins));
    },
    [availableGpioPins]
  );

  const handleSelectPresetPins = useCallback(
    (mode: 'wired' | 'all' | 'none') => {
      if (mode === 'none') {
        setTracedPinKeys([]);
      } else if (mode === 'wired') {
        setTracedPinKeys(availableGpioPins.filter((p) => p.wired).map((p) => p.pinKey));
      } else {
        setTracedPinKeys(availableGpioPins.map((p) => p.pinKey));
      }
    },
    [availableGpioPins]
  );

  const handleUpdateSensorValue = (compId: string, field: 'sensorValue' | 'secondaryValue', value: number) => {
    onChangeLabState({
      ...labState,
      components: labState.components.map((c) =>
        c.id === compId ? { ...c, [field]: value } : c
      ),
    });
  };

  const handleToggleComponentPress = (compId: string) => {
    onChangeLabState({
      ...labState,
      components: labState.components.map((c) =>
        c.id === compId ? { ...c, pressed: !c.pressed } : c
      ),
    });
  };

  const handleAutoFixIssue = (issue: CircuitIssue) => {
    const action = issue.autoFixAction;
    if (!action) return;

    if (action.type === 'connect-ground') {
      const target = labState.components.find((c) => c.id === action.targetComponentId);
      const mcu = labState.components.find((c) => getPlacedComponentDef(c).category === 'mcu');
      if (!target || !mcu) return;
      const targetGnd = getPlacedComponentDef(target).pins.find((p) => p.role === 'gnd');
      const mcuGnd = getPlacedComponentDef(mcu).pins.find((p) => p.role === 'gnd');
      if (!targetGnd || !mcuGnd) return;
      onChangeLabState({
        ...labState,
        wires: [
          ...labState.wires,
          {
            id: `wire-fix-${Date.now()}`,
            fromComponentId: mcu.id,
            fromPinId: mcuGnd.id,
            toComponentId: target.id,
            toPinId: targetGnd.id,
            color: '#1e293b',
            label: 'GND',
          },
        ],
      });
    } else if (action.type === 'insert-led-resistor') {
      const led = labState.components.find((c) => c.id === action.targetComponentId);
      if (!led) return;
      const anodeWire = labState.wires.find(
        (w) =>
          (w.fromComponentId === led.id && w.fromPinId === 'A') ||
          (w.toComponentId === led.id && w.toPinId === 'A')
      );
      if (!anodeWire) return;
      const sourceCompId =
        anodeWire.fromComponentId === led.id ? anodeWire.toComponentId : anodeWire.fromComponentId;
      const sourcePinId =
        anodeWire.fromComponentId === led.id ? anodeWire.toPinId : anodeWire.fromPinId;

      const resistorId = `res220-fix-${Date.now().toString(36)}`;
      const resistorComp: PlacedComponent = {
        id: resistorId,
        type: 'resistor-220',
        label: 'R_LED 220Ω',
        x: snapToGrid(Math.max(20, led.x - 130)),
        y: snapToGrid(led.y + 10),
      };
      onChangeLabState({
        ...labState,
        components: [...labState.components, resistorComp],
        wires: [
          ...labState.wires.filter((w) => w.id !== anodeWire.id),
          {
            id: `w-r1-${Date.now()}`,
            fromComponentId: sourceCompId,
            fromPinId: sourcePinId,
            toComponentId: resistorId,
            toPinId: 'P1',
            color: '#0284c7',
          },
          {
            id: `w-r2-${Date.now() + 1}`,
            fromComponentId: resistorId,
            fromPinId: 'P2',
            toComponentId: led.id,
            toPinId: 'A',
            color: '#0284c7',
          },
        ],
      });
    }
  };

  const handleRunAiCircuitCheck = async () => {
    if (aiChecking) return;
    setInspectorTab('erc');
    setErcCheckedExplicitly(true);
    setAiChecking(true);
    setAiError(null);
    setAiAnalysis('');

    const prompt = formatCircuitForAiPrompt(labState, ercReport);

    try {
      await streamMentorChat({
        systemPrompt:
          'You are an embedded hardware ERC & Virtual Lab Circuit Assistant. Inspect the virtual wiring netlist, voltage rails (3.3V vs 5V), current limits, and firmware code. Output concise Markdown: 1) Verdict, 2) Faults & Why They Matter, 3) Exact Pin-by-Pin Fix Steps.',
        messages: [{ role: 'user', content: prompt }],
        projectId: project?.id || 'virtual-lab',
        sectionId: 'circuit-design',
        projectContext: project?.context,
        pinnedArtifacts: project?.pinnedArtifacts || [],
        virtualLabState: labState,
        enableTools: false,
        onText: (_chunk, accumulated) => {
          setAiAnalysis(accumulated);
        },
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI Circuit Assistant.');
    } finally {
      setAiChecking(false);
    }
  };

  const currentCircuitFingerprint = useMemo(
    () =>
      JSON.stringify({
        c: labState.components.map((c) => [c.id, c.type, c.label]),
        w: labState.wires.map((w) => [w.fromComponentId, w.fromPinId, w.toComponentId, w.toPinId]),
        code: labState.code,
      }),
    [labState.components, labState.wires, labState.code]
  );

  const isCircuitSimulationVerified =
    Boolean(repairVerification?.verified) &&
    ercReport.passed &&
    verifiedCircuitFingerprint === currentCircuitFingerprint;

  const [approvedRepairSubs, setApprovedRepairSubs] = useState<Record<string, string>>({});

  const inventoryRepairCtx = useMemo(
    () => ({
      projectId: project?.id,
      inventory,
      allocations,
      bomItems,
      approvedSubstitutions: approvedRepairSubs,
    }),
    [project?.id, inventory, allocations, bomItems, approvedRepairSubs]
  );

  const handleOpenAiAutoFix = async () => {
    setRepairModalOpen(true);
    setRepairLoading(true);
    setRepairError(null);
    setRepairVerification(null);

    try {
      const res = await requestAiCircuitRepair({
        labState,
        projectContext: project?.context,
      });
      setRepairOverlay(res.aiOverlay);
      const mergedPlan = buildVerifiedRepairPlan({
        state: labState,
        projectContext: project?.context,
        aiOverlay: res.aiOverlay,
        inventoryContext: inventoryRepairCtx,
      });
      setRepairPlan(mergedPlan);
      setRepairModelUsed(res.modelUsed);
    } catch (err) {
      setRepairError(
        err instanceof Error ? err.message : 'Unable to run AI circuit diagnosis and auto-fix.'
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
      projectContext: project?.context,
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

    const updatedPlan = buildVerifiedRepairPlan({
      state: repairPlan.beforeState,
      projectContext: project?.context,
      selectedRemovalIds: nextIds,
      aiOverlay: repairOverlay || undefined,
      inventoryContext: inventoryRepairCtx,
    });
    setRepairPlan(updatedPlan);
    setRepairVerification(null);
  };

  const handleSelectRepairSubstitution = (proposalKey: string, inventoryItemId: string | undefined) => {
    if (!repairPlan) return;
    const nextSubs = { ...approvedRepairSubs };
    if (inventoryItemId) {
      nextSubs[proposalKey] = inventoryItemId;
    } else {
      delete nextSubs[proposalKey];
    }
    setApprovedRepairSubs(nextSubs);

    const updatedPlan = buildVerifiedRepairPlan({
      state: repairPlan.beforeState,
      projectContext: project?.context,
      selectedRemovalIds: repairPlan.selectedRemovalIds,
      aiOverlay: repairOverlay || undefined,
      inventoryContext: {
        projectId: project?.id,
        inventory,
        allocations,
        bomItems,
        approvedSubstitutions: nextSubs,
      },
    });
    setRepairPlan(updatedPlan);
    setRepairVerification(null);
  };

  const handleApplyRepairFix = () => {
    if (!repairPlan) return;
    const snapshot = JSON.parse(JSON.stringify(labState)) as VirtualLabWorkspaceState;
    setRepairUndoStack((prev) => [...prev.slice(-9), snapshot]);

    const appliedState = JSON.parse(JSON.stringify(repairPlan.afterState)) as VirtualLabWorkspaceState;
    onChangeLabState(appliedState);

    if (repairPlan.appliedSubstitutions && repairPlan.appliedSubstitutions.length > 0 && onSubstituteBomAndAllocate) {
      void onSubstituteBomAndAllocate(repairPlan.appliedSubstitutions);
    }

    const ver = verifyCircuitAndSimulation(appliedState, project?.context, 16);
    setRepairVerification(ver);
    setSimTick(ver.ticksSimulated);
    if (ver.serialOutputs.length > 0) {
      setSerialLogHistory((prev) => [...prev.slice(-30), ...ver.serialOutputs]);
    }
    if (ver.logicFrames.length > 0) {
      setLogicFrames(ver.logicFrames);
    }

    const appliedFp = JSON.stringify({
      c: appliedState.components.map((c) => [c.id, c.type, c.label]),
      w: appliedState.wires.map((w) => [w.fromComponentId, w.fromPinId, w.toComponentId, w.toPinId]),
      code: appliedState.code,
    });
    setVerifiedCircuitFingerprint(ver.verified ? appliedFp : null);
    setErcCheckedExplicitly(true);
    setInspectorTab('erc');
  };

  const handleUndoRepair = () => {
    if (repairUndoStack.length === 0) return;
    const previous = repairUndoStack[repairUndoStack.length - 1];
    setRepairUndoStack((prev) => prev.slice(0, -1));
    setRepairVerification(null);
    setVerifiedCircuitFingerprint(null);
    setRepairPlan(null);
    setRepairModalOpen(false);
    setIsSimRunning(false);
    setSimTick(0);
    setSerialLogHistory([]);
    setLogicFrames([]);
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
        projectContext: project?.context,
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

  const handleUploadCodeOrHex = async (file: File) => {
    const text = await file.text();
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.hex')) {
      const parsed = parseIntelHex(text, file.name);
      setHexStatusMsg(parsed.summary);
      onChangeLabState({
        ...labState,
        hexMeta: {
          filename: file.name,
          byteCount: parsed.byteCount,
          recordCount: parsed.recordCount,
          validChecksum: parsed.valid,
        },
        code: `${labState.code}\n// Loaded HEX image: ${file.name} (${parsed.byteCount} bytes, ${parsed.valid ? 'checksum OK' : 'checksum error'})`,
      });
    } else {
      setHexStatusMsg(`Loaded ${file.name} (${text.length} chars) into Code-to-Simulation editor.`);
      onChangeLabState({
        ...labState,
        hexMeta: null,
        code: text,
      });
    }
  };

  const interactiveSensors = useMemo(
    () =>
      labState.components.filter((c) => {
        const def = getPlacedComponentDef(c);
        return Boolean(def?.hasSlider || def?.hasToggleAction);
      }),
    [labState.components]
  );

  const compMap = useMemo(
    () => new Map(labState.components.map((c) => [c.id, c])),
    [labState.components]
  );

  const errorCount = ercReport.issues.filter((i) => i.severity === 'error').length;
  const warningCount = ercReport.issues.filter((i) => i.severity === 'warning').length;
  const activeMcuComp = useMemo(
    () => labState.components.find((c) => getPlacedComponentDef(c).category === 'mcu'),
    [labState.components]
  );
  const activeMcuDef = activeMcuComp ? getPlacedComponentDef(activeMcuComp) : undefined;
  const latestSerialLine =
    serialLogHistory[serialLogHistory.length - 1] || simOutput.serialLogs[0] || '';

  return (
    <div
      className="flex-1 flex flex-col min-h-0 bg-[#090E1A] text-slate-100"
      data-testid="virtual-lab-workspace"
    >
      {/* Top Dark CAD Engineering Header Bar */}
      <div className="shrink-0 px-2.5 sm:px-3 py-1.5 bg-[#0B111E] border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-1.5 relative z-20">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowQuickAddDrawer((v) => !v)}
            aria-expanded={showQuickAddDrawer}
            data-testid="virtual-lab-quick-add-btn"
            className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showQuickAddDrawer
                ? 'bg-[#087EBA]/20 text-[#38BDF8] border-[#38BDF8]/40'
                : 'bg-[#111827] text-slate-300 border-[#1E293B] hover:bg-[#162033] hover:text-white'
            }`}
            title={showQuickAddDrawer ? 'Hide Components catalog' : 'Show Components catalog'}
          >
            <PanelLeft className="w-3.5 h-3.5" />
            <span>Components</span>
          </button>

          <label htmlFor="virtual-lab-preset" className="sr-only">
            Lab Circuit
          </label>
          <select
            id="virtual-lab-preset"
            value={labState.presetId}
            onChange={(e) => handleLoadPreset(e.target.value)}
            className="px-2 py-1 text-xs font-medium text-slate-100 bg-[#111827] border border-[#1E293B] rounded-md focus:outline-none focus:border-[#38BDF8] max-w-[235px]"
          >
            {!VIRTUAL_LAB_PRESETS.some((p) => p.id === labState.presetId) && (
              <option value={labState.presetId}>
                Project 3D Circuit ({project?.context.name || 'Generated'})
              </option>
            )}
            {VIRTUAL_LAB_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
          <button
            type="button"
            onClick={() => setHeatmapEnabled((v) => !v)}
            aria-pressed={heatmapEnabled}
            data-testid="virtual-lab-heatmap-toggle"
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              heatmapEnabled
                ? 'bg-[#EA580C] text-white border-[#F97316]'
                : 'bg-[#111827] text-slate-300 border-[#1E293B] hover:bg-[#162033] hover:text-orange-300 hover:border-orange-500/40'
            }`}
            title="Toggle thermal power dissipation heatmap overlay"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Heatmap</span>
            {heatmapEnabled && (
              <span className="font-mono text-[11px] tabular-nums opacity-95">
                {Math.round(thermalReport.peakTempC)}°C
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setErcCheckedExplicitly(true);
              setInspectorTab('erc');
            }}
            data-testid="virtual-lab-erc-btn"
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              errorCount > 0
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/40 hover:bg-rose-500/25'
                : warningCount > 0
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>
              Checks ({errorCount} err · {warningCount} warn)
            </span>
          </button>

          <button
            type="button"
            onClick={handleRunAiCircuitCheck}
            disabled={aiChecking}
            data-testid="virtual-lab-ai-check-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#087EBA] hover:bg-[#0B8ED1] border border-[#38BDF8]/40 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {aiChecking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>AI Check</span>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenAiAutoFix()}
            disabled={repairLoading}
            data-testid="virtual-lab-ai-autofix-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/45 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
            title="Inspect netlist, diagnose faults, preview Before/After fix, and verify simulation"
          >
            {repairLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wrench className="w-3.5 h-3.5" />
            )}
            <span>AI Auto Fix</span>
          </button>

          {repairUndoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndoRepair}
              data-testid="virtual-lab-undo-repair-btn"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 rounded-md transition-colors whitespace-nowrap shrink-0"
              title="Restore circuit state prior to last AI Auto Fix"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Undo Repair</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setInspectorTab('code')}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              inspectorTab === 'code'
                ? 'bg-[#087EBA]/20 text-[#38BDF8] border-[#38BDF8]/45'
                : 'bg-[#111827] text-slate-200 border-[#1E293B] hover:bg-[#162033]'
            }`}
            title="Open Arduino Code Editor"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Code</span>
          </button>

          {(selectedCompId || selectedWireId) && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setLabMenuOpen((v) => !v)}
              aria-expanded={labMenuOpen}
              aria-label="Circuit save and export options"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-300 hover:text-white bg-[#111827] hover:bg-[#162033] border border-[#1E293B] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Save</span>
            </button>

            <AnimatePresence>
              {labMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setLabMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <motion.div
                    initial={POPOVER_VARIANTS.initial}
                    animate={POPOVER_VARIANTS.animate}
                    exit={POPOVER_VARIANTS.exit}
                    transition={TRANSITION_POPOVER}
                    style={{ transformOrigin: 'top right' }}
                    className="absolute right-0 mt-1.5 w-48 rounded-xl bg-[#0F172A] border border-[#1E293B] shadow-2xl py-1.5 z-40 text-xs text-slate-200"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setLabMenuOpen(false);
                        const tscircuitCode = exportCircuitToTscircuit(
                          labState.components,
                          labState.wires,
                          project?.context.name || 'VirtualLabBoard'
                        );
                        onPinCircuit({
                          title: `${project?.context.name || 'Virtual Lab'} — Validated Circuit`,
                          kind: 'circuit',
                          content: `\`\`\`tscircuit\n${tscircuitCode}\n\`\`\`\n\n- Components: ${labState.components.length}\n- Wires: ${labState.wires.length}\n- Estimated Current: ${ercReport.estimatedCurrentMa} mA`,
                        });
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#1E293B] flex items-center gap-2 text-[#38BDF8] font-medium"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>Pin Circuit to Project</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLabMenuOpen(false);
                        const svg = exportCircuitToSvg(
                          labState.components,
                          labState.wires,
                          project?.context.name || 'RoboMentor.Ai Virtual Lab'
                        );
                        triggerFileDownload('virtual-lab-circuit.svg', svg, 'image/svg+xml;charset=utf-8');
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#1E293B] flex items-center gap-2"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-400" />
                      <span>Download SVG</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLabMenuOpen(false);
                        triggerFileDownload('virtual-lab-sketch.ino', labState.code, 'text/plain;charset=utf-8');
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#1E293B] flex items-center gap-2"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>Download .ino Sketch</span>
                    </button>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Main 3-Zone Virtual Lab Workbench */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
        {/* Zone 1: Quick Add Component Catalog Drawer */}
        <AnimatePresence initial={false}>
          {showQuickAddDrawer && (
            <motion.div
              key="quick-add-drawer-wrap"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={TRANSITION_DRAWER}
              className="flex shrink-0"
            >
              <VirtualLabQuickAddDrawer
                onAddComponent={(type) => handleAddComponent(type)}
                onDragStateChange={setDraggingCatalogType}
                onClose={() => setShowQuickAddDrawer(false)}
                activeMcuLabel={activeMcuDef?.shortLabel}
                activeMcuSpecs={
                  activeMcuDef
                    ? `${activeMcuDef.operatingVoltage}V · ${activeMcuDef.pins.length}p`
                    : undefined
                }
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Zone 2: Drag-and-Drop 3D/2D Circuit Canvas */}
        <section
          className="flex-1 flex flex-col min-w-0 min-h-[360px] relative bg-[#090E1A] overflow-hidden"
          aria-label="Virtual Circuit Canvas"
        >
          {/* Workbench Bar + 2D / 3D Switch */}
          <div className="px-3 py-1 bg-[#0B111E] border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-bold tracking-wider uppercase text-slate-200">
                <Crosshair className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Workbench</span>
              </span>
              <span className="h-3 w-px bg-[#1E293B]" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isSimRunning ? 'bg-emerald-400' : 'bg-[#38BDF8]'
                  }`}
                />
                <span>{isSimRunning ? `Running · ${simSpeed}x` : activeMcuDef?.shortLabel || 'Design'}</span>
              </span>
              <span className="text-slate-400">
                {labState.components.length} parts · {labState.wires.length} wires · {ercReport.estimatedCurrentMa}/{ercReport.maxRailCurrentMa} mA
              </span>
              {heatmapEnabled && (
                <span className="text-orange-400 font-semibold">
                  {formatPowerMw(thermalReport.totalPowerMw)} · Peak {Math.round(thermalReport.peakTempC)}°C
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {wiringFrom && (
                <span className="text-[11px] font-medium text-[#38BDF8]">
                  Click destination pin to connect wire
                </span>
              )}
              <div
                className="inline-flex items-center p-0.5 bg-[#111827] border border-[#1E293B] rounded-md"
                role="tablist"
                aria-label="Virtual Lab perspective"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!is3dBench}
                  onClick={() => setIs3dBench(false)}
                  data-testid="virtual-lab-2d-btn"
                  className={`relative px-2.5 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    !is3dBench ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {!is3dBench && (
                    <motion.span
                      layoutId="lab-perspective-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded bg-[#087EBA]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">2D Flat</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={is3dBench}
                  onClick={() => setIs3dBench(true)}
                  data-testid="virtual-lab-3d-btn"
                  className={`relative inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    is3dBench ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {is3dBench && (
                    <motion.span
                      layoutId="lab-perspective-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded bg-[#087EBA]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <Box className="w-3 h-3" />
                    <span>3D Bench</span>
                  </span>
                </button>
              </div>
            </div>
          </div>

          <div
            className={`relative flex-1 flex ${
              is3dBench ? 'p-0' : 'overflow-hidden p-0 items-center justify-center bg-[#090E1A]'
            }`}
            data-testid="virtual-lab-drop-zone"
            onDragOver={(e) => {
              e.preventDefault();
              if (!isDragOverCanvas) setIsDragOverCanvas(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDragOverCanvas(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOverCanvas(false);
              const rawType = (e.dataTransfer.getData('application/benchforge-component') ||
                e.dataTransfer.getData('text/plain') ||
                draggingCatalogType ||
                '') as VirtualComponentType;
              setDraggingCatalogType(null);
              if (!rawType || !COMPONENT_DEF_MAP[rawType]) return;
              if (is3dBench) {
                handleAddComponent(rawType);
              } else {
                const pos = toCanvasCoords(e.clientX, e.clientY);
                handleAddComponent(rawType, pos.x, pos.y);
              }
            }}
          >
            {(draggingCatalogType || isDragOverCanvas) && (
              <div
                className={`pointer-events-none absolute inset-3 z-20 rounded-xl border-2 border-dashed flex items-end justify-center p-4 transition-colors ${
                  isDragOverCanvas
                    ? 'border-[#38BDF8] bg-[#087EBA]/15'
                    : 'border-[#38BDF8]/45 bg-transparent'
                }`}
              >
                <div className="px-3 py-1.5 rounded-lg bg-[#0F172A] border border-[#38BDF8]/40 text-white text-xs font-medium shadow-lg">
                  {draggingCatalogType && COMPONENT_DEF_MAP[draggingCatalogType]
                    ? `Drop ${COMPONENT_DEF_MAP[draggingCatalogType].shortLabel} onto workbench`
                    : 'Drop component onto workbench'}
                </div>
              </div>
            )}

            {is3dBench ? (
              <Suspense
                fallback={
                  <div className="w-full h-full min-h-[400px] bg-[#090E1A] flex items-center justify-center text-xs font-mono text-[#38BDF8] gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Initializing 3D Electronics Bench...</span>
                  </div>
                }
              >
                <LazyCircuit3DViewport
                  labState={labState}
                  simOutput={simOutput}
                  isSimRunning={isSimRunning}
                  interactiveMode
                  borderless
                  heatmapEnabled={heatmapEnabled}
                  thermalReport={thermalReport}
                  selectedCompId={selectedCompId}
                  selectedWireId={selectedWireId}
                  selectedPin={selectedPin}
                  wiringFrom={wiringFrom}
                  faultComponentIds={faultComponentIds}
                  faultWireIds={faultWireIds}
                  heightClassName="h-full min-h-[280px] lg:min-h-[420px]"
                  focusRequestNonce={focusRequestNonce}
                  zoomPinRequestNonce={zoomPinRequestNonce}
                  fitAllRequestNonce={fitAllRequestNonce}
                  onSelectComponent={(id) => {
                    setSelectedCompId(id);
                    if (id) setSelectedWireId(null);
                  }}
                  onSelectWire={(id) => {
                    setSelectedWireId(id);
                    if (id) {
                      setSelectedCompId(null);
                      setSelectedPin(null);
                    }
                  }}
                  onSelectPin={(pin) => {
                    setSelectedPin(pin);
                  }}
                  onPinClick={(compId, pinId) => handleConnectPinById(compId, pinId)}
                  onMoveComponent={(compId, nextX, nextY) => {
                    onChangeLabState({
                      ...labState,
                      components: labState.components.map((c) =>
                        c.id === compId ? { ...c, x: nextX, y: nextY } : c
                      ),
                    });
                  }}
                  onDropComponent={(type, nextX, nextY) => {
                    setDraggingCatalogType(null);
                    setIsDragOverCanvas(false);
                    handleAddComponent(type, nextX, nextY);
                  }}
                  onToggleInteractivePart={(compId) => handleToggleComponentPress(compId)}
                  onDeleteSelected={handleDeleteSelected}
                />
              </Suspense>
            ) : (
            <div className="relative w-full h-full flex items-center justify-center bg-[#090E1A]">
              {/* Top-left 2D CAD Tool Strip (matching Image 2) */}
              <div className="absolute top-3 left-3 z-10 flex items-center gap-1 p-1 rounded-lg bg-[#0F172A] border border-[#1E293B] shadow-lg text-[11px] font-medium">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded ${
                    wiringFrom
                      ? 'bg-[#111827] text-slate-300'
                      : 'bg-[#087EBA]/20 text-[#38BDF8] border border-[#38BDF8]/35'
                  }`}
                >
                  <MousePointer2 className="w-3 h-3" />
                  <span>Select & Move</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded ${
                    wiringFrom
                      ? 'bg-[#087EBA] text-white'
                      : 'text-slate-400'
                  }`}
                >
                  <Cable className="w-3 h-3" />
                  <span>{wiringFrom ? 'Wiring...' : 'Click Pin to Wire'}</span>
                </span>
              </div>

              {/* Top-right 2D Active MCU Indicator */}
              {activeMcuDef && (
                <div className="hidden sm:flex absolute top-3 right-3 z-10 items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] border border-[#1E293B] text-[11px] font-medium text-slate-200 shadow-lg">
                  <span className="w-2 h-2 rounded-full bg-[#38BDF8]" aria-hidden="true" />
                  <span>{activeMcuDef.shortLabel}</span>
                </div>
              )}

              {/* Bottom-left 2D Component & Wire Counter */}
              <div className="absolute bottom-3 left-3 z-10 px-2.5 py-1 rounded-lg bg-[#0F172A] border border-[#1E293B] text-[11px] font-mono tabular-nums text-slate-300 shadow-lg">
                {labState.components.length} components · {labState.wires.length} wires
              </div>

              {/* Bottom-right 2D Zoom & Fit Controls */}
              <div className="absolute bottom-3 right-3 z-10 flex items-center gap-0.5 p-1 rounded-lg bg-[#0F172A] border border-[#1E293B] text-[11px] font-mono tabular-nums text-slate-200 shadow-lg">
                <button
                  type="button"
                  onClick={() => setZoom2d((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                  className="p-1 text-slate-300 hover:text-white hover:bg-[#1E293B] rounded"
                  aria-label="Zoom out 2D canvas"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-slate-300 min-w-[44px] text-center">
                  {Math.round(zoom2d * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom2d((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                  className="p-1 text-slate-300 hover:text-white hover:bg-[#1E293B] rounded"
                  aria-label="Zoom in 2D canvas"
                  title="Zoom In"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleFit2DView}
                  className="inline-flex items-center gap-1 px-2 py-1 ml-0.5 text-slate-200 hover:text-[#38BDF8] hover:bg-[#1E293B] rounded"
                  aria-label="Fit 2D circuit"
                  title="Fit entire circuit"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Fit</span>
                </button>
              </div>

            <svg
              ref={svgRef}
              viewBox={viewBox2D}
              className="w-full h-full bg-[#090E1A] select-none"
              data-testid="virtual-lab-canvas"
              onMouseMove={(e) => {
                if (!draggingComp && !wiringFrom) return;
                const pos = toCanvasCoords(e.clientX, e.clientY);
                if (draggingComp) {
                  const draggedComp = labState.components.find((c) => c.id === draggingComp.id);
                  const def = draggedComp ? getPlacedComponentDef(draggedComp) : COMPONENT_DEF_MAP.led;
                  const nextX = snapToGrid(
                    Math.max(10, Math.min(1040 - (def?.width || 100) - 10, pos.x - draggingComp.offsetX))
                  );
                  const nextY = snapToGrid(
                    Math.max(10, Math.min(560 - (def?.height || 80) - 10, pos.y - draggingComp.offsetY))
                  );
                  onChangeLabState({
                    ...labState,
                    components: labState.components.map((c) =>
                      c.id === draggingComp.id ? { ...c, x: nextX, y: nextY } : c
                    ),
                  });
                } else if (wiringFrom) {
                  setPointerPos(pos);
                }
              }}
              onMouseUp={() => {
                if (draggingComp) setDraggingComp(null);
              }}
              onClick={() => {
                setSelectedCompId(null);
                setSelectedWireId(null);
                setWiringFrom(null);
                setPointerPos(null);
              }}
            >
              <defs>
                <pattern id="vl-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                  <circle cx="10" cy="10" r="1" fill="rgba(148, 163, 184, 0.22)" />
                </pattern>
                <pattern id="vl-grid-major" width="100" height="100" patternUnits="userSpaceOnUse">
                  <path
                    d="M 100 0 L 0 0 0 100"
                    fill="none"
                    stroke="rgba(56, 189, 248, 0.06)"
                    strokeWidth="1"
                  />
                </pattern>
                <pattern id="bb-holes" width="12" height="12" patternUnits="userSpaceOnUse">
                  <rect x="4" y="4" width="3.5" height="3.5" rx="0.8" fill="#1E293B" opacity="0.65" />
                </pattern>
                <radialGradient id="heat-grad-nominal" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#0284C7" stopOpacity="0.45" />
                  <stop offset="65%" stopColor="#0284C7" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="heat-grad-warm" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.65" />
                  <stop offset="65%" stopColor="#10B981" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="heat-grad-hot" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F97316" stopOpacity="0.78" />
                  <stop offset="60%" stopColor="#F59E0B" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="heat-grad-critical" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#DC2626" stopOpacity="0.88" />
                  <stop offset="55%" stopColor="#F97316" stopOpacity="0.42" />
                  <stop offset="100%" stopColor="#DC2626" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect x="-400" y="-300" width="1840" height="1160" fill="#090E1A" />
              <rect x="-400" y="-300" width="1840" height="1160" fill="url(#vl-grid)" />
              <rect x="-400" y="-300" width="1840" height="1160" fill="url(#vl-grid-major)" />

              {/* Auto-Routed Orthogonal Colored Wires */}
              {labState.wires.map((w, wireIdx) => {
                const a = compMap.get(w.fromComponentId);
                const b = compMap.get(w.toComponentId);
                if (!a || !b) return null;
                const pA = getPlacedComponentDef(a).pins.find((p) => p.id === w.fromPinId);
                const pB = getPlacedComponentDef(b).pins.find((p) => p.id === w.toPinId);
                if (!pA || !pB) return null;
                const x1 = a.x + pA.x;
                const y1 = a.y + pA.y;
                const x2 = b.x + pB.x;
                const y2 = b.y + pB.y;
                const laneOffset = ((wireIdx % 7) - 3) * 10;
                const d = buildOrthogonalWirePath(x1, y1, x2, y2, laneOffset);
                const isSelected = selectedWireId === w.id;
                const isFault = faultWireIds.has(w.id);
                const resolvedColor = resolveConfigurableWireColor(w, compMap, DEFAULT_WIRE_COLOR_CONFIG);

                return (
                  <g
                    key={w.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedWireId(w.id);
                      setSelectedCompId(null);
                    }}
                    className="cursor-pointer"
                  >
                    <path d={d} fill="none" stroke="transparent" strokeWidth="14" />
                    <path
                      d={d}
                      fill="none"
                      stroke="#020617"
                      strokeWidth={isSelected ? 7.5 : 5.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity="0.7"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={isFault ? '#EF4444' : resolvedColor}
                      strokeWidth={isSelected ? 4.5 : isFault ? 3.5 : 3}
                      strokeDasharray={isFault ? '6 4' : isSimRunning ? '10 4' : undefined}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx={x1} cy={y1} r="3.5" fill="#0F172A" stroke={resolvedColor} strokeWidth="1.5" />
                    <circle cx={x2} cy={y2} r="3.5" fill="#0F172A" stroke={resolvedColor} strokeWidth="1.5" />
                  </g>
                );
              })}

              {/* Rubber-band wiring preview */}
              {wiringFrom && pointerPos && (() => {
                const startComp = compMap.get(wiringFrom.componentId);
                const startPin = startComp
                  ? getPlacedComponentDef(startComp).pins.find((p) => p.id === wiringFrom.pinId)
                  : undefined;
                if (!startComp || !startPin) return null;
                const x1 = startComp.x + startPin.x;
                const y1 = startComp.y + startPin.y;
                const d = buildOrthogonalWirePath(x1, y1, pointerPos.x, pointerPos.y, 0);
                return (
                  <path
                    d={d}
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2.5"
                    strokeDasharray="6 4"
                    pointerEvents="none"
                  />
                );
              })()}

              {/* Placed Components */}
              {labState.components.map((comp) => {
                const def = getPlacedComponentDef(comp);
                if (!def) return null;
                const isSelected = selectedCompId === comp.id;
                const hasFault = faultComponentIds.has(comp.id);
                const rt = simOutput.componentStates[comp.id];
                const isMcu = def.category === 'mcu';
                const isArduinoBoard =
                  comp.type === 'arduino-uno' ||
                  comp.type === 'arduino-mega' ||
                  comp.type === 'arduino-nano' ||
                  comp.type === 'arduino-mini';
                const isBreadboard = comp.type === 'breadboard';
                const isLightSurface = isBreadboard;
                const thermal = heatmapEnabled ? thermalReport.components[comp.id] : undefined;

                const bodyFill = isArduinoBoard
                  ? '#006B77'
                  : isMcu
                  ? '#111827'
                  : isBreadboard
                  ? '#F4F1EA'
                  : '#111A2B';

                const bodyStroke =
                  thermal && thermal.severity !== 'nominal'
                    ? thermal.heatHex
                    : hasFault
                    ? '#EF4444'
                    : isSelected
                    ? '#38BDF8'
                    : isArduinoBoard
                    ? '#0891B2'
                    : isBreadboard
                    ? '#CBD5E1'
                    : '#334155';

                return (
                  <g
                    key={comp.id}
                    transform={`translate(${comp.x}, ${comp.y})`}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      const pos = toCanvasCoords(e.clientX, e.clientY);
                      setSelectedCompId(comp.id);
                      setSelectedWireId(null);
                      setDraggingComp({
                        id: comp.id,
                        offsetX: pos.x - comp.x,
                        offsetY: pos.y - comp.y,
                      });
                    }}
                    className="cursor-move"
                  >
                    {/* 2D Thermal Halo Overlay */}
                    {thermal && (
                      <ellipse
                        cx={def.width / 2}
                        cy={def.height / 2}
                        rx={def.width * 0.82}
                        ry={def.height * 0.9}
                        fill={`url(#heat-grad-${thermal.severity})`}
                        opacity={0.3 + thermal.heatIntensity * 0.65}
                        pointerEvents="none"
                      />
                    )}

                    {/* Ambient Drop Shadow */}
                    <rect
                      x={3}
                      y={5}
                      width={def.width}
                      height={def.height}
                      rx={8}
                      fill="#020617"
                      opacity={0.65}
                    />

                    {/* Body */}
                    <rect
                      width={def.width}
                      height={def.height}
                      rx={8}
                      fill={bodyFill}
                      stroke={bodyStroke}
                      strokeWidth={
                        isSelected || hasFault || (thermal && thermal.severity !== 'nominal')
                          ? 2.5
                          : 1.5
                      }
                    />

                    {/* 2D Thermal Callout Badge */}
                    {thermal && (
                      <g transform="translate(4, -20)" pointerEvents="none">
                        <rect
                          width={Math.min(def.width + 18, 128)}
                          height="16"
                          rx="4"
                          fill="#0f172a"
                          stroke={thermal.heatHex}
                          strokeWidth="1.2"
                        />
                        <rect x="3" y="3" width="4" height="10" rx="1" fill={thermal.heatHex} />
                        <text
                          x="11"
                          y="11"
                          fontSize="9"
                          fontFamily="monospace"
                          fontWeight="700"
                          fill="#f8fafc"
                        >
                          {Math.round(thermal.estimatedTempC)}°C · {formatPowerMw(thermal.powerMw)}
                        </text>
                      </g>
                    )}

                    {/* Header Title */}
                    <text
                      x={isArduinoBoard ? 26 : 10}
                      y={17}
                      fontSize="10.5"
                      fontFamily="monospace"
                      fontWeight="700"
                      fill={isLightSurface ? '#0F172A' : '#F8FAFC'}
                    >
                      {comp.label}
                    </text>

                    {/* Fault Indicator Badge */}
                    {hasFault && !thermal && (
                      <g transform={`translate(${def.width - 52}, 6)`}>
                        <rect width="44" height="15" rx="3" fill="#450A0A" stroke="#EF4444" strokeWidth="1" />
                        <text x="6" y="11" fontSize="9" fontFamily="monospace" fontWeight="700" fill="#FCA5A5">
                          FAULT
                        </text>
                      </g>
                    )}

                    {/* Component-Specific Live CAD Visuals */}
                    {isMcu && (
                      <>
                        {isArduinoBoard ? (
                          <>
                            {/* USB-B Silver Connector & Barrel Jack */}
                            <rect x={-10} y={24} width={22} height={28} rx={2} fill="#94A3B8" stroke="#475569" strokeWidth="1" />
                            <rect x={-7} y={29} width={12} height={18} rx={1} fill="#64748B" />
                            <rect x={-6} y={def.height - 46} width={18} height={22} rx={2} fill="#0F172A" stroke="#334155" strokeWidth="1" />
                            {/* Reset Tactile Button */}
                            <rect x={16} y={7} width={10} height={8} rx={2} fill="#DC2626" stroke="#991B1B" strokeWidth="0.8" />
                            {/* Main ATmega DIP/TQFP IC */}
                            <rect
                              x={def.width / 2 - 28}
                              y={Math.max(46, def.height / 2 - 20)}
                              width={56}
                              height={40}
                              rx={3}
                              fill="#0F172A"
                              stroke="#334155"
                              strokeWidth="1.2"
                            />
                            <text
                              x={def.width / 2}
                              y={Math.max(69, def.height / 2 + 3)}
                              textAnchor="middle"
                              fontSize="8.5"
                              fontFamily="monospace"
                              fontWeight="600"
                              fill="#CBD5E1"
                            >
                              {comp.type === 'arduino-mega' ? 'ATmega2560' : 'ATmega328P'}
                            </text>
                            <circle cx={def.width - 28} cy={46} r={3.5} fill={isSimRunning ? '#22C55E' : '#475569'} />
                            <text x={def.width - 20} y={49} fontSize="8" fontFamily="monospace" fill="#E2E8F0">
                              ON
                            </text>
                          </>
                        ) : (
                          <>
                            {/* ESP32 / RPi Metallic RF Shield / SoC */}
                            <rect x={def.width / 2 - 24} y={36} width={48} height={46} rx={4} fill="#94A3B8" stroke="#475569" />
                            <text x={def.width / 2} y={62} textAnchor="middle" fontSize="8.5" fontFamily="monospace" fontWeight="700" fill="#0F172A">
                              {def.operatingVoltage}V SoC
                            </text>
                            <circle cx={def.width / 2 - 14} cy={def.height - 20} r={3.5} fill={isSimRunning ? '#22C55E' : '#475569'} />
                            <text x={def.width / 2 + 2} y={def.height - 17} textAnchor="middle" fontSize="8" fontFamily="monospace" fill="#94A3B8">
                              {isSimRunning ? 'PWR ON' : 'READY'}
                            </text>
                          </>
                        )}
                      </>
                    )}

                    {comp.type === 'led' && (
                      <g transform={`translate(${def.width / 2}, 46)`}>
                        {rt && rt.ledBrightness > 0.05 && (
                          <circle
                            r={24}
                            fill={comp.color || '#ef4444'}
                            opacity={0.35 * rt.ledBrightness}
                          />
                        )}
                        <circle
                          r={12}
                          fill={
                            rt && rt.ledBrightness > 0.05
                              ? comp.color || '#ef4444'
                              : '#334155'
                          }
                          stroke={comp.color || '#94A3B8'}
                          strokeWidth="1.5"
                        />
                        <circle cx={-3} cy={-4} r={3} fill="#FFFFFF" opacity="0.35" />
                      </g>
                    )}

                    {comp.type === 'rgb-led' && (
                      <g transform={`translate(${def.width / 2 + 6}, 50)`}>
                        {rt && rt.ledBrightness > 0.05 && (
                          <circle
                            r={24}
                            fill={`rgb(${rt.rgb[0]}, ${rt.rgb[1]}, ${rt.rgb[2]})`}
                            opacity={0.32 * rt.ledBrightness}
                          />
                        )}
                        <circle
                          r={14}
                          fill={
                            rt && rt.ledBrightness > 0.05
                              ? `rgb(${rt.rgb[0]}, ${rt.rgb[1]}, ${rt.rgb[2]})`
                              : '#334155'
                          }
                          stroke="#94A3B8"
                          strokeWidth="1.5"
                        />
                      </g>
                    )}

                    {(comp.type === 'resistor-220' || comp.type === 'resistor-10k') && (
                      <g transform="translate(18, 22)">
                        <line x1="-10" y1="7" x2="66" y2="7" stroke="#94A3B8" strokeWidth="2.5" />
                        <rect width="56" height="14" rx="4" fill="#E7C88B" stroke="#B45309" strokeWidth="1" />
                        <rect x="10" y="0" width="5" height="14" fill="#DC2626" />
                        <rect x="20" y="0" width="5" height="14" fill={comp.type === 'resistor-220' ? '#DC2626' : '#0F172A'} />
                        <rect x="30" y="0" width="5" height="14" fill={comp.type === 'resistor-220' ? '#92400E' : '#F97316'} />
                        <rect x="44" y="0" width="4" height="14" fill="#D97706" />
                      </g>
                    )}

                    {(comp.type === 'pushbutton' || comp.type === 'toggle-switch') && (
                      <g
                        transform="translate(28, 28)"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleComponentPress(comp.id);
                        }}
                        className="cursor-pointer"
                      >
                        <rect
                          width="48"
                          height="28"
                          rx="6"
                          fill={comp.pressed ? '#087EBA' : '#1E293B'}
                          stroke={comp.pressed ? '#38BDF8' : '#475569'}
                          strokeWidth="1.5"
                        />
                        <text
                          x="24"
                          y="18"
                          textAnchor="middle"
                          fontSize="10"
                          fontFamily="monospace"
                          fontWeight="700"
                          fill="#F8FAFC"
                        >
                          {comp.pressed ? 'ON' : 'PRESS'}
                        </text>
                      </g>
                    )}

                    {comp.type === 'ultrasonic-hcsr04' && (
                      <g transform="translate(36, 30)">
                        <circle cx="24" cy="24" r="17" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.5" />
                        <circle cx="24" cy="24" r="10" fill="#1E293B" />
                        <circle cx="72" cy="24" r="17" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.5" />
                        <circle cx="72" cy="24" r="10" fill="#1E293B" />
                        <text x="48" y="56" textAnchor="middle" fontSize="10" fontFamily="monospace" fontWeight="700" fill="#38BDF8">
                          {comp.sensorValue ?? 65} cm
                        </text>
                      </g>
                    )}

                    {(comp.type === 'dht11' || comp.type === 'lm35' || comp.type === 'ldr' || comp.type === 'mq2-gas' || comp.type === 'moisture-sensor' || comp.type === 'potentiometer') && (
                      <text
                        x={def.width / 2 + 12}
                        y={def.height / 2 + 10}
                        textAnchor="middle"
                        fontSize="11"
                        fontFamily="monospace"
                        fontWeight="700"
                        fill="#38BDF8"
                      >
                        {comp.sensorValue ?? def.hasSlider?.defaultValue} {def.hasSlider?.unit}
                      </text>
                    )}

                    {comp.type === 'dc-motor' && (
                      <g transform="translate(76, 44)">
                        <circle cx="0" cy="0" r="22" fill="#1E293B" stroke="#64748B" strokeWidth="1.5" />
                        <g
                          transform={`rotate(${
                            rt?.motorDirection === 'FWD'
                              ? (simTick * 42) % 360
                              : rt?.motorDirection === 'REV'
                              ? (-simTick * 42) % 360
                              : 0
                          })`}
                        >
                          <line x1="-14" y1="0" x2="14" y2="0" stroke="#38BDF8" strokeWidth="3" />
                          <line x1="0" y1="-14" x2="0" y2="14" stroke="#38BDF8" strokeWidth="3" />
                        </g>
                        <text x="0" y="32" textAnchor="middle" fontSize="9" fontFamily="monospace" fontWeight="700" fill="#E2E8F0">
                          {rt?.motorDirection || 'STOP'} {rt?.motorSpeedPct ? `${rt.motorSpeedPct}%` : ''}
                        </text>
                      </g>
                    )}

                    {comp.type === 'servo-sg90' && (
                      <g transform="translate(84, 48)">
                        <circle cx="0" cy="0" r="18" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.5" />
                        <g transform={`rotate(${(rt?.servoAngle ?? 90) - 90})`}>
                          <rect x="-3" y="-22" width="6" height="24" rx="3" fill="#E2E8F0" />
                        </g>
                        <circle cx="0" cy="0" r="4" fill="#38BDF8" />
                        <text x="0" y="30" textAnchor="middle" fontSize="9" fontFamily="monospace" fontWeight="700" fill="#38BDF8">
                          {rt?.servoAngle ?? 90}°
                        </text>
                      </g>
                    )}

                    {comp.type === 'stepper-28byj' && (
                      <g transform="translate(86, 52)">
                        <circle cx="0" cy="0" r="20" fill="#1E293B" stroke="#64748B" strokeWidth="1.5" />
                        <g transform={`rotate(${rt?.stepperAngle ?? 0})`}>
                          <line x1="0" y1="0" x2="0" y2="-16" stroke="#10B981" strokeWidth="3" />
                        </g>
                        <text x="0" y="32" textAnchor="middle" fontSize="9" fontFamily="monospace" fill="#E2E8F0">
                          STEP {rt?.stepperAngle ?? 0}°
                        </text>
                      </g>
                    )}

                    {(comp.type === 'lcd-16x2-i2c' || comp.type === 'oled-ssd1306') && (
                      <g transform="translate(40, 28)">
                        <rect
                          width={def.width - 50}
                          height={56}
                          rx={4}
                          fill={comp.type === 'lcd-16x2-i2c' ? '#14532D' : '#020617'}
                          stroke="#334155"
                        />
                        <text
                          x="8"
                          y="22"
                          fontSize="10"
                          fontFamily="monospace"
                          fontWeight="600"
                          fill={comp.type === 'lcd-16x2-i2c' ? '#BBF7D0' : '#38BDF8'}
                        >
                          {(rt?.displayLines[0] || 'READY').slice(0, 16)}
                        </text>
                        <text
                          x="8"
                          y="42"
                          fontSize="10"
                          fontFamily="monospace"
                          fill={comp.type === 'lcd-16x2-i2c' ? '#86EFAC' : '#7DD3FC'}
                        >
                          {(rt?.displayLines[1] || 'I2C 0x27/0x3C').slice(0, 16)}
                        </text>
                      </g>
                    )}

                    {comp.type === 'seven-seg' && (() => {
                      const segs = SEVEN_SEG_MAP[rt?.sevenSegChar || '0'] || SEVEN_SEG_MAP['0'];
                      const onCol = '#EF4444';
                      const offCol = '#1E293B';
                      return (
                        <g transform="translate(52, 28)">
                          <rect width="46" height="68" rx="4" fill="#090D16" />
                          <rect x="13" y="8" width="20" height="4" rx="2" fill={segs[0] ? onCol : offCol} />
                          <rect x="33" y="12" width="4" height="20" rx="2" fill={segs[1] ? onCol : offCol} />
                          <rect x="33" y="36" width="4" height="20" rx="2" fill={segs[2] ? onCol : offCol} />
                          <rect x="13" y="56" width="20" height="4" rx="2" fill={segs[3] ? onCol : offCol} />
                          <rect x="9" y="36" width="4" height="20" rx="2" fill={segs[4] ? onCol : offCol} />
                          <rect x="9" y="12" width="4" height="20" rx="2" fill={segs[5] ? onCol : offCol} />
                          <rect x="13" y="32" width="20" height="4" rx="2" fill={segs[6] ? onCol : offCol} />
                        </g>
                      );
                    })()}

                    {comp.type === 'buzzer' && (
                      <g transform="translate(64, 42)">
                        <circle cx="0" cy="0" r="16" fill="#0F172A" stroke="#475569" />
                        <circle cx="0" cy="0" r="5" fill={rt?.buzzerActive ? '#F59E0B' : '#64748B'} />
                        {rt?.buzzerActive && (
                          <circle cx="0" cy="0" r="22" fill="none" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="4 3" />
                        )}
                      </g>
                    )}

                    {comp.type === 'relay-module' && (
                      <g transform="translate(46, 30)">
                        <rect width="64" height="36" rx="4" fill={rt?.relayClosed ? '#087EBA' : '#1E293B'} stroke="#475569" />
                        <text
                          x="32"
                          y="22"
                          textAnchor="middle"
                          fontSize="10"
                          fontFamily="monospace"
                          fontWeight="700"
                          fill="#F8FAFC"
                        >
                          {rt?.relayClosed ? 'CLOSED' : 'OPEN'}
                        </text>
                      </g>
                    )}

                    {comp.type === 'breadboard' && (
                      <g transform="translate(12, 24)">
                        <rect width={def.width - 24} height={def.height - 34} rx="4" fill="#F4F1EA" stroke="#CBD5E1" />
                        <line x1="8" y1="10" x2={def.width - 32} y2="10" stroke="#DC2626" strokeWidth="2" />
                        <line x1="8" y1={def.height - 44} x2={def.width - 32} y2={def.height - 44} stroke="#2563EB" strokeWidth="2" />
                        <rect x="10" y="16" width={def.width - 44} height={def.height - 66} fill="url(#bb-holes)" opacity="0.55" />
                        <rect x="8" y={(def.height - 34) / 2 - 4} width={def.width - 40} height="8" rx="2" fill="#DFD9CB" />
                      </g>
                    )}

                    {comp.type === 'battery-pack' && (
                      <g transform="translate(18, 28)">
                        <rect width="84" height="44" rx="4" fill="#0F172A" stroke="#334155" />
                        <rect x="6" y="6" width="72" height="14" rx="3" fill="#087EBA" />
                        <rect x="6" y="24" width="72" height="14" rx="3" fill="#087EBA" />
                      </g>
                    )}

                    {comp.type === 'capacitor-electrolytic' && (
                      <g transform="translate(34, 20)">
                        <circle cx="14" cy="18" r="13" fill="#1E3A8A" stroke="#CBD5E1" strokeWidth="1.5" />
                        <text x="14" y="21" textAnchor="middle" fontSize="8" fontFamily="monospace" fontWeight="700" fill="#F8FAFC">
                          100µF
                        </text>
                      </g>
                    )}

                    {/* Component Pins */}
                    {def.pins.map((pin) => {
                      const isWiringOrigin =
                        wiringFrom?.componentId === comp.id && wiringFrom?.pinId === pin.id;
                      const pinFill = getPinBadgeColor(pin);
                      const labelX =
                        pin.side === 'left'
                          ? pin.x + 9
                          : pin.side === 'right'
                          ? pin.x - 9
                          : pin.x;
                      const labelY = pin.side === 'bottom' ? pin.y - 10 : pin.y + 3;
                      const anchor =
                        pin.side === 'left'
                          ? 'start'
                          : pin.side === 'right'
                          ? 'end'
                          : 'middle';

                      return (
                        <g
                          key={pin.id}
                          onClick={(e) => handlePinClick(e, comp.id, pin)}
                          className="cursor-crosshair"
                        >
                          <circle
                            cx={pin.x}
                            cy={pin.y}
                            r={isWiringOrigin ? 7 : 5}
                            fill={isWiringOrigin ? '#38BDF8' : pinFill}
                            stroke="#090E1A"
                            strokeWidth="1.5"
                          />
                          <text
                            x={labelX}
                            y={labelY}
                            textAnchor={anchor}
                            fontSize="9"
                            fontFamily="monospace"
                            fontWeight="600"
                            fill={isLightSurface ? '#1E293B' : '#E2E8F0'}
                          >
                            {pin.label}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>

            {heatmapEnabled && (
              <div
                className="absolute bottom-2.5 right-2.5 z-10 w-60 rounded-xl bg-[#0a101b]/95 border border-slate-700 shadow-xl p-2.5 text-[11px] text-slate-200 space-y-1.5"
                data-testid="2d-thermal-heatmap-hud"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 font-semibold text-white">
                    <Flame className="w-3.5 h-3.5 text-orange-400" />
                    <span>Thermal Heatmap</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {formatPowerMw(thermalReport.totalPowerMw)}
                  </span>
                </div>
                <div
                  className="h-2 w-full rounded-sm border border-slate-700"
                  style={{
                    background:
                      'linear-gradient(90deg, #0284C7 0%, #10B981 25%, #F59E0B 50%, #F97316 75%, #DC2626 100%)',
                  }}
                />
                <div className="flex items-center justify-between font-mono text-[9px] text-slate-400 tabular-nums">
                  <span>{THERMAL_SCALE_STOPS[0].tempC}°C</span>
                  <span>{THERMAL_SCALE_STOPS[2].tempC}°C</span>
                  <span className="text-red-400 font-semibold">{THERMAL_SCALE_STOPS[4].tempC}°C+</span>
                </div>
              </div>
            )}
            </div>
            )}
          </div>

          {/* Simulation Playback Controls Bar */}
          <VirtualLabPlaybackBar
            isRunning={isSimRunning}
            simTick={simTick}
            simSpeed={simSpeed}
            hasCapturedData={logicFrames.length > 0 || serialLogHistory.length > 0}
            logicDrawerOpen={bottomDrawerOpen && bottomDrawerTab === 'logic'}
            tracedPinCount={tracedPinKeys.length}
            serialPreview={latestSerialLine}
            ercErrorCount={errorCount}
            ercWarningCount={warningCount}
            onToggleRun={handleToggleSimulation}
            onStepOnce={handleStepOnce}
            onReset={handleResetSim}
            onChangeSpeed={setSimSpeed}
            onToggleLogicDrawer={() => {
              if (bottomDrawerOpen && bottomDrawerTab === 'logic') {
                setBottomDrawerOpen(false);
              } else {
                setBottomDrawerTab('logic');
                setBottomDrawerOpen(true);
              }
            }}
            onOpenSerial={() => {
              if (bottomDrawerOpen && bottomDrawerTab === 'serial') {
                setBottomDrawerOpen(false);
              } else {
                setBottomDrawerTab('serial');
                setBottomDrawerOpen(true);
              }
            }}
            onOpenChecks={() => {
              setErcCheckedExplicitly(true);
              setInspectorTab('erc');
            }}
          />

          {/* Collapsible Bottom Engineering Drawer (Serial Monitor, Logic Analyzer, Connection List, Circuit Validation, Simulation Status) */}
          <div
            className="shrink-0 bg-[#0B111E] border-t border-[#1E293B]"
            data-testid="virtual-lab-bottom-panel"
          >
            <div className="px-2.5 py-1 bg-[#090E1A] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Circuit bottom panel">
                {(
                  [
                    {
                      id: 'serial',
                      label: `Serial Monitor${serialLogHistory.length > 0 ? ` (${serialLogHistory.length})` : ''}`,
                      isAlert: false,
                      testId: undefined,
                    },
                    {
                      id: 'logic',
                      label: `Logic Analyzer (${tracedPinKeys.length})`,
                      isAlert: false,
                      testId: 'virtual-lab-bottom-logic-tab',
                    },
                    {
                      id: 'connections',
                      label: `Connection List (${labState.wires.length})`,
                      isAlert: false,
                      testId: undefined,
                    },
                    {
                      id: 'validation',
                      label: `Circuit Validation (${errorCount} err · ${warningCount} warn)`,
                      isAlert: errorCount > 0,
                      testId: undefined,
                    },
                    {
                      id: 'status',
                      label: 'Simulation Status',
                      isAlert: false,
                      testId: undefined,
                    },
                  ] as const
                ).map((bTab) => {
                  const selected = bottomDrawerOpen && bottomDrawerTab === bTab.id;
                  return (
                    <button
                      key={bTab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      data-testid={bTab.testId}
                      onClick={() => {
                        setBottomDrawerTab(bTab.id);
                        setBottomDrawerOpen(true);
                      }}
                      className={`relative px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selected
                          ? 'text-white'
                          : bTab.isAlert
                          ? 'text-rose-400 hover:bg-rose-500/15'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="lab-bottom-tab"
                          transition={SPRING_PILL}
                          className="absolute inset-0 rounded bg-[#111827] border border-[#1E293B]"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10">{bTab.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setBottomDrawerOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-400 hover:text-white rounded hover:bg-[#111827] border border-transparent hover:border-[#1E293B]"
              >
                <span>{bottomDrawerOpen ? 'Hide' : 'Expand'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    bottomDrawerOpen ? '' : 'rotate-180'
                  }`}
                />
              </button>
            </div>

            <AnimatePresence initial={false}>
              {bottomDrawerOpen && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: bottomDrawerTab === 'logic' ? 260 : 164 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={TRANSITION_FAST}
                  className="overflow-y-auto overflow-x-hidden dark-scrollbar border-t border-[#1E293B] bg-[#0F172A] text-slate-200"
                >
                {bottomDrawerTab === 'serial' && (
                  <div className="p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100 inline-flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5 text-amber-400" />
                        <span>Serial Monitor · 9600 baud</span>
                      </span>
                      {serialLogHistory.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSerialLogHistory([])}
                          className="text-[11px] text-slate-400 hover:text-white"
                        >
                          Clear Output
                        </button>
                      )}
                    </div>
                    <div className="h-28 overflow-y-auto dark-scrollbar rounded-lg bg-[#070B14] border border-[#1E293B] p-2.5 font-mono text-[11px] text-emerald-300 space-y-0.5">
                      {serialLogHistory.length === 0 ? (
                        <div className="text-slate-500">
                          Click Run or Step to stream Serial.println() telemetry...
                        </div>
                      ) : (
                        serialLogHistory.map((line, i) => <div key={i}>{line}</div>)
                      )}
                    </div>
                  </div>
                )}

                {bottomDrawerTab === 'logic' && (
                  <div className="p-3 min-w-0" data-testid="virtual-lab-bottom-logic-panel">
                    <VirtualLabLogicScope
                      frames={logicFrames}
                      availablePins={availableGpioPins}
                      selectedPinKeys={tracedPinKeys}
                      paused={scopePaused}
                      isSimRunning={isSimRunning}
                      onTogglePin={handleToggleTracedPin}
                      onSelectPresetPins={handleSelectPresetPins}
                      onTogglePause={() => setScopePaused((p) => !p)}
                      onClear={() => setLogicFrames([])}
                      onAnalyzeTiming={(prompt) => onSendToSpecialistChat(prompt)}
                    />
                  </div>
                )}

                {bottomDrawerTab === 'connections' && (
                  <table className="w-full text-[11px]">
                    <thead className="bg-[#0B111E] text-slate-400 border-b border-[#1E293B] sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-1.5 font-medium">#</th>
                        <th className="text-left px-3 py-1.5 font-medium">From</th>
                        <th className="text-left px-3 py-1.5 font-medium">Pin</th>
                        <th className="text-left px-3 py-1.5 font-medium">To</th>
                        <th className="text-left px-3 py-1.5 font-medium">Pin</th>
                        <th className="text-left px-3 py-1.5 font-medium">Type</th>
                        <th className="text-left px-3 py-1.5 font-medium">Wire</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E293B]">
                      {labState.wires.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-4 text-center text-slate-400">
                            No wires connected yet. Click any two pins in the bench to create a connection.
                          </td>
                        </tr>
                      ) : (
                        labState.wires.map((w, idx) => {
                          const cA = compMap.get(w.fromComponentId);
                          const cB = compMap.get(w.toComponentId);
                          const role = classifyWireSemanticRole(w, compMap);
                          const resolvedHex = resolveConfigurableWireColor(w, compMap, DEFAULT_WIRE_COLOR_CONFIG);
                          const isSel = selectedWireId === w.id;
                          return (
                            <tr
                              key={w.id}
                              onClick={() => {
                                setSelectedWireId(w.id);
                                setSelectedCompId(null);
                                setSelectedPin(null);
                              }}
                              className={`cursor-pointer transition-colors ${
                                isSel ? 'bg-[#087EBA]/20' : 'hover:bg-[#111827]'
                              }`}
                            >
                              <td className="px-3 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                              <td className="px-3 py-1.5 font-medium text-slate-100">{cA?.label || w.fromComponentId}</td>
                              <td className="px-3 py-1.5 font-mono text-[#38BDF8]">{w.fromPinId}</td>
                              <td className="px-3 py-1.5 font-medium text-slate-100">{cB?.label || w.toComponentId}</td>
                              <td className="px-3 py-1.5 font-mono text-[#38BDF8]">{w.toPinId}</td>
                              <td className="px-3 py-1.5 uppercase font-mono text-[10px] text-slate-400">{role}</td>
                              <td className="px-3 py-1.5">
                                <span
                                  className="inline-block w-3.5 h-2 rounded-xs border border-slate-600 align-middle"
                                  style={{ backgroundColor: resolvedHex }}
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}

                {bottomDrawerTab === 'validation' && (
                  <div className="p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">
                        {isCircuitSimulationVerified
                          ? 'Electrical Rules & Simulation Verified'
                          : ercReport.passed
                          ? 'Electrical Rules Passed (Run AI Auto Fix / Simulation to verify behavior)'
                          : `${errorCount} Error(s) · ${warningCount} Warning(s)`}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-400">
                          {ercReport.estimatedCurrentMa}/{ercReport.maxRailCurrentMa} mA · {ercReport.mcuVoltage ?? 5}V
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleOpenAiAutoFix()}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded"
                        >
                          <Wrench className="w-3 h-3" />
                          <span>AI Auto Fix</span>
                        </button>
                      </div>
                    </div>
                    {ercReport.issues.length === 0 ? (
                      <p className="text-[11px] text-emerald-400">
                        All pins, grounds, current-limiting resistors, logic levels, and firmware mappings pass electrical checks.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {ercReport.issues.map((issue) => {
                          const exp = issueExplanations[issue.id];
                          return (
                            <div
                              key={issue.id}
                              className={`p-2 rounded-lg border text-[11px] space-y-1.5 ${
                                issue.severity === 'error'
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                                  : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold">{issue.title}</span>
                                <button
                                  type="button"
                                  onClick={() => void handleExplainIssue(issue)}
                                  disabled={exp?.loading}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded bg-[#090E1A]/80 border border-slate-600 text-slate-200 hover:text-white shrink-0"
                                >
                                  {exp?.loading ? (
                                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  ) : (
                                    <HelpCircle className="w-2.5 h-2.5" />
                                  )}
                                  <span>Explain Error</span>
                                </button>
                              </div>
                              <div className="opacity-85">{issue.fixSuggestion}</div>
                              {exp?.data && (
                                <div className="p-2 rounded bg-[#070B14] border border-[#1E293B] text-[10.5px] text-slate-200 space-y-0.5">
                                  <div><strong className="text-[#38BDF8]">Cause:</strong> {exp.data.whatIsWrong}</div>
                                  <div><strong className="text-amber-300">Risk:</strong> {exp.data.electricalRisk}</div>
                                  <div><strong className="text-emerald-300">Fix:</strong> {exp.data.howToFix}</div>
                                </div>
                              )}
                              {exp?.error && (
                                <div className="text-[10.5px] text-rose-300">{exp.error}</div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {bottomDrawerTab === 'status' && (
                  <div className="p-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isSimRunning ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                        <span className="font-semibold text-slate-100">
                          {isSimRunning ? `Live Simulation Running (Tick ${simTick})` : 'Simulation Paused / Ready'}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#38BDF8]">
                        Logic Evaluation (GPIO/PWM/I2C) + Visual Mechanical Motion (Motors/Servo)
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                      <div className="p-2 rounded bg-[#111827] border border-[#1E293B]">
                        <div className="text-slate-400">Total Current</div>
                        <div className="font-semibold text-slate-100">{simOutput.totalDrawMa} mA</div>
                      </div>
                      <div className="p-2 rounded bg-[#111827] border border-[#1E293B]">
                        <div className="text-slate-400">Active Pins</div>
                        <div className="font-semibold text-slate-100">{simOutput.pinTelemetry.length} pins</div>
                      </div>
                      <div className="p-2 rounded bg-[#111827] border border-[#1E293B]">
                        <div className="text-slate-400">Components</div>
                        <div className="font-semibold text-slate-100">{labState.components.length} parts</div>
                      </div>
                      <div className="p-2 rounded bg-[#111827] border border-[#1E293B]">
                        <div className="text-slate-400">Latest Serial</div>
                        <div className="font-semibold text-slate-100 truncate">
                          {serialLogHistory[serialLogHistory.length - 1] || 'Ready'}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
            </AnimatePresence>
          </div>
        </section>

        {/* Zone 3: Dark CAD Guide, Inspect (Sensors, Pins, Properties), Checks, Logic & Code */}
        <aside
          className="w-full lg:w-[332px] shrink-0 bg-[#0B111E] border-t lg:border-t-0 lg:border-l border-[#1E293B] text-slate-200 flex flex-col max-h-[400px] lg:max-h-none"
          aria-label="Virtual Lab Inspector"
        >
          {/* Inspector Segmented Tabs */}
          <div className="p-1.5 border-b border-[#1E293B] bg-[#090E1A] flex items-center gap-1" role="tablist" aria-label="Inspector tabs">
            {(
              [
                {
                  id: 'sim',
                  label: 'I/O',
                  icon: <Sliders className="w-3 h-3 text-[#38BDF8]" />,
                  testId: undefined,
                },
                {
                  id: 'guide',
                  label: 'Guide',
                  icon: <BookOpen className="w-3 h-3 text-emerald-400" />,
                  testId: undefined,
                },
                {
                  id: 'erc',
                  label: `Checks (${errorCount + warningCount})`,
                  icon: <Zap className="w-3 h-3 text-amber-400" />,
                  testId: undefined,
                },
                {
                  id: 'scope',
                  label: 'Logic',
                  icon: <Activity className="w-3 h-3 text-[#38BDF8]" />,
                  testId: 'virtual-lab-scope-tab',
                },
                {
                  id: 'code',
                  label: 'Code',
                  icon: <Code2 className="w-3 h-3 text-emerald-400" />,
                  testId: undefined,
                },
              ] as const
            ).map((iTab) => {
              const active = inspectorTab === iTab.id;
              return (
                <button
                  key={iTab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setInspectorTab(iTab.id)}
                  data-testid={iTab.testId}
                  className={`relative flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="lab-inspector-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded bg-[#111827] border border-[#1E293B]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1">
                    {iTab.icon}
                    <span>{iTab.label}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto dark-scrollbar p-2.5 space-y-3">
            {/* Dedicated Right-Panel Selection Details: Component, Pin Information & Wire Connection Details */}
            {(selectedWireId || selectedCompId || selectedPin) && (() => {
              const selWire = selectedWireId
                ? labState.wires.find((w) => w.id === selectedWireId)
                : undefined;
              const selComp = selectedCompId ? compMap.get(selectedCompId) : undefined;
              const selCompDef = selComp ? getPlacedComponentDef(selComp) : undefined;
              const selPinComp = selectedPin ? compMap.get(selectedPin.componentId) : undefined;
              const selPinDef = selPinComp
                ? getPlacedComponentDef(selPinComp).pins.find((p) => p.id === selectedPin?.pinId)
                : undefined;

              if (selWire) {
                const cA = compMap.get(selWire.fromComponentId);
                const cB = compMap.get(selWire.toComponentId);
                const role = classifyWireSemanticRole(selWire, compMap);
                const hex = resolveConfigurableWireColor(selWire, compMap, DEFAULT_WIRE_COLOR_CONFIG);
                return (
                  <div
                    className="p-2.5 rounded-lg border border-[#38BDF8]/40 bg-[#087EBA]/15 space-y-2 text-xs"
                    data-testid="right-panel-connection-details"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-slate-500"
                          style={{ backgroundColor: hex }}
                        />
                        <span>Connection Details</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleDeleteSelected}
                        className="text-[11px] text-rose-400 hover:underline font-medium"
                      >
                        Remove Wire
                      </button>
                    </div>
                    <div className="grid grid-cols-[54px_1fr] gap-y-1 text-[11px]">
                      <span className="text-slate-400">From:</span>
                      <span className="font-semibold text-slate-100">
                        {cA?.label || selWire.fromComponentId}{' '}
                        <span className="font-mono text-[#38BDF8]">({selWire.fromPinId})</span>
                      </span>
                      <span className="text-slate-400">To:</span>
                      <span className="font-semibold text-slate-100">
                        {cB?.label || selWire.toComponentId}{' '}
                        <span className="font-mono text-[#38BDF8]">({selWire.toPinId})</span>
                      </span>
                      <span className="text-slate-400">Type:</span>
                      <span className="font-mono uppercase text-emerald-400">{role}</span>
                      <span className="text-slate-400">Wire:</span>
                      <span className="font-mono text-slate-300">{hex}</span>
                    </div>
                  </div>
                );
              }

              if (selComp && selCompDef) {
                const selThermal = thermalReport.components[selComp.id];
                return (
                  <div
                    className="p-2.5 rounded-lg border border-[#1E293B] bg-[#111827] space-y-2 text-xs"
                    data-testid="right-panel-component-properties"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100 truncate">
                        {selCompDef.name}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setFocusRequestNonce((n) => n + 1)}
                          className="p-1 text-[#38BDF8] hover:bg-[#087EBA]/25 rounded"
                          title="Focus selected component in 3D"
                          aria-label="Focus selected component in 3D"
                        >
                          <Focus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setFitAllRequestNonce((n) => n + 1)}
                          className="p-1 text-slate-300 hover:bg-[#1E293B] rounded text-[10px] font-mono"
                          title="Fit entire circuit"
                        >
                          Fit
                        </button>
                      </div>
                    </div>

                    {heatmapEnabled && selThermal && (
                      <div
                        className="p-2 rounded bg-[#090E1A] text-slate-100 text-[11px] space-y-1 border"
                        style={{ borderColor: selThermal.heatHex }}
                        data-testid="inspector-thermal-card"
                      >
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className="font-semibold">
                            {selThermal.estimatedTempC}°C · {formatPowerMw(selThermal.powerMw)}
                          </span>
                          <span
                            className="uppercase text-[10px] font-bold"
                            style={{ color: selThermal.heatHex }}
                          >
                            {formatThermalSeverityLabel(selThermal.severity)}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-300">{selThermal.reasons[0]}</div>
                      </div>
                    )}

                    {/* Component Properties: Label & Color */}
                    <div className="grid grid-cols-[54px_1fr] items-center gap-1.5 text-[11px]">
                      <label htmlFor="vl-comp-label" className="text-slate-400">Label:</label>
                      <input
                        id="vl-comp-label"
                        type="text"
                        value={selComp.label}
                        onChange={(e) => {
                          const nextLabel = e.target.value;
                          onChangeLabState({
                            ...labState,
                            components: labState.components.map((c) =>
                              c.id === selComp.id ? { ...c, label: nextLabel } : c
                            ),
                          });
                        }}
                        className="px-2 py-1 text-xs bg-[#090E1A] text-slate-100 border border-[#1E293B] rounded focus:outline-none focus:border-[#38BDF8]"
                      />
                      {selComp.type === 'led' && (
                        <>
                          <label htmlFor="vl-led-color" className="text-slate-400">Color:</label>
                          <input
                            id="vl-led-color"
                            type="color"
                            value={selComp.color || '#ef4444'}
                            onChange={(e) => {
                              const nextColor = e.target.value;
                              onChangeLabState({
                                ...labState,
                                components: labState.components.map((c) =>
                                  c.id === selComp.id ? { ...c, color: nextColor } : c
                                ),
                              });
                            }}
                            className="w-8 h-6 rounded border border-[#1E293B] bg-[#090E1A] cursor-pointer"
                          />
                        </>
                      )}
                    </div>

                    {/* Pin Information Box */}
                    {selPinComp?.id === selComp.id && selPinDef && (() => {
                      const meta = resolvePinMetadata(selComp.type, selPinDef, selComp);
                      const connectedTargets = labState.wires
                        .filter(
                          (w) =>
                            (w.fromComponentId === selComp.id && w.fromPinId === selPinDef.id) ||
                            (w.toComponentId === selComp.id && w.toPinId === selPinDef.id)
                        )
                        .map((w) => {
                          const isFrom = w.fromComponentId === selComp.id && w.fromPinId === selPinDef.id;
                          const peerComp = compMap.get(isFrom ? w.toComponentId : w.fromComponentId);
                          const peerPin = isFrom ? w.toPinId : w.fromPinId;
                          return `${peerComp?.label || (isFrom ? w.toComponentId : w.fromComponentId)}:${peerPin}`;
                        });
                      return (
                        <div
                          className="p-2.5 rounded-lg bg-[#087EBA]/15 border border-[#38BDF8]/40 text-[11px] space-y-1.5"
                          data-testid="right-panel-pin-details"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#38BDF8] truncate">
                              {meta.pinName} · {meta.pinNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() => setZoomPinRequestNonce((n) => n + 1)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#38BDF8] hover:underline shrink-0"
                            >
                              <Crosshair className="w-3 h-3" />
                              <span>Zoom Pin</span>
                            </button>
                          </div>
                          <div className="grid grid-cols-[62px_1fr] gap-y-1 text-[11px]">
                            <span className="text-slate-400">Pin ID:</span>
                            <span className="font-mono text-slate-200">{meta.pinId}</span>
                            <span className="text-slate-400">Type:</span>
                            <span className="font-mono text-slate-100">{meta.pinType}</span>
                            <span className="text-slate-400">Voltage:</span>
                            <span className="font-mono text-emerald-300">{meta.voltageText}</span>
                            <span className="text-slate-400">Functions:</span>
                            <span className="text-slate-200 leading-snug">{meta.functions.join(' · ')}</span>
                            <span className="text-slate-400">Status:</span>
                            <span className={connectedTargets.length > 0 ? 'font-mono text-[#38BDF8]' : 'font-mono text-slate-400'}>
                              {connectedTargets.length > 0
                                ? `Connected → ${connectedTargets.join(', ')}`
                                : 'Unconnected'}
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Quick Pinout List for Selected Component */}
                    <div className="pt-1.5 border-t border-[#1E293B] space-y-1">
                      <div className="flex items-center justify-between text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                        <span>Pinout ({selCompDef.pins.length} pins)</span>
                        <span>Click to inspect</span>
                      </div>
                      <div className="max-h-28 overflow-y-auto dark-scrollbar space-y-0.5 pr-0.5">
                        {selCompDef.pins.map((pin) => {
                          const isSelected =
                            selectedPin?.componentId === selComp.id && selectedPin?.pinId === pin.id;
                          const wiredCount = labState.wires.filter(
                            (w) =>
                              (w.fromComponentId === selComp.id && w.fromPinId === pin.id) ||
                              (w.toComponentId === selComp.id && w.toPinId === pin.id)
                          ).length;
                          return (
                            <button
                              key={pin.id}
                              type="button"
                              onClick={() => {
                                setSelectedPin({ componentId: selComp.id, pinId: pin.id });
                                setZoomPinRequestNonce((n) => n + 1);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-1.5 py-0.5 rounded text-[11px] font-mono text-left transition-colors ${
                                isSelected
                                  ? 'bg-[#087EBA]/25 text-white border border-[#38BDF8]/40'
                                  : 'text-slate-300 hover:bg-[#1E293B]/60'
                              }`}
                            >
                              <span className="font-semibold text-[#38BDF8] truncate">{pin.label}</span>
                              <span className={wiredCount > 0 ? 'text-emerald-400 text-[10px]' : 'text-slate-500 text-[10px]'}>
                                {wiredCount > 0 ? `${wiredCount} wired` : pin.role.toUpperCase()}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              }
              return null;
            })()}

            <AnimatePresence mode="wait">
            {inspectorTab === 'sim' && (
              <motion.div
                key="inspector-tab-sim"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="space-y-4"
              >
                {/* Interactive Sensor Sliders */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-100">
                      Interactive Virtual Sensors
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {interactiveSensors.length} active
                    </span>
                  </div>

                  {interactiveSensors.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">
                      Add sensors (HC-SR04, DHT11, LDR, MQ-2, Potentiometer, Pushbutton) from the library to manipulate live inputs.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {interactiveSensors.map((comp) => {
                        const def = getPlacedComponentDef(comp);
                        return (
                          <div
                            key={comp.id}
                            className="p-2.5 rounded-lg border border-[#1E293B] bg-[#111827] space-y-2"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-100">{comp.label}</span>
                              {def.hasSlider && (
                                <span className="font-mono text-[#38BDF8] font-semibold tabular-nums">
                                  {comp.sensorValue ?? def.hasSlider.defaultValue} {def.hasSlider.unit}
                                </span>
                              )}
                            </div>

                            {def.hasSlider && (
                              <input
                                type="range"
                                aria-label={`${comp.label} ${def.hasSlider.label}`}
                                min={def.hasSlider.min}
                                max={def.hasSlider.max}
                                step={def.hasSlider.step}
                                value={comp.sensorValue ?? def.hasSlider.defaultValue}
                                onChange={(e) =>
                                  handleUpdateSensorValue(comp.id, 'sensorValue', Number(e.target.value))
                                }
                                className="w-full accent-[#38BDF8]"
                              />
                            )}

                            {def.hasSecondarySlider && (
                              <div className="space-y-1 pt-1">
                                <div className="flex items-center justify-between text-[11px] text-slate-400">
                                  <span>{def.hasSecondarySlider.label}</span>
                                  <span className="font-mono tabular-nums text-emerald-400">
                                    {comp.secondaryValue ?? def.hasSecondarySlider.defaultValue}{' '}
                                    {def.hasSecondarySlider.unit}
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  aria-label={`${comp.label} ${def.hasSecondarySlider.label}`}
                                  min={def.hasSecondarySlider.min}
                                  max={def.hasSecondarySlider.max}
                                  step={def.hasSecondarySlider.step}
                                  value={comp.secondaryValue ?? def.hasSecondarySlider.defaultValue}
                                  onChange={(e) =>
                                    handleUpdateSensorValue(
                                      comp.id,
                                      'secondaryValue',
                                      Number(e.target.value)
                                    )
                                  }
                                  className="w-full accent-emerald-400"
                                />
                              </div>
                            )}

                            {def.hasToggleAction && (
                              <button
                                type="button"
                                onClick={() => handleToggleComponentPress(comp.id)}
                                className={`w-full py-1.5 text-xs font-semibold rounded border transition-colors ${
                                  comp.pressed
                                    ? 'bg-[#087EBA] text-white border-[#38BDF8]/50'
                                    : 'bg-[#090E1A] text-slate-300 border-[#1E293B] hover:bg-[#162033]'
                                }`}
                              >
                                {comp.pressed ? 'State: HIGH / Pressed (Click to Release)' : 'State: LOW (Click to Press)'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live MCU Pin Telemetry */}
                <div className="pt-3 border-t border-[#1E293B] space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Live Pin States</span>
                    </h3>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {simOutput.totalDrawMa} mA total
                    </span>
                  </div>

                  {simOutput.pinTelemetry.length === 0 ? (
                    <p className="text-xs text-slate-400">Connect MCU pins to inspect live states.</p>
                  ) : (
                    <div className="border border-[#1E293B] rounded-lg overflow-hidden bg-[#111827]">
                      <table className="w-full text-[11px] font-mono tabular-nums">
                        <thead className="bg-[#090E1A] text-slate-400 border-b border-[#1E293B]">
                          <tr>
                            <th className="text-left px-2 py-1.5">Pin</th>
                            <th className="text-left px-2 py-1.5">Mode</th>
                            <th className="text-right px-2 py-1.5">Level</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E293B]">
                          {simOutput.pinTelemetry.slice(0, 12).map((pin) => (
                            <tr key={pin.pinKey}>
                              <td className="px-2 py-1 font-semibold text-slate-100">{pin.label}</td>
                              <td className="px-2 py-1 text-slate-400">{pin.mode}</td>
                              <td className="px-2 py-1 text-right">
                                <span
                                  className={
                                    pin.digitalHigh
                                      ? 'text-emerald-400 font-semibold'
                                      : 'text-slate-400'
                                  }
                                >
                                  {pin.voltage.toFixed(1)}V ({pin.pwmDutyPct}%)
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Live Serial Monitor Stream */}
                <div className="pt-3 border-t border-[#1E293B] space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                      <Terminal className="w-3.5 h-3.5 text-amber-400" />
                      <span>Virtual Serial Output</span>
                    </span>
                    {serialLogHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSerialLogHistory([])}
                        className="text-[11px] text-slate-400 hover:text-white"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="h-28 overflow-y-auto dark-scrollbar rounded-lg bg-[#070B14] border border-[#1E293B] p-2.5 font-mono text-[11px] text-emerald-300 space-y-0.5">
                    {serialLogHistory.length === 0 ? (
                      <div className="text-slate-500">
                        Click Run Simulation or Step to stream Serial.println() telemetry...
                      </div>
                    ) : (
                      serialLogHistory.map((line, i) => <div key={i}>{line}</div>)
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            {inspectorTab === 'guide' && (
              <motion.div
                key="inspector-tab-guide"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="space-y-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    <Zap className="w-3.5 h-3.5" />
                    <span>Get Started</span>
                  </div>
                  <p className="text-xs text-slate-400">Your Arduino & circuit essentials</p>
                </div>

                <div className="space-y-2">
                  {ARDUINO_GUIDE_CARDS.map((card) => {
                    const expanded = activeGuideId === card.id;
                    return (
                      <div
                        key={card.id}
                        className={`rounded-lg border transition-colors ${
                          expanded
                            ? 'bg-[#111827] border-[#38BDF8]/45'
                            : 'bg-[#111827]/75 border-[#1E293B] hover:border-slate-600'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveGuideId(expanded ? '' : card.id)}
                          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={`px-2 py-1 rounded border font-mono text-[10px] font-semibold shrink-0 ${card.accent}`}>
                              {card.fn}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-100 truncate">
                                {card.title}
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {card.summary}
                              </div>
                            </div>
                          </div>
                          <ChevronRight
                            className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
                              expanded ? 'rotate-90 text-[#38BDF8]' : ''
                            }`}
                          />
                        </button>
                        {expanded && (
                          <div className="px-3 pb-3 pt-1 border-t border-[#1E293B] space-y-2">
                            <p className="text-[11px] text-slate-300 leading-relaxed">
                              {card.summary}
                            </p>
                            <pre className="p-2 rounded bg-[#070B14] border border-[#1E293B] font-mono text-[10.5px] text-sky-300 overflow-x-auto">
                              {card.snippet}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-[#1E293B] space-y-2">
                  <div className="text-[11px] font-semibold text-slate-200">
                    Circuit Wiring Checklist ({labState.wires.length} wires)
                  </div>
                  <div className="space-y-1.5">
                    {labState.wires.slice(0, 6).map((w, idx) => {
                      const cA = compMap.get(w.fromComponentId);
                      const cB = compMap.get(w.toComponentId);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => {
                            setSelectedWireId(w.id);
                            setSelectedCompId(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#111827] hover:bg-[#162033] border border-[#1E293B] flex items-center justify-between gap-2 text-[11px] text-left"
                        >
                          <span className="truncate text-slate-200">
                            <span className="font-mono text-slate-500 mr-1.5">{idx + 1}.</span>
                            {cA?.label || w.fromComponentId} ({w.fromPinId}) → {cB?.label || w.toComponentId} ({w.toPinId})
                          </span>
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-slate-600"
                            style={{ backgroundColor: w.color }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}

            {inspectorTab === 'erc' && (
              <motion.div
                key="inspector-tab-erc"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="space-y-3"
                data-testid="virtual-lab-erc-panel"
              >
                {/* Summary Banner */}
                <div
                  className={`p-3 rounded-lg border text-xs space-y-2 ${
                    isCircuitSimulationVerified
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100'
                      : ercReport.passed
                      ? 'bg-[#087EBA]/15 border-[#38BDF8]/40 text-sky-100'
                      : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <div className="flex items-center gap-1.5">
                      {ercReport.passed ? (
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            isCircuitSimulationVerified ? 'text-emerald-400' : 'text-[#38BDF8]'
                          }`}
                        />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <span>
                        {isCircuitSimulationVerified
                          ? 'Circuit & Simulation Verified'
                          : ercReport.passed
                          ? 'Electrical Checks Passed · Simulation Unverified'
                          : `${errorCount} Critical Circuit Fault${errorCount === 1 ? '' : 's'} Detected`}
                      </span>
                    </div>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums opacity-90">
                    Controller Logic: {ercReport.mcuVoltage ? `${ercReport.mcuVoltage}V` : 'None'} · Est. Draw: {ercReport.estimatedCurrentMa} / {ercReport.maxRailCurrentMa} mA
                    {isCircuitSimulationVerified ? ' · Simulation Passed' : ercCheckedExplicitly ? ' · Checked' : ''}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => void handleOpenAiAutoFix()}
                      disabled={repairLoading}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded transition-colors"
                    >
                      <Wrench className="w-3 h-3" />
                      <span>{repairLoading ? 'Diagnosing...' : 'AI Auto Fix'}</span>
                    </button>
                    {repairUndoStack.length > 0 && (
                      <button
                        type="button"
                        onClick={handleUndoRepair}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 rounded transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Undo Repair</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Simulation Verification Summary Card (if verified or attempted after repair) */}
                {repairVerification && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${
                      repairVerification.verified
                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                    }`}
                    data-testid="inspector-simulation-verification"
                  >
                    <div className="font-semibold flex items-center justify-between gap-2">
                      <span>
                        {repairVerification.verified ? 'Simulation Passed' : 'Simulation Gate Failed'}
                      </span>
                      <span className="font-mono text-[10px]">
                        {repairVerification.ticksSimulated} ticks · {repairVerification.serialOutputs.length} serial
                      </span>
                    </div>
                    <p className="opacity-90 leading-snug">{repairVerification.ledDetails}</p>
                  </div>
                )}

                {/* Issue Cards */}
                {ercReport.issues.length > 0 && (
                  <div className="space-y-2">
                    {ercReport.issues.map((issue) => {
                      const exp = issueExplanations[issue.id];
                      return (
                        <div
                          key={issue.id}
                          className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                            issue.severity === 'error'
                              ? 'bg-rose-500/10 border-rose-500/35 text-rose-100'
                              : 'bg-amber-500/10 border-amber-500/35 text-amber-100'
                          }`}
                        >
                          <div className="font-semibold flex items-start justify-between gap-2">
                            <span>{issue.title}</span>
                            <span className="font-mono text-[10px] uppercase shrink-0">
                              {issue.severity}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed opacity-90">{issue.detail}</p>
                          <p className="text-[11px] font-medium text-slate-200">
                            Fix: {issue.fixSuggestion}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {issue.autoFixAction && (
                              <button
                                type="button"
                                onClick={() => handleAutoFixIssue(issue)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-[#087EBA] hover:bg-[#0B8ED1] rounded transition-colors"
                              >
                                <Wrench className="w-3 h-3" />
                                <span>Quick Fix</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleExplainIssue(issue)}
                              disabled={exp?.loading}
                              data-testid={`explain-error-btn-${issue.id}`}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-100 bg-[#090E1A] hover:bg-[#162033] border border-[#1E293B] rounded transition-colors"
                            >
                              {exp?.loading ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <HelpCircle className="w-3 h-3 text-[#38BDF8]" />
                              )}
                              <span>Explain Error</span>
                            </button>
                          </div>

                          {exp?.error && (
                            <div className="p-2 rounded bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-200">
                              {exp.error}
                            </div>
                          )}

                          {exp?.data && (
                            <div className="p-2.5 rounded bg-[#070B14] border border-[#1E293B] text-[11px] text-slate-200 space-y-1.5">
                              <div>
                                <span className="font-semibold text-[#38BDF8]">What is wrong: </span>
                                {exp.data.whatIsWrong}
                              </div>
                              <div>
                                <span className="font-semibold text-amber-300">Electrical risk: </span>
                                {exp.data.electricalRisk}
                              </div>
                              <div>
                                <span className="font-semibold text-slate-300">Why it matters: </span>
                                {exp.data.whyItMatters}
                              </div>
                              <div>
                                <span className="font-semibold text-emerald-300">How to fix: </span>
                                {exp.data.howToFix}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* AI Circuit Assistant Results */}
                <div className="pt-2 border-t border-[#1E293B] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                      <Bot className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>AI Circuit Assistant</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleRunAiCircuitCheck}
                        disabled={aiChecking}
                        className="px-2 py-1 text-[11px] font-medium text-[#38BDF8] bg-[#087EBA]/20 hover:bg-[#087EBA]/30 border border-[#38BDF8]/40 rounded"
                      >
                        {aiChecking ? 'Analyzing...' : 'Analyze Circuit'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSendToSpecialistChat(formatCircuitForAiPrompt(labState, ercReport))
                        }
                        className="px-2 py-1 text-[11px] font-medium text-slate-200 bg-[#111827] hover:bg-[#162033] border border-[#1E293B] rounded"
                        title="Open full discussion in Specialist Chat"
                      >
                        Send to Chat
                      </button>
                    </div>
                  </div>

                  {aiError && (
                    <div className="p-2.5 rounded border border-rose-500/40 bg-rose-500/15 text-xs text-rose-200">
                      {aiError}
                    </div>
                  )}

                  {aiAnalysis ? (
                    <div className="p-3 rounded-lg border border-[#1E293B] bg-[#111827] text-slate-100 text-xs max-h-64 overflow-y-auto dark-scrollbar">
                      <MarkdownRenderer content={aiAnalysis} messageId="vl-ai-check" />
                    </div>
                  ) : (
                    !aiChecking && (
                      <p className="text-[11px] text-slate-400">
                        Click <strong>AI Check</strong> to run Gemini connection analysis on your wiring netlist, voltage levels, and code.
                      </p>
                    )
                  )}
                </div>
              </motion.div>
            )}

            {inspectorTab === 'scope' && (
              <motion.div
                key="inspector-tab-scope"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
              >
                <VirtualLabLogicScope
                  frames={logicFrames}
                  availablePins={availableGpioPins}
                  selectedPinKeys={tracedPinKeys}
                  paused={scopePaused}
                  isSimRunning={isSimRunning}
                  compact
                  onTogglePin={handleToggleTracedPin}
                  onSelectPresetPins={handleSelectPresetPins}
                  onTogglePause={() => setScopePaused((p) => !p)}
                  onClear={() => setLogicFrames([])}
                  onAnalyzeTiming={(prompt) => onSendToSpecialistChat(prompt)}
                />
              </motion.div>
            )}

            {inspectorTab === 'code' && (
              <motion.div
                key="inspector-tab-code"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="space-y-3"
                data-testid="virtual-lab-code-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-100">
                      Code-to-Simulation (.ino / .hex)
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Edit sketch logic or upload an Arduino .hex / .ino file.
                    </p>
                  </div>
                  <input
                    ref={hexInputRef}
                    type="file"
                    accept=".hex,.ino,.cpp,.c,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadCodeOrHex(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => hexInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#38BDF8] bg-[#087EBA]/20 hover:bg-[#087EBA]/30 border border-[#38BDF8]/40 rounded transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload .hex / .ino</span>
                  </button>
                </div>

                {hexStatusMsg && (
                  <div className="p-2 rounded border border-[#38BDF8]/40 bg-[#087EBA]/15 text-[11px] font-mono text-sky-200">
                    {hexStatusMsg}
                  </div>
                )}

                <textarea
                  value={labState.code}
                  onChange={(e) =>
                    onChangeLabState({
                      ...labState,
                      code: e.target.value,
                    })
                  }
                  rows={16}
                  aria-label="Virtual Lab Arduino Code Editor"
                  spellCheck={false}
                  className="w-full p-3 rounded-lg bg-[#070B14] text-slate-100 font-mono text-[11px] leading-relaxed border border-[#1E293B] focus:outline-none focus:border-[#38BDF8]"
                />

                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Supports pinMode, digitalWrite, analogWrite, servo.write, lcd.print, tone, Serial.println</span>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorTab('sim');
                      if (!isSimRunning) handleToggleSimulation();
                    }}
                    className="inline-flex items-center gap-1 text-emerald-400 font-semibold hover:underline shrink-0"
                  >
                    <Layers className="w-3 h-3" />
                    <span>Run Code in Lab</span>
                  </button>
                </div>
              </motion.div>
            )}
            </AnimatePresence>
          </div>
        </aside>
      </div>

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
        onRetry={() => void handleOpenAiAutoFix()}
        onUseDeterministicRepair={handleUseDeterministicRepair}
      />
    </div>
  );
};
