import { ChatMessage, Project, SectionId } from '../types/workspace';

export interface CrossSectionFeedItem {
  sectionId: SectionId;
  sectionIndex: string;
  sectionName: string;
  messageCount: number;
  attachedFiles: string[];
  digest: string;
}

interface SectionMeta {
  id: SectionId;
  index: string;
  name: string;
}

const SECTION_META_LIST: SectionMeta[] = [
  { id: 'project-brief', index: '01', name: 'Project Brief' },
  { id: 'system-architecture', index: '02', name: 'System Architecture' },
  { id: 'components-bom', index: '03', name: 'Components & BOM' },
  { id: 'circuit-design', index: '04', name: 'Circuit Design' },
  { id: 'firmware', index: '05', name: 'Firmware' },
  { id: 'robotics-control', index: '06', name: 'Robotics & Control' },
  { id: 'debugging', index: '07', name: 'Debugging & Troubleshooting' },
  { id: 'test-bringup', index: '08', name: 'Test & Bring-up' },
  { id: 'pcb-manufacturing', index: '09', name: 'PCB & Manufacturing' },
];

function stripFencedBlocksForDigest(markdown: string): string {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, '[code/diagram block]');
  return withoutCode
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/^>\s*\[!(WARNING|DANGER|NOTE)\]\s*/gim, '$1: ')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function collectThreadAttachmentNames(messages: ChatMessage[]): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const m of messages) {
    for (const att of m.attachments || []) {
      const name = att.name?.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        names.push(name);
      }
    }
  }
  return names;
}

export function extractSectionDigest(messages: ChatMessage[], maxChars = 600): string {
  if (!messages || messages.length === 0) return '';

  const recentUsers = messages
    .filter((m) => m.role === 'user' && m.content.trim())
    .slice(-2);
  const recentModels = messages
    .filter((m) => m.role === 'model' && !m.isError && m.content.trim())
    .slice(-2);
  const attachedNames = collectThreadAttachmentNames(messages);

  const parts: string[] = [];
  if (attachedNames.length > 0) {
    parts.push(`Files: ${attachedNames.join(', ')}`);
  }
  if (recentUsers.length > 0) {
    const topics = recentUsers
      .map((m) => stripFencedBlocksForDigest(m.content).slice(0, 120))
      .filter(Boolean);
    if (topics.length > 0) {
      parts.push(`Topics: ${topics.join(' / ')}`);
    }
  }
  if (recentModels.length > 0) {
    const findings = recentModels
      .map((m) => stripFencedBlocksForDigest(m.content).slice(0, 200))
      .filter(Boolean);
    if (findings.length > 0) {
      parts.push(`Decisions: ${findings.join(' / ')}`);
    }
  }

  const combined = parts.join(' | ');
  if (combined.length <= maxChars) return combined;
  return `${combined.slice(0, maxChars - 3).trim()}...`;
}

export function buildCrossSectionContext(
  project: Project,
  activeSectionId: SectionId
): {
  feeds: CrossSectionFeedItem[];
  promptBlock: string;
} {
  const feeds: CrossSectionFeedItem[] = [];

  for (const meta of SECTION_META_LIST) {
    if (meta.id === activeSectionId) continue;
    const msgs = project.threads[meta.id] || [];
    if (msgs.length === 0) continue;
    const digest = extractSectionDigest(msgs);
    if (!digest) continue;
    feeds.push({
      sectionId: meta.id,
      sectionIndex: meta.index,
      sectionName: meta.name,
      messageCount: msgs.length,
      attachedFiles: collectThreadAttachmentNames(msgs),
      digest,
    });
  }

  if (feeds.length === 0) {
    return {
      feeds: [],
      promptBlock:
        'CROSS-SECTION SHARED CONTEXT: No other sections have recorded threads yet for this project.',
    };
  }

  const lines: string[] = [
    'CROSS-SECTION SHARED CONTEXT (Live Decisions, Files & Findings from Other Sections of This Project):',
  ];
  for (const feed of feeds) {
    lines.push(
      `- [${feed.sectionIndex}. ${feed.sectionName} · ${feed.messageCount} msg${feed.messageCount === 1 ? '' : 's'}]: ${feed.digest}`
    );
  }
  lines.push(
    'Reference and stay consistent with these cross-section decisions and uploaded files even if they have not yet been formally pinned.'
  );

  return {
    feeds,
    promptBlock: lines.join('\n'),
  };
}
