import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCircuitNetlistSummary,
  buildVerifiedRepairPlan,
  classifyProjectComponents,
  verifyCircuitAndSimulation,
} from './circuitRepairEngine';
import { runCircuitDiagnostics } from './virtualLabEngine';
import { VIRTUAL_LAB_PRESETS, VirtualLabWorkspaceState } from './virtualLabLibrary';

function getLedBlinkPreset(): VirtualLabWorkspaceState {
  const preset = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'led-blinking');
  assert.ok(preset, 'Expected led-blinking preset to exist');
  return JSON.parse(JSON.stringify(preset.state)) as VirtualLabWorkspaceState;
}

test('LED Blinking baseline preset passes ERC and multi-tick simulation verification', () => {
  const state = getLedBlinkPreset();
  const report = runCircuitDiagnostics(state.components, state.wires, state.code);
  assert.equal(report.passed, true, `Baseline LED Blinking should pass ERC: ${JSON.stringify(report.issues)}`);

  const sim = verifyCircuitAndSimulation(state, { name: 'LED Blinking Project' }, 16);
  assert.equal(sim.ercPassed, true);
  assert.equal(sim.isLedBlinkingProject, true);
  assert.equal(sim.ledBlinkingVerified, true);
  assert.equal(sim.simulationPassed, true);
  assert.equal(sim.verified, true);
  assert.ok(sim.ledObservedStates.includes('ON'));
  assert.ok(sim.ledObservedStates.includes('OFF'));
  assert.ok(sim.serialOutputs.includes('LED ON'));
  assert.ok(sim.serialOutputs.includes('LED OFF'));
  assert.ok(
    sim.logicChannels.some((ch) => ch.pinId === 'D13' && ch.risingEdges > 0 && ch.fallingEdges > 0),
    'Expected D13 logic analyzer rising and falling edges'
  );
});

