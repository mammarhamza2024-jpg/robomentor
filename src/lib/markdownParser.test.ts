import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractExportableCodeBlocks,
  parseMarkdownSegments,
} from './markdownParser';

test('parses tscircuit, mermaid, code, and markdown segments in order', () => {
  const md = [
    'Summary sentence.',
    '',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '```tscircuit',
    "export default () => (<board width='20mm' height='20mm' />)",
    '```',
    '',
    '```cpp',
    'int main() { return 0; }',
    '```',
  ].join('\n');

  const segments = parseMarkdownSegments(md, { isStreaming: false, idPrefix: 't1' });
  assert.equal(segments.length, 4);
  assert.equal(segments[0].type, 'markdown');
  assert.equal(segments[1].type, 'mermaid');
  assert.equal(segments[2].type, 'tscircuit');
  assert.equal(segments[3].type, 'code');
  if (segments[3].type === 'code') {
    assert.equal(segments[3].language, 'cpp');
  }
});

test('keeps unclosed fences as pending-fence during streaming', () => {
  const partial = [
    'Building circuit...',
    '',
    '```tscircuit',
    "export default () => (<board width='30mm'",
  ].join('\n');

  const streamingSegs = parseMarkdownSegments(partial, { isStreaming: true });
  assert.equal(streamingSegs.length, 2);
  assert.equal(streamingSegs[1].type, 'pending-fence');
  if (streamingSegs[1].type === 'pending-fence') {
    assert.equal(streamingSegs[1].language, 'tscircuit');
  }
});

test('extracts WARNING, DANGER, and NOTE blockquote callouts', () => {
  const md = [
    'Before text.',
    '',
    '> [!DANGER]',
    '> Never short a LiPo pack.',
    '> Always fuse the positive lead.',
    '',
    '> [!NOTE] Check datasheet section 6.2.',
    '',
    'After text.',
  ].join('\n');

  const segments = parseMarkdownSegments(md);
  assert.equal(segments.length, 4);
  assert.equal(segments[1].type, 'callout');
  if (segments[1].type === 'callout') {
    assert.equal(segments[1].variant, 'DANGER');
    assert.match(segments[1].body, /Never short a LiPo pack/);
    assert.match(segments[1].body, /Always fuse/);
  }
  assert.equal(segments[2].type, 'callout');
  if (segments[2].type === 'callout') {
    assert.equal(segments[2].variant, 'NOTE');
    assert.equal(segments[2].body, 'Check datasheet section 6.2.');
  }
});

test('extracts tscircuit and firmware files for zip export', () => {
  const extracted = extractExportableCodeBlocks([
    {
      sectionId: 'circuit-design',
      content: "```tscircuit\nexport default () => <board width='10mm' height='10mm' />\n```",
    },
    {
      sectionId: 'firmware',
      content: "```cpp\nvoid setup() {}\n```\n\n```ini\n[env:esp32s3]\nboard = esp32-s3-devkitc-1\n```",
    },
  ]);

  assert.equal(extracted.tscircuitFiles.length, 1);
  assert.equal(extracted.tscircuitFiles[0].filename, 'circuits/circuit-design-1.tsx');
  assert.equal(extracted.firmwareFiles.length, 2);
  assert.equal(extracted.firmwareFiles[0].filename, 'firmware/firmware-1.cpp');
  assert.equal(extracted.firmwareFiles[1].filename, 'firmware/platformio-2.ini');
});
