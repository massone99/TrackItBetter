import { rmIntensityPct } from './rmTable';

export type InolPhase = 'accumulation' | 'intensification' | 'peaking';
export type InolScaleStyle = 'standard' | 'evo2026';
export type InolPmlBand = 'light_medium' | 'medium_heavy' | 'below_light' | 'light' | 'medium' | 'heavy' | 'above_heavy';
export type InolHristovBand = 'too_light' | 'optimal' | 'heavy' | 'failure_cliff';
export type InolIntensitySource = 'load' | 'rpe_estimated' | 'none';
export type InolCrossingMode = 'same_plane' | 'partial_rom_triad' | 'different_planes';

export interface InolSettings {
  trackAll?: boolean;
  budgetGroups?: Record<string, string>;
  crossingModes?: Record<string, InolCrossingMode>;
  planeBonusPct?: 15 | 20;
  phaseCaps?: Partial<Record<InolPhase, number>>;
  /** Counting cutoff in %1RM: 70 (Evolution 2026 default) or 72 (strict Slide 094). */
  cutoffPct: 70 | 72;
  phase: InolPhase;
  scaleStyle: InolScaleStyle;
  /** Disables the +15-20% different-plane bonus when true. */
  unfavorableLevers: boolean;
  /** Exercise IDs marked as "Big Lifts" for focused tracking. */
  bigLiftIds: string[];
  /** Optional user-pinned Global 1RM anchors by exerciseId (total system load in kg). */
  global1RmOverridesKg: Record<string, number>;
}

export const DEFAULT_INOL_SETTINGS: InolSettings = {
  cutoffPct: 70,
  phase: 'intensification',
  scaleStyle: 'evo2026',
  unfavorableLevers: false,
  bigLiftIds: [],
  global1RmOverridesKg: {},
};

export interface ReadinessSnapshot {
  /** 1..5 (higher is better) */
  sleep?: number | null;
  /** 1..5 (higher is better) */
  energy?: number | null;
  /** 1..5 (higher = more sore) */
  soreness?: number | null;
}

export interface DailyRmEstimate {
  oneRmKg: number | null;
  source: 'manual' | 'top_set_rpe' | 'readiness_adjusted' | 'global_fallback' | 'none';
  adjustmentPct: number;
}

export interface SetInolResult {
  intensityPct: number | null;
  intensitySource: InolIntensitySource;
  inol: number;
  counted: boolean;
  excludedBelowCutoff: boolean;
  cappedAt1Rm: boolean;
}

export interface DualSetInolResult {
  daily: SetInolResult;
  global: SetInolResult;
  /** daily.inol - global.inol (positive means today feels harder than historical baseline). */
  deltaInol: number;
}

export interface SessionInolSummary {
  totalInol: number;
  countedSets: number;
  excludedWarmupSets: number;
  meanIntensityPct: number | null;
  pmlBand: InolPmlBand;
  hristovBand: InolHristovBand;
}

export interface WeeklyBudgetEvaluation {
  groupId: string;
  label: string;
  crossingMode: InolCrossingMode;
  baseCap: number;
  effectiveCap: number;
  usedInol: number;
  /** Remaining accessory budget: INOL_comp = effectiveCap - usedInol (>= 0). */
  accessoryResidual: number;
  overCapBy: number;
  status: 'under_cap' | 'at_cap' | 'over_cap' | 'tendinopathy_risk';
  bonusAppliedPct: number;
}

export function estimateIntensityPctFromRpe(reps: number, rpe: number): number | null {
  if (!Number.isFinite(reps) || reps <= 0 || !Number.isFinite(rpe) || rpe < 6 || rpe > 10) return null;
  const rir = Math.max(0, 10 - rpe);
  return rmIntensityPct(reps + rir);
}

export function estimateInolSetRm(loadKg: number, reps: number, rpe?: number | null) {
  if (!(loadKg > 0 && reps > 0)) return null;
  const rated = rpe != null && rpe >= 6 && rpe <= 10;
  const rir = rated ? 10 - rpe : 0;
  const effectiveReps = rated ? reps + rir : Math.max(1, Math.round(reps));
  const kg = loadKg * 100 / rmIntensityPct(effectiveReps);
  return { loadKg, rir, effectiveReps, kg };
}

