import { Project, ProjectSnapshot, SectionId } from '../types/workspace';
import { SECTION_DEFINITIONS } from './prompts';

export type ShortcutActionId =
  | 'toggle-command-palette'
  | 'send-message'
  | 'toggle-history'
  | 'open-project-context'
  | 'open-pinned-context'
  | 'open-memory-bank'
  | 'open-section-prompt'
  | 'open-export'
  | 'new-project'
  | 'focus-composer'
  | 'toggle-virtual-lab'
  | 'open-vision-scanner'
  | 'open-inventory'
  | 'toggle-agent-copilot'
  | 'open-projects-catalog'
  | 'close-overlay'
  | 'select-section';

export interface MatchedShortcut {
  action: ShortcutActionId;
  sectionIndex?: number;
}

export interface KeyboardEventLike {
  key?: string | null;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
}

export interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
}

export interface ShortcutMatchContext {
  isEditableTarget: boolean;
  hasOpenOverlay: boolean;
  hasActiveProject: boolean;
}

export type CommandPaletteCategory = 'section' | 'snapshot' | 'project' | 'action';

export interface CommandPaletteItem {
  id: string;
  category: CommandPaletteCategory;
  title: string;
  subtitle?: string;
  keywords?: string;
  shortcutHint?: string;
  badge?: string;
  disabled?: boolean;
  sectionId?: SectionId;
  projectId?: string;
  snapshotId?: string;
  actionId?:
    | 'toggle-history'
    | 'open-project-context'
    | 'open-pinned-context'
    | 'open-memory-bank'
    | 'open-section-prompt'
    | 'open-export'
    | 'new-project'
    | 'focus-composer'
    | 'toggle-virtual-lab'
    | 'open-vision-scanner'
    | 'open-inventory'
    | 'toggle-agent-copilot'
    | 'open-projects-catalog';
}

export interface ShortcutReferenceEntry {
  keys: string;
  description: string;
}

export const SHORTCUT_REFERENCE: ShortcutReferenceEntry[] = [
  { keys: 'Ctrl+K', description: 'Open Command Palette (sections, snapshots, actions)' },
  { keys: 'Enter / Ctrl+Enter', description: 'Send prompt to specialist agent' },
  { keys: 'Alt+1..9', description: 'Switch directly to Section 01..09' },
  { keys: 'Ctrl+Shift+A', description: 'Toggle AI Agent Copilot drawer' },
  { keys: 'Ctrl+Shift+L', description: 'Toggle Virtual Lab circuit & simulation workspace' },
  { keys: 'Ctrl+Shift+V', description: 'Open AI Vision Component Scanner' },
  { keys: 'Ctrl+Shift+H', description: 'Toggle Version History sidebar' },
  { keys: 'Ctrl+Shift+O', description: 'Open Project Context & Pinned Artifacts' },
  { keys: 'Ctrl+Shift+M', description: 'Open Agent Memory Bank' },
  { keys: 'Ctrl+Shift+E', description: 'Open Export (Markdown / ZIP / PDF)' },
  { keys: '/', description: 'Focus prompt composer' },
  { keys: 'Esc', description: 'Close active palette, drawer, or modal' },
];

