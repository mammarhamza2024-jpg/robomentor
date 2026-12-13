import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHardwareDiagnosisPrompt,
  classifySerialLogLevel,
  createLineStreamSplitter,
  formatTxPayload,
  formatUsbDeviceLabel,
  isWebSerialSupported,
} from './webSerialBridge';

test('isWebSerialSupported checks navigator.serial presence cleanly', () => {
  assert.equal(isWebSerialSupported(null).supported, false);
  assert.equal(isWebSerialSupported({}).supported, false);
  assert.equal(isWebSerialSupported({ serial: {} }).supported, true);
});

test('formatUsbDeviceLabel resolves Arduino, CH340, CP210x, and Espressif VIDs', () => {
  assert.match(
    formatUsbDeviceLabel({ usbVendorId: 0x303a, usbProductId: 0x1001 }),
    /Espressif ESP32 Native USB \(303A:1001\)|Espressif ESP32 Native USB \(0x303A:0x1001\)/
  );
  assert.match(
    formatUsbDeviceLabel({ usbVendorId: 0x1a86, usbProductId: 0x7523 }),
    /WCH CH340\/CH341/
  );
  assert.equal(formatUsbDeviceLabel(null), 'USB Serial Device');
});

test('classifySerialLogLevel detects boot banners, warnings, and hardware faults', () => {
  assert.equal(
    classifySerialLogLevel('Guru Meditation Error: Core  1 panic\'ed (LoadProhibited)'),
    'error'
  );
  assert.equal(classifySerialLogLevel('Brownout detector was triggered'), 'error');
  assert.equal(classifySerialLogLevel('WARN: I2C NACK at 0x27, retrying'), 'warn');
  assert.equal(
    classifySerialLogLevel('ESP-ROM:esp32s3-20210327  rst:0x1 (POWERON)'),
    'boot'
  );
  assert.equal(classifySerialLogLevel('temp=24.2C rh=51.0%'), 'rx');
});

test('createLineStreamSplitter buffers partial USB chunks across CRLF and LF boundaries', () => {
  const splitter = createLineStreamSplitter();
  assert.deepEqual(splitter.push('temp=23.'), []);
  assert.deepEqual(splitter.push('4C\r\nhum=55%\nERR'), ['temp=23.4C', 'hum=55%']);
  assert.equal(splitter.flush(), 'ERR');
  assert.equal(splitter.flush(), null);
});

test('formatTxPayload appends requested line endings and builds diagnosis prompt', () => {
  assert.equal(formatTxPayload('status', 'crlf'), 'status\r\n');
  assert.equal(formatTxPayload('status', 'lf'), 'status\n');
  assert.equal(formatTxPayload('status', 'none'), 'status');

  const prompt = buildHardwareDiagnosisPrompt({
    boardName: 'ESP32 DevKit',
    deviceLabel: 'Silicon Labs CP210x UART',
    baudRate: 115200,
    logExcerpt: 'Brownout detector was triggered',
    isLiveHardware: true,
    targetIntent: 'debugging',
  });
  assert.match(prompt, /live USB serial capture/);
  assert.match(prompt, /Brownout detector/);
});
