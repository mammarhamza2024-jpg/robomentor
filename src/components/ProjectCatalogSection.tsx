import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Box,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  FolderPlus,
  Loader2,
  MessageSquare,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import {
  buildCatalogProjectDetails,
  CatalogBoard,
  CatalogProject,
  getCatalogProjectHash,
  parseProjectCatalogCsv,
  PROJECT_CATALOG_CSV_PATH,
} from '../lib/projectCatalog';
import { generate3DCircuitFromCatalogDetails } from '../lib/circuit3DGenerator';
import { VirtualLabWorkspaceState } from '../lib/virtualLabLibrary';
import { ProjectContext } from '../types/workspace';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SPRING_MICRO, SPRING_PILL, TRANSITION_FAST } from '../lib/motion';
import { streamMentorChat } from '../lib/aiMentorClient';

const LazyCircuit3DViewport = lazy(() => import('./Circuit3DViewport'));

interface ProjectCatalogSectionProps {
  selectedProjectId: number | null;
  onSelectProjectId: (id: number) => void;
  onCreateProjectFromCatalog: (context: ProjectContext) => void;
  onAskSpecialistAgent: (context: ProjectContext, prompt: string) => void;
  onOpenInVirtualLab: (presetId?: string, generatedLab?: VirtualLabWorkspaceState) => void;
}

const BOARD_FILTERS: Array<{ id: 'All' | CatalogBoard; label: string }> = [
  { id: 'All', label: 'All' },
  { id: 'Arduino', label: 'Arduino' },
  { id: 'ESP32', label: 'ESP32' },
  { id: 'Raspberry Pi', label: 'Raspberry Pi' },
  { id: 'ESP32-CAM', label: 'ESP32-CAM' },
];

