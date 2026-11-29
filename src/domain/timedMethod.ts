import { groupSets, type PairFields } from './setPairs';

/**
 * Timed method: a block of repeated holds and rests (e.g. 3 min of 10 s hold / 10 s rest), a recovery, then one
 * attempt at a single long hold (e.g. 30 s) at the same stretch level. Everything is read from timestamps, so the
 * screen can be left or the phone locked without losing the place.
 *
 * On a rep exercise (`kind: 'reps'`) the hold is a work interval: `repsPerRound` reps at its start (usually 1 every
 * 10 s), correctable round by round, and the optional final part is one set of as many reps as possible.
 */
export interface TimedMethodPlan {
  workoutId: string;
  entryId: string;
  /** When the countdown before the block started (ms). */
  startedAt: number;
  countdownSec: number;
  cues?: TimedMethodCues;
  /** Frozen when ending the method, so retrying a save cannot extend a hold. */
  stoppedAt?: number;
  /** Length of the whole block; it holds as many full hold + rest cycles as fit. */
  blockSec: number;
  holdSec: number;
  restSec: number;
  recoverySec: number;
  /** Goal of the final single hold; 0 when there is none (the method ends with the block). */
  testSec: number;
  /** Set when the recovery is cut short by hand (ms). */
  recoveryEndedAt: number | null;
  /** When the final hold counts from (ms): the tap on Start plus the countdown. */
  testStartedAt: number | null;
  /** When the final hold was ended (ms). */
  testEndedAt: number | null;
  /** Older plans that already saved the block as one aggregate set. */
  blockSaved: boolean;
  sides?: TimedSides;
  /** Absent on holds (every plan before reps existed). */
  kind?: TimedMethodKind;
  /** Exercise of the entry, so the last max set can start the next one. */
  exerciseId?: string;
  /** Reps planned in each work interval (reps plans). */
  repsPerRound?: number;
  /** Reps actually done in a round (1-based), when corrected from the plan. */
  roundReps?: Record<string, number>;
  /** Reps plans: recovery and one max-reps set after the block. */
  maxSet?: boolean;
  /** Reps plans: the reps counted during the max set. */
  maxReps?: number | null;
  /** Reps plans: wait for user confirmation before starting each round's rest. */
  manualRest?: boolean;
  /** Reps plans with manualRest: timestamp (ms) when each round (1-based) was confirmed. */
  roundConfirmedAt?: Record<string, number>;
}

export type TimedMethodKind = 'hold' | 'reps';

type TimedSide = 'left' | 'right';
export type TimedSides = { first: TimedSide; firstEndsPair: boolean; restMode: 'side' | 'pair' };

export function pendingTimedPairs<T extends PairFields>(sets: readonly T[]): T[][] {
  const pairs = groupSets(sets.filter((set) => set.kind === 'working' && set.pairId));
  const lastDone = pairs.reduce((last, pair, index) => pair.some((set) => set.completedAt) ? index : last, 0);
  return pairs.slice(lastDone).filter((pair) => pair.some((set) => !set.completedAt));
}

export function timedSidesFor(sets: readonly PairFields[], unilateral?: boolean, restMode: TimedSides['restMode'] = 'pair'): TimedSides | undefined {
  if (!unilateral && !sets.some((set) => set.pairId)) return undefined;
  const firstPair = pendingTimedPairs(sets)[0];
  const first = firstPair?.find((set) => !set.completedAt)?.side === 'right' ? 'right' : 'left';
  return { first, firstEndsPair: firstPair?.some((set) => !!set.completedAt) ?? false, restMode };
}

export function timedSideAt(sides: TimedSides | undefined, round: number): TimedSide | undefined {
  if (!sides) return undefined;
  if (round % 2 === 1) return sides.first;
  return sides.first === 'left' ? 'right' : 'left';
}

export function timedRestAfter(sides: TimedSides | undefined, round: number, seconds: number): number {
  return sides?.restMode === 'pair' && (round % 2 === 1) !== sides.firstEndsPair ? 0 : seconds;
}

/** Rep exercises run the reps variant; everything measured in time keeps the holds. */
export const timedKindFor = (metric: string): TimedMethodKind => (metric === 'reps' || metric === 'reps_load' ? 'reps' : 'hold');

export const isRepsPlan = (plan: Pick<TimedMethodPlan, 'kind'>): boolean => plan.kind === 'reps';

