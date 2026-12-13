import type { PinRuntimeTelemetry } from './virtualLabEngine';

export interface TelemetryPoint {
  uptimeMs: number;
  values: Record<string, number>;
}

export interface ChannelStats {
  name: string;
  color: string;
  latest: number;
  min: number;
  max: number;
  avg: number;
  count: number;
}

export interface LogicChannelFrame {
  tick: number;
  pinKey: string;
  label: string;
  mode: PinRuntimeTelemetry['mode'];
  digitalHigh: boolean;
  pwmDutyPct: number;
  voltage: number;
  /** 8 sub-samples (0 or 1) representing the waveform shape inside this tick */
  subSamples: number[];
}

export interface LogicAnalyzerSnapshot {
  tick: number;
  totalDrawMa: number;
  channels: Record<string, LogicChannelFrame>;
}

export const PLOT_CHANNEL_PALETTE = [
  '#38bdf8', // sky-400
  '#34d399', // emerald-400
  '#fbbf24', // amber-400
  '#f472b6', // pink-400
  '#a78bfa', // violet-400
  '#fb7185', // rose-400
  '#2dd4bf', // teal-400
  '#facc15', // yellow-400
];

const IGNORED_KEYS = new Set([
  'ms',
  'tick',
  'baud',
  'bps',
  '0x',
  'i2c',
  'gpio',
  'pin',
]);

/**
 * Parses numeric telemetry channels from real UART / Arduino Serial Plotter lines.
 * Supports:
 * - Named key=val / key:val pairs: "dist=42cm | pwm=180", "temp:25.4,hum:52.1"
 * - Bare CSV / TSV / space-separated numeric frames: "412, 520, 610" or "412\t520"
 * Ignores boot logs, timestamps like [0.123s], hex addresses, and TX echo lines.
 */
export function parseTelemetryValues(rawLine: string): Record<string, number> {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.startsWith('>') || trimmed.startsWith('[USB BRIDGE]')) {
    return {};
  }

  // Strip leading timestamp "[   1.234s]" or log tag "[TELEMETRY]"
  const cleaned = trimmed
    .replace(/^\[\s*\d+(?:\.\d+)?s\s*\]\s*/i, '')
    .replace(/^\[[A-Z0-9 _-]{2,20}\]\s*/i, '')
    .trim();

  if (!cleaned) return {};

  const result: Record<string, number> = {};

  // 1. Try named key=value or key:value pairs (Arduino Serial Plotter & structured telemetry)
  const kvRegex =
    /([A-Za-z][A-Za-z0-9_.-]{0,23})\s*[:=]\s*(?!0[xX][0-9a-fA-F])(-?\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = kvRegex.exec(cleaned)) !== null) {
    const key = match[1].trim();
    const num = Number(match[2]);
    if (!Number.isFinite(num)) continue;
    if (IGNORED_KEYS.has(key.toLowerCase())) continue;
    result[key] = num;
  }

  if (Object.keys(result).length > 0) {
    return result;
  }

  // 2. Fall back to bare Arduino Serial Plotter numeric frames (e.g. "123, 456, 789" or "123\t456")
  // Reject lines containing prose letters, hex prefixes, or IP/version strings
  if (/[A-Za-z_/#]/.test(cleaned)) {
    return {};
  }

  const tokens = cleaned
    .split(/[\s,;|\t]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0 || tokens.length > 8) {
    return {};
  }

  const nums: number[] = [];
  for (const tok of tokens) {
    if (!/^-?\d+(?:\.\d+)?$/.test(tok)) {
      return {};
    }
    const n = Number(tok);
    if (!Number.isFinite(n)) return {};
    nums.push(n);
  }

  nums.forEach((n, idx) => {
    result[`ch${idx + 1}`] = n;
  });

  return result;
}

/**
 * Appends parsed telemetry to a bounded rolling history buffer.
 */
export function appendTelemetrySample(
  history: TelemetryPoint[],
  uptimeMs: number,
  values: Record<string, number>,
  maxPoints = 140
): TelemetryPoint[] {
  if (Object.keys(values).length === 0) return history;
  const next = [...history, { uptimeMs, values }];
  if (next.length > maxPoints) {
    return next.slice(next.length - maxPoints);
  }
  return next;
}

