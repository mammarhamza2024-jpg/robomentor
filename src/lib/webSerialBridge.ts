import type { SerialLogLevel } from './serialEmulator';

export type SerialLineEnding = 'crlf' | 'lf' | 'none';

export interface UsbPortInfoLike {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface WebSerialSupportResult {
  supported: boolean;
  reason?: string;
}

const KNOWN_USB_VENDORS: Record<number, string> = {
  0x2341: 'Arduino Official USB',
  0x2a03: 'Arduino.org USB',
  0x1a86: 'WCH CH340/CH341 USB-UART',
  0x10c4: 'Silicon Labs CP210x UART',
  0x0403: 'FTDI FT232 USB-UART',
  0x303a: 'Espressif ESP32 Native USB',
  0x2e8a: 'Raspberry Pi RP2040/Pico',
  0x0483: 'STMicroelectronics ST-LINK/CDC',
  0x1b4f: 'SparkFun USB Serial',
  0x239a: 'Adafruit USB CDC',
};

export function isWebSerialSupported(nav?: {
  serial?: unknown;
  userAgent?: string;
} | null): WebSerialSupportResult {
  const targetNav =
    nav !== undefined
      ? nav
      : typeof navigator !== 'undefined'
        ? (navigator as { serial?: unknown; userAgent?: string })
        : null;

  if (!targetNav) {
    return {
      supported: false,
      reason: 'Browser environment unavailable for Web Serial.',
    };
  }

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      supported: false,
      reason: 'Web Serial requires a secure HTTPS (or localhost) context.',
    };
  }

  if (!targetNav.serial) {
    return {
      supported: false,
      reason:
        'Web Serial API is not available in this browser. Use desktop Chrome, Edge, or Opera over HTTPS/localhost, or paste a serial capture below.',
    };
  }

  return { supported: true };
}

export function formatUsbDeviceLabel(info?: UsbPortInfoLike | null): string {
  if (!info || typeof info.usbVendorId !== 'number') {
    return 'USB Serial Device';
  }
  const vidHex = `0x${info.usbVendorId.toString(16).toUpperCase().padStart(4, '0')}`;
  const pidHex =
    typeof info.usbProductId === 'number'
      ? `0x${info.usbProductId.toString(16).toUpperCase().padStart(4, '0')}`
      : '';
  const vendorName = KNOWN_USB_VENDORS[info.usbVendorId];
  if (vendorName) {
    return pidHex ? `${vendorName} (${vidHex}:${pidHex})` : `${vendorName} (${vidHex})`;
  }
  return pidHex ? `USB Serial (${vidHex}:${pidHex})` : `USB Serial (${vidHex})`;
}

export function classifySerialLogLevel(rawLine: string): SerialLogLevel {
  const line = rawLine.trim();
  if (!line) return 'info';

  if (
    /\b(guru meditation|panic|abort\(\)|brownout|stack smashing|hard fault|busfault|memmanage|segmentation fault|fatal|exception|assert failed)\b/i.test(
      line
    ) ||
    /^(?:\[?e\]?\s|e \(\d+\)|error[:\s]|\[fault\]|fail[:\s])/i.test(line)
  ) {
    return 'error';
  }

  if (
    /\b(warn(?:ing)?|timeout|nack|retry|reconnecting|underrun|overflow|low voltage)\b/i.test(line) ||
    /^(?:\[?w\]?\s|w \(\d+\))/i.test(line)
  ) {
    return 'warn';
  }

  if (
    /\b(esp-rom:|rst:0x|spi_fast_flash_boot|ets |pico-sdk|hal\]|reset vector|boot:0x)\b/i.test(
      line
    ) ||
    /^i \(\d+\) boot:/i.test(line)
  ) {
    return 'boot';
  }

  if (/^>\s/.test(line)) {
    return 'tx';
  }

  return 'rx';
}

export function createLineStreamSplitter(): {
  push: (chunk: string) => string[];
  flush: () => string | null;
} {
  let buffer = '';

  return {
    push(chunk: string): string[] {
      if (!chunk) return [];
      buffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const parts = buffer.split('\n');
      buffer = parts.pop() ?? '';
      return parts;
    },
    flush(): string | null {
      const rem = buffer;
      buffer = '';
      return rem.length > 0 ? rem : null;
    },
  };
}

export function formatTxPayload(command: string, lineEnding: SerialLineEnding): string {
  if (lineEnding === 'crlf') return `${command}\r\n`;
  if (lineEnding === 'lf') return `${command}\n`;
  return command;
}

export function buildHardwareDiagnosisPrompt(params: {
  boardName: string;
  deviceLabel: string;
  baudRate: number;
  logExcerpt: string;
  isLiveHardware: boolean;
  targetIntent: 'firmware' | 'debugging';
}): string {
  const { boardName, deviceLabel, baudRate, logExcerpt, isLiveHardware, targetIntent } = params;
  const sourceDesc = isLiveHardware
    ? `live USB serial capture from ${deviceLabel}`
    : `simulated serial monitor capture`;

  if (targetIntent === 'debugging') {
    return `Diagnose this ${sourceDesc} (@ ${baudRate} bps on ${boardName}). Identify the most likely root causes (brownouts, boot loops, I2C NACKs, timing, pin conflicts, or logic-level faults), give quick bench multimeter/oscilloscope checks, and provide the exact fix:\n\n\`\`\`log\n${logExcerpt}\n\`\`\``;
  }

  return `Analyze this ${sourceDesc} (@ ${baudRate} bps on ${boardName}) and verify initialization, serial baud/timing, peripheral handshakes, and error-handling behavior in firmware:\n\n\`\`\`log\n${logExcerpt}\n\`\`\``;
}
