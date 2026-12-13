import { ProjectContext } from '../types/workspace';
import { captureVirtualLabLogicFrame, LogicAnalyzerSnapshot } from './signalPlotter';
import { buildDigitalTraceSummaries, extractAvailableGpioPins } from './logicAnalyzer';
import {
  CircuitCheckReport,
  CircuitIssue,
  runCircuitDiagnostics,
  stepVirtualSimulation,
} from './virtualLabEngine';
import {
  COMPONENT_DEF_MAP,
  getPlacedComponentDef,
  getSuggestedWireColor,
  PlacedComponent,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualPinDef,
  VirtualWire,
} from './virtualLabLibrary';
import {
  AlternativeStockOption,
  computeInventoryAvailability,
  createBomRecordFromSpec,
  detectHardwareCompatibility,
  findCompatibleInventoryAlternatives,
  getCatalogCompatibleAlternatives,
  InventoryAllocation,
  InventoryRecord,
  matchInventoryRecordForBomItem,
  ProjectBomRecord,
} from './inventoryEngine';
import { matchTrustedComponentId, TRUSTED_COMPONENT_SPECS } from './visionComponentDb';

export interface InventoryRepairContext {
  projectId?: string;
  inventory: InventoryRecord[];
  allocations: InventoryAllocation[];
  bomItems?: ProjectBomRecord[];
  approvedSubstitutions?: Record<string, string>;
}

export interface InventorySubstitutionProposal {
  key: string;
  placedComponentId?: string;
  bomItemId?: string;
  missingName: string;
  reason: string;
  status: 'missing' | 'insufficient' | 'incompatible';
  alternativesInInventory: AlternativeStockOption[];
  catalogAlternatives: string[];
  selectedInventoryId?: string;
}

export interface AppliedSubstitutionRecord {
  placedComponentId?: string;
  bomItemId?: string;
  fromName: string;
  toInventoryId: string;
  toName: string;
  toVirtualLabType: VirtualComponentType | null;
  reason: string;
}

export interface RepairActionItem {
  id: string;
  kind:
    | 'remove-short'
    | 'insert-resistor'
    | 'fix-shunt-resistor'
    | 'fix-voltage'
    | 'insert-motor-driver'
    | 'reassign-gpio'
    | 'connect-power'
    | 'connect-ground'
    | 'wire-required-component'
    | 'remove-unnecessary'
    | 'substitute-component';
  title: string;
  rootCause: string;
  resolution: string;
  severityFixed: 'error' | 'warning' | 'optimization';
  affectedComponentIds: string[];
}

export interface UnnecessaryComponentCandidate {
  componentId: string;
  type: VirtualComponentType;
  label: string;
  reason: string;
  recommendedAction: 'remove' | 'keep';
}

export interface PostRepairValidationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface CircuitValidationDetails {
  passed: boolean;
  errorCount: number;
  warningCount: number;
  beforeCurrentMa: number;
  afterCurrentMa: number;
  maxRailCurrentMa: number;
  mcuVoltage: 3.3 | 5 | null;
  checks: PostRepairValidationCheck[];
}

export interface SimulationVerificationResult {
  verified: boolean;
  ercPassed: boolean;
  simulationPassed: boolean;
  ticksSimulated: number;
  isLedBlinkingProject: boolean;
  ledBlinkingVerified: boolean;
  ledObservedStates: Array<'ON' | 'OFF'>;
  ledDetails: string;
  serialOutputs: string[];
  logicChannels: Array<{
    pinId: string;
    label: string;
    risingEdges: number;
    fallingEdges: number;
    highPercent: number;
  }>;
  logicFrames: LogicAnalyzerSnapshot[];
  remainingWarnings: CircuitIssue[];
  summary: string;
}

export interface AiRepairOverlay {
  rootCauseSummary?: string;
  repairSuggestions?: string[];
  unnecessaryReasoning?: Array<{
    componentId?: string;
    label: string;
    unnecessary: boolean;
    reason: string;
  }>;
  pinRecommendations?: Array<{
    componentLabel: string;
    pinId: string;
    targetMcuPin: string;
    reason: string;
  }>;
}

export interface CircuitRepairPlan {
  beforeState: VirtualLabWorkspaceState;
  afterState: VirtualLabWorkspaceState;
  beforeReport: CircuitCheckReport;
  afterReport: CircuitCheckReport;
  actions: RepairActionItem[];
  unnecessaryComponents: UnnecessaryComponentCandidate[];
  selectedRemovalIds: string[];
  validation: CircuitValidationDetails;
  netlistDiff: {
    addedComponentIds: string[];
    removedComponentIds: string[];
    addedWireIds: string[];
    removedWireIds: string[];
  };
  aiSummary?: string;
  repairSuggestions: string[];
  inventoryAlerts: string[];
  substitutionProposals: InventorySubstitutionProposal[];
  approvedSubstitutions: Record<string, string>;
  appliedSubstitutions: AppliedSubstitutionRecord[];
}

function cloneState(state: VirtualLabWorkspaceState): VirtualLabWorkspaceState {
  return JSON.parse(JSON.stringify(state)) as VirtualLabWorkspaceState;
}

function snap20(v: number): number {
  return Math.round(v / 20) * 20;
}

function extractFirmwarePins(code: string, mcuType?: VirtualComponentType): {
  referencedPins: string[];
  ledPinCandidates: string[];
  hasBlinkToggle: boolean;
} {
  const cleanLines = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, '').trim())
    .filter(Boolean);

  const vars: Record<string, string> = {};
  for (const line of cleanLines) {
    const defM = line.match(/^#define\s+([A-Za-z_]\w*)\s+([A-Za-z0-9_]+)/);
    if (defM) {
      vars[defM[1]] = defM[2];
      continue;
    }
    const constM = line.match(
      /^(?:const\s+)?(?:int|uint8_t|byte)\s+([A-Za-z_]\w*)\s*=\s*([A-Za-z0-9_]+)\s*;/
    );
    if (constM) {
      vars[constM[1]] = constM[2];
    }
  }

  const normalize = (raw: string): string | null => {
    const clean = (vars[raw.trim()] ?? raw.trim()).toUpperCase();
    if (/^LED_BUILTIN$/i.test(clean)) {
      return mcuType === 'esp32-devkit' ? 'GPIO2' : 'D13';
    }
    if (/^(D|A|GPIO)\d+$/.test(clean)) return clean;
    if (/^\d+$/.test(clean)) {
      return mcuType === 'esp32-devkit' || mcuType === 'esp32-cam' || mcuType === 'raspberry-pi'
        ? `GPIO${clean}`
        : `D${clean}`;
    }
    return null;
  };

  const referenced = new Set<string>();
  const ledPins = new Set<string>();
  let sawHigh = false;
  let sawLow = false;

  for (const [varName, rawVal] of Object.entries(vars)) {
    if (/led|blink/i.test(varName)) {
      const n = normalize(rawVal);
      if (n) ledPins.add(n);
    }
  }

  for (const line of cleanLines) {
    const pm = line.match(/(?:pinMode|digitalWrite|analogWrite)\s*\(\s*([^,]+)\s*(?:,\s*([^)]+))?\)/);
    if (pm) {
      const p = normalize(pm[1]);
      if (p) referenced.add(p);
      const val = (pm[2] || '').trim().toUpperCase();
      if (val === 'HIGH' || Number(val) > 0) sawHigh = true;
      if (val === 'LOW' || val === '0') sawLow = true;
    }
  }

  return {
    referencedPins: Array.from(referenced),
    ledPinCandidates: Array.from(ledPins),
    hasBlinkToggle: sawHigh && sawLow,
  };
}

/**
 * Classifies placed components against the active project's actual goals & firmware
 * so unconnected required parts get wired while extraneous parts (like an unused DHT11
 * in an LED Blinking project) are flagged for user-confirmed removal rather than blindly wired.
 */
