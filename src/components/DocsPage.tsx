import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Box,
  Bug,
  CheckCircle2,
  Cpu,
  Flame,
  FolderKanban,
  GraduationCap,
  History,
  Keyboard,
  Layers,
  PenTool,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
} from 'lucide-react';
import { SECTION_DEFINITIONS } from '../lib/prompts';
import { SHORTCUT_REFERENCE } from '../lib/keyboardShortcuts';
import { EASE_OUT_SNAPPY, SPRING_PILL } from '../lib/motion';

interface DocsPageProps {
  isAuthenticated: boolean;
  authBusy: boolean;
  onBackHome: () => void;
  onSignInOrEnter: () => void;
}

const DOC_SECTIONS = [
  { id: 'overview', label: 'Overview & Workflow' },
  { id: 'preferences-difficulty', label: 'Onboarding & Difficulty Levels' },
  { id: 'engineering-stages', label: '9-Stage Build Guide' },
  { id: 'virtual-lab', label: 'Virtual Lab & Thermal Heatmap' },
  { id: 'circuit-3d-kicad', label: '3D PCB & KiCad Previews' },
  { id: 'project-library', label: '400-Project Library' },
  { id: 'firmware-memory', label: 'Serial Emulator & Memory' },
  { id: 'shortcuts-security', label: 'Shortcuts & Cloud Sync' },
] as const;

