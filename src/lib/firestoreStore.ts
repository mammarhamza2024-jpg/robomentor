import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AgentMemory,
  ChatAttachmentMeta,
  ChatMessage,
  PinnedArtifact,
  Project,
  ProjectContext,
  ProjectSnapshot,
  SectionId,
  SnapshotTrigger,
  UserPreferences,
} from '../types/workspace';
import {
  BLUEPRINT_LIMITS,
  clampSeenArtifactVersions,
  clampString,
  DEFAULT_USER_PREFERENCES,
  sanitizeFirestoreId,
  sanitizeProjectContext,
  sanitizeUserPreferences,
  VALID_ALLOCATION_STATUSES,
  VALID_ARTIFACT_KINDS,
  VALID_BOM_VERIFICATION_STATUSES,
  VALID_EXPERIENCE_LEVELS,
  VALID_INVENTORY_EVENT_TYPES,
  VALID_INVENTORY_VERIFICATION_SOURCES,
  VALID_MEMORY_CATEGORIES,
  VALID_MEMORY_CONFIDENCES,
  VALID_CUSTOM_COMPONENT_CATEGORIES,
  VALID_CUSTOM_VERIFICATION_SOURCES,
  VALID_MEMORY_SOURCES,
  VALID_SECTION_IDS,
  VALID_SNAPSHOT_TRIGGERS,
} from './blueprintValidation';
import { db, handleFirestoreError, OperationType } from './firebase';
import { createEmptyThreads } from './seedData';
import type { SnapshotRevertPlan } from './versionHistory';
import type {
  CustomComponentRecord,
  TrustedPinSpec,
  VerificationStatus,
  VisionComponentCategory,
} from './visionComponentDb';
import type {
  InventoryAllocation,
  InventoryEventRecord,
  InventoryEventType,
  InventoryRecord,
  InventoryVerificationSource,
  ProjectBomRecord,
} from './inventoryEngine';
import type { VirtualComponentType } from './virtualLabLibrary';

function toIsoString(val: unknown, fallback?: string): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.length > 0) {
    return val;
  }
  return fallback || new Date().toISOString();
}

const ATTACHMENT_MARKER_REGEX = /\n\n\[\[bf_att:(\[[\s\S]*?\])\]\]$/;

function encodeMessageContentWithAttachments(message: ChatMessage): string {
  const base = message.content || ' ';
  if (!message.attachments || message.attachments.length === 0) {
    return base;
  }
  const compact = message.attachments.slice(0, 4).map((a) => ({
    id: a.id,
    name: a.name,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    kind: a.kind,
  }));
  return `${base}\n\n[[bf_att:${JSON.stringify(compact)}]]`;
}

function decodeMessageContentWithAttachments(rawContent: string): {
  content: string;
  attachments?: ChatAttachmentMeta[];
} {
  const match = rawContent.match(ATTACHMENT_MARKER_REGEX);
  if (!match) {
    return { content: rawContent };
  }
  try {
    const parsed = JSON.parse(match[1]) as ChatAttachmentMeta[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return {
        content: rawContent.slice(0, match.index),
        attachments: parsed,
      };
    }
  } catch {
    // Keep raw content if marker is malformed
  }
  return { content: rawContent };
}

function buildProjectDocPayload(uid: string, context: ProjectContext, isCreate: boolean) {
  const clean = sanitizeProjectContext(context);
  const base = {
    name: clean.name,
    goal: clean.goal,
    targetBoards: clean.targetBoards,
    powerSourceAndRails: clean.powerSourceAndRails,
    sensorsAndActuators: clean.sensorsAndActuators,
    constraints: clean.constraints,
    experienceLevel: clean.experienceLevel,
    toolchain: clean.toolchain,
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ownerId: uid,
      ...base,
      createdAt: serverTimestamp(),
    };
  }
  return base;
}

function buildSnapshotDocPayload(
  uid: string,
  projectId: string,
  snapshot: ProjectSnapshot
) {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const cleanContext = sanitizeProjectContext(snapshot.context);
  const safeTrigger: SnapshotTrigger = VALID_SNAPSHOT_TRIGGERS.includes(snapshot.trigger)
    ? snapshot.trigger
    : 'context-edit';
  const safePins = snapshot.pinnedArtifacts
    .slice(0, BLUEPRINT_LIMITS.snapshotMaxArtifacts)
    .map((art) => ({
      id: sanitizeFirestoreId(art.id, 'pin'),
      title: clampString(art.title || 'Pinned Artifact', BLUEPRINT_LIMITS.artifactTitleMax),
      sourceSection: VALID_SECTION_IDS.includes(art.sourceSection)
        ? art.sourceSection
        : ('system-architecture' as SectionId),
      kind: VALID_ARTIFACT_KINDS.includes(art.kind) ? art.kind : 'notes',
      content: clampString(art.content || ' ', BLUEPRINT_LIMITS.artifactContentMax),
      version: Math.max(1, Math.floor(art.version || 1)),
      updatedAt: clampString(
        art.updatedAt || new Date().toISOString(),
        BLUEPRINT_LIMITS.clientTimestampMax
      ),
      changeSummary: clampString(art.changeSummary || '', BLUEPRINT_LIMITS.changeSummaryMax),
    }));

  return {
    ownerId: uid,
    projectId: safeProjectId,
    label: clampString(snapshot.label.trim() || 'Snapshot', BLUEPRINT_LIMITS.snapshotLabelMax),
    trigger: safeTrigger,
    context: cleanContext,
    pinnedArtifacts: safePins,
    clientTimestamp: clampString(
      snapshot.createdAt || new Date().toISOString(),
      BLUEPRINT_LIMITS.clientTimestampMax
    ),
    createdAt: serverTimestamp(),
  };
}

