import { classifyClientMentorError, MentorApiError, MentorErrorCode } from './aiMentorClient';
import {
  ClientImageQualityReport,
  CustomComponentRecord,
  DetectedComponentResult,
  hydrateAndDeduplicateDetections,
  safeDatasheetUrl,
  VerificationStatus,
  VisionLanguage,
  VisionScanResponse,
} from './visionComponentDb';
import {
  GeneratedScannedProject,
  MissingComponentReport,
  ScannedCartItem,
  VisionProjectGenerationResponse,
} from './visionProjectBuilder';
import {
  PlacedComponent,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualWire,
} from './virtualLabLibrary';

export interface CompressedCaptureResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  qualityReport: ClientImageQualityReport;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === 'string');
}

function asNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeDetectedComponent(raw: unknown, idx = 0): DetectedComponentResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawPinFunctions = Array.isArray(obj.pinFunctions)
    ? obj.pinFunctions
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => ({
          pinName: typeof p.pinName === 'string' ? p.pinName : 'PIN',
          pinFunction: typeof p.pinFunction === 'string' ? p.pinFunction : 'Signal / Power',
          voltage: typeof p.voltage === 'string' ? p.voltage : 'Verify',
        }))
    : [];

  const pinNames = asStringArray(obj.pinNames);
  const resolvedPinNames = pinNames.length > 0 ? pinNames : rawPinFunctions.map((p) => p.pinName);

  const visibleMarkings = asStringArray(obj.visibleMarkings);
  const visualFeatures =
    typeof obj.visualFeatures === 'string' && obj.visualFeatures.trim()
      ? obj.visualFeatures.trim()
      : undefined;
  const currentRating =
    typeof obj.currentRating === 'string' && obj.currentRating.trim()
      ? obj.currentRating.trim()
      : undefined;
  const datasheetUrl = safeDatasheetUrl(obj.datasheetUrl);
  const compatibilityNotes =
    typeof obj.compatibilityNotes === 'string' && obj.compatibilityNotes.trim()
      ? obj.compatibilityNotes.trim()
      : undefined;
  const groundingSources = Array.isArray(obj.groundingSources)
    ? obj.groundingSources
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => ({
          title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : 'Reference',
          url: safeDatasheetUrl(s.url) || '',
        }))
        .filter((s) => Boolean(s.url))
    : undefined;
  const verificationStatus = (
    typeof obj.verificationStatus === 'string' ? obj.verificationStatus : undefined
  ) as VerificationStatus | undefined;

  // If the payload came directly from an unhydrated or partial source without pinFunctions,
  // try hydrating through the trusted catalog if matched, otherwise keep normalized arrays.
  if (rawPinFunctions.length === 0 && typeof obj.matchedCatalogId === 'string' && obj.matchedCatalogId) {
    const hydrated = hydrateAndDeduplicateDetections([obj as Partial<DetectedComponentResult>]);
    if (hydrated[0]) {
      return {
        ...hydrated[0],
        visibleMarkings: visibleMarkings.length > 0 ? visibleMarkings : hydrated[0].visibleMarkings,
        visualFeatures: visualFeatures || hydrated[0].visualFeatures,
        datasheetUrl: datasheetUrl || hydrated[0].datasheetUrl,
        groundingSources:
          groundingSources && groundingSources.length > 0
            ? groundingSources
            : hydrated[0].groundingSources,
      };
    }
  }

  return {
    localId:
      typeof obj.localId === 'string' && obj.localId.trim()
        ? obj.localId.trim()
        : `det-${idx + 1}`,
    componentName:
      typeof obj.componentName === 'string' && obj.componentName.trim()
        ? obj.componentName.trim()
        : 'Unidentified Electronic Component',
    modelNumber:
      typeof obj.modelNumber === 'string' && obj.modelNumber.trim()
        ? obj.modelNumber.trim()
        : 'Uncertain / Unconfirmed',
    matchedCatalogId:
      typeof obj.matchedCatalogId === 'string' && obj.matchedCatalogId.trim()
        ? obj.matchedCatalogId.trim()
        : 'unknown',
    category:
      typeof obj.category === 'string' && obj.category.trim()
        ? obj.category.trim()
        : 'Uncategorized',
    manufacturer:
      typeof obj.manufacturer === 'string' && obj.manufacturer.trim()
        ? obj.manufacturer.trim()
        : 'Generic',
    confidence: Math.max(0, Math.min(100, Math.round(asNumber(obj.confidence, 0)))),
    isUncertain: Boolean(obj.isUncertain),
    isUnknown: Boolean(obj.isUnknown),
    needsUserConfirmation: Boolean(obj.needsUserConfirmation),
    confirmationPrompt:
      typeof obj.confirmationPrompt === 'string' ? obj.confirmationPrompt : undefined,
    visuallySimilarVariants: asStringArray(obj.visuallySimilarVariants),
    pinCount: Math.max(0, Math.round(asNumber(obj.pinCount, rawPinFunctions.length))),
    pinNames: resolvedPinNames,
    pinFunctions: rawPinFunctions,
    pinCountVerified:
      typeof obj.pinCountVerified === 'boolean' ? obj.pinCountVerified : rawPinFunctions.length > 0,
    operatingVoltage:
      typeof obj.operatingVoltage === 'string' && obj.operatingVoltage.trim()
        ? obj.operatingVoltage.trim()
        : 'Verify datasheet',
    currentRating,
    electricalSpecs:
      typeof obj.electricalSpecs === 'string' && obj.electricalSpecs.trim()
        ? obj.electricalSpecs.trim()
        : 'Inspect markings and datasheet before powering.',
    externalPowerRequired: Boolean(obj.externalPowerRequired),
    estimatedPricePkr:
      obj.estimatedPricePkr !== undefined ? Math.max(0, Math.round(asNumber(obj.estimatedPricePkr, 150))) : undefined,
    datasheetUrl,
    groundingSources: groundingSources && groundingSources.length > 0 ? groundingSources : undefined,
    compatibilityNotes,
    visibleMarkings: visibleMarkings.length > 0 ? visibleMarkings : undefined,
    visualFeatures,
    verificationStatus,
    isCustomCatalog: Boolean(obj.isCustomCatalog),
    safetyNotes: asStringArray(obj.safetyNotes),
    notes: typeof obj.notes === 'string' ? obj.notes : '',
  };
}

