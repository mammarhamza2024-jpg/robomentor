import { ChatMessage, Project, ProjectContext, SectionId } from '../types/workspace';
import { SECTION_DEFINITIONS } from './prompts';

export function createEmptyThreads(): Record<SectionId, ChatMessage[]> {
  const threads = {} as Record<SectionId, ChatMessage[]>;
  for (const s of SECTION_DEFINITIONS) {
    threads[s.id] = [];
  }
  return threads;
}

export function createBlankProject(context: ProjectContext): Project {
  const now = new Date().toISOString();
  const projectId = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: projectId,
    createdAt: now,
    updatedAt: now,
    context,
    pinnedArtifacts: [],
    threads: createEmptyThreads(),
    customSectionPrompts: {},
    sectionSeenVersions: {},
    snapshots: [
      {
        id: `snap-${Date.now()}-init`,
        projectId,
        label: `Initial setup (${context.name})`,
        trigger: 'initial',
        context: { ...context },
        pinnedArtifacts: [],
        createdAt: now,
      },
    ],
  };
}
