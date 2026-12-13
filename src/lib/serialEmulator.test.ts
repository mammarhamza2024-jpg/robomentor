import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlankProject } from './seedData';
import {
  createInitialSimState,
  executeSerialCommand,
  extractFirmwareHints,
  generateBuildAndBootSequence,
  generateTelemetryTick,
} from './serialEmulator';

test('extracts board, baud rate, I2C addresses, and pins from project & firmware thread', () => {
  const project = createBlankProject({
    name: 'Autonomous Rover',
    goal: 'Read IMU and drive 2 motors',
    targetBoards: 'ESP32-S3 DevKitC',
    powerSourceAndRails: '3S LiPo -> 5V buck -> 3.3V LDO',
    sensorsAndActuators: 'BNO085 IMU (0x4A), Dual motor PWM',
    constraints: '100 Hz loop',
    experienceLevel: 'Intermediate',
    toolchain: 'PlatformIO',
  });

  project.threads.firmware = [
    {
      id: 'm1',
      role: 'model',
      timestamp: '2026-11-28T00:00:00Z',
      content: '```cpp\n#define SDA_PIN GPIO8\nvoid setup() { Serial.begin(921600); }\n```',
    },
  ];

  const hints = extractFirmwareHints(project);
  assert.equal(hints.baudRate, 921600);
  assert.ok(hints.i2cAddresses.includes('0x4a'));
  assert.ok(hints.detectedPins.includes('GPIO8'));
  assert.equal(hints.hasFirmwareCode, true);
});

test('generates build/boot lines, deterministic telemetry ticks, and handles interactive serial commands', () => {
  const project = createBlankProject({
    name: 'Lab Sensor Node',
    goal: 'Monitor temperature',
    targetBoards: 'STM32F401',
    powerSourceAndRails: '5V USB -> 3.3V LDO',
    sensorsAndActuators: 'SHT31 temp/rh (0x44)',
    constraints: 'Low noise',
    experienceLevel: 'Intermediate',
    toolchain: 'STM32Cube',
  });

  const boot = generateBuildAndBootSequence(project, 115200);
  assert.ok(boot.some((l) => l.level === 'build' && l.text.includes('STM32F401')));
  assert.ok(boot.some((l) => l.level === 'boot' && l.text.includes('STM32')));

  let state = createInitialSimState(project);
  const tick1 = generateTelemetryTick(project, state);
  assert.match(tick1.line.text, /\[TELEMETRY\]/);
  assert.match(tick1.line.text, /temp=/);
  state = tick1.nextState;

  const scanRes = executeSerialCommand('i2c_scan', project, state);
  assert.ok(scanRes.lines.some((l) => l.level === 'tx' && l.text.includes('i2c_scan')));
  assert.ok(scanRes.lines.some((l) => l.text.includes('0x44')));

  const faultRes = executeSerialCommand('fault_test', project, scanRes.nextState);
  assert.equal(faultRes.nextState.faultActive, true);
  assert.ok(faultRes.lines.some((l) => l.level === 'error'));

  const clearRes = executeSerialCommand('clear_fault', project, faultRes.nextState);
  assert.equal(clearRes.nextState.faultActive, false);
});
