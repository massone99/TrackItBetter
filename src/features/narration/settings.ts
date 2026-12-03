import { isBeepTone, type BeepTone } from '../../shared/audio/beeps';
import { readBooleanPreference, readPreference, writePreference } from '../../shared/settings/preferences';

/** Preference key holding the unfinished narration draft for a workout, single exercise, or timed block. */
export function narrationDraftKey(workoutId: string, options?: { entryId?: string | null; timed?: boolean }): string {
  if (options?.timed) return `narration.draft.${workoutId}.timed`;
  if (options?.entryId) return `narration.draft.${workoutId}.entry.${options.entryId}`;
  return `narration.draft.${workoutId}`;
}

export const WORK_VOICE_KEY = 'cue.work';
export const PREP_VOICE_KEY = 'cue.prep';
export const REST_VOICE_KEY = 'cue.rest';
export const EXERCISE_NAME_VOICE_KEY = 'cue.exerciseName';
export const VOICE_ENABLED_KEY = 'narration.voiceEnabled';
export const SPOKEN_COUNTDOWN_KEY = 'narration.spokenCountdown';
export const SPEECH_RATE_KEY = 'narration.speechRate';
export const ANNOUNCEMENT_WAIT_KEY = 'narration.announcementWaitSec';
export const NARRATION_PREP_KEY = 'narration.prepSec';
export const NARRATION_FIRST_PREP_KEY = 'narration.firstPrepSec';
export const COUNTDOWN_SEC_KEY = 'narration.countdownSec';
export const HALFWAY_CUE_KEY = 'narration.halfwayCue';
export const HOLD_PACE_SEC_KEY = 'narration.holdPaceSec';
export const BEEP_VOLUME_KEY = 'narration.beepVolume';
export const VIBRATE_KEY = 'narration.vibrate';
export const WORK_START_TONE_KEY = 'narration.tone.workStart';
export const COUNTDOWN_TONE_KEY = 'narration.tone.countdown';
export const FINISH_TONE_KEY = 'narration.tone.finish';

export const DEFAULT_ANNOUNCEMENT_WAIT_SEC = 8;
export const MAX_ANNOUNCEMENT_WAIT_SEC = 30;
export const DEFAULT_NARRATION_PREP_SEC = 5;
export const MAX_NARRATION_PREP_SEC = 30;
export const MAX_NARRATION_FIRST_PREP_SEC = 60;
export const DEFAULT_COUNTDOWN_SEC = 3;
export const MAX_COUNTDOWN_SEC = 10;

export const SPEECH_RATES = [0.85, 1, 1.15, 1.3] as const;
export type SpeechRate = (typeof SPEECH_RATES)[number];

export const HOLD_PACE_OPTIONS = [0, 5, 10, 15, 30] as const;
export type HoldPaceSec = (typeof HOLD_PACE_OPTIONS)[number];

export interface NarrationSettings {
  firstPrepSec: number;
  prepSec: number;
  voiceEnabled: boolean;
  announceExercise: boolean;
  workVoice: boolean;
  prepVoice: boolean;
  restVoice: boolean;
  spokenCountdown: boolean;
  speechRate: SpeechRate;
  announcementWaitSec: number;
  countdownSec: number;
  halfwayCue: boolean;
  holdPaceSec: HoldPaceSec;
  beepVolume: number;
  vibrate: boolean;
  workStartTone: BeepTone;
  countdownTone: BeepTone;
  finishTone: BeepTone;
}

export function readAnnouncementWaitSec(): number {
  const value = Number(readPreference(ANNOUNCEMENT_WAIT_KEY));
  return Number.isInteger(value) && value >= 1 && value <= MAX_ANNOUNCEMENT_WAIT_SEC ? value : DEFAULT_ANNOUNCEMENT_WAIT_SEC;
}

/** Seconds of preparation before every set and exercise of a narrated workout. */
export function readNarrationPrepSec(): number {
  const raw = readPreference(NARRATION_PREP_KEY);
  const value = raw === null ? NaN : Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= MAX_NARRATION_PREP_SEC ? value : DEFAULT_NARRATION_PREP_SEC;
}

export function writeNarrationPrepSec(seconds: number): void {
  writePreference(NARRATION_PREP_KEY, String(Math.min(MAX_NARRATION_PREP_SEC, Math.max(0, Math.round(seconds)))));
}

/** Seconds of preparation before the first set of a narrated session; defaults to the general prep setting. */
export function readFirstSetPrepSec(): number {
  const raw = readPreference(NARRATION_FIRST_PREP_KEY);
  if (raw === null) return readNarrationPrepSec();
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= MAX_NARRATION_FIRST_PREP_SEC ? value : readNarrationPrepSec();
}

