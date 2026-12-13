import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BookOpen,
  Bookmark,
  Brain,
  Bug,
  CheckSquare,
  ClipboardList,
  Cloud,
  Cpu,
  FileCode2,
  FolderKanban,
  Layers,
  LogOut,
  Network,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { Project, SectionId, UserPreferences, WorkspaceMode } from '../types/workspace';
import { SECTION_DEFINITIONS } from '../lib/prompts';
import { computeSectionStaleInfo } from '../lib/staleTracker';
import { MODAL_OVERLAY_TRANSITION, SPRING_PILL, TRANSITION_DRAWER } from '../lib/motion';

interface SidebarProps {
  projects: Project[];
  activeProject?: Project;
  activeSectionId: SectionId;
  workspaceMode: WorkspaceMode;
  memoryCount: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectProject: (projectId: string) => void;
  onSelectSection: (sectionId: SectionId) => void;
  onOpenProjectsCatalog: () => void;
  onOpenNewProject: () => void;
  onOpenPinnedContext: () => void;
  onOpenMemoryBank: () => void;
  onOpenPreferences: () => void;
  userPreferences?: UserPreferences;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  cloudSyncing: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

const SECTION_ICONS: Record<SectionId, React.ReactNode> = {
  'project-brief': <ClipboardList className="w-3.5 h-3.5 shrink-0" />,
  'system-architecture': <Network className="w-3.5 h-3.5 shrink-0" />,
  'components-bom': <Package className="w-3.5 h-3.5 shrink-0" />,
  'circuit-design': <Cpu className="w-3.5 h-3.5 shrink-0" />,
  firmware: <FileCode2 className="w-3.5 h-3.5 shrink-0" />,
  'robotics-control': <Activity className="w-3.5 h-3.5 shrink-0" />,
  debugging: <Bug className="w-3.5 h-3.5 shrink-0" />,
  'test-bringup': <CheckSquare className="w-3.5 h-3.5 shrink-0" />,
  'pcb-manufacturing': <Layers className="w-3.5 h-3.5 shrink-0" />,
};

const SECTION_LABELS: Record<SectionId, string> = {
  'project-brief': 'Project Brief',
  'system-architecture': 'System Architecture',
  'components-bom': 'Components & BOM',
  'circuit-design': 'Circuit Design',
  firmware: 'Firmware',
  'robotics-control': 'Robotics & Control',
  debugging: 'Debugging & Troubleshooting',
  'test-bringup': 'Testing & Bring-up',
  'pcb-manufacturing': 'PCB & Manufacturing',
};

const SECTION_GROUPS: Array<{ title: string; ids: SectionId[] }> = [
  {
    title: 'Design & Planning',
    ids: ['project-brief', 'system-architecture', 'components-bom', 'circuit-design'],
  },
  {
    title: 'Firmware & Verification',
    ids: ['firmware', 'robotics-control', 'debugging', 'test-bringup', 'pcb-manufacturing'],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  projects,
  activeProject,
  activeSectionId,
  workspaceMode,
  memoryCount,
  collapsed,
  onToggleCollapse,
  onSelectProject,
  onSelectSection,
  onOpenProjectsCatalog,
  onOpenNewProject,
  onOpenPinnedContext,
  onOpenMemoryBank,
  onOpenPreferences,
  userPreferences,
  mobileOpen,
  onCloseMobile,
  user,
  authReady,
  authBusy,
  authError,
  cloudSyncing,
  onSignIn,
  onSignOut,
}) => {
  const renderCollapsedTooltip = (label: string, extra?: string) => (
    <span
      role="tooltip"
      className="pointer-events-none fixed lg:absolute left-full ml-2.5 top-1/2 -translate-y-1/2 z-50 flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#172033] text-white text-[11px] font-medium whitespace-nowrap shadow-md opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100 transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
    >
      <span>{label}</span>
      {extra && <span className="text-[#8490A3] font-mono">{extra}</span>}
    </span>
  );

  const renderSidebarBody = (isCollapsed: boolean, scope: 'desktop' | 'mobile') => {
    const sectionMap = new Map(SECTION_DEFINITIONS.map((s) => [s.id, s]));
    const activePillId = `sidebar-active-${scope}`;

    return (
      <div
        className={`flex flex-col h-full bg-[#FFFFFF] border-r border-[#E8ECF1] text-[#172033] transition-[width] duration-200 ease-out shrink-0 ${
          isCollapsed ? 'w-[52px]' : 'w-[208px]'
        }`}
      >
        {/* Top Brand + Collapse + New Project */}
        <div className={`border-b border-[#E8ECF1] ${isCollapsed ? 'p-1.5 space-y-1.5' : 'p-2.5 space-y-1.5'}`}>
          <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between gap-1.5'}`}>
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/assets/aistudio/Sky-Capped_Robot_Mentor_Icon_c4496224.png"
                alt="RoboMentor.Ai logo"
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-md bg-white object-contain p-0.5 border border-[#E8ECF1] shrink-0"
                data-testid="benchforge-brand-logo"
              />
              {!isCollapsed && (
                <div className="min-w-0">
                  <span className="font-display text-[12.5px] font-semibold tracking-tight text-[#172033] block whitespace-nowrap leading-none">
                    RoboMentor.Ai
                  </span>
                  <span className="text-[10.5px] text-[#8490A3] block mt-0.5 whitespace-nowrap leading-none">
                    Robotics Studio
                  </span>
                </div>
              )}
            </div>

            {!isCollapsed && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  data-testid="sidebar-collapse-btn"
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                  className="hidden lg:inline-flex p-1 text-[#64748B] hover:text-[#172033] hover:bg-[#F7F8FA] rounded-md transition-colors"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  className="lg:hidden p-1 text-[#64748B] hover:text-[#172033] rounded-md"
                  aria-label="Close sidebar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {isCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              data-testid="sidebar-expand-btn"
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="group relative hidden lg:flex w-full items-center justify-center py-1.5 text-[#64748B] hover:text-[#172033] hover:bg-[#F7F8FA] rounded-md transition-colors"
            >
              <PanelLeftOpen className="w-3.5 h-3.5" />
              {renderCollapsedTooltip('Expand sidebar')}
            </button>
          )}

          {/* New Project Button */}
          <button
            type="button"
            onClick={() => {
              onOpenNewProject();
              onCloseMobile();
            }}
            data-testid="sidebar-new-project-btn"
            title="New Project"
            className={`group relative w-full inline-flex items-center ${
              isCollapsed ? 'justify-center px-0 py-1.5' : 'justify-center gap-1.5 px-2 py-1'
            } text-xs font-medium text-white bg-[#087EBA] hover:bg-[#076CA0] rounded-md transition-colors whitespace-nowrap`}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            {!isCollapsed && <span>New Project</span>}
            {isCollapsed && renderCollapsedTooltip('New Project')}
          </button>

          {/* Project Selector */}
          {activeProject && projects.length > 0 ? (
            isCollapsed ? (
              <div className="group relative flex justify-center">
                <div
                  className="w-full py-1.5 flex items-center justify-center rounded-md border border-[#E8ECF1] bg-[#F7F8FA] text-[#64748B]"
                  title={`Project: ${activeProject.context.name}`}
                >
                  <FolderKanban className="w-3.5 h-3.5 text-[#087EBA]" />
                </div>
                {renderCollapsedTooltip(`Project: ${activeProject.context.name}`)}
              </div>
            ) : (
              <div>
                <label htmlFor="project-switcher" className="sr-only">
                  Active Project
                </label>
                <select
                  id="project-switcher"
                  value={activeProject.id}
                  onChange={(e) => onSelectProject(e.target.value)}
                  className="w-full px-2 py-1 text-xs font-medium text-[#172033] bg-[#F7F8FA] border border-[#E8ECF1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#087EBA]/20 focus:border-[#087EBA] transition-colors"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.context.name}
                    </option>
                  ))}
                </select>
              </div>
            )
          ) : (
            !isCollapsed && (
              <div className="text-[11px] text-[#8490A3] leading-snug">
                Start a project or pick from the library.
              </div>
            )
          )}
        </div>

        {/* Grouped Navigation */}
        <nav
          aria-label="Engineering Sections"
          className={`flex-1 overflow-y-auto ${isCollapsed ? 'px-1.5 py-2' : 'px-2 py-2'} space-y-2.5`}
        >
          {/* Library Group */}
          <div className="space-y-0.5">
            {!isCollapsed && (
              <div className="px-2 pb-0.5 text-[10.5px] uppercase tracking-wider font-semibold text-[#8490A3]">
                Library
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                onOpenProjectsCatalog();
                onCloseMobile();
              }}
              data-testid="sidebar-projects-catalog-btn"
              aria-current={workspaceMode === 'projects-catalog' ? 'page' : undefined}
              title={isCollapsed ? 'Projects Library (400)' : undefined}
              className={`group relative w-full flex items-center ${
                isCollapsed ? 'justify-center px-0 py-1.5' : 'justify-between gap-2 px-2 py-1'
              } rounded-md text-left transition-colors ${
                workspaceMode === 'projects-catalog'
                  ? 'text-[#087EBA] font-medium'
                  : 'text-[#64748B] hover:bg-[#F7F8FA] hover:text-[#172033]'
              }`}
            >
              {workspaceMode === 'projects-catalog' && (
                <motion.span
                  layoutId={activePillId}
                  transition={SPRING_PILL}
                  className="absolute inset-0 rounded-md bg-[#087EBA]/10"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 flex items-center gap-2 min-w-0">
                <BookOpen
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                    workspaceMode === 'projects-catalog' ? 'text-[#087EBA]' : 'text-[#64748B]'
                  }`}
                />
                {!isCollapsed && (
                  <span className="text-[12px] truncate whitespace-nowrap">
                    Projects Library
                  </span>
                )}
              </span>
              {!isCollapsed && (
                <span
                  className={`relative z-10 text-[11px] font-mono tabular-nums shrink-0 ${
                    workspaceMode === 'projects-catalog' ? 'text-[#087EBA]' : 'text-[#8490A3]'
                  }`}
                >
                  400
                </span>
              )}
              {isCollapsed && renderCollapsedTooltip('Projects Library', '400')}
            </button>
          </div>

          {/* Engineering Step Groups */}
          {SECTION_GROUPS.map((group) => (
            <div key={group.title} className="space-y-0.5">
              {!isCollapsed ? (
                <div className="px-2 pb-0.5 text-[10.5px] uppercase tracking-wider font-semibold text-[#8490A3]">
                  {group.title}
                </div>
              ) : (
                <div className="mx-1.5 my-1 border-t border-[#E8ECF1]" aria-hidden="true" />
              )}

              {group.ids.map((id) => {
                const section = sectionMap.get(id);
                if (!section) return null;
                const label = SECTION_LABELS[id] || section.name;
                const isActive = workspaceMode === 'chat' && section.id === activeSectionId;
                const msgCount = activeProject ? activeProject.threads[section.id]?.length || 0 : 0;
                const staleInfo = activeProject
                  ? computeSectionStaleInfo(activeProject, section.id)
                  : { isStale: false, reasons: [] };

                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => {
                      onSelectSection(section.id);
                      onCloseMobile();
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    title={isCollapsed ? label : undefined}
                    className={`group relative w-full flex items-center ${
                      isCollapsed ? 'justify-center px-0 py-1.5' : 'justify-between gap-2 px-2 py-1'
                    } rounded-md text-left transition-colors ${
                      isActive
                        ? 'text-[#087EBA] font-medium'
                        : 'text-[#64748B] hover:bg-[#F7F8FA] hover:text-[#172033]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={activePillId}
                        transition={SPRING_PILL}
                        className="absolute inset-0 rounded-md bg-[#087EBA]/10"
                        aria-hidden="true"
                      />
                    )}
                    <div className="relative z-10 flex items-center gap-2 min-w-0">
                      <span
                        className={`transition-transform duration-150 group-hover:scale-105 ${
                          isActive ? 'text-[#087EBA]' : 'text-[#64748B] group-hover:text-[#172033]'
                        }`}
                      >
                        {SECTION_ICONS[section.id]}
                      </span>
                      {!isCollapsed && (
                        <span className="text-[12px] truncate whitespace-nowrap">
                          {label}
                        </span>
                      )}
                    </div>

                    {!isCollapsed && (
                      <div className="relative z-10 flex items-center gap-1 shrink-0">
                        {staleInfo.isStale && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[#E5A12B]"
                            title={`Stale: ${staleInfo.reasons.join('; ')}`}
                          />
                        )}
                        {msgCount > 0 && (
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              isActive ? 'text-[#087EBA]' : 'text-[#8490A3]'
                            }`}
                          >
                            {msgCount}
                          </span>
                        )}
                      </div>
                    )}

                    {isCollapsed &&
                      renderCollapsedTooltip(
                        label,
                        staleInfo.isStale ? 'Update needed' : msgCount > 0 ? `${msgCount}` : undefined
                      )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Footer: Pins & Memory + Cloud Sync Account */}
        <div className={`border-t border-[#E8ECF1] bg-[#F7F8FA]/60 ${isCollapsed ? 'p-1.5 space-y-1.5' : 'p-2 space-y-1.5'}`}>
          <div className={isCollapsed ? 'flex flex-col gap-1' : 'grid grid-cols-2 gap-1'}>
            <button
              type="button"
              onClick={() => {
                onOpenPinnedContext();
                onCloseMobile();
              }}
              disabled={!activeProject}
              className={`group relative flex items-center ${
                isCollapsed ? 'justify-center px-0 py-1.5' : 'justify-between gap-1 px-2 py-1'
              } text-[11.5px] font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors`}
              title="Pinned Context"
            >
              <span className="inline-flex items-center gap-1 truncate">
                <Bookmark className="w-3.5 h-3.5 text-[#087EBA] shrink-0" />
                {!isCollapsed && <span>Pins</span>}
              </span>
              {!isCollapsed && (
                <span className="font-mono text-[11px] tabular-nums text-[#8490A3]">
                  {activeProject ? activeProject.pinnedArtifacts.length : 0}
                </span>
              )}
              {isCollapsed &&
                renderCollapsedTooltip(
                  'Pins',
                  `${activeProject ? activeProject.pinnedArtifacts.length : 0}`
                )}
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenMemoryBank();
                onCloseMobile();
              }}
              className={`group relative flex items-center ${
                isCollapsed ? 'justify-center px-0 py-1.5' : 'justify-between gap-1 px-2 py-1'
              } text-[11.5px] font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors`}
              title="Project Memory"
            >
              <span className="inline-flex items-center gap-1 truncate">
                <Brain className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
                {!isCollapsed && <span>Memory</span>}
              </span>
              {!isCollapsed && (
                <span className="font-mono text-[11px] tabular-nums text-[#8490A3]">
                  {memoryCount}
                </span>
              )}
              {isCollapsed && renderCollapsedTooltip('Memory', `${memoryCount}`)}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onOpenPreferences();
              onCloseMobile();
            }}
            data-testid="sidebar-preferences-btn"
            title={`Preferences & Difficulty (${userPreferences?.defaultDifficulty || 'Intermediate'})`}
            className={`group relative w-full flex items-center ${
              isCollapsed ? 'justify-center px-0 py-1.5' : 'justify-between gap-1.5 px-2 py-1'
            } text-[11.5px] font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#087EBA] shrink-0" />
              {!isCollapsed && <span>Preferences</span>}
            </span>
            {!isCollapsed && (
              <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                {userPreferences?.defaultDifficulty || 'Intermediate'}
              </span>
            )}
            {isCollapsed &&
              renderCollapsedTooltip(
                'Preferences',
                userPreferences?.defaultDifficulty || 'Intermediate'
              )}
          </button>

          {authReady && (
            <div className="pt-1.5 border-t border-[#E8ECF1] space-y-1" data-testid="auth-panel">
              {user ? (
                isCollapsed ? (
                  <div className="group relative flex justify-center">
                    <button
                      type="button"
                      onClick={onSignOut}
                      disabled={authBusy}
                      title={`Signed in as ${user.displayName || user.email || 'User'} — click to sign out`}
                      className="w-7 h-7 rounded-md overflow-hidden border border-[#E8ECF1] flex items-center justify-center bg-[#087EBA] text-white text-xs font-semibold"
                    >
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'User avatar'}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        (user.displayName || user.email || 'E').slice(0, 1).toUpperCase()
                      )}
                    </button>
                    {renderCollapsedTooltip(
                      user.displayName || user.email || 'Signed in',
                      'Sign out'
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-1.5 px-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {user.photoURL ? (
                        <img
                          src={user.photoURL}
                          alt={user.displayName || 'User avatar'}
                          className="w-6 h-6 rounded-md border border-[#E8ECF1] shrink-0 object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-6 h-6 rounded-md bg-[#087EBA] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                          {(user.displayName || user.email || 'E').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-medium text-[#172033] truncate leading-tight">
                          {user.displayName || user.email || 'Signed in'}
                        </div>
                        <div className="flex items-center gap-1 text-[10.5px] text-[#8490A3] truncate leading-tight">
                          <Cloud className="w-2.5 h-2.5 text-[#16A36A] shrink-0" />
                          <span className="truncate">
                            {cloudSyncing ? 'Syncing...' : 'Synced'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onSignOut}
                      disabled={authBusy}
                      className="p-1 text-[#64748B] hover:text-[#172033] hover:bg-[#FFFFFF] rounded-md transition-colors shrink-0"
                      aria-label="Sign out"
                      title="Sign out"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              ) : isCollapsed ? (
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={authBusy}
                  title="Sign in with Google"
                  className="group relative w-full py-1.5 flex items-center justify-center bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors"
                >
                  <Cloud className="w-3.5 h-3.5 text-[#087EBA]" />
                  {renderCollapsedTooltip('Sign in with Google')}
                </button>
              ) : (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={authBusy}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
                  </button>
                </div>
              )}
              {authError && !isCollapsed && (
                <div className="p-1.5 rounded bg-[#DC5555]/10 border border-[#DC5555]/30 text-[11px] text-[#DC5555] leading-snug">
                  {authError}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <aside className="hidden lg:block h-full shrink-0">{renderSidebarBody(collapsed, 'desktop')}</aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={MODAL_OVERLAY_TRANSITION}
              className="fixed inset-0 bg-[#172033]/35 backdrop-blur-[1px]"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <motion.div
              initial={{ x: -240 }}
              animate={{ x: 0 }}
              exit={{ x: -240 }}
              transition={TRANSITION_DRAWER}
              className="relative z-10 h-full"
            >
              {renderSidebarBody(false, 'mobile')}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
