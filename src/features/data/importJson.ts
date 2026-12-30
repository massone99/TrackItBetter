import * as Crypto from 'expo-crypto';
import { z } from 'zod';
import { validateUserProgram, type UserProgram, type UserProgramExercise } from '../../domain/userProgram';
import { BLOCKS } from '../../domain/blocks';
import { MAX_SHORT, type MaxSize } from '../../domain/maxSizing';
import { MAX_CYCLE_WEEKS, parseCycle, type ProgramCycle } from '../../domain/programCycle';
import { GROUP_KINDS, PROGRAM_LAYOUTS } from '../../domain/programStructure';
import { cleanTempo } from '../../domain/tempo';
import { cleanSizing } from '../../domain/userProgramSizing';
import { EXERCISE_CATEGORIES } from '../exercises/categories';
import { createCustomExercise } from '../exercises/customRepository';
import { addImportedExerciseImages, existingImportedImageKeys, importedImageKey } from '../exercises/images';
import { addLink, addStep, createChain, loadGraph } from '../progressions/chains';
import { chainEdges, findCycle, linkProblem, type GraphEdge } from '../../domain/progressionGraph';
import { listExercises, setExerciseDemoUrl } from '../exercises/repository';
import { saveMobilityRoutine } from '../mobility/routines';
import { saveUserProgram } from '../programs/userPrograms';
import { stretchStrongLinkFor } from '../../shared/utils/url';

/** A file with this format brings movements, mobility routines and programs into the app. */
export const IMPORT_FORMAT = 'trackitbetter-import';

const count = (min: number, max: number) => z.number().int().min(min).max(max);

const exerciseSchema = z.object({
  /** How routines and programs in the same file refer to this movement. */
  key: z.string().min(1),
  /** The exercise's id in the app it was exported from: reused when this app has it, else the name decides. */
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(80),
  metric: z.enum(['reps', 'time', 'reps_load', 'time_load', 'distance']),
  category: z.enum(EXERCISE_CATEGORIES),
  extraCategories: z.array(z.enum(EXERCISE_CATEGORIES)).default([]),
  unilateral: z.boolean().default(false),
  mobilityMode: z.enum(['active', 'passive']).nullable().default(null),
  equipment: z.array(z.string()).default([]),
  cues: z.array(z.string()).default([]),
  demoUrl: z.string().nullable().default(null),
  /** Pictures of the movement, shown on its page; added to a movement that already exists too, never twice. */
  images: z.array(z.object({
    data: z.string().min(8).max(20_000_000).regex(/^(?:data:image\/[a-z]+;base64,)?[A-Za-z0-9+/]+={0,2}$/),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })).default([]),
});

const stepSchema = z.object({
  /** An exercise `key` of this file, or the id or the name of an exercise already in the app. */
  exercise: z.string().min(1),
  mode: z.enum(['hold', 'reps']),
  seconds: count(5, 600).default(30),
  reps: count(1, 100).default(10),
  perSide: z.boolean().default(false),
  rounds: count(1, 10).default(1),
  restSec: count(0, 300).default(0),
});

const routineSchema = z.object({
  name: z.string().trim().min(1).max(60),
  transitionSec: count(0, 60).default(5),
  prepSec: count(0, 30).default(5),
  steps: z.array(stepSchema).min(1).max(40),
});

const clusterPrescriptionSchema = z.object({
  miniSets: z.array(count(1, 200)).min(2).max(20).optional(),
  count: count(2, 20).optional(),
  reps: count(1, 200).optional(),
  seconds: count(1, 600).optional(),
  intraRestSec: count(3, 180).default(10),
  ladder: z.literal('max').optional(),
});

/** `{ "short": 3 }`, `{ "percent": 70 }` or `"max"`. */
const fromMaxSchema = z.union([
  z.literal('max'),
  z.object({ short: count(0, MAX_SHORT) }).strict(),
  z.object({ percent: z.number().min(5).max(100) }).strict(),
]);

const weekSchema = z.object({
  kind: z.enum(['train', 'easy', 'test']).default('train'),
  /** This many weeks alike, one after the other. */
  repeat: count(1, MAX_CYCLE_WEEKS).default(1),
  short: z.array(count(0, MAX_SHORT)).min(1).max(7).optional(),
  weeklySets: count(1, 100).optional(),
  retest: z.boolean().optional(),
  sets: count(1, 20).optional(),
  target: count(1, 3600).optional(),
  total: count(1, 5000).optional(),
  restSec: count(0, 3600).optional(),
});

