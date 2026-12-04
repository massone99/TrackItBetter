import { isometricPrilepin, type IsometricPrilepinPrescription } from './og2Frameworks';
import { estimateOneRepMax } from './e1rm';
import { calculateEffectiveLoad } from './load';
import type { MovementGroupId } from '../features/exercises/movementCatalog';

export interface PerfSetInput {
  workoutId: string;
  startedAtMs: number;
  exerciseId: string;
  exerciseName: string;
  metric: string;
  category: string;
  movementGroup: string | null;
  movementTags: readonly string[];
  setIndex: number;
  kind: 'working' | 'warmup';
  reps: number | null;
  durationSec: number | null;
  addedLoadKg: number | null;
  assistKg: number | null;
  rpe: number | null;
  rir: number | null;
  formRating: number | null;
  romRating: number | null;
  restSec: number | null;
  side: string | null;
  pairId: string | null;
}

export interface ExerciseSessionSummary {
  workoutId: string;
  startedAtMs: number;
  exerciseId: string;
  exerciseName: string;
  metric: string;
  movementGroup: string | null;
  sets: readonly PerfSetInput[];
}

export interface PrilepinTarget {
  exerciseId: string;
  exerciseName: string;
  prescription: IsometricPrilepinPrescription;
}

export interface TendonGuardrailSummary {
  straightArmSets7d: number;
  straightArmSetsPrev7d: number;
  straightArmSessions7d: number;
  bentArmSets7d: number;
  bentArmSetsPrev7d: number;
  straightArmSpikePct: number | null;
  bentArmSpikePct: number | null;
  status: 'safe' | 'caution' | 'spike';
  warnings: ('straight_arm_spike' | 'straight_arm_frequency' | 'bent_arm_spike')[];
}

export interface StructuralBalanceMatrix {
  horizontalPush: number;
  horizontalPull: number;
  verticalPush: number;
  verticalPull: number;
  horizontalRatio: number | null;
  verticalRatio: number | null;
  imbalances: ('horizontal_push_dominant' | 'horizontal_pull_dominant' | 'vertical_push_dominant' | 'vertical_pull_dominant')[];
}

export interface ProgressionCoachHint {
  exerciseId: string;
  exerciseName: string;
  method: 'rep_addition' | 'hold_addition' | 'load_linear' | 'set_addition';
  lastSummary: string;
  nextTarget: string;
  confidence: 'ready' | 'repeat';
}

export interface EffectiveSetsGroup {
  group: MovementGroupId | 'other';
  hardSets7d: number;
  totalSets7d: number;
  avgRpe: number | null;
  zone: 'low' | 'optimal' | 'high';
}

export interface RpeNormalizedSummary {
  exerciseId: string;
  exerciseName: string;
  latestOutputPerRpe: number | null;
  deltaPct: number | null;
  formGatedBest: number | null;
  unfilteredBest: number | null;
  metric: string;
}

export interface AcwrGroupResult {
  group: MovementGroupId | 'other';
  acute7d: number;
  chronicWeekly28d: number;
  ratio: number | null;
  zone: 'under' | 'sweet_spot' | 'caution' | 'spike' | 'insufficient';
}

export interface RelativeStrengthEntry {
  exerciseId: string;
  exerciseName: string;
  bodyweightKg: number;
  bestNetLoadKg: number;
  bestE1rmKg: number;
  ratioToBw: number;
}

export interface PlateauDiagnosis {
  exerciseId: string;
  exerciseName: string;
  stalledSessions: number;
  limiter: 'rpe_ceiling' | 'rest_compression' | 'form_bottleneck' | 'stagnation';
  avgRpe: number | null;
  avgRestSec: number | null;
  avgForm: number | null;
}

export interface SkillDropoffSummary {
  exerciseId: string;
  exerciseName: string;
  dropoffSetIndex: number | null;
  sets: { setIndex: number; avgHoldSec: number; avgForm: number | null; sampleCount: number }[];
}

export interface UnilateralAsymmetrySummary {
  exerciseId: string;
  exerciseName: string;
  leftAvg: number;
  rightAvg: number;
  gapPct: number;
  strongerSide: 'L' | 'R' | 'even';
  flagged: boolean;
  pairsCount: number;
}

