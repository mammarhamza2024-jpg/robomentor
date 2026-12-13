import React from 'react';
import { AgentMemory, Project, SectionId } from '../types/workspace';
import { SECTION_DEFINITIONS } from '../lib/prompts';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface PdfExportOptions {
  scope: 'all-sections' | 'active-section';
  includeContextAndPins: boolean;
  includeMemories: boolean;
}

interface ProjectPrintDocumentProps {
  project: Project;
  activeSectionId: SectionId;
  memories: AgentMemory[];
  options: PdfExportOptions;
}

export const ProjectPrintDocument: React.FC<ProjectPrintDocumentProps> = ({
  project,
  activeSectionId,
  memories,
  options,
}) => {
  const sectionsToRender =
    options.scope === 'active-section'
      ? SECTION_DEFINITIONS.filter((s) => s.id === activeSectionId)
      : SECTION_DEFINITIONS.filter((s) => (project.threads[s.id]?.length || 0) > 0);

  const relevantMemories = memories.filter(
    (m) => m.projectId === '' || m.projectId === project.id
  );

  return (
    <div
      className="print-only hidden print:block bg-white text-slate-900 px-2 py-2"
      data-testid="project-print-document"
    >
      {/* Engineering Deliverable Cover Header */}
      <div className="border-b-2 border-slate-900 pb-4 mb-6">
        <div className="text-[11px] font-mono uppercase tracking-wider text-sky-800 font-semibold">
          RoboMentor.Ai Robotics &amp; Embedded Engineering Dossier
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-950 mt-1">
          {project.context.name}
        </h1>
        <p className="text-sm text-slate-700 mt-1.5">{project.context.goal}</p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono text-slate-600 tabular-nums">
          <span>Sections included: {sectionsToRender.length}</span>
          <span>Pinned artifacts: {project.pinnedArtifacts.length}</span>
          <span>Generated: {new Date().toLocaleDateString()}</span>
        </div>
      </div>

      {/* Project Context & Pinned Artifacts */}
      {options.includeContextAndPins && (
        <section className="mb-8 print-avoid-break">
          <h2 className="font-display text-base font-bold text-slate-900 border-b border-slate-300 pb-1.5 mb-3">
            System Specifications &amp; Project Context
          </h2>
          <table className="w-full text-left border-collapse text-xs border border-slate-300 mb-5 tabular-nums">
            <tbody>
              <tr className="border-b border-slate-200">
                <th className="w-44 bg-slate-50 px-3 py-2 font-semibold text-slate-800">Target Board(s)</th>
                <td className="px-3 py-2 text-slate-700">{project.context.targetBoards || 'Not specified'}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <th className="bg-slate-50 px-3 py-2 font-semibold text-slate-800">Power Source &amp; Rails</th>
                <td className="px-3 py-2 text-slate-700">{project.context.powerSourceAndRails || 'Not specified'}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <th className="bg-slate-50 px-3 py-2 font-semibold text-slate-800">Sensors &amp; Actuators</th>
                <td className="px-3 py-2 text-slate-700">{project.context.sensorsAndActuators || 'Not specified'}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <th className="bg-slate-50 px-3 py-2 font-semibold text-slate-800">Constraints</th>
                <td className="px-3 py-2 text-slate-700">{project.context.constraints || 'None specified'}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <th className="bg-slate-50 px-3 py-2 font-semibold text-slate-800">Experience Level</th>
                <td className="px-3 py-2 text-slate-700">{project.context.experienceLevel}</td>
              </tr>
              <tr>
                <th className="bg-slate-50 px-3 py-2 font-semibold text-slate-800">Toolchain</th>
                <td className="px-3 py-2 text-slate-700">{project.context.toolchain || 'Not specified'}</td>
              </tr>
            </tbody>
          </table>

          {project.pinnedArtifacts.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Pinned Engineering Artifacts (Source of Truth)
              </h3>
              {project.pinnedArtifacts.map((pin) => (
                <div
                  key={pin.id}
                  className="border border-slate-300 rounded-md overflow-hidden print-avoid-break"
                >
                  <div className="bg-slate-100 px-3 py-1.5 border-b border-slate-300 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{pin.title}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      v{pin.version} · {pin.kind} · {pin.sourceSection}
                    </span>
                  </div>
                  <pre className="p-3 text-[11px] font-mono text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {pin.content}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Agent Memory Bank */}
      {options.includeMemories && relevantMemories.length > 0 && (
        <section className="mb-8 print-avoid-break">
          <h2 className="font-display text-base font-bold text-slate-900 border-b border-slate-300 pb-1.5 mb-3">
            Persistent Engineering Memories &amp; Design Decisions
          </h2>
          <table className="w-full text-left border-collapse text-xs border border-slate-300 tabular-nums">
            <thead className="bg-slate-100 border-b border-slate-300">
              <tr>
                <th className="px-3 py-1.5 font-semibold text-slate-800">Category</th>
                <th className="px-3 py-1.5 font-semibold text-slate-800">Title</th>
                <th className="px-3 py-1.5 font-semibold text-slate-800">Specification / Rule</th>
              </tr>
            </thead>
            <tbody>
              {relevantMemories.map((mem) => (
                <tr key={mem.id} className="border-t border-slate-200">
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-600 whitespace-nowrap align-top">
                    {mem.category}
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-900 align-top">
                    {mem.title}
                  </td>
                  <td className="px-3 py-2 text-slate-700 align-top">{mem.content}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Project Section Threads */}
      {sectionsToRender.length === 0 ? (
        <p className="text-xs text-slate-600 italic">
          No section threads have messages recorded yet.
        </p>
      ) : (
        sectionsToRender.map((section, sectionIdx) => {
          const msgs = project.threads[section.id] || [];
          return (
            <section
              key={section.id}
              className={sectionIdx > 0 ? 'print-section-break pt-2' : 'pt-2'}
            >
              <div className="border-b-2 border-slate-800 pb-1.5 mb-4">
                <div className="text-[11px] font-mono text-sky-800 font-semibold">
                  Section {section.index} · {section.primaryOutputs}
                </div>
                <h2 className="font-display text-lg font-bold text-slate-950">
                  {section.index}. {section.name}
                </h2>
              </div>

              <div className="space-y-5">
                {msgs.map((msg) =>
                  msg.role === 'user' ? (
                    <div
                      key={msg.id}
                      className="rounded-md border border-slate-300 bg-slate-100 px-3.5 py-2.5 print-avoid-break"
                    >
                      <div className="text-[11px] font-mono font-semibold text-slate-600 mb-1">
                        Engineer Prompt
                      </div>
                      <div className="text-xs text-slate-900 whitespace-pre-wrap">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div
                      key={msg.id}
                      className="rounded-md border border-slate-200 bg-white p-3.5"
                    >
                      <div className="text-[11px] font-mono font-semibold text-sky-800 mb-2 pb-1 border-b border-slate-200">
                        {section.name} Specialist Output
                      </div>
                      <MarkdownRenderer
                        content={msg.content}
                        messageId={`print-${section.id}-${msg.id}`}
                        isStreaming={false}
                      />
                    </div>
                  )
                )}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
};
