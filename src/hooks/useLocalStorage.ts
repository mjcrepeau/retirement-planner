import { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import { getStorageFailure, subscribeStorageFailure } from '../utils/storageWrite';

/**
 * The current save failure (see reportStorageFailure in utils/storageWrite),
 * or null. Dismiss it with dismissStorageFailure.
 */
export function useStorageFailure(): string | null {
  return useSyncExternalStore(subscribeStorageFailure, getStorageFailure, getStorageFailure);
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

  // Update localStorage when value changes
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(storedValue));
    } catch (error) {
      console.warn(`Error setting localStorage key "${key}":`, error);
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
