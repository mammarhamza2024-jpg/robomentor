import {
  PinnedArtifact,
  Project,
  ProjectContext,
  ProjectSnapshot,
  SnapshotTrigger,
} from '../types/workspace';
import { BLUEPRINT_LIMITS, clampString, sanitizeProjectContext } from './blueprintValidation';

export const MAX_LOCAL_SNAPSHOTS = 40;

export interface ContextFieldDiff {
  field: keyof ProjectContext;
  label: string;
  currentValue: string;
  snapshotValue: string;
}

export interface SnapshotDiffSummary {
  contextChanges: ContextFieldDiff[];
  /** Artifacts present in snapshot that will be restored (currently missing) */
  restoredPins: PinnedArtifact[];
  /** Artifacts currently pinned that did not exist in snapshot and will be removed */
  removedPins: PinnedArtifact[];
  /** Artifacts present in both whose title, kind, section, or content differs */
  modifiedPins: Array<{
    id: string;
    title: string;
    currentVersion: number;
    snapshotVersion: number;
  }>;
  hasChanges: boolean;
}

export interface SnapshotRevertPlan {
  updatedProject: Project;
  safetySnapshot: ProjectSnapshot;
  upsertArtifacts: Array<{ artifact: PinnedArtifact; isCreate: boolean }>;
  deleteArtifactIds: string[];
}

const CONTEXT_FIELD_LABELS: Array<{ field: keyof ProjectContext; label: string }> = [
  { field: 'name', label: 'Project Name' },
  { field: 'goal', label: 'Goal' },
  { field: 'targetBoards', label: 'Target Board(s)' },
  { field: 'powerSourceAndRails', label: 'Power & Rails' },
  { field: 'sensorsAndActuators', label: 'Sensors & Actuators' },
  { field: 'constraints', label: 'Constraints' },
  { field: 'experienceLevel', label: 'Experience Level' },
  { field: 'toolchain', label: 'Toolchain' },
];

export function clonePinnedArtifacts(artifacts: PinnedArtifact[]): PinnedArtifact[] {
  return artifacts.slice(0, BLUEPRINT_LIMITS.snapshotMaxArtifacts).map((art) => ({
    ...art,
  }));
}

export function createSnapshotFromProject(
  project: Project,
  trigger: SnapshotTrigger,
  label?: string,
  nowIso = new Date().toISOString()
): ProjectSnapshot {
  const defaultLabels: Record<SnapshotTrigger, string> = {
    initial: `Initial setup (${project.context.name})`,
    'context-edit': `Updated context (${project.context.name})`,
    'pin-create': 'Pinned artifact added',
    'pin-update': 'Pinned artifact updated',
    'pin-delete': 'Pinned artifact removed',
    revert: 'Pre-revert safety snapshot',
  };

  const resolvedLabel = clampString(
    (label || defaultLabels[trigger]).trim() || defaultLabels[trigger],
    BLUEPRINT_LIMITS.snapshotLabelMax
  );

  return {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectId: project.id,
    label: resolvedLabel,
    trigger,
    context: sanitizeProjectContext(project.context),
    pinnedArtifacts: clonePinnedArtifacts(project.pinnedArtifacts),
    createdAt: nowIso,
  };
}

export function prependSnapshot(
  existing: ProjectSnapshot[] | undefined,
  snapshot: ProjectSnapshot
): ProjectSnapshot[] {
  return [snapshot, ...(existing || [])].slice(0, MAX_LOCAL_SNAPSHOTS);
}

