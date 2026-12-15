import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { getStorageFailure, reportStorageFailure, subscribeStorageFailure } from '../utils/storageWrite';

/**
 * The current save failure (see reportStorageFailure in utils/storageWrite),
 * or null. Dismiss it with dismissStorageFailure.
 */
export function useStorageFailure(): string | null {
  return useSyncExternalStore(subscribeStorageFailure, getStorageFailure, getStorageFailure);
}

/**
 * Reload this tab when another tab changes one of `keys` (or clears
 * storage). A tab left open on an old copy of the plan would otherwise write
 * its stale values over the other tab's import, reset or country switch on
 * its next edit, mixing two plans. Reloading re-initializes every hook and
 * provider from storage, as import and country switching do.
 *
 * The browser fires `storage` only in the OTHER tabs, never in the one that
 * wrote, and not for a write that leaves a value unchanged, so the reloaded
 * tab's own first writes (the same values) don't bounce back: no loop.
 */
export function useReloadOnStorageChange(keys: readonly string[]): void {
  const keyList = keys.join('\n');
  useEffect(() => {
    const watched = new Set(keyList.split('\n'));
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage) return;
      if (event.key !== null && !watched.has(event.key)) return;
      if (event.key !== null && event.oldValue === event.newValue) return;
      window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [keyList]);
}

export function useLocalStorage<T>(
  key: string,
  initialValue: T
): [T, (value: T | ((prev: T) => T)) => void, () => void] {
  // Get initial value from localStorage or use provided initial value
  const [storedValue, setStoredValue] = useState<T>(() => {
    try {
      const item = window.localStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.warn(`Error reading localStorage key "${key}":`, error);
      return initialValue;
    }
  });

  // Update localStorage when value changes. A refused write (storage full or
  // turned off) is reported to the user once, when saving starts failing,
  // rather than on every edit; a later successful write re-arms it.
  const failing = useRef(false);
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(storedValue));
      failing.current = false;
    } catch (error) {
      console.warn(`Error setting localStorage key "${key}":`, error);
      if (!failing.current) {
        failing.current = true;
        // After the current event: an edit committed with Enter would
        // otherwise have the same key press land on the notice's OK button,
        // which takes focus as it opens, and close it at once.
        window.setTimeout(() => reportStorageFailure(), 0);
      }
    }
  }, [key, storedValue]);

  // Reset to initial value
  const reset = useCallback(() => {
    try {
      window.localStorage.removeItem(key);
      setStoredValue(initialValue);
    } catch (error) {
      console.warn(`Error removing localStorage key "${key}":`, error);
    }
  }, [key, initialValue]);

  return [storedValue, setStoredValue, reset];
}
