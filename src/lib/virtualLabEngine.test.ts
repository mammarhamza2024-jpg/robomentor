import assert from 'node:assert/strict';
import test from 'node:test';
import { VIRTUAL_LAB_PRESETS } from './virtualLabLibrary';
import {
  exportCircuitToSvg,
  exportCircuitToTscircuit,
  parseIntelHex,
  runCircuitDiagnostics,
  stepVirtualSimulation,
  validateProposedWireConnection,
} from './virtualLabEngine';

test('Obstacle Avoiding Robot preset passes ERC with zero critical errors', () => {
  const robot = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'obstacle-robot')!;
  const report = runCircuitDiagnostics(
    robot.state.components,
    robot.state.wires,
    robot.state.code
  );
  const errors = report.issues.filter((i) => i.severity === 'error');
  assert.equal(errors.length, 0);
  assert.equal(report.passed, true);
  assert.equal(report.mcuVoltage, 5);
});

test('Fault Check Training Bench detects 5V->3.3V mismatch, missing LED resistor, and direct motor overcurrent', () => {
  const faultBench = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'fault-check-demo')!;
  const report = runCircuitDiagnostics(
    faultBench.state.components,
    faultBench.state.wires,
    faultBench.state.code
  );
  assert.equal(report.passed, false);
  const categories = new Set(report.issues.map((i) => i.category));
  assert.equal(categories.has('voltage'), true);
  assert.equal(categories.has('resistor'), true);
  assert.equal(categories.has('current'), true);
});

test('stepVirtualSimulation responds dynamically to ultrasonic sensor slider distance', () => {
  const robot = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'obstacle-robot')!;

  // Case 1: Obstacle close (15cm < 30cm) -> Alert LED ON, Servo pans to 145 deg, LCD shows OBSTACLE AVOID
  const closeState = {
    ...robot.state,
    components: robot.state.components.map((c) =>
      c.type === 'ultrasonic-hcsr04' ? { ...c, sensorValue: 15 } : c
    ),
  };
  const closeSim = stepVirtualSimulation(closeState, 1);
  assert.equal(closeSim.componentStates['led-1'].ledBrightness, 1);
  assert.equal(closeSim.componentStates['srv-1'].servoAngle, 145);
  assert.equal(closeSim.componentStates['lcd-1'].displayLines[0], 'OBSTACLE AVOID');
  assert.equal(closeSim.componentStates['m-left'].motorDirection, 'REV');

  // Case 2: Clear path (90cm >= 30cm) -> Alert LED OFF, Servo centered at 90 deg, Motors FWD
  const clearState = {
    ...robot.state,
    components: robot.state.components.map((c) =>
      c.type === 'ultrasonic-hcsr04' ? { ...c, sensorValue: 90 } : c
    ),
  };
  const clearSim = stepVirtualSimulation(clearState, 2);
  assert.equal(clearSim.componentStates['led-1'].ledBrightness, 0);
  assert.equal(clearSim.componentStates['srv-1'].servoAngle, 90);
  assert.equal(clearSim.componentStates['lcd-1'].displayLines[0], 'CRUISE FORWARD');
  assert.equal(clearSim.componentStates['m-left'].motorDirection, 'FWD');
});

test('parseIntelHex validates checksums and rejects malformed records', () => {
  const validHex = [
    ':100000000C9434000C943E000C943E000C943E0082',
    ':00000001FF',
  ].join('\n');
  const ok = parseIntelHex(validHex, 'blink.hex');
  assert.equal(ok.valid, true);
  assert.equal(ok.byteCount, 16);
  assert.equal(ok.recordCount, 2);

  const badHex = ':100000000C9434000C943E000C943E000C943E00FF\n:00000001FF';
  const bad = parseIntelHex(badHex, 'broken.hex');
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length > 0);
});

test('exportCircuitToTscircuit and exportCircuitToSvg generate valid circuit artifacts', () => {
  const robot = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'obstacle-robot')!;
  const tsx = exportCircuitToTscircuit(
    robot.state.components,
    robot.state.wires,
    'ObstacleBot'
  );
  assert.ok(tsx.includes('<board'));
  assert.ok(tsx.includes('export default function ObstacleBot'));

  const svg = exportCircuitToSvg(robot.state.components, robot.state.wires);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('<path'));
});

