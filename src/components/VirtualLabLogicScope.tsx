import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Download,
  Pause,
  Play,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildCrispDigitalWavePath,
  buildDigitalTraceSummaries,
  filterFramesBySelectedPins,
  formatSimElapsedTime,
  GpioPinOption,
} from '../lib/logicAnalyzer';
import {
  buildLogicScopePrompt,
  exportLogicFramesToCsv,
  LogicAnalyzerSnapshot,
} from '../lib/signalPlotter';
import { triggerFileDownload } from '../lib/exporter';

interface VirtualLabLogicScopeProps {
  frames: LogicAnalyzerSnapshot[];
  availablePins: GpioPinOption[];
  selectedPinKeys: string[];
  paused: boolean;
  isSimRunning: boolean;
  compact?: boolean;
  onTogglePin: (pinKey: string) => void;
  onSelectPresetPins: (mode: 'wired' | 'all' | 'none') => void;
  onTogglePause: () => void;
  onClear: () => void;
  onAnalyzeTiming: (prompt: string) => void;
}

const TRACE_W = 420;
const TRACE_H = 28;

export const VirtualLabLogicScope: React.FC<VirtualLabLogicScopeProps> = ({
  frames,
  availablePins,
  selectedPinKeys,
  paused,
  isSimRunning,
  compact = false,
  onTogglePin,
  onSelectPresetPins,
  onTogglePause,
  onClear,
  onAnalyzeTiming,
}) => {
  const [showUnwiredPins, setShowUnwiredPins] = useState(false);

  const visiblePinOptions = useMemo(() => {
    if (showUnwiredPins) return availablePins;
    const wiredOrSelected = availablePins.filter(
      (p) => p.wired || selectedPinKeys.includes(p.pinKey)
    );
    return wiredOrSelected.length > 0 ? wiredOrSelected : availablePins.slice(0, 8);
  }, [availablePins, selectedPinKeys, showUnwiredPins]);

  const traceSummaries = useMemo(
    () =>
      buildDigitalTraceSummaries({
        frames,
        availablePins,
        selectedPinKeys,
      }),
    [frames, availablePins, selectedPinKeys]
  );

  const filteredFrames = useMemo(
    () => filterFramesBySelectedPins(frames, selectedPinKeys),
    [frames, selectedPinKeys]
  );

  const currentStats = useMemo(() => {
    if (frames.length === 0) {
      return { latestMa: 0, peakMa: 0, startTick: 0, endTick: 0 };
    }
    const latestMa = frames[frames.length - 1].totalDrawMa;
    const peakMa = Math.max(...frames.map((f) => f.totalDrawMa));
    return {
      latestMa,
      peakMa,
      startTick: frames[0].tick,
      endTick: frames[frames.length - 1].tick,
    };
  }, [frames]);

  const pinSelectorPanel = (
    <div
      className={`rounded-lg border border-[#1E293B] bg-[#111827] p-2.5 space-y-2 ${
        compact ? '' : 'h-full flex flex-col'
      }`}
      data-testid="logic-pin-selector"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <span className="font-semibold text-slate-200 inline-flex items-center gap-1">
          <SlidersHorizontal className="w-3 h-3 text-[#38BDF8]" />
          <span>Trace GPIO Pins</span>
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => onSelectPresetPins('wired')}
            data-testid="logic-select-wired-btn"
            className="px-1.5 py-0.5 text-[10px] font-medium text-slate-200 bg-[#0B111E] hover:bg-[#087EBA]/25 hover:text-[#38BDF8] border border-[#1E293B] rounded transition-colors whitespace-nowrap"
          >
            Wired
          </button>
          <button
            type="button"
            onClick={() => {
              setShowUnwiredPins(true);
              onSelectPresetPins('all');
            }}
            data-testid="logic-select-all-btn"
            className="px-1.5 py-0.5 text-[10px] font-medium text-slate-200 bg-[#0B111E] hover:bg-[#087EBA]/25 hover:text-[#38BDF8] border border-[#1E293B] rounded transition-colors whitespace-nowrap"
          >
            All
          </button>
          <button
            type="button"
            onClick={() => onSelectPresetPins('none')}
            data-testid="logic-select-none-btn"
            className="px-1.5 py-0.5 text-[10px] font-medium text-slate-400 bg-[#0B111E] hover:bg-rose-500/15 hover:text-rose-300 border border-[#1E293B] rounded transition-colors whitespace-nowrap"
          >
            Clear
          </button>
        </div>
      </div>

      {availablePins.length === 0 ? (
        <p className="text-[11px] text-slate-400">
          Add a microcontroller (Arduino UNO, ESP32, etc.) to select GPIO pins.
        </p>
      ) : (
        <div
          className={`flex flex-wrap gap-1.5 overflow-y-auto dark-scrollbar pr-0.5 ${
            compact ? 'max-h-[82px]' : 'max-h-[158px]'
          }`}
        >
          {visiblePinOptions.map((pin) => {
            const isSelected = selectedPinKeys.includes(pin.pinKey);
            return (
              <button
                key={pin.pinKey}
                type="button"
                role="checkbox"
                aria-checked={isSelected}
                data-testid={`logic-pin-chip-${pin.pinId}`}
                onClick={() => onTogglePin(pin.pinKey)}
                title={
                  pin.connectedToLabel
                    ? `${pin.label} → ${pin.connectedToLabel}`
                    : `${pin.label} (unwired ${pin.role})`
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono transition-colors border whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#087EBA]/20 text-[#38BDF8] border-[#38BDF8]/50'
                    : pin.wired
                    ? 'bg-[#0B111E] text-slate-200 border-[#1E293B] hover:border-[#38BDF8]/40'
                    : 'bg-[#090E1A] text-slate-500 border-[#1E293B] hover:border-slate-600'
                }`}
              >
                <span
                  className={`w-3 h-3 rounded-xs flex items-center justify-center border ${
                    isSelected
                      ? 'bg-[#087EBA] border-[#087EBA] text-white'
                      : 'border-slate-600 bg-[#090E1A]'
                  }`}
                >
                  {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
                <span className="font-semibold">{pin.label}</span>
                {pin.connectedToLabel && !compact && (
                  <span
                    className={`text-[10px] truncate max-w-[78px] ${
                      isSelected ? 'text-sky-300' : 'text-slate-400'
                    }`}
                  >
                    · {pin.connectedToLabel}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {availablePins.some((p) => !p.wired) && (
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setShowUnwiredPins((v) => !v)}
            data-testid="logic-toggle-unwired-btn"
            className="text-[10px] font-mono text-[#38BDF8] hover:underline whitespace-nowrap"
          >
            {showUnwiredPins ? 'Hide Unwired Pins' : `+ Show ${availablePins.filter((p) => !p.wired).length} Unwired Pins`}
          </button>
        </div>
      )}
    </div>
  );

  const waveformPanel =
    selectedPinKeys.length === 0 ? (
      <div className="rounded-lg border border-dashed border-[#334155] bg-[#111827]/70 p-4 text-center space-y-1">
        <p className="text-xs font-medium text-slate-200">No GPIO pins selected</p>
        <p className="text-[11px] text-slate-400">
          Select one or more GPIO pins to trace digital HIGH/LOW waveforms over simulation time.
        </p>
      </div>
    ) : frames.length === 0 ? (
      <div className="rounded-lg border border-dashed border-[#334155] bg-[#111827]/70 p-4 text-center space-y-1">
        <Activity className="w-4 h-4 text-[#38BDF8] mx-auto" />
        <p className="text-xs font-medium text-slate-200">
          Armed {selectedPinKeys.length} GPIO channel{selectedPinKeys.length === 1 ? '' : 's'}
        </p>
        <p className="text-[11px] text-slate-400">
          Press <strong>Run</strong> or <strong>Step</strong> in the Playback Bar to capture live square waves.
        </p>
      </div>
    ) : (
      <div
        className="rounded-lg border border-slate-800 bg-[#07090E] p-2.5 space-y-2 min-w-0 overflow-hidden"
        data-testid="logic-waveform-stage"
      >
        {/* Time Ruler */}
        <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400 tabular-nums px-1 min-w-0">
          <span className={compact ? 'w-[132px] shrink-0' : 'w-36 shrink-0'}>Channel / Pin</span>
          <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
            <span className="shrink-0">{formatSimElapsedTime(currentStats.startTick)}</span>
            {!compact && (
              <span className="truncate">
                Tick {currentStats.startTick} → {currentStats.endTick}
              </span>
            )}
            <span className="text-sky-300 shrink-0">{formatSimElapsedTime(currentStats.endTick)}</span>
          </div>
        </div>

        <div
          className={`space-y-1.5 overflow-y-auto dark-scrollbar pr-1 ${
            compact ? 'max-h-[260px]' : 'max-h-[160px]'
          }`}
        >
          {traceSummaries.map((ch) => {
            const pathD = buildCrispDigitalWavePath(ch.samples, TRACE_W, TRACE_H);
            const gridStep = TRACE_W / 6;
            return (
              <div
                key={ch.pinKey}
                data-testid={`logic-channel-row-${ch.pinId}`}
                className="flex items-center gap-2 rounded bg-[#0D131F] border border-slate-800/90 px-2 py-1.5 min-w-0"
              >
                <div className={`${compact ? 'w-[132px]' : 'w-36'} shrink-0 min-w-0`}>
                  <div className="flex items-center justify-between gap-1 text-[11px] font-mono font-semibold text-white">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: ch.color }}
                      />
                      <span className="truncate">{ch.label}</span>
                    </span>
                    <span
                      className={`text-[9px] px-1 rounded font-mono shrink-0 ${
                        ch.currentHigh
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {ch.currentHigh ? 'HIGH' : 'LOW'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-slate-400 tabular-nums mt-0.5">
                    <span className="truncate">
                      {ch.mode} · {ch.currentVoltage.toFixed(1)}V
                      {ch.mode === 'PWM' ? ` (${ch.currentDutyPct}%)` : ''}
                    </span>
                    <span className="shrink-0 text-slate-400" title="Rising and falling edges">
                      ↑{ch.risingEdges} ↓{ch.fallingEdges}
                    </span>
                  </div>
                </div>

                <svg
                  viewBox={`0 0 ${TRACE_W} ${TRACE_H}`}
                  className="flex-1 min-w-0 h-7 bg-[#06080D] rounded border border-slate-800/90"
                  preserveAspectRatio="none"
                >
                  {[1, 2, 3, 4, 5].map((i) => (
                    <line
                      key={i}
                      x1={(i * gridStep).toFixed(1)}
                      y1="0"
                      x2={(i * gridStep).toFixed(1)}
                      y2={TRACE_H}
                      stroke="rgba(148,163,184,0.09)"
                      strokeWidth="1"
                    />
                  ))}
                  <line
                    x1="0"
                    y1={TRACE_H / 2}
                    x2={TRACE_W}
                    y2={TRACE_H / 2}
                    stroke="rgba(148,163,184,0.14)"
                    strokeDasharray="2 3"
                  />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={ch.color}
                    strokeWidth="1.75"
                    strokeLinejoin="miter"
                  />
                </svg>
              </div>
            );
          })}
        </div>

        <div className="pt-1.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-mono text-slate-400 tabular-nums">
            Rail Load: {currentStats.latestMa} mA · Window: {frames.length} ticks
          </span>
          <button
            type="button"
            onClick={() => onAnalyzeTiming(buildLogicScopePrompt(filteredFrames))}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-900/70 hover:bg-sky-800 border border-sky-700/70 rounded transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" />
            <span>Analyze Timing with AI</span>
          </button>
        </div>
      </div>
    );

  return (
    <div className="space-y-2.5" data-testid="virtual-lab-logic-scope">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>Digital Logic Analyzer</span>
            </h3>
            {isSimRunning && !paused && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                <span>Capturing</span>
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 font-mono tabular-nums">
            {selectedPinKeys.length} GPIO traced · {frames.length} ticks · Peak {currentStats.peakMa} mA
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onTogglePause}
            data-testid="logic-freeze-btn"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              paused
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-[#111827] text-slate-200 border-[#1E293B] hover:bg-[#162033]'
            }`}
          >
            {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span>{paused ? 'Resume Trace' : 'Freeze'}</span>
          </button>

          {frames.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  const csv = exportLogicFramesToCsv(filteredFrames);
                  triggerFileDownload('virtual-lab-logic.csv', csv, 'text/csv;charset=utf-8');
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 bg-[#111827] hover:bg-[#162033] border border-[#1E293B] rounded transition-colors whitespace-nowrap shrink-0"
                title="Download selected GPIO waveforms as CSV"
              >
                <Download className="w-3 h-3" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={onClear}
                data-testid="logic-clear-btn"
                className="p-1 text-slate-400 hover:text-rose-300 bg-[#111827] hover:bg-rose-500/15 border border-[#1E293B] rounded transition-colors shrink-0"
                title="Clear captured frames"
                aria-label="Clear captured frames"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>

      {compact ? (
        <div className="space-y-2.5">
          {pinSelectorPanel}
          {waveformPanel}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[248px_minmax(0,1fr)] gap-2.5 items-start">
          {pinSelectorPanel}
          {waveformPanel}
        </div>
      )}
    </div>
  );
};