export async function ensureUserPrivateProfile(
  user: User,
  fallbackActiveProjectId: string,
  fallbackActiveSectionId: SectionId
): Promise<{
  activeProjectId: string;
  activeSectionId: SectionId;
  preferences: UserPreferences;
}> {
  const path = `users/${user.uid}/private/info`;
  const ref = doc(db, 'users', user.uid, 'private', 'info');

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const cleanEmail = clampString(user.email || '', BLUEPRINT_LIMITS.emailMax);
  const cleanName = clampString(user.displayName || 'Engineer', BLUEPRINT_LIMITS.displayNameMax);
  const cleanPhoto = clampString(user.photoURL || '', BLUEPRINT_LIMITS.photoUrlMax);
  const safeProjId = fallbackActiveProjectId
    ? sanitizeFirestoreId(fallbackActiveProjectId, 'proj')
    : '';
  const safeSecId = VALID_SECTION_IDS.includes(fallbackActiveSectionId)
    ? fallbackActiveSectionId
    : 'circuit-design';

  if (!snap.exists()) {
    const initialPrefs: UserPreferences = { ...DEFAULT_USER_PREFERENCES };
    try {
      await setDoc(ref, {
        uid: user.uid,
        email: cleanEmail,
        displayName: cleanName,
        photoUrl: cleanPhoto,
        activeProjectId: safeProjId,
        activeSectionId: safeSecId,
        defaultDifficulty: initialPrefs.defaultDifficulty,
        preferredBoards: initialPrefs.preferredBoards,
        preferredToolchain: initialPrefs.preferredToolchain,
        primaryFocus: initialPrefs.primaryFocus,
        onboardingCompleted: initialPrefs.onboardingCompleted,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        activeProjectId: safeProjId,
        activeSectionId: safeSecId,
        preferences: initialPrefs,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const data = snap.data();
  const rawStoredProjId = typeof data.activeProjectId === 'string' ? data.activeProjectId : '';
  const storedProjId = rawStoredProjId
    ? sanitizeFirestoreId(rawStoredProjId, 'proj')
    : safeProjId;
  const storedSecId =
    typeof data.activeSectionId === 'string' &&
    VALID_SECTION_IDS.includes(data.activeSectionId as SectionId)
      ? (data.activeSectionId as SectionId)
      : safeSecId;

  const hasLegacySchema =
    typeof data.onboardingCompleted !== 'boolean' ||
    typeof data.defaultDifficulty !== 'string' ||
    !VALID_EXPERIENCE_LEVELS.includes(data.defaultDifficulty as UserPreferences['defaultDifficulty']) ||
    typeof data.preferredBoards !== 'string' ||
    typeof data.preferredToolchain !== 'string' ||
    typeof data.primaryFocus !== 'string';

  const preferences = sanitizeUserPreferences({
    defaultDifficulty: VALID_EXPERIENCE_LEVELS.includes(
      data.defaultDifficulty as UserPreferences['defaultDifficulty']
    )
      ? (data.defaultDifficulty as UserPreferences['defaultDifficulty'])
      : DEFAULT_USER_PREFERENCES.defaultDifficulty,
    preferredBoards:
      typeof data.preferredBoards === 'string'
        ? data.preferredBoards
        : DEFAULT_USER_PREFERENCES.preferredBoards,
    preferredToolchain:
      typeof data.preferredToolchain === 'string'
        ? data.preferredToolchain
        : DEFAULT_USER_PREFERENCES.preferredToolchain,
    primaryFocus:
      typeof data.primaryFocus === 'string'
        ? data.primaryFocus
        : DEFAULT_USER_PREFERENCES.primaryFocus,
    onboardingCompleted: data.onboardingCompleted === true,
  });

  const profileUnchanged =
    !hasLegacySchema &&
    data.email === cleanEmail &&
    data.displayName === cleanName &&
    data.photoUrl === cleanPhoto &&
    data.activeProjectId === storedProjId &&
    data.activeSectionId === storedSecId &&
    data.defaultDifficulty === preferences.defaultDifficulty &&
    data.preferredBoards === preferences.preferredBoards &&
    data.preferredToolchain === preferences.preferredToolchain &&
    data.primaryFocus === preferences.primaryFocus &&
    data.onboardingCompleted === preferences.onboardingCompleted;

  if (!profileUnchanged) {
    try {
      await updateDoc(ref, {
        email: cleanEmail,
        displayName: cleanName,
        photoUrl: cleanPhoto,
        activeProjectId: storedProjId,
        activeSectionId: storedSecId,
        defaultDifficulty: preferences.defaultDifficulty,
        preferredBoards: preferences.preferredBoards,
        preferredToolchain: preferences.preferredToolchain,
        primaryFocus: preferences.primaryFocus,
        onboardingCompleted: preferences.onboardingCompleted,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  return {
    activeProjectId: storedProjId,
    activeSectionId: storedSecId,
    preferences,
  };
}

export async function fsUpdateUserPreferences(
  uid: string,
  preferences: UserPreferences
): Promise<UserPreferences> {
  const path = `users/${uid}/private/info`;
  const ref = doc(db, 'users', uid, 'private', 'info');
  const clean = sanitizeUserPreferences(preferences);
  try {
    await updateDoc(ref, {
      defaultDifficulty: clean.defaultDifficulty,
      preferredBoards: clean.preferredBoards,
      preferredToolchain: clean.preferredToolchain,
      primaryFocus: clean.primaryFocus,
      onboardingCompleted: clean.onboardingCompleted,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return clean;
}

export async function updateUserActiveSelection(
  uid: string,
  activeProjectId: string,
  activeSectionId: SectionId
): Promise<void> {
  const path = `users/${uid}/private/info`;
  const ref = doc(db, 'users', uid, 'private', 'info');
  try {
    await updateDoc(ref, {
      activeProjectId: activeProjectId ? sanitizeFirestoreId(activeProjectId, 'proj') : '',
      activeSectionId: VALID_SECTION_IDS.includes(activeSectionId)
        ? activeSectionId
        : 'circuit-design',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const MAX_CHILD_BATCH_OPS = 6;

export async function seedUserProjectsIfEmpty(
  uid: string,
  projectsToSeed: Project[]
): Promise<Project[]> {
  const projectsPath = `users/${uid}/projects`;
  let existingSnap;
  try {
    const q = query(collection(db, 'users', uid, 'projects'), where('ownerId', '==', uid));
    existingSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, projectsPath);
  }

  if (!existingSnap.empty) {
    return [];
  }

  const seededProjects: Project[] = [];

  for (const proj of projectsToSeed) {
    const safeProjectId = sanitizeFirestoreId(proj.id, 'proj');
    const projPath = `users/${uid}/projects/${safeProjectId}`;
    const projRef = doc(db, 'users', uid, 'projects', safeProjectId);

    // Commit the parent project first so all subcollection rules see an existing parent
    // without needing existsAfter/getAfter across large multi-project batches.
    try {
      await setDoc(projRef, buildProjectDocPayload(uid, proj.context, true));
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, projPath);
    }

    const childWrites: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown>; path: string }> = [];

    for (const art of proj.pinnedArtifacts) {
      const safeArtId = sanitizeFirestoreId(art.id, 'pin');
      const safeKind = VALID_ARTIFACT_KINDS.includes(art.kind) ? art.kind : 'notes';
      const safeSection = VALID_SECTION_IDS.includes(art.sourceSection)
        ? art.sourceSection
        : 'system-architecture';
      childWrites.push({
        ref: doc(db, 'users', uid, 'projects', safeProjectId, 'artifacts', safeArtId),
        path: `${projPath}/artifacts/${safeArtId}`,
        data: {
          ownerId: uid,
          projectId: safeProjectId,
          title: clampString((art.title || '').trim() || 'Pinned Artifact', BLUEPRINT_LIMITS.artifactTitleMax),
          sourceSection: safeSection,
          kind: safeKind,
          content: clampString(art.content || ' ', BLUEPRINT_LIMITS.artifactContentMax),
          version: Math.max(1, Math.floor(art.version || 1)),
          changeSummary: clampString(art.changeSummary || '', BLUEPRINT_LIMITS.changeSummaryMax),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const secId of VALID_SECTION_IDS) {
      const customPrompt = proj.customSectionPrompts[secId] || '';
      const seenVersions = proj.sectionSeenVersions[secId];
      if (customPrompt || (seenVersions && Object.keys(seenVersions).length > 0)) {
        childWrites.push({
          ref: doc(db, 'users', uid, 'projects', safeProjectId, 'sections', secId),
          path: `${projPath}/sections/${secId}`,
          data: {
            ownerId: uid,
            projectId: safeProjectId,
            sectionId: secId,
            customPrompt: clampString(customPrompt, BLUEPRINT_LIMITS.customPromptMax),
            seenArtifactVersions: clampSeenArtifactVersions(seenVersions || {}),
            updatedAt: serverTimestamp(),
          },
        });
      }

      const msgs = proj.threads[secId] || [];
      for (let idx = 0; idx < msgs.length; idx++) {
        const m = msgs[idx];
        const safeMsgId = sanitizeFirestoreId(m.id, `msg-${idx}`);
        childWrites.push({
          ref: doc(db, 'users', uid, 'projects', safeProjectId, 'messages', safeMsgId),
          path: `${projPath}/messages/${safeMsgId}`,
          data: {
            ownerId: uid,
            projectId: safeProjectId,
            sectionId: secId,
            role: m.role === 'user' ? 'user' : 'model',
            content: clampString(
              encodeMessageContentWithAttachments(m),
              BLUEPRINT_LIMITS.messageContentMax
            ),
            clientTimestamp: clampString(
              m.timestamp || new Date().toISOString(),
              BLUEPRINT_LIMITS.clientTimestampMax
            ),
            sequence: idx,
            isError: Boolean(m.isError),
            createdAt: serverTimestamp(),
          },
        });
      }
    }

    // Keep each batch <= MAX_CHILD_BATCH_OPS so total get()/exists() calls stay strictly <= 20.
    for (let i = 0; i < childWrites.length; i += MAX_CHILD_BATCH_OPS) {
      const slice = childWrites.slice(i, i + MAX_CHILD_BATCH_OPS);
      const batch = writeBatch(db);
      for (const item of slice) {
        batch.set(item.ref, item.data);
      }
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, slice[0]?.path || projPath);
      }
    }

    seededProjects.push({
      ...proj,
      id: safeProjectId,
    });
  }

  return seededProjects;
}

interface InternalProjectParts {
  base?: {
    id: string;
    createdAt: string;
    updatedAt: string;
    context: ProjectContext;
  };
  artifacts: PinnedArtifact[];
  customSectionPrompts: Partial<Record<SectionId, string>>;
  sectionSeenVersions: Partial<Record<SectionId, Record<string, number>>>;
  threads: Record<SectionId, ChatMessage[]>;
  snapshots: ProjectSnapshot[];
}

export function subscribeUserWorkspace(
  uid: string,
  onProjectsUpdated: (projects: Project[]) => void,
  onError: (err: Error) => void
): () => void {
  const projectMap = new Map<string, InternalProjectParts>();
  const childUnsubs = new Map<string, Array<() => void>>();

  const emitProjects = () => {
    const list: Project[] = [];
    for (const [, parts] of projectMap) {
      if (!parts.base) continue;
      list.push({
        id: parts.base.id,
        createdAt: parts.base.createdAt,
        updatedAt: parts.base.updatedAt,
        context: parts.base.context,
        pinnedArtifacts: parts.artifacts,
        threads: parts.threads,
        customSectionPrompts: parts.customSectionPrompts,
        sectionSeenVersions: parts.sectionSeenVersions,
        snapshots: parts.snapshots,
      });
    }
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    onProjectsUpdated(list);
  };

  const attachChildListeners = (projectId: string) => {
    if (childUnsubs.has(projectId)) return;

    const artPath = `users/${uid}/projects/${projectId}/artifacts`;
    const secPath = `users/${uid}/projects/${projectId}/sections`;
    const msgPath = `users/${uid}/projects/${projectId}/messages`;
    const snapPath = `users/${uid}/projects/${projectId}/snapshots`;

    const artQuery = query(collection(db, 'users', uid, 'projects', projectId, 'artifacts'), where('ownerId', '==', uid));
    const secQuery = query(collection(db, 'users', uid, 'projects', projectId, 'sections'), where('ownerId', '==', uid));
    const msgQuery = query(collection(db, 'users', uid, 'projects', projectId, 'messages'), where('ownerId', '==', uid));
    const snapQuery = query(collection(db, 'users', uid, 'projects', projectId, 'snapshots'), where('ownerId', '==', uid));

    const unsubArt = onSnapshot(
      artQuery,
      (snap) => {
        const entry = projectMap.get(projectId);
        if (!entry) return;
        const artifacts: PinnedArtifact[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || ''),
            sourceSection: (VALID_SECTION_IDS.includes(data.sourceSection)
              ? data.sourceSection
              : 'system-architecture') as SectionId,
            kind: (VALID_ARTIFACT_KINDS.includes(data.kind)
              ? data.kind
              : 'notes') as PinnedArtifact['kind'],
            content: String(data.content || ''),
            version: typeof data.version === 'number' ? data.version : 1,
            updatedAt: toIsoString(data.updatedAt),
            changeSummary: data.changeSummary ? String(data.changeSummary) : undefined,
          };
        });
        artifacts.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
        entry.artifacts = artifacts;
        emitProjects();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, artPath);
        } catch (err) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    );

    const unsubSec = onSnapshot(
      secQuery,
      (snap) => {
        const entry = projectMap.get(projectId);
        if (!entry) return;
        const customPrompts: Partial<Record<SectionId, string>> = {};
        const seenVersions: Partial<Record<SectionId, Record<string, number>>> = {};
        for (const d of snap.docs) {
          const data = d.data();
          const secId = d.id as SectionId;
          if (!VALID_SECTION_IDS.includes(secId)) continue;
          if (typeof data.customPrompt === 'string' && data.customPrompt.trim().length > 0) {
            customPrompts[secId] = data.customPrompt;
          }
          if (data.seenArtifactVersions && typeof data.seenArtifactVersions === 'object') {
            seenVersions[secId] = data.seenArtifactVersions as Record<string, number>;
          }
        }
        entry.customSectionPrompts = customPrompts;
        entry.sectionSeenVersions = seenVersions;
        emitProjects();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, secPath);
        } catch (err) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    );

    const unsubMsg = onSnapshot(
      msgQuery,
      (snap) => {
        const entry = projectMap.get(projectId);
        if (!entry) return;
        const grouped: Record<SectionId, Array<ChatMessage & { _seq: number }>> = {} as Record<
          SectionId,
          Array<ChatMessage & { _seq: number }>
        >;
        for (const s of VALID_SECTION_IDS) {
          grouped[s] = [];
        }
        for (const d of snap.docs) {
          const data = d.data();
          const secId = data.sectionId as SectionId;
          if (!VALID_SECTION_IDS.includes(secId)) continue;
          const decoded = decodeMessageContentWithAttachments(String(data.content || ''));
          grouped[secId].push({
            id: d.id,
            role: data.role === 'user' ? 'user' : 'model',
            content: decoded.content,
            attachments: decoded.attachments,
            timestamp: toIsoString(data.createdAt, String(data.clientTimestamp || '')),
            isError: Boolean(data.isError),
            _seq: typeof data.sequence === 'number' ? data.sequence : 0,
          });
        }
        const threads = createEmptyThreads();
        for (const s of VALID_SECTION_IDS) {
          grouped[s].sort((a, b) =>
            a._seq !== b._seq ? a._seq - b._seq : a.timestamp.localeCompare(b.timestamp)
          );
          threads[s] = grouped[s].map(({ _seq: _, ...rest }) => rest);
        }
        entry.threads = threads;
        emitProjects();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, msgPath);
        } catch (err) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    );

    const unsubSnap = onSnapshot(
      snapQuery,
      (snap) => {
        const entry = projectMap.get(projectId);
        if (!entry) return;
        const snapshots: ProjectSnapshot[] = snap.docs.map((d) => {
          const data = d.data();
          const rawCtx = (data.context || {}) as Partial<ProjectContext>;
          const rawPins = Array.isArray(data.pinnedArtifacts) ? data.pinnedArtifacts : [];
          return {
            id: d.id,
            projectId,
            label: String(data.label || 'Snapshot'),
            trigger: (VALID_SNAPSHOT_TRIGGERS.includes(data.trigger)
              ? data.trigger
              : 'context-edit') as SnapshotTrigger,
            context: sanitizeProjectContext({
              name: String(rawCtx.name || 'Untitled Hardware Project'),
              goal: String(rawCtx.goal || 'Hardware engineering workspace'),
              targetBoards: String(rawCtx.targetBoards || ''),
              powerSourceAndRails: String(rawCtx.powerSourceAndRails || ''),
              sensorsAndActuators: String(rawCtx.sensorsAndActuators || ''),
              constraints: String(rawCtx.constraints || ''),
              experienceLevel: (rawCtx.experienceLevel || 'Intermediate') as ProjectContext['experienceLevel'],
              toolchain: String(rawCtx.toolchain || ''),
            }),
            pinnedArtifacts: rawPins.map((p: Record<string, unknown>) => ({
              id: String(p.id || ''),
              title: String(p.title || ''),
              sourceSection: (VALID_SECTION_IDS.includes(p.sourceSection as SectionId)
                ? p.sourceSection
                : 'system-architecture') as SectionId,
              kind: (VALID_ARTIFACT_KINDS.includes(p.kind as PinnedArtifact['kind'])
                ? p.kind
                : 'notes') as PinnedArtifact['kind'],
              content: String(p.content || ''),
              version: typeof p.version === 'number' ? p.version : 1,
              updatedAt: String(p.updatedAt || ''),
              changeSummary: p.changeSummary ? String(p.changeSummary) : undefined,
            })),
            createdAt: toIsoString(data.createdAt, String(data.clientTimestamp || '')),
          };
        });
        snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        entry.snapshots = snapshots;
        emitProjects();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, snapPath);
        } catch (err) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    );

    childUnsubs.set(projectId, [unsubArt, unsubSec, unsubMsg, unsubSnap]);
  };

  const projectsPath = `users/${uid}/projects`;
  const projectsQuery = query(collection(db, 'users', uid, 'projects'), where('ownerId', '==', uid));

  const unsubProjects = onSnapshot(
    projectsQuery,
    (snap) => {
      const seenIds = new Set<string>();
      for (const d of snap.docs) {
        seenIds.add(d.id);
        const data = d.data();
        const existing = projectMap.get(d.id) || {
          artifacts: [],
          customSectionPrompts: {},
          sectionSeenVersions: {},
          threads: createEmptyThreads(),
          snapshots: [],
        };
        existing.base = {
          id: d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
          context: {
            name: String(data.name || ''),
            goal: String(data.goal || ''),
            targetBoards: String(data.targetBoards || ''),
            powerSourceAndRails: String(data.powerSourceAndRails || ''),
            sensorsAndActuators: String(data.sensorsAndActuators || ''),
            constraints: String(data.constraints || ''),
            experienceLevel: (data.experienceLevel || 'Intermediate') as ProjectContext['experienceLevel'],
            toolchain: String(data.toolchain || ''),
          },
        };
        projectMap.set(d.id, existing);
        attachChildListeners(d.id);
      }

      for (const oldId of Array.from(projectMap.keys())) {
        if (!seenIds.has(oldId)) {
          projectMap.delete(oldId);
          const unsubs = childUnsubs.get(oldId);
          if (unsubs) {
            unsubs.forEach((fn) => fn());
            childUnsubs.delete(oldId);
          }
        }
      }

      emitProjects();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, projectsPath);
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );

  return () => {
    unsubProjects();
    for (const unsubs of childUnsubs.values()) {
      unsubs.forEach((fn) => fn());
    }
    childUnsubs.clear();
  };
}

export async function fsCreateProject(uid: string, project: Project): Promise<void> {
  const safeId = sanitizeFirestoreId(project.id, 'proj');
  const path = `users/${uid}/projects/${safeId}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', uid, 'projects', safeId),
      buildProjectDocPayload(uid, project.context, true)
    );
    const initialSnap = project.snapshots?.[0];
    if (initialSnap) {
      const safeSnapId = sanitizeFirestoreId(initialSnap.id, 'snap');
      batch.set(
        doc(db, 'users', uid, 'projects', safeId, 'snapshots', safeSnapId),
        buildSnapshotDocPayload(uid, safeId, initialSnap)
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsUpdateProjectContext(
  uid: string,
  projectId: string,
  context: ProjectContext
): Promise<void> {
  const safeId = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/projects/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'projects', safeId), buildProjectDocPayload(uid, context, false));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsCreateProjectSnapshot(
  uid: string,
  projectId: string,
  snapshot: ProjectSnapshot
): Promise<void> {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const safeSnapId = sanitizeFirestoreId(snapshot.id, 'snap');
  const path = `users/${uid}/projects/${safeProjectId}/snapshots/${safeSnapId}`;
  try {
    await setDoc(
      doc(db, 'users', uid, 'projects', safeProjectId, 'snapshots', safeSnapId),
      buildSnapshotDocPayload(uid, safeProjectId, snapshot)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsRevertProjectFromSnapshot(
  uid: string,
  projectId: string,
  plan: SnapshotRevertPlan
): Promise<void> {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/projects/${safeProjectId}`;
  try {
    const headerBatch = writeBatch(db);
    headerBatch.update(
      doc(db, 'users', uid, 'projects', safeProjectId),
      buildProjectDocPayload(uid, plan.updatedProject.context, false)
    );

    const safeSnapId = sanitizeFirestoreId(plan.safetySnapshot.id, 'snap');
    headerBatch.set(
      doc(db, 'users', uid, 'projects', safeProjectId, 'snapshots', safeSnapId),
      buildSnapshotDocPayload(uid, safeProjectId, plan.safetySnapshot)
    );
    await headerBatch.commit();

    const childOps: Array<() => { type: 'set' | 'update' | 'delete'; ref: ReturnType<typeof doc>; data?: Record<string, unknown> }> = [];

    for (const item of plan.upsertArtifacts) {
      const safeArtId = sanitizeFirestoreId(item.artifact.id, 'pin');
      const artRef = doc(db, 'users', uid, 'projects', safeProjectId, 'artifacts', safeArtId);
      if (item.isCreate) {
        const safeKind = VALID_ARTIFACT_KINDS.includes(item.artifact.kind)
          ? item.artifact.kind
          : 'notes';
        const safeSection = VALID_SECTION_IDS.includes(item.artifact.sourceSection)
          ? item.artifact.sourceSection
          : 'system-architecture';
        childOps.push(() => ({
          type: 'set',
          ref: artRef,
          data: {
            ownerId: uid,
            projectId: safeProjectId,
            title: clampString(item.artifact.title, BLUEPRINT_LIMITS.artifactTitleMax),
            sourceSection: safeSection,
            kind: safeKind,
            content: clampString(item.artifact.content, BLUEPRINT_LIMITS.artifactContentMax),
            version: Math.max(1, Math.floor(item.artifact.version)),
            changeSummary: clampString(item.artifact.changeSummary || '', BLUEPRINT_LIMITS.changeSummaryMax),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        }));
      } else {
        childOps.push(() => ({
          type: 'update',
          ref: artRef,
          data: {
            title: clampString(item.artifact.title, BLUEPRINT_LIMITS.artifactTitleMax),
            content: clampString(item.artifact.content, BLUEPRINT_LIMITS.artifactContentMax),
            changeSummary: clampString(item.artifact.changeSummary || '', BLUEPRINT_LIMITS.changeSummaryMax),
            version: Math.max(1, Math.floor(item.artifact.version)),
            updatedAt: serverTimestamp(),
          },
        }));
      }
    }

    for (const delId of plan.deleteArtifactIds) {
      const safeDelId = sanitizeFirestoreId(delId, 'pin');
      const delRef = doc(db, 'users', uid, 'projects', safeProjectId, 'artifacts', safeDelId);
      childOps.push(() => ({ type: 'delete', ref: delRef }));
    }

    for (let i = 0; i < childOps.length; i += MAX_CHILD_BATCH_OPS) {
      const batch = writeBatch(db);
      for (const mkOp of childOps.slice(i, i + MAX_CHILD_BATCH_OPS)) {
        const op = mkOp();
        if (op.type === 'set' && op.data) batch.set(op.ref, op.data);
        else if (op.type === 'update' && op.data) batch.update(op.ref, op.data);
        else if (op.type === 'delete') batch.delete(op.ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsCreatePinnedArtifact(
  uid: string,
  projectId: string,
  artifact: PinnedArtifact,
  seenVersions: Record<string, number>,
  customPrompt: string
): Promise<void> {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const safeArtId = sanitizeFirestoreId(artifact.id, 'pin');
  const path = `users/${uid}/projects/${safeProjectId}/artifacts/${safeArtId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'projects', safeProjectId, 'artifacts', safeArtId), {
      ownerId: uid,
      projectId: safeProjectId,
      title: clampString(artifact.title, BLUEPRINT_LIMITS.artifactTitleMax),
      sourceSection: artifact.sourceSection,
      kind: artifact.kind,
      content: clampString(artifact.content, BLUEPRINT_LIMITS.artifactContentMax),
      version: Math.max(1, Math.floor(artifact.version)),
      changeSummary: clampString(artifact.changeSummary || '', BLUEPRINT_LIMITS.changeSummaryMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', uid, 'projects', safeProjectId, 'sections', artifact.sourceSection), {
      ownerId: uid,
      projectId: safeProjectId,
      sectionId: artifact.sourceSection,
      customPrompt: clampString(customPrompt, BLUEPRINT_LIMITS.customPromptMax),
      seenArtifactVersions: clampSeenArtifactVersions(seenVersions),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsUpdatePinnedArtifact(
  uid: string,
  projectId: string,
  artifact: PinnedArtifact,
  activeSectionId: SectionId,
  seenVersions: Record<string, number>,
  customPrompt: string
): Promise<void> {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const safeArtId = sanitizeFirestoreId(artifact.id, 'pin');
  const path = `users/${uid}/projects/${safeProjectId}/artifacts/${safeArtId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid, 'projects', safeProjectId, 'artifacts', safeArtId), {
      title: clampString(artifact.title, BLUEPRINT_LIMITS.artifactTitleMax),
      content: clampString(artifact.content, BLUEPRINT_LIMITS.artifactContentMax),
      changeSummary: clampString(artifact.changeSummary || '', BLUEPRINT_LIMITS.changeSummaryMax),
      version: Math.max(1, Math.floor(artifact.version)),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', uid, 'projects', safeProjectId, 'sections', activeSectionId), {
      ownerId: uid,
      projectId: safeProjectId,
      sectionId: activeSectionId,
      customPrompt: clampString(customPrompt, BLUEPRINT_LIMITS.customPromptMax),
      seenArtifactVersions: clampSeenArtifactVersions(seenVersions),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsDeletePinnedArtifact(
  uid: string,
  projectId: string,
  artifactId: string
): Promise<void> {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const safeArtId = sanitizeFirestoreId(artifactId, 'pin');
  const path = `users/${uid}/projects/${safeProjectId}/artifacts/${safeArtId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'projects', safeProjectId, 'artifacts', safeArtId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsSaveSectionState(
  uid: string,
  projectId: string,
  sectionId: SectionId,
  customPrompt: string,
  seenVersions: Record<string, number>
): Promise<void> {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/projects/${safeProjectId}/sections/${sectionId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'projects', safeProjectId, 'sections', sectionId), {
      ownerId: uid,
      projectId: safeProjectId,
      sectionId,
      customPrompt: clampString(customPrompt, BLUEPRINT_LIMITS.customPromptMax),
      seenArtifactVersions: clampSeenArtifactVersions(seenVersions),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsSaveMessagesAndSeen(
  uid: string,
  projectId: string,
  sectionId: SectionId,
  messages: Array<{ message: ChatMessage; sequence: number }>,
  customPrompt?: string,
  seenVersions?: Record<string, number>
): Promise<void> {
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/projects/${safeProjectId}/messages`;
  try {
    const batch = writeBatch(db);
    for (const item of messages) {
      const safeMsgId = sanitizeFirestoreId(item.message.id, 'msg');
      batch.set(doc(db, 'users', uid, 'projects', safeProjectId, 'messages', safeMsgId), {
        ownerId: uid,
        projectId: safeProjectId,
        sectionId,
        role: item.message.role === 'user' ? 'user' : 'model',
        content: clampString(
          encodeMessageContentWithAttachments(item.message),
          BLUEPRINT_LIMITS.messageContentMax
        ),
        clientTimestamp: clampString(
          item.message.timestamp || new Date().toISOString(),
          BLUEPRINT_LIMITS.clientTimestampMax
        ),
        sequence: Math.max(0, Math.floor(item.sequence)),
        isError: Boolean(item.message.isError),
        createdAt: serverTimestamp(),
      });
    }
    if (seenVersions !== undefined) {
      batch.set(doc(db, 'users', uid, 'projects', safeProjectId, 'sections', sectionId), {
        ownerId: uid,
        projectId: safeProjectId,
        sectionId,
        customPrompt: clampString(customPrompt || '', BLUEPRINT_LIMITS.customPromptMax),
        seenArtifactVersions: clampSeenArtifactVersions(seenVersions),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsClearSectionMessages(
  uid: string,
  projectId: string,
  messageIds: string[]
): Promise<void> {
  if (messageIds.length === 0) return;
  const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/projects/${safeProjectId}/messages`;
  try {
    let batch = writeBatch(db);
    let count = 0;
    for (const msgId of messageIds) {
      const safeMsgId = sanitizeFirestoreId(msgId, 'msg');
      batch.delete(doc(db, 'users', uid, 'projects', safeProjectId, 'messages', safeMsgId));
      count++;
      if (count >= MAX_CHILD_BATCH_OPS) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    }
    if (count > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedUserMemoriesIfEmpty(
  uid: string,
  memoriesToSeed: AgentMemory[],
  knownProjectIds: Set<string>
): Promise<void> {
  const path = `users/${uid}/memories`;
  let snap;
  try {
    const q = query(collection(db, 'users', uid, 'memories'), where('ownerId', '==', uid));
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  if (!snap.empty || memoriesToSeed.length === 0) return;

  try {
    let batch = writeBatch(db);
    let count = 0;
    for (const mem of memoriesToSeed) {
      const safeId = sanitizeFirestoreId(mem.id, 'mem');
      const safeProj = mem.projectId ? sanitizeFirestoreId(mem.projectId, 'proj') : '';
      if (safeProj && !knownProjectIds.has(safeProj)) continue;
      batch.set(doc(db, 'users', uid, 'memories', safeId), {
        ownerId: uid,
        projectId: safeProj,
        category: VALID_MEMORY_CATEGORIES.includes(mem.category) ? mem.category : 'hardware-decision',
        title: clampString(mem.title || 'Engineering Note', BLUEPRINT_LIMITS.memoryTitleMax),
        content: clampString(mem.content || ' ', BLUEPRINT_LIMITS.memoryContentMax),
        confidence: VALID_MEMORY_CONFIDENCES.includes(mem.confidence) ? mem.confidence : 'explicit',
        sourceSection: VALID_MEMORY_SOURCES.includes(mem.sourceSection) ? mem.sourceSection : 'global',
        useCount: Math.max(0, Math.min(BLUEPRINT_LIMITS.memoryUseCountMax, Math.floor(mem.useCount || 0))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count++;
      if (count >= MAX_CHILD_BATCH_OPS) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    }
    if (count > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserMemories(
  uid: string,
  onMemoriesUpdated: (memories: AgentMemory[]) => void,
  onError: (err: Error) => void
): () => void {
  const memPath = `users/${uid}/memories`;
  const memQuery = query(collection(db, 'users', uid, 'memories'), where('ownerId', '==', uid));
  return onSnapshot(
    memQuery,
    (snap) => {
      const list: AgentMemory[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          projectId: typeof data.projectId === 'string' ? data.projectId : '',
          category: (VALID_MEMORY_CATEGORIES.includes(data.category)
            ? data.category
            : 'hardware-decision') as AgentMemory['category'],
          title: String(data.title || ''),
          content: String(data.content || ''),
          confidence: (VALID_MEMORY_CONFIDENCES.includes(data.confidence)
            ? data.confidence
            : 'inferred') as AgentMemory['confidence'],
          sourceSection: (VALID_MEMORY_SOURCES.includes(data.sourceSection)
            ? data.sourceSection
            : 'global') as AgentMemory['sourceSection'],
          useCount: typeof data.useCount === 'number' ? data.useCount : 0,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onMemoriesUpdated(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, memPath);
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );
}

export async function fsUpsertMemory(
  uid: string,
  memory: AgentMemory,
  isCreate: boolean
): Promise<void> {
  const safeId = sanitizeFirestoreId(memory.id, 'mem');
  const safeProj = memory.projectId ? sanitizeFirestoreId(memory.projectId, 'proj') : '';
  const path = `users/${uid}/memories/${safeId}`;
  const ref = doc(db, 'users', uid, 'memories', safeId);
  try {
    const safeCategory = VALID_MEMORY_CATEGORIES.includes(memory.category)
      ? memory.category
      : 'hardware-decision';
    const safeConfidence = VALID_MEMORY_CONFIDENCES.includes(memory.confidence)
      ? memory.confidence
      : 'inferred';
    const safeSource = VALID_MEMORY_SOURCES.includes(memory.sourceSection)
      ? memory.sourceSection
      : 'global';

    if (isCreate) {
      await setDoc(ref, {
        ownerId: uid,
        projectId: safeProj,
        category: safeCategory,
        title: clampString(memory.title.trim() || 'Engineering Note', BLUEPRINT_LIMITS.memoryTitleMax),
        content: clampString(memory.content.trim() || ' ', BLUEPRINT_LIMITS.memoryContentMax),
        confidence: safeConfidence,
        sourceSection: safeSource,
        useCount: Math.max(0, Math.min(BLUEPRINT_LIMITS.memoryUseCountMax, Math.floor(memory.useCount || 0))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        projectId: safeProj,
        category: safeCategory,
        title: clampString(memory.title.trim() || 'Engineering Note', BLUEPRINT_LIMITS.memoryTitleMax),
        content: clampString(memory.content.trim() || ' ', BLUEPRINT_LIMITS.memoryContentMax),
        confidence: safeConfidence,
        sourceSection: safeSource,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function fsIncrementMemoryUseCounts(
  uid: string,
  memoryIds: string[]
): Promise<void> {
  if (memoryIds.length === 0) return;
  const path = `users/${uid}/memories`;
  try {
    const batch = writeBatch(db);
    for (const id of memoryIds.slice(0, 12)) {
      const safeId = sanitizeFirestoreId(id, 'mem');
      batch.update(doc(db, 'users', uid, 'memories', safeId), {
        useCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Non-fatal if a memory was concurrently deleted; keep workspace responsive
  }
}

export async function fsDeleteMemory(uid: string, memoryId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(memoryId, 'mem');
  const path = `users/${uid}/memories/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_PIN_DIRECTIONS = new Set(['power', 'ground', 'input', 'output', 'bidirectional', 'bus']);

function sanitizeCustomComponentPins(pins: TrustedPinSpec[] | undefined): TrustedPinSpec[] {
  if (!Array.isArray(pins)) return [];
  return pins
    .filter((p) => p && typeof p.pinName === 'string' && p.pinName.trim().length > 0)
    .slice(0, BLUEPRINT_LIMITS.customCompPinsMax)
    .map((p) => ({
      pinName: clampString(p.pinName.trim(), 80),
      pinFunction: clampString((p.pinFunction || 'Signal / I/O').trim(), 240),
      voltage: clampString((p.voltage || 'Verify datasheet').trim(), 80),
      direction: VALID_PIN_DIRECTIONS.has(p.direction) ? p.direction : 'bidirectional',
    }));
}

function clampStringList(arr: string[] | undefined, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .slice(0, maxItems)
    .map((s) => clampString(s.trim(), maxLen));
}

export function subscribeUserCustomComponents(
  uid: string,
  onUpdated: (items: CustomComponentRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const colPath = `users/${uid}/customComponents`;
  const q = query(collection(db, 'users', uid, 'customComponents'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: CustomComponentRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const cat = (VALID_CUSTOM_COMPONENT_CATEGORIES as readonly string[]).includes(String(data.category))
          ? (data.category as VisionComponentCategory)
          : 'IC / Logic';
        const vSrc = (VALID_CUSTOM_VERIFICATION_SOURCES as readonly string[]).includes(
          String(data.verificationSource)
        )
          ? (data.verificationSource as CustomComponentRecord['verificationSource'])
          : 'user-confirmed';
        return {
          id: d.id,
          name: String(data.name || ''),
          modelNumber: String(data.modelNumber || ''),
          category: cat,
          manufacturer: String(data.manufacturer || ''),
          operatingVoltage: String(data.operatingVoltage || ''),
          logicVoltage: String(data.logicVoltage || ''),
          currentRating: String(data.currentRating || ''),
          electricalSpecs: String(data.electricalSpecs || ''),
          pins: sanitizeCustomComponentPins(data.pins as TrustedPinSpec[]),
          datasheetUrl: String(data.datasheetUrl || ''),
          compatibilityNotes: String(data.compatibilityNotes || ''),
          visibleMarkings: clampStringList(data.visibleMarkings as string[], 20, 120),
          visuallySimilarVariants: clampStringList(data.visuallySimilarVariants as string[], 16, 140),
          requiredLibraries: clampStringList(data.requiredLibraries as string[], 16, 120),
          externalPowerRequired: Boolean(data.externalPowerRequired),
          estimatedPricePkr: typeof data.estimatedPricePkr === 'number' ? data.estimatedPricePkr : 350,
          verificationSource: vSrc,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onUpdated(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );
}

export async function fsUpsertCustomComponent(
  uid: string,
  record: CustomComponentRecord
): Promise<void> {
  const safeId = sanitizeFirestoreId(record.id, 'comp');
  const path = `users/${uid}/customComponents/${safeId}`;
  const ref = doc(db, 'users', uid, 'customComponents', safeId);

  const safeCategory = (VALID_CUSTOM_COMPONENT_CATEGORIES as readonly string[]).includes(record.category)
    ? record.category
    : 'IC / Logic';
  const safeSource = (VALID_CUSTOM_VERIFICATION_SOURCES as readonly string[]).includes(record.verificationSource)
    ? record.verificationSource
    : 'user-confirmed';

  const mutableFields = {
    name: clampString(record.name.trim() || 'Custom Component', BLUEPRINT_LIMITS.customCompNameMax),
    modelNumber: clampString(record.modelNumber.trim() || record.name.trim() || 'Generic', BLUEPRINT_LIMITS.customCompModelMax),
    category: safeCategory,
    manufacturer: clampString(record.manufacturer || 'Generic', BLUEPRINT_LIMITS.customCompManufacturerMax),
    operatingVoltage: clampString(record.operatingVoltage || '3.3V–5V', BLUEPRINT_LIMITS.customCompVoltageMax),
    logicVoltage: clampString(record.logicVoltage || record.operatingVoltage || '3.3V / 5V', BLUEPRINT_LIMITS.customCompVoltageMax),
    currentRating: clampString(record.currentRating || '', BLUEPRINT_LIMITS.customCompVoltageMax),
    electricalSpecs: clampString(record.electricalSpecs || '', BLUEPRINT_LIMITS.customCompSpecsMax),
    pins: sanitizeCustomComponentPins(record.pins),
    datasheetUrl: clampString(record.datasheetUrl || '', BLUEPRINT_LIMITS.customCompDatasheetMax),
    compatibilityNotes: clampString(record.compatibilityNotes || '', BLUEPRINT_LIMITS.customCompCompatMax),
    visibleMarkings: clampStringList(record.visibleMarkings, BLUEPRINT_LIMITS.customCompMarkingsMax, 120),
    visuallySimilarVariants: clampStringList(record.visuallySimilarVariants, 16, 140),
    requiredLibraries: clampStringList(record.requiredLibraries, 16, 120),
    externalPowerRequired: Boolean(record.externalPowerRequired),
    estimatedPricePkr: Math.max(0, Math.min(1000000, Math.round(Number(record.estimatedPricePkr || 0) || 0))),
    verificationSource: safeSource,
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, mutableFields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsDeleteCustomComponent(uid: string, componentId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(componentId, 'comp');
  const path = `users/${uid}/customComponents/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customComponents', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserInventory(
  uid: string,
  onUpdated: (items: InventoryRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const colPath = `users/${uid}/inventory`;
  const q = query(
    collection(db, 'users', uid, 'inventory'),
    where('ownerId', '==', uid),
    limit(250)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: InventoryRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const cat = (VALID_CUSTOM_COMPONENT_CATEGORIES as readonly string[]).includes(
          String(data.category)
        )
          ? (data.category as VisionComponentCategory)
          : 'IC / Logic';
        const vSrc = (VALID_INVENTORY_VERIFICATION_SOURCES as readonly string[]).includes(
          String(data.verificationSource)
        )
          ? (data.verificationSource as InventoryVerificationSource)
          : 'user-confirmed';
        const pins = sanitizeCustomComponentPins(data.pins as TrustedPinSpec[]);
        const rawPinNames = clampStringList(
          data.pinNames as string[],
          BLUEPRINT_LIMITS.customCompPinsMax,
          80
        );
        return {
          id: d.id,
          componentKey: String(data.componentKey || d.id),
          customComponentId: String(data.customComponentId || ''),
          name: String(data.name || ''),
          modelNumber: String(data.modelNumber || ''),
          category: cat,
          manufacturer: String(data.manufacturer || ''),
          operatingVoltage: String(data.operatingVoltage || ''),
          logicVoltage: String(data.logicVoltage || ''),
          currentRating: String(data.currentRating || ''),
          specifications: String(data.specifications || ''),
          pins,
          pinNames: rawPinNames.length > 0 ? rawPinNames : pins.map((p) => p.pinName),
          totalQuantity:
            typeof data.totalQuantity === 'number' ? Math.max(0, Math.floor(data.totalQuantity)) : 0,
          estimatedPricePkr:
            typeof data.estimatedPricePkr === 'number'
              ? Math.max(0, Math.floor(data.estimatedPricePkr))
              : 0,
          compatibleAlternatives: clampStringList(
            data.compatibleAlternatives as string[],
            BLUEPRINT_LIMITS.inventoryAltsMax,
            140
          ),
          datasheetUrl: String(data.datasheetUrl || ''),
          visibleMarkings: clampStringList(
            data.visibleMarkings as string[],
            BLUEPRINT_LIMITS.customCompMarkingsMax,
            120
          ),
          verificationSource: vSrc,
          virtualLabType:
            typeof data.virtualLabType === 'string' && data.virtualLabType.length > 0
              ? (data.virtualLabType as VirtualComponentType)
              : null,
          notes: String(data.notes || ''),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onUpdated(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );
}

export async function fsUpsertInventoryItem(
  uid: string,
  item: InventoryRecord
): Promise<void> {
  const safeId = sanitizeFirestoreId(item.id, 'inv');
  const path = `users/${uid}/inventory/${safeId}`;
  const ref = doc(db, 'users', uid, 'inventory', safeId);

  const safeCategory = (VALID_CUSTOM_COMPONENT_CATEGORIES as readonly string[]).includes(
    item.category
  )
    ? item.category
    : 'IC / Logic';
  const safeSource = (VALID_INVENTORY_VERIFICATION_SOURCES as readonly string[]).includes(
    item.verificationSource
  )
    ? item.verificationSource
    : 'user-confirmed';
  const cleanPins = sanitizeCustomComponentPins(item.pins);
  const cleanPinNames = clampStringList(
    item.pinNames.length > 0 ? item.pinNames : cleanPins.map((p) => p.pinName),
    BLUEPRINT_LIMITS.customCompPinsMax,
    80
  );

  const mutableFields = {
    componentKey: clampString(
      (item.componentKey || safeId).trim() || safeId,
      BLUEPRINT_LIMITS.inventoryKeyMax
    ),
    customComponentId: item.customComponentId
      ? sanitizeFirestoreId(item.customComponentId, 'comp')
      : '',
    name: clampString(item.name.trim() || 'Component', BLUEPRINT_LIMITS.customCompNameMax),
    modelNumber: clampString(
      item.modelNumber.trim() || item.name.trim() || 'Generic',
      BLUEPRINT_LIMITS.customCompModelMax
    ),
    category: safeCategory,
    manufacturer: clampString(
      item.manufacturer || 'Generic',
      BLUEPRINT_LIMITS.customCompManufacturerMax
    ),
    operatingVoltage: clampString(
      item.operatingVoltage || '',
      BLUEPRINT_LIMITS.customCompVoltageMax
    ),
    logicVoltage: clampString(
      item.logicVoltage || item.operatingVoltage || '',
      BLUEPRINT_LIMITS.customCompVoltageMax
    ),
    currentRating: clampString(item.currentRating || '', BLUEPRINT_LIMITS.customCompVoltageMax),
    specifications: clampString(item.specifications || '', BLUEPRINT_LIMITS.customCompSpecsMax),
    pins: cleanPins,
    pinNames: cleanPinNames,
    totalQuantity: Math.max(
      0,
      Math.min(BLUEPRINT_LIMITS.inventoryQtyMax, Math.floor(Number(item.totalQuantity) || 0))
    ),
    estimatedPricePkr: Math.max(
      0,
      Math.min(BLUEPRINT_LIMITS.inventoryPriceMax, Math.round(Number(item.estimatedPricePkr) || 0))
    ),
    compatibleAlternatives: clampStringList(
      item.compatibleAlternatives,
      BLUEPRINT_LIMITS.inventoryAltsMax,
      140
    ),
    datasheetUrl: clampString(item.datasheetUrl || '', BLUEPRINT_LIMITS.customCompDatasheetMax),
    visibleMarkings: clampStringList(
      item.visibleMarkings,
      BLUEPRINT_LIMITS.customCompMarkingsMax,
      120
    ),
    verificationSource: safeSource,
    virtualLabType: clampString(item.virtualLabType || '', BLUEPRINT_LIMITS.inventoryLabTypeMax),
    notes: clampString(item.notes || '', BLUEPRINT_LIMITS.inventoryNotesMax),
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, mutableFields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsDeleteInventoryItem(uid: string, inventoryId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(inventoryId, 'inv');
  const path = `users/${uid}/inventory/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'inventory', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function buildBomMutablePayload(item: ProjectBomRecord) {
  const safeCategory = (VALID_CUSTOM_COMPONENT_CATEGORIES as readonly string[]).includes(
    item.category
  )
    ? item.category
    : 'IC / Logic';
  const safeVerStatus = (VALID_BOM_VERIFICATION_STATUSES as readonly string[]).includes(
    item.verificationStatus
  )
    ? item.verificationStatus
    : 'user-confirmed';

  return {
    componentKey: clampString(
      (item.componentKey || item.id).trim() || 'custom',
      BLUEPRINT_LIMITS.inventoryKeyMax
    ),
    name: clampString(item.name.trim() || 'Required Component', BLUEPRINT_LIMITS.customCompNameMax),
    modelNumber: clampString(
      item.modelNumber.trim() || item.name.trim() || 'Verify model',
      BLUEPRINT_LIMITS.customCompModelMax
    ),
    category: safeCategory,
    requiredQuantity: Math.max(
      1,
      Math.min(BLUEPRINT_LIMITS.inventoryQtyMax, Math.floor(Number(item.requiredQuantity) || 1))
    ),
    specifications: clampString(item.specifications || '', BLUEPRINT_LIMITS.customCompSpecsMax),
    voltageRating: clampString(item.voltageRating || '', BLUEPRINT_LIMITS.customCompVoltageMax),
    currentRating: clampString(item.currentRating || '', BLUEPRINT_LIMITS.customCompVoltageMax),
    pinNames: clampStringList(item.pinNames, BLUEPRINT_LIMITS.customCompPinsMax, 80),
    estimatedPricePkr: Math.max(
      0,
      Math.min(BLUEPRINT_LIMITS.inventoryPriceMax, Math.round(Number(item.estimatedPricePkr) || 0))
    ),
    compatibleAlternatives: clampStringList(
      item.compatibleAlternatives,
      BLUEPRINT_LIMITS.inventoryAltsMax,
      140
    ),
    datasheetUrl: clampString(item.datasheetUrl || '', BLUEPRINT_LIMITS.customCompDatasheetMax),
    virtualLabType: clampString(item.virtualLabType || '', BLUEPRINT_LIMITS.inventoryLabTypeMax),
    isEssential: Boolean(item.isEssential),
    verificationStatus: safeVerStatus,
    substitutedInventoryId: item.substitutedInventoryId
      ? sanitizeFirestoreId(item.substitutedInventoryId, 'inv')
      : '',
    substitutedName: clampString(item.substitutedName || '', BLUEPRINT_LIMITS.customCompNameMax),
    notes: clampString(item.notes || '', BLUEPRINT_LIMITS.inventoryNotesMax),
    updatedAt: serverTimestamp(),
  };
}

export function subscribeProjectBomItems(
  uid: string,
  projectId: string,
  onUpdated: (items: ProjectBomRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const safeProjId = sanitizeFirestoreId(projectId, 'proj');
  const colPath = `users/${uid}/projects/${safeProjId}/bomItems`;
  const q = query(
    collection(db, 'users', uid, 'projects', safeProjId, 'bomItems'),
    where('ownerId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: ProjectBomRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const cat = (VALID_CUSTOM_COMPONENT_CATEGORIES as readonly string[]).includes(
          String(data.category)
        )
          ? (data.category as VisionComponentCategory)
          : 'IC / Logic';
        const verStatus = (VALID_BOM_VERIFICATION_STATUSES as readonly string[]).includes(
          String(data.verificationStatus)
        )
          ? (data.verificationStatus as VerificationStatus)
          : 'user-confirmed';
        return {
          id: d.id,
          projectId: String(data.projectId || safeProjId),
          componentKey: String(data.componentKey || d.id),
          name: String(data.name || ''),
          modelNumber: String(data.modelNumber || ''),
          category: cat,
          requiredQuantity:
            typeof data.requiredQuantity === 'number'
              ? Math.max(1, Math.floor(data.requiredQuantity))
              : 1,
          specifications: String(data.specifications || ''),
          voltageRating: String(data.voltageRating || ''),
          currentRating: String(data.currentRating || ''),
          pinNames: clampStringList(
            data.pinNames as string[],
            BLUEPRINT_LIMITS.customCompPinsMax,
            80
          ),
          estimatedPricePkr:
            typeof data.estimatedPricePkr === 'number'
              ? Math.max(0, Math.floor(data.estimatedPricePkr))
              : 0,
          compatibleAlternatives: clampStringList(
            data.compatibleAlternatives as string[],
            BLUEPRINT_LIMITS.inventoryAltsMax,
            140
          ),
          datasheetUrl: String(data.datasheetUrl || ''),
          virtualLabType:
            typeof data.virtualLabType === 'string' && data.virtualLabType.length > 0
              ? (data.virtualLabType as VirtualComponentType)
              : null,
          isEssential: Boolean(data.isEssential),
          verificationStatus: verStatus,
          substitutedInventoryId: String(data.substitutedInventoryId || ''),
          substitutedName: String(data.substitutedName || ''),
          notes: String(data.notes || ''),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      list.sort((a, b) => Number(b.isEssential) - Number(a.isEssential) || a.name.localeCompare(b.name));
      onUpdated(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );
}

export async function fsSaveProjectBomItems(
  uid: string,
  projectId: string,
  items: ProjectBomRecord[]
): Promise<void> {
  const safeProjId = sanitizeFirestoreId(projectId, 'proj');
  const colPath = `users/${uid}/projects/${safeProjId}/bomItems`;
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'projects', safeProjId, 'bomItems'),
        where('ownerId', '==', uid),
        limit(100)
      )
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const nextMap = new Map<string, ProjectBomRecord>();
    for (const item of items.slice(0, 60)) {
      const safeBomId = sanitizeFirestoreId(item.id, 'bom');
      nextMap.set(safeBomId, item);
    }

    const batch = writeBatch(db);
    for (const docSnap of existingSnap.docs) {
      if (!nextMap.has(docSnap.id)) {
        batch.delete(docSnap.ref);
      }
    }
    for (const [safeBomId, item] of nextMap.entries()) {
      const ref = doc(db, 'users', uid, 'projects', safeProjId, 'bomItems', safeBomId);
      const mutable = buildBomMutablePayload(item);
      if (existingIds.has(safeBomId)) {
        batch.update(ref, mutable);
      } else {
        batch.set(ref, {
          ownerId: uid,
          projectId: safeProjId,
          ...mutable,
          createdAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, colPath);
  }
}

export async function fsUpsertProjectBomItem(
  uid: string,
  projectId: string,
  item: ProjectBomRecord
): Promise<void> {
  const safeProjId = sanitizeFirestoreId(projectId, 'proj');
  const safeBomId = sanitizeFirestoreId(item.id, 'bom');
  const path = `users/${uid}/projects/${safeProjId}/bomItems/${safeBomId}`;
  const ref = doc(db, 'users', uid, 'projects', safeProjId, 'bomItems', safeBomId);
  const mutable = buildBomMutablePayload(item);
  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        projectId: safeProjId,
        ...mutable,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, mutable);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsDeleteProjectBomItem(
  uid: string,
  projectId: string,
  bomItemId: string
): Promise<void> {
  const safeProjId = sanitizeFirestoreId(projectId, 'proj');
  const safeBomId = sanitizeFirestoreId(bomItemId, 'bom');
  const path = `users/${uid}/projects/${safeProjId}/bomItems/${safeBomId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'projects', safeProjId, 'bomItems', safeBomId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserAllocations(
  uid: string,
  onUpdated: (items: InventoryAllocation[]) => void,
  onError: (err: Error) => void
): () => void {
  const colPath = `users/${uid}/allocations`;
  const q = query(
    collection(db, 'users', uid, 'allocations'),
    where('ownerId', '==', uid),
    limit(400)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: InventoryAllocation[] = snap.docs.map((d) => {
        const data = d.data();
        const status = (VALID_ALLOCATION_STATUSES as readonly string[]).includes(String(data.status))
          ? (data.status as InventoryAllocation['status'])
          : 'released';
        return {
          id: d.id,
          projectId: String(data.projectId || ''),
          inventoryItemId: String(data.inventoryItemId || ''),
          bomItemId: String(data.bomItemId || ''),
          componentName: String(data.componentName || ''),
          quantityAllocated:
            typeof data.quantityAllocated === 'number'
              ? Math.max(0, Math.floor(data.quantityAllocated))
              : 0,
          status,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      onUpdated(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );
}

export async function fsAllocateInventoryForProject(
  uid: string,
  allocationsToWrite: InventoryAllocation[]
): Promise<void> {
  if (allocationsToWrite.length === 0) return;
  const path = `users/${uid}/allocations`;
  try {
    const deleteBatch = writeBatch(db);
    let hasDeletes = false;
    const prepared: Array<{
      ref: ReturnType<typeof doc>;
      existsAsSameInventory: boolean;
      alloc: InventoryAllocation;
      safeProjId: string;
      safeInvId: string;
      safeBomId: string;
    }> = [];

    for (const alloc of allocationsToWrite.slice(0, 60)) {
      const safeId = sanitizeFirestoreId(alloc.id, 'alloc');
      const safeProjId = sanitizeFirestoreId(alloc.projectId, 'proj');
      const safeInvId = sanitizeFirestoreId(alloc.inventoryItemId, 'inv');
      const safeBomId = sanitizeFirestoreId(alloc.bomItemId, 'bom');
      const ref = doc(db, 'users', uid, 'allocations', safeId);
      const existing = await getDoc(ref);
      if (existing.exists()) {
        const prev = existing.data();
        if (prev.inventoryItemId !== safeInvId || prev.projectId !== safeProjId) {
          deleteBatch.delete(ref);
          hasDeletes = true;
          prepared.push({
            ref,
            existsAsSameInventory: false,
            alloc,
            safeProjId,
            safeInvId,
            safeBomId,
          });
        } else {
          prepared.push({
            ref,
            existsAsSameInventory: true,
            alloc,
            safeProjId,
            safeInvId,
            safeBomId,
          });
        }
      } else {
        prepared.push({
          ref,
          existsAsSameInventory: false,
          alloc,
          safeProjId,
          safeInvId,
          safeBomId,
        });
      }
    }

    if (hasDeletes) {
      await deleteBatch.commit();
    }

    const writeOpBatch = writeBatch(db);
    for (const entry of prepared) {
      const qty = Math.max(
        0,
        Math.min(BLUEPRINT_LIMITS.inventoryQtyMax, Math.floor(entry.alloc.quantityAllocated))
      );
      const cleanName = clampString(
        entry.alloc.componentName.trim() || 'Component',
        BLUEPRINT_LIMITS.customCompNameMax
      );
      if (entry.existsAsSameInventory) {
        writeOpBatch.update(entry.ref, {
          componentName: cleanName,
          quantityAllocated: qty,
          status: entry.alloc.status === 'released' ? 'released' : 'allocated',
          updatedAt: serverTimestamp(),
        });
      } else {
        writeOpBatch.set(entry.ref, {
          ownerId: uid,
          projectId: entry.safeProjId,
          inventoryItemId: entry.safeInvId,
          bomItemId: entry.safeBomId,
          componentName: cleanName,
          quantityAllocated: qty,
          status: entry.alloc.status === 'released' ? 'released' : 'allocated',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await writeOpBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsReleaseProjectAllocations(
  uid: string,
  projectId: string
): Promise<number> {
  const safeProjId = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/allocations`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'allocations'),
        where('ownerId', '==', uid),
        limit(400)
      )
    );
    const toRelease = snap.docs.filter((d) => {
      const data = d.data();
      return data.projectId === safeProjId && data.status === 'allocated';
    });
    if (toRelease.length === 0) return 0;

    const batch = writeBatch(db);
    for (const d of toRelease) {
      batch.update(d.ref, {
        quantityAllocated: 0,
        status: 'released',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return toRelease.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserInventoryEvents(
  uid: string,
  onUpdated: (events: InventoryEventRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const colPath = `users/${uid}/inventoryEvents`;
  const q = query(
    collection(db, 'users', uid, 'inventoryEvents'),
    where('ownerId', '==', uid),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: InventoryEventRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const evType = (VALID_INVENTORY_EVENT_TYPES as readonly string[]).includes(
          String(data.eventType)
        )
          ? (data.eventType as InventoryEventType)
          : 'adjust';
        return {
          id: d.id,
          eventType: evType,
          inventoryItemId: String(data.inventoryItemId || ''),
          projectId: String(data.projectId || ''),
          projectName: String(data.projectName || ''),
          componentName: String(data.componentName || ''),
          modelNumber: String(data.modelNumber || ''),
          quantityDelta:
            typeof data.quantityDelta === 'number' ? Math.trunc(data.quantityDelta) : 0,
          unitPricePkr:
            typeof data.unitPricePkr === 'number' ? Math.max(0, Math.floor(data.unitPricePkr)) : 0,
          totalCostPkr:
            typeof data.totalCostPkr === 'number' ? Math.max(0, Math.floor(data.totalCostPkr)) : 0,
          supplier: String(data.supplier || ''),
          note: String(data.note || ''),
          createdAt: toIsoString(data.createdAt),
        };
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdated(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  );
}

export async function fsLogInventoryEvent(
  uid: string,
  event: InventoryEventRecord
): Promise<void> {
  const safeId = sanitizeFirestoreId(event.id, 'evt');
  const path = `users/${uid}/inventoryEvents/${safeId}`;
  const evType = (VALID_INVENTORY_EVENT_TYPES as readonly string[]).includes(event.eventType)
    ? event.eventType
    : 'adjust';
  const unitPrice = Math.max(
    0,
    Math.min(BLUEPRINT_LIMITS.inventoryPriceMax, Math.round(Number(event.unitPricePkr) || 0))
  );
  const qtyDelta = Math.max(
    -BLUEPRINT_LIMITS.inventoryQtyMax,
    Math.min(BLUEPRINT_LIMITS.inventoryQtyMax, Math.trunc(Number(event.quantityDelta) || 0))
  );
  const totalCost = Math.max(
    0,
    Math.min(
      BLUEPRINT_LIMITS.inventoryPriceMax,
      Math.round(Number(event.totalCostPkr) || Math.abs(qtyDelta) * unitPrice)
    )
  );

  try {
    await setDoc(doc(db, 'users', uid, 'inventoryEvents', safeId), {
      ownerId: uid,
      eventType: evType,
      inventoryItemId: event.inventoryItemId
        ? sanitizeFirestoreId(event.inventoryItemId, 'inv')
        : '',
      projectId: event.projectId ? sanitizeFirestoreId(event.projectId, 'proj') : '',
      projectName: clampString(event.projectName || '', BLUEPRINT_LIMITS.projectNameMax),
      componentName: clampString(
        event.componentName.trim() || 'Component',
        BLUEPRINT_LIMITS.customCompNameMax
      ),
      modelNumber: clampString(event.modelNumber || '', BLUEPRINT_LIMITS.customCompModelMax),
      quantityDelta: qtyDelta,
      unitPricePkr: unitPrice,
      totalCostPkr: totalCost,
      supplier: clampString(event.supplier || '', BLUEPRINT_LIMITS.supplierMax),
      note: clampString(event.note || '', BLUEPRINT_LIMITS.eventNoteMax),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