export function normalizeVisionScanResponse(raw: unknown): VisionScanResponse {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawQuality =
    obj.imageQuality && typeof obj.imageQuality === 'object'
      ? (obj.imageQuality as Record<string, unknown>)
      : {};

  const lighting =
    rawQuality.lighting === 'dim' || rawQuality.lighting === 'overexposed'
      ? rawQuality.lighting
      : 'good';
  const sharpness =
    rawQuality.sharpness === 'blurry' || rawQuality.sharpness === 'slightly-blurry'
      ? rawQuality.sharpness
      : 'sharp';
  const framing =
    rawQuality.framing === 'partial' || rawQuality.framing === 'cluttered'
      ? rawQuality.framing
      : 'clear';

  const detectedComponents = Array.isArray(obj.detectedComponents)
    ? obj.detectedComponents.map((det, idx) => normalizeDetectedComponent(det, idx))
    : [];

  return {
    imageQuality: {
      acceptable: typeof rawQuality.acceptable === 'boolean' ? rawQuality.acceptable : true,
      lighting,
      sharpness,
      framing,
      issues: asStringArray(rawQuality.issues),
    },
    detectedComponents,
    overallSummary:
      typeof obj.overallSummary === 'string' && obj.overallSummary.trim()
        ? obj.overallSummary.trim()
        : detectedComponents.length > 0
        ? `Identified ${detectedComponents.length} component(s). Verify markings before wiring.`
        : 'No electronic components could be identified reliably from this image.',
    modelUsed: typeof obj.modelUsed === 'string' ? obj.modelUsed : undefined,
    disclaimer:
      typeof obj.disclaimer === 'string' && obj.disclaimer.trim()
        ? obj.disclaimer.trim()
        : 'Visual recognition estimates probable hardware models only. Always verify pin labels before applying power.',
  };
}

function normalizeMissingReport(raw: unknown): MissingComponentReport {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    id: typeof obj.id === 'string' ? obj.id : undefined,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Component',
    quantityNeeded: Math.max(1, Math.round(asNumber(obj.quantityNeeded, 1))),
    reason: typeof obj.reason === 'string' ? obj.reason : '',
    compatibleAlternatives: asStringArray(obj.compatibleAlternatives),
    estimatedPricePkr: Math.max(0, Math.round(asNumber(obj.estimatedPricePkr, 0))),
    criticalForSafety: Boolean(obj.criticalForSafety),
  };
}

