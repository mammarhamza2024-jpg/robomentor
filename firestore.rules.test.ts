import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BLUEPRINT_LIMITS,
  clampSeenArtifactVersions,
  ID_PATTERN,
  sanitizeFirestoreId,
  sanitizeProjectContext,
  sanitizeUserPreferences,
  validateMemoryInput,
  validateProjectContextInput,
} from './src/lib/blueprintValidation';

const rulesSource = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
) as {
  entities: Record<string, { properties: Record<string, { maxLength?: number }> }>;
  firestore: Record<string, unknown>;
};

test('firestore.rules covers every collection path defined in firebase-blueprint.json', () => {
  assert.ok(rulesSource.includes('match /users/{userId}/private/info'));
  assert.ok(rulesSource.includes('match /users/{userId}/memories/{memoryId}'));
  assert.ok(rulesSource.includes('match /users/{userId}/projects/{projectId}'));
  assert.ok(rulesSource.includes('match /artifacts/{artifactId}'));
  assert.ok(rulesSource.includes('match /sections/{sectionId}'));
  assert.ok(rulesSource.includes('match /messages/{messageId}'));
  assert.ok(rulesSource.includes('match /snapshots/{snapshotId}'));
  assert.ok(rulesSource.includes('match /bomItems/{bomId}'));
  assert.ok(rulesSource.includes('match /users/{userId}/customComponents/{componentId}'));
  assert.ok(rulesSource.includes('match /users/{userId}/inventory/{inventoryId}'));
  assert.ok(rulesSource.includes('match /users/{userId}/allocations/{allocationId}'));
  assert.ok(rulesSource.includes('match /users/{userId}/inventoryEvents/{eventId}'));
  assert.equal(Object.keys(blueprint.firestore).length, 12);
});

