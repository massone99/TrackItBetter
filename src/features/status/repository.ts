import * as Crypto from 'expo-crypto';
import { and, desc, eq, gte, isNotNull } from 'drizzle-orm';
import { db, initializeDatabase } from '../../db/client';
import { exerciseEntries, exercises, physicalStatusLogs, settings, trainingSets, workouts } from '../../db/schema';
import {
  analyzePhysicalStatus,
  DEFAULT_PHYSICAL_STATUS_CONFIG,
  normalizePhysicalStatusConfig,
  parseRegionalSoreness,
  toDateKey,
  type PhysicalStatusAnalysis,
  type PhysicalStatusConfig,
  type PhysicalStatusEntry,
  type RegionalSoreness,
  type StatusWorkoutSet,
} from '../../domain/physicalStatus';

export { toDateKey };

const PERF_TEST_KEY = 'status.perfTest';
const STATUS_CONFIG_KEY = 'status.config';

export interface PerfTestConfig {
  name: string;
  unit: string;
}

export interface UpsertDailyStatusInput {
  dateKey: string;
  recordedAt?: Date;
  sleepHours?: number | null;
  sleepQuality?: number | null;
  energy?: number | null;
  stress?: number | null;
  soreness?: number | null;
  restingHr?: number | null;
  hrvMs?: number | null;
  perfValue?: number | null;
  regionalSoreness?: RegionalSoreness;
  note?: string | null;
}

function mapRow(row: typeof physicalStatusLogs.$inferSelect): PhysicalStatusEntry {
  return {
    id: row.id,
    dateKey: row.dateKey,
    recordedAt: row.recordedAt,
    sleepHours: row.sleepHours,
    sleepQuality: row.sleepQuality,
    energy: row.energy,
    stress: row.stress,
    soreness: row.soreness,
    restingHr: row.restingHr,
    hrvMs: row.hrvMs,
    perfValue: row.perfValue,
    regionalSoreness: parseRegionalSoreness(row.regionalSoreness),
    note: row.note,
  };
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export async function getStatusByDate(dateKey: string): Promise<PhysicalStatusEntry | null> {
  await initializeDatabase();
  const [row] = await db
    .select()
    .from(physicalStatusLogs)
    .where(eq(physicalStatusLogs.dateKey, dateKey))
    .limit(1);
  return row ? mapRow(row) : null;
}

export async function listRecentStatus(days = 35, now = new Date()): Promise<PhysicalStatusEntry[]> {
  await initializeDatabase();
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const rows = await db
    .select()
    .from(physicalStatusLogs)
    .where(gte(physicalStatusLogs.recordedAt, cutoff))
    .orderBy(desc(physicalStatusLogs.dateKey));
  return rows.map(mapRow);
}

export async function upsertDailyStatus(input: UpsertDailyStatusInput): Promise<PhysicalStatusEntry> {
  await initializeDatabase();
  const existing = await getStatusByDate(input.dateKey);
  const recordedAt = input.recordedAt ?? new Date();
  const regionalJson = JSON.stringify(input.regionalSoreness ?? {});

  const values = {
    recordedAt,
    sleepHours: input.sleepHours ?? null,
    sleepQuality: input.sleepQuality ?? null,
    energy: input.energy ?? null,
    stress: input.stress ?? null,
    soreness: input.soreness ?? null,
    restingHr: input.restingHr ?? null,
    hrvMs: input.hrvMs ?? null,
    perfValue: input.perfValue ?? null,
    regionalSoreness: regionalJson,
    note: input.note?.trim() ? input.note.trim() : null,
  };

  if (existing) {
    await db
      .update(physicalStatusLogs)
      .set(values)
      .where(eq(physicalStatusLogs.id, existing.id));
    return {
      id: existing.id,
      dateKey: input.dateKey,
      ...values,
      regionalSoreness: input.regionalSoreness ?? {},
    };
  }

  const id = Crypto.randomUUID();
  await db.insert(physicalStatusLogs).values({
    id,
    dateKey: input.dateKey,
    ...values,
  });

  return {
    id,
    dateKey: input.dateKey,
    ...values,
    regionalSoreness: input.regionalSoreness ?? {},
  };
}

export async function deleteDailyStatus(dateKey: string): Promise<void> {
  await initializeDatabase();
  await db.delete(physicalStatusLogs).where(eq(physicalStatusLogs.dateKey, dateKey));
}

export async function getPerfTestConfig(): Promise<PerfTestConfig> {
  await initializeDatabase();
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, PERF_TEST_KEY))
    .limit(1);
  if (!row) return { name: '', unit: '' };
  try {
    const parsed: unknown = JSON.parse(row.value);
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      return {
        name: typeof obj.name === 'string' ? obj.name : '',
        unit: typeof obj.unit === 'string' ? obj.unit : '',
      };
    }
  } catch {
    // ignore malformed setting
  }
  return { name: '', unit: '' };
}

