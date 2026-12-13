import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  COMPONENT_DEF_MAP,
  COMPONENT_LIBRARY,
  getPlacedComponentDef,
  PlacedComponent,
  resolvePinMetadata,
  VIRTUAL_LAB_PRESETS,
} from '../virtualLabLibrary';
import { buildComponentModel3D, getComponentWorldSize } from './componentModels';
import { createSharedCircuitMaterials } from './materials';
import { buildWire3D } from './wireBuilder';

test('All 33 component types build detailed 3D CAD models with aligned pin anchors and rich pin metadata', () => {
  const shared = createSharedCircuitMaterials();
  try {
    assert.ok(COMPONENT_LIBRARY.length >= 30, 'Expected full component library');

    for (const def of COMPONENT_LIBRARY) {
      const placed = {
        id: `test-${def.type}`,
        type: def.type,
        label: def.name,
        x: 240,
        y: 160,
      };
      const model = buildComponentModel3D(placed, shared);

      assert.ok(model.group.children.length > 0, `${def.type} should contain 3D geometry children`);
      assert.equal(
        model.pinAnchors.size,
        def.pins.length,
        `${def.type} pinAnchors (${model.pinAnchors.size}) must match pins (${def.pins.length})`
      );

      for (const pin of def.pins) {
        const anchor = model.pinAnchors.get(pin.id);
        assert.ok(anchor, `${def.type} missing 3D anchor for pin ${pin.id}`);
        assert.ok(Number.isFinite(anchor.localPos.x), `${def.type}:${pin.id} localPos.x finite`);
        assert.ok(Number.isFinite(anchor.localPos.y), `${def.type}:${pin.id} localPos.y finite`);
        assert.ok(Number.isFinite(anchor.localPos.z), `${def.type}:${pin.id} localPos.z finite`);
        assert.ok(anchor.labelSprite instanceof THREE.Sprite, `${def.type}:${pin.id} needs labelSprite`);
        assert.ok(anchor.leaderLine instanceof THREE.Line, `${def.type}:${pin.id} needs leaderLine`);
        assert.equal(anchor.hitMesh.userData.pinId, pin.id);

        const meta = resolvePinMetadata(def.type, pin);
        assert.ok(meta.pinName.length > 0, `${def.type}:${pin.id} pinName required`);
        assert.ok(meta.pinNumber.length > 0, `${def.type}:${pin.id} pinNumber required`);
        assert.ok(meta.pinType.length > 0, `${def.type}:${pin.id} pinType required`);
        assert.ok(meta.voltageText.length > 0, `${def.type}:${pin.id} voltageText required`);
        assert.ok(meta.functions.length > 0, `${def.type}:${pin.id} functions required`);
      }

      model.dispose();
    }
  } finally {
    shared.dispose();
  }
});

test('Arduino UNO R3 and ESP32 expose complete real-world pinouts including AREF, RESET, SDA, SCL, RX, TX, EN, 3V3, VIN', () => {
  const unoPins = COMPONENT_DEF_MAP['arduino-uno'].pins.map((p) => p.id);
  for (let d = 0; d <= 13; d++) {
    assert.ok(unoPins.includes(`D${d}`), `Arduino UNO missing D${d}`);
  }
  for (let a = 0; a <= 5; a++) {
    assert.ok(unoPins.includes(`A${a}`), `Arduino UNO missing A${a}`);
  }
  for (const required of ['5V', '3V3', 'GND1', 'GND2', 'VIN', 'RESET', 'AREF', 'SDA', 'SCL']) {
    assert.ok(unoPins.includes(required), `Arduino UNO missing ${required}`);
  }

  const espDef = COMPONENT_DEF_MAP['esp32-devkit'];
  const espPins = espDef.pins.map((p) => p.id);
  const espLabels = espDef.pins.map((p) => p.label);
  for (const required of ['3V3', 'VIN', 'GND', 'EN', 'GPIO1', 'GPIO3', 'GPIO21', 'GPIO22']) {
    assert.ok(espPins.includes(required), `ESP32 missing ${required}`);
  }
  assert.ok(espLabels.some((l) => l.includes('TX0')), 'ESP32 missing TX0 label');
  assert.ok(espLabels.some((l) => l.includes('RX0')), 'ESP32 missing RX0 label');
  assert.ok(espLabels.some((l) => l.includes('SDA')), 'ESP32 missing SDA label');
  assert.ok(espLabels.some((l) => l.includes('SCL')), 'ESP32 missing SCL label');
});

