import {
  LogicAnalyzerSnapshot,
  PLOT_CHANNEL_PALETTE,
} from './signalPlotter';
import {
  COMPONENT_DEF_MAP,
  PlacedComponent,
  VirtualPinRole,
  VirtualWire,
} from './virtualLabLibrary';

export type SimPlaybackSpeed = 0.5 | 1 | 2;

export const SIM_PLAYBACK_SPEEDS: readonly SimPlaybackSpeed[] = [0.5, 1, 2];

export const BASE_SIM_INTERVAL_MS = 220;
export const SIM_MS_PER_TICK = 50;
export const MAX_LOGIC_FRAMES = 48;

export interface GpioPinOption {
  pinKey: string;
  pinId: string;
  label: string;
  role: VirtualPinRole;
  wired: boolean;
  connectedToLabel?: string;
}

export interface DigitalPinTraceSummary {
  pinKey: string;
  pinId: string;
  label: string;
  mode: string;
  color: string;
  wired: boolean;
  connectedToLabel?: string;
  samples: number[];
  currentHigh: boolean;
  currentVoltage: number;
  currentDutyPct: number;
  risingEdges: number;
  fallingEdges: number;
  highPercent: number;
}

/**
 * Returns wall-clock timer interval (ms) for a given playback speed multiplier.
 */
export function getSimIntervalMs(speed: SimPlaybackSpeed): number {
  return Math.round(BASE_SIM_INTERVAL_MS / speed);
}

/**
 * Computes simulated elapsed time (ms) from monotonic tick count.
 */
export function getSimElapsedMs(tick: number): number {
  return Math.max(0, Math.floor(tick)) * SIM_MS_PER_TICK;
}

/**
 * Formats simulated elapsed time as a fixed-precision second string (e.g. "1.25 s").
 */
export function formatSimElapsedTime(tick: number): string {
  const sec = getSimElapsedMs(tick) / 1000;
  return `${sec.toFixed(2)} s`;
}

/**
 * Extracts traceable GPIO / bus / analog pins from the active MCU in the Virtual Lab circuit.
 * Excludes static power/ground rails; sorts wired pins first while preserving board pin order.
 */
export function extractAvailableGpioPins(
  components: PlacedComponent[],
  wires: VirtualWire[]
): GpioPinOption[] {
  const mcu = components.find((c) => COMPONENT_DEF_MAP[c.type]?.category === 'mcu');
  if (!mcu) return [];

  const def = COMPONENT_DEF_MAP[mcu.type];
  if (!def) return [];

  const compMap = new Map(components.map((c) => [c.id, c]));
  const wiredTargets = new Map<string, string>();

  for (const w of wires) {
    if (w.fromComponentId === mcu.id) {
      const target = compMap.get(w.toComponentId);
      if (target && !wiredTargets.has(w.fromPinId)) {
        wiredTargets.set(w.fromPinId, target.label);
      }
    } else if (w.toComponentId === mcu.id) {
      const target = compMap.get(w.fromComponentId);
      if (target && !wiredTargets.has(w.toPinId)) {
        wiredTargets.set(w.toPinId, target.label);
      }
    }
  }

  const options: GpioPinOption[] = [];
  for (const pin of def.pins) {
    if (pin.role === 'power' || pin.role === 'gnd') continue;
    if (pin.id === 'RESET' || pin.id === 'EN') continue;
    const connectedToLabel = wiredTargets.get(pin.id);
    options.push({
      pinKey: `${mcu.id}:${pin.id}`,
      pinId: pin.id,
      label: pin.label,
      role: pin.role,
      wired: Boolean(connectedToLabel),
      connectedToLabel,
    });
  }

  // Put wired pins first while preserving natural board pin ordering within each group
  return [
    ...options.filter((o) => o.wired),
    ...options.filter((o) => !o.wired),
  ];
}

/**
 * Chooses sensible default GPIO pins to trace (wired pins first, or top 4 digital/PWM pins).
 */
export function getDefaultTracedPinKeys(
  options: GpioPinOption[],
  maxDefault = 6
): string[] {
  const wired = options.filter((o) => o.wired);
  if (wired.length > 0) {
    return wired.slice(0, maxDefault).map((o) => o.pinKey);
  }
  return options.slice(0, Math.min(4, maxDefault)).map((o) => o.pinKey);
}

/**
 * Toggles a pinKey inside the selected trace list while keeping available pin order.
 */
export function toggleTracedPinKey(
  current: string[],
  pinKey: string,
  available?: GpioPinOption[]
): string[] {
  const exists = current.includes(pinKey);
  const nextSet = new Set(current);
  if (exists) {
    nextSet.delete(pinKey);
  } else {
    nextSet.add(pinKey);
  }
  if (!available || available.length === 0) {
    return Array.from(nextSet);
  }
  const ordered = available
    .filter((opt) => nextSet.has(opt.pinKey))
    .map((opt) => opt.pinKey);
  for (const key of nextSet) {
    if (!ordered.includes(key)) ordered.push(key);
  }
  return ordered;
}

