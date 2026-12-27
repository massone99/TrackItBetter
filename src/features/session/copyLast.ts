import { resetClusterForNextSet } from '../../domain/clusterSet';
import type { PreviousSetValues, SessionSet } from './repository';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Whether copying last time's values (see `copyValuesToSet`) would leave this set as it already is. */
export function matchesLastTime(set: SessionSet, values: PreviousSetValues): boolean {
  if (set.reps !== values.reps || set.durationSec !== values.durationSec || set.distanceM !== values.distanceM) return false;
  if (set.addedLoadKg !== values.addedLoadKg || (set.note ?? '') !== (values.note ?? '')) return false;
  if (values.tempo && set.tempo !== values.tempo) return false;
  if (values.bands?.length && !(same(set.bands, values.bands) && same(set.assistKg, values.assistKg))) return false;
  if (values.cluster) {
    const mode = values.durationSec != null && values.reps == null ? 'time' : 'reps';
    if (!same(set.cluster, resetClusterForNextSet(values.cluster, mode))) return false;
  }
  return true;
}