/**
 * Extracts ordered channel names seen across the rolling buffer (max 8 channels).
 */
export function extractChannelNames(history: TelemetryPoint[]): string[] {
  const seen = new Set<string>();
  for (const pt of history) {
    for (const key of Object.keys(pt.values)) {
      seen.add(key);
      if (seen.size >= 8) return Array.from(seen);
    }
  }
  return Array.from(seen);
}

/**
 * Computes summary statistics per numeric channel for display and AI diagnosis.
 */
export function computeChannelStats(
  history: TelemetryPoint[],
  channelNames: string[]
): ChannelStats[] {
  return channelNames.map((name, idx) => {
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let count = 0;
    let latest = 0;

    for (const pt of history) {
      const val = pt.values[name];
      if (typeof val !== 'number' || !Number.isFinite(val)) continue;
      if (val < min) min = val;
      if (val > max) max = val;
      sum += val;
      count += 1;
      latest = val;
    }

    return {
      name,
      color: PLOT_CHANNEL_PALETTE[idx % PLOT_CHANNEL_PALETTE.length],
      latest: count > 0 ? latest : 0,
      min: count > 0 ? min : 0,
      max: count > 0 ? max : 0,
      avg: count > 0 ? sum / count : 0,
      count,
    };
  });
}

/**
 * Estimates sample rate (Hz) from monotonic uptime timestamps.
 */
export function estimateSampleRateHz(history: TelemetryPoint[]): number {
  if (history.length < 2) return 0;
  const first = history[0].uptimeMs;
  const last = history[history.length - 1].uptimeMs;
  const spanSec = (last - first) / 1000;
  if (spanSec <= 0.01) return 0;
  return Number(((history.length - 1) / spanSec).toFixed(1));
}

/**
 * Generates an 8-point deterministic sub-sample pattern for a digital/PWM/bus pin tick.
 */
export function synthesizePinSubSamples(
  pin: PinRuntimeTelemetry,
  tick: number
): number[] {
  if (pin.mode === 'POWER') return [1, 1, 1, 1, 1, 1, 1, 1];
  if (pin.mode === 'GND') return [0, 0, 0, 0, 0, 0, 0, 0];
  if (pin.mode === 'BUS') {
    // Clocked serial/I2C activity burst pattern alternating with idle high
    const phase = tick % 2 === 0;
    return phase ? [1, 0, 1, 0, 1, 1, 0, 1] : [1, 1, 0, 1, 0, 1, 1, 1];
  }
  if (pin.mode === 'ANALOG') {
    const level = Math.max(0, Math.min(1, pin.pwmDutyPct / 100));
    return Array.from({ length: 8 }, () => level);
  }
  // Digital / PWM
  const duty = Math.max(0, Math.min(100, pin.pwmDutyPct));
  if (duty <= 0) return [0, 0, 0, 0, 0, 0, 0, 0];
  if (duty >= 100) return [1, 1, 1, 1, 1, 1, 1, 1];
  const highSlots = Math.max(1, Math.min(7, Math.round((duty / 100) * 8)));
  return Array.from({ length: 8 }, (_, idx) => (idx < highSlots ? 1 : 0));
}

/**
 * Records a Logic Analyzer snapshot from a Virtual Lab simulation tick.
 */
export function captureVirtualLabLogicFrame(
  tick: number,
  pinTelemetry: PinRuntimeTelemetry[],
  totalDrawMa: number
): LogicAnalyzerSnapshot {
  const channels: Record<string, LogicChannelFrame> = {};
  for (const pin of pinTelemetry) {
    channels[pin.pinKey] = {
      tick,
      pinKey: pin.pinKey,
      label: pin.label,
      mode: pin.mode,
      digitalHigh: pin.digitalHigh,
      pwmDutyPct: pin.pwmDutyPct,
      voltage: pin.voltage,
      subSamples: synthesizePinSubSamples(pin, tick),
    };
  }
  return {
    tick,
    totalDrawMa,
    channels,
  };
}

/**
 * Exports numeric serial telemetry buffer to CSV format.
 */
