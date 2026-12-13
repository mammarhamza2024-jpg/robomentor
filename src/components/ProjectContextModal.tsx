import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Bookmark, Edit3, FileCode2, Layers, Trash2, X } from 'lucide-react';
import {
  ExperienceLevel,
  PinnedArtifact,
  Project,
  ProjectContext,
  SectionId,
  UserPreferences,
} from '../types/workspace';
import { BLUEPRINT_LIMITS, validateProjectContextInput } from '../lib/blueprintValidation';
import { buildCrossSectionContext } from '../lib/sharedContext';
import {
  MODAL_OVERLAY_TRANSITION,
  MODAL_PANEL_ANIMATE,
  MODAL_PANEL_EXIT,
  MODAL_PANEL_INITIAL,
  SPRING_PILL,
  TRANSITION_FAST,
  TRANSITION_MODAL,
} from '../lib/motion';

export type ProjectContextTab = 'context' | 'pinned' | 'shared';

interface ProjectContextModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialTab?: ProjectContextTab;
  activeSectionId?: SectionId;
  project?: Project;
  defaultPreferences?: UserPreferences;
  onClose: () => void;
  onCreateProject: (context: ProjectContext) => void;
  onUpdateContext: (context: ProjectContext) => void;
  onUpdatePinnedArtifact: (
    artifactId: string,
    updates: { title: string; content: string; changeSummary: string }
  ) => void;
  onDeletePinnedArtifact: (artifactId: string) => void;
  onRequestPinNew?: () => void;
  onJumpToSection?: (sectionId: SectionId) => void;
}

const EMPTY_CONTEXT: ProjectContext = {
  name: '',
  goal: '',
  targetBoards: '',
  powerSourceAndRails: '',
  sensorsAndActuators: '',
  constraints: '',
  experienceLevel: 'Intermediate',
  toolchain: '',
};

