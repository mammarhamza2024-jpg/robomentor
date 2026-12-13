import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  Focus,
  Layers,
  Maximize2,
  Move,
  Orbit,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Tag,
  Trash2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AssemblyStep,
  buildAssemblyTutorial,
  classifyWireSemanticRole,
  DEFAULT_WIRE_COLOR_CONFIG,
  resolveConfigurableWireColor,
  WIRE_ROLE_META,
  WireColorConfig,
  WireSemanticRole,
} from '../lib/circuit3DGenerator';
import {
  buildComponentModel3D,
  buildWire3D,
  ComponentModel3D,
  createSharedCircuitMaterials,
  Wire3DVisual,
  WireObstacleBox,
  worldXZToCanvas,
} from '../lib/threeCircuit';
import { SimulationTickOutput } from '../lib/virtualLabEngine';
import {
  CircuitThermalReport,
  formatPowerMw,
  formatThermalSeverityLabel,
  THERMAL_SCALE_STOPS,
} from '../lib/thermalHeatmap';
import {
  COMPONENT_DEF_MAP,
  getPlacedComponentDef,
  PlacedComponent,
  resolvePinMetadata,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualWire,
} from '../lib/virtualLabLibrary';
import { Flame } from 'lucide-react';

export type CameraPreset = 'iso' | 'front' | 'back' | 'left' | 'right' | 'top' | 'free';

export interface SelectedPinRef {
  componentId: string;
  pinId: string;
}

export interface Circuit3DViewportProps {
  labState: VirtualLabWorkspaceState;
  simOutput?: SimulationTickOutput;
  isSimRunning?: boolean;
  interactiveMode?: boolean;
  heatmapEnabled?: boolean;
  thermalReport?: CircuitThermalReport;
  selectedCompId?: string | null;
  selectedWireId?: string | null;
  selectedPin?: SelectedPinRef | null;
  wiringFrom?: SelectedPinRef | null;
  faultComponentIds?: Set<string>;
  faultWireIds?: Set<string>;
  heightClassName?: string;
  borderless?: boolean;
  initialAssemblyMode?: boolean;
  focusRequestNonce?: number;
  zoomPinRequestNonce?: number;
  fitAllRequestNonce?: number;
  onSelectComponent?: (compId: string | null) => void;
  onSelectWire?: (wireId: string | null) => void;
  onSelectPin?: (pin: SelectedPinRef | null) => void;
  onPinClick?: (compId: string, pinId: string) => void;
  onMoveComponent?: (compId: string, nextX: number, nextY: number) => void;
  onDropComponent?: (type: VirtualComponentType, canvasX: number, canvasY: number) => void;
  onToggleInteractivePart?: (compId: string) => void;
  onDeleteSelected?: () => void;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; dir: [number, number, number] }
> = {
  iso: { pos: [0, 14.5, 14.8], target: [0, 0.25, 0], dir: [0, 0.68, 0.73] },
  front: { pos: [0, 5.5, 20.5], target: [0, 0.4, 0], dir: [0, 0.26, 0.965] },
  back: { pos: [0, 5.5, -20.5], target: [0, 0.4, 0], dir: [0, 0.26, -0.965] },
  left: { pos: [-21, 6.2, 0], target: [0, 0.4, 0], dir: [-0.96, 0.28, 0] },
  right: { pos: [21, 6.2, 0], target: [0, 0.4, 0], dir: [0.96, 0.28, 0] },
  top: { pos: [0.01, 22.5, 0.01], target: [0, 0, 0], dir: [0.001, 0.999, 0.001] },
  free: { pos: [9.5, 11.5, 13.5], target: [0, 0.2, 0], dir: [0.47, 0.57, 0.67] },
};

const SEMANTIC_TYPE_DISPLAY: Record<WireSemanticRole, string> = {
  vcc: 'Power Supply (VCC)',
  gnd: 'Ground Reference (GND)',
  signal: 'Digital / PWM Signal',
  data: 'Sensor Data / Analog',
  comm: 'Communication Bus (I2C/SPI/UART)',
};

function describeHexColorName(hex: string): string {
  const clean = hex.toLowerCase();
  if (clean === '#ef4444' || clean === '#dc2626') return 'Red';
  if (clean === '#1e293b' || clean === '#0f172a' || clean === '#000000') return 'Black';
  if (clean === '#eab308' || clean === '#f59e0b') return 'Yellow';
  if (clean === '#16a34a' || clean === '#059669') return 'Green';
  if (clean === '#087eba' || clean === '#0284c7' || clean === '#2563eb') return 'Blue';
  return hex.toUpperCase();
}