test('firestore.rules enforces Eight Pillars: default deny, verified email, ID regex, strict keys, and owner-scoped list', () => {
  assert.ok(rulesSource.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
  assert.ok(rulesSource.includes('request.auth.token.email_verified == true'));
  assert.ok(rulesSource.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
  assert.ok(rulesSource.includes('data.keys().hasAll('));
  assert.ok(rulesSource.includes('data.keys().hasOnly('));
  assert.ok(rulesSource.includes('affectedKeys().hasOnly('));
  assert.ok(rulesSource.includes('allow list: if isVerifiedOwner(userId)\n        && existing().ownerId == request.auth.uid;'));
  assert.ok(rulesSource.includes('allow list: if false;'));
  assert.ok(rulesSource.includes('isValidInventoryItem(incoming(), userId)'));
  assert.ok(rulesSource.includes('isValidProjectBomItem(incoming(), userId, projectId)'));
  assert.ok(rulesSource.includes('isValidInventoryAllocation(incoming(), userId)'));
  assert.ok(rulesSource.includes('isValidInventoryEvent(incoming(), userId)'));
});

test('blueprint limits stay synchronized between firebase-blueprint.json and blueprintValidation.ts', () => {
  const projProps = blueprint.entities.EngineeringProject.properties;
  assert.equal(BLUEPRINT_LIMITS.projectNameMax, projProps.name.maxLength);
  assert.equal(BLUEPRINT_LIMITS.projectGoalMax, projProps.goal.maxLength);
  assert.equal(BLUEPRINT_LIMITS.targetBoardsMax, projProps.targetBoards.maxLength);
  assert.equal(BLUEPRINT_LIMITS.toolchainMax, projProps.toolchain.maxLength);

  const artProps = blueprint.entities.PinnedArtifact.properties;
  assert.equal(BLUEPRINT_LIMITS.artifactTitleMax, artProps.title.maxLength);
  assert.equal(BLUEPRINT_LIMITS.artifactContentMax, artProps.content.maxLength);

  const memProps = blueprint.entities.UserMemory.properties;
  assert.equal(BLUEPRINT_LIMITS.memoryTitleMax, memProps.title.maxLength);
  assert.equal(BLUEPRINT_LIMITS.memoryContentMax, memProps.content.maxLength);

  const snapProps = blueprint.entities.ProjectSnapshot.properties;
  assert.equal(BLUEPRINT_LIMITS.snapshotLabelMax, snapProps.label.maxLength);

  const privProps = blueprint.entities.UserPrivateInfo.properties;
  assert.equal(BLUEPRINT_LIMITS.preferredBoardsMax, privProps.preferredBoards.maxLength);
  assert.equal(BLUEPRINT_LIMITS.preferredToolchainMax, privProps.preferredToolchain.maxLength);
  assert.equal(BLUEPRINT_LIMITS.primaryFocusMax, privProps.primaryFocus.maxLength);

  const invProps = blueprint.entities.InventoryItem.properties;
  assert.equal(BLUEPRINT_LIMITS.inventoryKeyMax, invProps.componentKey.maxLength);
  assert.equal(BLUEPRINT_LIMITS.inventoryNotesMax, invProps.notes.maxLength);
  assert.equal(BLUEPRINT_LIMITS.inventoryLabTypeMax, invProps.virtualLabType.maxLength);

  const evtProps = blueprint.entities.InventoryEvent.properties;
  assert.equal(BLUEPRINT_LIMITS.supplierMax, evtProps.supplier.maxLength);
  assert.equal(BLUEPRINT_LIMITS.eventNoteMax, evtProps.note.maxLength);
});

test('Dirty Dozen payload guards reject oversized, empty, or malformed IDs and inputs', () => {
  assert.ok(
    validateMemoryInput({
      title: ' ',
      content: 'Valid details',
      category: 'preference',
    })?.includes('required')
  );
  assert.ok(
    validateMemoryInput({
      title: 'M'.repeat(BLUEPRINT_LIMITS.memoryTitleMax + 1),
      content: 'Valid details',
      category: 'preference',
    })?.includes('140 characters')
  );
  // Empty required fields
  assert.equal(
    validateProjectContextInput({
      name: '   ',
      goal: 'Valid goal',
      targetBoards: 'ESP32',
      powerSourceAndRails: '5V',
      sensorsAndActuators: 'SHT31',
      constraints: 'None',
      experienceLevel: 'Intermediate',
      toolchain: 'PlatformIO',
    }),
    'Project name and goal are required.'
  );

  // Value poisoning: oversized project name
  assert.ok(
    validateProjectContextInput({
      name: 'X'.repeat(BLUEPRINT_LIMITS.projectNameMax + 1),
      goal: 'Valid goal',
      targetBoards: 'ESP32',
      powerSourceAndRails: '5V',
      sensorsAndActuators: 'SHT31',
      constraints: 'None',
      experienceLevel: 'Intermediate',
      toolchain: 'PlatformIO',
    })?.includes('140 characters')
  );

  // ID poisoning sanitization
  const safeId = sanitizeFirestoreId('bad/id$with spaces!@#');
  assert.equal(ID_PATTERN.test(safeId), true);
  assert.ok(safeId.length <= BLUEPRINT_LIMITS.uidMax);

  // Oversized context sanitization clamps safely
  const clamped = sanitizeProjectContext({
    name: 'A'.repeat(500),
    goal: 'B'.repeat(3000),
    targetBoards: 'C'.repeat(800),
    powerSourceAndRails: 'D'.repeat(800),
    sensorsAndActuators: 'E'.repeat(1200),
    constraints: 'F'.repeat(1200),
    experienceLevel: 'Intermediate',
    toolchain: 'G'.repeat(500),
  });
  assert.equal(clamped.name.length, BLUEPRINT_LIMITS.projectNameMax);
  assert.equal(clamped.goal.length, BLUEPRINT_LIMITS.projectGoalMax);
  assert.equal(clamped.targetBoards.length, BLUEPRINT_LIMITS.targetBoardsMax);

  // Map size guard on seenArtifactVersions
  const hugeMap: Record<string, number> = {};
  for (let i = 0; i < 150; i++) hugeMap[`pin-${i}`] = 1;
  hugeMap['invalid/key'] = 2;
  const clampedMap = clampSeenArtifactVersions(hugeMap);
  assert.equal(Object.keys(clampedMap).length, BLUEPRINT_LIMITS.seenVersionsMaxKeys);
  assert.equal(clampedMap['invalid/key'], undefined);

  // UserPreferences sanitization clamps strings and validates difficulty enum
  const cleanPrefs = sanitizeUserPreferences({
    defaultDifficulty: 'InvalidLevel' as never,
    preferredBoards: 'B'.repeat(500),
    preferredToolchain: 'T'.repeat(300),
    primaryFocus: 'F'.repeat(300),
    onboardingCompleted: true,
  });
  assert.equal(cleanPrefs.defaultDifficulty, 'Intermediate');
  assert.equal(cleanPrefs.preferredBoards.length, BLUEPRINT_LIMITS.preferredBoardsMax);
  assert.equal(cleanPrefs.preferredToolchain.length, BLUEPRINT_LIMITS.preferredToolchainMax);
  assert.equal(cleanPrefs.primaryFocus.length, BLUEPRINT_LIMITS.primaryFocusMax);
  assert.equal(cleanPrefs.onboardingCompleted, true);
});
