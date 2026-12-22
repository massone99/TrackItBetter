import {
  DEFAULT_ANNOUNCEMENT_WAIT_SEC,
  DEFAULT_COUNTDOWN_SEC,
  writeExerciseNarrationSettings,
  writeNarrationSettings,
  type HoldPaceSec,
  type NarrationSettings,
  type SpeechRate,
} from './settings';
import {
  NarrationAudioEditor,
  NarrationSectionToggle,
  NarrationVoiceEditor,
  summarizeAudioSettings,
  summarizeVoiceSettings,
} from './NarrationConfigEditor';
import { useKeepAwake } from 'expo-keep-awake';
import type { Href } from 'expo-router';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Animated, BackHandler, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useAppInsets } from '../../shared/layout/useAppInsets';
import { type MobilitySegment, type MobilitySide } from '../../domain/mobilityPlan';
import { openReferenceVideo } from '../exercises/ReferenceLinkSheet';
import { WorkoutStopwatch } from '../session/WorkoutStopwatch';
import { ActionButton, Icon, IconButton, PageHeading, Screen, Sheet, Stepper, tapFeedback, Text } from '../../shared/components/ui';
import { useAnimationSettings } from '../../shared/settings/AnimationProvider';
import { readPreference, writePreference } from '../../shared/settings/preferences';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { formatClock } from '../../shared/utils/format';
import { playBeep, type BeepTone } from '../../shared/audio/beeps';
import { goBack } from '../../shared/navigation/goBack';
import { radii, spacing } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';
import { Unfold } from '../../shared/components/Unfold';



/** How long an announcement may take to start before it is spoken again. */
const RETRY_AFTER_MS = 1500;

export interface NarrationDrill { name: string; cue: string | null; demoUrl: string | null; rounds: number }
export interface NarrationRecord { stepIndex: number; round?: number; side: MobilitySide | null; seconds: number | null; reps: number | null; completedAt: Date; setIds?: string[] }
type Performed = NarrationRecord;

export interface NarrationPlayerProps {
  /** Where the unfinished position is kept, so a closed app resumes. */
  draftKey: string;
  title: string;
  segments: MobilitySegment[];
  drills: NarrationDrill[];
  /** Where to go when the session is discarded. */
  exitHref: Href;
  /** Voice for this run; without it the saved preference decides. */
  initialVoice?: boolean;
  announcementWaitSec?: number;
  workVoice?: boolean;
  prepVoice?: boolean;
  restVoice?: boolean;
  /** Whether spoken cues include the exercise name in prep and work announcements. */
  announceExercise?: boolean;
  spokenCountdown?: boolean;
  speechRate?: SpeechRate;
  countdownSec?: number;
  halfwayCue?: boolean;
  holdPaceSec?: HoldPaceSec;
  beepVolume?: number;
  vibrate?: boolean;
  workStartTone?: BeepTone;
  countdownTone?: BeepTone;
  finishTone?: BeepTone;
  /** Exposes a top-bar button to tweak voice, countdown, and beep settings mid-session. */
  showSettings?: boolean;
  /** When narrating a single exercise, mid-session setting changes are also remembered for it. */
  exerciseId?: string;
  editablePrescription?: boolean;
  alternatingSides?: boolean;
  /** Saves what was done; rejecting shows the save error and lets the user retry. */
  onSave: (records: NarrationRecord[], startedAt: Date) => Promise<void>;
  /** Called as soon as a work segment is confirmed (countdown over or "done"), so the sets follow the user's position. */
  onSegmentDone?: (record: NarrationRecord) => void;
  /** Called when the user steps back onto a segment already confirmed: its sets are open again. */
  onSegmentReopened?: (setIds: string[]) => void;
  /** Leaves a resumable workout after queued set writes settle. */
  onLeave?: (records: NarrationRecord[]) => Promise<void>;
  onDiscard?: () => void;
}

/** Identifies a plan, so a saved position is only resumed on the very plan it was saved for. */
function planSignature(segments: readonly MobilitySegment[]): string {
  return segments.map((s) => (s.kind === 'work' ? `w${s.stepIndex}.${s.round}.${s.side ?? ''}.${s.setIds?.join('+') ?? ''}` : `${s.kind}${s.stepIndex}.${s.durationSec}`)).join('|');
}

function readDraft(key: string, signature: string): { records: [number, Performed][]; index: number; startedAt: number; prescriptions?: [number, number][] } | null {
  try {
    const value = JSON.parse(readPreference(key) ?? 'null');
    if (!value || !Array.isArray(value.records) || value.records.length === 0 || value.signature !== signature) return null;
    return { ...value, records: value.records.map(([key, row]: [number, Performed]) => [key, { ...row, completedAt: new Date(row.completedAt) }]) };
  } catch { return null; }
}

