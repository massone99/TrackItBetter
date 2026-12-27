import { DEFAULT_RETEST, editedRule } from '../../domain/retest';
import type { AnyMethod } from '../programs/methods';
import { listRetestRules, putRetestRule, removeRetestRule } from './repository';

const ruleOf = async (exerciseId: string) => (await listRetestRules()).find((rule) => rule.exerciseId === exerciseId) ?? null;

/** The settings of a program already made with the retest as the person has it now: it can be changed outside the program too. */
export async function withStoredRetest(method: AnyMethod, settings: unknown): Promise<unknown> {
  const plan = method.retest?.read(settings);
  if (!method.retest || !plan) return settings;
  const rule = await ruleOf(plan.exercise);
  const weeks = rule?.when.kind === 'every' ? rule.when.weeks : rule || plan.weeks ? 0 : plan.weeks;
  return weeks === plan.weeks ? settings : method.retest.write(settings, weeks as number);
}

/**
 * Sets the retest rule from the settings of a program just saved. `before` are its settings until now, as
 * `withStoredRetest` gives them, or null for a new program. Nothing chosen, nothing changed.
 */
export async function saveMethodRetest(method: AnyMethod, programId: string, before: unknown, settings: unknown, now = new Date()): Promise<void> {
  const plan = method.retest?.read(settings);
  if (!plan || plan.weeks === null) return;
  const rule = await ruleOf(plan.exercise);
  if (before === null) {
    // A rule that always counts stays as it is; one left from another program passes to the new one.
    if (plan.weeks === 0 || (rule && rule.programId === null)) return;
  } else if (method.retest?.read(before).weeks === plan.weeks) {
    return;
  }
  if (plan.weeks === 0) { await removeRetestRule(plan.exercise); return; }
  await putRetestRule(editedRule(rule, {
    exerciseId: plan.exercise,
    when: { kind: 'every', weeks: plan.weeks },
    hour: rule?.hour ?? DEFAULT_RETEST.hour,
    minute: rule?.minute ?? DEFAULT_RETEST.minute,
    notify: rule?.notify ?? DEFAULT_RETEST.notify,
    programId: before !== null && rule ? rule.programId : programId,
  }, now));
}