export function writeFirstSetPrepSec(seconds: number): void {
  writePreference(NARRATION_FIRST_PREP_KEY, String(Math.min(MAX_NARRATION_FIRST_PREP_SEC, Math.max(0, Math.round(seconds)))));
}

function readSpeechRate(): SpeechRate {
  const raw = Number(readPreference(SPEECH_RATE_KEY));
  return (SPEECH_RATES as readonly number[]).includes(raw) ? (raw as SpeechRate) : 1;
}

function readCountdownSec(): number {
  const raw = readPreference(COUNTDOWN_SEC_KEY);
  if (raw === null) return DEFAULT_COUNTDOWN_SEC;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= MAX_COUNTDOWN_SEC ? value : DEFAULT_COUNTDOWN_SEC;
}

function readHoldPaceSec(): HoldPaceSec {
  const raw = Number(readPreference(HOLD_PACE_SEC_KEY));
  return (HOLD_PACE_OPTIONS as readonly number[]).includes(raw) ? (raw as HoldPaceSec) : 0;
}

function readBeepVolume(): number {
  const raw = readPreference(BEEP_VOLUME_KEY);
  if (raw === null) return 1;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 1;
}

function readTone(key: string, fallback: BeepTone): BeepTone {
  const raw = readPreference(key);
  return isBeepTone(raw) ? raw : fallback;
}

export function readNarrationSettings(): NarrationSettings {
  return {
    firstPrepSec: readFirstSetPrepSec(),
    prepSec: readNarrationPrepSec(),
    voiceEnabled: readBooleanPreference(VOICE_ENABLED_KEY, true),
    announceExercise: readBooleanPreference(EXERCISE_NAME_VOICE_KEY, true),
    workVoice: readBooleanPreference(WORK_VOICE_KEY, true),
    prepVoice: readBooleanPreference(PREP_VOICE_KEY, true),
    restVoice: readBooleanPreference(REST_VOICE_KEY, true),
    spokenCountdown: readBooleanPreference(SPOKEN_COUNTDOWN_KEY, true),
    speechRate: readSpeechRate(),
    announcementWaitSec: readAnnouncementWaitSec(),
    countdownSec: readCountdownSec(),
    halfwayCue: readBooleanPreference(HALFWAY_CUE_KEY, false),
    holdPaceSec: readHoldPaceSec(),
    beepVolume: readBeepVolume(),
    vibrate: readBooleanPreference(VIBRATE_KEY, true),
    workStartTone: readTone(WORK_START_TONE_KEY, 'go'),
    countdownTone: readTone(COUNTDOWN_TONE_KEY, 'tick'),
    finishTone: readTone(FINISH_TONE_KEY, 'done'),
  };
}

export function writeNarrationSettings(patch: Partial<NarrationSettings>): void {
  if (patch.firstPrepSec !== undefined) writeFirstSetPrepSec(patch.firstPrepSec);
  if (patch.prepSec !== undefined) writeNarrationPrepSec(patch.prepSec);
  if (patch.voiceEnabled !== undefined) writePreference(VOICE_ENABLED_KEY, String(patch.voiceEnabled));
  if (patch.announceExercise !== undefined) writePreference(EXERCISE_NAME_VOICE_KEY, String(patch.announceExercise));
  if (patch.workVoice !== undefined) writePreference(WORK_VOICE_KEY, String(patch.workVoice));
  if (patch.prepVoice !== undefined) writePreference(PREP_VOICE_KEY, String(patch.prepVoice));
  if (patch.restVoice !== undefined) writePreference(REST_VOICE_KEY, String(patch.restVoice));
  if (patch.spokenCountdown !== undefined) writePreference(SPOKEN_COUNTDOWN_KEY, String(patch.spokenCountdown));
  if (patch.speechRate !== undefined) writePreference(SPEECH_RATE_KEY, String(patch.speechRate));
  if (patch.announcementWaitSec !== undefined) {
    writePreference(ANNOUNCEMENT_WAIT_KEY, String(Math.min(MAX_ANNOUNCEMENT_WAIT_SEC, Math.max(1, Math.round(patch.announcementWaitSec)))));
  }
  if (patch.countdownSec !== undefined) {
    writePreference(COUNTDOWN_SEC_KEY, String(Math.min(MAX_COUNTDOWN_SEC, Math.max(0, Math.round(patch.countdownSec)))));
  }
  if (patch.halfwayCue !== undefined) writePreference(HALFWAY_CUE_KEY, String(patch.halfwayCue));
  if (patch.holdPaceSec !== undefined) writePreference(HOLD_PACE_SEC_KEY, String(patch.holdPaceSec));
  if (patch.beepVolume !== undefined) {
    writePreference(BEEP_VOLUME_KEY, String(Math.min(1, Math.max(0, patch.beepVolume))));
  }
  if (patch.vibrate !== undefined) writePreference(VIBRATE_KEY, String(patch.vibrate));
  if (patch.workStartTone !== undefined) writePreference(WORK_START_TONE_KEY, patch.workStartTone);
  if (patch.countdownTone !== undefined) writePreference(COUNTDOWN_TONE_KEY, patch.countdownTone);
  if (patch.finishTone !== undefined) writePreference(FINISH_TONE_KEY, patch.finishTone);
}

