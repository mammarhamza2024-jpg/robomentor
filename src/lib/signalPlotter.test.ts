import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendTelemetrySample,
  buildLogicScopePrompt,
  buildSerialWaveformPrompt,
  captureVirtualLabLogicFrame,
  computeChannelStats,
  estimateSampleRateHz,
  exportLogicFramesToCsv,
  exportTelemetryToCsv,
  extractChannelNames,
  parseTelemetryValues,
  synthesizePinSubSamples,
} from './signalPlotter';

test('parseTelemetryValues extracts named key=value and key:value telemetry with units', () => {
  const parsed = parseTelemetryValues('[   1.420s] [TELEMETRY] dist=42cm | T=26.5C | pwm=180 | addr=0x3C');
  assert.deepEqual(parsed, { dist: 42, T: 26.5, pwm: 180 });

  const colonFmt = parseTelemetryValues('ax:-0.15, ay:0.04, az:9.81');
  assert.deepEqual(colonFmt, { ax: -0.15, ay: 0.04, az: 9.81 });
});

test('parseTelemetryValues parses bare Arduino Serial Plotter CSV/TSV numbers and ignores prose', () => {
  assert.deepEqual(parseTelemetryValues('120, 450, 98.5'), {
    ch1: 120,
    ch2: 450,
    ch3: 98.5,
  });
  assert.deepEqual(parseTelemetryValues('310\t620'), { ch1: 310, ch2: 620 });
  assert.deepEqual(parseTelemetryValues('Guru Meditation Error: Core 1 panic'), {});
  assert.deepEqual(parseTelemetryValues('> status'), {});
});

test('appendTelemetrySample and computeChannelStats track bounded rolling waveform stats', () => {
  let buf = appendTelemetrySample([], 0, { dist: 10, pwm: 100 }, 3);
  buf = appendTelemetrySample(buf, 500, { dist: 30, pwm: 200 }, 3);
  buf = appendTelemetrySample(buf, 1000, { dist: 20, pwm: 150 }, 3);
  buf = appendTelemetrySample(buf, 1500, { dist: 40, pwm: 250 }, 3);

  assert.equal(buf.length, 3);
  assert.equal(buf[0].uptimeMs, 500);
  assert.equal(estimateSampleRateHz(buf), 2);

  const channels = extractChannelNames(buf);
  assert.deepEqual(channels, ['dist', 'pwm']);

  const stats = computeChannelStats(buf, channels);
  assert.equal(stats[0].min, 20);
  assert.equal(stats[0].max, 40);
  assert.equal(stats[0].latest, 40);
  assert.equal(stats[0].avg, 30);

  const csv = exportTelemetryToCsv(buf, channels);
  assert.match(csv, /^uptime_ms,dist,pwm/);
  assert.match(csv, /1500,40,250/);

  const prompt = buildSerialWaveformPrompt({
    boardName: 'Arduino UNO',
    sampleRateHz: 2,
    stats,
    sampleCount: buf.length,
    isLiveHardware: true,
  });
  assert.match(prompt, /live USB hardware/);
  assert.match(prompt, /\| dist \| 40\.00 \| 20\.00 \| 40\.00 \| 30\.00 \| 3 \|/);
});

test('synthesizePinSubSamples and captureVirtualLabLogicFrame generate accurate PWM waveforms', () => {
  const pwm50 = synthesizePinSubSamples(
    {
      pinKey: 'mcu:D5',
      label: 'D5',
      mode: 'PWM',
      digitalHigh: true,
      pwmDutyPct: 50,
      voltage: 2.5,
    },
    1
  );
  assert.deepEqual(pwm50, [1, 1, 1, 1, 0, 0, 0, 0]);

  const gnd = synthesizePinSubSamples(
    {
      pinKey: 'mcu:GND',
      label: 'GND',
      mode: 'GND',
      digitalHigh: false,
      pwmDutyPct: 0,
      voltage: 0,
    },
    1
  );
  assert.deepEqual(gnd, [0, 0, 0, 0, 0, 0, 0, 0]);

  const frame1 = captureVirtualLabLogicFrame(
    1,
    [
      {
        pinKey: 'mcu:D5',
        label: 'D5',
        mode: 'PWM',
        digitalHigh: true,
        pwmDutyPct: 75,
        voltage: 3.75,
      },
    ],
    240
  );
  const frame2 = captureVirtualLabLogicFrame(
    2,
    [
      {
        pinKey: 'mcu:D5',
        label: 'D5',
        mode: 'PWM',
        digitalHigh: false,
        pwmDutyPct: 0,
        voltage: 0,
      },
    ],
    180
  );

  const csv = exportLogicFramesToCsv([frame1, frame2]);
  assert.match(csv, /tick,total_ma,D5_v,D5_duty_pct/);
  assert.match(csv, /1,240,3\.75,75/);

  const prompt = buildLogicScopePrompt([frame1, frame2]);
  assert.match(prompt, /peak rail load 240 mA/);
  assert.match(prompt, /0%\.\.75%/);
  assert.match(prompt, /1 edges/);
});