test('Traffic Light Controller passes ERC via breadboard GND rail and sequences Green -> Yellow -> Red', () => {
  const tl = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'traffic-light')!;
  const report = runCircuitDiagnostics(
    tl.state.components,
    tl.state.wires,
    tl.state.code
  );
  assert.equal(report.passed, true);

  // Tick 1..4 -> Stage 0: GREEN ON
  const tick1 = stepVirtualSimulation(tl.state, 1);
  assert.equal(tick1.componentStates['led-grn'].ledBrightness, 1);
  assert.equal(tick1.componentStates['led-yel'].ledBrightness, 0);

  // Tick 5..8 -> Stage 1: YELLOW ON
  const tick5 = stepVirtualSimulation(tl.state, 5);
  assert.equal(tick5.componentStates['led-yel'].ledBrightness, 1);
  assert.equal(tick5.componentStates['led-grn'].ledBrightness, 0);

  // Tick 9..12 -> Stage 2: RED ON
  const tick9 = stepVirtualSimulation(tl.state, 9);
  assert.equal(tick9.componentStates['led-red'].ledBrightness, 1);
  assert.equal(tick9.componentStates['led-yel'].ledBrightness, 0);

  // Pedestrian button press overrides to RED
  const pedState = {
    ...tl.state,
    components: tl.state.components.map((c) =>
      c.id === 'btn-ped' ? { ...c, pressed: true } : c
    ),
  };
  const pedSim = stepVirtualSimulation(pedState, 1);
  assert.equal(pedSim.componentStates['led-red'].ledBrightness, 1);
  assert.equal(pedSim.componentStates['led-grn'].ledBrightness, 0);
});

test('runCircuitDiagnostics detects GPIO conflicts, unconnected components, missing controller, and firmware pin mapping mismatches while allowing shared I2C', () => {
  const conflictReport = runCircuitDiagnostics(
    [
      { id: 'u1', type: 'arduino-uno', label: 'Arduino UNO', x: 100, y: 100 },
      { id: 'r1', type: 'resistor-220', label: 'R1', x: 300, y: 60 },
      { id: 'led1', type: 'led', label: 'LED 1', x: 420, y: 60 },
      { id: 'buz1', type: 'buzzer', label: 'Buzzer 1', x: 420, y: 180 },
      { id: 'unused', type: 'ldr', label: 'Spare LDR', x: 420, y: 280 },
    ],
    [
      { id: 'w1', fromComponentId: 'u1', fromPinId: 'D7', toComponentId: 'r1', toPinId: 'P1', color: '#eab308' },
      { id: 'w2', fromComponentId: 'r1', fromPinId: 'P2', toComponentId: 'led1', toPinId: 'A', color: '#eab308' },
      { id: 'w3', fromComponentId: 'led1', fromPinId: 'K', toComponentId: 'u1', toPinId: 'GND1', color: '#1e293b' },
      { id: 'w4', fromComponentId: 'u1', fromPinId: 'D7', toComponentId: 'buz1', toPinId: 'SIG', color: '#eab308' },
      { id: 'w5', fromComponentId: 'buz1', fromPinId: 'GND', toComponentId: 'u1', toPinId: 'GND1', color: '#1e293b' },
    ],
    `void setup() { pinMode(7, OUTPUT); pinMode(12, OUTPUT); }\nvoid loop() { digitalWrite(12, HIGH); }`
  );

  const categories = new Set(conflictReport.issues.map((i) => i.category));
  assert.equal(categories.has('gpio-conflict'), true);
  assert.equal(categories.has('unconnected'), true);
  assert.equal(categories.has('mapping'), true);

  // Verify shared I2C bus does NOT trigger gpio-conflict
  const sharedI2cReport = runCircuitDiagnostics(
    [
      { id: 'u1', type: 'arduino-uno', label: 'Arduino UNO', x: 100, y: 100 },
      { id: 'lcd1', type: 'lcd-16x2-i2c', label: 'LCD', x: 320, y: 60 },
      { id: 'oled1', type: 'oled-ssd1306', label: 'OLED', x: 320, y: 180 },
    ],
    [
      { id: 'iw1', fromComponentId: 'u1', fromPinId: '5V', toComponentId: 'lcd1', toPinId: 'VCC', color: '#ef4444' },
      { id: 'iw2', fromComponentId: 'u1', fromPinId: 'GND1', toComponentId: 'lcd1', toPinId: 'GND', color: '#1e293b' },
      { id: 'iw3', fromComponentId: 'u1', fromPinId: 'A4', toComponentId: 'lcd1', toPinId: 'SDA', color: '#087eba' },
      { id: 'iw4', fromComponentId: 'u1', fromPinId: 'A5', toComponentId: 'lcd1', toPinId: 'SCL', color: '#087eba' },
      { id: 'iw5', fromComponentId: 'u1', fromPinId: '3V3', toComponentId: 'oled1', toPinId: 'VCC', color: '#ef4444' },
      { id: 'iw6', fromComponentId: 'u1', fromPinId: 'GND1', toComponentId: 'oled1', toPinId: 'GND', color: '#1e293b' },
      { id: 'iw7', fromComponentId: 'u1', fromPinId: 'A4', toComponentId: 'oled1', toPinId: 'SDA', color: '#087eba' },
      { id: 'iw8', fromComponentId: 'u1', fromPinId: 'A5', toComponentId: 'oled1', toPinId: 'SCL', color: '#087eba' },
    ]
  );
  assert.equal(
    sharedI2cReport.issues.some((i) => i.category === 'gpio-conflict'),
    false
  );

  // Missing MCU warning when peripherals wired without controller
  const noMcuReport = runCircuitDiagnostics(
    [
      { id: 'b1', type: 'battery-pack', label: 'Battery', x: 80, y: 100 },
      { id: 'm1', type: 'dc-motor', label: 'Motor', x: 280, y: 100 },
    ],
    [
      { id: 'mw1', fromComponentId: 'b1', fromPinId: 'VCC', toComponentId: 'm1', toPinId: 'M_POS', color: '#ef4444' },
      { id: 'mw2', fromComponentId: 'b1', fromPinId: 'GND', toComponentId: 'm1', toPinId: 'M_NEG', color: '#1e293b' },
    ]
  );
  assert.equal(
    noMcuReport.issues.some((i) => i.category === 'missing-component'),
    true
  );
});

