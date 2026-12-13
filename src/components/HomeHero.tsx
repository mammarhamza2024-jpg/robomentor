import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bug,
  Loader2,
  LogOut,
  PenTool,
  X,
} from 'lucide-react';
import type { AuthGateStatus } from '../lib/authGate';
import { EASE_OUT_SNAPPY, SPRING_PILL } from '../lib/motion';

type HeroTopicId = 'build-guide' | 'virtual-lab' | 'circuit-3d' | 'project-library';
type HeroVerbId = 'design' | 'simulate' | 'debug';

interface HeroTopic {
  id: HeroTopicId;
  navLabel: string;
  indexLabel: string;
  headlineNote: string;
  summary: string;
}

const HERO_TOPICS: HeroTopic[] = [
  {
    id: 'build-guide',
    navLabel: 'Build Guide',
    indexLabel: '01. Build Guide',
    headlineNote: 'Nine structured stages from parts list to board bring-up.',
    summary:
      'Step through system architecture, BOM selection, wiring verification, firmware, and hardware bring-up with persistent project memory.',
  },
  {
    id: 'virtual-lab',
    navLabel: 'Virtual Lab',
    indexLabel: '02. Virtual Lab',
    headlineNote: 'Live circuit simulation, logic scope, and thermal checks.',
    summary:
      'Drop sensors onto an interactive bench, inspect signal timing, and spot thermal hotspots before wiring hardware.',
  },
  {
    id: 'circuit-3d',
    navLabel: '3D & PCB',
    indexLabel: '03. 3D & PCB',
    headlineNote: 'Interactive 3D circuit boards, KiCad previews, and pin maps.',
    summary:
      'Inspect generated 3D PCBs, trace schematic connections, and lock verified GPIO pinouts across every engineering thread.',
  },
  {
    id: 'project-library',
    navLabel: 'Project Library',
    indexLabel: '04. Project Library',
    headlineNote: '400 robotics builds ready to customize and simulate.',
    summary:
      'Open curated rover, drone, sensor node, and robotic arm blueprints directly into your workspace after signing in.',
  },
];

interface HomeHeroProps {
  authStatus: AuthGateStatus;
  authBusy: boolean;
  authError: string | null;
  userEmail?: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenDocs: () => void;
  onClearAuthError: () => void;
}

