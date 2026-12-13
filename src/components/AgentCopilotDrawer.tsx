import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  FolderPlus,
  Loader2,
  Maximize2,
  Minimize2,
  Pin,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AgentStepTrace,
  AgentWorkspaceAction,
  ChatMessage,
  Project,
  WorkspaceMode,
} from '../types/workspace';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  MODAL_OVERLAY_TRANSITION,
  SPRING_MICRO,
  TRANSITION_DRAWER,
  TRANSITION_FAST,
} from '../lib/motion';

export interface CopilotMessage extends ChatMessage {
  steps?: AgentStepTrace[];
  appliedActions?: AgentWorkspaceAction[];
}

interface AgentCopilotDrawerProps {
  open: boolean;
  activeProject?: Project;
  workspaceMode: WorkspaceMode;
  messages: CopilotMessage[];
  inputValue: string;
  isStreaming: boolean;
  onChangeInput: (val: string) => void;
  onSend: (promptOverride?: string) => void;
  onStop: () => void;
  onClear: () => void;
  onClose: () => void;
  onPinKicadArtifact?: (draft: {
    title: string;
    kind: 'kicad_pcb' | 'kicad_sch';
    content: string;
  }) => void;
  onPinGenericContent?: (content: string) => void;
}

const COPILOT_MISSIONS: Array<{
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
}> = [
  {
    id: 'mission-inventory-intelligence',
    title: 'What Can I Build With My Stock?',
    subtitle: 'Check owned components, build-ready ideas, and missing parts needed',
    prompt:
      'Analyze my scanned and owned hardware inventory. Show how many components I have, total possible project ideas, how many projects are build-ready right now, and which projects need additional components.',
  },
  {
    id: 'mission-erc-fix',
    title: 'Inspect Virtual Lab & Auto-Fix ERC',
    subtitle: 'Audit live circuit wires, pin safety, and insert missing resistors/grounds',
    prompt:
      'Inspect my current Virtual Lab circuit and run ERC diagnostics. If any electrical faults exist, fix them automatically and summarize what changed.',
  },
  {
    id: 'mission-catalog-build',
    title: 'Search 400 Projects & Initialize Build',
    subtitle: 'Create Obstacle Avoiding Robot, load lab, and output BOM, wiring, code & troubleshooting',
    prompt:
      'Search the 400-project catalog for an Obstacle Avoiding Robot, create a project for it in the workspace, load its Virtual Lab preset, and provide the complete component list (BOM), pin-by-pin wiring connections, full working Arduino code, and troubleshooting guide.',
  },
  {
    id: 'mission-pin-summary',
    title: 'Pin Architecture & GPIO Map',
    subtitle: 'Generate a verified pin assignment table and pin it to project context',
    prompt:
      'Check my active project context and GPIO pin safety, then pin a verified pin-map summary artifact to the workspace.',
  },
];

function formatActionSummary(action: AgentWorkspaceAction): {
  label: string;
  detail?: string;
  kind: 'project' | 'pin' | 'lab' | 'nav';
} {
  switch (action.type) {
    case 'create_project':
      return {
        label: `Created project: ${action.context.name}`,
        detail: action.context.targetBoards || undefined,
        kind: 'project',
      };
    case 'update_project_context':
      return {
        label: 'Updated project context',
        detail: Object.keys(action.patch).join(', '),
        kind: 'project',
      };
    case 'pin_artifact':
      return {
        label: `Pinned artifact: ${action.title}`,
        detail: action.kind,
        kind: 'pin',
      };
    case 'load_virtual_lab_preset':
      return {
        label: `Loaded Virtual Lab preset`,
        detail: action.presetId,
        kind: 'lab',
      };
    case 'load_custom_virtual_lab':
      return {
        label: `Loaded custom 3D circuit`,
        detail: `${action.state.components.length} parts · ${action.state.wires.length} wires`,
        kind: 'lab',
      };
    case 'update_virtual_lab_code':
      return {
        label: 'Updated Virtual Lab .ino firmware',
        detail: `${action.code.split('\n').length} lines`,
        kind: 'lab',
      };
    case 'update_virtual_lab_sensor':
      return {
        label: `Updated sensor ${action.sensorKey}`,
        detail: String(action.value),
        kind: 'lab',
      };
    case 'auto_fix_virtual_lab_erc':
      return {
        label: 'Applied automatic ERC circuit fixes',
        kind: 'lab',
      };
    case 'navigate_workspace':
      return {
        label: 'Navigated workspace view',
        detail:
          [
            action.workspaceMode,
            action.sectionId,
            action.catalogProjectId ? `#${action.catalogProjectId}` : '',
          ]
            .filter(Boolean)
            .join(' / ') || undefined,
        kind: 'nav',
      };
  }
}