export function isEditableElementTarget(target: EditableTargetLike | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const contentEditableAttr = target.getAttribute?.('contenteditable');
  if (contentEditableAttr === 'true' || contentEditableAttr === '') return true;
  const tag = (target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function matchGlobalShortcut(
  event: KeyboardEventLike,
  context: ShortcutMatchContext
): MatchedShortcut | null {
  if (event.isComposing || typeof event.key !== 'string' || event.key.length === 0) {
    return null;
  }

  const key = event.key;
  const lowerKey = key.toLowerCase();
  const hasPrimaryModifier = event.ctrlKey || event.metaKey;

  // Escape always closes active palette/drawer/modal
  if (key === 'Escape' && !hasPrimaryModifier && !event.altKey && !event.shiftKey) {
    if (context.hasOpenOverlay) {
      return { action: 'close-overlay' };
    }
    return null;
  }

  // Ctrl+K / Cmd+K toggles Command Palette from anywhere
  if (hasPrimaryModifier && !event.altKey && !event.shiftKey && lowerKey === 'k') {
    return { action: 'toggle-command-palette' };
  }

  // Ctrl+Enter / Cmd+Enter sends prompt (even when focused inside textarea)
  if (hasPrimaryModifier && !event.altKey && !event.shiftKey && key === 'Enter') {
    if (context.hasActiveProject && !context.hasOpenOverlay) {
      return { action: 'send-message' };
    }
    return null;
  }

  // Ctrl/Cmd + Shift + Letter power-user shortcuts
  if (hasPrimaryModifier && event.shiftKey && !event.altKey) {
    if (lowerKey === 'h' && context.hasActiveProject) {
      return { action: 'toggle-history' };
    }
    if (lowerKey === 'o') {
      return {
        action: context.hasActiveProject ? 'open-project-context' : 'new-project',
      };
    }
    if (lowerKey === 'b' && context.hasActiveProject) {
      return { action: 'open-pinned-context' };
    }
    if (lowerKey === 'm') {
      return { action: 'open-memory-bank' };
    }
    if (lowerKey === 's' && context.hasActiveProject) {
      return { action: 'open-section-prompt' };
    }
    if (lowerKey === 'e' && context.hasActiveProject) {
      return { action: 'open-export' };
    }
    if (lowerKey === 'l') {
      return { action: 'toggle-virtual-lab' };
    }
    if (lowerKey === 'v') {
      return { action: 'open-vision-scanner' };
    }
    if (lowerKey === 'a') {
      return { action: 'toggle-agent-copilot' };
    }
  }

  // Alt + 1..9 switches directly between engineering sections 01..09
  if (event.altKey && !hasPrimaryModifier && !event.shiftKey) {
    const digit = Number(key);
    if (Number.isInteger(digit) && digit >= 1 && digit <= 9) {
      return { action: 'select-section', sectionIndex: digit - 1 };
    }
  }

  // Single-key shortcuts only when NOT typing inside an input/textarea/select
  if (!context.isEditableTarget && !hasPrimaryModifier && !event.altKey) {
    if (key === '?' || (key === '/' && event.shiftKey)) {
      return { action: 'toggle-command-palette' };
    }
    if (key === '/' && !event.shiftKey && context.hasActiveProject && !context.hasOpenOverlay) {
      return { action: 'focus-composer' };
    }
  }

  return null;
}

export function buildCommandPaletteItems(params: {
  projects: Project[];
  activeProject?: Project;
  activeSectionId: SectionId;
  snapshots: ProjectSnapshot[];
  memoryCount: number;
}): CommandPaletteItem[] {
  const { projects, activeProject, activeSectionId, snapshots, memoryCount } = params;
  const items: CommandPaletteItem[] = [];

  // 1. Engineering Sections (01..09)
  SECTION_DEFINITIONS.forEach((sec, idx) => {
    const isCurrent = sec.id === activeSectionId;
    const msgCount = activeProject ? activeProject.threads[sec.id]?.length || 0 : 0;
    items.push({
      id: `section-${sec.id}`,
      category: 'section',
      title: `${sec.index}. ${sec.name}`,
      subtitle: sec.purpose,
      keywords: `${sec.name} ${sec.primaryOutputs} section ${sec.index}`,
      shortcutHint: `Alt+${idx + 1}`,
      badge: isCurrent ? 'Active' : msgCount > 0 ? `${msgCount} msgs` : undefined,
      disabled: !activeProject,
      sectionId: sec.id,
    });
  });

  // 2. Project Context Snapshots (latest first)
  if (activeProject) {
    snapshots.slice(0, 12).forEach((snap, idx) => {
      items.push({
        id: `snapshot-${snap.id}`,
        category: 'snapshot',
        title: snap.label,
        subtitle: `${snap.trigger} · ${snap.pinnedArtifacts.length} pinned · ${snap.context.targetBoards || snap.context.name}`,
        keywords: `snapshot history revert version ${snap.label} ${snap.trigger} ${snap.context.targetBoards}`,
        badge: idx === 0 ? 'Latest' : 'Snapshot',
        snapshotId: snap.id,
      });
    });
  }

  // 3. Workspace Actions
  items.push(
    {
      id: 'action-toggle-agent-copilot',
      category: 'action',
      title: 'Open AI Agent Copilot (Autonomous Workspace Agent)',
      subtitle: 'Create projects, search 400 catalog builds, pin specs, and fix Virtual Lab circuits',
      keywords: 'ai agent copilot autonomous create pin virtual lab fix',
      shortcutHint: 'Ctrl+Shift+A',
      actionId: 'toggle-agent-copilot',
    },
    {
      id: 'action-toggle-virtual-lab',
      category: 'action',
      title: 'Toggle Virtual Lab (Circuit Designer & Simulator)',
      subtitle: 'Drag-and-drop wiring, live sensors, ERC checks, and .ino/.hex simulation',
      keywords: 'virtual lab circuit simulator arduino esp32 wiring sensors',
      shortcutHint: 'Ctrl+Shift+L',
      actionId: 'toggle-virtual-lab',
    },
    {
      id: 'action-open-vision-scanner',
      category: 'action',
      title: 'Open AI Vision Scanner (Camera Component & Circuit Generator)',
      subtitle: 'Scan physical Arduino, ESP32, L298N, HC-SR04 or sensor parts to auto-generate wiring',
      keywords: 'ai vision scanner camera webcam detect component l298n arduino esp32 circuit',
      shortcutHint: 'Ctrl+Shift+V',
      actionId: 'open-vision-scanner',
    },
    {
      id: 'action-open-inventory',
      category: 'action',
      title: 'Open Smart Component Inventory & BOM Manager',
      subtitle: 'Track owned stock, match project BOMs, allocate multi-project parts & check readiness',
      keywords: 'inventory bom stock parts allocation missing readiness purchase',
      actionId: 'open-inventory',
    },
    {
      id: 'action-open-projects-catalog',
      category: 'action',
      title: 'Open 400 Robotics & Embedded Projects Directory',
      subtitle: 'Browse linked Arduino, ESP32, Raspberry Pi, and ESP32-CAM project blueprints',
      keywords: '400 projects catalog directory arduino esp32 raspberry pi esp32-cam links',
      actionId: 'open-projects-catalog',
    },
    {
      id: 'action-toggle-history',
      category: 'action',
      title: 'Open Version History & Snapshots',
      subtitle: 'Inspect context revisions, create checkpoints, or revert state',
      keywords: 'history version snapshot revert checkpoint rollback',
      shortcutHint: 'Ctrl+Shift+H',
      disabled: !activeProject,
      actionId: 'toggle-history',
    },
    {
      id: 'action-project-context',
      category: 'action',
      title: 'Edit Project Context',
      subtitle: 'Update board, voltage rails, sensors, constraints, and toolchain',
      keywords: 'context settings board power rails toolchain sensors',
      shortcutHint: 'Ctrl+Shift+O',
      disabled: !activeProject,
      actionId: 'open-project-context',
    },
    {
      id: 'action-pinned-context',
      category: 'action',
      title: 'Manage Pinned Artifacts',
      subtitle: 'Inspect shared pins, KiCad artifacts, and upstream truth',
      keywords: 'pin pinned artifacts kicad schematic bom pinmap',
      shortcutHint: 'Ctrl+Shift+B',
      disabled: !activeProject,
      actionId: 'open-pinned-context',
    },
    {
      id: 'action-memory-bank',
      category: 'action',
      title: 'Open Agent Memory Bank',
      subtitle: `${memoryCount} durable engineering memories stored`,
      keywords: 'memory preferences constraints lessons learned',
      shortcutHint: 'Ctrl+Shift+M',
      actionId: 'open-memory-bank',
    },
    {
      id: 'action-section-prompt',
      category: 'action',
      title: 'Customize Section System Prompt',
      subtitle: 'View or override specialist prompt instructions for current section',
      keywords: 'prompt system specialist override',
      shortcutHint: 'Ctrl+Shift+S',
      disabled: !activeProject,
      actionId: 'open-section-prompt',
    },
    {
      id: 'action-export',
      category: 'action',
      title: 'Export Project (Markdown / ZIP / PDF)',
      subtitle: 'Download engineering pack or generate formatted PDF documentation',
      keywords: 'export pdf zip markdown print report',
      shortcutHint: 'Ctrl+Shift+E',
      disabled: !activeProject,
      actionId: 'open-export',
    },
    {
      id: 'action-new-project',
      category: 'action',
      title: 'Create New Hardware Project',
      subtitle: 'Initialize a fresh microcontroller or robotics workspace',
      keywords: 'new create project hardware',
      actionId: 'new-project',
    },
    {
      id: 'action-focus-composer',
      category: 'action',
      title: 'Focus Prompt Composer',
      subtitle: 'Jump cursor to the active section chat input',
      keywords: 'focus input chat prompt composer',
      shortcutHint: '/',
      disabled: !activeProject,
      actionId: 'focus-composer',
    }
  );

  // 4. Projects switcher
  projects.forEach((proj) => {
    const isCurrent = activeProject?.id === proj.id;
    items.push({
      id: `project-${proj.id}`,
      category: 'project',
      title: proj.context.name,
      subtitle: `${proj.context.targetBoards || 'Board unspecified'} · ${proj.context.toolchain || 'Toolchain unspecified'}`,
      keywords: `project switch ${proj.context.name} ${proj.context.targetBoards} ${proj.context.goal}`,
      badge: isCurrent ? 'Current' : 'Switch',
      projectId: proj.id,
    });
  });

  return items;
}

export function filterCommandPaletteItems(
  items: CommandPaletteItem[],
  query: string
): CommandPaletteItem[] {
  const normalized = query.trim().toLowerCase();
  const enabledItems = items.filter((item) => !item.disabled);
  if (!normalized) {
    return enabledItems;
  }

  const tokens = normalized.split(/\s+/).filter(Boolean);

  const scored = enabledItems
    .map((item) => {
      const titleLower = item.title.toLowerCase();
      const subtitleLower = (item.subtitle || '').toLowerCase();
      const keywordsLower = (item.keywords || '').toLowerCase();
      const haystack = `${titleLower} ${subtitleLower} ${keywordsLower} ${item.category}`;

      let score = 0;
      for (const token of tokens) {
        if (!haystack.includes(token)) {
          return { item, score: -1 };
        }
        if (titleLower.startsWith(token)) {
          score += 50;
        } else if (titleLower.includes(token)) {
          score += 30;
        } else if (subtitleLower.includes(token)) {
          score += 15;
        } else {
          score += 8;
        }
      }
      if (titleLower === normalized) score += 100;
      return { item, score };
    })
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score);

  return scored.map((entry) => entry.item);
}