/**
 * Estimates today's workout-condition 1RM (daily maxRM) from:
 * 1. Manual daily override (highest priority)
 * 2. Today's top set load + reps + RPE (blended with global 1RM for stability)
 * 3. Pre-workout readiness check-in (sleep, energy, soreness 1-5 -> bounded -6%..+5%)
 */
export function estimateDailyCondition1Rm(
  global1RmKg: number | null,
  context?: {
    manualDaily1RmKg?: number | null;
    topSetLoadKg?: number | null;
    topSetReps?: number | null;
    topSetRpe?: number | null;
    readiness?: ReadinessSnapshot | null;
  },
): DailyRmEstimate {
  if (context?.manualDaily1RmKg && context.manualDaily1RmKg > 0) {
    const adj = global1RmKg && global1RmKg > 0 ? ((context.manualDaily1RmKg / global1RmKg) - 1) * 100 : 0;
    return {
      oneRmKg: Number(context.manualDaily1RmKg.toFixed(1)),
      source: 'manual',
      adjustmentPct: Number(adj.toFixed(1)),
    };
  }

  // Readiness bounded physiological modifier (-6% to +5%).
  let readinessPct = 0;
  let hasReadiness = false;
  if (context?.readiness) {
    const scores: number[] = [];
    if (typeof context.readiness.sleep === 'number') scores.push((context.readiness.sleep - 3) / 2); // -1..+1
    if (typeof context.readiness.energy === 'number') scores.push((context.readiness.energy - 3) / 2); // -1..+1
    if (typeof context.readiness.soreness === 'number') scores.push((3 - context.readiness.soreness) / 2); // higher soreness = negative
    if (scores.length > 0) {
      hasReadiness = true;
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      readinessPct = Math.max(-6, Math.min(5, avg * 5.5));
    }
  }

  if (
    context?.topSetLoadKg &&
    context.topSetLoadKg > 0 &&
    context.topSetReps &&
    context.topSetReps > 0
  ) {
    const topE1rm = estimateInolSetRm(context.topSetLoadKg, context.topSetReps, context.topSetRpe)?.kg ?? 0;
    if (topE1rm > 0) {
      // Today's top set for this exercise directly defines the athlete's daily condition 1RM.
      const adj = global1RmKg && global1RmKg > 0 ? ((topE1rm / global1RmKg) - 1) * 100 : 0;
      return {
        oneRmKg: Number(topE1rm.toFixed(1)),
        source: 'top_set_rpe',
        adjustmentPct: Number(adj.toFixed(1)),
      };
    }
  }

  if (global1RmKg && global1RmKg > 0) {
    if (hasReadiness) {
      const adjusted = global1RmKg * (1 + readinessPct / 100);
      return {
        oneRmKg: Number(adjusted.toFixed(1)),
        source: 'readiness_adjusted',
        adjustmentPct: Number(readinessPct.toFixed(1)),
      };
    }
    return { oneRmKg: Number(global1RmKg.toFixed(1)), source: 'global_fallback', adjustmentPct: 0 };
  }

  return { oneRmKg: null, source: 'none', adjustmentPct: 0 };
}

/**
 * Core single-set INOL formula: INOL_set = N_reps / (100 - I%).
 * Sets below `cutoffPct` (default 70%, strict 72%) are excluded as warm-ups/ramping.
 */
export function computeSetInol(
  reps: number,
  intensityPct: number | null,
  intensitySource: InolIntensitySource = 'load',
  cutoffPct: number = 70,
): SetInolResult {
  if (!Number.isFinite(reps) || reps <= 0 || intensityPct === null || !Number.isFinite(intensityPct) || intensityPct <= 0) {
    return {
      intensityPct: null,
      intensitySource: 'none',
      inol: 0,
      counted: false,
      excludedBelowCutoff: false,
      cappedAt1Rm: false,
    };
  }

  if (intensityPct < cutoffPct) {
    return {
      intensityPct,
      intensitySource,
      inol: 0,
      counted: false,
      excludedBelowCutoff: true,
      cappedAt1Rm: false,
    };
  }

  // At or above the reference max the formula has no positive finite value.
  const cappedAt1Rm = intensityPct >= 100;
  return {
    intensityPct,
    intensitySource,
    inol: cappedAt1Rm ? 0 : reps / (100 - intensityPct),
    counted: !cappedAt1Rm,
    excludedBelowCutoff: false,
    cappedAt1Rm,
  };
}