export interface WorkoutReadinessInput {
  workoutId: string;
  startedAtMs: number;
  sleep: number | null;
  energy: number | null;
  soreness: number | null;
  sessionRpe: number | null;
}

export type ReadinessMetric = 'sleep' | 'energy' | 'soreness';

export interface ReadinessCorrelation {
  metric: ReadinessMetric;
  sampleCount: number;
  outputR: number | null;
  rpeR: number | null;
  formR: number | null;
  highOutputDeltaPct: number | null;
  strength: 'strong_positive' | 'moderate_positive' | 'neutral' | 'moderate_negative' | 'strong_negative' | 'insufficient';
}

const DAY_MS = 24 * 60 * 60 * 1000;
const STRAIGHT_ARM_PATTERNS = /planche|lever|iron cross|cross|maltese|victorian|manna|l-sit|v-sit|handstand|skin the cat|support hold|ring support/i;

export function isStraightArmExercise(exerciseName: string, movementTags: readonly string[]): boolean {
  if (movementTags.some((tag) => /straight[- ]arm/i.test(tag))) return true;
  return STRAIGHT_ARM_PATTERNS.test(exerciseName);
}

export function isStimulatingSet(set: Pick<PerfSetInput, 'kind' | 'rpe' | 'rir'>): boolean {
  if (set.kind !== 'working') return false;
  if (set.rpe !== null) return set.rpe >= 7;
  if (set.rir !== null) return set.rir <= 3;
  return true;
}

function isTimed(metric: string): boolean {
  return metric === 'time' || metric === 'time_load';
}

function setScore(set: PerfSetInput, bodyweightKg = 70): number {
  const net = calculateEffectiveLoad(bodyweightKg, 1, (set.addedLoadKg ?? 0) - (set.assistKg ?? 0));
  if (isTimed(set.metric)) {
    return (set.durationSec ?? 0) * Math.max(0.25, net / Math.max(1, bodyweightKg));
  }
  const reps = set.reps ?? 0;
  if (reps <= 0 || net <= 0) return 0;
  return estimateOneRepMax(net, reps);
}

/** 1. OG2 Isometric Prilepin's Chart targets for timed exercises with a max hold PR. */
export function computeIsometricPrilepinTargets(
  sets: readonly PerfSetInput[],
): PrilepinTarget[] {
  const maxByExercise = new Map<string, { name: string; maxHold: number }>();
  for (const s of sets) {
    if (s.kind !== 'working' || !isTimed(s.metric) || !s.durationSec || s.durationSec <= 0) continue;
    if (s.category === 'mobility') continue;
    const prev = maxByExercise.get(s.exerciseId);
    if (!prev || s.durationSec > prev.maxHold) {
      maxByExercise.set(s.exerciseId, { name: s.exerciseName, maxHold: s.durationSec });
    }
  }
  const results: PrilepinTarget[] = [];
  for (const [exerciseId, info] of maxByExercise.entries()) {
    const prescription = isometricPrilepin(info.maxHold);
    if (prescription) results.push({ exerciseId, exerciseName: info.name, prescription });
  }
  return results.sort((a, b) => b.prescription.maxHoldSec - a.prescription.maxHoldSec);
}

