import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyThermalSeverity,
  computeCircuitThermalProfile,
  temperatureToHeatHex,
  temperatureToHeatIntensity,
} from './thermalHeatmap';
import { runCircuitDiagnostics, stepVirtualSimulation } from './virtualLabEngine';
import { VIRTUAL_LAB_PRESETS } from './virtualLabLibrary';

test('unconnected components stay at ambient 25C nominal baseline with 0 mW', () => {
  const comps = [
    { id: 'u1', type: 'arduino-uno' as const, label: 'Arduino UNO', x: 100, y: 100 },
    { id: 's1', type: 'dht11' as const, label: 'DHT11', x: 300, y: 100 },
  ];
  const erc = runCircuitDiagnostics(comps, [], '');
  const report = computeCircuitThermalProfile({
    components: comps,
    wires: [],
    ercReport: erc,
    isSimRunning: false,
  });

  assert.equal(report.totalPowerMw, 0);
  assert.equal(report.peakTempC, 25);
  assert.equal(report.hotspotCount, 0);
  assert.equal(report.criticalCount, 0);
  assert.equal(report.components['u1'].severity, 'nominal');
  assert.equal(report.components['s1'].estimatedTempC, 25);
});

test('Fault Check Training Bench flags critical thermal spikes on unprotected LED, direct motor, and 5V mismatch', () => {
  const faultBench = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'fault-check-demo')!;
  const erc = runCircuitDiagnostics(
    faultBench.state.components,
    faultBench.state.wires,
    faultBench.state.code
  );
  const report = computeCircuitThermalProfile({
    components: faultBench.state.components,
    wires: faultBench.state.wires,
    ercReport: erc,
    isSimRunning: false,
  });

  assert.ok(report.criticalCount >= 2, 'Expected critical thermal faults on fault-check-demo');
  assert.ok(report.peakTempC >= 85, `Expected peakTempC >= 85, got ${report.peakTempC}`);
  assert.equal(report.components['led-f'].severity, 'critical');
  assert.equal(report.components['mot-f'].severity, 'critical');
  assert.equal(report.components['esp-f'].hasThermalFault, true);
  assert.ok(report.components['us-f'].estimatedTempC > 55);
});

test('Obstacle Avoiding Robot preset heats L298N H-bridge driver more when motors actively drive vs stop', () => {
  const robot = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'obstacle-robot')!;
  const erc = runCircuitDiagnostics(
    robot.state.components,
    robot.state.wires,
    robot.state.code
  );

  // Clear path -> motors cruise FWD
  const simRunning = stepVirtualSimulation(robot.state, 1);
  const runningReport = computeCircuitThermalProfile({
    components: robot.state.components,
    wires: robot.state.wires,
    ercReport: erc,
    simOutput: simRunning,
    isSimRunning: true,
  });

  assert.ok(
    runningReport.components['drv-1'].estimatedTempC > 40,
    'L298N H-bridge should warm up above 40C under active motor load'
  );
  assert.ok(runningReport.totalPowerMw > 1200);
  assert.ok(
    runningReport.components['drv-1'].estimatedTempC > runningReport.components['us-1'].estimatedTempC,
    'Motor driver should run hotter than ultrasonic sensor'
  );
});

test('MQ-2 gas sensor internal heater coil produces warm thermal dissipation when wired', () => {
  const comps = [
    { id: 'u1', type: 'arduino-uno' as const, label: 'Arduino UNO', x: 100, y: 100 },
    { id: 'gas1', type: 'mq2-gas' as const, label: 'MQ-2 Gas', x: 340, y: 100 },
  ];
  const wires = [
    { id: 'w1', fromComponentId: 'u1', fromPinId: '5V', toComponentId: 'gas1', toPinId: 'VCC', color: '#ef4444' },
    { id: 'w2', fromComponentId: 'u1', fromPinId: 'GND1', toComponentId: 'gas1', toPinId: 'GND', color: '#1e293b' },
  ];
  const erc = runCircuitDiagnostics(comps, wires, '');
  const report = computeCircuitThermalProfile({
    components: comps,
    wires,
    ercReport: erc,
    isSimRunning: true,
  });

  assert.equal(report.components['gas1'].powerMw, 750);
  assert.ok(report.components['gas1'].estimatedTempC >= 60);
  assert.equal(report.components['gas1'].severity, 'hot');
});

test('direct Power-to-GND short wire causes critical thermal runaway on both shorted parts', () => {
  const comps = [
    { id: 'u1', type: 'arduino-uno' as const, label: 'Arduino UNO', x: 100, y: 100 },
    { id: 'bb1', type: 'breadboard' as const, label: 'Breadboard', x: 320, y: 100 },
  ];
  const wires = [
    { id: 'wshort', fromComponentId: 'u1', fromPinId: '5V', toComponentId: 'bb1', toPinId: 'GND_IN', color: '#ef4444' },
  ];
  const erc = runCircuitDiagnostics(comps, wires, '');
  const report = computeCircuitThermalProfile({
    components: comps,
    wires,
    ercReport: erc,
    isSimRunning: false,
  });

  assert.equal(report.components['u1'].severity, 'critical');
  assert.equal(report.components['bb1'].severity, 'critical');
  assert.ok(report.components['u1'].estimatedTempC >= 105);
});

test('heat intensity and color mapping scale monotonically with temperature', () => {
  assert.equal(temperatureToHeatIntensity(25), 0);
  assert.equal(temperatureToHeatIntensity(105), 1);
  assert.equal(classifyThermalSeverity(30), 'nominal');
  assert.equal(classifyThermalSeverity(48), 'warm');
  assert.equal(classifyThermalSeverity(70), 'hot');
  assert.equal(classifyThermalSeverity(92), 'critical');
  assert.equal(temperatureToHeatHex(25).toLowerCase(), '#0284c7');
  assert.equal(temperatureToHeatHex(110).toLowerCase(), '#dc2626');
});
