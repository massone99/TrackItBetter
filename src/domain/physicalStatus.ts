export type RegionKey = 'shoulders' | 'elbows' | 'wrists' | 'back' | 'legs';
export type RegionSeverity = 0 | 1 | 2 | 3;
export type RegionalSoreness = Partial<Record<RegionKey, RegionSeverity>>;

export const REGION_KEYS: readonly RegionKey[] = ['shoulders', 'elbows', 'wrists', 'back', 'legs'];

export type MovementGroupKey = 'push' | 'pull' | 'legs' | 'core';
export const MOVEMENT_GROUP_KEYS: readonly MovementGroupKey[] = ['push', 'pull', 'legs', 'core'];

export type PhysicalStatusFactorId =
  | 'hrvMs'
  | 'restingHr'
  | 'perfValue'
  | 'sleepHours'
  | 'sleepQuality'
  | 'energy'
  | 'soreness'
  | 'stress'
  | 'regionalSoreness'
  | 'postWorkoutWindow'
  | 'workload';

export const PHYSICAL_STATUS_FACTOR_IDS: readonly PhysicalStatusFactorId[] = [
  'hrvMs',
  'restingHr',
  'perfValue',
  'sleepHours',
  'sleepQuality',
  'energy',
  'soreness',
  'stress',
  'regionalSoreness',
  'postWorkoutWindow',
  'workload',
];

export interface PhysicalStatusConfig {
  readyThreshold: number;
  cautionThreshold: number;
  sleepTargetHours: number;
  baseRecoveryHours: number;
  groupRecoveryPerLoad: number;
  acwrHighThreshold: number;
  acwrOverloadThreshold: number;
  capOnSevereRegional: boolean;
  weights: Record<PhysicalStatusFactorId, number>;
}

export const DEFAULT_PHYSICAL_STATUS_CONFIG: PhysicalStatusConfig = {
  readyThreshold: 75,
  cautionThreshold: 50,
  sleepTargetHours: 7.5,
  baseRecoveryHours: 24,
  groupRecoveryPerLoad: 2.5,
  acwrHighThreshold: 1.3,
  acwrOverloadThreshold: 1.5,
  capOnSevereRegional: true,
  weights: {
    hrvMs: 20,
    restingHr: 15,
    perfValue: 10,
    sleepHours: 12,
    sleepQuality: 10,
    energy: 12,
    soreness: 12,
    stress: 8,
    regionalSoreness: 8,
    postWorkoutWindow: 13,
    workload: 10,
  },
};

export type RecoveryVerdict = 'ready' | 'caution' | 'fatigued' | 'insufficient';

export interface PhysicalStatusEntry {
  id: string;
  dateKey: string;
  recordedAt: Date;
  sleepHours: number | null;
  sleepQuality: number | null;
  energy: number | null;
  stress: number | null;
  soreness: number | null;
  restingHr: number | null;
  hrvMs: number | null;
  perfValue: number | null;
  regionalSoreness: RegionalSoreness;
  note: string | null;
}

export interface StatusWorkoutSet {
  workoutId: string;
  workoutStartedAt: Date;
  workoutEndedAt: Date;
  rpe: number | null;
  category: string;
  extraCategories: readonly string[];
  movementGroup: string | null;
  block?: string | null;
}

export function isMobilityStatusSet(
  set: Pick<StatusWorkoutSet, 'category' | 'extraCategories' | 'block'>,
): boolean {
  return (
    set.category === 'mobility' ||
    set.extraCategories.includes('mobility') ||
    set.block === 'mobility'
  );
}

export interface MobilityComparison {
  sets7d: number;
  setsPrev7d: number;
  sessions7d: number;
  sessionsPrev7d: number;
  weeklyAvg28d: number;
  deltaSetsVsPrev7d: number;
  ratioVs28dAvg: number | null;
  hoursSinceLast: number | null;
  status: 'up' | 'steady' | 'down' | 'none';
}

export interface RecoveryFactor {
  id: PhysicalStatusFactorId;
  labelKey: string;
  valueText: string;
  baselineText?: string;
  deltaText?: string;
  score: number;
  weight: number;
  normalizedWeight: number;
  impact: 'positive' | 'neutral' | 'warning' | 'negative';
  reasonKey: string;
  reasonParams?: Record<string, string | number>;
}