const cycleSchema = z.object({
  weeks: z.array(weekSchema).min(1).max(MAX_CYCLE_WEEKS),
  steps: z.object({
    reps: z.number().min(0).max(50), sets: z.number().min(0).max(5), loadKg: z.number().min(0).max(50),
    restSec: z.number().min(0).max(120), tempoSec: z.number().min(0).max(5), total: z.number().min(0).max(500), dripReps: z.number().min(0).max(10),
  }).partial().default({}),
  sizing: z.enum(['planned', 'max']).default('planned'),
  pace: z.enum(['date', 'workouts']).default('date'),
  perWeek: count(1, 14).optional(),
  roundLoadKg: z.number().min(0).max(50).default(0),
  roundLoadLegsKg: z.number().min(0).max(50).default(0),
}).refine((cycle) => cycle.weeks.reduce((sum, week) => sum + week.repeat, 0) <= MAX_CYCLE_WEEKS, { message: `at most ${MAX_CYCLE_WEEKS} weeks` });

const prescriptionSchema = z.object({
  exercise: z.string().min(1),
  sets: count(1, 30).default(1),
  target: z.number().positive().nullable().default(null),
  note: z.string().max(1000).nullable().default(null),
  restSeconds: count(0, 3600).nullable().default(null),
  loadKg: z.number().min(0).nullable().default(null),
  rpe: z.number().nullable().default(null),
  tempo: z.union([z.string(), z.number()]).transform(String).refine((value) => cleanTempo(value) !== null, { message: 'four parts such as "30X0": lowering, pause, lifting, pause' }).nullable().optional(),
  rpePerSet: z.array(z.number().nullable()).nullable().default(null),
  totalTarget: z.number().positive().nullable().default(null),
  cluster: clusterPrescriptionSchema.nullable().default(null),
  block: z.enum(BLOCKS).optional(),
  fromMax: fromMaxSchema.nullable().optional(),
  perSet: z.array(z.object({ value: z.number().min(0).nullable().default(null), loadPct: z.number().positive().max(150).optional(), test: z.boolean().optional(), always: z.boolean().optional(), restSec: z.number().int().min(0).max(3600).optional() })).min(1).max(20).nullable().optional(),
  everySec: count(15, 300).nullable().optional(),
  superset: z.string().trim().min(1).max(20).nullable().optional(),
  dailyReps: z.object({ mark: z.string().trim().min(1).max(20), target: count(1, 1000).nullable().default(null), sets: z.number().min(0.1).max(30).optional(), short: count(0, MAX_SHORT).default(4), together: count(2, 20).optional() })
    .refine((rule) => rule.target !== null || rule.sets !== undefined, { message: 'needs `target`, or `sets` to work it out from the maxes' }).nullable().optional(),
});

const programSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.string().trim().max(40).nullable().optional().default(null),
  author: z.string().trim().max(60).nullable().optional().default(null),
  discipline: z.enum(['strength', 'mobility']).optional(),
  clusters: z.array(z.string().trim().max(40)).optional().default([]),
  layout: z.enum(PROGRAM_LAYOUTS).optional(),
  groups: z.array(z.object({ name: z.string().trim().min(1).max(60), kind: z.enum(GROUP_KINDS).default('ordered') })).max(60).optional(),
  cycle: cycleSchema.nullable().optional(),
  sessions: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    notes: z.string().max(1000).nullable().default(null),
    /** Name of one of `groups`. */
    group: z.string().trim().optional(),
    exercises: z.array(prescriptionSchema).min(1).max(40),
  })).min(1).max(200),
});

/** What to reach before moving on: sets of reps or of seconds, over some sessions in a row, with optional form/RPE gates. */
const criteriaSchema = z.object({
  sets: count(1, 20),
  reps: count(1, 1000).optional(),
  seconds: count(1, 3600).optional(),
  requiredSessions: count(1, 20).default(1),
  minForm: z.number().min(1).max(5).optional(),
  maxRpe: z.number().min(6).max(10).optional(),
}).refine((value) => (value.reps === undefined) !== (value.seconds === undefined), { message: 'reps or seconds, one of the two' });

const chainSchema = z.object({
  /** How this file names the chain; a chain with the same name in the app gets only the missing steps. */
  key: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).default(''),
  skill: z.string().max(60).default(''),
  steps: z.array(z.object({ exercise: z.string().min(1), criteria: criteriaSchema.nullable().default(null) })).min(1).max(60),
});

const linkSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  kind: z.enum(['progression', 'prerequisite', 'variation']),
  criteria: criteriaSchema.nullable().default(null),
  note: z.string().max(500).default(''),
});

const fileSchema = z.object({
  format: z.literal(IMPORT_FORMAT),
  version: z.literal(1),
  exercises: z.array(exerciseSchema).default([]),
  mobilityRoutines: z.array(routineSchema).default([]),
  programs: z.array(programSchema).default([]),
  chains: z.array(chainSchema).max(200).default([]),
  links: z.array(linkSchema).max(2000).default([]),
});

export type ImportFile = z.infer<typeof fileSchema>;
/** A file as someone writes it, with everything optional left out. */
export type ImportFileInput = z.input<typeof fileSchema>;

/** Why a file cannot be imported; `detail` names the offending part. */
export class ImportError extends Error {
  constructor(readonly code: 'invalid' | 'unknownExercise' | 'duplicateKey' | 'empty' | 'program' | 'cycle' | 'chainRepeat', readonly detail: string) {
    super(`${code}: ${detail}`);
  }
}

export interface ImportPlan {
  file: ImportFile;
  /** Movements to create, by key; the others in the file already exist and are reused. */
  create: ImportFile['exercises'];
  /** Exercise id for every key (new ones get theirs when applied) or reference used in the file. */
  existing: Map<string, string>;
  /** Pictures in the file (some may already be in the app and are then skipped). */
  images: number;
}

const norm = (value: string) => value.trim().toLowerCase();