/** Whether the block is followed by a recovery and a final attempt (a long hold, or a max-reps set). */
export function hasFinal(plan: Pick<TimedMethodPlan, 'kind' | 'maxSet' | 'testSec'>): boolean {
  return isRepsPlan(plan) ? plan.maxSet === true : plan.testSec > 0;
}

/** Reps done in a round of a reps plan: the correction if any, else the plan. */
export function repsOfRound(plan: Pick<TimedMethodPlan, 'repsPerRound' | 'roundReps'>, round: number): number {
  return plan.roundReps?.[String(round)] ?? plan.repsPerRound ?? 1;
}

export type TimedMethodPhase =
  | { phase: 'countdown'; secondsLeft: number }
  | { phase: 'hold'; round: number; secondsLeft: number; elapsedSec?: number; awaitingConfirm?: boolean }
  | { phase: 'rest'; round: number; secondsLeft: number }
  | { phase: 'recovery'; secondsLeft: number }
  | { phase: 'ready' }
  | { phase: 'testCountdown'; secondsLeft: number }
  | { phase: 'test'; seconds: number }
  | { phase: 'done'; seconds: number };

export function timedPhaseSide(plan: TimedMethodPlan, phase: TimedMethodPhase): TimedSide | undefined {
  const rounds = timedRounds(plan);
  const round = phase.phase === 'hold' ? phase.round : phase.phase === 'rest' ? phase.round + 1 : phase.phase === 'countdown' ? 1 : rounds + 1;
  return phase.phase !== 'done' && (round <= rounds || hasFinal(plan)) ? timedSideAt(plan.sides, round) : undefined;
}

export const TIMED_COUNTDOWN_SEC = 5;

export type TimedBeepTone = 'none' | 'soft' | 'tick' | 'sharp' | 'double' | 'go' | 'bell' | 'done';

const TIMED_BEEP_TONES: readonly TimedBeepTone[] = ['none', 'soft', 'tick', 'sharp', 'double', 'go', 'bell', 'done'];

function parseTone(value: unknown, fallback: TimedBeepTone): TimedBeepTone {
  return typeof value === 'string' && (TIMED_BEEP_TONES as readonly string[]).includes(value) ? value as TimedBeepTone : fallback;
}

export interface TimedMethodCues {
  warningSec: number;
  intervalWarnings: boolean;
  /** Warning beeps in the last N seconds of each hold (0 = off, default 3). */
  holdWarningSec?: number;
  /** Warning beeps in the last N seconds of each rest/break (0 = off, default 3). */
  restWarningSec?: number;
  holdStart: boolean;
  restStart: boolean;
  milestones: boolean;
  /** Tone for countdown warnings (before start and last seconds of holds/breaks). */
  warningTone?: TimedBeepTone;
  /** Tone when a hold / work interval starts. */
  holdStartTone?: TimedBeepTone;
  /** Tone when a break starts. */
  restStartTone?: TimedBeepTone;
  /** Tone for milestones (block end, recovery end, final goal reached, stop). */
  milestoneTone?: TimedBeepTone;
  /** Optional tone at the halfway point of each hold and the final hold goal. */
  halfwayTone?: TimedBeepTone;
  /** Optional periodic pace beep every N seconds during holds and the final hold (0 = off). */
  intervalTickSec?: number;
  /** Tone used for periodic pace beeps. */
  intervalTickTone?: TimedBeepTone;
  /** Beep playback volume from 0 to 1 (default 1). */
  volume?: number;
  /** Trigger matching haptic vibration with cues (default true). */
  vibrate?: boolean;
}

export const DEFAULT_TIMED_CUES: TimedMethodCues = {
  warningSec: 3,
  intervalWarnings: false,
  holdWarningSec: 3,
  restWarningSec: 3,
  holdStart: true,
  restStart: true,
  milestones: true,
  warningTone: 'tick',
  holdStartTone: 'go',
  restStartTone: 'double',
  milestoneTone: 'done',
  halfwayTone: 'none',
  intervalTickSec: 0,
  intervalTickTone: 'soft',
  volume: 1,
  vibrate: true,
};