function normalizeGeneratedProject(raw: unknown, idx = 0): GeneratedScannedProject {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ov = obj.overview && typeof obj.overview === 'object' ? (obj.overview as Record<string, unknown>) : {};
  const codeObj =
    obj.arduinoCode && typeof obj.arduinoCode === 'object'
      ? (obj.arduinoCode as Record<string, unknown>)
      : {};
  const labObj =
    obj.labState && typeof obj.labState === 'object' ? (obj.labState as Record<string, unknown>) : {};
  const circuitSpecObj =
    obj.circuitSpec && typeof obj.circuitSpec === 'object'
      ? (obj.circuitSpec as Record<string, unknown>)
      : {};

  const difficulty =
    ov.difficulty === 'Intermediate' || ov.difficulty === 'Advanced' ? ov.difficulty : 'Beginner';

  const bom = Array.isArray(obj.bom)
    ? obj.bom
        .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
        .map((b) => ({
          name: typeof b.name === 'string' ? b.name : 'Component',
          quantity: Math.max(1, Math.round(asNumber(b.quantity, 1))),
          specifications: typeof b.specifications === 'string' ? b.specifications : '',
          purpose: typeof b.purpose === 'string' ? b.purpose : '',
          status: (b.status === 'in-cart' || b.status === 'partial' ? b.status : 'missing') as
            | 'in-cart'
            | 'partial'
            | 'missing',
          inCartQuantity: Math.max(0, Math.round(asNumber(b.inCartQuantity, 0))),
          unitPricePkr: Math.max(0, Math.round(asNumber(b.unitPricePkr, 0))),
          lineTotalPkr: Math.max(0, Math.round(asNumber(b.lineTotalPkr, 0))),
        }))
    : [];

  const wiringTable = Array.isArray(obj.wiringTable)
    ? obj.wiringTable
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
        .map((w) => ({
          fromDevice: typeof w.fromDevice === 'string' ? w.fromDevice : '',
          fromPin: typeof w.fromPin === 'string' ? w.fromPin : '',
          toDevice: typeof w.toDevice === 'string' ? w.toDevice : '',
          toPin: typeof w.toPin === 'string' ? w.toPin : '',
          signalRole: typeof w.signalRole === 'string' ? w.signalRole : 'signal',
          wireColorName: typeof w.wireColorName === 'string' ? w.wireColorName : 'Yellow',
          note: typeof w.note === 'string' ? w.note : '',
        }))
    : [];

  const troubleshooting = Array.isArray(obj.troubleshooting)
    ? obj.troubleshooting
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t) => ({
          issue: typeof t.issue === 'string' ? t.issue : 'Hardware check',
          cause: typeof t.cause === 'string' ? t.cause : '',
          solution: typeof t.solution === 'string' ? t.solution : '',
        }))
    : [];

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `proj-${idx + 1}`,
    rank: Math.max(1, Math.round(asNumber(obj.rank, idx + 1))),
    readinessStatus: obj.readinessStatus === 'ready' ? 'ready' : 'missing-parts',
    readinessScore: Math.max(0, Math.min(100, Math.round(asNumber(obj.readinessScore, 0)))),
    circuitSafeToBuild: Boolean(obj.circuitSafeToBuild),
    safetyBlockReason: typeof obj.safetyBlockReason === 'string' ? obj.safetyBlockReason : undefined,
    overview: {
      name: typeof ov.name === 'string' && ov.name.trim() ? ov.name.trim() : `Robotics Build #${idx + 1}`,
      description: typeof ov.description === 'string' ? ov.description : '',
      workingPrinciple: typeof ov.workingPrinciple === 'string' ? ov.workingPrinciple : '',
      difficulty,
      learningObjectives: asStringArray(ov.learningObjectives),
    },
    bom,
    totalCostPkr: Math.max(0, Math.round(asNumber(obj.totalCostPkr, 0))),
    missingCostPkr: Math.max(0, Math.round(asNumber(obj.missingCostPkr, 0))),
    missingComponents: Array.isArray(obj.missingComponents)
      ? obj.missingComponents.map(normalizeMissingReport)
      : [],
    circuitSpec: {
      controllerType:
        typeof circuitSpecObj.controllerType === 'string'
          ? circuitSpecObj.controllerType
          : undefined,
      components: Array.isArray(circuitSpecObj.components)
        ? (circuitSpecObj.components as GeneratedScannedProject['circuitSpec']['components'])
        : [],
      wires: Array.isArray(circuitSpecObj.wires)
        ? (circuitSpecObj.wires as GeneratedScannedProject['circuitSpec']['wires'])
        : [],
    },
    labState: {
      presetId:
        typeof labObj.presetId === 'string' && labObj.presetId.trim()
          ? labObj.presetId.trim()
          : `vision-proj-${idx + 1}`,
      components: Array.isArray(labObj.components) ? (labObj.components as PlacedComponent[]) : [],
      wires: Array.isArray(labObj.wires) ? (labObj.wires as VirtualWire[]) : [],
      code: typeof labObj.code === 'string' ? labObj.code : '',
      hexMeta:
        labObj.hexMeta && typeof labObj.hexMeta === 'object'
          ? (labObj.hexMeta as VirtualLabWorkspaceState['hexMeta'])
          : undefined,
    } satisfies VirtualLabWorkspaceState,
    wiringTable,
    arduinoCode: {
      filename: typeof codeObj.filename === 'string' && codeObj.filename.trim() ? codeObj.filename.trim() : 'firmware.ino',
      code: typeof codeObj.code === 'string' ? codeObj.code : '',
      beginnerExplanation: typeof codeObj.beginnerExplanation === 'string' ? codeObj.beginnerExplanation : '',
      librariesRequired: asStringArray(codeObj.librariesRequired),
    },
    assemblyGuide: asStringArray(obj.assemblyGuide),
    troubleshooting,
    ercPassed: Boolean(obj.ercPassed),
    ercIssues: asStringArray(obj.ercIssues),
  };
}

