import type { ExerciseTree } from '../../../domain/progressionGraph';
import { switchOptions, type SwitchRelation } from '../../../domain/switchOptions';
import { measureOf } from '../../../domain/userProgram';

export type Candidate = { id: string; name: string; metric: string; category: string; movementGroup?: string | null; level?: number | null };
export type Suggestion = { id: string; relation: SwitchRelation | 'group' };

const MOST = 6;
/** Most of the time one looks for a replacement because the exercise got too easy: harder steps come first. */
const ORDER: readonly SwitchRelation[] = ['harder', 'variation', 'easier'];

const words = (name: string) => new Set(name.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));

/**
 * What could take the place of an exercise: its next steps and variations, then exercises alike, measured the same way.
 * Those close by name come first (an elevated pike push-up for a pike push-up), then by level, harder before easier.
 * `taken`: already in the same workouts, so only offered when a progression leads there.
 */
export function suggestReplacements(old: Candidate, library: readonly Candidate[], tree: ExerciseTree | null, taken: ReadonlySet<string> = new Set()): Suggestion[] {
  const known = new Set(library.map((exercise) => exercise.id));
  const related = tree ? switchOptions(tree, null).filter(({ id }) => known.has(id) && id !== old.id) : [];
  const linked = ORDER.flatMap((relation) => related.filter((option) => option.relation === relation).slice(0, relation === 'harder' ? 3 : 1));
  const own = words(old.name);
  const shared = (exercise: Candidate) => [...words(exercise.name)].filter((word) => own.has(word)).length;
  const distance = ({ level }: Candidate) => { const step = (level ?? old.level ?? 0) - (old.level ?? 0); return step >= 0 ? step : 100 - step; };
  // Exercises of one's own often have no movement group.
  const alike = (exercise: Candidate) => exercise.category === old.category && (!old.movementGroup || !exercise.movementGroup || exercise.movementGroup === old.movementGroup);
  // The library can hold the same exercise twice, under two ids.
  const names = new Set([old, ...library.filter((exercise) => linked.some(({ id }) => id === exercise.id))].map((exercise) => exercise.name.trim().toLocaleLowerCase()));
  const unseen = ({ name }: Candidate) => { const key = name.trim().toLocaleLowerCase(); return !names.has(key) && Boolean(names.add(key)); };
  const near = library
    .filter((exercise) => exercise.id !== old.id && !taken.has(exercise.id) && measureOf(exercise.metric) === measureOf(old.metric) && alike(exercise) && !related.some(({ id }) => id === exercise.id))
    .map((exercise) => ({ exercise, shared: shared(exercise), distance: distance(exercise) }))
    .sort((a, b) => b.shared - a.shared || a.distance - b.distance)
    .filter(({ exercise }) => unseen(exercise));
  return [...linked.map(({ id, relation }): Suggestion => ({ id, relation })), ...near.map(({ exercise }): Suggestion => ({ id: exercise.id, relation: 'group' }))].slice(0, MOST);
}
