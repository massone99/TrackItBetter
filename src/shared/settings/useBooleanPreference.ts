import { useCallback, useSyncExternalStore } from 'react';
import { readPreference, writePreference } from './preferences';

const listenersByKey = new Map<string, Set<() => void>>();
const memoryFallback = new Map<string, boolean>();

function readSnapshot(key: string, fallback: boolean): boolean {
  const stored = readPreference(key);
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return memoryFallback.get(key) ?? fallback;
}

function subscribeKey(key: string, listener: () => void): () => void {
  let set = listenersByKey.get(key);
  if (!set) {
    set = new Set();
    listenersByKey.set(key, set);
  }
  set.add(listener);
  return () => {
    const current = listenersByKey.get(key);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listenersByKey.delete(key);
  };
}

function notifyKey(key: string): void {
  const set = listenersByKey.get(key);
  if (!set) return;
  for (const listener of set) listener();
}

/** Reads and persists a boolean display preference synchronously across visits and mounted screens. */
export function useBooleanPreference(key: string, fallback = false): [boolean, (next?: boolean) => void] {
  const value = useSyncExternalStore(
    useCallback((listener) => subscribeKey(key, listener), [key]),
    () => readSnapshot(key, fallback),
    () => fallback,
  );
  const set = useCallback(
    (next?: boolean) => {
      const current = readSnapshot(key, fallback);
      const resolved = next ?? !current;
      memoryFallback.set(key, resolved);
      writePreference(key, String(resolved));
      notifyKey(key);
    },
    [key, fallback],
  );
  return [value, set];
}
