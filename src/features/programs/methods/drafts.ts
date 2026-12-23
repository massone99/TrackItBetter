import { eq } from 'drizzle-orm';
import { db, initializeDatabase } from '../../../db/client';
import { settings as table } from '../../../db/schema';

/** The program being put together and not created yet: leaving the wizard must not lose it. One at a time. */
const KEY = 'program_method_draft_v1';
export interface MethodDraft { method: string; settings: unknown; step: number }

export async function readDraft(method: string): Promise<MethodDraft | null> {
  await initializeDatabase();
  const [row] = await db.select({ value: table.value }).from(table).where(eq(table.key, KEY)).limit(1);
  if (!row) return null;
  try {
    const draft = JSON.parse(row.value) as Partial<MethodDraft> | null;
    return draft && draft.method === method && draft.settings ? { method, settings: draft.settings, step: Number.isInteger(draft.step) ? draft.step! : 0 } : null;
  } catch {
    return null;
  }
}

/** Keeps the draft, or with null forgets it. */
export async function writeDraft(draft: MethodDraft | null): Promise<void> {
  await initializeDatabase();
  if (!draft) { await db.delete(table).where(eq(table.key, KEY)); return; }
  const value = JSON.stringify(draft);
  await db.insert(table).values({ key: KEY, value }).onConflictDoUpdate({ target: table.key, set: { value } });
}
