import assert from 'node:assert/strict';
import test from 'node:test';
import {
  build3DCircuitFromStructuredSpec,
  buildAssemblyTutorial,
  classifyWireSemanticRole,
  DEFAULT_WIRE_COLOR_CONFIG,
  generate3DCircuitFromCatalogDetails,
  generate3DCircuitFromContext,
  parseCircuitFromMarkdownArtifacts,
  resolveConfigurableWireColor,
} from './circuit3DGenerator';
import { buildCatalogProjectDetails, CatalogProject } from './projectCatalog';
import { runCircuitDiagnostics } from './virtualLabEngine';
import { COMPONENT_DEF_MAP } from './virtualLabLibrary';

test('Semantic wire color defaults and custom overrides resolve accurately', () => {
  assert.equal(DEFAULT_WIRE_COLOR_CONFIG.vcc, '#ef4444');
  assert.equal(DEFAULT_WIRE_COLOR_CONFIG.gnd, '#1e293b');
  assert.equal(DEFAULT_WIRE_COLOR_CONFIG.signal, '#eab308');
  assert.equal(DEFAULT_WIRE_COLOR_CONFIG.data, '#16a34a');
  assert.equal(DEFAULT_WIRE_COLOR_CONFIG.comm, '#087eba');

  const gen = generate3DCircuitFromContext({
    name: 'Weather Station',
    targetBoards: 'ESP32',
    sensorsAndActuators: 'DHT11, LDR, SSD1306 OLED',
  });
  const compMap = new Map(gen.labState.components.map((c) => [c.id, c]));
  const i2cWire = gen.labState.wires.find((w) => w.label?.includes('I2C'));
  assert.ok(i2cWire);
  assert.equal(classifyWireSemanticRole(i2cWire, compMap), 'comm');
  assert.equal(
    resolveConfigurableWireColor(i2cWire, compMap, {
      ...DEFAULT_WIRE_COLOR_CONFIG,
      comm: '#3b82f6',
    }),
    '#3b82f6'
  );
});

test('Auto-generated 3D circuits pass ERC and reference only real component pins across all boards', () => {
  const cases = [
    {
      name: 'Obstacle Avoiding Rover',
      targetBoards: 'Arduino UNO',
      sensorsAndActuators: 'HC-SR04 Ultrasonic, L298N Motor Driver, 2 DC Motors, SG90 Servo, 16x2 LCD',
    },
    {
      name: 'Smart Greenhouse Monitor',
      targetBoards: 'ESP32 DevKit',
      sensorsAndActuators: 'DHT11, Soil Moisture, LDR, OLED Display, Relay, Buzzer',
    },
    {
      name: 'Raspberry Pi Ultrasonic Security System',
      targetBoards: 'Raspberry Pi 4',
      sensorsAndActuators: 'HC-SR04 Ultrasonic, Buzzer, Pushbutton, OLED Display',
    },
    {
      name: 'ESP32-CAM Smart Doorbell',
      targetBoards: 'ESP32-CAM',
      sensorsAndActuators: 'Pushbutton, Relay Module, Buzzer',
    },
    {
      name: 'Pro Mini Smoke Detector',
      targetBoards: 'Arduino Mini',
      sensorsAndActuators: 'MQ-2 Gas Sensor, Buzzer',
    },
  ];

  for (const input of cases) {
    const res = generate3DCircuitFromContext(input);
    assert.ok(res.labState.components.length >= 3, `${input.name} should place parts`);
    assert.ok(res.labState.wires.length >= 3, `${input.name} should wire parts`);

    const compMap = new Map(res.labState.components.map((c) => [c.id, c]));
    for (const w of res.labState.wires) {
      const a = compMap.get(w.fromComponentId);
      const b = compMap.get(w.toComponentId);
      assert.ok(a && b, `wire ${w.id} endpoints must exist`);
      const pinA = COMPONENT_DEF_MAP[a.type]?.pins.find((p) => p.id === w.fromPinId);
      const pinB = COMPONENT_DEF_MAP[b.type]?.pins.find((p) => p.id === w.toPinId);
      assert.ok(pinA, `pin ${a.type}:${w.fromPinId} must exist in COMPONENT_DEF_MAP`);
      assert.ok(pinB, `pin ${b.type}:${w.toPinId} must exist in COMPONENT_DEF_MAP`);
    }

    const erc = runCircuitDiagnostics(
      res.labState.components,
      res.labState.wires,
      res.labState.code
    );
    const errors = erc.issues.filter((i) => i.severity === 'error');
    assert.equal(
      errors.length,
      0,
      `Expected 0 ERC errors for ${input.name}, got: ${errors.map((e) => e.title).join('; ')}`
    );
  }
});

