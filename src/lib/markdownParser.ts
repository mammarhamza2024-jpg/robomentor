export type CalloutVariant = 'WARNING' | 'DANGER' | 'NOTE';

export type ParsedSegment =
  | { type: 'markdown'; content: string }
  | { type: 'tscircuit'; code: string; id: string }
  | { type: 'kicad'; format: 'kicad_pcb' | 'kicad_sch'; code: string; id: string }
  | { type: 'mermaid'; code: string; id: string }
  | { type: 'code'; language: string; code: string; id: string }
  | { type: 'pending-fence'; language: string; code: string }
  | { type: 'callout'; variant: CalloutVariant; title: string; body: string };

/**
 * Splits a Markdown response (including partial/streaming responses) into structured
 * renderable segments: standard Markdown, closed tscircuit blocks, closed mermaid blocks,
 * closed KiCad blocks, closed language-tagged code blocks, unclosed streaming fences, and callouts.
 */
export function parseMarkdownSegments(
  input: string,
  options: { isStreaming?: boolean; idPrefix?: string } = {}
): ParsedSegment[] {
  const { isStreaming = false, idPrefix = 'blk' } = options;
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const segments: ParsedSegment[] = [];

  let markdownBuffer: string[] = [];
  let blockCounter = 0;

  const flushMarkdown = () => {
    if (markdownBuffer.length === 0) return;
    const text = markdownBuffer.join('\n');
    markdownBuffer = [];
    if (text.trim().length === 0) return;
    const withCallouts = extractCalloutsFromMarkdown(text);
    segments.push(...withCallouts);
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fenceOpenMatch = line.match(/^```([a-zA-Z0-9_-]*)\s*$/);

    if (fenceOpenMatch) {
      flushMarkdown();
      const rawLang = (fenceOpenMatch[1] || '').trim().toLowerCase();
      const codeLines: string[] = [];
      let closed = false;
      i += 1;

      while (i < lines.length) {
        if (/^```\s*$/.test(lines[i])) {
          closed = true;
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }

      const code = codeLines.join('\n');
      if (!closed && isStreaming) {
        segments.push({
          type: 'pending-fence',
          language: rawLang || 'text',
          code,
        });
      } else {
        const blockId = `${idPrefix}-${blockCounter++}`;
        if (rawLang === 'tscircuit' || rawLang === 'tsx-circuit') {
          segments.push({ type: 'tscircuit', code, id: blockId });
        } else if (
          rawLang === 'kicad_pcb' ||
          rawLang === 'kicad-pcb' ||
          /^\(\s*kicad_pcb\b/i.test(code.trim())
        ) {
          segments.push({ type: 'kicad', format: 'kicad_pcb', code, id: blockId });
        } else if (
          rawLang === 'kicad_sch' ||
          rawLang === 'kicad-sch' ||
          /^\(\s*kicad_sch\b/i.test(code.trim())
        ) {
          segments.push({ type: 'kicad', format: 'kicad_sch', code, id: blockId });
        } else if (rawLang === 'mermaid') {
          segments.push({ type: 'mermaid', code, id: blockId });
        } else {
          segments.push({
            type: 'code',
            language: rawLang || 'text',
            code,
            id: blockId,
          });
        }
      }
      continue;
    }

    markdownBuffer.push(line);
    i += 1;
  }

  flushMarkdown();
  return segments;
}

/**
 * Extracts GitHub-style blockquote callouts (`> [!WARNING]`, `> [!DANGER]`, `> [!NOTE]`)
 * from plain markdown chunks while preserving normal markdown & blockquotes.
 */
export function extractCalloutsFromMarkdown(markdown: string): ParsedSegment[] {
  const lines = markdown.split('\n');
  const results: ParsedSegment[] = [];
  let proseLines: string[] = [];

  const flushProse = () => {
    if (proseLines.length === 0) return;
    const text = proseLines.join('\n');
    proseLines = [];
    if (text.trim().length > 0) {
      results.push({ type: 'markdown', content: text });
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const calloutStart = line.match(/^>\s*\[!(WARNING|DANGER|NOTE)\]\s*(.*)$/i);

    if (calloutStart) {
      flushProse();
      const variant = calloutStart[1].toUpperCase() as CalloutVariant;
      const inlineFirstLine = calloutStart[2]?.trim() || '';
      const bodyLines: string[] = [];
      if (inlineFirstLine) {
        bodyLines.push(inlineFirstLine);
      }

      i += 1;
      while (i < lines.length && /^>/.test(lines[i])) {
        bodyLines.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }

      const titleMap: Record<CalloutVariant, string> = {
        DANGER: 'Safety Danger',
        WARNING: 'Hardware Warning',
        NOTE: 'Datasheet & Design Note',
      };

      results.push({
        type: 'callout',
        variant,
        title: titleMap[variant],
        body: bodyLines.join('\n').trim(),
      });
      continue;
    }

    proseLines.push(line);
    i += 1;
  }

  flushProse();
  return results;
}

export interface ExtractedArtifacts {
  tscircuitFiles: { filename: string; code: string }[];
  firmwareFiles: { filename: string; language: string; code: string }[];
}

const LANG_EXTENSION_MAP: Record<string, string> = {
  cpp: 'cpp',
  'c++': 'cpp',
  c: 'c',
  h: 'h',
  hpp: 'hpp',
  python: 'py',
  py: 'py',
  rust: 'rs',
  rs: 'rs',
  ini: 'ini',
  yaml: 'yaml',
  yml: 'yaml',
  json: 'json',
  bash: 'sh',
  sh: 'sh',
  toml: 'toml',
  cmake: 'cmake',
};

export function extractExportableCodeBlocks(
  markdownInputs: { sectionId: string; content: string }[]
): ExtractedArtifacts {
  const tscircuitFiles: { filename: string; code: string }[] = [];
  const firmwareFiles: { filename: string; language: string; code: string }[] = [];

  let circuitCount = 1;
  let fwCount = 1;

  for (const entry of markdownInputs) {
    const segments = parseMarkdownSegments(entry.content, { isStreaming: false });
    for (const seg of segments) {
      if (seg.type === 'tscircuit') {
        tscircuitFiles.push({
          filename: `circuits/${entry.sectionId}-${circuitCount++}.tsx`,
          code: seg.code,
        });
      } else if (seg.type === 'code') {
        const ext = LANG_EXTENSION_MAP[seg.language.toLowerCase()];
        if (ext) {
          const baseName =
            seg.language.toLowerCase() === 'ini' && seg.code.includes('[env:')
              ? `firmware/platformio-${fwCount++}.ini`
              : `firmware/${entry.sectionId}-${fwCount++}.${ext}`;
          firmwareFiles.push({
            filename: baseName,
            language: seg.language,
            code: seg.code,
          });
        }
      }
    }
  }

  return { tscircuitFiles, firmwareFiles };
}
