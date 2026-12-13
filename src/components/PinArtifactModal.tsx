import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookmarkPlus, Upload, X } from 'lucide-react';
import { PinnedArtifact, SectionId } from '../types/workspace';
import { BLUEPRINT_LIMITS } from '../lib/blueprintValidation';
import { detectKicadArtifact } from '../lib/kicadToTscircuit';
import { guessPinnedKindFromFilename, readBrowserFileAsAttachment } from '../lib/fileAttachments';
import {
  MODAL_OVERLAY_TRANSITION,
  MODAL_PANEL_ANIMATE,
  MODAL_PANEL_EXIT,
  MODAL_PANEL_INITIAL,
  TRANSITION_MODAL,
} from '../lib/motion';

interface PinArtifactModalProps {
  open: boolean;
  sourceSection: SectionId;
  initialContent: string;
  initialTitle?: string;
  initialKind?: PinnedArtifact['kind'];
  existingPins: PinnedArtifact[];
  onClose: () => void;
  onPinNew: (data: {
    title: string;
    kind: PinnedArtifact['kind'];
    content: string;
  }) => void;
  onUpdateExisting: (
    artifactId: string,
    updates: { title: string; content: string; changeSummary: string }
  ) => void;
}

const DEFAULT_KIND_BY_SECTION: Partial<Record<SectionId, PinnedArtifact['kind']>> = {
  'system-architecture': 'architecture',
  'components-bom': 'bom',
  'circuit-design': 'circuit',
  firmware: 'firmware',
};

export const PinArtifactModal: React.FC<PinArtifactModalProps> = ({
  open,
  sourceSection,
  initialContent,
  initialTitle,
  initialKind,
  existingPins,
  onClose,
  onPinNew,
  onUpdateExisting,
}) => {
  const [targetId, setTargetId] = useState<string>('__new__');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<PinnedArtifact['kind']>('notes');
  const [content, setContent] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const detectedKicad = detectKicadArtifact({
      kind: initialKind,
      title: initialTitle,
      content: initialContent,
    });
    const resolvedKind =
      initialKind || detectedKicad || DEFAULT_KIND_BY_SECTION[sourceSection] || 'notes';
    const fallbackTitle =
      initialTitle ||
      (detectedKicad === 'kicad_pcb'
        ? `board-layout.${'kicad_pcb'}`
        : detectedKicad === 'kicad_sch'
          ? `schematic.${'kicad_sch'}`
          : `${sourceSection.replace(/-/g, ' ')} snapshot`);

    setTargetId('__new__');
    setTitle(fallbackTitle);
    setKind(resolvedKind);
    setContent(initialContent);
    setChangeSummary('');
    setFileError(null);
  }, [open, sourceSection, initialContent, initialTitle, initialKind]);

  const handleLoadFromFile = async (file: File) => {
    setFileError(null);
    try {
      const att = await readBrowserFileAsAttachment(file);
      if (att.kind !== 'text') {
        setFileError('Only text/code/config/KiCad files can be pinned as shared text artifacts. Attach images/PDFs in chat.');
        return;
      }
      setTitle(att.name.slice(0, BLUEPRINT_LIMITS.artifactTitleMax));
      setKind(guessPinnedKindFromFilename(att.name));
      setContent(att.content.slice(0, BLUEPRINT_LIMITS.artifactContentMax));
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to read selected file.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    if (targetId === '__new__') {
      onPinNew({
        title: title.trim(),
        kind,
        content: content.trim(),
      });
    } else {
      onUpdateExisting(targetId, {
        title: title.trim(),
        content: content.trim(),
        changeSummary: changeSummary.trim() || `Replaced from ${sourceSection}`,
      });
    }
    onClose();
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
          aria-labelledby="pin-modal-title"
        >
          <motion.div
            initial={MODAL_PANEL_INITIAL}
            animate={MODAL_PANEL_ANIMATE}
            exit={MODAL_PANEL_EXIT}
            transition={TRANSITION_MODAL}
            className="w-full max-w-xl bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
          >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <BookmarkPlus className="w-4 h-4 text-sky-700" />
            <h2 id="pin-modal-title" className="text-sm font-semibold text-slate-900">
              Pin Artifact to Shared Project Context
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              ref={fileUploadRef}
              type="file"
              accept=".c,.cpp,.cc,.h,.hpp,.ino,.py,.rs,.ts,.js,.json,.ini,.toml,.yaml,.yml,.csv,.log,.md,.txt,.svg,.kicad_sch,.kicad_pcb"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleLoadFromFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileUploadRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Load file</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-500 hover:text-slate-900 rounded"
              aria-label="Close pin dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {fileError && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
              {fileError}
            </div>
          )}
          {existingPins.length > 0 && (
            <div>
              <label htmlFor="pin-target" className="block text-xs font-medium text-slate-700 mb-1">
                Pin Action
              </label>
              <select
                id="pin-target"
                value={targetId}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetId(val);
                  const found = existingPins.find((p) => p.id === val);
                  if (found) {
                    setTitle(found.title);
                    setKind(found.kind);
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="__new__">Create new pinned artifact</option>
                {existingPins.map((p) => (
                  <option key={p.id} value={p.id}>
                    Update existing: {p.title} (v{p.version})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="pin-title" className="block text-xs font-medium text-slate-700 mb-1">
                Artifact Title
              </label>
              <input
                id="pin-title"
                type="text"
                maxLength={BLUEPRINT_LIMITS.artifactTitleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>

            <div>
              <label htmlFor="pin-kind" className="block text-xs font-medium text-slate-700 mb-1">
                Type
              </label>
              <select
                id="pin-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as PinnedArtifact['kind'])}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="architecture">Architecture</option>
                <option value="pin-map">Pin Map</option>
                <option value="power-budget">Power Budget</option>
                <option value="bom">BOM</option>
                <option value="circuit">Circuit</option>
                <option value="kicad_pcb">KiCad PCB (.kicad_pcb)</option>
                <option value="kicad_sch">KiCad Schematic (.kicad_sch)</option>
                <option value="firmware">Firmware</option>
                <option value="notes">Notes</option>
              </select>
            </div>
          </div>

          {targetId !== '__new__' && (
            <div>
              <label htmlFor="pin-change" className="block text-xs font-medium text-slate-700 mb-1">
                Change Summary (notifies dependent sections)
              </label>
              <input
                id="pin-change"
                type="text"
                maxLength={BLUEPRINT_LIMITS.changeSummaryMax}
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                placeholder="e.g. Changed relay control pin to GPIO14 and added 5 V TVS"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
          )}

          <div>
            <label htmlFor="pin-content" className="block text-xs font-medium text-slate-700 mb-1">
              Pinned Content (editable before saving)
            </label>
            <textarea
              id="pin-content"
              rows={8}
              maxLength={BLUEPRINT_LIMITS.artifactContentMax}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              {targetId === '__new__' ? 'Pin to Context' : 'Update Pinned Artifact'}
            </button>
          </div>
        </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