export function normalizeProjectGenerationResponse(raw: unknown): VisionProjectGenerationResponse {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const projects = Array.isArray(obj.projects)
    ? obj.projects.map((p, idx) => normalizeGeneratedProject(p, idx))
    : [];

  return {
    cartSummary: typeof obj.cartSummary === 'string' ? obj.cartSummary : '',
    cartReadinessOverview:
      typeof obj.cartReadinessOverview === 'string' ? obj.cartReadinessOverview : '',
    cartMissingRecommendations: Array.isArray(obj.cartMissingRecommendations)
      ? obj.cartMissingRecommendations.map(normalizeMissingReport)
      : [],
    projects,
    modelUsed: typeof obj.modelUsed === 'string' ? obj.modelUsed : undefined,
  };
}

/**
 * Computes brightness, sharpness (edge gradient energy), and dimension checks
 * directly from RGBA pixels on an HTMLCanvasElement without uploading anything.
 */
export function assessCanvasImageQuality(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): ClientImageQualityReport {
  const warnings: string[] = [];
  if (width < 200 || height < 150) {
    warnings.push('Image resolution is very low — move closer or use a clearer photo.');
  }

  // Sample onto a small analysis grid for fast edge & luminance checks
  const sampleW = Math.min(240, width);
  const sampleH = Math.min(180, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  const stepX = Math.max(1, Math.floor(width / sampleW));
  const stepY = Math.max(1, Math.floor(height / sampleH));

  let lumaSum = 0;
  let lumaCount = 0;
  let edgeSum = 0;
  let edgeCount = 0;

  const lumaAt = (px: number, py: number) => {
    const idx = (py * width + px) * 4;
    return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  };

  for (let y = 0; y < height - stepY; y += stepY) {
    for (let x = 0; x < width - stepX; x += stepX) {
      const l = lumaAt(x, y);
      lumaSum += l;
      lumaCount++;
      const dx = Math.abs(l - lumaAt(x + stepX, y));
      const dy = Math.abs(l - lumaAt(x, y + stepY));
      edgeSum += dx + dy;
      edgeCount++;
    }
  }

  const meanBrightness = lumaCount > 0 ? Math.round(lumaSum / lumaCount) : 0;
  const sharpnessScore = edgeCount > 0 ? Math.round((edgeSum / edgeCount) * 10) / 10 : 0;

  if (meanBrightness < 42) {
    warnings.push('Image appears dark — add desk lighting or move near a bright lamp.');
  } else if (meanBrightness > 235) {
    warnings.push('Image appears overexposed — reduce direct glare on PCB silkscreen.');
  }

  if (sharpnessScore < 6.5) {
    warnings.push('Image may be blurry or low-detail — hold the component steady so chip labels are sharp.');
  }

  return {
    width,
    height,
    meanBrightness,
    sharpnessScore,
    acceptable: warnings.length === 0,
    warnings,
  };
}

/**
 * Compresses a live <video> frame or loaded HTMLImageElement into a lightweight
 * JPEG (max 960px edge, quality 0.78) for fast backend Vision scanning.
 */
export function compressVisualSourceToJpeg(
  source: HTMLVideoElement | HTMLImageElement,
  naturalWidth: number,
  naturalHeight: number
): CompressedCaptureResult {
  const maxEdge = 960;
  const scale = Math.min(1, maxEdge / Math.max(naturalWidth || 1, naturalHeight || 1));
  const targetW = Math.max(1, Math.round(naturalWidth * scale));
  const targetH = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable in this browser.');
  }

  ctx.drawImage(source, 0, 0, targetW, targetH);
  const qualityReport = assessCanvasImageQuality(ctx, targetW, targetH);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');

  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    qualityReport,
  };
}