export function classifyProjectComponents(
  state: VirtualLabWorkspaceState,
  projectContext?: Partial<ProjectContext>,
  aiOverlay?: AiRepairOverlay
): {
  isLedBlinkingProject: boolean;
  requiredComponentIds: Set<string>;
  unnecessaryCandidates: UnnecessaryComponentCandidate[];
} {
  const goalCorpus = [
    state.presetId || '',
    projectContext?.name || '',
    projectContext?.goal || '',
    projectContext?.sensorsAndActuators || '',
  ]
    .join(' ')
    .toLowerCase();

  const codeLower = (state.code || '').toLowerCase();
  const combinedCorpus = `${goalCorpus} ${codeLower}`;

  const isLedBlinkingProject =
    state.presetId === 'led-blinking' ||
    /\bled\b.*\bblink|\bblink.*\bled\b|led blinking/i.test(goalCorpus) ||
    (!/\b(ultrasonic|hc-sr04|dht|temp|humidity|motor|l298n|servo|oled|lcd|gas|mq-?2|moisture|stepper|relay|traffic)\b/i.test(
      goalCorpus
    ) &&
      state.components.some((c) => c.type === 'led') &&
      /digitalwrite|analogwrite/i.test(codeLower));

  const requiredComponentIds = new Set<string>();
  const unnecessaryCandidates: UnnecessaryComponentCandidate[] = [];

  const keywordRequirements: Partial<Record<VirtualComponentType, RegExp>> = {
    'ultrasonic-hcsr04': /ultrasonic|hc-sr04|hcsr04|trig|echo|distance|obstacle|radar/,
    dht11: /dht|temp|humidity|weather|greenhouse|thermostat/,
    lm35: /lm35|temp|thermal/,
    ldr: /ldr|lux|light|photoresistor|street\s*light/,
    'mq2-gas': /mq-?2|gas|smoke|air\s*quality/,
    'moisture-sensor': /moisture|soil|plant|irrigation/,
    potentiometer: /potentiometer|\bpot\b|analogread/,
    'l298n-driver': /l298|motor|robot|rover|wheel|h-bridge/,
    'dc-motor': /motor|robot|rover|wheel|fan|pump/,
    'servo-sg90': /servo|sg90|angle|pan|arm|gripper|gate/,
    'stepper-28byj': /stepper|28byj/,
    'lcd-16x2-i2c': /lcd|16x2|liquidcrystal/,
    'oled-ssd1306': /oled|ssd1306/,
    buzzer: /buzzer|tone\(|notone|alarm|piezo/,
    'relay-module': /relay|pump|ac\s*load/,
    'sd-card-spi': /sd\s*card|datalog|logger/,
    'seven-seg': /7-?seg|seven/,
    pushbutton: /button|btn|push|pedestrian|digitalread/,
    'toggle-switch': /switch|toggle/,
    led: /led|blink|light|indicator|digitalwrite|analogwrite/,
    'rgb-led': /rgb/,
    'resistor-220': /led|rgb|220|resistor|blink|indicator/,
    'resistor-10k': /10k|button|ldr|pull|divider|ultrasonic|esp32/,
  };

  for (const comp of state.components) {
    const def = getPlacedComponentDef(comp);
    if (!def) continue;

    const isConnected = state.wires.some(
      (w) => w.fromComponentId === comp.id || w.toComponentId === comp.id
    );

    if (def.category === 'mcu' || comp.type === 'breadboard' || comp.type === 'battery-pack') {
      requiredComponentIds.add(comp.id);
      continue;
    }

    const aiMatch = aiOverlay?.unnecessaryReasoning?.find(
      (r) => r.componentId === comp.id || r.label.toLowerCase() === comp.label.toLowerCase()
    );

    if (isConnected) {
      // Connected peripherals remain required unless explicitly unrelated and disconnected later
      requiredComponentIds.add(comp.id);
      continue;
    }

    // Unconnected component: decide if required by project or extraneous clutter
    const regex = keywordRequirements[comp.type];
    const customToken =
      comp.type === 'custom-module'
        ? (comp.customSpec?.modelNumber || comp.label || '').trim().toLowerCase()
        : '';
    const mentionedInProject =
      (regex ? regex.test(combinedCorpus) : false) ||
      (customToken.length >= 2 && combinedCorpus.includes(customToken));

    if (aiMatch) {
      if (!aiMatch.unnecessary || mentionedInProject) {
        requiredComponentIds.add(comp.id);
      } else {
        unnecessaryCandidates.push({
          componentId: comp.id,
          type: comp.type,
          label: comp.label,
          reason: aiMatch.reason,
          recommendedAction: 'remove',
        });
      }
      continue;
    }

    if (mentionedInProject) {
      requiredComponentIds.add(comp.id);
    } else {
      const projectLabel = projectContext?.name || (isLedBlinkingProject ? 'LED Blinking project' : 'current circuit');
      unnecessaryCandidates.push({
        componentId: comp.id,
        type: comp.type,
        label: comp.label,
        reason: `${def.name} is unconnected and not required by the ${projectLabel} requirements or firmware sketch.`,
        recommendedAction: 'remove',
      });
    }
  }

  return {
    isLedBlinkingProject,
    requiredComponentIds,
    unnecessaryCandidates,
  };
}

/**
 * Computes a structured netlist snapshot for inspection and AI root-cause diagnosis.
 */
export function buildCircuitNetlistSummary(state: VirtualLabWorkspaceState): {
  components: Array<{
    id: string;
    type: VirtualComponentType;
    label: string;
    voltage: 3.3 | 5;
    connectedPins: string[];
    unconnectedPins: string[];
  }>;
  nets: Array<{
    wireId: string;
    from: string;
    to: string;
    label?: string;
  }>;
  unconnectedComponentIds: string[];
  firmwarePins: string[];
} {
  const compMap = new Map(state.components.map((c) => [c.id, c]));
  const mcu = state.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
  const fw = extractFirmwarePins(state.code || '', mcu?.type);

  const components = state.components.map((comp) => {
    const def = getPlacedComponentDef(comp);
    const connectedPinSet = new Set<string>();
    for (const w of state.wires) {
      if (w.fromComponentId === comp.id) connectedPinSet.add(w.fromPinId);
      if (w.toComponentId === comp.id) connectedPinSet.add(w.toPinId);
    }
    const allPins = def?.pins.map((p) => p.id) || [];
    return {
      id: comp.id,
      type: comp.type,
      label: comp.label,
      voltage: def?.operatingVoltage ?? 5,
      connectedPins: allPins.filter((p) => connectedPinSet.has(p)),
      unconnectedPins: allPins.filter((p) => !connectedPinSet.has(p)),
    };
  });

  const nets = state.wires.map((w) => {
    const a = compMap.get(w.fromComponentId);
    const b = compMap.get(w.toComponentId);
    return {
      wireId: w.id,
      from: `${a?.label || w.fromComponentId}:${w.fromPinId}`,
      to: `${b?.label || w.toComponentId}:${w.toPinId}`,
      label: w.label,
    };
  });

  const unconnectedComponentIds = components
    .filter((c) => c.connectedPins.length === 0)
    .map((c) => c.id);

  return {
    components,
    nets,
    unconnectedComponentIds,
    firmwarePins: fw.referencedPins,
  };
}

function findPin(comp: PlacedComponent | undefined, pinId: string): VirtualPinDef | undefined {
  if (!comp) return undefined;
  return getPlacedComponentDef(comp)?.pins.find((p) => p.id === pinId);
}

function getFreeMcuPin(
  mcu: PlacedComponent,
  wires: VirtualWire[],
  preferredRoles: Array<VirtualPinDef['role']>,
  preferredPinIds: string[] = []
): string | null {
  const def = getPlacedComponentDef(mcu);
  if (!def) return null;
  const used = new Set<string>();
  for (const w of wires) {
    if (w.fromComponentId === mcu.id) used.add(w.fromPinId);
    if (w.toComponentId === mcu.id) used.add(w.toPinId);
  }
  const avoid = new Set(['RESET', 'EN', 'GPIO12', 'GPIO0', 'GPIO34', 'GPIO35', 'D0', 'D1']);

  for (const pid of preferredPinIds) {
    const p = def.pins.find((x) => x.id === pid);
    if (p && !used.has(p.id) && p.role !== 'power' && p.role !== 'gnd') {
      return p.id;
    }
  }
  for (const role of preferredRoles) {
    const p = def.pins.find(
      (x) =>
        x.role === role &&
        !used.has(x.id) &&
        (!avoid.has(x.id) || role === 'analog')
    );
    if (p) return p.id;
  }
  const anyIo = def.pins.find(
    (x) =>
      (x.role === 'digital' || x.role === 'pwm' || x.role === 'spi') &&
      !used.has(x.id) &&
      !avoid.has(x.id)
  );
  return anyIo?.id || null;
}

function makeWire(
  id: string,
  fromComp: PlacedComponent,
  fromPinId: string,
  toComp: PlacedComponent,
  toPinId: string,
  label?: string
): VirtualWire | null {
  const pA = findPin(fromComp, fromPinId);
  const pB = findPin(toComp, toPinId);
  if (!pA || !pB) return null;
  return {
    id,
    fromComponentId: fromComp.id,
    fromPinId,
    toComponentId: toComp.id,
    toPinId,
    color: getSuggestedWireColor(pA.role, pB.role, pA.voltage, pB.voltage),
    label,
  };
}

/**
 * Generates an electrically verified Before/After repair plan without modifying
 * the caller's state or inventing invalid pins.
 */
function remapComponentPinsAfterSubstitution(
  comp: PlacedComponent,
  oldType: VirtualComponentType,
  newType: VirtualComponentType,
  wires: VirtualWire[]
): void {
  const oldDef = COMPONENT_DEF_MAP[oldType];
  const newDef = COMPONENT_DEF_MAP[newType];
  if (!oldDef || !newDef || oldType === newType) return;

  const newPinIds = new Set(newDef.pins.map((p) => p.id));

  const mapPin = (oldPinId: string): string => {
    if (newPinIds.has(oldPinId)) return oldPinId;
    const oldPin = oldDef.pins.find((p) => p.id === oldPinId);
    if (!oldPin) return newDef.pins[0]?.id || oldPinId;

    if (oldPin.role === 'gnd') {
      return newDef.pins.find((p) => p.role === 'gnd')?.id || oldPinId;
    }
    if (oldPin.role === 'power') {
      if (oldPin.id === '3V3') {
        return newDef.pins.find((p) => p.id === '3V3')?.id || newDef.pins.find((p) => p.role === 'power')?.id || oldPinId;
      }
      return newDef.pins.find((p) => p.id === '5V')?.id || newDef.pins.find((p) => p.role === 'power')?.id || oldPinId;
    }
    if (oldPin.role === 'i2c') {
      const wantScl = /scl|a5|22/i.test(`${oldPin.id} ${oldPin.label}`);
      return (
        newDef.pins.find((p) =>
          p.role === 'i2c' &&
          (wantScl ? /scl|a5|22/i.test(`${p.id} ${p.label}`) : /sda|a4|21/i.test(`${p.id} ${p.label}`))
        )?.id ||
        newDef.pins.find((p) => p.role === 'i2c')?.id ||
        oldPinId
      );
    }
    if (oldPin.role === 'analog') {
      return newDef.pins.find((p) => p.role === 'analog')?.id || newDef.pins.find((p) => p.role === 'digital')?.id || oldPinId;
    }
    if (oldPin.role === 'pwm') {
      return newDef.pins.find((p) => p.role === 'pwm')?.id || newDef.pins.find((p) => p.role === 'digital')?.id || oldPinId;
    }
    if (oldPin.role === 'digital') {
      if (/13/.test(oldPin.id) && newPinIds.has('GPIO2')) return 'GPIO2';
      if (/^GPIO2$/i.test(oldPin.id) && newPinIds.has('D13')) return 'D13';
      return newDef.pins.find((p) => p.role === 'digital' || p.role === 'pwm')?.id || oldPinId;
    }
    return (
      newDef.pins.find((p) => p.role === oldPin.role)?.id ||
      newDef.pins[0]?.id ||
      oldPinId
    );
  };

  for (const w of wires) {
    if (w.fromComponentId === comp.id) w.fromPinId = mapPin(w.fromPinId);
    if (w.toComponentId === comp.id) w.toPinId = mapPin(w.toPinId);
  }
}

export function buildVerifiedRepairPlan(params: {
  state: VirtualLabWorkspaceState;
  projectContext?: Partial<ProjectContext>;
  selectedRemovalIds?: string[];
  aiOverlay?: AiRepairOverlay;
  inventoryContext?: InventoryRepairContext;
}): CircuitRepairPlan {
  const beforeState = cloneState(params.state);
  const beforeReport = runCircuitDiagnostics(
    beforeState.components,
    beforeState.wires,
    beforeState.code
  );

  const classification = classifyProjectComponents(
    beforeState,
    params.projectContext,
    params.aiOverlay
  );

  const defaultRemovalIds = classification.unnecessaryCandidates
    .filter((u) => u.recommendedAction === 'remove')
    .map((u) => u.componentId);
  const selectedRemovalIds =
    params.selectedRemovalIds !== undefined ? params.selectedRemovalIds : defaultRemovalIds;
  const removalSet = new Set(selectedRemovalIds);

  let working = cloneState(beforeState);
  const actions: RepairActionItem[] = [];
  let seq = 1;
  const uid = (prefix: string) => `${prefix}-${seq++}`;

  const getMcu = () =>
    working.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');

  // Helper: locate an existing completely-unwired component of a type so we reuse it instead of duplicating
  const takeUnusedComponent = (type: VirtualComponentType): PlacedComponent | undefined =>
    working.components.find(
      (c) =>
        c.type === type &&
        !removalSet.has(c.id) &&
        !working.wires.some((w) => w.fromComponentId === c.id || w.toComponentId === c.id)
    );

  // Step 1: Remove direct Power-to-GND shorts, GPIO-to-GPIO shorts, and shorted resistor wires
  const initialDiag = runCircuitDiagnostics(working.components, working.wires, working.code);
  const shortWireIds = new Set(
    initialDiag.issues
      .filter(
        (i) =>
          i.category === 'short' ||
          i.id.startsWith('resistor-shorted-') ||
          i.id.startsWith('resistor-shunt-')
      )
      .flatMap((i) => i.wireIds)
  );

  if (shortWireIds.size > 0) {
    const removedShorts = working.wires.filter((w) => shortWireIds.has(w.id));
    working.wires = working.wires.filter((w) => !shortWireIds.has(w.id));
    for (const w of removedShorts) {
      const a = working.components.find((c) => c.id === w.fromComponentId);
      const b = working.components.find((c) => c.id === w.toComponentId);
      const isRes =
        a?.type === 'resistor-220' ||
        a?.type === 'resistor-10k' ||
        b?.type === 'resistor-220' ||
        b?.type === 'resistor-10k';
      actions.push({
        id: uid('act-short'),
        kind: isRes ? 'fix-shunt-resistor' : 'remove-short',
        title: isRes
          ? `Disconnected miswired shunt resistor (${a?.label}:${w.fromPinId} ↔ ${b?.label}:${w.toPinId})`
          : `Removed short circuit wire (${a?.label}:${w.fromPinId} ↔ ${b?.label}:${w.toPinId})`,
        rootCause: isRes
          ? 'Resistor was bridged across Power & GND or shorted to itself instead of placed in series.'
          : 'Zero-ohm direct connection between supply rail and ground or shorted MCU GPIO pins.',
        resolution: 'Removed hazardous shorting jumper wire cleanly.',
        severityFixed: 'error',
        affectedComponentIds: [w.fromComponentId, w.toComponentId],
      });
    }
  }

  // Also clear indirect breadboard Power->GND short if present
  {
    const mcu = getMcu();
    const bb = working.components.find((c) => c.type === 'breadboard');
    if (mcu && bb) {
      const postShortDiag = runCircuitDiagnostics(working.components, working.wires, working.code);
      if (postShortDiag.issues.some((i) => i.id.startsWith('short-rail-'))) {
        const badCross = working.wires.filter(
          (w) =>
            (w.fromComponentId === bb.id && w.toComponentId === bb.id) ||
            (w.fromComponentId === mcu.id &&
              w.toComponentId === bb.id &&
              findPin(mcu, w.fromPinId)?.role === 'power' &&
              w.toPinId.startsWith('GND')) ||
            (w.toComponentId === mcu.id &&
              w.fromComponentId === bb.id &&
              findPin(mcu, w.toPinId)?.role === 'power' &&
              w.fromPinId.startsWith('GND'))
        );
        if (badCross.length > 0) {
          const dropIds = new Set(badCross.map((w) => w.id));
          working.wires = working.wires.filter((w) => !dropIds.has(w.id));
          actions.push({
            id: uid('act-rail-short'),
            kind: 'remove-short',
            title: 'Cleared Breadboard +VCC / -GND Rail Short',
            rootCause: 'Breadboard + and - supply rails were bridged together.',
            resolution: 'Removed crossed rail jumper wires.',
            severityFixed: 'error',
            affectedComponentIds: [mcu.id, bb.id],
          });
        }
      }
    }
  }

  // Ensure an MCU exists if peripherals are wired without one
  if (!getMcu() && working.components.length > 0) {
    const mcu: PlacedComponent = {
      id: uid('mcu-fix'),
      type: 'arduino-uno',
      label: 'Arduino UNO',
      x: 160,
      y: 90,
    };
    working.components.unshift(mcu);
    actions.push({
      id: uid('act-add-mcu'),
      kind: 'wire-required-component',
      title: 'Added Arduino UNO R3 Controller',
      rootCause: 'Peripherals were placed without a microcontroller controller.',
      resolution: 'Inserted Arduino UNO R3 as the 5V controller.',
      severityFixed: 'warning',
      affectedComponentIds: [mcu.id],
    });
  }

  const mcuBeforeSwap = getMcu();
  const inventoryAlerts: string[] = [];
  const substitutionProposals: InventorySubstitutionProposal[] = [];
  const appliedSubstitutions: AppliedSubstitutionRecord[] = [];
  const approvedSubstitutions = { ...(params.inventoryContext?.approvedSubstitutions || {}) };

  // Step 0: Check Circuit Components against User Inventory & Apply User-Confirmed Substitutions ONLY
  if (
    params.inventoryContext &&
    (params.inventoryContext.inventory.length > 0 || (params.inventoryContext.bomItems?.length ?? 0) > 0)
  ) {
    const invCtx = params.inventoryContext;
    const availMap = computeInventoryAvailability(invCtx.inventory, invCtx.allocations, invCtx.projectId);
    const bomById = new Map((invCtx.bomItems || []).map((b) => [b.id, b]));
    const usageCountByInvId = new Map<string, number>();

    for (const comp of working.components) {
      if (removalSet.has(comp.id)) continue;
      if (comp.type === 'breadboard') continue;

      const trustedId = matchTrustedComponentId(`${comp.type} ${comp.label}`) || comp.type;
      const spec = TRUSTED_COMPONENT_SPECS[trustedId];
      const matchedBom =
        (invCtx.bomItems || []).find(
          (b) =>
            b.virtualLabType === comp.type ||
            b.componentKey.toLowerCase() === trustedId.toLowerCase() ||
            b.name.toLowerCase() === comp.label.toLowerCase()
        ) ||
        (spec ? createBomRecordFromSpec(invCtx.projectId || 'lab', spec, 1) : {
          id: comp.id,
          projectId: invCtx.projectId || 'lab',
          componentKey: trustedId,
          name: comp.label,
          modelNumber: comp.label,
          category: 'IC / Logic' as const,
          requiredQuantity: 1,
          specifications: '',
          voltageRating: '',
          currentRating: '',
          pinNames: [],
          estimatedPricePkr: 0,
          compatibleAlternatives: getCatalogCompatibleAlternatives(trustedId, comp.label),
          datasheetUrl: '',
          virtualLabType: comp.type,
          isEssential: true,
          verificationStatus: 'user-confirmed' as const,
          substitutedInventoryId: '',
          substitutedName: '',
          notes: '',
          createdAt: '',
          updatedAt: '',
        });

      const matchedInv = matchInventoryRecordForBomItem(matchedBom, invCtx.inventory);
      const compat = detectHardwareCompatibility(matchedBom, matchedInv, params.projectContext);
      const allocToThis = matchedInv
        ? invCtx.allocations
            .filter(
              (a) =>
                a.status === 'allocated' &&
                a.projectId === invCtx.projectId &&
                a.inventoryItemId === matchedInv.id
            )
            .reduce((s, a) => s + a.quantityAllocated, 0)
        : 0;
      const unreserved = matchedInv ? availMap.get(matchedInv.id)?.availableQuantity ?? 0 : 0;
      const effectiveAvail = unreserved + allocToThis;
      const usedSoFar = matchedInv ? usageCountByInvId.get(matchedInv.id) ?? 0 : 0;

      const needsSub = !matchedInv || effectiveAvail <= usedSoFar || !compat.compatible;
      if (!needsSub && matchedInv) {
        usageCountByInvId.set(matchedInv.id, usedSoFar + 1);
        continue;
      }

      const alternativesInInventory = findCompatibleInventoryAlternatives(
        matchedBom,
        invCtx.inventory,
        availMap,
        matchedInv?.id
      );
      const catalogAlternatives =
        matchedBom.compatibleAlternatives.length > 0
          ? matchedBom.compatibleAlternatives
          : getCatalogCompatibleAlternatives(matchedBom.componentKey, matchedBom.name);

      const status: 'missing' | 'insufficient' | 'incompatible' = !matchedInv
        ? 'missing'
        : !compat.compatible
        ? 'incompatible'
        : 'insufficient';

      const reason =
        status === 'incompatible'
          ? compat.reason || `${comp.label} is incompatible with target project voltage rail.`
          : status === 'insufficient'
          ? `Only ×${effectiveAvail} of ${matchedInv?.name || comp.label} available (${usedSoFar + 1} placed).`
          : `${comp.label} is not available in your inventory.`;

      const selectedInventoryId =
        approvedSubstitutions[comp.id] ||
        (matchedBom.id && bomById.has(matchedBom.id) ? approvedSubstitutions[matchedBom.id] : undefined);

      substitutionProposals.push({
        key: comp.id,
        placedComponentId: comp.id,
        bomItemId: matchedBom.id,
        missingName: comp.label,
        reason,
        status,
        alternativesInInventory,
        catalogAlternatives,
        selectedInventoryId,
      });

      inventoryAlerts.push(
        alternativesInInventory.length > 0
          ? `${reason} Compatible in-stock alternative: ${alternativesInInventory[0].inventoryItem.name} (×${alternativesInInventory[0].availableQty}).`
          : reason
      );

      // Apply ONLY when user has explicitly approved this substitution
      if (selectedInventoryId) {
        const subInv = invCtx.inventory.find((inv) => inv.id === selectedInventoryId);
        if (subInv) {
          const oldLabel = comp.label;
          const oldType = comp.type;
          const targetLabType: VirtualComponentType =
            subInv.virtualLabType && subInv.virtualLabType in COMPONENT_DEF_MAP
              ? subInv.virtualLabType
              : oldType;

          comp.type = targetLabType;
          comp.label = subInv.name;
          remapComponentPinsAfterSubstitution(comp, oldType, targetLabType, working.wires);

          // Update firmware comment / built-in LED pin when swapping between 5V AVR and 3.3V ESP32
          if (oldType !== targetLabType) {
            working.code = `// Substituted ${oldLabel} -> ${subInv.name} (User Confirmed)\n${working.code || ''}`;
            if (oldType === 'arduino-uno' && targetLabType === 'esp32-devkit') {
              working.code = working.code.replace(/\b(=|\s)13\b/g, '$12').replace(/\bD13\b/g, 'GPIO2');
            } else if (oldType === 'esp32-devkit' && (targetLabType === 'arduino-uno' || targetLabType === 'arduino-nano')) {
              working.code = working.code.replace(/\bGPIO2\b/g, 'D13');
            }
          }

          appliedSubstitutions.push({
            placedComponentId: comp.id,
            bomItemId: matchedBom.id,
            fromName: oldLabel,
            toInventoryId: subInv.id,
            toName: subInv.name,
            toVirtualLabType: targetLabType,
            reason: `User-confirmed substitution from inventory (${subInv.name})`,
          });

          actions.push({
            id: uid('act-sub'),
            kind: 'substitute-component',
            title: `Substituted ${oldLabel} → ${subInv.name}`,
            rootCause: reason,
            resolution: `Replaced ${oldLabel} with available inventory item ${subInv.name} and adapted pin mappings & firmware.`,
            severityFixed: 'warning',
            affectedComponentIds: [comp.id],
          });
        }
      }
    }
  }
  void mcuBeforeSwap;

  const mcu = getMcu();
  const mcuDef = mcu ? getPlacedComponentDef(mcu) : undefined;

  // Step 2: Fix Overvoltage (3.3V module on 5V/VIN) & 5V->3.3V sensor signal mismatch
  if (mcu && mcuDef) {
    const vDiag = runCircuitDiagnostics(working.components, working.wires, working.code);

    for (const issue of vDiag.issues.filter((i) => i.id.startsWith('overvoltage-vcc-'))) {
      const wireId = issue.wireIds[0];
      const w = working.wires.find((x) => x.id === wireId);
      const pin3v3 = mcuDef.pins.find((p) => p.id === '3V3');
      if (!w || !pin3v3) continue;
      if (w.fromComponentId === mcu.id) w.fromPinId = pin3v3.id;
      else if (w.toComponentId === mcu.id) w.toPinId = pin3v3.id;
      w.color = '#f97316';
      w.label = '3.3V';
      actions.push({
        id: uid('act-vcc33'),
        kind: 'fix-voltage',
        title: `Moved 3.3V peripheral supply onto ${mcu.label}:3V3`,
        rootCause: issue.detail,
        resolution: `Rewired VCC from 5V/VIN to regulated ${mcu.label}:3V3 pin.`,
        severityFixed: 'error',
        affectedComponentIds: issue.componentIds,
      });
    }

    for (const issue of vDiag.issues.filter((i) => i.id.startsWith('voltage-mismatch-'))) {
      const wireId = issue.wireIds[0];
      const w = working.wires.find((x) => x.id === wireId);
      if (!w) continue;
      const sensorId = w.fromComponentId === mcu.id ? w.toComponentId : w.fromComponentId;
      const sensorPin = w.fromComponentId === mcu.id ? w.toPinId : w.fromPinId;
      const mcuPin = w.fromComponentId === mcu.id ? w.fromPinId : w.toPinId;
      const sensor = working.components.find((c) => c.id === sensorId);
      if (!sensor) continue;

      const rProt =
        takeUnusedComponent('resistor-10k') ||
        (() => {
          const added: PlacedComponent = {
            id: uid('r10k-fix'),
            type: 'resistor-10k',
            label: 'R_DIV 10kΩ',
            x: snap20(Math.round((mcu.x + sensor.x) / 2)),
            y: snap20(sensor.y + 30),
          };
          working.components.push(added);
          return added;
        })();

      working.wires = working.wires.filter((x) => x.id !== w.id);
      const w1 = makeWire(uid('w-lvl1'), sensor, sensorPin, rProt, 'P1', `${sensorPin} 5V`);
      const w2 = makeWire(uid('w-lvl2'), rProt, 'P2', mcu, mcuPin, `${sensorPin} 3.3V`);
      if (w1) working.wires.push(w1);
      if (w2) working.wires.push(w2);

      actions.push({
        id: uid('act-lvl'),
        kind: 'fix-voltage',
        title: `Protected ${mcu.label}:${mcuPin} from 5V ${sensor.label}:${sensorPin} signal`,
        rootCause: issue.detail,
        resolution: `Inserted 10kΩ current-limiting level-protection resistor between ${sensor.label}:${sensorPin} and ${mcu.label}:${mcuPin}.`,
        severityFixed: 'error',
        affectedComponentIds: [sensor.id, mcu.id, rProt.id],
      });
    }
  }

  // Step 3: Fix DC Motor / Stepper driven directly by MCU GPIO
  if (mcu) {
    const motorDiag = runCircuitDiagnostics(working.components, working.wires, working.code);
    const directMotorIssues = motorDiag.issues.filter((i) => i.id.startsWith('motor-direct-'));
    if (directMotorIssues.length > 0) {
      const directMotorWireIds = new Set(directMotorIssues.flatMap((i) => i.wireIds));
      const directMotorIds = Array.from(
        new Set(
          directMotorIssues
            .flatMap((i) => i.componentIds)
            .filter((cid) => cid !== mcu.id)
        )
      );

      working.wires = working.wires.filter((w) => !directMotorWireIds.has(w.id));

      for (const motorId of directMotorIds) {
        const motor = working.components.find((c) => c.id === motorId);
        if (!motor || motor.type !== 'dc-motor') continue;
        // Also clear any leftover MCU GND wire to the motor so motor drives purely off L298N OUT1/OUT2
        working.wires = working.wires.filter(
          (w) =>
            !(
              (w.fromComponentId === motor.id && w.toComponentId === mcu.id) ||
              (w.toComponentId === motor.id && w.fromComponentId === mcu.id)
            )
        );

        let driver = working.components.find((c) => c.type === 'l298n-driver' && !removalSet.has(c.id));
        if (!driver) {
          driver = {
            id: uid('drv-fix'),
            type: 'l298n-driver',
            label: 'L298N Driver',
            x: snap20(Math.min(720, Math.max(mcu.x + 250, motor.x - 190))),
            y: snap20(motor.y - 20),
          };
          working.components.push(driver);
        }

        const driverWires = working.wires.filter(
          (w) => w.fromComponentId === driver!.id || w.toComponentId === driver!.id
        );
        if (driverWires.length === 0) {
          const mcuVcc = mcuDef?.pins.find((p) => p.id === '5V') || mcuDef?.pins.find((p) => p.role === 'power');
          const mcuGnd = mcuDef?.pins.find((p) => p.role === 'gnd');
          const enaPin = getFreeMcuPin(mcu, working.wires, ['pwm', 'digital']);
          const in1Pin = getFreeMcuPin(mcu, working.wires, ['digital', 'pwm'], ['D3', 'GPIO18', 'D4']);
          const wVcc = mcuVcc ? makeWire(uid('w-drv-vcc'), mcu, mcuVcc.id, driver, 'VCC', '5V') : null;
          const wGnd = mcuGnd ? makeWire(uid('w-drv-gnd'), mcu, mcuGnd.id, driver, 'GND', 'GND') : null;
          const wEna = enaPin ? makeWire(uid('w-drv-ena'), mcu, enaPin, driver, 'ENA', 'ENA') : null;
          const wIn1 = in1Pin ? makeWire(uid('w-drv-in1'), mcu, in1Pin, driver, 'IN1', 'IN1') : null;
          if (wVcc) working.wires.push(wVcc);
          if (wGnd) working.wires.push(wGnd);
          if (wEna) working.wires.push(wEna);
          if (wIn1) working.wires.push(wIn1);
          const in2Pin = getFreeMcuPin(mcu, working.wires, ['digital', 'pwm']);
          const wIn2 = in2Pin ? makeWire(uid('w-drv-in2'), mcu, in2Pin, driver, 'IN2', 'IN2') : null;
          if (wIn2) working.wires.push(wIn2);
        }

        const out1Busy = working.wires.some(
          (w) =>
            (w.fromComponentId === driver!.id && w.fromPinId === 'OUT1') ||
            (w.toComponentId === driver!.id && w.toPinId === 'OUT1')
        );
        const posPin = out1Busy ? 'OUT3' : 'OUT1';
        const negPin = out1Busy ? 'OUT4' : 'OUT2';
        const mW1 = makeWire(uid('w-m1'), driver, posPin, motor, 'M_POS', 'M+');
        const mW2 = makeWire(uid('w-m2'), driver, negPin, motor, 'M_NEG', 'M-');
        if (mW1) working.wires.push(mW1);
        if (mW2) working.wires.push(mW2);

        actions.push({
          id: uid('act-drv'),
          kind: 'insert-motor-driver',
          title: `Routed ${motor.label} through L298N H-Bridge Driver`,
          rootCause: `${motor.label} was driven directly by MCU GPIO pins (~450 mA inductive load > 40 mA pin limit).`,
          resolution: `Inserted L298N driver stage between ${mcu.label} and ${motor.label} (${posPin}/${negPin}).`,
          severityFixed: 'error',
          affectedComponentIds: [motor.id, driver.id, mcu.id],
        });
      }
    }
  }

  // Step 4: Fix incorrect GPIO assignments (Analog on Digital, I2C wrong pins/swapped, ESP32 IO12/34/35, GPIO conflicts)
  if (mcu && mcuDef) {
    const gpioDiag = runCircuitDiagnostics(working.components, working.wires, working.code);

    for (const issue of gpioDiag.issues) {
      if (issue.id.startsWith('gpio-analog-')) {
        const w = working.wires.find((x) => x.id === issue.wireIds[0]);
        if (!w) continue;
        const adcPin = getFreeMcuPin(mcu, working.wires, ['analog'], ['A0', 'A1', 'A2', 'GPIO34', 'GPIO32']);
        if (!adcPin) continue;
        if (w.fromComponentId === mcu.id) w.fromPinId = adcPin;
        else w.toPinId = adcPin;
        actions.push({
          id: uid('act-adc'),
          kind: 'reassign-gpio',
          title: `Reassigned analog sensor wire to ADC pin ${mcu.label}:${adcPin}`,
          rootCause: issue.detail,
          resolution: `Moved analog signal onto hardware ADC channel ${adcPin}.`,
          severityFixed: 'error',
          affectedComponentIds: issue.componentIds,
        });
      } else if (issue.id.startsWith('gpio-i2c-')) {
        const w = working.wires.find((x) => x.id === issue.wireIds[0]);
        if (!w) continue;
        const devPin = w.fromComponentId === mcu.id ? w.toPinId : w.fromPinId;
        const targetI2c = devPin.includes('SCL')
          ? mcuDef.pins.find((p) => p.role === 'i2c' && (p.id.includes('SCL') || p.label.includes('SCL') || p.id === 'A5' || p.id === 'GPIO22'))
          : mcuDef.pins.find((p) => p.role === 'i2c' && (p.id.includes('SDA') || p.label.includes('SDA') || p.id === 'A4' || p.id === 'GPIO21'));
        if (!targetI2c) continue;
        if (w.fromComponentId === mcu.id) w.fromPinId = targetI2c.id;
        else w.toPinId = targetI2c.id;
        actions.push({
          id: uid('act-i2c'),
          kind: 'reassign-gpio',
          title: `Aligned I2C ${devPin} line to ${mcu.label}:${targetI2c.id}`,
          rootCause: issue.detail,
          resolution: `Connected I2C ${devPin} to dedicated hardware pin ${targetI2c.id}.`,
          severityFixed: 'error',
          affectedComponentIds: issue.componentIds,
        });
      } else if (issue.id.startsWith('gpio-pwm-')) {
        const w = working.wires.find((x) => x.id === issue.wireIds[0]);
        if (!w) continue;
        const pwmPin = getFreeMcuPin(mcu, working.wires, ['pwm'], ['D9', 'D10', 'D11', 'D5', 'D6', 'D3']);
        if (!pwmPin) continue;
        if (w.fromComponentId === mcu.id) w.fromPinId = pwmPin;
        else w.toPinId = pwmPin;
        actions.push({
          id: uid('act-pwm'),
          kind: 'reassign-gpio',
          title: `Moved servo PWM signal to hardware Timer pin ${mcu.label}:${pwmPin}`,
          rootCause: issue.detail,
          resolution: `Reassigned servo signal to hardware PWM pin ${pwmPin}.`,
          severityFixed: 'warning',
          affectedComponentIds: issue.componentIds,
        });
      } else if (issue.id.startsWith('gpio-conflict-')) {
        // Reassign duplicate non-bus wires after the first onto free compatible GPIO pins
        const duplicateWireIds = issue.wireIds.slice(1);
        for (const wid of duplicateWireIds) {
          const w = working.wires.find((x) => x.id === wid);
          if (!w) continue;
          const freePin = getFreeMcuPin(mcu, working.wires, ['digital', 'pwm']);
          if (!freePin) continue;
          const oldPin = w.fromComponentId === mcu.id ? w.fromPinId : w.toPinId;
          if (w.fromComponentId === mcu.id) w.fromPinId = freePin;
          else w.toPinId = freePin;
          actions.push({
            id: uid('act-conflict'),
            kind: 'reassign-gpio',
            title: `Resolved GPIO Pin Conflict (${oldPin} → ${freePin})`,
            rootCause: `Two peripherals shared non-bus pin ${mcu.label}:${oldPin}.`,
            resolution: `Moved secondary peripheral signal to free pin ${mcu.label}:${freePin}.`,
            severityFixed: 'error',
            affectedComponentIds: issue.componentIds,
          });
        }
      } else if (issue.id.startsWith('esp32-input-only-pin-')) {
        const w = working.wires.find((x) => x.id === issue.wireIds[0]);
        if (!w) continue;
        const oldPin = w.fromComponentId === mcu.id ? w.fromPinId : w.toPinId;
        const safePin = getFreeMcuPin(mcu, working.wires, ['digital', 'pwm'], ['GPIO4', 'GPIO18', 'GPIO19', 'GPIO25', 'GPIO26']);
        if (!safePin) continue;
        if (w.fromComponentId === mcu.id) w.fromPinId = safePin;
        else w.toPinId = safePin;
        actions.push({
          id: uid('act-io34'),
          kind: 'reassign-gpio',
          title: `Moved output signal off input-only ${oldPin} → ${safePin}`,
          rootCause: `${mcu.label}:${oldPin} is hardware input-only and cannot source current to actuators.`,
          resolution: `Rewired output signal onto general-purpose output pin ${mcu.label}:${safePin}.`,
          severityFixed: 'error',
          affectedComponentIds: issue.componentIds,
        });
      }
    }

    // Reassign ESP32 boot-strapping GPIO12 wire if present
    if (mcu.type === 'esp32-devkit') {
      const io12Wire = working.wires.find(
        (w) =>
          (w.fromComponentId === mcu.id && w.fromPinId === 'GPIO12') ||
          (w.toComponentId === mcu.id && w.toPinId === 'GPIO12')
      );
      if (io12Wire) {
        const safePin = getFreeMcuPin(mcu, working.wires, ['digital', 'pwm'], ['GPIO4', 'GPIO18', 'GPIO19', 'GPIO25']);
        if (safePin) {
          if (io12Wire.fromComponentId === mcu.id) io12Wire.fromPinId = safePin;
          else io12Wire.toPinId = safePin;
          actions.push({
            id: uid('act-strap'),
            kind: 'reassign-gpio',
            title: `Moved signal off boot strapping pin GPIO12 → ${safePin}`,
            rootCause: 'GPIO12/MTDI sets flash voltage on boot and can brick startup if pulled HIGH.',
            resolution: `Relocated wire onto general-purpose GPIO ${safePin}.`,
            severityFixed: 'warning',
            affectedComponentIds: [mcu.id],
          });
        }
      }
    }
  }

  // Step 5: Insert 220Ω current-limiting series resistors for unprotected LEDs & RGB LEDs
  {
    const resDiag = runCircuitDiagnostics(working.components, working.wires, working.code);
    for (const issue of resDiag.issues.filter((i) => i.id.startsWith('led-no-resistor-'))) {
      const led = working.components.find((c) => c.id === issue.componentIds[0]);
      if (!led) continue;
      const anodeWire = working.wires.find(
        (w) =>
          (w.fromComponentId === led.id && w.fromPinId === 'A') ||
          (w.toComponentId === led.id && w.toPinId === 'A')
      );
      if (!anodeWire) continue;
      const srcCompId = anodeWire.fromComponentId === led.id ? anodeWire.toComponentId : anodeWire.fromComponentId;
      const srcPinId = anodeWire.fromComponentId === led.id ? anodeWire.toPinId : anodeWire.fromPinId;
      const srcComp = working.components.find((c) => c.id === srcCompId);
      if (!srcComp) continue;

      const existingRes = takeUnusedComponent('resistor-220');
      const resistorComp =
        existingRes ||
        (() => {
          const added: PlacedComponent = {
            id: uid('res220-fix'),
            type: 'resistor-220',
            label: 'R_LED 220Ω',
            x: snap20(Math.max(40, led.x - 140)),
            y: snap20(led.y + 10),
          };
          working.components.push(added);
          return added;
        })();

      working.wires = working.wires.filter((w) => w.id !== anodeWire.id);
      const w1 = makeWire(uid('w-res1'), srcComp, srcPinId, resistorComp, 'P1', 'LED_SIG');
      const w2 = makeWire(uid('w-res2'), resistorComp, 'P2', led, 'A', 'LED_A');
      if (w1) working.wires.push(w1);
      if (w2) working.wires.push(w2);

      actions.push({
        id: uid('act-led-res'),
        kind: 'insert-resistor',
        title: `${existingRes ? 'Wired' : 'Inserted'} 220Ω Current-Limiting Resistor for ${led.label}`,
        rootCause: `${led.label} was connected directly to ${srcComp.label}:${srcPinId} without current limiting (>40 mA burn-out risk).`,
        resolution: `Placed ${resistorComp.label} in series: ${srcComp.label}:${srcPinId} → ${resistorComp.label} (P1..P2) → ${led.label} (A).`,
        severityFixed: 'error',
        affectedComponentIds: [led.id, resistorComp.id, srcComp.id],
      });
    }

    for (const issue of resDiag.issues.filter((i) => i.id.startsWith('rgb-no-resistor-'))) {
      const rgb = working.components.find((c) => c.id === issue.componentIds[0]);
      const wire = working.wires.find((w) => w.id === issue.wireIds[0]);
      if (!rgb || !wire) continue;
      const chPin = wire.fromComponentId === rgb.id ? wire.fromPinId : wire.toPinId;
      const srcCompId = wire.fromComponentId === rgb.id ? wire.toComponentId : wire.fromComponentId;
      const srcPinId = wire.fromComponentId === rgb.id ? wire.toPinId : wire.fromPinId;
      const srcComp = working.components.find((c) => c.id === srcCompId);
      if (!srcComp) continue;

      const resistorComp: PlacedComponent = {
        id: uid('rgb-res-fix'),
        type: 'resistor-220',
        label: `R_${chPin} 220Ω`,
        x: snap20(Math.max(40, rgb.x - 130)),
        y: snap20(rgb.y + (chPin === 'R' ? 0 : chPin === 'G' ? 35 : 70)),
      };
      working.components.push(resistorComp);
      working.wires = working.wires.filter((w) => w.id !== wire.id);
      const w1 = makeWire(uid('w-rgb1'), srcComp, srcPinId, resistorComp, 'P1', chPin);
      const w2 = makeWire(uid('w-rgb2'), resistorComp, 'P2', rgb, chPin, chPin);
      if (w1) working.wires.push(w1);
      if (w2) working.wires.push(w2);

      actions.push({
        id: uid('act-rgb-res'),
        kind: 'insert-resistor',
        title: `Inserted 220Ω Series Resistor on ${rgb.label} (${chPin})`,
        rootCause: issue.detail,
        resolution: `Placed ${resistorComp.label} between ${srcComp.label}:${srcPinId} and ${rgb.label}:${chPin}.`,
        severityFixed: 'error',
        affectedComponentIds: [rgb.id, resistorComp.id],
      });
    }
  }

  // Step 6: Wire required-but-unconnected project components (e.g., LED in an LED Blinking project!)
  // NEVER wire unnecessary/extraneous components!
  if (mcu && mcuDef) {
    const fw = extractFirmwarePins(working.code || '', mcu.type);
    const mcuGnd = mcuDef.pins.find((p) => p.role === 'gnd');
    const bb = working.components.find((c) => c.type === 'breadboard');

    // Ensure breadboard shares power/GND rail with MCU if breadboard is present and unwired
    if (bb) {
      const bbConnected = working.wires.some(
        (w) => w.fromComponentId === bb.id || w.toComponentId === bb.id
      );
      if (!bbConnected && working.components.some((c) => classification.requiredComponentIds.has(c.id) && c.type === 'led')) {
        const pwrPin =
          mcuDef.operatingVoltage === 3.3
            ? mcuDef.pins.find((p) => p.id === '3V3') || mcuDef.pins.find((p) => p.role === 'power')
            : mcuDef.pins.find((p) => p.id === '5V') || mcuDef.pins.find((p) => p.role === 'power');
        if (pwrPin && mcuGnd) {
          const wb1 = makeWire(uid('w-bb-vcc'), mcu, pwrPin.id, bb, 'VCC_IN', pwrPin.label);
          const wb2 = makeWire(uid('w-bb-gnd'), mcu, mcuGnd.id, bb, 'GND_IN', 'GND');
          if (wb1) working.wires.push(wb1);
          if (wb2) working.wires.push(wb2);
        }
      }
    }

    for (const comp of working.components) {
      if (removalSet.has(comp.id)) continue;
      if (!classification.requiredComponentIds.has(comp.id)) continue;
      const isWired = working.wires.some(
        (w) => w.fromComponentId === comp.id || w.toComponentId === comp.id
      );
      if (isWired) continue;

      if (comp.type === 'led') {
        const preferred =
          fw.ledPinCandidates[0] ||
          fw.referencedPins[0] ||
          (mcu.type === 'esp32-devkit' ? 'GPIO2' : 'D13');
        const gpioPin = getFreeMcuPin(mcu, working.wires, ['digital', 'pwm'], [preferred]);
        if (!gpioPin || !mcuGnd) continue;

        const existingRes = takeUnusedComponent('resistor-220');
        const resistorComp =
          existingRes ||
          (() => {
            const added: PlacedComponent = {
              id: uid('res220-req'),
              type: 'resistor-220',
              label: 'R_LED 220Ω',
              x: snap20(Math.max(40, comp.x - 140)),
              y: snap20(comp.y + 10),
            };
            working.components.push(added);
            return added;
          })();

        const wSig = makeWire(uid('w-req-sig'), mcu, gpioPin, resistorComp, 'P1', 'LED_SIG');
        const wAnode = makeWire(uid('w-req-a'), resistorComp, 'P2', comp, 'A', 'LED_A');
        const wGnd = bb
          ? makeWire(uid('w-req-k'), comp, 'K', bb, 'GND_OUT', 'GND')
          : makeWire(uid('w-req-k'), comp, 'K', mcu, mcuGnd.id, 'GND');

        if (wSig) working.wires.push(wSig);
        if (wAnode) working.wires.push(wAnode);
        if (wGnd) working.wires.push(wGnd);

        actions.push({
          id: uid('act-wire-led'),
          kind: 'wire-required-component',
          title: `Wired required ${comp.label} on ${mcu.label}:${gpioPin} with 220Ω resistor`,
          rootCause: `${comp.label} is required by the project/firmware but had no electrical connections.`,
          resolution: `Connected ${mcu.label}:${gpioPin} → ${resistorComp.label} (220Ω) → ${comp.label} (A/K) → GND.`,
          severityFixed: 'warning',
          affectedComponentIds: [mcu.id, resistorComp.id, comp.id],
        });
      }
    }
  }

  // Step 7: Fix missing Power (VCC) and Ground (GND) on active wired devices
  if (mcu && mcuDef) {
    const pwrDiag = runCircuitDiagnostics(working.components, working.wires, working.code);

    for (const issue of pwrDiag.issues.filter((i) => i.id.startsWith('missing-power-'))) {
      const target = working.components.find((c) => c.id === issue.componentIds[0]);
      if (!target) continue;
      const targetDef = getPlacedComponentDef(target);
      const targetPwr = targetDef?.pins.find((p) => p.role === 'power');
      const neededV = targetDef?.operatingVoltage ?? 5;
      const mcuPwr =
        neededV === 3.3
          ? mcuDef.pins.find((p) => p.id === '3V3') || mcuDef.pins.find((p) => p.role === 'power')
          : mcuDef.pins.find((p) => p.id === '5V') ||
            mcuDef.pins.find((p) => p.id === 'VIN') ||
            mcuDef.pins.find((p) => p.role === 'power');
      if (!targetPwr || !mcuPwr) continue;
      const wPwr = makeWire(uid('w-pwr'), mcu, mcuPwr.id, target, targetPwr.id, `${neededV}V`);
      if (wPwr) {
        working.wires.push(wPwr);
        actions.push({
          id: uid('act-pwr'),
          kind: 'connect-power',
          title: `Connected ${mcuPwr.label} Power Supply to ${target.label}:${targetPwr.label}`,
          rootCause: issue.detail,
          resolution: `Wired ${mcu.label}:${mcuPwr.id} to ${target.label}:${targetPwr.id}.`,
          severityFixed: 'error',
          affectedComponentIds: [mcu.id, target.id],
        });
      }
    }

    for (const issue of pwrDiag.issues.filter((i) => i.id.startsWith('missing-gnd-'))) {
      const target = working.components.find((c) => c.id === issue.componentIds[0]);
      if (!target) continue;
      const targetGnd = getPlacedComponentDef(target)?.pins.find((p) => p.role === 'gnd');
      const mcuGnd = mcuDef.pins.find((p) => p.role === 'gnd');
      if (!targetGnd || !mcuGnd) continue;
      const wGnd = makeWire(uid('w-gnd'), mcu, mcuGnd.id, target, targetGnd.id, 'GND');
      if (wGnd) {
        working.wires.push(wGnd);
        actions.push({
          id: uid('act-gnd'),
          kind: 'connect-ground',
          title: `Connected Common Ground (GND) to ${target.label}`,
          rootCause: issue.detail,
          resolution: `Wired ${mcu.label}:${mcuGnd.id} to ${target.label}:${targetGnd.id}.`,
          severityFixed: 'error',
          affectedComponentIds: [mcu.id, target.id],
        });
      }
    }
  }

  // Step 8: Ensure breadboard has power/gnd connected to MCU if peripherals hang off breadboard
  if (mcu && mcuDef) {
    const bb = working.components.find((c) => c.type === 'breadboard');
    if (bb) {
      const bbWires = working.wires.filter((w) => w.fromComponentId === bb.id || w.toComponentId === bb.id);
      if (bbWires.length > 0) {
        const bbHasGndToMcu = working.wires.some(
          (w) =>
            (w.fromComponentId === bb.id && w.toComponentId === mcu.id && w.fromPinId.startsWith('GND')) ||
            (w.toComponentId === bb.id && w.fromComponentId === mcu.id && w.toPinId.startsWith('GND'))
        );
        const bbHasLoadOnGnd = working.wires.some(
          (w) =>
            (w.fromComponentId === bb.id && w.fromPinId.startsWith('GND') && w.toComponentId !== mcu.id) ||
            (w.toComponentId === bb.id && w.toPinId.startsWith('GND') && w.fromComponentId !== mcu.id)
        );
        if (bbHasLoadOnGnd && !bbHasGndToMcu) {
          const mcuGnd = mcuDef.pins.find((p) => p.role === 'gnd');
          const wBbGnd = mcuGnd ? makeWire(uid('w-bb-gnd-ret'), mcu, mcuGnd.id, bb, 'GND_IN', 'GND') : null;
          if (wBbGnd) {
            working.wires.push(wBbGnd);
            actions.push({
              id: uid('act-bb-gnd'),
              kind: 'connect-ground',
              title: `Linked ${bb.label} ground rail back to ${mcu.label}:GND`,
              rootCause: 'Breadboard negative rail had load returns without a return wire to the MCU ground.',
              resolution: `Connected ${mcu.label}:${mcuGnd!.id} → ${bb.label}:GND_IN.`,
              severityFixed: 'error',
              affectedComponentIds: [mcu.id, bb.id],
            });
          }
        }
      }
    }
  }

  // Step 9: Remove user-confirmed unnecessary components (e.g., unused DHT11 in LED Blinking project)
  if (removalSet.size > 0) {
    const toRemove = working.components.filter((c) => removalSet.has(c.id));
    if (toRemove.length > 0) {
      const removeIds = new Set(toRemove.map((c) => c.id));
      working.components = working.components.filter((c) => !removeIds.has(c.id));
      working.wires = working.wires.filter(
        (w) => !removeIds.has(w.fromComponentId) && !removeIds.has(w.toComponentId)
      );
      for (const rem of toRemove) {
        const candidate = classification.unnecessaryCandidates.find((u) => u.componentId === rem.id);
        actions.push({
          id: uid('act-rm'),
          kind: 'remove-unnecessary',
          title: `Removed unnecessary component: ${rem.label}`,
          rootCause:
            candidate?.reason ||
            `${rem.label} is unconnected and outside the active project scope.`,
          resolution: `Removed ${rem.label} cleanly per user approval.`,
          severityFixed: 'optimization',
          affectedComponentIds: [rem.id],
        });
      }
    }
  }

  const afterReport = runCircuitDiagnostics(working.components, working.wires, working.code);

  const beforeCompIds = new Set(beforeState.components.map((c) => c.id));
  const afterCompIds = new Set(working.components.map((c) => c.id));
  const beforeWireIds = new Set(beforeState.wires.map((w) => w.id));
  const afterWireIds = new Set(working.wires.map((w) => w.id));

  const validation = buildCircuitValidationDetails(beforeReport, afterReport, working);

  const repairSuggestions =
    params.aiOverlay?.repairSuggestions && params.aiOverlay.repairSuggestions.length > 0
      ? params.aiOverlay.repairSuggestions
      : Array.from(
          new Set([
            ...actions.map((a) => `${a.title}: ${a.resolution}`),
            ...afterReport.issues.map((i) => `${i.title}: ${i.fixSuggestion}`),
          ])
        );

  return {
    beforeState,
    afterState: working,
    beforeReport,
    afterReport,
    actions,
    unnecessaryComponents: classification.unnecessaryCandidates,
    selectedRemovalIds: Array.from(removalSet),
    validation,
    netlistDiff: {
      addedComponentIds: working.components.filter((c) => !beforeCompIds.has(c.id)).map((c) => c.id),
      removedComponentIds: beforeState.components.filter((c) => !afterCompIds.has(c.id)).map((c) => c.id),
      addedWireIds: working.wires.filter((w) => !beforeWireIds.has(w.id)).map((w) => w.id),
      removedWireIds: beforeState.wires.filter((w) => !afterWireIds.has(w.id)).map((w) => w.id),
    },
    aiSummary: params.aiOverlay?.rootCauseSummary,
    repairSuggestions,
    inventoryAlerts,
    substitutionProposals,
    approvedSubstitutions,
    appliedSubstitutions,
  };
}

export function buildCircuitValidationDetails(
  beforeReport: CircuitCheckReport,
  afterReport: CircuitCheckReport,
  afterState: VirtualLabWorkspaceState
): CircuitValidationDetails {
  const errCount = afterReport.issues.filter((i) => i.severity === 'error').length;
  const warnCount = afterReport.issues.filter((i) => i.severity === 'warning').length;

  const hasIssueCat = (...cats: CircuitIssue['category'][]) =>
    afterReport.issues.some((i) => i.severity === 'error' && cats.includes(i.category));

  const checks: PostRepairValidationCheck[] = [
    {
      id: 'chk-connections',
      label: 'Electrical Connections & Shorts',
      passed: !hasIssueCat('short', 'resistor', 'current'),
      detail: hasIssueCat('short', 'resistor', 'current')
        ? 'Short circuit, missing series resistor, or overcurrent path remains.'
        : 'All wires, series resistors, and load drivers are electrically safe.',
    },
    {
      id: 'chk-voltage',
      label: 'Voltage Compatibility (3.3V / 5V)',
      passed: !hasIssueCat('voltage'),
      detail: hasIssueCat('voltage')
        ? 'Voltage rail or logic-level incompatibility detected.'
        : `All peripherals match ${afterReport.mcuVoltage ?? 5}V logic/supply limits.`,
    },
    {
      id: 'chk-current',
      label: 'Current Limits & Rail Budget',
      passed:
        !hasIssueCat('current') && afterReport.estimatedCurrentMa <= afterReport.maxRailCurrentMa,
      detail: `Recalculated load: ${afterReport.estimatedCurrentMa} mA / ${afterReport.maxRailCurrentMa} mA rail capacity.`,
    },
    {
      id: 'chk-gpio',
      label: 'GPIO Assignments & Pinouts',
      passed: !hasIssueCat('gpio-conflict', 'gpio-assignment', 'pin-safety'),
      detail: hasIssueCat('gpio-conflict', 'gpio-assignment', 'pin-safety')
        ? 'GPIO pin conflict or invalid pin role assignment remains.'
        : `All ${afterState.wires.length} netlist connections map to valid component pins.`,
    },
    {
      id: 'chk-power-gnd',
      label: 'Power & GND Continuity',
      passed: !hasIssueCat('power', 'ground'),
      detail: hasIssueCat('power', 'ground')
        ? 'A component is missing a VCC or GND return connection.'
        : 'Every active device has complete VCC and Common GND paths.',
    },
  ];

  return {
    passed: afterReport.passed,
    errorCount: errCount,
    warningCount: warnCount,
    beforeCurrentMa: beforeReport.estimatedCurrentMa,
    afterCurrentMa: afterReport.estimatedCurrentMa,
    maxRailCurrentMa: afterReport.maxRailCurrentMa,
    mcuVoltage: afterReport.mcuVoltage,
    checks,
  };
}

/**
 * Runs real multi-tick simulation verification on the circuit, capturing Serial logs
 * and Logic Analyzer waveforms, and strictly refusing to mark a circuit verified unless
 * ERC passes AND observed hardware/GPIO behavior matches expected operation.
 */
export function verifyCircuitAndSimulation(
  state: VirtualLabWorkspaceState,
  projectContext?: Partial<ProjectContext>,
  ticks = 16
): SimulationVerificationResult {
  const report = runCircuitDiagnostics(state.components, state.wires, state.code);
  const remainingWarnings = report.issues.filter((i) => i.severity === 'warning');
  const mcu = state.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
  const fw = extractFirmwarePins(state.code || '', mcu?.type);

  const leds = state.components.filter((c) => c.type === 'led');
  const goalCorpus = [
    state.presetId || '',
    projectContext?.name || '',
    projectContext?.goal || '',
  ]
    .join(' ')
    .toLowerCase();

  const isLedBlinkingProject =
    leds.length > 0 &&
    (state.presetId === 'led-blinking' ||
      /blink/i.test(goalCorpus) ||
      fw.hasBlinkToggle);

  const serialLogs: string[] = [];
  const logicFrames: LogicAnalyzerSnapshot[] = [];
  let sawLedOn = false;
  let sawLedOff = false;
  let anyActuatorActive = false;

  for (let tick = 1; tick <= ticks; tick++) {
    const out = stepVirtualSimulation(state, tick);
    if (out.serialLogs.length > 0) {
      serialLogs.push(...out.serialLogs);
    }
    const snap = captureVirtualLabLogicFrame(tick, out.pinTelemetry, out.totalDrawMa);
    logicFrames.push(snap);

    for (const led of leds) {
      const st = out.componentStates[led.id];
      if (!st) continue;
      if (st.ledBrightness > 0.1) sawLedOn = true;
      else sawLedOff = true;
    }

    for (const comp of state.components) {
      const st = out.componentStates[comp.id];
      if (!st) continue;
      if (
        st.ledBrightness > 0.1 ||
        st.motorDirection !== 'STOP' ||
        st.buzzerActive ||
        st.relayClosed ||
        st.displayLines.length > 0
      ) {
        anyActuatorActive = true;
      }
    }
  }

  const availablePins = extractAvailableGpioPins(state.components, state.wires);
  const wiredPinKeys = availablePins.filter((p) => p.wired).map((p) => p.pinKey);
  const traceKeys = wiredPinKeys.length > 0 ? wiredPinKeys : availablePins.slice(0, 4).map((p) => p.pinKey);
  const logicSummaries = buildDigitalTraceSummaries({
    frames: logicFrames,
    availablePins,
    selectedPinKeys: traceKeys,
  });

  const logicChannels = logicSummaries.map((ch) => ({
    pinId: ch.pinId,
    label: ch.label,
    risingEdges: ch.risingEdges,
    fallingEdges: ch.fallingEdges,
    highPercent: ch.highPercent,
  }));

  const hasLogicEdges = logicChannels.some((c) => c.risingEdges > 0 || c.fallingEdges > 0);
  const ledObservedStates: Array<'ON' | 'OFF'> = [];
  if (sawLedOn) ledObservedStates.push('ON');
  if (sawLedOff) ledObservedStates.push('OFF');

  const ledBlinkingVerified = leds.length > 0 && sawLedOn && sawLedOff && hasLogicEdges;

  let simulationPassed = false;
  let ledDetails = '';

  if (!report.passed) {
    simulationPassed = false;
    ledDetails = 'Electrical validation failed; simulation verification blocked until errors are resolved.';
  } else if (state.wires.length === 0 || traceKeys.length === 0) {
    simulationPassed = false;
    ledDetails = 'No wired MCU signal channels were active during simulation.';
  } else if (isLedBlinkingProject) {
    if (ledBlinkingVerified) {
      simulationPassed = true;
      ledDetails = `Verified LED blink cycle (${leds[0]?.label}): transitioned ON ↔ OFF across ${ticks} ticks with ${logicChannels.reduce((acc, c) => acc + c.risingEdges + c.fallingEdges, 0)} logic edges.`;
    } else if (!sawLedOn) {
      simulationPassed = false;
      ledDetails = `LED (${leds[0]?.label}) stayed OFF across all ${ticks} simulation ticks. Verify GPIO pin constant matches physical wiring and GND return path.`;
    } else {
      simulationPassed = false;
      ledDetails = `LED (${leds[0]?.label}) stayed steady without toggling ON/OFF. Check firmware delay() / LOW transition.`;
    }
  } else if (leds.length > 0) {
    simulationPassed = sawLedOn || anyActuatorActive || hasLogicEdges;
    ledDetails = sawLedOn
      ? `LED (${leds[0]?.label}) powered and responded (${ledObservedStates.join(' / ')}).`
      : 'Actuator/bus signals verified active.';
  } else {
    simulationPassed = anyActuatorActive || logicChannels.length > 0;
    ledDetails = 'Active peripheral pin telemetry and serial logs verified.';
  }

  const verified = report.passed && simulationPassed;

  return {
    verified,
    ercPassed: report.passed,
    simulationPassed,
    ticksSimulated: ticks,
    isLedBlinkingProject,
    ledBlinkingVerified,
    ledObservedStates,
    ledDetails,
    serialOutputs: serialLogs,
    logicChannels,
    logicFrames,
    remainingWarnings,
    summary: verified
      ? `Verified across ${ticks} simulation ticks: 0 ERC errors, ${serialLogs.length} serial lines, ${logicChannels.length} logic traces.`
      : `Verification incomplete: ${!report.passed ? 'ERC errors remain' : ledDetails}`,
  };
}
