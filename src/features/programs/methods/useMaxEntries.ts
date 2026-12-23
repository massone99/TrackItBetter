import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EstablishedMax } from '../../../domain/maxSizing';
import { listMaxes, saveMaxes } from '../maxes';
import type { MaxEntry } from './MaxList';

const NONE: ReadonlyMap<string, EstablishedMax> = new Map();

/**
 * Maxes typed on a page: seen at once, stored together when `flush` is called (leaving a step, the page or the app)
 * and not at every tap. What could not be stored is kept and tried again at the next `flush`, which says if all is stored.
 */
export function useMaxEntries(stored: ReadonlyMap<string, EstablishedMax> | undefined, onStored: (maxes: Map<string, EstablishedMax>) => void) {
  /** Null removes a max. */
  const [entered, setEntered] = useState<ReadonlyMap<string, MaxEntry | null>>(new Map());
  const [failed, setFailed] = useState(false);
  const pending = useRef(new Map<string, MaxEntry | null>());
  // One at a time: storing reads all the maxes and writes them back.
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const gone = useRef(false);
  const latest = useRef(onStored);
  useEffect(() => { latest.current = onStored; });

  const flush = useCallback((): Promise<boolean> => {
    queue.current = queue.current.then(async () => {
      const changes = pending.current;
      if (changes.size === 0) return true;
      pending.current = new Map();
      try {
        const before = await listMaxes();
        await saveMaxes(new Map([...changes].filter(([reference, next]) => {
          const old = before.get(reference);
          return next ? next.value !== old?.value || next.loadKg !== (old.loadKg ?? null) : old !== undefined;
        })));
        latest.current(await listMaxes());
        setEntered((current) => new Map([...current].filter(([reference, next]) => changes.get(reference) !== next)));
        setFailed(false);
        return true;
      } catch {
        // Anything typed meanwhile is newer.
        pending.current = new Map([...changes, ...pending.current]);
        setFailed(true);
        return false;
      }
    });
    return queue.current;
  }, []);

  const enter = useCallback((reference: string, next: MaxEntry | null) => {
    pending.current.set(reference, next);
    setEntered((current) => new Map(current).set(reference, next));
    // A field left while typing hands over its number after the page is gone.
    if (gone.current) void flush();
  }, [flush]);

  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; void flush(); };
  }, [flush]);

  const maxes = useMemo(() => {
    if (entered.size === 0) return stored ?? NONE;
    const all = new Map(stored);
    for (const [reference, next] of entered) if (next) all.set(reference, { ...next, at: new Date().toISOString() }); else all.delete(reference);
    return all;
  }, [stored, entered]);

  return { maxes, enter, flush, failed, waiting: entered.size > 0 };
}
