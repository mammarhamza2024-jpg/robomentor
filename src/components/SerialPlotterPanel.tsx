import React, { useMemo, useState } from 'react';
import { Activity, Download, Pause, Play, Sparkles, Trash2 } from 'lucide-react';
import {
  ChannelStats,
  PLOT_CHANNEL_PALETTE,
  TelemetryPoint,
} from '../lib/signalPlotter';

interface SerialPlotterPanelProps {
  history: TelemetryPoint[];
  channelNames: string[];
  stats: ChannelStats[];
  sampleRateHz: number;
  paused: boolean;
  onTogglePause: () => void;
  onClear: () => void;
  onExportCsv: () => void;
  onAnalyzeWaveform: () => void;
  disabled?: boolean;
}

const SVG_WIDTH = 720;
const SVG_HEIGHT = 188;
const PAD_LEFT = 48;
const PAD_RIGHT = 14;
const PAD_TOP = 14;
const PAD_BOTTOM = 22;

export const SerialPlotterPanel: React.FC<SerialPlotterPanelProps> = ({
  history,
  channelNames,
  stats,
  sampleRateHz,
  paused,
  onTogglePause,
  onClear,
  onExportCsv,
  onAnalyzeWaveform,
  disabled = false,
}) => {
  const [hiddenChannels, setHiddenChannels] = useState<Set<string>>(new Set());
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visibleChannels = useMemo(
    () => channelNames.filter((ch) => !hiddenChannels.has(ch)),
    [channelNames, hiddenChannels]
  );

  const yBounds = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const pt of history) {
      for (const ch of visibleChannels) {
        const v = pt.values[ch];
        if (typeof v === 'number' && Number.isFinite(v)) {
          if (v < min) min = v;
          if (v > max) max = v;
        }
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { min: 0, max: 100 };
    }
    if (min === max) {
      const pad = Math.max(1, Math.abs(min) * 0.2);
      return { min: min - pad, max: max + pad };
    }
    const span = max - min;
    return { min: min - span * 0.08, max: max + span * 0.08 };
  }, [history, visibleChannels]);

  const plotW = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const toggleChannel = (name: string) => {
    setHiddenChannels((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else if (visibleChannels.length > 1) {
        next.add(name);
      }
      return next;
    });
  };

  const activePoint =
    hoverIdx !== null && history[hoverIdx]
      ? history[hoverIdx]
      : history.length > 0
      ? history[history.length - 1]
      : null;

  return (
    <div
      className="bg-slate-950 border-t border-slate-800 px-4 py-3 space-y-2.5"
      data-testid="serial-plotter-panel"
    >
      {/* Plotter Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
            <Activity className="w-3.5 h-3.5 text-sky-400" />
            <span>Serial Telemetry Plotter</span>
          </span>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {history.length} frames{sampleRateHz > 0 ? ` · ${sampleRateHz} Hz` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePause}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
              paused
                ? 'bg-amber-900/50 text-amber-200 border-amber-700/70'
                : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
            }`}
          >
            {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            <span>{paused ? 'Resume Plot' : 'Freeze'}</span>
          </button>

          {history.length > 0 && (
            <>
              <button
                type="button"
                onClick={onExportCsv}
                data-testid="plotter-export-csv-btn"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded transition-colors whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={onAnalyzeWaveform}
                disabled={disabled}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-900/60 hover:bg-sky-800/80 border border-sky-700/60 rounded transition-colors disabled:opacity-40 whitespace-nowrap"
              >
                <Sparkles className="w-3 h-3" />
                <span>Analyze Waveform</span>
              </button>
              <button
                type="button"
                onClick={onClear}
                className="p-1 text-slate-400 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded transition-colors"
                title="Clear plotted telemetry"
                aria-label="Clear plotted telemetry"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Empty State vs Live Oscilloscope SVG */}
      {history.length === 0 || channelNames.length === 0 ? (
        <div className="h-44 rounded-lg border border-dashed border-slate-800 bg-slate-900/40 flex flex-col items-center justify-center text-center px-4 space-y-1.5">
          <Activity className="w-5 h-5 text-sky-400/80" />
          <p className="text-xs text-slate-200 font-medium">
            Waiting for numeric UART telemetry frames
          </p>
          <p className="text-[11px] text-slate-400 max-w-lg font-mono">
            Supports Arduino Plotter (<code>temp:25.4,hum:52</code> or <code>120,450</code>) and structured logs (<code>dist=42cm | pwm=180</code>). Start simulation, connect USB, or paste a log.
          </p>
        </div>
      ) : (
        <>
          {/* Interactive Channel Legend & Stats */}
          <div className="flex flex-wrap items-center gap-1.5">
            {stats.map((st, idx) => {
              const hidden = hiddenChannels.has(st.name);
              const color = PLOT_CHANNEL_PALETTE[idx % PLOT_CHANNEL_PALETTE.length];
              const hoveredVal = activePoint?.values[st.name];
              const displayVal =
                typeof hoveredVal === 'number' ? hoveredVal : st.latest;
              return (
                <button
                  key={st.name}
                  type="button"
                  onClick={() => toggleChannel(st.name)}
                  className={`inline-flex items-center gap-2 px-2.5 py-1 rounded border text-[11px] font-mono tabular-nums transition-colors ${
                    hidden
                      ? 'bg-slate-900/40 border-slate-800 text-slate-500 opacity-60'
                      : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                  }`}
                  title="Click to toggle channel visibility"
                >
                  <span
                    className="w-2.5 h-0.5 rounded-xs shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="font-semibold text-white">{st.name}</span>
                  <span className="text-sky-300">{displayVal.toFixed(1)}</span>
                  <span className="hidden sm:inline text-slate-400">
                    ({st.min.toFixed(0)}..{st.max.toFixed(0)})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Multi-Channel SVG Waveform */}
          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              className="w-full h-44 select-none"
              onMouseLeave={() => setHoverIdx(null)}
              onMouseMove={(e) => {
                if (history.length < 2) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * SVG_WIDTH;
                const norm = Math.max(0, Math.min(1, (relX - PAD_LEFT) / plotW));
                setHoverIdx(Math.round(norm * (history.length - 1)));
              }}
            >
              {/* Horizontal Gridlines & Y-Axis Scale */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = PAD_TOP + frac * plotH;
                const val = yBounds.max - frac * (yBounds.max - yBounds.min);
                return (
                  <g key={frac}>
                    <line
                      x1={PAD_LEFT}
                      y1={y}
                      x2={SVG_WIDTH - PAD_RIGHT}
                      y2={y}
                      stroke="rgba(148, 163, 184, 0.14)"
                      strokeDasharray={frac === 0.5 ? undefined : '3 3'}
                    />
                    <text
                      x={PAD_LEFT - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="9.5"
                      fontFamily="monospace"
                      fill="#94a3b8"
                    >
                      {Math.abs(val) >= 100 ? val.toFixed(0) : val.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Channel Polylines */}
              {channelNames.map((ch, idx) => {
                if (hiddenChannels.has(ch)) return null;
                const color = PLOT_CHANNEL_PALETTE[idx % PLOT_CHANNEL_PALETTE.length];
                const pts: string[] = [];
                history.forEach((pt, i) => {
                  const val = pt.values[ch];
                  if (typeof val !== 'number' || !Number.isFinite(val)) return;
                  const x =
                    history.length === 1
                      ? PAD_LEFT + plotW / 2
                      : PAD_LEFT + (i / (history.length - 1)) * plotW;
                  const yNorm = (val - yBounds.min) / Math.max(1e-6, yBounds.max - yBounds.min);
                  const y = PAD_TOP + (1 - yNorm) * plotH;
                  pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
                });
                if (pts.length === 0) return null;
                return (
                  <polyline
                    key={ch}
                    fill="none"
                    stroke={color}
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={pts.join(' ')}
                  />
                );
              })}

              {/* Inspection Cursor */}
              {hoverIdx !== null && history.length > 1 && (
                <line
                  x1={PAD_LEFT + (hoverIdx / (history.length - 1)) * plotW}
                  y1={PAD_TOP}
                  x2={PAD_LEFT + (hoverIdx / (history.length - 1)) * plotW}
                  y2={PAD_TOP + plotH}
                  stroke="#e2e8f0"
                  strokeOpacity="0.45"
                  strokeWidth="1"
                  strokeDasharray="3 2"
                />
              )}

              {/* Bottom Time Span Labels */}
              <text
                x={PAD_LEFT}
                y={SVG_HEIGHT - 5}
                fontSize="9"
                fontFamily="monospace"
                fill="#64748b"
              >
                t={(history[0].uptimeMs / 1000).toFixed(1)}s
              </text>
              <text
                x={SVG_WIDTH - PAD_RIGHT}
                y={SVG_HEIGHT - 5}
                textAnchor="end"
                fontSize="9"
                fontFamily="monospace"
                fill="#64748b"
              >
                t={(history[history.length - 1].uptimeMs / 1000).toFixed(1)}s
              </text>
            </svg>
          </div>
        </>
      )}
    </div>
  );
};