/** 2. Straight-arm vs bent-arm tendon guardrails (7d vs prev 7d volume & frequency). */
export function computeTendonGuardrails(
  sets: readonly PerfSetInput[],
  nowMs = Date.now(),
): TendonGuardrailSummary {
  const start7d = nowMs - 7 * DAY_MS;
  const start14d = nowMs - 14 * DAY_MS;
  let straightArmSets7d = 0;
  let straightArmSetsPrev7d = 0;
  let bentArmSets7d = 0;
  let bentArmSetsPrev7d = 0;
  const straightSessions = new Set<string>();

  for (const s of sets) {
    if (s.kind !== 'working' || s.startedAtMs < start14d || s.startedAtMs > nowMs) continue;
    const sa = isStraightArmExercise(s.exerciseName, s.movementTags);
    const inRecent = s.startedAtMs >= start7d;
    if (sa) {
      if (inRecent) {
        straightArmSets7d += 1;
        straightSessions.add(s.workoutId);
      } else {
        straightArmSetsPrev7d += 1;
      }
    } else if (inRecent) {
      bentArmSets7d += 1;
    } else {
      bentArmSetsPrev7d += 1;
    }
  }

  const straightArmSpikePct = straightArmSetsPrev7d >= 3
    ? Math.round(((straightArmSets7d - straightArmSetsPrev7d) / straightArmSetsPrev7d) * 100)
    : null;
  const bentArmSpikePct = bentArmSetsPrev7d >= 4
    ? Math.round(((bentArmSets7d - bentArmSetsPrev7d) / bentArmSetsPrev7d) * 100)
    : null;

  const warnings: TendonGuardrailSummary['warnings'] = [];
  if (straightArmSpikePct !== null && straightArmSpikePct > 25) warnings.push('straight_arm_spike');
  if (straightSessions.size > 3) warnings.push('straight_arm_frequency');
  if (bentArmSpikePct !== null && bentArmSpikePct > 25) warnings.push('bent_arm_spike');

  const status: TendonGuardrailSummary['status'] =
    warnings.includes('straight_arm_spike') || warnings.includes('straight_arm_frequency')
      ? 'spike'
      : warnings.length > 0
        ? 'caution'
        : 'safe';

  return {
    straightArmSets7d,
    straightArmSetsPrev7d,
    straightArmSessions7d: straightSessions.size,
    bentArmSets7d,
    bentArmSetsPrev7d,
    straightArmSpikePct,
    bentArmSpikePct,
    status,
    warnings,
  };
}

/** 3. OG2 4-quadrant structural balance matrix (Horizontal Push/Pull & Vertical Push/Pull). */
export function computeStructuralBalance(
  sets: readonly PerfSetInput[],
  nowMs = Date.now(),
): StructuralBalanceMatrix {
  const start7d = nowMs - 7 * DAY_MS;
  let horizontalPush = 0;
  let horizontalPull = 0;
  let verticalPush = 0;
  let verticalPull = 0;

  for (const s of sets) {
    if (s.startedAtMs < start7d || s.startedAtMs > nowMs || !isStimulatingSet(s)) continue;
    if (s.movementGroup === 'horizontal-push') horizontalPush += 1;
    else if (s.movementGroup === 'horizontal-pull') horizontalPull += 1;
    else if (s.movementGroup === 'vertical-push') verticalPush += 1;
    else if (s.movementGroup === 'vertical-pull') verticalPull += 1;
  }

  const horizontalRatio = horizontalPull > 0 ? Number((horizontalPush / horizontalPull).toFixed(2)) : null;
  const verticalRatio = verticalPull > 0 ? Number((verticalPush / verticalPull).toFixed(2)) : null;

  const imbalances: StructuralBalanceMatrix['imbalances'] = [];
  if (horizontalPush + horizontalPull >= 4) {
    if (horizontalPull === 0 || (horizontalRatio !== null && horizontalRatio > 1.4)) imbalances.push('horizontal_push_dominant');
    else if (horizontalPush === 0 || (horizontalRatio !== null && horizontalRatio < 0.7)) imbalances.push('horizontal_pull_dominant');
  }
  if (verticalPush + verticalPull >= 4) {
    if (verticalPull === 0 || (verticalRatio !== null && verticalRatio > 1.4)) imbalances.push('vertical_push_dominant');
    else if (verticalPush === 0 || (verticalRatio !== null && verticalRatio < 0.7)) imbalances.push('vertical_pull_dominant');
  }

  return { horizontalPush, horizontalPull, verticalPush, verticalPull, horizontalRatio, verticalRatio, imbalances };
}