test('Zoom-aware pin label LOD, Pin Labels On/Off, and hoveredPin highlighting work cleanly', () => {
  const shared = createSharedCircuitMaterials();
  try {
    const model = buildComponentModel3D(
      { id: 'uno-lod', type: 'arduino-uno', label: 'UNO', x: 200, y: 120 },
      shared
    );

    model.setVisualState({
      selected: false,
      fault: false,
      dimmed: false,
      focused: false,
      showPinLabels: true,
      highlightedPins: new Set(),
      cameraDistance: 10,
    });
    const d5Close = model.pinAnchors.get('D5')!;
    assert.equal(d5Close.labelSprite.visible, true);
    const closeWidth = d5Close.labelSprite.scale.x;

    model.updateCameraLOD(18, true);
    assert.ok(d5Close.labelSprite.scale.x > closeWidth, 'Label scale adapts cleanly with camera distance');

    // Turning Pin Labels Off hides unselected pins, while hoveredPin stays highlighted and visible
    model.setVisualState({
      selected: false,
      fault: false,
      dimmed: false,
      focused: false,
      showPinLabels: false,
      highlightedPins: new Set(),
      hoveredPinId: 'AREF',
      cameraDistance: 14,
    });
    assert.equal(model.pinAnchors.get('D5')!.labelSprite.visible, false);
    assert.equal(model.pinAnchors.get('AREF')!.labelSprite.visible, true);

    model.dispose();
  } finally {
    shared.dispose();
  }
});

test('Presets resolve valid 3D wire paths anchored to physical component sockets', () => {
  const shared = createSharedCircuitMaterials();
  try {
    for (const preset of VIRTUAL_LAB_PRESETS) {
      const models = new Map<string, ReturnType<typeof buildComponentModel3D>>();
      for (const comp of preset.state.components) {
        models.set(comp.id, buildComponentModel3D(comp, shared));
      }

      for (let i = 0; i < preset.state.wires.length; i++) {
        const w = preset.state.wires[i];
        const mA = models.get(w.fromComponentId);
        const mB = models.get(w.toComponentId);
        assert.ok(mA && mB, `${preset.id}:${w.id} endpoints exist`);
        const aA = mA.pinAnchors.get(w.fromPinId);
        const aB = mB.pinAnchors.get(w.toPinId);
        assert.ok(aA && aB, `${preset.id}:${w.id} pin anchors exist`);

        const startWorld = aA.localPos.clone().add(mA.group.position);
        const endWorld = aB.localPos.clone().add(mB.group.position);
        const wireVisual = buildWire3D({
          wireId: w.id,
          fromComponentId: w.fromComponentId,
          toComponentId: w.toComponentId,
          startWorld,
          endWorld,
          color: w.color,
          isSelected: false,
          isFault: false,
          isDimmed: false,
          isHighlighted: false,
          drawProgress: 1,
          dupontBootMaterial: shared.dupontBoot,
          archIndex: i,
        });
        assert.ok(wireVisual.group.children.length >= 3, `${w.id} should include cable + DuPont boots`);
        wireVisual.dispose();
      }

      for (const m of models.values()) m.dispose();
    }
  } finally {
    shared.dispose();
  }
});

test('custom-module builds parametric 3D breakout model with dynamic pinAnchors and metadata', () => {
  const shared = createSharedCircuitMaterials();
  try {
    const customComp: PlacedComponent = {
      id: 'custom-bme',
      type: 'custom-module',
      label: 'BME280 Breakout',
      x: 200,
      y: 120,
      customSpec: {
        modelNumber: 'BME280',
        category: 'sensor',
        operatingVoltage: 3.3,
        maxCurrentMa: 5,
        packageStyle: 'breakout',
        pins: [
          { id: 'VCC', label: 'VCC', role: 'power', voltage: 3.3 },
          { id: 'GND', label: 'GND', role: 'gnd', voltage: 0 },
          { id: 'SCL', label: 'SCL', role: 'i2c', voltage: 3.3 },
          { id: 'SDA', label: 'SDA', role: 'i2c', voltage: 3.3 },
        ],
      },
    };
    const model = buildComponentModel3D(customComp, shared);
    assert.ok(model.group.children.length > 0);
    assert.equal(model.pinAnchors.size, 4);
    const def = getPlacedComponentDef(customComp);
    for (const pin of def.pins) {
      const anchor = model.pinAnchors.get(pin.id);
      assert.ok(anchor, `Missing 3D anchor for custom pin ${pin.id}`);
      const meta = resolvePinMetadata('custom-module', pin, customComp);
      assert.equal(meta.pinName, pin.label);
    }
    model.dispose();
  } finally {
    shared.dispose();
  }
});

test('3D board world dimensions reflect accurate real-world physical proportions', () => {
  const mega = getComponentWorldSize('arduino-mega', 210, 240);
  const uno = getComponentWorldSize('arduino-uno', 216, 300);
  const nano = getComponentWorldSize('arduino-nano', 150, 200);
  const esp32 = getComponentWorldSize('esp32-devkit', 190, 290);
  const breadboard = getComponentWorldSize('breadboard', 260, 175);
  const led = getComponentWorldSize('led', 96, 76);

  assert.ok(mega.d > uno.d, 'Arduino Mega must be longer than UNO');
  assert.ok(uno.w > esp32.w && esp32.w > nano.w, 'Width hierarchy: UNO > ESP32 > Nano');
  assert.ok(breadboard.w > uno.w && uno.w > led.w, 'Footprint scale: Breadboard > UNO > 5mm LED');
});


