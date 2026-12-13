import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSectionStaleInfo } from './staleTracker';
import { createBlankProject } from './seedData';

test('marks dependent section stale when upstream pinned artifact version increments', () => {
  const project = createBlankProject({
    name: 'Test Robot',
    goal: 'Validate stale tracker',
    targetBoards: 'ESP32-S3 DevKitC',
    powerSourceAndRails: '5V -> 3.3V',
    sensorsAndActuators: 'Relay',
    constraints: 'None',
    experienceLevel: 'Intermediate',
    toolchain: 'PlatformIO',
  });
  project.pinnedArtifacts = [
    {
      id: 'pin-arch-v1',
      title: 'System Pin Map',
      sourceSection: 'system-architecture',
      kind: 'architecture',
      content: 'GPIO12: Relay',
      version: 1,
      updatedAt: '2026-11-28T00:00:00Z',
    },
  ];
  project.sectionSeenVersions['circuit-design'] = { 'pin-arch-v1': 1 };

  const initial = computeSectionStaleInfo(project, 'circuit-design');
  assert.equal(initial.isStale, false);

  project.pinnedArtifacts[0] = {
    ...project.pinnedArtifacts[0],
    version: 2,
    changeSummary: 'Moved relay to GPIO14',
  };

  const afterUpdate = computeSectionStaleInfo(project, 'circuit-design');
  assert.equal(afterUpdate.isStale, true);
  assert.equal(afterUpdate.reasons.length, 1);
  assert.match(afterUpdate.reasons[0], /updated to v2/);
  assert.match(afterUpdate.reasons[0], /Moved relay to GPIO14/);

  const briefStale = computeSectionStaleInfo(project, 'project-brief');
  assert.equal(briefStale.isStale, false);
});
