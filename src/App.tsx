import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Bookmark,
  BookmarkPlus,
  Bot,
  Box,
  Brain,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Command,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FileImage,
  FileText,
  HardDrive,
  History,
  Layers,
  Loader2,
  LogOut,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  PackageCheck,
  Paperclip,
  Plus,
  RotateCcw,
  Settings2,
  Sliders,
  SlidersHorizontal,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AgentMemory,
  AgentStepTrace,
  AgentWorkspaceAction,
  ChatAttachment,
  ChatMessage,
  PinnedArtifact,
  Project,
  ProjectContext,
  ProjectSnapshot,
  SectionId,
  SnapshotTrigger,
  UserPreferences,
  WorkspaceMode,
} from './types/workspace';
import {
  assembleWorkspaceAgentPrompt,
  getSectionById,
  SECTION_DEFINITIONS,
} from './lib/prompts';
import { DEFAULT_USER_PREFERENCES } from './lib/blueprintValidation';
import { createBlankProject } from './lib/seedData';
import { computeSectionStaleInfo, snapshotArtifactVersions } from './lib/staleTracker';
import {
  POPOVER_VARIANTS,
  SPRING_MICRO,
  SPRING_PILL,
  TRANSITION_FAST,
  TRANSITION_POPOVER,
} from './lib/motion';
import {
  mergeOrUpsertMemory,
  rankRelevantMemories,
} from './lib/memoryEngine';
import { buildCrossSectionContext } from './lib/sharedContext';
import {
  buildHistoryWithRetainedAttachments,
  formatFileSize,
  guessPinnedKindFromFilename,
  MAX_TEXT_ATTACHMENT_CHARS,
  readBrowserFileAsAttachment,
  validateAttachmentBatch,
} from './lib/fileAttachments';
import { streamMentorChat } from './lib/aiMentorClient';
import {
  applySnapshotRevert,
  createSnapshotFromProject,
  prependSnapshot,
} from './lib/versionHistory';
import {
  buildCommandPaletteItems,
  CommandPaletteItem,
  isEditableElementTarget,
  matchGlobalShortcut,
} from './lib/keyboardShortcuts';
import { detectKicadArtifact } from './lib/kicadToTscircuit';
import { useFirebase } from './contexts/FirebaseContext';
import {
  ensureUserPrivateProfile,
  fsAllocateInventoryForProject,
  fsClearSectionMessages,
  fsCreatePinnedArtifact,
  fsCreateProject,
  fsCreateProjectSnapshot,
  fsDeleteCustomComponent,
  fsDeleteInventoryItem,
  fsDeleteMemory,
  fsDeletePinnedArtifact,
  fsDeleteProjectBomItem,
  fsIncrementMemoryUseCounts,
  fsLogInventoryEvent,
  fsReleaseProjectAllocations,
  fsRevertProjectFromSnapshot,
  fsSaveMessagesAndSeen,
  fsSaveProjectBomItems,
  fsSaveSectionState,
  fsUpdatePinnedArtifact,
  fsUpdateProjectContext,
  fsUpdateUserPreferences,
  fsUpsertCustomComponent,
  fsUpsertInventoryItem,
  fsUpsertMemory,
  fsUpsertProjectBomItem,
  seedUserMemoriesIfEmpty,
  seedUserProjectsIfEmpty,
  subscribeProjectBomItems,
  subscribeUserAllocations,
  subscribeUserCustomComponents,
  subscribeUserInventory,
  subscribeUserInventoryEvents,
  subscribeUserMemories,
  subscribeUserWorkspace,
  updateUserActiveSelection,
} from './lib/firestoreStore';
import { Sidebar } from './components/Sidebar';
import { MarkdownRenderer } from './components/MarkdownRenderer';
import { ArtifactPreview } from './components/ArtifactPreview';
import { FirmwareSerialEmulator } from './components/FirmwareSerialEmulator';
import { ProjectContextModal, ProjectContextTab } from './components/ProjectContextModal';
import { PinArtifactModal } from './components/PinArtifactModal';
import { PromptEditorModal } from './components/PromptEditorModal';
import { ExportModal } from './components/ExportModal';
import { MemoryBankModal } from './components/MemoryBankModal';
import { PreferencesModal } from './components/PreferencesModal';
import { DocsPage } from './components/DocsPage';
import { VersionHistorySidebar } from './components/VersionHistorySidebar';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { VirtualLabWorkspace } from './components/VirtualLabWorkspace';
import { VisionScannerWorkspace } from './components/VisionScannerWorkspace';
import { InventoryWorkspace } from './components/InventoryWorkspace';
import { ProjectCatalogSection } from './components/ProjectCatalogSection';
import { AgentCopilotDrawer, CopilotMessage } from './components/AgentCopilotDrawer';
import { WorkbenchHero3D } from './components/WorkbenchHero3D';
import { ProjectBriefView } from './components/ProjectBriefView';
import { HomeHero } from './components/HomeHero';
import {
  buildSignedOutRedirectUrl,
  canAccessWorkspace,
  getAuthGateStatus,
} from './lib/authGate';
import {
  getPlacedComponentDef,
  PlacedComponent,
  PlacedComponentCustomSpec,
  VIRTUAL_LAB_PRESETS,
  VirtualComponentType,
  VirtualLabWorkspaceState,
} from './lib/virtualLabLibrary';
import {
  CustomComponentRecord,
  loadCustomComponentsLocal,
  saveCustomComponentsLocal,
} from './lib/visionComponentDb';
import { applyVirtualLabAutoFixes } from './lib/virtualLabEngine';
import { parseCircuitFromMarkdownArtifacts } from './lib/circuit3DGenerator';
import {
  CatalogProject,
  parseCatalogProjectHash,
  parseProjectCatalogCsv,
  PROJECT_CATALOG_CSV_PATH,
} from './lib/projectCatalog';
import { InventoryProjectFeasibility } from './lib/inventoryIntelligence';
import {
  buildCartBomMarkdown,
  GeneratedScannedProject,
  normalizeScannedCartList,
  ScanHistoryEntry,
  ScannedCartItem,
  VisionProjectGenerationResponse,
} from './lib/visionProjectBuilder';
import { AppliedSubstitutionRecord } from './lib/circuitRepairEngine';
import {
  buildAllocationPlan,
  generateDeterministicProjectBom,
  InventoryAllocation,
  InventoryBuildPackage,
  InventoryEventRecord,
  InventoryRecord,
  inventoryRecordFromCartItem,
  ProjectBomRecord,
} from './lib/inventoryEngine';
import {
  PdfExportOptions,
  ProjectPrintDocument,
} from './components/ProjectPrintDocument';

const LazyCircuitDesignWorkbench = lazy(() =>
  import('./components/CircuitDesignWorkbench').then((m) => ({
    default: m.CircuitDesignWorkbench,
  }))
);

const STORAGE_KEY = 'benchforge_workspace_v1';
const MEMORY_STORAGE_KEY = 'benchforge_memories_v1';
const SESSION_FILES_STORAGE_KEY = 'benchforge_session_files_v1';
const VIRTUAL_LABS_STORAGE_KEY = 'benchforge_virtual_labs_v1';
const VISION_CART_STORAGE_KEY = 'robomentor_vision_cart_v1';

function loadInitialVisionCarts(): Record<string, ScannedCartItem[]> {
  try {
    const raw = localStorage.getItem(VISION_CART_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const cleaned: Record<string, ScannedCartItem[]> = {};
        for (const [k, v] of Object.entries(parsed)) {
          cleaned[k] = normalizeScannedCartList(v);
        }
        return cleaned;
      }
    }
  } catch {
    // Ignore invalid storage
  }
  return {};
}

function loadInitialVirtualLabs(): Record<string, VirtualLabWorkspaceState> {
  try {
    const raw = localStorage.getItem(VIRTUAL_LABS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, VirtualLabWorkspaceState>;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // Ignore invalid storage
  }
  return {};
}

interface StoredSessionFile {
  kind: 'text' | 'binary';
  content: string;
}

function loadInitialSessionFiles(): Record<string, StoredSessionFile> {
  try {
    const raw = localStorage.getItem(SESSION_FILES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, StoredSessionFile>;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // Ignore invalid storage
  }
  return {};
}

interface StoredWorkspace {
  projects: Project[];
  activeProjectId: string;
  activeSectionId: SectionId;
}

function loadInitialWorkspace(): StoredWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredWorkspace>;
      if (Array.isArray(parsed.projects)) {
        const activeProjectId =
          parsed.activeProjectId &&
          parsed.projects.some((p) => p.id === parsed.activeProjectId)
            ? parsed.activeProjectId
            : parsed.projects[0]?.id || '';
        const activeSectionId =
          parsed.activeSectionId &&
          SECTION_DEFINITIONS.some((s) => s.id === parsed.activeSectionId)
            ? parsed.activeSectionId
            : 'project-brief';
        return {
          projects: parsed.projects,
          activeProjectId,
          activeSectionId,
        };
      }
    }
  } catch {
    // Start cleanly empty if localStorage is invalid
  }
  return {
    projects: [],
    activeProjectId: '',
    activeSectionId: 'project-brief',
  };
}

function loadInitialMemories(): AgentMemory[] {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as AgentMemory[];
      }
    }
  } catch {
    // Start cleanly empty if localStorage is invalid
  }
  return [];
}

