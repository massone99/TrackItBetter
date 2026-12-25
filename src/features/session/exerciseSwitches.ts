import { eq } from 'drizzle-orm';
import { db, initializeDatabase } from '../../db/client';
import { settings } from '../../db/schema';

/**
 * Exercises of a workout that took the place of another one: for each workout, the entry and the exercise it began
 * as. A workout alone only says what was done, so without this a program could only guess what was replaced.
 */
const KEY = 'exercise_switches_v1';
/** Workouts remembered: older ones are past being taken back into a program. */
const KEPT = 100;

type Switches = Record<string, Record<string, string>>;

async function read(): Promise<Switches> {
  await initializeDatabase();
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY)).limit(1);
  try {
    const parsed: unknown = JSON.parse(row?.value ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Switches : {};
  } catch {
    return {};
  }
}

/** The exercise each switched entry of a workout began as, by entry id. */
export async function switchesOf(workoutId: string): Promise<Map<string, string>> {
  return new Map(Object.entries((await read())[workoutId] ?? {}));
}

/** Notes what some entries began as; null when an entry is back to its own exercise. */
export async function noteSwitches(workoutId: string, began: Readonly<Record<string, string | null>>): Promise<void> {
  const { [workoutId]: before, ...others } = await read();
  const own = Object.fromEntries(Object.entries({ ...before, ...began }).filter((item): item is [string, string] => item[1] !== null));
  const value = JSON.stringify(Object.fromEntries([...Object.entries(others), ...(Object.keys(own).length > 0 ? [[workoutId, own] as const] : [])].slice(-KEPT)));
  await db.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}