export function parseTimedCues(cues: Partial<TimedMethodCues> | null | undefined): TimedMethodCues {
  const warningSec = cues?.warningSec;
  const resolvedWarning = warningSec !== undefined && Number.isInteger(warningSec) && warningSec >= 0 && warningSec <= 10
    ? warningSec : DEFAULT_TIMED_CUES.warningSec;
  const pickWarn = (value: unknown) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10
      ? value
      : cues?.intervalWarnings === true ? resolvedWarning : 3;
  const holdWarningSec = pickWarn(cues?.holdWarningSec);
  const restWarningSec = pickWarn(cues?.restWarningSec);
  const holdStart = cues?.holdStart !== false;
  const restStart = cues?.restStart !== false;
  const milestones = cues?.milestones !== false;
  const intervalTickSec = cues?.intervalTickSec;
  const volume = cues?.volume;
  return {
    warningSec: resolvedWarning,
    intervalWarnings: cues?.intervalWarnings === true || holdWarningSec > 0 || restWarningSec > 0,
    holdWarningSec,
    restWarningSec,
    holdStart,
    restStart,
    milestones,
    warningTone: parseTone(cues?.warningTone, 'tick'),
    holdStartTone: parseTone(cues?.holdStartTone, holdStart ? 'go' : 'none'),
    restStartTone: parseTone(cues?.restStartTone, restStart ? 'double' : 'none'),
    milestoneTone: parseTone(cues?.milestoneTone, milestones ? 'done' : 'none'),
    halfwayTone: parseTone(cues?.halfwayTone, 'none'),
    intervalTickSec: intervalTickSec !== undefined && Number.isInteger(intervalTickSec) && intervalTickSec >= 0 && intervalTickSec <= 60
      ? intervalTickSec : 0,
    intervalTickTone: parseTone(cues?.intervalTickTone, 'soft'),
    volume: typeof volume === 'number' && Number.isFinite(volume) ? Math.max(0, Math.min(1, Math.round(volume * 100) / 100)) : 1,
    vibrate: cues?.vibrate !== false,
  };
}

/** Full hold + rest cycles in the block. */
export function timedRounds(plan: Pick<TimedMethodPlan, 'blockSec' | 'holdSec' | 'restSec'>): number {
  return Math.max(1, Math.floor(plan.blockSec / (plan.holdSec + plan.restSec)));
}

export function blockStart(plan: Pick<TimedMethodPlan, 'startedAt' | 'countdownSec'>): number {
  return plan.startedAt + plan.countdownSec * 1000;
}

/** Rest duration (seconds) after confirming a round in manual-confirm reps mode. */
export function manualRepsRestSec(plan: Pick<TimedMethodPlan, 'holdSec' | 'restSec'>): number {
  return Math.max(0, plan.holdSec + plan.restSec);
}

/** When the last cycle ends (ms). For manual-confirm reps plans, returns null until the final round is confirmed. */
export function blockEnd(plan: Pick<TimedMethodPlan, 'startedAt' | 'countdownSec' | 'blockSec' | 'holdSec' | 'restSec' | 'kind' | 'manualRest' | 'roundConfirmedAt' | 'sides'>): number {
  if (plan.kind === 'reps' && plan.manualRest) {
    const rounds = timedRounds(plan);
    const lastConfirmed = plan.roundConfirmedAt?.[String(rounds)];
    return lastConfirmed ?? Number.POSITIVE_INFINITY;
  }
  return timedRoundsEnd(plan, timedRounds(plan));
}

export function timedRoundsEnd(plan: Pick<TimedMethodPlan, 'startedAt' | 'countdownSec' | 'holdSec' | 'restSec' | 'sides'>, rounds: number): number {
  const rests = plan.sides?.restMode === 'pair' ? Math.floor((rounds + Number(plan.sides.firstEndsPair)) / 2) : rounds;
  return blockStart(plan) + (rounds * plan.holdSec + rests * plan.restSec) * 1000;
}

export function recoveryEnd(plan: TimedMethodPlan): number {
  return plan.recoveryEndedAt ?? blockEnd(plan) + plan.recoverySec * 1000;
}

