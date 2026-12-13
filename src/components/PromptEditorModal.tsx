import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import { Project, SectionId } from '../types/workspace';
import {
  assembleSystemPrompt,
  DEFAULT_SECTION_PROMPTS,
  getSectionById,
} from '../lib/prompts';
import { BLUEPRINT_LIMITS } from '../lib/blueprintValidation';
import {
  MODAL_OVERLAY_TRANSITION,
  MODAL_PANEL_ANIMATE,
  MODAL_PANEL_EXIT,
  MODAL_PANEL_INITIAL,
  SPRING_PILL,
  TRANSITION_FAST,
  TRANSITION_MODAL,
} from '../lib/motion';

interface PromptEditorModalProps {
  open: boolean;
  project: Project;
  sectionId: SectionId;
  staleReasons: string[];
  onClose: () => void;
  onSavePrompt: (sectionId: SectionId, customPrompt: string | null) => void;
}

export const PromptEditorModal: React.FC<PromptEditorModalProps> = ({
  open,
  project,
  sectionId,
  staleReasons,
  onClose,
  onSavePrompt,
}) => {
  const section = getSectionById(sectionId);
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab('edit');
    setDraft(
      project.customSectionPrompts[sectionId] ?? DEFAULT_SECTION_PROMPTS[sectionId]
    );
  }, [open, project, sectionId]);

  const isCustomized = Boolean(
    project.customSectionPrompts[sectionId] &&
      project.customSectionPrompts[sectionId] !== DEFAULT_SECTION_PROMPTS[sectionId]
  );

  const previewProject: Project = {
    ...project,
    customSectionPrompts: {
      ...project.customSectionPrompts,
      [sectionId]: draft,
    },
  };
  const assembledPreview = open
    ? assembleSystemPrompt(previewProject, sectionId, staleReasons)
    : '';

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
          aria-labelledby="prompt-modal-title"
        >
          <motion.div
            initial={MODAL_PANEL_INITIAL}
            animate={MODAL_PANEL_ANIMATE}
            exit={MODAL_PANEL_EXIT}
            transition={TRANSITION_MODAL}
            className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
          >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-blue-700" />
            <div>
              <h2 id="prompt-modal-title" className="text-sm font-semibold text-slate-900">
                Section Prompt: {section.index}. {section.name}
              </h2>
              <p className="text-xs text-slate-500">
                Customize Layer 3 instructions for this project or inspect all 3 prompt layers.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900 rounded"
            aria-label="Close prompt editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between px-5 pt-2.5 border-b border-slate-200">
          <div className="flex items-center gap-1" role="tablist" aria-label="Prompt editor tabs">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'edit'}
              onClick={() => setTab('edit')}
              className={`relative px-3 py-2 text-xs font-medium transition-colors ${
                tab === 'edit' ? 'text-sky-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Layer 3 Editor {isCustomized ? '(Customized)' : '(Default)'}</span>
              {tab === 'edit' && (
                <motion.span
                  layoutId="prompt-modal-tab-underline"
                  transition={SPRING_PILL}
                  className="absolute left-0 right-0 bottom-0 h-0.5 bg-sky-700"
                  aria-hidden="true"
                />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'preview'}
              onClick={() => setTab('preview')}
              className={`relative px-3 py-2 text-xs font-medium transition-colors ${
                tab === 'preview' ? 'text-sky-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Full 3-Layer Prompt Preview</span>
              {tab === 'preview' && (
                <motion.span
                  layoutId="prompt-modal-tab-underline"
                  transition={SPRING_PILL}
                  className="absolute left-0 right-0 bottom-0 h-0.5 bg-sky-700"
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
          {tab === 'edit' && (
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_SECTION_PROMPTS[sectionId])}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 py-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset to default</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <AnimatePresence mode="wait">
            {tab === 'edit' ? (
              <motion.div
                key="prompt-edit"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={TRANSITION_FAST}
              >
                <textarea
                  rows={16}
                  maxLength={BLUEPRINT_LIMITS.customPromptMax}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label="Section prompt instructions"
                  className="w-full p-3 text-xs font-mono leading-relaxed border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                />
              </motion.div>
            ) : (
              <motion.pre
                key="prompt-preview"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={TRANSITION_FAST}
                className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono leading-relaxed whitespace-pre-wrap overflow-x-auto"
              >
                {assembledPreview}
              </motion.pre>
            )}
          </AnimatePresence>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              const trimmed = draft.trim();
              const isDefault = trimmed === DEFAULT_SECTION_PROMPTS[sectionId].trim();
              onSavePrompt(sectionId, isDefault ? null : trimmed);
              onClose();
            }}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
          >
            Save Section Prompt
          </button>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
