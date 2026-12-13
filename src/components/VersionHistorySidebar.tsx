import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Clock,
  GitBranch,
  History,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { Project, ProjectSnapshot, SnapshotTrigger } from '../types/workspace';
import { computeSnapshotDiff } from '../lib/versionHistory';
import { BLUEPRINT_LIMITS } from '../lib/blueprintValidation';
import {
  MODAL_OVERLAY_TRANSITION,
  TRANSITION_DRAWER,
  TRANSITION_FAST,
} from '../lib/motion';

interface VersionHistorySidebarProps {
  open: boolean;
  project: Project;
  initialSelectedSnapshotId?: string | null;
  onClose: () => void;
  onCreateCheckpoint: (label: string) => void;
  onRevertSnapshot: (snapshot: ProjectSnapshot) => void;
}

const TRIGGER_LABELS: Record<SnapshotTrigger, string> = {
  initial: 'Initial Setup',
  'context-edit': 'Context Edit',
  'pin-create': 'Artifact Pinned',
  'pin-update': 'Artifact Updated',
  'pin-delete': 'Artifact Removed',
  revert: 'Pre-Revert Backup',
};

function formatSnapshotTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const VersionHistorySidebar: React.FC<VersionHistorySidebarProps> = ({
  open,
  project,
  initialSelectedSnapshotId,
  onClose,
  onCreateCheckpoint,
  onRevertSnapshot,
}) => {
  const [checkpointLabel, setCheckpointLabel] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmRevertId, setConfirmRevertId] = useState<string | null>(null);

  const snapshots = project.snapshots || [];

  useEffect(() => {
    if (open && initialSelectedSnapshotId) {
      setExpandedId(initialSelectedSnapshotId);
    }
  }, [open, initialSelectedSnapshotId]);

  useEffect(() => {
    if (!open) {
      setConfirmRevertId(null);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const handleCreateCheckpoint = (e: React.FormEvent) => {
    e.preventDefault();
    const label = checkpointLabel.trim();
    if (!label) return;
    onCreateCheckpoint(label);
    setCheckpointLabel('');
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="version-history-title"
          data-testid="version-history-sidebar"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MODAL_OVERLAY_TRANSITION}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            aria-hidden="true"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={TRANSITION_DRAWER}
            className="relative z-10 w-full sm:w-[440px] max-w-full h-full bg-white border-l border-slate-200 shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="shrink-0 px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-sky-700 shrink-0" />
                  <h2
                    id="version-history-title"
                    className="font-display text-sm font-semibold text-slate-900 truncate"
                  >
                    Context &amp; Pin Version History
                  </h2>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {project.context.name} · {snapshots.length} snapshot
                  {snapshots.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-200/70 transition-colors"
                aria-label="Close version history sidebar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Manual Checkpoint Composer */}
            <form
              onSubmit={handleCreateCheckpoint}
              className="shrink-0 px-4 py-3 border-b border-slate-200 bg-white flex items-center gap-2"
            >
              <label htmlFor="checkpoint-label-input" className="sr-only">
                Checkpoint name
              </label>
              <input
                id="checkpoint-label-input"
                type="text"
                maxLength={BLUEPRINT_LIMITS.snapshotLabelMax}
                value={checkpointLabel}
                onChange={(e) => setCheckpointLabel(e.target.value)}
                placeholder="Tag manual checkpoint (e.g. Rev B baseline)..."
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
              <button
                type="submit"
                disabled={!checkpointLabel.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Snapshot</span>
              </button>
            </form>

            {/* Snapshot Timeline */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50">
              {snapshots.length === 0 ? (
                <div className="p-6 text-center rounded-lg border border-dashed border-slate-300 bg-white space-y-2">
                  <GitBranch className="w-5 h-5 text-slate-400 mx-auto" />
                  <p className="text-xs font-medium text-slate-800">
                    No snapshots recorded yet
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Snapshots are created automatically whenever you edit Project Context or pin/update hardware artifacts, or when you save a manual checkpoint above.
                  </p>
                </div>
              ) : (
                snapshots.map((snap, index) => {
                  const diff = computeSnapshotDiff(project, snap);
                  const isExpanded = expandedId === snap.id;
                  const isConfirming = confirmRevertId === snap.id;

                  return (
                    <div
                      key={snap.id}
                      data-testid="snapshot-card"
                      className="rounded-lg border border-slate-200 bg-white overflow-hidden shadow-2xs"
                    >
                      <div className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 break-words">
                              {snap.label}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
                              <span>{TRIGGER_LABELS[snap.trigger] || snap.trigger}</span>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatSnapshotTime(snap.createdAt)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{snap.pinnedArtifacts.length} pins</span>
                              {index === 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-sky-700 font-semibold">Latest</span>
                                </>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : snap.id)}
                            aria-expanded={isExpanded}
                            aria-label={`Inspect snapshot ${snap.label}`}
                            className="p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100 shrink-0"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        {/* Diff summary against active project state */}
                        <div className="text-[11px] text-slate-600">
                          {!diff.hasChanges ? (
                            <span className="text-emerald-700 font-medium">
                              Matches current configuration &amp; pins
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-amber-800">
                              {diff.contextChanges.length > 0 && (
                                <span>
                                  {diff.contextChanges.length} context field
                                  {diff.contextChanges.length === 1 ? '' : 's'} differ
                                </span>
                              )}
                              {diff.restoredPins.length > 0 && (
                                <span>
                                  +{diff.restoredPins.length} pin
                                  {diff.restoredPins.length === 1 ? '' : 's'} restored
                                </span>
                              )}
                              {diff.modifiedPins.length > 0 && (
                                <span>
                                  {diff.modifiedPins.length} pin
                                  {diff.modifiedPins.length === 1 ? '' : 's'} modified
                                </span>
                              )}
                              {diff.removedPins.length > 0 && (
                                <span>
                                  -{diff.removedPins.length} newer pin
                                  {diff.removedPins.length === 1 ? '' : 's'}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Revert Controls */}
                        {diff.hasChanges && (
                          <div className="pt-1 flex items-center justify-end gap-2">
                            {isConfirming ? (
                              <>
                                <span className="text-[11px] text-slate-600 mr-auto">
                                  Saves pre-revert backup first
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevertId(null)}
                                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmRevertId(null);
                                    onRevertSnapshot(snap);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded transition-colors"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Confirm Revert</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRevertId(snap.id)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Revert to Snapshot</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Expandable Snapshot Details */}
                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={TRANSITION_FAST}
                            className="overflow-hidden"
                          >
                            <div className="px-3.5 py-3 bg-slate-50 border-t border-slate-200 space-y-3 text-xs">
                              <div className="space-y-1">
                                <div className="font-semibold text-slate-800">Project Context</div>
                                <dl className="grid grid-cols-1 gap-1 text-[11px]">
                                  <div>
                                    <dt className="inline font-medium text-slate-500">Name: </dt>
                                    <dd className="inline text-slate-800">{snap.context.name}</dd>
                                  </div>
                                  <div>
                                    <dt className="inline font-medium text-slate-500">Boards: </dt>
                                    <dd className="inline font-mono text-slate-800">
                                      {snap.context.targetBoards || '—'}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="inline font-medium text-slate-500">Power: </dt>
                                    <dd className="inline font-mono text-slate-800">
                                      {snap.context.powerSourceAndRails || '—'}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="inline font-medium text-slate-500">Sensors: </dt>
                                    <dd className="inline text-slate-800">
                                      {snap.context.sensorsAndActuators || '—'}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="inline font-medium text-slate-500">Toolchain: </dt>
                                    <dd className="inline font-mono text-slate-800">
                                      {snap.context.toolchain || '—'}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="inline font-medium text-slate-500">Goal: </dt>
                                    <dd className="inline text-slate-700">{snap.context.goal}</dd>
                                  </div>
                                </dl>
                              </div>

                              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                                  <Bookmark className="w-3.5 h-3.5 text-sky-700" />
                                  <span>Pinned Artifacts ({snap.pinnedArtifacts.length})</span>
                                </div>
                                {snap.pinnedArtifacts.length === 0 ? (
                                  <div className="text-[11px] text-slate-500">
                                    No pinned artifacts in this snapshot.
                                  </div>
                                ) : (
                                  <ul className="space-y-1">
                                    {snap.pinnedArtifacts.map((pin) => (
                                      <li
                                        key={pin.id}
                                        className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-white border border-slate-200"
                                      >
                                        <span className="font-medium text-slate-800 truncate">
                                          {pin.title}
                                        </span>
                                        <span className="font-mono text-slate-500 tabular-nums shrink-0">
                                          v{pin.version} · {pin.kind}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