/** 4. OG2 Progression Method Coach: suggests exact next-session target from recent sets. */
export function computeProgressionCoach(
  sessions: readonly ExerciseSessionSummary[],
): ProgressionCoachHint[] {
  const byExercise = new Map<string, ExerciseSessionSummary[]>();
  for (const sess of sessions) {
    const list = byExercise.get(sess.exerciseId) ?? [];
    list.push(sess);
    byExercise.set(sess.exerciseId, list);
  }

  const hints: ProgressionCoachHint[] = [];
  for (const [exerciseId, list] of byExercise.entries()) {
    const sorted = [...list].sort((a, b) => b.startedAtMs - a.startedAtMs);
    const latest = sorted[0];
    const working = latest.sets.filter((s) => s.kind === 'working');
    if (working.length === 0) continue;

    const avgRpe = averageNullable(working.map((s) => s.rpe));
    const avgForm = averageNullable(working.map((s) => s.formRating));
    const ready = (avgRpe === null || avgRpe <= 8.5) && (avgForm === null || avgForm >= 3.5);

    if (isTimed(latest.metric)) {
      const holds = working.map((s) => s.durationSec ?? 0);
      const best = Math.max(...holds);
      const lastSummary = `${working.length}×${best}s`;
      const nextHold = ready ? best + (best >= 15 ? 2 : 1) : best;
      hints.push({
        exerciseId,
        exerciseName: latest.exerciseName,
        method: 'hold_addition',
        lastSummary,
        nextTarget: ready ? `${working.length}×${nextHold}s` : `${lastSummary} (repeat)`,
        confidence: ready ? 'ready' : 'repeat',
      });
      continue;
    }

    const repsList = working.map((s) => s.reps ?? 0);
    const loads = working.map((s) => (s.addedLoadKg ?? 0) - (s.assistKg ?? 0));
    const maxLoad = Math.max(...loads);
    const minReps = Math.min(...repsList);
    const maxReps = Math.max(...repsList);
    const loadLabel = maxLoad !== 0 ? ` @ ${maxLoad > 0 ? `+${maxLoad}` : maxLoad}kg` : '';
    const lastSummary = `${working.length}×${minReps === maxReps ? minReps : `${minReps}-${maxReps}`}${loadLabel}`;

    if (maxLoad > 0 && minReps >= 8 && ready) {
      hints.push({
        exerciseId,
        exerciseName: latest.exerciseName,
        method: 'load_linear',
        lastSummary,
        nextTarget: `${working.length}×${minReps} @ +${Number((maxLoad + 2.5).toFixed(1))}kg`,
        confidence: 'ready',
      });
    } else if (working.length < 3 && minReps >= 6 && ready) {
      hints.push({
        exerciseId,
        exerciseName: latest.exerciseName,
        method: 'set_addition',
        lastSummary,
        nextTarget: `${working.length + 1}×${minReps}${loadLabel}`,
        confidence: 'ready',
      });
    } else {
      const bumped = [...repsList];
      if (ready && bumped.length > 0) {
        const lowestIdx = bumped.indexOf(Math.min(...bumped));
        bumped[lowestIdx] += 1;
      }
      hints.push({
        exerciseId,
        exerciseName: latest.exerciseName,
        method: 'rep_addition',
        lastSummary,
        nextTarget: ready ? `${bumped.join('/')} reps${loadLabel}` : `${lastSummary} (repeat)`,
        confidence: ready ? 'ready' : 'repeat',
      });
    }
  }
  return hints.slice(0, 12);
}

/** 5. Effective / Hard Sets (RPE >= 7 or RIR <= 3) per movement group in the last 7 days. */
export function computeEffectiveSets(
  sets: readonly PerfSetInput[],
  nowMs = Date.now(),
): EffectiveSetsGroup[] {
  const start7d = nowMs - 7 * DAY_MS;
  const map = new Map<MovementGroupId | 'other', { hard: number; total: number; rpes: number[] }>();

  for (const s of sets) {
    if (s.kind !== 'working' || s.startedAtMs < start7d || s.startedAtMs > nowMs) continue;
    const group = (s.movementGroup as MovementGroupId | null) ?? 'other';
    const entry = map.get(group) ?? { hard: 0, total: 0, rpes: [] };
    entry.total += 1;
    if (isStimulatingSet(s)) entry.hard += 1;
    if (s.rpe !== null) entry.rpes.push(s.rpe);
    map.set(group, entry);
  }

  return [...map.entries()]
    .map(([group, data]) => {
      const zone: EffectiveSetsGroup['zone'] =
        data.hard < 6 ? 'low' : data.hard <= 16 ? 'optimal' : 'high';
      return {
        group,
        hardSets7d: data.hard,
        totalSets7d: data.total,
        avgRpe: averageNullable(data.rpes),
        zone,
      };
    })
    .sort((a, b) => b.hardSets7d - a.hardSets7d);
}