export async function loadAndCompressUploadedImage(file: File): Promise<CompressedCaptureResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a JPEG, PNG, or WebP image file.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode the selected image file.'));
      el.src = objectUrl;
    });
    return compressVisualSourceToJpeg(img, img.naturalWidth, img.naturalHeight);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function scanComponentImage(params: {
  imageBase64: string;
  mimeType: string;
  language: VisionLanguage;
  userHint?: string;
  customCatalog?: CustomComponentRecord[];
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<VisionScanResponse> {
  const timeoutMs = params.timeoutMs ?? 100_000;
  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort(params.signal?.reason);
  if (params.signal) {
    if (params.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    params.signal.addEventListener('abort', onAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Vision scan timed out after ${Math.round(timeoutMs / 1000)}s.`));
  }, timeoutMs);

  try {
    const res = await fetch('/api/vision-scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: params.imageBase64,
        mimeType: params.mimeType,
        language: params.language,
        userHint: params.userHint,
        customCatalog: Array.isArray(params.customCatalog) ? params.customCatalog.slice(0, 60) : undefined,
      }),
      signal: controller.signal,
    });

    const rawText = await res.text().catch(() => '');
    let parsed: unknown = null;
    let jsonParseFailed = false;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        jsonParseFailed = true;
      }
    }

    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      const msg =
        typeof errObj.error === 'string' && errObj.error
          ? errObj.error
          : rawText || `Vision scan failed with HTTP ${res.status}`;
      const effectiveStatus =
        typeof errObj.statusCode === 'number' ? errObj.statusCode : res.status;
      const code = (
        typeof errObj.errorCode === 'string'
          ? errObj.errorCode
          : effectiveStatus >= 500
          ? 'SERVER_ERROR'
          : 'BAD_REQUEST'
      ) as MentorErrorCode;
      throw new MentorApiError(msg, code, effectiveStatus);
    }

    if (jsonParseFailed || !parsed || typeof parsed !== 'object') {
      const trimmed = rawText.trim().toLowerCase();
      if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
        throw new MentorApiError(
          'The AI backend is warming up or temporarily busy. Please wait a few seconds and click Scan Component again.',
          'MODEL_UNAVAILABLE',
          503
        );
      }
      throw new MentorApiError(
        'Vision scanner received an invalid server response. Please retry.',
        'SERVER_ERROR',
        502
      );
    }

    return normalizeVisionScanResponse(parsed);
  } catch (err) {
    if (timedOut) {
      throw new MentorApiError(
        `Vision scan timed out after ${Math.round(timeoutMs / 1000)} seconds. Please retry with a smaller or clearer image.`,
        'REQUEST_TIMEOUT',
        504
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener('abort', onAbort);
    }
  }
}

export async function generateProjectsFromCart(params: {
  cartItems: ScannedCartItem[];
  language: VisionLanguage;
  preferredBoard?: VirtualComponentType;
  goalHint?: string;
  customCatalog?: CustomComponentRecord[];
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<VisionProjectGenerationResponse> {
  const timeoutMs = params.timeoutMs ?? 105_000;
  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort(params.signal?.reason);
  if (params.signal) {
    if (params.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    params.signal.addEventListener('abort', onAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Project generation timed out after ${Math.round(timeoutMs / 1000)}s.`));
  }, timeoutMs);

  // Strip local base64 image thumbnails before sending cart inventory to backend
  const leanCartItems = (Array.isArray(params.cartItems) ? params.cartItems : []).map(
    ({ thumbnailDataUrl: _ignored, ...rest }) => rest
  );

  try {
    const res = await fetch('/api/vision-project-generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cartItems: leanCartItems,
        language: params.language,
        preferredBoard: params.preferredBoard,
        goalHint: params.goalHint,
        customCatalog: Array.isArray(params.customCatalog) ? params.customCatalog.slice(0, 60) : undefined,
      }),
      signal: controller.signal,
    });

    const rawText = await res.text().catch(() => '');
    let parsed: unknown = null;
    let jsonParseFailed = false;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        jsonParseFailed = true;
      }
    }

    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      const msg =
        typeof errObj.error === 'string' && errObj.error
          ? errObj.error
          : rawText || `Project generation failed with HTTP ${res.status}`;
      const effectiveStatus =
        typeof errObj.statusCode === 'number' ? errObj.statusCode : res.status;
      const code = (
        typeof errObj.errorCode === 'string'
          ? errObj.errorCode
          : effectiveStatus >= 500
          ? 'SERVER_ERROR'
          : 'BAD_REQUEST'
      ) as MentorErrorCode;
      throw new MentorApiError(msg, code, effectiveStatus);
    }

    if (jsonParseFailed || !parsed || typeof parsed !== 'object') {
      const trimmed = rawText.trim().toLowerCase();
      if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
        throw new MentorApiError(
          'The AI backend is warming up or temporarily busy. Please wait a few seconds and retry.',
          'MODEL_UNAVAILABLE',
          503
        );
      }
      throw new MentorApiError(
        'Project generator received an invalid server response. Please retry.',
        'SERVER_ERROR',
        502
      );
    }

    return normalizeProjectGenerationResponse(parsed);
  } catch (err) {
    if (timedOut) {
      throw new MentorApiError(
        `Project generation timed out after ${Math.round(timeoutMs / 1000)} seconds. Please retry.`,
        'REQUEST_TIMEOUT',
        504
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener('abort', onAbort);
    }
  }
}