export function timedPhase(plan: TimedMethodPlan, now: number): TimedMethodPhase {
  const start = blockStart(plan);
  if (now < start) return { phase: 'countdown', secondsLeft: Math.ceil((start - now) / 1000) };
  if (isRepsPlan(plan) && plan.manualRest) {
    const rounds = timedRounds(plan);
    let roundStart = start;
    for (let round = 1; round <= rounds; round++) {
      const confirmedAt = plan.roundConfirmedAt?.[String(round)];
      if (confirmedAt === undefined) {
        return { phase: 'hold', round, secondsLeft: 0, elapsedSec: Math.max(0, Math.floor((now - roundStart) / 1000)), awaitingConfirm: true };
      }
      if (round < rounds) {
        const restEnds = confirmedAt + timedRestAfter(plan.sides, round, manualRepsRestSec(plan)) * 1000;
        if (now < restEnds) {
          return { phase: 'rest', round, secondsLeft: Math.max(1, Math.ceil((restEnds - now) / 1000)) };
        }
        roundStart = restEnds;
      }
    }
    if (!hasFinal(plan)) return { phase: 'done', seconds: 0 };
    if (plan.testStartedAt === null) {
      const over = recoveryEnd(plan);
      return now < over ? { phase: 'recovery', secondsLeft: Math.max(1, Math.ceil((over - now) / 1000)) } : { phase: 'ready' };
    }
    if (plan.testEndedAt !== null) return { phase: 'done', seconds: Math.max(0, Math.round((plan.testEndedAt - plan.testStartedAt) / 1000)) };
    if (now < plan.testStartedAt) return { phase: 'testCountdown', secondsLeft: Math.ceil((plan.testStartedAt - now) / 1000) };
    return { phase: 'test', seconds: Math.floor((now - plan.testStartedAt) / 1000) };
  }
  const end = blockEnd(plan);
  if (now < end) {
    const rounds = timedRounds(plan);
    let roundStart = start;
    for (let round = 1; round <= rounds; round++) {
      const holdEnd = roundStart + plan.holdSec * 1000;
      if (now < holdEnd) return { phase: 'hold', round, secondsLeft: Math.ceil((holdEnd - now) / 1000) };
      roundStart = holdEnd + timedRestAfter(plan.sides, round, plan.restSec) * 1000;
      if (now < roundStart) return { phase: 'rest', round, secondsLeft: Math.ceil((roundStart - now) / 1000) };
    }
  }
  if (!hasFinal(plan)) return { phase: 'done', seconds: 0 };
  if (plan.testStartedAt === null) {
    const over = recoveryEnd(plan);
    return now < over ? { phase: 'recovery', secondsLeft: Math.max(1, Math.ceil((over - now) / 1000)) } : { phase: 'ready' };
  }
  if (plan.testEndedAt !== null) return { phase: 'done', seconds: Math.max(0, Math.round((plan.testEndedAt - plan.testStartedAt) / 1000)) };
  if (now < plan.testStartedAt) return { phase: 'testCountdown', secondsLeft: Math.ceil((plan.testStartedAt - now) / 1000) };
  return { phase: 'test', seconds: Math.floor((now - plan.testStartedAt) / 1000) };
}

/** A transition wins over a warning tick, and each warning is played once per second. */
export function timedCue(previous: TimedMethodPhase | null, current: TimedMethodPhase, cues = DEFAULT_TIMED_CUES, goalSec = 0): 'tick' | 'go' | 'done' | null {
  const changedPhase = previous?.phase !== current.phase;
  if (current.phase === 'done' || current.phase === 'ready') {
    return previous && changedPhase && cues.milestones ? 'done' : null;
  }
  if (current.phase === 'recovery' && changedPhase && cues.milestones) return 'done';
  if (current.phase === 'test') {
    if (changedPhase) return cues.holdStart ? 'go' : null;
    return cues.milestones && goalSec > 0 && previous?.phase === 'test' && previous.seconds < goalSec && current.seconds >= goalSec ? 'done' : null;
  }
  const newRound = 'round' in current && previous && 'round' in previous && previous.round !== current.round;
  if (current.phase === 'hold' && (changedPhase || newRound) && cues.holdStart) return 'go';
  if (current.phase === 'rest' && changedPhase && cues.restStart) return 'tick';
  const canWarn = current.phase === 'countdown' || current.phase === 'testCountdown' || cues.intervalWarnings;
  return canWarn && current.secondsLeft <= cues.warningSec &&
    (changedPhase || newRound || (previous && 'secondsLeft' in previous && previous.secondsLeft !== current.secondsLeft)) ? 'tick' : null;
}

/**
 * Resolves the customizable sound tone for a phase step: transitions win over countdown warnings,
 * which win over halfway and periodic pace beeps. Returns `null` when silent.
 */