export const ProjectCatalogSection: React.FC<ProjectCatalogSectionProps> = ({
  selectedProjectId,
  onSelectProjectId,
  onCreateProjectFromCatalog,
  onAskSpecialistAgent,
  onOpenInVirtualLab,
}) => {
  const [projects, setProjects] = useState<CatalogProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [boardFilter, setBoardFilter] = useState<'All' | CatalogBoard>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(
    Boolean(selectedProjectId)
  );
  const [copiedLinkId, setCopiedLinkId] = useState<number | null>(null);

  const [aiGuideById, setAiGuideById] = useState<Record<number, string>>({});
  const [aiLoadingId, setAiLoadingId] = useState<number | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const linkListRef = useRef<HTMLDivElement | null>(null);
  const aiGuideLockRef = useRef(false);

  const loadCsv = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch(PROJECT_CATALOG_CSV_PATH);
      if (!response.ok) {
        throw new Error(`Failed to load project catalog (${response.status})`);
      }
      const csvText = await response.text();
      const parsed = parseProjectCatalogCsv(csvText);
      if (parsed.length === 0) {
        throw new Error('The project catalog CSV contained no project rows.');
      }
      setProjects(parsed);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load the 400-project catalog.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCsv();
  }, []);

  // Ensure a valid project is selected once CSV rows load
  useEffect(() => {
    if (projects.length === 0) return;
    if (selectedProjectId && projects.some((p) => p.id === selectedProjectId)) {
      return;
    }
    onSelectProjectId(projects[0].id);
  }, [projects, selectedProjectId, onSelectProjectId]);

  const boardCounts = useMemo(() => {
    const counts: Record<'All' | CatalogBoard, number> = {
      All: projects.length,
      Arduino: 0,
      ESP32: 0,
      'Raspberry Pi': 0,
      'ESP32-CAM': 0,
    };
    for (const p of projects) {
      counts[p.board] = (counts[p.board] || 0) + 1;
    }
    return counts;
  }, [projects]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      if (boardFilter === 'All' || p.board === boardFilter) {
        set.add(p.category);
      }
    }
    return ['All', ...Array.from(set)];
  }, [projects, boardFilter]);

  useEffect(() => {
    if (!availableCategories.includes(categoryFilter)) {
      setCategoryFilter('All');
    }
  }, [availableCategories, categoryFilter]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (boardFilter !== 'All' && p.board !== boardFilter) return false;
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      const numStr = String(p.id);
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.board.toLowerCase().includes(q) ||
        numStr === q.replace(/^#/, '')
      );
    });
  }, [projects, boardFilter, categoryFilter, searchQuery]);

  const selectedProject = useMemo(() => {
    if (projects.length === 0) return null;
    return projects.find((p) => p.id === selectedProjectId) || projects[0];
  }, [projects, selectedProjectId]);

  const details = useMemo(
    () => (selectedProject ? buildCatalogProjectDetails(selectedProject) : null),
    [selectedProject]
  );

  const generated3D = useMemo(
    () => (details ? generate3DCircuitFromCatalogDetails(details) : null),
    [details]
  );

  const handleOpenProjectLink = (
    e: React.MouseEvent<HTMLAnchorElement>,
    projectId: number
  ) => {
    e.preventDefault();
    onSelectProjectId(projectId);
    setMobileDetailOpen(true);
    setAiError(null);
    if (detailScrollRef.current) {
      detailScrollRef.current.scrollTop = 0;
    }
    const targetHash = getCatalogProjectHash(projectId);
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  };

  const selectedFilteredIndex = useMemo(() => {
    if (!selectedProject) return -1;
    return filteredProjects.findIndex((p) => p.id === selectedProject.id);
  }, [filteredProjects, selectedProject]);

  const prevProject =
    selectedFilteredIndex > 0
      ? filteredProjects[selectedFilteredIndex - 1]
      : selectedProject && selectedProject.id > 1
      ? projects.find((p) => p.id === selectedProject.id - 1) || null
      : null;

  const nextProject =
    selectedFilteredIndex >= 0 && selectedFilteredIndex < filteredProjects.length - 1
      ? filteredProjects[selectedFilteredIndex + 1]
      : selectedProject && selectedProject.id < projects.length
      ? projects.find((p) => p.id === selectedProject.id + 1) || null
      : null;

  const handleCopyProjectLink = async (projectId: number) => {
    const url = `${window.location.origin}${window.location.pathname}${getCatalogProjectHash(
      projectId
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkId(projectId);
      setTimeout(() => setCopiedLinkId(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleGenerateAiGuide = async () => {
    if (!details || aiLoadingId !== null || aiGuideLockRef.current) return;
    aiGuideLockRef.current = true;
    const targetId = details.project.id;
    setAiLoadingId(targetId);
    setAiError(null);
    setAiGuideById((prev) => ({ ...prev, [targetId]: '' }));

    try {
      await streamMentorChat({
        systemPrompt:
          'You are a senior embedded robotics engineer. For the selected catalog project, provide a concise, practical hardware build guide in Markdown: 1) Exact Pin-to-Pin Wiring Table, 2) Component Values & Power Notes, 3) Complete Starter Firmware Code, and 4) Bench Verification Checklist.',
        messages: [{ role: 'user', content: details.agentPrompt }],
        projectId: `catalog-${targetId}`,
        sectionId: 'circuit-design',
        projectContext: details.suggestedContext,
        pinnedArtifacts: [],
        enableTools: false,
        onText: (_chunk, accumulated) => {
          setAiGuideById((prev) => ({ ...prev, [targetId]: accumulated }));
        },
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI guide.');
    } finally {
      aiGuideLockRef.current = false;
      setAiLoadingId(null);
    }
  };

  if (loading) {
    return (
      <div
        className="flex-1 flex items-center justify-center p-8 bg-slate-50/60"
        data-testid="catalog-loading-state"
      >
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-sky-700" />
          <span>Loading 400 robotics &amp; embedded projects...</span>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        className="flex-1 flex items-center justify-center p-8 bg-slate-50/60"
        data-testid="catalog-error-state"
      >
        <div className="max-w-md w-full rounded-lg border border-red-200 bg-white p-6 space-y-3">
          <div className="flex items-center gap-2 text-red-700 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Failed to load project catalog</span>
          </div>
          <p className="text-xs text-slate-600">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadCsv()}
            className="px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors"
          >
            Retry Loading CSV
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      className="flex-1 flex flex-col min-h-0 bg-[#F7F8FA]"
      aria-label="400 Robotics & Embedded Projects Directory"
      data-testid="project-catalog-section"
    >
      {/* Top Filter & Search Bar */}
      <div className="shrink-0 bg-[#FFFFFF] border-b border-[#E8ECF1] px-3.5 lg:px-5 py-2 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="font-display text-[15px] font-semibold text-[#172033]">
              Projects Library
            </h2>
            <p className="text-xs text-[#64748B]">
              Browse 400 robotics &amp; embedded projects with parts, wiring, firmware, and Virtual Lab presets.
            </p>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center gap-2">
          {/* Board Segmented Filter */}
          <div
            className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-md overflow-x-auto max-w-full"
            role="group"
            aria-label="Filter by hardware board"
          >
            {BOARD_FILTERS.map((b) => {
              const active = boardFilter === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBoardFilter(b.id)}
                  data-testid={`catalog-filter-${b.id.toLowerCase().replace(/\s+/g, '-')}`}
                  className={`relative px-2 py-0.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="catalog-board-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded bg-white shadow-xs"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">
                    {b.label} ({boardCounts[b.id]})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Category Dropdown */}
          <div className="shrink-0">
            <label htmlFor="catalog-category-select" className="sr-only">
              Filter by category
            </label>
            <select
              id="catalog-category-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full md:w-52 px-2.5 py-1 text-xs text-slate-800 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-600"
            >
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Categories' : cat}
                </option>
              ))}
            </select>
          </div>

          {/* Live Search Input */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 400 projects by name, #ID, board, or category..."
              data-testid="catalog-search-input"
              className="w-full pl-8 pr-7 py-1 text-xs text-slate-900 bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-600"
            />
            {searchQuery && (
              <button
                type="button"
                data-no-press="true"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
            {filteredProjects.length} shown
          </div>
        </div>
      </div>

      {/* Master-Detail Split: Project Links Directory (Left) + Project Details (Right) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Pane: Clickable Link Directory for all 400 Projects */}
        <div
          ref={linkListRef}
          className={`${
            mobileDetailOpen ? 'hidden lg:flex' : 'flex'
          } w-full lg:w-[35%] xl:w-[33%] flex-col border-r border-[#E8ECF1] bg-[#FFFFFF] min-h-0`}
          data-testid="catalog-links-pane"
        >

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredProjects.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-[13px] font-medium text-slate-800">
                  No matching projects found
                </p>
                <p className="text-xs text-slate-500">
                  Try clearing your search filter or switching to All boards.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setBoardFilter('All');
                    setCategoryFilter('All');
                    setSearchQuery('');
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md transition-colors"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              filteredProjects.map((project) => {
                const isSelected = selectedProject?.id === project.id;
                return (
                  <a
                    key={project.id}
                    href={getCatalogProjectHash(project.id)}
                    onClick={(e) => handleOpenProjectLink(e, project.id)}
                    data-testid={`catalog-project-link-${project.id}`}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`group flex items-center justify-between gap-2.5 px-3 py-1.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600 ${
                      isSelected
                        ? 'bg-sky-50/90 text-slate-900'
                        : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-baseline gap-2.5 min-w-0">
                      <span
                        className={`font-mono text-[11px] tabular-nums shrink-0 ${
                          isSelected
                            ? 'font-semibold text-sky-800'
                            : 'text-slate-400 group-hover:text-slate-600'
                        }`}
                      >
                        #{String(project.id).padStart(3, '0')}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-[13px] leading-snug truncate ${
                            isSelected
                              ? 'font-semibold text-sky-950 underline decoration-sky-500/60 underline-offset-2'
                              : 'font-medium text-slate-900 group-hover:text-sky-800 group-hover:underline decoration-slate-300 underline-offset-2'
                          }`}
                        >
                          {project.name}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500 truncate">
                          <span className="font-medium text-slate-700 shrink-0">
                            {project.board}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{project.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums shrink-0">
                            No. {project.projectNo}
                          </span>
                        </div>
                      </div>
                    </div>

                    <ArrowRight
                      className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                        isSelected
                          ? 'text-sky-700 translate-x-0.5'
                          : 'text-slate-300 group-hover:text-sky-600 group-hover:translate-x-0.5'
                      }`}
                    />
                  </a>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Selected Project Details */}
        <div
          ref={detailScrollRef}
          className={`${
            mobileDetailOpen ? 'flex' : 'hidden lg:flex'
          } flex-1 flex-col min-h-0 overflow-y-auto bg-slate-50/40`}
          data-testid="catalog-details-pane"
        >
          <AnimatePresence mode="wait">
            {details ? (
              <motion.div
                key={`catalog-detail-${details.project.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={TRANSITION_FAST}
                className="p-3.5 lg:p-5 max-w-5xl space-y-3.5"
              >
              {/* Mobile back link + Prev/Next Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileDetailOpen(false)}
                    className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>All Links</span>
                  </button>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums font-semibold text-slate-800">
                      Project #{String(details.project.id).padStart(3, '0')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-slate-700">
                      {details.project.board}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{details.project.category}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyProjectLink(details.project.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded transition-colors whitespace-nowrap"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      {copiedLinkId === details.project.id ? (
                        <motion.span
                          key="cat-copied"
                          initial={{ opacity: 0, scale: 0.7 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.7 }}
                          transition={SPRING_MICRO}
                          className="inline-flex items-center gap-1"
                        >
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>Copied Link</span>
                        </motion.span>
                      ) : (
                        <motion.span
                          key="cat-copy"
                          initial={{ opacity: 0, scale: 0.7 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.7 }}
                          transition={SPRING_MICRO}
                          className="inline-flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3 text-slate-500" />
                          <span>Copy Link</span>
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </button>
                  {prevProject && (
                    <a
                      href={getCatalogProjectHash(prevProject.id)}
                      onClick={(e) => handleOpenProjectLink(e, prevProject.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded transition-colors whitespace-nowrap tabular-nums"
                    >
                      <ArrowLeft className="w-3 h-3" />
                      <span>#{prevProject.id}</span>
                    </a>
                  )}
                  {nextProject && (
                    <a
                      href={getCatalogProjectHash(nextProject.id)}
                      onClick={(e) => handleOpenProjectLink(e, nextProject.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded transition-colors whitespace-nowrap tabular-nums"
                    >
                      <span>#{nextProject.id}</span>
                      <ArrowRight className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              {/* Title + Engineering Overview */}
              <div className="space-y-2">
                <h3
                  className="font-display text-[22px] font-bold text-slate-900 tracking-tight"
                  data-testid="catalog-detail-title"
                >
                  {details.project.name}
                </h3>
                <p className="text-[13px] text-slate-700 leading-relaxed">
                  {details.overview}
                </p>

                {/* Primary Action Row */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onCreateProjectFromCatalog(details.suggestedContext)}
                    data-testid="catalog-start-project-btn"
                    className="btn-3d-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white rounded-md whitespace-nowrap"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Start Project in Workspace</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onAskSpecialistAgent(details.suggestedContext, details.agentPrompt)
                    }
                    data-testid="catalog-ask-agent-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#087EBA]" />
                    <span>Open in Mentor Chat</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenInVirtualLab(details.virtualLabPresetId, generated3D?.labState)}
                    data-testid="catalog-open-virtual-lab-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#16A36A] bg-[#16A36A]/10 hover:bg-[#16A36A]/15 border border-[#16A36A]/25 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Cpu className="w-3.5 h-3.5 text-[#16A36A]" />
                    <span>Simulate in 3D Virtual Lab</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleGenerateAiGuide()}
                    disabled={aiLoadingId !== null}
                    data-testid="catalog-ai-guide-btn"
                    className="btn-3d-soft inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200 rounded-md disabled:opacity-50 whitespace-nowrap"
                  >
                    {aiLoadingId === details.project.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700" />
                        <span>Generating Wiring &amp; Code...</span>
                      </>
                    ) : (
                      <>
                        <Bot className="w-3.5 h-3.5 text-sky-700" />
                        <span>Generate AI Wiring &amp; Firmware</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Unified Specification Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">
                    Difficulty
                  </div>
                  <div className="text-[13px] font-semibold text-slate-900 mt-0.5">
                    {details.difficulty}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">
                    Estimated Build
                  </div>
                  <div className="text-[13px] font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {details.estimatedTime}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">
                    Voltage Rail
                  </div>
                  <div className="text-xs font-medium text-slate-900 mt-0.5 leading-snug">
                    {details.voltageRail}
                  </div>
                </div>
                <div className="px-3 py-2">
                  <div className="text-[11px] font-medium text-slate-500">
                    Toolchain
                  </div>
                  <div className="text-xs font-medium text-slate-900 mt-0.5 leading-snug">
                    {details.toolchain}
                  </div>
                </div>
              </div>

              {/* Interactive 3D Circuit & Step-by-Step Assembly Preview */}
              {generated3D && (
                <div
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                  data-testid="catalog-3d-circuit-card"
                >
                  <div className="px-3 py-1.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                    <div className="flex items-center gap-2">
                      <Box className="w-3.5 h-3.5 text-[#087EBA]" />
                      <span className="font-display text-[13px] font-semibold text-slate-900">
                        Interactive 3D Circuit &amp; Assembly
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {generated3D.labState.components.length} parts · {generated3D.labState.wires.length} wires · {generated3D.assemblySteps.length} steps
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenInVirtualLab(details.virtualLabPresetId, generated3D.labState)}
                      className="text-xs font-medium text-[#087EBA] hover:underline"
                    >
                      Edit &amp; Simulate in Lab →
                    </button>
                  </div>
                  <div className="p-2 bg-slate-950">
                    <Suspense
                      fallback={
                        <div className="h-[300px] flex items-center justify-center text-xs font-mono text-sky-300 gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Loading 3D Circuit Model...</span>
                        </div>
                      }
                    >
                      <LazyCircuit3DViewport
                        key={`cat-3d-${details.project.id}`}
                        labState={generated3D.labState}
                        heightClassName="h-[300px]"
                      />
                    </Suspense>
                  </div>
                  {generated3D.summaryNotes.length > 0 && (
                    <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-600">
                      {generated3D.summaryNotes.join(' ')}
                    </div>
                  )}
                </div>
              )}

              {/* Bill of Materials */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-[13px] font-semibold text-slate-900 flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-sky-700" />
                    <span>Recommended Hardware &amp; Components</span>
                  </h4>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {details.keyComponents.length} items
                  </span>
                </div>
                <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-1 text-xs text-slate-700 list-disc pl-4">
                  {details.keyComponents.map((comp) => (
                    <li key={comp} className="leading-snug">
                      {comp}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Pin Mapping Table */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
                  <h4 className="font-display text-[13px] font-semibold text-slate-900">
                    Suggested Pin Allocation &amp; Wiring
                  </h4>
                  <span className="text-xs text-slate-500">
                    {details.project.board} reference map
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-1.5 font-semibold">Board Pin(s)</th>
                        <th className="px-3 py-1.5 font-semibold">Module / Peripheral</th>
                        <th className="px-3 py-1.5 font-semibold">Signal</th>
                        <th className="px-3 py-1.5 font-semibold">Engineering Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {details.pinMap.map((row) => (
                        <tr key={`${row.pin}-${row.peripheral}`} className="hover:bg-slate-50/70">
                          <td className="px-3 py-1.5 font-mono tabular-nums font-medium text-sky-900 whitespace-nowrap">
                            {row.pin}
                          </td>
                          <td className="px-3 py-1.5 font-medium text-slate-900">
                            {row.peripheral}
                          </td>
                          <td className="px-3 py-1.5 text-slate-700">
                            {row.signal}
                          </td>
                          <td className="px-3 py-1.5 text-slate-600">
                            {row.notes}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Build & Bring-Up Steps */}
              <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2">
                <h4 className="font-display text-[13px] font-semibold text-slate-900">
                  Bench Bring-Up Sequence
                </h4>
                <ol className="space-y-1.5 text-xs text-slate-700 list-decimal pl-4">
                  {details.implementationSteps.map((step, idx) => (
                    <li key={idx} className="leading-snug">
                      {step}
                    </li>
                  ))}
                </ol>
              </div>

              {/* Electrical & Safety Caution */}
              <div className="rounded-lg border border-amber-200 bg-amber-50/75 p-3 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-xs">
                  <div className="font-semibold text-amber-950">
                    Electrical &amp; Pin Safety Notice ({details.project.board})
                  </div>
                  <p className="text-amber-900 leading-snug">
                    {details.safetyNote}
                  </p>
                </div>
              </div>

              {/* On-Demand AI Wiring & Firmware Output */}
              {(aiError || aiGuideById[details.project.id] !== undefined) && (
                <div
                  className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
                  data-testid="catalog-ai-guide-output"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                      <Bot className="w-4 h-4 text-sky-700" />
                      <span>AI Wiring &amp; Firmware Guide — Project #{details.project.id}</span>
                    </div>
                    <a
                      href={getCatalogProjectHash(details.project.id)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-sky-700"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span className="font-mono tabular-nums">
                        {getCatalogProjectHash(details.project.id)}
                      </span>
                    </a>
                  </div>

                  {aiError ? (
                    <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-3">
                      {aiError}
                    </div>
                  ) : aiGuideById[details.project.id] ? (
                    <MarkdownRenderer
                      content={aiGuideById[details.project.id]}
                      messageId={`catalog-ai-${details.project.id}`}
                      isStreaming={aiLoadingId === details.project.id}
                    />
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700" />
                      <span>Streaming circuit diagram and code...</span>
                    </div>
                  )}
                </div>
              )}
              </motion.div>
            ) : (
              <motion.div
                key="catalog-detail-empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500"
              >
                Select a project link from the directory to view its details.
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
};
