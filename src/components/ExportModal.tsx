import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Archive, Check, FileText, Printer, X } from 'lucide-react';
import { Project, SectionId } from '../types/workspace';
import {
  buildProjectMarkdownDocument,
  exportProjectAsZip,
  sanitizeFilename,
  triggerFileDownload,
} from '../lib/exporter';
import { SECTION_DEFINITIONS } from '../lib/prompts';
import { PdfExportOptions } from './ProjectPrintDocument';
import {
  MODAL_OVERLAY_TRANSITION,
  MODAL_PANEL_ANIMATE,
  MODAL_PANEL_EXIT,
  MODAL_PANEL_INITIAL,
  TRANSITION_FAST,
  TRANSITION_MODAL,
} from '../lib/motion';

interface ExportModalProps {
  open: boolean;
  project: Project;
  activeSectionId: SectionId;
  memoryCount: number;
  pdfOptions: PdfExportOptions;
  onChangePdfOptions: (next: PdfExportOptions) => void;
  onTriggerPdfPrint: () => void;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  project,
  activeSectionId,
  memoryCount,
  pdfOptions,
  onChangePdfOptions,
  onTriggerPdfPrint,
  onClose,
}) => {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const threadSummary = useMemo(() => {
    const populatedSections = SECTION_DEFINITIONS.filter(
      (s) => (project.threads[s.id]?.length || 0) > 0
    );
    const totalMessages = populatedSections.reduce(
      (sum, s) => sum + (project.threads[s.id]?.length || 0),
      0
    );
    return {
      populatedCount: populatedSections.length,
      totalMessages,
    };
  }, [project]);

  const handleExportMarkdown = () => {
    const md = buildProjectMarkdownDocument(project);
    triggerFileDownload(
      `${sanitizeFilename(project.context.name)}.md`,
      md,
      'text/markdown;charset=utf-8'
    );
    setStatusMessage('Downloaded full project Markdown document (.md).');
  };

  const handleExportZip = async () => {
    const fileCount = await exportProjectAsZip(project);
    setStatusMessage(`Exported ${fileCount} files in workspace archive (.zip).`);
  };

  const handlePrintPdf = () => {
    setStatusMessage('Formatting multi-section PDF document for print dialog...');
    onTriggerPdfPrint();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={MODAL_OVERLAY_TRANSITION}
          className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-modal-title"
        >
          <motion.div
            initial={MODAL_PANEL_INITIAL}
            animate={MODAL_PANEL_ANIMATE}
            exit={MODAL_PANEL_EXIT}
            transition={TRANSITION_MODAL}
            className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden"
          >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-slate-50">
          <div>
            <h2 id="export-modal-title" className="text-sm font-semibold">
              Export Project Deliverables
            </h2>
            <p className="text-[11px] text-slate-400">
              {project.context.name} · {threadSummary.populatedCount} active sections
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
            aria-label="Close export dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          {/* Formatted Full-Project PDF Document Card */}
          <div className="rounded-lg border border-sky-200 bg-sky-50/40 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Printer className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Formatted Engineering PDF Document
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Converts {pdfOptions.scope === 'all-sections' ? `all ${threadSummary.populatedCount} populated project threads (${threadSummary.totalMessages} messages)` : `the active section thread (${activeSectionId})`} into a paginated print/PDF dossier with schematics and diagrams.
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="pdf-scope"
                  checked={pdfOptions.scope === 'all-sections'}
                  onChange={() =>
                    onChangePdfOptions({ ...pdfOptions, scope: 'all-sections' })
                  }
                  className="accent-sky-700"
                />
                <span>All project threads ({threadSummary.populatedCount})</span>
              </label>

              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="pdf-scope"
                  checked={pdfOptions.scope === 'active-section'}
                  onChange={() =>
                    onChangePdfOptions({ ...pdfOptions, scope: 'active-section' })
                  }
                  className="accent-sky-700"
                />
                <span>Active section only</span>
              </label>

              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfOptions.includeContextAndPins}
                  onChange={(e) =>
                    onChangePdfOptions({
                      ...pdfOptions,
                      includeContextAndPins: e.target.checked,
                    })
                  }
                  className="accent-sky-700 rounded"
                />
                <span>Context &amp; pinned artifacts ({project.pinnedArtifacts.length})</span>
              </label>

              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pdfOptions.includeMemories}
                  onChange={(e) =>
                    onChangePdfOptions({
                      ...pdfOptions,
                      includeMemories: e.target.checked,
                    })
                  }
                  className="accent-sky-700 rounded"
                />
                <span>Agent memory decisions ({memoryCount})</span>
              </label>
            </div>

            <button
              type="button"
              onClick={handlePrintPdf}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Generate &amp; Save Formatted PDF</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportMarkdown}
            className="w-full flex items-start gap-3 p-3.5 text-left rounded-lg border border-slate-200 hover:border-sky-600 hover:bg-slate-50 transition-colors"
          >
            <FileText className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Single Markdown Document (.md)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Includes Project Context, all pinned artifacts, and every section output.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={handleExportZip}
            className="w-full flex items-start gap-3 p-3.5 text-left rounded-lg border border-slate-200 hover:border-sky-600 hover:bg-slate-50 transition-colors"
          >
            <Archive className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Source &amp; Firmware Bundle (.zip)
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Packages PROJECT.md alongside extracted tscircuit (.tsx) and firmware files.
              </div>
            </div>
          </button>

          <AnimatePresence>
            {statusMessage && (
              <motion.div
                initial={{ opacity: 0, y: 4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 2, scale: 0.98 }}
                transition={TRANSITION_FAST}
                className="flex items-center gap-2 p-2.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900"
              >
                <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{statusMessage}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