export const AgentCopilotDrawer: React.FC<AgentCopilotDrawerProps> = ({
  open,
  activeProject,
  workspaceMode,
  messages,
  inputValue,
  isStreaming,
  onChangeInput,
  onSend,
  onStop,
  onClear,
  onClose,
  onPinKicadArtifact,
  onPinGenericContent,
}) => {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [composerExpanded, setComposerExpanded] = React.useState(false);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (open && messages.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages]);

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MODAL_OVERLAY_TRANSITION}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[1px]"
            aria-hidden="true"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={TRANSITION_DRAWER}
            className="fixed inset-y-0 right-0 z-50 w-full sm:w-[400px] lg:w-[420px] bg-[#FFFFFF] border-l border-[#E8ECF1] shadow-2xl flex flex-col"
            aria-label="RoboMentor.Ai Agent Copilot"
            data-testid="agent-copilot-drawer"
          >
            {/* Header */}
            <div className="shrink-0 px-3.5 py-2 border-b border-[#E8ECF1] bg-[#FFFFFF] flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-md bg-[#087EBA] text-white flex items-center justify-center shrink-0">
                  <Bot className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-[13px] font-semibold text-[#172033] truncate leading-tight">
                    Ask RoboMentor
                  </div>
                  <div className="text-[11px] text-[#8490A3] truncate leading-tight">
                    {activeProject
                      ? activeProject.context.name
                      : 'Ready to help with your build'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && !isStreaming && (
                  <button
                    type="button"
                    onClick={onClear}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-medium text-[#64748B] hover:text-[#DC5555] hover:bg-[#DC5555]/10 rounded-md transition-colors whitespace-nowrap"
                    title="Clear conversation"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1 text-[#64748B] hover:text-[#172033] hover:bg-[#F7F8FA] rounded-md transition-colors"
                  aria-label="Close AI Agent drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body & Compact Docked Composer */}
            <div className="flex-1 min-h-0 flex flex-col bg-[#F7F8FA]">
              <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
              {messages.length === 0 ? (
                <div className="space-y-3">
                  <p className="text-xs text-[#64748B] leading-relaxed">
                    Ask me to create a project, load a circuit in Virtual Lab, write firmware, or inspect your wiring.
                  </p>

                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500">
                      Quick actions
                    </div>
                    {COPILOT_MISSIONS.map((mission) => (
                      <button
                        key={mission.id}
                        type="button"
                        onClick={() => onSend(mission.prompt)}
                        disabled={isStreaming}
                        data-testid={mission.id}
                        className="surface-3d-card w-full text-left p-2.5 rounded-lg space-y-0.5 disabled:opacity-50"
                      >
                        <div className="text-xs font-semibold text-zinc-900">
                          {mission.title}
                        </div>
                        <div className="text-[11.5px] text-zinc-600 leading-snug">
                          {mission.subtitle}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {messages.map((msg, idx) => {
                    const isLastStreaming =
                      isStreaming && idx === messages.length - 1 && msg.role === 'model';

                    if (msg.role === 'user') {
                      return (
                        <motion.div
                          key={msg.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={TRANSITION_FAST}
                          className="flex justify-end"
                        >
                          <div className="max-w-[90%] rounded-lg bg-slate-900 text-slate-50 px-3 py-2 text-[13px] leading-snug border border-slate-800 whitespace-pre-wrap">
                            {msg.content}
                          </div>
                        </motion.div>
                      );
                    }

                    const steps = msg.steps || [];
                    const actions = msg.appliedActions || [];

                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={TRANSITION_FAST}
                        className="rounded-lg border border-slate-200 bg-white overflow-hidden"
                      >
                        <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800">
                            <Bot className="w-3.5 h-3.5 text-sky-700" />
                            <span>AI Agent</span>
                            {isLastStreaming && (
                              <span className="font-mono text-[11px] text-sky-700 ml-1">
                                Working...
                              </span>
                            )}
                          </div>
                          {!isLastStreaming && msg.content && (
                            <div className="flex items-center gap-1">
                              {activeProject && onPinGenericContent && (
                                <button
                                  type="button"
                                  onClick={() => onPinGenericContent(msg.content)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors whitespace-nowrap"
                                >
                                  <Pin className="w-3 h-3" />
                                  <span>Pin</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleCopy(msg.id, msg.content)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors whitespace-nowrap"
                              >
                                <AnimatePresence mode="wait" initial={false}>
                                  {copiedId === msg.id ? (
                                    <motion.span
                                      key="copilot-copied"
                                      initial={{ opacity: 0, scale: 0.7 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      exit={{ opacity: 0, scale: 0.7 }}
                                      transition={SPRING_MICRO}
                                      className="inline-flex"
                                    >
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    </motion.span>
                                  ) : (
                                    <motion.span
                                      key="copilot-copy"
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
                                <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {steps.length > 0 && (
                          <div className="px-3 py-1.5 bg-slate-900 text-slate-200 border-b border-slate-800 space-y-1">
                            {steps.map((step) => (
                              <div
                                key={step.id}
                                className="flex items-center justify-between gap-2 text-[11px] font-mono"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {step.status === 'running' ? (
                                    <Loader2 className="w-3 h-3 text-sky-400 animate-spin shrink-0" />
                                  ) : (
                                    <Wrench className="w-3 h-3 text-emerald-400 shrink-0" />
                                  )}
                                  <span className="text-slate-100 truncate">{step.summary}</span>
                                </div>
                                {step.detail && (
                                  <span className="text-slate-400 truncate max-w-[140px] shrink-0">
                                    {step.detail}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {actions.length > 0 && (
                          <div
                            className="px-3 py-1.5 bg-emerald-50/70 border-b border-emerald-200 space-y-1"
                            data-testid="copilot-applied-actions"
                          >
                            {actions.map((act, actionIdx) => {
                              const info = formatActionSummary(act);
                              return (
                                <div
                                  key={`${msg.id}-act-${actionIdx}`}
                                  className="flex items-center justify-between gap-2 text-[11px] text-emerald-900"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0 font-medium">
                                    {info.kind === 'project' ? (
                                      <FolderPlus className="w-3 h-3 text-emerald-700 shrink-0" />
                                    ) : info.kind === 'lab' ? (
                                      <Cpu className="w-3 h-3 text-emerald-700 shrink-0" />
                                    ) : (
                                      <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                                    )}
                                    <span className="truncate">{info.label}</span>
                                  </div>
                                  {info.detail && (
                                    <span className="font-mono text-[10px] text-emerald-800 shrink-0">
                                      {info.detail}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="p-3 text-[13px]">
                          {msg.content ? (
                            <MarkdownRenderer
                              content={msg.content}
                              messageId={msg.id}
                              isStreaming={isLastStreaming}
                              onFixRequest={(fixPrompt) => onSend(fixPrompt)}
                              onPinKicadArtifact={onPinKicadArtifact}
                            />
                          ) : (
                            <div className="flex items-center gap-2 text-xs font-mono text-slate-500 py-1">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700" />
                              <span>Executing autonomous agent tools...</span>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                  <div ref={scrollEndRef} />
                </div>
              )}
              </div>

              {/* Compact Docked Composer (never overlaps messages) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSend();
                }}
                className="shrink-0 border-t border-[#E8ECF1] bg-[#FFFFFF] p-2"
              >
                <div className="rounded-lg border border-[#E8ECF1] bg-[#F7F8FA]/70 focus-within:bg-white focus-within:border-[#087EBA] focus-within:ring-2 focus-within:ring-[#087EBA]/15 px-2 py-1.5 transition-colors">
                  <div className="flex items-end gap-1.5">
                    <textarea
                      ref={inputRef}
                      rows={composerExpanded ? 4 : 1}
                      value={inputValue}
                      onChange={(e) => onChangeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          (e.key === 'Enter' && !e.shiftKey && !e.altKey) ||
                          (e.key === 'Enter' && (e.ctrlKey || e.metaKey))
                        ) {
                          e.preventDefault();
                          onSend();
                        }
                      }}
                      placeholder="Ask anything — build, wiring, code, or fix..."
                      aria-label="AI Agent Copilot prompt"
                      data-testid="agent-copilot-input"
                      className="flex-1 resize-none border-0 bg-transparent px-1 py-1 text-[13px] leading-snug text-[#172033] placeholder:text-[#8490A3] focus:outline-none min-h-[28px] max-h-[120px]"
                    />

                    <button
                      type="button"
                      onClick={() => setComposerExpanded((v) => !v)}
                      className="p-1.5 text-[#8490A3] hover:text-[#172033] hover:bg-[#F7F8FA] rounded-md transition-colors shrink-0"
                      title={composerExpanded ? 'Collapse input' : 'Expand input'}
                      aria-label={composerExpanded ? 'Collapse prompt input' : 'Expand prompt input'}
                    >
                      {composerExpanded ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isStreaming ? (
                      <button
                        type="button"
                        onClick={onStop}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#172033] hover:bg-[#1E293B] rounded-md whitespace-nowrap shrink-0"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop</span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!inputValue.trim()}
                        data-testid="agent-copilot-send-btn"
                        className="btn-3d-primary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white disabled:bg-[#E8ECF1] disabled:text-[#8490A3] disabled:shadow-none disabled:cursor-not-allowed rounded-md whitespace-nowrap shrink-0"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </button>
                    )}
                  </div>
                </div>
              </form>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