export async function savePerfTestConfig(config: PerfTestConfig): Promise<void> {
  await initializeDatabase();
  const value = JSON.stringify({
    name: config.name.trim(),
    unit: config.unit.trim(),
  });
  await db
    .insert(settings)
    .values({ key: PERF_TEST_KEY, value })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value },
    });
}

export async function getPhysicalStatusConfig(): Promise<PhysicalStatusConfig> {
  await initializeDatabase();
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, STATUS_CONFIG_KEY))
    .limit(1);
  if (!row) return { ...DEFAULT_PHYSICAL_STATUS_CONFIG, weights: { ...DEFAULT_PHYSICAL_STATUS_CONFIG.weights } };
  try {
    const parsed: unknown = JSON.parse(row.value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return normalizePhysicalStatusConfig(parsed as Partial<PhysicalStatusConfig>);
    }
  } catch {
    // ignore malformed setting
  }
  return { ...DEFAULT_PHYSICAL_STATUS_CONFIG, weights: { ...DEFAULT_PHYSICAL_STATUS_CONFIG.weights } };
}

export async function savePhysicalStatusConfig(config: PhysicalStatusConfig): Promise<PhysicalStatusConfig> {
  await initializeDatabase();
  const normalized = normalizePhysicalStatusConfig(config);
  const value = JSON.stringify(normalized);
  await db
    .insert(settings)
    .values({ key: STATUS_CONFIG_KEY, value })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value },
    });
  return normalized;
}

export async function getPhysicalStatusAnalysis(now = new Date()): Promise<PhysicalStatusAnalysis> {
  await initializeDatabase();
  const cutoff28d = new Date(now.getTime() - 28 * 86_400_000);

  const [entries, perfConfig, statusConfig, rawSets] = await Promise.all([
    listRecentStatus(35, now),
    getPerfTestConfig(),
    getPhysicalStatusConfig(),
    db
      .select({
        workoutId: workouts.id,
        workoutStartedAt: workouts.startedAt,
        workoutEndedAt: workouts.endedAt,
        rpe: trainingSets.rpe,
        category: exercises.category,
        extraCategories: exercises.extraCategories,
        movementGroup: exercises.movementGroup,
        block: exerciseEntries.block,
      })
      .from(trainingSets)
      .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
      .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
      .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
      .where(
        and(
          isNotNull(workouts.endedAt),
          gte(workouts.endedAt, cutoff28d),
          eq(trainingSets.kind, 'working'),
          isNotNull(trainingSets.completedAt),
        ),
      ),
  ]);

  const workoutSets: StatusWorkoutSet[] = rawSets
    .filter((row): row is typeof row & { workoutEndedAt: Date } => row.workoutEndedAt !== null)
    .map((row) => ({
      workoutId: row.workoutId,
      workoutStartedAt: row.workoutStartedAt,
      workoutEndedAt: row.workoutEndedAt,
      rpe: row.rpe,
      category: row.category,
      extraCategories: parseJsonStringArray(row.extraCategories),
      movementGroup: row.movementGroup,
      block: row.block,
    }));

  return analyzePhysicalStatus({
    entries,
    workoutSets,
    now,
    perfUnit: perfConfig.unit,
    config: statusConfig,
  });
}