export function exportTelemetryToCsv(
  history: TelemetryPoint[],
  channelNames: string[]
): string {
  const header = ['uptime_ms', ...channelNames].join(',');
  const rows = history.map((pt) => {
    const vals = channelNames.map((ch) =>
      typeof pt.values[ch] === 'number' ? String(pt.values[ch]) : ''
    );
    return [pt.uptimeMs, ...vals].join(',');
  });
  return [header, ...rows].join('\n');
}

/**
 * Exports Virtual Lab logic analyzer snapshots to CSV format.
 */
export function exportLogicFramesToCsv(frames: LogicAnalyzerSnapshot[]): string {
  const pinOrder: string[] = [];
  const pinLabels = new Map<string, string>();
  for (const frame of frames) {
    for (const [key, ch] of Object.entries(frame.channels)) {
      if (!pinLabels.has(key)) {
        pinOrder.push(key);
        pinLabels.set(key, ch.label);
      }
    }
  }
  const header = [
    'tick',
    'total_ma',
    ...pinOrder.map((k) => `${pinLabels.get(k) || k}_v`),
    ...pinOrder.map((k) => `${pinLabels.get(k) || k}_duty_pct`),
  ].join(',');

  const rows = frames.map((frame) => {
    const voltages = pinOrder.map((k) =>
      frame.channels[k] ? frame.channels[k].voltage.toFixed(2) : ''
    );
    const duties = pinOrder.map((k) =>
      frame.channels[k] ? String(frame.channels[k].pwmDutyPct) : ''
    );
    return [frame.tick, frame.totalDrawMa, ...voltages, ...duties].join(',');
  });

  return [header, ...rows].join('\n');
}

/**
 * Builds an engineering prompt summarizing captured telemetry waveforms for AI analysis.
 */
export function buildSerialWaveformPrompt(params: {
  boardName: string;
  sampleRateHz: number;
  stats: ChannelStats[];
  sampleCount: number;
  isLiveHardware: boolean;
}): string {
  const rows = params.stats
    .map(
      (s) =>
        `| ${s.name} | ${s.latest.toFixed(2)} | ${s.min.toFixed(2)} | ${s.max.toFixed(2)} | ${s.avg.toFixed(2)} | ${s.count} |`
    )
    .join('\n');

  return `Analyze this ${
    params.isLiveHardware ? 'live USB hardware' : 'simulated'
  } serial telemetry waveform captured on **${params.boardName}** (${
    params.sampleCount
  } frames, ~${params.sampleRateHz} Hz):

| Channel | Latest | Min | Max | Mean | Samples |
| --- | --- | --- | --- | --- | --- |
${rows}

Inspect signal stability, noise/spikes, saturation or stuck-at values, and sampling cadence. Recommend concrete filtering (moving average, median, or RC low-pass), threshold tuning, or firmware timing adjustments.`;
}

/**
 * Builds an engineering prompt summarizing Virtual Lab Logic Analyzer captures.
 */
export function buildLogicScopePrompt(frames: LogicAnalyzerSnapshot[]): string {
  const latest = frames[frames.length - 1];
  if (!latest) return 'Inspect Virtual Lab logic timing.';

  const pinSummaries = Object.values(latest.channels).map((ch) => {
    const history = frames.map((f) => f.channels[ch.pinKey]).filter(Boolean);
    const duties = history.map((h) => h.pwmDutyPct);
    const minDuty = Math.min(...duties);
    const maxDuty = Math.max(...duties);
    const transitions = history.reduce(
      (acc, h, idx) =>
        idx > 0 && h.digitalHigh !== history[idx - 1].digitalHigh ? acc + 1 : acc,
      0
    );
    return `| ${ch.label} | ${ch.mode} | ${ch.voltage.toFixed(2)}V | ${minDuty}%..${maxDuty}% | ${transitions} edges |`;
  });

  const maxMa = Math.max(...frames.map((f) => f.totalDrawMa));

  return `Analyze this Virtual Lab Logic Analyzer capture across ${frames.length} simulation ticks (peak rail load ${maxMa} mA):

| Pin | Mode | Latest Voltage | Duty Range | Transitions |
| --- | --- | --- | --- | --- |
${pinSummaries.join('\n')}

Verify whether PWM outputs, I2C/bus activity, and digital control lines match expected hardware behavior, and flag any stuck pins, missing transitions, or power-budget risks.`;
}