/**
 * Reconciles selected traced pins when circuit components/wires or preset changes.
 */
export function reconcileTracedPins(
  current: string[],
  available: GpioPinOption[],
  forceReset = false
): string[] {
  if (available.length === 0) return [];
  if (forceReset) {
    return getDefaultTracedPinKeys(available);
  }
  const availableSet = new Set(available.map((a) => a.pinKey));
  const kept = current.filter((key) => availableSet.has(key));
  if (kept.length === 0) {
    return getDefaultTracedPinKeys(available);
  }
  return kept;
}

/**
 * Builds crisp digital square-wave summaries for each selected GPIO pin across captured frames.
 */
export function buildDigitalTraceSummaries(params: {
  frames: LogicAnalyzerSnapshot[];
  availablePins: GpioPinOption[];
  selectedPinKeys: string[];
}): DigitalPinTraceSummary[] {
  const { frames, availablePins, selectedPinKeys } = params;
  const optionByKey = new Map(availablePins.map((opt) => [opt.pinKey, opt]));

  return selectedPinKeys.map((pinKey, idx) => {
    const opt = optionByKey.get(pinKey);
    const color = PLOT_CHANNEL_PALETTE[idx % PLOT_CHANNEL_PALETTE.length];

    const samples: number[] = [];
    let latestFrame = frames[frames.length - 1]?.channels[pinKey];

    for (const frame of frames) {
      const ch = frame.channels[pinKey];
      if (ch) {
        latestFrame = ch;
        for (const s of ch.subSamples) {
          samples.push(s >= 0.5 ? 1 : 0);
        }
      } else {
        samples.push(0, 0, 0, 0, 0, 0, 0, 0);
      }
    }

    let risingEdges = 0;
    let fallingEdges = 0;
    let highCount = 0;
    for (let i = 0; i < samples.length; i++) {
      const val = samples[i];
      if (val === 1) highCount += 1;
      if (i > 0) {
        if (samples[i - 1] === 0 && val === 1) risingEdges += 1;
        else if (samples[i - 1] === 1 && val === 0) fallingEdges += 1;
      }
    }

    const mode =
      latestFrame?.mode ??
      (opt?.role === 'pwm'
        ? 'PWM'
        : opt?.role === 'analog'
        ? 'ANALOG'
        : opt?.role === 'i2c' || opt?.role === 'spi' || opt?.role === 'uart'
        ? 'BUS'
        : 'GPIO');

    return {
      pinKey,
      pinId: opt?.pinId || pinKey.split(':')[1] || pinKey,
      label: opt?.label || latestFrame?.label || pinKey,
      mode,
      color,
      wired: opt?.wired ?? Boolean(latestFrame),
      connectedToLabel: opt?.connectedToLabel,
      samples,
      currentHigh: latestFrame ? latestFrame.digitalHigh : false,
      currentVoltage: latestFrame ? latestFrame.voltage : 0,
      currentDutyPct: latestFrame ? latestFrame.pwmDutyPct : 0,
      risingEdges,
      fallingEdges,
      highPercent: samples.length > 0 ? Math.round((highCount / samples.length) * 100) : 0,
    };
  });
}

/**
 * Builds an SVG step-function digital waveform path (90-degree rising/falling edges).
 */
export function buildCrispDigitalWavePath(
  samples: number[],
  width: number,
  height: number
): string {
  if (samples.length === 0) return '';
  const stepX = width / samples.length;
  const yHigh = 4;
  const yLow = height - 4;
  const yFor = (val: number) => (val >= 0.5 ? yHigh : yLow);

  let d = `M 0 ${yFor(samples[0]).toFixed(1)}`;
  let prevY = yFor(samples[0]);

  for (let i = 0; i < samples.length; i++) {
    const y = yFor(samples[i]);
    const xStart = i * stepX;
    const xEnd = (i + 1) * stepX;
    if (Math.abs(y - prevY) > 0.1) {
      d += ` L ${xStart.toFixed(1)} ${y.toFixed(1)}`;
    }
    d += ` L ${xEnd.toFixed(1)} ${y.toFixed(1)}`;
    prevY = y;
  }

  return d;
}

/**
 * Filters LogicAnalyzerSnapshot frames to only the selected GPIO pinKeys for CSV export or AI analysis.
 */
export function filterFramesBySelectedPins(
  frames: LogicAnalyzerSnapshot[],
  selectedPinKeys: string[]
): LogicAnalyzerSnapshot[] {
  if (selectedPinKeys.length === 0) return frames;
  const selected = new Set(selectedPinKeys);
  return frames.map((frame) => {
    const channels: LogicAnalyzerSnapshot['channels'] = {};
    for (const [key, ch] of Object.entries(frame.channels)) {
      if (selected.has(key)) {
        channels[key] = ch;
      }
    }
    return {
      ...frame,
      channels,
    };
  });
}
