import { startTransition, useEffect, useState } from 'react';

/**
 * Follows `value` once it has held for `delay` ms, as a transition.
 *
 * For results that are heavy to render after a quick control, such as a
 * results tab: the control moves at once, and the render waits for its
 * animation to finish, then runs in the background, where a newer choice
 * can interrupt it. A value changed again before the delay is up restarts
 * the wait, so quick taps render only the last choice. With reduced motion
 * there is no animation to wait for, so the value follows right away.
 */
export function useSettledValue<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    if (Object.is(settled, value)) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => startTransition(() => setSettled(value)), reduceMotion ? 0 : delay);
    return () => clearTimeout(timer);
  }, [value, delay, settled]);

  return settled;
}
