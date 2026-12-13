import {
  DEFAULT_WIRE_COLOR_CONFIG,
  resolveConfigurableWireColor,
} from './circuit3DGenerator';
import { runCircuitDiagnostics } from './virtualLabEngine';
import {
  COMPONENT_DEF_MAP,
  getPlacedComponentDef,
  inferPinRoleFromLabel,
  PlacedComponent,
  PlacedComponentCustomPinSpec,
  PlacedComponentCustomSpec,
  VirtualComponentCategory,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualPinRole,
  VirtualWire,
} from './virtualLabLibrary';
import {
  COMPONENT_ESTIMATED_PKR,
  CustomComponentRecord,
  customRecordToTrustedSpec,
  DetectedComponentResult,
  matchCustomComponentRecord,
  matchTrustedComponentId,
  safeDatasheetUrl,
  TRUSTED_COMPONENT_SPECS,
  VerificationStatus,
  VisionLanguage,
  WiringTableRow,
} from './visionComponentDb';

export interface ScannedCartItem {
  id: string;
  catalogId: string;
  name: string;
  modelNumber: string;
  category: string;
  manufacturer: string;
  quantity: number;
  specifications: string;
  pinCount: number;
  pinNames: string[];
  pinFunctions: Array<{ pinName: string; pinFunction: string; voltage: string }>;
  operatingVoltage: string;
  currentRating?: string;
  electricalCharacteristics: string;
  datasheetUrl?: string;
  compatibilityNotes?: string;
  visibleMarkings?: string[];
  verificationStatus?: VerificationStatus;
  isCustomCatalog?: boolean;
  confidence: number;
  estimatedPricePkr: number;
  virtualLabType: VirtualComponentType | null;
  thumbnailDataUrl?: string;
  addedAt: string;
}

export interface ScanHistoryEntry {
  id: string;
  timestamp: string;
  primaryName: string;
  modelNumber: string;
  catalogId: string;
  confidence: number;
  componentCount: number;
  thumbnailDataUrl?: string;
  addedToCart: boolean;
}

export interface MissingComponentReport {
  id?: string;
  name: string;
  quantityNeeded: number;
  reason: string;
  compatibleAlternatives: string[];
  estimatedPricePkr: number;
  criticalForSafety: boolean;
}

export interface BomEntry {
  name: string;
  quantity: number;
  specifications: string;
  purpose: string;
  status: 'in-cart' | 'partial' | 'missing';
  inCartQuantity: number;
  unitPricePkr: number;
  lineTotalPkr: number;
}

export interface RawAiProjectCircuitSpec {
  controllerType?: string;
  components: Array<{
    id: string;
    type: string;
    label?: string;
    color?: string;
    modelNumber?: string;
    customSpec?: PlacedComponentCustomSpec;
  }>;
  wires: Array<{
    fromComponentId: string;
    fromPinId: string;
    toComponentId: string;
    toPinId: string;
    label?: string;
  }>;
}

export interface RawAiGeneratedProjectInput {
  id?: string;
  rank?: number;
  readinessStatus?: 'ready' | 'missing-parts';
  overview?: {
    name?: string;
    description?: string;
    workingPrinciple?: string;
    difficulty?: string;
    learningObjectives?: string[];
  };
  bom?: Array<{
    catalogId?: string;
    name?: string;
    quantity?: number;
    specifications?: string;
    purpose?: string;
    estimatedUnitPricePkr?: number;
  }>;
  missingComponents?: Array<{
    catalogId?: string;
    name?: string;
    quantityNeeded?: number;
    reason?: string;
    compatibleAlternatives?: string[];
    estimatedPricePkr?: number;
    criticalForSafety?: boolean;
  }>;
  circuitSpec?: RawAiProjectCircuitSpec;
  arduinoCode?: {
    filename?: string;
    code?: string;
    beginnerExplanation?: string;
    librariesRequired?: string[];
  };
  assemblyGuide?: string[];
  troubleshooting?: Array<{
    issue?: string;
    cause?: string;
    solution?: string;
  }>;
}

export interface GeneratedScannedProject {
  id: string;
  rank: number;
  readinessStatus: 'ready' | 'missing-parts';
  readinessScore: number;
  circuitSafeToBuild: boolean;
  safetyBlockReason?: string;
  overview: {
    name: string;
    description: string;
    workingPrinciple: string;
    difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
    learningObjectives: string[];
  };
  bom: BomEntry[];
  totalCostPkr: number;
  missingCostPkr: number;
  missingComponents: MissingComponentReport[];
  circuitSpec: RawAiProjectCircuitSpec;
  labState: VirtualLabWorkspaceState;
  wiringTable: WiringTableRow[];
  arduinoCode: {
    filename: string;
    code: string;
    beginnerExplanation: string;
    librariesRequired: string[];
  };
  assemblyGuide: string[];
  troubleshooting: Array<{ issue: string; cause: string; solution: string }>;
  ercPassed: boolean;
  ercIssues: string[];
}

export interface VisionProjectGenerationResponse {
  cartSummary: string;
  cartReadinessOverview: string;
  cartMissingRecommendations: MissingComponentReport[];
  projects: GeneratedScannedProject[];
  modelUsed?: string;
}

export interface CartInventoryAssessment {
  totalUnits: number;
  distinctItems: number;
  mcus: ScannedCartItem[];
  leds: ScannedCartItem[];
  resistors: ScannedCartItem[];
  breadboards: ScannedCartItem[];
  jumperWires: ScannedCartItem[];
  drivers: ScannedCartItem[];
  motorsAndServos: ScannedCartItem[];
  sensors: ScannedCartItem[];
  displays: ScannedCartItem[];
  powerModules: ScannedCartItem[];
  missingEssentials: MissingComponentReport[];
  readyNote: string;
}

export function estimateComponentPricePkr(catalogId: string, fallbackName = ''): number {
  if (catalogId in COMPONENT_ESTIMATED_PKR) {
    return COMPONENT_ESTIMATED_PKR[catalogId];
  }
  const matched = matchTrustedComponentId(fallbackName || catalogId);
  if (matched && matched in COMPONENT_ESTIMATED_PKR) {
    return COMPONENT_ESTIMATED_PKR[matched];
  }
  return 150;
}