export const ProjectContextModal: React.FC<ProjectContextModalProps> = ({
  open,
  mode,
  initialTab = 'context',
  activeSectionId = 'project-brief',
  project,
  defaultPreferences,
  onClose,
  onCreateProject,
  onUpdateContext,
  onUpdatePinnedArtifact,
  onDeletePinnedArtifact,
  onRequestPinNew,
  onJumpToSection,
}) => {
  const [tab, setTab] = useState<ProjectContextTab>(mode === 'create' ? 'context' : initialTab);
  const [form, setForm] = useState<ProjectContext>(EMPTY_CONTEXT);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);

  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [pinTitle, setPinTitle] = useState('');
  const [pinContent, setPinContent] = useState('');
  const [pinChangeSummary, setPinChangeSummary] = useState('');

  if (open && !wasOpen) {
    setWasOpen(true);
    setTab(mode === 'create' ? 'context' : initialTab);
    setValidationError(null);
    setEditingPinId(null);
    setForm(
      mode === 'create'
        ? {
            ...EMPTY_CONTEXT,
            experienceLevel: defaultPreferences?.defaultDifficulty || 'Intermediate',
            targetBoards: defaultPreferences?.preferredBoards || '',
            toolchain: defaultPreferences?.preferredToolchain || '',
          }
        : project
        ? project.context
        : EMPTY_CONTEXT
    );
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const sharedContext = useMemo(
    () =>
      project ? buildCrossSectionContext(project, activeSectionId) : { feeds: [], promptBlock: '' },
    [project, activeSectionId]
  );

  const handleSubmitContext = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateProjectContextInput(form);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    if (mode === 'create') {
      onCreateProject({
        ...form,
        name: form.name.trim(),
        goal: form.goal.trim(),
      });
    } else {
      onUpdateContext({
        ...form,
        name: form.name.trim(),
        goal: form.goal.trim(),
      });
    }
    onClose();
  };

  const startEditingPin = (pin: PinnedArtifact) => {
    setEditingPinId(pin.id);
    setPinTitle(pin.title);
    setPinContent(pin.content);
    setPinChangeSummary('');
  };

  const savePinEdit = (pinId: string) => {
    if (!pinTitle.trim() || !pinContent.trim()) return;
    onUpdatePinnedArtifact(pinId, {
      title: pinTitle.trim(),
      content: pinContent.trim(),
      changeSummary: pinChangeSummary.trim() || 'Updated specification',
    });
    setEditingPinId(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={MODAL_OVERLAY_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-modal-title"
        >
          <motion.div
            initial={MODAL_PANEL_INITIAL}
            animate={MODAL_PANEL_ANIMATE}
            exit={MODAL_PANEL_EXIT}
            transition={TRANSITION_MODAL}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 id="project-modal-title" className="text-base font-semibold text-slate-900">
                  {mode === 'create'
                    ? 'Create New Hardware Project'
                    : 'Project Context & Shared Artifacts'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Shared across all 9 engineering sections automatically as Layer 2 context.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-200/60"
                aria-label="Close project context dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {mode === 'edit' && project && (
              <div
                className="flex items-center gap-1 px-5 pt-2 border-b border-slate-200 bg-white overflow-x-auto"
                role="tablist"
                aria-label="Project context tabs"
              >
                {(
                  [
                    { id: 'context', label: 'Project Context Form' },
                    { id: 'pinned', label: `Pinned Artifacts (${project.pinnedArtifacts.length})` },
                    { id: 'shared', label: `Shared Section Feeds (${sharedContext.feeds.length})` },
                  ] as Array<{ id: ProjectContextTab; label: string }>
                ).map((item) => {
                  const isSelected = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setTab(item.id)}
                      className={`relative px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        isSelected ? 'text-sky-700' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>{item.label}</span>
                      {isSelected && (
                        <motion.span
                          layoutId="project-modal-tab-underline"
                          transition={SPRING_PILL}
                          className="absolute left-0 right-0 bottom-0 h-0.5 bg-sky-700"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5">
              <AnimatePresence mode="wait">
                {tab === 'context' && (
                  <motion.form
                    key="tab-context"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={TRANSITION_FAST}
                    id="project-context-form"
                    onSubmit={handleSubmitContext}
                    className="space-y-4"
                  >
                    <AnimatePresence>
                      {validationError && (
                        <motion.div
                          initial={{ opacity: 0, y: -4, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -4, scale: 0.98 }}
                          transition={TRANSITION_FAST}
                          className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800"
                        >
                          {validationError}
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div>
                      <label
                        htmlFor="ctx-name"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Project Name *
                      </label>
                      <input
                        id="ctx-name"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.projectNameMax}
                        value={form.name}
                        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder="e.g. ESP32 Greenhouse Monitor"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="ctx-goal"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Project Goal *
                      </label>
                      <textarea
                        id="ctx-goal"
                        rows={2}
                        maxLength={BLUEPRINT_LIMITS.projectGoalMax}
                        value={form.goal}
                        onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))}
                        placeholder="e.g. Log temperature and soil moisture over MQTT and drive a 5 V pump relay"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="ctx-boards"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Target Board(s)
                        </label>
                        <input
                          id="ctx-boards"
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.targetBoardsMax}
                          value={form.targetBoards}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, targetBoards: e.target.value }))
                          }
                          placeholder="e.g. ESP32-S3 DevKitC, STM32F4, RP2040"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="ctx-power"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Power Source &amp; Rails
                        </label>
                        <input
                          id="ctx-power"
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.powerSourceMax}
                          value={form.powerSourceAndRails}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, powerSourceAndRails: e.target.value }))
                          }
                          placeholder="e.g. 2S LiPo -> 5 V buck -> 3.3 V LDO"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="ctx-sensors"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Sensors &amp; Actuators
                      </label>
                      <input
                        id="ctx-sensors"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.sensorsMax}
                        value={form.sensorsAndActuators}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, sensorsAndActuators: e.target.value }))
                        }
                        placeholder="e.g. SHT31 (I2C), capacitive soil sensor (ADC), 5 V relay for pump"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="ctx-constraints"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Constraints (Budget, Size, Environment, Battery Life, Certification)
                      </label>
                      <input
                        id="ctx-constraints"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.constraintsMax}
                        value={form.constraints}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, constraints: e.target.value }))
                        }
                        placeholder="e.g. High humidity, >= 7 day battery, BOM under $35"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="ctx-level"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Difficulty Level
                          {mode === 'create' && defaultPreferences && (
                            <span className="ml-1.5 font-normal text-slate-500">
                              (default: {defaultPreferences.defaultDifficulty})
                            </span>
                          )}
                        </label>
                        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Project difficulty level">
                          {(['Beginner', 'Intermediate', 'Advanced'] as const).map((lvl) => {
                            const active = form.experienceLevel === lvl;
                            return (
                              <button
                                key={lvl}
                                type="button"
                                data-testid={`project-difficulty-${lvl.toLowerCase()}`}
                                aria-pressed={active}
                                onClick={() =>
                                  setForm((f) => ({
                                    ...f,
                                    experienceLevel: lvl,
                                  }))
                                }
                                className={`relative px-2 py-2 text-xs font-medium rounded-md border transition-colors overflow-hidden ${
                                  active
                                    ? 'text-white border-[#087EBA]'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="project-difficulty-pill"
                                    transition={SPRING_PILL}
                                    className="absolute inset-0 bg-[#087EBA]"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="relative z-10">{lvl}</span>
                              </button>
                            );
                          })}
                        </div>
                        <select
                          id="ctx-level"
                          aria-label="Difficulty Level"
                          value={form.experienceLevel}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              experienceLevel: e.target.value as ExperienceLevel,
                            }))
                          }
                          className="sr-only"
                        >
                          <option value="Beginner">Beginner</option>
                          <option value="Intermediate">Intermediate</option>
                          <option value="Advanced">Advanced</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="ctx-toolchain"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Toolchain
                        </label>
                        <input
                          id="ctx-toolchain"
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.toolchainMax}
                          value={form.toolchain}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, toolchain: e.target.value }))
                          }
                          placeholder="e.g. PlatformIO, Arduino IDE, ESP-IDF, MicroPython, STM32Cube"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                        />
                      </div>
                    </div>
                  </motion.form>
                )}

                {tab === 'pinned' && project && (
                  <motion.div
                    key="tab-pinned"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.14 }}
                    className="space-y-3"
                  >
                    {onRequestPinNew && (
                      <div className="flex items-center justify-between gap-2 pb-1">
                        <span className="text-xs text-slate-600">
                          Share pin maps, BOMs, uploaded files, or{' '}
                          <code className="font-mono">.kicad_pcb</code> /{' '}
                          <code className="font-mono">.kicad_sch</code> files across all sections.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onRequestPinNew();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md whitespace-nowrap shrink-0"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                          <span>Pin Artifact / File</span>
                        </button>
                      </div>
                    )}

                    {project.pinnedArtifacts.length === 0 ? (
                      <div className="p-8 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50">
                        <Bookmark className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                        <p className="text-sm font-medium text-slate-800">
                          No pinned artifacts yet
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Pin any accepted output, code/config file, or KiCad schematic/PCB file to preview and share it across the entire project.
                        </p>
                      </div>
                    ) : (
                      <AnimatePresence>
                        {project.pinnedArtifacts.map((pin) => {
                          const isEditing = editingPinId === pin.id;
                          return (
                            <motion.div
                              key={pin.id}
                              layout
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.98 }}
                              transition={{ duration: 0.15 }}
                              className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                            >
                              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border-b border-slate-200">
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {pin.title}
                                  </div>
                                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                    v{pin.version} · {pin.kind} · from {pin.sourceSection}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      isEditing ? setEditingPinId(null) : startEditingPin(pin)
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>{isEditing ? 'Cancel' : 'Edit'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeletePinnedArtifact(pin.id)}
                                    className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50"
                                    aria-label={`Unpin ${pin.title}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {isEditing ? (
                                <div className="p-3.5 space-y-2.5">
                                  <input
                                    type="text"
                                    maxLength={BLUEPRINT_LIMITS.artifactTitleMax}
                                    value={pinTitle}
                                    onChange={(e) => setPinTitle(e.target.value)}
                                    className="w-full px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded"
                                    aria-label="Pinned artifact title"
                                  />
                                  <textarea
                                    rows={5}
                                    maxLength={BLUEPRINT_LIMITS.artifactContentMax}
                                    value={pinContent}
                                    onChange={(e) => setPinContent(e.target.value)}
                                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                                    aria-label="Pinned artifact content"
                                  />
                                  <input
                                    type="text"
                                    maxLength={BLUEPRINT_LIMITS.changeSummaryMax}
                                    value={pinChangeSummary}
                                    onChange={(e) => setPinChangeSummary(e.target.value)}
                                    placeholder="What changed? (shown to dependent stale sections)"
                                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                                  />
                                  <div className="flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => savePinEdit(pin.id)}
                                      className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded"
                                    >
                                      Save Update (Bump to v{pin.version + 1})
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <pre className="p-3 text-xs font-mono text-slate-700 whitespace-pre-wrap max-h-48 overflow-y-auto">
                                  {pin.content}
                                </pre>
                              )}
                            </motion.div>
                          );
                        })}
                      </AnimatePresence>
                    )}
                  </motion.div>
                )}

                {tab === 'shared' && project && (
                  <motion.div
                    key="tab-shared"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.14 }}
                    className="space-y-3"
                    data-testid="shared-context-modal-panel"
                  >
                    <p className="text-xs text-slate-600">
                      Every section automatically reads decisions, GPIO assignments, and uploaded file references from active sibling sections in{' '}
                      <strong className="font-semibold text-slate-900">
                        {project.context.name}
                      </strong>
                      .
                    </p>

                    {sharedContext.feeds.length === 0 ? (
                      <div className="p-8 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50">
                        <Layers className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                        <p className="text-sm font-medium text-slate-800">
                          No sibling section discussions yet
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Once you work in another engineering subsystem, its key decisions and uploaded files appear here and inject into this section automatically.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {sharedContext.feeds.map((feed) => (
                          <div
                            key={feed.sectionId}
                            className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-semibold text-slate-900 truncate">
                                  {feed.sectionIndex}. {feed.sectionName}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                                  {feed.messageCount} msgs
                                </span>
                              </div>
                              {onJumpToSection && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onJumpToSection(feed.sectionId);
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline shrink-0"
                                >
                                  <span>Open section</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>

                            <p className="text-xs text-slate-600 leading-relaxed">{feed.digest}</p>

                            {feed.attachedFiles.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {feed.attachedFiles.map((fname) => (
                                  <span
                                    key={fname}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-mono text-slate-700"
                                  >
                                    <FileCode2 className="w-3 h-3 text-sky-700" />
                                    <span>{fname}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
              >
                Close
              </button>
              {tab === 'context' && (
                <button
                  type="submit"
                  form="project-context-form"
                  className="px-4 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md"
                >
                  {mode === 'create' ? 'Create Project' : 'Save Project Context'}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