export const HomeHero: React.FC<HomeHeroProps> = ({
  authStatus,
  authBusy,
  authError,
  userEmail,
  onSignIn,
  onSignOut,
  onOpenDocs,
  onClearAuthError,
}) => {
  const [activeTopicId, setActiveTopicId] = useState<HeroTopicId>('build-guide');
  const [activeVerb, setActiveVerb] = useState<HeroVerbId | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const activeTopic =
    HERO_TOPICS.find((topic) => topic.id === activeTopicId) || HERO_TOPICS[0];

  const isChecking = authStatus === 'checking';
  const isUnverified = authStatus === 'unverified';

  const handleVerbInteract = (verb: HeroVerbId, targetTopic: HeroTopicId) => {
    setActiveVerb(verb);
    setActiveTopicId(targetTopic);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      video.pause();
      return;
    }

    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Browsers may block unmuted playback; video is muted, ignore transient abort.
      });
    }
  }, []);

  return (
    <section
      data-testid="home-hero-screen"
      className="relative h-dvh w-full overflow-hidden bg-[#070B12] text-slate-100 flex flex-col justify-between select-none"
    >
      {/* Full-Bleed Background Video + Fallback Canvas */}
      <div
        aria-hidden="true"
        className="absolute inset-0 z-0 overflow-hidden bg-[#070B12]"
      >
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 72% 38%, rgba(14, 165, 233, 0.16), transparent 48%), radial-gradient(circle at 22% 72%, rgba(245, 158, 11, 0.08), transparent 42%), linear-gradient(135deg, #070B12 0%, #0D1624 55%, #08101B 100%)',
          }}
        />
        {!videoFailed && (
          <video
            ref={videoRef}
            data-testid="hero-background-video"
            className="absolute inset-0 w-full h-full object-cover object-center"
            src="/assets/aistudio/gemini_generated_video_c6342215_b0c18643.mp4"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onError={() => setVideoFailed(true)}
          />
        )}
        {/* Measured Contrast Scrims for WCAG AA Legibility Across Video Frames */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#070B12]/90 via-[#070B12]/65 to-[#070B12]/30" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070B12]/90 via-[#070B12]/20 to-[#070B12]/75" />
      </div>

      {/* Top Bar: Single Row, 3 Zones (Brand — 4 Nav Links — Docs & Sign in) */}
      <motion.header
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: EASE_OUT_SNAPPY }}
        className="relative z-20 shrink-0 w-full max-w-[1360px] mx-auto px-5 sm:px-8 lg:px-12 h-16 sm:h-[72px] flex items-center justify-between gap-6"
      >
        {/* Zone 1: Brand Lockup with Attached Robot Mentor Icon */}
        <button
          type="button"
          onClick={() => {
            setActiveVerb(null);
            setActiveTopicId('build-guide');
          }}
          className="group inline-flex items-center gap-2.5 font-display text-base sm:text-lg font-semibold tracking-tight text-white hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400 rounded-md"
        >
          <img
            src="/assets/aistudio/Sky-Capped_Robot_Mentor_Icon_c4496224.png"
            alt="RoboMentor.Ai"
            data-testid="hero-brand-icon"
            className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain shadow-sm shrink-0 transition-transform duration-200 ease-out group-hover:-rotate-6 group-hover:scale-105"
          />
          <span>RoboMentor.Ai</span>
        </button>

        {/* Zone 2: 4 Single-line Navigation Links with Gliding Active Underline */}
        <nav
          aria-label="Workspace Capabilities"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {HERO_TOPICS.map((topic) => {
            const isActive = topic.id === activeTopicId;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => {
                  setActiveVerb(null);
                  setActiveTopicId(topic.id);
                }}
                aria-current={isActive ? 'true' : undefined}
                className={`relative py-1.5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400 ${
                  isActive ? 'text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                <span>{topic.navLabel}</span>
                {isActive && (
                  <motion.span
                    layoutId="hero-nav-underline"
                    transition={SPRING_PILL}
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Docs Button + Primary Sign In / Sign Out */}
        <div className="flex items-center gap-2.5 shrink-0">
          <a
            href="/docs"
            onClick={(e) => {
              e.preventDefault();
              onOpenDocs();
            }}
            data-testid="navbar-docs-btn"
            className="group inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-100 bg-white/10 hover:bg-white/18 border border-white/20 rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 active:scale-[0.97]"
          >
            <BookOpen className="w-3.5 h-3.5 text-sky-300 shrink-0 transition-transform duration-150 group-hover:scale-110" />
            <span>Docs</span>
          </a>

          {isUnverified ? (
            <button
              type="button"
              onClick={onSignOut}
              disabled={authBusy}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-white/12 hover:bg-white/20 border border-white/25 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authBusy || isChecking}
              data-testid="navbar-signin-btn"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-[#070B12] bg-[#38BDF8] hover:bg-[#7DD3FC] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
            >
              {authBusy || isChecking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : null}
              <span>{authBusy ? 'Signing in...' : 'Sign in'}</span>
            </button>
          )}
        </div>
      </motion.header>

      {/* Center Hero Copy & Primary Workspace Login CTA */}
      <main className="relative z-10 flex-1 min-h-0 w-full max-w-[1360px] mx-auto px-5 sm:px-8 lg:px-12 flex items-center">
        <div className="max-w-2xl space-y-5 sm:space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: 0.03, ease: EASE_OUT_SNAPPY }}
            className="flex flex-wrap items-center gap-2 text-xs sm:text-[13px] font-medium text-sky-300 tracking-[0.02em]"
          >
            <span>Embedded Systems</span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span>Robotics Workbench</span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span>3D Circuit Lab</span>
          </motion.div>

          <motion.h1
            data-testid="hero-headline"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.07, ease: EASE_OUT_SNAPPY }}
            className="font-display font-semibold text-white tracking-tight leading-[1.15] text-balance"
            style={{ fontSize: 'clamp(2.05rem, 4.1vw, 3.65rem)' }}
          >
            <span className="inline-flex items-baseline whitespace-nowrap">
              <button
                type="button"
                data-testid="hero-verb-design"
                onMouseEnter={() => handleVerbInteract('design', 'circuit-3d')}
                onFocus={() => handleVerbInteract('design', 'circuit-3d')}
                onClick={() => handleVerbInteract('design', 'circuit-3d')}
                className={`group relative inline-flex items-center gap-2 align-baseline pb-0.5 transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400 rounded-xs ${
                  activeVerb === 'design'
                    ? 'text-sky-200 -translate-y-0.5'
                    : 'text-white hover:text-sky-200 hover:-translate-y-0.5'
                }`}
              >
                <PenTool
                  aria-hidden="true"
                  className={`w-[0.72em] h-[0.72em] text-sky-300 shrink-0 transition-transform duration-200 ease-out ${
                    activeVerb === 'design'
                      ? '-rotate-12 scale-110'
                      : 'group-hover:-rotate-12 group-hover:scale-105'
                  }`}
                />
                <span>Design</span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full transition-all duration-200 ${
                    activeVerb === 'design'
                      ? 'bg-sky-400 scale-x-100'
                      : 'bg-sky-400/40 scale-x-95 group-hover:bg-sky-400 group-hover:scale-x-100'
                  }`}
                />
              </button>
              <span aria-hidden="true">,</span>
            </span>{' '}
            <span className="inline-flex items-baseline whitespace-nowrap">
              <button
                type="button"
                data-testid="hero-verb-simulate"
                onMouseEnter={() => handleVerbInteract('simulate', 'virtual-lab')}
                onFocus={() => handleVerbInteract('simulate', 'virtual-lab')}
                onClick={() => handleVerbInteract('simulate', 'virtual-lab')}
                className={`group relative inline-flex items-center gap-2 align-baseline pb-0.5 transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-400 rounded-xs ${
                  activeVerb === 'simulate'
                    ? 'text-emerald-200 -translate-y-0.5'
                    : 'text-white hover:text-emerald-200 hover:-translate-y-0.5'
                }`}
              >
                <Activity
                  aria-hidden="true"
                  className={`w-[0.72em] h-[0.72em] text-emerald-300 shrink-0 transition-transform duration-200 ease-out ${
                    activeVerb === 'simulate' ? 'scale-115' : 'group-hover:scale-110'
                  }`}
                />
                <span>simulate</span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full transition-all duration-200 ${
                    activeVerb === 'simulate'
                      ? 'bg-emerald-400 scale-x-100'
                      : 'bg-emerald-400/40 scale-x-95 group-hover:bg-emerald-400 group-hover:scale-x-100'
                  }`}
                />
              </button>
              <span aria-hidden="true">,</span>
            </span>{' '}
            <span>and </span>
            <span className="inline-flex items-baseline whitespace-nowrap">
              <button
                type="button"
                data-testid="hero-verb-debug"
                onMouseEnter={() => handleVerbInteract('debug', 'build-guide')}
                onFocus={() => handleVerbInteract('debug', 'build-guide')}
                onClick={() => handleVerbInteract('debug', 'build-guide')}
                className={`group relative inline-flex items-center gap-2 align-baseline pb-0.5 transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400 rounded-xs ${
                  activeVerb === 'debug'
                    ? 'text-amber-200 -translate-y-0.5'
                    : 'text-white hover:text-amber-200 hover:-translate-y-0.5'
                }`}
              >
                <Bug
                  aria-hidden="true"
                  className={`w-[0.72em] h-[0.72em] text-amber-300 shrink-0 transition-transform duration-200 ease-out ${
                    activeVerb === 'debug'
                      ? 'rotate-12 scale-110'
                      : 'group-hover:rotate-12 group-hover:scale-105'
                  }`}
                />
                <span>debug</span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full transition-all duration-200 ${
                    activeVerb === 'debug'
                      ? 'bg-amber-400 scale-x-100'
                      : 'bg-amber-400/40 scale-x-95 group-hover:bg-amber-400 group-hover:scale-x-100'
                  }`}
                />
              </button>
            </span>{' '}
            <span>robotics hardware in one studio.</span>
          </motion.h1>

          {/* Fixed-height 2-line desktop / stable mobile container avoids vertical element shift when switching tabs */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: 0.11, ease: EASE_OUT_SNAPPY }}
            className="min-h-[96px] sm:min-h-[54px] max-w-xl"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={activeTopic.id}
                data-testid="hero-topic-summary"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14, ease: EASE_OUT_SNAPPY }}
                className="text-[15px] sm:text-[17px] leading-[1.6] text-slate-200"
              >
                {activeTopic.summary}
              </motion.p>
            </AnimatePresence>
          </motion.div>

          {/* Primary Action Block */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: 0.15, ease: EASE_OUT_SNAPPY }}
            className="pt-1 space-y-3"
          >
            {isUnverified ? (
              <div
                role="alert"
                className="max-w-lg rounded-lg border border-amber-400/40 bg-[#0F172A]/85 px-4 py-3 text-xs sm:text-sm text-amber-100 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <p>
                    Signed in as{' '}
                    <span className="font-medium text-white">
                      {userEmail || 'current account'}
                    </span>
                    , but a verified email is required to open the workspace.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="px-3 py-1.5 text-xs font-medium text-[#070B12] bg-amber-300 hover:bg-amber-200 rounded-md whitespace-nowrap shrink-0"
                >
                  Switch account
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={authBusy || isChecking}
                  data-testid="hero-signin-btn"
                  className="group inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-semibold text-[#070B12] bg-[#38BDF8] hover:bg-[#7DD3FC] rounded-lg shadow-[0_10px_28px_-10px_rgba(56,189,248,0.6)] hover:shadow-[0_14px_32px_-8px_rgba(56,189,248,0.72)] transition-all duration-150 whitespace-nowrap shrink-0 disabled:opacity-65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
                >
                  {authBusy || isChecking ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#070B12"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                  )}
                  <span>
                    {authBusy
                      ? 'Signing in with Google...'
                      : isChecking
                      ? 'Checking session...'
                      : 'Sign in with Google'}
                  </span>
                  {!authBusy && !isChecking && (
                    <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                  )}
                </button>

                <span className="text-xs sm:text-[13px] text-slate-300">
                  Sign in to access your projects, Virtual Lab, and cloud memory.
                </span>
              </div>
            )}

            <AnimatePresence>
              {authError && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.97, y: 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: 4 }}
                  transition={{ duration: 0.16, ease: EASE_OUT_SNAPPY }}
                  role="alert"
                  data-testid="home-auth-error"
                  className="max-w-lg rounded-lg border border-rose-400/45 bg-[#1F1218]/90 px-3.5 py-2.5 text-xs text-rose-100 flex items-center justify-between gap-3"
                >
                  <span className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
                    <span>{authError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={onClearAuthError}
                    aria-label="Dismiss sign-in error"
                    className="p-1 text-rose-200 hover:text-white rounded"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </main>

      {/* Bottom Hairline Capability Strip (Fits within single unscrollable viewport) */}
      <motion.footer
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, delay: 0.19, ease: EASE_OUT_SNAPPY }}
        className="relative z-10 shrink-0 w-full max-w-[1360px] mx-auto px-5 sm:px-8 lg:px-12 pb-5 sm:pb-7"
      >
        {/* Desktop & Tablet 4-Column Hairline Focus Bar */}
        <div className="hidden sm:grid grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-8">
          {HERO_TOPICS.map((topic) => {
            const isActive = topic.id === activeTopicId;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => {
                  setActiveVerb(null);
                  setActiveTopicId(topic.id);
                }}
                className="group relative text-left pt-3 border-t border-white/20 hover:border-white/40 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400"
              >
                {isActive && (
                  <motion.span
                    layoutId="hero-footer-bar-desktop"
                    transition={SPRING_PILL}
                    aria-hidden="true"
                    className="absolute inset-x-0 -top-px h-[2px] bg-sky-400 rounded-full"
                  />
                )}
                <div
                  className={`font-display text-[13px] font-semibold tracking-tight whitespace-nowrap transition-colors ${
                    isActive ? 'text-white' : 'text-slate-200 group-hover:text-white'
                  }`}
                >
                  {topic.indexLabel}
                </div>
                <p
                  className={`mt-1 text-xs leading-snug line-clamp-2 transition-colors ${
                    isActive ? 'text-slate-200' : 'text-slate-300/90 group-hover:text-slate-200'
                  }`}
                >
                  {topic.headlineNote}
                </p>
              </button>
            );
          })}
        </div>

        {/* Mobile Compact 2x2 Interactive Hairline Grid (zero truncation, stays single-screen) */}
        <div className="sm:hidden grid grid-cols-2 gap-x-4 gap-y-2.5">
          {HERO_TOPICS.map((topic) => {
            const isActive = topic.id === activeTopicId;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => {
                  setActiveVerb(null);
                  setActiveTopicId(topic.id);
                }}
                className={`relative text-left pt-2 border-t border-white/20 transition-colors ${
                  isActive ? 'text-white' : 'text-slate-300'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="hero-footer-bar-mobile"
                    transition={SPRING_PILL}
                    aria-hidden="true"
                    className="absolute inset-x-0 -top-px h-[2px] bg-sky-400 rounded-full"
                  />
                )}
                <span
                  className={`font-display text-xs font-semibold block whitespace-nowrap ${
                    isActive ? 'text-white' : 'text-slate-200'
                  }`}
                >
                  {topic.indexLabel}
                </span>
              </button>
            );
          })}
        </div>
      </motion.footer>
    </section>
  );
};