test('runCircuitDiagnostics flags 5V -> 3.3V overvoltage hazard on custom-module pins', () => {
  const report = runCircuitDiagnostics(
    [
      { id: 'u1', type: 'arduino-uno', label: 'Arduino UNO', x: 100, y: 100 },
      {
        id: 'cm1',
        type: 'custom-module',
        label: 'LoRa SX1278',
        x: 340,
        y: 100,
        customSpec: {
          modelNumber: 'SX1278',
          operatingVoltage: 3.3,
          maxCurrentMa: 120,
          packageStyle: 'rf',
          pins: [
            { id: 'VCC', label: 'VCC', role: 'power', voltage: 3.3 },
            { id: 'GND', label: 'GND', role: 'gnd', voltage: 0 },
            { id: 'DIO0', label: 'DIO0', role: 'digital', voltage: 3.3 },
          ],
        },
      },
    ],
    [
      { id: 'w1', fromComponentId: 'u1', fromPinId: '3V3', toComponentId: 'cm1', toPinId: 'VCC', color: '#ef4444' },
      { id: 'w2', fromComponentId: 'u1', fromPinId: 'GND1', toComponentId: 'cm1', toPinId: 'GND', color: '#1e293b' },
      { id: 'w3', fromComponentId: 'u1', fromPinId: 'D2', toComponentId: 'cm1', toPinId: 'DIO0', color: '#eab308' },
    ],
    'void setup(){ pinMode(2, OUTPUT); }\nvoid loop(){}'
  );

  assert.equal(report.passed, false);
  assert.ok(
    report.issues.some((i) => i.category === 'voltage' && i.severity === 'error'),
    'Expected 5V -> 3.3V custom-module pin driving hazard to be flagged as an error'
  );
});