export const DocsPage: React.FC<DocsPageProps> = ({
  isAuthenticated,
  authBusy,
  onBackHome,
  onSignInOrEnter,
}) => {
  const [activeAnchor, setActiveAnchor] = useState<string>('overview');

  useEffect(() => {
    const elements = DOC_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null
    );
    if (elements.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveAnchor(visible[0].target.id);
        }
      },
      { rootMargin: '-84px 0px -65% 0px', threshold: 0.05 }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const scrollToSection = (id: string) => {
    setActiveAnchor(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2, ease: EASE_OUT_SNAPPY }}
      data-testid="docs-page"
      className="min-h-screen bg-[#F7F8FA] text-[#172033] flex flex-col"
    >
      {/* Sticky Documentation Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E8ECF1]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-10 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-2.5 text-left group focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#087EBA] rounded-md"
            >
              <img
                src="/assets/aistudio/Sky-Capped_Robot_Mentor_Icon_c4496224.png"
                alt="RoboMentor.Ai"
                className="w-8 h-8 rounded-lg bg-white border border-[#E8ECF1] object-contain p-0.5 shrink-0 transition-transform duration-150 group-hover:-rotate-6"
              />
              <span className="font-display text-sm sm:text-base font-semibold tracking-tight text-[#172033] whitespace-nowrap">
                RoboMentor.Ai
              </span>
            </button>
            <span className="hidden sm:inline text-[#CBD5E1]" aria-hidden="true">
              /
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#087EBA] whitespace-nowrap">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Documentation</span>
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onBackHome}
              data-testid="docs-back-home-btn"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium text-[#172033] bg-white hover:bg-[#F7F8FA] border border-[#E8ECF1] rounded-lg transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Back to Home</span>
              <span className="sm:hidden">Home</span>
            </button>
            <button
              type="button"
              onClick={onSignInOrEnter}
              disabled={authBusy}
              data-testid="docs-primary-cta-btn"
              className="btn-3d-primary group inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white rounded-lg whitespace-nowrap disabled:opacity-60"
            >
              <span>
                {isAuthenticated
                  ? 'Open Workspace'
                  : authBusy
                  ? 'Signing in...'
                  : 'Sign in'}
              </span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout: Sticky TOC + Structured Reference Content */}
      <div className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-10 flex flex-col lg:flex-row gap-8 lg:gap-12">
        {/* Left Navigation Rail */}
        <aside className="lg:w-64 shrink-0">
          <div className="lg:sticky lg:top-24 space-y-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] px-2">
              Reference Guide
            </div>
            <nav
              aria-label="Documentation sections"
              className="flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0"
            >
              {DOC_SECTIONS.map((sec) => {
                const active = activeAnchor === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => scrollToSection(sec.id)}
                    className={`relative px-3 py-2 text-xs sm:text-[13px] font-medium rounded-lg text-left transition-colors whitespace-nowrap lg:whitespace-normal shrink-0 ${
                      active
                        ? 'text-[#087EBA]'
                        : 'text-[#64748B] hover:bg-white hover:text-[#172033]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="docs-toc-active"
                        transition={SPRING_PILL}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg bg-[#087EBA]/10"
                      />
                    )}
                    <span className="relative z-10">{sec.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="hidden lg:block rounded-xl border border-[#E8ECF1] bg-white p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#172033]">
                <GraduationCap className="w-4 h-4 text-[#087EBA]" />
                <span>3 Adaptive Depth Modes</span>
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Switch between <strong className="text-[#172033]">Beginner</strong>,{' '}
                <strong className="text-[#172033]">Intermediate</strong>, and{' '}
                <strong className="text-[#172033]">Advanced</strong> anytime in Preferences or per project.
              </p>
            </div>
          </div>
        </aside>

        {/* Documentation Body */}
        <main className="flex-1 min-w-0 space-y-10 pb-16">
          {/* 1. Overview */}
          <motion.section
            id="overview"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT_SNAPPY }}
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-5 shadow-[0_1px_2px_rgba(23,32,51,0.03)]"
          >
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087EBA]">
                <Bot className="w-3.5 h-3.5" />
                <span>Platform Architecture</span>
              </span>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#172033]">
                RoboMentor.Ai Engineering Studio Documentation
              </h1>
              <p className="text-sm sm:text-[15px] leading-relaxed text-[#475569] max-w-3xl">
                RoboMentor.Ai is an integrated embedded systems and robotics studio that links structured engineering guidance, an interactive circuit &amp; firmware Virtual Lab, 3D PCB inspection, and a 400-build blueprint catalog inside one persistent project workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="surface-3d-card rounded-xl bg-[#F7F8FA]/70 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#172033]">
                  <PenTool className="w-4 h-4 text-[#087EBA]" />
                  <span>Design</span>
                </div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Structure requirements, BOMs, voltage domains, and tscircuit schematics with automatic cross-section pin sharing.
                </p>
              </div>
              <div className="surface-3d-card rounded-xl bg-[#F7F8FA]/70 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#172033]">
                  <Activity className="w-4 h-4 text-[#16A36A]" />
                  <span>Simulate</span>
                </div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Test wiring netlists in Virtual Lab, run Electrical Rules Checks (ERC), inspect 3D PCBs, and monitor thermal hotspots.
                </p>
              </div>
              <div className="surface-3d-card rounded-xl bg-[#F7F8FA]/70 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#172033]">
                  <Bug className="w-4 h-4 text-[#E5A12B]" />
                  <span>Debug</span>
                </div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Diagnose brownouts, I2C NACKs, and strapping pin conflicts using live Serial Monitor traces and ranked fault trees.
                </p>
              </div>
            </div>
          </motion.section>

          {/* 2. Onboarding & Difficulty Levels */}
          <section
            id="preferences-difficulty"
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-5"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#087EBA]">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Personalization</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#172033]">
                First-Time Onboarding, Preferences &amp; 3 Difficulty Levels
              </h2>
              <p className="text-sm text-[#475569] leading-relaxed">
                On your first verified sign-in, RoboMentor.Ai presents an onboarding questionnaire to capture your default difficulty level, preferred microcontrollers, firmware/EDA toolchain, and robotics focus. These settings seed new projects and directly shape the AI Mentor&apos;s system prompt—and you can update them anytime from <strong className="text-[#172033]">Preferences</strong> in the sidebar or project menu, or override difficulty per project during creation.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-[#E8ECF1] p-4 space-y-2">
                <div className="text-xs font-semibold text-[#087EBA]">Level 01</div>
                <h3 className="font-display text-sm font-semibold text-[#172033]">Beginner</h3>
                <ul className="text-xs text-[#475569] space-y-1.5 list-disc pl-4">
                  <li>Defines electronics jargon (pull-ups, PWM, common ground, flyback diodes) on first use.</li>
                  <li>Highlights 3.3 V vs 5 V rail safety and polarity checks before power-on.</li>
                  <li>Produces heavily commented firmware with clear Serial Monitor print checks.</li>
                </ul>
              </div>
              <div className="rounded-xl border border-[#087EBA]/40 bg-sky-50/40 p-4 space-y-2">
                <div className="text-xs font-semibold text-[#087EBA]">Level 02</div>
                <h3 className="font-display text-sm font-semibold text-[#172033]">Intermediate</h3>
                <ul className="text-xs text-[#475569] space-y-1.5 list-disc pl-4">
                  <li>Assumes breadboard, multimeter, and Arduino/ESP32 fundamentals.</li>
                  <li>Focuses on decoupling caps, I2C pull-up sizing, level shifting, and non-blocking <code className="font-mono">millis()</code> state machines.</li>
                  <li>Balances concise BOM trade-offs with targeted bench diagnostics.</li>
                </ul>
              </div>
              <div className="rounded-xl border border-[#E8ECF1] p-4 space-y-2">
                <div className="text-xs font-semibold text-[#087EBA]">Level 03</div>
                <h3 className="font-display text-sm font-semibold text-[#172033]">Advanced</h3>
                <ul className="text-xs text-[#475569] space-y-1.5 list-disc pl-4">
                  <li>Register/DMA/ISR timing, atomic concurrency, and memory budgets.</li>
                  <li>MOSFET gate charge, thermal dissipation margins, and IPC-2221 trace-width math.</li>
                  <li>Closed-loop PID anti-windup, star grounding, EMI separation, and formal bring-up tolerances.</li>
                </ul>
              </div>
            </div>
          </section>

          {/* 3. 9-Stage Build Guide */}
          <section
            id="engineering-stages"
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#087EBA]">
                <Layers className="w-3.5 h-3.5" />
                <span>Shared Context Pipeline</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#172033]">
                9-Stage Engineering Build Guide
              </h2>
              <p className="text-sm text-[#475569] leading-relaxed">
                Each project divides into nine specialist threads. Whenever you pin an artifact (pin map, BOM, power budget, schematic, or KiCad file) or discuss decisions in one stage, dependent downstream stages automatically read those updates and flag stale threads so hardware and code stay synchronized.
              </p>
            </div>

            <div className="overflow-x-auto border border-[#E8ECF1] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F7F8FA] border-b border-[#E8ECF1] text-[#475569]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Stage</th>
                    <th className="py-2.5 px-3 font-semibold">Purpose</th>
                    <th className="py-2.5 px-3 font-semibold">Key Outputs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8ECF1]">
                  {SECTION_DEFINITIONS.map((sec) => (
                    <tr key={sec.id} className="hover:bg-[#F7F8FA]/60">
                      <td className="py-2.5 px-3 font-medium text-[#172033] whitespace-nowrap">
                        <span className="font-mono text-[#087EBA] mr-1.5">{sec.index}</span>
                        {sec.name}
                      </td>
                      <td className="py-2.5 px-3 text-[#475569]">{sec.purpose}</td>
                      <td className="py-2.5 px-3 text-[#64748B]">{sec.primaryOutputs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 4. Virtual Lab & Heatmap */}
          <section
            id="virtual-lab"
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#16A36A]">
                <Cpu className="w-3.5 h-3.5" />
                <span>Interactive Simulation Workbench</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#172033]">
                Virtual Lab, Quick-Add Catalog &amp; Thermal Heatmap
              </h2>
              <p className="text-sm text-[#475569] leading-relaxed">
                Switch to <strong className="text-[#172033]">Virtual Lab</strong> from the top mode bar to wire microcontrollers, drivers, sensors, and power rails visually on an interactive bench before touching physical hardware.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-[#475569]">
              <div className="rounded-xl border border-[#E8ECF1] p-4 space-y-1.5">
                <div className="font-semibold text-[#172033] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#16A36A]" />
                  <span>Deterministic Electrical Rules Check (ERC)</span>
                </div>
                <p className="leading-relaxed">
                  Automatically flags 5 V-to-3.3 V logic mismatches, missing common ground references, unpowered sensor rails, and pin contention—with one-click auto-fix assistance.
                </p>
              </div>
              <div className="rounded-xl border border-[#E8ECF1] p-4 space-y-1.5">
                <div className="font-semibold text-[#172033] flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-[#E5A12B]" />
                  <span>Power &amp; Thermal Heatmap Overlay</span>
                </div>
                <p className="leading-relaxed">
                  Toggle the Thermal Heatmap overlay to visualize component-level dissipation (mW) and estimated temperature rise across regulators, motor H-bridges, and LEDs under active sensor/load sliders.
                </p>
              </div>
            </div>
          </section>

          {/* 5. 3D PCB & KiCad */}
          <section
            id="circuit-3d-kicad"
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#087EBA]">
              <Box className="w-3.5 h-3.5" />
              <span>Spatial Hardware Inspection</span>
            </div>
            <h2 className="font-display text-xl font-semibold text-[#172033]">
              3D Circuit Viewport, tscircuit &amp; KiCad Artifact Previews
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed">
              Inside <strong className="text-[#172033]">Circuit Design</strong>, interactive 3D board views synchronize directly with your pinned schematics and wiring tables. Upload or pin <code className="font-mono">.kicad_pcb</code> and <code className="font-mono">.kicad_sch</code> files to inspect 2D/3D board previews inline and reference exact net names across Debugging and PCB Manufacturing.
            </p>
          </section>

          {/* 6. 400-Project Library */}
          <section
            id="project-library"
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#087EBA]">
              <FolderKanban className="w-3.5 h-3.5" />
              <span>Curated Blueprints</span>
            </div>
            <h2 className="font-display text-xl font-semibold text-[#172033]">
              400 Robotics &amp; Embedded Projects Library
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed">
              Filter 400 robotics, telemetry, vision, and automation projects across Arduino, ESP32, Raspberry Pi, and ESP32-CAM. Inspect parts, pin wiring, starter code, and open any blueprint directly as a new workspace project or Virtual Lab preset.
            </p>
          </section>

          {/* 7. Serial Monitor & Memory */}
          <section
            id="firmware-memory"
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#087EBA]">
              <Terminal className="w-3.5 h-3.5" />
              <span>Bench Diagnostics &amp; Recall</span>
            </div>
            <h2 className="font-display text-xl font-semibold text-[#172033]">
              Serial Emulator, Web Serial Bridge &amp; Persistent Memory Bank
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed">
              Firmware and Debugging threads embed an interactive Serial Monitor supporting both simulated telemetry and Chromium Web Serial USB device streaming. Forward serial errors directly to the Debugging mentor, and store cross-session hardware preferences or lessons learned in the Agent Memory Bank.
            </p>
          </section>

          {/* 8. Shortcuts & Security */}
          <section
            id="shortcuts-security"
            className="scroll-mt-24 rounded-2xl border border-[#E8ECF1] bg-white p-6 sm:p-8 space-y-5"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#087EBA]">
                <Keyboard className="w-3.5 h-3.5" />
                <span>Power Workflow &amp; Cloud Isolation</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#172033]">
                Keyboard Shortcuts, Version Snapshots &amp; Account Security
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {SHORTCUT_REFERENCE.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-[#E8ECF1] bg-[#F7F8FA]/60"
                >
                  <span className="text-[#475569]">{item.description}</span>
                  <kbd className="font-mono text-[11px] font-medium text-[#172033] bg-white border border-[#E8ECF1] px-2 py-0.5 rounded shrink-0">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[#E8ECF1] bg-[#F7F8FA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#16A36A] shrink-0 mt-0.5" />
                <div className="text-xs text-[#475569] space-y-1">
                  <div className="font-semibold text-[#172033] flex items-center gap-1.5">
                    <span>Verified Cloud Sync &amp; Immutable Checkpoints</span>
                    <History className="w-3.5 h-3.5 text-[#087EBA]" />
                  </div>
                  <p>
                    Workspaces require verified Google Sign-In, enforce owner-isolated Firestore rules per user UID, and record immutable Version History snapshots before context updates or artifact edits.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignInOrEnter}
                disabled={authBusy}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#087EBA] hover:bg-[#076CA0] rounded-lg whitespace-nowrap shrink-0"
              >
                <span>{isAuthenticated ? 'Return to Studio' : 'Sign in to Start'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        </main>
      </div>
    </motion.div>
  );
};
