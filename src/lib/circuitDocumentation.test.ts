import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCircuitDocumentation,
  formatCircuitDocumentationMarkdown,
} from './circuitDocumentation';
import { VIRTUAL_LAB_PRESETS } from './virtualLabLibrary';

test('buildCircuitDocumentation produces complete specs, component list, pin mapping, netlist, power budget, and assembly steps', () => {
  const obstaclePreset = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'obstacle-robot')!;
  const doc = buildCircuitDocumentation(obstaclePreset.state, undefined, {
    name: 'Obstacle Avoiding Rover',
  });

  assert.equal(doc.specs.projectName, 'Obstacle Avoiding Rover');
  assert.equal(doc.specs.componentCount, obstaclePreset.state.components.length);
  assert.equal(doc.specs.wireCount, obstaclePreset.state.wires.length);
  assert.equal(doc.specs.errorCount, 0);
  assert.equal(doc.specs.validationStatus, 'warnings');
  assert.ok(doc.specs.protocolsDetected.includes('I2C'));

  const ledPreset = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'led-blinking')!;
  const ledDoc = buildCircuitDocumentation(ledPreset.state, undefined, {
    name: 'LED Blinker',
  });
  assert.equal(ledDoc.specs.validationStatus, 'verified');
  assert.equal(doc.components.length, obstaclePreset.state.components.length);
  assert.equal(doc.netlist.length, obstaclePreset.state.wires.length);
  assert.ok(doc.pinMapping.some((row) => row.isWired && row.connectedTo.length > 0));
  assert.ok(doc.power.estimatedCurrentMa > 0);
  assert.ok(doc.assemblySteps.length > 0);

  const md = formatCircuitDocumentationMarkdown(doc);
  assert.ok(md.includes('## 1. Component List'));
  assert.ok(md.includes('## 2. Pin-to-Pin Wiring Table'));
  assert.ok(md.includes('## 4. Power Requirements'));
  assert.ok(md.includes('## 5. Step-by-Step Assembly Instructions'));
});

test('buildCircuitDocumentation flags unverified custom-module ratings honestly without fabricating specs', () => {
  const doc = buildCircuitDocumentation({
    presetId: 'custom-check',
    components: [
      { id: 'u1', type: 'arduino-uno', label: 'UNO', x: 80, y: 100 },
      { id: 'c1', type: 'custom-module', label: 'Mystery Sensor', x: 300, y: 100 },
    ],
    wires: [],
    code: '',
  });

  const customEntry = doc.components.find((c) => c.componentId === 'c1');
  assert.ok(customEntry);
  assert.equal(customEntry.verifiedSpecs, false);
  assert.ok(customEntry.notes.toLowerCase().includes('unverified'));
});
