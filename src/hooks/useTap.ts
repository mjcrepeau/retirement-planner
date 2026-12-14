import { useCallback, useRef } from 'react';
import type { MouseEvent, PointerEvent } from 'react';

/** A finger that travels further than this (px) was dragging, not tapping. */
const TAP_SLOP = 10;
/** How long after a touch activation the click iOS may still send is ignored (ms). */
const CLICK_GRACE = 800;

/**
 * Activates a control when a finger lifts off it rather than on the click the
 * browser synthesizes afterwards.
 *
 * iOS Safari decides after each tap whether to send a click at all: if the
 * page changes while it watches (as it does for about two seconds after a
 * results tab opens, while the charts animate in and re-render every frame),
 * it takes the tap as a hover and sends none. A second tab tapped during that
 * time lit up but never got selected. Pointer events are not held back that
 * way, so a touch or pen activates on pointerup, as long as the pointer stayed
 * within TAP_SLOP of where it went down and the browser didn't take it over to
 * scroll (that sends pointercancel instead). The click that may follow is then
 * ignored, so a late one can't undo a newer tap. Mouse clicks and keyboard
 * activation (Enter or Space, which click with `detail` 0) go through onClick
 * as usual.
 *
 * Usage: `<button {...tap(key, () => select(key))}>`, where `key` names the
 * control, so a press that starts on one control and ends on another (pointer
 * capture can deliver pointerup to the first) activates neither.
 */
export function useTap() {
  const press = useRef<{ key: string; pointerId: number; x: number; y: number } | null>(null);
  const lastTouchActivation = useRef(-Infinity);

  return useCallback(
    (key: string, activate: () => void) => ({
      onPointerDown(event: PointerEvent) {
        if (event.pointerType === 'mouse' || !event.isPrimary) return;
        press.current = { key, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      },
      onPointerUp(event: PointerEvent) {
        const started = press.current;
        press.current = null;
        if (!started || started.key !== key || started.pointerId !== event.pointerId) return;
        if (Math.hypot(event.clientX - started.x, event.clientY - started.y) > TAP_SLOP) return;
        lastTouchActivation.current = event.timeStamp;
        activate();
      },
      onPointerCancel() {
        press.current = null;
      },
      onClick(event: MouseEvent) {
        if (event.detail !== 0 && event.timeStamp - lastTouchActivation.current < CLICK_GRACE) return;
        activate();
      },
    }),
    []
  );
}
