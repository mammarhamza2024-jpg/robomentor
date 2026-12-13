import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Cpu,
  Database,
  Edit3,
  ExternalLink,
  History,
  ImagePlus,
  Layers,
  Loader2,
  Minus,
  PackageCheck,
  Plus,
  PowerOff,
  RefreshCw,
  Repeat,
  Save,
  Scan,
  Search,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  SwitchCamera,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { MentorApiError } from '../lib/aiMentorClient';
import { Project } from '../types/workspace';
import {
  getPlacedComponentDef,
  inferPinRoleFromLabel,
  PlacedComponentCustomSpec,
  VirtualComponentType,
  VirtualLabWorkspaceState,
} from '../lib/virtualLabLibrary';
import {
  ClientImageQualityReport,
  CustomComponentRecord,
  customRecordToTrustedSpec,
  DetectedComponentResult,
  inferPinDirection,
  normalizeTrustedCategory,
  safeDatasheetUrl,
  slugifyComponentId,
  TRUSTED_COMPONENT_LIST,
  TRUSTED_COMPONENT_SPECS,
  TrustedComponentSpec,
  VerificationStatus,
  VisionLanguage,
  VisionScanResponse,
} from '../lib/visionComponentDb';
import {
  assessCartInventory,
  buildCustomSpecFromCartItem,
  cartItemFromDetection,
  findMatchingCartItem,
  GeneratedScannedProject,
  mergeOrAddCartItem,
  ScanHistoryEntry,
  ScannedCartItem,
  VisionProjectGenerationResponse,
} from '../lib/visionProjectBuilder';
import {
  compressVisualSourceToJpeg,
  generateProjectsFromCart,
  loadAndCompressUploadedImage,
  lookupComponentSpecs,
  scanComponentImage,
} from '../lib/visionScannerClient';

interface VisionScannerWorkspaceProps {
  activeProject?: Project;
  currentLabState: VirtualLabWorkspaceState;
  cartItems: ScannedCartItem[];
  onChangeCartItems: React.Dispatch<React.SetStateAction<ScannedCartItem[]>>;
  scanHistory: ScanHistoryEntry[];
  onAddScanHistory: (entry: ScanHistoryEntry) => void;
  generatedResult: VisionProjectGenerationResponse | null;
  onChangeGeneratedResult: (next: VisionProjectGenerationResponse | null) => void;
  customComponents?: CustomComponentRecord[];
  onSaveCustomComponent?: (record: CustomComponentRecord) => void;
  onDeleteCustomComponent?: (id: string) => void;
  onSaveCartToProject: (cart: ScannedCartItem[]) => void;
  onSaveGeneratedProjectToWorkspace: (
    project: GeneratedScannedProject,
    cart: ScannedCartItem[]
  ) => void;
  onOpenCircuitInVirtualLab: (labState: VirtualLabWorkspaceState) => void;
  onMergeComponentIntoVirtualLab: (
    componentType: VirtualComponentType,
    label: string,
    customSpec?: PlacedComponentCustomSpec
  ) => void;
  onAddCartItemToInventory?: (item: ScannedCartItem, source: 'scan' | 'manual') => void;
}

const TARGET_BOARD_OPTIONS: Array<{ id: VirtualComponentType; label: string; logic: string }> = [
  { id: 'arduino-uno', label: 'Arduino UNO R3', logic: '5V' },
  { id: 'esp32-devkit', label: 'ESP32 DevKit V1', logic: '3.3V' },
  { id: 'arduino-mega', label: 'Arduino Mega 2560', logic: '5V' },
  { id: 'arduino-nano', label: 'Arduino Nano', logic: '5V' },
];