/**
 * Computes set intensity (%1RM) for either weighted lifts (total system load / 1RM)
 * or pure bodyweight skills (RPE-estimated %1RM fallback).
 */
export function resolveSetIntensity(input: {
  reps: number;
  addedLoadKg?: number | null;
  assistKg?: number | null;
  bodyweightKg?: number | null;
  usesBodyweight?: boolean;
  rpe?: number | null;
  oneRmKg?: number | null;
}): { intensityPct: number | null; source: InolIntensitySource } {
  const bw = input.usesBodyweight && input.bodyweightKg && input.bodyweightKg > 0 ? input.bodyweightKg : 0;
  const load = bw + (input.addedLoadKg ?? 0) - (input.assistKg ?? 0);

  if (input.oneRmKg && input.oneRmKg > 0 && load > 0) {
    const pct = (load / input.oneRmKg) * 100;
    return { intensityPct: Number(pct.toFixed(10)), source: 'load' };
  }

  if (input.rpe !== null && input.rpe !== undefined) {
    const est = estimateIntensityPctFromRpe(input.reps, input.rpe);
    if (est !== null) return { intensityPct: est, source: 'rpe_estimated' };
  }

  return { intensityPct: null, source: 'none' };
}

/**
 * Evaluates a single set under BOTH today's workout condition (daily maxRM)
 * and historical global 1RM.
 */
export function evaluateSetDualInol(input: {
  reps: number;
  addedLoadKg?: number | null;
  assistKg?: number | null;
  bodyweightKg?: number | null;
  usesBodyweight?: boolean;
  rpe?: number | null;
  daily1RmKg: number | null;
  global1RmKg: number | null;
  cutoffPct?: number;
}): DualSetInolResult {
  const cutoff = input.cutoffPct ?? 70;
  // Sets explicitly rated below RPE 6 (<6) do not count toward INOL.
  if (input.rpe != null && input.rpe < 6) {
    const excluded: SetInolResult = {
      intensityPct: null,
      intensitySource: 'none',
      inol: 0,
      counted: false,
      excludedBelowCutoff: true,
      cappedAt1Rm: false,
    };
    return { daily: excluded, global: excluded, deltaInol: 0 };
  }
  const ratedPct = input.rpe == null ? null : estimateIntensityPctFromRpe(input.reps, input.rpe);
  const dailyInt = ratedPct == null
    ? resolveSetIntensity({ ...input, oneRmKg: input.daily1RmKg })
    : { intensityPct: ratedPct, source: 'rpe_estimated' as const };
  const globalInt = resolveSetIntensity({ ...input, oneRmKg: input.global1RmKg });
  const daily = computeSetInol(input.reps, dailyInt.intensityPct, dailyInt.source, cutoff);
  const global = computeSetInol(input.reps, globalInt.intensityPct, globalInt.source, cutoff);
  return {
    daily,
    global,
    deltaInol: Number((daily.inol - global.inol).toFixed(3)),
  };
}

/** Hristov general single-session scale. */
export function classifyHristovScale(sessionInol: number): InolHristovBand {
  if (sessionInol < 0.4) return 'too_light';
  if (sessionInol <= 1.0) return 'optimal';
  if (sessionInol <= 2.0) return 'heavy';
  return 'failure_cliff';
}

/** Single-session PML band classification by intensity tier (Slides 093, 095 & Evolution 2026). */
export function classifySessionPml(
  sessionInol: number,
  meanIntensityPct: number | null,
  style: InolScaleStyle = 'evo2026',
): InolPmlBand {
  const { lightMax, mediumMax, heavyMax } = sessionPmlLimits(meanIntensityPct, style);
  if (sessionInol < 0.3) return 'below_light';
  if (sessionInol <= lightMax) return 'light';
  if (sessionInol < 0.5) return 'light_medium';
  if (sessionInol <= mediumMax) return 'medium';
  if (sessionInol < 0.9) return 'medium_heavy';
  return sessionInol <= heavyMax ? 'heavy' : 'above_heavy';
}

