import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Cpu,
  Download,
  Play,
  RotateCcw,
  Send,
  Square,
  Stethoscope,
  Terminal,
  Trash2,
  Unplug,
  Usb,
  Wrench,
} from 'lucide-react';
import { Project } from '../types/workspace';
import {
  createInitialSimState,
  executeSerialCommand,
  extractFirmwareHints,
  generateBuildAndBootSequence,
  generateTelemetryTick,
  SerialLine,
  SerialSimState,
} from '../lib/serialEmulator';
import {
  buildHardwareDiagnosisPrompt,
  classifySerialLogLevel,
  createLineStreamSplitter,
  formatTxPayload,
  formatUsbDeviceLabel,
  isWebSerialSupported,
  SerialLineEnding,
  UsbPortInfoLike,
} from '../lib/webSerialBridge';
import {
  appendTelemetrySample,
  buildSerialWaveformPrompt,
  computeChannelStats,
  estimateSampleRateHz,
  exportTelemetryToCsv,
  extractChannelNames,
  parseTelemetryValues,
  TelemetryPoint,
} from '../lib/signalPlotter';
import { SerialPlotterPanel } from './SerialPlotterPanel';

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  getInfo?: () => UsbPortInfoLike;
  setSignals?: (signals: {
    dataTerminalReady?: boolean;
    requestToSend?: boolean;
  }) => Promise<void>;
  readable?: ReadableStream<Uint8Array> | null;
  writable?: WritableStream<Uint8Array> | null;
}

interface NavigatorWithSerial {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

interface FirmwareSerialEmulatorProps {
  project: Project;
  activeSection?: 'firmware' | 'debugging';
  onSendLogToAgent: (logPrompt: string) => void;
  onSendLogToDebugging?: (logPrompt: string) => void;
  disabled?: boolean;
}

const BAUD_OPTIONS = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

const LEVEL_STYLES: Record<SerialLine['level'], string> = {
  build: 'text-sky-300',
  boot: 'text-cyan-300',
  info: 'text-slate-200',
  warn: 'text-amber-300',
  error: 'text-rose-400 font-semibold',
  tx: 'text-emerald-300 font-semibold',
  rx: 'text-slate-100',
};

function formatUptime(ms: number): string {
  const secs = (ms / 1000).toFixed(3);
  return `[${secs.padStart(8, ' ')}s]`;
}

export const FirmwareSerialEmulator: React.FC<FirmwareSerialEmulatorProps> = ({
  project,
  activeSection = 'firmware',
  onSendLogToAgent,
  onSendLogToDebugging,
  disabled = false,
}) => {
  const hints = useMemo(() => extractFirmwareHints(project), [project]);
  const serialSupport = useMemo(() => isWebSerialSupported(), []);

  const [expanded, setExpanded] = useState(true);
  const [bridgeMode, setBridgeMode] = useState<'sim' | 'usb'>(
    activeSection === 'debugging' ? 'usb' : 'sim'
  );
  const [viewMode, setViewMode] = useState<'console' | 'plotter' | 'split'>('console');
  const [baudRate, setBaudRate] = useState<number>(hints.baudRate);
  const [lineEnding, setLineEnding] = useState<SerialLineEnding>('crlf');
  const [showTimestamps, setShowTimestamps] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [lines, setLines] = useState<SerialLine[]>([]);
  const [plotHistory, setPlotHistory] = useState<TelemetryPoint[]>([]);
  const [plotPaused, setPlotPaused] = useState(false);
  const [simState, setSimState] = useState<SerialSimState>(() => createInitialSimState(project));
  const [txInput, setTxInput] = useState('');

  // Web Serial Hardware Bridge State
  const [usbStatus, setUsbStatus] = useState<'disconnected' | 'connecting' | 'connected'>(
    'disconnected'
  );
  const [usbDeviceLabel, setUsbDeviceLabel] = useState<string>('');
  const [usbError, setUsbError] = useState<string | null>(null);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteBuffer, setPasteBuffer] = useState('');

