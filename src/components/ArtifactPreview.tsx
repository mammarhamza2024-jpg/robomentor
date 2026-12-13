import React, { useEffect, useId, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BookmarkPlus,
  Box,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  Layers,
  MessageSquare,
} from 'lucide-react';
import { PinnedArtifact } from '../types/workspace';
import { compileTscircuit, TscircuitCompileResult } from '../lib/tscircuitQueue';
import {
  convertKicadToTscircuit,
  detectKicadArtifact,
  KicadArtifactFormat,
} from '../lib/kicadToTscircuit';
import { triggerFileDownload } from '../lib/exporter';
import { Board3DPreview } from './TscircuitViewer';

type ArtifactViewTab = '3d' | 'pcb' | 'schematic' | 'tscircuit' | 'kicad';

export interface ArtifactPreviewProps {
  artifact?: PinnedArtifact;
  source?: string;
  title?: string;
  kicadType?: KicadArtifactFormat;
  onPinArtifact?: (draft: {
    title: string;
    kind: KicadArtifactFormat;
    content: string;
  }) => void;
  onAskAgent?: (prompt: string) => void;
}

export const ArtifactPreview: React.FC<ArtifactPreviewProps> = ({
  artifact,
  source,
  title,
  kicadType,
  onPinArtifact,
  onAskAgent,
}) => {
  const rawContent = artifact?.content ?? source ?? '';
  const resolvedTitle = artifact?.title ?? title ?? 'kicad-artifact';
  const format: KicadArtifactFormat = useMemo(
    () =>
      kicadType ||
      detectKicadArtifact({
        kind: artifact?.kind,
        title: resolvedTitle,
        content: rawContent,
      }) ||
      'kicad_pcb',
    [kicadType, artifact?.kind, resolvedTitle, rawContent]
  );

  const conversion = useMemo(
    () => convertKicadToTscircuit(rawContent, format, resolvedTitle),
    [rawContent, format, resolvedTitle]
  );

  const tabGroupId = useId();
  const [activeTab, setActiveTab] = useState<ArtifactViewTab>(
    format === 'kicad_sch' ? 'schematic' : '3d'
  );
  const [compiled, setCompiled] = useState<TscircuitCompileResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActiveTab(format === 'kicad_sch' ? 'schematic' : '3d');
  }, [format, artifact?.id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    compileTscircuit(conversion.tscircuitCode)
      .then((res) => {
        if (!active) return;
        setCompiled(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [conversion.tscircuitCode]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(rawContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const ext = format === 'kicad_sch' ? 'kicad_sch' : 'kicad_pcb';
    const filename = resolvedTitle.toLowerCase().endsWith(`.${ext}`)
      ? resolvedTitle
      : `${resolvedTitle.replace(/[^a-zA-Z0-9_.-]/g, '-')}.${ext}`;
    triggerFileDownload(filename, rawContent, 'text/plain;charset=utf-8');
  };

  const tabs: Array<{ id: ArtifactViewTab; label: string }> =
    format === 'kicad_sch'
      ? [
          { id: 'schematic', label: '2D Schematic' },
          { id: 'pcb', label: '2D PCB' },
          { id: '3d', label: '3D View' },
          { id: 'tscircuit', label: 'tscircuit' },
          { id: 'kicad', label: 'KiCad Source' },
        ]
      : [
          { id: '3d', label: '3D View' },
          { id: 'pcb', label: '2D PCB' },
          { id: 'schematic', label: '2D Schematic' },
          { id: 'tscircuit', label: 'tscircuit' },
          { id: 'kicad', label: 'KiCad Source' },
        ];

  return (
    <div
      className="my-2 rounded-lg border border-slate-200 bg-white overflow-hidden shadow-xs"
      data-testid="artifact-preview"
      data-kicad-format={format}
      data-status={loading ? 'loading' : error ? 'error' : 'ready'}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 border-b border-slate-200">
        <div className="min-w-0 flex items-center gap-2">
          {format === 'kicad_pcb' ? (
            <Box className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          ) : (
            <Layers className="w-3.5 h-3.5 text-sky-700 shrink-0" />
          )}
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-900 truncate max-w-[220px]">
                {resolvedTitle}
              </span>
              {artifact && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                  v{artifact.version}
                </span>
              )}
            </div>
            <div className="text-[11px] font-mono text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1">
              <span>.{format}</span>
              <span aria-hidden="true">·</span>
              <span>
                {conversion.boardWidthMm}x{conversion.boardHeightMm}mm
              </span>
              <span aria-hidden="true">·</span>
              <span>{conversion.componentCount} parts</span>
              <span aria-hidden="true">·</span>
              <span>{conversion.netCount} nets</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {!error && (
            <div
              className="flex items-center bg-slate-200/75 p-0.5 rounded-md"
              role="tablist"
              aria-label={`Preview modes for ${resolvedTitle}`}
            >
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'text-slate-900'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {activeTab === tab.id && (
                    <motion.span
                      layoutId={`art-pill-${tabGroupId}`}
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 bg-white rounded shadow-xs"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              ))}
            </div>
          )}

          {!artifact && onPinArtifact && (
            <button
              type="button"
              onClick={() =>
                onPinArtifact({
                  title: resolvedTitle,
                  kind: format,
                  content: rawContent,
                })
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="w-3 h-3" />
              <span>Pin .{format}</span>
            </button>
          )}

          {onAskAgent && (
            <button
              type="button"
              onClick={() =>
                onAskAgent(
                  `Inspect the pinned ${format} artifact "${resolvedTitle}" (${conversion.componentCount} components, ${conversion.netCount} nets, ${conversion.boardWidthMm}x${conversion.boardHeightMm} mm) and review clearances, decoupling, and routing improvements.`
                )
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              aria-label={`Ask specialist agent about ${resolvedTitle}`}
            >
              <MessageSquare className="w-3 h-3 text-sky-700" />
              <span className="hidden sm:inline">Review</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            aria-label={`Copy ${resolvedTitle} KiCad source`}
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-600" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            aria-label={`Download ${resolvedTitle}`}
          >
            <Download className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Viewport */}
      {loading && (
        <div className="h-48 flex items-center justify-center gap-2 bg-slate-50 text-xs font-mono text-slate-500">
          <Cpu className="w-4 h-4 text-sky-700 animate-pulse" />
          <span>Compiling .{format} artifact via tscircuit...</span>
        </div>
      )}

      {!loading && error && (
        <div className="p-3 space-y-2 bg-amber-50/70">
          <div className="flex items-start gap-2 text-amber-900 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">tscircuit preview fallback</div>
              <p className="text-amber-800 mt-0.5">{error}</p>
            </div>
          </div>
          <pre className="p-2.5 rounded bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto max-h-48">
            <code>{rawContent}</code>
          </pre>
        </div>
      )}

      {!loading && !error && compiled && (
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
          >
            {activeTab === '3d' && <Board3DPreview circuitJson={compiled.circuitJson} />}

            {activeTab === 'pcb' && (
              <div
                className="p-2.5 bg-[#09120e] flex items-center justify-center overflow-auto max-h-[320px] [&>svg]:max-w-full [&>svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: compiled.pcbSvg }}
              />
            )}

            {activeTab === 'schematic' && (
              <div
                className="p-2.5 bg-white flex items-center justify-center overflow-auto max-h-[320px] [&>svg]:max-w-full [&>svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: compiled.schematicSvg }}
              />
            )}

            {activeTab === 'tscircuit' && (
              <div className="bg-slate-900 text-slate-100">
                <div className="flex items-center gap-1.5 px-3 py-1 border-b border-slate-800 text-[11px] font-mono text-slate-400">
                  <Code2 className="w-3 h-3" />
                  <span>converted-kicad.tsx</span>
                </div>
                <pre className="p-2.5 text-xs font-mono overflow-x-auto max-h-60 leading-snug">
                  <code>{conversion.tscircuitCode}</code>
                </pre>
              </div>
            )}

            {activeTab === 'kicad' && (
              <div className="bg-slate-900 text-slate-100">
                <div className="flex items-center gap-1.5 px-3 py-1 border-b border-slate-800 text-[11px] font-mono text-slate-400">
                  <Code2 className="w-3 h-3" />
                  <span>{resolvedTitle}</span>
                </div>
                <pre className="p-2.5 text-xs font-mono overflow-x-auto max-h-60 leading-snug">
                  <code>{rawContent}</code>
                </pre>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
};
