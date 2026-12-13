import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCrispDigitalWavePath,
  buildDigitalTraceSummaries,
  extractAvailableGpioPins,
  filterFramesBySelectedPins,
  formatSimElapsedTime,
  getDefaultTracedPinKeys,
  getSimElapsedMs,
  getSimIntervalMs,
  reconcileTracedPins,
  SIM_MS_PER_TICK,
  toggleTracedPinKey,
} from './logicAnalyzer';
import { captureVirtualLabLogicFrame } from './signalPlotter';
import { VIRTUAL_LAB_PRESETS } from './virtualLabLibrary';

test('playback speed intervals and simulation clock formatting scale deterministically', () => {
  assert.equal(getSimIntervalMs(0.5), 440);
  assert.equal(getSimIntervalMs(1), 220);
  assert.equal(getSimIntervalMs(2), 110);

  assert.equal(getSimElapsedMs(0), 0);
  assert.equal(getSimElapsedMs(4), 4 * SIM_MS_PER_TICK);
  assert.equal(formatSimElapsedTime(0), '0.00 s');
  assert.equal(formatSimElapsedTime(5), '0.25 s');
  assert.equal(formatSimElapsedTime(20), '1.00 s');
});

test('extractAvailableGpioPins lists wired GPIO pins first and excludes power/ground rails', () => {
  const robot = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'obstacle-robot')!;
  const options = extractAvailableGpioPins(robot.state.components, robot.state.wires);

  assert.equal(options.some((o) => o.pinId === '5V' || o.pinId === 'GND1'), false);
  assert.equal(options.some((o) => o.pinId === 'D13' && o.wired), true);
  assert.equal(options.some((o) => o.pinId === 'D2' && !o.wired), true);

  // Wired pins appear before unwired pins
  const firstUnwiredIdx = options.findIndex((o) => !o.wired);
  assert.ok(firstUnwiredIdx > 0);
  for (let i = 0; i < firstUnwiredIdx; i++) {
    assert.equal(options[i].wired, true);
  }

  const defaults = getDefaultTracedPinKeys(options, 5);
  assert.equal(defaults.length, 5);
  assert.ok(defaults.every((k) => options.some((o) => o.pinKey === k && o.wired)));
});

test('toggleTracedPinKey and reconcileTracedPins preserve user pin selection cleanly', () => {
  const robot = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'obstacle-robot')!;
  const options = extractAvailableGpioPins(robot.state.components, robot.state.wires);

  let selected = ['mcu-1:D13', 'mcu-1:D5'];
  selected = toggleTracedPinKey(selected, 'mcu-1:D2', options);
  assert.deepEqual(selected, ['mcu-1:D13', 'mcu-1:D5', 'mcu-1:D2']);

  selected = toggleTracedPinKey(selected, 'mcu-1:D5', options);
  assert.deepEqual(selected, ['mcu-1:D13', 'mcu-1:D2']);

  const kept = reconcileTracedPins(selected, options, false);
  assert.deepEqual(kept, ['mcu-1:D13', 'mcu-1:D2']);

  const resetToDefaults = reconcileTracedPins(selected, options, true);
  assert.deepEqual(resetToDefaults, getDefaultTracedPinKeys(options));
});

test('buildDigitalTraceSummaries counts rising/falling edges and filters by selected pins', () => {
  const tl = VIRTUAL_LAB_PRESETS.find((p) => p.id === 'traffic-light')!;
  const options = extractAvailableGpioPins(tl.state.components, tl.state.wires);

  const frame1 = captureVirtualLabLogicFrame(
    1,
    [
      {
        pinKey: 'mcu-tl:D10',
        label: 'D10~',
        mode: 'OUTPUT',
        digitalHigh: false,
        pwmDutyPct: 0,
        voltage: 0,
      },
      {
        pinKey: 'mcu-tl:D8',
        label: 'D8',
        mode: 'OUTPUT',
        digitalHigh: true,
        pwmDutyPct: 100,
        voltage: 5,
      },
    ],
    90
  );
  const frame2 = captureVirtualLabLogicFrame(
    2,
    [
      {
        pinKey: 'mcu-tl:D10',
        label: 'D10~',
        mode: 'OUTPUT',
        digitalHigh: true,
        pwmDutyPct: 100,
        voltage: 5,
      },
      {
        pinKey: 'mcu-tl:D8',
        label: 'D8',
        mode: 'OUTPUT',
        digitalHigh: false,
        pwmDutyPct: 0,
        voltage: 0,
      },
    ],
    95
  );

  const summaries = buildDigitalTraceSummaries({
    frames: [frame1, frame2],
    availablePins: options,
    selectedPinKeys: ['mcu-tl:D10', 'mcu-tl:D2'],
  });

  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].pinId, 'D10');
  assert.equal(summaries[0].risingEdges, 1);
  assert.equal(summaries[0].fallingEdges, 0);
  assert.equal(summaries[0].highPercent, 50);
  assert.equal(summaries[0].currentHigh, true);

  // Unwired selected pin pads cleanly with LOW (0)
  assert.equal(summaries[1].pinId, 'D2');
  assert.equal(summaries[1].samples.length, 16);
  assert.equal(summaries[1].highPercent, 0);

  const path = buildCrispDigitalWavePath(summaries[0].samples, 320, 28);
  assert.ok(path.startsWith('M 0 24.0'));
  assert.ok(path.includes(' L 160.0 4.0'));

  const filtered = filterFramesBySelectedPins([frame1, frame2], ['mcu-tl:D10']);
  assert.deepEqual(Object.keys(filtered[0].channels), ['mcu-tl:D10']);
});
