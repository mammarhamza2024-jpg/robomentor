export type SectionId =
  | 'project-brief'
  | 'system-architecture'
  | 'components-bom'
  | 'circuit-design'
  | 'firmware'
  | 'robotics-control'
  | 'debugging'
  | 'test-bringup'
  | 'pcb-manufacturing';

export type ExperienceLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export interface ProjectContext {
  name: string;
  goal: string;
  targetBoards: string;
  powerSourceAndRails: string;
  sensorsAndActuators: string;
  constraints: string;
  experienceLevel: ExperienceLevel;
  toolchain: string;
}

export interface UserPreferences {
  defaultDifficulty: ExperienceLevel;
  preferredBoards: string;
  preferredToolchain: string;
  primaryFocus: string;
  onboardingCompleted: boolean;
}

export type PinnedArtifactKind =
  | 'architecture'
  | 'pin-map'
  | 'power-budget'
  | 'bom'
  | 'circuit'
  | 'firmware'
  | 'notes'
  | 'kicad_pcb'
  | 'kicad_sch';

export interface PinnedArtifact {
  id: string;
  title: string;
  sourceSection: SectionId;
  kind: PinnedArtifactKind;
  content: string;
  version: number;
  updatedAt: string;
  changeSummary?: string;
}

export type SnapshotTrigger =
  | 'initial'
  | 'context-edit'
  | 'pin-create'
  | 'pin-update'
  | 'pin-delete'
  | 'revert';

export interface ProjectSnapshot {
  id: string;
  projectId: string;
  label: string;
  trigger: SnapshotTrigger;
  context: ProjectContext;
  pinnedArtifacts: PinnedArtifact[];
  createdAt: string;
}

export interface ChatAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'text' | 'binary';
}

export interface ChatAttachment extends ChatAttachmentMeta {
  content: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  timestamp: string;
  isError?: boolean;
  attachments?: ChatAttachmentMeta[];
}

export interface SectionStaleInfo {
  isStale: boolean;
  reasons: string[];
  lastSeenArtifactVersions: Record<string, number>;
}

export interface Project {
  id: string;
  createdAt: string;
  updatedAt: string;
  context: ProjectContext;
  pinnedArtifacts: PinnedArtifact[];
  threads: Record<SectionId, ChatMessage[]>;
  customSectionPrompts: Partial<Record<SectionId, string>>;
  sectionSeenVersions: Partial<Record<SectionId, Record<string, number>>>;
  snapshots?: ProjectSnapshot[];
}

export interface SectionDefinition {
  id: SectionId;
  index: string;
  name: string;
  shortName: string;
  purpose: string;
  primaryOutputs: string;
  readsArtifactsFrom: SectionId[];
  starterPrompts: string[];
}

export type MemoryCategory =
  | 'preference'
  | 'hardware-decision'
  | 'pinout'
  | 'constraint'
  | 'lesson-learned';

export type MemoryConfidence = 'explicit' | 'inferred';

export interface AgentMemory {
  id: string;
  projectId: string; // "" = global engineer preference, otherwise scoped to projectId
  category: MemoryCategory;
  title: string;
  content: string;
  confidence: MemoryConfidence;
  sourceSection: SectionId | 'global';
  useCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStepTrace {
  id: string;
  toolName: string;
  status: 'running' | 'completed' | 'error';
  summary: string;
  detail?: string;
}

export type WorkspaceMode = 'chat' | 'virtual-lab' | 'projects-catalog' | 'vision-scanner' | 'inventory';

export type AgentWorkspaceAction =
  | {
      type: 'create_project';
      context: ProjectContext;
      catalogProjectId?: number;
    }
  | {
      type: 'update_project_context';
      patch: Partial<ProjectContext>;
    }
  | {
      type: 'pin_artifact';
      title: string;
      kind: PinnedArtifactKind;
      content: string;
      sourceSection?: SectionId;
    }
  | {
      type: 'load_virtual_lab_preset';
      presetId: string;
    }
  | {
      type: 'load_custom_virtual_lab';
      state: import('../lib/virtualLabLibrary').VirtualLabWorkspaceState;
    }
  | {
      type: 'update_virtual_lab_code';
      code: string;
    }
  | {
      type: 'update_virtual_lab_sensor';
      sensorKey: string;
      value: number;
    }
  | {
      type: 'auto_fix_virtual_lab_erc';
    }
  | {
      type: 'navigate_workspace';
      workspaceMode?: WorkspaceMode;
      sectionId?: SectionId;
      catalogProjectId?: number;
    };