test('Step-by-step Assembly Tutorial builds ordered mount -> power -> bus -> verify steps', () => {
  const res = generate3DCircuitFromContext({
    name: 'Traffic Light Controller',
    targetBoards: 'Arduino UNO',
    sensorsAndActuators: 'Red Yellow Green LED, Pedestrian Button',
  });
  const steps = buildAssemblyTutorial(res.labState);
  assert.ok(steps.length > res.labState.components.length);
  assert.equal(steps[0].category, 'mount');
  assert.equal(steps[steps.length - 1].category, 'verify');
  assert.equal(steps[steps.length - 1].revealComponentIds.length, res.labState.components.length);
  assert.equal(steps[steps.length - 1].revealWireIds.length, res.labState.wires.length);
});

test('Catalog 3D generation produces interactive 3D circuits for Arduino, ESP32, ESP32-CAM, and Raspberry Pi', () => {
  const sampleCatalog: CatalogProject[] = [
    { id: 1, board: 'Arduino', projectNo: 1, category: 'Robotics', name: 'Traffic Light Controller with Pedestrian Button' },
    { id: 101, board: 'ESP32', projectNo: 1, category: 'IoT', name: 'Smart Gas & Temperature Alert Node' },
    { id: 201, board: 'Raspberry Pi', projectNo: 1, category: 'Automation', name: 'Ultrasonic Obstacle Monitor with OLED' },
    { id: 301, board: 'ESP32-CAM', projectNo: 1, category: 'Vision', name: 'Motion Triggered Doorbell Camera & Relay' },
  ];

  for (const proj of sampleCatalog) {
    const details = buildCatalogProjectDetails(proj);
    const out = generate3DCircuitFromCatalogDetails(details);
    assert.ok(out.labState.components.length >= 2);
    assert.ok(out.assemblySteps.length >= 4);
  }
});

test('build3DCircuitFromStructuredSpec maps pin aliases accurately and passes ERC', () => {
  const result = build3DCircuitFromStructuredSpec({
    title: 'AI Blink & Servo Rig',
    board: 'Arduino UNO',
    components: [
      { id: 'uno', type: 'Arduino UNO', label: 'Arduino UNO' },
      { id: 'r1', type: '220 ohm resistor', label: 'R1 220Ω' },
      { id: 'led1', type: 'LED', label: 'Status LED', color: '#ef4444' },
      { id: 'srv1', type: 'SG90 Servo', label: 'Arm Servo' },
    ],
    connections: [
      { from: 'uno', fromPin: '13', to: 'r1', toPin: 'P1', label: 'LED_SIG' },
      { from: 'r1', fromPin: 'P2', to: 'led1', toPin: 'Anode' },
      { from: 'led1', fromPin: 'Cathode', to: 'uno', toPin: 'GND' },
      { from: 'uno', fromPin: '5V', to: 'srv1', toPin: 'VCC' },
      { from: 'uno', fromPin: 'GND', to: 'srv1', toPin: 'GND' },
      { from: 'uno', fromPin: '9', to: 'srv1', toPin: 'Signal' },
    ],
    firmwareCode: `void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); }`,
  });

  assert.equal(result.labState.components.length, 4);
  assert.equal(result.labState.wires.length, 6);
  const erc = runCircuitDiagnostics(
    result.labState.components,
    result.labState.wires,
    result.labState.code
  );
  assert.equal(erc.passed, true);
});

test('parseCircuitFromMarkdownArtifacts incorporates pinned pin-map and firmware artifacts', () => {
  const res = parseCircuitFromMarkdownArtifacts(
    {
      name: 'Smart Plant Guard',
      goal: 'Monitor soil moisture and alert via buzzer',
      targetBoards: 'ESP32 DevKit',
      powerSourceAndRails: '3.3V USB',
      sensorsAndActuators: 'Soil Moisture Sensor',
      constraints: 'Low power',
      experienceLevel: 'Intermediate',
      toolchain: 'Arduino IDE',
    },
    [
      {
        id: 'pin-1',
        title: 'Pin Map',
        kind: 'pin-map',
        sourceSection: 'circuit-design',
        version: 1,
        updatedAt: '2026-01-01T00:00:00Z',
        content: '| Module | Board Pin |\n|---|---|\n| Piezo Buzzer | GPIO25 |\n| OLED Display | GPIO21/22 |',
      },
      {
        id: 'fw-1',
        title: 'Firmware',
        kind: 'firmware',
        sourceSection: 'firmware',
        version: 1,
        updatedAt: '2026-01-01T00:00:00Z',
        content: '```cpp\nvoid setup() { Serial.begin(115200); }\nvoid loop() {}\n```',
      },
    ]
  );

  assert.ok(res.labState.components.some((c) => c.type === 'esp32-devkit'));
  assert.ok(res.labState.components.some((c) => c.type === 'buzzer'));
  assert.ok(res.labState.code.includes('Serial.begin(115200)'));
});

