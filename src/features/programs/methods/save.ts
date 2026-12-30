import { inOrder } from '../../../domain/arrange';
import type { ProgramGroup } from '../../../domain/programStructure';
import type { NewTest, ProgramRecipe, UserProgram, UserProgramExercise, UserProgramSession } from '../../../domain/userProgram';
import { applyImport, planImport, toProgram, toSize } from '../../data/importJson';
import { listExercises } from '../../exercises/repository';
import { uniqueSessionName } from '../../../domain/prescriptionSync';
import { listMaxes, saveMaxes } from '../maxes';
import { passProgramRetests } from '../../retests/repository';
import { saveMethodRetest, withStoredRetest } from '../../retests/methodRetest';
import { getUserProgram, listUserPrograms, saveUserProgram, updateUserProgram } from '../userPrograms';
import type { AnyMethod } from './index';
import type { Lang } from './types';

type Known = { id: string; name: string; metric: string };

/** The settings leave no workout to do. */
export class EmptyProgramError extends Error {}

function planOf(method: AnyMethod, settings: unknown, lang: Lang, library: readonly Known[]) {
  const metrics = new Map(library.map((exercise) => [exercise.id, exercise.metric]));
  const file = method.file(settings, lang, (reference) => metrics.get(reference));
  return file ? planImport(JSON.stringify(file), library) : null;
}

/** Stored settings (or none, for a new program) ready to edit: movements already in the library go by their id. */
export function openSettings(method: AnyMethod, stored: unknown, lang: Lang, library: readonly Known[]): unknown {
  const settings: unknown = method.parse(stored);
  try {
    const existing = planOf(method, settings, lang, library)?.existing;
    return method.withExercises(settings, (reference: string) => existing?.get(reference) ?? reference);
  } catch {
    // An exercise was deleted: the page says so and asks for another one.
    return settings;
  }
}

/** What the first workout with an exercise that took another's place is, when the method decides it. */
export function firstSetsOf(method: AnyMethod, settings: unknown, exerciseId: string): NewTest['sets'] {
  const first = method.firstSets?.(settings, exerciseId);
  return first ? { sets: first.perSet?.length ?? first.sets ?? 1, fromMax: toSize(first.fromMax), perSet: first.perSet?.map((plan) => ({ ...plan, value: plan.value ?? null })) ?? null, restSeconds: first.restSeconds ?? null } : null;
}

/** Marks the exercises whose max is to be found the next time they come up; twice in a workout, the first one. */
export function markNewTests(exercises: readonly UserProgramExercise[], testOf: (exerciseId: string) => NewTest | null): UserProgramExercise[] {
  return exercises.map((exercise, index) => {
    const test = exercises.findIndex((item) => item.exerciseId === exercise.exerciseId) === index ? testOf(exercise.exerciseId) : null;
    return test ? { ...exercise, newTest: test } : exercise;
  });
}

/**
 * The program these settings give, as it would be saved, with what was added to its workouts since: the `orders` given
 * by hand and the max `tests` planned; movements not in the library yet keep their key.
 */
export function draftProgram(method: AnyMethod, settings: unknown, lang: Lang, library: readonly Known[], { orders, tests }: Pick<ProgramRecipe, 'orders' | 'tests'> = {}): Omit<UserProgram, 'id' | 'updatedAt'> | null {
  const plan = planOf(method, settings, lang, library);
  if (!plan) return null;
  const program = toProgram(plan.file.programs[0], (reference) => plan.existing.get(reference) ?? reference);
  if (!orders && !tests) return program;
  const testIn = (name: string) => (exerciseId: string): NewTest | null => {
    const test = tests?.[exerciseId];
    return test?.in.includes(name) ? { since: test.since, sets: firstSetsOf(method, settings, exerciseId) } : null;
  };
  return { ...program, sessions: program.sessions.map((session) => ({ ...session, exercises: markNewTests(inOrder(session.exercises, orders?.[session.name]), testIn(session.name)) })) };
}

/** Movements these settings would add to the library, by key. */
export function newMovements(method: AnyMethod, settings: unknown, lang: Lang, library: readonly Known[]): Map<string, { name: string; metric: string }> {
  return new Map((planOf(method, settings, lang, library)?.create ?? []).map((exercise) => [exercise.key, { name: exercise.name, metric: exercise.metric }]));
}

