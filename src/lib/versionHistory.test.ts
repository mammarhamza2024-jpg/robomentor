import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySnapshotRevert,
  computeSnapshotDiff,
  createSnapshotFromProject,
  prependSnapshot,
} from './versionHistory';
import { createBlankProject } from './seedData';
import { PinnedArtifact, Project } from '../types/workspace';

function buildFixtureProject(): Project {
  const base = createBlankProject({
    name: 'Rover Telemetry Node',
    goal: 'Stream IMU and battery telemetry over CAN bus',
    targetBoards: 'STM32G431CB',
    powerSourceAndRails: '24V -> 5V buck -> 3.3V LDO',
    sensorsAndActuators: 'BMI088 IMU, MCP2562 CAN transceiver',
    constraints: '4-layer PCB, 50x35 mm',
    experienceLevel: 'Intermediate',
    toolchain: 'STM32CubeIDE',
  });
  return {
    ...base,
    pinnedArtifacts: [
      {
        id: 'pin-1',
        title: 'CAN Pin Map',
        sourceSection: 'circuit-design',
        kind: 'pin-map',
        content: 'PA11 = CAN_RX, PA12 = CAN_TX',
        version: 1,
        updatedAt: '2026-11-01T10:00:00.000Z',
      },
    ],
  };
}

test('createSnapshotFromProject captures deep clone of context and pinned artifacts', () => {
  const proj = buildFixtureProject();
  const snap = createSnapshotFromProject(proj, 'initial', 'Initial rover baseline');

  // Mutate original project after snapshot
  proj.context.name = 'Mutated Name';
  proj.pinnedArtifacts[0].content = 'Mutated content';

  assert.equal(snap.trigger, 'initial');
  assert.equal(snap.label, 'Initial rover baseline');
  assert.equal(snap.context.name, 'Rover Telemetry Node');
  assert.equal(snap.pinnedArtifacts[0].content, 'PA11 = CAN_RX, PA12 = CAN_TX');
});

test('computeSnapshotDiff identifies context changes, modified pins, restored pins, and removed pins', () => {
  const proj = buildFixtureProject();
  const snap = createSnapshotFromProject(proj, 'initial', 'Baseline');

  const edited: Project = {
    ...proj,
    context: {
      ...proj.context,
      targetBoards: 'ESP32-S3-WROOM-1',
      toolchain: 'PlatformIO',
    },
    pinnedArtifacts: [
      {
        ...proj.pinnedArtifacts[0],
        content: 'GPIO4 = CAN_RX, GPIO5 = CAN_TX',
        version: 2,
      },
      {
        id: 'pin-2',
        title: 'power.kicad_pcb',
        sourceSection: 'pcb-manufacturing',
        kind: 'kicad_pcb',
        content: '(kicad_pcb (version 20240108))',
        version: 1,
        updatedAt: '2026-11-02T10:00:00.000Z',
      },
    ],
  };

  const diff = computeSnapshotDiff(edited, snap);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.contextChanges.length, 2);
  assert.deepEqual(
    diff.contextChanges.map((c) => c.field),
    ['targetBoards', 'toolchain']
  );
  assert.equal(diff.modifiedPins.length, 1);
  assert.equal(diff.modifiedPins[0].id, 'pin-1');
  assert.equal(diff.removedPins.length, 1);
  assert.equal(diff.removedPins[0].id, 'pin-2');
  assert.equal(diff.restoredPins.length, 0);
});

test('applySnapshotRevert creates safety snapshot, reverts context, increments version on existing pins, and deletes newer pins', () => {
  const initialProj = buildFixtureProject();
  const initialSnap = createSnapshotFromProject(
    initialProj,
    'initial',
    'Initial STM32 Baseline',
    '2026-11-01T10:00:00.000Z'
  );

  const extraPin: PinnedArtifact = {
    id: 'pin-new',
    title: 'Extra BOM',
    sourceSection: 'components-bom',
    kind: 'bom',
    content: '| Ref | Part |\n| U1 | ESP32-S3 |',
    version: 1,
    updatedAt: '2026-11-02T12:00:00.000Z',
  };

  const modifiedProj: Project = {
    ...initialProj,
    snapshots: prependSnapshot([], initialSnap),
    context: {
      ...initialProj.context,
      targetBoards: 'ESP32-S3',
      powerSourceAndRails: 'USB-C 5V -> 3.3V',
    },
    pinnedArtifacts: [
      {
        ...initialProj.pinnedArtifacts[0],
        content: 'GPIO10 = CAN_RX, GPIO11 = CAN_TX',
        version: 3,
      },
      extraPin,
    ],
  };

  const plan = applySnapshotRevert(modifiedProj, initialSnap, '2026-11-03T09:00:00.000Z');

  assert.equal(plan.updatedProject.context.targetBoards, 'STM32G431CB');
  assert.equal(plan.updatedProject.context.powerSourceAndRails, '24V -> 5V buck -> 3.3V LDO');
  assert.equal(plan.updatedProject.pinnedArtifacts.length, 1);
  assert.equal(plan.updatedProject.pinnedArtifacts[0].content, 'PA11 = CAN_RX, PA12 = CAN_TX');
  // Monotonically incremented version for Firestore update rule compliance
  assert.equal(plan.updatedProject.pinnedArtifacts[0].version, 4);
  assert.equal(plan.upsertArtifacts.length, 1);
  assert.equal(plan.upsertArtifacts[0].isCreate, false);
  assert.deepEqual(plan.deleteArtifactIds, ['pin-new']);
  assert.equal(plan.safetySnapshot.trigger, 'revert');
  assert.equal(plan.safetySnapshot.context.targetBoards, 'ESP32-S3');
  assert.equal(plan.updatedProject.snapshots?.length, 2);
});

test('applySnapshotRevert recreates deleted pinned artifacts with isCreate=true', () => {
  const proj = buildFixtureProject();
  const snap = createSnapshotFromProject(proj, 'pin-create', 'With CAN Pin Map');
  const clearedProj: Project = {
    ...proj,
    pinnedArtifacts: [],
  };

  const plan = applySnapshotRevert(clearedProj, snap, '2026-11-04T09:00:00.000Z');
  assert.equal(plan.updatedProject.pinnedArtifacts.length, 1);
  assert.equal(plan.upsertArtifacts.length, 1);
  assert.equal(plan.upsertArtifacts[0].isCreate, true);
  assert.equal(plan.upsertArtifacts[0].artifact.id, 'pin-1');
  assert.deepEqual(plan.deleteArtifactIds, []);
});