/** Checks a file completely against the exercises already in the app, writing nothing. */
export function planImport(text: string, known: readonly { id: string; name: string }[]): ImportPlan {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new ImportError('invalid', 'JSON'); }
  const parsed = fileSchema.safeParse(raw);
  if (!parsed.success) throw new ImportError('invalid', parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`).join('; '));
  return planFile(parsed.data, known);
}

function planFile(file: ImportFile, known: readonly { id: string; name: string }[]): ImportPlan {
  if (file.exercises.length + file.mobilityRoutines.length + file.programs.length + file.chains.length + file.links.length === 0) throw new ImportError('empty', '');
  const keys = new Set<string>();
  for (const exercise of file.exercises) {
    if (keys.has(exercise.key)) throw new ImportError('duplicateKey', exercise.key);
    keys.add(exercise.key);
  }
  const byId = new Map(known.map((item) => [item.id, item.id]));
  const byName = new Map(known.map((item) => [norm(item.name), item.id]));
  // A movement of the file whose name is already in the app is reused instead of duplicated.
  const existing = new Map<string, string>();
  const create: ImportFile['exercises'] = [];
  for (const exercise of file.exercises) {
    const same = (exercise.id ? byId.get(exercise.id) : undefined) ?? byName.get(norm(exercise.name));
    if (same) existing.set(exercise.key, same);
    else create.push(exercise);
  }
  const resolvable = (reference: string) => keys.has(reference) || byId.has(reference) || byName.has(norm(reference));
  const references = [
    ...file.mobilityRoutines.flatMap((routine) => routine.steps.map((step) => step.exercise)),
    ...file.programs.flatMap((program) => program.sessions.flatMap((session) => session.exercises.map((exercise) => exercise.exercise))),
    ...file.chains.flatMap((chain) => chain.steps.map((step) => step.exercise)),
    ...file.links.flatMap((link) => [link.from, link.to]),
  ];
  const missing = [...new Set(references.filter((reference) => !resolvable(reference)))];
  if (missing.length > 0) throw new ImportError('unknownExercise', missing.slice(0, 5).join(', '));
  const chainNames = new Set<string>();
  for (const chain of file.chains) {
    const name = norm(chain.name);
    if (chainNames.has(name)) throw new ImportError('invalid', chain.name);
    chainNames.add(name);
    const seen = new Set<string>();
    for (const step of chain.steps) {
      const id = keys.has(step.exercise) ? existing.get(step.exercise) ?? `key:${step.exercise}` : byId.get(step.exercise) ?? byName.get(norm(step.exercise)) ?? step.exercise;
      if (seen.has(id)) throw new ImportError('chainRepeat', `${chain.name}: ${step.exercise}`);
      seen.add(id);
    }
  }
  for (const program of file.programs) {
    const groupNames = new Set((program.groups ?? []).map((group) => norm(group.name)));
    const lost = program.sessions.find((session) => session.group && !groupNames.has(norm(session.group)));
    if (lost) throw new ImportError('invalid', `${program.name}: group "${lost.group}"`);
    const probe = toProgram(program, (reference) => reference);
    if (validateUserProgram(probe).length > 0) throw new ImportError('program', program.name);
  }
  return { file, create, existing, images: file.exercises.reduce((total, exercise) => total + exercise.images.length, 0) };
}

type FileProgram = ImportFile['programs'][number];

export function toSize(value: FileProgram['sessions'][number]['exercises'][number]['fromMax']): MaxSize | null {
  if (!value) return null;
  if (value === 'max') return { kind: 'max' };
  return 'short' in value ? { kind: 'short', by: value.short } : { kind: 'percent', percent: value.percent };
}

function toCycle(program: FileProgram): ProgramCycle | null {
  if (!program.cycle) return null;
  const { weeks, ...rest } = program.cycle;
  return parseCycle({
    ...rest,
    perWeek: rest.perWeek ?? Math.min(14, program.sessions.length),
    weeks: weeks.flatMap(({ repeat, ...week }) => Array.from({ length: repeat }, () => week)),
    anchor: null,
  });
}

/** The program a file describes, with fresh ids; `idOf` turns the file's exercise names into ids. */
export function toProgram(program: FileProgram, idOf: (reference: string) => string): Omit<UserProgram, 'id' | 'updatedAt'> {
  const groups = (program.groups ?? []).map((group) => ({ id: Crypto.randomUUID(), name: group.name, kind: group.kind, parentId: null }));
  const groupId = (name: string | undefined) => (name ? groups.find((group) => norm(group.name) === norm(name))?.id ?? null : null);
  return {
    name: program.name,
    category: program.category ?? null,
    author: program.author ?? null,
    discipline: program.discipline,
    clusters: program.clusters.length > 0 ? program.clusters : undefined,
    ...(groups.length > 0 ? { groups, layout: program.layout ?? 'weeks' } : program.layout ? { layout: program.layout } : {}),
    ...(program.cycle ? { cycle: toCycle(program) } : {}),
    sessions: program.sessions.map((session) => ({
      id: Crypto.randomUUID(),
      name: session.name,
      notes: session.notes,
      ...(groups.length > 0 ? { groupId: groupId(session.group) } : {}),
      exercises: session.exercises.map((item): UserProgramExercise => cleanSizing({
        id: Crypto.randomUUID(), exerciseId: idOf(item.exercise), sets: item.sets, target: item.target, note: item.note,
        restSeconds: item.restSeconds, loadKg: item.loadKg, rpe: item.rpe, rpePerSet: item.rpePerSet, totalTarget: item.totalTarget, cluster: item.cluster ?? null,
        ...(item.tempo !== undefined ? { tempo: item.tempo } : {}),
        ...(item.block && item.block !== 'main' ? { block: item.block } : {}),
        ...(item.fromMax ? { fromMax: toSize(item.fromMax) } : {}),
        ...(item.perSet ? { perSet: item.perSet } : {}),
        ...(item.everySec ? { everySec: item.everySec } : {}),
        ...(item.superset ? { superset: item.superset } : {}),
        ...(item.dailyReps ? { dailyReps: { ...item.dailyReps, sets: item.dailyReps.sets ?? 3 } } : {}),
      })),
    })),
  };
}

export interface ImportResult { exercisesCreated: number; routines: number; programs: number; imagesAdded: number; chainsCreated: number; stepsAdded: number; linksAdded: number; linksToVideosAdded?: number; programIds?: string[] }

export class ImportApplyError extends Error {
  constructor(readonly partial: ImportResult, cause: unknown) {
    super('Import stopped while saving', { cause });
  }
}

export interface ImportPreview {
  exercises: { key: string; name: string; reused: boolean; imagesAdded: number; imagesSkipped: number; addsVideoLink: boolean }[];
  chains: { name: string; exists: boolean; added: string[]; skipped: string[] }[];
  links: { from: string; to: string; kind: ImportFile['links'][number]['kind']; added: boolean }[];
}

type GraphPlan = {
  /** Per chain of the file: the chain in the app (null = new) and the steps to append, as references of the file. */
  chains: { chain: ImportFile['chains'][number]; existingId: string | null; steps: ImportFile['chains'][number]['steps']; skipped: string[] }[];
  links: ImportFile['links'];
};

/**
 * Works out what the chains and relations of a file add to the app, writing nothing: a chain with the
 * same name gets only its missing steps, a relation already there is skipped. Refuses a file that would
 * make a loop (A → B → A), naming the exercises. A movement the file creates keeps `key:<key>` until it exists.
 */
async function planGraph(plan: ImportPlan): Promise<GraphPlan> {
  if (plan.file.chains.length === 0 && plan.file.links.length === 0) {
    return { chains: [], links: [] };
  }
  const known = await listExercises();
  const byId = new Set(known.map((item) => item.id));
  const byName = new Map(known.map((item) => [norm(item.name), item.id]));
  const keys = new Set(plan.file.exercises.map((exercise) => exercise.key));
  const resolve = (reference: string) => plan.existing.get(reference) ?? (keys.has(reference) ? `key:${reference}` : byId.has(reference) ? reference : byName.get(norm(reference)) ?? reference);
  const graph = await loadGraph();
  const chainByName = new Map(graph.chains.map((chain) => [norm(chain.name), chain]));
  const edges: GraphEdge[] = [...graph.edges];
  const result: GraphPlan = { chains: [], links: [] };
  const stepRefs = [...graph.steps];
  for (const chain of plan.file.chains) {
    const existing = chainByName.get(norm(chain.name)) ?? null;
    const have = new Set(existing ? graph.steps.filter((step) => step.chainId === existing.id).map((step) => step.exerciseId) : []);
    const steps = chain.steps.filter((step) => !have.has(resolve(step.exercise)));
    const skipped = chain.steps.filter((step) => have.has(resolve(step.exercise))).map((step) => step.exercise);
    result.chains.push({ chain, existingId: existing?.id ?? null, steps, skipped });
    if (steps.length === 0) continue;
    const chainId = existing?.id ?? `new:${chain.name}`;
    let position = Math.max(0, ...stepRefs.filter((step) => step.chainId === chainId).map((step) => step.position));
    for (const step of steps) stepRefs.push({ chainId, exerciseId: resolve(step.exercise), position: ++position });
  }
  edges.splice(0, edges.length, ...chainEdges(stepRefs), ...graph.links);
  for (const link of plan.file.links) {
    const candidate = { from: resolve(link.from), to: resolve(link.to), kind: link.kind } as const;
    const problem = linkProblem(edges, candidate);
    if (problem?.kind === 'duplicate') continue;
    if (problem?.kind === 'self') throw new ImportError('invalid', `${link.from} → ${link.to}`);
    edges.push(candidate);
    result.links.push(link);
  }
  const cycle = findCycle(edges);
  if (cycle) {
    const names = new Map(known.map((item) => [item.id, item.name]));
    const label = (id: string) => (id.startsWith('key:') ? plan.file.exercises.find((exercise) => exercise.key === id.slice(4))?.name ?? id : names.get(id) ?? id);
    throw new ImportError('cycle', cycle.map(label).join(' → '));
  }
  return result;
}

/** Names and counts for reviewing the import, including the parts it can add to existing data. */
export async function previewImport(plan: ImportPlan, known: readonly { id: string; name: string; demoUrl?: string | null }[]): Promise<ImportPreview> {
  const [graph, imageKeys] = await Promise.all([
    planGraph(plan),
    existingImportedImageKeys([...new Set(plan.existing.values())]),
  ]);
  const importedLinks = new Set(graph.links);
  const linked = new Set(known.filter((item) => item.demoUrl).map((item) => item.id));
  const names = new Map(known.map(({ id, name }) => [id, name]));
  const nameOf = new Map(plan.file.exercises.map((exercise) => [exercise.key, names.get(plan.existing.get(exercise.key) ?? '') ?? exercise.name]));
  const label = (ref: string) => nameOf.get(ref) ?? names.get(ref) ?? ref;
  return {
    exercises: plan.file.exercises.map((exercise) => {
      const existingId = plan.existing.get(exercise.key);
      const keys = imageKeys.get(existingId ?? '') ?? new Set<string>();
      if (existingId) imageKeys.set(existingId, keys);
      let imagesAdded = 0;
      for (const image of exercise.images) {
        const key = importedImageKey(image);
        if (keys.has(key)) continue;
        keys.add(key);
        imagesAdded += 1;
      }
      const addsVideoLink = existingId !== undefined && !linked.has(existingId) && Boolean(exercise.demoUrl ?? stretchStrongLinkFor(exercise.id));
      if (existingId && addsVideoLink) linked.add(existingId);
      return { addsVideoLink, key: exercise.key, name: label(exercise.key), reused: existingId !== undefined, imagesAdded, imagesSkipped: exercise.images.length - imagesAdded };
    }),
    chains: graph.chains.map(({ chain, existingId, steps, skipped }) => ({
      name: chain.name, exists: existingId !== null, added: steps.map((step) => label(step.exercise)), skipped: skipped.map(label),
    })),
    links: plan.file.links.map((link) => ({ from: label(link.from), to: label(link.to), kind: link.kind, added: importedLinks.has(link) })),
  };
}

/** Validates against the current catalog before writing and reports which additions were saved if a write fails. */
export async function applyImport(plan: ImportPlan): Promise<ImportResult> {
  const known = await listExercises();
  const current = planFile(plan.file, known);
  const graph = await planGraph(current);
  const ids = new Map(current.existing);
  const byId = new Set(known.map((item) => item.id));
  const byName = new Map(known.map((item) => [norm(item.name), item.id]));
  const idOf = (reference: string) => ids.get(reference) ?? (byId.has(reference) ? reference : byName.get(norm(reference)) ?? reference);
  const result: ImportResult = { exercisesCreated: 0, routines: 0, programs: 0, imagesAdded: 0, chainsCreated: 0, stepsAdded: 0, linksAdded: 0 };

  const linked = new Set(known.filter((item) => item.demoUrl).map((item) => item.id));
  try {
    for (const exercise of current.create) {
      const exerciseId = await createCustomExercise({
        name: exercise.name, metric: exercise.metric, category: exercise.category, extraCategories: exercise.extraCategories,
        unilateral: exercise.unilateral, mobilityMode: exercise.mobilityMode, equipment: exercise.equipment, cues: exercise.cues, demoUrl: exercise.demoUrl ?? stretchStrongLinkFor(exercise.id),
      });
      ids.set(exercise.key, exerciseId);
      result.exercisesCreated += 1;
    }
    for (const exercise of current.file.exercises) {
      const exerciseId = ids.get(exercise.key);
      const link = exercise.demoUrl ?? stretchStrongLinkFor(exercise.id);
      if (exerciseId && current.existing.has(exercise.key) && link && !linked.has(exerciseId)) {
        await setExerciseDemoUrl(exerciseId, link);
        linked.add(exerciseId);
        result.linksToVideosAdded = (result.linksToVideosAdded ?? 0) + 1;
      }
      if (exerciseId) await addImportedExerciseImages(exerciseId, exercise.images, () => { result.imagesAdded += 1; });
    }
    for (const routine of current.file.mobilityRoutines) {
      await saveMobilityRoutine({
        name: routine.name, transitionSec: routine.transitionSec, prepSec: routine.prepSec,
        steps: routine.steps.map((step) => ({ id: Crypto.randomUUID(), exerciseId: idOf(step.exercise), mode: step.mode, seconds: step.seconds, reps: step.reps, perSide: step.perSide, rounds: step.rounds, restSec: step.restSec })),
      });
      result.routines += 1;
    }
    for (const program of current.file.programs) {
      const saved = await saveUserProgram(toProgram(program, idOf));
      result.programs += 1;
      result.programIds = [...(result.programIds ?? []), saved.id];
    }
    for (const { chain, existingId, steps } of graph.chains) {
      if (steps.length === 0) continue;
      const chainId = existingId ?? await createChain({ name: chain.name, description: chain.description, family: chain.skill });
      if (!existingId) result.chainsCreated += 1;
      for (const step of steps) {
        await addStep(chainId, idOf(step.exercise), null, step.criteria);
        result.stepsAdded += 1;
      }
    }
    for (const link of graph.links) {
      await addLink({ fromId: idOf(link.from), toId: idOf(link.to), kind: link.kind, criteria: link.criteria, note: link.note });
      result.linksAdded += 1;
    }
  } catch (error) {
    throw new ImportApplyError(result, error);
  }
  return result;
}

/** Reads, checks and applies a file in one go. */
export async function importJson(text: string): Promise<ImportResult> {
  const known = await listExercises();
  return applyImport(planImport(text, known));
}
