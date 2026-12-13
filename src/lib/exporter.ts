import { Project } from '../types/workspace';
import { SECTION_DEFINITIONS } from './prompts';
import { extractExportableCodeBlocks } from './markdownParser';

export function buildProjectMarkdownDocument(project: Project): string {
  const { context, pinnedArtifacts, threads } = project;
  const lines: string[] = [
    `# ${context.name || 'Untitled Hardware Project'}`,
    '',
    `> **Goal:** ${context.goal || 'Not specified'}`,
    '',
    '## Project Context',
    '',
    '| Field | Specification |',
    '| --- | --- |',
    `| Target Board(s) | ${context.targetBoards || '—'} |`,
    `| Power Source & Rails | ${context.powerSourceAndRails || '—'} |`,
    `| Sensors & Actuators | ${context.sensorsAndActuators || '—'} |`,
    `| Constraints | ${context.constraints || '—'} |`,
    `| Experience Level | ${context.experienceLevel} |`,
    `| Toolchain | ${context.toolchain || '—'} |`,
    '',
  ];

  if (pinnedArtifacts.length > 0) {
    lines.push('## Pinned Engineering Artifacts', '');
    for (const artifact of pinnedArtifacts) {
      lines.push(
        `### ${artifact.title} (v${artifact.version} · ${artifact.kind})`,
        '',
        artifact.content.trim(),
        ''
      );
    }
  }

  for (const section of SECTION_DEFINITIONS) {
    const msgs = threads[section.id] || [];
    if (msgs.length === 0) continue;
    lines.push(`## ${section.index}. ${section.name}`, '');
    for (const msg of msgs) {
      lines.push(
        `### ${msg.role === 'user' ? 'Engineer Prompt' : 'Specialist Output'}`,
        '',
        msg.content.trim(),
        ''
      );
    }
  }

  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: Blob | string, mimeType = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFilename(name: string): string {
  return (name || 'project')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'project';
}

export async function exportProjectAsZip(project: Project): Promise<number> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const projectDoc = buildProjectMarkdownDocument(project);
  zip.file('PROJECT.md', projectDoc);

  const markdownSources: { sectionId: string; content: string }[] = [];

  for (const artifact of project.pinnedArtifacts) {
    markdownSources.push({ sectionId: `pinned-${artifact.sourceSection}`, content: artifact.content });
  }

  for (const section of SECTION_DEFINITIONS) {
    const msgs = project.threads[section.id] || [];
    for (const msg of msgs) {
      if (msg.role === 'model') {
        markdownSources.push({ sectionId: section.id, content: msg.content });
      }
    }
  }

  const { tscircuitFiles, firmwareFiles } = extractExportableCodeBlocks(markdownSources);

  for (const file of tscircuitFiles) {
    zip.file(file.filename, file.code);
  }
  for (const file of firmwareFiles) {
    zip.file(file.filename, file.code);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerFileDownload(`${sanitizeFilename(project.context.name)}-workspace.zip`, blob, 'application/zip');
  return tscircuitFiles.length + firmwareFiles.length + 1;
}