test('LED Blinking project with missing resistor, missing GND, short circuit, and unused DHT11 repairs cleanly without blindly wiring DHT11', () => {
  const faulty: VirtualLabWorkspaceState = {
    presetId: 'led-blinking',
    components: [
      { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO', x: 160, y: 80 },
      { id: 'bb-1', type: 'breadboard', label: 'Breadboard', x: 460, y: 120 },
      { id: 'r-1', type: 'resistor-220', label: 'R1 220Ω', x: 480, y: 60 },
      { id: 'led-1', type: 'led', label: 'Blink LED', x: 640, y: 50, color: '#ef4444' },
      { id: 'dht-unused', type: 'dht11', label: 'Unused DHT11', x: 650, y: 260, sensorValue: 26 },
    ],
    wires: [
      // Direct MCU D13 -> LED Anode (missing 220Ω resistor!)
      { id: 'w-direct-led', fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'led-1', toPinId: 'A', color: '#0284c7' },
      // Missing LED Cathode GND wire!
      // Hazardous short circuit: 5V -> GND1
      { id: 'w-short', fromComponentId: 'mcu-1', fromPinId: '5V', toComponentId: 'mcu-1', toPinId: 'GND1', color: '#ef4444' },
    ],
    code: getLedBlinkPreset().code,
    hexMeta: null,
  };

  const beforeDiag = runCircuitDiagnostics(faulty.components, faulty.wires, faulty.code);
  assert.equal(beforeDiag.passed, false);
  assert.ok(beforeDiag.issues.some((i) => i.category === 'short'));
  assert.ok(beforeDiag.issues.some((i) => i.category === 'resistor'));
  assert.ok(beforeDiag.issues.some((i) => i.category === 'ground'));

  const netlist = buildCircuitNetlistSummary(faulty);
  assert.ok(netlist.unconnectedComponentIds.includes('dht-unused'));
  assert.ok(netlist.firmwarePins.includes('D13'));

  const classification = classifyProjectComponents(faulty, {
    name: 'LED Blinking Project',
    goal: 'Blink an LED on D13 every 500ms',
  });
  assert.equal(classification.isLedBlinkingProject, true);
  assert.ok(classification.requiredComponentIds.has('led-1'));
  assert.ok(
    classification.unnecessaryCandidates.some((c) => c.componentId === 'dht-unused'),
    'Unused DHT11 should be flagged for user-confirmed removal instead of blindly wired'
  );

  // Plan with user confirming removal of unused DHT11
  const plan = buildVerifiedRepairPlan({
    state: faulty,
    projectContext: { name: 'LED Blinking Project', goal: 'Blink an LED on D13' },
    selectedRemovalIds: ['dht-unused'],
  });

  assert.equal(plan.afterReport.passed, true, `After report should pass: ${JSON.stringify(plan.afterReport.issues)}`);
  assert.equal(plan.validation.passed, true);
  assert.ok(plan.validation.checks.every((c) => c.passed));
  assert.equal(
    plan.afterState.components.some((c) => c.id === 'dht-unused'),
    false,
    'Confirmed unnecessary DHT11 should be removed'
  );
  assert.ok(plan.netlistDiff.removedWireIds.includes('w-short'));
  assert.ok(plan.actions.some((a) => a.kind === 'remove-short'));
  assert.ok(plan.actions.some((a) => a.kind === 'insert-resistor'));
  assert.ok(plan.actions.some((a) => a.kind === 'connect-ground' || a.kind === 'wire-required-component'));

  // Run simulation verification after repair
  const sim = verifyCircuitAndSimulation(plan.afterState, { name: 'LED Blinking Project' }, 16);
  assert.equal(sim.verified, true);
  assert.equal(sim.ledBlinkingVerified, true);
  assert.deepEqual(sim.ledObservedStates.sort(), ['OFF', 'ON']);
  assert.ok(sim.serialOutputs.includes('LED ON'));
  assert.ok(sim.serialOutputs.includes('LED OFF'));

  // Also check that if user opts NOT to remove DHT11 (selectedRemovalIds: []), DHT11 stays unwired (never blindly connected!)
  const planKeepDht = buildVerifiedRepairPlan({
    state: faulty,
    projectContext: { name: 'LED Blinking Project', goal: 'Blink an LED on D13' },
    selectedRemovalIds: [],
  });
  assert.equal(planKeepDht.afterState.components.some((c) => c.id === 'dht-unused'), true);
  assert.equal(
    planKeepDht.afterState.wires.some(
      (w) => w.fromComponentId === 'dht-unused' || w.toComponentId === 'dht-unused'
    ),
    false,
    'Unnecessary DHT11 must remain unwired when kept'
  );
});

test('Simulation gate refuses to mark LED Blinking circuit verified if firmware keeps LED LOW', () => {
  const brokenFw = getLedBlinkPreset();
  brokenFw.code = `
void setup() { pinMode(13, OUTPUT); }
void loop() { digitalWrite(13, LOW); delay(500); }
`;
  const sim = verifyCircuitAndSimulation(brokenFw, { name: 'LED Blinking Project' }, 16);
  assert.equal(sim.ercPassed, true);
  assert.equal(sim.simulationPassed, false);
  assert.equal(sim.ledBlinkingVerified, false);
  assert.equal(sim.verified, false);
});

test('Auto-repair fixes 3.3V overvoltage, 5V->3.3V logic mismatch, wrong ADC/I2C GPIO pins, shunt resistor, and direct DC motor drive', () => {
  const complexFaulty: VirtualLabWorkspaceState = {
    presetId: 'custom',
    components: [
      { id: 'mcu', type: 'arduino-uno', label: 'UNO', x: 300, y: 120 },
      { id: 'oled', type: 'oled-ssd1306', label: 'OLED 3.3V', x: 40, y: 60 },
      { id: 'pot', type: 'potentiometer', label: 'Pot 10k', x: 40, y: 240, sensorValue: 50 },
      { id: 'mot', type: 'dc-motor', label: 'Wheel Motor', x: 640, y: 120 },
      { id: 'rshunt', type: 'resistor-220', label: 'Bad Shunt', x: 300, y: 340 },
    ],
    wires: [
      // 3.3V OLED wired to 5V! + swapped/wrong I2C pins D2/D3
      { id: 'wo1', fromComponentId: 'mcu', fromPinId: '5V', toComponentId: 'oled', toPinId: 'VCC', color: '#ef4444' },
      { id: 'wo2', fromComponentId: 'mcu', fromPinId: 'GND1', toComponentId: 'oled', toPinId: 'GND', color: '#1e293b' },
      { id: 'wo3', fromComponentId: 'mcu', fromPinId: 'D2', toComponentId: 'oled', toPinId: 'SDA', color: '#059669' },
      { id: 'wo4', fromComponentId: 'mcu', fromPinId: 'D3', toComponentId: 'oled', toPinId: 'SCL', color: '#059669' },
      // Analog Potentiometer wired to digital pin D4 instead of A0
      { id: 'wp1', fromComponentId: 'mcu', fromPinId: '3V3', toComponentId: 'pot', toPinId: 'VCC', color: '#f97316' },
      { id: 'wp2', fromComponentId: 'mcu', fromPinId: 'GND1', toComponentId: 'pot', toPinId: 'GND', color: '#1e293b' },
      { id: 'wp3', fromComponentId: 'mcu', fromPinId: 'D4', toComponentId: 'pot', toPinId: 'WIPER', color: '#d97706' },
      // DC Motor driven directly by MCU D9 & GND1
      { id: 'wm1', fromComponentId: 'mcu', fromPinId: 'D9', toComponentId: 'mot', toPinId: 'M_POS', color: '#ef4444' },
      { id: 'wm2', fromComponentId: 'mcu', fromPinId: 'GND1', toComponentId: 'mot', toPinId: 'M_NEG', color: '#1e293b' },
      // Shunt resistor bridged across 5V and GND1
      { id: 'wr1', fromComponentId: 'mcu', fromPinId: '5V', toComponentId: 'rshunt', toPinId: 'P1', color: '#ef4444' },
      { id: 'wr2', fromComponentId: 'rshunt', fromPinId: 'P2', toComponentId: 'mcu', toPinId: 'GND1', color: '#1e293b' },
    ],
    code: 'void setup(){ Serial.begin(9600); } void loop(){ delay(200); }',
    hexMeta: null,
  };

  const diag = runCircuitDiagnostics(complexFaulty.components, complexFaulty.wires, complexFaulty.code);
  assert.equal(diag.passed, false);
  assert.ok(diag.issues.some((i) => i.id.startsWith('overvoltage-vcc-')));
  assert.ok(diag.issues.some((i) => i.id.startsWith('gpio-i2c-')));
  assert.ok(diag.issues.some((i) => i.id.startsWith('gpio-analog-')));
  assert.ok(diag.issues.some((i) => i.id.startsWith('motor-direct-')));
  assert.ok(diag.issues.some((i) => i.id.startsWith('resistor-shunt-')));

  const plan = buildVerifiedRepairPlan({
    state: complexFaulty,
    projectContext: { name: 'OLED + Pot + Motor Bench', sensorsAndActuators: 'OLED potentiometer motor' },
  });

  assert.equal(plan.afterReport.passed, true, `Complex repair should pass ERC: ${JSON.stringify(plan.afterReport.issues)}`);
  assert.ok(plan.afterState.components.some((c) => c.type === 'l298n-driver'));
  assert.ok(
    plan.afterState.wires.some(
      (w) =>
        (w.fromComponentId === 'mcu' && w.fromPinId === '3V3' && w.toComponentId === 'oled') ||
        (w.toComponentId === 'mcu' && w.toPinId === '3V3' && w.fromComponentId === 'oled')
    ),
    'OLED VCC should be moved onto 3V3'
  );
  assert.ok(
    plan.afterState.wires.some(
      (w) =>
        (w.fromComponentId === 'mcu' && w.fromPinId === 'A0' && w.toComponentId === 'pot') ||
        (w.toComponentId === 'mcu' && w.toPinId === 'A0' && w.fromComponentId === 'pot')
    ),
    'Potentiometer WIPER should be moved onto ADC A0'
  );
});

test('Auto-Repair detects missing Arduino UNO, proposes owned Arduino Nano/ESP32 without silently swapping, and adapts pins + firmware only upon explicit user approval', () => {
  const ledState = getLedBlinkPreset();
  const nowIso = new Date().toISOString();
  const inventory = [
    {
      id: 'inv-esp32',
      componentKey: 'esp32-devkit',
      customComponentId: '',
      name: 'ESP32 DevKit V1',
      modelNumber: 'ESP-WROOM-32',
      category: 'Microcontroller' as const,
      manufacturer: 'Espressif',
      operatingVoltage: '3.3V',
      logicVoltage: '3.3V',
      currentRating: '500mA',
      specifications: 'Dual-core 240MHz Wi-Fi/BLE MCU',
      pins: [],
      pinNames: ['3V3', 'GND', 'GPIO2'],
      totalQuantity: 1,
      estimatedPricePkr: 1400,
      compatibleAlternatives: ['Arduino UNO'],
      datasheetUrl: '',
      visibleMarkings: [],
      verificationSource: 'verified-catalog' as const,
      virtualLabType: 'esp32-devkit' as const,
      notes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'inv-led',
      componentKey: 'led',
      customComponentId: '',
      name: 'Red 5mm LED',
      modelNumber: '5mm LED',
      category: 'Actuator' as const,
      manufacturer: 'Generic',
      operatingVoltage: '2.0V',
      logicVoltage: '3.3V-5V',
      currentRating: '20mA',
      specifications: 'Standard 5mm LED',
      pins: [],
      pinNames: ['A', 'K'],
      totalQuantity: 3,
      estimatedPricePkr: 10,
      compatibleAlternatives: [],
      datasheetUrl: '',
      visibleMarkings: [],
      verificationSource: 'verified-catalog' as const,
      virtualLabType: 'led' as const,
      notes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'inv-r220',
      componentKey: 'resistor-220',
      customComponentId: '',
      name: '220Ω Resistor',
      modelNumber: '220R 1/4W',
      category: 'Discrete / Passive' as const,
      manufacturer: 'Generic',
      operatingVoltage: 'Any',
      logicVoltage: 'Passive',
      currentRating: '0.25W',
      specifications: '220 ohm current limiter',
      pins: [],
      pinNames: ['P1', 'P2'],
      totalQuantity: 10,
      estimatedPricePkr: 5,
      compatibleAlternatives: [],
      datasheetUrl: '',
      visibleMarkings: [],
      verificationSource: 'verified-catalog' as const,
      virtualLabType: 'resistor-220' as const,
      notes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  // Without user approval, UNO must NOT be swapped silently
  const unapprovedPlan = buildVerifiedRepairPlan({
    state: ledState,
    projectContext: { name: 'LED Blinking Project', goal: 'Blink LED' },
    inventoryContext: {
      projectId: 'proj-blink',
      inventory,
      allocations: [],
      approvedSubstitutions: {},
    },
  });

  assert.equal(unapprovedPlan.appliedSubstitutions.length, 0);
  assert.ok(unapprovedPlan.inventoryAlerts.length >= 1);
  const mcuProposal = unapprovedPlan.substitutionProposals.find((p) =>
    p.missingName.toLowerCase().includes('arduino')
  );
  assert.ok(mcuProposal);
  assert.ok(mcuProposal.alternativesInInventory.some((a) => a.inventoryItem.id === 'inv-esp32'));
  assert.equal(
    unapprovedPlan.afterState.components.some((c) => c.type === 'arduino-uno'),
    true,
    'MCU should remain Arduino UNO until user approves substitution'
  );

  // With explicit user confirmation, UNO swaps cleanly to ESP32, adapts GPIO2 + firmware, and passes ERC + simulation
  const approvedPlan = buildVerifiedRepairPlan({
    state: ledState,
    projectContext: { name: 'LED Blinking Project', goal: 'Blink LED' },
    inventoryContext: {
      projectId: 'proj-blink',
      inventory,
      allocations: [],
      approvedSubstitutions: {
        [mcuProposal.key]: 'inv-esp32',
      },
    },
  });

  assert.equal(approvedPlan.appliedSubstitutions.length, 1);
  assert.equal(approvedPlan.appliedSubstitutions[0].toInventoryId, 'inv-esp32');
  assert.equal(
    approvedPlan.afterState.components.some((c) => c.type === 'esp32-devkit'),
    true
  );
  assert.equal(approvedPlan.afterReport.passed, true, JSON.stringify(approvedPlan.afterReport.issues));
  assert.ok(approvedPlan.afterState.code.includes('GPIO2') || approvedPlan.afterState.code.includes('const int'));
});

