import React, { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  Focus,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { PinnedArtifact, ProjectContext } from '../types/workspace';
import {
  assessSimulationSupport,
  buildDetailedAssemblyGuide,
  CircuitProjectBuildSpec,
  computeStudioCostAndInventory,
  generateCircuitFirmwareFromLabState,
  MCU_BOARD_OPTIONS,
  PreferredBoardChoice,
  ProjectDifficulty,
  StudioAssemblyGuideBundle,
  StudioFirmwareBundle,
} from '../lib/circuitProjectStudio';
import {
  CircuitDocumentationBundle,
  formatCircuitDocumentationMarkdown,
} from '../lib/circuitDocumentation';
import { InventoryAllocation, InventoryRecord, ProjectBomRecord } from '../lib/inventoryEngine';
import {
  CircuitCheckReport,
  SimulationTickOutput,
} from '../lib/virtualLabEngine';
import {
  getPlacedComponentDef,
  VirtualComponentType,
  VirtualLabWorkspaceState,
} from '../lib/virtualLabLibrary';

const BUILDER_EXAMPLES = [
  'Create an obstacle avoiding robot using Arduino UNO.',
  'Build an ESP32 temperature and humidity monitor with OLED display and buzzer alarm.',
  'Create a smart soil moisture plant watering system with relay pump control.',
  'Build a 3-LED traffic light controller with pedestrian button on Arduino UNO.',
];

interface StudioAiProjectBuilderDrawerProps {
  open: boolean;
  prompt: string;
  onChangePrompt: (v: string) => void;
  preferredBoard: PreferredBoardChoice;
  onChangePreferredBoard: (b: PreferredBoardChoice) => void;
  difficulty: ProjectDifficulty;
  onChangeDifficulty: (d: ProjectDifficulty) => void;
  availablePartsText: string;
  onChangeAvailablePartsText: (v: string) => void;
  useOwnedInventory: boolean;
  onToggleOwnedInventory: (v: boolean) => void;
  ownedInventoryCount: number;
  includeRomanUrdu: boolean;
  onToggleRomanUrdu: (v: boolean) => void;
  referenceImage: { name: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string; previewUrl: string } | null;
  onChangeReferenceImage: (img: { name: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string; previewUrl: string } | null) => void;
  building: boolean;
  buildError: string | null;
  onSubmitAiBuild: () => void;
  onSubmitOfflineTemplate: () => void;
  onClose: () => void;
}

export const StudioAiProjectBuilderDrawer: React.FC<StudioAiProjectBuilderDrawerProps> = ({
  open,
  prompt,
  onChangePrompt,
  preferredBoard,
  onChangePreferredBoard,
  difficulty,
  onChangeDifficulty,
  availablePartsText,
  onChangeAvailablePartsText,
  useOwnedInventory,
  onToggleOwnedInventory,
  ownedInventoryCount,
  includeRomanUrdu,
  onToggleRomanUrdu,
  referenceImage,
  onChangeReferenceImage,
  building,
  buildError,
  onSubmitAiBuild,
  onSubmitOfflineTemplate,
  onClose,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [imageReadError, setImageReadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImageReadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!allowed.has(file.type)) {
      setImageReadError('Please upload a PNG, JPEG, or WebP reference image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageReadError('Reference image must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : '';
      if (!base64) {
        setImageReadError('Could not decode uploaded image.');
        return;
      }
      onChangeReferenceImage({
        name: file.name,
        mimeType: file.type as 'image/png' | 'image/jpeg' | 'image/webp',
        data: base64,
        previewUrl: result,
      });
    };
    reader.onerror = () => setImageReadError('Failed to read image file.');
    reader.readAsDataURL(file);
  };

  return (
    <div
      className="px-4 py-3.5 bg-[#0D131D] border-b border-[#1E293B] space-y-3 text-slate-100"
      data-testid="cd-ai-project-builder-drawer"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-slate-100">
            AI Project-to-Circuit Builder
          </h3>
          <p className="text-[11px] text-slate-400">
            Describe what you want to build. RoboMentor generates the system spec, components, pin-accurate 3D/2D circuit, firmware, cost, and assembly guide.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-slate-100 hover:bg-[#141C28] rounded"
          aria-label="Close AI Project Builder"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Natural-Language Input Row */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitAiBuild();
        }}
        className="flex flex-col md:flex-row items-stretch md:items-center gap-2"
      >
        <input
          type="text"
          value={prompt}
          onChange={(e) => onChangePrompt(e.target.value)}
          placeholder='e.g. "Create an obstacle avoiding robot using Arduino UNO."'
          data-testid="cd-builder-prompt-input"
          className="flex-1 px-3 py-2 text-xs bg-[#070B11] border border-[#263347] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
        />
        <select
          aria-label="Preferred microcontroller"
          value={preferredBoard}
          onChange={(e) => onChangePreferredBoard(e.target.value as PreferredBoardChoice)}
          data-testid="cd-builder-board-select"
          className="px-2.5 py-2 text-xs bg-[#121923] border border-[#263347] rounded-md text-slate-100 focus:outline-none focus:border-[#38BDF8]"
        >
          {MCU_BOARD_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-[#0F1622] text-slate-100">
              {opt.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={building || prompt.trim().length < 3}
          data-testid="cd-builder-submit-btn"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#087EBA] hover:bg-[#0A8FD3] disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          {building ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Engineering Circuit...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>Build Circuit</span>
            </>
          )}
        </button>
      </form>

      {/* Quick Starter Prompts + Progressive Disclosure Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-medium text-slate-400 uppercase tracking-wider">
            Examples:
          </span>
          {BUILDER_EXAMPLES.map((ex, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onChangePrompt(ex)}
              className="px-2 py-0.5 text-[11px] bg-[#121923] hover:bg-[#172130] border border-[#1E293B] hover:border-[#38BDF8]/40 rounded text-slate-300 hover:text-[#38BDF8] transition-colors text-left"
            >
              {ex.replace(/^Create (an|a) |^Build (an|a) /i, '').replace(/\.$/, '')}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          data-testid="cd-builder-advanced-toggle"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38BDF8] hover:underline whitespace-nowrap shrink-0"
        >
          <Sliders className="w-3 h-3" />
          <span>Advanced options (difficulty, available parts, reference image)</span>
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Progressive Disclosure Advanced Panel */}
      {showAdvanced && (
        <div
          className="p-3 rounded-md bg-[#121923] border border-[#1E293B] grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]"
          data-testid="cd-builder-advanced-panel"
        >
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-100">Difficulty Level</div>
            <div className="grid grid-cols-3 gap-1">
              {(['Beginner', 'Intermediate', 'Advanced'] as ProjectDifficulty[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onChangeDifficulty(lvl)}
                  className={`py-1.5 px-2 rounded border text-center font-medium transition-colors ${
                    difficulty === lvl
                      ? 'bg-[#087EBA] border-[#38BDF8]/50 text-white'
                      : 'bg-[#090D14] border-[#1E293B] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 pt-1 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeRomanUrdu}
                onChange={(e) => onToggleRomanUrdu(e.target.checked)}
                className="rounded border-[#263347] bg-[#070B11] text-[#087EBA]"
              />
              <span>Include Roman Urdu code comments</span>
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">Available Components</span>
              {ownedInventoryCount > 0 && (
                <label className="inline-flex items-center gap-1 text-[10px] text-[#38BDF8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useOwnedInventory}
                    onChange={(e) => onToggleOwnedInventory(e.target.checked)}
                  />
                  <span>Include Inventory ({ownedInventoryCount})</span>
                </label>
              )}
            </div>
            <textarea
              rows={2}
              value={availablePartsText}
              onChange={(e) => onChangeAvailablePartsText(e.target.value)}
              placeholder="Optional: e.g. HC-SR04, SG90 Servo, L298N, 2x DC Motor"
              className="w-full px-2 py-1.5 rounded border border-[#263347] bg-[#070B11] text-slate-100 placeholder:text-slate-500 text-[11px] focus:outline-none focus:border-[#38BDF8]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="font-semibold text-slate-100">Reference Circuit / Sketch Image</div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImagePick}
              className="hidden"
            />
            {referenceImage ? (
              <div className="flex items-center gap-2 p-1.5 rounded border border-[#1E293B] bg-[#090D14]">
                <img
                  src={referenceImage.previewUrl}
                  alt="Reference hardware"
                  className="w-10 h-10 object-cover rounded border border-[#263347] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-100 truncate">{referenceImage.name}</div>
                  <button
                    type="button"
                    onClick={() => onChangeReferenceImage(null)}
                    className="text-[10px] text-red-400 hover:underline inline-flex items-center gap-0.5"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2 px-3 rounded border border-dashed border-[#2B3B52] bg-[#090D14] hover:bg-[#141C28] text-slate-300 inline-flex items-center justify-center gap-1.5"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Upload schematic or part photo</span>
              </button>
            )}
            {imageReadError && <div className="text-[10px] text-red-400">{imageReadError}</div>}
          </div>
        </div>
      )}

      {/* Honest Error Feedback with Optional Explicit Offline Template Fallback */}
      {buildError && (
        <div
          className="p-2.5 rounded-md bg-red-950/50 border border-red-500/40 flex flex-wrap items-center justify-between gap-2 text-xs text-red-200"
          data-testid="cd-builder-error-banner"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">AI Project Build Failed</div>
              <div className="text-[11px] opacity-90">{buildError}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onSubmitAiBuild}
              className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-medium whitespace-nowrap"
            >
              Retry AI Build
            </button>
            <button
              type="button"
              onClick={onSubmitOfflineTemplate}
              className="px-2.5 py-1 rounded bg-[#141C28] hover:bg-[#1C2738] border border-red-500/40 text-slate-100 text-[11px] font-medium whitespace-nowrap"
            >
              Use Offline Template Instead
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  MODULE 6 — SIMULATION TAB                                                 */
/* -------------------------------------------------------------------------- */

interface StudioSimulationTabProps {
  labState: VirtualLabWorkspaceState;
  ercReport: CircuitCheckReport;
  simRunning: boolean;
  simOutput: SimulationTickOutput;
  onToggleRun: () => void;
  onStepOnce: () => void;
  onResetSim: () => void;
  onUpdateSensorValue: (componentId: string, value: number, secondary?: number) => void;
  onToggleSwitch: (componentId: string) => void;
  onOpenAiAutoFix: () => void;
}

export const StudioSimulationTab: React.FC<StudioSimulationTabProps> = ({
  labState,
  ercReport,
  simRunning,
  simOutput,
  onToggleRun,
  onStepOnce,
  onResetSim,
  onUpdateSensorValue,
  onToggleSwitch,
  onOpenAiAutoFix,
}) => {
  const supportAudit = useMemo(() => assessSimulationSupport(labState), [labState]);
  const interactiveSensors = useMemo(
    () =>
      labState.components.filter((c) => {
        const def = getPlacedComponentDef(c);
        return Boolean(def.hasSlider || def.hasSecondarySlider || def.hasToggleAction);
      }),
    [labState.components]
  );

  const errorCount = ercReport.issues.filter((i) => i.severity === 'error').length;
  const powerPct = Math.min(
    100,
    Math.round((simOutput.totalDrawMa / Math.max(1, ercReport.maxRailCurrentMa)) * 100)
  );

  return (
    <div className="p-3.5 space-y-3.5 bg-[#0D131D] text-slate-100" data-testid="cd-simulation-panel">
      {/* Control Bar */}
      <div className="p-3 rounded-lg bg-[#121923] border border-[#1E293B] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleRun}
            data-testid="cd-sim-play-btn"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 ${
              simRunning ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{simRunning ? 'Pause Sim' : 'Run Simulation'}</span>
          </button>

          <button
            type="button"
            onClick={onStepOnce}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#090D14] hover:bg-[#172130] border border-[#263347] text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
          >
            <SkipForward className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Step</span>
          </button>

          <button
            type="button"
            onClick={onResetSim}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#090D14] hover:bg-[#172130] border border-[#263347] text-xs font-medium text-slate-200 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
            <span>Reset</span>
          </button>

          <span className="text-[11px] font-mono text-slate-400 tabular-nums pl-1">
            Tick {simOutput.tick} · {simOutput.totalDrawMa}/{ercReport.maxRailCurrentMa} mA ({powerPct}%)
          </span>
        </div>

        {errorCount > 0 && (
          <button
            type="button"
            onClick={onOpenAiAutoFix}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-red-950/60 hover:bg-red-950 border border-red-500/40 text-red-200 text-[11px] font-medium whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-red-400" />
            <span>{errorCount} Circuit Error{errorCount === 1 ? '' : 's'} — Auto Fix</span>
          </button>
        )}
      </div>

      {/* Main Simulation Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* Interactive Sensor Inputs & Actuator States */}
        <div className="space-y-3">
          <div className="p-3 rounded-lg border border-[#1E293B] bg-[#121923] space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Interactive Inputs &amp; Environment Stimulus
            </div>
            {interactiveSensors.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                No adjustable sensors or buttons are placed yet. Add HC-SR04, DHT11, LDR, Potentiometer, or Pushbutton to test live reactions.
              </p>
            ) : (
              <div className="space-y-2.5">
                {interactiveSensors.map((comp) => {
                  const def = getPlacedComponentDef(comp);
                  return (
                    <div
                      key={comp.id}
                      className="p-2.5 rounded bg-[#090D14] border border-[#1E293B] space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-slate-100">
                        <span>{comp.label}</span>
                        {def.hasToggleAction && (
                          <button
                            type="button"
                            onClick={() => onToggleSwitch(comp.id)}
                            className={`px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold border whitespace-nowrap ${
                              comp.pressed
                                ? 'bg-emerald-600 border-emerald-400 text-white'
                                : 'bg-[#121923] border-[#263347] text-slate-300'
                            }`}
                          >
                            {comp.pressed ? 'ACTIVE / CLOSED' : 'OPEN / RELEASED'}
                          </button>
                        )}
                      </div>
                      {def.hasSlider && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-slate-400">
                            <span>{def.hasSlider.label}</span>
                            <span className="font-mono font-semibold text-[#38BDF8] tabular-nums">
                              {comp.sensorValue ?? def.hasSlider.defaultValue} {def.hasSlider.unit}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={def.hasSlider.min}
                            max={def.hasSlider.max}
                            step={def.hasSlider.step}
                            value={comp.sensorValue ?? def.hasSlider.defaultValue}
                            onChange={(e) =>
                              onUpdateSensorValue(comp.id, Number(e.target.value), comp.secondaryValue)
                            }
                            className="w-full accent-[#38BDF8]"
                          />
                        </div>
                      )}
                      {def.hasSecondarySlider && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-slate-400">
                            <span>{def.hasSecondarySlider.label}</span>
                            <span className="font-mono font-semibold text-[#38BDF8] tabular-nums">
                              {comp.secondaryValue ?? def.hasSecondarySlider.defaultValue}{' '}
                              {def.hasSecondarySlider.unit}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={def.hasSecondarySlider.min}
                            max={def.hasSecondarySlider.max}
                            step={def.hasSecondarySlider.step}
                            value={comp.secondaryValue ?? def.hasSecondarySlider.defaultValue}
                            onChange={(e) =>
                              onUpdateSensorValue(
                                comp.id,
                                comp.sensorValue ?? def.hasSlider?.defaultValue ?? 0,
                                Number(e.target.value)
                              )
                            }
                            className="w-full accent-[#38BDF8]"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Output Components State */}
          <div className="p-3 rounded-lg border border-[#1E293B] bg-[#121923] space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Live Actuator &amp; Display Telemetry
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {labState.components
                .filter((c) => {
                  const cat = getPlacedComponentDef(c).category;
                  return cat === 'motor' || cat === 'display' || c.type === 'led' || c.type === 'rgb-led';
                })
                .map((comp) => {
                  const st = simOutput.componentStates[comp.id];
                  let statusText = 'Idle';
                  let toneClass = 'text-slate-400';
                  if (st) {
                    if (comp.type === 'led' || comp.type === 'rgb-led') {
                      const isLit = st.ledBrightness > 0.05;
                      statusText = isLit
                        ? `ON (${Math.round(st.ledBrightness * 100)}%)`
                        : 'OFF';
                      toneClass = isLit ? 'text-emerald-400 font-semibold' : 'text-slate-400';
                    } else if (comp.type === 'servo-sg90') {
                      statusText = `${st.servoAngle ?? 90}°`;
                      toneClass = 'text-[#38BDF8] font-semibold';
                    } else if (comp.type === 'l298n-driver' || comp.type === 'dc-motor') {
                      statusText =
                        st.motorDirection && st.motorDirection !== 'STOP'
                          ? `${st.motorDirection} · ${st.motorSpeedPct ?? 0}%`
                          : 'STOPPED';
                      toneClass =
                        st.motorDirection && st.motorDirection !== 'STOP'
                          ? 'text-emerald-400 font-semibold'
                          : 'text-slate-400';
                    } else if (comp.type === 'buzzer') {
                      statusText = st.buzzerActive ? `${st.buzzerHz || 1800} Hz` : 'Silent';
                      toneClass = st.buzzerActive ? 'text-amber-400 font-semibold' : 'text-slate-400';
                    } else if (comp.type === 'relay-module') {
                      statusText = st.relayClosed ? 'ENERGIZED (NO)' : 'OPEN';
                      toneClass = st.relayClosed ? 'text-emerald-400 font-semibold' : 'text-slate-400';
                    } else if (comp.type === 'lcd-16x2-i2c' || comp.type === 'oled-ssd1306') {
                      statusText = st.displayLines?.join(' | ') || 'Blank';
                      toneClass = 'text-[#38BDF8] font-mono';
                    } else if (comp.type === 'seven-seg') {
                      statusText = `Digit: ${st.sevenSegChar ?? '0'}`;
                    }
                  }
                  return (
                    <div
                      key={comp.id}
                      className="p-2 rounded bg-[#090D14] border border-[#1E293B] text-[11px]"
                    >
                      <div className="font-medium text-slate-100 truncate">{comp.label}</div>
                      <div className={`font-mono mt-0.5 truncate ${toneClass}`}>{statusText}</div>
                      {st && !st.powered && comp.type !== 'dc-motor' && (
                        <div className="text-[10px] text-red-400 mt-0.5">
                          Check power / GND rail
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>

        {/* Live MCU Pin Telemetry + Serial Monitor */}
        <div className="space-y-3">
          <div className="p-3 rounded-lg border border-[#1E293B] bg-[#121923] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Live Controller Pin States ({simOutput.pinTelemetry.length})
              </span>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                {ercReport.mcuVoltage ?? 5}V Logic
              </span>
            </div>
            <div className="overflow-x-auto max-h-52 overflow-y-auto dark-scrollbar rounded border border-[#1E293B] bg-[#070B11]">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="sticky top-0 bg-[#0F1622] border-b border-[#1E293B] text-slate-400">
                  <tr>
                    <th className="py-1 px-2">Pin</th>
                    <th className="py-1 px-2">Mode</th>
                    <th className="py-1 px-2">State / Duty</th>
                    <th className="py-1 px-2">Voltage</th>
                  </tr>
                </thead>
                <tbody>
                  {simOutput.pinTelemetry.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-3 px-2 text-center text-slate-500">
                        Press Run or Step to inspect wired GPIO telemetry.
                      </td>
                    </tr>
                  ) : (
                    simOutput.pinTelemetry.map((pt) => (
                      <tr key={pt.pinKey} className="border-b last:border-b-0 border-[#1E293B] font-mono tabular-nums">
                        <td className="py-1 px-2 font-semibold text-slate-100">{pt.label}</td>
                        <td className="py-1 px-2 text-slate-400">{pt.mode}</td>
                        <td className="py-1 px-2">
                          <span className={pt.digitalHigh ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                            {pt.mode === 'PWM' ? `${pt.pwmDutyPct}%` : pt.digitalHigh ? 'HIGH' : 'LOW'}
                          </span>
                        </td>
                        <td className="py-1 px-2 text-slate-200">{pt.voltage.toFixed(2)}V</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Serial Monitor */}
          <div className="rounded-lg border border-[#1E293B] bg-[#070B11] text-slate-200 overflow-hidden">
            <div className="px-3 py-1.5 bg-[#0F1622] border-b border-[#1E293B] flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-mono text-[#38BDF8]">
                <Terminal className="w-3.5 h-3.5" />
                <span>Serial Monitor (115200 baud)</span>
              </span>
              <span className="font-mono text-slate-400 tabular-nums">
                {simOutput.serialLogs.length} lines
              </span>
            </div>
            <div className="p-2.5 h-36 overflow-y-auto dark-scrollbar font-mono text-[11px] space-y-1">
              {simOutput.serialLogs.length === 0 ? (
                <div className="text-slate-500">Waiting for simulation tick...</div>
              ) : (
                simOutput.serialLogs.slice(-30).map((line, i) => (
                  <div key={i} className="text-emerald-300/90 break-words">
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Simulation Fidelity Breakdown (Truthful disclosure: Simulated vs Estimated vs Unsupported) */}
      <div className="p-3 rounded-lg border border-[#1E293B] bg-[#121923] space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Simulation Coverage Breakdown
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
          {supportAudit.map((item) => (
            <div
              key={item.componentId}
              className="p-2 rounded bg-[#090D14] border border-[#1E293B] text-[11px] space-y-0.5"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-semibold text-slate-100 truncate">{item.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase border shrink-0 ${
                    item.supportLevel === 'simulated'
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : item.supportLevel === 'estimated'
                      ? 'bg-sky-950/60 border-sky-500/40 text-[#38BDF8]'
                      : 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                  }`}
                >
                  {item.supportLevel}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 leading-snug">{item.reason}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  MODULE 7 — FIRMWARE TAB                                                   */
/* -------------------------------------------------------------------------- */

interface StudioFirmwareTabProps {
  project: ProjectContext;
  labState: VirtualLabWorkspaceState;
  firmwareMeta: StudioFirmwareBundle | null;
  includeRomanUrdu: boolean;
  onToggleRomanUrdu: (v: boolean) => void;
  onUpdateCode: (nextCode: string, nextBundle: StudioFirmwareBundle) => void;
  onPinArtifact: (draft: { title: string; kind: PinnedArtifact['kind']; content: string }) => void;
}

export const StudioFirmwareTab: React.FC<StudioFirmwareTabProps> = ({
  project,
  labState,
  firmwareMeta,
  includeRomanUrdu,
  onToggleRomanUrdu,
  onUpdateCode,
  onPinArtifact,
}) => {
  const activeMcu = labState.components.find((c) => getPlacedComponentDef(c).category === 'mcu');
  const [targetBoard, setTargetBoard] = useState<VirtualComponentType>(
    () => firmwareMeta?.boardType || activeMcu?.type || 'arduino-uno'
  );
  const [copied, setCopied] = useState(false);

  const generatedBundle = useMemo(
    () =>
      generateCircuitFirmwareFromLabState(labState, {
        boardType: targetBoard,
        includeRomanUrdu,
        projectName: project.name || 'RoboMentor Circuit',
      }),
    [labState, targetBoard, includeRomanUrdu, project.name]
  );

  const displayedCode = labState.code?.trim() ? labState.code : generatedBundle.code;
  const activeBundle: StudioFirmwareBundle =
    firmwareMeta && firmwareMeta.boardType === targetBoard
      ? { ...firmwareMeta, code: displayedCode }
      : { ...generatedBundle, code: displayedCode };

  const handleRegenerate = (boardOverride?: VirtualComponentType, ruOverride?: boolean) => {
    const nextBoard = boardOverride || targetBoard;
    const nextRu = typeof ruOverride === 'boolean' ? ruOverride : includeRomanUrdu;
    const fresh = generateCircuitFirmwareFromLabState(labState, {
      boardType: nextBoard,
      includeRomanUrdu: nextRu,
      projectName: project.name || 'RoboMentor Circuit',
    });
    onUpdateCode(fresh.code, fresh);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownload = () => {
    const blob = new Blob([displayedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeBundle.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-3.5 space-y-3 bg-[#0D131D] text-slate-100" data-testid="cd-firmware-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#1E293B]">
        <div className="flex flex-wrap items-center gap-2">
          <FileCode2 className="w-4 h-4 text-[#38BDF8]" />
          <h3 className="text-xs font-semibold text-slate-100">
            Circuit-Matched Firmware ({activeBundle.filename})
          </h3>
          <select
            aria-label="Target board for firmware"
            value={targetBoard}
            onChange={(e) => {
              const nextBoard = e.target.value as VirtualComponentType;
              setTargetBoard(nextBoard);
              handleRegenerate(nextBoard, includeRomanUrdu);
            }}
            data-testid="cd-firmware-board-select"
            className="px-2 py-1 text-[11px] bg-[#121923] border border-[#263347] rounded text-slate-100"
          >
            {MCU_BOARD_OPTIONS.filter((o) => o.value !== 'auto').map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[#0F1622] text-slate-100">
                {opt.label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#121923] border border-[#1E293B] text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeRomanUrdu}
              onChange={(e) => {
                onToggleRomanUrdu(e.target.checked);
                handleRegenerate(targetBoard, e.target.checked);
              }}
            />
            <span>Roman Urdu comments</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleRegenerate()}
            data-testid="cd-firmware-regenerate-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#121923] hover:bg-[#172130] border border-[#263347] text-[11px] font-medium text-slate-200 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Regenerate from Wiring</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#121923] hover:bg-[#172130] border border-[#263347] text-[11px] font-medium text-slate-200 whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#38BDF8]" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#121923] hover:bg-[#172130] border border-[#263347] text-[11px] font-medium text-slate-200 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Download</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onPinArtifact({
                title: `${project.name || 'Circuit'} — Firmware (${activeBundle.boardLabel})`,
                kind: 'firmware',
                content: `\`\`\`${activeBundle.language === 'python' ? 'python' : 'cpp'}\n${displayedCode}\n\`\`\``,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#087EBA] hover:bg-[#0A8FD3] text-white text-[11px] font-medium whitespace-nowrap"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Pin Firmware</span>
          </button>
        </div>
      </div>

      {/* Libraries & Setup Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
        <div className="p-2.5 rounded-md bg-[#121923] border border-[#1E293B] space-y-1">
          <div className="font-semibold text-slate-100">Required Libraries / Dependencies</div>
          <div className="font-mono text-[#38BDF8]">
            {activeBundle.librariesRequired.join(' · ')}
          </div>
        </div>
        <div className="p-2.5 rounded-md bg-[#121923] border border-[#1E293B] space-y-1">
          <div className="font-semibold text-slate-100">Board Setup Instructions</div>
          <ul className="space-y-0.5 text-slate-400">
            {activeBundle.setupSteps.map((s, i) => (
              <li key={i}>• {s}</li>
            ))}
          </ul>
        </div>
      </div>

      {/* Editable Code Buffer */}
      <textarea
        value={displayedCode}
        onChange={(e) => onUpdateCode(e.target.value, { ...activeBundle, code: e.target.value })}
        spellCheck={false}
        rows={18}
        data-testid="cd-firmware-editor"
        className="w-full p-3 rounded-md bg-[#070B11] text-slate-100 font-mono text-[11.5px] leading-relaxed border border-[#1E293B] focus:outline-none focus:border-[#38BDF8]"
      />
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  MODULES 8 & 9 — ASSEMBLY GUIDE + PROJECT COST TAB                         */
/* -------------------------------------------------------------------------- */

interface StudioAssemblyAndCostTabProps {
  projectId: string;
  projectContext: ProjectContext;
  labState: VirtualLabWorkspaceState;
  docBundle: CircuitDocumentationBundle;
  spec: CircuitProjectBuildSpec;
  assemblyOverride: StudioAssemblyGuideBundle | null;
  purposeMap: Record<string, string>;
  inventory: InventoryRecord[];
  allocations: InventoryAllocation[];
  bomItems: ProjectBomRecord[];
  onInspectIn3D: (componentIds: string[]) => void;
  onSyncToBom?: (summary: ReturnType<typeof computeStudioCostAndInventory>) => void;
  onOpenVisionScanner?: () => void;
  onPinArtifact: (draft: { title: string; kind: PinnedArtifact['kind']; content: string }) => void;
}

export const StudioAssemblyAndCostTab: React.FC<StudioAssemblyAndCostTabProps> = ({
  projectId,
  projectContext,
  labState,
  docBundle,
  spec,
  assemblyOverride,
  purposeMap,
  inventory,
  allocations,
  bomItems,
  onInspectIn3D,
  onSyncToBom,
  onOpenVisionScanner,
  onPinArtifact,
}) => {
  const [copiedDocs, setCopiedDocs] = useState(false);
  const [syncedBomNotice, setSyncedBomNotice] = useState(false);

  const guide = useMemo(
    () => assemblyOverride || buildDetailedAssemblyGuide(labState, spec),
    [assemblyOverride, labState, spec]
  );

  const costSummary = useMemo(
    () => computeStudioCostAndInventory(labState, bomItems, inventory, allocations, projectId, purposeMap),
    [labState, bomItems, inventory, allocations, projectId, purposeMap]
  );

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(formatCircuitDocumentationMarkdown(docBundle));
      setCopiedDocs(true);
      window.setTimeout(() => setCopiedDocs(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadMarkdown = () => {
    const md = formatCircuitDocumentationMarkdown(docBundle);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(projectContext.name || 'circuit').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-engineering-guide.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-3.5 space-y-5 bg-[#0D131D] text-slate-100" data-testid="cd-assembly-cost-panel">
      {/* MODULE 9 — PROJECT COST & INVENTORY STOCK COMPARISON */}
      <section className="space-y-3" data-testid="cd-cost-section">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1E293B]">
          <div>
            <h3 className="text-xs font-semibold text-slate-100">
              Project Cost &amp; Inventory Comparison
            </h3>
            <p className="text-[11px] text-slate-400">
              Uses recorded Inventory stock and catalog unit estimates. Items without verified pricing remain unverified.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenVisionScanner && (
              <button
                type="button"
                onClick={onOpenVisionScanner}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#121923] hover:bg-[#172130] border border-[#263347] text-[11px] font-medium text-slate-200 whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Scan Components</span>
              </button>
            )}
            {onSyncToBom && (
              <button
                type="button"
                onClick={() => {
                  onSyncToBom(costSummary);
                  setSyncedBomNotice(true);
                  window.setTimeout(() => setSyncedBomNotice(false), 2200);
                }}
                data-testid="cd-sync-bom-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#087EBA] hover:bg-[#0A8FD3] text-white text-[11px] font-medium whitespace-nowrap"
              >
                {syncedBomNotice ? <Check className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>{syncedBomNotice ? 'Synced to BOM' : 'Sync to Project BOM'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-[11px]">
          <div className="p-2.5 rounded-md bg-[#121923] border border-[#1E293B]">
            <div className="text-[10px] text-slate-400">Total Components</div>
            <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
              {costSummary.totalDistinctComponents} types · {costSummary.totalUnits} pcs
            </div>
          </div>
          <div className="p-2.5 rounded-md bg-[#121923] border border-[#1E293B]">
            <div className="text-[10px] text-slate-400">Estimated Build Cost</div>
            <div className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
              PKR {costSummary.pricedSubtotalPkr.toLocaleString()}
              {costSummary.unpricedItemCount > 0 ? '+' : ''}
            </div>
            {costSummary.unpricedItemCount > 0 && (
              <div className="text-[10px] text-amber-400">
                {costSummary.unpricedItemCount} unverified item{costSummary.unpricedItemCount === 1 ? '' : 's'}
              </div>
            )}
          </div>
          <div className="p-2.5 rounded-md bg-[#121923] border border-[#1E293B]">
            <div className="text-[10px] text-slate-400">Missing Items Budget</div>
            <div className="text-sm font-mono font-semibold text-[#38BDF8] tabular-nums">
              PKR {costSummary.missingEstimatedCostPkr.toLocaleString()}
            </div>
          </div>
          <div className="p-2.5 rounded-md bg-[#121923] border border-[#1E293B]">
            <div className="text-[10px] text-slate-400">Inventory Matching</div>
            <div className="text-xs font-semibold text-slate-100 mt-0.5">
              {costSummary.hasRecordedInventory
                ? `${inventory.length} stock record${inventory.length === 1 ? '' : 's'} active`
                : 'No stock recorded yet'}
            </div>
          </div>
        </div>

        {/* Cost Table */}
        <div className="overflow-x-auto border border-[#1E293B] rounded-md bg-[#090D14]">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-[#0F1622] border-b border-[#1E293B] text-slate-400 font-semibold">
                <th className="py-1.5 px-2.5">Component &amp; Model</th>
                <th className="py-1.5 px-2.5">Qty</th>
                <th className="py-1.5 px-2.5">Owned</th>
                <th className="py-1.5 px-2.5">Missing</th>
                <th className="py-1.5 px-2.5">Unit Price</th>
                <th className="py-1.5 px-2.5">Line Total</th>
                <th className="py-1.5 px-2.5">Purpose</th>
              </tr>
            </thead>
            <tbody>
              {costSummary.items.map((row) => (
                <tr key={row.componentKey} className="border-b last:border-b-0 border-[#1E293B] hover:bg-[#121923]">
                  <td className="py-1.5 px-2.5">
                    <div className="font-semibold text-slate-100">{row.name}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {row.modelNumber} · {row.operatingVoltage}
                    </div>
                  </td>
                  <td className="py-1.5 px-2.5 font-mono tabular-nums text-slate-200">{row.requiredQty}</td>
                  <td className="py-1.5 px-2.5 font-mono tabular-nums text-slate-300">
                    {costSummary.hasRecordedInventory ? row.ownedAvailableQty : '0 (none saved)'}
                  </td>
                  <td className="py-1.5 px-2.5 font-mono tabular-nums">
                    {row.missingQty === 0 ? (
                      <span className="text-emerald-400 font-semibold">Ready</span>
                    ) : (
                      <span className="text-amber-400 font-semibold">{row.missingQty} need</span>
                    )}
                  </td>
                  <td className="py-1.5 px-2.5 font-mono tabular-nums text-slate-300">
                    {row.unitPricePkr !== null ? (
                      <span>PKR {row.unitPricePkr}</span>
                    ) : (
                      <span className="text-amber-400">Price unverified</span>
                    )}
                  </td>
                  <td className="py-1.5 px-2.5 font-mono font-semibold tabular-nums text-slate-100">
                    {row.lineTotalPkr !== null ? `PKR ${row.lineTotalPkr}` : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-slate-400 max-w-xs">{row.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* MODULE 8 — STEP-BY-STEP ASSEMBLY GUIDE */}
      <section className="space-y-3" data-testid="cd-assembly-guide-section">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#1E293B]">
          <div>
            <h3 className="text-xs font-semibold text-slate-100">
              Step-by-Step Hardware Assembly &amp; Testing Guide
            </h3>
            <p className="text-[11px] text-slate-400">
              Ordered placement, pin-to-pin wiring sequence, pre-power safety checks, and verification procedure.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#121923] hover:bg-[#172130] border border-[#263347] text-[11px] font-medium text-slate-200 whitespace-nowrap"
            >
              {copiedDocs ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#38BDF8]" />}
              <span>{copiedDocs ? 'Copied Spec' : 'Copy Markdown'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#121923] hover:bg-[#172130] border border-[#263347] text-[11px] font-medium text-slate-200 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>Export .md</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onPinArtifact({
                  title: `${projectContext.name || 'Circuit'} — Assembly & Circuit Spec`,
                  kind: 'circuit',
                  content: formatCircuitDocumentationMarkdown(docBundle),
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#087EBA] hover:bg-[#0A8FD3] text-white text-[11px] font-medium whitespace-nowrap"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>Pin to Project</span>
            </button>
          </div>
        </div>

        {/* Placement + Safety + Testing Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
          <div className="p-3 rounded-md bg-[#121923] border border-[#1E293B] space-y-1.5">
            <div className="font-semibold text-slate-100">1. Component Placement</div>
            <ul className="space-y-1 text-slate-400">
              {guide.placementNotes.map((n, i) => (
                <li key={i}>• {n}</li>
              ))}
            </ul>
          </div>
          <div className="p-3 rounded-md bg-[#121923] border border-[#1E293B] space-y-1.5">
            <div className="font-semibold text-slate-100">2. Pre-Power Safety Checks</div>
            <ul className="space-y-1 text-slate-400">
              {guide.safetyChecks.map((s, i) => (
                <li key={i}>• {s}</li>
              ))}
            </ul>
          </div>
          <div className="p-3 rounded-md bg-[#121923] border border-[#1E293B] space-y-1.5">
            <div className="font-semibold text-slate-100">3. Testing &amp; Expected Result</div>
            <ul className="space-y-1 text-slate-400">
              {guide.testingProcedure.map((t, i) => (
                <li key={i}>• {t}</li>
              ))}
            </ul>
            <p className="pt-1 text-[#38BDF8] font-medium">
              Expected: {guide.expectedResult}
            </p>
          </div>
        </div>

        {/* Ordered Wiring Sequence */}
        <ol className="space-y-1.5">
          {guide.wiringSequence.map((step) => (
            <li
              key={step.stepNumber}
              className="p-2.5 rounded-md bg-[#121923] border border-[#1E293B] text-[11px] flex items-start justify-between gap-2.5"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="px-1.5 py-0.5 rounded bg-[#087EBA] text-white font-mono text-[10px] font-bold shrink-0">
                  {step.stepNumber}
                </span>
                <div className="min-w-0">
                  <div className="font-semibold text-slate-100">
                    {step.title}{' '}
                    <span className="text-[10px] font-mono text-slate-400 uppercase">
                      [{step.category}]
                    </span>
                  </div>
                  <p className="text-slate-400 mt-0.5">{step.instruction}</p>
                </div>
              </div>
              {step.focusComponentIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onInspectIn3D(step.focusComponentIds)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#090D14] hover:bg-[#172130] border border-[#263347] text-[10px] font-medium text-[#38BDF8] shrink-0 whitespace-nowrap"
                >
                  <Focus className="w-3 h-3" />
                  <span>Show on Bench</span>
                </button>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
};