/** The same content in the same order, whatever the ids and the fields left empty. */
export function content(session: UserProgramSession): string {
  return JSON.stringify([session.notes, session.exercises.map(({ id: _id, ...exercise }) => exercise)], (_key, value: unknown) => (
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined).sort(([a], [b]) => a.localeCompare(b)))
      : value));
}

/** Whether workouts the method wrote were changed by hand since: tuning again writes over them. */
export function editedByHand(program: UserProgram, method: AnyMethod, library: readonly Known[]): boolean {
  if (!program.recipe) return false;
  let written: ReturnType<typeof draftProgram>;
  try { written = draftProgram(method, method.parse(program.recipe.settings), program.recipe.lang, library, program.recipe); } catch { return true; }
  const now = new Map(program.sessions.map((session) => [session.name, session]));
  return !written || written.sessions.some((session) => { const current = now.get(session.name); return !current || content(current) !== content(session); });
}

const withoutTargets = (session: UserProgramSession) => content({ ...session, exercises: session.exercises.map(({ dailyReps: _, ...exercise }) => exercise) });
type Written = Pick<UserProgram, 'sessions'> | null;
/** The new settings change nothing but daily rep targets: what was changed by hand can stay. */
const onlyTargets = (before: Written, after: Written) => Boolean(before && after) && before!.sessions.length === after!.sessions.length
  && before!.sessions.every((session, index) => session.name === after!.sessions[index].name && withoutTargets(session) === withoutTargets(after!.sessions[index]));

function writtenBefore(program: UserProgram, method: AnyMethod, library: readonly Known[]): ReturnType<typeof draftProgram> {
  try { return draftProgram(method, method.parse(program.recipe!.settings), program.recipe!.lang, library, program.recipe!); } catch { return null; }
}

/** Whether saving these settings writes over workouts changed by hand. */
export function writesOver(program: UserProgram, method: AnyMethod, settings: unknown, library: readonly Known[]): boolean {
  if (!program.recipe || !editedByHand(program, method, library)) return false;
  try { return !onlyTargets(writtenBefore(program, method, library), draftProgram(method, settings, program.recipe.lang, library, program.recipe)); } catch { return true; }
}

/**
 * The workout as it is, with the daily targets that changed from `before` to `after` (the same workout as the method writes
 * it): each on its exercise, or on the one that took its place by hand. A target that did not change is left as it is found.
 */
function withTargets(session: UserProgramSession, before: UserProgramSession, after: UserProgramSession): UserProgramSession {
  const places = session.exercises.map(() => -1);
  const free = new Set(after.exercises.keys());
  const pair = (matches: (exercise: UserProgramExercise, at: number, place: number) => boolean) => session.exercises.forEach((exercise, at) => {
    const place = places[at] >= 0 ? undefined : [...free].find((item) => matches(exercise, at, item));
    if (place !== undefined) { places[at] = place; free.delete(place); }
  });
  pair((exercise, _, place) => after.exercises[place].exerciseId === exercise.exerciseId);
  pair((exercise, at, place) => at === place && (exercise.superset ?? null) === (after.exercises[place].superset ?? null));
  return { ...session, exercises: session.exercises.map((exercise, at) => {
    const place = places[at];
    const rule = place < 0 ? null : after.exercises[place].dailyReps ?? null;
    if (place < 0 || JSON.stringify(rule) === JSON.stringify(before.exercises[place].dailyReps ?? null)) return exercise;
    const { dailyReps: _, ...rest } = exercise;
    return rule ? { ...rest, dailyReps: rule } : rest;
  }) };
}

/** Maxes entered before a movement was in the library wait under its key: they move to its id, unless it has a newer one. */
async function adoptMaxes(ids: ReadonlyMap<string, string>): Promise<void> {
  const maxes = await listMaxes();
  await saveMaxes(new Map([...ids].flatMap(([key, id]) => {
    const waiting = key === id ? undefined : maxes.get(key);
    const known = maxes.get(id);
    return waiting ? [[key, null] as const, ...(known && known.at > waiting.at ? [] : [[id, waiting] as const])] : [];
  })));
}

