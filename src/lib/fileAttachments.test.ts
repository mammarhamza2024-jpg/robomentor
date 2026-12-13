import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistoryWithRetainedAttachments,
  buildTextAttachmentPrompt,
  classifyAttachmentType,
  formatFileSize,
  guessPinnedKindFromFilename,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_FILES,
  validateAttachmentBatch,
} from './fileAttachments';
import { ChatMessage } from '../types/workspace';

test('classifies source code, logs, images, and PDFs properly', () => {
  assert.equal(classifyAttachmentType('main.cpp', 'text/plain'), 'text');
  assert.equal(classifyAttachmentType('platformio.ini', ''), 'text');
  assert.equal(classifyAttachmentType('schematic.kicad_sch', ''), 'text');
  assert.equal(classifyAttachmentType('board_layout.png', 'image/png'), 'binary');
  assert.equal(classifyAttachmentType('datasheet.pdf', 'application/pdf'), 'binary');
  assert.equal(classifyAttachmentType('firmware.bin', 'application/octet-stream'), 'unsupported');
});

test('validates max file count, max byte size, and unsupported types', () => {
  const result = validateAttachmentBatch(2, [
    { name: 'driver.c', size: 1024, type: 'text/x-c' },
    { name: 'huge.pdf', size: MAX_ATTACHMENT_BYTES + 10, type: 'application/pdf' },
    { name: 'wire.jpg', size: 2048, type: 'image/jpeg' },
    { name: 'extra.txt', size: 512, type: 'text/plain' },
  ]);

  assert.deepEqual(result.acceptedIndices, [0, 2]);
  assert.equal(result.errors.length, 2);
  assert.match(result.errors[0], /Exceeds/);
  assert.match(result.errors[1], new RegExp(`Maximum ${MAX_ATTACHMENT_FILES}`));
});

test('formats file size and builds bounded text attachment prompt', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');

  const block = buildTextAttachmentPrompt({
    id: 'att-1',
    name: 'config.h',
    mimeType: 'text/x-c',
    sizeBytes: 128,
    kind: 'text',
    content: '#define BAUD_RATE 115200',
  });
  assert.match(block, /ATTACHED FILE: config\.h/);
  assert.match(block, /#define BAUD_RATE 115200/);
});

test('guesses pinned artifact kind cleanly from uploaded filename', () => {
  assert.equal(guessPinnedKindFromFilename('robot.kicad_pcb'), 'kicad_pcb');
  assert.equal(guessPinnedKindFromFilename('main.kicad_sch'), 'kicad_sch');
  assert.equal(guessPinnedKindFromFilename('motor_ctrl.cpp'), 'firmware');
  assert.equal(guessPinnedKindFromFilename('parts.csv'), 'bom');
  assert.equal(guessPinnedKindFromFilename('notes.md'), 'notes');
});

test('retains uploaded file contents across follow-up turns in history', () => {
  const thread: ChatMessage[] = [
    {
      id: 'u1',
      role: 'user',
      timestamp: '2026-12-01T10:00:00Z',
      content: 'Analyze this firmware file.',
      attachments: [
        {
          id: 'att-fw-1',
          name: 'motor_ctrl.c',
          mimeType: 'text/x-c',
          sizeBytes: 120,
          kind: 'text',
        },
      ],
    },
    {
      id: 'm1',
      role: 'model',
      timestamp: '2026-12-01T10:00:05Z',
      content: 'Found blocking delay in loop.',
    },
    {
      id: 'u2',
      role: 'user',
      timestamp: '2026-12-01T10:01:00Z',
      content: 'Fix the watchdog bug in that file you reviewed earlier.',
    },
  ];

  const history = buildHistoryWithRetainedAttachments(thread, [], {
    'att-fw-1': { kind: 'text', content: 'void loop() { delay(500); }' },
  });

  assert.equal(history.length, 3);
  assert.equal(history[0].attachments?.length, 1);
  assert.equal(history[0].attachments?.[0].name, 'motor_ctrl.c');
  assert.match(history[0].attachments?.[0].content || '', /delay\(500\)/);
  assert.equal(history[2].attachments, undefined);
});
