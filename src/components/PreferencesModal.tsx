import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Cpu, GraduationCap, Sliders, Wrench, X } from 'lucide-react';
import { ExperienceLevel, UserPreferences } from '../types/workspace';
import { BLUEPRINT_LIMITS, sanitizeUserPreferences } from '../lib/blueprintValidation';
import {
  MODAL_OVERLAY_TRANSITION,
  MODAL_PANEL_ANIMATE,
  MODAL_PANEL_EXIT,
  MODAL_PANEL_INITIAL,
  SPRING_MICRO,
  SPRING_PILL,
  TRANSITION_MODAL,
} from '../lib/motion';

interface PreferencesModalProps {
  open: boolean;
  mode: 'onboarding' | 'edit';
  initialPreferences: UserPreferences;
  userName?: string | null;
  saving?: boolean;
  onSave: (preferences: UserPreferences) => Promise<void> | void;
  onClose: () => void;
}

const DIFFICULTY_OPTIONS: Array<{
  id: ExperienceLevel;
  title: string;
  subtitle: string;
  detail: string;
}> = [
  {
    id: 'Beginner',
    title: 'Beginner',
    subtitle: 'Guided & safety-first',
    detail: 'Plain-language electronics terms, step-by-step wiring checks, heavily commented code.',
  },
  {
    id: 'Intermediate',
    title: 'Intermediate',
    subtitle: 'Practical bench builder',
    detail: 'Logic-level checks, decoupling, non-blocking state machines, targeted bench diagnostics.',
  },
  {
    id: 'Advanced',
    title: 'Advanced',
    subtitle: 'Senior systems depth',
    detail: 'Register/DMA timing, gate-charge & thermal margins, IPC-2221 traces, PID stability.',
  },
];

const BOARD_SUGGESTIONS = [
  'ESP32-S3',
  'Arduino Uno / Nano',
  'STM32F4',
  'RP2040 / Pico',
  'Raspberry Pi',
];

const TOOLCHAIN_SUGGESTIONS = [
  'PlatformIO / Arduino IDE',
  'ESP-IDF + KiCad',
  'MicroPython',
  'STM32CubeIDE',
  'ROS 2 + Gazebo',
];