test('validateProposedWireConnection blocks invalid wiring and allows valid wiring', () => {
  const comps = [
    { id: 'u1', type: 'arduino-uno' as const, label: 'Arduino UNO', x: 80, y: 100 },
    { id: 'oled1', type: 'oled-ssd1306' as const, label: 'OLED 128x64', x: 340, y: 80 },
    { id: 'mot1', type: 'dc-motor' as const, label: 'DC Motor', x: 340, y: 200 },
    { id: 'ldr1', type: 'ldr' as const, label: 'LDR', x: 340, y: 320 },
    { id: 'led1', type: 'led' as const, label: 'Status LED', x: 560, y: 100 },
  ];

  // Block direct 5V -> GND short
  const shortRes = validateProposedWireConnection(
    comps,
    [],
    { componentId: 'u1', pinId: '5V' },
    { componentId: 'oled1', pinId: 'GND' }
  );
  assert.equal(shortRes.allowed, false);
  assert.equal(shortRes.code, 'power-gnd-short');

  // Block 5V -> 3.3V OLED VCC
  const overvoltRes = validateProposedWireConnection(
    comps,
    [],
    { componentId: 'u1', pinId: '5V' },
    { componentId: 'oled1', pinId: 'VCC' }
  );
  assert.equal(overvoltRes.allowed, false);
  assert.equal(overvoltRes.code, 'overvoltage-vcc');

  // Block direct MCU GPIO -> DC motor
  const motorRes = validateProposedWireConnection(
    comps,
    [],
    { componentId: 'u1', pinId: 'D9' },
    { componentId: 'mot1', pinId: 'M_POS' }
  );
  assert.equal(motorRes.allowed, false);
  assert.equal(motorRes.code, 'direct-motor');

  // Block swapped I2C SDA -> A5 (SCL)
  const i2cSwap = validateProposedWireConnection(
    comps,
    [],
    { componentId: 'u1', pinId: 'A5' },
    { componentId: 'oled1', pinId: 'SDA' }
  );
  assert.equal(i2cSwap.allowed, false);
  assert.equal(i2cSwap.code, 'i2c-mismatch');

  // Block analog LDR OUT -> digital-only D4
  const analogBad = validateProposedWireConnection(
    comps,
    [],
    { componentId: 'u1', pinId: 'D4' },
    { componentId: 'ldr1', pinId: 'AO' }
  );
  assert.equal(analogBad.allowed, false);
  assert.equal(analogBad.code, 'analog-on-digital');

  // Allow valid 3.3V -> OLED VCC
  const validPwr = validateProposedWireConnection(
    comps,
    [],
    { componentId: 'u1', pinId: '3V3' },
    { componentId: 'oled1', pinId: 'VCC' }
  );
  assert.equal(validPwr.allowed, true);
  assert.equal(validPwr.severity, 'ok');

  // Block ESP32 input-only GPIO34 driving an LED
  const espComps = [
    { id: 'e1', type: 'esp32-devkit' as const, label: 'ESP32', x: 80, y: 100 },
    { id: 'l1', type: 'led' as const, label: 'LED', x: 340, y: 100 },
  ];
  const io34Res = validateProposedWireConnection(
    espComps,
    [],
    { componentId: 'e1', pinId: 'GPIO34' },
    { componentId: 'l1', pinId: 'A' }
  );
  assert.equal(io34Res.allowed, false);
  assert.equal(io34Res.code, 'input-only-output');
});

test('runCircuitDiagnostics catches ESP32 input-only pin GPIO34 wired to output actuator', () => {
  const report = runCircuitDiagnostics(
    [
      { id: 'e1', type: 'esp32-devkit', label: 'ESP32', x: 80, y: 100 },
      { id: 'r1', type: 'resistor-220', label: 'R1', x: 260, y: 100 },
      { id: 'l1', type: 'led', label: 'LED', x: 420, y: 100 },
    ],
    [
      { id: 'w1', fromComponentId: 'e1', fromPinId: 'GPIO34', toComponentId: 'r1', toPinId: 'P1', color: '#eab308' },
      { id: 'w2', fromComponentId: 'r1', fromPinId: 'P2', toComponentId: 'l1', toPinId: 'A', color: '#eab308' },
      { id: 'w3', fromComponentId: 'l1', fromPinId: 'K', toComponentId: 'e1', toPinId: 'GND', color: '#1e293b' },
    ]
  );
  assert.equal(report.passed, false);
  assert.ok(
    report.issues.some((i) => i.id.startsWith('esp32-input-only-pin-')),
    'Expected esp32-input-only-pin error when LED is wired to GPIO34'
  );
});




