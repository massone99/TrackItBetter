import { sharedTempo } from '../../domain/tempo';
import { formatClock, formatNumber } from '../../shared/utils/format';

type SetValues = { pairId?: string | null; side?: string; kind?: string; reps: number | null; durationSec: number | null; distanceM: number | null; addedLoadKg: number; assistKg?: number | null; bandCount?: number; tempo?: string | null };

/** One set as a short token: "8", "0:30", "40 m", "6×20 kg" or "W 5" for a warm-up. */
export function describeSetToken(set: SetValues, metric: string): string {
  const timed = metric === 'time' || metric === 'time_load';
  const value = timed ? formatClock(set.durationSec ?? 0) : metric === 'distance' ? `${formatNumber(set.distanceM ?? 0)} m` : String(set.reps ?? 0);
  const loaded = set.addedLoadKg !== 0 ? `${value}×${formatNumber(set.addedLoadKg)} kg` : value;
  // Help from bands: "6 (−15 kg band)", or just "6 (bands)" when their kg are unknown.
  const withLoad = (set.bandCount ?? 0) > 0 ? `${loaded} (${set.assistKg != null ? `−${formatNumber(set.assistKg)} kg ` : ''}${set.bandCount === 1 ? 'band' : 'bands'})` : loaded;
  const label = set.side === 'left' ? 'L ' : set.side === 'right' ? 'R ' : '';
  return `${label}${set.kind === 'warmup' ? `W ${withLoad}` : withLoad}${set.tempo ? ` (${set.tempo})` : ''}`;
}

/** A whole session on one line, sets separated by middots; a tempo they share is said once, at the end. */
export function describeSets(sets: readonly SetValues[], metric: string): string {
  const working = sets.filter((set) => set.kind !== 'warmup');
  const tempo = working.length > 1 ? sharedTempo(working) : null;
  const line = sets.map((set) => describeSetToken(tempo ? { ...set, tempo: null } : set, metric)).join('  ·  ');
  return tempo ? `${line}  (${tempo})` : line;
}
