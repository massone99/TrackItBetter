import { and, desc, eq, gte, isNotNull, lte } from 'drizzle-orm';
import { db, initializeDatabase } from '../../db/client';
import { exerciseEntries, exercises, settings, trainingSets, workouts } from '../../db/schema';
import { getEffectiveLoad } from './summary';
import { parseSetBands } from '../../domain/equipment';
import { estimateOneRepMax } from '../../domain/e1rm';
import {
  DEFAULT_INOL_SETTINGS,
  estimateDailyCondition1Rm,
  evaluateSetDualInol,
  evaluateWeeklyCrossingBudget,
  getWeeklyPhaseCap,
  summarizeSessionInol,
  type InolCrossingMode,
  type InolPhase,
  type InolSettings,
  type ReadinessSnapshot,
  type SetInolResult,
  type WeeklyBudgetEvaluation,
} from '../../domain/inol';

const INOL_SETTINGS_KEY = 'inol.settings.v1';
export const INOL_CROSSING_MODES = ['same_plane', 'partial_rom_triad', 'different_planes'] as const;
const INOL_PHASES = ['accumulation', 'intensification', 'peaking'] as const;

export function isValidInolPhaseCap(value: unknown, phase: InolPhase): value is number {
  const { min, max } = getWeeklyPhaseCap(phase, 'standard');
  return typeof value === 'number' && ((value >= min && value <= max) || (phase === 'peaking' && value === 4));
}

function readRecord<T>(raw: unknown, isValid: (value: unknown) => value is T): Record<string, T> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, T] => isValid(entry[1])));
}

function isCrossingMode(value: unknown): value is InolCrossingMode {
  return INOL_CROSSING_MODES.some((mode) => mode === value);
}

export async function readInolSettings(): Promise<InolSettings> {
  await initializeDatabase();
  const [row] = await db.select().from(settings).where(eq(settings.key, INOL_SETTINGS_KEY)).limit(1);
  if (!row?.value) return { ...DEFAULT_INOL_SETTINGS };
  try {
    const parsed = JSON.parse(row.value) as Partial<InolSettings>;
    return {
      cutoffPct: parsed.cutoffPct === 72 ? 72 : 70,
      phase: parsed.phase === 'accumulation' || parsed.phase === 'peaking' ? parsed.phase : 'intensification',
      scaleStyle: parsed.scaleStyle === 'standard' ? 'standard' : 'evo2026',
      unfavorableLevers: Boolean(parsed.unfavorableLevers),
      bigLiftIds: Array.isArray(parsed.bigLiftIds) ? parsed.bigLiftIds.filter((s): s is string => typeof s === 'string') : [],
      global1RmOverridesKg: readRecord(parsed.global1RmOverridesKg, (kg): kg is number =>
        typeof kg === 'number' && Number.isFinite(kg) && kg > 0),
      trackAll: parsed.trackAll === true,
      budgetGroups: readRecord(parsed.budgetGroups, (name): name is string =>
        typeof name === 'string' && name.trim().length > 0),
      crossingModes: readRecord(parsed.crossingModes, isCrossingMode),
      planeBonusPct: parsed.planeBonusPct === 20 ? 20 : 15,
      phaseCaps: Object.fromEntries(INOL_PHASES.flatMap((phase) => {
        const cap = parsed.phaseCaps?.[phase];
        return isValidInolPhaseCap(cap, phase) ? [[phase, cap]] : [];
      })),
    };
  } catch {
    return { ...DEFAULT_INOL_SETTINGS };
  }
}