  const logBottomRef = useRef<HTMLDivElement | null>(null);
  const simStateRef = useRef(simState);
  simStateRef.current = simState;
  const plotPausedRef = useRef(plotPaused);
  plotPausedRef.current = plotPaused;

  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const usbStartTimeRef = useRef<number>(Date.now());
  const usbClosingRef = useRef<boolean>(false);

  const ingestTelemetryLine = useCallback((text: string, uptimeMs: number) => {
    if (plotPausedRef.current) return;
    const vals = parseTelemetryValues(text);
    if (Object.keys(vals).length === 0) return;
    setPlotHistory((prev) => appendTelemetrySample(prev, uptimeMs, vals));
  }, []);

  const appendUsbLine = useCallback(
    (text: string, levelOverride?: SerialLine['level']) => {
      const clean = text.replace(/\r$/, '');
      if (!clean.trim()) return;
      const elapsed = Math.max(0, Date.now() - usbStartTimeRef.current);
      const level = levelOverride || classifySerialLogLevel(clean);
      setLines((prev) => [
        ...prev.slice(-240),
        {
          id: `usb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          uptimeMs: elapsed,
          level,
          text: clean,
        },
      ]);
      if (level !== 'tx' && level !== 'boot') {
        ingestTelemetryLine(clean, elapsed);
      }
    },
    [ingestTelemetryLine]
  );

  const disconnectUsb = useCallback(async () => {
    usbClosingRef.current = true;
    try {
      if (readerRef.current) {
        try {
          await readerRef.current.cancel();
        } catch {
          // Ignore cancel error on closed stream
        }
        try {
          readerRef.current.releaseLock();
        } catch {
          // Ignore releaseLock errors
        }
        readerRef.current = null;
      }
      if (portRef.current) {
        try {
          await portRef.current.close();
        } catch {
          // Ignore close errors
        }
        portRef.current = null;
      }
    } finally {
      setUsbStatus('disconnected');
      setUsbDeviceLabel('');
    }
  }, []);

  // Reset console cleanly when switching projects
  useEffect(() => {
    void disconnectUsb();
    setIsRunning(false);
    setLines([]);
    setPlotHistory([]);
    setPlotPaused(false);
    setUsbError(null);
    const fresh = createInitialSimState(project);
    setSimState(fresh);
    setBaudRate(extractFirmwareHints(project).baudRate);
  }, [project.id, disconnectUsb]);

  // Cleanup USB serial port on unmount
  useEffect(() => {
    return () => {
      void disconnectUsb();
    };
  }, [disconnectUsb]);

  // Sync default mode when navigating between Firmware and Debugging
  useEffect(() => {
    if (usbStatus === 'disconnected' && !isRunning) {
      setBridgeMode(activeSection === 'debugging' ? 'usb' : 'sim');
    }
  }, [activeSection, usbStatus, isRunning]);

  // Periodic telemetry tick when running in Simulated mode
  useEffect(() => {
    if (!isRunning || bridgeMode !== 'sim') return;
    const timer = window.setInterval(() => {
      const { line, nextState } = generateTelemetryTick(project, simStateRef.current);
      setSimState(nextState);
      setLines((prev) => [...prev.slice(-180), line]);
      ingestTelemetryLine(line.text, line.uptimeMs);
    }, 1100);
    return () => window.clearInterval(timer);
  }, [isRunning, bridgeMode, project, ingestTelemetryLine]);

  useEffect(() => {
    if (expanded && lines.length > 0) {
      logBottomRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [lines.length, expanded]);

  const handleConnectUsb = async () => {
    setUsbError(null);
    if (!serialSupport.supported) {
      setUsbError(
        serialSupport.reason ||
          'Web Serial is not supported in this browser. Use desktop Chrome or Edge.'
      );
      return;
    }

    const nav = navigator as unknown as NavigatorWithSerial;
    if (!nav.serial) return;

    try {
      setUsbStatus('connecting');
      const port = await nav.serial.requestPort();
      await port.open({ baudRate });

      portRef.current = port;
      usbClosingRef.current = false;
      usbStartTimeRef.current = Date.now();
      const label = formatUsbDeviceLabel(port.getInfo?.());
      setUsbDeviceLabel(label);
      setUsbStatus('connected');
      setBridgeMode('usb');
      setIsRunning(false);

      appendUsbLine(
        `[USB BRIDGE] Connected to ${label} @ ${baudRate} bps (8N1)`,
        'boot'
      );

      if (port.readable) {
        const reader = port.readable.getReader();
        readerRef.current = reader;
        const decoder = new TextDecoder();
        const splitter = createLineStreamSplitter();

        void (async () => {
          try {
            while (!usbClosingRef.current) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value) {
                const text = decoder.decode(value, { stream: true });
                const completeLines = splitter.push(text);
                for (const l of completeLines) {
                  appendUsbLine(l);
                }
              }
            }
            const rem = splitter.flush();
            if (rem) appendUsbLine(rem);
          } catch (readErr) {
            if (!usbClosingRef.current) {
              const msg =
                readErr instanceof Error ? readErr.message : 'USB serial read interrupted.';
              setUsbError(msg);
              appendUsbLine(`[USB BRIDGE] Read stopped: ${msg}`, 'warn');
            }
          } finally {
            try {
              reader.releaseLock();
            } catch {
              // Ignore
            }
            readerRef.current = null;
            if (!usbClosingRef.current) {
              await disconnectUsb();
            }
          }
        })();
      }
    } catch (err) {
      setUsbStatus('disconnected');
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        setUsbError('No USB serial device selected.');
      } else if (err instanceof DOMException && err.name === 'SecurityError') {
        setUsbError(
          'Browser blocked Web Serial inside this embedded frame. Open the Shared App URL directly in desktop Chrome/Edge to use USB, or click "Paste Log" to inspect hardware logs.'
        );
      } else {
        setUsbError(
          err instanceof Error ? err.message : 'Unable to open USB serial port.'
        );
      }
    }
  };

  const handleResetUsbHardware = async () => {
    const port = portRef.current;
    if (!port?.setSignals) return;
    try {
      await port.setSignals({ dataTerminalReady: false, requestToSend: true });
      await new Promise((r) => setTimeout(r, 120));
      await port.setSignals({ dataTerminalReady: true, requestToSend: false });
      appendUsbLine('[USB BRIDGE] Pulsed DTR/RTS hardware reset', 'boot');
    } catch (err) {
      setUsbError(
        err instanceof Error ? err.message : 'Device did not accept DTR/RTS reset signal.'
      );
    }
  };

  const handleStartOrToggleSim = () => {
    if (isRunning) {
      setIsRunning(false);
      return;
    }
    if (lines.length === 0) {
      const bootLines = generateBuildAndBootSequence(project, baudRate);
      const baseState = createInitialSimState(project);
      baseState.uptimeMs = bootLines[bootLines.length - 1]?.uptimeMs || 220;
      setSimState(baseState);
      setLines(bootLines);
    }
    setIsRunning(true);
  };

  const handleResetSimMcu = () => {
    const bootLines = generateBuildAndBootSequence(project, baudRate);
    const fresh = createInitialSimState(project);
    fresh.uptimeMs = bootLines[bootLines.length - 1]?.uptimeMs || 220;
    setSimState(fresh);
    setLines(bootLines);
    setIsRunning(true);
  };

  const handleClear = () => {
    setLines([]);
    setPlotHistory([]);
  };

  const handleSendCommand = async (cmdOverride?: string) => {
    const cmd = (cmdOverride ?? txInput).trim();
    if (!cmd) return;
    if (!cmdOverride) setTxInput('');

    if (bridgeMode === 'usb') {
      const port = portRef.current;
      if (!port?.writable) {
        setUsbError('Connect a USB device first to transmit serial commands.');
        return;
      }
      try {
        const writer = port.writable.getWriter();
        try {
          const encoded = new TextEncoder().encode(formatTxPayload(cmd, lineEnding));
          await writer.write(encoded);
          appendUsbLine(`> ${cmd}`, 'tx');
        } finally {
          writer.releaseLock();
        }
      } catch (err) {
        setUsbError(err instanceof Error ? err.message : 'Failed to write to USB serial port.');
      }
      return;
    }

    let currentLines = lines;
    let currentState = simStateRef.current;

    if (currentLines.length === 0) {
      const bootLines = generateBuildAndBootSequence(project, baudRate);
      currentLines = bootLines;
      currentState = {
        ...createInitialSimState(project),
        uptimeMs: bootLines[bootLines.length - 1]?.uptimeMs || 220,
      };
    }

    const result = executeSerialCommand(cmd, project, currentState);
    setSimState(result.nextState);
    setLines([...currentLines, ...result.lines].slice(-200));
    result.lines.forEach((l) => {
      if (l.level !== 'tx' && l.level !== 'boot') {
        ingestTelemetryLine(l.text, l.uptimeMs);
      }
    });
  };

  const handleImportPastedLog = () => {
    const raw = pasteBuffer.trim();
    if (!raw) return;
    const rawLines = raw.split(/\r?\n/);
    const imported: SerialLine[] = rawLines
      .filter((l) => l.trim().length > 0)
      .slice(-200)
      .map((l, idx) => ({
        id: `imp-${Date.now()}-${idx}`,
        uptimeMs: idx * 50,
        level: classifySerialLogLevel(l),
        text: l,
      }));
    let importedPlot: TelemetryPoint[] = [];
    for (const item of imported) {
      const vals = parseTelemetryValues(item.text);
      importedPlot = appendTelemetrySample(importedPlot, item.uptimeMs, vals);
    }
    setLines(imported);
    setPlotHistory(importedPlot);
    if (importedPlot.length >= 2) {
      setViewMode('split');
    }
    setPasteBuffer('');
    setPasteModalOpen(false);
    setBridgeMode('usb');
    setUsbError(null);
  };

  const channelNames = useMemo(() => extractChannelNames(plotHistory), [plotHistory]);
  const channelStats = useMemo(
    () => computeChannelStats(plotHistory, channelNames),
    [plotHistory, channelNames]
  );
  const sampleRateHz = useMemo(() => estimateSampleRateHz(plotHistory), [plotHistory]);

  const handleExportPlotCsv = () => {
    if (plotHistory.length === 0 || channelNames.length === 0) return;
    const csv = exportTelemetryToCsv(plotHistory, channelNames);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(project.context.name || 'telemetry').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-plotter.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAnalyzeWaveform = () => {
    if (plotHistory.length === 0 || channelStats.length === 0 || disabled) return;
    const prompt = buildSerialWaveformPrompt({
      boardName: usbDeviceLabel || hints.boardName,
      sampleRateHz,
      stats: channelStats,
      sampleCount: plotHistory.length,
      isLiveHardware: bridgeMode === 'usb',
    });
    if (activeSection === 'debugging' && onSendLogToDebugging) {
      onSendLogToDebugging(prompt);
    } else {
      onSendLogToAgent(prompt);
    }
  };

  const handleDownloadLog = () => {
    if (lines.length === 0) return;
    const content = lines
      .map((l) => `${showTimestamps ? `${formatUptime(l.uptimeMs)} ` : ''}${l.text}`)
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(project.context.name || 'serial').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${bridgeMode}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const buildLogExcerpt = () =>
    lines
      .slice(-40)
      .map((l) => `${showTimestamps ? `${formatUptime(l.uptimeMs)} ` : ''}${l.text}`)
      .join('\n');

  const handleAnalyzeWithAgent = (intent: 'firmware' | 'debugging') => {
    if (lines.length === 0 || disabled) return;
    const prompt = buildHardwareDiagnosisPrompt({
      boardName: hints.boardName,
      deviceLabel: usbDeviceLabel || hints.boardName,
      baudRate,
      logExcerpt: buildLogExcerpt(),
      isLiveHardware: bridgeMode === 'usb',
      targetIntent: intent,
    });
    if (intent === 'debugging' && onSendLogToDebugging) {
      onSendLogToDebugging(prompt);
    } else {
      onSendLogToAgent(prompt);
    }
  };

  return (
    <section
      className="rounded-lg border border-slate-800 bg-slate-950 text-slate-100 overflow-hidden"
      data-testid="firmware-serial-emulator"
      aria-label="Serial Monitor and Web Serial Hardware Bridge"
    >
      {/* Header Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-900 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-white hover:text-sky-300 transition-colors"
            aria-expanded={expanded}
          >
            {expanded ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <Terminal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="whitespace-nowrap">Serial Monitor &amp; USB Bridge</span>
          </button>

          {/* Segmented Mode Switch: Simulated vs Real USB Hardware */}
          <div
            className="inline-flex items-center p-0.5 bg-slate-950 border border-slate-800 rounded-md"
            role="tablist"
            aria-label="Serial connection mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={bridgeMode === 'sim'}
              onClick={() => setBridgeMode('sim')}
              data-testid="serial-mode-sim"
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                bridgeMode === 'sim'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Simulated
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bridgeMode === 'usb'}
              onClick={() => setBridgeMode('usb')}
              data-testid="serial-mode-usb"
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                bridgeMode === 'usb'
                  ? 'bg-sky-700 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Usb className="w-3 h-3" />
              <span>USB Hardware</span>
            </button>
          </div>

          {/* Console vs Plotter vs Split View Switch */}
          <div
            className="inline-flex items-center p-0.5 bg-slate-950 border border-slate-800 rounded-md"
            role="tablist"
            aria-label="Serial output view"
          >
            {(['console', 'plotter', 'split'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={viewMode === mode}
                onClick={() => setViewMode(mode)}
                data-testid={`serial-view-${mode}`}
                className={`px-2 py-0.5 text-[11px] font-medium rounded capitalize transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === mode
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <span className="hidden md:inline text-xs font-mono text-slate-400 truncate max-w-[240px] tabular-nums">
            {usbStatus === 'connected' && usbDeviceLabel
              ? `${usbDeviceLabel} · ${baudRate} bps`
              : `${hints.boardName} · ${baudRate} bps`}
          </span>

          {(isRunning || usbStatus === 'connected') && (
            <span className="text-[11px] font-mono text-emerald-400 whitespace-nowrap">
              {usbStatus === 'connected' ? 'USB Connected' : 'Streaming'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label htmlFor="serial-baud-select" className="sr-only">
            Baud rate
          </label>
          <select
            id="serial-baud-select"
            value={baudRate}
            disabled={usbStatus === 'connected'}
            onChange={(e) => setBaudRate(Number(e.target.value))}
            className="px-2 py-1 text-[11px] font-mono tabular-nums bg-slate-800 text-slate-200 border border-slate-700 rounded focus:outline-none focus:border-sky-500 disabled:opacity-50"
          >
            {BAUD_OPTIONS.map((b) => (
              <option key={b} value={b}>
                {b} baud
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowTimestamps((v) => !v)}
            className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
              showTimestamps
                ? 'bg-slate-800 text-sky-300 border-sky-700/70'
                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="Toggle uptime timestamps"
          >
            Time
          </button>

          {bridgeMode === 'usb' ? (
            <>
              {usbStatus === 'connected' ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleResetUsbHardware()}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded transition-colors whitespace-nowrap"
                    title="Pulse DTR/RTS to reset Arduino or ESP32 over USB"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span className="hidden sm:inline">Reset Board</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void disconnectUsb()}
                    data-testid="usb-disconnect-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-100 bg-rose-700 hover:bg-rose-800 border border-rose-600 rounded transition-colors whitespace-nowrap"
                  >
                    <Unplug className="w-3 h-3" />
                    <span>Disconnect</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleConnectUsb()}
                    disabled={usbStatus === 'connecting'}
                    data-testid="usb-connect-btn"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-600 border border-emerald-500 rounded transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <Usb className="w-3.5 h-3.5" />
                    <span>{usbStatus === 'connecting' ? 'Connecting...' : 'Connect USB'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteModalOpen((v) => !v)}
                    data-testid="usb-paste-log-btn"
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded transition-colors whitespace-nowrap"
                    title="Paste captured serial monitor text from Arduino IDE or PuTTY"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    <span className="hidden sm:inline">Paste Log</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleStartOrToggleSim}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                  isRunning
                    ? 'bg-amber-600/20 text-amber-200 border-amber-500/60 hover:bg-amber-600/30'
                    : 'bg-sky-600 hover:bg-sky-700 text-white border-sky-500'
                }`}
              >
                {isRunning ? (
                  <>
                    <Square className="w-3 h-3 fill-current" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 fill-current" />
                    <span>{lines.length > 0 ? 'Resume' : 'Run Build & Serial'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleResetSimMcu}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded transition-colors whitespace-nowrap"
                title="Reset MCU & rebuild"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">Reset MCU</span>
              </button>
            </>
          )}

          {lines.length > 0 && (
            <button
              type="button"
              onClick={handleDownloadLog}
              className="p-1.5 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded transition-colors"
              aria-label="Download serial log"
              title="Download .log file"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleClear}
            className="p-1.5 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded transition-colors"
            aria-label="Clear serial console"
            title="Clear serial console"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* USB Error / Support Notice */}
            {bridgeMode === 'usb' && (usbError || !serialSupport.supported) && (
              <div
                className="px-4 py-2.5 bg-amber-950/70 border-b border-amber-800/70 text-xs text-amber-200 flex items-start justify-between gap-3"
                data-testid="usb-serial-notice"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{usbError || serialSupport.reason}</span>
                </div>
                {usbError && (
                  <button
                    type="button"
                    onClick={() => setUsbError(null)}
                    className="text-amber-300 hover:text-white text-[11px] font-mono shrink-0"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            )}

            {/* Paste Real Hardware Log Panel */}
            {pasteModalOpen && (
              <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-200 font-medium">
                  <span>Paste hardware serial log from Arduino IDE, PlatformIO, or PuTTY</span>
                  <button
                    type="button"
                    onClick={() => setPasteModalOpen(false)}
                    className="text-slate-400 hover:text-white text-[11px]"
                  >
                    Cancel
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={pasteBuffer}
                  onChange={(e) => setPasteBuffer(e.target.value)}
                  placeholder="Paste ESP32 Guru Meditation panic, Arduino Serial output, or I2C scanner log lines here..."
                  className="w-full rounded bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleImportPastedLog}
                    disabled={!pasteBuffer.trim()}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-600 disabled:bg-slate-800 disabled:text-slate-500 rounded transition-colors"
                  >
                    Load into Serial Console
                  </button>
                </div>
              </div>
            )}

            {/* UART Output Viewport (shown in Console & Split views) */}
            {viewMode !== 'plotter' && (
              <div
                className={`${
                  viewMode === 'split' ? 'h-32' : 'h-40'
                } overflow-y-auto dark-scrollbar px-3 py-2 font-mono text-xs leading-snug tabular-nums bg-slate-950 space-y-0.5`}
                data-testid="serial-output-viewport"
              >
                {lines.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-1.5 py-2">
                    {bridgeMode === 'usb' ? (
                      <>
                        <Usb className="w-5 h-5 text-emerald-400/90" />
                        <p className="text-xs text-slate-200">
                          Web Serial Hardware Bridge ready for <span className="text-sky-300">{hints.boardName}</span>
                        </p>
                        <p className="text-[11px] text-slate-400 max-w-lg">
                          Plug in an Arduino, ESP32, RP2040, or STM32 over USB and click <strong className="text-slate-200">Connect USB</strong> (or <strong className="text-slate-200">Paste Log</strong>) to stream real UART logs directly to the AI Agent.
                        </p>
                      </>
                    ) : (
                      <>
                        <Cpu className="w-5 h-5 text-sky-400/80" />
                        <p className="text-xs text-slate-300">
                          UART/USB-CDC Monitor ready for <span className="text-sky-300">{hints.boardName}</span>
                        </p>
                        <p className="text-[11px] text-slate-400 max-w-md">
                          Click <strong className="text-slate-200">Run Build &amp; Serial</strong> to simulate compiling, flashing, and streaming live sensor telemetry, or switch to <strong className="text-slate-200">USB Hardware</strong>.
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  lines.map((line) => (
                    <div key={line.id} className="flex items-start gap-2.5 break-all">
                      {showTimestamps && (
                        <span className="text-slate-500 select-none shrink-0">
                          {formatUptime(line.uptimeMs)}
                        </span>
                      )}
                      <span className={LEVEL_STYLES[line.level]}>{line.text}</span>
                    </div>
                  ))
                )}
                <div ref={logBottomRef} />
              </div>
            )}

            {/* Real-Time Multi-Channel Telemetry Plotter (shown in Plotter & Split views) */}
            {viewMode !== 'console' && (
              <SerialPlotterPanel
                history={plotHistory}
                channelNames={channelNames}
                stats={channelStats}
                sampleRateHz={sampleRateHz}
                paused={plotPaused}
                onTogglePause={() => setPlotPaused((p) => !p)}
                onClear={() => setPlotHistory([])}
                onExportCsv={handleExportPlotCsv}
                onAnalyzeWaveform={handleAnalyzeWaveform}
                disabled={disabled}
              />
            )}

            {/* Bottom Controls: Probes / AI Diagnosis + TX Command Input */}
            <div className="px-3 py-2 bg-slate-900/90 border-t border-slate-800 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {bridgeMode === 'sim' ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-mono text-slate-400 mr-1">Probes:</span>
                    {(['status', 'i2c_scan', 'pins', 'read', 'fault_test', 'clear_fault'] as const).map(
                      (cmd) => (
                        <button
                          key={cmd}
                          type="button"
                          onClick={() => void handleSendCommand(cmd)}
                          className="px-2 py-0.5 text-[11px] font-mono text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded transition-colors"
                        >
                          {cmd}
                        </button>
                      )
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                    <span>Line ending:</span>
                    <select
                      aria-label="USB TX line ending"
                      value={lineEnding}
                      onChange={(e) => setLineEnding(e.target.value as SerialLineEnding)}
                      className="px-1.5 py-0.5 bg-slate-800 text-slate-200 border border-slate-700 rounded focus:outline-none focus:border-sky-500"
                    >
                      <option value="crlf">Both NL &amp; CR (\r\n)</option>
                      <option value="lf">Newline (\n)</option>
                      <option value="none">No line ending</option>
                    </select>
                  </div>
                )}

                {lines.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleAnalyzeWithAgent(
                          activeSection === 'debugging' ? 'debugging' : 'firmware'
                        )
                      }
                      disabled={disabled}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-900/60 hover:bg-sky-800/80 border border-sky-700/60 rounded transition-colors disabled:opacity-40 whitespace-nowrap"
                    >
                      <Wrench className="w-3 h-3" />
                      <span>
                        {activeSection === 'debugging'
                          ? 'Diagnose Log with Agent'
                          : 'Analyze Log in Firmware'}
                      </span>
                    </button>
                    {activeSection !== 'debugging' && onSendLogToDebugging && (
                      <button
                        type="button"
                        onClick={() => handleAnalyzeWithAgent('debugging')}
                        disabled={disabled}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-amber-200 bg-amber-900/50 hover:bg-amber-800/70 border border-amber-700/60 rounded transition-colors disabled:opacity-40 whitespace-nowrap"
                      >
                        <Stethoscope className="w-3 h-3" />
                        <span>Send to Debugging</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-emerald-400 select-none">TX&gt;</span>
                <input
                  type="text"
                  value={txInput}
                  onChange={(e) => setTxInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSendCommand();
                    }
                  }}
                  placeholder={
                    bridgeMode === 'usb'
                      ? 'Send serial command directly to connected USB board...'
                      : 'Send serial command (e.g. help, status, i2c_scan, read, fault_test)...'
                  }
                  aria-label="Serial console TX command"
                  className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => void handleSendCommand()}
                  disabled={
                    !txInput.trim() || (bridgeMode === 'usb' && usbStatus !== 'connected')
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-600 disabled:bg-slate-800 disabled:text-slate-500 rounded transition-colors whitespace-nowrap"
                >
                  <Send className="w-3 h-3" />
                  <span>Send TX</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
