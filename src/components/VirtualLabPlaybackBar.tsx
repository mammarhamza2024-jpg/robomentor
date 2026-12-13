import React from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Terminal,
  AlertTriangle,
} from 'lucide-react';
import {
  formatSimElapsedTime,
  SIM_PLAYBACK_SPEEDS,
  SimPlaybackSpeed,
} from '../lib/logicAnalyzer';
import { SPRING_PILL } from '../lib/motion';

interface VirtualLabPlaybackBarProps {
  isRunning: boolean;
  simTick: number;
  simSpeed: SimPlaybackSpeed;
  hasCapturedData: boolean;
  logicDrawerOpen: boolean;
  tracedPinCount: number;
  serialPreview?: string;
  ercErrorCount?: number;
  ercWarningCount?: number;
  onToggleRun: () => void;
  onStepOnce: () => void;
  onReset: () => void;
  onChangeSpeed: (speed: SimPlaybackSpeed) => void;
  onToggleLogicDrawer: () => void;
  onOpenSerial?: () => void;
  onOpenChecks?: () => void;
}

export const VirtualLabPlaybackBar: React.FC<VirtualLabPlaybackBarProps> = ({
  isRunning,
  simTick,
  simSpeed,
  hasCapturedData,
  logicDrawerOpen,
  tracedPinCount,
  serialPreview,
  ercErrorCount = 0,
  ercWarningCount = 0,
  onToggleRun,
  onStepOnce,
  onReset,
  onChangeSpeed,
  onToggleLogicDrawer,
  onOpenSerial,
  onOpenChecks,
}) => {
  const formattedTime = formatSimElapsedTime(simTick);
  const canReset = simTick > 0 || isRunning || hasCapturedData;

  return (
    <div
      className="shrink-0 px-3 sm:px-4 py-2 bg-[#0B111E] border-t border-[#1E293B] text-slate-200 flex flex-wrap items-center justify-between gap-2.5"
      data-testid="virtual-lab-playback-bar"
      role="region"
      aria-label="Simulation playback controls"
    >
      {/* Left Dock: Simulation Status, ERC Summary & Serial Monitor Preview */}
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <div className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-[#111827] border border-[#1E293B] text-[11px] tabular-nums">
          <span
            className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
              isRunning
                ? 'bg-emerald-500/15 text-emerald-400'
                : simTick > 0
                ? 'bg-amber-500/15 text-amber-400'
                : 'bg-[#1E293B] text-slate-400'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
          </span>

          <div className="flex items-center gap-2.5 font-mono">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isRunning
                    ? 'bg-emerald-400'
                    : simTick > 0
                    ? 'bg-amber-400'
                    : 'bg-slate-500'
                }`}
                aria-hidden="true"
              />
              <span data-testid="sim-status-label">
                {isRunning ? 'Running' : simTick > 0 ? 'Paused' : 'Ready'}
              </span>
            </span>
            <span className="h-3 w-px bg-[#1E293B]" aria-hidden="true" />
            <span
              className="inline-flex items-center gap-1 text-[#38BDF8] font-semibold"
              data-testid="sim-time-readout"
            >
              <Clock className="w-3 h-3" />
              <span>t = {formattedTime}</span>
            </span>
            <span className="text-slate-400" data-testid="sim-tick-readout">
              Tick {simTick}
            </span>
          </div>
        </div>

        {/* Speed Toggle (0.5x, 1x, 2x) */}
        <div
          className="inline-flex items-center p-0.5 rounded-lg bg-[#111827] border border-[#1E293B]"
          role="radiogroup"
          aria-label="Simulation playback speed"
          data-testid="sim-speed-toggle"
        >
          {SIM_PLAYBACK_SPEEDS.map((speed) => {
            const active = simSpeed === speed;
            return (
              <button
                key={speed}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`sim-speed-${speed}x`}
                onClick={() => onChangeSpeed(speed)}
                className={`relative px-2 py-1 text-[11px] font-mono font-semibold tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sim-speed-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 rounded-md bg-[#087EBA]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{speed}x</span>
              </button>
            );
          })}
        </div>

        {onOpenChecks && (
          <button
            type="button"
            onClick={onOpenChecks}
            className="hidden xl:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#111827] hover:bg-[#162033] border border-[#1E293B] text-[11px] transition-colors whitespace-nowrap shrink-0"
            title="Inspect electrical rules & mapping status"
          >
            {ercErrorCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            )}
            <span className="text-slate-200 font-medium">Checks</span>
            <span className="font-mono text-slate-400 tabular-nums">
              {ercErrorCount > 0
                ? `${ercErrorCount} err`
                : ercWarningCount > 0
                ? `${ercWarningCount} warn`
                : 'Verified'}
            </span>
          </button>
        )}

        {onOpenSerial && (
          <button
            type="button"
            onClick={onOpenSerial}
            className="hidden xl:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#111827] hover:bg-[#162033] border border-[#1E293B] text-[11px] max-w-[260px] transition-colors shrink-0"
            title="Open Serial Monitor & Simulation Status"
          >
            <Terminal className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-slate-200 font-medium shrink-0">Serial</span>
            <span className="font-mono text-slate-400 truncate">
              {serialPreview || 'Ready'}
            </span>
          </button>
        )}
      </div>

      {/* Right Dock: Logic Analyzer, Step, Reset & Run/Pause */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleLogicDrawer}
          aria-pressed={logicDrawerOpen}
          data-testid="playback-logic-toggle"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            logicDrawerOpen
              ? 'bg-[#087EBA]/20 text-[#38BDF8] border-[#38BDF8]/50'
              : 'bg-[#111827] text-slate-300 border-[#1E293B] hover:bg-[#162033] hover:text-white'
          }`}
          title="Toggle Logic Analyzer waveform view"
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Logic</span>
          <span className="font-mono text-[10px] tabular-nums opacity-85">
            ({tracedPinCount})
          </span>
        </button>

        <button
          type="button"
          onClick={onStepOnce}
          data-testid="sim-step-btn"
          aria-label="Step forward 1 tick"
          title="Step forward 1 tick (+50 ms)"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] hover:bg-[#162033] border border-[#1E293B] rounded-lg transition-all active:scale-[0.97] whitespace-nowrap shrink-0"
        >
          <StepForward className="w-3.5 h-3.5 text-[#38BDF8]" />
          <span>Step</span>
        </button>

        <button
          type="button"
          onClick={onReset}
          disabled={!canReset}
          data-testid="sim-reset-btn"
          aria-label="Reset simulation time"
          title="Reset simulation time to 0.00 s"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-[#111827] hover:bg-[#162033] disabled:opacity-40 disabled:pointer-events-none border border-[#1E293B] rounded-lg transition-all active:scale-[0.97] whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>

        <button
          type="button"
          onClick={onToggleRun}
          data-testid="virtual-lab-run-btn"
          aria-pressed={isRunning}
          aria-label={isRunning ? 'Pause simulation' : simTick > 0 ? 'Resume simulation' : 'Play simulation'}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-all active:scale-[0.97] ${
            isRunning
              ? 'bg-[#291D0F] hover:bg-[#3A2813] border border-[#D97706]/65 text-[#FBBF24]'
              : 'bg-[#10B981] hover:bg-[#059669] border border-[#34D399]/40 text-slate-950'
          }`}
        >
          {isRunning ? (
            <>
              <Pause className="w-3.5 h-3.5 fill-current" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{simTick > 0 ? 'Resume' : 'Run'}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
