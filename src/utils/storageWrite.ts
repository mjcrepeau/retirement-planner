/**
 * Writing several localStorage keys as one change, and telling the user when
 * the browser refuses to save.
 */

/** The parts of `Storage` the writers use, so tests can pass a fake. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type StorageWriteResult =
  | { ok: true }
  /** `restored`: every key is back to what it held before (best effort). */
  | { ok: false; error: unknown; restored: boolean };

/**
 * Write every entry, or none: the previous values are read first, and if any
 * write throws (storage full, or turned off) the keys already written are put
 * back, so a plan is never left half replaced. Values are serialized by the
 * caller before this is called, so a serialization error can't interrupt the
 * writes either.
 */
export function writeStorageEntries(
  storage: StorageLike,
  entries: Record<string, string>
): StorageWriteResult {
  const keys = Object.keys(entries);
  let previous: (string | null)[];
  try {
    previous = keys.map(key => storage.getItem(key));
  } catch (error) {
    return { ok: false, error, restored: true };
  }

  let written = 0;
  try {
    for (const key of keys) {
      storage.setItem(key, entries[key]);
      written++;
    }
    return { ok: true };
  } catch (error) {
    let restored = true;
    // The key that threw may have been partly applied by an odd storage, so
    // restore it too.
    for (let i = Math.min(written, keys.length - 1); i >= 0; i--) {
      try {
        const value = previous[i];
        if (value === null) storage.removeItem(keys[i]);
        else storage.setItem(keys[i], value);
      } catch {
        restored = false;
      }
    }
    return { ok: false, error, restored };
  }
}

/** Shown when the browser won't store the plan. */
export const STORAGE_FAILURE_MESSAGE =
  "Your browser wouldn't save your plan. Its storage may be full, or turned off (some private windows do this). " +
  'Export the plan to a file so you don\'t lose your changes.';

// The current save failure, if any, for the dialog that reports it. A plain
// store (not React state) so any writer can report one.
let storageFailure: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach(listener => listener());
}

/** Report a failed save; the app shows it until dismissed. */
export function reportStorageFailure(message: string = STORAGE_FAILURE_MESSAGE): void {
  if (storageFailure === message) return;
  storageFailure = message;
  notify();
}

/** Close the save-failure notice. */
export function dismissStorageFailure(): void {
  if (storageFailure === null) return;
  storageFailure = null;
  notify();
}

export function getStorageFailure(): string | null {
  return storageFailure;
}

export function subscribeStorageFailure(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