/** 6. RPE-Normalized Strength Index & Form-Gated Bests (Form >= 4/5). */
export function computeRpeNormalizedIndex(
  sessions: readonly ExerciseSessionSummary[],
  bodyweightKg = 70,
): RpeNormalizedSummary[] {
  const byExercise = new Map<string, ExerciseSessionSummary[]>();
  for (const s of sessions) {
    const list = byExercise.get(s.exerciseId) ?? [];
    list.push(s);
    byExercise.set(s.exerciseId, list);
  }

  const out: RpeNormalizedSummary[] = [];
  for (const [exerciseId, list] of byExercise.entries()) {
    const sorted = [...list].sort((a, b) => a.startedAtMs - b.startedAtMs);
    let formGatedBest: number | null = null;
    let unfilteredBest: number | null = null;
    const sessionRatios: number[] = [];

    for (const sess of sorted) {
      let bestRatio: number | null = null;
      for (const s of sess.sets) {
        if (s.kind !== 'working') continue;
        const score = setScore(s, bodyweightKg);
        if (score <= 0) continue;
        if (unfilteredBest === null || score > unfilteredBest) unfilteredBest = score;
        if (s.formRating !== null && s.formRating >= 4) {
          if (formGatedBest === null || score > formGatedBest) formGatedBest = score;
        }
        if (s.rpe !== null && s.rpe > 0) {
          const ratio = score / s.rpe;
          if (bestRatio === null || ratio > bestRatio) bestRatio = ratio;
        }
      }
      if (bestRatio !== null) sessionRatios.push(bestRatio);
    }

    const latestOutputPerRpe = sessionRatios.length > 0 ? Number(sessionRatios[sessionRatios.length - 1].toFixed(2)) : null;
    const prevOutputPerRpe = sessionRatios.length > 1 ? sessionRatios[sessionRatios.length - 2] : null;
    const deltaPct = latestOutputPerRpe !== null && prevOutputPerRpe !== null && prevOutputPerRpe > 0
      ? Math.round(((latestOutputPerRpe - prevOutputPerRpe) / prevOutputPerRpe) * 100)
      : null;

    if (unfilteredBest !== null) {
      out.push({
        exerciseId,
        exerciseName: sorted[sorted.length - 1].exerciseName,
        latestOutputPerRpe,
        deltaPct,
        formGatedBest: formGatedBest !== null ? Number(formGatedBest.toFixed(1)) : null,
        unfilteredBest: Number(unfilteredBest.toFixed(1)),
        metric: sorted[sorted.length - 1].metric,
      });
    }
  }
  return out.slice(0, 12);
}

/** 7. Acute:Chronic Workload Ratio (7d vs 28d rolling weekly average) by movement group. */
export function computeAcwr(
  sets: readonly PerfSetInput[],
  nowMs = Date.now(),
): AcwrGroupResult[] {
  const start7d = nowMs - 7 * DAY_MS;
  const start28d = nowMs - 28 * DAY_MS;
  const map = new Map<MovementGroupId | 'other', { acute: number; chronic: number }>();

  for (const s of sets) {
    if (s.kind !== 'working' || s.startedAtMs < start28d || s.startedAtMs > nowMs) continue;
    const group = (s.movementGroup as MovementGroupId | null) ?? 'other';
    const entry = map.get(group) ?? { acute: 0, chronic: 0 };
    entry.chronic += 1;
    if (s.startedAtMs >= start7d) entry.acute += 1;
    map.set(group, entry);
  }

  return [...map.entries()]
    .map(([group, data]) => {
      const chronicWeekly28d = Number((data.chronic / 4).toFixed(1));
      if (chronicWeekly28d < 1) {
        return { group, acute7d: data.acute, chronicWeekly28d, ratio: null, zone: 'insufficient' as const };
      }
      const ratio = Number((data.acute / chronicWeekly28d).toFixed(2));
      const zone: AcwrGroupResult['zone'] =
        ratio < 0.8 ? 'under' : ratio <= 1.3 ? 'sweet_spot' : ratio <= 1.5 ? 'caution' : 'spike';
      return { group, acute7d: data.acute, chronicWeekly28d, ratio, zone };
    })
    .sort((a, b) => b.acute7d - a.acute7d);
}

