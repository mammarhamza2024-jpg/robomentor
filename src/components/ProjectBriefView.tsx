import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BookmarkPlus,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Cpu,
  FileText,
  Gauge,
  Layers,
  Loader2,
  MessageSquare,
  Package,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { ChatMessage, Project } from '../types/workspace';
import { MarkdownRenderer } from './MarkdownRenderer';
import { MermaidViewer } from './MermaidViewer';
import { SPRING_MICRO, SPRING_PILL, TRANSITION_FAST } from '../lib/motion';

interface ProjectBriefViewProps {
  project: Project;
  messages: ChatMessage[];
  isStreaming: boolean;
  streamingMsgId: string | null;
  onGenerateBrief: (prompt?: string) => void;
  onEditProjectContext: () => void;
  onPinContent: (content: string, title?: string) => void;
  onCopyContent: (msgId: string, content: string) => void;
  copiedMsgId: string | null;
  onFixRequest: (prompt: string) => void;
  onPinKicadArtifact: (draft: {
    title: string;
    kind: 'kicad_pcb' | 'kicad_sch';
    content: string;
  }) => void;
}

type BriefTabId =
  | 'all'
  | 'overview-scope'
  | 'requirements-feasibility'
  | 'components-risks'
  | 'milestones-gantt'
  | 'conversation';

type BriefSectionKey =
  | 'overview'
  | 'description'
  | 'requirements'
  | 'feasibility'
  | 'components'
  | 'risks'
  | 'milestones'
  | 'gantt';

interface ExtractedBriefData {
  sections: Partial<Record<BriefSectionKey, string>>;
  ganttCode: string | null;
  introSummary: string;
}

function classifyHeading(heading: string): BriefSectionKey | null {
  const h = heading.toLowerCase();
  if (/gantt|schedule chart|timeline chart/.test(h)) return 'gantt';
  if (/milestone|phase|roadmap|deliverable|timeline/.test(h)) return 'milestones';
  if (/risk|mitigat|hazard|failure/.test(h)) return 'risks';
  if (/requirement|spec|functional|acceptance/.test(h)) return 'requirements';
  if (/feasib|power budget|cost|compute|margin|constraint/.test(h)) return 'feasibility';
  if (/component|bom|hardware|part|sensor|actuator/.test(h)) return 'components';
  if (/description|scope|problem|objective|background/.test(h)) return 'description';
  if (/overview|summary|brief/.test(h)) return 'overview';
  return null;
}

function parseProjectBriefMarkdown(markdown: string): ExtractedBriefData {
  const sections: Partial<Record<BriefSectionKey, string>> = {};
  let ganttCode: string | null = null;

  // Extract Mermaid Gantt diagram if present
  const mermaidMatches = markdown.matchAll(/```mermaid\s*\n([\s\S]*?)```/gi);
  for (const match of mermaidMatches) {
    const code = (match[1] || '').trim();
    if (/^\s*gantt\b/im.test(code)) {
      ganttCode = code;
      break;
    }
  }

  const lines = markdown.split('\n');
  let currentKey: BriefSectionKey | null = null;
  let introLines: string[] = [];
  let currentLines: string[] = [];
  let inFence = false;

  const flush = () => {
    const body = currentLines.join('\n').trim();
    if (!body) return;
    if (currentKey) {
      sections[currentKey] = sections[currentKey]
        ? `${sections[currentKey]}\n\n${body}`
        : body;
    } else if (!introLines.length) {
      introLines = [body];
    }
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    }
    if (!inFence && /^#{2,3}\s+/.test(line)) {
      flush();
      const headingText = line.replace(/^#{2,3}\s+/, '').trim();
      currentKey = classifyHeading(headingText);
      currentLines = [];
    } else {
      if (currentKey) {
        currentLines.push(line);
      } else {
        introLines.push(line);
      }
    }
  }
  flush();

  return {
    sections,
    ganttCode,
    introSummary: introLines.join('\n').trim(),
  };
}

