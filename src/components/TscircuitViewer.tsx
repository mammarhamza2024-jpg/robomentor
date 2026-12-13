import React, { Suspense, lazy, useEffect, useId, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { AnyCircuitElement } from 'circuit-json';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  Loader2,
  Wrench,
} from 'lucide-react';
import { compileTscircuit, TscircuitCompileResult } from '../lib/tscircuitQueue';
import { triggerFileDownload } from '../lib/exporter';

const LazyCircuit3DPcbCanvas = lazy(() => import('./Circuit3DPcbCanvas'));

interface TscircuitViewerProps {
  code: string;
  blockId: string;
  onFixRequest?: (prompt: string) => void;
}

type ViewTab = 'schematic' | 'pcb' | '3d' | 'source';

export interface Board3DViewProps {
  circuitJson: AnyCircuitElement[];
}

export const Board3DPreview: React.FC<Board3DViewProps> = ({ circuitJson }) => {
  return (
    <Suspense
      fallback={
        <div className="h-[340px] w-full flex items-center justify-center bg-[#0a1310] text-xs font-mono text-emerald-300 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading 3D WebGL PCB viewer...</span>
        </div>
      }
    >
      <LazyCircuit3DPcbCanvas circuitJson={circuitJson} />
    </Suspense>
  );
};

export const TscircuitViewer: React.FC<TscircuitViewerProps> = ({
  code,
  blockId,
  onFixRequest,
}) => {
  const tabGroupId = useId();
  const [activeTab, setActiveTab] = useState<ViewTab>('schematic');
  const [compiled, setCompiled] = useState<TscircuitCompileResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    compileTscircuit(code)
      .then((result) => {
        if (!active) return;
        setCompiled(result);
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
  }, [code]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    triggerFileDownload(`${blockId}.tsx`, code, 'text/typescript;charset=utf-8');
  };

  return (
    <div
      className="my-2 rounded-lg border border-slate-200 bg-white overflow-hidden"
      data-testid="tscircuit-viewer"
      data-status={loading ? 'loading' : error ? 'error' : 'ready'}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 border-b border-slate-200">
        <div className="flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-blue-700 shrink-0" />
          <span className="text-xs font-medium text-slate-800 whitespace-nowrap">
            tscircuit Hardware Preview
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!error && (
            <div className="flex items-center bg-slate-200/70 p-0.5 rounded-md">
              {(['schematic', 'pcb', '3d', 'source'] as ViewTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`relative px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tab
                      ? 'text-slate-900'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {activeTab === tab && (
                    <motion.span
                      layoutId={`tsc-pill-${tabGroupId}`}
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 bg-white rounded shadow-xs"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">
                    {tab === 'pcb'
                      ? 'PCB'
                      : tab === '3d'
                        ? '3D'
                        : tab.charAt(0).toUpperCase() + tab.slice(1)}
                  </span>
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            aria-label="Copy tscircuit code"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            aria-label="Download tscircuit source"
          >
            <Download className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Content */}
      {loading && (
        <div className="h-48 flex items-center justify-center bg-slate-50 text-xs font-mono text-slate-500">
          Compiling tscircuit netlist & PCB geometry...
        </div>
      )}

      {!loading && error && (
        <div className="p-3 space-y-2.5 bg-red-50/50">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2 text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold">tscircuit Compilation Error</div>
                <pre className="mt-1 text-xs font-mono text-red-800 whitespace-pre-wrap break-words">
                  {error}
                </pre>
              </div>
            </div>
            {onFixRequest && (
              <button
                type="button"
                onClick={() =>
                  onFixRequest(
                    `Fix this tscircuit block so it compiles cleanly.\n\nCompiler error:\n${error}\n\nFailing code:\n\`\`\`tscircuit\n${code}\n\`\`\``
                  )
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Wrench className="w-3 h-3" />
                <span>Fix this</span>
              </button>
            )}
          </div>
          <pre className="p-2.5 rounded bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto">
            <code>{code}</code>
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
            {activeTab === 'schematic' && (
              <div
                className="p-2.5 bg-white flex items-center justify-center overflow-auto max-h-[340px] [&>svg]:max-w-full [&>svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: compiled.schematicSvg }}
              />
            )}
            {activeTab === 'pcb' && (
              <div
                className="p-2.5 bg-[#09120e] flex items-center justify-center overflow-auto max-h-[340px] [&>svg]:max-w-full [&>svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: compiled.pcbSvg }}
              />
            )}
            {activeTab === '3d' && <Board3DPreview circuitJson={compiled.circuitJson} />}
            {activeTab === 'source' && (
              <div className="relative bg-slate-900 text-slate-100">
                <div className="flex items-center gap-1.5 px-3 py-1 border-b border-slate-800 text-[11px] font-mono text-slate-400">
                  <Code2 className="w-3 h-3" />
                  <span>index.tsx</span>
                </div>
                <pre className="p-2.5 text-xs font-mono overflow-x-auto leading-snug">
                  <code>{code}</code>
                </pre>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </div>
  );
};