const exerciseNarrationKey = (exerciseId: string) => `exercise.narration.${exerciseId}`;

function parsePartialNarrationSettings(raw: string | null): Partial<NarrationSettings> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<NarrationSettings> = {};
    const intIn = (value: unknown, min: number, max: number): number | undefined => (
      typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined
    );
    const firstPrep = intIn(parsed.firstPrepSec, 0, MAX_NARRATION_FIRST_PREP_SEC);
    if (firstPrep !== undefined) out.firstPrepSec = firstPrep;
    const prep = intIn(parsed.prepSec, 0, MAX_NARRATION_PREP_SEC);
    if (prep !== undefined) out.prepSec = prep;
    if (typeof parsed.voiceEnabled === 'boolean') out.voiceEnabled = parsed.voiceEnabled;
    if (typeof parsed.announceExercise === 'boolean') out.announceExercise = parsed.announceExercise;
    if (typeof parsed.workVoice === 'boolean') out.workVoice = parsed.workVoice;
    if (typeof parsed.prepVoice === 'boolean') out.prepVoice = parsed.prepVoice;
    if (typeof parsed.restVoice === 'boolean') out.restVoice = parsed.restVoice;
    if (typeof parsed.spokenCountdown === 'boolean') out.spokenCountdown = parsed.spokenCountdown;
    if (typeof parsed.speechRate === 'number' && (SPEECH_RATES as readonly number[]).includes(parsed.speechRate)) {
      out.speechRate = parsed.speechRate as SpeechRate;
    }
    const wait = intIn(parsed.announcementWaitSec, 1, MAX_ANNOUNCEMENT_WAIT_SEC);
    if (wait !== undefined) out.announcementWaitSec = wait;
    const countdown = intIn(parsed.countdownSec, 0, MAX_COUNTDOWN_SEC);
    if (countdown !== undefined) out.countdownSec = countdown;
    if (typeof parsed.halfwayCue === 'boolean') out.halfwayCue = parsed.halfwayCue;
    if (typeof parsed.holdPaceSec === 'number' && (HOLD_PACE_OPTIONS as readonly number[]).includes(parsed.holdPaceSec)) {
      out.holdPaceSec = parsed.holdPaceSec as HoldPaceSec;
    }
    if (typeof parsed.beepVolume === 'number' && Number.isFinite(parsed.beepVolume) && parsed.beepVolume >= 0 && parsed.beepVolume <= 1) {
      out.beepVolume = parsed.beepVolume;
    }
    if (typeof parsed.vibrate === 'boolean') out.vibrate = parsed.vibrate;
    if (isBeepTone(parsed.workStartTone)) out.workStartTone = parsed.workStartTone;
    if (isBeepTone(parsed.countdownTone)) out.countdownTone = parsed.countdownTone;
    if (isBeepTone(parsed.finishTone)) out.finishTone = parsed.finishTone;
    return out;
  } catch {
    return {};
  }
}

/**
 * Returns the narration settings remembered for a specific exercise, falling back to the user's
 * global narration settings for any fields not customized on this exercise.
 */
export function readExerciseNarrationSettings(exerciseId: string): NarrationSettings {
  return { ...readNarrationSettings(), ...parsePartialNarrationSettings(readPreference(exerciseNarrationKey(exerciseId))) };
}

/**
 * Persists changes to a specific exercise's remembered narration settings (merged over any
 * existing overrides for that exercise).
 */
export function writeExerciseNarrationSettings(exerciseId: string, patch: Partial<NarrationSettings>): void {
  const existing = parsePartialNarrationSettings(readPreference(exerciseNarrationKey(exerciseId)));
  writePreference(exerciseNarrationKey(exerciseId), JSON.stringify({ ...existing, ...patch }));
}
