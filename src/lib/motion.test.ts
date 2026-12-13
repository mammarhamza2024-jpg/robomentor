import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EASE_OUT_QUART,
  EASE_OUT_SNAPPY,
  MODAL_OVERLAY_TRANSITION,
  MODAL_PANEL_INITIAL,
  POPOVER_VARIANTS,
  SPRING_MICRO,
  SPRING_PILL,
  TRANSITION_DRAWER,
  TRANSITION_FAST,
  TRANSITION_MODAL,
  TRANSITION_POPOVER,
} from './motion';

test('ease-out cubic-bezier curves start fast and settle smoothly without ease-in lag', () => {
  for (const curve of [EASE_OUT_SNAPPY, EASE_OUT_QUART]) {
    const [x1, y1, x2, y2] = curve;
    assert.ok(x1 > 0 && x1 < 0.35, `Expected crisp x1 (<0.35), got ${x1}`);
    assert.ok(y1 >= 1, `Expected ease-out y1 >= 1, got ${y1}`);
    assert.ok(x2 > x1 && x2 <= 0.45, `Expected quick settle x2, got ${x2}`);
    assert.equal(y2, 1, 'Expected terminal ease-out y2 === 1');
  }
});

test('popovers and modals never animate from scale(0)', () => {
  assert.ok(
    POPOVER_VARIANTS.initial.scale >= 0.9 && POPOVER_VARIANTS.initial.scale < 1,
    `Expected popover initial scale >= 0.9, got ${POPOVER_VARIANTS.initial.scale}`
  );
  assert.ok(
    POPOVER_VARIANTS.exit.scale >= 0.9 && POPOVER_VARIANTS.exit.scale < 1,
    `Expected popover exit scale >= 0.9, got ${POPOVER_VARIANTS.exit.scale}`
  );
  assert.ok(
    MODAL_PANEL_INITIAL.scale >= 0.9 && MODAL_PANEL_INITIAL.scale < 1,
    `Expected modal initial scale >= 0.9, got ${MODAL_PANEL_INITIAL.scale}`
  );
});

test('UI transitions stay snappy under 250ms and springs remain critically responsive', () => {
  for (const t of [
    TRANSITION_FAST,
    TRANSITION_POPOVER,
    TRANSITION_MODAL,
    TRANSITION_DRAWER,
    MODAL_OVERLAY_TRANSITION,
  ]) {
    assert.ok(
      typeof t.duration === 'number' && t.duration > 0 && t.duration <= 0.24,
      `Expected duration <= 0.24s, got ${String(t.duration)}`
    );
  }
  assert.equal(SPRING_PILL.type, 'spring');
  assert.equal(SPRING_MICRO.type, 'spring');
});