export function timedSoundCue(
  previous: TimedMethodPhase | null,
  current: TimedMethodPhase,
  rawCues?: Partial<TimedMethodCues> | null,
  timing?: { holdSec?: number; testSec?: number },
): TimedBeepTone | null {
  const cues = parseTimedCues(rawCues);
  const goalSec = timing?.testSec ?? 0;
  const holdSec = timing?.holdSec ?? 0;
  const toneOrNull = (tone: TimedBeepTone | undefined) => (tone && tone !== 'none' ? tone : null);
  const changedPhase = previous?.phase !== current.phase;

  if (current.phase === 'done' || current.phase === 'ready') {
    return previous && changedPhase && cues.milestones ? toneOrNull(cues.milestoneTone) : null;
  }
  if (current.phase === 'recovery') {
    if (changedPhase && cues.milestones) return toneOrNull(cues.milestoneTone);
    const restWarn = cues.restWarningSec ?? 0;
    if (restWarn > 0 && current.secondsLeft <= restWarn &&
      (changedPhase || (previous && 'secondsLeft' in previous && previous.secondsLeft !== current.secondsLeft))) {
      return toneOrNull(cues.warningTone);
    }
    return null;
  }
  if (current.phase === 'test') {
    if (changedPhase) return cues.holdStart ? toneOrNull(cues.holdStartTone) : null;
    if (previous?.phase !== 'test' || previous.seconds === current.seconds) return null;
    if (cues.milestones && goalSec > 0 && previous.seconds < goalSec && current.seconds >= goalSec) {
      return toneOrNull(cues.milestoneTone);
    }
    if (goalSec >= 4 && cues.halfwayTone && cues.halfwayTone !== 'none') {
      const half = Math.floor(goalSec / 2);
      if (previous.seconds < half && current.seconds >= half) return cues.halfwayTone;
    }
    if ((cues.intervalTickSec ?? 0) > 0 && current.seconds > 0 && current.seconds !== goalSec &&
      Math.floor(previous.seconds / cues.intervalTickSec!) < Math.floor(current.seconds / cues.intervalTickSec!)) {
      return toneOrNull(cues.intervalTickTone);
    }
    return null;
  }

  const newRound = 'round' in current && previous && 'round' in previous && previous.round !== current.round;
  if (current.phase === 'hold' && (changedPhase || newRound)) {
    return cues.holdStart ? toneOrNull(cues.holdStartTone) : null;
  }
  if (current.phase === 'rest' && changedPhase) {
    return cues.restStart ? toneOrNull(cues.restStartTone) : null;
  }

  const secondChanged = changedPhase || newRound || (previous !== null && 'secondsLeft' in previous && previous.secondsLeft !== current.secondsLeft);
  if (!secondChanged) return null;

  if (current.phase === 'countdown' || current.phase === 'testCountdown') {
    return current.secondsLeft <= cues.warningSec ? toneOrNull(cues.warningTone) : null;
  }
  if (current.phase === 'rest') {
    const restWarn = cues.restWarningSec ?? 0;
    return restWarn > 0 && current.secondsLeft <= restWarn ? toneOrNull(cues.warningTone) : null;
  }
  if (current.phase === 'hold' && !current.awaitingConfirm) {
    const holdWarn = cues.holdWarningSec ?? 0;
    if (holdWarn > 0 && current.secondsLeft <= holdWarn) {
      return toneOrNull(cues.warningTone);
    }
    if (holdSec > 0 && previous?.phase === 'hold' && !newRound) {
      const prevElapsed = holdSec - previous.secondsLeft;
      const elapsed = holdSec - current.secondsLeft;
      if (elapsed > prevElapsed) {
        if (holdSec >= 4 && cues.halfwayTone && cues.halfwayTone !== 'none') {
          const half = Math.floor(holdSec / 2);
          if (prevElapsed < half && elapsed >= half) return cues.halfwayTone;
        }
        if ((cues.intervalTickSec ?? 0) > 0 && elapsed > 0 && elapsed < holdSec &&
          Math.floor(prevElapsed / cues.intervalTickSec!) < Math.floor(elapsed / cues.intervalTickSec!)) {
          return toneOrNull(cues.intervalTickTone);
        }
      }
    }
  }
  return null;
}

export interface TimedHold {
  seconds: number;
  /** Reps plans: the reps of the round or of the max set (the set then has no duration). */
  reps?: number;
  completedAt: Date;
  restSec: number | null;
}

/**
 * One measured set per hold (or work interval). A partial one counts once a whole second has elapsed. A max set
 * with no reps counted is not a set.
 */