/** Adds the movements the method brings that the library does not have; returns the settings pointing at them. */
async function settle(method: AnyMethod, settings: unknown, lang: Lang): Promise<{ settings: unknown; library: readonly Known[] }> {
  const plan = planOf(method, settings, lang, await listExercises());
  if (!plan) throw new EmptyProgramError();
  if (plan.create.length > 0) await applyImport({ ...plan, file: { ...plan.file, programs: [] } });
  const library = await listExercises();
  const { existing } = planOf(method, settings, lang, library)!;
  await adoptMaxes(existing);
  return { settings: method.withExercises(settings, (reference: string) => existing.get(reference) ?? reference), library };
}

/** Saves a new program made from these settings. Its name is never one already taken: workouts are recognised by it. */
export async function createFromMethod(method: AnyMethod, settings: unknown, lang: Lang): Promise<UserProgram> {
  const ready = await settle(method, settings, lang);
  const draft = draftProgram(method, ready.settings, lang, ready.library)!;
  const recipe: ProgramRecipe = { method: method.id, lang, settings: ready.settings };
  const saved = await saveUserProgram({ ...draft, name: uniqueSessionName((await listUserPrograms()).map((program) => program.name), draft.name), recipe });
  await saveMethodRetest(method, saved.id, null, ready.settings);
  return saved;
}

/**
 * Writes the workouts of a program again from new settings. Its name, labels, ids and the person's place in it stay,
 * and so do the workouts and groups added by hand. When only daily rep targets change, so does everything else done by hand.
 */
export async function tuneProgram(programId: string, method: AnyMethod, settings: unknown): Promise<UserProgram | null> {
  const before = await getUserProgram(programId);
  if (!before?.recipe) return null;
  const { lang, orders, tests } = before.recipe;
  const ready = await settle(method, settings, lang);
  const next = draftProgram(method, ready.settings, lang, ready.library, { orders, tests })!;
  // Only the names count here, and those never depend on the exercises.
  const old = draftProgram(method, method.withExercises(method.parse(before.recipe.settings), () => ready.library[0].id), lang, ready.library);
  const stored = await withStoredRetest(method, method.parse(before.recipe.settings));
  const was = writtenBefore(before, method, ready.library);
  const targetsOnly = onlyTargets(was, next);
  const updated = await updateUserProgram(programId, (current) => {
    const recipe = { method: method.id, lang, settings: ready.settings, ...(orders ? { orders } : {}), ...(tests ? { tests } : {}) };
    if (targetsOnly) {
      const byName = new Map(next.sessions.map((session, index) => [session.name, [was!.sessions[index], session] as const]));
      return { recipe, sessions: current.sessions.map((session) => { const written = byName.get(session.name); return written ? withTargets(session, ...written) : session; }) };
    }
    const written = { sessions: new Set([...(old?.sessions ?? []), ...next.sessions].map((session) => session.name)), groups: new Set([...(old?.groups ?? []), ...(next.groups ?? [])].map((group) => group.name)) };
    const groupIds = new Map((current.groups ?? []).map((group) => [group.name, group.id]));
    const groups: ProgramGroup[] = (next.groups ?? []).map((group) => ({ ...group, id: groupIds.get(group.name) ?? group.id }));
    const newGroupId = new Map((next.groups ?? []).map((group, index) => [group.id, groups[index].id]));
    const sessionIds = new Map(current.sessions.map((session) => [session.name, session.id]));
    const suggestions = new Map(current.sessions.map((session) => [session.name, session.suggestions ?? null]));
    return {
      groups: [...groups, ...(current.groups ?? []).filter((group) => !written.groups.has(group.name))],
      sessions: [
        ...next.sessions.map((session) => ({ ...session, id: sessionIds.get(session.name) ?? session.id, groupId: session.groupId ? newGroupId.get(session.groupId) ?? null : null, suggestions: suggestions.get(session.name) ?? null })),
        ...current.sessions.filter((session) => !written.sessions.has(session.name)),
      ],
      recipe,
    };
  });
  if (updated) {
    const [from, to] = [stored, ready.settings].map((chosen) => method.retest?.read(chosen).exercise);
    if (from && to) await passProgramRetests(updated, [{ from, to }]);
    await saveMethodRetest(method, programId, stored, ready.settings);
  }
  return updated;
}