export async function writeInolSettings(next: InolSettings): Promise<void> {
  await initializeDatabase();
  const value = JSON.stringify(next);
  await db
    .insert(settings)
    .values({ key: INOL_SETTINGS_KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function readDailyRmOverride(workoutId: string, exerciseId: string): Promise<number | null> {
  await initializeDatabase();
  const key = `inol.dailyRm.${workoutId}.${exerciseId}`;
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  if (!row?.value) return null;
  const n = Number(row.value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function writeDailyRmOverride(workoutId: string, exerciseId: string, kg: number | null): Promise<void> {
  await initializeDatabase();
  const key = `inol.dailyRm.${workoutId}.${exerciseId}`;
  if (kg === null || !Number.isFinite(kg) || kg <= 0) {
    await db.delete(settings).where(eq(settings.key, key));
    return;
  }
  const value = String(Number(kg.toFixed(1)));
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

function loggedLoad(set: { addedLoadKg: number; assistKg: number | null; bands: string | null },
  leverageFactor: number | null, bodyweightKg: number | null) {
  return getEffectiveLoad({ ...set, leverageFactor, bodyweightKg, bandCount: parseSetBands(set.bands).length }) ?? 0;
}

export async function getExerciseGlobal1RmKg(exerciseId: string, workoutId: string) {
  await initializeDatabase();
  const [cfg, [ex], [workout]] = await Promise.all([
    readInolSettings(),
    db.select({ factor: exercises.leverageFactor }).from(exercises).where(eq(exercises.id, exerciseId)),
    db.select({ kg: workouts.bodyweightKg }).from(workouts).where(eq(workouts.id, workoutId)),
  ]);
  const context = { leverageFactor: ex?.factor ?? null, bodyweightKg: workout?.kg ?? null };
  const override = cfg.global1RmOverridesKg[exerciseId];
  if (override && override > 0) {
    return { global1RmKg: override, ...context, isOverride: true };
  }

  const rows = await db
    .select({
      reps: trainingSets.reps,
      addedLoadKg: trainingSets.addedLoadKg,
      assistKg: trainingSets.assistKg,
      kind: trainingSets.kind,
      bands: trainingSets.bands,
      kg: workouts.bodyweightKg,
    })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(workouts.id, exerciseEntries.workoutId))
    .where(and(eq(exerciseEntries.exerciseId, exerciseId), isNotNull(trainingSets.completedAt)));

  let best = 0;
  for (const r of rows) {
    if (r.kind === 'warmup' || !r.reps || r.reps <= 0) continue;
    const totalLoad = loggedLoad(r, context.leverageFactor, r.kg);
    if (totalLoad <= 0) continue;
    const e1rm = estimateOneRepMax(totalLoad, r.reps);
    if (e1rm > best) best = e1rm;
  }

  return {
    global1RmKg: best > 0 ? Number(best.toFixed(1)) : null,
    ...context,
    isOverride: false,
  };
}

export interface WeeklyInolGroupReport {
  budget: WeeklyBudgetEvaluation;
  globalUsedInol: number;
  sessions: WeeklyInolSession[];
  configuredMode: InolCrossingMode;
}

interface WeeklyInolSession {
  dateLabel: string;
  inolDaily: number;
  inolGlobal: number;
  band: string;
}

export interface WeeklyInolDashboardData {
  settings: InolSettings;
  groups: WeeklyInolGroupReport[];
  totalWeeklyDaily: number;
  totalWeeklyGlobal: number;
}

export function getInolBudgetGroup(category: string, customName?: string): { id: string; label: string } {
  const name = customName?.trim();
  return name
    ? { id: `custom:${name.toLowerCase()}`, label: name }
    : { id: `category:${category}`, label: category.charAt(0).toUpperCase() + category.slice(1) };
}

interface GroupSets {
  label: string;
  daily: SetInolResult[];
  global: SetInolResult[];
  contributingLifts: Set<string>;
}

interface GroupHistory {
  label: string;
  sessions: WeeklyInolSession[];
  contributingLifts: Set<string>;
}

/** Computes the 7-day rolling INOL dashboard grouped by muscle/plane crossing budgets. */
export async function loadWeeklyInolDashboard(): Promise<WeeklyInolDashboardData> {
await initializeDatabase();
  const cfg = await readInolSettings();
  const now = new Date();
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const bigLifts = new Set(cfg.bigLiftIds);
  const empty = { settings: cfg, groups: [], totalWeeklyDaily: 0, totalWeeklyGlobal: 0 };
  if (!cfg.trackAll && bigLifts.size === 0) return empty;

  const recentWorkouts = await db
    .select()
    .from(workouts)
    .where(and(gte(workouts.startedAt, since), lte(workouts.startedAt, now), isNotNull(workouts.endedAt)))
    .orderBy(desc(workouts.startedAt));

  if (recentWorkouts.length === 0) return empty;

  const allEx = await db.select().from(exercises);
  const exById = new Map(allEx.map((e) => [e.id, e]));

  // Build global 1RM cache per exercise involved in recent workouts.
  const globalCache = new Map<string, number | null>();
  const holds = new Map<string, Set<string>>();
  const groupTotals = new Map<string, GroupHistory>();

  for (const w of recentWorkouts) {
    const entries = await db.select().from(exerciseEntries).where(eq(exerciseEntries.workoutId, w.id));
    const readiness: ReadinessSnapshot = {
      sleep: w.sleep,
      energy: w.energy,
      soreness: w.soreness,
    };

    const perGroup = new Map<string, GroupSets>();

    for (const entry of entries) {
      if (!cfg.trackAll && !bigLifts.has(entry.exerciseId)) continue;
      const ex = exById.get(entry.exerciseId);
      if (!ex) continue;
      const completedSets = await db.select().from(trainingSets)
        .where(and(eq(trainingSets.entryId, entry.id), isNotNull(trainingSets.completedAt)));
      const { id, label } = getInolBudgetGroup(ex.category, cfg.budgetGroups?.[ex.id]);
      if (completedSets.some((set) => set.kind !== 'warmup' && !set.reps && (set.durationSec ?? 0) > 0)) {
        const ids = holds.get(id) ?? new Set<string>();
        ids.add(ex.id);
        holds.set(id, ids);
      }
      const repSets = completedSets.filter((s) => (s.reps ?? 0) > 0);
      if (repSets.length === 0) continue;


      if (!globalCache.has(entry.exerciseId)) {
        const g = await getExerciseGlobal1RmKg(entry.exerciseId, w.id);
        globalCache.set(entry.exerciseId, g.global1RmKg);
      }
      const global1Rm = globalCache.get(entry.exerciseId) ?? null;
      const manualDaily = await readDailyRmOverride(w.id, entry.exerciseId);

      // Ramp-ups can count toward INOL but only working sets estimate the daily maxRM.
      let topSet: (typeof repSets)[number] | undefined;
      let topLoad = 0;
      for (const s of repSets) {
        if (s.kind === 'warmup') continue;
        const l = loggedLoad(s, ex.leverageFactor, w.bodyweightKg);
        if (l > topLoad) {
          topLoad = l;
          topSet = s;
        }
      }
      const dailyEst = estimateDailyCondition1Rm(global1Rm, {
        manualDaily1RmKg: manualDaily,
        topSetLoadKg: topLoad > 0 ? topLoad : null,
        topSetReps: topSet?.reps,
        topSetRpe: topSet?.rpe,
        readiness,
      });


      const group: GroupSets = perGroup.get(id) ?? { label, daily: [], global: [], contributingLifts: new Set() };

      for (const s of repSets) {
        const dual = evaluateSetDualInol({
          reps: s.reps ?? 0,
          addedLoadKg: loggedLoad(s, ex.leverageFactor, w.bodyweightKg),
          rpe: s.rpe,
          daily1RmKg: dailyEst.oneRmKg,
          global1RmKg: global1Rm,
          cutoffPct: cfg.cutoffPct,
        });
        group.daily.push(dual.daily);
        group.global.push(dual.global);
        if (dual.daily.counted) group.contributingLifts.add(ex.id);
      }
      perGroup.set(id, group);
    }

    const dateLabel = w.startedAt.toLocaleDateString(undefined, { weekday: 'short' });
    for (const [groupId, sets] of perGroup) {
      const dSum = summarizeSessionInol(sets.daily, cfg.scaleStyle);
      const gSum = summarizeSessionInol(sets.global, cfg.scaleStyle);
      if (dSum.totalInol <= 0 && gSum.totalInol <= 0) continue;

      const existing: GroupHistory = groupTotals.get(groupId) ?? {
        label: sets.label,
        sessions: [],
        contributingLifts: new Set(),
      };
      for (const id of sets.contributingLifts) existing.contributingLifts.add(id);
      existing.sessions.push({
        dateLabel,
        inolDaily: dSum.totalInol,
        inolGlobal: gSum.totalInol,
        band: dSum.pmlBand,
      });
      groupTotals.set(groupId, existing);
    }
  }

  const groups: WeeklyInolGroupReport[] = [];
  let totalWeeklyDaily = 0;
  let totalWeeklyGlobal = 0;

  for (const [groupId, data] of groupTotals.entries()) {
    const dailyTotal = data.sessions.reduce((sum, session) => sum + session.inolDaily, 0);
    const globalTotal = data.sessions.reduce((sum, session) => sum + session.inolGlobal, 0);
    totalWeeklyDaily += dailyTotal;
    totalWeeklyGlobal += globalTotal;
    const configuredMode = cfg.crossingModes?.[groupId] ?? 'same_plane';
    const liftCount = configuredMode === 'partial_rom_triad'
      ? new Set([...data.contributingLifts, ...(holds.get(groupId) ?? [])]).size
      : data.contributingLifts.size;
    const modeEligible = configuredMode === 'same_plane'
      || (configuredMode === 'partial_rom_triad' && liftCount === 3)
      || (configuredMode === 'different_planes' && liftCount >= 2);
    const budget = evaluateWeeklyCrossingBudget({
      groupId,
      label: data.label,
      usedInol: dailyTotal,
      phase: cfg.phase,
      scaleStyle: cfg.scaleStyle,
      crossingMode: modeEligible ? configuredMode : 'same_plane',
      unfavorableLevers: cfg.unfavorableLevers,
      planeBonusPct: cfg.planeBonusPct,
      baseCap: cfg.phaseCaps?.[cfg.phase],
    });
    groups.push({
      budget,
      globalUsedInol: Number(globalTotal.toFixed(2)),
      sessions: data.sessions,
      configuredMode,
    });
  }

  return {
    settings: cfg,
    groups: groups.sort((a, b) => b.budget.usedInol - a.budget.usedInol),
    totalWeeklyDaily: Number(totalWeeklyDaily.toFixed(2)),
    totalWeeklyGlobal: Number(totalWeeklyGlobal.toFixed(2)),
  };
}