export function cartItemFromDetection(
  det: DetectedComponentResult,
  options?: {
    confirmedCatalogId?: string;
    quantity?: number;
    thumbnailDataUrl?: string;
    customCatalog?: CustomComponentRecord[];
    overrides?: Partial<
      Pick<
        ScannedCartItem,
        | 'name'
        | 'modelNumber'
        | 'category'
        | 'manufacturer'
        | 'specifications'
        | 'operatingVoltage'
        | 'currentRating'
        | 'datasheetUrl'
        | 'compatibilityNotes'
        | 'electricalCharacteristics'
        | 'pinFunctions'
        | 'pinNames'
        | 'pinCount'
      >
    >;
  }
): ScannedCartItem {
  const customList = Array.isArray(options?.customCatalog) ? options.customCatalog : [];
  const chosenRawId = options?.confirmedCatalogId || det.matchedCatalogId || '';
  const builtinId =
    chosenRawId in TRUSTED_COMPONENT_SPECS
      ? chosenRawId
      : matchTrustedComponentId(options?.overrides?.name || det.componentName) || '';
  const customRec = !builtinId
    ? matchCustomComponentRecord(
        `${chosenRawId} ${options?.overrides?.modelNumber || det.modelNumber} ${options?.overrides?.name || det.componentName}`,
        customList
      )
    : null;
  const spec = builtinId
    ? TRUSTED_COMPONENT_SPECS[builtinId]
    : customRec
    ? customRecordToTrustedSpec(customRec)
    : undefined;
  const chosenId = spec ? spec.id : chosenRawId && chosenRawId !== 'unknown' ? chosenRawId : 'unknown';

  const qty = Math.max(1, Math.min(99, Math.round(options?.quantity ?? 1)));

  const name = (options?.overrides?.name || spec?.name || det.componentName || 'Custom Component').trim();
  const modelNumber = (options?.overrides?.modelNumber || spec?.modelNumber || det.modelNumber || 'Unknown').trim();
  const category = (options?.overrides?.category || spec?.category || det.category || 'Uncategorized').trim();
  const manufacturer = (options?.overrides?.manufacturer || spec?.manufacturer || det.manufacturer || 'Generic').trim();
  const operatingVoltage = (
    options?.overrides?.operatingVoltage ||
    spec?.operatingVoltage ||
    det.operatingVoltage ||
    'Verify datasheet'
  ).trim();
  const currentRating =
    (options?.overrides?.currentRating || spec?.currentRating || det.currentRating || '').trim() || undefined;
  const electricalCharacteristics = (
    options?.overrides?.electricalCharacteristics ||
    spec?.electricalSpecs ||
    det.electricalSpecs ||
    'Standard module rating'
  ).trim();
  const specifications = (
    options?.overrides?.specifications ||
    `${operatingVoltage} · ${electricalCharacteristics}`
  ).trim();
  const datasheetUrl = safeDatasheetUrl(
    options?.overrides?.datasheetUrl ?? spec?.datasheetUrl ?? det.datasheetUrl
  );
  const compatibilityNotes =
    (options?.overrides?.compatibilityNotes || spec?.compatibilityNotes || det.compatibilityNotes || '').trim() ||
    undefined;

  const overridePins = Array.isArray(options?.overrides?.pinFunctions)
    ? options!.overrides!.pinFunctions
    : null;
  const pins = overridePins && overridePins.length > 0
    ? overridePins
    : spec && spec.pins.length > 0
    ? spec.pins.map((p) => ({ pinName: p.pinName, pinFunction: p.pinFunction, voltage: p.voltage }))
    : Array.isArray(det.pinFunctions)
    ? det.pinFunctions
    : [];
  const pinNames =
    options?.overrides?.pinNames && options.overrides.pinNames.length > 0
      ? options.overrides.pinNames
      : pins.length > 0
      ? pins.map((p) => p.pinName)
      : det.pinNames || [];

  const resolvedLabType: VirtualComponentType | null = spec
    ? spec.virtualLabType
    : pins.length > 0 && !det.isUnknown
    ? 'custom-module'
    : null;

  return {
    id: `cart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    catalogId: spec ? spec.id : chosenId,
    name,
    modelNumber,
    category,
    manufacturer,
    quantity: qty,
    specifications,
    pinCount: options?.overrides?.pinCount ?? (pins.length > 0 ? pins.length : det.pinCount || pinNames.length),
    pinNames,
    pinFunctions: pins,
    operatingVoltage,
    currentRating,
    electricalCharacteristics,
    datasheetUrl,
    compatibilityNotes,
    visibleMarkings: det.visibleMarkings,
    verificationStatus:
      spec?.isCustomCatalog
        ? 'verified-saved-db'
        : spec
        ? 'verified-catalog'
        : options?.overrides
        ? 'user-confirmed'
        : det.verificationStatus,
    isCustomCatalog: Boolean(spec?.isCustomCatalog),
    confidence: spec && chosenId !== det.matchedCatalogId ? Math.max(det.confidence, 90) : det.confidence,
    estimatedPricePkr:
      det.estimatedPricePkr && det.estimatedPricePkr > 0
        ? det.estimatedPricePkr
        : estimateComponentPricePkr(spec ? spec.id : chosenId, name),
    virtualLabType: resolvedLabType,
    thumbnailDataUrl: options?.thumbnailDataUrl,
    addedAt: new Date().toISOString(),
  };
}

export function normalizeScannedCartItem(raw: unknown, idx = 0): ScannedCartItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const catalogId = typeof obj.catalogId === 'string' && obj.catalogId.trim() ? obj.catalogId.trim() : 'unknown';
  const spec = catalogId in TRUSTED_COMPONENT_SPECS ? TRUSTED_COMPONENT_SPECS[catalogId] : undefined;

  const rawPins = Array.isArray(obj.pinFunctions)
    ? obj.pinFunctions
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => ({
          pinName: typeof p.pinName === 'string' ? p.pinName : 'PIN',
          pinFunction: typeof p.pinFunction === 'string' ? p.pinFunction : 'Signal / Power',
          voltage: typeof p.voltage === 'string' ? p.voltage : 'Verify',
        }))
    : spec
    ? spec.pins.map((p) => ({ pinName: p.pinName, pinFunction: p.pinFunction, voltage: p.voltage }))
    : [];

  const rawPinNames = Array.isArray(obj.pinNames)
    ? obj.pinNames.filter((n): n is string => typeof n === 'string')
    : rawPins.map((p) => p.pinName);

  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : spec?.name || 'Custom Component';
  const qtyNum = Number(obj.quantity ?? 1);
  const quantity = Number.isFinite(qtyNum) ? Math.max(1, Math.min(99, Math.round(qtyNum))) : 1;
  const confNum = Number(obj.confidence ?? 80);
  const confidence = Number.isFinite(confNum) ? Math.max(0, Math.min(100, Math.round(confNum))) : 80;
  const priceNum = Number(obj.estimatedPricePkr ?? estimateComponentPricePkr(catalogId, name));
  const estimatedPricePkr = Number.isFinite(priceNum) ? Math.max(0, Math.round(priceNum)) : 150;
  const pinCountNum = Number(obj.pinCount ?? rawPins.length);
  const pinCount = Number.isFinite(pinCountNum) ? Math.max(0, Math.round(pinCountNum)) : rawPins.length;

  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `cart-norm-${idx}-${catalogId}`,
    catalogId: spec ? spec.id : catalogId,
    name,
    modelNumber:
      typeof obj.modelNumber === 'string' && obj.modelNumber.trim()
        ? obj.modelNumber.trim()
        : spec?.modelNumber || 'Unknown',
    category:
      typeof obj.category === 'string' && obj.category.trim()
        ? obj.category.trim()
        : spec?.category || 'Uncategorized',
    manufacturer:
      typeof obj.manufacturer === 'string' && obj.manufacturer.trim()
        ? obj.manufacturer.trim()
        : spec?.manufacturer || 'Generic',
    quantity,
    specifications:
      typeof obj.specifications === 'string' && obj.specifications.trim()
        ? obj.specifications.trim()
        : spec?.electricalSpecs || 'Standard module rating',
    pinCount,
    pinNames: rawPinNames,
    pinFunctions: rawPins,
    operatingVoltage:
      typeof obj.operatingVoltage === 'string' && obj.operatingVoltage.trim()
        ? obj.operatingVoltage.trim()
        : spec?.operatingVoltage || 'Verify datasheet',
    currentRating:
      typeof obj.currentRating === 'string' && obj.currentRating.trim()
        ? obj.currentRating.trim()
        : spec?.currentRating,
    electricalCharacteristics:
      typeof obj.electricalCharacteristics === 'string' && obj.electricalCharacteristics.trim()
        ? obj.electricalCharacteristics.trim()
        : spec?.electricalSpecs || 'Standard module rating',
    datasheetUrl: safeDatasheetUrl(obj.datasheetUrl) ?? spec?.datasheetUrl,
    compatibilityNotes:
      typeof obj.compatibilityNotes === 'string' && obj.compatibilityNotes.trim()
        ? obj.compatibilityNotes.trim()
        : spec?.compatibilityNotes,
    visibleMarkings: Array.isArray(obj.visibleMarkings)
      ? obj.visibleMarkings.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : undefined,
    verificationStatus:
      typeof obj.verificationStatus === 'string'
        ? (obj.verificationStatus as VerificationStatus)
        : undefined,
    isCustomCatalog: Boolean(obj.isCustomCatalog),
    confidence,
    estimatedPricePkr,
    virtualLabType:
      typeof obj.virtualLabType === 'string' && obj.virtualLabType in COMPONENT_DEF_MAP
        ? (obj.virtualLabType as VirtualComponentType)
        : spec
        ? spec.virtualLabType
        : rawPins.length > 0
        ? 'custom-module'
        : null,
    thumbnailDataUrl: typeof obj.thumbnailDataUrl === 'string' ? obj.thumbnailDataUrl : undefined,
    addedAt: typeof obj.addedAt === 'string' ? obj.addedAt : new Date().toISOString(),
  };
}

export function normalizeScannedCartList(raw: unknown): ScannedCartItem[] {
  if (!Array.isArray(raw)) return [];
  const normalized: ScannedCartItem[] = [];
  raw.forEach((entry, idx) => {
    const item = normalizeScannedCartItem(entry, idx);
    if (item) normalized.push(item);
  });
  return normalized;
}

export function findMatchingCartItem(
  cart: ScannedCartItem[],
  candidate: { catalogId: string; name: string }
): ScannedCartItem | undefined {
  const safeCart = Array.isArray(cart) ? cart : [];
  const normId = String(candidate.catalogId || '').trim().toLowerCase();
  const normName = String(candidate.name || '').trim().toLowerCase();
  return safeCart.find((item) => {
    const itemCatalogId = String(item?.catalogId || '').toLowerCase();
    const itemName = String(item?.name || '').trim().toLowerCase();
    if (normId && normId !== 'unknown' && normId !== 'custom') {
      if (itemCatalogId === normId) return true;
    }
    return Boolean(normName) && itemName === normName;
  });
}

export function mergeOrAddCartItem(
  cart: ScannedCartItem[],
  incoming: ScannedCartItem
): { nextCart: ScannedCartItem[]; merged: boolean; targetItem: ScannedCartItem } {
  const safeCart = Array.isArray(cart) ? cart : [];
  const existing = findMatchingCartItem(safeCart, incoming);
  if (!existing) {
    return {
      nextCart: [...safeCart, incoming],
      merged: false,
      targetItem: incoming,
    };
  }
  const mergedItem: ScannedCartItem = {
    ...existing,
    quantity: Math.min(99, (Number(existing.quantity) || 1) + Math.max(1, Number(incoming.quantity) || 1)),
    thumbnailDataUrl: incoming.thumbnailDataUrl || existing.thumbnailDataUrl,
    confidence: Math.max(Number(existing.confidence) || 0, Number(incoming.confidence) || 0),
  };
  return {
    nextCart: safeCart.map((item) => (item.id === existing.id ? mergedItem : item)),
    merged: true,
    targetItem: mergedItem,
  };
}

export function assessCartInventory(cart: ScannedCartItem[]): CartInventoryAssessment {
  const safeCart = Array.isArray(cart) ? cart.filter((c): c is ScannedCartItem => Boolean(c && typeof c === 'object')) : [];
  const idOf = (c: ScannedCartItem) => String(c.catalogId || '').toLowerCase();
  const nameOf = (c: ScannedCartItem) => String(c.name || '');
  const catOf = (c: ScannedCartItem) => String(c.category || '');

  const mcus = safeCart.filter((c) => /microcontroller|mcu|sbc/i.test(catOf(c)) || idOf(c).startsWith('arduino-') || idOf(c).startsWith('esp32') || idOf(c) === 'raspberry-pi');
  const leds = safeCart.filter((c) => idOf(c) === 'led' || /\bled\b/i.test(nameOf(c)));
  const resistors = safeCart.filter((c) => idOf(c).includes('resistor') || /resistor|ohm|ω/i.test(nameOf(c)));
  const breadboards = safeCart.filter((c) => idOf(c) === 'breadboard');
  const jumperWires = safeCart.filter((c) => idOf(c) === 'jumper-wires');
  const drivers = safeCart.filter((c) => /motor driver|h-bridge|stepper/i.test(catOf(c)) || /l298|l293|tb6612|a4988|drv8825|uln2003/i.test(`${idOf(c)} ${nameOf(c)}`));
  const motorsAndServos = safeCart.filter((c) => idOf(c) === 'dc-motor' || idOf(c) === 'servo-sg90' || /motor|servo|stepper/i.test(catOf(c)));
  const sensors = safeCart.filter((c) => /sensor/i.test(catOf(c)));
  const displays = safeCart.filter((c) => /display|oled|lcd/i.test(catOf(c)));
  const powerModules = safeCart.filter((c) => idOf(c) === 'battery-pack' || /power|battery|charger|regulator|buck|boost/i.test(catOf(c)));

  const missingEssentials: MissingComponentReport[] = [];

  if (safeCart.length > 0 && mcus.length === 0) {
    missingEssentials.push({
      id: 'arduino-uno',
      name: 'Arduino UNO R3 (or ESP32 DevKit)',
      quantityNeeded: 1,
      reason: 'A programmable microcontroller is needed to read sensors, run firmware, and drive outputs.',
      compatibleAlternatives: ['Arduino Nano', 'ESP32 DevKit V1', 'Arduino Mega 2560'],
      estimatedPricePkr: COMPONENT_ESTIMATED_PKR['arduino-uno'],
      criticalForSafety: false,
    });
  }

  if (leds.length > 0 && resistors.length === 0) {
    missingEssentials.push({
      id: 'resistor-220',
      name: '220Ω Current-Limiting Resistor',
      quantityNeeded: leds.reduce((sum, l) => sum + l.quantity, 0),
      reason: 'CRITICAL SAFETY: An LED connected directly to a 3.3V/5V GPIO pin without a 220Ω–330Ω series resistor will exceed safe current and burn out the LED or MCU pin.',
      compatibleAlternatives: ['330Ω Resistor', '470Ω Resistor', '1kΩ Resistor (dimmer)'],
      estimatedPricePkr: COMPONENT_ESTIMATED_PKR['resistor-220'],
      criticalForSafety: true,
    });
  }

  const hasDcMotor = cart.some((c) => c.catalogId === 'dc-motor');
  if (hasDcMotor && drivers.length === 0) {
    missingEssentials.push({
      id: 'l298n-driver',
      name: 'L298N Dual H-Bridge Motor Driver',
      quantityNeeded: 1,
      reason: 'CRITICAL SAFETY: DC motors must NEVER be wired directly to MCU GPIO pins due to high stall current and inductive back-EMF spikes.',
      compatibleAlternatives: ['TB6612FNG Motor Driver', 'L293D Motor Driver', '1-Channel Relay Module (on/off only)'],
      estimatedPricePkr: COMPONENT_ESTIMATED_PKR['l298n-driver'],
      criticalForSafety: true,
    });
  }

  if ((hasDcMotor || drivers.length > 0 || motorsAndServos.length > 0) && powerModules.length === 0) {
    missingEssentials.push({
      id: 'battery-pack',
      name: '7.4V Li-Ion / External 5V-12V Battery Pack',
      quantityNeeded: 1,
      reason: 'Motors and motor drivers need an external power source (with Common GND to MCU) instead of drawing motor current over USB.',
      compatibleAlternatives: ['2x 18650 Battery Holder', '9V Alkaline Battery (short low-load tests)', '5V 2A External PSU'],
      estimatedPricePkr: COMPONENT_ESTIMATED_PKR['battery-pack'],
      criticalForSafety: true,
    });
  }

  if (cart.length >= 2 && jumperWires.length === 0) {
    missingEssentials.push({
      id: 'jumper-wires',
      name: 'Dupont Jumper Wires (M-M / M-F)',
      quantityNeeded: 6,
      reason: 'Solderless patch wires are needed to connect pins between the controller, breadboard, and modules.',
      compatibleAlternatives: ['Solid-core 22AWG breadboard hookup wire'],
      estimatedPricePkr: COMPONENT_ESTIMATED_PKR['jumper-wires'],
      criticalForSafety: false,
    });
  }

  if (cart.length >= 2 && breadboards.length === 0 && (leds.length > 0 || resistors.length > 0 || sensors.length > 0)) {
    missingEssentials.push({
      id: 'breadboard',
      name: '400-Tie Solderless Breadboard',
      quantityNeeded: 1,
      reason: 'Makes series resistor wiring and common GND/VCC distribution clean without soldering.',
      compatibleAlternatives: ['830-Tie MB-102 Breadboard', 'Male-to-Female Dupont leads (point-to-point)'],
      estimatedPricePkr: COMPONENT_ESTIMATED_PKR['breadboard'],
      criticalForSafety: false,
    });
  }

  const totalUnits = cart.reduce((sum, item) => sum + item.quantity, 0);
  const readyNote =
    cart.length === 0
      ? 'Scan or add components to build your hardware cart.'
      : missingEssentials.some((m) => m.criticalForSafety)
      ? `Electrical safety notice: ${missingEssentials.find((m) => m.criticalForSafety)?.name} is missing for safe assembly.`
      : mcus.length > 0
      ? `Ready with ${mcus[0].name} and ${Math.max(0, cart.length - 1)} companion part group(s).`
      : 'Add a microcontroller or generate ideas showing which board to pair with these parts.';

  return {
    totalUnits,
    distinctItems: cart.length,
    mcus,
    leds,
    resistors,
    breadboards,
    jumperWires,
    drivers,
    motorsAndServos,
    sensors,
    displays,
    powerModules,
    missingEssentials,
    readyNote,
  };
}

export function normalizeVirtualComponentType(rawType: string): VirtualComponentType | null {
  const clean = String(rawType || '').trim().toLowerCase();
  if (clean in COMPONENT_DEF_MAP) {
    return clean as VirtualComponentType;
  }
  const specId = matchTrustedComponentId(clean);
  if (specId && TRUSTED_COMPONENT_SPECS[specId]?.virtualLabType) {
    return TRUSTED_COMPONENT_SPECS[specId].virtualLabType;
  }
  if (clean.includes('10k') || clean.includes('pullup')) return 'resistor-10k';
  if (clean.includes('resistor') || clean.includes('220') || clean.includes('330')) return 'resistor-220';
  if (clean.includes('rgb')) return 'rgb-led';
  if (clean === 'led' || clean.includes('led')) return 'led';
  if (clean.includes('button') || clean.includes('push')) return 'pushbutton';
  if (clean.includes('buzzer') || clean.includes('piezo')) return 'buzzer';
  if (clean.includes('pot')) return 'potentiometer';
  if (clean.includes('ldr')) return 'ldr';
  return null;
}

function inferCategoryFromCart(cat: string): VirtualComponentCategory {
  const lower = String(cat || '').toLowerCase();
  if (lower.includes('microcontroller') || lower.includes('mcu') || lower.includes('sbc')) return 'mcu';
  if (lower.includes('motor') || lower.includes('driver') || lower.includes('actuator')) return 'motor';
  if (lower.includes('display') || lower.includes('oled') || lower.includes('lcd')) return 'display';
  if (lower.includes('power') || lower.includes('battery') || lower.includes('regulator')) return 'power';
  if (lower.includes('sensor')) return 'sensor';
  return 'digital';
}

function inferPackageStyleFromCategory(cat: string): PlacedComponentCustomSpec['packageStyle'] {
  const lower = String(cat || '').toLowerCase();
  if (lower.includes('driver')) return 'driver';
  if (lower.includes('sensor')) return 'sensor';
  if (lower.includes('power') || lower.includes('battery') || lower.includes('charger')) return 'power';
  if (lower.includes('discrete') || lower.includes('passive')) return 'discrete';
  if (lower.includes('ic') || lower.includes('logic')) return 'ic';
  return 'breakout';
}

function parseVoltage3v3Or5(rawText: string, fallback: 3.3 | 5 = 5): 3.3 | 5 {
  const str = String(rawText || '').toLowerCase();
  if ((str.includes('3.3') || str.includes('3v3')) && !str.includes('5v')) {
    return 3.3;
  }
  if (str.includes('5v')) return 5;
  return fallback;
}

export function buildCustomSpecFromCartItem(item: ScannedCartItem): PlacedComponentCustomSpec {
  const opV = parseVoltage3v3Or5(`${item.operatingVoltage} ${item.compatibilityNotes || ''}`, 5);
  const parsedMa = Number((item.currentRating || item.electricalCharacteristics || '').match(/(\d+)\s*mA/i)?.[1] || 30);
  const rawPins =
    Array.isArray(item.pinFunctions) && item.pinFunctions.length > 0
      ? item.pinFunctions
      : (item.pinNames || []).map((n) => ({ pinName: n, pinFunction: 'Module pin', voltage: `${opV}V` }));

  const pins: PlacedComponentCustomPinSpec[] = rawPins.slice(0, 16).map((pf, idx) => {
    const label = String(pf.pinName || `P${idx + 1}`).trim().slice(0, 14) || `P${idx + 1}`;
    const id = label.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 16) || `P${idx + 1}`;
    const role = inferPinRoleFromLabel(label, pf.pinFunction);
    const v = parseVoltage3v3Or5(pf.voltage || '', opV);
    return {
      id,
      label,
      role,
      voltage: role === 'gnd' ? undefined : v,
      functions: pf.pinFunction ? [pf.pinFunction] : undefined,
    };
  });

  if (pins.length === 0) {
    pins.push(
      { id: 'VCC', label: 'VCC', role: 'power', voltage: opV, functions: [`${opV}V supply input`] },
      { id: 'GND', label: 'GND', role: 'gnd', functions: ['Common ground'] },
      { id: 'OUT', label: 'OUT', role: 'digital', voltage: opV, functions: ['Module signal'] }
    );
  }

  return {
    modelNumber: item.modelNumber || item.name,
    category: inferCategoryFromCart(item.category),
    description: item.specifications || item.electricalCharacteristics,
    operatingVoltage: opV,
    maxCurrentMa: Math.max(5, Math.min(2000, Math.round(parsedMa))),
    packageStyle: inferPackageStyleFromCategory(item.category),
    pins,
  };
}

function normalizeAiCustomSpec(
  rawSpec: Partial<PlacedComponentCustomSpec> | undefined,
  fallbackCartItem?: ScannedCartItem
): PlacedComponentCustomSpec {
  const baseFromCart = fallbackCartItem ? buildCustomSpecFromCartItem(fallbackCartItem) : undefined;
  const opV: 3.3 | 5 =
    rawSpec?.operatingVoltage === 3.3 || rawSpec?.operatingVoltage === 5
      ? rawSpec.operatingVoltage
      : baseFromCart?.operatingVoltage ?? 5;

  const validRoles = new Set<VirtualPinRole>(['power', 'gnd', 'digital', 'analog', 'pwm', 'i2c', 'spi', 'uart']);
  const rawPins = Array.isArray(rawSpec?.pins) ? rawSpec!.pins : [];
  const pins: PlacedComponentCustomPinSpec[] = rawPins
    .filter((p): p is PlacedComponentCustomPinSpec => Boolean(p && (p.id || p.label)))
    .slice(0, 16)
    .map((p, idx) => {
      const label = String(p.label || p.id || `P${idx + 1}`).trim().slice(0, 14);
      const id = String(p.id || label).trim().replace(/[^A-Za-z0-9_]+/g, '_').slice(0, 16) || `P${idx + 1}`;
      const role = validRoles.has(p.role) ? p.role : inferPinRoleFromLabel(label);
      const v: 3.3 | 5 | undefined =
        role === 'gnd' ? undefined : p.voltage === 3.3 || p.voltage === 5 ? p.voltage : opV;
      return {
        id,
        label,
        role,
        voltage: v,
        side: p.side,
        functions: Array.isArray(p.functions) ? p.functions : undefined,
      };
    });

  const resolvedPins = pins.length > 0 ? pins : baseFromCart?.pins || [
    { id: 'VCC', label: 'VCC', role: 'power', voltage: opV },
    { id: 'GND', label: 'GND', role: 'gnd' },
    { id: 'SIG', label: 'SIG', role: 'digital', voltage: opV },
  ];

  return {
    modelNumber: rawSpec?.modelNumber || baseFromCart?.modelNumber,
    category: rawSpec?.category || baseFromCart?.category || 'digital',
    description: rawSpec?.description || baseFromCart?.description,
    operatingVoltage: opV,
    maxCurrentMa:
      typeof rawSpec?.maxCurrentMa === 'number' && Number.isFinite(rawSpec.maxCurrentMa)
        ? Math.max(5, Math.min(2000, Math.round(rawSpec.maxCurrentMa)))
        : baseFromCart?.maxCurrentMa ?? 35,
    packageStyle: rawSpec?.packageStyle || baseFromCart?.packageStyle || 'breakout',
    pins: resolvedPins,
  };
}

function resolveValidPinId(comp: PlacedComponent, rawPinId: string): string | null {
  const def = getPlacedComponentDef(comp);
  if (!def) return null;
  const clean = String(rawPinId || '').trim().toUpperCase();
  if (!clean) return null;

  const exact = def.pins.find((p) => p.id.toUpperCase() === clean);
  if (exact) return exact.id;

  const normalizedClean = clean.replace(/~|\s+|_/g, '');
  const byLabel = def.pins.find(
    (p) =>
      p.label.toUpperCase().replace(/~|\s+|_/g, '') === normalizedClean ||
      p.id.toUpperCase().replace(/~|\s+|_/g, '') === normalizedClean
  );
  if (byLabel) return byLabel.id;

  // Common intuitive aliases -> exact Virtual Lab pin IDs
  const aliases: Record<string, string[]> = {
    GND: ['GND', 'GND1', 'GND2', 'GND_IN', 'GND_OUT', 'K', 'NEG', 'M_NEG', 'VSS'],
    GND1: ['GND1', 'GND', 'GND_IN'],
    GND2: ['GND2', 'GND1', 'GND'],
    '-': ['GND', 'GND1', 'GND_IN', 'K', 'NEG'],
    CATHODE: ['K', 'GND'],
    ANODE: ['A', 'POS'],
    '+': ['VCC', '5V', 'VCC_IN', 'POS', 'SIG'],
    VCC: ['VCC', 'VDD', '5V', 'VIN', '3V3', 'VCC_IN', 'VCC_OUT'],
    VIN: ['VIN', 'VCC', 'VDD', '5V'],
    '5V': ['5V', 'VCC', 'VIN'],
    '3.3V': ['3V3', 'VCC', 'VDD'],
    '3V3': ['3V3', 'VCC', 'VDD'],
    SIGNAL: ['SIG', 'PWM', 'DATA', 'AOUT', 'OUT', 'IN', 'WIPER'],
    SIG: ['SIG', 'PWM', 'DATA', 'OUT', 'IN', 'WIPER'],
    DATA: ['DATA', 'SDA', 'OUT'],
    SDA: ['SDA', 'SDI', 'A4', 'GPIO21'],
    SCL: ['SCL', 'SCK', 'A5', 'GPIO22'],
    P1: ['P1', '1'],
    P2: ['P2', '2'],
    '1': ['P1'],
    '2': ['P2'],
    M_POS: ['M_POS', 'OUT1', 'OUT3'],
    M_NEG: ['M_NEG', 'OUT2', 'OUT4'],
  };

  const candidates = aliases[clean] || [];
  for (const cand of candidates) {
    const found = def.pins.find((p) => p.id.toUpperCase() === cand);
    if (found) return found.id;
  }

  // Handle numeric Arduino pin like "13" -> "D13" or "GPIO13"
  if (/^\d+$/.test(clean)) {
    const dPin = def.pins.find((p) => p.id.toUpperCase() === `D${clean}`);
    if (dPin) return dPin.id;
    const gPin = def.pins.find((p) => p.id.toUpperCase() === `GPIO${clean}`);
    if (gPin) return gPin.id;
  }

  return null;
}

function layoutVirtualComponents(
  items: Array<{
    id: string;
    type: VirtualComponentType;
    label: string;
    color?: string;
    customSpec?: PlacedComponentCustomSpec;
  }>
): PlacedComponent[] {
  let mcuCount = 0;
  let bbCount = 0;
  let leftCount = 0;
  let midRightCount = 0;
  let farRightCount = 0;

  return items.map((item) => {
    const placeholder: PlacedComponent = {
      id: item.id,
      type: item.type,
      label: item.label,
      x: 0,
      y: 0,
      customSpec: item.customSpec,
    };
    const def = getPlacedComponentDef(placeholder);
    let x = 620;
    let y = 120;

    if (def.category === 'mcu') {
      x = 325 + mcuCount * 40;
      y = 75 + mcuCount * 35;
      mcuCount++;
    } else if (item.type === 'breadboard') {
      x = 310;
      y = 425 + bbCount * 135;
      bbCount++;
    } else if (item.type === 'battery-pack') {
      x = 45;
      y = 425;
    } else if (item.type === 'resistor-220' || item.type === 'resistor-10k') {
      x = 600;
      y = 85 + midRightCount * 95;
      midRightCount++;
    } else if (def.category === 'sensor' || item.type === 'pushbutton' || item.type === 'toggle-switch') {
      x = 45;
      y = 70 + leftCount * 125;
      leftCount++;
    } else {
      x = 765;
      y = 80 + farRightCount * 115;
      farRightCount++;
    }

    return {
      id: item.id,
      type: item.type,
      label: item.label,
      x,
      y,
      color: item.color ?? (item.type === 'led' ? '#ef4444' : undefined),
      sensorValue: def.hasSlider?.defaultValue,
      secondaryValue: def.hasSecondarySlider?.defaultValue,
      customSpec: item.customSpec,
    };
  });
}

function buildWiringTableFromLab(labState: VirtualLabWorkspaceState): WiringTableRow[] {
  return labState.wires.map((w) => {
    const cA = labState.components.find((c) => c.id === w.fromComponentId);
    const cB = labState.components.find((c) => c.id === w.toComponentId);
    const pA = cA ? getPlacedComponentDef(cA).pins.find((p) => p.id === w.fromPinId) : undefined;
    const pB = cB ? getPlacedComponentDef(cB).pins.find((p) => p.id === w.toPinId) : undefined;
    const role =
      pA?.role === 'gnd' || pB?.role === 'gnd'
        ? 'Ground (0V)'
        : pA?.role === 'power' || pB?.role === 'power'
        ? 'Power Supply'
        : pA?.role === 'i2c' || pB?.role === 'i2c'
        ? 'I2C Bus'
        : pA?.role === 'pwm' || pB?.role === 'pwm'
        ? 'PWM Control'
        : 'Signal / Data';

    const wireColorName =
      w.color === '#ef4444'
        ? 'Red'
        : w.color === '#f97316'
        ? 'Orange (3.3V)'
        : w.color === '#1e293b'
        ? 'Black'
        : w.color === '#16a34a'
        ? 'Green'
        : w.color === '#087eba' || w.color === '#059669' || w.color === '#0284c7'
        ? 'Blue'
        : 'Yellow';

    return {
      fromDevice: cA?.label || w.fromComponentId,
      fromPin: pA?.label || w.fromPinId,
      toDevice: cB?.label || w.toComponentId,
      toPin: pB?.label || w.toPinId,
      signalRole: role,
      wireColorName,
      note: w.label || role,
    };
  });
}

function findMatchingCartQuantity(cart: ScannedCartItem[], bomName: string, bomCatalogId?: string): number {
  const normId = (bomCatalogId || '').trim().toLowerCase();
  const matchedId = normId || matchTrustedComponentId(bomName) || '';
  const normName = bomName.trim().toLowerCase();

  return cart.reduce((sum, item) => {
    const itemMatch =
      (matchedId && item.catalogId.toLowerCase() === matchedId) ||
      item.name.trim().toLowerCase().includes(normName) ||
      normName.includes(item.name.trim().toLowerCase());
    return itemMatch ? sum + item.quantity : sum;
  }, 0);
}

function findMatchingCartItemForCircuitComp(
  cart: ScannedCartItem[],
  comp: { id: string; type: string; label?: string; modelNumber?: string }
): ScannedCartItem | undefined {
  const safeCart = Array.isArray(cart) ? cart : [];
  const labelLower = String(comp.label || '').trim().toLowerCase();
  const modelLower = String(comp.modelNumber || '').trim().toLowerCase();
  const typeLower = String(comp.type || '').trim().toLowerCase();
  return safeCart.find((item) => {
    const iName = item.name.toLowerCase();
    const iModel = item.modelNumber.toLowerCase();
    const iCat = item.catalogId.toLowerCase();
    if (modelLower && (iModel.includes(modelLower) || modelLower.includes(iModel))) return true;
    if (labelLower && (iName.includes(labelLower) || labelLower.includes(iName) || iModel.includes(labelLower))) return true;
    if (typeLower && typeLower !== 'custom-module' && (iCat === typeLower || iName.includes(typeLower))) return true;
    return false;
  });
}

/**
 * Verifies AI-generated project deliverables against deterministic Virtual Lab ERC
 * and hardware cart availability so unsafe or unverified wiring is never passed silently.
 */
export function verifyAndMaterializeProjectSpec(params: {
  raw: RawAiGeneratedProjectInput;
  index: number;
  cart: ScannedCartItem[];
  language: VisionLanguage;
  preferredBoard?: VirtualComponentType;
}): GeneratedScannedProject {
  const { raw, index, cart, language, preferredBoard } = params;
  const isUr = language === 'ur-latn';
  const assessment = assessCartInventory(cart);

  const rawTitle = raw.overview?.name?.trim() || `Robotics Project #${index + 1}`;
  const rawDifficulty = raw.overview?.difficulty;
  const difficulty: 'Beginner' | 'Intermediate' | 'Advanced' =
    rawDifficulty === 'Intermediate' || rawDifficulty === 'Advanced' ? rawDifficulty : 'Beginner';

  // Materialize Virtual Lab components safely (supporting built-in 33 AND universal custom-module parts)
  const rawComps = Array.isArray(raw.circuitSpec?.components) ? raw.circuitSpec!.components : [];
  const normalizedComps: Array<{
    id: string;
    type: VirtualComponentType;
    label: string;
    color?: string;
    customSpec?: PlacedComponentCustomSpec;
  }> = [];
  const idRedirect = new Map<string, string>();

  rawComps.forEach((c, idx) => {
    const matchedBuiltin = normalizeVirtualComponentType(c.type || c.label || '');
    const compId = String(c.id || `comp-${idx + 1}`).trim();
    idRedirect.set(compId, compId);

    if (matchedBuiltin && matchedBuiltin !== 'custom-module') {
      normalizedComps.push({
        id: compId,
        type: matchedBuiltin,
        label: (c.label || COMPONENT_DEF_MAP[matchedBuiltin].shortLabel).trim(),
        color: c.color,
      });
      return;
    }

    const cartMatch = findMatchingCartItemForCircuitComp(cart, c);
    if (matchedBuiltin === 'custom-module' || c.customSpec || cartMatch) {
      const customSpec = normalizeAiCustomSpec(c.customSpec, cartMatch);
      normalizedComps.push({
        id: compId,
        type: 'custom-module',
        label: (c.label || c.modelNumber || cartMatch?.name || 'Custom Module').trim(),
        color: c.color,
        customSpec,
      });
    }
  });

  // Fallback to controller if none included
  if (
    !normalizedComps.some((c) => {
      const placeholder: PlacedComponent = {
        id: c.id,
        type: c.type,
        label: c.label,
        x: 0,
        y: 0,
        customSpec: c.customSpec,
      };
      return getPlacedComponentDef(placeholder).category === 'mcu';
    })
  ) {
    const fallbackBoard =
      preferredBoard ||
      (assessment.mcus[0]?.virtualLabType && assessment.mcus[0].virtualLabType !== 'custom-module'
        ? (assessment.mcus[0].virtualLabType as VirtualComponentType)
        : undefined) ||
      'arduino-uno';
    normalizedComps.unshift({
      id: 'mcu-1',
      type: fallbackBoard,
      label: COMPONENT_DEF_MAP[fallbackBoard].shortLabel,
    });
  }

  const placedComponents = layoutVirtualComponents(normalizedComps);
  const compMap = new Map(placedComponents.map((c) => [c.id, c]));

  const rawWires = Array.isArray(raw.circuitSpec?.wires) ? raw.circuitSpec!.wires : [];
  const validWires: VirtualWire[] = [];
  const droppedWires: string[] = [];

  rawWires.forEach((w, idx) => {
    const fromId = idRedirect.get(String(w.fromComponentId || '').trim()) || String(w.fromComponentId || '').trim();
    const toId = idRedirect.get(String(w.toComponentId || '').trim()) || String(w.toComponentId || '').trim();
    const fromComp = compMap.get(fromId);
    const toComp = compMap.get(toId);
    if (!fromComp || !toComp || fromId === toId) {
      droppedWires.push(`Skipped wire ${idx + 1}: unknown component (${fromId} -> ${toId})`);
      return;
    }
    const fromPinId = resolveValidPinId(fromComp, w.fromPinId);
    const toPinId = resolveValidPinId(toComp, w.toPinId);
    if (!fromPinId || !toPinId) {
      droppedWires.push(
        `Skipped wire ${idx + 1}: invalid pin ${fromComp.label}.${w.fromPinId} -> ${toComp.label}.${w.toPinId}`
      );
      return;
    }

    const draft: VirtualWire = {
      id: `vw-${idx + 1}`,
      fromComponentId: fromComp.id,
      fromPinId,
      toComponentId: toComp.id,
      toPinId,
      color: DEFAULT_WIRE_COLOR_CONFIG.signal,
      label: w.label || '',
    };
    draft.color = resolveConfigurableWireColor(draft, compMap, DEFAULT_WIRE_COLOR_CONFIG);
    validWires.push(draft);
  });

  const code =
    raw.arduinoCode?.code?.trim() ||
    `// ${rawTitle}\nvoid setup() {\n  Serial.begin(115200);\n}\nvoid loop() {\n  delay(500);\n}`;

  const labState: VirtualLabWorkspaceState = {
    presetId: `scan-project-${raw.id || index + 1}`,
    components: placedComponents,
    wires: validWires,
    code,
  };

  // Run deterministic ERC checks
  const erc = runCircuitDiagnostics(placedComponents, validWires, code);
  const ercErrors = erc.issues.filter((i) => i.severity === 'error');
  const ercIssues = erc.issues.map((i) => `${i.severity.toUpperCase()}: ${i.title}`);

  // Build BOM & cross-check cart availability
  const rawBom = Array.isArray(raw.bom) ? raw.bom : [];
  const bom: BomEntry[] = rawBom.map((entry) => {
    const qty = Math.max(1, Math.round(Number(entry.quantity ?? 1)));
    const name = String(entry.name || 'Electronic Component').trim();
    const matchedCatId = entry.catalogId || matchTrustedComponentId(name) || '';
    const inCartQty = findMatchingCartQuantity(cart, name, matchedCatId);
    const unitPricePkr = Math.max(
      0,
      Math.round(Number(entry.estimatedUnitPricePkr ?? estimateComponentPricePkr(matchedCatId, name)))
    );
    const status: BomEntry['status'] =
      inCartQty >= qty ? 'in-cart' : inCartQty > 0 ? 'partial' : 'missing';

    return {
      name,
      quantity: qty,
      specifications: String(entry.specifications || 'Standard module rating').trim(),
      purpose: String(entry.purpose || 'Core project hardware').trim(),
      status,
      inCartQuantity: inCartQty,
      unitPricePkr,
      lineTotalPkr: unitPricePkr * qty,
    };
  });

  // Ensure LED safety rule: if project uses an LED, a series resistor MUST exist in circuit AND in BOM
  const usesLed = placedComponents.some((c) => c.type === 'led' || c.type === 'rgb-led');
  const missingComponents: MissingComponentReport[] = (Array.isArray(raw.missingComponents)
    ? raw.missingComponents
    : []
  ).map((m) => {
    const cid = m.catalogId || matchTrustedComponentId(m.name || '') || '';
    const name = String(m.name || 'Required Component').trim();
    return {
      id: cid || undefined,
      name,
      quantityNeeded: Math.max(1, Math.round(Number(m.quantityNeeded ?? 1))),
      reason: String(m.reason || 'Required by this circuit design').trim(),
      compatibleAlternatives: Array.isArray(m.compatibleAlternatives)
        ? m.compatibleAlternatives.filter((s): s is string => typeof s === 'string')
        : [],
      estimatedPricePkr: Math.max(
        0,
        Math.round(Number(m.estimatedPricePkr ?? estimateComponentPricePkr(cid, name)))
      ),
      criticalForSafety: Boolean(m.criticalForSafety),
    };
  });

  // Also promote missing/partial BOM items that aren't yet in missingComponents
  for (const b of bom) {
    if (b.status === 'in-cart') continue;
    const needed = Math.max(1, b.quantity - b.inCartQuantity);
    const alreadyListed = missingComponents.some(
      (m) => m.name.toLowerCase().includes(b.name.toLowerCase()) || b.name.toLowerCase().includes(m.name.toLowerCase())
    );
    if (!alreadyListed) {
      const isResistor = /resistor|220|330/i.test(b.name);
      missingComponents.push({
        name: b.name,
        quantityNeeded: needed,
        reason: isResistor && usesLed
          ? 'Required current-limiting resistor to protect the LED and microcontroller GPIO pin.'
          : b.purpose,
        compatibleAlternatives: isResistor ? ['330Ω Resistor', '470Ω Resistor'] : [],
        estimatedPricePkr: b.unitPricePkr,
        criticalForSafety: isResistor && usesLed,
      });
    }
  }

  // Enforce LED series resistor presence in cart if circuit includes LED
  if (usesLed && assessment.resistors.length === 0) {
    const hasResistorMissing = missingComponents.some((m) => /resistor|220|330|ω/i.test(m.name));
    if (!hasResistorMissing) {
      missingComponents.unshift({
        id: 'resistor-220',
        name: '220Ω Current-Limiting Resistor',
        quantityNeeded: 1,
        reason: isUr
          ? 'SAFETY: LED ko direct Arduino/ESP32 pin se lagane se LED ya pin jal sakti hai; 220Ω resistor lazmi hai.'
          : 'CRITICAL SAFETY: An LED needs a 220Ω–330Ω series resistor to limit GPIO current safely.',
        compatibleAlternatives: ['330Ω Resistor', '470Ω Resistor'],
        estimatedPricePkr: COMPONENT_ESTIMATED_PKR['resistor-220'],
        criticalForSafety: true,
      });
    }
  }

  const circuitSafeToBuild = ercErrors.length === 0 && placedComponents.length >= 2 && validWires.length >= 2;
  const safetyBlockReason = !circuitSafeToBuild
    ? ercErrors.map((e) => e.title).join('; ') || 'Circuit failed safety ERC verification.'
    : undefined;

  const hasAnyMissing = missingComponents.length > 0;
  const readinessStatus: 'ready' | 'missing-parts' =
    !hasAnyMissing && circuitSafeToBuild ? 'ready' : 'missing-parts';

  const totalBomUnits = bom.reduce((s, b) => s + b.quantity, 0);
  const coveredUnits = bom.reduce((s, b) => s + Math.min(b.quantity, b.inCartQuantity), 0);
  const readinessScore =
    totalBomUnits > 0
      ? Math.round((coveredUnits / totalBomUnits) * 100)
      : readinessStatus === 'ready'
      ? 100
      : 55;

  const totalCostPkr = bom.reduce((s, b) => s + b.lineTotalPkr, 0);
  const missingCostPkr = missingComponents.reduce(
    (s, m) => s + m.estimatedPricePkr * m.quantityNeeded,
    0
  );

  return {
    id: String(raw.id || `proj-${index + 1}`),
    rank: Number(raw.rank ?? index + 1),
    readinessStatus,
    readinessScore,
    circuitSafeToBuild,
    safetyBlockReason,
    overview: {
      name: rawTitle,
      description:
        raw.overview?.description?.trim() ||
        'AI-generated robotics & embedded build tailored from your scanned component inventory.',
      workingPrinciple:
        raw.overview?.workingPrinciple?.trim() ||
        'Controller reads inputs or drives output pins through verified power and signal connections.',
      difficulty,
      learningObjectives: Array.isArray(raw.overview?.learningObjectives)
        ? raw.overview!.learningObjectives.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : ['Digital I/O wiring & series protection', 'Firmware upload & serial verification'],
    },
    bom,
    totalCostPkr,
    missingCostPkr,
    missingComponents,
    circuitSpec: {
      controllerType: placedComponents.find((c) => getPlacedComponentDef(c).category === 'mcu')?.type,
      components: placedComponents.map((c) => ({
        id: c.id,
        type: c.type,
        label: c.label,
        color: c.color,
        customSpec: c.customSpec,
      })),
      wires: validWires.map((w) => ({
        fromComponentId: w.fromComponentId,
        fromPinId: w.fromPinId,
        toComponentId: w.toComponentId,
        toPinId: w.toPinId,
        label: w.label,
      })),
    },
    labState,
    wiringTable: buildWiringTableFromLab(labState),
    arduinoCode: {
      filename: raw.arduinoCode?.filename?.trim() || 'sketch_robomentor_build.ino',
      code,
      beginnerExplanation:
        raw.arduinoCode?.beginnerExplanation?.trim() ||
        (isUr
          ? 'setup() pins ko configure karta hai aur loop() continuously project logic chalata hai.'
          : 'setup() initializes pin directions and loop() continuously executes the main hardware logic.'),
      librariesRequired: Array.isArray(raw.arduinoCode?.librariesRequired)
        ? raw.arduinoCode!.librariesRequired.filter((s): s is string => typeof s === 'string')
        : [],
    },
    assemblyGuide: Array.isArray(raw.assemblyGuide) && raw.assemblyGuide.length > 0
      ? raw.assemblyGuide.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [
          'Disconnect USB and battery power before placing components.',
          'Wire GND and VCC rails first, then connect GPIO/signal lines per the pin table.',
          'Verify resistor values and polarity, then upload firmware and test.',
        ],
    troubleshooting: Array.isArray(raw.troubleshooting) && raw.troubleshooting.length > 0
      ? raw.troubleshooting.map((t) => ({
          issue: String(t.issue || 'No output').trim(),
          cause: String(t.cause || 'Loose wire or wrong pin').trim(),
          solution: String(t.solution || 'Verify pin mapping and GND continuity.').trim(),
        }))
      : [
          {
            issue: 'Component does not respond after upload',
            cause: 'Pin mismatch or missing Common GND',
            solution: 'Compare physical wires to the Pin-to-Pin Connection Table and verify USB COM port.',
          },
        ],
    ercPassed: ercErrors.length === 0,
    ercIssues: [...ercIssues, ...droppedWires],
  };
}

/**
 * Generates a compact (<8 KB) Markdown + BOM summary for Firestore PinnedArtifact storage
 * (strictly excluding base64 images to respect Firestore 1MB & 32KB artifact limits).
 */
export function buildCartBomMarkdown(cart: ScannedCartItem[], projectTitle?: string): string {
  const assessment = assessCartInventory(cart);
  const totalPkr = cart.reduce((sum, item) => sum + item.estimatedPricePkr * item.quantity, 0);

  const lines: string[] = [
    `# Scanned Hardware Component Cart${projectTitle ? ` — ${projectTitle}` : ''}`,
    '',
    `- **Distinct Items:** ${cart.length} (${assessment.totalUnits} total units)`,
    `- **Estimated Cart Value:** PKR ${totalPkr.toLocaleString()}`,
    '',
    '| Component | Model | Qty | Voltage / Specs | Unit PKR | Subtotal PKR |',
    '|---|---|---:|---|---:|---:|',
  ];

  for (const item of cart) {
    lines.push(
      `| ${item.name.replace(/\|/g, '/')} | ${item.modelNumber.replace(/\|/g, '/')} | ${item.quantity} | ${item.operatingVoltage.replace(/\|/g, '/')} | ${item.estimatedPricePkr} | ${item.estimatedPricePkr * item.quantity} |`
    );
  }

  if (assessment.missingEssentials.length > 0) {
    lines.push('', '## Recommended Missing Components', '');
    for (const m of assessment.missingEssentials) {
      lines.push(
        `- **${m.name} (×${m.quantityNeeded})** (~PKR ${m.estimatedPricePkr * m.quantityNeeded}): ${m.reason}`
      );
    }
  }

  return lines.join('\n').slice(0, 30_000);
}
