import type { Transition } from 'motion/react';

/**
 * Motion tokens inspired by Emil Kowalski's design engineering principles:
 * - Never use ease-in for UI feedback (starts slow, feels sluggish).
 * - Prefer snappy ease-out cubic-bezier curves and fast <250ms durations.
 * - Never animate from scale(0); use scale(0.95–0.97) + opacity for entrances.
 * - Animate compositor-only properties (transform, opacity, filter/clip-path).
 */
export const EASE_OUT_SNAPPY = [0.22, 1, 0.36, 1] as const;
export const EASE_OUT_QUART = [0.16, 1, 0.3, 1] as const;

export const SPRING_PILL: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 38,
  mass: 0.78,
};

export const SPRING_MICRO: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 32,
  mass: 0.72,
};

export const TRANSITION_FAST: Transition = {
  duration: 0.15,
  ease: EASE_OUT_SNAPPY,
};

export const TRANSITION_MODAL: Transition = {
  duration: 0.18,
  ease: EASE_OUT_SNAPPY,
};

export const TRANSITION_DRAWER: Transition = {
  duration: 0.22,
  ease: EASE_OUT_QUART,
};

export const TRANSITION_POPOVER: Transition = {
  duration: 0.14,
  ease: EASE_OUT_SNAPPY,
};

export const POPOVER_VARIANTS = {
  initial: { opacity: 0, scale: 0.95, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.95, y: -4 },
};

export const MODAL_OVERLAY_TRANSITION: Transition = {
  duration: 0.16,
  ease: EASE_OUT_SNAPPY,
};

export const MODAL_PANEL_INITIAL = { opacity: 0, scale: 0.96, y: 8 };
export const MODAL_PANEL_ANIMATE = { opacity: 1, scale: 1, y: 0 };
export const MODAL_PANEL_EXIT = { opacity: 0, scale: 0.96, y: 6 };
