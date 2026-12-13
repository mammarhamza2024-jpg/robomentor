import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Brain, Edit3, Plus, Trash2, X } from 'lucide-react';
import {
  AgentMemory,
  MemoryCategory,
  SectionId,
} from '../types/workspace';
import {
  BLUEPRINT_LIMITS,
  VALID_MEMORY_CATEGORIES,
  validateMemoryInput,
} from '../lib/blueprintValidation';
import { sanitizeMemoryDraft } from '../lib/memoryEngine';
import {
  MODAL_OVERLAY_TRANSITION,
  MODAL_PANEL_ANIMATE,
  MODAL_PANEL_EXIT,
  MODAL_PANEL_INITIAL,
  SPRING_PILL,
  TRANSITION_FAST,
  TRANSITION_MODAL,
} from '../lib/motion';

interface MemoryBankModalProps {
  open: boolean;
  projectId: string;
  projectName: string;
  activeSectionId: SectionId;
  memories: AgentMemory[];
  onClose: () => void;
  onSaveMemory: (memory: AgentMemory, isCreate: boolean) => void;
  onDeleteMemory: (memoryId: string) => void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Engineer Preference',
  'hardware-decision': 'Hardware Decision',
  pinout: 'Pinout & Bus Rule',
  constraint: 'System Constraint',
  'lesson-learned': 'Lesson Learned',
};

export const MemoryBankModal: React.FC<MemoryBankModalProps> = ({
  open,
  projectId,
  projectName,
  activeSectionId,
  memories,
  onClose,
  onSaveMemory,
  onDeleteMemory,
}) => {
  const [scopeFilter, setScopeFilter] = useState<'relevant' | 'project' | 'global'>('relevant');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [scope, setScope] = useState<'project' | 'global'>('global');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEditingId(null);
    setShowAddForm(false);
    setError(null);
    setTitle('');
    setContent('');
    setCategory('preference');
    setScope('global');
  }, [open]);

  const filteredMemories = useMemo(() => {
    return memories.filter((m) => {
      if (scopeFilter === 'project') return m.projectId === projectId;
      if (scopeFilter === 'global') return m.projectId === '';
      return m.projectId === '' || m.projectId === projectId;
    });
  }, [memories, projectId, scopeFilter]);

  const startCreate = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setCategory('preference');
    setScope(projectId ? 'global' : 'global');
    setError(null);
    setShowAddForm(true);
  };

  const startEdit = (mem: AgentMemory) => {
    setShowAddForm(false);
    setEditingId(mem.id);
    setTitle(mem.title);
    setContent(mem.content);
    setCategory(mem.category);
    setScope(mem.projectId ? 'project' : 'global');
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateMemoryInput({ title, content, category });
    if (validationErr) {
      setError(validationErr);
      return;
    }

    const existing = editingId ? memories.find((m) => m.id === editingId) : undefined;
    const draft = sanitizeMemoryDraft({
      id: existing?.id,
      projectId: scope === 'global' || !projectId ? '' : projectId,
      category,
      title,
      content,
      confidence: 'explicit',
      sourceSection: existing?.sourceSection || activeSectionId,
      useCount: existing?.useCount || 0,
      createdAt: existing?.createdAt,
    });

    onSaveMemory(draft, !existing);
    setEditingId(null);
    setShowAddForm(false);
    setError(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={MODAL_OVERLAY_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="memory-modal-title"
        >
          <motion.div
            initial={MODAL_PANEL_INITIAL}
            animate={MODAL_PANEL_ANIMATE}
            exit={MODAL_PANEL_EXIT}
            transition={TRANSITION_MODAL}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden"
          >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-slate-50">
          <div className="flex items-center gap-2.5">
            <Brain className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <h2 id="memory-modal-title" className="text-sm font-semibold">
                Agent Memory Bank
              </h2>
              <p className="text-xs text-slate-400">
                Persistent preferences, pinouts, and lessons recalled across sessions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-slate-800"
            aria-label="Close agent memory bank"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="tablist" aria-label="Memory scope filter">
            {(
              [
                ['relevant', `Active Scope (${memories.filter((m) => m.projectId === '' || m.projectId === projectId).length})`],
                ['project', `This Project (${memories.filter((m) => m.projectId === projectId).length})`],
                ['global', `Global Preferences (${memories.filter((m) => m.projectId === '').length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={scopeFilter === key}
                onClick={() => setScopeFilter(key)}
                className={`relative px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  scopeFilter === key
                    ? 'text-white'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {scopeFilter === key && (
                  <motion.span
                    layoutId="memory-scope-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 rounded-md bg-sky-700 shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={startCreate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Memory</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          <AnimatePresence>
            {(showAddForm || editingId) && (
              <motion.form
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={TRANSITION_FAST}
                onSubmit={handleSubmit}
                className="p-4 rounded-lg border border-sky-200 bg-sky-50/40 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    {editingId ? 'Edit Stored Memory' : 'Teach Agent a New Memory'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddForm(false);
                      setEditingId(null);
                      setError(null);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-900"
                  >
                    Cancel
                  </button>
                </div>

                {error && (
                  <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="mem-category" className="block text-xs font-medium text-slate-700 mb-1">
                      Category
                    </label>
                    <select
                      id="mem-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      {VALID_MEMORY_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="mem-scope" className="block text-xs font-medium text-slate-700 mb-1">
                      Memory Scope
                    </label>
                    <select
                      id="mem-scope"
                      value={scope}
                      onChange={(e) => setScope(e.target.value as 'project' | 'global')}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="global">Global (All Projects)</option>
                      {projectId && (
                        <option value="project">This Project ({projectName})</option>
                      )}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="mem-title" className="block text-xs font-medium text-slate-700 mb-1">
                    Summary Title *
                  </label>
                  <input
                    id="mem-title"
                    type="text"
                    maxLength={BLUEPRINT_LIMITS.memoryTitleMax}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Always use 10 kOhm pull-down on N-MOSFET gates"
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>

                <div>
                  <label htmlFor="mem-content" className="block text-xs font-medium text-slate-700 mb-1">
                    Engineering Detail / Rule *
                  </label>
                  <textarea
                    id="mem-content"
                    rows={3}
                    maxLength={BLUEPRINT_LIMITS.memoryContentMax}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Describe the preference, constraint, part choice, or lesson learned..."
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md"
                  >
                    {editingId ? 'Save Memory Changes' : 'Store Memory'}
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {filteredMemories.length === 0 ? (
            <div className="p-8 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50">
              <Brain className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-800">No stored memories in this scope</p>
              <p className="text-xs text-slate-500 mt-1">
                Add preferences manually or chat with the specialist agent—it automatically remembers durable preferences, pinout decisions, and lessons learned.
              </p>
            </div>
          ) : (
            <AnimatePresence>
              {filteredMemories.map((mem) => (
                <motion.div
                  key={mem.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border-b border-slate-200">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {mem.title}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        {CATEGORY_LABELS[mem.category]} · {mem.projectId ? 'Project-scoped' : 'Global'} · {mem.confidence} · recalled {mem.useCount}x
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(mem)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100"
                        aria-label={`Edit memory ${mem.title}`}
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(mem.id)}
                        className="p-1.5 text-slate-500 hover:text-red-700 rounded hover:bg-red-50"
                        aria-label={`Delete memory ${mem.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="p-3.5 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {mem.content}
                  </p>
                </motion.div>
              ))}
            </AnimatePresence>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 bg-slate-50">
          <span className="text-[11px] text-slate-500">
            Injected automatically as Layer 2.5 context on every specialist prompt.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
          >
            Done
          </button>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
