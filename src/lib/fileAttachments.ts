import { ChatAttachment, ChatMessage, PinnedArtifact } from '../types/workspace';

export const MAX_ATTACHMENT_FILES = 4;
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB per file
export const MAX_TEXT_ATTACHMENT_CHARS = 32000;

const TEXT_EXTENSIONS = new Set([
  'c',
  'cpp',
  'cc',
  'cxx',
  'h',
  'hpp',
  'ino',
  'py',
  'rs',
  'ts',
  'tsx',
  'js',
  'jsx',
  'json',
  'ini',
  'toml',
  'yaml',
  'yml',
  'csv',
  'log',
  'md',
  'txt',
  'svg',
  'xml',
  'cfg',
  'conf',
  'cmake',
  'kicad_sch',
  'kicad_pcb',
  'kicad_pro',
  'sch',
  'brd',
  'net',
]);

const BINARY_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
]);

export function getFileExtension(filename: string): string {
  const base = filename.trim().split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase();
}

export function classifyAttachmentType(
  filename: string,
  mimeType: string
): 'text' | 'binary' | 'unsupported' {
  const normalizedMime = mimeType.trim().toLowerCase();
  const ext = getFileExtension(filename);

  if (BINARY_MIME_TYPES.has(normalizedMime)) {
    return 'binary';
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || ext === 'pdf') {
    return 'binary';
  }

  if (
    normalizedMime.startsWith('text/') ||
    normalizedMime === 'application/json' ||
    normalizedMime === 'application/xml' ||
    normalizedMime === 'image/svg+xml' ||
    TEXT_EXTENSIONS.has(ext) ||
    filename.toLowerCase() === 'makefile' ||
    filename.toLowerCase() === 'platformio.ini'
  ) {
    return 'text';
  }

  return 'unsupported';
}

export function normalizeBinaryMimeType(filename: string, mimeType: string): string {
  const lower = mimeType.trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (BINARY_MIME_TYPES.has(lower)) return lower;
  const ext = getFileExtension(filename);
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  return lower || 'application/octet-stream';
}

export function guessPinnedKindFromFilename(filename: string): PinnedArtifact['kind'] {
  const ext = getFileExtension(filename);
  if (ext === 'kicad_pcb') return 'kicad_pcb';
  if (ext === 'kicad_sch' || ext === 'sch') return 'kicad_sch';
  if (ext === 'brd') return 'circuit';
  if (ext === 'csv') return 'bom';
  if (
    ['c', 'cpp', 'cc', 'cxx', 'h', 'hpp', 'ino', 'py', 'rs', 'ini', 'toml', 'cmake'].includes(ext) ||
    filename.toLowerCase() === 'makefile' ||
    filename.toLowerCase() === 'platformio.ini'
  ) {
    return 'firmware';
  }
  return 'notes';
}

export function validateAttachmentBatch(
  existingCount: number,
  incomingFiles: Array<{ name: string; size: number; type: string }>
): { acceptedIndices: number[]; errors: string[] } {
  const acceptedIndices: number[] = [];
  const errors: string[] = [];
  let count = existingCount;

  incomingFiles.forEach((file, idx) => {
    if (count >= MAX_ATTACHMENT_FILES) {
      errors.push(`"${file.name}": Maximum ${MAX_ATTACHMENT_FILES} attached files per message.`);
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      errors.push(`"${file.name}": Exceeds ${formatFileSize(MAX_ATTACHMENT_BYTES)} limit.`);
      return;
    }
    const kind = classifyAttachmentType(file.name, file.type);
    if (kind === 'unsupported') {
      errors.push(
        `"${file.name}": Unsupported file format. Attach source code, logs, CSV/JSON, PNG/JPG/WebP, or PDF.`
      );
      return;
    }
    acceptedIndices.push(idx);
    count++;
  });

  return { acceptedIndices, errors };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildTextAttachmentPrompt(attachment: ChatAttachment): string {
  const trimmed =
    attachment.content.length > MAX_TEXT_ATTACHMENT_CHARS
      ? `${attachment.content.slice(0, MAX_TEXT_ATTACHMENT_CHARS)}\n\n[Truncated after ${MAX_TEXT_ATTACHMENT_CHARS} chars]`
      : attachment.content;
  return `--- ATTACHED FILE: ${attachment.name} (${attachment.mimeType || 'text/plain'}, ${formatFileSize(attachment.sizeBytes)}) ---\n${trimmed}\n--- END ATTACHED FILE ---`;
}

export interface ApiHistoryMessage {
  role: 'user' | 'model';
  content: string;
  attachments?: ChatAttachment[];
}

/**
 * Rehydrates attachments on earlier thread turns so follow-up prompts
 * continue referencing previously uploaded code, logs, schematics, or images/PDFs.
 */
export function buildHistoryWithRetainedAttachments(
  messages: ChatMessage[],
  latestAttachments: ChatAttachment[],
  storedContentByAttachmentId: Record<string, { kind: 'text' | 'binary'; content: string }>
): ApiHistoryMessage[] {
  const latestIds = new Set(latestAttachments.map((a) => a.id));
  let remainingBinarySlots = 2;
  let remainingTextSlots = 6;

  // Walk newest-to-oldest when assigning retained slots, then preserve chronological order
  const retainedPerIndex = new Map<number, ChatAttachment[]>();

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user' || !m.attachments || m.attachments.length === 0) continue;

    const hydrated: ChatAttachment[] = [];
    for (const meta of m.attachments) {
      if (latestIds.has(meta.id)) {
        const match = latestAttachments.find((a) => a.id === meta.id);
        if (match) hydrated.push(match);
        continue;
      }
      const stored = storedContentByAttachmentId[meta.id];
      if (!stored || !stored.content) continue;

      if (stored.kind === 'text' && remainingTextSlots > 0) {
        remainingTextSlots--;
        hydrated.push({
          ...meta,
          kind: 'text',
          content: stored.content,
        });
      } else if (stored.kind === 'binary' && remainingBinarySlots > 0) {
        remainingBinarySlots--;
        hydrated.push({
          ...meta,
          kind: 'binary',
          content: stored.content,
        });
      }
    }

    if (hydrated.length > 0) {
      retainedPerIndex.set(i, hydrated);
    }
  }

  return messages.map((m, idx) => {
    const atts = retainedPerIndex.get(idx);
    return atts && atts.length > 0
      ? { role: m.role, content: m.content, attachments: atts }
      : { role: m.role, content: m.content };
  });
}

export async function readBrowserFileAsAttachment(file: File): Promise<ChatAttachment> {
  const kind = classifyAttachmentType(file.name, file.type);
  if (kind === 'unsupported') {
    throw new Error(`Unsupported file format: ${file.name}`);
  }
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (kind === 'text') {
    const text = await file.text();
    return {
      id,
      name: file.name,
      mimeType: file.type || 'text/plain',
      sizeBytes: file.size,
      kind: 'text',
      content: text.slice(0, MAX_TEXT_ATTACHMENT_CHARS),
    };
  }

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });

  return {
    id,
    name: file.name,
    mimeType: normalizeBinaryMimeType(file.name, file.type),
    sizeBytes: file.size,
    kind: 'binary',
    content: base64,
  };
}
