import { startTransition, useEffect, useState, useSyncExternalStore } from 'react';

/**
 * A view choice (a results tab, a return scenario) that has two values: the
 * live one, which the control shows the moment it is tapped, and the settled
 * one, which follows once the live one has held for `delay` ms and is what the
 * heavy results render from.
 *
 * It lives outside React state so a tap re-renders only the components that
 * read the live value (the strip, the dim on the results) and not the whole
 * app. Re-rendering the app on each tap blocked the page for a few frames, and
 * taps that came quickly landed those frames mid-slide, where the underline
 * moves by layout on the main thread and jumped. The rest of the app renders
 * from the settled value, as a transition a newer tap can interrupt, once the
 * underline has come to rest. A choice changed again before the delay is up
 * restarts the wait, so quick taps render only the last one. With reduced motion there is
 * no slide to wait for, so the settled value follows at once.
 */
export interface SettlingState<T> {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
  getSettled(): T;
  subscribeSettled(listener: () => void): () => void;
}

export function createSettlingState<T>(initial: T, delay: number): SettlingState<T> {
  let value = initial;
  let settled = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const settledListeners = new Set<() => void>();

  const listen = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  };

  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      listeners.forEach(listener => listener());
      clearTimeout(timer);
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      timer = setTimeout(
        () => {
          if (Object.is(settled, value)) return;
          settled = value;
          settledListeners.forEach(listener => listener());
        },
        reduceMotion ? 0 : delay
      );
    },
    subscribe: listen(listeners),
    getSettled: () => settled,
    subscribeSettled: listen(settledListeners),
  };
}

/** The live value: re-renders the caller on every change, at once. */
export function useLiveValue<T>(state: SettlingState<T>): T {
  return useSyncExternalStore(state.subscribe, state.get);
}

/** The settled value: re-renders the caller once a change settles, as a transition. */
export function useSettledValue<T>(state: SettlingState<T>): T {
  const [settled, setSettled] = useState(state.getSettled);
  useEffect(
    () => state.subscribeSettled(() => startTransition(() => setSettled(state.getSettled()))),
    [state]
  );
  return settled;
}