/** 8. Relative Strength (Net Load + e1RM relative to logged bodyweight). */
export function computeRelativeStrength(
  sessions: readonly ExerciseSessionSummary[],
  bodyweightKg: number | null,
): RelativeStrengthEntry[] {
  if (bodyweightKg === null || bodyweightKg <= 0) return [];
  const bestByEx = new Map<string, RelativeStrengthEntry>();

  for (const sess of sessions) {
    if (isTimed(sess.metric)) continue;
    for (const s of sess.sets) {
      if (s.kind !== 'working' || !s.reps || s.reps <= 0) continue;
      const net = calculateEffectiveLoad(bodyweightKg, 1, (s.addedLoadKg ?? 0) - (s.assistKg ?? 0));
      if (net <= 0) continue;
      const e1rm = estimateOneRepMax(net, s.reps);
      const ratio = Number((e1rm / bodyweightKg).toFixed(2));
      const prev = bestByEx.get(sess.exerciseId);
      if (!prev || e1rm > prev.bestE1rmKg) {
        bestByEx.set(sess.exerciseId, {
          exerciseId: sess.exerciseId,
          exerciseName: sess.exerciseName,
          bodyweightKg,
          bestNetLoadKg: Number(net.toFixed(1)),
          bestE1rmKg: Number(e1rm.toFixed(1)),
          ratioToBw: ratio,
        });
      }
    }
  }

  return [...bestByEx.values()].sort((a, b) => b.ratioToBw - a.ratioToBw).slice(0, 12);
}

/** 9. Automatic Plateau & Bottleneck Detector (3+ recent sessions without improvement). */
export function detectPlateaus(
  sessions: readonly ExerciseSessionSummary[],
  bodyweightKg = 70,
): PlateauDiagnosis[] {
  const byExercise = new Map<string, ExerciseSessionSummary[]>();
  for (const sess of sessions) {
    const list = byExercise.get(sess.exerciseId) ?? [];
    list.push(sess);
    byExercise.set(sess.exerciseId, list);
  }

  const plateaus: PlateauDiagnosis[] = [];
  for (const [exerciseId, list] of byExercise.entries()) {
    const sorted = [...list].sort((a, b) => a.startedAtMs - b.startedAtMs);
    if (sorted.length < 3) continue;
    const recent = sorted.slice(-3);
    const bestScores = recent.map((sess) => {
      const working = sess.sets.filter((s) => s.kind === 'working');
      return working.length > 0 ? Math.max(...working.map((s) => setScore(s, bodyweightKg))) : 0;
    });
    const [s0, s1, s2] = bestScores;
    if (s0 <= 0 || s2 > s0 * 1.01 || s1 > s0 * 1.01) continue;

    const recentSets = recent.flatMap((sess) => sess.sets.filter((s) => s.kind === 'working'));
    const avgRpe = averageNullable(recentSets.map((s) => s.rpe));
    const avgRestSec = averageNullable(recentSets.map((s) => s.restSec));
    const avgForm = averageNullable(recentSets.map((s) => s.formRating));

    let limiter: PlateauDiagnosis['limiter'] = 'stagnation';
    if (avgRpe !== null && avgRpe >= 9.2) limiter = 'rpe_ceiling';
    else if (avgForm !== null && avgForm < 3.8) limiter = 'form_bottleneck';
    else if (avgRestSec !== null && avgRestSec < 120) limiter = 'rest_compression';

    plateaus.push({
      exerciseId,
      exerciseName: recent[recent.length - 1].exerciseName,
      stalledSessions: recent.length,
      limiter,
      avgRpe,
      avgRestSec,
      avgForm,
    });
  }
  return plateaus;
}

