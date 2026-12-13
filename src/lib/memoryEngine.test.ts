import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMemoryPromptLayer,
  mergeOrUpsertMemory,
  rankRelevantMemories,
  sanitizeMemoryDraft,
} from './memoryEngine';

function makeTestMemories(projectId: string) {
  return [
    sanitizeMemoryDraft({
      id: 'mem-pref-1',
      projectId: '',
      category: 'preference',
      title: 'Non-blocking firmware & MOSFET gate pull-downs',
      content:
        'Always write non-blocking state-machine firmware (millis()/timers) and include 10 kOhm gate pull-downs.',
      confidence: 'explicit',
      sourceSection: 'global',
      useCount: 2,
    }),
    sanitizeMemoryDraft({
      id: 'mem-pin-1',
      projectId,
      category: 'pinout',
      title: 'ESP32-S3 Wi-Fi safe ADC guard',
      content: 'Use ADC1 rather than ADC2 while Wi-Fi is active.',
      confidence: 'explicit',
      sourceSection: 'system-architecture',
      useCount: 1,
    }),
  ];
}

test('rankRelevantMemories prioritizes current project, matching section, and query overlap', () => {
  const base = makeTestMemories('proj-a');
  const otherProj = sanitizeMemoryDraft({
    id: 'mem-other',
    projectId: 'proj-b',
    category: 'hardware-decision',
    title: 'CAN bus transceiver',
    content: 'Use SN65HVD230 for 3.3V CAN',
    sourceSection: 'circuit-design',
  });
  const localDebug = sanitizeMemoryDraft({
    id: 'mem-debug',
    projectId: 'proj-a',
    category: 'lesson-learned',
    title: 'I2C bus lockup on brownout',
    content: 'Toggle SCL 9 cycles on startup when SHT31 holds SDA low after brownout.',
    confidence: 'explicit',
    sourceSection: 'debugging',
  });

  const ranked = rankRelevantMemories(
    [...base, otherProj, localDebug],
    'proj-a',
    'debugging',
    'SHT31 I2C SDA lockup'
  );

  assert.equal(ranked.some((m) => m.id === 'mem-other'), false);
  assert.equal(ranked[0].id, 'mem-debug');
});

test('mergeOrUpsertMemory deduplicates by normalized title within same project scope', () => {
  const initial = makeTestMemories('proj-a');
  const duplicate = sanitizeMemoryDraft({
    projectId: '',
    category: 'preference',
    title: '  Non-blocking firmware & MOSFET gate pull-downs  ',
    content: 'Updated: also prefer hardware watchdog timers.',
    confidence: 'inferred',
    sourceSection: 'firmware',
  });

  const res = mergeOrUpsertMemory(initial, duplicate);
  assert.equal(res.isCreate, false);
  assert.equal(res.memories.length, initial.length);
  assert.equal(res.saved.id, 'mem-pref-1');
  assert.equal(res.saved.confidence, 'explicit');
  assert.ok(res.saved.content.includes('hardware watchdog'));
});

test('formatMemoryPromptLayer includes ranked memories and handles empty bank gracefully', () => {
  const emptyText = formatMemoryPromptLayer([], 'proj-a', 'firmware');
  assert.ok(emptyText.includes('LAYER 2.5'));
  assert.ok(emptyText.includes('save_engineering_memory'));

  const populated = formatMemoryPromptLayer(
    makeTestMemories('proj-a'),
    'proj-a',
    'circuit-design',
    'MOSFET'
  );
  assert.ok(populated.includes('mem-pref-1'));
  assert.ok(populated.includes('Non-blocking firmware'));
});
