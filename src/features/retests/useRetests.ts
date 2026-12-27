import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { loadRetests, type Retest } from './repository';

/** Every max test planned, read again when the page comes back and whenever `version` changes; null until loaded. */
export function useRetests(version: number): { items: Retest[] | null; failed: boolean; retry: () => void } {
  const [items, setItems] = useState<Retest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [visit, setVisit] = useState(0);
  const again = useCallback(() => setVisit((value) => value + 1), []);
  useFocusEffect(again);
  // The effect lists `version` itself: inside a focus callback the React Compiler drops a dependency that is not read.
  useEffect(() => {
    let mounted = true;
    loadRetests().then((all) => { if (mounted) { setItems(all); setFailed(false); } }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, [version, visit]);
  return { items, failed, retry: again };
}