/** 10. Skill Freshness / Drop-off Curve across set index (1..N) for timed/skill holds. */
export function computeSkillDropoff(
  sessions: readonly ExerciseSessionSummary[],
): SkillDropoffSummary[] {
  const byExercise = new Map<string, Map<number, { holds: number[]; forms: number[]; name: string }>>();

  for (const sess of sessions) {
    if (!isTimed(sess.metric)) continue;
    const working = sess.sets.filter((s) => s.kind === 'working' && s.durationSec && s.durationSec > 0);
    if (working.length < 2) continue;
    const indexMap = byExercise.get(sess.exerciseId) ?? new Map<number, { holds: number[]; forms: number[]; name: string }>();
    working.forEach((s, idx) => {
      const slot = idx + 1;
      const bucket = indexMap.get(slot) ?? { holds: [], forms: [], name: sess.exerciseName };
      bucket.holds.push(s.durationSec ?? 0);
      if (s.formRating !== null) bucket.forms.push(s.formRating);
      indexMap.set(slot, bucket);
    });
    byExercise.set(sess.exerciseId, indexMap);
  }

  const results: SkillDropoffSummary[] = [];
  for (const [exerciseId, indexMap] of byExercise.entries()) {
    const sets = [...indexMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([setIndex, data]) => ({
        setIndex,
        avgHoldSec: Math.round(data.holds.reduce((sum, v) => sum + v, 0) / data.holds.length),
        avgForm: averageNullable(data.forms),
        sampleCount: data.holds.length,
      }));
    if (sets.length < 2) continue;
    const first = sets[0];
    let dropoffSetIndex: number | null = null;
    for (let i = 1; i < sets.length; i += 1) {
      const holdDrop = first.avgHoldSec > 0 && sets[i].avgHoldSec < first.avgHoldSec * 0.85;
      const formDrop = first.avgForm !== null && sets[i].avgForm !== null && sets[i].avgForm! <= first.avgForm - 0.8;
      if (holdDrop || formDrop) {
        dropoffSetIndex = sets[i].setIndex;
        break;
      }
    }
    const name = [...indexMap.values()][0].name;
    results.push({ exerciseId, exerciseName: name, dropoffSetIndex, sets });
  }
  return results.slice(0, 8);
}

/** 11. Unilateral L/R Asymmetry Trend across paired sets. */
export function computeUnilateralAsymmetry(
  sets: readonly PerfSetInput[],
): UnilateralAsymmetrySummary[] {
  const byPair = new Map<string, { exerciseId: string; name: string; left?: number; right?: number }>();
  for (const s of sets) {
    if (s.kind !== 'working' || !s.pairId || (s.side !== 'left' && s.side !== 'right')) continue;
    const val = isTimed(s.metric) ? (s.durationSec ?? 0) : (s.reps ?? 0);
    if (val <= 0) continue;
    const pair = byPair.get(s.pairId) ?? { exerciseId: s.exerciseId, name: s.exerciseName };
    if (s.side === 'left') pair.left = val;
    else pair.right = val;
    byPair.set(s.pairId, pair);
  }

  const byExercise = new Map<string, { name: string; lefts: number[]; rights: number[] }>();
  for (const pair of byPair.values()) {
    if (pair.left === undefined || pair.right === undefined) continue;
    const entry = byExercise.get(pair.exerciseId) ?? { name: pair.name, lefts: [], rights: [] };
    entry.lefts.push(pair.left);
    entry.rights.push(pair.right);
    byExercise.set(pair.exerciseId, entry);
  }

  const results: UnilateralAsymmetrySummary[] = [];
  for (const [exerciseId, data] of byExercise.entries()) {
    const leftAvg = Number((data.lefts.reduce((a, b) => a + b, 0) / data.lefts.length).toFixed(1));
    const rightAvg = Number((data.rights.reduce((a, b) => a + b, 0) / data.rights.length).toFixed(1));
    const maxSide = Math.max(leftAvg, rightAvg);
    const gapPct = maxSide > 0 ? Math.round((Math.abs(leftAvg - rightAvg) / maxSide) * 100) : 0;
    const strongerSide: UnilateralAsymmetrySummary['strongerSide'] =
      gapPct < 3 ? 'even' : leftAvg > rightAvg ? 'L' : 'R';
    results.push({
      exerciseId,
      exerciseName: data.name,
      leftAvg,
      rightAvg,
      gapPct,
      strongerSide,
      flagged: gapPct > 10,
      pairsCount: data.lefts.length,
    });
  }
  return results.sort((a, b) => b.gapPct - a.gapPct);
}