export function computeSnapshotDiff(
  currentProject: Project,
  snapshot: ProjectSnapshot
): SnapshotDiffSummary {
  const contextChanges: ContextFieldDiff[] = [];

  for (const { field, label } of CONTEXT_FIELD_LABELS) {
    const currVal = String(currentProject.context[field] ?? '');
    const snapVal = String(snapshot.context[field] ?? '');
    if (currVal !== snapVal) {
      contextChanges.push({
        field,
        label,
        currentValue: currVal,
        snapshotValue: snapVal,
      });
    }
  }

  const currentById = new Map(currentProject.pinnedArtifacts.map((p) => [p.id, p]));
  const snapById = new Map(snapshot.pinnedArtifacts.map((p) => [p.id, p]));

  const restoredPins: PinnedArtifact[] = [];
  const modifiedPins: SnapshotDiffSummary['modifiedPins'] = [];
  const removedPins: PinnedArtifact[] = [];

  for (const snapPin of snapshot.pinnedArtifacts) {
    const currPin = currentById.get(snapPin.id);
    if (!currPin) {
      restoredPins.push(snapPin);
    } else if (
      currPin.title !== snapPin.title ||
      currPin.content !== snapPin.content ||
      currPin.kind !== snapPin.kind ||
      currPin.sourceSection !== snapPin.sourceSection
    ) {
      modifiedPins.push({
        id: snapPin.id,
        title: snapPin.title,
        currentVersion: currPin.version,
        snapshotVersion: snapPin.version,
      });
    }
  }

  for (const currPin of currentProject.pinnedArtifacts) {
    if (!snapById.has(currPin.id)) {
      removedPins.push(currPin);
    }
  }

  return {
    contextChanges,
    restoredPins,
    removedPins,
    modifiedPins,
    hasChanges:
      contextChanges.length > 0 ||
      restoredPins.length > 0 ||
      removedPins.length > 0 ||
      modifiedPins.length > 0,
  };
}

/**
 * Computes a complete, Firestore-rule-compliant revert plan:
 * - Captures a safety snapshot of the pre-revert state so reverts can themselves be undone.
 * - Preserves monotonically incrementing `version` on artifacts that still exist in Firestore
 *   (required by `incoming().version == existing().version + 1`).
 * - Re-creates artifacts that were deleted since the snapshot and removes artifacts added after it.
 */
export function applySnapshotRevert(
  currentProject: Project,
  snapshot: ProjectSnapshot,
  nowIso = new Date().toISOString()
): SnapshotRevertPlan {
  const safetySnapshot = createSnapshotFromProject(
    currentProject,
    'revert',
    `Before revert to "${snapshot.label}"`,
    nowIso
  );

  const currentById = new Map(currentProject.pinnedArtifacts.map((p) => [p.id, p]));
  const snapIds = new Set(snapshot.pinnedArtifacts.map((p) => p.id));

  const nextPinnedArtifacts: PinnedArtifact[] = [];
  const upsertArtifacts: SnapshotRevertPlan['upsertArtifacts'] = [];

  for (const snapPin of snapshot.pinnedArtifacts) {
    const existing = currentById.get(snapPin.id);
    if (!existing) {
      const recreated: PinnedArtifact = {
        ...snapPin,
        version: Math.max(1, Math.floor(snapPin.version || 1)),
        updatedAt: nowIso,
        changeSummary: clampString(
          `Restored from snapshot "${snapshot.label}"`,
          BLUEPRINT_LIMITS.changeSummaryMax
        ),
      };
      nextPinnedArtifacts.push(recreated);
      upsertArtifacts.push({ artifact: recreated, isCreate: true });
    } else {
      const contentChanged =
        existing.title !== snapPin.title ||
        existing.content !== snapPin.content ||
        existing.changeSummary !== snapPin.changeSummary;

      if (contentChanged) {
        const updated: PinnedArtifact = {
          ...existing,
          title: snapPin.title,
          content: snapPin.content,
          version: Math.max(1, existing.version) + 1,
          updatedAt: nowIso,
          changeSummary: clampString(
            `Reverted to snapshot "${snapshot.label}" (v${snapPin.version})`,
            BLUEPRINT_LIMITS.changeSummaryMax
          ),
        };
        nextPinnedArtifacts.push(updated);
        upsertArtifacts.push({ artifact: updated, isCreate: false });
      } else {
        nextPinnedArtifacts.push(existing);
      }
    }
  }

  const deleteArtifactIds = currentProject.pinnedArtifacts
    .filter((p) => !snapIds.has(p.id))
    .map((p) => p.id);

  const updatedProject: Project = {
    ...currentProject,
    updatedAt: nowIso,
    context: sanitizeProjectContext(snapshot.context),
    pinnedArtifacts: nextPinnedArtifacts,
    snapshots: prependSnapshot(currentProject.snapshots, safetySnapshot),
  };

  return {
    updatedProject,
    safetySnapshot,
    upsertArtifacts,
    deleteArtifactIds,
  };
}