export const VisionScannerWorkspace: React.FC<VisionScannerWorkspaceProps> = ({
  activeProject,
  currentLabState: _currentLabState,
  cartItems: rawCartItems,
  onChangeCartItems,
  scanHistory: rawScanHistory,
  onAddScanHistory,
  generatedResult,
  onChangeGeneratedResult,
  customComponents: rawCustomComponents,
  onSaveCustomComponent,
  onDeleteCustomComponent,
  onSaveCartToProject,
  onSaveGeneratedProjectToWorkspace,
  onOpenCircuitInVirtualLab,
  onMergeComponentIntoVirtualLab,
  onAddCartItemToInventory,
}) => {
  const cartItems = useMemo(
    () => (Array.isArray(rawCartItems) ? rawCartItems : []),
    [rawCartItems]
  );
  const scanHistory = useMemo(
    () => (Array.isArray(rawScanHistory) ? rawScanHistory : []),
    [rawScanHistory]
  );
  const customComponents = useMemo(
    () => (Array.isArray(rawCustomComponents) ? rawCustomComponents : []),
    [rawCustomComponents]
  );
  const mergedCatalogMap = useMemo(() => {
    const map: Record<string, TrustedComponentSpec> = { ...TRUSTED_COMPONENT_SPECS };
    for (const rec of customComponents) {
      if (rec?.id && !(rec.id in map)) {
        map[rec.id] = customRecordToTrustedSpec(rec);
      }
    }
    return map;
  }, [customComponents]);
  const mergedCatalogList = useMemo(() => {
    const customSpecs = customComponents
      .filter((r) => Boolean(r?.id) && !(r.id in TRUSTED_COMPONENT_SPECS))
      .map(customRecordToTrustedSpec);
    return [...customSpecs, ...TRUSTED_COMPONENT_LIST];
  }, [customComponents]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLockRef = useRef(false);
  const genLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const genAbortControllerRef = useRef<AbortController | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [autoScanEnabled, setAutoScanEnabled] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [capturedBase64, setCapturedBase64] = useState<string | null>(null);
  const [capturedMimeType, setCapturedMimeType] = useState<string>('image/jpeg');
  const [clientQuality, setClientQuality] = useState<ClientImageQualityReport | null>(null);

  const [language, setLanguage] = useState<VisionLanguage>('en');
  const [userHint, setUserHint] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<VisionScanResponse | null>(null);

  // Confirmation card state (before adding to cart)
  const [selectedDetectionIdx, setSelectedDetectionIdx] = useState<number>(0);
  const [confirmedCatalogIds, setConfirmedCatalogIds] = useState<Record<string, string>>({});
  const [manualConfirmIds, setManualConfirmIds] = useState<Record<string, boolean>>({});
  const [editedOverrides, setEditedOverrides] = useState<
    Record<
      string,
      {
        name?: string;
        modelNumber?: string;
        category?: string;
        manufacturer?: string;
        operatingVoltage?: string;
        currentRating?: string;
        electricalSpecs?: string;
        datasheetUrl?: string;
        compatibilityNotes?: string;
        pins?: Array<{ pinName: string; pinFunction: string; voltage: string }>;
      }
    >
  >({});
  const [confirmQuantity, setConfirmQuantity] = useState<number>(1);
  const [isEditingScanned, setIsEditingScanned] = useState(false);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    modelNumber: string;
    category: string;
    manufacturer: string;
    operatingVoltage: string;
    currentRating: string;
    specifications: string;
    datasheetUrl: string;
    compatibilityNotes: string;
    pins: Array<{ pinName: string; pinFunction: string; voltage: string }>;
  }>({
    name: '',
    modelNumber: '',
    category: '',
    manufacturer: '',
    operatingVoltage: '',
    currentRating: '',
    specifications: '',
    datasheetUrl: '',
    compatibilityNotes: '',
    pins: [],
  });
  const [manualModelSearch, setManualModelSearch] = useState('');
  const [lookupQueryInput, setLookupQueryInput] = useState('');
  const [lookingUpSpecs, setLookingUpSpecs] = useState(false);
  const [lookupNotice, setLookupNotice] = useState<string | null>(null);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const [dbSavedFeedback, setDbSavedFeedback] = useState(false);
  const [customDbExpanded, setCustomDbExpanded] = useState(false);

  // Cart UI & editing state
  const [editingCartItemId, setEditingCartItemId] = useState<string | null>(null);
  const [cartEditDraft, setCartEditDraft] = useState({
    name: '',
    modelNumber: '',
    operatingVoltage: '',
    specifications: '',
  });
  const [quickAddCatalogId, setQuickAddCatalogId] = useState<string>('arduino-uno');
  const [inspectingCartItemId, setInspectingCartItemId] = useState<string | null>(null);
  const [savedCartFeedback, setSavedCartFeedback] = useState(false);
  const [savedProjectFeedback, setSavedProjectFeedback] = useState(false);

  // Project generation state
  const [targetBoard, setTargetBoard] = useState<VirtualComponentType>('arduino-uno');
  const [goalHint, setGoalHint] = useState('');
  const [generatingProjects, setGeneratingProjects] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [selectedGeneratedIdx, setSelectedGeneratedIdx] = useState<number>(0);

  // Right panel & bottom workspace tabs
  const [rightPanelTab, setRightPanelTab] = useState<'details' | 'suggestions' | 'missing'>('details');
  const [projectViewTab, setProjectViewTab] = useState<
    'overview-bom' | 'circuit-wiring' | 'code' | 'assembly' | 'troubleshooting'
  >('overview-bom');
  const [copiedCode, setCopiedCode] = useState(false);

  const [cameraBlockedByFrame, setCameraBlockedByFrame] = useState(false);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setAutoScanEnabled(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      abortControllerRef.current?.abort();
      lookupAbortRef.current?.abort();
      genAbortControllerRef.current?.abort();
    };
  }, [stopCamera]);

  const startCamera = useCallback(
    async (overrideFacing?: 'environment' | 'user', overrideDeviceId?: string) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraBlockedByFrame(typeof window !== 'undefined' && window.self !== window.top);
        setCameraError(
          'Live camera streaming is unavailable in this browser or context (requires HTTPS or localhost). Upload, drop, or paste a component photo instead.'
        );
        return;
      }

      setCameraBusy(true);
      setCameraError(null);
      setCameraBlockedByFrame(false);
      stopCamera();

      const targetFacing = overrideFacing ?? facingMode;
      const targetDev = overrideDeviceId ?? selectedDeviceId;

      try {
        const videoConstraint: MediaTrackConstraints | boolean = targetDev
          ? { deviceId: { exact: targetDev }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: targetFacing }, width: { ideal: 1280 }, height: { ideal: 720 } };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraint,
            audio: false,
          });
        } catch (constraintErr) {
          const errName = constraintErr instanceof DOMException ? constraintErr.name : '';
          if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          } else {
            throw constraintErr;
          }
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraActive(true);

        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        const cams = devices.filter((d) => d.kind === 'videoinput');
        setVideoDevices(cams);
        const activeTrack = stream.getVideoTracks()[0];
        const activeDevId = activeTrack?.getSettings()?.deviceId;
        if (activeDevId) setSelectedDeviceId(activeDevId);
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        const msgLower = err instanceof Error ? err.message.toLowerCase() : '';
        if (
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'SecurityError'
        ) {
          const inIframe = typeof window !== 'undefined' && window.self !== window.top;
          let permState: string | null = null;
          if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
            try {
              const status = await navigator.permissions.query({
                name: 'camera' as PermissionName,
              });
              permState = status.state;
            } catch {
              // Safari/Firefox may not support querying camera permission
            }
          }

          const docTyped =
            typeof document !== 'undefined'
              ? (document as unknown as {
                  permissionsPolicy?: { allowsFeature?: (f: string) => boolean };
                  featurePolicy?: { allowsFeature?: (f: string) => boolean };
                })
              : undefined;
          const policyDisallows =
            docTyped?.permissionsPolicy?.allowsFeature?.('camera') === false ||
            docTyped?.featurePolicy?.allowsFeature?.('camera') === false;

          const isPolicyOrIframeBlocked =
            policyDisallows ||
            msgLower.includes('policy') ||
            msgLower.includes('dismissed') ||
            (inIframe && permState !== 'granted');

          setCameraBlockedByFrame(inIframe || isPolicyOrIframeBlocked);
          setCameraError(
            inIframe
              ? 'Camera access was blocked inside this embedded preview frame or browser site permissions. Open the standalone tab to allow live webcam capture, or upload / drop / paste (Ctrl+V) a component photo.'
              : 'Camera permission was denied in your browser. Click the camera/lock icon in your address bar to allow camera access, then click Retry Camera — or upload / drop / paste (Ctrl+V) a photo.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'No webcam or camera device was found on this system. Upload, drop, or paste (Ctrl+V) a photo of your component.'
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError(
            'Your camera is currently in use by another app or tab. Close other video apps or upload / paste a photo instead.'
          );
        } else {
          setCameraError(
            err instanceof Error
              ? `Could not start camera: ${err.message}. You can upload, drop, or paste a component photo instead.`
              : 'Unable to initialize camera. You can upload, drop, or paste a component photo instead.'
          );
        }
        setCameraActive(false);
      } finally {
        setCameraBusy(false);
      }
    },
    [facingMode, selectedDeviceId, stopCamera]
  );

  const handleSwitchCamera = useCallback(() => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);

    if (videoDevices.length > 1) {
      const idx = videoDevices.findIndex((d) => d.deviceId === selectedDeviceId);
      const nextDev = videoDevices[(idx + 1) % videoDevices.length];
      setSelectedDeviceId(nextDev.deviceId);
      if (cameraActive) {
        void startCamera(nextFacing, nextDev.deviceId);
      }
      return;
    }

    setSelectedDeviceId('');
    if (cameraActive) {
      void startCamera(nextFacing, '');
    }
  }, [cameraActive, facingMode, selectedDeviceId, startCamera, videoDevices]);

  const captureFromLiveCamera = useCallback(() => {
    const video = videoRef.current;
    if (!video || !cameraActive || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Live camera feed is not ready yet. Wait a moment or upload an image.');
      return null;
    }
    const compressed = compressVisualSourceToJpeg(video, video.videoWidth, video.videoHeight);
    setCapturedPreviewUrl(compressed.dataUrl);
    setCapturedBase64(compressed.base64);
    setCapturedMimeType(compressed.mimeType);
    setClientQuality(compressed.qualityReport);
    setScanError(null);
    return compressed;
  }, [cameraActive]);

  const processImageFile = useCallback(async (file: File) => {
    setScanError(null);
    setCameraError(null);
    setCartNotice(null);
    try {
      const compressed = await loadAndCompressUploadedImage(file);
      setCapturedPreviewUrl(compressed.dataUrl);
      setCapturedBase64(compressed.base64);
      setCapturedMimeType(compressed.mimeType);
      setClientQuality(compressed.qualityReport);
      setScanResult(null);
      setConfirmedCatalogIds({});
      setSelectedDetectionIdx(0);
      setConfirmQuantity(1);
      setIsEditingScanned(false);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to load image file.');
    }
  }, []);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processImageFile(file);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void processImageFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [processImageFile]);

  const handleScanComponent = useCallback(async () => {
    if (scanLockRef.current) return;

    let imgBase64 = capturedBase64;
    let imgMime = capturedMimeType;
    let previewUrl = capturedPreviewUrl;

    if (!imgBase64 && cameraActive) {
      const snap = captureFromLiveCamera();
      if (!snap) return;
      imgBase64 = snap.base64;
      imgMime = snap.mimeType;
      previewUrl = snap.dataUrl;
    }

    if (!imgBase64) {
      setScanError('Capture a frame from the camera or upload a component photo before scanning.');
      return;
    }

    scanLockRef.current = true;
    setScanning(true);
    setScanError(null);
    setCartNotice(null);
    setLookupNotice(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await scanComponentImage({
        imageBase64: imgBase64,
        mimeType: imgMime,
        language,
        userHint: userHint.trim() || undefined,
        customCatalog: customComponents,
        signal: controller.signal,
      });

      setScanResult(result);
      setSelectedDetectionIdx(0);
      setConfirmQuantity(1);
      setIsEditingScanned(false);
      setInspectingCartItemId(null);
      setManualConfirmIds({});
      setEditedOverrides({});

      const detectedList = Array.isArray(result?.detectedComponents) ? result.detectedComponents : [];
      const autoConfirmed: Record<string, string> = {};
      const autoManual: Record<string, boolean> = {};
      detectedList.forEach((det) => {
        if (!det.needsUserConfirmation && !det.isUnknown && det.matchedCatalogId in mergedCatalogMap) {
          autoConfirmed[det.localId] = det.matchedCatalogId;
        } else if (
          !det.isUnknown &&
          !det.isUncertain &&
          det.pinFunctions.length > 0 &&
          (det.verificationStatus === 'verified-saved-db' ||
            det.verificationStatus === 'ai-search-grounded')
        ) {
          autoManual[det.localId] = true;
        }
      });
      setConfirmedCatalogIds(autoConfirmed);
      setManualConfirmIds(autoManual);

      const primary = detectedList[0];
      if (primary) {
        setLookupQueryInput(
          primary.modelNumber && primary.modelNumber !== 'Uncertain / Unconfirmed'
            ? primary.modelNumber
            : primary.visibleMarkings?.[0] || primary.componentName
        );
        onAddScanHistory({
          id: `hist-${Date.now().toString(36)}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          primaryName: primary.componentName,
          modelNumber: primary.modelNumber,
          catalogId: primary.matchedCatalogId,
          confidence: primary.confidence,
          componentCount: detectedList.length,
          thumbnailDataUrl: previewUrl || undefined,
          addedToCart: false,
        });
      }
      setRightPanelTab('details');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const msg =
        err instanceof MentorApiError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Component recognition failed. Please try again.';
      setScanError(msg);
    } finally {
      scanLockRef.current = false;
      setScanning(false);
    }
  }, [
    cameraActive,
    captureFromLiveCamera,
    capturedBase64,
    capturedMimeType,
    capturedPreviewUrl,
    customComponents,
    language,
    mergedCatalogMap,
    onAddScanHistory,
    userHint,
  ]);

  // Continuous live camera scanning loop (pauses cleanly as soon as a scan result is ready for review)
  useEffect(() => {
    if (!cameraActive || !autoScanEnabled || scanning || capturedPreviewUrl || scanResult) {
      return;
    }
    const timer = window.setTimeout(() => {
      void handleScanComponent();
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [autoScanEnabled, cameraActive, capturedPreviewUrl, handleScanComponent, scanResult, scanning]);

  const scanDetections = useMemo(
    () => (Array.isArray(scanResult?.detectedComponents) ? scanResult.detectedComponents : []),
    [scanResult]
  );

  const activeDetection: DetectedComponentResult | null = useMemo(() => {
    if (scanDetections.length === 0) return null;
    return scanDetections[selectedDetectionIdx] || scanDetections[0];
  }, [scanDetections, selectedDetectionIdx]);

  const confirmedSpecId: string | null = useMemo(() => {
    if (!activeDetection) return null;
    const picked = confirmedCatalogIds[activeDetection.localId];
    return picked && picked in mergedCatalogMap ? picked : null;
  }, [activeDetection, confirmedCatalogIds, mergedCatalogMap]);

  const activeEditOverride = activeDetection ? editedOverrides[activeDetection.localId] : undefined;
  const isManualConfirmed = activeDetection ? Boolean(manualConfirmIds[activeDetection.localId]) : false;

  const effectivePreviewComponent = useMemo(() => {
    if (!activeDetection) return null;
    const spec = confirmedSpecId ? mergedCatalogMap[confirmedSpecId] : undefined;
    const ov = activeEditOverride;

    const name =
      (isEditingScanned ? editDraft.name.trim() : undefined) ||
      ov?.name ||
      spec?.name ||
      activeDetection.componentName;
    const modelNumber =
      (isEditingScanned ? editDraft.modelNumber.trim() : undefined) ||
      ov?.modelNumber ||
      spec?.modelNumber ||
      activeDetection.modelNumber;
    const category =
      (isEditingScanned ? editDraft.category.trim() : undefined) ||
      ov?.category ||
      spec?.category ||
      activeDetection.category;
    const manufacturer =
      (isEditingScanned ? editDraft.manufacturer.trim() : undefined) ||
      ov?.manufacturer ||
      spec?.manufacturer ||
      activeDetection.manufacturer;
    const operatingVoltage =
      (isEditingScanned ? editDraft.operatingVoltage.trim() : undefined) ||
      ov?.operatingVoltage ||
      spec?.operatingVoltage ||
      activeDetection.operatingVoltage;
    const currentRating =
      (isEditingScanned ? editDraft.currentRating.trim() : undefined) ||
      ov?.currentRating ||
      spec?.currentRating ||
      activeDetection.currentRating;
    const electricalSpecs =
      (isEditingScanned ? editDraft.specifications.trim() : undefined) ||
      ov?.electricalSpecs ||
      spec?.electricalSpecs ||
      activeDetection.electricalSpecs;
    const datasheetUrl =
      safeDatasheetUrl(isEditingScanned ? editDraft.datasheetUrl : undefined) ||
      safeDatasheetUrl(ov?.datasheetUrl) ||
      spec?.datasheetUrl ||
      activeDetection.datasheetUrl;
    const compatibilityNotes =
      (isEditingScanned ? editDraft.compatibilityNotes.trim() : undefined) ||
      ov?.compatibilityNotes ||
      spec?.compatibilityNotes ||
      activeDetection.compatibilityNotes;

    const pins =
      isEditingScanned && editDraft.pins.length > 0
        ? editDraft.pins
        : ov?.pins && ov.pins.length > 0
        ? ov.pins
        : spec
        ? spec.pins.map((p) => ({ pinName: p.pinName, pinFunction: p.pinFunction, voltage: p.voltage }))
        : Array.isArray(activeDetection.pinFunctions)
        ? activeDetection.pinFunctions
        : [];

    const verificationStatus: VerificationStatus = confirmedSpecId
      ? mergedCatalogMap[confirmedSpecId]?.isCustomCatalog
        ? 'verified-saved-db'
        : 'verified-catalog'
      : isManualConfirmed || Boolean(ov)
      ? activeDetection.verificationStatus === 'ai-search-grounded'
        ? 'ai-search-grounded'
        : 'user-confirmed'
      : activeDetection.verificationStatus || (activeDetection.isUnknown ? 'unverified-estimate' : 'ai-knowledge-verify');

    const isUnverified =
      !confirmedSpecId &&
      !isManualConfirmed &&
      !ov &&
      (activeDetection.isUncertain || activeDetection.isUnknown);

    return {
      name,
      modelNumber,
      category,
      manufacturer,
      operatingVoltage,
      currentRating,
      electricalSpecs,
      datasheetUrl,
      compatibilityNotes,
      visibleMarkings: activeDetection.visibleMarkings || spec?.visibleMarkings || [],
      visualFeatures: activeDetection.visualFeatures,
      groundingSources: activeDetection.groundingSources,
      verificationStatus,
      confidence: activeDetection.confidence,
      pinCount: pins.length > 0 ? pins.length : spec ? spec.pins.length : activeDetection.pinCount,
      pins,
      isUnverified,
      catalogId: confirmedSpecId || activeDetection.matchedCatalogId,
    };
  }, [
    activeDetection,
    activeEditOverride,
    confirmedSpecId,
    editDraft,
    isEditingScanned,
    isManualConfirmed,
    mergedCatalogMap,
  ]);

  const duplicateMatchInCart = useMemo(() => {
    if (!effectivePreviewComponent) return undefined;
    return findMatchingCartItem(cartItems, {
      catalogId: effectivePreviewComponent.catalogId,
      name: effectivePreviewComponent.name,
    });
  }, [cartItems, effectivePreviewComponent]);

  const filteredManualCatalog = useMemo(() => {
    const q = manualModelSearch.trim().toLowerCase();
    if (!q) return mergedCatalogList;
    return mergedCatalogList.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.modelNumber.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
  }, [manualModelSearch, mergedCatalogList]);

  const cartAssessment = useMemo(() => assessCartInventory(cartItems), [cartItems]);
  const totalCartPkr = useMemo(
    () => cartItems.reduce((sum, i) => sum + i.estimatedPricePkr * i.quantity, 0),
    [cartItems]
  );

  const inspectedCartItem = useMemo(
    () => (inspectingCartItemId ? cartItems.find((i) => i.id === inspectingCartItemId) || null : null),
    [cartItems, inspectingCartItemId]
  );

  const generatedProjects = useMemo(
    () => (Array.isArray(generatedResult?.projects) ? generatedResult.projects : []),
    [generatedResult]
  );

  const activeGeneratedProject: GeneratedScannedProject | null = useMemo(() => {
    if (generatedProjects.length === 0) return null;
    return generatedProjects[selectedGeneratedIdx] || generatedProjects[0];
  }, [generatedProjects, selectedGeneratedIdx]);

  const handleConfirmDetectionAs = (specId: string) => {
    if (!activeDetection) return;
    setConfirmedCatalogIds((prev) => ({
      ...prev,
      [activeDetection.localId]: specId,
    }));
    setManualConfirmIds((prev) => ({
      ...prev,
      [activeDetection.localId]: true,
    }));
  };

  const handleConfirmCurrentUniversal = () => {
    if (!activeDetection) return;
    setManualConfirmIds((prev) => ({
      ...prev,
      [activeDetection.localId]: true,
    }));
  };

  const handleOpenEditScanned = () => {
    if (!effectivePreviewComponent || !activeDetection) return;
    if (!isEditingScanned) {
      setEditDraft({
        name: effectivePreviewComponent.name,
        modelNumber: effectivePreviewComponent.modelNumber,
        category: effectivePreviewComponent.category,
        manufacturer: effectivePreviewComponent.manufacturer,
        operatingVoltage: effectivePreviewComponent.operatingVoltage,
        currentRating: effectivePreviewComponent.currentRating || '',
        specifications: effectivePreviewComponent.electricalSpecs,
        datasheetUrl: effectivePreviewComponent.datasheetUrl || '',
        compatibilityNotes: effectivePreviewComponent.compatibilityNotes || '',
        pins: (effectivePreviewComponent.pins || []).map((p) => ({
          pinName: p.pinName,
          pinFunction: p.pinFunction,
          voltage: p.voltage,
        })),
      });
      setIsEditingScanned(true);
    } else {
      const cleanedPins = editDraft.pins
        .map((p) => ({
          pinName: p.pinName.trim(),
          pinFunction: p.pinFunction.trim() || 'Signal / I/O',
          voltage: p.voltage.trim() || editDraft.operatingVoltage.trim() || 'Verify',
        }))
        .filter((p) => p.pinName.length > 0);

      setEditedOverrides((prev) => ({
        ...prev,
        [activeDetection.localId]: {
          name: editDraft.name.trim() || undefined,
          modelNumber: editDraft.modelNumber.trim() || undefined,
          category: editDraft.category.trim() || undefined,
          manufacturer: editDraft.manufacturer.trim() || undefined,
          operatingVoltage: editDraft.operatingVoltage.trim() || undefined,
          currentRating: editDraft.currentRating.trim() || undefined,
          electricalSpecs: editDraft.specifications.trim() || undefined,
          datasheetUrl: safeDatasheetUrl(editDraft.datasheetUrl),
          compatibilityNotes: editDraft.compatibilityNotes.trim() || undefined,
          pins: cleanedPins.length > 0 ? cleanedPins : undefined,
        },
      }));
      setManualConfirmIds((prev) => ({
        ...prev,
        [activeDetection.localId]: true,
      }));
      setIsEditingScanned(false);
    }
  };

  const handleLookupSpecs = async (overrideQuery?: string) => {
    const query = (
      overrideQuery ??
      (lookupQueryInput.trim() ||
        (activeDetection && activeDetection.modelNumber !== 'Uncertain / Unconfirmed'
          ? `${activeDetection.modelNumber} ${activeDetection.componentName}`
          : activeDetection?.componentName) ||
        userHint.trim())
    ).trim();

    if (query.length < 2 || lookingUpSpecs) return;

    setLookingUpSpecs(true);
    setLookupNotice(null);
    setScanError(null);

    const controller = new AbortController();
    lookupAbortRef.current = controller;

    try {
      const res = await lookupComponentSpecs({
        query,
        visibleMarkings: activeDetection?.visibleMarkings,
        categoryHint: activeDetection?.category,
        language,
        customCatalog: customComponents,
        signal: controller.signal,
      });

      if (!res.found || !res.component) {
        setLookupNotice(res.message || 'No matching specification found for that query.');
        return;
      }

      const fetched = res.component;
      if (scanResult && activeDetection) {
        const mergedLocalId = activeDetection.localId;
        const mergedDet: DetectedComponentResult = {
          ...fetched,
          localId: mergedLocalId,
          visibleMarkings:
            fetched.visibleMarkings && fetched.visibleMarkings.length > 0
              ? fetched.visibleMarkings
              : activeDetection.visibleMarkings,
          visualFeatures: activeDetection.visualFeatures || fetched.visualFeatures,
          needsUserConfirmation: false,
          isUnknown: false,
          isUncertain: false,
        };
        setScanResult({
          ...scanResult,
          detectedComponents: scanDetections.map((d, idx) =>
            idx === selectedDetectionIdx ? mergedDet : d
          ),
        });
        if (fetched.matchedCatalogId in mergedCatalogMap) {
          setConfirmedCatalogIds((prev) => ({
            ...prev,
            [mergedLocalId]: fetched.matchedCatalogId,
          }));
        } else {
          setConfirmedCatalogIds((prev) => {
            const next = { ...prev };
            delete next[mergedLocalId];
            return next;
          });
        }
        setManualConfirmIds((prev) => ({
          ...prev,
          [mergedLocalId]: true,
        }));
        setEditedOverrides((prev) => {
          const next = { ...prev };
          delete next[mergedLocalId];
          return next;
        });
        if (isEditingScanned) {
          setEditDraft({
            name: mergedDet.componentName,
            modelNumber: mergedDet.modelNumber,
            category: mergedDet.category,
            manufacturer: mergedDet.manufacturer,
            operatingVoltage: mergedDet.operatingVoltage,
            currentRating: mergedDet.currentRating || '',
            specifications: mergedDet.electricalSpecs,
            datasheetUrl: mergedDet.datasheetUrl || '',
            compatibilityNotes: mergedDet.compatibilityNotes || '',
            pins: mergedDet.pinFunctions.map((p) => ({ ...p })),
          });
        }
      } else {
        setScanResult({
          imageQuality: {
            acceptable: true,
            lighting: 'good',
            sharpness: 'sharp',
            framing: 'clear',
            issues: [],
          },
          detectedComponents: [fetched],
          overallSummary: res.message,
          modelUsed: res.modelUsed,
          disclaimer: 'Specifications retrieved via AI lookup. Always inspect PCB silkscreen before powering.',
        });
        setSelectedDetectionIdx(0);
        if (fetched.matchedCatalogId in mergedCatalogMap) {
          setConfirmedCatalogIds({ [fetched.localId]: fetched.matchedCatalogId });
        }
        setManualConfirmIds({ [fetched.localId]: true });
      }
      setLookupNotice(res.message);
      setRightPanelTab('details');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setLookupNotice(err instanceof Error ? err.message : 'Spec lookup failed. Try entering details manually.');
    } finally {
      setLookingUpSpecs(false);
    }
  };

  const handleSaveToComponentDb = () => {
    if (!onSaveCustomComponent) return;
    const src = inspectedCartItem
      ? {
          name: inspectedCartItem.name,
          modelNumber: inspectedCartItem.modelNumber,
          category: inspectedCartItem.category,
          manufacturer: inspectedCartItem.manufacturer,
          operatingVoltage: inspectedCartItem.operatingVoltage,
          currentRating: inspectedCartItem.currentRating || '',
          electricalSpecs: inspectedCartItem.electricalCharacteristics,
          datasheetUrl: inspectedCartItem.datasheetUrl || '',
          compatibilityNotes: inspectedCartItem.compatibilityNotes || '',
          visibleMarkings: inspectedCartItem.visibleMarkings || [],
          pins: inspectedCartItem.pinFunctions,
          estimatedPricePkr: inspectedCartItem.estimatedPricePkr,
          verificationStatus: inspectedCartItem.verificationStatus,
        }
      : effectivePreviewComponent
      ? {
          name: effectivePreviewComponent.name,
          modelNumber: effectivePreviewComponent.modelNumber,
          category: effectivePreviewComponent.category,
          manufacturer: effectivePreviewComponent.manufacturer,
          operatingVoltage: effectivePreviewComponent.operatingVoltage,
          currentRating: effectivePreviewComponent.currentRating || '',
          electricalSpecs: effectivePreviewComponent.electricalSpecs,
          datasheetUrl: effectivePreviewComponent.datasheetUrl || '',
          compatibilityNotes: effectivePreviewComponent.compatibilityNotes || '',
          visibleMarkings: effectivePreviewComponent.visibleMarkings || [],
          pins: effectivePreviewComponent.pins,
          estimatedPricePkr: 350,
          verificationStatus: effectivePreviewComponent.verificationStatus,
        }
      : null;

    if (!src) return;

    const nowIso = new Date().toISOString();
    let slug = slugifyComponentId(
      src.modelNumber && src.modelNumber !== 'Uncertain / Unconfirmed' ? src.modelNumber : src.name
    );
    if (slug in TRUSTED_COMPONENT_SPECS) {
      slug = `${slug}-custom`;
    }

    const record: CustomComponentRecord = {
      id: slug,
      name: src.name,
      modelNumber: src.modelNumber || src.name,
      category: normalizeTrustedCategory(src.category),
      manufacturer: src.manufacturer || 'User Verified',
      operatingVoltage: src.operatingVoltage || '3.3V–5V',
      logicVoltage: src.operatingVoltage || '3.3V / 5V',
      currentRating: src.currentRating || '',
      electricalSpecs: src.electricalSpecs || 'User-confirmed specifications.',
      pins: (src.pins || []).map((p) => ({
        pinName: p.pinName,
        pinFunction: p.pinFunction,
        voltage: p.voltage,
        direction: inferPinDirection(p.pinName, p.pinFunction),
      })),
      datasheetUrl: safeDatasheetUrl(src.datasheetUrl) || '',
      compatibilityNotes: src.compatibilityNotes || '',
      visibleMarkings: src.visibleMarkings || [],
      visuallySimilarVariants: [],
      requiredLibraries: [],
      externalPowerRequired: /12v|24v|motor|relay|servo|pump|amp|2a|5a/i.test(
        `${src.category} ${src.operatingVoltage} ${src.currentRating}`
      ),
      estimatedPricePkr: src.estimatedPricePkr || 350,
      verificationSource:
        src.verificationStatus === 'ai-search-grounded' ||
        src.verificationStatus === 'ai-knowledge-verify'
          ? 'ai-lookup'
          : 'user-confirmed',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    onSaveCustomComponent(record);
    if (activeDetection && effectivePreviewComponent) {
      setConfirmedCatalogIds((prev) => ({
        ...prev,
        [activeDetection.localId]: record.id,
      }));
      setManualConfirmIds((prev) => ({
        ...prev,
        [activeDetection.localId]: true,
      }));
    }
    setDbSavedFeedback(true);
    setTimeout(() => setDbSavedFeedback(false), 2200);
  };

  const handleConfirmAndAddToCart = () => {
    if (!activeDetection) return;
    const ov = editedOverrides[activeDetection.localId];
    const overridePins = isEditingScanned
      ? editDraft.pins
          .map((p) => ({
            pinName: p.pinName.trim(),
            pinFunction: p.pinFunction.trim() || 'Signal / I/O',
            voltage: p.voltage.trim() || editDraft.operatingVoltage.trim() || 'Verify',
          }))
          .filter((p) => p.pinName.length > 0)
      : ov?.pins;

    const item = cartItemFromDetection(activeDetection, {
      confirmedCatalogId: confirmedSpecId || undefined,
      quantity: confirmQuantity,
      thumbnailDataUrl: capturedPreviewUrl || undefined,
      customCatalog: customComponents,
      overrides:
        isEditingScanned || ov
          ? {
              name: (isEditingScanned ? editDraft.name.trim() : ov?.name) || undefined,
              modelNumber:
                (isEditingScanned ? editDraft.modelNumber.trim() : ov?.modelNumber) || undefined,
              category: (isEditingScanned ? editDraft.category.trim() : ov?.category) || undefined,
              manufacturer:
                (isEditingScanned ? editDraft.manufacturer.trim() : ov?.manufacturer) || undefined,
              operatingVoltage:
                (isEditingScanned ? editDraft.operatingVoltage.trim() : ov?.operatingVoltage) ||
                undefined,
              currentRating:
                (isEditingScanned ? editDraft.currentRating.trim() : ov?.currentRating) ||
                undefined,
              datasheetUrl:
                safeDatasheetUrl(isEditingScanned ? editDraft.datasheetUrl : ov?.datasheetUrl) ||
                undefined,
              compatibilityNotes:
                (isEditingScanned ? editDraft.compatibilityNotes.trim() : ov?.compatibilityNotes) ||
                undefined,
              electricalCharacteristics:
                (isEditingScanned ? editDraft.specifications.trim() : ov?.electricalSpecs) ||
                undefined,
              specifications:
                (isEditingScanned ? editDraft.specifications.trim() : ov?.electricalSpecs) ||
                undefined,
              pinFunctions: overridePins && overridePins.length > 0 ? overridePins : undefined,
              pinNames:
                overridePins && overridePins.length > 0
                  ? overridePins.map((p) => p.pinName)
                  : undefined,
              pinCount:
                overridePins && overridePins.length > 0 ? overridePins.length : undefined,
            }
          : undefined,
    });

    const outcome = mergeOrAddCartItem(cartItems, item);
    onChangeCartItems(outcome.nextCart);
    onAddCartItemToInventory?.(item, 'scan');
    setInspectingCartItemId(outcome.targetItem.id);
    setIsEditingScanned(false);
    setConfirmQuantity(1);
    setGenerationError(null);
    setCartNotice(
      outcome.merged
        ? `Updated ${outcome.targetItem.name} quantity in cart (×${outcome.targetItem.quantity}) and synced to inventory.`
        : `Added ${outcome.targetItem.name} ×${outcome.targetItem.quantity} to Component Cart & Inventory.`
    );
  };

  const handleRescanComponent = () => {
    setCapturedPreviewUrl(null);
    setCapturedBase64(null);
    setClientQuality(null);
    setScanResult(null);
    setScanError(null);
    setLookupNotice(null);
    setConfirmedCatalogIds({});
    setManualConfirmIds({});
    setEditedOverrides({});
    setSelectedDetectionIdx(0);
    setIsEditingScanned(false);
    setCartNotice(null);
  };

  const handleQuickAddFromCatalog = (specId: string, qty = 1) => {
    const spec = mergedCatalogMap[specId];
    if (!spec) return;
    const fakeDet: DetectedComponentResult = {
      localId: `quick-${Date.now().toString(36)}`,
      componentName: spec.name,
      modelNumber: spec.modelNumber,
      matchedCatalogId: spec.id,
      category: spec.category,
      manufacturer: spec.manufacturer,
      confidence: 100,
      isUncertain: false,
      isUnknown: false,
      needsUserConfirmation: false,
      visuallySimilarVariants: spec.visuallySimilarVariants,
      pinCount: spec.pins.length,
      pinNames: spec.pins.map((p) => p.pinName),
      pinFunctions: spec.pins.map((p) => ({
        pinName: p.pinName,
        pinFunction: p.pinFunction,
        voltage: p.voltage,
      })),
      operatingVoltage: spec.operatingVoltage,
      currentRating: spec.currentRating,
      electricalSpecs: spec.electricalSpecs,
      datasheetUrl: spec.datasheetUrl,
      compatibilityNotes: spec.compatibilityNotes,
      visibleMarkings: spec.visibleMarkings,
      verificationStatus: spec.isCustomCatalog ? 'verified-saved-db' : 'verified-catalog',
      isCustomCatalog: spec.isCustomCatalog,
      externalPowerRequired: spec.externalPowerRequired,
      estimatedPricePkr: spec.estimatedPricePkr,
      safetyNotes: spec.safetyWarnings.en,
      notes: spec.description.en,
    };
    const item = cartItemFromDetection(fakeDet, {
      confirmedCatalogId: spec.id,
      customCatalog: customComponents,
      quantity: qty,
    });
    const outcome = mergeOrAddCartItem(cartItems, item);
    onChangeCartItems(outcome.nextCart);
    onAddCartItemToInventory?.(item, 'manual');
    setCartNotice(
      outcome.merged
        ? `Increased ${outcome.targetItem.name} to ×${outcome.targetItem.quantity} and synced to inventory.`
        : `Added ${outcome.targetItem.name} ×${outcome.targetItem.quantity} to cart & inventory.`
    );
  };

  const handleGenerateProjectFromCart = async () => {
    if (genLockRef.current || cartItems.length === 0) return;
    genLockRef.current = true;
    setGeneratingProjects(true);
    setGenerationError(null);

    const controller = new AbortController();
    genAbortControllerRef.current = controller;

    try {
      const response = await generateProjectsFromCart({
        cartItems,
        language,
        preferredBoard: cartAssessment.mcus.length === 0 ? targetBoard : undefined,
        goalHint: goalHint.trim() || undefined,
        customCatalog: customComponents,
        signal: controller.signal,
      });

      onChangeGeneratedResult(response);
      setSelectedGeneratedIdx(0);
      setRightPanelTab('suggestions');
      setProjectViewTab('overview-bom');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg =
        err instanceof MentorApiError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Failed to generate project from your components.';
      setGenerationError(msg);
    } finally {
      genLockRef.current = false;
      setGeneratingProjects(false);
    }
  };

  const handleCopyCode = async () => {
    if (!activeGeneratedProject) return;
    try {
      await navigator.clipboard.writeText(activeGeneratedProject.arduinoCode.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Determine what to display in the Right Panel Details tab (inspected cart item or scanned preview)
  const detailSource = inspectedCartItem
    ? {
        name: inspectedCartItem.name,
        modelNumber: inspectedCartItem.modelNumber,
        category: inspectedCartItem.category,
        manufacturer: inspectedCartItem.manufacturer,
        operatingVoltage: inspectedCartItem.operatingVoltage,
        currentRating: inspectedCartItem.currentRating,
        electricalSpecs: inspectedCartItem.specifications,
        datasheetUrl: inspectedCartItem.datasheetUrl,
        compatibilityNotes: inspectedCartItem.compatibilityNotes,
        visibleMarkings: inspectedCartItem.visibleMarkings || [],
        visualFeatures: undefined as string | undefined,
        groundingSources: undefined as Array<{ title: string; url: string }> | undefined,
        verificationStatus:
          inspectedCartItem.verificationStatus ||
          (inspectedCartItem.isCustomCatalog ? 'verified-saved-db' : 'verified-catalog'),
        confidence: inspectedCartItem.confidence,
        pinCount: inspectedCartItem.pinCount,
        pins: Array.isArray(inspectedCartItem.pinFunctions) ? inspectedCartItem.pinFunctions : [],
        isUnverified: false,
        estimatedPricePkr: inspectedCartItem.estimatedPricePkr,
        virtualLabType: inspectedCartItem.virtualLabType,
        customSpecForLab:
          inspectedCartItem.virtualLabType === 'custom-module'
            ? buildCustomSpecFromCartItem(inspectedCartItem)
            : undefined,
      }
    : effectivePreviewComponent
    ? {
        ...effectivePreviewComponent,
        estimatedPricePkr:
          effectivePreviewComponent.catalogId in mergedCatalogMap
            ? mergedCatalogMap[effectivePreviewComponent.catalogId].estimatedPricePkr || 150
            : 350,
        virtualLabType:
          effectivePreviewComponent.catalogId in mergedCatalogMap
            ? mergedCatalogMap[effectivePreviewComponent.catalogId].virtualLabType
            : effectivePreviewComponent.pins.length > 0 && !effectivePreviewComponent.isUnverified
            ? ('custom-module' as VirtualComponentType)
            : null,
        customSpecForLab: (
          !(effectivePreviewComponent.catalogId in TRUSTED_COMPONENT_SPECS) &&
          effectivePreviewComponent.pins.length > 0
            ? {
                modelNumber: effectivePreviewComponent.modelNumber,
                category: 'digital',
                description: effectivePreviewComponent.electricalSpecs,
                operatingVoltage: /3\.3/.test(effectivePreviewComponent.operatingVoltage) ? 3.3 : 5,
                maxCurrentMa: 35,
                packageStyle: 'breakout',
                pins: effectivePreviewComponent.pins.map((p) => {
                  const role = inferPinRoleFromLabel(p.pinName, p.pinFunction);
                  return {
                    id:
                      p.pinName
                        .trim()
                        .toUpperCase()
                        .replace(/[^A-Z0-9_]/g, '_')
                        .slice(0, 12) || 'PIN',
                    label: p.pinName.trim().slice(0, 14),
                    role,
                    voltage: /3\.3/.test(p.voltage) ? 3.3 : role === 'gnd' ? 0 : 5,
                  };
                }),
              }
            : undefined
        ) as PlacedComponentCustomSpec | undefined,
      }
    : null;

  return (
    <div
      className="flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden bg-[#F7F8FA] text-[#172033]"
      data-testid="vision-scanner-workspace"
    >
      <div className="max-w-[1520px] mx-auto px-3 sm:px-4 py-3 space-y-3 min-w-0">
        {/* Compact Workspace Header */}
        <div className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg px-3.5 py-2 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#64748B]">
              <span className="font-medium text-[#087EBA]">AI Smart Project Builder</span>
              <span aria-hidden="true">·</span>
              <span>Scan to Build</span>
              {activeProject && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[220px]">Active: {activeProject.context.name}</span>
                </>
              )}
            </div>
            <h2 className="font-display text-[17px] sm:text-[19px] font-semibold text-[#172033] tracking-tight">
              Scan Physical Components, Build Your Cart &amp; Generate Working Robotics Projects
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div
              className="inline-flex items-center p-0.5 bg-[#F7F8FA] border border-[#E8ECF1] rounded-md"
              role="group"
              aria-label="Guide language"
            >
              <button
                type="button"
                onClick={() => setLanguage('en')}
                data-testid="vision-lang-en"
                className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  language === 'en'
                    ? 'bg-[#FFFFFF] text-[#172033] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172033]'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLanguage('ur-latn')}
                data-testid="vision-lang-ur"
                className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  language === 'ur-latn'
                    ? 'bg-[#FFFFFF] text-[#172033] shadow-xs'
                    : 'text-[#64748B] hover:text-[#172033]'
                }`}
              >
                Roman Urdu
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              data-testid="vision-upload-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5 text-[#087EBA]" />
              <span>Upload Photo</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleUploadFile}
              data-testid="vision-file-input"
            />
          </div>
        </div>

        {/* 3-PANEL WORKSPACE: LEFT (History + Cart) | CENTER (Camera + Confirmation + Generate CTA) | RIGHT (Details + Suggestions + Missing) */}
        <div className="grid grid-cols-1 md:grid-cols-12 xl:grid-cols-12 gap-3 items-start">
          {/* LEFT PANEL: Scan History & Smart Component Cart */}
          <aside
            className="md:col-span-5 xl:col-span-3 min-w-0 bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3 flex flex-col gap-3"
            data-testid="vision-cart-panel"
          >
            {/* Smart Component Cart Header */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E8ECF1]">
              <div className="flex items-center gap-1.5 min-w-0">
                <ShoppingCart className="w-4 h-4 text-[#087EBA] shrink-0" />
                <div>
                  <h3 className="text-[13px] font-semibold text-[#172033] leading-tight">
                    Component Cart
                  </h3>
                  <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                    {cartItems.length} types · {cartAssessment.totalUnits} pcs · PKR {totalCartPkr.toLocaleString()}
                  </p>
                </div>
              </div>

              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onSaveCartToProject(cartItems);
                    setSavedCartFeedback(true);
                    setTimeout(() => setSavedCartFeedback(false), 2000);
                  }}
                  data-testid="vision-save-cart-btn"
                  title="Save scanned component cart to current project"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#E8ECF1] border border-[#E8ECF1] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  {savedCartFeedback ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Save className="w-3 h-3 text-[#087EBA]" />
                  )}
                  <span>{savedCartFeedback ? 'Saved' : 'Save Cart'}</span>
                </button>
              )}
            </div>

            {/* Quick Bench Add (built-in + Saved Universal Component DB) */}
            <div className="flex items-center gap-1">
              <select
                value={quickAddCatalogId}
                onChange={(e) => setQuickAddCatalogId(e.target.value)}
                aria-label="Quick add verified bench component"
                className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#F7F8FA] border border-[#E8ECF1] rounded text-[#172033]"
              >
                {mergedCatalogList.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.isCustomCatalog ? `[DB] ${item.name}` : item.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleQuickAddFromCatalog(quickAddCatalogId, 1)}
                data-testid="vision-quick-add-cart-btn"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3 text-[#087EBA]" />
                <span>Add</span>
              </button>
            </div>

            {/* Cart Items List */}
            {cartItems.length === 0 ? (
              <div className="py-5 px-2 text-center border border-dashed border-[#E8ECF1] rounded-md bg-[#F7F8FA]/60">
                <p className="text-xs font-medium text-[#172033]">Your component cart is empty</p>
                <p className="text-[11px] text-[#64748B] mt-1 leading-snug">
                  Scan hardware items one by one in the center camera view and confirm them to build your inventory.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                {cartItems.map((item) => {
                  const isEditingThis = editingCartItemId === item.id;
                  const isInspecting = inspectingCartItemId === item.id;
                  return (
                    <div
                      key={item.id}
                      data-testid={`vision-cart-item-${item.catalogId}`}
                      className={`p-2 rounded-md border transition-colors ${
                        isInspecting
                          ? 'bg-sky-50/50 border-[#087EBA]/50'
                          : 'bg-[#F7F8FA] border-[#E8ECF1]'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {item.thumbnailDataUrl ? (
                          <img
                            src={item.thumbnailDataUrl}
                            alt={item.name}
                            className="w-9 h-9 rounded object-cover border border-[#E8ECF1] shrink-0 bg-slate-900"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded bg-white border border-[#E8ECF1] flex items-center justify-center shrink-0">
                            <Cpu className="w-4 h-4 text-[#64748B]" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectingCartItemId(item.id);
                              setRightPanelTab('details');
                            }}
                            className="text-left block w-full"
                          >
                            <p className="text-xs font-semibold text-[#172033] truncate hover:text-[#087EBA]">
                              {item.name}
                            </p>
                            <p className="text-[11px] text-[#64748B] font-mono truncate">
                              {item.modelNumber} · PKR {item.estimatedPricePkr}
                            </p>
                          </button>

                          {/* Quantity Stepper + Edit + Remove */}
                          <div className="flex items-center justify-between gap-1.5 mt-1.5">
                            <div className="inline-flex items-center border border-[#E8ECF1] rounded bg-white">
                              <button
                                type="button"
                                aria-label={`Decrease quantity of ${item.name}`}
                                onClick={() =>
                                  onChangeCartItems((prev) =>
                                    prev.map((c) =>
                                      c.id === item.id
                                        ? { ...c, quantity: Math.max(1, c.quantity - 1) }
                                        : c
                                    )
                                  )
                                }
                                className="px-1.5 py-0.5 text-[#475569] hover:text-[#172033]"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span
                                className="px-2 text-[11px] font-mono font-semibold tabular-nums text-[#172033]"
                                data-testid={`cart-qty-${item.catalogId}`}
                              >
                                ×{item.quantity}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase quantity of ${item.name}`}
                                onClick={() =>
                                  onChangeCartItems((prev) =>
                                    prev.map((c) =>
                                      c.id === item.id
                                        ? { ...c, quantity: Math.min(99, c.quantity + 1) }
                                        : c
                                    )
                                  )
                                }
                                className="px-1.5 py-0.5 text-[#475569] hover:text-[#172033]"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                title="Edit component details"
                                onClick={() => {
                                  if (isEditingThis) {
                                    setEditingCartItemId(null);
                                  } else {
                                    setEditingCartItemId(item.id);
                                    setCartEditDraft({
                                      name: item.name,
                                      modelNumber: item.modelNumber,
                                      operatingVoltage: item.operatingVoltage,
                                      specifications: item.specifications,
                                    });
                                  }
                                }}
                                className="p-1 text-[#64748B] hover:text-[#172033] rounded hover:bg-white"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title="Remove from cart"
                                onClick={() => {
                                  onChangeCartItems((prev) => prev.filter((c) => c.id !== item.id));
                                  if (inspectingCartItemId === item.id) {
                                    setInspectingCartItemId(null);
                                  }
                                }}
                                className="p-1 text-[#64748B] hover:text-red-600 rounded hover:bg-white"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      {isEditingThis && (
                        <div className="mt-2 pt-2 border-t border-[#E8ECF1] space-y-1.5">
                          <input
                            type="text"
                            value={cartEditDraft.name}
                            onChange={(e) => setCartEditDraft((d) => ({ ...d, name: e.target.value }))}
                            placeholder="Component name"
                            className="w-full px-2 py-1 text-[11px] bg-white border border-[#E8ECF1] rounded"
                          />
                          <div className="grid grid-cols-2 gap-1">
                            <input
                              type="text"
                              value={cartEditDraft.modelNumber}
                              onChange={(e) =>
                                setCartEditDraft((d) => ({ ...d, modelNumber: e.target.value }))
                              }
                              placeholder="Model"
                              className="px-2 py-1 text-[11px] bg-white border border-[#E8ECF1] rounded"
                            />
                            <input
                              type="text"
                              value={cartEditDraft.operatingVoltage}
                              onChange={(e) =>
                                setCartEditDraft((d) => ({ ...d, operatingVoltage: e.target.value }))
                              }
                              placeholder="Voltage"
                              className="px-2 py-1 text-[11px] bg-white border border-[#E8ECF1] rounded"
                            />
                          </div>
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingCartItemId(null)}
                              className="px-2 py-0.5 text-[11px] text-[#64748B] hover:text-[#172033]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onChangeCartItems((prev) =>
                                  prev.map((c) =>
                                    c.id === item.id
                                      ? {
                                          ...c,
                                          name: cartEditDraft.name.trim() || c.name,
                                          modelNumber: cartEditDraft.modelNumber.trim() || c.modelNumber,
                                          operatingVoltage:
                                            cartEditDraft.operatingVoltage.trim() || c.operatingVoltage,
                                          specifications:
                                            cartEditDraft.specifications.trim() || c.specifications,
                                        }
                                      : c
                                  )
                                );
                                setEditingCartItemId(null);
                              }}
                              className="px-2 py-0.5 text-[11px] font-medium bg-[#172033] text-white rounded"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Safety & Missing Cart Essentials Preview */}
            {cartAssessment.missingEssentials.length > 0 && (
              <div
                className="p-2 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-1"
                data-testid="vision-cart-missing-alert"
              >
                <div className="font-semibold flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Missing Essentials ({cartAssessment.missingEssentials.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab('missing')}
                    className="text-amber-800 underline font-medium"
                  >
                    Inspect
                  </button>
                </div>
                <p className="text-amber-900 leading-snug">
                  {cartAssessment.missingEssentials[0].name}: {cartAssessment.missingEssentials[0].reason}
                </p>
              </div>
            )}

            {/* Saved Universal Component DB */}
            <div className="pt-2 border-t border-[#E8ECF1] space-y-1.5">
              <button
                type="button"
                onClick={() => setCustomDbExpanded((v) => !v)}
                data-testid="vision-custom-db-toggle"
                className="w-full flex items-center justify-between text-[11px] font-semibold text-[#64748B] hover:text-[#172033]"
              >
                <span className="inline-flex items-center gap-1">
                  <Database className="w-3.5 h-3.5 text-[#087EBA]" />
                  <span>Saved Component DB</span>
                </span>
                <span className="font-mono tabular-nums">{customComponents.length}</span>
              </button>
              {customDbExpanded && (
                <div className="space-y-1 max-h-36 overflow-y-auto" data-testid="vision-custom-db-list">
                  {customComponents.length === 0 ? (
                    <p className="text-[11px] text-[#8490A3]">
                      Scan any unknown module, driver, or IC and click &ldquo;Save to Component DB&rdquo; to store it permanently.
                    </p>
                  ) : (
                    customComponents.map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#F7F8FA] border border-[#E8ECF1] text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-[#172033]">{rec.name}</p>
                          <p className="truncate text-[10px] font-mono text-[#64748B]">
                            {rec.modelNumber} · {rec.pins.length} pins
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleQuickAddFromCatalog(rec.id, 1)}
                          title="Add to cart"
                          className="px-1.5 py-0.5 text-[10px] font-medium bg-white border border-[#E8ECF1] rounded hover:border-[#087EBA]"
                        >
                          +Cart
                        </button>
                        {onDeleteCustomComponent && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomComponent(rec.id)}
                            title="Delete from Component DB"
                            className="p-0.5 text-[#64748B] hover:text-red-600"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Scan History */}
            <div className="pt-2 border-t border-[#E8ECF1] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                <span className="inline-flex items-center gap-1">
                  <History className="w-3.5 h-3.5" />
                  <span>Scan History</span>
                </span>
                <span className="font-mono tabular-nums">{scanHistory.length}</span>
              </div>
              {scanHistory.length === 0 ? (
                <p className="text-[11px] text-[#8490A3]">Recent scans appear here.</p>
              ) : (
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {scanHistory.slice(0, 6).map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#F7F8FA] border border-[#E8ECF1] text-[11px]"
                    >
                      <span className="truncate font-medium text-[#172033]">{h.primaryName}</span>
                      <span className="text-[#64748B] font-mono tabular-nums shrink-0">
                        {h.confidence}% · {h.timestamp}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* CENTER PANEL: Live Camera + Recognition Confirmation + Generate Project Engine */}
          <section className="md:col-span-7 xl:col-span-5 min-w-0 bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-[#172033]">
                Live Camera &amp; Component Confirmation
              </h3>
              <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                {cameraActive ? 'Live feed active' : capturedPreviewUrl ? 'Snapshot captured' : 'Standby'}
              </span>
            </div>

            {/* Camera / Preview / Drag-and-Drop Viewport */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingPhoto(true);
              }}
              onDragLeave={() => setIsDraggingPhoto(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingPhoto(false);
                const droppedFile = e.dataTransfer.files?.[0];
                if (droppedFile) void processImageFile(droppedFile);
              }}
              className={`relative aspect-16/10 max-h-[230px] w-full rounded-md bg-[#0F172A] border overflow-hidden flex items-center justify-center transition-colors ${
                isDraggingPhoto ? 'border-sky-400 ring-2 ring-sky-400/40' : 'border-slate-800'
              }`}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive && !capturedPreviewUrl ? 'block' : 'hidden'}`}
              />

              {capturedPreviewUrl ? (
                <img
                  src={capturedPreviewUrl}
                  alt="Captured electronic component preview"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain bg-[#0F172A]"
                />
              ) : !cameraActive ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-full px-4 py-3 text-center space-y-1.5 flex flex-col items-center justify-center hover:bg-slate-900/50 transition-colors cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-md bg-slate-800/90 border border-slate-700 mx-auto flex items-center justify-center">
                    <Camera className="w-4 h-4 text-sky-400" />
                  </div>
                  <p className="text-xs font-medium text-slate-100">
                    Show Arduino, LED, 220Ω resistor, motor driver, or sensor one by one
                  </p>
                  <p className="text-[11px] text-slate-400 max-w-xs mx-auto leading-snug">
                    Start camera below, or click / drop / paste (Ctrl+V) a component photo.
                  </p>
                </button>
              ) : null}

              {scanning && (
                <div
                  className="absolute inset-0 bg-slate-950/60 flex flex-col items-center justify-center gap-2.5 z-20"
                  aria-live="polite"
                >
                  <div className="w-full max-w-[220px] h-1 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full w-1/2 bg-sky-400 animate-[pulse_1s_ease-in-out_infinite] translate-x-1/2" />
                  </div>
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-white bg-slate-900/90 border border-slate-700 px-2.5 py-1 rounded">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                    <span>Recognizing markings &amp; pinout...</span>
                  </div>
                </div>
              )}
            </div>

            <input
              ref={nativeCameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleUploadFile}
              data-testid="vision-native-camera-input"
            />

            {/* Camera Error Alert */}
            {cameraError && (
              <div
                className="p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2"
                role="alert"
                data-testid="vision-camera-error"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-medium">Camera unavailable</p>
                    <p className="text-amber-800 text-[11px] leading-snug">{cameraError}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-6">
                  {cameraBlockedByFrame && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-white bg-[#172033] hover:bg-[#232F48] rounded whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open Camera in Full Tab</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#172033] bg-white hover:bg-amber-100/70 border border-amber-300 rounded whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3 text-[#087EBA]" />
                    <span>Retry Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#172033] bg-white hover:bg-amber-100/70 border border-amber-300 rounded whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3 text-[#087EBA]" />
                    <span>Upload Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#172033] bg-white hover:bg-amber-100/70 border border-amber-300 rounded whitespace-nowrap"
                  >
                    <Camera className="w-3 h-3 text-[#087EBA]" />
                    <span>Take Photo</span>
                  </button>
                </div>
              </div>
            )}

            {/* Pre-scan Client Image Quality Warning */}
            {clientQuality && !clientQuality.acceptable && (
              <div
                className="p-2 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2"
                data-testid="vision-client-quality-warning"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-medium">
                    Quality check ({clientQuality.width}×{clientQuality.height}, brightness{' '}
                    {clientQuality.meanBrightness}/255):
                  </span>{' '}
                  {Array.isArray(clientQuality.warnings) ? clientQuality.warnings[0] : ''}
                </div>
              </div>
            )}

            {/* Optional Hint + Camera Actions */}
            <div className="space-y-1.5">
              <input
                type="text"
                value={userHint}
                onChange={(e) => setUserHint(e.target.value)}
                placeholder='Optional hint (e.g. "220 ohm resistor" or "Red 5mm LED")...'
                className="w-full px-2.5 py-1 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded text-[#172033] placeholder-[#8490A3] focus:outline-none focus:border-[#087EBA]"
              />

              <div className="flex flex-wrap items-center gap-1.5">
                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    disabled={cameraBusy}
                    data-testid="vision-start-camera-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#FFFFFF] bg-[#172033] hover:bg-[#232F48] rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {cameraBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>Start Camera</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopCamera}
                    data-testid="vision-stop-camera-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded transition-colors whitespace-nowrap shrink-0"
                  >
                    <PowerOff className="w-3.5 h-3.5" />
                    <span>Stop Camera</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  data-testid="vision-switch-camera-btn"
                  title="Switch front/rear camera"
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <SwitchCamera className="w-3.5 h-3.5 text-[#64748B]" />
                  <span>Switch</span>
                </button>

                {cameraActive && (
                  <button
                    type="button"
                    onClick={() => setAutoScanEnabled((v) => !v)}
                    data-testid="vision-autoscan-toggle-btn"
                    title="Continuously scan components placed in front of the camera"
                    className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                      autoScanEnabled
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-[#FFFFFF] text-[#475569] hover:text-[#172033] border-[#E8ECF1]'
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>{autoScanEnabled ? 'Auto-Scan On' : 'Auto-Scan'}</span>
                  </button>
                )}

                {cameraActive && !capturedPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => void captureFromLiveCamera()}
                    data-testid="vision-capture-btn"
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#E8ECF1] border border-[#CBD5E1] rounded whitespace-nowrap shrink-0"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#087EBA]" />
                    <span>Capture</span>
                  </button>
                )}

                {capturedPreviewUrl && (
                  <button
                    type="button"
                    onClick={handleRescanComponent}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#64748B] hover:text-[#172033] bg-[#FFFFFF] border border-[#E8ECF1] rounded whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleScanComponent()}
                  disabled={scanning || (!capturedBase64 && !cameraActive)}
                  data-testid="vision-scan-btn"
                  className="ml-auto inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-[#087EBA] hover:bg-[#06699C] rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
                >
                  {scanning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Scan className="w-3.5 h-3.5" />
                  )}
                  <span>{scanning ? 'Scanning...' : 'Scan Component'}</span>
                </button>
              </div>

              {/* Direct Model / IC Marking Lookup Bar (works even without photo or before scanning) */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={lookupQueryInput}
                  onChange={(e) => setLookupQueryInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleLookupSpecs();
                    }
                  }}
                  data-testid="vision-lookup-input"
                  placeholder="Lookup any IC / module by marking (e.g. BME280, DRV8825, A4988, 2N2222)..."
                  className="flex-1 min-w-0 px-2.5 py-1 text-[11px] bg-[#FFFFFF] border border-[#E8ECF1] rounded text-[#172033] placeholder-[#8490A3] focus:outline-none focus:border-[#087EBA]"
                />
                <button
                  type="button"
                  onClick={() => void handleLookupSpecs()}
                  disabled={lookingUpSpecs || lookupQueryInput.trim().length < 2}
                  data-testid="vision-lookup-btn"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#172033] bg-[#F7F8FA] hover:bg-[#E8ECF1] border border-[#E8ECF1] rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
                >
                  {lookingUpSpecs ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[#087EBA]" />
                  ) : (
                    <Search className="w-3 h-3 text-[#087EBA]" />
                  )}
                  <span>{lookingUpSpecs ? 'Looking up...' : 'Lookup Specs'}</span>
                </button>
              </div>
            </div>

            {lookupNotice && (
              <div
                className="px-2.5 py-1.5 rounded-md bg-sky-50 border border-sky-200 text-[11px] text-sky-900"
                data-testid="vision-lookup-notice"
              >
                {lookupNotice}
              </div>
            )}

            {/* Scan Error Banner */}
            {scanError && (
              <div
                className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2"
                role="alert"
                data-testid="vision-scan-error"
              >
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Recognition failed</p>
                  <p className="text-red-800 text-[11px] leading-snug">{scanError}</p>
                </div>
              </div>
            )}

            {/* Confirmation Screen after Scanning */}
            {scanResult && activeDetection && effectivePreviewComponent && (
              <div
                className="p-2.5 rounded-md border border-[#CBD5E1] bg-[#F7F8FA] space-y-2.5"
                data-testid="vision-confirmation-card"
              >
                {/* Multi-component detection selector */}
                {scanDetections.length > 1 && (
                  <div className="flex flex-wrap gap-1" data-testid="vision-multi-component-selector">
                    {scanDetections.map((det, idx) => (
                      <button
                        key={det.localId || `det-${idx}`}
                        type="button"
                        onClick={() => {
                          setSelectedDetectionIdx(idx);
                          setIsEditingScanned(false);
                        }}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap ${
                          idx === selectedDetectionIdx
                            ? 'bg-[#172033] text-white border-[#172033]'
                            : 'bg-white text-[#172033] border-[#E8ECF1]'
                        }`}
                      >
                        {det.componentName} ({det.confidence}%)
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {capturedPreviewUrl && (
                      <img
                        src={capturedPreviewUrl}
                        alt={effectivePreviewComponent.name}
                        className="w-12 h-12 rounded object-cover border border-[#E8ECF1] bg-slate-900 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B]">
                        <span>{effectivePreviewComponent.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums font-medium text-[#172033]">
                          Confidence {effectivePreviewComponent.confidence}%
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-medium border ${
                            effectivePreviewComponent.verificationStatus === 'verified-catalog' ||
                            effectivePreviewComponent.verificationStatus === 'verified-saved-db' ||
                            effectivePreviewComponent.verificationStatus === 'ai-search-grounded'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : effectivePreviewComponent.verificationStatus === 'user-confirmed'
                              ? 'bg-sky-50 text-sky-800 border-sky-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {effectivePreviewComponent.verificationStatus === 'verified-catalog'
                            ? 'Catalog Verified'
                            : effectivePreviewComponent.verificationStatus === 'verified-saved-db'
                            ? 'Saved DB'
                            : effectivePreviewComponent.verificationStatus === 'ai-search-grounded'
                            ? 'Search Verified'
                            : effectivePreviewComponent.verificationStatus === 'user-confirmed'
                            ? 'User Confirmed'
                            : effectivePreviewComponent.verificationStatus === 'ai-knowledge-verify'
                            ? 'Universal AI (Verify)'
                            : 'Uncertain'}
                        </span>
                      </div>
                      <h4 className="text-[14px] font-semibold text-[#172033] truncate">
                        {effectivePreviewComponent.name}
                      </h4>
                      <p className="text-[11px] text-[#475569] truncate">
                        <span className="font-mono">{effectivePreviewComponent.modelNumber}</span> ·{' '}
                        {effectivePreviewComponent.operatingVoltage}
                        {effectivePreviewComponent.currentRating
                          ? ` · ${effectivePreviewComponent.currentRating}`
                          : ''}{' '}
                        · {effectivePreviewComponent.electricalSpecs}
                      </p>
                      {effectivePreviewComponent.visibleMarkings.length > 0 && (
                        <p className="text-[10px] text-[#64748B] font-mono truncate mt-0.5">
                          OCR: {effectivePreviewComponent.visibleMarkings.slice(0, 6).join(', ')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Quantity Selector */}
                  <div className="shrink-0 text-right">
                    <span className="block text-[10px] uppercase tracking-wider text-[#64748B] mb-0.5">
                      Qty
                    </span>
                    <div className="inline-flex items-center border border-[#E8ECF1] rounded bg-white">
                      <button
                        type="button"
                        aria-label="Decrease confirmation quantity"
                        onClick={() => setConfirmQuantity((q) => Math.max(1, q - 1))}
                        className="px-1.5 py-0.5 text-[#475569] hover:text-[#172033]"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span
                        className="px-2 text-xs font-mono font-semibold tabular-nums"
                        data-testid="confirm-quantity-value"
                      >
                        {confirmQuantity}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase confirmation quantity"
                        onClick={() => setConfirmQuantity((q) => Math.min(99, q + 1))}
                        className="px-1.5 py-0.5 text-[#475569] hover:text-[#172033]"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Duplicate check notice */}
                {duplicateMatchInCart && (
                  <div
                    className="px-2.5 py-1.5 rounded bg-sky-50 border border-sky-200 text-[11px] text-sky-900 flex items-center gap-1.5"
                    data-testid="vision-duplicate-notice"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#087EBA] shrink-0" />
                    <span>
                      Already in cart (×{duplicateMatchInCart.quantity}). Confirming will add +{confirmQuantity}{' '}
                      instead of creating a duplicate row.
                    </span>
                  </div>
                )}

                {/* Uncertain / Unknown / Universal confirmation & lookup panel */}
                {(effectivePreviewComponent.isUnverified ||
                  (!confirmedSpecId && !isManualConfirmed)) && (
                  <div
                    className="p-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-1.5"
                    data-testid="vision-confirmation-panel"
                  >
                    <p className="font-medium">
                      {activeDetection.confirmationPrompt ||
                        'Confirm the exact component model, run Lookup Specs, or edit details before adding to cart:'}
                    </p>
                    <div className="flex flex-wrap items-center gap-1">
                      {activeDetection.matchedCatalogId in mergedCatalogMap ? (
                        <button
                          type="button"
                          onClick={() => handleConfirmDetectionAs(activeDetection.matchedCatalogId)}
                          data-testid="vision-confirm-suggested-btn"
                          className="px-2 py-0.5 text-[11px] font-medium bg-[#172033] text-white rounded"
                        >
                          Confirm {mergedCatalogMap[activeDetection.matchedCatalogId].name}
                        </button>
                      ) : !activeDetection.isUnknown && activeDetection.componentName ? (
                        <button
                          type="button"
                          onClick={handleConfirmCurrentUniversal}
                          data-testid="vision-confirm-universal-btn"
                          className="px-2 py-0.5 text-[11px] font-medium bg-[#172033] text-white rounded"
                        >
                          Confirm {activeDetection.modelNumber !== 'Uncertain / Unconfirmed' ? activeDetection.modelNumber : activeDetection.componentName}
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() =>
                          void handleLookupSpecs(
                            activeDetection.modelNumber !== 'Uncertain / Unconfirmed'
                              ? activeDetection.modelNumber
                              : activeDetection.visibleMarkings?.[0] || activeDetection.componentName
                          )
                        }
                        disabled={lookingUpSpecs}
                        data-testid="vision-panel-lookup-btn"
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white border border-amber-300 rounded hover:border-[#087EBA]"
                      >
                        <Search className="w-3 h-3 text-[#087EBA]" />
                        <span>{lookingUpSpecs ? 'Searching...' : 'Lookup Specs'}</span>
                      </button>

                      <input
                        type="text"
                        value={manualModelSearch}
                        onChange={(e) => setManualModelSearch(e.target.value)}
                        placeholder="Filter catalog & saved DB..."
                        className="px-2 py-0.5 text-[11px] bg-white border border-amber-300 rounded flex-1 min-w-[130px]"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                      {filteredManualCatalog.slice(0, 8).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleConfirmDetectionAs(c.id)}
                          className={`px-1.5 py-0.5 text-[11px] rounded border ${
                            confirmedSpecId === c.id
                              ? 'bg-[#087EBA] text-white border-[#087EBA]'
                              : 'bg-white text-[#172033] border-[#E8ECF1]'
                          }`}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Inline Edit Scanned Details & Pinout */}
                {isEditingScanned && (
                  <div className="p-2 rounded bg-white border border-[#E8ECF1] space-y-1.5 text-xs">
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={editDraft.name}
                        onChange={(e) => setEditDraft((d) => ({ ...d, name: e.target.value }))}
                        placeholder="Component name"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                      <input
                        type="text"
                        value={editDraft.modelNumber}
                        onChange={(e) => setEditDraft((d) => ({ ...d, modelNumber: e.target.value }))}
                        placeholder="Model number (e.g. BME280)"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                      <input
                        type="text"
                        value={editDraft.operatingVoltage}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, operatingVoltage: e.target.value }))
                        }
                        placeholder="Operating voltage (e.g. 3.3V)"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                      <input
                        type="text"
                        value={editDraft.currentRating}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, currentRating: e.target.value }))
                        }
                        placeholder="Current rating (e.g. 20mA)"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                      <input
                        type="text"
                        value={editDraft.category}
                        onChange={(e) => setEditDraft((d) => ({ ...d, category: e.target.value }))}
                        placeholder="Category"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                      <input
                        type="text"
                        value={editDraft.manufacturer}
                        onChange={(e) => setEditDraft((d) => ({ ...d, manufacturer: e.target.value }))}
                        placeholder="Manufacturer"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                    </div>
                    <input
                      type="text"
                      value={editDraft.specifications}
                      onChange={(e) =>
                        setEditDraft((d) => ({ ...d, specifications: e.target.value }))
                      }
                      placeholder="Specifications summary"
                      className="w-full px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="url"
                        value={editDraft.datasheetUrl}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, datasheetUrl: e.target.value }))
                        }
                        placeholder="Datasheet URL (https://...)"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                      <input
                        type="text"
                        value={editDraft.compatibilityNotes}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, compatibilityNotes: e.target.value }))
                        }
                        placeholder="Compatibility (e.g. 3.3V I2C)"
                        className="px-2 py-1 text-[11px] border border-[#E8ECF1] rounded"
                      />
                    </div>

                    {/* Editable Pinout Rows */}
                    <div className="pt-1 border-t border-[#E8ECF1] space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#172033]">
                        <span>Pinout ({editDraft.pins.length})</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEditDraft((d) => ({
                              ...d,
                              pins: [
                                ...d.pins,
                                {
                                  pinName: `PIN${d.pins.length + 1}`,
                                  pinFunction: 'Signal / I/O',
                                  voltage: d.operatingVoltage || '3.3V–5V',
                                },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-0.5 text-[11px] text-[#087EBA] hover:underline"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Pin</span>
                        </button>
                      </div>
                      <div className="space-y-1 max-h-28 overflow-y-auto">
                        {editDraft.pins.map((pin, pIdx) => (
                          <div key={pIdx} className="grid grid-cols-12 gap-1 items-center">
                            <input
                              type="text"
                              value={pin.pinName}
                              onChange={(e) =>
                                setEditDraft((d) => ({
                                  ...d,
                                  pins: d.pins.map((row, idx) =>
                                    idx === pIdx ? { ...row, pinName: e.target.value } : row
                                  ),
                                }))
                              }
                              placeholder="Pin"
                              className="col-span-3 px-1.5 py-0.5 text-[11px] font-mono border border-[#E8ECF1] rounded"
                            />
                            <input
                              type="text"
                              value={pin.pinFunction}
                              onChange={(e) =>
                                setEditDraft((d) => ({
                                  ...d,
                                  pins: d.pins.map((row, idx) =>
                                    idx === pIdx ? { ...row, pinFunction: e.target.value } : row
                                  ),
                                }))
                              }
                              placeholder="Function"
                              className="col-span-5 px-1.5 py-0.5 text-[11px] border border-[#E8ECF1] rounded"
                            />
                            <input
                              type="text"
                              value={pin.voltage}
                              onChange={(e) =>
                                setEditDraft((d) => ({
                                  ...d,
                                  pins: d.pins.map((row, idx) =>
                                    idx === pIdx ? { ...row, voltage: e.target.value } : row
                                  ),
                                }))
                              }
                              placeholder="V"
                              className="col-span-3 px-1.5 py-0.5 text-[11px] font-mono border border-[#E8ECF1] rounded"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditDraft((d) => ({
                                  ...d,
                                  pins: d.pins.filter((_, idx) => idx !== pIdx),
                                }))
                              }
                              aria-label="Remove pin"
                              className="col-span-1 flex justify-center text-[#64748B] hover:text-red-600"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Actions: Confirm & Add to Cart | Save to Component DB | Rescan | Edit Details */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={handleConfirmAndAddToCart}
                    disabled={
                      effectivePreviewComponent.isUnverified &&
                      !(isEditingScanned && editDraft.name.trim().length > 0)
                    }
                    data-testid="vision-confirm-add-cart-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#16A36A] hover:bg-[#138A59] rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {duplicateMatchInCart ? `Add +${confirmQuantity} to Cart` : 'Confirm & Add to Cart'}
                    </span>
                  </button>

                  {onSaveCustomComponent && (
                    <button
                      type="button"
                      onClick={handleSaveToComponentDb}
                      disabled={effectivePreviewComponent.isUnverified}
                      data-testid="vision-save-custom-db-btn"
                      title="Save confirmed component and pinout permanently to your Component DB"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#172033] bg-white hover:bg-[#EEF2F6] border border-[#E8ECF1] rounded transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
                    >
                      {dbSavedFeedback ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Database className="w-3.5 h-3.5 text-[#087EBA]" />
                      )}
                      <span>{dbSavedFeedback ? 'Saved to DB' : 'Save to Component DB'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleRescanComponent}
                    data-testid="vision-rescan-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#172033] bg-white hover:bg-[#EEF2F6] border border-[#E8ECF1] rounded transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#64748B]" />
                    <span>Rescan Component</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenEditScanned}
                    data-testid="vision-edit-details-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#172033] bg-white hover:bg-[#EEF2F6] border border-[#E8ECF1] rounded transition-colors whitespace-nowrap shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#087EBA]" />
                    <span>{isEditingScanned ? 'Apply Edits' : 'Edit Component Details'}</span>
                  </button>
                </div>
              </div>
            )}

            {cartNotice && (
              <div
                className="px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2"
                data-testid="vision-cart-notice"
              >
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>{cartNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={handleRescanComponent}
                  className="text-[11px] font-semibold text-emerald-800 underline whitespace-nowrap"
                >
                  Scan Next
                </button>
              </div>
            )}

            {/* PROMINENT AI PROJECT GENERATION ENGINE BAR */}
            <div className="pt-2 border-t border-[#E8ECF1] space-y-2 mt-auto min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 min-w-0">
                {cartAssessment.mcus.length === 0 && (
                  <select
                    value={targetBoard}
                    onChange={(e) => setTargetBoard(e.target.value as VirtualComponentType)}
                    aria-label="Fallback controller board"
                    className="px-2 py-1 text-[11px] bg-[#F7F8FA] border border-[#E8ECF1] rounded text-[#172033] min-w-0 max-w-full shrink-0"
                  >
                    {TARGET_BOARD_OPTIONS.map((b) => (
                      <option key={b.id} value={b.id}>
                        Pair w/ {b.label} ({b.logic})
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="text"
                  value={goalHint}
                  onChange={(e) => setGoalHint(e.target.value)}
                  placeholder="Optional goal (e.g. obstacle bot, blinking signal)..."
                  className="flex-1 min-w-0 w-full px-2.5 py-1 text-xs bg-[#F7F8FA] border border-[#E8ECF1] rounded text-[#172033] placeholder-[#8490A3]"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleGenerateProjectFromCart()}
                disabled={generatingProjects || cartItems.length === 0}
                data-testid="vision-generate-project-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold tracking-wide text-white bg-[#172033] hover:bg-[#232F48] rounded-md transition-colors disabled:opacity-45 text-center"
              >
                {generatingProjects ? (
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" />
                ) : (
                  <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                )}
                <span className="truncate">
                  {generatingProjects
                    ? 'ANALYZING CART & GENERATING COMPLETE PROJECTS...'
                    : 'GENERATE PROJECT FROM MY COMPONENTS'}
                </span>
              </button>

              {generationError && (
                <div
                  className="p-2 rounded-md bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2"
                  role="alert"
                  data-testid="vision-generate-error"
                >
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-snug">{generationError}</p>
                </div>
              )}
            </div>
          </section>

          {/* RIGHT PANEL: Component Details & Pins | Project Suggestions | Missing Components */}
          <aside className="md:col-span-12 xl:col-span-4 min-w-0 bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3 flex flex-col gap-2.5">
            <div
              className="flex items-center gap-1 p-0.5 bg-[#F7F8FA] border border-[#E8ECF1] rounded-md"
              role="tablist"
            >
              {(
                [
                  { id: 'details', label: 'Details & Pins' },
                  {
                    id: 'suggestions',
                    label: `Projects (${generatedProjects.length})`,
                  },
                  {
                    id: 'missing',
                    label: `Missing (${
                      activeGeneratedProject
                        ? (Array.isArray(activeGeneratedProject.missingComponents)
                            ? activeGeneratedProject.missingComponents.length
                            : 0)
                        : cartAssessment.missingEssentials.length
                    })`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={rightPanelTab === tab.id}
                  onClick={() => setRightPanelTab(tab.id)}
                  data-testid={`vision-right-tab-${tab.id}`}
                  className={`flex-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    rightPanelTab === tab.id
                      ? 'bg-[#FFFFFF] text-[#172033] shadow-xs'
                      : 'text-[#64748B] hover:text-[#172033]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* RIGHT TAB 1: Component Details & Pinout */}
            {rightPanelTab === 'details' && (
              <div className="space-y-2.5">
                {!detailSource ? (
                  <div className="py-8 px-3 text-center">
                    <Cpu className="w-6 h-6 text-[#94A3B8] mx-auto mb-1.5" />
                    <p className="text-xs font-medium text-[#172033]">
                      Scan a component or click a cart item
                    </p>
                    <p className="text-[11px] text-[#64748B] mt-1">
                      Verified pin names, pin functions, operating voltage, and specs appear here.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="p-2.5 rounded-md bg-[#F7F8FA] border border-[#E8ECF1] space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                        <span>{detailSource.category}</span>
                        <span className="font-mono tabular-nums">
                          {detailSource.pinCount} pins · PKR {detailSource.estimatedPricePkr}
                        </span>
                      </div>
                      <h4 className="text-[14px] font-semibold text-[#172033]">{detailSource.name}</h4>
                      <p className="text-[11px] text-[#475569]">
                        <span className="font-medium text-[#172033]">Model:</span>{' '}
                        <span className="font-mono">{detailSource.modelNumber}</span> ·{' '}
                        <span className="font-medium text-[#172033]">Mfr:</span>{' '}
                        {detailSource.manufacturer}
                      </p>
                      <p className="text-[11px] text-[#475569]">
                        <span className="font-medium text-[#172033]">Voltage:</span>{' '}
                        <span className="font-mono">{detailSource.operatingVoltage}</span>
                        {detailSource.currentRating ? (
                          <>
                            {' · '}
                            <span className="font-medium text-[#172033]">Current:</span>{' '}
                            <span className="font-mono">{detailSource.currentRating}</span>
                          </>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-[#475569] leading-snug">
                        <span className="font-medium text-[#172033]">Specs:</span>{' '}
                        {detailSource.electricalSpecs}
                      </p>
                      {detailSource.compatibilityNotes && (
                        <p className="text-[11px] text-[#475569] leading-snug">
                          <span className="font-medium text-[#172033]">Compatibility:</span>{' '}
                          {detailSource.compatibilityNotes}
                        </p>
                      )}
                      {detailSource.visualFeatures && (
                        <p className="text-[11px] text-[#64748B] leading-snug">
                          <span className="font-medium text-[#172033]">Visual inspection:</span>{' '}
                          {detailSource.visualFeatures}
                        </p>
                      )}
                      {detailSource.datasheetUrl && (
                        <div className="pt-0.5">
                          <a
                            href={detailSource.datasheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid="vision-datasheet-link"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#087EBA] hover:underline"
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>Open Datasheet / Reference</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {detailSource.virtualLabType && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!detailSource.virtualLabType) return;
                              onMergeComponentIntoVirtualLab(
                                detailSource.virtualLabType,
                                detailSource.name,
                                detailSource.customSpecForLab
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#172033] bg-white hover:bg-[#E8ECF1] border border-[#E8ECF1] rounded"
                          >
                            <Layers className="w-3 h-3 text-[#087EBA]" />
                            <span>Drop into Current Virtual Lab</span>
                          </button>
                        )}
                        {onSaveCustomComponent && !detailSource.isUnverified && (
                          <button
                            type="button"
                            onClick={handleSaveToComponentDb}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#172033] bg-white hover:bg-[#E8ECF1] border border-[#E8ECF1] rounded"
                          >
                            <Database className="w-3 h-3 text-[#087EBA]" />
                            <span>{dbSavedFeedback ? 'Saved to DB' : 'Save to DB'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {(Array.isArray(detailSource.pins) ? detailSource.pins : []).length > 0 ? (
                      <div className="border border-[#E8ECF1] rounded-md overflow-hidden">
                        <div className="px-2.5 py-1 bg-[#F7F8FA] border-b border-[#E8ECF1] flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-[#172033]">
                            Pin Configuration ({detailSource.pins.length})
                          </span>
                          <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>
                              {detailSource.verificationStatus === 'verified-catalog'
                                ? 'Catalog Verified'
                                : detailSource.verificationStatus === 'verified-saved-db'
                                ? 'Saved DB'
                                : detailSource.verificationStatus === 'ai-search-grounded'
                                ? 'Search Verified'
                                : detailSource.verificationStatus === 'user-confirmed'
                                ? 'User Confirmed'
                                : 'AI Pinout (Verify)'}
                            </span>
                          </span>
                        </div>
                        <div className="max-h-60 overflow-y-auto">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead>
                              <tr className="border-b border-[#E8ECF1] text-[#64748B]">
                                <th className="py-1 px-2 font-medium">Pin</th>
                                <th className="py-1 px-2 font-medium">Function</th>
                                <th className="py-1 px-2 font-medium text-right">V</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E8ECF1]">
                              {detailSource.pins.map((p, idx) => (
                                <tr key={`${p.pinName}-${idx}`} className="hover:bg-[#F7F8FA]">
                                  <td className="py-1 px-2 font-mono font-medium text-[#172033] whitespace-nowrap">
                                    {p.pinName}
                                  </td>
                                  <td className="py-1 px-2 text-[#475569]">{p.pinFunction}</td>
                                  <td className="py-1 px-2 font-mono tabular-nums text-right whitespace-nowrap">
                                    {p.voltage}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                        Pinout is intentionally withheld until you confirm the exact component model, run Lookup Specs, or add pins manually.
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* RIGHT TAB 2: Ranked AI Project Suggestions */}
            {rightPanelTab === 'suggestions' && (
              <div className="space-y-2" data-testid="vision-project-suggestions">
                {!generatedResult ? (
                  <div className="py-7 px-3 text-center space-y-1.5">
                    <Sparkles className="w-5 h-5 text-[#087EBA] mx-auto" />
                    <p className="text-xs font-medium text-[#172033]">No projects generated yet</p>
                    <p className="text-[11px] text-[#64748B]">
                      Confirm your components in the cart, then click &ldquo;GENERATE PROJECT FROM MY COMPONENTS&rdquo;.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="p-2 rounded bg-[#F7F8FA] border border-[#E8ECF1] text-[11px] text-[#475569]">
                      <p className="font-medium text-[#172033]">{generatedResult.cartSummary}</p>
                      <p className="mt-0.5">{generatedResult.cartReadinessOverview}</p>
                    </div>

                    <div className="space-y-1.5 max-h-[340px] overflow-y-auto">
                      {generatedProjects.map((proj, idx) => {
                        const isSelected = idx === selectedGeneratedIdx;
                        const isReady = proj.readinessStatus === 'ready';
                        const missingCount = Array.isArray(proj.missingComponents)
                          ? proj.missingComponents.length
                          : 0;
                        return (
                          <button
                            key={proj.id}
                            type="button"
                            onClick={() => setSelectedGeneratedIdx(idx)}
                            data-testid={`vision-suggested-project-${idx}`}
                            className={`w-full text-left p-2.5 rounded-md border transition-colors ${
                              isSelected
                                ? 'bg-sky-50/60 border-[#087EBA]'
                                : 'bg-[#FFFFFF] border-[#E8ECF1] hover:bg-[#F7F8FA]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`font-semibold ${
                                  isReady ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                #{idx + 1} · {isReady ? 'Ready to Build' : `${missingCount} Missing Part(s)`}
                              </span>
                              <span className="font-mono tabular-nums text-[#64748B]">
                                {proj.readinessScore}% · PKR {(proj.totalCostPkr ?? 0).toLocaleString()}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-[#172033] mt-0.5">
                              {proj.overview?.name || `Build #${idx + 1}`}
                            </p>
                            <p className="text-[11px] text-[#64748B] line-clamp-2 mt-0.5">
                              {proj.overview?.description || ''}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* RIGHT TAB 3: Missing Components & Compatible Alternatives */}
            {rightPanelTab === 'missing' && (
              <div className="space-y-2" data-testid="vision-missing-components-panel">
                {(() => {
                  const list = activeGeneratedProject
                    ? Array.isArray(activeGeneratedProject.missingComponents)
                      ? activeGeneratedProject.missingComponents
                      : []
                    : cartAssessment.missingEssentials;
                  if (list.length === 0) {
                    return (
                      <div className="py-7 px-3 text-center space-y-1">
                        <PackageCheck className="w-5 h-5 text-emerald-600 mx-auto" />
                        <p className="text-xs font-medium text-[#172033]">
                          All required components are in your cart
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {activeGeneratedProject
                            ? `${activeGeneratedProject.overview?.name || 'This project'} can be built right now.`
                            : 'No essential safety or controller gaps detected.'}
                        </p>
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-1.5 max-h-[360px] overflow-y-auto">
                      {list.map((m, idx) => {
                        const matchedCatalog = m.id && m.id in mergedCatalogMap ? m.id : null;
                        const alts = Array.isArray(m.compatibleAlternatives)
                          ? m.compatibleAlternatives
                          : [];
                        return (
                          <div
                            key={`${m.name}-${idx}`}
                            className={`p-2.5 rounded-md border text-[11px] space-y-1 ${
                              m.criticalForSafety
                                ? 'bg-amber-50 border-amber-200 text-amber-950'
                                : 'bg-[#F7F8FA] border-[#E8ECF1] text-[#172033]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold">
                                {m.name} ×{m.quantityNeeded}
                              </span>
                              <span className="font-mono tabular-nums text-[#64748B]">
                                ~PKR {((m.estimatedPricePkr ?? 0) * (m.quantityNeeded ?? 1)).toLocaleString()}
                              </span>
                            </div>
                            <p className="text-[#475569] leading-snug">{m.reason}</p>
                            {alts.length > 0 && (
                              <p className="text-[#64748B]">
                                <span className="font-medium text-[#172033]">Alternatives:</span>{' '}
                                {alts.join(' · ')}
                              </p>
                            )}
                            {matchedCatalog && (
                              <button
                                type="button"
                                onClick={() => handleQuickAddFromCatalog(matchedCatalog, m.quantityNeeded)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white border border-[#E8ECF1] rounded hover:border-[#087EBA]"
                              >
                                <Plus className="w-3 h-3 text-[#087EBA]" />
                                <span>I Have This — Add to Cart</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            )}
          </aside>
        </div>

        {/* COMPLETE GENERATED PROJECT DELIVERABLE (SECTIONS A–H) */}
        {activeGeneratedProject && (
          <section
            className="bg-[#FFFFFF] border border-[#E8ECF1] rounded-lg p-3.5 space-y-3"
            data-testid="vision-generated-project-workspace"
          >
            {/* Header + Virtual Lab & Save Project CTAs */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 pb-2.5 border-b border-[#E8ECF1]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                  <span className="font-semibold text-[#087EBA]">
                    Generated Build #{selectedGeneratedIdx + 1}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeGeneratedProject.overview.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    BOM Total PKR {activeGeneratedProject.totalCostPkr.toLocaleString()}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      activeGeneratedProject.ercPassed ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'
                    }
                  >
                    {activeGeneratedProject.ercPassed
                      ? 'ERC Verified Safe'
                      : `Safety Block (${Array.isArray(activeGeneratedProject.ercIssues) ? activeGeneratedProject.ercIssues.length : 0})`}
                  </span>
                </div>
                <h3 className="font-display text-[17px] sm:text-[19px] font-semibold text-[#172033] mt-0.5">
                  {activeGeneratedProject.overview.name}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onSaveGeneratedProjectToWorkspace(activeGeneratedProject, cartItems);
                    setSavedProjectFeedback(true);
                    setTimeout(() => setSavedProjectFeedback(false), 2200);
                  }}
                  data-testid="vision-save-project-btn"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap"
                >
                  {savedProjectFeedback ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <BookmarkPlus className="w-3.5 h-3.5 text-[#087EBA]" />
                  )}
                  <span>{savedProjectFeedback ? 'Saved to Workspace' : 'Save Project to Workspace'}</span>
                </button>

                <button
                  type="button"
                  disabled={!activeGeneratedProject.circuitSafeToBuild}
                  onClick={() => onOpenCircuitInVirtualLab(activeGeneratedProject.labState)}
                  data-testid="vision-open-virtual-lab-btn"
                  title={
                    activeGeneratedProject.circuitSafeToBuild
                      ? 'Load circuit, components, wires, and code into interactive 3D Virtual Lab'
                      : activeGeneratedProject.safetyBlockReason || 'Circuit failed safety check'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#16A36A] hover:bg-[#138A59] rounded-md transition-colors whitespace-nowrap disabled:opacity-45"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open &amp; Simulate in 3D Virtual Lab</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {!activeGeneratedProject.circuitSafeToBuild && (
              <div
                className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2"
                role="alert"
              >
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Unsafe circuit blocked from Virtual Lab simulation</p>
                  <p className="text-[11px] text-red-800">{activeGeneratedProject.safetyBlockReason}</p>
                </div>
              </div>
            )}

            {/* Tabs A–G */}
            <div className="flex flex-wrap items-center gap-1 p-0.5 bg-[#F7F8FA] border border-[#E8ECF1] rounded-md w-fit">
              {(
                [
                  { id: 'overview-bom', label: 'A–B. Overview & PKR BOM' },
                  { id: 'circuit-wiring', label: 'C–D. Circuit Diagram & Pin Table' },
                  { id: 'code', label: 'E. Arduino Code' },
                  { id: 'assembly', label: 'F. Step-by-Step Assembly' },
                  { id: 'troubleshooting', label: 'G. Troubleshooting' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProjectViewTab(tab.id)}
                  data-testid={`vision-project-tab-${tab.id}`}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    projectViewTab === tab.id
                      ? 'bg-[#FFFFFF] text-[#172033] shadow-xs'
                      : 'text-[#64748B] hover:text-[#172033]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* A & B: Project Overview + Complete BOM with PKR */}
            {projectViewTab === 'overview-bom' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="p-3 rounded-md bg-[#F7F8FA] border border-[#E8ECF1] space-y-1.5 text-xs">
                    <p className="font-semibold text-[#172033] flex items-center gap-1.5">
                      <ClipboardList className="w-3.5 h-3.5 text-[#087EBA]" />
                      <span>Project Description &amp; Working Principle</span>
                    </p>
                    <p className="text-[#475569] leading-relaxed">
                      {activeGeneratedProject.overview.description}
                    </p>
                    <p className="text-[#172033] leading-relaxed">
                      <span className="font-semibold">How it works:</span>{' '}
                      {activeGeneratedProject.overview.workingPrinciple}
                    </p>
                  </div>

                  <div className="p-3 rounded-md bg-[#F7F8FA] border border-[#E8ECF1] space-y-1.5 text-xs">
                    <p className="font-semibold text-[#172033]">Learning Objectives</p>
                    <ul className="list-disc pl-4 space-y-1 text-[#475569]">
                      {(Array.isArray(activeGeneratedProject.overview?.learningObjectives)
                        ? activeGeneratedProject.overview.learningObjectives
                        : []
                      ).map((obj, idx) => (
                        <li key={idx}>{obj}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* BOM Table */}
                <div className="border border-[#E8ECF1] rounded-md overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[#64748B]">
                        <th className="py-1.5 px-2.5 font-medium">Component</th>
                        <th className="py-1.5 px-2.5 font-medium text-right">Qty</th>
                        <th className="py-1.5 px-2.5 font-medium">Specifications</th>
                        <th className="py-1.5 px-2.5 font-medium">Purpose</th>
                        <th className="py-1.5 px-2.5 font-medium">Cart Status</th>
                        <th className="py-1.5 px-2.5 font-medium text-right">Unit PKR</th>
                        <th className="py-1.5 px-2.5 font-medium text-right">Total PKR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8ECF1]">
                      {(Array.isArray(activeGeneratedProject.bom) ? activeGeneratedProject.bom : []).map((row, idx) => (
                        <tr key={idx} className="hover:bg-[#F7F8FA]">
                          <td className="py-1.5 px-2.5 font-medium text-[#172033]">{row.name}</td>
                          <td className="py-1.5 px-2.5 font-mono tabular-nums text-right">
                            {row.quantity}
                          </td>
                          <td className="py-1.5 px-2.5 text-[#475569]">{row.specifications}</td>
                          <td className="py-1.5 px-2.5 text-[#475569]">{row.purpose}</td>
                          <td className="py-1.5 px-2.5 font-medium whitespace-nowrap">
                            {row.status === 'in-cart' ? (
                              <span className="text-emerald-700">In Cart (×{row.inCartQuantity})</span>
                            ) : row.status === 'partial' ? (
                              <span className="text-amber-700">
                                Partial ({row.inCartQuantity}/{row.quantity})
                              </span>
                            ) : (
                              <span className="text-red-700">Missing</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono tabular-nums text-right">
                            {row.unitPricePkr.toLocaleString()}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono tabular-nums text-right font-medium">
                            {row.lineTotalPkr.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#F7F8FA] border-t border-[#E8ECF1] font-semibold">
                        <td colSpan={6} className="py-1.5 px-2.5 text-right text-[#172033]">
                          Estimated Build Total
                          {activeGeneratedProject.missingCostPkr > 0
                            ? ` (Missing Parts ~PKR ${activeGeneratedProject.missingCostPkr.toLocaleString()})`
                            : ''}
                          :
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#172033]">
                          PKR {activeGeneratedProject.totalCostPkr.toLocaleString()}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {/* C & D: Interactive SVG Schematic + Pin-to-Pin Connection Table */}
            {projectViewTab === 'circuit-wiring' && (
              <div className="space-y-3">
                <div className="border border-[#E8ECF1] rounded-md overflow-hidden bg-[#0F172A]">
                  <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                    <span className="font-medium">Visual Circuit Connection Diagram</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      Red=VCC · Black/Gray=GND · Yellow=Signal · Blue=GPIO · Green=Data
                    </span>
                  </div>
                  <div className="p-2 overflow-x-auto">
                    <svg
                      viewBox="0 0 1040 545"
                      className="w-full min-w-[720px] max-h-[290px]"
                      role="img"
                      aria-label="Generated project circuit connection diagram"
                    >
                      <defs>
                        <pattern
                          id="vision-proj-grid"
                          width="24"
                          height="24"
                          patternUnits="userSpaceOnUse"
                        >
                          <path
                            d="M 24 0 L 0 0 0 24"
                            fill="none"
                            stroke="rgba(148,163,184,0.12)"
                            strokeWidth="1"
                          />
                        </pattern>
                      </defs>
                      <rect width="1040" height="545" fill="url(#vision-proj-grid)" />

                      {(Array.isArray(activeGeneratedProject.labState?.wires)
                        ? activeGeneratedProject.labState.wires
                        : []
                      ).map((wire) => {
                        const labComponents = Array.isArray(activeGeneratedProject.labState?.components)
                          ? activeGeneratedProject.labState.components
                          : [];
                        const compA = labComponents.find(
                          (c) => c.id === wire.fromComponentId
                        );
                        const compB = labComponents.find(
                          (c) => c.id === wire.toComponentId
                        );
                        if (!compA || !compB) return null;
                        const defA = getPlacedComponentDef(compA);
                        const defB = getPlacedComponentDef(compB);
                        const pinA = defA?.pins.find((p) => p.id === wire.fromPinId);
                        const pinB = defB?.pins.find((p) => p.id === wire.toPinId);
                        if (!pinA || !pinB) return null;

                        const x1 = compA.x + pinA.x;
                        const y1 = compA.y + pinA.y;
                        const x2 = compB.x + pinB.x;
                        const y2 = compB.y + pinB.y;
                        const midX = (x1 + x2) / 2;

                        return (
                          <path
                            key={wire.id}
                            d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                            fill="none"
                            stroke={wire.color === '#1e293b' ? '#94a3b8' : wire.color}
                            strokeWidth={2.5}
                            strokeOpacity={0.92}
                          />
                        );
                      })}

                      {(Array.isArray(activeGeneratedProject.labState?.components)
                        ? activeGeneratedProject.labState.components
                        : []
                      ).map((comp) => {
                        const def = getPlacedComponentDef(comp);
                        const isMcu = def.category === 'mcu';
                        const fill = isMcu
                          ? '#0f4c5c'
                          : comp.type === 'l298n-driver'
                          ? '#7f1d1d'
                          : comp.type === 'breadboard'
                          ? '#1e293b'
                          : comp.type === 'custom-module'
                          ? '#1e3a5f'
                          : '#172554';
                        return (
                          <g key={comp.id} transform={`translate(${comp.x}, ${comp.y})`}>
                            <rect
                              width={def.width}
                              height={def.height}
                              rx={8}
                              fill={fill}
                              stroke="#475569"
                              strokeWidth={1.5}
                            />
                            <text
                              x={def.width / 2}
                              y={16}
                              textAnchor="middle"
                              fill="#f8fafc"
                              fontSize={11}
                              fontWeight={600}
                            >
                              {comp.label}
                            </text>
                            {def.pins.slice(0, 18).map((p) => (
                              <g key={p.id}>
                                <circle
                                  cx={p.x}
                                  cy={p.y}
                                  r={3.5}
                                  fill={
                                    p.role === 'power'
                                      ? '#ef4444'
                                      : p.role === 'gnd'
                                      ? '#94a3b8'
                                      : '#38bdf8'
                                  }
                                />
                                <text
                                  x={p.side === 'left' ? p.x + 7 : p.x - 7}
                                  y={p.y + 3}
                                  textAnchor={p.side === 'left' ? 'start' : 'end'}
                                  fill="#cbd5e1"
                                  fontSize={8.5}
                                  fontFamily="monospace"
                                >
                                  {p.label}
                                </text>
                              </g>
                            ))}
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                {/* Pin-to-Pin Connection Table */}
                <div className="border border-[#E8ECF1] rounded-md overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[#64748B]">
                        <th className="py-1.5 px-2.5 font-medium">From Component</th>
                        <th className="py-1.5 px-2.5 font-medium">Pin</th>
                        <th className="py-1.5 px-2.5 font-medium">To Component</th>
                        <th className="py-1.5 px-2.5 font-medium">Pin</th>
                        <th className="py-1.5 px-2.5 font-medium">Wire Color</th>
                        <th className="py-1.5 px-2.5 font-medium">Signal / Purpose</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8ECF1]">
                      {(Array.isArray(activeGeneratedProject.wiringTable)
                        ? activeGeneratedProject.wiringTable
                        : []
                      ).map((row, idx) => (
                        <tr key={idx} className="hover:bg-[#F7F8FA]">
                          <td className="py-1.5 px-2.5 font-medium text-[#172033]">
                            {row.fromDevice}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono text-[#087EBA]">{row.fromPin}</td>
                          <td className="py-1.5 px-2.5 font-medium text-[#172033]">
                            {row.toDevice}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono text-[#087EBA]">{row.toPin}</td>
                          <td className="py-1.5 px-2.5 text-[#475569]">{row.wireColorName}</td>
                          <td className="py-1.5 px-2.5 text-[#475569]">{row.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* E: Commented Arduino Code */}
            {projectViewTab === 'code' && (
              <div className="space-y-2.5">
                <div className="p-2.5 rounded-md bg-[#F7F8FA] border border-[#E8ECF1] text-xs text-[#475569] space-y-1">
                  <p className="font-semibold text-[#172033]">Beginner Code Walkthrough</p>
                  <p>{activeGeneratedProject.arduinoCode?.beginnerExplanation || ''}</p>
                  {Array.isArray(activeGeneratedProject.arduinoCode?.librariesRequired) &&
                    activeGeneratedProject.arduinoCode.librariesRequired.length > 0 && (
                      <p className="font-mono text-[11px] text-[#172033]">
                        Libraries: {activeGeneratedProject.arduinoCode.librariesRequired.join(', ')}
                      </p>
                    )}
                </div>

                <div className="border border-[#E8ECF1] rounded-md overflow-hidden bg-[#0F172A]">
                  <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-mono text-slate-300">
                      {activeGeneratedProject.arduinoCode?.filename || 'firmware.ino'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded whitespace-nowrap"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                    </button>
                  </div>
                  <pre className="p-3 text-xs font-mono text-slate-100 overflow-x-auto leading-snug">
                    {activeGeneratedProject.arduinoCode?.code || ''}
                  </pre>
                </div>
              </div>
            )}

            {/* F: Step-by-Step Assembly Guide */}
            {projectViewTab === 'assembly' && (
              <div className="p-3 rounded-md bg-[#F7F8FA] border border-[#E8ECF1]">
                <ol className="list-decimal pl-5 space-y-2 text-xs text-[#172033] leading-relaxed">
                  {(Array.isArray(activeGeneratedProject.assemblyGuide)
                    ? activeGeneratedProject.assemblyGuide
                    : []
                  ).map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {/* G: Troubleshooting Guide */}
            {projectViewTab === 'troubleshooting' && (
              <div className="space-y-2">
                {(Array.isArray(activeGeneratedProject.troubleshooting)
                  ? activeGeneratedProject.troubleshooting
                  : []
                ).map((t, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-md bg-[#F7F8FA] border border-[#E8ECF1] text-xs space-y-0.5"
                  >
                    <p className="font-semibold text-[#172033] flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-[#087EBA]" />
                      <span>{t.issue}</span>
                    </p>
                    <p className="text-[#475569]">
                      <span className="font-medium text-[#172033]">Likely Cause:</span> {t.cause}
                    </p>
                    <p className="text-[#475569]">
                      <span className="font-medium text-emerald-700">Fix:</span> {t.solution}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
