import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCommandPaletteItems,
  filterCommandPaletteItems,
  isEditableElementTarget,
  matchGlobalShortcut,
} from './keyboardShortcuts';
import { createBlankProject } from './seedData';
import { createSnapshotFromProject } from './versionHistory';

test('isEditableElementTarget identifies form inputs and contentEditable elements', () => {
  assert.equal(isEditableElementTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEditableElementTarget({ tagName: 'textarea' }), true);
  assert.equal(isEditableElementTarget({ tagName: 'SELECT' }), true);
  assert.equal(isEditableElementTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableElementTarget({ tagName: 'DIV', isContentEditable: false }), false);
  assert.equal(isEditableElementTarget(null), false);
});

test('matchGlobalShortcut triggers Ctrl+K and Cmd+K anywhere including inputs', () => {
  const ctrlK = matchGlobalShortcut(
    { key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
    { isEditableTarget: true, hasOpenOverlay: false, hasActiveProject: false }
  );
  assert.deepEqual(ctrlK, { action: 'toggle-command-palette' });

  const cmdK = matchGlobalShortcut(
    { key: 'K', ctrlKey: false, metaKey: true, altKey: false, shiftKey: false },
    { isEditableTarget: false, hasOpenOverlay: true, hasActiveProject: true }
  );
  assert.deepEqual(cmdK, { action: 'toggle-command-palette' });
});

test('matchGlobalShortcut supports Ctrl+Enter send, Alt+1..9 section switching, and Escape', () => {
  const send = matchGlobalShortcut(
    { key: 'Enter', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
    { isEditableTarget: true, hasOpenOverlay: false, hasActiveProject: true }
  );
  assert.deepEqual(send, { action: 'send-message' });

  const jumpFirmware = matchGlobalShortcut(
    { key: '5', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false },
    { isEditableTarget: false, hasOpenOverlay: false, hasActiveProject: true }
  );
  assert.deepEqual(jumpFirmware, { action: 'select-section', sectionIndex: 4 });

  const esc = matchGlobalShortcut(
    { key: 'Escape', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
    { isEditableTarget: true, hasOpenOverlay: true, hasActiveProject: true }
  );
  assert.deepEqual(esc, { action: 'close-overlay' });
});

test('matchGlobalShortcut suppresses plain / and ? while typing in inputs', () => {
  const slashInTextarea = matchGlobalShortcut(
    { key: '/', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
    { isEditableTarget: true, hasOpenOverlay: false, hasActiveProject: true }
  );
  assert.equal(slashInTextarea, null);

  const slashOutside = matchGlobalShortcut(
    { key: '/', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
    { isEditableTarget: false, hasOpenOverlay: false, hasActiveProject: true }
  );
  assert.deepEqual(slashOutside, { action: 'focus-composer' });

  const historyShortcut = matchGlobalShortcut(
    { key: 'H', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true },
    { isEditableTarget: false, hasOpenOverlay: false, hasActiveProject: true }
  );
  assert.deepEqual(historyShortcut, { action: 'toggle-history' });
});

test('matchGlobalShortcut safely ignores synthetic events with undefined or empty key', () => {
  const undefinedKey = matchGlobalShortcut(
    { key: undefined, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
    { isEditableTarget: true, hasOpenOverlay: false, hasActiveProject: true }
  );
  assert.equal(undefinedKey, null);

  const emptyKey = matchGlobalShortcut(
    { key: '', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
    { isEditableTarget: false, hasOpenOverlay: false, hasActiveProject: true }
  );
  assert.equal(emptyKey, null);
});

test('buildCommandPaletteItems & filterCommandPaletteItems rank sections, snapshots, and actions', () => {
  const proj = createBlankProject({
    name: 'Rover Telemetry Node',
    goal: 'Stream IMU & motor currents over CAN',
    targetBoards: 'STM32F405',
    powerSourceAndRails: '4S LiPo to 5V/3.3V',
    sensorsAndActuators: 'BMI088, TJA1051',
    constraints: 'Low latency',
    experienceLevel: 'Advanced',
    toolchain: 'STM32Cube',
  });
  const snap = createSnapshotFromProject(proj, 'context-edit', 'Rev B CAN Pinout Freeze');

  const items = buildCommandPaletteItems({
    projects: [proj],
    activeProject: proj,
    activeSectionId: 'project-brief',
    snapshots: [snap],
    memoryCount: 3,
  });

  const firmwareMatches = filterCommandPaletteItems(items, 'firmware');
  assert.equal(firmwareMatches[0]?.sectionId, 'firmware');

  const snapshotMatches = filterCommandPaletteItems(items, 'Rev B');
  assert.equal(snapshotMatches[0]?.snapshotId, snap.id);

  const historyMatches = filterCommandPaletteItems(items, 'version history');
  assert.equal(historyMatches[0]?.actionId, 'toggle-history');

  const catalogMatches = filterCommandPaletteItems(items, '400 robotics projects');
  assert.equal(catalogMatches[0]?.actionId, 'open-projects-catalog');

  const agentMatches = filterCommandPaletteItems(items, 'ai agent copilot');
  assert.equal(agentMatches[0]?.actionId, 'toggle-agent-copilot');

  const copilotShortcut = matchGlobalShortcut(
    { key: 'A', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true },
    { isEditableTarget: false, hasOpenOverlay: false, hasActiveProject: false }
  );
  assert.deepEqual(copilotShortcut, { action: 'toggle-agent-copilot' });
});