export default function Circuit3DViewport({
  labState,
  simOutput,
  isSimRunning = false,
  interactiveMode = false,
  heatmapEnabled = false,
  thermalReport,
  selectedCompId: externalSelectedCompId,
  selectedWireId: externalSelectedWireId,
  selectedPin: externalSelectedPin,
  wiringFrom,
  faultComponentIds,
  faultWireIds,
  heightClassName = 'h-[480px]',
  borderless = false,
  initialAssemblyMode = false,
  focusRequestNonce,
  zoomPinRequestNonce,
  fitAllRequestNonce,
  onSelectComponent,
  onSelectWire,
  onSelectPin,
  onPinClick,
  onMoveComponent,
  onDropComponent,
  onToggleInteractivePart,
  onDeleteSelected,
}: Circuit3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Internal fallback selection state when viewport is used standalone (Catalog / Circuit Design)
  const [internalSelectedCompId, setInternalSelectedCompId] = useState<string | null>(null);
  const [internalSelectedWireId, setInternalSelectedWireId] = useState<string | null>(null);
  const [internalSelectedPin, setInternalSelectedPin] = useState<SelectedPinRef | null>(null);

  const selectedCompId = externalSelectedCompId !== undefined ? externalSelectedCompId : internalSelectedCompId;
  const selectedWireId = externalSelectedWireId !== undefined ? externalSelectedWireId : internalSelectedWireId;
  const selectedPin = externalSelectedPin !== undefined ? externalSelectedPin : internalSelectedPin;

  const setSelectedComp = (id: string | null) => {
    setInternalSelectedCompId(id);
    onSelectComponent?.(id);
  };
  const setSelectedWire = (id: string | null) => {
    setInternalSelectedWireId(id);
    onSelectWire?.(id);
  };
  const setSelectedPin = (pin: SelectedPinRef | null) => {
    setInternalSelectedPin(pin);
    onSelectPin?.(pin);
  };

  const [interactionTool, setInteractionTool] = useState<'orbit' | 'move'>('orbit');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');
  const [showPinLabels, setShowPinLabels] = useState(true);
  const [hiddenCompIds, setHiddenCompIds] = useState<Set<string>>(() => new Set());
  const [isolateNetMode, setIsolateNetMode] = useState(false);
  const [showVisibilityPanel, setShowVisibilityPanel] = useState(false);
  const [showColorPanel, setShowColorPanel] = useState(false);
  const [wireColorConfig, setWireColorConfig] = useState<WireColorConfig>(DEFAULT_WIRE_COLOR_CONFIG);

  const [assemblyMode, setAssemblyMode] = useState(initialAssemblyMode);
  const [assemblyStepIdx, setAssemblyStepIdx] = useState(0);
  const [assemblyAutoPlay, setAssemblyAutoPlay] = useState(false);

  const [hoverHint, setHoverHint] = useState<string | null>(null);
  const [hoveredPin, setHoveredPin] = useState<SelectedPinRef | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const compMap = useMemo(
    () => new Map(labState.components.map((c) => [c.id, c])),
    [labState.components]
  );

  const assemblySteps: AssemblyStep[] = useMemo(
    () => buildAssemblyTutorial(labState),
    [labState]
  );

  useEffect(() => {
    if (assemblyStepIdx >= assemblySteps.length && assemblySteps.length > 0) {
      setAssemblyStepIdx(assemblySteps.length - 1);
    }
  }, [assemblySteps.length, assemblyStepIdx]);

  useEffect(() => {
    if (!assemblyMode || !assemblyAutoPlay) return;
    const timer = window.setInterval(() => {
      setAssemblyStepIdx((prev) => {
        if (prev + 1 >= assemblySteps.length) {
          setAssemblyAutoPlay(false);
          return prev;
        }
        return prev + 1;
      });
    }, 2400);
    return () => window.clearInterval(timer);
  }, [assemblyMode, assemblyAutoPlay, assemblySteps.length]);

  const activeAssemblyStep = assemblyMode ? assemblySteps[assemblyStepIdx] : undefined;

  // Refs synced cleanly into the WebGL animation / event closure
  const latestPropsRef = useRef({
    labState,
    simOutput,
    isSimRunning,
    interactiveMode,
    heatmapEnabled,
    thermalReport,
    selectedCompId,
    selectedWireId,
    selectedPin,
    hoveredPin,
    wiringFrom,
    faultComponentIds,
    faultWireIds,
    interactionTool,
    showPinLabels,
    hiddenCompIds,
    isolateNetMode,
    wireColorConfig,
    activeAssemblyStep,
    cameraPreset,
    compMap,
    onSelectComponent,
    onSelectWire,
    onSelectPin,
    onPinClick,
    onMoveComponent,
  });
  latestPropsRef.current = {
    labState,
    simOutput,
    isSimRunning,
    interactiveMode,
    heatmapEnabled,
    thermalReport,
    selectedCompId,
    selectedWireId,
    selectedPin,
    hoveredPin,
    wiringFrom,
    faultComponentIds,
    faultWireIds,
    interactionTool,
    showPinLabels,
    hiddenCompIds,
    isolateNetMode,
    wireColorConfig,
    activeAssemblyStep,
    cameraPreset,
    compMap,
    onSelectComponent,
    onSelectWire,
    onSelectPin,
    onPinClick,
    onMoveComponent,
  };

  // Camera transition target ref
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; active: boolean }>({
    pos: new THREE.Vector3(...CAMERA_PRESETS.iso.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.iso.target),
    active: false,
  });

  // Scene imperative controller refs
  const sceneSyncRef = useRef<{
    rebuildSceneGraph: () => void;
    refreshVisualStates: () => void;
    requestRender: () => void;
    fitEntireCircuit: () => void;
    setCameraPresetView: (preset: CameraPreset) => void;
    focusComponentById: (compId: string) => void;
    zoomToPinRef: (pinRef: SelectedPinRef) => void;
    zoomCamera: (factor: number) => void;
    setFreeOrbit: (free: boolean) => void;
    resolveDropToCanvas: (clientX: number, clientY: number, widthPx: number, heightPx: number) => { x: number; y: number } | null;
    animateWireId: string | null;
    wireAnimProgress: number;
  }>({
    rebuildSceneGraph: () => {},
    refreshVisualStates: () => {},
    requestRender: () => {},
    fitEntireCircuit: () => {},
    setCameraPresetView: () => {},
    focusComponentById: () => {},
    zoomToPinRef: () => {},
    zoomCamera: () => {},
    setFreeOrbit: () => {},
    resolveDropToCanvas: () => null,
    animateWireId: null,
    wireAnimProgress: 1,
  });

  const applyCameraPreset = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    sceneSyncRef.current.setFreeOrbit(preset === 'free');
    sceneSyncRef.current.setCameraPresetView(preset);
  }, []);

  const handleFitEntireCircuit = useCallback(() => {
    setCameraPreset('iso');
    sceneSyncRef.current.setFreeOrbit(false);
    sceneSyncRef.current.fitEntireCircuit();
  }, []);

  const handleFocusSelectedComponent = useCallback(() => {
    if (!selectedCompId) return;
    sceneSyncRef.current.focusComponentById(selectedCompId);
  }, [selectedCompId]);

  const handleZoomToSelectedPin = useCallback(() => {
    if (!selectedPin) return;
    sceneSyncRef.current.zoomToPinRef(selectedPin);
  }, [selectedPin]);

  // Mount Three.js WebGLRenderer, Scene, RoomEnvironment, OrbitControls, Workbench
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL context unavailable.');
      return;
    }

    // Detect software GL (SwiftShader/llvmpipe) to throttle DPR & shadows cleanly
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|Softpipe/i.test(rendererStr);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 480, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090e1a);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      160
    );
    camera.position.set(...CAMERA_PRESETS.iso.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.minDistance = 2.4;
    controls.maxDistance = 48;
    controls.minPolarAngle = 0.02;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.target.set(...CAMERA_PRESETS.iso.target);
    controls.update();

    // Immediately cancel automated camera transitions when the user interacts
    const cancelGoalOnUserInput = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelGoalOnUserInput);

    // Calibrated 3-point studio engineering lighting rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0b1220, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffcf5, 1.55);
    keyLight.position.set(11, 20, 13);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.left = -18;
      keyLight.shadow.camera.right = 18;
      keyLight.shadow.camera.top = 16;
      keyLight.shadow.camera.bottom = -16;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.52);
    rimLight.position.set(-15, 11, -13);
    scene.add(rimLight);

    // High-contrast dark engineering dot & coordinate ESD workbench mat
    const benchCanvas = document.createElement('canvas');
    benchCanvas.width = 1024;
    benchCanvas.height = 1024;
    const bCtx = benchCanvas.getContext('2d');
    if (bCtx) {
      bCtx.fillStyle = '#0a111d';
      bCtx.fillRect(0, 0, 1024, 1024);

      // Subtle minor lines
      bCtx.strokeStyle = 'rgba(30, 41, 59, 0.42)';
      bCtx.lineWidth = 1;
      for (let i = 0; i <= 1024; i += 64) {
        bCtx.beginPath();
        bCtx.moveTo(i, 0);
        bCtx.lineTo(i, 1024);
        bCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(0, i);
        bCtx.lineTo(1024, i);
        bCtx.stroke();
      }

      // Precision engineering coordinate dots
      for (let gx = 0; gx < 1024; gx += 32) {
        for (let gy = 0; gy < 1024; gy += 32) {
          const isMajor = gx % 256 === 0 && gy % 256 === 0;
          bCtx.fillStyle = isMajor ? 'rgba(56, 189, 248, 0.35)' : 'rgba(148, 163, 184, 0.24)';
          bCtx.fillRect(gx - (isMajor ? 2 : 1), gy - (isMajor ? 2 : 1), isMajor ? 4 : 2, isMajor ? 4 : 2);
        }
      }
    }
    const benchTex = new THREE.CanvasTexture(benchCanvas);
    benchTex.colorSpace = THREE.SRGBColorSpace;
    benchTex.wrapS = THREE.RepeatWrapping;
    benchTex.wrapT = THREE.RepeatWrapping;
    benchTex.repeat.set(7, 4.2);
    benchTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const benchGeo = new THREE.BoxGeometry(34, 0.25, 20);
    const benchMat = new THREE.MeshStandardMaterial({
      map: benchTex,
      roughness: 0.84,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const benchMesh = new THREE.Mesh(benchGeo, benchMat);
    benchMesh.position.set(0, -0.125, 0);
    benchMesh.receiveShadow = true;
    scene.add(benchMesh);

    const rimTrimGeo = new THREE.BoxGeometry(34.4, 0.22, 20.4);
    const rimTrimMat = new THREE.MeshStandardMaterial({
      color: 0x152033,
      roughness: 0.48,
      metalness: 0.4,
    });
    const rimTrim = new THREE.Mesh(rimTrimGeo, rimTrimMat);
    rimTrim.position.set(0, -0.15, 0);
    scene.add(rimTrim);

    const circuitRoot = new THREE.Group();
    scene.add(circuitRoot);

    const wiresGroup = new THREE.Group();
    circuitRoot.add(wiresGroup);

    const sharedMaterials = createSharedCircuitMaterials();
    const modelsMap = new Map<string, ComponentModel3D>();
    let wireVisuals: Wire3DVisual[] = [];

    const clearWires = () => {
      for (const wv of wireVisuals) {
        wiresGroup.remove(wv.group);
        wv.dispose();
      }
      wireVisuals = [];
    };

    const rebuildWires = () => {
      clearWires();
      const props = latestPropsRef.current;
      const {
        labState: st,
        selectedCompId: selComp,
        selectedWireId: selWire,
        faultWireIds: fWires,
        hiddenCompIds: hidden,
        isolateNetMode: isolate,
        wireColorConfig: colCfg,
        activeAssemblyStep: step,
        compMap: cMap,
      } = props;

      const visibleWireSet = step ? new Set(step.revealWireIds) : null;

      // Build obstacle bounding boxes for all visible components so wires route cleanly around bodies
      const obstacles: WireObstacleBox[] = [];
      for (const [compId, model] of modelsMap) {
        if (hidden.has(compId)) continue;
        obstacles.push({
          componentId: compId,
          minX: model.group.position.x - model.footprint.halfW,
          maxX: model.group.position.x + model.footprint.halfW,
          minZ: model.group.position.z - model.footprint.halfD,
          maxZ: model.group.position.z + model.footprint.halfD,
          topY: model.footprint.topY,
        });
      }

      st.wires.forEach((wire, idx) => {
        if (visibleWireSet && !visibleWireSet.has(wire.id)) return;
        if (hidden.has(wire.fromComponentId) || hidden.has(wire.toComponentId)) return;

        const mA = modelsMap.get(wire.fromComponentId);
        const mB = modelsMap.get(wire.toComponentId);
        if (!mA || !mB) return;

        const anchorA = mA.pinAnchors.get(wire.fromPinId);
        const anchorB = mB.pinAnchors.get(wire.toPinId);
        if (!anchorA || !anchorB) return;

        const startWorld = anchorA.localPos.clone().add(mA.group.position);
        const endWorld = anchorB.localPos.clone().add(mB.group.position);

        const isSel = selWire === wire.id;
        const isFault = fWires?.has(wire.id) ?? false;
        const isConnectedToSelectedComp =
          selComp !== null &&
          selComp !== undefined &&
          (wire.fromComponentId === selComp || wire.toComponentId === selComp);

        const isDimmed = Boolean(
          isolate &&
            selComp &&
            !isConnectedToSelectedComp &&
            !isSel
        );

        const isAnimatedTarget = sceneSyncRef.current.animateWireId === wire.id;
        const drawProgress = isAnimatedTarget ? sceneSyncRef.current.wireAnimProgress : 1;

        const resolvedColor = resolveConfigurableWireColor(wire, cMap, colCfg);

        const visual = buildWire3D({
          wireId: wire.id,
          fromComponentId: wire.fromComponentId,
          toComponentId: wire.toComponentId,
          startWorld,
          endWorld,
          color: resolvedColor,
          isSelected: isSel,
          isFault,
          isDimmed,
          isHighlighted: Boolean(isConnectedToSelectedComp || step?.wireIdToAnimate === wire.id),
          drawProgress,
          dupontBootMaterial: sharedMaterials.dupontBoot,
          archIndex: idx,
          obstacles,
        });
        wiresGroup.add(visual.group);
        wireVisuals.push(visual);
      });
    };

    const refreshVisualStates = () => {
      const props = latestPropsRef.current;
      const {
        labState: st,
        selectedCompId: selComp,
        selectedWireId: selWire,
        selectedPin: selPin,
        hoveredPin: hovPin,
        faultComponentIds: fComps,
        hiddenCompIds: hidden,
        activeAssemblyStep: step,
        wiringFrom: wFrom,
        showPinLabels: showLabels,
        heatmapEnabled: isHeatmap,
        thermalReport: tReport,
      } = props;

      const camDist = camera.position.distanceTo(controls.target);
      const revealedComps = step ? new Set(step.revealComponentIds) : null;
      const focusedComps = step ? new Set(step.focusComponentIds) : null;
      const activeWire = selWire ? st.wires.find((w) => w.id === selWire) : undefined;

      for (const [compId, model] of modelsMap) {
        const isHidden =
          hidden.has(compId) ||
          (revealedComps !== null && !revealedComps.has(compId));

        const highlightedPins = new Set<string>();
        if (step) {
          for (const hp of step.highlightPins) {
            if (hp.componentId === compId) highlightedPins.add(hp.pinId);
          }
        }
        // Highlight both endpoint pins when a wire is selected
        if (activeWire) {
          if (activeWire.fromComponentId === compId) highlightedPins.add(activeWire.fromPinId);
          if (activeWire.toComponentId === compId) highlightedPins.add(activeWire.toPinId);
        }

        const tMetric = tReport?.components[compId];

        model.setVisualState({
          selected: selComp === compId,
          fault: fComps?.has(compId) ?? false,
          dimmed: isHidden,
          focused: focusedComps?.has(compId) ?? false,
          showPinLabels: showLabels,
          highlightedPins,
          selectedPinId: selPin?.componentId === compId ? selPin.pinId : null,
          hoveredPinId: hovPin?.componentId === compId ? hovPin.pinId : null,
          activeWireOriginPin: wFrom?.componentId === compId ? wFrom.pinId : null,
          cameraDistance: camDist,
          thermal:
            isHeatmap && tMetric
              ? {
                  enabled: true,
                  tempC: tMetric.estimatedTempC,
                  powerMw: tMetric.powerMw,
                  intensity: tMetric.heatIntensity,
                  severityLabel: formatThermalSeverityLabel(tMetric.severity),
                  heatHex: tMetric.heatHex,
                }
              : undefined,
        });
      }

      rebuildWires();
    };

    const rebuildSceneGraph = () => {
      for (const model of modelsMap.values()) {
        circuitRoot.remove(model.group);
        model.dispose();
      }
      modelsMap.clear();

      for (const comp of latestPropsRef.current.labState.components) {
        const model = buildComponentModel3D(comp, sharedMaterials);
        circuitRoot.add(model.group);
        modelsMap.set(comp.id, model);
      }

      refreshVisualStates();
      sceneSyncRef.current.requestRender();
    };

    const setCameraPresetView = (preset: CameraPreset) => {
      const box = new THREE.Box3();
      let count = 0;
      for (const model of modelsMap.values()) {
        if (!model.group.visible) continue;
        box.expandByObject(model.group);
        count++;
      }
      const presetCfg = CAMERA_PRESETS[preset];
      if (count === 0 || box.isEmpty()) {
        cameraGoalRef.current = {
          pos: new THREE.Vector3(...presetCfg.pos),
          target: new THREE.Vector3(...presetCfg.target),
          active: true,
        };
        sceneSyncRef.current.requestRender();
        return;
      }

      const center = new THREE.Vector3();
      const sphere = new THREE.Sphere();
      box.getCenter(center);
      box.getBoundingSphere(sphere);

      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const radius = Math.max(2.6, sphere.radius);
      const dist = (radius / Math.sin(fovRad / 2)) * 1.08;
      const dir = new THREE.Vector3(...presetCfg.dir).normalize();
      const target = new THREE.Vector3(center.x, Math.max(0.2, center.y * 0.4), center.z);

      cameraGoalRef.current = {
        pos: target.clone().add(dir.multiplyScalar(dist)),
        target,
        active: true,
      };
      sceneSyncRef.current.requestRender();
    };

    const fitEntireCircuit = () => {
      setCameraPresetView('iso');
    };

    const zoomCamera = (factor: number) => {
      const target = controls.target.clone();
      const offset = camera.position.clone().sub(target);
      const nextDist = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
      offset.setLength(nextDist);
      cameraGoalRef.current = {
        pos: target.clone().add(offset),
        target,
        active: true,
      };
      sceneSyncRef.current.requestRender();
    };

    const focusComponentById = (compId: string) => {
      const model = modelsMap.get(compId);
      if (!model) return;
      const box = new THREE.Box3().setFromObject(model.group);
      const center = new THREE.Vector3();
      const sphere = new THREE.Sphere();
      box.getCenter(center);
      box.getBoundingSphere(sphere);

      const radius = Math.max(1.3, sphere.radius);
      const dist = radius * 2.9;
      cameraGoalRef.current = {
        pos: center.clone().add(new THREE.Vector3(dist * 0.25, dist * 0.72, dist * 0.78)),
        target: new THREE.Vector3(center.x, Math.max(0.25, center.y * 0.6), center.z),
        active: true,
      };
      sceneSyncRef.current.requestRender();
    };

    const zoomToPinRef = (pinRef: SelectedPinRef) => {
      const model = modelsMap.get(pinRef.componentId);
      const anchor = model?.pinAnchors.get(pinRef.pinId);
      if (!model || !anchor) return;
      const worldPin = anchor.localPos.clone().add(model.group.position);
      cameraGoalRef.current = {
        pos: worldPin.clone().add(new THREE.Vector3(1.1, 2.35, 2.55)),
        target: worldPin.clone(),
        active: true,
      };
      sceneSyncRef.current.requestRender();
    };

    const setFreeOrbit = (free: boolean) => {
      controls.maxPolarAngle = free ? Math.PI * 0.92 : Math.PI * 0.475;
    };

    // Raycasting & 3D pointer interaction (Pin clicking, Wire selecting, Component dragging)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const dragIntersect = new THREE.Vector3();

    let pointerDownPos: { x: number; y: number } | null = null;
    let draggingCompId: string | null = null;
    let dragOffset = new THREE.Vector3();

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    };

    const getRaycastHit = (clientX: number, clientY: number) => {
      updateNdc(clientX, clientY);
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(circuitRoot.children, true);
      // Prioritize pins over wires over component bodies
      const pinHit = hits.find((h) => h.object.userData?.hitType === 'pin');
      if (pinHit) return pinHit;
      const wireHit = hits.find((h) => h.object.userData?.hitType === 'wire');
      const compHit = hits.find((h) => h.object.userData?.hitType === 'component');
      if (wireHit && (!compHit || wireHit.distance <= compHit.distance + 0.15)) {
        return wireHit;
      }
      return compHit || hits[0] || null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      const props = latestPropsRef.current;
      const shouldDrag =
        props.interactiveMode &&
        (props.interactionTool === 'move' || e.shiftKey);

      if (shouldDrag) {
        const hit = getRaycastHit(e.clientX, e.clientY);
        const compId = hit?.object.userData?.componentId as string | undefined;
        if (compId && hit?.object.userData?.hitType !== 'pin') {
          const model = modelsMap.get(compId);
          if (model && raycaster.ray.intersectPlane(floorPlane, dragIntersect)) {
            draggingCompId = compId;
            dragOffset.copy(model.group.position).sub(dragIntersect);
            controls.enabled = false;
            setSelectedComp(compId);
            setSelectedWire(null);
            setSelectedPin(null);
            renderer.domElement.style.cursor = 'grabbing';
          }
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const props = latestPropsRef.current;

      if (draggingCompId) {
        updateNdc(e.clientX, e.clientY);
        raycaster.setFromCamera(pointerNdc, camera);
        if (raycaster.ray.intersectPlane(floorPlane, dragIntersect)) {
          const model = modelsMap.get(draggingCompId);
          if (model) {
            model.group.position.x = THREE.MathUtils.clamp(dragIntersect.x + dragOffset.x, -12, 12);
            model.group.position.z = THREE.MathUtils.clamp(dragIntersect.z + dragOffset.z, -6.5, 6.5);
            rebuildWires();
            sceneSyncRef.current.requestRender();
          }
        }
        return;
      }

      const setHoveredPinIfChanged = (next: SelectedPinRef | null) => {
        const cur = props.hoveredPin;
        if (cur?.componentId === next?.componentId && cur?.pinId === next?.pinId) return;
        setHoveredPin(next);
      };

      const hit = getRaycastHit(e.clientX, e.clientY);
      if (!hit) {
        setHoverHint(null);
        setHoveredPinIfChanged(null);
        renderer.domElement.style.cursor =
          props.interactionTool === 'move' ? 'grab' : 'default';
        return;
      }
      const ud = hit.object.userData;
      if (ud?.hitType === 'pin') {
        const c = props.compMap.get(ud.componentId);
        const pDef = c ? getPlacedComponentDef(c)?.pins.find((p) => p.id === ud.pinId) : undefined;
        const meta = c && pDef ? resolvePinMetadata(c.type, pDef, c) : undefined;
        setHoverHint(
          meta
            ? `PIN: ${c?.label || ud.componentId} · ${meta.pinName} (${meta.pinNumber}) · ${meta.voltageText}`
            : `PIN: ${ud.componentLabel || ud.componentId} · ${ud.pinLabel || ud.pinId} (${ud.pinRole})`
        );
        setHoveredPinIfChanged({ componentId: ud.componentId, pinId: ud.pinId });
        renderer.domElement.style.cursor = props.interactiveMode ? 'crosshair' : 'pointer';
      } else if (ud?.hitType === 'wire') {
        setHoveredPinIfChanged(null);
        const w = props.labState.wires.find((item) => item.id === ud.wireId);
        if (w) {
          const cA = props.compMap.get(w.fromComponentId);
          const cB = props.compMap.get(w.toComponentId);
          const role = classifyWireSemanticRole(w, props.compMap);
          setHoverHint(
            `WIRE (${role.toUpperCase()}): ${cA?.label || w.fromComponentId}:${w.fromPinId} → ${cB?.label || w.toComponentId}:${w.toPinId}`
          );
        }
        renderer.domElement.style.cursor = 'pointer';
      } else if (ud?.hitType === 'component') {
        setHoveredPinIfChanged(null);
        const c = props.compMap.get(ud.componentId);
        setHoverHint(c ? `${c.label} (${(c ? getPlacedComponentDef(c)?.name : undefined) || c.type})` : null);
        renderer.domElement.style.cursor =
          props.interactiveMode && props.interactionTool === 'move' ? 'grab' : 'pointer';
      } else {
        setHoveredPinIfChanged(null);
      }
    };

    const onPointerLeave = () => {
      setHoverHint(null);
      setHoveredPin((cur) => (cur ? null : cur));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (draggingCompId) {
        const model = modelsMap.get(draggingCompId);
        const comp = latestPropsRef.current.compMap.get(draggingCompId);
        const def = comp ? getPlacedComponentDef(comp) : undefined;
        if (model && comp && def) {
          const next = worldXZToCanvas(model.group.position.x, model.group.position.z, def.width, def.height);
          latestPropsRef.current.onMoveComponent?.(comp.id, next.x, next.y);
        }
        draggingCompId = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = 'default';
        return;
      }

      if (!pointerDownPos) return;
      const distMoved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (distMoved > 6) return;

      const hit = getRaycastHit(e.clientX, e.clientY);
      const props = latestPropsRef.current;

      if (!hit) {
        setSelectedComp(null);
        setSelectedWire(null);
        setSelectedPin(null);
        return;
      }

      const ud = hit.object.userData;
      if (ud?.hitType === 'pin') {
        setSelectedPin({ componentId: ud.componentId, pinId: ud.pinId });
        setSelectedComp(ud.componentId);
        setSelectedWire(null);
        if (props.interactiveMode && props.onPinClick) {
          props.onPinClick(ud.componentId, ud.pinId);
        }
        return;
      }

      if (ud?.hitType === 'wire') {
        setSelectedWire(ud.wireId);
        setSelectedComp(null);
        setSelectedPin(null);
        return;
      }

      if (ud?.hitType === 'component') {
        setSelectedComp(ud.componentId);
        setSelectedWire(null);
        setSelectedPin(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointerup', onPointerUp);

    // Demand-driven + active simulation/animation RAF loop
    let rafId = 0;
    let renderRequested = true;
    const clock = new THREE.Clock();

    const requestRender = () => {
      renderRequested = true;
    };

    const resolveDropToCanvas = (
      clientX: number,
      clientY: number,
      widthPx: number,
      heightPx: number
    ): { x: number; y: number } | null => {
      updateNdc(clientX, clientY);
      raycaster.setFromCamera(pointerNdc, camera);
      const hitPt = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(floorPlane, hitPt)) return null;
      const clampedX = THREE.MathUtils.clamp(hitPt.x, -12.5, 12.5);
      const clampedZ = THREE.MathUtils.clamp(hitPt.z, -6.5, 6.5);
      return worldXZToCanvas(clampedX, clampedZ, widthPx, heightPx);
    };

    sceneSyncRef.current.rebuildSceneGraph = rebuildSceneGraph;
    sceneSyncRef.current.refreshVisualStates = refreshVisualStates;
    sceneSyncRef.current.requestRender = requestRender;
    sceneSyncRef.current.fitEntireCircuit = fitEntireCircuit;
    sceneSyncRef.current.setCameraPresetView = setCameraPresetView;
    sceneSyncRef.current.focusComponentById = focusComponentById;
    sceneSyncRef.current.zoomToPinRef = zoomToPinRef;
    sceneSyncRef.current.zoomCamera = zoomCamera;
    sceneSyncRef.current.setFreeOrbit = setFreeOrbit;
    sceneSyncRef.current.resolveDropToCanvas = resolveDropToCanvas;

    controls.addEventListener('change', requestRender);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      cancelAnimationFrame(rafId);
      setWebglError('WebGL context lost — restoring workspace...');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    let resizeRafId = 0;
    let lastObservedWidth = container.clientWidth;
    let lastObservedHeight = container.clientHeight;
    const applyResize = () => {
      resizeRafId = 0;
      if (!container) return;
      const wPx = Math.max(1, container.clientWidth);
      const hPx = Math.max(1, container.clientHeight);
      if (wPx === lastObservedWidth && hPx === lastObservedHeight) return;
      lastObservedWidth = wPx;
      lastObservedHeight = hPx;
      camera.aspect = wPx / hPx;
      camera.updateProjectionMatrix();
      renderer.setSize(wPx, hPx, false);
      requestRender();
    };
    const onResize = () => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(applyResize);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    // Build initial scene and auto-frame
    rebuildSceneGraph();
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    fitEntireCircuit();

    let prevTime = 0;
    let lastLodDist = camera.position.distanceTo(controls.target);
    let lastShowLabels = latestPropsRef.current.showPinLabels;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      const delta = Math.min(0.05, Math.max(0.001, elapsed - prevTime));
      prevTime = elapsed;

      const props = latestPropsRef.current;

      // Smooth camera preset / smart-framing damping
      if (cameraGoalRef.current.active) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, 7, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.pos.y, 7, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, 7, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoalRef.current.target.x, 7, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoalRef.current.target.y, 7, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoalRef.current.target.z, 7, delta);
        renderRequested = true;
        if (
          camera.position.distanceTo(cameraGoalRef.current.pos) < 0.04 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.04
        ) {
          cameraGoalRef.current.active = false;
        }
      }

      // Smooth wire draw progress animation during Assembly Tutorial steps
      if (sceneSyncRef.current.animateWireId && sceneSyncRef.current.wireAnimProgress < 1) {
        sceneSyncRef.current.wireAnimProgress = Math.min(1, sceneSyncRef.current.wireAnimProgress + delta * 1.9);
        rebuildWires();
        renderRequested = true;
      }

      // Live component runtime updates (LED glow, servo horn, motor spin, OLED/LCD screen)
      for (const comp of props.labState.components) {
        const model = modelsMap.get(comp.id);
        if (!model) continue;
        const rt = props.simOutput?.componentStates[comp.id];
        model.updateRuntime(rt, comp, elapsed, delta, props.isSimRunning);
      }

      const controlsChanged = controls.update();
      const camDist = camera.position.distanceTo(controls.target);
      if (Math.abs(camDist - lastLodDist) > 0.35 || lastShowLabels !== props.showPinLabels) {
        lastLodDist = camDist;
        lastShowLabels = props.showPinLabels;
        for (const model of modelsMap.values()) {
          model.updateCameraLOD(camDist, props.showPinLabels);
        }
        renderRequested = true;
      }

      if (props.isSimRunning || controlsChanged || renderRequested) {
        renderRequested = false;
        renderer.render(scene, camera);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerup', onPointerUp);
      controls.removeEventListener('start', cancelGoalOnUserInput);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      clearWires();
      for (const m of modelsMap.values()) m.dispose();
      modelsMap.clear();
      sharedMaterials.dispose();
      benchTex.dispose();
      benchGeo.dispose();
      benchMat.dispose();
      rimTrimGeo.dispose();
      rimTrimMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild geometry whenever component list or coordinates change
  const geometryFingerprint = useMemo(
    () =>
      labState.components
        .map((c) => `${c.id}:${c.type}:${c.x}:${c.y}:${c.color || ''}:${c.label}:${c.gltfUrl || ''}`)
        .join('|'),
    [labState.components]
  );

  useEffect(() => {
    sceneSyncRef.current.rebuildSceneGraph();
  }, [geometryFingerprint]);

  // Automatically frame circuit when switching presets or generated circuit IDs
  const lastAutoFramedPresetRef = useRef<string | undefined>(labState.presetId);
  useEffect(() => {
    if (lastAutoFramedPresetRef.current !== labState.presetId) {
      lastAutoFramedPresetRef.current = labState.presetId;
      sceneSyncRef.current.fitEntireCircuit();
    }
  }, [labState.presetId]);

  // Optional parent imperative camera triggers (e.g. Right Inspector buttons)
  useEffect(() => {
    if (focusRequestNonce && selectedCompId) {
      sceneSyncRef.current.focusComponentById(selectedCompId);
    }
  }, [focusRequestNonce, selectedCompId]);

  useEffect(() => {
    if (zoomPinRequestNonce && selectedPin) {
      sceneSyncRef.current.zoomToPinRef(selectedPin);
    }
  }, [zoomPinRequestNonce, selectedPin]);

  useEffect(() => {
    if (fitAllRequestNonce) {
      sceneSyncRef.current.fitEntireCircuit();
    }
  }, [fitAllRequestNonce]);

  // Refresh wires, highlights, labels, colors, or tutorial visibility when those change
  useEffect(() => {
    if (activeAssemblyStep?.wireIdToAnimate) {
      sceneSyncRef.current.animateWireId = activeAssemblyStep.wireIdToAnimate;
      sceneSyncRef.current.wireAnimProgress = 0.08;
    } else {
      sceneSyncRef.current.animateWireId = null;
      sceneSyncRef.current.wireAnimProgress = 1;
    }
    sceneSyncRef.current.refreshVisualStates();
    sceneSyncRef.current.requestRender();
  }, [
    labState.wires,
    selectedCompId,
    selectedWireId,
    selectedPin,
    hoveredPin,
    wiringFrom,
    faultComponentIds,
    faultWireIds,
    showPinLabels,
    hiddenCompIds,
    isolateNetMode,
    wireColorConfig,
    activeAssemblyStep,
    heatmapEnabled,
    thermalReport,
  ]);

  useEffect(() => {
    sceneSyncRef.current.requestRender();
  }, [simOutput, isSimRunning, labState.components]);

  const selectedComp: PlacedComponent | undefined = selectedCompId ? compMap.get(selectedCompId) : undefined;
  const selectedCompDef = selectedComp ? getPlacedComponentDef(selectedComp) : undefined;
  const selectedWire: VirtualWire | undefined = selectedWireId
    ? labState.wires.find((w) => w.id === selectedWireId)
    : undefined;

  const selectedPinComp = selectedPin ? compMap.get(selectedPin.componentId) : undefined;
  const selectedPinDef = selectedPinComp
    ? getPlacedComponentDef(selectedPinComp)?.pins.find((p) => p.id === selectedPin?.pinId)
    : undefined;
  const selectedPinMeta =
    selectedPinComp && selectedPinDef ? resolvePinMetadata(selectedPinComp.type, selectedPinDef, selectedPinComp) : undefined;
  const selectedPinConnections = useMemo(() => {
    if (!selectedPin) return [];
    return labState.wires
      .filter(
        (w) =>
          (w.fromComponentId === selectedPin.componentId && w.fromPinId === selectedPin.pinId) ||
          (w.toComponentId === selectedPin.componentId && w.toPinId === selectedPin.pinId)
      )
      .map((w) => {
        const isFrom = w.fromComponentId === selectedPin.componentId && w.fromPinId === selectedPin.pinId;
        const peerComp = compMap.get(isFrom ? w.toComponentId : w.fromComponentId);
        const peerPin = isFrom ? w.toPinId : w.fromPinId;
        return `${peerComp?.label || (isFrom ? w.toComponentId : w.fromComponentId)}:${peerPin}`;
      });
  }, [selectedPin, labState.wires, compMap]);

  const hoveredPinInfo = useMemo(() => {
    if (!hoveredPin) return null;
    const comp = compMap.get(hoveredPin.componentId);
    const pinDef = comp ? getPlacedComponentDef(comp)?.pins.find((p) => p.id === hoveredPin.pinId) : undefined;
    if (!comp || !pinDef) return null;
    const meta = resolvePinMetadata(comp.type, pinDef, comp);
    const targets = labState.wires
      .filter(
        (w) =>
          (w.fromComponentId === comp.id && w.fromPinId === pinDef.id) ||
          (w.toComponentId === comp.id && w.toPinId === pinDef.id)
      )
      .map((w) => {
        const isFrom = w.fromComponentId === comp.id && w.fromPinId === pinDef.id;
        const peerComp = compMap.get(isFrom ? w.toComponentId : w.fromComponentId);
        const peerPin = isFrom ? w.toPinId : w.fromPinId;
        return `${peerComp?.label || (isFrom ? w.toComponentId : w.fromComponentId)}:${peerPin}`;
      });
    return { comp, meta, targets };
  }, [hoveredPin, compMap, labState.wires]);

  const selectedCompWires = useMemo(() => {
    if (!selectedComp) return [];
    return labState.wires.filter(
      (w) => w.fromComponentId === selectedComp.id || w.toComponentId === selectedComp.id
    );
  }, [selectedComp, labState.wires]);

  const selectedCompThermal =
    heatmapEnabled && selectedComp && thermalReport
      ? thermalReport.components[selectedComp.id]
      : undefined;

  return (
    <div
      className={`relative w-full ${heightClassName} bg-[#090e1a] overflow-hidden select-none ${
        borderless ? '' : 'rounded-xl border border-[#1e293b]'
      }`}
      data-testid="circuit-3d-viewport"
      onDragOver={(e) => {
        if (onDropComponent) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!onDropComponent) return;
        const type = e.dataTransfer.getData('application/benchforge-component') as VirtualComponentType;
        if (!type || !COMPONENT_DEF_MAP[type]) return;
        e.preventDefault();
        e.stopPropagation();
        const coords = sceneSyncRef.current.resolveDropToCanvas(
          e.clientX,
          e.clientY,
          0,
          0
        );
        onDropComponent(type, coords?.x ?? 420, coords?.y ?? 240);
      }}
    >
      {/* Dedicated Empty WebGL Mount Node (Zero React Children Inside) */}
      <div ref={mountRef} className="relative w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-[#090e1a] text-slate-200 text-xs text-center">
          <div className="max-w-md space-y-2">
            <div className="font-semibold text-amber-300">WebGL 3D Initialization Unavailable</div>
            <p className="text-slate-400">{webglError}</p>
          </div>
        </div>
      )}

      {/* Compact Non-Overlapping CAD Top HUD */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 max-w-full">
          {interactiveMode && (
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0b1220] border border-[#1e293b] shadow-lg">
              <button
                type="button"
                onClick={() => setInteractionTool('orbit')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  interactionTool === 'orbit'
                    ? 'bg-[#087EBA] text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                }`}
                title="Orbit camera & click pins to connect wires"
              >
                <Orbit className="w-3.5 h-3.5" />
                <span>Orbit / Wire</span>
              </button>
              <button
                type="button"
                onClick={() => setInteractionTool('move')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  interactionTool === 'move'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                }`}
                title="Drag components across the 3D workbench"
              >
                <Move className="w-3.5 h-3.5" />
                <span>Move</span>
              </button>
            </div>
          )}

          <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-[#0b1220] border border-[#1e293b] shadow-lg">
            {(['iso', 'front', 'back', 'left', 'right', 'top', 'free'] as CameraPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyCameraPreset(preset)}
                data-testid={`3d-cam-${preset}`}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors capitalize whitespace-nowrap ${
                  cameraPreset === preset
                    ? 'bg-[#1e293b] text-sky-300 border border-sky-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/70'
                }`}
                title={preset === 'free' ? 'Free 360-degree camera orbit' : `${preset} view`}
              >
                {preset === 'iso' ? 'Iso' : preset}
              </button>
            ))}
            <span className="h-3.5 w-px bg-[#1e293b] mx-0.5" aria-hidden="true" />
            <button
              type="button"
              onClick={handleFitEntireCircuit}
              data-testid="3d-cam-fit"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white rounded-md hover:bg-slate-800/70 whitespace-nowrap"
              title="Fit entire circuit in view"
            >
              <Maximize2 className="w-3 h-3" />
              <span className="hidden md:inline">Fit</span>
            </button>
            {selectedComp && (
              <button
                type="button"
                onClick={handleFocusSelectedComponent}
                data-testid="3d-cam-focus"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 hover:text-white rounded-md hover:bg-slate-800/70 whitespace-nowrap"
                title={`Focus on ${selectedComp.label}`}
              >
                <Focus className="w-3 h-3" />
                <span className="hidden md:inline">Focus</span>
              </button>
            )}
            {selectedPin && (
              <button
                type="button"
                onClick={handleZoomToSelectedPin}
                data-testid="3d-cam-zoom-pin"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-300 hover:text-white rounded-md hover:bg-slate-800/70 whitespace-nowrap"
                title={`Zoom to pin ${selectedPin.pinId}`}
              >
                <Crosshair className="w-3 h-3" />
                <span className="hidden md:inline">Pin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => applyCameraPreset('iso')}
              className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-slate-800/70"
              title="Reset 3D camera"
              aria-label="Reset 3D camera"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {isSimRunning && (
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0b1220] border border-emerald-500/40 text-[11px] text-emerald-300 font-medium shadow-lg whitespace-nowrap"
              title="GPIO voltages, LED brightness, servo angles, and LCD/OLED lines come from firmware logic evaluation; motor rotor spin speed is visual RPM animation."
            >
              <Zap className="w-3 h-3 text-emerald-400" />
              <span>Live Logic Sim</span>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 max-w-full">
          <button
            type="button"
            onClick={() => setShowPinLabels((v) => !v)}
            data-testid="3d-pin-labels-toggle"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border shadow-lg transition-colors whitespace-nowrap ${
              showPinLabels
                ? 'bg-[#087EBA] text-white border-[#087EBA]'
                : 'bg-[#0b1220] text-slate-300 border-[#1e293b] hover:bg-slate-800'
            }`}
            title="Show or hide 3D pin labels"
          >
            <Tag className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{showPinLabels ? 'Pin Labels On' : 'Pin Labels Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowVisibilityPanel((v) => !v);
              setShowColorPanel(false);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border shadow-lg transition-colors whitespace-nowrap ${
              showVisibilityPanel || hiddenCompIds.size > 0
                ? 'bg-[#087EBA] text-white border-[#087EBA]'
                : 'bg-[#0b1220] text-slate-200 border-[#1e293b] hover:bg-slate-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="font-mono tabular-nums">
              Parts ({labState.components.length - hiddenCompIds.size}/{labState.components.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowColorPanel((v) => !v);
              setShowVisibilityPanel(false);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border shadow-lg transition-colors whitespace-nowrap ${
              showColorPanel
                ? 'bg-[#087EBA] text-white border-[#087EBA]'
                : 'bg-[#0b1220] text-slate-200 border-[#1e293b] hover:bg-slate-800'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Wire Colors</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAssemblyMode((v) => {
                const next = !v;
                if (next) setAssemblyStepIdx(0);
                setAssemblyAutoPlay(false);
                return next;
              });
            }}
            data-testid="3d-assembly-toggle-btn"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-lg border shadow-lg transition-colors whitespace-nowrap ${
              assemblyMode
                ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                : 'bg-[#0b1220] text-slate-200 border-[#1e293b] hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Assembly Guide</span>
          </button>
        </div>
      </div>

      {/* Component Visibility Popover */}
      {showVisibilityPanel && (
        <div className="absolute top-20 sm:top-14 right-2.5 z-20 w-64 max-w-[calc(100%-20px)] max-h-72 overflow-y-auto rounded-xl bg-[#0f172a] border border-slate-700 shadow-2xl p-3 text-xs text-slate-200 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="font-semibold text-white">Component Visibility</span>
            <button
              type="button"
              onClick={() => setHiddenCompIds(new Set())}
              className="text-[11px] text-sky-400 hover:underline"
            >
              Show All
            </button>
          </div>
          <label className="flex items-center justify-between gap-2 text-[11px] text-slate-300 cursor-pointer py-1 border-b border-slate-800">
            <span>Dim unrelated wires on select</span>
            <input
              type="checkbox"
              checked={isolateNetMode}
              onChange={(e) => setIsolateNetMode(e.target.checked)}
              className="accent-sky-500"
            />
          </label>
          <div className="space-y-1">
            {labState.components.map((c) => {
              const isHidden = hiddenCompIds.has(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setHiddenCompIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(c.id)) next.delete(c.id);
                      else next.add(c.id);
                      return next;
                    });
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded hover:bg-slate-800 text-left"
                >
                  <span className={`truncate ${isHidden ? 'text-slate-500 line-through' : 'text-slate-200'}`}>
                    {c.label}
                  </span>
                  {isHidden ? (
                    <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  ) : (
                    <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Configurable Semantic Wire Color Legend Popover */}
      {showColorPanel && (
        <div className="absolute top-20 sm:top-14 right-2.5 z-20 w-72 max-w-[calc(100%-20px)] rounded-xl bg-[#0f172a] border border-slate-700 shadow-2xl p-3 text-xs text-slate-200 space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="font-semibold text-white">Wire Color Standard</span>
            <button
              type="button"
              onClick={() => setWireColorConfig(DEFAULT_WIRE_COLOR_CONFIG)}
              className="text-[11px] text-sky-400 hover:underline"
            >
              Reset Defaults
            </button>
          </div>
          <div className="space-y-2">
            {WIRE_ROLE_META.map((item) => (
              <div key={item.role} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-slate-100">{item.label}</div>
                  <div className="text-[10px] text-slate-400 truncate">{item.description}</div>
                </div>
                <input
                  type="color"
                  aria-label={`${item.label} wire color`}
                  value={wireColorConfig[item.role]}
                  onChange={(e) =>
                    setWireColorConfig((prev: WireColorConfig) => ({
                      ...prev,
                      [item.role as WireSemanticRole]: e.target.value,
                    }))
                  }
                  className="w-7 h-7 rounded cursor-pointer border border-slate-600 bg-transparent shrink-0"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom HUD Row: Component/Wire Counter + Inspector (Left) & Zoom/Fit + Thermal (Right) */}
      {!assemblyMode && (
        <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-end justify-between gap-2 pointer-events-none">
          <div className="flex flex-col items-start gap-1.5 max-w-full">
            {(selectedComp || selectedWire || selectedPin) && (
              <div
                className="pointer-events-auto w-64 max-w-full rounded-xl bg-[#0b1220] border border-[#1e293b] shadow-2xl p-2.5 text-xs text-slate-200 space-y-1.5"
                data-testid="3d-selection-inspector"
              >
                {selectedWire ? (
                  (() => {
                    const fromComp = compMap.get(selectedWire.fromComponentId);
                    const toComp = compMap.get(selectedWire.toComponentId);
                    const role = classifyWireSemanticRole(selectedWire, compMap);
                    const resolvedHex = resolveConfigurableWireColor(selectedWire, compMap, wireColorConfig);
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-full border border-white/40 shrink-0"
                              style={{ backgroundColor: resolvedHex }}
                            />
                            <span className="font-semibold text-white">Connection Details</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {interactiveMode && onDeleteSelected && (
                              <button
                                type="button"
                                onClick={onDeleteSelected}
                                className="p-1 text-red-400 hover:bg-red-950/60 rounded"
                                aria-label="Delete selected 3D wire"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedWire(null)}
                              className="p-1 text-slate-400 hover:text-white rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-[50px_1fr] gap-y-1 gap-x-2 text-[11px]">
                          <span className="text-slate-400">From:</span>
                          <span className="text-white font-medium truncate">
                            {fromComp?.label || selectedWire.fromComponentId}{' '}
                            <span className="text-sky-300 font-mono">({selectedWire.fromPinId})</span>
                          </span>
                          <span className="text-slate-400">To:</span>
                          <span className="text-white font-medium truncate">
                            {toComp?.label || selectedWire.toComponentId}{' '}
                            <span className="text-sky-300 font-mono">({selectedWire.toPinId})</span>
                          </span>
                          <span className="text-slate-400">Wire:</span>
                          <span className="text-slate-200 font-mono truncate">
                            {describeHexColorName(resolvedHex)} ({resolvedHex.toUpperCase()})
                          </span>
                          <span className="text-slate-400">Type:</span>
                          <span className="text-emerald-300">{SEMANTIC_TYPE_DISPLAY[role]}</span>
                        </div>
                      </div>
                    );
                  })()
                ) : selectedComp && selectedCompDef ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{selectedComp.label}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {selectedCompDef.name} · {selectedCompDef.operatingVoltage}V
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleFocusSelectedComponent}
                          className="p-1 text-sky-400 hover:bg-slate-800 rounded"
                          title="Focus camera on component"
                          aria-label="Focus camera on component"
                        >
                          <Focus className="w-3.5 h-3.5" />
                        </button>
                        {interactiveMode && onDeleteSelected && (
                          <button
                            type="button"
                            onClick={onDeleteSelected}
                            className="p-1 text-red-400 hover:bg-red-950/60 rounded"
                            aria-label="Delete selected 3D component"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedComp(null);
                            setSelectedPin(null);
                          }}
                          className="p-1 text-slate-400 hover:text-white rounded"
                          aria-label="Close inspector"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {selectedPinDef && selectedPinMeta && selectedPin?.componentId === selectedComp.id && (
                      <div
                        className="p-2 rounded-lg bg-slate-900 border border-sky-500/40 text-[11px] space-y-1"
                        data-testid="3d-selected-pin-details"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-sky-300 truncate">
                            {selectedPinMeta.pinName} ({selectedPinMeta.pinNumber})
                          </span>
                          <button
                            type="button"
                            onClick={handleZoomToSelectedPin}
                            className="text-[10px] text-amber-300 hover:underline font-medium shrink-0"
                          >
                            Zoom
                          </button>
                        </div>
                        <div className="grid grid-cols-[54px_1fr] gap-y-0.5 text-[10px]">
                          <span className="text-slate-400">Type:</span>
                          <span className="font-mono text-white truncate">{selectedPinMeta.pinType}</span>
                          <span className="text-slate-400">Voltage:</span>
                          <span className="font-mono text-emerald-300 truncate">{selectedPinMeta.voltageText}</span>
                          <span className="text-slate-400">Funcs:</span>
                          <span className="text-slate-200 truncate" title={selectedPinMeta.functions.join(' · ')}>
                            {selectedPinMeta.functions.slice(0, 3).join(' · ')}
                          </span>
                          <span className="text-slate-400">Status:</span>
                          <span className={selectedPinConnections.length > 0 ? 'text-sky-300 font-mono truncate' : 'text-slate-400 font-mono'}>
                            {selectedPinConnections.length > 0
                              ? `Connected → ${selectedPinConnections.join(', ')}`
                              : 'Unconnected'}
                          </span>
                        </div>
                      </div>
                    )}

                    {selectedCompThermal && (
                      <div
                        className="p-1.5 rounded-lg bg-slate-900 border text-[11px] space-y-0.5"
                        style={{ borderColor: selectedCompThermal.heatHex }}
                      >
                        <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                          <span className="font-semibold text-white">
                            Thermal: {selectedCompThermal.estimatedTempC}°C
                          </span>
                          <span
                            className="font-semibold uppercase text-[10px]"
                            style={{ color: selectedCompThermal.heatHex }}
                          >
                            {formatThermalSeverityLabel(selectedCompThermal.severity)} ·{' '}
                            {formatPowerMw(selectedCompThermal.powerMw)}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-300 leading-snug line-clamp-2">
                          {selectedCompThermal.reasons[0]}
                        </p>
                      </div>
                    )}

                    {interactiveMode && selectedCompDef.hasToggleAction && onToggleInteractivePart && (
                      <button
                        type="button"
                        onClick={() => onToggleInteractivePart(selectedComp.id)}
                        className={`w-full py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          selectedComp.pressed
                            ? 'bg-[#087EBA] text-white'
                            : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-600'
                        }`}
                      >
                        {selectedComp.pressed ? 'State: HIGH / Pressed' : 'State: LOW (Press)'}
                      </button>
                    )}

                    <div className="max-h-24 overflow-y-auto space-y-0.5 pr-1 border-t border-slate-800 pt-1.5">
                      {selectedCompDef.pins.map((pin) => {
                        const connectedWire = selectedCompWires.find(
                          (w) =>
                            (w.fromComponentId === selectedComp.id && w.fromPinId === pin.id) ||
                            (w.toComponentId === selectedComp.id && w.toPinId === pin.id)
                        );
                        const peer = connectedWire
                          ? compMap.get(
                              connectedWire.fromComponentId === selectedComp.id
                                ? connectedWire.toComponentId
                                : connectedWire.fromComponentId
                            )
                          : undefined;
                        const peerPinId = connectedWire
                          ? connectedWire.fromComponentId === selectedComp.id
                            ? connectedWire.toPinId
                            : connectedWire.fromPinId
                          : undefined;
                        const isActivePin =
                          selectedPin?.componentId === selectedComp.id && selectedPin?.pinId === pin.id;

                        return (
                          <button
                            key={pin.id}
                            type="button"
                            onClick={() => {
                              setSelectedPin({ componentId: selectedComp.id, pinId: pin.id });
                              sceneSyncRef.current.zoomToPinRef({
                                componentId: selectedComp.id,
                                pinId: pin.id,
                              });
                            }}
                            className={`w-full flex items-center justify-between gap-2 text-[11px] font-mono px-1.5 py-0.5 rounded text-left transition-colors ${
                              isActivePin ? 'bg-sky-500/20 text-white' : 'hover:bg-slate-800/80'
                            }`}
                          >
                            <span className="text-sky-300 font-semibold">{pin.label}</span>
                            <span className="text-slate-400 truncate">
                              {peer ? `→ ${peer.label}:${peerPinId}` : 'Unconnected'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : null}
              </div>
            )}

            <div className="pointer-events-auto inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#0b1220] border border-[#1e293b] text-[11px] font-mono text-slate-300 shadow-lg tabular-nums">
              <span>{labState.components.length} components</span>
              <span className="text-slate-600">·</span>
              <span>{labState.wires.length} wires</span>
            </div>
          </div>

          {/* Right Stack: Hover/Wiring Hint + Pin Hover Details + Thermal HUD + Zoom & Fit CAD Pod */}
          <div className="flex flex-col items-end gap-1.5 ml-auto max-w-full pointer-events-none">
            {hoveredPinInfo && (
              <div
                className="pointer-events-auto w-64 max-w-full rounded-xl bg-[#0b1220] border border-sky-500/50 shadow-2xl p-2.5 text-[11px] text-slate-200 space-y-1"
                data-testid="3d-pin-hover-card"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1">
                  <span className="font-semibold text-sky-300 truncate">
                    {hoveredPinInfo.comp.label} · {hoveredPinInfo.meta.pinName}
                  </span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 shrink-0">
                    {hoveredPinInfo.meta.pinNumber}
                  </span>
                </div>
                <div className="grid grid-cols-[58px_1fr] gap-y-0.5 text-[10px]">
                  <span className="text-slate-400">Type:</span>
                  <span className="font-mono text-white truncate">{hoveredPinInfo.meta.pinType}</span>
                  <span className="text-slate-400">Voltage:</span>
                  <span className="font-mono text-emerald-300 truncate">{hoveredPinInfo.meta.voltageText}</span>
                  <span className="text-slate-400">Functions:</span>
                  <span className="text-slate-200 line-clamp-2">
                    {hoveredPinInfo.meta.functions.join(' · ')}
                  </span>
                  <span className="text-slate-400">Status:</span>
                  <span className={hoveredPinInfo.targets.length > 0 ? 'font-mono text-sky-300 truncate' : 'font-mono text-slate-400'}>
                    {hoveredPinInfo.targets.length > 0
                      ? `Connected → ${hoveredPinInfo.targets.join(', ')}`
                      : 'Unconnected'}
                  </span>
                </div>
              </div>
            )}

            {(hoverHint || wiringFrom) && (
              <div className="pointer-events-auto px-2.5 py-1 rounded-lg bg-[#0b1220] border border-sky-500/40 text-[11px] font-mono text-slate-200 shadow-lg max-w-[260px] sm:max-w-[360px] truncate">
                {wiringFrom
                  ? `Wiring from ${compMap.get(wiringFrom.componentId)?.label}:${wiringFrom.pinId} — click target pin`
                  : hoverHint}
              </div>
            )}

            {heatmapEnabled && thermalReport && (
              <div
                className="pointer-events-auto w-56 max-w-full rounded-xl bg-[#0a101b] border border-[#1e293b] shadow-2xl p-2 text-[11px] text-slate-200 space-y-1.5"
                data-testid="3d-thermal-heatmap-hud"
              >
                <div className="flex items-center justify-between gap-1.5 border-b border-slate-800 pb-1">
                  <div className="flex items-center gap-1 font-semibold text-white">
                    <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    <span>Thermal</span>
                  </div>
                  <span className="font-mono tabular-nums text-[10px] text-slate-300 truncate">
                    {formatPowerMw(thermalReport.totalPowerMw)} · Peak {Math.round(thermalReport.peakTempC)}°C
                  </span>
                </div>

                {/* Calibrated Temperature Scale Bar */}
                <div className="space-y-0.5">
                  <div
                    className="h-1.5 w-full rounded-sm border border-slate-700"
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

                {/* Ranked Hotspots List */}
                <div className="space-y-0.5 max-h-24 overflow-y-auto pr-0.5">
                  {thermalReport.rankedHotspots.slice(0, 4).map((m) => (
                    <button
                      key={m.componentId}
                      type="button"
                      onClick={() => {
                        setSelectedComp(m.componentId);
                        setSelectedWire(null);
                        setSelectedPin(null);
                        sceneSyncRef.current.focusComponentById(m.componentId);
                      }}
                      className="w-full flex items-center justify-between gap-1.5 px-1.5 py-0.5 rounded hover:bg-slate-800/90 text-left transition-colors"
                      title={m.reasons[0]}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: m.heatHex }}
                        />
                        <span className="truncate text-slate-100 font-medium">{m.label}</span>
                      </span>
                      <span className="font-mono tabular-nums shrink-0 text-[10px] flex items-center gap-1">
                        <span style={{ color: m.heatHex }} className="font-semibold">
                          {formatThermalSeverityLabel(m.severity)}
                        </span>
                        <span className="text-slate-300">{Math.round(m.estimatedTempC)}°C</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pointer-events-auto inline-flex items-center p-0.5 rounded-lg bg-[#0b1220] border border-[#1e293b] shadow-lg">
              <button
                type="button"
                onClick={() => sceneSyncRef.current.zoomCamera(1.25)}
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md"
                title="Zoom Out"
                aria-label="Zoom out 3D view"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitEntireCircuit}
                className="px-2 py-1 text-[11px] font-mono text-slate-200 hover:text-white hover:bg-slate-800 rounded-md whitespace-nowrap"
                title="Fit entire circuit in viewport"
              >
                Fit
              </button>
              <button
                type="button"
                onClick={() => sceneSyncRef.current.zoomCamera(0.8)}
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md"
                title="Zoom In"
                aria-label="Zoom in 3D view"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step-by-Step 3D Assembly Tutorial HUD (Bottom Bar) */}
      {assemblyMode && activeAssemblyStep && (
        <div
          className="absolute bottom-3 left-3 right-3 z-20 rounded-xl bg-[#0f172a] border border-amber-400/50 shadow-2xl p-3.5 text-xs text-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          data-testid="3d-assembly-tutorial-hud"
        >
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px] font-semibold">
                STEP {activeAssemblyStep.stepNumber} / {assemblySteps.length}
              </span>
              <span className="font-semibold text-white truncate">
                {activeAssemblyStep.title}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              {activeAssemblyStep.instruction}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setAssemblyAutoPlay(false);
                setAssemblyStepIdx((i) => Math.max(0, i - 1));
              }}
              disabled={assemblyStepIdx === 0}
              data-testid="3d-assembly-prev-btn"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 border border-slate-700"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>

            <button
              type="button"
              onClick={() => setAssemblyAutoPlay((p) => !p)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#087EBA] hover:bg-[#06699B] text-white font-medium"
            >
              {assemblyAutoPlay ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Auto</span>
                </>
              )}
            </button>

            {assemblyStepIdx + 1 < assemblySteps.length ? (
              <button
                type="button"
                onClick={() => {
                  setAssemblyAutoPlay(false);
                  setAssemblyStepIdx((i) => Math.min(assemblySteps.length - 1, i + 1));
                }}
                data-testid="3d-assembly-next-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAssemblyMode(false);
                  setAssemblyAutoPlay(false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Done</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