export function sessionPmlLimits(mean: number | null, style: InolScaleStyle) {
  const intensity = mean ?? 75;
  const narrow = intensity >= 90 || (intensity >= 70 && style === 'evo2026');
  return {
    lightMax: narrow ? 0.4 : 0.5,
    mediumMax: narrow ? 0.7 : 0.8,
    heavyMax: intensity < 70 ? 2 : 1.2,
  };
}

/** Aggregates a session's sets (fixed or variable load/reps) into SessionInolSummary. */
export function summarizeSessionInol(
  sets: readonly SetInolResult[],
  style: InolScaleStyle = 'evo2026',
): SessionInolSummary {
  let totalInol = 0;
  let countedSets = 0;
  let excludedWarmupSets = 0;
  let intensitySum = 0;

  for (const s of sets) {
    if (s.counted) {
      totalInol += s.inol;
      countedSets += 1;
      if (s.intensityPct !== null) intensitySum += s.intensityPct;
    } else if (s.excludedBelowCutoff) {
      excludedWarmupSets += 1;
    }
  }

  const rounded = Number(totalInol.toFixed(12));
  const meanIntensityPct = countedSets > 0 ? Number((intensitySum / countedSets).toFixed(10)) : null;

  return {
    totalInol: rounded,
    countedSets,
    excludedWarmupSets,
    meanIntensityPct,
    pmlBand: classifySessionPml(rounded, meanIntensityPct, style),
    hristovBand: classifyHristovScale(rounded),
  };
}

/** Weekly phase caps (inverse law: lower intensity = higher weekly INOL). */
export function getWeeklyPhaseCap(
  phase: InolPhase,
  style: InolScaleStyle = 'evo2026',
): { min: number; max: number; recommended: number } {
  if (phase === 'accumulation') {
    return style === 'evo2026'
      ? { min: 2.0, max: 2.4, recommended: 2.4 }
      : { min: 2.0, max: 3.0, recommended: 2.5 };
  }
  if (phase === 'intensification') {
    return style === 'evo2026'
      ? { min: 1.5, max: 2.0, recommended: 2.0 }
      : { min: 1.5, max: 2.0, recommended: 1.8 };
  }
  // Peaking (shock microcycles up to 4.0 handled explicitly as shock-only)
  return { min: 1.5, max: 2.0, recommended: 1.8 };
}

/**
 * Evaluates weekly multi-lift INOL budget with crossing rules:
 * - same_plane: single shared budget; > 3.5 triggers tendinopathy/regression risk.
 * - partial_rom_triad: 3 lifts with partial ROM differences -> tolerance bump up to ~2.2.
 * - different_planes: up to +15-20% extra volume, disabled when `unfavorableLevers` is true.
 */
export function evaluateWeeklyCrossingBudget(input: {
  groupId: string;
  label: string;
  usedInol: number;
  phase: InolPhase;
  scaleStyle?: InolScaleStyle;
  crossingMode: InolCrossingMode;
  unfavorableLevers?: boolean;
  baseCap?: number;
  planeBonusPct?: 15 | 20;
}): WeeklyBudgetEvaluation {
  const range = getWeeklyPhaseCap(input.phase, input.scaleStyle);
  const shock = input.phase === 'peaking' && input.baseCap === 4;
  const baseCap = shock ? 4 : Math.max(range.min, Math.min(range.max, input.baseCap ?? range.recommended));
  let effectiveCap = baseCap;
  let bonusAppliedPct = 0;

  if (!shock && input.crossingMode === 'partial_rom_triad') {
    effectiveCap = Math.max(baseCap, 2.2);
    bonusAppliedPct = Math.round(((effectiveCap / baseCap) - 1) * 100);
  } else if (!shock && input.crossingMode === 'different_planes' && !input.unfavorableLevers) {
    bonusAppliedPct = input.planeBonusPct ?? 15;
    effectiveCap = Number((baseCap * (1 + bonusAppliedPct / 100)).toFixed(2));
  }

  const used = Number(input.usedInol.toFixed(2));
  const accessoryResidual = Number(Math.max(0, effectiveCap - used).toFixed(2));
  const overCapBy = Number(Math.max(0, used - effectiveCap).toFixed(2));

  let status: WeeklyBudgetEvaluation['status'] = 'under_cap';
  if (input.crossingMode === 'same_plane' && used >= 3.5) {
    status = 'tendinopathy_risk';
  } else if (overCapBy > 0) {
    status = 'over_cap';
  } else if (accessoryResidual <= 0) {
    status = 'at_cap';
  }

  return {
    groupId: input.groupId,
    label: input.label,
    crossingMode: input.crossingMode,
    baseCap,
    effectiveCap,
    usedInol: used,
    accessoryResidual,
    overCapBy,
    status,
    bonusAppliedPct,
  };
}

