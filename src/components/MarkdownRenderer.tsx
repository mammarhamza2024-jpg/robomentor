import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronDown } from 'lucide-react';
import { parseMarkdownSegments } from '../lib/markdownParser';
import { TscircuitViewer } from './TscircuitViewer';
import { ArtifactPreview } from './ArtifactPreview';
import { MermaidViewer } from './MermaidViewer';
import { CodeBlockViewer } from './CodeBlockViewer';
import { CalloutCard } from './CalloutCard';

interface MarkdownRendererProps {
  content: string;
  messageId: string;
  isStreaming?: boolean;
  collapsibleHeadings?: boolean;
  onFixRequest?: (prompt: string) => void;
  onPinKicadArtifact?: (draft: {
    title: string;
    kind: 'kicad_pcb' | 'kicad_sch';
    content: string;
  }) => void;
}

interface MarkdownSectionChunk {
  heading?: string;
  body: string;
}

function splitMarkdownByH2(markdown: string): MarkdownSectionChunk[] {
  const lines = markdown.split('\n');
  const chunks: MarkdownSectionChunk[] = [];
  let currentHeading: string | undefined;
  let buffer: string[] = [];
  let inFence = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }
    if (!inFence && /^##\s+/.test(line)) {
      const text = buffer.join('\n').trim();
      if (text || currentHeading) {
        chunks.push({ heading: currentHeading, body: text });
      }
      currentHeading = line.replace(/^##\s+/, '').trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }

  const tail = buffer.join('\n').trim();
  if (tail || currentHeading) {
    chunks.push({ heading: currentHeading, body: tail });
  }
  return chunks;
}

const MarkdownBody: React.FC<{
  content: string;
  messageId: string;
  isStreaming: boolean;
  onFixRequest?: (prompt: string) => void;
  onPinKicadArtifact?: (draft: {
    title: string;
    kind: 'kicad_pcb' | 'kicad_sch';
    content: string;
  }) => void;
}> = ({ content, messageId, isStreaming, onFixRequest, onPinKicadArtifact }) => {
  const segments = useMemo(
    () => parseMarkdownSegments(content, { isStreaming, idPrefix: messageId }),
    [content, isStreaming, messageId]
  );

  return (
    <div className="space-y-1">
      {segments.map((seg, idx) => {
        if (seg.type === 'tscircuit') {
          return (
            <TscircuitViewer
              key={seg.id}
              code={seg.code}
              blockId={seg.id}
              onFixRequest={onFixRequest}
            />
          );
        }

        if (seg.type === 'kicad') {
          return (
            <ArtifactPreview
              key={seg.id}
              source={seg.code}
              title={`inline-${seg.id}.${seg.format}`}
              kicadType={seg.format}
              onPinArtifact={onPinKicadArtifact}
              onAskAgent={onFixRequest}
            />
          );
        }

        if (seg.type === 'mermaid') {
          return (
            <MermaidViewer
              key={seg.id}
              code={seg.code}
              onFixRequest={onFixRequest}
            />
          );
        }

        if (seg.type === 'code') {
          return (
            <CodeBlockViewer
              key={seg.id}
              language={seg.language}
              code={seg.code}
              blockId={seg.id}
            />
          );
        }

        if (seg.type === 'pending-fence') {
          return (
            <div
              key={`pending-${idx}`}
              className="my-2 rounded-lg border border-[#E8ECF1] bg-[#172033] text-slate-200 overflow-hidden"
            >
              <div className="px-2.5 py-1 bg-[#1E293B] text-[11px] font-mono text-slate-300">
                Streaming {seg.language} block...
              </div>
              <pre className="p-2.5 text-xs font-mono overflow-x-auto">
                <code>{seg.code}</code>
              </pre>
            </div>
          );
        }

        if (seg.type === 'callout') {
          return (
            <CalloutCard
              key={`callout-${idx}`}
              variant={seg.variant}
              title={seg.title}
              body={seg.body}
            />
          );
        }

        return (
          <div key={`md-${idx}`} className="prose-engineering">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                table: ({ children }) => (
                  <div className="my-2 overflow-x-auto rounded-lg border border-[#E8ECF1] bg-white">
                    <table className="w-full text-left border-collapse text-xs tabular-nums">
                      {children}
                    </table>
                  </div>
                ),
                thead: ({ children }) => (
                  <thead className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[#172033] font-semibold">
                    {children}
                  </thead>
                ),
                th: ({ children }) => (
                  <th className="px-2.5 py-1.5 whitespace-nowrap">{children}</th>
                ),
                td: ({ children }) => (
                  <td className="px-2.5 py-1.5 border-t border-[#E8ECF1] text-[#273248] align-top">
                    {children}
                  </td>
                ),
                tr: ({ children }) => (
                  <tr className="hover:bg-[#F7F8FA]/80 transition-colors">{children}</tr>
                ),
              }}
            >
              {seg.content}
            </ReactMarkdown>
          </div>
        );
      })}
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  messageId,
  isStreaming = false,
  collapsibleHeadings = true,
  onFixRequest,
  onPinKicadArtifact,
}) => {
  const chunks = useMemo(() => {
    if (!collapsibleHeadings || isStreaming || content.length < 1400) {
      return null;
    }
    const split = splitMarkdownByH2(content);
    const headedCount = split.filter((c) => Boolean(c.heading)).length;
    return headedCount >= 3 ? split : null;
  }, [collapsibleHeadings, content, isStreaming]);

  if (!chunks) {
    return (
      <MarkdownBody
        content={content}
        messageId={messageId}
        isStreaming={isStreaming}
        onFixRequest={onFixRequest}
        onPinKicadArtifact={onPinKicadArtifact}
      />
    );
  }

  return (
    <div className="space-y-2">
      {chunks.map((chunk, idx) => {
        if (!chunk.heading) {
          return (
            <MarkdownBody
              key={`intro-${idx}`}
              content={chunk.body}
              messageId={`${messageId}-intro-${idx}`}
              isStreaming={false}
              onFixRequest={onFixRequest}
              onPinKicadArtifact={onPinKicadArtifact}
            />
          );
        }

        const defaultOpen = idx < 3 || chunk.body.length < 700;
        return (
          <details
            key={`sec-${idx}-${chunk.heading}`}
            open={defaultOpen}
            className="group rounded-lg border border-[#E8ECF1] bg-[#FFFFFF] overflow-hidden"
          >
            <summary className="list-none cursor-pointer select-none px-3 py-2 bg-[#F7F8FA]/80 hover:bg-[#F7F8FA] flex items-center justify-between gap-2 transition-colors">
              <span className="font-display text-[13.5px] font-semibold text-[#172033]">
                {chunk.heading}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#8490A3] transition-transform duration-150 group-open:rotate-180 shrink-0" />
            </summary>
            <div className="p-3 border-t border-[#E8ECF1]">
              <MarkdownBody
                content={chunk.body}
                messageId={`${messageId}-sec-${idx}`}
                isStreaming={false}
                onFixRequest={onFixRequest}
                onPinKicadArtifact={onPinKicadArtifact}
              />
            </div>
          </details>
        );
      })}
    </div>
  );
};