export interface VisionLookupClientResponse {
  found: boolean;
  component: DetectedComponentResult | null;
  sources: Array<{ title: string; url: string }>;
  searchGrounded: boolean;
  modelUsed?: string;
  message: string;
}

export async function lookupComponentSpecs(params: {
  query: string;
  visibleMarkings?: string[];
  categoryHint?: string;
  language: VisionLanguage;
  customCatalog?: CustomComponentRecord[];
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<VisionLookupClientResponse> {
  const timeoutMs = params.timeoutMs ?? 45_000;
  const controller = new AbortController();
  let timedOut = false;

  const onAbort = () => controller.abort(params.signal?.reason);
  if (params.signal) {
    if (params.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    params.signal.addEventListener('abort', onAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Component spec lookup timed out after ${Math.round(timeoutMs / 1000)}s.`));
  }, timeoutMs);

  try {
    const res = await fetch('/api/vision-lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: params.query,
        visibleMarkings: params.visibleMarkings,
        categoryHint: params.categoryHint,
        language: params.language,
        customCatalog: Array.isArray(params.customCatalog) ? params.customCatalog.slice(0, 60) : undefined,
      }),
      signal: controller.signal,
    });

    const rawText = await res.text().catch(() => '');
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      const msg =
        typeof errObj.error === 'string' && errObj.error
          ? errObj.error
          : rawText || `Specification lookup failed with HTTP ${res.status}`;
      const effectiveStatus =
        typeof errObj.statusCode === 'number' ? errObj.statusCode : res.status;
      const code = (
        typeof errObj.errorCode === 'string'
          ? errObj.errorCode
          : effectiveStatus >= 500
          ? 'SERVER_ERROR'
          : 'BAD_REQUEST'
      ) as MentorErrorCode;
      throw new MentorApiError(msg, code, effectiveStatus);
    }

    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    const sources = Array.isArray(obj.sources)
      ? obj.sources
          .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
          .map((s) => ({
            title: typeof s.title === 'string' ? s.title : 'Datasheet',
            url: safeDatasheetUrl(s.url) || '',
          }))
          .filter((s) => Boolean(s.url))
      : [];

    return {
      found: Boolean(obj.found),
      component: obj.component ? normalizeDetectedComponent(obj.component, 0) : null,
      sources,
      searchGrounded: Boolean(obj.searchGrounded),
      modelUsed: typeof obj.modelUsed === 'string' ? obj.modelUsed : undefined,
      message:
        typeof obj.message === 'string'
          ? obj.message
          : obj.found
          ? 'Specifications retrieved.'
          : 'No matching datasheet specifications found.',
    };
  } catch (err) {
    if (timedOut) {
      throw new MentorApiError(
        `Specification lookup timed out after ${Math.round(timeoutMs / 1000)} seconds. Please retry.`,
        'REQUEST_TIMEOUT',
        504
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener('abort', onAbort);
    }
  }
}