export type AccessoryResidualKey =
  | 'cap_reached'
  | 'micro_work_only'
  | 'one_accessory'
  | 'two_to_three_accessories';

/** Translates remaining weekly accessory residual (INOL_comp) into a concrete prescription tier. */
export function describeAccessoryResidual(residualInol: number, phase: InolPhase = 'intensification'): AccessoryResidualKey {
  if (residualInol <= 0) return 'cap_reached';
  if (residualInol < 0.2 || phase === 'peaking') return 'micro_work_only';
  if (residualInol <= 0.45) return 'one_accessory';
  return 'two_to_three_accessories';
}

export type WeeklySplitAdviceKey =
  | 'build_heavy_first'
  | 'add_medium_or_light'
  | 'add_light_filler'
  | 'budget_complete';

/** Guides weekly session construction (Heavy driver first, then Medium/Light fillers). */
export function describeWeeklySplitAdvice(
  sessions: readonly { inolDaily: number }[],
  effectiveCap: number,
): WeeklySplitAdviceKey {
  const used = sessions.reduce((sum, s) => sum + s.inolDaily, 0);
  const residual = effectiveCap - used;
  if (residual < 0.3 - 1e-9) return 'budget_complete';
  const hasHeavy = sessions.some((s) => s.inolDaily >= 0.9);
  if (!hasHeavy && residual >= 0.9 - 1e-9) return 'build_heavy_first';
  if (residual >= 0.5 - 1e-9) return 'add_medium_or_light';
  return 'add_light_filler';
}

export interface NextSetInolPreview {
  addedInol: number;
  projectedTotalInol: number;
  projectedPmlBand: InolPmlBand;
  projectedHristovBand: InolHristovBand;
  intensityPct: number | null;
}

/** Projects the session INOL & PML band if the user performs 1 more set at the given parameters. */
export function previewNextSetInol(
  currentSets: readonly SetInolResult[],
  nextSet: SetInolResult,
  style: InolScaleStyle = 'evo2026',
): NextSetInolPreview {
  const projected = summarizeSessionInol([...currentSets, nextSet], style);
  return {
    addedInol: nextSet.counted ? nextSet.inol : 0,
    projectedTotalInol: projected.totalInol,
    projectedPmlBand: projected.pmlBand,
    projectedHristovBand: projected.hristovBand,
    intensityPct: nextSet.intensityPct,
  };
}

export const PML_REFERENCE_TABLE: {
  intensity: string;
  light: string;
  medium: string;
  heavy: string;
  noteKey: 'tol50' | 'tol70' | 'tol90';
}[] = [
  { intensity: '50–70%', light: '0.3–0.5', medium: '0.5–0.8', heavy: '0.9–2.0+', noteKey: 'tol50' },
  { intensity: '70–90%', light: '0.3–0.5 (Evo 0.3–0.4)', medium: '0.5–0.8 (Evo 0.5–0.7)', heavy: '0.9–1.2+', noteKey: 'tol70' },
  { intensity: '90–100%', light: '0.3–0.4', medium: '0.5–0.7', heavy: '0.9–1.2', noteKey: 'tol90' },
];

export const PHASE_CAP_TABLE: {
  phase: InolPhase;
  intensity: string;
  cap: string;
  evoCap: string;
}[] = [
  { phase: 'accumulation', intensity: '50–70% (<80%)', cap: '2.0–3.0', evoCap: '~2.4' },
  { phase: 'intensification', intensity: '70–85% (≥80%)', cap: '1.5–2.0', evoCap: '~2.0' },
  { phase: 'peaking', intensity: '85–100%', cap: '1.5–2.0', evoCap: '1.5–2.0 (4.0 shock)' },
];
