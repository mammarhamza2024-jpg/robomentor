import React, { useEffect, useId, useState } from 'react';
import type mermaidType from 'mermaid';
import { AlertTriangle, Check, Code2, Copy, GitFork, Wrench } from 'lucide-react';

let mermaidPromise: Promise<typeof mermaidType> | null = null;
async function getMermaid(): Promise<typeof mermaidType> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((mod) => {
      const m = mod.default;
      m.initialize({
        startOnLoad: false,
        theme: 'neutral',
        securityLevel: 'loose',
        fontFamily: 'Inter, system-ui, sans-serif',
      });
      return m;
    });
  }
  return mermaidPromise;
}

interface MermaidViewerProps {
  code: string;
  onFixRequest?: (prompt: string) => void;
}

export const MermaidViewer: React.FC<MermaidViewerProps> = ({ code, onFixRequest }) => {
  const rawId = useId();
  const diagramId = `mmd-${rawId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setError(null);

    getMermaid()
      .then((mermaid) => mermaid.render(diagramId, code.trim()))
      .then(({ svg: renderedSvg }) => {
        if (!active) return;
        setSvg(renderedSvg);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Invalid Mermaid syntax');
        setSvg('');
      });

    return () => {
      active = false;
      const orphan = document.getElementById(`d${diagramId}`);
      if (orphan) orphan.remove();
    };
  }, [code, diagramId]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="my-2 rounded-lg border border-[#E8ECF1] bg-white overflow-hidden"
      data-testid="mermaid-viewer"
      data-status={error ? 'error' : svg ? 'ready' : 'loading'}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#F7F8FA] border-b border-[#E8ECF1]">
        <div className="flex items-center gap-1.5">
          <GitFork className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
          <span className="text-xs font-medium text-[#172033] whitespace-nowrap">
            Mermaid Diagram
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!error && (
            <button
              type="button"
              onClick={() => setShowSource((s) => !s)}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Code2 className="w-3 h-3" />
              <span>{showSource ? 'Preview' : 'Source'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            aria-label="Copy Mermaid source"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {error ? (
        <div className="p-3 space-y-2.5 bg-red-50/50">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2 text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold">Mermaid Syntax Error</div>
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
                    `Fix this Mermaid diagram so it renders without syntax errors.\n\nRenderer error:\n${error}\n\nFailing diagram:\n\`\`\`mermaid\n${code}\n\`\`\``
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
      ) : showSource ? (
        <pre className="p-2.5 bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto leading-snug">
          <code>{code}</code>
        </pre>
      ) : (
        <div
          className="p-3 bg-white flex items-center justify-center overflow-x-auto [&>svg]:max-w-full [&>svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      )}
    </div>
  );
};