function buildFallbackGantt(project: Project): string {
  const safeName = (project.context.name || 'Robotics Build').replace(/[:#]/g, ' ');
  return `gantt
    title ${safeName} — Engineering Roadmap
    dateFormat  YYYY-MM-DD
    section Planning & Architecture
    Brief & Requirements       :done, a1, 2025-01-01, 3d
    Architecture & Pin Map     :active, a2, after a1, 3d
    section Hardware & Firmware
    BOM & Breadboard Bring-up  :a3, after a2, 5d
    Firmware & Control Loops   :a4, after a3, 6d
    section Validation & PCB
    Bench Testing & Soak Run   :a5, after a4, 4d
    PCB Layout & Mfg Handoff   :a6, after a5, 5d`;
}

const BRIEF_TABS: Array<{ id: BriefTabId; label: string }> = [
  { id: 'all', label: 'All Sections' },
  { id: 'overview-scope', label: 'Overview & Scope' },
  { id: 'requirements-feasibility', label: 'Requirements & Feasibility' },
  { id: 'components-risks', label: 'Components & Risks' },
  { id: 'milestones-gantt', label: 'Milestones & Gantt' },
  { id: 'conversation', label: 'Thread' },
];

export const ProjectBriefView: React.FC<ProjectBriefViewProps> = ({
  project,
  messages,
  isStreaming,
  streamingMsgId,
  onGenerateBrief,
  onEditProjectContext,
  onPinContent,
  onCopyContent,
  copiedMsgId,
  onFixRequest,
  onPinKicadArtifact,
}) => {
  const [activeTab, setActiveTab] = useState<BriefTabId>('all');
  const [collapsedMap, setCollapsedMap] = useState<Record<BriefSectionKey, boolean>>({
    overview: false,
    description: false,
    requirements: false,
    feasibility: true,
    components: false,
    risks: true,
    milestones: true,
    gantt: false,
  });

  const assistantMessages = useMemo(
    () => messages.filter((m) => m.role === 'model' && m.content.trim().length > 0),
    [messages]
  );

  const latestAssistant = assistantMessages[assistantMessages.length - 1];
  const combinedBriefMarkdown = useMemo(() => {
    if (assistantMessages.length > 0) {
      return assistantMessages.map((m) => m.content).join('\n\n');
    }
    const briefPin = project.pinnedArtifacts.find(
      (p) => p.sourceSection === 'project-brief'
    );
    return briefPin?.content || '';
  }, [assistantMessages, project.pinnedArtifacts]);

  const parsed = useMemo(
    () => parseProjectBriefMarkdown(combinedBriefMarkdown),
    [combinedBriefMarkdown]
  );

  const toggleSection = (key: BriefSectionKey) => {
    setCollapsedMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllCollapsed = (collapsed: boolean) => {
    setCollapsedMap({
      overview: collapsed,
      description: collapsed,
      requirements: collapsed,
      feasibility: collapsed,
      components: collapsed,
      risks: collapsed,
      milestones: collapsed,
      gantt: collapsed,
    });
  };

  const sensorTags = useMemo(() => {
    const raw = project.context.sensorsAndActuators || '';
    return raw
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [project.context.sensorsAndActuators]);

  const isVisibleInTab = (keys: BriefSectionKey[]): boolean => {
    if (activeTab === 'all') return true;
    if (activeTab === 'overview-scope') {
      return keys.some((k) => k === 'overview' || k === 'description');
    }
    if (activeTab === 'requirements-feasibility') {
      return keys.some((k) => k === 'requirements' || k === 'feasibility');
    }
    if (activeTab === 'components-risks') {
      return keys.some((k) => k === 'components' || k === 'risks');
    }
    if (activeTab === 'milestones-gantt') {
      return keys.some((k) => k === 'milestones' || k === 'gantt');
    }
    return false;
  };

  const renderCollapsibleCard = ({
    sectionKey,
    title,
    subtitle,
    icon,
    badge,
    children,
  }: {
    sectionKey: BriefSectionKey;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    badge?: string;
    children: React.ReactNode;
  }) => {
    const isCollapsed = activeTab === 'all' ? collapsedMap[sectionKey] : false;

    return (
      <section
        key={sectionKey}
        className="rounded-lg border border-[#E8ECF1] bg-[#FFFFFF] overflow-hidden"
        data-testid={`brief-section-${sectionKey}`}
      >
        <button
          type="button"
          onClick={() => toggleSection(sectionKey)}
          aria-expanded={!isCollapsed}
          className="w-full px-3 py-2 flex items-center justify-between gap-2.5 text-left hover:bg-[#F7F8FA]/80 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0">{icon}</span>
            <h3 className="font-display text-[14px] font-semibold text-[#172033] truncate">
              {title}
            </h3>
            <span className="hidden sm:inline text-xs text-[#8490A3] truncate">
              — {subtitle}
            </span>
            {badge && (
              <span className="text-[11px] font-mono text-[#64748B] whitespace-nowrap shrink-0">
                [{badge}]
              </span>
            )}
          </div>

          {activeTab === 'all' && (
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#8490A3] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] shrink-0 ${
                isCollapsed ? '' : 'rotate-180'
              }`}
            />
          )}
        </button>

        <AnimatePresence initial={false}>
          {!isCollapsed && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={TRANSITION_FAST}
              className="overflow-hidden"
            >
              <div className="px-3 pb-3 pt-2.5 border-t border-[#E8ECF1] text-[13px] text-[#172033]">
                {children}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    );
  };

  const renderEmptyPromptCTA = (label: string, prompt: string) => (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md bg-[#F7F8FA]/70 border border-[#E8ECF1] px-3 py-2">
      <p className="text-xs text-[#64748B]">
        No generated {label.toLowerCase()} yet. Generate a structured {label.toLowerCase()} or ask below.
      </p>
      <button
        type="button"
        onClick={() => onGenerateBrief(prompt)}
        disabled={isStreaming}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-[#087EBA] hover:bg-[#076CA0] disabled:opacity-50 rounded-md whitespace-nowrap shrink-0 transition-colors"
      >
        <Sparkles className="w-3 h-3" />
        <span>Generate {label}</span>
      </button>
    </div>
  );

  const liveStreamingMsg =
    isStreaming && streamingMsgId
      ? messages.find((m) => m.id === streamingMsgId)
      : undefined;

  return (
    <div className="space-y-2.5" data-testid="project-brief-view">
      {/* Compact Project Header + Section Navigation */}
      <div className="rounded-lg border border-[#E8ECF1] bg-[#FFFFFF] p-3 sm:p-3.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5 min-w-0">
            <h2 className="font-display text-[22px] font-semibold text-[#172033] tracking-tight leading-tight truncate">
              {project.context.name}
            </h2>
            <p className="text-[13px] text-[#64748B] leading-snug line-clamp-1">
              {project.context.goal ||
                'Turn your hardware idea into clear requirements, feasibility checks, risk mitigations, and build milestones.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onEditProjectContext}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Edit Specs</span>
            </button>

            {latestAssistant && !isStreaming && (
              <button
                type="button"
                onClick={() =>
                  onPinContent(
                    latestAssistant.content,
                    `${project.context.name} — Project Brief`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#172033] bg-[#FFFFFF] hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-md transition-colors whitespace-nowrap"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-[#087EBA]" />
                <span>Pin Brief</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onGenerateBrief(
                  'Generate a structured Project Brief with clear ## headings for: Project Overview, Project Description, Requirements (table), Feasibility Analysis (power, compute, cost), Components Summary, Technical Risks (with mitigations), Development Milestones, and a Mermaid gantt chart.'
                )
              }
              disabled={isStreaming}
              data-testid="generate-project-brief-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-[#087EBA] hover:bg-[#076CA0] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              {isStreaming ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {assistantMessages.length > 0 ? 'Refresh Brief' : 'Generate Full Brief'}
              </span>
            </button>
          </div>
        </div>

        {/* Segmented Navigation Tabs + Expand/Collapse Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-1.5 pt-2 border-t border-[#E8ECF1]">
          <div
            className="flex items-center gap-0.5 overflow-x-auto"
            role="tablist"
            aria-label="Project brief sections"
          >
            {BRIEF_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#087EBA]'
                      : 'text-[#64748B] hover:text-[#172033] hover:bg-[#F7F8FA]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="brief-tab-pill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded-md bg-[#087EBA]/10"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center">
                    <span>{tab.label}</span>
                    {tab.id === 'conversation' && messages.length > 0 && (
                      <span className="ml-1 font-mono text-[11px] text-[#8490A3]">
                        {messages.length}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {activeTab === 'all' && (
            <div className="flex items-center gap-2 text-[11.5px] text-[#64748B] shrink-0">
              <button
                type="button"
                onClick={() => setAllCollapsed(false)}
                className="hover:text-[#087EBA] transition-colors whitespace-nowrap"
              >
                Expand all
              </button>
              <span className="text-[#E8ECF1]" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={() => setAllCollapsed(true)}
                className="hover:text-[#087EBA] transition-colors whitespace-nowrap"
              >
                Collapse all
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Live Streaming Indicator while AI Brief is generating */}
      {liveStreamingMsg && (
        <div className="rounded-lg border border-[#087EBA]/30 bg-[#FFFFFF] p-3 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[#087EBA]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Drafting Project Brief...</span>
          </div>
          {liveStreamingMsg.content && (
            <MarkdownRenderer
              content={liveStreamingMsg.content}
              messageId={liveStreamingMsg.id}
              isStreaming
              collapsibleHeadings={false}
              onFixRequest={onFixRequest}
              onPinKicadArtifact={onPinKicadArtifact}
            />
          )}
        </div>
      )}

      {/* Main Brief Tab Content */}
      {activeTab === 'conversation' ? (
        <div className="space-y-3">
          {messages.length === 0 ? (
            <div className="rounded-lg border border-[#E8ECF1] bg-[#FFFFFF] p-4 text-center space-y-1.5">
              <MessageSquare className="w-4 h-4 text-[#8490A3] mx-auto" />
              <div className="text-[13px] font-medium text-[#172033]">
                No conversation messages yet
              </div>
              <p className="text-xs text-[#64748B]">
                Use the prompt bar below or click Generate Full Brief above to begin.
              </p>
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-2xl rounded-lg bg-[#172033] text-white px-3 py-2 text-[13px] leading-snug whitespace-pre-wrap">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <article
                  key={msg.id}
                  className="rounded-lg border border-[#E8ECF1] bg-[#FFFFFF] overflow-hidden"
                >
                  <div className="px-3 py-1.5 bg-[#F7F8FA] border-b border-[#E8ECF1] flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#172033]">
                      Project Brief Response
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onPinContent(msg.content)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#087EBA] bg-[#087EBA]/10 hover:bg-[#087EBA]/15 rounded transition-colors"
                      >
                        <BookmarkPlus className="w-3 h-3" />
                        <span>Pin</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onCopyContent(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#64748B] bg-white border border-[#E8ECF1] hover:bg-[#F7F8FA] rounded transition-colors"
                      >
                        <AnimatePresence mode="wait" initial={false}>
                          {copiedMsgId === msg.id ? (
                            <motion.span
                              key="brief-copied"
                              initial={{ opacity: 0, scale: 0.7 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.7 }}
                              transition={SPRING_MICRO}
                              className="inline-flex"
                            >
                              <Check className="w-3 h-3 text-[#16A36A]" />
                            </motion.span>
                          ) : (
                            <motion.span
                              key="brief-copy"
                              initial={{ opacity: 0, scale: 0.7 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.7 }}
                              transition={SPRING_MICRO}
                              className="inline-flex"
                            >
                              <Copy className="w-3 h-3" />
                            </motion.span>
                          )}
                        </AnimatePresence>
                        <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="p-3">
                    <MarkdownRenderer
                      content={msg.content}
                      messageId={msg.id}
                      isStreaming={isStreaming && streamingMsgId === msg.id}
                      onFixRequest={onFixRequest}
                      onPinKicadArtifact={onPinKicadArtifact}
                    />
                  </div>
                </article>
              )
            )
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* 1. Project Overview */}
          {isVisibleInTab(['overview']) &&
            renderCollapsibleCard({
              sectionKey: 'overview',
              title: 'Project Overview',
              subtitle: 'Target hardware, power rails, and engineering level',
              icon: <Layers className="w-3.5 h-3.5 text-[#087EBA]" />,
              badge: project.context.targetBoards || 'Hardware',
              children: (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E8ECF1] rounded-md border border-[#E8ECF1] bg-[#F7F8FA]/60">
                    <div className="px-2.5 py-2">
                      <div className="text-[11px] text-[#8490A3]">Target MCU / Board</div>
                      <div className="text-xs font-semibold text-[#172033] mt-0.5 truncate">
                        {project.context.targetBoards || 'Not specified'}
                      </div>
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="text-[11px] text-[#8490A3]">Power Source</div>
                      <div className="text-xs font-semibold text-[#172033] mt-0.5 truncate">
                        {project.context.powerSourceAndRails || '5V USB / LiPo'}
                      </div>
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="text-[11px] text-[#8490A3]">Experience Level</div>
                      <div className="text-xs font-semibold text-[#172033] mt-0.5 capitalize truncate">
                        {project.context.experienceLevel || 'Intermediate'}
                      </div>
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="text-[11px] text-[#8490A3]">Pinned Specs</div>
                      <div className="text-xs font-semibold text-[#172033] mt-0.5 font-mono tabular-nums">
                        {project.pinnedArtifacts.length} artifacts
                      </div>
                    </div>
                  </div>
                  {(parsed.sections.overview || parsed.introSummary) && (
                    <MarkdownRenderer
                      content={parsed.sections.overview || parsed.introSummary}
                      messageId={`${project.id}-brief-overview`}
                      collapsibleHeadings={false}
                      onFixRequest={onFixRequest}
                      onPinKicadArtifact={onPinKicadArtifact}
                    />
                  )}
                </div>
              ),
            })}

          {/* 2. Project Description */}
          {isVisibleInTab(['description']) &&
            renderCollapsibleCard({
              sectionKey: 'description',
              title: 'Project Description',
              subtitle: 'Scope, environment, and operating constraints',
              icon: <FileText className="w-3.5 h-3.5 text-[#087EBA]" />,
              children: (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E8ECF1] rounded-md border border-[#E8ECF1] bg-[#F7F8FA]/50">
                    <div className="md:col-span-2 px-3 py-2 space-y-0.5">
                      <div className="text-[11px] font-medium text-[#8490A3]">Goal &amp; Scope</div>
                      <p className="text-[13px] text-[#172033] leading-snug">
                        {project.context.goal || 'No project description provided yet.'}
                      </p>
                    </div>
                    <div className="px-3 py-2 space-y-1.5 text-xs">
                      <div>
                        <span className="text-[11px] text-[#8490A3] block">Toolchain</span>
                        <span className="text-[#172033] font-medium">
                          {project.context.toolchain || 'Arduino IDE / PlatformIO'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#8490A3] block">Constraints</span>
                        <span className="text-[#172033] font-medium">
                          {project.context.constraints || 'Standard 3.3V / 5V logic safety'}
                        </span>
                      </div>
                    </div>
                  </div>
                  {parsed.sections.description && (
                    <MarkdownRenderer
                      content={parsed.sections.description}
                      messageId={`${project.id}-brief-desc`}
                      collapsibleHeadings={false}
                      onFixRequest={onFixRequest}
                      onPinKicadArtifact={onPinKicadArtifact}
                    />
                  )}
                </div>
              ),
            })}

          {/* 3. Requirements */}
          {isVisibleInTab(['requirements']) &&
            renderCollapsibleCard({
              sectionKey: 'requirements',
              title: 'Requirements',
              subtitle: 'Functional and non-functional acceptance criteria',
              icon: <ClipboardCheck className="w-3.5 h-3.5 text-[#16A36A]" />,
              badge: parsed.sections.requirements ? 'Ready' : 'Pending',
              children: parsed.sections.requirements ? (
                <MarkdownRenderer
                  content={parsed.sections.requirements}
                  messageId={`${project.id}-brief-req`}
                  collapsibleHeadings={false}
                  onFixRequest={onFixRequest}
                  onPinKicadArtifact={onPinKicadArtifact}
                />
              ) : (
                renderEmptyPromptCTA(
                  'Requirements',
                  'Generate a structured requirements table (ID, Requirement, Type, Priority, Verification) for this project.'
                )
              ),
            })}

          {/* 4. Feasibility Analysis */}
          {isVisibleInTab(['feasibility']) &&
            renderCollapsibleCard({
              sectionKey: 'feasibility',
              title: 'Feasibility Analysis',
              subtitle: 'Power budget, compute headroom, connectivity, and cost',
              icon: <Gauge className="w-3.5 h-3.5 text-[#087EBA]" />,
              badge: parsed.sections.feasibility ? 'Analyzed' : 'Pending',
              children: parsed.sections.feasibility ? (
                <MarkdownRenderer
                  content={parsed.sections.feasibility}
                  messageId={`${project.id}-brief-feasibility`}
                  collapsibleHeadings={false}
                  onFixRequest={onFixRequest}
                  onPinKicadArtifact={onPinKicadArtifact}
                />
              ) : (
                renderEmptyPromptCTA(
                  'Feasibility Check',
                  'Run a rough power budget, MCU memory/compute margin, connectivity, and BOM cost feasibility analysis for this project.'
                )
              ),
            })}

          {/* 5. Components Summary */}
          {isVisibleInTab(['components']) &&
            renderCollapsibleCard({
              sectionKey: 'components',
              title: 'Components Summary',
              subtitle: 'Primary sensors, actuators, and driver modules',
              icon: <Package className="w-3.5 h-3.5 text-[#087EBA]" />,
              badge: sensorTags.length > 0 ? `${sensorTags.length} parts` : undefined,
              children: (
                <div className="space-y-2.5">
                  {sensorTags.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                      {sensorTags.map((item, idx) => (
                        <div
                          key={`${item}-${idx}`}
                          className="flex items-center gap-1.5 rounded-md bg-[#F7F8FA]/70 border border-[#E8ECF1] px-2.5 py-1.5 text-xs text-[#172033]"
                        >
                          <Cpu className="w-3 h-3 text-[#087EBA] shrink-0" />
                          <span className="truncate">{item}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-[#64748B]">
                      No components listed in project specs yet.
                    </div>
                  )}
                  {parsed.sections.components && (
                    <MarkdownRenderer
                      content={parsed.sections.components}
                      messageId={`${project.id}-brief-components`}
                      collapsibleHeadings={false}
                      onFixRequest={onFixRequest}
                      onPinKicadArtifact={onPinKicadArtifact}
                    />
                  )}
                </div>
              ),
            })}

          {/* 6. Technical Risks */}
          {isVisibleInTab(['risks']) &&
            renderCollapsibleCard({
              sectionKey: 'risks',
              title: 'Technical Risks',
              subtitle: 'Electrical hazards, bus conflicts, and mitigations',
              icon: <AlertTriangle className="w-3.5 h-3.5 text-[#E5A12B]" />,
              badge: parsed.sections.risks ? 'Mitigated' : 'Pending',
              children: parsed.sections.risks ? (
                <MarkdownRenderer
                  content={parsed.sections.risks}
                  messageId={`${project.id}-brief-risks`}
                  collapsibleHeadings={false}
                  onFixRequest={onFixRequest}
                  onPinKicadArtifact={onPinKicadArtifact}
                />
              ) : (
                renderEmptyPromptCTA(
                  'Risk Register',
                  'Identify the top 5 technical and electrical risks for this project with concrete mitigations.'
                )
              ),
            })}

          {/* 7. Development Milestones */}
          {isVisibleInTab(['milestones']) &&
            renderCollapsibleCard({
              sectionKey: 'milestones',
              title: 'Development Milestones',
              subtitle: 'Phased prototype, firmware, and validation plan',
              icon: <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A]" />,
              children: parsed.sections.milestones ? (
                <MarkdownRenderer
                  content={parsed.sections.milestones}
                  messageId={`${project.id}-brief-milestones`}
                  collapsibleHeadings={false}
                  onFixRequest={onFixRequest}
                  onPinKicadArtifact={onPinKicadArtifact}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px rounded-md border border-[#E8ECF1] bg-[#E8ECF1] overflow-hidden text-xs">
                  {[
                    { phase: 'Phase 1 · Architecture', detail: 'Verify rails, I2C/SPI addresses, and pin map' },
                    { phase: 'Phase 2 · Breadboard Bring-up', detail: 'Wire sensors/drivers & run ERC check' },
                    { phase: 'Phase 3 · Firmware v1', detail: 'Non-blocking loops, serial telemetry, safe-stop' },
                    { phase: 'Phase 4 · Test & PCB', detail: 'Load soak test, layout review, fab handoff' },
                  ].map((m) => (
                    <div
                      key={m.phase}
                      className="bg-[#FFFFFF] px-3 py-2 space-y-0.5"
                    >
                      <div className="font-semibold text-[#172033]">{m.phase}</div>
                      <div className="text-[#64748B]">{m.detail}</div>
                    </div>
                  ))}
                </div>
              ),
            })}

          {/* 8. Gantt Chart */}
          {isVisibleInTab(['gantt']) &&
            renderCollapsibleCard({
              sectionKey: 'gantt',
              title: 'Gantt Chart',
              subtitle: 'Visual engineering timeline across bring-up phases',
              icon: <CalendarRange className="w-3.5 h-3.5 text-[#087EBA]" />,
              badge: parsed.ganttCode ? 'AI Timeline' : 'Template',
              children: (
                <div className="space-y-2">
                  <MermaidViewer
                    code={parsed.ganttCode || buildFallbackGantt(project)}
                    onFixRequest={onFixRequest}
                  />
                  {!parsed.ganttCode && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          onGenerateBrief(
                            'Update the Mermaid gantt chart specifically tailored to this project’s hardware milestones.'
                          )
                        }
                        disabled={isStreaming}
                        className="text-xs font-medium text-[#087EBA] hover:underline"
                      >
                        Customize timeline with RoboMentor →
                      </button>
                    </div>
                  )}
                </div>
              ),
            })}
        </div>
      )}
    </div>
  );
};