export function timedHolds(plan: TimedMethodPlan, until: number, finish: boolean): TimedHold[] {
  const rounds = timedRounds(plan);
  const start = blockStart(plan);
  const sets: TimedHold[] = [];
  // Older versions already saved an aggregate set. Continue from there on a restored plan.
  if (!plan.blockSaved) {
    if (isRepsPlan(plan) && plan.manualRest) {
      let roundStart = start;
      for (let round = 1; round <= rounds; round++) {
        const confirmedAt = plan.roundConfirmedAt?.[String(round)];
        if (confirmedAt === undefined || confirmedAt > until) break;
        const restSec = timedRestAfter(plan.sides, round, manualRepsRestSec(plan));
        const seconds = Math.max(1, Math.floor((confirmedAt - roundStart) / 1000));
        const actualRest = round < rounds
          ? Math.floor(Math.max(0, Math.min(until - confirmedAt, restSec * 1000)) / 1000)
          : hasFinal(plan) ? Math.floor(Math.max(0, Math.min(until - confirmedAt, plan.recoverySec * 1000)) / 1000) : 0;
        sets.push({ seconds, reps: repsOfRound(plan, round), completedAt: new Date(confirmedAt), restSec: actualRest });
        roundStart = confirmedAt + restSec * 1000;
      }
    } else {
      let begins = start;
      for (let round = 1; round <= rounds; round++) {
        const ends = Math.min(until, begins + plan.holdSec * 1000);
        const seconds = Math.floor((ends - begins) / 1000);
        if (seconds < 1) break;
        const plannedRest = timedRestAfter(plan.sides, round, plan.restSec);
        const restSec = Math.floor(Math.max(0, Math.min(until - ends, plannedRest * 1000)) / 1000);
        sets.push(isRepsPlan(plan)
          ? { seconds, reps: repsOfRound(plan, round), completedAt: new Date(ends), restSec }
          : { seconds, completedAt: new Date(ends), restSec });
        begins = ends + plannedRest * 1000;
      }
    }
  }
  if (finish && plan.testStartedAt !== null) {
    const ends = plan.testEndedAt ?? until;
    const seconds = Math.floor((ends - plan.testStartedAt) / 1000);
    if (isRepsPlan(plan)) {
      const reps = plan.maxReps ?? 0;
      if (seconds >= 1 && reps >= 1) sets.push({ seconds, reps, completedAt: new Date(ends), restSec: null });
    } else if (seconds >= 1) sets.push({ seconds, completedAt: new Date(ends), restSec: null });
  }
  return sets;
}

export function parseTimedPlan(raw: string | null): TimedMethodPlan | null {
  if (!raw) return null;
  try {
    const plan = JSON.parse(raw) as TimedMethodPlan;
    const numbers = [plan.startedAt, plan.countdownSec, plan.blockSec, plan.holdSec, plan.restSec, plan.recoverySec, plan.testSec];
    const valid = typeof plan.workoutId === 'string' && typeof plan.entryId === 'string' && numbers.every((value) => Number.isFinite(value))
      && plan.holdSec > 0 && plan.restSec >= 0 && plan.blockSec > 0 && typeof plan.blockSaved === 'boolean';
    if (!valid) return null;
    const sides = plan.sides;
    const validSides = sides && (sides.first === 'left' || sides.first === 'right') && typeof sides.firstEndsPair === 'boolean'
      && (sides.restMode === 'side' || sides.restMode === 'pair') ? sides : undefined;
    const parsed: TimedMethodPlan = { ...plan, sides: validSides, recoveryEndedAt: plan.recoveryEndedAt ?? null, testStartedAt: plan.testStartedAt ?? null, testEndedAt: plan.testEndedAt ?? null, cues: parseTimedCues(plan.cues) };
    if (plan.kind !== 'reps') return parsed;
    const count = (value: unknown) => (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 999 ? value as number : null);
    const roundReps: Record<string, number> = {};
    for (const [round, reps] of Object.entries(plan.roundReps ?? {})) if (count(reps) !== null) roundReps[round] = reps;
    const roundConfirmedAt: Record<string, number> = {};
    for (const [round, ts] of Object.entries(plan.roundConfirmedAt ?? {})) {
      if (typeof ts === 'number' && Number.isFinite(ts)) roundConfirmedAt[round] = ts;
    }
    return {
      ...parsed,
      kind: 'reps',
      testSec: 0,
      repsPerRound: Math.max(1, count(plan.repsPerRound) ?? 1),
      roundReps,
      maxSet: plan.maxSet === true,
      maxReps: count(plan.maxReps),
      ...(plan.manualRest ? { manualRest: true, roundConfirmedAt } : {}),
    };
  } catch {
    return null;
  }
}