const FOCUS_SUGGESTIONS = [
  'Autonomous Robotics & Sensor Systems',
  'IoT & Wireless Telemetry',
  'Motor Control & Custom PCBs',
  'Computer Vision & Edge AI',
];

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  open,
  mode,
  initialPreferences,
  userName,
  saving = false,
  onSave,
  onClose,
}) => {
  const [form, setForm] = useState<UserPreferences>(initialPreferences);
  const [wasOpen, setWasOpen] = useState(false);

  if (open && !wasOpen) {
    setWasOpen(true);
    setForm(sanitizeUserPreferences(initialPreferences));
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const toggleBoardToken = (board: string) => {
    const tokens = form.preferredBoards
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = tokens.some((t) => t.toLowerCase() === board.toLowerCase());
    const next = exists
      ? tokens.filter((t) => t.toLowerCase() !== board.toLowerCase())
      : [...tokens, board];
    setForm((prev) => ({
      ...prev,
      preferredBoards: next.join(', ').slice(0, BLUEPRINT_LIMITS.preferredBoardsMax),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeUserPreferences({
      ...form,
      onboardingCompleted: true,
    });
    await onSave(clean);
  };

  const handleSkipOnboarding = async () => {
    const clean = sanitizeUserPreferences({
      ...initialPreferences,
      onboardingCompleted: true,
    });
    await onSave(clean);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={MODAL_OVERLAY_TRANSITION}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="preferences-modal-title"
          data-testid="preferences-modal"
        >
          <motion.div
            initial={MODAL_PANEL_INITIAL}
            animate={MODAL_PANEL_ANIMATE}
            exit={MODAL_PANEL_EXIT}
            transition={TRANSITION_MODAL}
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/assets/aistudio/Sky-Capped_Robot_Mentor_Icon_c4496224.png"
                  alt="RoboMentor.Ai"
                  className="w-10 h-10 rounded-xl bg-white border border-slate-200 object-contain p-0.5 shrink-0"
                />
                <div className="min-w-0">
                  <h2
                    id="preferences-modal-title"
                    className="font-display text-base font-semibold text-slate-900"
                  >
                    {mode === 'onboarding'
                      ? `Welcome${userName ? `, ${userName.split(' ')[0]}` : ''} — Tailor Your Studio`
                      : 'Engineer Preferences & Default Difficulty'}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {mode === 'onboarding'
                      ? 'Set your default difficulty and hardware preferences so RoboMentor.Ai adapts explanations, safety checks, and new projects to you. You can change these anytime.'
                      : 'Update your default difficulty level, preferred boards, and toolchain used by the AI Mentor and new project templates.'}
                  </p>
                </div>
              </div>

              {mode === 'edit' && (
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-200/60 shrink-0"
                  aria-label="Close preferences dialog"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Body */}
            <form
              id="preferences-form"
              onSubmit={(e) => void handleSubmit(e)}
              className="flex-1 overflow-y-auto p-5 space-y-5"
            >
              {/* Question 1: Default Difficulty Level (Strictly 3 Levels) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <GraduationCap className="w-3.5 h-3.5 text-[#087EBA]" />
                    <span>1. Default Difficulty Level</span>
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Adjusts AI Mentor system prompt &amp; new project defaults
                  </span>
                </div>

                <div
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                  role="radiogroup"
                  aria-label="Default Difficulty Level"
                >
                  {DIFFICULTY_OPTIONS.map((opt) => {
                    const selected = form.defaultDifficulty === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`pref-difficulty-${opt.id.toLowerCase()}`}
                        onClick={() =>
                          setForm((prev) => ({ ...prev, defaultDifficulty: opt.id }))
                        }
                        className={`relative text-left p-3 rounded-lg border transition-colors flex flex-col justify-between gap-1.5 overflow-hidden ${
                          selected
                            ? 'border-[#087EBA] ring-2 ring-[#087EBA]/20'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                        }`}
                      >
                        {selected && (
                          <motion.span
                            layoutId="pref-difficulty-active"
                            transition={SPRING_PILL}
                            className="absolute inset-0 bg-sky-50/70"
                            aria-hidden="true"
                          />
                        )}
                        <div className="relative z-10 flex items-center justify-between gap-2 w-full">
                          <span className="text-xs font-semibold text-slate-900">
                            {opt.title}
                          </span>
                          <AnimatePresence>
                            {selected && (
                              <motion.span
                                initial={{ opacity: 0, scale: 0.75 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.75 }}
                                transition={SPRING_MICRO}
                                className="w-4 h-4 rounded-full bg-[#087EBA] text-white inline-flex items-center justify-center shrink-0"
                              >
                                <Check className="w-2.5 h-2.5" />
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </div>
                        <div className="relative z-10 text-[11px] font-medium text-[#087EBA]">
                          {opt.subtitle}
                        </div>
                        <p className="relative z-10 text-[11px] leading-snug text-slate-600">{opt.detail}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question 2: Primary Focus */}
              <div className="space-y-2">
                <label
                  htmlFor="pref-primary-focus"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#087EBA]" />
                  <span>2. What are you primarily building?</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {FOCUS_SUGGESTIONS.map((focus) => {
                    const active = form.primaryFocus.trim().toLowerCase() === focus.toLowerCase();
                    return (
                      <button
                        key={focus}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, primaryFocus: focus }))}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                          active
                            ? 'bg-[#087EBA]/10 text-[#087EBA] border-[#087EBA]/40'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'
                        }`}
                      >
                        {focus}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="pref-primary-focus"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.primaryFocusMax}
                  value={form.primaryFocus}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, primaryFocus: e.target.value }))
                  }
                  placeholder="e.g. Autonomous Robotics & Sensor Systems"
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#087EBA]/20 focus:border-[#087EBA]"
                />
              </div>

              {/* Question 3: Preferred Hardware Boards */}
              <div className="space-y-2">
                <label
                  htmlFor="pref-boards"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900"
                >
                  <Cpu className="w-3.5 h-3.5 text-[#087EBA]" />
                  <span>3. Preferred Microcontrollers &amp; Boards</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {BOARD_SUGGESTIONS.map((board) => {
                    const active = form.preferredBoards
                      .toLowerCase()
                      .includes(board.toLowerCase());
                    return (
                      <button
                        key={board}
                        type="button"
                        onClick={() => toggleBoardToken(board)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                          active
                            ? 'bg-[#087EBA]/10 text-[#087EBA] border-[#087EBA]/40'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'
                        }`}
                      >
                        {board}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="pref-boards"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.preferredBoardsMax}
                  value={form.preferredBoards}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, preferredBoards: e.target.value }))
                  }
                  placeholder="e.g. ESP32-S3, Arduino Uno, STM32F4"
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#087EBA]/20 focus:border-[#087EBA]"
                />
              </div>

              {/* Question 4: Preferred Toolchain */}
              <div className="space-y-2">
                <label
                  htmlFor="pref-toolchain"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900"
                >
                  <Wrench className="w-3.5 h-3.5 text-[#087EBA]" />
                  <span>4. Preferred Firmware &amp; EDA Toolchain</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TOOLCHAIN_SUGGESTIONS.map((tool) => {
                    const active =
                      form.preferredToolchain.trim().toLowerCase() === tool.toLowerCase();
                    return (
                      <button
                        key={tool}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, preferredToolchain: tool }))
                        }
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                          active
                            ? 'bg-[#087EBA]/10 text-[#087EBA] border-[#087EBA]/40'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-900'
                        }`}
                      >
                        {tool}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="pref-toolchain"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.preferredToolchainMax}
                  value={form.preferredToolchain}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, preferredToolchain: e.target.value }))
                  }
                  placeholder="e.g. PlatformIO / Arduino IDE, ESP-IDF, KiCad"
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#087EBA]/20 focus:border-[#087EBA]"
                />
              </div>
            </form>

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <span className="text-[11px] text-slate-500">
                Saved to your account · Editable anytime in Preferences
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {mode === 'onboarding' ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSkipOnboarding()}
                    data-testid="preferences-skip-btn"
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50"
                  >
                    Use defaults
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={onClose}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  form="preferences-form"
                  disabled={saving}
                  data-testid="preferences-save-btn"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#087EBA] hover:bg-[#076CA0] rounded-md disabled:opacity-60"
                >
                  {saving
                    ? 'Saving...'
                    : mode === 'onboarding'
                    ? 'Save & Enter Studio'
                    : 'Save Preferences'}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
