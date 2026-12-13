import {
  AgentMemory,
  MemoryCategory,
  MemoryConfidence,
  SectionId,
} from '../types/workspace';
import {
  BLUEPRINT_LIMITS,
  clampString,
  VALID_MEMORY_CATEGORIES,
  VALID_MEMORY_CONFIDENCES,
  VALID_MEMORY_SOURCES,
} from './blueprintValidation';

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_\-\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export interface ScoredMemory {
  memory: AgentMemory;
  score: number;
}

export function rankRelevantMemories(
  memories: AgentMemory[],
  projectId: string,
  sectionId: SectionId,
  queryText = '',
  limit = 8
): AgentMemory[] {
  const queryTokens = new Set(tokenize(queryText));

  const scored: ScoredMemory[] = memories
    .filter((m) => m.projectId === '' || m.projectId === projectId)
    .map((m) => {
      let score = 0;
      if (m.projectId === projectId) score += 5;
      else if (m.projectId === '') score += 3;

      if (m.sourceSection === sectionId) score += 3;
      else if (m.sourceSection === 'global') score += 1.5;

      if (m.confidence === 'explicit') score += 2;
      score += Math.min(m.useCount || 0, 5) * 0.3;

      if (queryTokens.size > 0) {
        const memTokens = new Set(tokenize(`${m.title} ${m.content} ${m.category}`));
        let overlap = 0;
        for (const tok of queryTokens) {
          if (memTokens.has(tok)) overlap += 1;
        }
        score += overlap * 2.2;
      }

      return { memory: m, score };
    });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.memory.updatedAt.localeCompare(a.memory.updatedAt);
  });

  return scored.slice(0, limit).map((s) => s.memory);
}

export function normalizeMemoryTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function sanitizeMemoryDraft(draft: {
  id?: string;
  projectId?: string;
  category?: string;
  title: string;
  content: string;
  confidence?: string;
  sourceSection?: string;
  useCount?: number;
  createdAt?: string;
  updatedAt?: string;
}): AgentMemory {
  const now = new Date().toISOString();
  const category: MemoryCategory = VALID_MEMORY_CATEGORIES.includes(
    draft.category as MemoryCategory
  )
    ? (draft.category as MemoryCategory)
    : 'hardware-decision';
  const confidence: MemoryConfidence = VALID_MEMORY_CONFIDENCES.includes(
    draft.confidence as MemoryConfidence
  )
    ? (draft.confidence as MemoryConfidence)
    : 'inferred';
  const sourceSection = VALID_MEMORY_SOURCES.includes(
    draft.sourceSection as SectionId | 'global'
  )
    ? (draft.sourceSection as SectionId | 'global')
    : 'global';

  return {
    id: draft.id || `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectId: clampString(draft.projectId || '', BLUEPRINT_LIMITS.activeProjectIdMax),
    category,
    title: clampString(draft.title.trim() || 'Engineering Note', BLUEPRINT_LIMITS.memoryTitleMax),
    content: clampString(draft.content.trim() || ' ', BLUEPRINT_LIMITS.memoryContentMax),
    confidence,
    sourceSection,
    useCount: Math.max(
      0,
      Math.min(BLUEPRINT_LIMITS.memoryUseCountMax, Math.floor(draft.useCount || 0))
    ),
    createdAt: draft.createdAt || now,
    updatedAt: draft.updatedAt || now,
  };
}

export function mergeOrUpsertMemory(
  existingList: AgentMemory[],
  candidate: AgentMemory
): { memories: AgentMemory[]; saved: AgentMemory; isCreate: boolean } {
  const normTitle = normalizeMemoryTitle(candidate.title);
  const existingIdx = existingList.findIndex(
    (m) =>
      m.id === candidate.id ||
      (m.projectId === candidate.projectId && normalizeMemoryTitle(m.title) === normTitle)
  );

  if (existingIdx >= 0) {
    const prev = existingList[existingIdx];
    const updated: AgentMemory = {
      ...prev,
      category: candidate.category,
      title: candidate.title,
      content: candidate.content,
      confidence:
        prev.confidence === 'explicit' ? 'explicit' : candidate.confidence,
      sourceSection: candidate.sourceSection,
      updatedAt: new Date().toISOString(),
    };
    const next = [...existingList];
    next[existingIdx] = updated;
    return { memories: next, saved: updated, isCreate: false };
  }

  return {
    memories: [candidate, ...existingList],
    saved: candidate,
    isCreate: true,
  };
}

export function formatMemoryPromptLayer(
  memories: AgentMemory[],
  projectId: string,
  sectionId: SectionId,
  queryText = ''
): string {
  const ranked = rankRelevantMemories(memories, projectId, sectionId, queryText, 10);
  if (ranked.length === 0) {
    return [
      '=== LAYER 2.5: PERSISTENT ENGINEER MEMORY ===',
      'No persistent engineer or project memories stored yet. Use save_engineering_memory whenever the engineer states a reusable preference, constraint, pinout choice, or lesson learned.',
    ].join('\n');
  }

  const lines = [
    '=== LAYER 2.5: PERSISTENT ENGINEER MEMORY (Personalization & Recall) ===',
    'Honor these remembered preferences, hardware decisions, constraints, and lessons learned without forcing the engineer to repeat them:',
  ];
  for (const mem of ranked) {
    const scopeLabel = mem.projectId ? 'project-specific' : 'global preference';
    lines.push(
      `- [${mem.id}] (${mem.category}, ${scopeLabel}, ${mem.confidence}) ${mem.title}: ${mem.content}`
    );
  }
  return lines.join('\n');
}
