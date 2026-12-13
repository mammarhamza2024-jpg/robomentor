import { PinnedArtifact, Project, SectionId, SectionStaleInfo } from '../types/workspace';
import { SECTION_DEFINITIONS } from './prompts';

/**
 * Computes whether a section is stale relative to the pinned artifacts it reads from.
 * A section is stale if an upstream pinned artifact (from a section listed in `readsArtifactsFrom`)
 * has a higher `version` than the version last seen in this section, or if a newly pinned upstream
 * artifact exists that this section hasn't acknowledged after an update.
 */
export function computeSectionStaleInfo(
  project: Project,
  sectionId: SectionId
): SectionStaleInfo {
  const sectionDef = SECTION_DEFINITIONS.find((s) => s.id === sectionId);
  const lastSeen = project.sectionSeenVersions[sectionId] || {};
  const reasons: string[] = [];

  if (!sectionDef || sectionDef.readsArtifactsFrom.length === 0) {
    return {
      isStale: false,
      reasons: [],
      lastSeenArtifactVersions: lastSeen,
    };
  }

  // Only mark a section stale if the section already has messages OR has previously recorded seen versions,
  // and an upstream pinned artifact was updated (version > seenVersion) or added after the section's thread started.
  const hasThread = (project.threads[sectionId]?.length || 0) > 0;
  const hasSeenAny = Object.keys(lastSeen).length > 0;

  for (const artifact of project.pinnedArtifacts) {
    if (!sectionDef.readsArtifactsFrom.includes(artifact.sourceSection)) {
      continue;
    }
    const seenVersion = lastSeen[artifact.id];
    if (seenVersion !== undefined && artifact.version > seenVersion) {
      reasons.push(
        `"${artifact.title}" updated to v${artifact.version}${artifact.changeSummary ? ` (${artifact.changeSummary})` : ''}`
      );
    } else if (seenVersion === undefined && (hasThread || hasSeenAny)) {
      reasons.push(
        `New pinned artifact "${artifact.title}" (v${artifact.version}) added in ${artifact.sourceSection}`
      );
    }
  }

  return {
    isStale: reasons.length > 0,
    reasons,
    lastSeenArtifactVersions: lastSeen,
  };
}

/**
 * Returns a snapshot map of all current pinned artifact IDs -> versions for recording
 * when a user views/interacts with a section.
 */
export function snapshotArtifactVersions(artifacts: PinnedArtifact[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const a of artifacts) {
    map[a.id] = a.version;
  }
  return map;
}
