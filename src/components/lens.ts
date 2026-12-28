/**
 * Motion for the sliding selection marks: SegmentedControl's underline and the
 * key-figures table's glass lens, both called a lens here. Each edge of a lens
 * is transitioned on its own. An edge travelling through open space springs:
 * it overshoots a little and settles back. An edge arriving at the outer wall
 * of its track settles without overshoot, so the lens squashes against the
 * wall instead of sailing past it.
 */
const SPRING_POINTS = [0.3, 1.35, 0.5, 1] as const;
const LENS_SPRING = `cubic-bezier(${SPRING_POINTS.join(', ')})`;
// LENS_SPRING sampled and clamped at 1 (it first reaches 1 at 41.5%), so both
// edges travel together until the wall edge stops dead. [time, progress].
const SETTLE_STOPS: readonly (readonly [number, number])[] = [
  [0, 0], [0.05, 0.213], [0.1, 0.401], [0.15, 0.562], [0.2, 0.696], [0.25, 0.804],
  [0.3, 0.887], [0.35, 0.948], [0.4, 0.991], [0.415, 1], [1, 1],
];
const LENS_SETTLE = `linear(${SETTLE_STOPS.map(([t, y]) => `${y} ${+(t * 100).toFixed(1)}%`).join(', ')})`;
const LENS_DURATION_MS = 420;
const LENS_DURATION = `${LENS_DURATION_MS}ms`;

type Edge = 'left' | 'right' | 'top' | 'bottom';

export function lensEdgeTransition(edge: Edge, atWall: boolean): string {
  return `${edge} ${LENS_DURATION} ${atWall ? LENS_SETTLE : LENS_SPRING}`;
}

/** The lens fading and scaling in or out where it stands. */
export const LENS_APPEAR_TRANSITION = `opacity 200ms ease, transform ${LENS_DURATION} ${LENS_SPRING}`;

/** LENS_SPRING's progress at time t (0–1), by solving the bezier for x. */
function springAt(t: number): number {
  const [x1, y1, x2, y2] = SPRING_POINTS;
  const bezier = (a: number, b: number, s: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (bezier(x1, x2, mid) < t) lo = mid;
    else hi = mid;
  }
  return bezier(y1, y2, (lo + hi) / 2);
}

/** LENS_SETTLE's progress at time t (0–1). */
function settleAt(t: number): number {
  for (let i = 1; i < SETTLE_STOPS.length; i++) {
    const [t1, y1] = SETTLE_STOPS[i];
    if (t <= t1) {
      const [t0, y0] = SETTLE_STOPS[i - 1];
      return y0 + ((y1 - y0) * (t - t0)) / (t1 - t0);
    }
  }
  return 1;
}

const easeAt = (atWall: boolean, t: number) => (atWall ? settleAt(t) : springAt(t));

/** Where a horizontal lens stands: its left edge and width, in px. */
export interface LensSpan {
  left: number;
  width: number;
}

/** The span a lens shows right now, mid-slide included. */
export function currentLensSpan(lens: HTMLElement): LensSpan {
  const { transform, width } = getComputedStyle(lens);
  const left = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
  return { left, width: parseFloat(width) };
}

/**
 * Places a horizontal lens (SegmentedControl's) at `to`, sliding from `from`
 * unless `from` is null.
 *
 * The lens is positioned by `transform` and sized by `width` rather than by
 * its left and right offsets, so that its travel runs on the compositor and
 * keeps moving while the main thread is busy building what the selection
 * shows; moving it by layout, it froze and then jumped whenever a tap landed
 * while a results tab was rendering or its charts animating. The motion is the
 * same as the per-edge transitions: the left edge follows its easing exactly
 * (it is the translation), and the width is keyed frame by frame so the right
 * edge follows its own. If the main thread does stall, only the width waits,
 * and it changes by a few pixels at most between options.
 */
export function slideLens(
  lens: HTMLElement,
  from: LensSpan | null,
  to: LensSpan,
  walls: { left: boolean; right: boolean }
): void {
  lens.getAnimations().forEach(animation => animation.cancel());
  lens.style.transform = `translateX(${to.left}px)`;
  lens.style.width = `${to.width}px`;
  if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (Math.abs(from.left - to.left) < 0.5 && Math.abs(from.width - to.width) < 0.5) return;

  const timing = { duration: LENS_DURATION_MS, fill: 'none' as const };
  lens.animate(
    [{ transform: `translateX(${from.left}px)` }, { transform: `translateX(${to.left}px)` }],
    { ...timing, easing: walls.left ? LENS_SETTLE : LENS_SPRING }
  );

  const fromRight = from.left + from.width;
  const toRight = to.left + to.width;
  const steps = 40;
  const widths: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const left = from.left + (to.left - from.left) * easeAt(walls.left, t);
    const right = fromRight + (toRight - fromRight) * easeAt(walls.right, t);
    widths.push({ width: `${right - left}px`, offset: t });
  }
  lens.animate(widths, { ...timing, easing: 'linear' });
}

/**
 * When a lens sliding between options has, for practical purposes, arrived:
 * LENS_SPRING is within 1% of its end from about 84% of LENS_DURATION
 * (354ms), after peaking 4% past it. Heavy work a selection causes waits
 * until then (see settlingState), so the slide plays without competing with
 * it: the travel runs on the compositor (slideLens), but the width is still
 * keyed on the main thread.
 */
export const LENS_REST_MS = 340;