export interface GroupRecovery {
  group: MovementGroupKey;
  status: 'recovered' | 'recovering' | 'fatigued' | 'untrained';
  percent: number;
  hoursSinceLast: number | null;
  setsLast72h: number;
}

export interface WorkloadBalance {
  acute7d: number;
  chronic28dWeeklyAvg: number;
  acwr: number | null;
  status: 'undertraining' | 'optimal' | 'high' | 'overload' | 'insufficient';
}

export interface PersonalBaselines {
  restingHr: number | null;
  hrvMs: number | null;
  perfValue: number | null;
  sleepHours: number | null;
}

export interface PhysicalStatusAnalysis {
  verdict: RecoveryVerdict;
  score: number | null;
  confidence: 'high' | 'medium' | 'low';
  factors: RecoveryFactor[];
  groupRecovery: GroupRecovery[];
  workload: WorkloadBalance;
  mobility: MobilityComparison;
  hoursSinceLastWorkout: number | null;
  lastWorkoutLoad: number | null;
  baselines: PersonalBaselines;
  todayEntry: PhysicalStatusEntry | null;
  config: PhysicalStatusConfig;
}

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Clamp and sanitize user-tunable physical status settings. */
export function normalizePhysicalStatusConfig(
  raw?: Partial<PhysicalStatusConfig> | null,
): PhysicalStatusConfig {
  const readyThreshold = Math.round(
    clamp(
      typeof raw?.readyThreshold === 'number' && Number.isFinite(raw.readyThreshold)
        ? raw.readyThreshold
        : DEFAULT_PHYSICAL_STATUS_CONFIG.readyThreshold,
      60,
      90,
    ),
  );
  const cautionMax = Math.min(70, readyThreshold - 5);
  const cautionThreshold = Math.round(
    clamp(
      typeof raw?.cautionThreshold === 'number' && Number.isFinite(raw.cautionThreshold)
        ? raw.cautionThreshold
        : DEFAULT_PHYSICAL_STATUS_CONFIG.cautionThreshold,
      30,
      cautionMax,
    ),
  );
  const sleepTargetHours = round1(
    clamp(
      typeof raw?.sleepTargetHours === 'number' && Number.isFinite(raw.sleepTargetHours)
        ? raw.sleepTargetHours
        : DEFAULT_PHYSICAL_STATUS_CONFIG.sleepTargetHours,
      5.5,
      10,
    ),
  );
  const baseRecoveryHours = Math.round(
    clamp(
      typeof raw?.baseRecoveryHours === 'number' && Number.isFinite(raw.baseRecoveryHours)
        ? raw.baseRecoveryHours
        : DEFAULT_PHYSICAL_STATUS_CONFIG.baseRecoveryHours,
      12,
      48,
    ),
  );
  const groupRecoveryPerLoad = round1(
    clamp(
      typeof raw?.groupRecoveryPerLoad === 'number' && Number.isFinite(raw.groupRecoveryPerLoad)
        ? raw.groupRecoveryPerLoad
        : DEFAULT_PHYSICAL_STATUS_CONFIG.groupRecoveryPerLoad,
      1,
      5,
    ),
  );
  const acwrHighThreshold = round1(
    clamp(
      typeof raw?.acwrHighThreshold === 'number' && Number.isFinite(raw.acwrHighThreshold)
        ? raw.acwrHighThreshold
        : DEFAULT_PHYSICAL_STATUS_CONFIG.acwrHighThreshold,
      1.1,
      1.8,
    ),
  );
  const overloadMin = round1(acwrHighThreshold + 0.1);
  const acwrOverloadThreshold = round1(
    clamp(
      typeof raw?.acwrOverloadThreshold === 'number' && Number.isFinite(raw.acwrOverloadThreshold)
        ? raw.acwrOverloadThreshold
        : DEFAULT_PHYSICAL_STATUS_CONFIG.acwrOverloadThreshold,
      overloadMin,
      2.2,
    ),
  );
  const capOnSevereRegional =
    typeof raw?.capOnSevereRegional === 'boolean'
      ? raw.capOnSevereRegional
      : DEFAULT_PHYSICAL_STATUS_CONFIG.capOnSevereRegional;

  const weights = { ...DEFAULT_PHYSICAL_STATUS_CONFIG.weights };
  if (raw?.weights && typeof raw.weights === 'object') {
    for (const id of PHYSICAL_STATUS_FACTOR_IDS) {
      const w = raw.weights[id];
      if (typeof w === 'number' && Number.isFinite(w)) {
        weights[id] = Math.round(clamp(w, 0, 40));
      }
    }
  }

  return {
    readyThreshold,
    cautionThreshold,
    sleepTargetHours,
    baseRecoveryHours,
    groupRecoveryPerLoad,
    acwrHighThreshold,
    acwrOverloadThreshold,
    capOnSevereRegional,
    weights,
  };
}

