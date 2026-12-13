import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { HLJSApi } from 'highlight.js';
import { Check, Copy, Download, Terminal } from 'lucide-react';
import { triggerFileDownload } from '../lib/exporter';
import { SPRING_MICRO } from '../lib/motion';

let hljsInstance: HLJSApi | null = null;
let hljsPromise: Promise<HLJSApi> | null = null;
function loadHljs(): Promise<HLJSApi> {
  if (hljsInstance) return Promise.resolve(hljsInstance);
  if (!hljsPromise) {
    hljsPromise = import('highlight.js').then((mod) => {
      hljsInstance = mod.default;
      return hljsInstance;
    });
  }
  return hljsPromise;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

interface CodeBlockViewerProps {
  language: string;
  code: string;
  blockId: string;
}

const EXT_MAP: Record<string, string> = {
  cpp: 'cpp',
  'c++': 'cpp',
  c: 'c',
  python: 'py',
  py: 'py',
  rust: 'rs',
  rs: 'rs',
  bash: 'sh',
  sh: 'sh',
  ini: 'ini',
  yaml: 'yaml',
  yml: 'yaml',
  json: 'json',
  toml: 'toml',
};

export const CodeBlockViewer: React.FC<CodeBlockViewerProps> = ({
  language,
  code,
  blockId,
}) => {
  const [copied, setCopied] = useState(false);
  const [hljsReady, setHljsReady] = useState<HLJSApi | null>(() => hljsInstance);

  useEffect(() => {
    if (hljsReady) return;
    let active = true;
    loadHljs()
      .then((api) => {
        if (active) setHljsReady(() => api);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [hljsReady]);

  const highlightedHtml = useMemo(() => {
    const lang = language.toLowerCase();
    try {
      if (hljsReady && lang && hljsReady.getLanguage(lang)) {
        return hljsReady.highlight(code, { language: lang }).value;
      }
    } catch {
      // Fallback safely to escaped plain text for unknown fence tags
    }
    return escapeHtml(code);
  }, [code, language, hljsReady]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    const ext = EXT_MAP[language.toLowerCase()] || 'txt';
    triggerFileDownload(`${blockId}.${ext}`, code);
  };

  return (
    <div className="my-2 rounded-lg border border-slate-800 bg-[#0d1117] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-2.5 py-1 bg-[#161b22] border-b border-slate-800 text-slate-300">
        <div className="flex items-center gap-1.5 text-[11px] font-mono">
          <Terminal className="w-3 h-3 text-slate-400" />
          <span>{language || 'text'}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded transition-colors whitespace-nowrap shrink-0"
            aria-label={`Copy ${language} code`}
          >
            <AnimatePresence mode="wait" initial={false}>
              {copied ? (
                <motion.span
                  key="code-copied"
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  transition={SPRING_MICRO}
                  className="inline-flex"
                >
                  <Check className="w-3 h-3 text-emerald-400" />
                </motion.span>
              ) : (
                <motion.span
                  key="code-copy"
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  transition={SPRING_MICRO}
                  className="inline-flex"
                >
                  <Copy className="w-3 h-3" />
                </motion.span>
              )}
            </AnimatePresence>
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded transition-colors whitespace-nowrap shrink-0"
            aria-label={`Download ${language} file`}
          >
            <Download className="w-3 h-3" />
          </button>
        </div>
      </div>
      <pre className="p-2.5 text-[12px] leading-snug font-mono overflow-x-auto dark-scrollbar text-slate-100">
        <code
          className="hljs"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      </pre>
    </div>
  );
};