function averageNullable(values: readonly (number | null)[]): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return Number((valid.reduce((sum, v) => sum + v, 0) / valid.length).toFixed(1));
}

function pearsonR(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  if (den === 0) return null;
  return Number((num / den).toFixed(2));
}

function classifyCorrelation(r: number | null, sampleCount: number): ReadinessCorrelation['strength'] {
  if (sampleCount < 3 || r === null) return 'insufficient';
  if (r >= 0.5) return 'strong_positive';
  if (r >= 0.25) return 'moderate_positive';
  if (r <= -0.5) return 'strong_negative';
  if (r <= -0.25) return 'moderate_negative';
  return 'neutral';
}

/** 12. Correlates pre-workout readiness (sleep, energy, soreness) with workout output, RPE, and form. */
export function computeReadinessCorrelations(
  workouts: readonly WorkoutReadinessInput[],
  sets: readonly PerfSetInput[],
  bodyweightKg = 70,
): ReadinessCorrelation[] {
  const byWorkout = new Map<string, { outputs: number[]; rpes: number[]; forms: number[] }>();
  for (const s of sets) {
    if (s.kind !== 'working') continue;
    const bucket = byWorkout.get(s.workoutId) ?? { outputs: [], rpes: [], forms: [] };
    const score = setScore(s, bodyweightKg);
    if (score > 0) bucket.outputs.push(score);
    if (s.rpe !== null) bucket.rpes.push(s.rpe);
    if (s.formRating !== null) bucket.forms.push(s.formRating);
    byWorkout.set(s.workoutId, bucket);
  }

  const metrics: ReadinessMetric[] = ['sleep', 'energy', 'soreness'];
  return metrics.map((metric) => {
    const outputPairs: { x: number; y: number }[] = [];
    const rpePairs: { x: number; y: number }[] = [];
    const formPairs: { x: number; y: number }[] = [];

    for (const w of workouts) {
      const rating = w[metric];
      if (rating === null || !Number.isFinite(rating)) continue;
      const perf = byWorkout.get(w.workoutId);
      if (!perf) continue;
      const avgOut = averageNullable(perf.outputs);
      if (avgOut !== null) outputPairs.push({ x: rating, y: avgOut });
      const avgRpe = averageNullable(perf.rpes) ?? w.sessionRpe;
      if (avgRpe !== null) rpePairs.push({ x: rating, y: avgRpe });
      const avgForm = averageNullable(perf.forms);
      if (avgForm !== null) formPairs.push({ x: rating, y: avgForm });
    }

    const outputR = pearsonR(outputPairs.map((p) => p.x), outputPairs.map((p) => p.y));
    const rpeR = pearsonR(rpePairs.map((p) => p.x), rpePairs.map((p) => p.y));
    const formR = pearsonR(formPairs.map((p) => p.x), formPairs.map((p) => p.y));

    const high = outputPairs.filter((p) => p.x >= 4).map((p) => p.y);
    let low = outputPairs.filter((p) => p.x <= 2).map((p) => p.y);
    if (low.length === 0) low = outputPairs.filter((p) => p.x <= 3).map((p) => p.y);
    const highAvg = averageNullable(high);
    const lowAvg = averageNullable(low);
    const highOutputDeltaPct = highAvg !== null && lowAvg !== null && lowAvg > 0
      ? Math.round(((highAvg - lowAvg) / lowAvg) * 100)
      : null;

    const sampleCount = outputPairs.length;
    return {
      metric,
      sampleCount,
      outputR,
      rpeR,
      formR,
      highOutputDeltaPct,
      strength: classifyCorrelation(outputR, sampleCount),
    };
  });
}
