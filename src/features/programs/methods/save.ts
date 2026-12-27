import { inOrder } from '../../../domain/arrange';
import type { ProgramGroup } from '../../../domain/programStructure';
import type { ProgramRecipe, UserProgram, UserProgramSession } from '../../../domain/userProgram';
import { applyImport, planImport, toProgram } from '../../data/importJson';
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

/** The program these settings give, as it would be saved, its workouts in the `orders` given by hand; movements not in the library yet keep their key. */
export function draftProgram(method: AnyMethod, settings: unknown, lang: Lang, library: readonly Known[], orders?: ProgramRecipe['orders']): Omit<UserProgram, 'id' | 'updatedAt'> | null {
  const plan = planOf(method, settings, lang, library);
  if (!plan) return null;
  const program = toProgram(plan.file.programs[0], (reference) => plan.existing.get(reference) ?? reference);
  return orders ? { ...program, sessions: program.sessions.map((session) => ({ ...session, exercises: inOrder(session.exercises, orders[session.name]) })) } : program;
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
  try { written = draftProgram(method, method.parse(program.recipe.settings), program.recipe.lang, library, program.recipe.orders); } catch { return true; }
  const now = new Map(program.sessions.map((session) => [session.name, session]));
  return !written || written.sessions.some((session) => { const current = now.get(session.name); return !current || content(current) !== content(session); });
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
 * and so do the workouts and groups added by hand.
 */
export async function tuneProgram(programId: string, method: AnyMethod, settings: unknown): Promise<UserProgram | null> {
  const before = await getUserProgram(programId);
  if (!before?.recipe) return null;
  const { lang, orders } = before.recipe;
  const ready = await settle(method, settings, lang);
  const next = draftProgram(method, ready.settings, lang, ready.library, orders)!;
  // Only the names count here, and those never depend on the exercises.
  const old = draftProgram(method, method.withExercises(method.parse(before.recipe.settings), () => ready.library[0].id), lang, ready.library);
  const stored = await withStoredRetest(method, method.parse(before.recipe.settings));
  const updated = await updateUserProgram(programId, (current) => {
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
      recipe: { method: method.id, lang, settings: ready.settings, ...(orders ? { orders } : {}) },
    };
  });
  if (updated) {
    const [from, to] = [stored, ready.settings].map((chosen) => method.retest?.read(chosen).exercise);
    if (from && to) await passProgramRetests(updated, [{ from, to }]);
    await saveMethodRetest(method, programId, stored, ready.settings);
  }
  return updated;
}