export default function App() {
  const {
    user,
    authReady,
    authBusy,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutUser,
  } = useFirebase();

  const authGateStatus = getAuthGateStatus({ authReady, user });
  const canEnterWorkspace = canAccessWorkspace({ authReady, user });

  const initial = useMemo(() => loadInitialWorkspace(), []);
  const initialMemories = useMemo(() => loadInitialMemories(), []);

  const [projects, setProjects] = useState<Project[]>(initial.projects);
  const [memories, setMemories] = useState<AgentMemory[]>(initialMemories);
  const [activeProjectId, setActiveProjectId] = useState<string>(initial.activeProjectId);
  const [activeSectionId, setActiveSectionId] = useState<SectionId>(initial.activeSectionId);

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [messageSteps, setMessageSteps] = useState<Record<string, AgentStepTrace[]>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('benchforge_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [pendingCloudWrites, setPendingCloudWrites] = useState(0);
  const [firestoreFatalError, setFirestoreFatalError] = useState<Error | null>(null);

  const [contextModal, setContextModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    tab: ProjectContextTab;
  }>({ open: false, mode: 'edit', tab: 'context' });
  const [pinModal, setPinModal] = useState<{
    open: boolean;
    content: string;
    title?: string;
    kind?: PinnedArtifact['kind'];
  }>({
    open: false,
    content: '',
  });
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [memoryModalOpen, setMemoryModalOpen] = useState(false);
  const [userPreferences, setUserPreferences] = useState<UserPreferences>(
    DEFAULT_USER_PREFERENCES
  );
  const [preferencesModal, setPreferencesModal] = useState<{
    open: boolean;
    mode: 'onboarding' | 'edit';
  }>({ open: false, mode: 'edit' });
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [routePath, setRoutePath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [historySidebarOpen, setHistorySidebarOpen] = useState(false);
  const [initialHistorySnapshotId, setInitialHistorySnapshotId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const initialCatalogId = useMemo(
    () => (typeof window !== 'undefined' ? parseCatalogProjectHash(window.location.hash) : null),
    []
  );
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(
    initialCatalogId ? 'projects-catalog' : 'chat'
  );
  const [selectedCatalogProjectId, setSelectedCatalogProjectId] = useState<number | null>(
    initialCatalogId
  );
  const [catalogProjects, setCatalogProjects] = useState<CatalogProject[]>([]);
  const [virtualLabs, setVirtualLabs] = useState<Record<string, VirtualLabWorkspaceState>>(
    () => loadInitialVirtualLabs()
  );
  const [visionCartByProject, setVisionCartByProject] = useState<
    Record<string, ScannedCartItem[]>
  >(() => loadInitialVisionCarts());
  const [visionScanHistory, setVisionScanHistory] = useState<ScanHistoryEntry[]>([]);
  const [visionProjectResult, setVisionProjectResult] =
    useState<VisionProjectGenerationResponse | null>(null);
  const [customComponents, setCustomComponents] = useState<CustomComponentRecord[]>(() =>
    loadCustomComponentsLocal()
  );
  const [inventory, setInventory] = useState<InventoryRecord[]>([]);
  const [allocations, setAllocations] = useState<InventoryAllocation[]>([]);
  const [inventoryEvents, setInventoryEvents] = useState<InventoryEventRecord[]>([]);
  const [bomByProject, setBomByProject] = useState<Record<string, ProjectBomRecord[]>>({});
  const bomAutoSeededRef = useRef<Set<string>>(new Set());
  const [devLabState, setDevLabState] = useState<VirtualLabWorkspaceState>(
    () => JSON.parse(JSON.stringify(VIRTUAL_LAB_PRESETS[0].state)) as VirtualLabWorkspaceState
  );
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotMessages, setCopilotMessages] = useState<CopilotMessage[]>([]);
  const [copilotInput, setCopilotInput] = useState('');
  const [copilotStreaming, setCopilotStreaming] = useState(false);
  const [emptyAgentPrompt, setEmptyAgentPrompt] = useState('');
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [contextSummaryOpen, setContextSummaryOpen] = useState(false);
  const [sessionAttachmentContents, setSessionAttachmentContents] = useState<
    Record<string, StoredSessionFile>
  >(() => loadInitialSessionFiles());
  const [printSessionActive, setPrintSessionActive] = useState(false);
  const [pdfOptions, setPdfOptions] = useState<PdfExportOptions>({
    scope: 'all-sections',
    includeContextAndPins: true,
    includeMemories: true,
  });
  const pendingEnterStudioFromDocsRef = useRef(false);

  const abortRef = useRef<AbortController | null>(null);
  const copilotAbortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isStreamingRef = useRef(false);
  const aiInFlightRef = useRef(false);
  const streamingMsgOverlayRef = useRef<{
    projectId: string;
    sectionId: SectionId;
    userMsg: ChatMessage;
    modelMsg: ChatMessage;
  } | null>(null);
  const prevAuthUidRef = useRef<string | null>(null);
  const latestLocalProjectsRef = useRef<Project[]>(initial.projects);
  const latestMemoriesRef = useRef<AgentMemory[]>(initialMemories);
  const sendMessageRef = useRef<(promptOverride?: string) => Promise<void>>(async () => {});

  useEffect(() => {
    latestLocalProjectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    latestMemoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    isStreamingRef.current = isStreaming;
  }, [isStreaming]);

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintSessionActive(false);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  useEffect(() => {
    let active = true;
    fetch(PROJECT_CATALOG_CSV_PATH)
      .then((res) => (res.ok ? res.text() : ''))
      .then((csvText) => {
        if (!active || !csvText) return;
        const parsed = parseProjectCatalogCsv(csvText);
        if (parsed.length > 0) setCatalogProjects(parsed);
      })
      .catch(() => {
        // Optional catalog preload failure is handled gracefully by ProjectCatalogSection
      });
    return () => {
      active = false;
    };
  }, []);

  const isDocsRoute = routePath === '/docs' || routePath.startsWith('/docs/');

  const navigateToPath = useCallback((targetPath: '/' | '/docs') => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname !== targetPath || window.location.hash) {
        window.history.pushState(null, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    setRoutePath(targetPath);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoutePath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (canEnterWorkspace && pendingEnterStudioFromDocsRef.current) {
      pendingEnterStudioFromDocsRef.current = false;
      navigateToPath('/');
    }
  }, [canEnterWorkspace, navigateToPath]);

  useEffect(() => {
    const handleHashChange = () => {
      if (!canEnterWorkspace) {
        if (
          window.location.pathname === '/docs' ||
          (import.meta.env.DEV && window.location.pathname === '/dev-lab')
        ) {
          return;
        }
        const homeUrl = buildSignedOutRedirectUrl(window.location.href);
        if (window.location.href !== homeUrl) {
          window.history.replaceState(null, '', homeUrl);
          setRoutePath('/');
        }
        return;
      }
      const id = parseCatalogProjectHash(window.location.hash);
      if (id !== null) {
        setSelectedCatalogProjectId(id);
        setWorkspaceMode('projects-catalog');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [canEnterWorkspace]);

  const trackCloudWrite = useCallback(async <T,>(promise: Promise<T>): Promise<T> => {
    setPendingCloudWrites((c) => c + 1);
    try {
      return await promise;
    } finally {
      setPendingCloudWrites((c) => Math.max(0, c - 1));
    }
  }, []);

  if (firestoreFatalError) {
    throw firestoreFatalError;
  }

  useEffect(() => {
    try {
      // Persist only text attachments cleanly (keep size bounded under ~600 KB)
      const textEntries = Object.entries(sessionAttachmentContents)
        .filter(([, val]) => val.kind === 'text' && typeof val.content === 'string')
        .slice(-16);
      localStorage.setItem(
        SESSION_FILES_STORAGE_KEY,
        JSON.stringify(Object.fromEntries(textEntries))
      );
    } catch {
      // Ignore quota errors cleanly
    }
  }, [sessionAttachmentContents]);

  const resetWorkspaceUiOnSignOut = useCallback((forceHome = false) => {
    abortRef.current?.abort();
    copilotAbortRef.current?.abort();
    setIsStreaming(false);
    setStreamingMsgId(null);
    setCopilotStreaming(false);
    setCopilotOpen(false);
    setContextModal({ open: false, mode: 'edit', tab: 'context' });
    setPinModal({ open: false, content: '' });
    setPromptModalOpen(false);
    setMemoryModalOpen(false);
    setPreferencesModal({ open: false, mode: 'edit' });
    setHistorySidebarOpen(false);
    setInitialHistorySnapshotId(null);
    setExportModalOpen(false);
    setCommandPaletteOpen(false);
    setHeaderMenuOpen(false);
    setMobileSidebarOpen(false);
    setContextSummaryOpen(false);
    setWorkspaceMode('chat');
    setSelectedCatalogProjectId(null);
    setFirestoreFatalError(null);
    if (typeof window !== 'undefined') {
      const onDocs = window.location.pathname === '/docs' || window.location.pathname.startsWith('/docs/');
      const onDevLab = import.meta.env.DEV && window.location.pathname === '/dev-lab';
      if (forceHome || (!onDocs && !onDevLab)) {
        const homeUrl = buildSignedOutRedirectUrl(window.location.href);
        if (window.location.href !== homeUrl) {
          window.history.replaceState(null, '', homeUrl);
        }
        setRoutePath('/');
      }
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    resetWorkspaceUiOnSignOut(true);
    await signOutUser();
  }, [resetWorkspaceUiOnSignOut, signOutUser]);

  const handleSavePreferences = useCallback(
    async (nextPrefs: UserPreferences) => {
      setUserPreferences(nextPrefs);
      if (user?.emailVerified) {
        setSavingPreferences(true);
        try {
          const saved = await trackCloudWrite(fsUpdateUserPreferences(user.uid, nextPrefs));
          setUserPreferences(saved);
        } catch (err) {
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)));
        } finally {
          setSavingPreferences(false);
        }
      }
      setPreferencesModal((prev) => ({ ...prev, open: false }));
    },
    [trackCloudWrite, user]
  );

  // Attach Firestore listeners & hydrate user workspace + memory strictly when authenticated
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      if (prevAuthUidRef.current !== null) {
        prevAuthUidRef.current = null;
        setProjects([]);
        setActiveProjectId('');
        setActiveSectionId('project-brief');
        setMemories([]);
        setCustomComponents([]);
        setInventory([]);
        setAllocations([]);
        setInventoryEvents([]);
        setBomByProject({});
        bomAutoSeededRef.current.clear();
        saveCustomComponentsLocal([]);
        setUserPreferences(DEFAULT_USER_PREFERENCES);
      }
      resetWorkspaceUiOnSignOut(false);
      setCloudSyncing(false);
      return;
    }

    if (!user.emailVerified) {
      return;
    }

    prevAuthUidRef.current = user.uid;
    let active = true;
    let unsubWorkspace: (() => void) | null = null;
    let unsubMemories: (() => void) | null = null;
    let unsubCustomComponents: (() => void) | null = null;
    let unsubInventory: (() => void) | null = null;
    let unsubAllocations: (() => void) | null = null;
    let unsubInventoryEvents: (() => void) | null = null;
    setCloudSyncing(true);

    (async () => {
      try {
        const profile = await ensureUserPrivateProfile(
          user,
          activeProjectId,
          activeSectionId
        );
        if (!active) return;

        setUserPreferences(profile.preferences);
        if (!profile.preferences.onboardingCompleted) {
          setPreferencesModal({ open: true, mode: 'onboarding' });
        }

        // Only upload user-created guest projects/memories if the user actually created any before signing in
        if (latestLocalProjectsRef.current.length > 0) {
          await seedUserProjectsIfEmpty(user.uid, latestLocalProjectsRef.current);
          if (!active) return;
        }

        if (latestMemoriesRef.current.length > 0) {
          const knownProjectIds = new Set(latestLocalProjectsRef.current.map((p) => p.id));
          await seedUserMemoriesIfEmpty(user.uid, latestMemoriesRef.current, knownProjectIds);
          if (!active) return;
        }

        if (profile.activeSectionId) {
          setActiveSectionId(profile.activeSectionId);
        }

        unsubWorkspace = subscribeUserWorkspace(
          user.uid,
          (remoteProjects) => {
            if (!active) return;

            if (remoteProjects.length === 0) {
              setProjects([]);
              setActiveProjectId('');
              setCloudSyncing(false);
              return;
            }

            let nextProjects = remoteProjects;
            const overlay = streamingMsgOverlayRef.current;
            if (isStreamingRef.current && overlay) {
              nextProjects = remoteProjects.map((p) => {
                if (p.id !== overlay.projectId) return p;
                const existingThread = p.threads[overlay.sectionId] || [];
                const withoutOverlay = existingThread.filter(
                  (m) => m.id !== overlay.userMsg.id && m.id !== overlay.modelMsg.id
                );
                return {
                  ...p,
                  threads: {
                    ...p.threads,
                    [overlay.sectionId]: [
                      ...withoutOverlay,
                      overlay.userMsg,
                      overlay.modelMsg,
                    ],
                  },
                };
              });
            }

            setProjects(nextProjects);
            setActiveProjectId((currId) => {
              if (nextProjects.some((p) => p.id === currId)) return currId;
              if (
                profile.activeProjectId &&
                nextProjects.some((p) => p.id === profile.activeProjectId)
              ) {
                return profile.activeProjectId;
              }
              return nextProjects[0]?.id || '';
            });
            setCloudSyncing(false);
          },
          (err) => {
            if (active) setFirestoreFatalError(err);
          }
        );

        unsubMemories = subscribeUserMemories(
          user.uid,
          (remoteMemories) => {
            if (!active) return;
            setMemories(remoteMemories);
          },
          (err) => {
            if (active) setFirestoreFatalError(err);
          }
        );

        unsubCustomComponents = subscribeUserCustomComponents(
          user.uid,
          (remoteCustom) => {
            if (!active) return;
            setCustomComponents(remoteCustom);
            saveCustomComponentsLocal(remoteCustom);
          },
          (err) => {
            if (active) setFirestoreFatalError(err);
          }
        );

        unsubInventory = subscribeUserInventory(
          user.uid,
          (remoteInv) => {
            if (!active) return;
            setInventory(remoteInv);
          },
          (err) => {
            if (active) setFirestoreFatalError(err);
          }
        );

        unsubAllocations = subscribeUserAllocations(
          user.uid,
          (remoteAlloc) => {
            if (!active) return;
            setAllocations(remoteAlloc);
          },
          (err) => {
            if (active) setFirestoreFatalError(err);
          }
        );

        unsubInventoryEvents = subscribeUserInventoryEvents(
          user.uid,
          (remoteEvents) => {
            if (!active) return;
            setInventoryEvents(remoteEvents);
          },
          (err) => {
            if (active) setFirestoreFatalError(err);
          }
        );
      } catch (err) {
        if (active) {
          setCloudSyncing(false);
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    })();

    return () => {
      active = false;
      if (unsubWorkspace) unsubWorkspace();
      if (unsubMemories) unsubMemories();
      if (unsubCustomComponents) unsubCustomComponents();
      if (unsubInventory) unsubInventory();
      if (unsubAllocations) unsubAllocations();
      if (unsubInventoryEvents) unsubInventoryEvents();
    };
  }, [authReady, user]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  // Subscribe to the active project's BOM items in Firestore and auto-generate initial BOM if empty
  useEffect(() => {
    if (!authReady || !user?.emailVerified || !activeProject?.id) return;
    let active = true;
    const projSnapshot = activeProject;
    const unsubBom = subscribeProjectBomItems(
      user.uid,
      projSnapshot.id,
      (remoteBom) => {
        if (!active) return;
        if (remoteBom.length > 0) {
          bomAutoSeededRef.current.add(projSnapshot.id);
          setBomByProject((prev) => ({
            ...prev,
            [projSnapshot.id]: remoteBom,
          }));
          return;
        }
        if (!bomAutoSeededRef.current.has(projSnapshot.id)) {
          bomAutoSeededRef.current.add(projSnapshot.id);
          const seededBom = generateDeterministicProjectBom(
            projSnapshot,
            customComponents,
            virtualLabs[projSnapshot.id]
          );
          setBomByProject((prev) => ({
            ...prev,
            [projSnapshot.id]: seededBom,
          }));
          void trackCloudWrite(
            fsSaveProjectBomItems(user.uid, projSnapshot.id, seededBom)
          ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
        } else {
          setBomByProject((prev) => ({
            ...prev,
            [projSnapshot.id]: [],
          }));
        }
      },
      (err) => {
        if (active) setFirestoreFatalError(err);
      }
    );
    return () => {
      active = false;
      unsubBom();
    };
  }, [authReady, user, activeProject?.id]);

  const activeProjectBomItems = useMemo(
    () => (activeProject ? bomByProject[activeProject.id] || [] : []),
    [activeProject, bomByProject]
  );

  const activeSection = useMemo(
    () => getSectionById(activeSectionId),
    [activeSectionId]
  );

  const activeThread = useMemo(
    () => (activeProject ? activeProject.threads[activeSectionId] || [] : []),
    [activeProject, activeSectionId]
  );

  const staleInfo = useMemo(
    () =>
      activeProject
        ? computeSectionStaleInfo(activeProject, activeSectionId)
        : { isStale: false, reasons: [], lastSeenArtifactVersions: {} },
    [activeProject, activeSectionId]
  );

  const crossSectionContext = useMemo(
    () =>
      activeProject
        ? buildCrossSectionContext(activeProject, activeSectionId)
        : { feeds: [], promptBlock: '' },
    [activeProject, activeSectionId]
  );

  const relevantMemories = useMemo(
    () => rankRelevantMemories(memories, activeProject?.id || '', activeSectionId, '', 8),
    [memories, activeProject?.id, activeSectionId]
  );

  const relevantPinnedArtifacts = useMemo(() => {
    if (!activeProject) return [];
    if (activeSection.readsArtifactsFrom.length === 0) {
      return activeProject.pinnedArtifacts;
    }
    return activeProject.pinnedArtifacts.filter(
      (a) =>
        activeSection.readsArtifactsFrom.includes(a.sourceSection) ||
        a.sourceSection === activeSectionId
    );
  }, [activeProject, activeSection, activeSectionId]);

  const activeLabKey = activeProject?.id || 'global-lab';
  const activeLabState: VirtualLabWorkspaceState = useMemo(() => {
    if (virtualLabs[activeLabKey]) return virtualLabs[activeLabKey];
    if (activeProject) {
      return parseCircuitFromMarkdownArtifacts(
        activeProject.context,
        activeProject.pinnedArtifacts
      ).labState;
    }
    const preset = VIRTUAL_LAB_PRESETS[0];
    return JSON.parse(JSON.stringify(preset.state)) as VirtualLabWorkspaceState;
  }, [virtualLabs, activeLabKey, activeProject]);

  useEffect(() => {
    try {
      localStorage.setItem(VIRTUAL_LABS_STORAGE_KEY, JSON.stringify(virtualLabs));
    } catch {
      // Ignore quota errors
    }
  }, [virtualLabs]);

  const handleChangeLabState = useCallback(
    (next: VirtualLabWorkspaceState) => {
      setVirtualLabs((prev) => ({
        ...prev,
        [activeLabKey]: next,
      }));
    },
    [activeLabKey]
  );

  const handleSaveCustomComponent = useCallback(
    (record: CustomComponentRecord) => {
      setCustomComponents((prev) => {
        const next = [record, ...prev.filter((item) => item.id !== record.id)].slice(0, 200);
        saveCustomComponentsLocal(next);
        return next;
      });
      if (user?.emailVerified) {
        void trackCloudWrite(fsUpsertCustomComponent(user.uid, record)).catch((err) =>
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    },
    [trackCloudWrite, user]
  );

  const handleDeleteCustomComponent = useCallback(
    (id: string) => {
      setCustomComponents((prev) => {
        const next = prev.filter((item) => item.id !== id);
        saveCustomComponentsLocal(next);
        return next;
      });
      if (user?.emailVerified) {
        void trackCloudWrite(fsDeleteCustomComponent(user.uid, id)).catch((err) =>
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    },
    [trackCloudWrite, user]
  );

  const handleMergeVisionComponentIntoVirtualLab = useCallback(
    (componentType: VirtualComponentType, label: string, customSpec?: PlacedComponentCustomSpec) => {
      const def = getPlacedComponentDef({
        id: 'preview',
        type: componentType,
        label,
        x: 0,
        y: 0,
        customSpec: componentType === 'custom-module' ? customSpec : undefined,
      });
      const count = activeLabState.components.length;
      const col = count % 3;
      const row = Math.floor(count / 3);
      let x = 60 + col * 240;
      let y = 70 + row * 180;
      while (
        activeLabState.components.some(
          (c) => Math.abs(c.x - x) < 110 && Math.abs(c.y - y) < 85
        )
      ) {
        x += 45;
        y += 45;
      }
      const newComp: PlacedComponent = {
        id: `vis-${Date.now().toString(36)}-${count}`,
        type: componentType,
        label: label || def.shortLabel,
        x,
        y,
        color: componentType === 'led' ? '#ef4444' : undefined,
        sensorValue: def.hasSlider?.defaultValue,
        secondaryValue: def.hasSecondarySlider?.defaultValue,
        customSpec: componentType === 'custom-module' ? customSpec : undefined,
      };
      handleChangeLabState({
        ...activeLabState,
        components: [...activeLabState.components, newComp],
      });
    },
    [activeLabState, handleChangeLabState]
  );

  useEffect(() => {
    try {
      localStorage.setItem(VISION_CART_STORAGE_KEY, JSON.stringify(visionCartByProject));
    } catch {
      // Strip thumbnails cleanly on storage quota pressure
      try {
        const compact: Record<string, ScannedCartItem[]> = {};
        for (const [k, list] of Object.entries(visionCartByProject)) {
          compact[k] = list.map(({ thumbnailDataUrl: _drop, ...rest }) => rest);
        }
        localStorage.setItem(VISION_CART_STORAGE_KEY, JSON.stringify(compact));
      } catch {
        // Ignore storage failure
      }
    }
  }, [visionCartByProject]);

  const activeVisionCart = useMemo(() => {
    const candidate = visionCartByProject[activeLabKey] ?? visionCartByProject['global-lab'];
    return Array.isArray(candidate) ? candidate : [];
  }, [visionCartByProject, activeLabKey]);

  const handleSetActiveVisionCart = useCallback(
    (updater: React.SetStateAction<ScannedCartItem[]>) => {
      setVisionCartByProject((prev) => {
        const rawCurrent = prev[activeLabKey] ?? prev['global-lab'];
        const current = Array.isArray(rawCurrent) ? rawCurrent : [];
        const nextList = typeof updater === 'function' ? updater(current) : updater;
        return {
          ...prev,
          [activeLabKey]: normalizeScannedCartList(nextList),
        };
      });
    },
    [activeLabKey]
  );

  const handleSaveVisionCartToProject = useCallback(
    (cart: ScannedCartItem[]) => {
      if (cart.length === 0) return;
      const nowIso = new Date().toISOString();
      const targetProj =
        activeProject ??
        createBlankProject({
          name: 'Scanned Hardware Kit',
          goal: 'Robotics project built from physical components scanned in AI Vision.',
          targetBoards: cart.find((c) => c.category === 'Microcontroller')?.name || 'Arduino UNO R3',
          powerSourceAndRails: '5V USB / External supply',
          sensorsAndActuators: cart.map((c) => `${c.name} x${c.quantity}`).join(', '),
          constraints: 'Use verified scanned hardware inventory',
          experienceLevel: userPreferences.defaultDifficulty || 'Beginner',
          toolchain: 'Arduino IDE / Virtual Lab',
        });

      const bomMarkdown = buildCartBomMarkdown(cart, targetProj.context.name);
      const existingPin = targetProj.pinnedArtifacts.find(
        (a) => a.title === 'Scanned Hardware Cart (BOM)' && a.kind === 'bom'
      );

      if (!activeProject) {
        const artifact: PinnedArtifact = {
          id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: 'Scanned Hardware Cart (BOM)',
          kind: 'bom',
          sourceSection: 'components-bom',
          content: bomMarkdown,
          version: 1,
          updatedAt: nowIso,
          changeSummary: `Saved ${cart.length} scanned component entries`,
        };
        const projWithPin: Project = {
          ...targetProj,
          pinnedArtifacts: [artifact],
        };
        setProjects((prev) => [projWithPin, ...prev]);
        setActiveProjectId(projWithPin.id);
        setVisionCartByProject((prev) => ({
          ...prev,
          [projWithPin.id]: cart,
        }));
        if (user?.emailVerified) {
          void trackCloudWrite(
            fsCreateProject(user.uid, projWithPin).then(() =>
              updateUserActiveSelection(user.uid, projWithPin.id, activeSectionId)
            )
          ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
        }
        return;
      }

      if (existingPin) {
        const updatedPin: PinnedArtifact = {
          ...existingPin,
          content: bomMarkdown,
          version: existingPin.version + 1,
          updatedAt: nowIso,
          changeSummary: `Updated scanned cart (${cart.length} items)`,
        };
        const updatedPins = targetProj.pinnedArtifacts.map((p) =>
          p.id === existingPin.id ? updatedPin : p
        );
        const nextSeen = snapshotArtifactVersions(updatedPins);
        setProjects((prev) =>
          prev.map((p) =>
            p.id === targetProj.id
              ? { ...p, updatedAt: nowIso, pinnedArtifacts: updatedPins }
              : p
          )
        );
        if (user?.emailVerified) {
          void trackCloudWrite(
            fsUpdatePinnedArtifact(
              user.uid,
              targetProj.id,
              updatedPin,
              'components-bom',
              nextSeen,
              targetProj.customSectionPrompts['components-bom'] || ''
            )
          ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
        }
      } else {
        const newArtifact: PinnedArtifact = {
          id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: 'Scanned Hardware Cart (BOM)',
          kind: 'bom',
          sourceSection: 'components-bom',
          content: bomMarkdown,
          version: 1,
          updatedAt: nowIso,
          changeSummary: `Saved ${cart.length} scanned component entries`,
        };
        const updatedPins = [...targetProj.pinnedArtifacts, newArtifact];
        const nextSeen = snapshotArtifactVersions(updatedPins);
        setProjects((prev) =>
          prev.map((p) =>
            p.id === targetProj.id
              ? { ...p, updatedAt: nowIso, pinnedArtifacts: updatedPins }
              : p
          )
        );
        if (user?.emailVerified) {
          void trackCloudWrite(
            fsCreatePinnedArtifact(
              user.uid,
              targetProj.id,
              newArtifact,
              nextSeen,
              targetProj.customSectionPrompts['components-bom'] || ''
            )
          ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
        }
      }
    },
    [activeProject, activeSectionId, trackCloudWrite, user, userPreferences.defaultDifficulty]
  );

  const handleSaveGeneratedVisionProject = useCallback(
    (genProject: GeneratedScannedProject, cart: ScannedCartItem[]) => {
      const nowIso = new Date().toISOString();
      const mcu = genProject.labState.components.find(
        (c) => getPlacedComponentDef(c).category === 'mcu'
      );
      const ctx: ProjectContext = {
        name: genProject.overview.name,
        goal: genProject.overview.description,
        targetBoards: mcu?.label || 'Arduino UNO R3',
        powerSourceAndRails: '5V USB / Regulated Supply',
        sensorsAndActuators: cart.map((c) => `${c.name} x${c.quantity}`).join(', '),
        constraints: `Generated from AI Vision Scan-to-Build (${genProject.overview.difficulty})`,
        experienceLevel: genProject.overview.difficulty,
        toolchain: 'Arduino IDE / Virtual Lab',
      };
      const baseProj = createBlankProject(ctx);
      const wiringMd = [
        `# Pin-to-Pin Wiring Table — ${genProject.overview.name}`,
        '',
        '| From | Pin | To | Pin | Wire | Purpose |',
        '|---|---|---|---|---|---|',
        ...genProject.wiringTable.map(
          (r) => `| ${r.fromDevice} | ${r.fromPin} | ${r.toDevice} | ${r.toPin} | ${r.wireColorName} | ${r.note} |`
        ),
      ].join('\n');

      const pins: PinnedArtifact[] = [
        {
          id: `pin-bom-${Date.now().toString(36)}`,
          title: 'Scanned Hardware Cart (BOM)',
          kind: 'bom',
          sourceSection: 'components-bom',
          content: buildCartBomMarkdown(cart, genProject.overview.name),
          version: 1,
          updatedAt: nowIso,
        },
        {
          id: `pin-ckt-${Date.now().toString(36)}`,
          title: `${genProject.overview.name} Wiring Table`,
          kind: 'circuit',
          sourceSection: 'circuit-design',
          content: wiringMd.slice(0, 30_000),
          version: 1,
          updatedAt: nowIso,
        },
        {
          id: `pin-fw-${Date.now().toString(36)}`,
          title: genProject.arduinoCode.filename,
          kind: 'firmware',
          sourceSection: 'firmware',
          content: `\`\`\`cpp\n${genProject.arduinoCode.code}\n\`\`\``.slice(0, 30_000),
          version: 1,
          updatedAt: nowIso,
        },
      ];

      const fullProj: Project = {
        ...baseProj,
        pinnedArtifacts: pins,
      };

      setProjects((prev) => [fullProj, ...prev]);
      setActiveProjectId(fullProj.id);
      setVirtualLabs((prev) => ({
        ...prev,
        [fullProj.id]: JSON.parse(JSON.stringify(genProject.labState)) as VirtualLabWorkspaceState,
      }));
      setVisionCartByProject((prev) => ({
        ...prev,
        [fullProj.id]: cart,
      }));

      const initialBom = generateDeterministicProjectBom(
        fullProj,
        customComponents,
        genProject.labState
      );
      bomAutoSeededRef.current.add(fullProj.id);
      setBomByProject((prev) => ({
        ...prev,
        [fullProj.id]: initialBom,
      }));

      if (user?.emailVerified) {
        void trackCloudWrite(
          fsCreateProject(user.uid, fullProj).then(() =>
            Promise.all([
              updateUserActiveSelection(user.uid, fullProj.id, 'project-brief'),
              fsSaveProjectBomItems(user.uid, fullProj.id, initialBom),
            ])
          )
        ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
      }
    },
    [customComponents, trackCloudWrite, user]
  );

  const pinnedKicadArtifacts = useMemo(() => {
    if (!activeProject) return [];
    return activeProject.pinnedArtifacts.filter(
      (a) =>
        detectKicadArtifact({
          kind: a.kind,
          title: a.title,
          content: a.content,
        }) !== null
    );
  }, [activeProject]);

  const updateActiveProject = (updater: (proj: Project) => Project) => {
    if (!activeProject) return;
    const targetId = activeProject.id;
    setProjects((prev) =>
      prev.map((p) => (p.id === targetId ? updater(p) : p))
    );
  };

  const commitProjectSnapshot = useCallback(
    (
      projectBefore: Project,
      projectAfter: Project,
      trigger: SnapshotTrigger,
      label?: string
    ): ProjectSnapshot[] => {
      let nextSnapshots = projectAfter.snapshots || [];
      if (nextSnapshots.length === 0) {
        const baselineSnap = createSnapshotFromProject(
          projectBefore,
          'initial',
          `Initial baseline (${projectBefore.context.name})`,
          projectBefore.createdAt
        );
        nextSnapshots = prependSnapshot(nextSnapshots, baselineSnap);
        if (user?.emailVerified) {
          void trackCloudWrite(
            fsCreateProjectSnapshot(user.uid, projectBefore.id, baselineSnap)
          ).catch((err) =>
            setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
          );
        }
      }
      const nextSnap = createSnapshotFromProject(projectAfter, trigger, label);
      nextSnapshots = prependSnapshot(nextSnapshots, nextSnap);
      if (user?.emailVerified) {
        void trackCloudWrite(
          fsCreateProjectSnapshot(user.uid, projectAfter.id, nextSnap)
        ).catch((err) =>
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
        );
      }
      return nextSnapshots;
    },
    [trackCloudWrite, user]
  );

  const handleFilesAdded = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const { acceptedIndices, errors } = validateAttachmentBatch(
      pendingAttachments.length,
      files.map((f) => ({ name: f.name, size: f.size, type: f.type }))
    );

    if (errors.length > 0) {
      setAttachmentError(errors[0]);
    } else {
      setAttachmentError(null);
    }

    if (acceptedIndices.length === 0) return;

    try {
      const loaded = await Promise.all(
        acceptedIndices.map((idx) => readBrowserFileAsAttachment(files[idx]))
      );
      setPendingAttachments((prev) => [...prev, ...loaded].slice(0, 4));
    } catch (err) {
      setAttachmentError(err instanceof Error ? err.message : 'Unable to read attached file.');
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== attId));
    setAttachmentError(null);
  };

  const handleSaveMemory = (draft: AgentMemory, isCreateHint?: boolean) => {
    const result = mergeOrUpsertMemory(latestMemoriesRef.current, draft);
    setMemories(result.memories);
    const shouldCreate = isCreateHint ?? result.isCreate;
    if (user?.emailVerified) {
      void trackCloudWrite(fsUpsertMemory(user.uid, result.saved, shouldCreate)).catch((err) =>
        setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleDeleteMemory = (memoryId: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== memoryId));
    if (user?.emailVerified) {
      void trackCloudWrite(fsDeleteMemory(user.uid, memoryId)).catch((err) =>
        setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleAcknowledgeStale = () => {
    if (!activeProject) return;
    const nextSeen = snapshotArtifactVersions(activeProject.pinnedArtifacts);
    updateActiveProject((proj) => ({
      ...proj,
      sectionSeenVersions: {
        ...proj.sectionSeenVersions,
        [activeSectionId]: nextSeen,
      },
    }));
    if (user?.emailVerified) {
      void trackCloudWrite(
        fsSaveSectionState(
          user.uid,
          activeProject.id,
          activeSectionId,
          activeProject.customSectionPrompts[activeSectionId] || '',
          nextSeen
        )
      ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
    }
  };

  const handleCreateProject = (context: ProjectContext): Project => {
    const newProj = createBlankProject(context);
    const initialBom = generateDeterministicProjectBom(newProj, customComponents);
    bomAutoSeededRef.current.add(newProj.id);
    setProjects((prev) => [newProj, ...prev]);
    setBomByProject((prev) => ({ ...prev, [newProj.id]: initialBom }));
    setActiveProjectId(newProj.id);
    setActiveSectionId('project-brief');
    setWorkspaceMode('chat');
    if (user?.emailVerified) {
      void trackCloudWrite(
        fsCreateProject(user.uid, newProj).then(() =>
          Promise.all([
            updateUserActiveSelection(user.uid, newProj.id, 'project-brief'),
            fsSaveProjectBomItems(user.uid, newProj.id, initialBom),
          ])
        )
      ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
    }
    return newProj;
  };

  // ==================== Smart Component Inventory & BOM Handlers ====================
  const handleUpsertInventoryItem = useCallback(
    async (item: InventoryRecord, event?: Partial<InventoryEventRecord>) => {
      setInventory((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
      const fullEvent: InventoryEventRecord | null = event
        ? {
            id: event.id || `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            eventType: event.eventType || 'adjust',
            inventoryItemId: event.inventoryItemId || item.id,
            projectId: event.projectId || '',
            projectName: event.projectName || '',
            componentName: event.componentName || item.name,
            modelNumber: event.modelNumber || item.modelNumber,
            quantityDelta: event.quantityDelta ?? 0,
            unitPricePkr: event.unitPricePkr ?? item.estimatedPricePkr,
            totalCostPkr: event.totalCostPkr ?? 0,
            supplier: event.supplier || '',
            note: event.note || '',
            createdAt: event.createdAt || new Date().toISOString(),
          }
        : null;
      if (fullEvent) {
        setInventoryEvents((prev) => [fullEvent, ...prev].slice(0, 150));
      }
      if (user?.emailVerified) {
        await trackCloudWrite(
          Promise.all([
            fsUpsertInventoryItem(user.uid, item),
            fullEvent ? fsLogInventoryEvent(user.uid, fullEvent) : Promise.resolve(),
          ])
        ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
      }
    },
    [trackCloudWrite, user]
  );

  const handleDeleteInventoryItem = useCallback(
    async (item: InventoryRecord) => {
      const nowIso = new Date().toISOString();
      setInventory((prev) => prev.filter((i) => i.id !== item.id));
      const evt: InventoryEventRecord = {
        id: `rem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'remove',
        inventoryItemId: item.id,
        projectId: '',
        projectName: '',
        componentName: item.name,
        modelNumber: item.modelNumber,
        quantityDelta: -item.totalQuantity,
        unitPricePkr: item.estimatedPricePkr,
        totalCostPkr: 0,
        supplier: '',
        note: 'Deleted from inventory',
        createdAt: nowIso,
      };
      setInventoryEvents((prev) => [evt, ...prev].slice(0, 150));
      if (user?.emailVerified) {
        await trackCloudWrite(
          Promise.all([
            fsDeleteInventoryItem(user.uid, item.id),
            fsLogInventoryEvent(user.uid, evt),
          ])
        ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
      }
    },
    [trackCloudWrite, user]
  );

  const handleAddCartItemToInventory = useCallback(
    (cartItem: ScannedCartItem, source: 'scan' | 'manual') => {
      const draft = inventoryRecordFromCartItem(cartItem);
      const existing = inventory.find(
        (r) =>
          r.id === draft.id ||
          (draft.componentKey !== 'custom' && r.componentKey === draft.componentKey)
      );
      const nowIso = new Date().toISOString();
      const addedQty = Math.max(1, Math.floor(cartItem.quantity || 1));
      const nextItem: InventoryRecord = existing
        ? {
            ...existing,
            totalQuantity: existing.totalQuantity + addedQty,
            updatedAt: nowIso,
            notes: draft.notes || existing.notes,
          }
        : draft;

      void handleUpsertInventoryItem(nextItem, {
        eventType: source === 'scan' ? 'scan' : 'add',
        inventoryItemId: nextItem.id,
        projectId: activeProject?.id || '',
        projectName: activeProject?.context.name || '',
        componentName: nextItem.name,
        modelNumber: nextItem.modelNumber,
        quantityDelta: addedQty,
        unitPricePkr: nextItem.estimatedPricePkr,
        totalCostPkr: 0,
        supplier: source === 'scan' ? 'AI Vision Camera Scan' : 'AI Vision Catalog Add',
        note: `Synced ${nextItem.name} ×${addedQty} from AI Vision`,
        createdAt: nowIso,
      });
    },
    [activeProject, handleUpsertInventoryItem, inventory]
  );

  const handleSaveBomItems = useCallback(
    async (projectId: string, items: ProjectBomRecord[]) => {
      bomAutoSeededRef.current.add(projectId);
      setBomByProject((prev) => ({ ...prev, [projectId]: items }));
      if (user?.emailVerified) {
        await trackCloudWrite(fsSaveProjectBomItems(user.uid, projectId, items)).catch((err) =>
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    },
    [trackCloudWrite, user]
  );

  const handleUpsertBomItem = useCallback(
    async (projectId: string, item: ProjectBomRecord) => {
      setBomByProject((prev) => {
        const current = prev[projectId] || [];
        const exists = current.some((b) => b.id === item.id);
        return {
          ...prev,
          [projectId]: exists
            ? current.map((b) => (b.id === item.id ? item : b))
            : [...current, item],
        };
      });
      if (user?.emailVerified) {
        await trackCloudWrite(fsUpsertProjectBomItem(user.uid, projectId, item)).catch((err) =>
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    },
    [trackCloudWrite, user]
  );

  const handleDeleteBomItem = useCallback(
    async (projectId: string, bomItemId: string) => {
      setBomByProject((prev) => ({
        ...prev,
        [projectId]: (prev[projectId] || []).filter((b) => b.id !== bomItemId),
      }));
      if (user?.emailVerified) {
        await trackCloudWrite(fsDeleteProjectBomItem(user.uid, projectId, bomItemId)).catch(
          (err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    },
    [trackCloudWrite, user]
  );

  const handleLogInventoryEvent = useCallback(
    async (event: InventoryEventRecord) => {
      setInventoryEvents((prev) => [event, ...prev].slice(0, 150));
      if (user?.emailVerified) {
        await trackCloudWrite(fsLogInventoryEvent(user.uid, event)).catch((err) =>
          setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    },
    [trackCloudWrite, user]
  );

  const handleAllocateProjectStock = useCallback(
    async (projectId: string, allocationsToWrite: InventoryAllocation[], note?: string) => {
      if (allocationsToWrite.length === 0) return;
      const nowIso = new Date().toISOString();
      setAllocations((prev) => {
        const byId = new Map(prev.map((a) => [a.id, a]));
        for (const a of allocationsToWrite) {
          byId.set(a.id, a);
        }
        return Array.from(byId.values());
      });
      const projName = projects.find((p) => p.id === projectId)?.context.name || projectId;
      const evt: InventoryEventRecord = {
        id: `alloc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'allocate',
        inventoryItemId: allocationsToWrite[0]?.inventoryItemId || '',
        projectId,
        projectName: projName,
        componentName:
          allocationsToWrite.length === 1
            ? allocationsToWrite[0].componentName
            : `${allocationsToWrite.length} BOM components`,
        modelNumber: '',
        quantityDelta: allocationsToWrite.reduce((sum, a) => sum + a.quantityAllocated, 0),
        unitPricePkr: 0,
        totalCostPkr: 0,
        supplier: '',
        note: note || `Allocated stock for ${projName}`,
        createdAt: nowIso,
      };
      setInventoryEvents((prev) => [evt, ...prev].slice(0, 150));

      if (user?.emailVerified) {
        await trackCloudWrite(
          Promise.all([
            fsAllocateInventoryForProject(user.uid, allocationsToWrite),
            fsLogInventoryEvent(user.uid, evt),
          ])
        ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
      }
    },
    [projects, trackCloudWrite, user]
  );

  const handleReleaseProjectStock = useCallback(
    async (projectId: string, note?: string) => {
      const nowIso = new Date().toISOString();
      const releasedTotal = allocations
        .filter((a) => a.projectId === projectId && a.status === 'allocated')
        .reduce((sum, a) => sum + a.quantityAllocated, 0);
      setAllocations((prev) =>
        prev.map((a) =>
          a.projectId === projectId && a.status === 'allocated'
            ? { ...a, quantityAllocated: 0, status: 'released', updatedAt: nowIso }
            : a
        )
      );
      const projName = projects.find((p) => p.id === projectId)?.context.name || projectId;
      const evt: InventoryEventRecord = {
        id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'release',
        inventoryItemId: '',
        projectId,
        projectName: projName,
        componentName: `${projName} allocations`,
        modelNumber: '',
        quantityDelta: -releasedTotal,
        unitPricePkr: 0,
        totalCostPkr: 0,
        supplier: '',
        note: note || `Released reserved components back to inventory pool`,
        createdAt: nowIso,
      };
      setInventoryEvents((prev) => [evt, ...prev].slice(0, 150));
      if (user?.emailVerified) {
        await trackCloudWrite(
          Promise.all([
            fsReleaseProjectAllocations(user.uid, projectId),
            fsLogInventoryEvent(user.uid, evt),
          ])
        ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
      }
    },
    [allocations, projects, trackCloudWrite, user]
  );

  const handleSubstituteFromVirtualLab = useCallback(
    async (appliedSubs: AppliedSubstitutionRecord[]) => {
      if (!activeProject || appliedSubs.length === 0) return;
      const nowIso = new Date().toISOString();
      const currentBoms = bomByProject[activeProject.id] || [];
      let nextBoms = [...currentBoms];

      for (const sub of appliedSubs) {
        const idx = nextBoms.findIndex(
          (b) =>
            (sub.bomItemId && b.id === sub.bomItemId) ||
            b.name.toLowerCase().includes(sub.fromName.toLowerCase()) ||
            b.componentKey.toLowerCase() === sub.fromName.toLowerCase()
        );
        if (idx >= 0) {
          nextBoms[idx] = {
            ...nextBoms[idx],
            substitutedInventoryId: sub.toInventoryId,
            substitutedName: sub.toName,
            notes: `${nextBoms[idx].notes ? nextBoms[idx].notes + ' · ' : ''}Virtual Lab Auto-Repair swap -> ${sub.toName}`,
            updatedAt: nowIso,
          };
          await handleUpsertBomItem(activeProject.id, nextBoms[idx]);
        }

        await handleLogInventoryEvent({
          id: `vsub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          eventType: 'substitute',
          inventoryItemId: sub.toInventoryId,
          projectId: activeProject.id,
          projectName: activeProject.context.name,
          componentName: `${sub.fromName} -> ${sub.toName}`,
          modelNumber: '',
          quantityDelta: 0,
          unitPricePkr: 0,
          totalCostPkr: 0,
          supplier: 'AI Auto-Repair Approved Swap',
          note: sub.reason,
          createdAt: nowIso,
        });
      }

      const plan = buildAllocationPlan(nextBoms, inventory, allocations, activeProject.id);
      if (plan.allocationsToWrite.length > 0) {
        await handleAllocateProjectStock(
          activeProject.id,
          plan.allocationsToWrite,
          `Re-allocated stock after Auto-Repair component substitution`
        );
      }
    },
    [
      activeProject,
      allocations,
      bomByProject,
      handleAllocateProjectStock,
      handleLogInventoryEvent,
      handleUpsertBomItem,
      inventory,
    ]
  );

  const handleSaveBuildArtifactsToProject = useCallback(
    async (projectId: string, pkg: InventoryBuildPackage) => {
      const targetProj = projects.find((p) => p.id === projectId);
      if (!targetProj) return;
      const nowIso = new Date().toISOString();
      const wiringArtifact: PinnedArtifact = {
        id: `pin-inv-ckt-${Date.now().toString(36)}`,
        title: `${pkg.projectTitle} Wiring Table`,
        sourceSection: 'circuit-design',
        kind: 'circuit',
        content: pkg.pinMapMarkdown.slice(0, 30_000),
        version: 1,
        updatedAt: nowIso,
        changeSummary: 'Generated from verified hardware inventory',
      };
      const fwArtifact: PinnedArtifact = {
        id: `pin-inv-fw-${Date.now().toString(36)}`,
        title: pkg.firmwareFilename,
        sourceSection: 'firmware',
        kind: 'firmware',
        content: `\`\`\`cpp\n${pkg.firmwareCode}\n\`\`\``.slice(0, 30_000),
        version: 1,
        updatedAt: nowIso,
        changeSummary: 'Generated from verified hardware inventory',
      };

      const updatedPins = [...targetProj.pinnedArtifacts, wiringArtifact, fwArtifact];
      const nextSeen = snapshotArtifactVersions(updatedPins);

      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId ? { ...p, updatedAt: nowIso, pinnedArtifacts: updatedPins } : p
        )
      );

      if (user?.emailVerified) {
        await trackCloudWrite(
          Promise.all([
            fsCreatePinnedArtifact(
              user.uid,
              projectId,
              wiringArtifact,
              nextSeen,
              targetProj.customSectionPrompts['circuit-design'] || ''
            ),
            fsCreatePinnedArtifact(
              user.uid,
              projectId,
              fwArtifact,
              nextSeen,
              targetProj.customSectionPrompts['firmware'] || ''
            ),
          ])
        ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
      }
    },
    [projects, trackCloudWrite, user]
  );

  const handleStartProjectFromIntelligence = async (
    feasibility: InventoryProjectFeasibility
  ) => {
    const created = handleCreateProject(feasibility.projectContext);
    const nowIso = new Date().toISOString();
    const seededBom: ProjectBomRecord[] = feasibility.bomSeeds.map((seed, idx) => ({
      ...seed,
      id: `${created.id}-bom-${idx + 1}-${seed.componentKey}`,
      projectId: created.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
    await handleSaveBomItems(created.id, seededBom);
    if (feasibility.virtualLabPresetId) {
      const preset = VIRTUAL_LAB_PRESETS.find((p) => p.id === feasibility.virtualLabPresetId);
      if (preset) {
        setVirtualLabs((prev) => ({
          ...prev,
          [created.id]: JSON.parse(JSON.stringify(preset.state)) as VirtualLabWorkspaceState,
        }));
      }
    }
  };

  const handleUpdateContext = (context: ProjectContext) => {
    if (!activeProject) return;
    const targetId = activeProject.id;
    const updatedBase: Project = {
      ...activeProject,
      updatedAt: new Date().toISOString(),
      context,
    };
    const nextSnapshots = commitProjectSnapshot(
      activeProject,
      updatedBase,
      'context-edit',
      `Context updated: ${context.targetBoards || context.name}`
    );
    updateActiveProject((proj) => ({
      ...proj,
      updatedAt: updatedBase.updatedAt,
      context,
      snapshots: nextSnapshots,
    }));
    if (user?.emailVerified) {
      void trackCloudWrite(fsUpdateProjectContext(user.uid, targetId, context)).catch((err) =>
        setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handlePinNew = (data: {
    title: string;
    kind: PinnedArtifact['kind'];
    content: string;
  }) => {
    if (!activeProject) return;
    const nowIso = new Date().toISOString();
    const newArtifact: PinnedArtifact = {
      id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: data.title,
      kind: data.kind,
      sourceSection: activeSectionId,
      content: data.content,
      version: 1,
      updatedAt: nowIso,
    };
    const updatedPins = [...activeProject.pinnedArtifacts, newArtifact];
    const nextSeen = snapshotArtifactVersions(updatedPins);
    const updatedBase: Project = {
      ...activeProject,
      updatedAt: nowIso,
      pinnedArtifacts: updatedPins,
    };
    const nextSnapshots = commitProjectSnapshot(
      activeProject,
      updatedBase,
      'pin-create',
      `Pinned ${data.title} (${data.kind})`
    );
    updateActiveProject((proj) => ({
      ...proj,
      updatedAt: nowIso,
      pinnedArtifacts: updatedPins,
      snapshots: nextSnapshots,
      sectionSeenVersions: {
        ...proj.sectionSeenVersions,
        [activeSectionId]: nextSeen,
      },
    }));
    if (user?.emailVerified) {
      void trackCloudWrite(
        fsCreatePinnedArtifact(
          user.uid,
          activeProject.id,
          newArtifact,
          nextSeen,
          activeProject.customSectionPrompts[activeSectionId] || ''
        )
      ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
    }
  };

  const handleUpdatePinnedArtifact = (
    artifactId: string,
    updates: { title: string; content: string; changeSummary: string }
  ) => {
    if (!activeProject) return;
    const nowIso = new Date().toISOString();
    let updatedArtifact: PinnedArtifact | undefined;
    const updatedPins = activeProject.pinnedArtifacts.map((p) => {
      if (p.id !== artifactId) return p;
      updatedArtifact = {
        ...p,
        title: updates.title,
        content: updates.content,
        changeSummary: updates.changeSummary,
        version: p.version + 1,
        updatedAt: nowIso,
      };
      return updatedArtifact;
    });
    const nextSeen = snapshotArtifactVersions(updatedPins);
    const updatedBase: Project = {
      ...activeProject,
      updatedAt: nowIso,
      pinnedArtifacts: updatedPins,
    };
    const nextSnapshots = commitProjectSnapshot(
      activeProject,
      updatedBase,
      'pin-update',
      `Updated ${updates.title}${updatedArtifact ? ` (v${updatedArtifact.version})` : ''}`
    );
    updateActiveProject((proj) => ({
      ...proj,
      updatedAt: nowIso,
      pinnedArtifacts: updatedPins,
      snapshots: nextSnapshots,
      sectionSeenVersions: {
        ...proj.sectionSeenVersions,
        [activeSectionId]: nextSeen,
      },
    }));
    if (user?.emailVerified && updatedArtifact) {
      void trackCloudWrite(
        fsUpdatePinnedArtifact(
          user.uid,
          activeProject.id,
          updatedArtifact,
          activeSectionId,
          nextSeen,
          activeProject.customSectionPrompts[activeSectionId] || ''
        )
      ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
    }
  };

  const handleDeletePinnedArtifact = (artifactId: string) => {
    if (!activeProject) return;
    const targetProjId = activeProject.id;
    const removed = activeProject.pinnedArtifacts.find((p) => p.id === artifactId);
    const updatedPins = activeProject.pinnedArtifacts.filter((p) => p.id !== artifactId);
    const updatedBase: Project = {
      ...activeProject,
      updatedAt: new Date().toISOString(),
      pinnedArtifacts: updatedPins,
    };
    const nextSnapshots = commitProjectSnapshot(
      activeProject,
      updatedBase,
      'pin-delete',
      `Unpinned ${removed?.title || 'artifact'}`
    );
    updateActiveProject((proj) => ({
      ...proj,
      updatedAt: updatedBase.updatedAt,
      pinnedArtifacts: updatedPins,
      snapshots: nextSnapshots,
    }));
    if (user?.emailVerified) {
      void trackCloudWrite(fsDeletePinnedArtifact(user.uid, targetProjId, artifactId)).catch((err) =>
        setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleCreateManualCheckpoint = (label: string) => {
    if (!activeProject) return;
    const nextSnapshots = commitProjectSnapshot(
      activeProject,
      activeProject,
      'context-edit',
      label
    );
    updateActiveProject((proj) => ({
      ...proj,
      snapshots: nextSnapshots,
    }));
  };

  const handleRevertSnapshot = (snapshot: ProjectSnapshot) => {
    if (!activeProject) return;
    const plan = applySnapshotRevert(activeProject, snapshot);
    updateActiveProject(() => plan.updatedProject);
    if (user?.emailVerified) {
      void trackCloudWrite(
        fsRevertProjectFromSnapshot(user.uid, activeProject.id, plan)
      ).catch((err) =>
        setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleSaveCustomPrompt = (sectionId: SectionId, customPrompt: string | null) => {
    if (!activeProject) return;
    const targetProjId = activeProject.id;
    const seenForSection = activeProject.sectionSeenVersions[sectionId] || {};
    updateActiveProject((proj) => {
      const next = { ...proj.customSectionPrompts };
      if (customPrompt === null) {
        delete next[sectionId];
      } else {
        next[sectionId] = customPrompt;
      }
      return {
        ...proj,
        updatedAt: new Date().toISOString(),
        customSectionPrompts: next,
      };
    });
    if (user?.emailVerified) {
      void trackCloudWrite(
        fsSaveSectionState(
          user.uid,
          targetProjId,
          sectionId,
          customPrompt || '',
          seenForSection
        )
      ).catch((err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err))));
    }
  };

  const handleClearThread = () => {
    if (!activeProject || isStreaming) return;
    const targetProjId = activeProject.id;
    const messageIds = (activeProject.threads[activeSectionId] || []).map((m) => m.id);
    updateActiveProject((proj) => ({
      ...proj,
      threads: {
        ...proj.threads,
        [activeSectionId]: [],
      },
    }));
    if (user?.emailVerified && messageIds.length > 0) {
      void trackCloudWrite(fsClearSectionMessages(user.uid, targetProjId, messageIds)).catch(
        (err) => setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleTriggerPdfPrint = () => {
    setPrintSessionActive(true);
    setExportModalOpen(false);
    setTimeout(() => {
      window.print();
      setTimeout(() => setPrintSessionActive(false), 15000);
    }, 220);
  };

  const applyAgentAction = useCallback(
    (
      action: AgentWorkspaceAction,
      actionProjectRef: { current: Project | undefined },
      pendingProjectCreateRef: { current: Promise<void> | null }
    ) => {
      const resolveFallbackLab = (proj?: Project): VirtualLabWorkspaceState => {
        if (proj) {
          return parseCircuitFromMarkdownArtifacts(proj.context, proj.pinnedArtifacts).labState;
        }
        const preset = VIRTUAL_LAB_PRESETS[0];
        return JSON.parse(JSON.stringify(preset.state)) as VirtualLabWorkspaceState;
      };

      switch (action.type) {
        case 'create_project': {
          const newProj = createBlankProject(action.context);
          actionProjectRef.current = newProj;
          setProjects((prev) => [newProj, ...prev]);
          setActiveProjectId(newProj.id);
          setActiveSectionId('project-brief');
          if (user?.emailVerified) {
            const p = trackCloudWrite(
              fsCreateProject(user.uid, newProj).then(() =>
                updateUserActiveSelection(user.uid, newProj.id, 'project-brief')
              )
            ).catch((err) => {
              setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)));
            });
            pendingProjectCreateRef.current = p;
          }
          break;
        }
        case 'update_project_context': {
          const targetProj = actionProjectRef.current;
          if (!targetProj) break;
          const nowIso = new Date().toISOString();
          const mergedContext: ProjectContext = {
            ...targetProj.context,
            ...action.patch,
          };
          const updatedBase: Project = {
            ...targetProj,
            updatedAt: nowIso,
            context: mergedContext,
          };
          const nextSnapshots = commitProjectSnapshot(
            targetProj,
            updatedBase,
            'context-edit',
            `Agent updated context: ${mergedContext.targetBoards || mergedContext.name}`
          );
          const nextProj: Project = {
            ...updatedBase,
            snapshots: nextSnapshots,
          };
          actionProjectRef.current = nextProj;
          setProjects((prev) => prev.map((p) => (p.id === nextProj.id ? nextProj : p)));
          if (user?.emailVerified) {
            const waitForCreate = pendingProjectCreateRef.current || Promise.resolve();
            void waitForCreate.then(() =>
              trackCloudWrite(fsUpdateProjectContext(user.uid, nextProj.id, mergedContext)).catch(
                (err) =>
                  setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
              )
            );
          }
          break;
        }
        case 'pin_artifact': {
          const targetProj = actionProjectRef.current;
          if (!targetProj) break;
          const nowIso = new Date().toISOString();
          const sourceSec = action.sourceSection || activeSectionId;
          const newArtifact: PinnedArtifact = {
            id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: action.title,
            kind: action.kind,
            sourceSection: sourceSec,
            content: action.content,
            version: 1,
            updatedAt: nowIso,
            changeSummary: 'Pinned autonomously by RoboMentor.Ai Agent',
          };
          const updatedPins = [...targetProj.pinnedArtifacts, newArtifact];
          const nextSeen = snapshotArtifactVersions(updatedPins);
          const updatedBase: Project = {
            ...targetProj,
            updatedAt: nowIso,
            pinnedArtifacts: updatedPins,
          };
          const nextSnapshots = commitProjectSnapshot(
            targetProj,
            updatedBase,
            'pin-create',
            `Agent pinned ${action.title} (${action.kind})`
          );
          const nextProj: Project = {
            ...updatedBase,
            snapshots: nextSnapshots,
            sectionSeenVersions: {
              ...targetProj.sectionSeenVersions,
              [sourceSec]: nextSeen,
            },
          };
          actionProjectRef.current = nextProj;
          setProjects((prev) => prev.map((p) => (p.id === nextProj.id ? nextProj : p)));
          if (user?.emailVerified) {
            const waitForCreate = pendingProjectCreateRef.current || Promise.resolve();
            void waitForCreate.then(() =>
              trackCloudWrite(
                fsCreatePinnedArtifact(
                  user.uid,
                  nextProj.id,
                  newArtifact,
                  nextSeen,
                  targetProj.customSectionPrompts[sourceSec] || ''
                )
              ).catch((err) =>
                setFirestoreFatalError(err instanceof Error ? err : new Error(String(err)))
              )
            );
          }
          break;
        }
        case 'load_virtual_lab_preset': {
          const found = VIRTUAL_LAB_PRESETS.find((p) => p.id === action.presetId);
          if (!found) break;
          const targetLabKey = actionProjectRef.current?.id || 'global-lab';
          const cloned = JSON.parse(JSON.stringify(found.state)) as VirtualLabWorkspaceState;
          setVirtualLabs((prev) => ({
            ...prev,
            [targetLabKey]: cloned,
          }));
          break;
        }
        case 'load_custom_virtual_lab': {
          const targetLabKey = actionProjectRef.current?.id || 'global-lab';
          const cloned = JSON.parse(JSON.stringify(action.state)) as VirtualLabWorkspaceState;
          setVirtualLabs((prev) => ({
            ...prev,
            [targetLabKey]: cloned,
          }));
          break;
        }
        case 'update_virtual_lab_code': {
          const targetLabKey = actionProjectRef.current?.id || 'global-lab';
          setVirtualLabs((prev) => {
            const base = prev[targetLabKey] || resolveFallbackLab(actionProjectRef.current);
            return {
              ...prev,
              [targetLabKey]: {
                ...base,
                code: action.code,
              },
            };
          });
          break;
        }
        case 'update_virtual_lab_sensor': {
          const targetLabKey = actionProjectRef.current?.id || 'global-lab';
          const lowerKey = action.sensorKey.toLowerCase();
          setVirtualLabs((prev) => {
            const base = prev[targetLabKey] || resolveFallbackLab(actionProjectRef.current);
            return {
              ...prev,
              [targetLabKey]: {
                ...base,
                components: base.components.map((c) => {
                  const matches =
                    c.id === action.sensorKey ||
                    c.type === action.sensorKey ||
                    c.type.toLowerCase().includes(lowerKey) ||
                    c.label.toLowerCase().includes(lowerKey);
                  return matches ? { ...c, sensorValue: action.value } : c;
                }),
              },
            };
          });
          break;
        }
        case 'auto_fix_virtual_lab_erc': {
          const targetLabKey = actionProjectRef.current?.id || 'global-lab';
          setVirtualLabs((prev) => {
            const base = prev[targetLabKey] || resolveFallbackLab(actionProjectRef.current);
            const fixed = applyVirtualLabAutoFixes(base);
            return {
              ...prev,
              [targetLabKey]: fixed.nextState,
            };
          });
          break;
        }
        case 'navigate_workspace': {
          if (action.workspaceMode) {
            setWorkspaceMode(action.workspaceMode);
          }
          if (action.sectionId) {
            setActiveSectionId(action.sectionId);
          }
          if (typeof action.catalogProjectId === 'number') {
            setSelectedCatalogProjectId(action.catalogProjectId);
            if (typeof window !== 'undefined') {
              window.location.hash = `catalog-project-${action.catalogProjectId}`;
            }
          }
          break;
        }
      }
    },
    [activeSectionId, commitProjectSnapshot, trackCloudWrite, user]
  );

  const sendMessage = async (
    promptOverride?: string,
    targetProjectOverride?: Project,
    targetSectionOverride?: SectionId
  ) => {
    const targetProject = targetProjectOverride ?? activeProject;
    if (!targetProject || isStreaming || copilotStreaming || aiInFlightRef.current) return;
    const targetSectionId = targetSectionOverride ?? activeSectionId;
    const targetSection = getSectionById(targetSectionId);
    const targetThread = targetProject.threads[targetSectionId] || [];
    const targetStaleInfo = computeSectionStaleInfo(targetProject, targetSectionId);

    const rawText = (promptOverride ?? inputText).trim();
    const attachmentsForTurn = promptOverride ? [] : [...pendingAttachments];
    if (!rawText && attachmentsForTurn.length === 0) return;

    const text =
      rawText ||
      `Review the attached ${attachmentsForTurn.length === 1 ? 'file' : 'files'} and provide specialist guidance for ${targetSection.name}.`;

    if (!promptOverride) {
      setInputText('');
      setPendingAttachments([]);
      setAttachmentError(null);
    }

    if (attachmentsForTurn.length > 0) {
      setSessionAttachmentContents((prev) => {
        const next = { ...prev };
        for (const att of attachmentsForTurn) {
          next[att.id] = { kind: att.kind, content: att.content };
        }
        return next;
      });
    }

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
      attachments:
        attachmentsForTurn.length > 0
          ? attachmentsForTurn.map(({ content: _, ...meta }) => meta)
          : undefined,
    };
    const modelMsgId = `msg-m-${Date.now() + 1}`;
    const modelPlaceholder: ChatMessage = {
      id: modelMsgId,
      role: 'model',
      content: '',
      timestamp: new Date().toISOString(),
    };

    const targetProjectId = targetProject.id;
    const seqBase = targetThread.length;

    const mergedSessionLookup: Record<string, StoredSessionFile> = {
      ...sessionAttachmentContents,
    };
    for (const att of attachmentsForTurn) {
      mergedSessionLookup[att.id] = { kind: att.kind, content: att.content };
    }

    const cleanThreadHistory = targetThread.filter(
      (m) => !m.isError && (m.content.trim().length > 0 || (m.attachments && m.attachments.length > 0))
    );
    const historyForApi = buildHistoryWithRetainedAttachments(
      [...cleanThreadHistory, userMsg],
      attachmentsForTurn,
      mergedSessionLookup
    );

    const currentMemories = latestMemoriesRef.current;
    let systemPrompt = assembleWorkspaceAgentPrompt({
      project: targetProject,
      sectionId: targetSectionId,
      workspaceMode,
      staleReasons: targetStaleInfo.reasons,
      memories: currentMemories,
      queryText: text,
      selectedCatalogProjectId,
      userPreferences,
      inventory,
      allocations,
      inventoryEvents,
      catalogProjects,
      customComponents,
    });

    // Inject cross-section uploaded text file contents so sibling sections can inspect files uploaded elsewhere in this project
    const activeThreadAttIds = new Set<string>();
    for (const m of [...targetThread, userMsg]) {
      for (const att of m.attachments || []) {
        activeThreadAttIds.add(att.id);
      }
    }
    const crossSectionFileBlocks: string[] = [];
    let crossFileBudget = 16000;
    for (const sec of SECTION_DEFINITIONS) {
      if (sec.id === targetSectionId) continue;
      for (const m of targetProject.threads[sec.id] || []) {
        for (const att of m.attachments || []) {
          if (activeThreadAttIds.has(att.id) || att.kind !== 'text') continue;
          const stored = mergedSessionLookup[att.id];
          if (!stored?.content) continue;
          const slice = stored.content.slice(0, Math.min(crossFileBudget, MAX_TEXT_ATTACHMENT_CHARS));
          if (!slice) continue;
          crossFileBudget -= slice.length;
          crossSectionFileBlocks.push(
            `--- SHARED FILE FROM ${sec.index}. ${sec.name}: ${att.name} ---\n${slice}\n--- END SHARED FILE ---`
          );
          if (crossFileBudget <= 400) break;
        }
        if (crossFileBudget <= 400) break;
      }
      if (crossFileBudget <= 400) break;
    }
    if (crossSectionFileBlocks.length > 0) {
      systemPrompt += `\n\n=== CROSS-SECTION UPLOADED FILES ===\n${crossSectionFileBlocks.join('\n\n')}`;
    }

    const sharedNotesForTurn = buildCrossSectionContext(targetProject, targetSectionId).feeds;

    streamingMsgOverlayRef.current = {
      projectId: targetProjectId,
      sectionId: targetSectionId,
      userMsg,
      modelMsg: modelPlaceholder,
    };

    setProjects((prev) =>
      prev.map((p) =>
        p.id === targetProjectId
          ? {
              ...p,
              updatedAt: new Date().toISOString(),
              threads: {
                ...p.threads,
                [targetSectionId]: [
                  ...(p.threads[targetSectionId] || []),
                  userMsg,
                  modelPlaceholder,
                ],
              },
            }
          : p
      )
    );

    aiInFlightRef.current = true;
    setIsStreaming(true);
    setStreamingMsgId(modelMsgId);
    const controller = new AbortController();
    abortRef.current = controller;

    setTimeout(() => scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);

    let accumulated = '';
    let finalModelMsg: ChatMessage = modelPlaceholder;
    let didSucceed = false;
    const recalledIdsForTurn = new Set<string>();
    const actionProjectRef: { current: Project | undefined } = { current: targetProject };
    const pendingProjectCreateRef: { current: Promise<void> | null } = { current: null };

    try {
      await streamMentorChat({
        systemPrompt,
        messages: historyForApi,
        attachments: attachmentsForTurn,
        crossSectionNotes: sharedNotesForTurn,
        projectId: targetProjectId,
        sectionId: targetSectionId,
        projectContext: targetProject.context,
        pinnedArtifacts: targetProject.pinnedArtifacts,
        memories: currentMemories,
        virtualLabState: activeLabState,
        inventory,
        allocations,
        inventoryEvents,
        customComponents,
        signal: controller.signal,
        onAgentStep: (step) => {
          setMessageSteps((prev) => {
            const list = prev[modelMsgId] || [];
            const idx = list.findIndex((s) => s.id === step.id);
            const nextList =
              idx >= 0
                ? list.map((s, i) => (i === idx ? step : s))
                : [...list, step];
            return { ...prev, [modelMsgId]: nextList };
          });
        },
        onAgentAction: (action) => {
          applyAgentAction(action, actionProjectRef, pendingProjectCreateRef);
        },
        onSavedMemory: (mem) => {
          handleSaveMemory(mem);
        },
        onRecalledMemoryIds: (ids) => {
          ids.forEach((id) => recalledIdsForTurn.add(id));
        },
        onText: (_chunk, nextAccumulated) => {
          accumulated = nextAccumulated;
          finalModelMsg = { ...modelPlaceholder, content: accumulated };
          if (streamingMsgOverlayRef.current) {
            streamingMsgOverlayRef.current.modelMsg = finalModelMsg;
          }
          setProjects((prev) =>
            prev.map((p) =>
              p.id === targetProjectId
                ? {
                    ...p,
                    threads: {
                      ...p.threads,
                      [targetSectionId]: (p.threads[targetSectionId] || []).map((m) =>
                        m.id === modelMsgId ? { ...m, content: accumulated } : m
                      ),
                    },
                  }
                : p
            )
          );
          const scrollEl = mainScrollRef.current;
          if (scrollEl) {
            const distanceFromBottom =
              scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
            if (distanceFromBottom < 180) {
              requestAnimationFrame(() => {
                scrollEndRef.current?.scrollIntoView({ behavior: 'auto' });
              });
            }
          }
        },
      });

      didSucceed = true;
      const seenVersions = snapshotArtifactVersions(targetProject.pinnedArtifacts);

      if (recalledIdsForTurn.size > 0) {
        setMemories((prev) =>
          prev.map((m) =>
            recalledIdsForTurn.has(m.id) ? { ...m, useCount: (m.useCount || 0) + 1 } : m
          )
        );
        if (user?.emailVerified) {
          void fsIncrementMemoryUseCounts(user.uid, Array.from(recalledIdsForTurn));
        }
      }

      setProjects((prev) =>
        prev.map((p) =>
          p.id === targetProjectId
            ? {
                ...p,
                sectionSeenVersions: {
                  ...p.sectionSeenVersions,
                  [targetSectionId]: seenVersions,
                },
              }
            : p
        )
      );

      if (user?.emailVerified) {
        const ensuredContent = accumulated.trim() ? accumulated : '_No output generated._';
        await trackCloudWrite(
          fsSaveMessagesAndSeen(
            user.uid,
            targetProjectId,
            targetSectionId,
            [
              { message: userMsg, sequence: seqBase },
              { message: { ...finalModelMsg, content: ensuredContent }, sequence: seqBase + 1 },
            ],
            targetProject.customSectionPrompts[targetSectionId] || '',
            seenVersions
          )
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        const abortedText = accumulated || '_Generation stopped by engineer._';
        finalModelMsg = { ...modelPlaceholder, content: abortedText };
        setProjects((prev) =>
          prev.map((p) =>
            p.id === targetProjectId
              ? {
                  ...p,
                  threads: {
                    ...p.threads,
                    [targetSectionId]: (p.threads[targetSectionId] || []).map((m) =>
                      m.id === modelMsgId ? { ...m, content: abortedText } : m
                    ),
                  },
                }
              : p
          )
        );
      } else {
        const errMessage =
          err instanceof Error ? err.message : 'Unable to reach AI specialist backend.';
        const errContent = accumulated
          ? `${accumulated}\n\n> [!WARNING]\n> Stream interrupted: ${errMessage}`
          : `> [!WARNING]\n> **Request failed:** ${errMessage}`;
        finalModelMsg = { ...modelPlaceholder, isError: true, content: errContent };
        setProjects((prev) =>
          prev.map((p) =>
            p.id === targetProjectId
              ? {
                  ...p,
                  threads: {
                    ...p.threads,
                    [targetSectionId]: (p.threads[targetSectionId] || []).map((m) =>
                      m.id === modelMsgId
                        ? {
                            ...m,
                            isError: true,
                            content: errContent,
                          }
                        : m
                    ),
                  },
                }
              : p
          )
        );
      }

      if (!didSucceed && user?.emailVerified) {
        void trackCloudWrite(
          fsSaveMessagesAndSeen(user.uid, targetProjectId, targetSectionId, [
            { message: userMsg, sequence: seqBase },
            { message: finalModelMsg, sequence: seqBase + 1 },
          ])
        ).catch((saveErr) =>
          setFirestoreFatalError(
            saveErr instanceof Error ? saveErr : new Error(String(saveErr))
          )
        );
      }
    } finally {
      aiInFlightRef.current = false;
      streamingMsgOverlayRef.current = null;
      setIsStreaming(false);
      setStreamingMsgId(null);
      abortRef.current = null;
    }
  };

  sendMessageRef.current = sendMessage;

  const runCopilotTurn = async (promptOverride?: string) => {
    const text = (promptOverride ?? copilotInput).trim();
    if (!text || copilotStreaming || isStreaming || aiInFlightRef.current) return;

    if (!promptOverride) {
      setCopilotInput('');
    }
    setCopilotOpen(true);

    const userMsg: CopilotMessage = {
      id: `copilot-u-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };
    const modelMsgId = `copilot-m-${Date.now() + 1}`;
    const modelPlaceholder: CopilotMessage = {
      id: modelMsgId,
      role: 'model',
      content: '',
      timestamp: new Date().toISOString(),
      steps: [],
      appliedActions: [],
    };

    const historyMessages = [...copilotMessages, userMsg]
      .filter((m) => !m.isError && m.content.trim().length > 0)
      .slice(-12)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    aiInFlightRef.current = true;
    setCopilotMessages((prev) => [...prev, userMsg, modelPlaceholder]);
    setCopilotStreaming(true);

    const controller = new AbortController();
    copilotAbortRef.current = controller;

    const currentMemories = latestMemoriesRef.current;
    const actionProjectRef: { current: Project | undefined } = { current: activeProject };
    const pendingProjectCreateRef: { current: Promise<void> | null } = { current: null };
    const recalledIdsForTurn = new Set<string>();
    let accumulated = '';

    const systemPrompt = assembleWorkspaceAgentPrompt({
      project: activeProject,
      sectionId: activeSectionId,
      workspaceMode,
      staleReasons: staleInfo.reasons,
      memories: currentMemories,
      queryText: text,
      selectedCatalogProjectId,
      userPreferences,
      inventory,
      allocations,
      inventoryEvents,
      catalogProjects,
      customComponents,
    });

    try {
      await streamMentorChat({
        systemPrompt,
        messages: historyMessages,
        projectId: activeProject?.id || '',
        sectionId: activeSectionId,
        projectContext: activeProject?.context,
        pinnedArtifacts: activeProject?.pinnedArtifacts || [],
        memories: currentMemories,
        virtualLabState: activeLabState,
        inventory,
        allocations,
        inventoryEvents,
        customComponents,
        signal: controller.signal,
        onAgentStep: (step) => {
          setCopilotMessages((prev) =>
            prev.map((m) => {
              if (m.id !== modelMsgId) return m;
              const list = m.steps || [];
              const idx = list.findIndex((s) => s.id === step.id);
              const nextSteps =
                idx >= 0 ? list.map((s, i) => (i === idx ? step : s)) : [...list, step];
              return { ...m, steps: nextSteps };
            })
          );
        },
        onAgentAction: (act) => {
          applyAgentAction(act, actionProjectRef, pendingProjectCreateRef);
          setCopilotMessages((prev) =>
            prev.map((m) =>
              m.id === modelMsgId
                ? { ...m, appliedActions: [...(m.appliedActions || []), act] }
                : m
            )
          );
        },
        onSavedMemory: (mem) => {
          handleSaveMemory(mem);
        },
        onRecalledMemoryIds: (ids) => {
          ids.forEach((id) => recalledIdsForTurn.add(id));
        },
        onText: (_chunk, nextAccumulated) => {
          accumulated = nextAccumulated;
          setCopilotMessages((prev) =>
            prev.map((m) => (m.id === modelMsgId ? { ...m, content: accumulated } : m))
          );
        },
      });

      if (recalledIdsForTurn.size > 0) {
        setMemories((prev) =>
          prev.map((m) =>
            recalledIdsForTurn.has(m.id) ? { ...m, useCount: (m.useCount || 0) + 1 } : m
          )
        );
        if (user?.emailVerified) {
          void fsIncrementMemoryUseCounts(user.uid, Array.from(recalledIdsForTurn));
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        const abortedText = accumulated || '_Agent stopped by engineer._';
        setCopilotMessages((prev) =>
          prev.map((m) => (m.id === modelMsgId ? { ...m, content: abortedText } : m))
        );
      } else {
        const errMessage =
          err instanceof Error ? err.message : 'Unable to reach AI agent backend.';
        const errContent = accumulated
          ? `${accumulated}\n\n> [!WARNING]\n> Stream interrupted: ${errMessage}`
          : `> [!WARNING]\n> **Agent request failed:** ${errMessage}`;
        setCopilotMessages((prev) =>
          prev.map((m) =>
            m.id === modelMsgId ? { ...m, isError: true, content: errContent } : m
          )
        );
      }
    } finally {
      aiInFlightRef.current = false;
      setCopilotStreaming(false);
      copilotAbortRef.current = null;
    }
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
  };

  const handleCopyMessage = async (msgId: string, content: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedMsgId(msgId);
    setTimeout(() => setCopiedMsgId(null), 1600);
  };

  const handleSelectProject = useCallback(
    (id: string) => {
      if (isStreamingRef.current) return;
      setActiveProjectId(id);
      if (user?.emailVerified) {
        void trackCloudWrite(
          updateUserActiveSelection(user.uid, id, activeSectionId)
        ).catch(() => {});
      }
    },
    [activeSectionId, trackCloudWrite, user]
  );

  const handleSelectSection = useCallback(
    (sec: SectionId) => {
      if (isStreamingRef.current) return;
      setWorkspaceMode('chat');
      setActiveSectionId(sec);
      if (user?.emailVerified && activeProject) {
        void trackCloudWrite(
          updateUserActiveSelection(user.uid, activeProject.id, sec)
        ).catch(() => {});
      }
    },
    [activeProject, trackCloudWrite, user]
  );

  const isCloudSaving = Boolean(user?.emailVerified) && (cloudSyncing || pendingCloudWrites > 0);
  const projectScopedMemoryCount = activeProject
    ? memories.filter((m) => m.projectId === '' || m.projectId === activeProject.id).length
    : memories.filter((m) => m.projectId === '').length;

  const hasOpenOverlay =
    commandPaletteOpen ||
    copilotOpen ||
    contextModal.open ||
    pinModal.open ||
    promptModalOpen ||
    memoryModalOpen ||
    preferencesModal.open ||
    historySidebarOpen ||
    exportModalOpen ||
    mobileSidebarOpen;

  const commandPaletteItems = useMemo(
    () =>
      buildCommandPaletteItems({
        projects,
        activeProject,
        activeSectionId,
        snapshots: activeProject?.snapshots || [],
        memoryCount: projectScopedMemoryCount,
      }),
    [projects, activeProject, activeSectionId, projectScopedMemoryCount]
  );

  const handleSelectPaletteItem = useCallback(
    (item: CommandPaletteItem) => {
      setCommandPaletteOpen(false);

      if (item.sectionId) {
        handleSelectSection(item.sectionId);
        return;
      }

      if (item.projectId) {
        handleSelectProject(item.projectId);
        return;
      }

      if (item.snapshotId && activeProject) {
        setInitialHistorySnapshotId(item.snapshotId);
        setHistorySidebarOpen(true);
        return;
      }

      switch (item.actionId) {
        case 'toggle-history':
          if (activeProject) {
            setInitialHistorySnapshotId(null);
            setHistorySidebarOpen((v) => !v);
          }
          break;
        case 'open-project-context':
          if (activeProject) {
            setContextModal({ open: true, mode: 'edit', tab: 'context' });
          }
          break;
        case 'open-pinned-context':
          if (activeProject) {
            setContextModal({ open: true, mode: 'edit', tab: 'pinned' });
          }
          break;
        case 'open-memory-bank':
          setMemoryModalOpen(true);
          break;
        case 'open-section-prompt':
          if (activeProject) setPromptModalOpen(true);
          break;
        case 'open-export':
          if (activeProject) setExportModalOpen(true);
          break;
        case 'new-project':
          setContextModal({ open: true, mode: 'create', tab: 'context' });
          break;
        case 'focus-composer':
          setWorkspaceMode('chat');
          requestAnimationFrame(() => composerTextareaRef.current?.focus());
          break;
        case 'toggle-virtual-lab':
          setWorkspaceMode((m) => (m === 'virtual-lab' ? 'chat' : 'virtual-lab'));
          break;
        case 'open-vision-scanner':
          setWorkspaceMode((m) => (m === 'vision-scanner' ? 'chat' : 'vision-scanner'));
          break;
        case 'open-inventory':
          setWorkspaceMode((m) => (m === 'inventory' ? 'chat' : 'inventory'));
          break;
        case 'toggle-agent-copilot':
          setCopilotOpen((v) => !v);
          break;
        case 'open-projects-catalog':
          setWorkspaceMode('projects-catalog');
          break;
      }
    },
    [activeProject, handleSelectProject, handleSelectSection]
  );

  useEffect(() => {
    if (!canEnterWorkspace) return;
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (typeof e.key !== 'string' || e.key.length === 0) return;
      const target = e.target as HTMLElement | null;
      const matched = matchGlobalShortcut(
        {
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
          isComposing: e.isComposing,
        },
        {
          isEditableTarget: isEditableElementTarget(target),
          hasOpenOverlay,
          hasActiveProject: Boolean(activeProject),
        }
      );

      if (!matched) return;

      e.preventDefault();

      switch (matched.action) {
        case 'toggle-command-palette':
          setCommandPaletteOpen((v) => !v);
          break;
        case 'send-message':
          void sendMessageRef.current();
          break;
        case 'toggle-history':
          if (activeProject) {
            setInitialHistorySnapshotId(null);
            setHistorySidebarOpen((v) => !v);
          }
          break;
        case 'open-project-context':
          if (activeProject) {
            setContextModal({ open: true, mode: 'edit', tab: 'context' });
          }
          break;
        case 'open-pinned-context':
          if (activeProject) {
            setContextModal({ open: true, mode: 'edit', tab: 'pinned' });
          }
          break;
        case 'open-memory-bank':
          setMemoryModalOpen(true);
          break;
        case 'open-section-prompt':
          if (activeProject) setPromptModalOpen(true);
          break;
        case 'open-export':
          if (activeProject) setExportModalOpen(true);
          break;
        case 'new-project':
          setContextModal({ open: true, mode: 'create', tab: 'context' });
          break;
        case 'focus-composer':
          setWorkspaceMode('chat');
          composerTextareaRef.current?.focus();
          break;
        case 'toggle-virtual-lab':
          setWorkspaceMode((m) => (m === 'virtual-lab' ? 'chat' : 'virtual-lab'));
          break;
        case 'open-vision-scanner':
          setWorkspaceMode((m) => (m === 'vision-scanner' ? 'chat' : 'vision-scanner'));
          break;
        case 'toggle-agent-copilot':
          setCopilotOpen((v) => !v);
          break;
        case 'select-section': {
          const sec =
            typeof matched.sectionIndex === 'number'
              ? SECTION_DEFINITIONS[matched.sectionIndex]
              : undefined;
          if (sec && activeProject) {
            handleSelectSection(sec.id);
          }
          break;
        }
        case 'close-overlay':
          if (commandPaletteOpen) {
            setCommandPaletteOpen(false);
          } else if (copilotOpen) {
            setCopilotOpen(false);
          } else if (pinModal.open) {
            setPinModal({ open: false, content: '' });
          } else if (promptModalOpen) {
            setPromptModalOpen(false);
          } else if (exportModalOpen) {
            setExportModalOpen(false);
          } else if (memoryModalOpen) {
            setMemoryModalOpen(false);
          } else if (preferencesModal.open && preferencesModal.mode === 'edit') {
            setPreferencesModal((m) => ({ ...m, open: false }));
          } else if (contextModal.open) {
            setContextModal((m) => ({ ...m, open: false }));
          } else if (historySidebarOpen) {
            setHistorySidebarOpen(false);
          } else if (mobileSidebarOpen) {
            setMobileSidebarOpen(false);
          }
          break;
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [
    activeProject,
    canEnterWorkspace,
    commandPaletteOpen,
    contextModal.open,
    copilotOpen,
    exportModalOpen,
    handleSelectSection,
    hasOpenOverlay,
    historySidebarOpen,
    memoryModalOpen,
    mobileSidebarOpen,
    pinModal.open,
    preferencesModal.mode,
    preferencesModal.open,
    promptModalOpen,
  ]);

  if (isDocsRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <DocsPage
          isAuthenticated={canEnterWorkspace}
          authBusy={authBusy}
          onBackHome={() => navigateToPath('/')}
          onSignInOrEnter={() => {
            if (canEnterWorkspace) {
              navigateToPath('/');
            } else {
              pendingEnterStudioFromDocsRef.current = true;
              void signInWithGoogle();
            }
          }}
        />
      </MotionConfig>
    );
  }

  if (import.meta.env.DEV && routePath === '/dev-lab') {
    return (
      <MotionConfig reducedMotion="user">
        <div className="h-screen w-full overflow-hidden flex flex-col robotics-grid-surface text-[#172033]">
          <VirtualLabWorkspace
            labState={devLabState}
            onChangeLabState={setDevLabState}
            onPinCircuit={() => {}}
            onSendToSpecialistChat={() => {}}
          />
        </div>
      </MotionConfig>
    );
  }

  if (!canEnterWorkspace) {
    return (
      <MotionConfig reducedMotion="user">
        <HomeHero
          authStatus={authGateStatus}
          authBusy={authBusy}
          authError={authError}
          userEmail={user?.email}
          onSignIn={() => void signInWithGoogle()}
          onSignOut={() => void handleSignOut()}
          onOpenDocs={() => navigateToPath('/docs')}
          onClearAuthError={clearAuthError}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="no-print flex h-screen w-full overflow-hidden robotics-grid-surface text-[#172033]">
        <Sidebar
          projects={projects}
          activeProject={activeProject}
          activeSectionId={activeSectionId}
          workspaceMode={workspaceMode}
          memoryCount={projectScopedMemoryCount}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => {
            setSidebarCollapsed((prev) => {
              const next = !prev;
              try {
                localStorage.setItem('benchforge_sidebar_collapsed', String(next));
              } catch {
                // Ignore storage quota errors
              }
              return next;
            });
          }}
          onSelectProject={handleSelectProject}
          onSelectSection={handleSelectSection}
          onOpenProjectsCatalog={() => setWorkspaceMode('projects-catalog')}
          onOpenNewProject={() =>
            setContextModal({ open: true, mode: 'create', tab: 'context' })
          }
          onOpenPinnedContext={() =>
            setContextModal({ open: true, mode: 'edit', tab: 'pinned' })
          }
          onOpenMemoryBank={() => setMemoryModalOpen(true)}
          onOpenPreferences={() => setPreferencesModal({ open: true, mode: 'edit' })}
          userPreferences={userPreferences}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          user={user}
          authReady={authReady}
          authBusy={authBusy}
          authError={authError}
          cloudSyncing={cloudSyncing}
          onSignIn={signInWithGoogle}
          onSignOut={() => void handleSignOut()}
        />

        {/* Main Content Viewport */}
        <div className="flex-1 flex flex-col min-w-0 h-full">
          {/* Clean Single-Row Top Navigation Bar */}
          <header className="h-[44px] shrink-0 bg-[#FFFFFF]/95 backdrop-blur-sm border-b border-[#E8ECF1] px-2.5 sm:px-3.5 flex items-center justify-between gap-2 relative z-30">
            {/* Left: Menu + Project Name + Breadcrumb + Save Status */}
            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="lg:hidden p-1 -ml-1 text-[#64748B] hover:text-[#172033] rounded-md hover:bg-[#F7F8FA] shrink-0"
                aria-label="Open navigation sidebar"
              >
                <Menu className="w-4 h-4" />
              </button>
              <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0 overflow-hidden">
                <span className="hidden xl:inline font-medium text-[#64748B] truncate max-w-[130px] shrink">
                  {activeProject ? activeProject.context.name : 'Workspace'}
                </span>
                <span className="hidden xl:inline text-[#E8ECF1] shrink-0" aria-hidden="true">
                  /
                </span>
                <h1 className="font-display text-[13px] font-semibold text-[#172033] whitespace-nowrap truncate min-w-0">
                  {workspaceMode === 'virtual-lab'
                    ? 'Virtual Lab'
                    : workspaceMode === 'vision-scanner'
                    ? 'AI Vision Scanner'
                    : workspaceMode === 'inventory'
                    ? 'Smart Inventory & BOM'
                    : workspaceMode === 'projects-catalog'
                    ? 'Projects Library'
                    : activeProject
                    ? activeSection.name
                    : 'Hardware Studio'}
                </h1>
              </nav>

              <div
                className="inline-flex items-center gap-1 pl-1.5 border-l border-[#E8ECF1] text-xs whitespace-nowrap shrink-0"
                data-testid="cloud-sync-indicator"
                aria-live="polite"
                title={
                  user?.emailVerified
                    ? isCloudSaving
                      ? 'Saving to cloud...'
                      : 'Saved to cloud'
                    : 'Saved locally'
                }
              >
                {user?.emailVerified ? (
                  isCloudSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 text-[#087EBA] animate-spin shrink-0" />
                      <span className="hidden 2xl:inline text-[#087EBA] font-medium">Saving...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
                      <span className="hidden 2xl:inline text-[#8490A3]">Saved</span>
                    </>
                  )
                ) : (
                  <>
                    <HardDrive className="w-3.5 h-3.5 text-[#8490A3] shrink-0" />
                    <span className="hidden 2xl:inline text-[#8490A3]">Local</span>
                  </>
                )}
              </div>
            </div>

            {/* Center: Compact Mode Switcher */}
            <div
              className="hidden md:inline-flex items-center p-0.5 bg-[#F7F8FA] border border-[#E8ECF1] rounded-md shrink-0"
              role="tablist"
              aria-label="Workspace view mode"
            >
              {(
                [
                  {
                    id: 'chat',
                    label: 'Build Guide',
                    testId: 'tab-specialist-chat',
                    icon: <MessageSquare className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                  {
                    id: 'virtual-lab',
                    label: 'Virtual Lab',
                    testId: 'tab-virtual-lab',
                    icon: <Cpu className="w-3.5 h-3.5 text-[#16A36A]" />,
                  },
                  {
                    id: 'vision-scanner',
                    label: 'AI Vision',
                    testId: 'tab-vision-scanner',
                    icon: <Camera className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                  {
                    id: 'inventory',
                    label: 'Inventory',
                    testId: 'tab-inventory',
                    icon: <PackageCheck className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                  {
                    id: 'projects-catalog',
                    label: 'Library',
                    testId: 'tab-projects-catalog',
                    icon: <BookOpen className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                ] as const
              ).map((tabItem) => {
                const isSelected = workspaceMode === tabItem.id;
                return (
                  <button
                    key={tabItem.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setWorkspaceMode(tabItem.id)}
                    data-testid={tabItem.testId}
                    className={`relative inline-flex items-center gap-1 px-2 xl:px-2.5 py-0.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      isSelected ? 'text-[#172033]' : 'text-[#64748B] hover:text-[#172033]'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="workspace-mode-pill"
                        transition={SPRING_PILL}
                        className="absolute inset-0 rounded bg-[#FFFFFF] shadow-[0_1px_2px_rgba(23,32,51,0.06)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1">
                      {tabItem.icon}
                      <span>{tabItem.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Right: Secondary Ask RoboMentor + More Dropdown + Primary Export */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                data-testid="toggle-agent-copilot-btn"
                title="Ask RoboMentor Agent (Ctrl+Shift+A)"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Bot className="w-3.5 h-3.5 text-[#087EBA]" />
                <span className="hidden xl:inline">Ask RoboMentor</span>
                <span className="xl:hidden">Mentor</span>
              </button>

              {activeProject ? (
                <>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setHeaderMenuOpen((v) => !v)}
                      aria-expanded={headerMenuOpen}
                      aria-label="More options"
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#64748B] hover:text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">More</span>
                    </button>

                    <AnimatePresence>
                      {headerMenuOpen && (
                        <>
                          <div
                            className="fixed inset-0 z-40"
                            onClick={() => setHeaderMenuOpen(false)}
                            aria-hidden="true"
                          />
                          <motion.div
                            initial={POPOVER_VARIANTS.initial}
                            animate={POPOVER_VARIANTS.animate}
                            exit={POPOVER_VARIANTS.exit}
                            transition={TRANSITION_POPOVER}
                            style={{ transformOrigin: 'top right' }}
                            className="absolute right-0 mt-1.5 w-56 rounded-xl bg-white border border-zinc-200 shadow-xl py-1.5 z-50 text-xs text-zinc-700"
                          >
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              setContextModal({ open: true, mode: 'edit', tab: 'context' });
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center gap-2.5"
                          >
                            <Settings2 className="w-3.5 h-3.5 text-zinc-500" />
                            <span>Project Setup &amp; Pins</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              setInitialHistorySnapshotId(null);
                              setHistorySidebarOpen(true);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2.5">
                              <History className="w-3.5 h-3.5 text-zinc-500" />
                              <span>Version History</span>
                            </span>
                            {activeProject.snapshots && activeProject.snapshots.length > 0 && (
                              <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                                {activeProject.snapshots.length}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              setPromptModalOpen(true);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center gap-2.5"
                          >
                            <Sliders className="w-3.5 h-3.5 text-zinc-500" />
                            <span>Customize Section Rules</span>
                          </button>
                          <button
                            type="button"
                            data-testid="header-preferences-btn"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              setPreferencesModal({ open: true, mode: 'edit' });
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2.5">
                              <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-500" />
                              <span>Preferences &amp; Difficulty</span>
                            </span>
                            <span className="font-mono text-[10px] text-sky-700">
                              {userPreferences.defaultDifficulty}
                            </span>
                          </button>
                          <button
                            type="button"
                            data-testid="command-palette-trigger"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              setCommandPaletteOpen(true);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2.5">
                              <Command className="w-3.5 h-3.5 text-zinc-500" />
                              <span>Quick Commands</span>
                            </span>
                            <kbd className="font-mono text-[10px] text-zinc-400">Ctrl+K</kbd>
                          </button>
                          {crossSectionContext.feeds.length > 0 && (
                            <button
                              type="button"
                              data-testid="shared-context-ribbon-btn"
                              onClick={() => {
                                setHeaderMenuOpen(false);
                                setContextModal({ open: true, mode: 'edit', tab: 'shared' });
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center justify-between gap-2"
                            >
                              <span className="flex items-center gap-2.5">
                                <Layers className="w-3.5 h-3.5 text-sky-700" />
                                <span>Shared Section Notes</span>
                              </span>
                              <span className="font-mono text-[10px] text-sky-700 tabular-nums">
                                {crossSectionContext.feeds.length}
                              </span>
                            </button>
                          )}
                          {workspaceMode === 'chat' && activeThread.length > 0 && (
                            <>
                              <div className="my-1 border-t border-zinc-100" />
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() => {
                                  setHeaderMenuOpen(false);
                                  handleClearThread();
                                }}
                                className="w-full px-3 py-2 text-left text-red-700 hover:bg-red-50 flex items-center gap-2.5 disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Clear Current Thread</span>
                              </button>
                            </>
                          )}
                          <div className="my-1 border-t border-zinc-100" />
                          <button
                            type="button"
                            onClick={() => {
                              setHeaderMenuOpen(false);
                              void handleSignOut();
                            }}
                            data-testid="header-signout-btn"
                            className="w-full px-3 py-2 text-left text-zinc-700 hover:bg-zinc-50 flex items-center gap-2.5"
                          >
                            <LogOut className="w-3.5 h-3.5 text-zinc-500" />
                            <span>Sign out</span>
                          </button>
                          </motion.div>
                        </>
                      )}
                    </AnimatePresence>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExportModalOpen(true)}
                    className="btn-3d-primary inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white rounded-md whitespace-nowrap shrink-0"
                    title="Export Build Files (Ctrl+Shift+E)"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreferencesModal({ open: true, mode: 'edit' })}
                    data-testid="header-preferences-btn"
                    title="Preferences & Default Difficulty"
                    className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#087EBA]" />
                    <span className="hidden sm:inline">{userPreferences.defaultDifficulty}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    data-testid="header-signout-btn"
                    title="Sign out"
                    className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-[#64748B] hover:text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sign out</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setContextModal({ open: true, mode: 'create', tab: 'context' })
                    }
                    className="btn-3d-primary inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white rounded-md whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Project</span>
                  </button>
                </div>
              )}
            </div>
          </header>

          {/* Compact Mobile Mode Switcher */}
          <div className="md:hidden shrink-0 px-2.5 py-1 bg-[#FFFFFF] border-b border-[#E8ECF1] flex items-center justify-center">
            <div
              className="inline-flex items-center p-0.5 bg-[#F7F8FA] border border-[#E8ECF1] rounded-md w-full max-w-sm"
              role="tablist"
              aria-label="Mobile workspace view mode"
            >
              {(
                [
                  {
                    id: 'chat',
                    label: 'Build Guide',
                    icon: <MessageSquare className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                  {
                    id: 'virtual-lab',
                    label: 'Virtual Lab',
                    icon: <Cpu className="w-3.5 h-3.5 text-[#16A36A]" />,
                  },
                  {
                    id: 'vision-scanner',
                    label: 'AI Vision',
                    icon: <Camera className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                  {
                    id: 'inventory',
                    label: 'Inventory',
                    icon: <PackageCheck className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                  {
                    id: 'projects-catalog',
                    label: 'Library',
                    icon: <BookOpen className="w-3.5 h-3.5 text-[#087EBA]" />,
                  },
                ] as const
              ).map((tabItem) => {
                const isSelected = workspaceMode === tabItem.id;
                return (
                  <button
                    key={tabItem.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setWorkspaceMode(tabItem.id)}
                    className={`relative flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors ${
                      isSelected ? 'text-[#172033]' : 'text-[#64748B]'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="workspace-mobile-mode-pill"
                        transition={SPRING_PILL}
                        className="absolute inset-0 rounded-md bg-white shadow-xs"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center justify-center gap-1">
                      {tabItem.icon}
                      <span>{tabItem.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Main Workspace Content: Virtual Lab vs 400 Projects Catalog vs Specialist Chat */}
          <AnimatePresence mode="wait">
            {workspaceMode === 'virtual-lab' ? (
              <motion.div
                key="mode-virtual-lab"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="flex-1 min-h-0 min-w-0 flex flex-col"
              >
                <VirtualLabWorkspace
                  project={activeProject}
                  labState={activeLabState}
                  onChangeLabState={handleChangeLabState}
                  inventory={inventory}
                  allocations={allocations}
                  bomItems={activeProjectBomItems}
                  onSubstituteBomAndAllocate={handleSubstituteFromVirtualLab}
                  onPinCircuit={(draft) => {
                    if (!activeProject) {
                      setContextModal({ open: true, mode: 'create', tab: 'context' });
                      return;
                    }
                    setPinModal({
                      open: true,
                      title: draft.title,
                      kind: draft.kind,
                      content: draft.content,
                    });
                  }}
                  onSendToSpecialistChat={(prompt) => {
                    if (!activeProject) {
                      setContextModal({ open: true, mode: 'create', tab: 'context' });
                      return;
                    }
                    setWorkspaceMode('chat');
                    setActiveSectionId('circuit-design');
                    void sendMessage(prompt);
                  }}
                />
              </motion.div>
            ) : workspaceMode === 'vision-scanner' ? (
              <motion.div
                key="mode-vision-scanner"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="flex-1 min-h-0 min-w-0 flex flex-col"
              >
                <VisionScannerWorkspace
                  activeProject={activeProject}
                  currentLabState={activeLabState}
                  cartItems={activeVisionCart}
                  onChangeCartItems={handleSetActiveVisionCart}
                  scanHistory={visionScanHistory}
                  onAddScanHistory={(entry) =>
                    setVisionScanHistory((prev) => [entry, ...prev].slice(0, 20))
                  }
                  generatedResult={visionProjectResult}
                  onChangeGeneratedResult={setVisionProjectResult}
                  customComponents={customComponents}
                  onSaveCustomComponent={handleSaveCustomComponent}
                  onDeleteCustomComponent={handleDeleteCustomComponent}
                  onSaveCartToProject={handleSaveVisionCartToProject}
                  onSaveGeneratedProjectToWorkspace={handleSaveGeneratedVisionProject}
                  onOpenCircuitInVirtualLab={(generatedLab) => {
                    handleChangeLabState(
                      JSON.parse(JSON.stringify(generatedLab)) as VirtualLabWorkspaceState
                    );
                    setWorkspaceMode('virtual-lab');
                  }}
                  onMergeComponentIntoVirtualLab={handleMergeVisionComponentIntoVirtualLab}
                  onAddCartItemToInventory={handleAddCartItemToInventory}
                />
              </motion.div>
            ) : workspaceMode === 'inventory' ? (
              <motion.div
                key="mode-inventory"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="flex-1 min-h-0 min-w-0 flex flex-col"
              >
                <InventoryWorkspace
                  projects={projects}
                  activeProject={activeProject}
                  onSelectProject={handleSelectProject}
                  onCreateProjectRequest={() =>
                    setContextModal({ open: true, mode: 'create', tab: 'context' })
                  }
                  labState={activeLabState}
                  catalogProjects={catalogProjects}
                  customComponents={customComponents}
                  inventory={inventory}
                  allocations={allocations}
                  bomItems={activeProjectBomItems}
                  inventoryEvents={inventoryEvents}
                  onUpsertInventoryItem={handleUpsertInventoryItem}
                  onDeleteInventoryItem={handleDeleteInventoryItem}
                  onSaveBomItems={handleSaveBomItems}
                  onUpsertBomItem={handleUpsertBomItem}
                  onDeleteBomItem={handleDeleteBomItem}
                  onAllocateProjectStock={handleAllocateProjectStock}
                  onReleaseProjectStock={handleReleaseProjectStock}
                  onLogInventoryEvent={handleLogInventoryEvent}
                  onOpenVisionScanner={() => setWorkspaceMode('vision-scanner')}
                  onOpenInVirtualLab={(nextLabState) => {
                    handleChangeLabState(
                      JSON.parse(JSON.stringify(nextLabState)) as VirtualLabWorkspaceState
                    );
                    setWorkspaceMode('virtual-lab');
                  }}
                  onSaveBuildArtifactsToProject={handleSaveBuildArtifactsToProject}
                  onStartProjectFromIntelligence={handleStartProjectFromIntelligence}
                  onAskRoboMentorWithPrompt={(prompt) => {
                    void runCopilotTurn(prompt);
                  }}
                />
              </motion.div>
            ) : workspaceMode === 'projects-catalog' ? (
              <motion.div
                key="mode-projects-catalog"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="flex-1 min-h-0 min-w-0 flex flex-col"
              >
                <ProjectCatalogSection
                  selectedProjectId={selectedCatalogProjectId}
                  onSelectProjectId={setSelectedCatalogProjectId}
                  onCreateProjectFromCatalog={(ctx) => {
                    handleCreateProject(ctx);
                  }}
                  onAskSpecialistAgent={(ctx, prompt) => {
                    const targetProj = activeProject ?? handleCreateProject(ctx);
                    setWorkspaceMode('chat');
                    setActiveSectionId('circuit-design');
                    void sendMessage(prompt, targetProj, 'circuit-design');
                  }}
                  onOpenInVirtualLab={(presetId, generatedLab) => {
                    if (generatedLab) {
                      handleChangeLabState(
                        JSON.parse(JSON.stringify(generatedLab)) as VirtualLabWorkspaceState
                      );
                    } else if (presetId) {
                      const found = VIRTUAL_LAB_PRESETS.find((p) => p.id === presetId);
                      if (found) {
                        handleChangeLabState(
                          JSON.parse(JSON.stringify(found.state)) as VirtualLabWorkspaceState
                        );
                      }
                    }
                    setWorkspaceMode('virtual-lab');
                  }}
                />
              </motion.div>
            ) : (
              <motion.div
                key="mode-chat"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={TRANSITION_FAST}
                className="relative flex-1 min-h-0 flex flex-col"
              >
              {/* Main Scrollable Thread / Empty Workspace */}
              <main
                ref={mainScrollRef}
                className="flex-1 overflow-y-auto px-3 sm:px-5 lg:px-7 py-3.5"
              >
            {!activeProject ? (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="max-w-5xl mx-auto pt-2 sm:pt-4 space-y-3.5"
                data-testid="empty-workspace-state"
              >
                <div className="space-y-1">
                  <h2 className="font-display text-[22px] sm:text-2xl font-semibold text-[#172033] tracking-tight">
                    What are we building today?
                  </h2>
                  <p className="text-[13px] text-[#64748B] max-w-2xl">
                    Describe your robot, sensor, or circuit problem — RoboMentor.Ai prepares your parts list, pin wiring, firmware, and interactive Virtual Lab.
                  </p>
                </div>

                {/* Compact Goal Prompt Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const goal = emptyAgentPrompt.trim();
                    if (!goal) return;
                    setEmptyAgentPrompt('');
                    void runCopilotTurn(goal);
                  }}
                  className="surface-3d-card rounded-lg p-1.5 flex flex-col sm:flex-row gap-1.5"
                >
                  <label htmlFor="empty-agent-goal-input" className="sr-only">
                    Describe your robot, sensor project, or wiring question
                  </label>
                  <input
                    id="empty-agent-goal-input"
                    type="text"
                    value={emptyAgentPrompt}
                    onChange={(e) => setEmptyAgentPrompt(e.target.value)}
                    placeholder="e.g. Build an Arduino obstacle avoiding robot car, or check my ESP32 wiring..."
                    data-testid="empty-agent-goal-input"
                    className="flex-1 rounded-md border-0 bg-transparent px-2.5 py-1.5 text-[13px] text-[#172033] placeholder:text-[#8490A3] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!emptyAgentPrompt.trim() || copilotStreaming}
                    data-testid="empty-agent-launch-btn"
                    className="btn-3d-primary inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white disabled:bg-[#E8ECF1] disabled:text-[#8490A3] disabled:shadow-none disabled:cursor-not-allowed rounded-md whitespace-nowrap shrink-0"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    <span>Start Build</span>
                  </button>
                </form>

                {/* Interactive Hardware Workbench Hero + Quick Starters */}
                <WorkbenchHero3D
                  onQuickStartMission={(mission) => void runCopilotTurn(mission)}
                  onOpenVirtualLab={() => setWorkspaceMode('virtual-lab')}
                  onOpenVisionScanner={() => setWorkspaceMode('vision-scanner')}
                  onOpenCatalog={() => setWorkspaceMode('projects-catalog')}
                  onOpenCreateManual={() =>
                    setContextModal({ open: true, mode: 'create', tab: 'context' })
                  }
                />
              </motion.div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${activeProject.id}-${activeSectionId}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  className="max-w-6xl mx-auto space-y-3"
                >
                  {/* Upgraded Circuit Design Engineering Workbench */}
                  {activeSectionId === 'circuit-design' && (
                    <Suspense
                      fallback={
                        <div className="h-[520px] rounded-lg border border-[#E8ECF1] bg-[#090e1a] flex items-center justify-center text-xs font-mono text-sky-300 gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Loading Circuit Design Workbench...</span>
                        </div>
                      }
                    >
                      <LazyCircuitDesignWorkbench
                        project={activeProject}
                        labState={activeLabState}
                        onChangeLabState={handleChangeLabState}
                        onOpenVirtualLab={() => setWorkspaceMode('virtual-lab')}
                        onOpenVisionScanner={() => setWorkspaceMode('vision-scanner')}
                        onSaveBomItems={(pid, items) => {
                          void handleSaveBomItems(pid, items);
                        }}
                        onUpdateProjectContextFromBuild={(spec) =>
                          updateActiveProject((proj) => ({
                            ...proj,
                            updatedAt: new Date().toISOString(),
                            context: {
                              ...proj.context,
                              name: spec.projectName || proj.context.name,
                              goal: spec.summary || proj.context.goal,
                              targetBoards: spec.boardName || proj.context.targetBoards,
                              powerSourceAndRails:
                                spec.powerArchitecture || proj.context.powerSourceAndRails,
                              experienceLevel: spec.difficulty,
                            },
                          }))
                        }
                        onPinArtifact={(draft) =>
                          setPinModal({
                            open: true,
                            title: draft.title,
                            kind: draft.kind,
                            content: draft.content,
                          })
                        }
                        inventory={inventory}
                        allocations={allocations}
                        bomItems={activeProjectBomItems}
                      />
                    </Suspense>
                  )}

                  {/* Integrated Serial Monitor & Web Serial USB Bridge inside Firmware and Debugging sections */}
                  {(activeSectionId === 'firmware' || activeSectionId === 'debugging') && (
                    <FirmwareSerialEmulator
                      project={activeProject}
                      activeSection={activeSectionId}
                      disabled={isStreaming}
                      onSendLogToAgent={(logPrompt) => sendMessage(logPrompt)}
                      onSendLogToDebugging={(logPrompt) => {
                        setWorkspaceMode('chat');
                        setActiveSectionId('debugging');
                        void sendMessage(logPrompt, activeProject, 'debugging');
                      }}
                    />
                  )}

                  {/* Interactive KiCad 3D/2D Previews for Pinned .kicad_pcb / .kicad_sch Artifacts */}
                  {pinnedKicadArtifacts.length > 0 && (
                    <section
                      aria-label="Pinned KiCad Artifact Previews"
                      data-testid="pinned-kicad-thread-previews"
                      className="space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
                        <div className="flex items-center gap-1.5">
                          <Bookmark className="w-3.5 h-3.5 text-sky-700" />
                          <span>
                            Pinned KiCad Previews ({pinnedKicadArtifacts.length})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setContextModal({ open: true, mode: 'edit', tab: 'pinned' })
                          }
                          className="text-sky-700 hover:underline font-medium"
                        >
                          Manage pinned artifacts
                        </button>
                      </div>
                      {pinnedKicadArtifacts.map((pin) => (
                        <ArtifactPreview
                          key={`${pin.id}-v${pin.version}`}
                          artifact={pin}
                          onAskAgent={(prompt) => sendMessage(prompt)}
                        />
                      ))}
                    </section>
                  )}

                  {/* Stale Upstream Dependency Banner */}
                  <AnimatePresence>
                    {staleInfo.isStale && (
                      <motion.div
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.16 }}
                        className="rounded-lg border border-amber-300 bg-amber-50/95 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        data-testid="stale-banner"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          <div className="text-xs text-amber-950 space-y-1">
                            <div className="font-semibold">
                              Upstream pinned artifacts changed since this section was last updated
                            </div>
                            <ul className="list-disc pl-4 space-y-0.5 text-amber-900">
                              {staleInfo.reasons.map((r, i) => (
                                <li key={i}>{r}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              sendMessage(
                                'Review the upstream pinned artifact changes and update our design for this section to stay consistent.'
                              )
                            }
                            disabled={isStreaming}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-md whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Sync with changes</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleAcknowledgeStale}
                            className="px-2.5 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 whitespace-nowrap"
                          >
                            Mark reviewed
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Project Brief Dedicated Tabbed & Collapsible View vs Standard Section View */}
                  {activeSectionId === 'project-brief' ? (
                    <ProjectBriefView
                      project={activeProject}
                      messages={activeThread}
                      isStreaming={isStreaming}
                      streamingMsgId={streamingMsgId}
                      onGenerateBrief={(prompt) => void sendMessage(prompt)}
                      onEditProjectContext={() =>
                        setContextModal({ open: true, mode: 'edit', tab: 'context' })
                      }
                      onPinContent={(content, title) =>
                        setPinModal({ open: true, content, title })
                      }
                      onCopyContent={handleCopyMessage}
                      copiedMsgId={copiedMsgId}
                      onFixRequest={(fixPrompt) => void sendMessage(fixPrompt)}
                      onPinKicadArtifact={(draft) =>
                        setPinModal({
                          open: true,
                          content: draft.content,
                          title: draft.title,
                          kind: draft.kind,
                        })
                      }
                    />
                  ) : activeThread.length === 0 ? (
                    <div className="max-w-5xl mx-auto space-y-3 py-1">
                      <div className="space-y-1">
                        <h2 className="font-display text-[22px] font-semibold text-[#172033] tracking-tight">
                          {activeSection.name}
                        </h2>
                        <p className="text-[13px] text-[#64748B]">
                          {activeSection.purpose}. Outputs: {activeSection.primaryOutputs}.
                        </p>
                      </div>

                      {(relevantPinnedArtifacts.length > 0 ||
                        crossSectionContext.feeds.length > 0 ||
                        relevantMemories.length > 0) && (
                        <div className="rounded-lg border border-[#E8ECF1] bg-[#FFFFFF] px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setContextSummaryOpen((v) => !v)}
                            className="w-full flex items-center justify-between gap-2 text-xs font-medium text-[#172033] hover:text-[#087EBA]"
                          >
                            <span className="flex items-center gap-2">
                              <Layers className="w-3.5 h-3.5 text-sky-700" />
                              <span>
                                Active context:{' '}
                                {[
                                  relevantPinnedArtifacts.length > 0
                                    ? `${relevantPinnedArtifacts.length} pinned`
                                    : '',
                                  crossSectionContext.feeds.length > 0
                                    ? `${crossSectionContext.feeds.length} section feeds`
                                    : '',
                                  relevantMemories.length > 0
                                    ? `${relevantMemories.length} memories`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                                contextSummaryOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          <AnimatePresence initial={false}>
                            {contextSummaryOpen && (
                              <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={TRANSITION_FAST}
                                className="overflow-hidden"
                              >
                                <div className="mt-3 pt-3 border-t border-zinc-200/70 space-y-3 text-xs text-zinc-600">
                                  {relevantPinnedArtifacts.length > 0 && (
                                    <div className="space-y-1">
                                      <div className="font-semibold text-zinc-800">Pinned Artifacts</div>
                                      {relevantPinnedArtifacts.map((pin) => (
                                        <div key={pin.id} className="flex items-center justify-between">
                                          <span>{pin.title}</span>
                                          <span className="font-mono text-[11px] text-zinc-400">
                                            v{pin.version} · {pin.kind}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  {crossSectionContext.feeds.length > 0 && (
                                    <div className="space-y-1" data-testid="cross-section-context-card">
                                      <div className="font-semibold text-zinc-800">Other Build Steps</div>
                                      {crossSectionContext.feeds.map((feed) => (
                                        <div key={feed.sectionId} className="flex items-start justify-between gap-2">
                                          <div>
                                            <button
                                              type="button"
                                              onClick={() => setActiveSectionId(feed.sectionId)}
                                              className="font-medium text-sky-700 hover:underline mr-1"
                                            >
                                              {feed.sectionIndex}. {feed.sectionName}:
                                            </button>
                                            <span>{feed.digest}</span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  {relevantMemories.length > 0 && (
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between">
                                        <span className="font-semibold text-zinc-800">Saved Memories</span>
                                        <button
                                          type="button"
                                          onClick={() => setMemoryModalOpen(true)}
                                          className="text-sky-700 hover:underline"
                                        >
                                          Manage
                                        </button>
                                      </div>
                                      {relevantMemories.slice(0, 3).map((mem) => (
                                        <div key={mem.id} className="truncate">
                                          {mem.title}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )}

                      <div className="space-y-2">
                        <div className="text-xs font-medium text-zinc-500">
                          Try one of these prompts, or type below:
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {activeSection.starterPrompts.map((starter, idx) => (
                            <motion.button
                              key={idx}
                              type="button"
                              whileHover={{ y: -1 }}
                              whileTap={{ scale: 0.995 }}
                              onClick={() => sendMessage(starter)}
                              disabled={isStreaming}
                              className="surface-3d-card text-left px-3 py-2 text-xs text-zinc-800 hover:border-sky-300 rounded-lg leading-snug"
                            >
                              {starter}
                            </motion.button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {activeThread.map((msg) => {
                        const isCurrentlyStreaming =
                          isStreaming && streamingMsgId === msg.id;
                        const steps = messageSteps[msg.id] || [];

                        if (msg.role === 'user') {
                          const kicadAttachments = (msg.attachments || [])
                            .map((att) => {
                              const stored = sessionAttachmentContents[att.id];
                              const raw = stored?.kind === 'text' ? stored.content : undefined;
                              const fmt = detectKicadArtifact({
                                title: att.name,
                                content: raw,
                              });
                              return raw && fmt ? { att, raw, fmt } : null;
                            })
                            .filter(
                              (
                                item
                              ): item is {
                                att: NonNullable<ChatMessage['attachments']>[number];
                                raw: string;
                                fmt: 'kicad_pcb' | 'kicad_sch';
                              } => item !== null
                            );

                          return (
                            <motion.div
                              key={msg.id}
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                              className="flex flex-col items-end gap-1.5"
                            >
                              <div className="max-w-2xl rounded-lg bg-slate-900 text-slate-50 px-3 py-2 text-[13px] leading-relaxed border border-slate-800 space-y-1.5">
                                <div className="whitespace-pre-wrap">{msg.content}</div>
                                {msg.attachments && msg.attachments.length > 0 && (
                                  <div className="pt-2 border-t border-slate-700/80 flex flex-wrap gap-1.5">
                                    {msg.attachments.map((att) => {
                                      const stored = sessionAttachmentContents[att.id];
                                      const canPinFile =
                                        att.kind === 'text' && Boolean(stored?.content);
                                      return (
                                        <span
                                          key={att.id}
                                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-mono text-sky-300"
                                        >
                                          {att.kind === 'binary' ? (
                                            <FileImage className="w-3 h-3 shrink-0" />
                                          ) : (
                                            <FileCode2 className="w-3 h-3 shrink-0" />
                                          )}
                                          <span className="truncate max-w-[180px]">{att.name}</span>
                                          <span className="text-slate-400">
                                            ({formatFileSize(att.sizeBytes)})
                                          </span>
                                          {canPinFile && stored && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setPinModal({
                                                  open: true,
                                                  title: att.name,
                                                  kind: guessPinnedKindFromFilename(att.name),
                                                  content: stored.content,
                                                })
                                              }
                                              className="ml-1 pl-1.5 border-l border-slate-700 text-sky-400 hover:text-sky-200 font-sans text-[10px] font-medium"
                                              title="Save file into shared Pinned Context across all sections"
                                            >
                                              Pin
                                            </button>
                                          )}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {kicadAttachments.length > 0 && (
                                <div className="w-full">
                                  {kicadAttachments.map(({ att, raw, fmt }) => (
                                    <ArtifactPreview
                                      key={att.id}
                                      source={raw}
                                      title={att.name}
                                      kicadType={fmt}
                                      onPinArtifact={(draft) =>
                                        setPinModal({
                                          open: true,
                                          content: draft.content,
                                          title: draft.title,
                                          kind: draft.kind,
                                        })
                                      }
                                      onAskAgent={(prompt) => sendMessage(prompt)}
                                    />
                                  ))}
                                </div>
                              )}
                            </motion.div>
                          );
                        }

                        return (
                          <motion.article
                            key={msg.id}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                            className="rounded-lg border border-[#E8ECF1] bg-[#FFFFFF] overflow-hidden"
                          >
                            <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#F7F8FA] border-b border-[#E8ECF1]">
                              <div className="flex items-center gap-2 text-xs font-medium text-[#172033]">
                                <Bot className="w-3.5 h-3.5 text-[#087EBA] shrink-0" />
                                <span>{activeSection.name} Mentor</span>
                                {isCurrentlyStreaming && (
                                  <span
                                    className="inline-flex items-center gap-1.5 text-[11px] font-mono text-sky-700 ml-1"
                                    data-testid="streaming-status-label"
                                  >
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-sky-600 animate-pulse"
                                      aria-hidden="true"
                                    />
                                    <span>Streaming...</span>
                                  </span>
                                )}
                              </div>

                              {!isCurrentlyStreaming && msg.content && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPinModal({ open: true, content: msg.content })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors whitespace-nowrap shrink-0"
                                  >
                                    <BookmarkPlus className="w-3 h-3" />
                                    <span>Pin to Context</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyMessage(msg.id, msg.content)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
                                    aria-label="Copy response markdown"
                                  >
                                    <AnimatePresence mode="wait" initial={false}>
                                      {copiedMsgId === msg.id ? (
                                        <motion.span
                                          key="copied-icon"
                                          initial={{ opacity: 0, scale: 0.7 }}
                                          animate={{ opacity: 1, scale: 1 }}
                                          exit={{ opacity: 0, scale: 0.7 }}
                                          transition={SPRING_MICRO}
                                          className="inline-flex"
                                        >
                                          <Check className="w-3 h-3 text-emerald-600" />
                                        </motion.span>
                                      ) : (
                                        <motion.span
                                          key="copy-icon"
                                          initial={{ opacity: 0, scale: 0.7 }}
                                          animate={{ opacity: 1, scale: 1 }}
                                          exit={{ opacity: 0, scale: 0.7 }}
                                          transition={SPRING_MICRO}
                                          className="inline-flex"
                                        >
                                          <Copy className="w-3 h-3" />
                                        </motion.span>
                                      )}
                                    </AnimatePresence>
                                    <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Live / Completed Agent Tool-Call Trace */}
                            {steps.length > 0 && (
                              <div className="px-3 py-1.5 bg-slate-900 text-slate-200 border-b border-slate-800 space-y-1">
                                {steps.map((step) => (
                                  <motion.div
                                    key={step.id}
                                    initial={{ opacity: 0, x: -4 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ duration: 0.14 }}
                                    className="flex items-center justify-between gap-3 text-[11px] font-mono"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {step.status === 'running' ? (
                                        <Loader2 className="w-3 h-3 text-sky-400 animate-spin shrink-0" />
                                      ) : (
                                        <Wrench className="w-3 h-3 text-emerald-400 shrink-0" />
                                      )}
                                      <span className="text-slate-100 truncate">
                                        {step.summary}
                                      </span>
                                    </div>
                                    {step.detail && (
                                      <span className="hidden sm:inline text-slate-400 truncate max-w-[280px]">
                                        {step.detail}
                                      </span>
                                    )}
                                  </motion.div>
                                ))}
                              </div>
                            )}

                            <div className="p-3 sm:p-3.5">
                              {msg.content ? (
                                <>
                                  <MarkdownRenderer
                                    content={msg.content}
                                    messageId={msg.id}
                                    isStreaming={isCurrentlyStreaming}
                                    onFixRequest={(fixPrompt) => sendMessage(fixPrompt)}
                                    onPinKicadArtifact={(draft) =>
                                      setPinModal({
                                        open: true,
                                        content: draft.content,
                                        title: draft.title,
                                        kind: draft.kind,
                                      })
                                    }
                                  />
                                  {isCurrentlyStreaming && (
                                    <span
                                      className="inline-block w-2 h-4 ml-0.5 align-middle bg-sky-600 animate-pulse rounded-[1px]"
                                      aria-hidden="true"
                                    />
                                  )}
                                </>
                              ) : (
                                <div className="flex items-center gap-2 text-xs font-mono text-slate-500 py-2">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700" />
                                  <span>
                                    Running {activeSection.name.toLowerCase()} engineering tools &amp; streaming reply...
                                  </span>
                                </div>
                              )}
                            </div>
                          </motion.article>
                        );
                      })}
                    </div>
                  )}

                  <div ref={scrollEndRef} />
                </motion.div>
              </AnimatePresence>
            )}
          </main>

          {/* Docked Compact Expandable AI Input Bar */}
          {activeProject && (
            <footer
              className="shrink-0 border-t border-[#E8ECF1] bg-[#FFFFFF]/95 backdrop-blur-xs px-3 sm:px-5 lg:px-7 py-2"
              data-testid="chat-composer-footer"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(true);
                }}
                onDragLeave={() => setIsDraggingFiles(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFiles(false);
                  if (e.dataTransfer.files?.length) {
                    void handleFilesAdded(e.dataTransfer.files);
                  }
                }}
                className="max-w-6xl mx-auto"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".c,.cpp,.cc,.h,.hpp,.ino,.py,.rs,.ts,.tsx,.js,.json,.ini,.toml,.yaml,.yml,.csv,.log,.md,.txt,.svg,.kicad_sch,.kicad_pcb,.png,.jpg,.jpeg,.webp,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) {
                      void handleFilesAdded(e.target.files);
                    }
                    e.target.value = '';
                  }}
                />

                <AnimatePresence>
                  {attachmentError && (
                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      transition={{ duration: 0.14 }}
                      className="mb-1.5 px-2.5 py-1 rounded-md bg-[#DC5555]/10 border border-[#DC5555]/30 text-xs text-[#DC5555] flex items-center justify-between gap-2"
                    >
                      <span>{attachmentError}</span>
                      <button
                        type="button"
                        onClick={() => setAttachmentError(null)}
                        className="text-[#DC5555] hover:opacity-80"
                        aria-label="Dismiss attachment error"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div
                  className={`relative rounded-lg bg-[#F7F8FA]/60 border border-[#E8ECF1] px-2 py-1 transition-all ${
                    isDraggingFiles
                      ? 'bg-white border-[#087EBA] ring-2 ring-[#087EBA]/25'
                      : 'focus-within:bg-white focus-within:ring-2 focus-within:ring-[#087EBA]/15 focus-within:border-[#087EBA]'
                  }`}
                >
                  <AnimatePresence>
                    {isDraggingFiles && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.12 }}
                        className="absolute inset-0 z-20 rounded-lg bg-[#087EBA]/10 border-2 border-dashed border-[#087EBA] flex items-center justify-center text-xs font-medium text-[#172033] pointer-events-none"
                      >
                        Drop source code, KiCad files, logs, images, or PDFs here
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <AnimatePresence>
                    {pendingAttachments.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        className="flex flex-wrap gap-1.5 px-0.5 pb-1.5 mb-1 border-b border-[#E8ECF1]"
                      >
                        {pendingAttachments.map((att) => (
                          <motion.div
                            key={att.id}
                            layout
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            transition={{ duration: 0.14 }}
                            className="inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded bg-white border border-[#E8ECF1] text-xs text-[#172033]"
                          >
                            {att.kind === 'binary' ? (
                              <FileImage className="w-3 h-3 text-[#087EBA] shrink-0" />
                            ) : (
                              <FileText className="w-3 h-3 text-[#64748B] shrink-0" />
                            )}
                            <span className="font-mono text-[11px] truncate max-w-[160px]">
                              {att.name}
                            </span>
                            <span className="font-mono text-[10px] text-[#8490A3]">
                              {formatFileSize(att.sizeBytes)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveAttachment(att.id)}
                              className="p-0.5 text-[#8490A3] hover:text-[#DC5555] rounded"
                              aria-label={`Remove ${att.name}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </motion.div>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="flex items-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isStreaming || pendingAttachments.length >= 4}
                      className="p-1.5 text-[#64748B] hover:text-[#087EBA] hover:bg-[#F7F8FA] rounded-md transition-colors disabled:opacity-40 shrink-0"
                      aria-label="Attach code, schematic, image, or PDF"
                      title="Attach code, logs, breadboard photo, or PDF"
                    >
                      <Paperclip className="w-3.5 h-3.5" />
                    </button>

                    <textarea
                      ref={composerTextareaRef}
                      rows={composerExpanded ? 4 : 1}
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          (e.key === 'Enter' && !e.shiftKey && !e.altKey) ||
                          (e.key === 'Enter' && (e.ctrlKey || e.metaKey))
                        ) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      placeholder={`Ask RoboMentor about ${activeProject.context.name} — wiring, firmware, or attach a file...`}
                      aria-label={`Prompt for ${activeSection.name}`}
                      className="flex-1 resize-none border-0 bg-transparent px-1 py-1 min-h-[30px] max-h-[140px] text-[13px] leading-snug text-[#172033] placeholder:text-[#8490A3] focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => setComposerExpanded((v) => !v)}
                      title={composerExpanded ? 'Collapse prompt editor' : 'Expand prompt editor'}
                      aria-label={composerExpanded ? 'Collapse prompt editor' : 'Expand prompt editor'}
                      className="p-1.5 text-[#64748B] hover:text-[#172033] hover:bg-[#F7F8FA] rounded-md transition-colors shrink-0"
                    >
                      {composerExpanded ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isStreaming ? (
                      <button
                        type="button"
                        onClick={handleStopStream}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#172033] hover:bg-[#1E293B] rounded-md whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!inputText.trim() && pendingAttachments.length === 0}
                        className="btn-3d-primary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white disabled:bg-[#E8ECF1] disabled:text-[#8490A3] disabled:shadow-none disabled:cursor-not-allowed rounded-md whitespace-nowrap shrink-0"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </button>
                    )}
                  </div>

                  {composerExpanded && (
                    <div className="mt-1 pt-1 border-t border-[#E8ECF1]/70 flex items-center justify-between text-[11px] text-[#8490A3] px-1">
                      <span>Enter to send · Shift+Enter for new line · Ctrl+K for commands</span>
                      <span className="hidden sm:inline font-mono tabular-nums">
                        {activeProject.pinnedArtifacts.length > 0
                          ? `${activeProject.pinnedArtifacts.length} pinned`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              </form>
            </footer>
          )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Modals */}
        <ProjectContextModal
          open={contextModal.open}
          mode={contextModal.mode}
          initialTab={contextModal.tab}
          activeSectionId={activeSectionId}
          project={activeProject}
          defaultPreferences={userPreferences}
          onClose={() => setContextModal((m) => ({ ...m, open: false }))}
          onCreateProject={handleCreateProject}
          onUpdateContext={handleUpdateContext}
          onUpdatePinnedArtifact={handleUpdatePinnedArtifact}
          onDeletePinnedArtifact={handleDeletePinnedArtifact}
          onRequestPinNew={() => setPinModal({ open: true, content: '' })}
          onJumpToSection={(sec) => handleSelectSection(sec)}
        />

        <PreferencesModal
          open={preferencesModal.open}
          mode={preferencesModal.mode}
          initialPreferences={userPreferences}
          userName={user?.displayName}
          saving={savingPreferences}
          onSave={handleSavePreferences}
          onClose={() => setPreferencesModal((m) => ({ ...m, open: false }))}
        />

        {activeProject && (
          <>
            <PinArtifactModal
              open={pinModal.open}
              sourceSection={activeSectionId}
              initialContent={pinModal.content}
              initialTitle={pinModal.title}
              initialKind={pinModal.kind}
              existingPins={activeProject.pinnedArtifacts}
              onClose={() => setPinModal({ open: false, content: '' })}
              onPinNew={handlePinNew}
              onUpdateExisting={handleUpdatePinnedArtifact}
            />

            <PromptEditorModal
              open={promptModalOpen}
              project={activeProject}
              sectionId={activeSectionId}
              staleReasons={staleInfo.reasons}
              onClose={() => setPromptModalOpen(false)}
              onSavePrompt={handleSaveCustomPrompt}
            />

            <ExportModal
              open={exportModalOpen}
              project={activeProject}
              activeSectionId={activeSectionId}
              memoryCount={projectScopedMemoryCount}
              pdfOptions={pdfOptions}
              onChangePdfOptions={setPdfOptions}
              onTriggerPdfPrint={handleTriggerPdfPrint}
              onClose={() => setExportModalOpen(false)}
            />

            <VersionHistorySidebar
              open={historySidebarOpen}
              project={activeProject}
              initialSelectedSnapshotId={initialHistorySnapshotId}
              onClose={() => {
                setHistorySidebarOpen(false);
                setInitialHistorySnapshotId(null);
              }}
              onCreateCheckpoint={handleCreateManualCheckpoint}
              onRevertSnapshot={handleRevertSnapshot}
            />
          </>
        )}

        <MemoryBankModal
          open={memoryModalOpen}
          projectId={activeProject?.id || ''}
          projectName={activeProject?.context.name || 'No Active Project'}
          activeSectionId={activeSectionId}
          memories={memories}
          onClose={() => setMemoryModalOpen(false)}
          onSaveMemory={handleSaveMemory}
          onDeleteMemory={handleDeleteMemory}
        />

        <CommandPaletteModal
          open={commandPaletteOpen}
          items={commandPaletteItems}
          onClose={() => setCommandPaletteOpen(false)}
          onSelectItem={handleSelectPaletteItem}
        />

        <AgentCopilotDrawer
          open={copilotOpen}
          activeProject={activeProject}
          workspaceMode={workspaceMode}
          messages={copilotMessages}
          inputValue={copilotInput}
          isStreaming={copilotStreaming}
          onChangeInput={setCopilotInput}
          onSend={(promptOverride) => void runCopilotTurn(promptOverride)}
          onStop={() => copilotAbortRef.current?.abort()}
          onClear={() => {
            if (!copilotStreaming) setCopilotMessages([]);
          }}
          onClose={() => setCopilotOpen(false)}
          onPinKicadArtifact={(draft) => {
            if (!activeProject) {
              setContextModal({ open: true, mode: 'create', tab: 'context' });
              return;
            }
            setPinModal({
              open: true,
              content: draft.content,
              title: draft.title,
              kind: draft.kind,
            });
          }}
          onPinGenericContent={(content) => {
            if (!activeProject) {
              setContextModal({ open: true, mode: 'create', tab: 'context' });
              return;
            }
            setPinModal({ open: true, content });
          }}
        />
      </div>

      {/* Dedicated Full-Project Formatted Print / PDF Document (mounted on export/print only) */}
      {activeProject && (exportModalOpen || printSessionActive) && (
        <ProjectPrintDocument
          project={activeProject}
          activeSectionId={activeSectionId}
          memories={memories}
          options={pdfOptions}
        />
      )}
    </MotionConfig>
  );
}