/** Local YYYY-MM-DD key for a Date. */
export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseRegionalSoreness(raw: string | null | undefined): RegionalSoreness {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: RegionalSoreness = {};
    for (const key of REGION_KEYS) {
      const val = (parsed as Record<string, unknown>)[key];
      if (val === 0 || val === 1 || val === 2 || val === 3) {
        result[key] = val;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/** Piecewise linear interpolation over sorted [x, y] control points. */
function interpolate(x: number, points: readonly [number, number][]): number {
  if (points.length === 0) return 0;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return points[points.length - 1][1];
}

function impactFromScore(score: number): RecoveryFactor['impact'] {
  if (score >= 75) return 'positive';
  if (score >= 55) return 'neutral';
  if (score >= 35) return 'warning';
  return 'negative';
}

function computeBaseline(values: readonly (number | null)[]): number | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length < 3) return null;
  return valid.reduce((sum, v) => sum + v, 0) / valid.length;
}

function classifyMovementGroups(set: StatusWorkoutSet): MovementGroupKey[] {
  const groups = new Set<MovementGroupKey>();
  const cats = [set.category, ...set.extraCategories];
  for (const cat of cats) {
    if (cat === 'push' || cat === 'pull' || cat === 'legs' || cat === 'core') {
      groups.add(cat);
    }
  }
  const mg = set.movementGroup;
  if (mg === 'horizontal-push' || mg === 'vertical-push') groups.add('push');
  else if (mg === 'horizontal-pull' || mg === 'vertical-pull') groups.add('pull');
  else if (mg === 'squat' || mg === 'hinge' || mg === 'lunge') groups.add('legs');
  else if (mg === 'core' || mg === 'carry') groups.add('core');
  return [...groups];
}

/**
 * Compute deterministic physical status, recovery verdict, personal baselines,
 * movement-group recovery, and acute:chronic workload balance.
 */
export function analyzePhysicalStatus(params: {
  entries: readonly PhysicalStatusEntry[];
  workoutSets: readonly StatusWorkoutSet[];
  now?: Date;
  perfUnit?: string;
  config?: Partial<PhysicalStatusConfig> | null;
}): PhysicalStatusAnalysis {
  const cfg = normalizePhysicalStatusConfig(params.config);
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const todayKey = toDateKey(now);
  const perfUnit = params.perfUnit?.trim() || '';

  const todayEntry = params.entries.find((e) => e.dateKey === todayKey) ?? null;

  // Personal rolling baselines: previous 7–28 days (excluding today)
  const minBaselineMs = nowMs - 28 * MS_PER_DAY;
  const baselineEntries = params.entries.filter(
    (e) => e.dateKey < todayKey && e.recordedAt.getTime() >= minBaselineMs,
  );

  const baselines: PersonalBaselines = {
    restingHr: computeBaseline(baselineEntries.map((e) => e.restingHr)),
    hrvMs: computeBaseline(baselineEntries.map((e) => e.hrvMs)),
    perfValue: computeBaseline(baselineEntries.map((e) => e.perfValue)),
    sleepHours: computeBaseline(baselineEntries.map((e) => e.sleepHours)),
  };

  const trainingSets = params.workoutSets.filter((s) => !isMobilityStatusSet(s));
  const mobilitySets = params.workoutSets.filter((s) => isMobilityStatusSet(s));

  // Group non-mobility sets by workout to compute per-workout load and last workout time
  const workoutMap = new Map<string, { endedAtMs: number; load: number }>();
  for (const s of trainingSets) {
    const endedAtMs = s.workoutEndedAt.getTime();
    if (endedAtMs > nowMs) continue;
    const setLoad = s.rpe != null ? s.rpe / 8 : 1;
    const prev = workoutMap.get(s.workoutId);
    if (prev) {
      prev.load += setLoad;
      if (endedAtMs > prev.endedAtMs) prev.endedAtMs = endedAtMs;
    } else {
      workoutMap.set(s.workoutId, { endedAtMs, load: setLoad });
    }
  }

  let lastWorkout: { endedAtMs: number; load: number } | null = null;
  let acute7d = 0;
  let sum28d = 0;

  for (const w of workoutMap.values()) {
    const ageMs = nowMs - w.endedAtMs;
    if (ageMs <= 7 * MS_PER_DAY) acute7d += w.load;
    if (ageMs <= 28 * MS_PER_DAY) sum28d += w.load;
    if (!lastWorkout || w.endedAtMs > lastWorkout.endedAtMs) {
      lastWorkout = w;
    }
  }

  const chronic28dWeeklyAvg = round1(sum28d / 4);
  acute7d = round1(acute7d);
  const acwr = chronic28dWeeklyAvg > 0 ? Math.round((acute7d / chronic28dWeeklyAvg) * 100) / 100 : null;

  let workloadStatus: WorkloadBalance['status'] = 'insufficient';
  if (acwr !== null && chronic28dWeeklyAvg >= 1) {
    if (acwr < 0.8) workloadStatus = 'undertraining';
    else if (acwr <= cfg.acwrHighThreshold) workloadStatus = 'optimal';
    else if (acwr <= cfg.acwrOverloadThreshold) workloadStatus = 'high';
    else workloadStatus = 'overload';
  }

  const workload: WorkloadBalance = {
    acute7d,
    chronic28dWeeklyAvg,
    acwr,
    status: workloadStatus,
  };

  // Mobility training is compared only to prior mobility training (excluded from recovery)
  let mobSets7d = 0;
  let mobSetsPrev7d = 0;
  let mobSets28d = 0;
  const mobSessions7d = new Set<string>();
  const mobSessionsPrev7d = new Set<string>();
  let latestMobilityMs: number | null = null;

  for (const s of mobilitySets) {
    const endedAtMs = s.workoutEndedAt.getTime();
    if (endedAtMs > nowMs) continue;
    const ageMs = nowMs - endedAtMs;
    if (latestMobilityMs === null || endedAtMs > latestMobilityMs) {
      latestMobilityMs = endedAtMs;
    }
    if (ageMs <= 7 * MS_PER_DAY) {
      mobSets7d += 1;
      mobSessions7d.add(s.workoutId);
    } else if (ageMs <= 14 * MS_PER_DAY) {
      mobSetsPrev7d += 1;
      mobSessionsPrev7d.add(s.workoutId);
    }
    if (ageMs <= 28 * MS_PER_DAY) {
      mobSets28d += 1;
    }
  }

  const mobWeeklyAvg28d = round1(mobSets28d / 4);
  const mobRatioVs28dAvg =
    mobWeeklyAvg28d > 0 ? Math.round((mobSets7d / mobWeeklyAvg28d) * 100) / 100 : null;
  let mobStatus: MobilityComparison['status'] = 'none';
  if (mobSets7d > 0 || mobSets28d > 0) {
    const baseline = mobSetsPrev7d > 0 ? mobSetsPrev7d : mobWeeklyAvg28d;
    if (baseline <= 0) mobStatus = 'up';
    else if (mobSets7d >= baseline * 1.15) mobStatus = 'up';
    else if (mobSets7d <= baseline * 0.85) mobStatus = 'down';
    else mobStatus = 'steady';
  }

  const mobility: MobilityComparison = {
    sets7d: mobSets7d,
    setsPrev7d: mobSetsPrev7d,
    sessions7d: mobSessions7d.size,
    sessionsPrev7d: mobSessionsPrev7d.size,
    weeklyAvg28d: mobWeeklyAvg28d,
    deltaSetsVsPrev7d: mobSets7d - mobSetsPrev7d,
    ratioVs28dAvg: mobRatioVs28dAvg,
    hoursSinceLast: latestMobilityMs !== null ? round1((nowMs - latestMobilityMs) / MS_PER_HOUR) : null,
    status: mobStatus,
  };

  const hoursSinceLastWorkout = lastWorkout ? round1((nowMs - lastWorkout.endedAtMs) / MS_PER_HOUR) : null;
  const lastWorkoutLoad = lastWorkout ? round1(lastWorkout.load) : null;

  // Movement-group recovery over last 72h (excluding mobility)
  const groupRecovery: GroupRecovery[] = MOVEMENT_GROUP_KEYS.map((group) => {
    let setsLast72h = 0;
    let groupLoad = 0;
    let latestMs: number | null = null;

    for (const s of trainingSets) {
      const endedMs = s.workoutEndedAt.getTime();
      if (endedMs > nowMs) continue;
      const ageHours = (nowMs - endedMs) / MS_PER_HOUR;
      if (ageHours > 72) continue;
      if (!classifyMovementGroups(s).includes(group)) continue;

      setsLast72h += 1;
      groupLoad += s.rpe != null ? s.rpe / 8 : 1;
      if (latestMs === null || endedMs > latestMs) latestMs = endedMs;
    }

    if (setsLast72h === 0 || latestMs === null) {
      return { group, status: 'untrained', percent: 100, hoursSinceLast: null, setsLast72h: 0 };
    }

    const hoursSinceLast = round1((nowMs - latestMs) / MS_PER_HOUR);
    const requiredHours = clamp(cfg.baseRecoveryHours + groupLoad * cfg.groupRecoveryPerLoad, cfg.baseRecoveryHours, 72);
    const percent = Math.round(clamp((hoursSinceLast / requiredHours) * 100, 0, 100));
    const status: GroupRecovery['status'] = percent >= 85 ? 'recovered' : percent >= 55 ? 'recovering' : 'fatigued';

    return { group, status, percent, hoursSinceLast, setsLast72h };
  });

  // Build deterministic recovery factors
  const rawFactors: Omit<RecoveryFactor, 'normalizedWeight'>[] = [];
  let maxRegionalSeverity = 0;

  const pushFactor = (factor: Omit<RecoveryFactor, 'normalizedWeight'>) => {
    if (factor.weight > 0) rawFactors.push(factor);
  };

  if (todayEntry) {
    if (todayEntry.hrvMs !== null) {
      const base = baselines.hrvMs;
      let score = 75;
      let deltaText: string | undefined;
      let reasonKey = 'status.reasonNoBaseline';
      if (base !== null && base > 0) {
        const pct = ((todayEntry.hrvMs - base) / base) * 100;
        score = Math.round(interpolate(pct, [[-20, 20], [-10, 55], [0, 85], [5, 100]]));
        const sign = pct >= 0 ? '+' : '';
        deltaText = `${sign}${Math.round(pct)}%`;
        reasonKey = pct >= 0 ? 'status.reasonHrvUp' : pct >= -10 ? 'status.reasonHrvNormal' : 'status.reasonHrvLow';
      }
      pushFactor({
        id: 'hrvMs',
        labelKey: 'status.metricHrv',
        valueText: `${Math.round(todayEntry.hrvMs)} ms`,
        baselineText: base !== null ? `${Math.round(base)} ms` : undefined,
        deltaText,
        score,
        weight: cfg.weights.hrvMs,
        impact: impactFromScore(score),
        reasonKey,
      });
    }

    if (todayEntry.restingHr !== null) {
      const base = baselines.restingHr;
      let score = 75;
      let deltaText: string | undefined;
      let reasonKey = 'status.reasonNoBaseline';
      if (base !== null) {
        const diff = todayEntry.restingHr - base;
        score = Math.round(interpolate(diff, [[0, 100], [3, 75], [6, 45], [10, 15]]));
        const sign = diff > 0 ? '+' : '';
        deltaText = `${sign}${round1(diff)} bpm`;
        reasonKey = diff <= 1 ? 'status.reasonRhrLow' : diff <= 4 ? 'status.reasonRhrNormal' : 'status.reasonRhrHigh';
      }
      pushFactor({
        id: 'restingHr',
        labelKey: 'status.metricRhr',
        valueText: `${Math.round(todayEntry.restingHr)} bpm`,
        baselineText: base !== null ? `${Math.round(base)} bpm` : undefined,
        deltaText,
        score,
        weight: cfg.weights.restingHr,
        impact: impactFromScore(score),
        reasonKey,
      });
    }

    if (todayEntry.perfValue !== null) {
      const base = baselines.perfValue;
      let score = 75;
      let deltaText: string | undefined;
      let reasonKey = 'status.reasonNoBaseline';
      const unitSuffix = perfUnit ? ` ${perfUnit}` : '';
      if (base !== null && base > 0) {
        const pct = ((todayEntry.perfValue - base) / base) * 100;
        score = Math.round(interpolate(pct, [[-12, 30], [-5, 70], [0, 95]]));
        const sign = pct >= 0 ? '+' : '';
        deltaText = `${sign}${Math.round(pct)}%`;
        reasonKey = pct >= -2 ? 'status.reasonPerfGood' : 'status.reasonPerfDrop';
      }
      pushFactor({
        id: 'perfValue',
        labelKey: 'status.metricPerf',
        valueText: `${round1(todayEntry.perfValue)}${unitSuffix}`,
        baselineText: base !== null ? `${round1(base)}${unitSuffix}` : undefined,
        deltaText,
        score,
        weight: cfg.weights.perfValue,
        impact: impactFromScore(score),
        reasonKey,
      });
    }

    if (todayEntry.sleepHours !== null) {
      const target = cfg.sleepTargetHours;
      const score = Math.round(
        interpolate(todayEntry.sleepHours, [
          [target - 3, 20],
          [target - 2, 45],
          [target - 1, 75],
          [target, 100],
        ]),
      );
      const base = baselines.sleepHours;
      let deltaText: string | undefined;
      if (base !== null) {
        const diff = todayEntry.sleepHours - base;
        deltaText = `${diff >= 0 ? '+' : ''}${round1(diff)} h`;
      }
      pushFactor({
        id: 'sleepHours',
        labelKey: 'status.metricSleepHours',
        valueText: `${round1(todayEntry.sleepHours)} h`,
        baselineText: base !== null ? `${round1(base)} h` : undefined,
        deltaText,
        score,
        weight: cfg.weights.sleepHours,
        impact: impactFromScore(score),
        reasonKey:
          todayEntry.sleepHours >= target - 0.5
            ? 'status.reasonSleepGood'
            : todayEntry.sleepHours >= target - 1.5
              ? 'status.reasonSleepOk'
              : 'status.reasonSleepLow',
      });
    }

    if (todayEntry.sleepQuality !== null) {
      const score = clamp((todayEntry.sleepQuality - 1) * 25, 0, 100);
      pushFactor({
        id: 'sleepQuality',
        labelKey: 'status.metricSleepQuality',
        valueText: `${todayEntry.sleepQuality}/5`,
        score,
        weight: cfg.weights.sleepQuality,
        impact: impactFromScore(score),
        reasonKey: todayEntry.sleepQuality >= 4 ? 'status.reasonQualityGood' : todayEntry.sleepQuality >= 3 ? 'status.reasonQualityOk' : 'status.reasonQualityLow',
      });
    }

    if (todayEntry.energy !== null) {
      const score = clamp((todayEntry.energy - 1) * 25, 0, 100);
      pushFactor({
        id: 'energy',
        labelKey: 'status.metricEnergy',
        valueText: `${todayEntry.energy}/5`,
        score,
        weight: cfg.weights.energy,
        impact: impactFromScore(score),
        reasonKey: todayEntry.energy >= 4 ? 'status.reasonEnergyHigh' : todayEntry.energy >= 3 ? 'status.reasonEnergyOk' : 'status.reasonEnergyLow',
      });
    }

    if (todayEntry.soreness !== null) {
      const score = clamp((5 - todayEntry.soreness) * 25, 0, 100);
      pushFactor({
        id: 'soreness',
        labelKey: 'status.metricSoreness',
        valueText: `${todayEntry.soreness}/5`,
        score,
        weight: cfg.weights.soreness,
        impact: impactFromScore(score),
        reasonKey: todayEntry.soreness <= 2 ? 'status.reasonSorenessLow' : todayEntry.soreness === 3 ? 'status.reasonSorenessMid' : 'status.reasonSorenessHigh',
      });
    }

    if (todayEntry.stress !== null) {
      const score = clamp((5 - todayEntry.stress) * 25, 0, 100);
      pushFactor({
        id: 'stress',
        labelKey: 'status.metricStress',
        valueText: `${todayEntry.stress}/5`,
        score,
        weight: cfg.weights.stress,
        impact: impactFromScore(score),
        reasonKey: todayEntry.stress <= 2 ? 'status.reasonStressLow' : todayEntry.stress === 3 ? 'status.reasonStressMid' : 'status.reasonStressHigh',
      });
    }

    const regionValues = Object.values(todayEntry.regionalSoreness).filter((v): v is RegionSeverity => v !== undefined);
    if (regionValues.length > 0) {
      maxRegionalSeverity = Math.max(...regionValues);
      const moderateCount = regionValues.filter((v) => v >= 2).length;
      const baseScore = maxRegionalSeverity === 0 ? 100 : maxRegionalSeverity === 1 ? 75 : maxRegionalSeverity === 2 ? 45 : 15;
      const score = clamp(baseScore - (moderateCount >= 2 ? 10 : 0), 0, 100);
      pushFactor({
        id: 'regionalSoreness',
        labelKey: 'status.metricRegional',
        valueText: `${maxRegionalSeverity}/3`,
        score,
        weight: cfg.weights.regionalSoreness,
        impact: impactFromScore(score),
        reasonKey: maxRegionalSeverity >= 3 ? 'status.reasonRegionalSevere' : maxRegionalSeverity === 2 ? 'status.reasonRegionalModerate' : 'status.reasonRegionalClear',
      });
    }
  }

  if (lastWorkout && hoursSinceLastWorkout !== null && lastWorkoutLoad !== null) {
    const windowHours = clamp(cfg.baseRecoveryHours + lastWorkoutLoad * 1.2, Math.min(18, cfg.baseRecoveryHours), 72);
    const score = Math.round(clamp((hoursSinceLastWorkout / windowHours) * 100, 0, 100));
    pushFactor({
      id: 'postWorkoutWindow',
      labelKey: 'status.metricRecoveryWindow',
      valueText: `${hoursSinceLastWorkout} h`,
      baselineText: `${Math.round(windowHours)} h`,
      score,
      weight: cfg.weights.postWorkoutWindow,
      impact: impactFromScore(score),
      reasonKey: score >= 85 ? 'status.reasonWindowDone' : score >= 55 ? 'status.reasonWindowPartial' : 'status.reasonWindowEarly',
      reasonParams: { hours: hoursSinceLastWorkout, needed: Math.round(windowHours) },
    });
  }

  if (acwr !== null && acwr > cfg.acwrOverloadThreshold && chronic28dWeeklyAvg >= 1) {
    pushFactor({
      id: 'workload',
      labelKey: 'status.metricWorkload',
      valueText: `${acwr}×`,
      score: 25,
      weight: cfg.weights.workload,
      impact: 'negative',
      reasonKey: 'status.reasonWorkloadSpike',
      reasonParams: { ratio: acwr },
    });
  }

  const totalWeight = rawFactors.reduce((sum, f) => sum + f.weight, 0);
  const factors: RecoveryFactor[] = rawFactors.map((f) => ({
    ...f,
    normalizedWeight: totalWeight > 0 ? Math.round((f.weight / totalWeight) * 100) : 0,
  }));

  let score: number | null = null;
  let verdict: RecoveryVerdict = 'insufficient';

  if (totalWeight > 0) {
    score = Math.round(rawFactors.reduce((sum, f) => sum + f.score * f.weight, 0) / totalWeight);
    verdict = score >= cfg.readyThreshold ? 'ready' : score >= cfg.cautionThreshold ? 'caution' : 'fatigued';

    if (cfg.capOnSevereRegional && maxRegionalSeverity === 3) {
      verdict = score < 60 ? 'fatigued' : 'caution';
    }
  }

  const confidence: PhysicalStatusAnalysis['confidence'] =
    factors.length >= 5 ? 'high' : factors.length >= 3 ? 'medium' : 'low';

  return {
    verdict,
    score,
    confidence,
    factors,
    groupRecovery,
    workload,
    mobility,
    hoursSinceLastWorkout,
    lastWorkoutLoad,
    baselines,
    todayEntry,
    config: cfg,
  };
}