/**
 * Picks the segment to resume on: if nothing was completed yet, restart at 0 so the first-set prep
 * runs again; if resuming on a work segment preceded by a prep, step back to the prep countdown.
 */
function resumeIndex(segments: readonly MobilitySegment[], draft: ReturnType<typeof readDraft>): number {
  if (!draft || draft.records.length === 0) return 0;
  const raw = draft.index;
  if (!Number.isInteger(raw) || raw <= 0 || raw >= segments.length) return 0;
  return segments[raw]?.kind === 'work' && segments[raw - 1]?.kind === 'prep' ? raw - 1 : raw;
}

export function NarrationPlayer({
  draftKey,
  title,
  segments,
  drills,
  exitHref,
  initialVoice,
  announcementWaitSec: initialWaitSec = DEFAULT_ANNOUNCEMENT_WAIT_SEC,
  workVoice: initialWorkVoice = true,
  prepVoice: initialPrepVoice = true,
  restVoice: initialRestVoice = true,
  announceExercise: initialAnnounceExercise = true,
  spokenCountdown: initialSpokenCountdown = true,
  speechRate: initialSpeechRate = 1,
  countdownSec: initialCountdownSec = DEFAULT_COUNTDOWN_SEC,
  halfwayCue: initialHalfwayCue = false,
  holdPaceSec: initialHoldPaceSec = 0,
  beepVolume: initialBeepVolume = 1,
  vibrate: initialVibrate = true,
  workStartTone: initialWorkStartTone = 'go',
  countdownTone: initialCountdownTone = 'tick',
  finishTone: initialFinishTone = 'done',
  showSettings = false,
  exerciseId,
  editablePrescription = false,
  alternatingSides = false,
  onSave,
  onSegmentDone,
  onSegmentReopened,
  onLeave,
  onDiscard,
  checkPairs = true,
}: NarrationPlayerProps & { checkPairs?: boolean }) {
  useKeepAwake();
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const { speed, reducedMotion } = useAnimationSettings();
  const calm = reducedMotion || speed === 'off';
  const insets = useAppInsets();
  const [signature] = useState(() => planSignature(segments));
  const [index, setIndex] = useState(() => resumeIndex(segments, readDraft(draftKey, signature)));
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [pausedRemaining, setPausedRemaining] = useState<number | null>(null);
  // Set when the speech engine reports an error, so a silent player says why.
  const [voiceFailed, setVoiceFailed] = useState(false);
  const [announcingMs, setAnnouncingMs] = useState<number | null>(null);
  const announceToken = useRef(0);
  const speechGeneration = useRef(0);
  const halfwayFiredFor = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [performed, setPerformed] = useState<Map<number, Performed>>(() => new Map(readDraft(draftKey, signature)?.records ?? []));
  const [prescriptions, setPrescriptions] = useState(() => new Map(readDraft(draftKey, signature)?.prescriptions ?? []));
  const [editingPrescription, setEditingPrescription] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsVoiceOpen, setSettingsVoiceOpen] = useState(true);
  const [settingsAudioOpen, setSettingsAudioOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [liveConfig, setLiveConfig] = useState<NarrationSettings>(() => ({
    firstPrepSec: 0,
    prepSec: 0,
    voiceEnabled: initialVoice ?? true,
    announceExercise: initialAnnounceExercise,
    workVoice: initialWorkVoice,
    prepVoice: initialPrepVoice,
    restVoice: initialRestVoice,
    spokenCountdown: initialSpokenCountdown,
    speechRate: initialSpeechRate,
    announcementWaitSec: initialWaitSec,
    countdownSec: initialCountdownSec,
    halfwayCue: initialHalfwayCue,
    holdPaceSec: initialHoldPaceSec,
    beepVolume: initialBeepVolume,
    vibrate: initialVibrate,
    workStartTone: initialWorkStartTone,
    countdownTone: initialCountdownTone,
    finishTone: initialFinishTone,
  }));
  const voice = liveConfig.voiceEnabled;
  const {
    announcementWaitSec,
    workVoice,
    prepVoice,
    restVoice,
    announceExercise,
    spokenCountdown,
    speechRate,
    countdownSec,
    halfwayCue,
    holdPaceSec,
    beepVolume,
    vibrate,
    workStartTone,
    countdownTone,
    finishTone,
  } = liveConfig;
  const updateLiveConfig = useCallback((patch: Partial<NarrationSettings>) => {
    setLiveConfig((current) => ({ ...current, ...patch }));
    if (showSettings) {
      writeNarrationSettings(patch);
      if (exerciseId) writeExerciseNarrationSettings(exerciseId, patch);
    }
    if (patch.voiceEnabled === false) void Speech.stop();
  }, [showSettings, exerciseId]);
  const cueBeep = useCallback((tone: BeepTone) => {
    if (beepVolume === 1 && vibrate) playBeep(tone);
    else playBeep(tone, { volume: beepVolume, vibrate });
  }, [beepVolume, vibrate]);
  const [initialStart] = useState(() => new Date(readDraft(draftKey, signature)?.startedAt ?? Date.now()));
  const startedAt = useRef(initialStart);
  const finished = useRef(false);
  const started = useRef(false);
  const pausedByEnd = useRef(false);
  const [timerPulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!finished.current) writePreference(draftKey, JSON.stringify({ records: [...performed], index, prescriptions: [...prescriptions], startedAt: startedAt.current.getTime(), signature }));
  }, [draftKey, performed, index, prescriptions, signature]);

  useEffect(() => () => { announceToken.current += 1; speechGeneration.current += 1; void Speech.stop(); }, []);

  const segment = segments[index] as MobilitySegment | undefined;
  const prescription = prescriptions.get(index);
  const paused = pausedRemaining !== null;
  const remainingMs = paused ? pausedRemaining : announcingMs ?? (endsAt === null ? null : Math.max(0, endsAt - now));

  useEffect(() => {
    if (paused || endsAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [paused, endsAt]);

  // `onDone` runs once when the speech ends (or is cut off, fails, or takes too long); at once without voice.
  const speak = useCallback((text: string, onDone?: () => void) => {
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      clearTimeout(fallback);
      onDone?.();
    };
    const fallback = setTimeout(settle, announcementWaitSec * 1000);
    if (!voice || !text) { settle(); return; }
    // Stop and speak are separate native calls: speaking only once the stop has finished keeps a late
    // stop from flushing the new announcement, which would start the countdown in silence.
    const language = i18n.resolvedLanguage === 'it' ? 'it-IT' : 'en-US';
    let started = false;
    // Every new utterance (or leaving the player) makes the pending retry of an older one obsolete.
    const generation = ++speechGeneration.current;
    const options = { language, rate: speechRate, onStart: () => { started = true; setVoiceFailed(false); }, onDone: settle, onStopped: settle, onError: () => { setVoiceFailed(true); settle(); } };
    const say = () => {
      if (settled || speechGeneration.current !== generation) return;
      Speech.speak(text, options);
      // An utterance that never starts (flushed by a stop in flight) is spoken once more, unless speech is under way.
      setTimeout(() => {
        if (started || settled || speechGeneration.current !== generation) return;
        void Speech.isSpeakingAsync().then((speaking) => {
          if (!speaking && !started && !settled && speechGeneration.current === generation) Speech.speak(text, options);
        }, () => undefined);
      }, RETRY_AFTER_MS);
    };
    Speech.stop().then(say, say);
  }, [voice, i18n.resolvedLanguage, announcementWaitSec, speechRate]);

  const finish = useCallback(async (records: Map<number, Performed>) => {
    if (finished.current) return;
    // A workout narrates what the workout already holds (one side may be done already): no pair check there.
    const missing = checkPairs && [...records.values()].find((row) => row.side && ![...records.values()].some((other) => other.stepIndex === row.stepIndex && other.round === row.round && other.side && other.side !== row.side));
    if (missing) {
      const missingIndex = segments.findIndex((s) => s.kind === 'work' && s.stepIndex === missing.stepIndex && s.round === missing.round && s.side !== missing.side);
      Alert.alert(t('logger.pairIncompleteTitle'), t('logger.pairIncompleteBody', { name: drills[missing.stepIndex]?.name ?? '', number: missing.round, side: t(missing.side === 'left' ? 'logger.sideRight' : 'logger.sideLeft') }));
      if (missingIndex >= 0) {
        const target = segments[missingIndex];
        announceToken.current += 1;
        setIndex(missingIndex); setEndsAt(null); setAnnouncingMs(null);
        setPausedRemaining(target.kind === 'work' && target.mode === 'hold' ? (target.durationSec ?? 0) * 1000 : null);
      }
      return;
    }
    void Speech.stop();
    const ordered = [...records.values()].sort((x, y) => x.completedAt.getTime() - y.completedAt.getTime());
    if (ordered.length === 0) { goBack(exitHref); return; }
    // Marked finished only once saved, so a failed save can be retried instead of locking the session.
    finished.current = true;
    try {
      await onSave(ordered, startedAt.current);
    } catch {
      finished.current = false;
      Alert.alert(t('history.saveError'));
      return;
    }
    writePreference(draftKey, 'null');
  }, [segments, drills, draftKey, exitHref, onSave, t, checkPairs]);

  const goTo = useCallback((next: number, records: Map<number, Performed>) => {
    if (next >= segments.length) {
      cueBeep(finishTone);
      void finish(records);
      return;
    }
    const target = segments[next];
    setIndex(next);
    setPausedRemaining(null);
    const timed = target.kind !== 'work' || target.mode === 'hold';
    const edited = prescriptions.get(next);
    const seconds = target.kind === 'work' ? edited ?? target.durationSec ?? 0 : target.durationSec;
    // The countdown starts when the announcement ends, so speaking never eats into the time.
    const token = announceToken.current + 1;
    announceToken.current = token;
    setEndsAt(null);
    setAnnouncingMs(timed ? seconds * 1000 : null);
    const startCountdown = () => {
      if (!timed || announceToken.current !== token) return;
      setAnnouncingMs(null);
      setEndsAt(Date.now() + seconds * 1000);
      setNow(Date.now());
    };
    const preparation = target.kind === 'prep' || target.kind === 'switch';
    if (target.kind === 'work') cueBeep(workStartTone);
    else if (preparation && (!voice || !prepVoice)) {
      // Short preparations already start with the countdown's first tick.
      if (seconds > countdownSec) cueBeep(countdownTone);
    } else tapFeedback();
    // The rest between two intervals of a timed block (or muted rest) is silent: the countdown starts at once.
    if ((target.kind === 'work' && !workVoice) || (preparation && !prepVoice) || (target.kind === 'rest' && (target.brief || !restVoice))) {
      speechGeneration.current += 1;
      void Speech.stop();
      startCountdown();
      return;
    }
    if (target.kind === 'work') {
      const drill = drills[target.stepIndex];
      const side = target.side === 'left' ? t('mobility.left') : target.side === 'right' ? t('mobility.right') : '';
      const count = edited ?? target.reps;
      const reps = target.mode === 'reps' && count ? t('narration.repsSpoken', { count }) : '';
      // A chained interval (or muted exercise name) repeats only side and reps, skipping the exercise name.
      const name = announceExercise && !(target.brief && reps) ? drill?.name : '';
      speak([name, side, reps].filter(Boolean).join('. '), startCountdown);
    } else if (target.kind === 'switch') {
      speak(t('mobility.switchLabel'), startCountdown);
    } else if (target.kind === 'rest') {
      speak(t('narration.restFor', { count: target.durationSec }), startCountdown);
    } else {
      // A countdown before a drill names what comes next (and which set), so there is time to get into position.
      const upcoming = segments.slice(next).find((item): item is Extract<MobilitySegment, { kind: 'work' }> => item.kind === 'work');
      const rounds = drills[target.stepIndex]?.rounds ?? 1;
      const name = drills[target.stepIndex]?.name ?? '';
      const prompt = announceExercise
        ? (upcoming && rounds > 1 ? t('narration.getReadySet', { name, number: upcoming.round, total: rounds }) : t('mobility.getReadyFor', { name }))
        : (upcoming && rounds > 1 ? t('narration.getReadySetNoName', { number: upcoming.round, total: rounds }) : t('mobility.getReady'));
      speak(prompt, startCountdown);
    }
  }, [segments, drills, finish, speak, t, workVoice, prepVoice, restVoice, announceExercise, voice, prescriptions, cueBeep, workStartTone, countdownTone, countdownSec, finishTone]);

  // Starts the first segment once the drill names are known, so the first cue can name the drill.
  useEffect(() => {
    if (started.current || segments.length === 0 || drills.length === 0) return;
    started.current = true;
    goTo(index, performed);
  }, [segments, drills, goTo, index, performed]);

  const completeCurrent = useCallback((records: Map<number, Performed>) => {
    if (!segment) return records;
    if (segment.kind !== 'work') return records;
    const next = new Map(records);
    next.set(index, { stepIndex: segment.stepIndex, round: segment.round, side: segment.side, seconds: segment.mode === 'hold' ? prescription ?? segment.durationSec : null, reps: segment.mode === 'reps' ? prescription ?? segment.reps : null, completedAt: new Date(), setIds: segment.setIds });
    return next;
  }, [segment, index, prescription]);

  // Timed segments advance on their own when the countdown reaches zero.
  useEffect(() => {
    if (!segment || paused || remainingMs === null || remainingMs > 0 || finished.current) return;
    const records = completeCurrent(performed);
    setPerformed(records);
    if (records !== performed) {
      if (segment.kind === 'work' && segment.mode === 'hold' && index + 1 < segments.length) cueBeep(finishTone);
      onSegmentDone?.(records.get(index)!);
    }
    goTo(index + 1, records);
  }, [segment, paused, remainingMs, completeCurrent, performed, goTo, index, onSegmentDone, segments.length, cueBeep, finishTone]);

  // Countdown warning ticks (and optional spoken numbers) during the last `countdownSec` seconds.
  const secondsLeft = remainingMs === null ? null : Math.ceil(remainingMs / 1000);
  const countingIn = segment !== undefined && (
    segment.kind === 'rest'
    || (segment.kind === 'work' && segment.mode === 'hold' && workVoice)
    || (segment.kind !== 'work' && prepVoice)
  );
  useEffect(() => {
    if (countdownSec <= 0 || secondsLeft === null || secondsLeft <= 0 || secondsLeft > countdownSec || paused || announcingMs !== null) return;
    cueBeep(countdownTone);
    // A spoken number never cuts an announcement still in progress.
    if (!spokenCountdown || !countingIn || !voice) return;
    let current = true;
    const sayNumber = (speaking: boolean) => { if (current && !speaking) speak(String(secondsLeft)); };
    void Speech.isSpeakingAsync().then(sayNumber, () => sayNumber(false));
    return () => { current = false; };
  }, [index, secondsLeft, paused, announcingMs, countdownSec, countdownTone, cueBeep, spokenCountdown, countingIn, speak, voice]);

  // Halfway and periodic pace cues during timed holds.
  const holdTotalSec = segment?.kind === 'work' && segment.mode === 'hold' ? (prescription ?? segment.durationSec ?? 0) : 0;
  useEffect(() => {
    if (holdTotalSec <= 0 || secondsLeft === null || secondsLeft <= 0 || paused || announcingMs !== null) return;
    const halfwaySec = Math.floor(holdTotalSec / 2);
    if (halfwayCue && holdTotalSec >= 10 && halfwaySec > countdownSec && secondsLeft === halfwaySec && halfwayFiredFor.current !== index) {
      halfwayFiredFor.current = index;
      cueBeep('bell');
      if (voice && workVoice) speak(t('narration.halfway'));
      return;
    }
    if (holdPaceSec > 0 && secondsLeft > countdownSec) {
      const elapsedSec = holdTotalSec - secondsLeft;
      if (elapsedSec > 0 && elapsedSec % holdPaceSec === 0) cueBeep(countdownTone);
    }
  }, [index, holdTotalSec, secondsLeft, paused, announcingMs, halfwayCue, holdPaceSec, countdownSec, cueBeep, countdownTone, voice, workVoice, speak, t]);

  const togglePause = () => {
    if (remainingMs === null) return;
    if (paused) {
      setEndsAt(Date.now() + (pausedRemaining ?? 0));
      setPausedRemaining(null);
      setNow(Date.now());
    } else {
      // Pausing also drops an announcement still being spoken: resuming starts the countdown at once.
      announceToken.current += 1;
      setAnnouncingMs(null);
      setPausedRemaining(remainingMs);
      void Speech.stop();
    }
  };
  const addTen = () => {
    if (paused) setPausedRemaining((value) => (value ?? 0) + 10_000);
    else if (announcingMs !== null) setAnnouncingMs(announcingMs + 10_000);
    else if (endsAt !== null) setEndsAt(endsAt + 10_000);
  };
  const skip = () => {
    const next = index + 1;
    const skipRest = editablePrescription && segment?.kind === 'work' && segment.mode === 'reps' && segments[next]?.kind === 'rest';
    goTo(skipRest ? next + 1 : next, performed);
  };
  const doneReps = () => {
    const records = completeCurrent(performed);
    setPerformed(records);
    if (records !== performed) onSegmentDone?.(records.get(index)!);
    goTo(index + 1, records);
  };
  const back = () => {
    for (let candidate = index - 1; candidate >= 0; candidate -= 1) {
      if (segments[candidate].kind === 'work') {
        const records = new Map(performed);
        records.delete(candidate);
        const reopened = segments[candidate];
        if (reopened.kind === 'work' && reopened.setIds?.length && performed.has(candidate)) onSegmentReopened?.(reopened.setIds);
        setPerformed(records);
        goTo(candidate, records);
        return;
      }
    }
    if (index > 0 && segments[0]?.kind === 'prep') goTo(0, performed);
  };
  const toggleVoice = () => {
    updateLiveConfig({ voiceEnabled: !voice });
  };
  const openSettings = () => {
    if (!paused && remainingMs !== null) togglePause();
    setSettingsOpen(true);
  };
  const openEnding = () => {
    if (!paused && remainingMs !== null) {
      togglePause();
      pausedByEnd.current = true;
    }
    setEnding(true);
  };
  const closeEnding = () => {
    setEnding(false);
    if (pausedByEnd.current) {
      pausedByEnd.current = false;
      if (paused) togglePause();
    }
  };
  const backHandlerRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    backHandlerRef.current = () => {
      if (ending || settingsOpen || editingPrescription) return false;
      openEnding();
      return true;
    };
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => backHandlerRef.current());
    return () => subscription.remove();
  }, []);

  const repsMode = segment?.kind === 'work' && segment.mode === 'reps';
  useEffect(() => {
    if (calm || !segment || repsMode || countdownSec <= 0 || secondsLeft === null || secondsLeft <= 0 || secondsLeft > countdownSec || paused || announcingMs !== null) return;
    timerPulse.setValue(1.07);
    Animated.spring(timerPulse, {
      toValue: 1,
      friction: 6,
      tension: 180,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [index, secondsLeft, paused, announcingMs, countdownSec, calm, segment, repsMode, timerPulse]);

  if (!segment) return <Screen backdrop={null}><PageHeading title={t('mobility.title')} subtitle={t('narration.nothingToDo')} /></Screen>;

  const workSegments = segments.map((item, position) => ({ item, position })).filter(({ item }) => item.kind === 'work');
  const drill = drills[segment.stepIndex];
  const rounds = drill?.rounds ?? 1;
  const label = segment.kind === 'prep'
    ? t('mobility.getReady')
    : segment.kind === 'work'
      ? (segment.mode === 'hold' ? t('mobility.holdLabel') : t('mobility.repsLabel'))
      : segment.kind === 'rest' ? t('mobility.restLabel') : segment.kind === 'switch' ? t('mobility.switchLabel') : t('mobility.transitionLabel');
  const nextWork = workSegments.find(({ position }) => position > index);
  const nextName = nextWork && nextWork.item.stepIndex !== segment.stepIndex ? drills[nextWork.item.stepIndex]?.name : null;
  const isWork = segment.kind === 'work';
  const targetValue = isWork ? prescription ?? segment.reps ?? segment.durationSec ?? 0 : 0;
  const totalMs = (isWork ? (repsMode ? 0 : targetValue) : segment.durationSec) * 1000;
  const progress = totalMs > 0 && remainingMs !== null ? 1 - remainingMs / totalMs : 0;
  const background = isWork ? palette.hero : palette.background;
  const ink = isWork ? palette.heroText : palette.text;
  const soft = isWork ? palette.heroTextMuted : palette.textMuted;
  const upcoming = nextWork?.item;
  const upcomingRounds = upcoming ? (drills[upcoming.stepIndex]?.rounds ?? 1) : 1;
  const upcomingEdited = nextWork ? prescriptions.get(nextWork.position) : undefined;
  const upcomingTarget = !isWork && upcoming?.kind === 'work'
    ? (upcoming.mode === 'hold'
      ? formatClock(upcomingEdited ?? upcoming.durationSec ?? 0)
      : (upcomingEdited ?? upcoming.reps) != null
        ? t('mobility.repsValue', { count: upcomingEdited ?? upcoming.reps ?? 0 })
        : null)
    : null;
  const visibleSide = isWork ? segment.side : alternatingSides && upcoming?.kind === 'work' ? upcoming.side : null;
  const sideName = visibleSide ? t(visibleSide === 'left' ? 'mobility.left' : 'mobility.right') : null;
  const sideLabel = sideName && (isWork ? sideName : t('mobility.nextUp', { name: sideName }));

  return (
    <View style={[styles.root, { backgroundColor: background, paddingTop: Math.max(insets.top, 14) + 6, paddingBottom: insets.bottom + 18 }]}>
      <View style={[styles.ribbon, { borderBottomColor: isWork ? palette.heroOverlay : palette.border }]}>
        <View style={styles.topBar}>
          <IconButton icon="close" label={t('mobility.endTitle')} tone="plain" color={ink} onPress={openEnding} />
          {largeText && showSettings ? (
            <View style={styles.topSpacer} />
          ) : (
            <Text style={[styles.routineName, { color: soft }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{title}</Text>
          )}
          {showSettings ? <IconButton icon="options-outline" label={t('narration.settingsTitle')} tone="plain" color={ink} onPress={openSettings} /> : null}
          <IconButton icon={voice ? 'volume-high' : 'volume-mute-outline'} label={t('mobility.voice')} tone="plain" color={ink} onPress={toggleVoice} />
        </View>
        {largeText && showSettings ? (
          <Text style={[styles.routineNameFull, { color: soft }]} numberOfLines={1}>{title}</Text>
        ) : null}

        <View style={styles.railRow}>
          <WorkoutStopwatch startedAt={initialStart} size={16} bare color={soft} iconColor={soft} />
        </View>

        <View style={styles.segmentsBar}>
          {workSegments.map(({ position }) => (
            <View key={position} style={[styles.segmentTrack, { backgroundColor: isWork ? palette.heroOverlay : palette.surfaceMuted }]}>
              <View style={[styles.segmentFill, {
                backgroundColor: isWork ? palette.heroText : palette.accent,
                width: position < index ? '100%' : position === index ? `${Math.round(progress * 100)}%` : '0%',
              }]} />
            </View>
          ))}
        </View>
      </View>

      <ScrollView style={styles.centerScroll} contentContainerStyle={styles.center} showsVerticalScrollIndicator={false}>
        <Text style={[styles.phase, { color: soft }]}>{label}</Text>
        <Text style={[styles.drillName, { color: ink }]}>{drill?.name}</Text>
        <View style={styles.badges}>
          {sideLabel ? <Badge text={sideLabel} dark={isWork} /> : null}
          {rounds > 1 && isWork ? <Badge text={t('mobility.round', { round: segment.round, rounds })} dark={isWork} /> : null}
          {!isWork && upcomingTarget ? <Badge text={upcomingTarget} dark={false} /> : null}
          {!isWork && upcoming?.kind === 'work' && upcomingRounds > 1 ? <Badge text={t('mobility.round', { round: upcoming.round, rounds: upcomingRounds })} dark={false} /> : null}
        </View>
        {repsMode ? (
          <Text style={[styles.timer, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{t('mobility.repsValue', { count: targetValue })}</Text>
        ) : (
          <Animated.View style={{ width: '100%', transform: [{ scale: timerPulse }] }}>
            <Text accessibilityLiveRegion="polite" style={[styles.timer, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>{formatClock((remainingMs ?? 0) / 1000 + 0.999)}</Text>
          </Animated.View>
        )}
        {editablePrescription && isWork ? (
          <ControlButton icon="create-outline" label={t('narration.editPrescription')} dark onPress={() => {
            if (!repsMode && !paused) togglePause();
            setEditingPrescription(true);
          }} />
        ) : null}
        {drill?.cue && (isWork || segment.kind === 'prep') ? <Text style={[styles.cue, { color: soft }]}>{drill.cue}</Text> : null}
        {drill?.demoUrl ? (
          <Pressable accessibilityRole="link" accessibilityLabel={t('logger.referenceOpen')} onPress={() => openReferenceVideo(drill.demoUrl!)} style={pressable(styles.reference)}>
            <Icon name="play-circle-outline" size={18} color={ink} />
            <Text style={[styles.referenceText, { color: ink }]}>{t('logger.referenceOpen')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      {voice && voiceFailed ? <Text accessibilityLiveRegion="polite" style={[styles.nextUp, { color: palette.warning }]}>{t('narration.voiceUnavailable')}</Text> : null}
      <Text style={[styles.nextUp, { color: soft }]}>{nextName ? t('mobility.nextUp', { name: nextName }) : !nextWork ? t('mobility.lastOne') : ' '}</Text>

      <View style={styles.controls}>
        <ControlButton icon="play-skip-back" label={t('mobility.back')} onPress={back} dark={isWork} />
        {repsMode ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('mobility.done')} onPress={doneReps} style={pressable([styles.mainButton, { backgroundColor: isWork ? palette.heroText : palette.accent }])}>
            <Icon name="checkmark" size={34} color={isWork ? palette.hero : palette.accentText} />
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={paused ? t('mobility.resume') : t('mobility.pause')} onPress={togglePause} style={pressable([styles.mainButton, { backgroundColor: isWork ? palette.heroText : palette.accent }])}>
            <Icon name={paused ? 'play' : 'pause'} size={32} color={isWork ? palette.hero : palette.accentText} />
          </Pressable>
        )}
        {alternatingSides && repsMode ? <View style={styles.sideButton} /> : (
          <ControlButton icon="play-skip-forward" label={t('mobility.skip')} onPress={skip} dark={isWork} />
        )}
      </View>
      {repsMode ? <View style={styles.addTenSpacer} /> : (
        <Pressable accessibilityRole="button" accessibilityLabel={t('mobility.addTen')} onPress={addTen} style={pressable(styles.addTen)}>
          <Text style={[styles.addTenText, { color: soft }]}>{t('mobility.addTen')}</Text>
        </Pressable>
      )}

      {editablePrescription && isWork ? (
        <Sheet visible={editingPrescription} onClose={() => setEditingPrescription(false)} title={t('narration.editPrescription')}>
          <Stepper layout="row" editable clock={!repsMode} label={t(repsMode ? 'metric.reps' : 'metric.time')} value={targetValue} min={repsMode ? 0 : 1}
            display={repsMode ? String(targetValue) : formatClock(targetValue)} max={Math.max(999, targetValue)}
            onChange={(value) => {
              const secondsOrReps = Math.round(value);
              setPrescriptions((current) => new Map(current).set(index, secondsOrReps));
              if (!repsMode) setPausedRemaining(Math.max(0, secondsOrReps * 1000 - (totalMs - (remainingMs ?? totalMs))));
            }} />
        </Sheet>
      ) : null}

      {showSettings ? (
        <Sheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title={t('narration.settingsTitle')}>
          <View style={styles.settingsBody}>
            <NarrationSectionToggle
              icon={voice ? 'volume-high-outline' : 'volume-mute-outline'}
              title={t('narration.voiceSection')}
              summary={summarizeVoiceSettings(liveConfig, t)}
              expanded={settingsVoiceOpen}
              onToggle={() => setSettingsVoiceOpen((open) => !open)}
            />
            {settingsVoiceOpen ? <Unfold><NarrationVoiceEditor settings={liveConfig} onChange={updateLiveConfig} /></Unfold> : null}
            <NarrationSectionToggle
              icon="options-outline"
              title={t('narration.audioSection')}
              summary={summarizeAudioSettings(liveConfig, t)}
              expanded={settingsAudioOpen}
              onToggle={() => setSettingsAudioOpen((open) => !open)}
            />
            {settingsAudioOpen ? <Unfold><NarrationAudioEditor settings={liveConfig} onChange={updateLiveConfig} /></Unfold> : null}
          </View>
        </Sheet>
      ) : null}

      <Sheet
        visible={ending}
        onClose={closeEnding}
        title={t('mobility.endTitle')}
        body={performed.size > 0 ? t('mobility.endBody', { count: performed.size }) : undefined}
      >
        {performed.size > 0 ? <ActionButton icon="checkmark" label={t('mobility.endSave')} onPress={() => { setEnding(false); void finish(performed); }} /> : null}
        {onLeave ? (
          <ActionButton icon="list-outline" label={t('emom.showWorkout')} secondary onPress={() => {
            void onLeave([...performed.values()]).then(() => goBack(exitHref), () => Alert.alert(t('history.saveError')));
          }} />
        ) : null}
        <ActionButton label={t('mobility.keepGoing')} secondary onPress={closeEnding} />
        <ActionButton label={t('mobility.endDiscard')} variant="danger" onPress={() => { finished.current = true; void Speech.stop(); writePreference(draftKey, 'null'); onDiscard?.(); goBack(exitHref); }} />
      </Sheet>
    </View>
  );
}

function Badge({ text, dark }: { text: string; dark: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <View style={[styles.badge, { backgroundColor: dark ? palette.heroOverlay : palette.accentSoft }]}>
      <Text style={[styles.badgeText, { color: dark ? palette.heroText : palette.accentStrong }]}>{text}</Text>
    </View>
  );
}

function ControlButton({ icon, label, onPress, dark }: { icon: 'play-skip-back' | 'play-skip-forward' | 'create-outline'; label: string; onPress: () => void; dark: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => { tapFeedback(); onPress(); }}
      style={({ pressed }) => [styles.sideButton, { backgroundColor: dark ? palette.heroOverlay : palette.surfaceMuted, opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name={icon} size={22} color={dark ? palette.heroText : palette.text} />
    </Pressable>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20 },
  ribbon: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: spacing.sm, gap: spacing.xs },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginHorizontal: -8 },
  topSpacer: { flex: 1 },
  routineName: { flex: 1, textAlign: 'center', fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  routineNameFull: { textAlign: 'center', fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  railRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  segmentsBar: { flexDirection: 'row', gap: 3, marginTop: spacing.xs },
  segmentTrack: { flex: 1, height: 4, borderRadius: radii.small, overflow: 'hidden' },
  segmentFill: { height: '100%', borderRadius: radii.small },
  centerScroll: { flex: 1 },
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 16 },
  phase: { fontFamily: fonts.semibold, fontSize: 17 },
  drillName: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, textAlign: 'center' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, minHeight: 30 },
  badge: { paddingHorizontal: 12, minHeight: 30, borderRadius: radii.pill, justifyContent: 'center' },
  badgeText: { fontFamily: fonts.semibold, fontSize: 14 },
  timer: { width: '100%', textAlign: 'center', fontFamily: fonts.display, fontSize: 104, lineHeight: 114, fontVariant: ['tabular-nums'] },
  cue: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 420 },
  reference: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingVertical: 10 },
  referenceText: { fontFamily: fonts.semibold, fontSize: 15, textDecorationLine: 'underline' },
  nextUp: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, marginBottom: 18 },
  // Gap kept small enough that the three buttons fit a 360 dp phone at the 130 % interface size.
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  mainButton: { width: 84, height: 84, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  sideButton: { width: 58, height: 58, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  addTen: { alignSelf: 'center', minHeight: 48, justifyContent: 'center', paddingVertical: 12, paddingHorizontal: 20 },
  addTenText: { fontFamily: fonts.semibold, fontSize: 16 },
  addTenSpacer: { height: 44 },
  settingsBody: { gap: spacing.md },
});
