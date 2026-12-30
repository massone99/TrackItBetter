import { formatRpe } from '../../src/domain/rpe';
import { ExerciseSwipeArea } from '../../src/features/session/ExerciseSwipeArea';
import { displayWorkoutName } from '../../src/features/session/workoutName';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { useTranslation } from 'react-i18next';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, BackHandler, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { HeroLivePulse, useSpringPress } from '../../src/shared/components/Motion';
import { useMotion } from '../../src/shared/components/useMotion';
import { groupSets, completedSetCount } from '../../src/domain/setPairs';
import { ExercisePicker, type ExerciseChoice } from '../../src/features/exercises/ExercisePicker';
import { ReferenceLinkSheet } from '../../src/features/exercises/ReferenceLinkSheet';
import { openExercisePage } from '../../src/features/exercises/openExercise';
import { cancelRestFinishedNotification, scheduleRestFinishedNotification } from '../../src/features/session/restNotifications';
import { restForSet } from '../../src/features/session/restDefaults';
import { supersetStep } from '../../src/features/session/superset';
import { SupersetActions, SupersetSettings } from '../../src/features/session/SupersetFields';
import type { ScrollHandle } from '../../src/shared/components/keyboard';
import { getSessionRecords } from '../../src/features/analytics/repository';
import type { RecordKind, SameLoadRecord, SetRecord, VolumeRecord } from '../../src/features/analytics/records';
import { ExerciseCompareField } from '../../src/features/session/ExerciseCompareField';
import { useSuggestions } from '../../src/features/session/useSuggestions';
import { inProgram, usePrescribed } from '../../src/features/programs/replace/usePrescribed';
import { useReplaceFromHere } from '../../src/features/programs/replace/useReplaceFromHere';
import { SwitchSection } from '../../src/features/progressions/SwitchSection';
import { ProgressionRuleSheet } from '../../src/features/progressions/ProgressionRuleSheet';
import { getAllExerciseRules, saveExerciseRule, type ExerciseRuleMap } from '../../src/features/progressions/exerciseRules';
import { formatRuleSuggestion, ruleSummary } from '../../src/features/progressions/ruleText';
import { DEFAULT_EXERCISE_RULE, evaluateExerciseRule } from '../../src/domain/progressionMethods';
import { extractActionableClusterPlan, type ActionableClusterPlan } from '../../src/domain/clusterProgression';
import { formatClusterNotation } from '../../src/domain/clusterSet';
import { ExerciseAveragesField } from '../../src/features/session/ExerciseAveragesField';
import { ExerciseRestFields } from '../../src/features/session/ExerciseRestFields';
import {
  setTempo,
  updateEntryNote,
  addExerciseToWorkout,
  enableExerciseLoad,
  setSetFormRating,
  setSetRomRating,
  updateSetNote,
  addSet,
  completeSet,
  addWarmupsFromLastTime,
  addWorkingSetsFromLastTime,
  copyValuesToSet,
  switchEntryExercise,
  undoSwitch,
  finishWorkout,
  IncompletePairError,
  changeWorkoutGroups,
  updateWorkoutNote,
  getActiveWorkout,
  getPreviousPerformance,
  setEntryApparatus,
  updateWorkoutDetails,
  removeExerciseEntry,
  removeExerciseEntryWithUndo,
  removeSetWithUndo,
  clearSetsWithUndo,
  deleteWorkoutIfEmpty,
  removeOpenSetsWithUndo,
  workoutHasContent,
  discardRemoved,
  restoreRemoved,
  uncompleteSet,
  setSetKind,
  addWarmupSet,
  updateSetRpe,
  updateWorkoutReadiness,
  updateSet,
  updateSetCluster,
  applyClusterSuggestionToEntry,
  setEntryTotalTarget,
  removeSet,
  planTimedRepsSets,
} from '../../src/features/session/repository';
import { readTimedNarration, writeTimedConfig, writeTimedNarration } from '../../src/features/session/timedMethodPlan';
import { timedSidesFor } from '../../src/domain/timedMethod';
import type { ActiveWorkout, PreviousPerformance, PreviousSetValues, RemovedRows, SessionExercise, SessionSet, SwitchSnapshot } from '../../src/features/session/repository';
import { defaultHoldMode, rememberHoldMode, useHoldTimer, type ActiveHold } from '../../src/features/session/useHoldTimer';
import { adjustedRest, elapsedRestSeconds, REST_STEP_SEC } from '../../src/domain/restTimer';
import { ExerciseBlockField } from '../../src/features/session/ExerciseBlockField';
import { SetBandsField } from '../../src/features/equipment/SetBandsField';
import { IncompletePairsSheet } from '../../src/features/session/IncompletePairsSheet';
import { incompletePairs, type IncompletePair } from '../../src/features/session/incompletePairs';
import { TelemetryPanel } from '../../src/features/session/telemetry/ExerciseTelemetryDock';
import { useExerciseTelemetry } from '../../src/features/session/telemetry/useExerciseTelemetry';
import { useEmom, type EmomAlertText } from '../../src/features/session/useEmom';
import { discardActiveWorkout } from '../../src/features/session/discardWorkout';
import { matchesLastTime } from '../../src/features/session/copyLast';
import { runningRests } from '../../src/features/session/runningRest';
import { addDailySet, dailyRepsProgress, fitLastDailySet, readDailyReps, repsToAdd, type DailyRepsGroup } from '../../src/features/session/dailyReps';
import { DailyRepsOverview, DailyRepsStrip } from '../../src/features/session/DailyRepsStrip';
import { getExerciseGoals, type ExerciseGoalProgress } from '../../src/features/dailyGoals/repository';
import { EmomSetupSheet, emomFieldFor } from '../../src/features/session/EmomSetupSheet';
import { isTimedMetric, measureOf } from '../../src/domain/userProgram';
import { recordMaxTests, sizeFromTest } from '../../src/features/programs/maxes';
import { emomLabel, firstRoundStart, type EmomPhase, type EmomPlan } from '../../src/domain/emom';
import { EmomMiniDock, EmomStage, type EmomView } from '../../src/features/session/EmomStage';
import { useTimedMethod } from '../../src/features/session/useTimedMethod';
import { TimedMethodSetupSheet, timedMethodFits } from '../../src/features/session/TimedMethodSetupSheet';
import { TimedMethodMiniDock, TimedMethodStage } from '../../src/features/session/TimedMethodStage';
import { NarrationSetupSheet } from '../../src/features/narration/NarrationSetupSheet';
import { narrationDraftKey } from '../../src/features/narration/settings';
import type { HoldMode } from '../../src/domain/holdTimer';
import { playBeep } from '../../src/shared/audio/beeps';
import {
  ActionButton,
  Body,
  IconButton,
  Label,
  MenuGrid,
  MenuGroup,
  MenuList,
  MenuRow,
  MenuTile,
  Card,
  Chip,
  EmptyState,
  Icon,
  PageHeading,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SkeletonList,
  Text,
  Toast,
  tapFeedback,
} from '../../src/shared/components/ui';
import { WorkoutOverview, WorkoutExerciseRow, WorkoutGroupSheet, OverviewButton, useOverviewGroups, type GroupSheet } from '../../src/features/session/WorkoutOverview';
import { workoutSections } from '../../src/features/session/workoutGroups';
import { WorkoutNote, WorkoutNoteSheet, type WorkoutNoteKind } from '../../src/features/session/WorkoutNote';
import { WorkoutHeader } from '../../src/features/session/WorkoutHeader';
import { FreeRestBar } from '../../src/features/session/FreeRestBar';
import { WorkoutDockFrame } from '../../src/features/session/WorkoutDock';
import { WorkoutMenuSheet } from '../../src/features/session/WorkoutMenuSheet';
import { RateSetLabel, RateSetMore, RateSetStrip, RpeTiles } from '../../src/features/session/RateSetStrip';
import { TotalGoalSheet } from '../../src/features/session/TotalGoalSheet';
import { nextSetValue, totalProgress } from '../../src/domain/totalGoal';
import { SaveToProgramSheet } from '../../src/features/programs/SaveToProgramSheet';
import { WorkoutDetailsSheet } from '../../src/features/session/WorkoutDetailsSheet';
import { apparatusName, bandComparer, bandsById, describeSetBands, useEquipment } from '../../src/features/equipment/useEquipment';
import { LoadError } from '../../src/shared/components/LoadError';
import { SetSheet } from '../../src/features/session/SetSheet';
import { RecordExplainSheet } from '../../src/features/session/RecordExplainSheet';
import { WorkoutVbtSheet } from '../../src/features/session/WorkoutVbtSheet';
import { isVbtJobActive, useVbtBackgroundQueue } from '../../src/features/vbt/backgroundQueue';
import { ExerciseCard, holdDisplay, sideWord } from '../../src/features/session/ExerciseCard';
import { ExerciseInolStrip } from '../../src/features/session/ExerciseInolStrip';
import { SET_RATINGS_KEY, readBooleanPreference, RPE_PROMPT_KEY, writePreference } from '../../src/shared/settings/preferences';

import { instrument, MIN_TOUCH_TARGET, radii, spacing } from '../../src/shared/theme/tokens';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { formatClock } from '../../src/shared/utils/format';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';
import { pressable } from '../../src/shared/components/pressable';
import { Chevron } from '../../src/shared/components/Unfold';

const VOICE_CUES_KEY = 'workout.voice_cues.enabled';
// Prefer the standalone editor when entering an exercise. The workout itself always opens in overview.
const FOCUS_MODE_KEY = 'workout.focus_mode.v2';
const TELEMETRY_ENABLED_KEY = 'workout.telemetry.enabled';

/** Taps on the same set's done button closer than this are one tap. */
const DOUBLE_TAP_MS = 500;

type NoteTarget = { kind: WorkoutNoteKind; id: string; context: string; value: string | null };

export default function WorkoutScreen() {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { palette, largeText, layoutScale, fontScale } = useTheme();
  // Rebuilds the workout layout tree on any scale/font-size change so Android Yoga & swipe rows drop stale measurements while keeping all workout/timer state intact.
  const scaleKey = `${layoutScale}-${fontScale}-${largeText ? 1 : 0}`;
  const [workout, setWorkout] = useState<ActiveWorkout | null>(null);
  const workoutRef = useRef<ActiveWorkout | null>(null);
  useEffect(() => { workoutRef.current = workout; }, [workout]);
  const [foldedGroups, setFoldedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [openExerciseId, setOpenExerciseId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [groupSheet, setGroupSheet] = useState<GroupSheet | null>(null);
  const [noteTarget, setNoteTarget] = useState<NoteTarget | null>(null);
  const sections = useMemo(() => workout ? workoutSections(workout.exercises, workout.groupLayout) : [], [workout]);
  const groups = useOverviewGroups(sections, workout?.groupLayout);
  const [previous, setPrevious] = useState<Map<string, PreviousPerformance>>(new Map());
  const suggestions = useSuggestions(workout);
  const prescribed = usePrescribed(workout?.name);
  const [exerciseRules, setExerciseRules] = useState<ExerciseRuleMap>(() => new Map());
  const [ruleFor, setRuleFor] = useState<SessionExercise | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Entry whose exercise is being replaced; null when the picker adds an exercise instead.
  const [replacing, setReplacing] = useState<SessionExercise | null>(null);
  // A rest keeps running when the screen is left: its end time lives outside the component.
  const [restEndsAt, setRestEndsAt] = useState<number | null>(() => {
    const running = id ? runningRests.get(id) : undefined;
    return running && running.endsAt > Date.now() ? running.endsAt : null;
  });
  const [restDurationSec, setRestDurationSec] = useState<number>(() => {
    const running = id ? runningRests.get(id) : undefined;
    return running && running.endsAt > Date.now() ? Math.max(1, running.total) : 0;
  });
  // Hold mode chosen per set during this session; unset sets follow the current session/device preference.
  const [sessionHoldMode, setSessionHoldMode] = useState<HoldMode>(() => defaultHoldMode());
  const [holdModes, setHoldModes] = useState<Map<string, HoldMode>>(new Map());
  const holdModeFor = (setId: string) => holdModes.get(setId) ?? sessionHoldMode;
  const updateHoldMode = (setId: string, mode: HoldMode) => {
    rememberHoldMode(mode);
    setSessionHoldMode(mode);
    setHoldModes((current) => new Map(current).set(setId, mode));
  };
  const updateExerciseHoldMode = (exercise: SessionExercise, mode: HoldMode) => {
    rememberHoldMode(mode);
    setSessionHoldMode(mode);
    setHoldModes((current) => {
      const next = new Map(current);
      for (const item of exercise.sets) next.set(item.id, mode);
      return next;
    });
  };
  // The last removal, offered for a few seconds as "Restore".
  const [undo, setUndo] = useState<{ message: string; removed?: RemovedRows; switched?: SwitchSnapshot } | null>(null);
  // Once the Restore offer is gone, clip files kept for it are deleted (files restored meanwhile stay).
  const hideUndo = useCallback(() => setUndo((current) => {
    if (current?.removed) void discardRemoved(current.removed).catch(() => undefined);
    return null;
  }), []);
  const [clockNow, setClockNow] = useState<number | null>(null);
  const [telemetrySheet, setTelemetrySheet] = useState(false);
  const [telemetryOn, setTelemetryOn] = useState(() => readBooleanPreference(TELEMETRY_ENABLED_KEY, true));
  const [focusMode, setFocusMode] = useState(() => readBooleanPreference(FOCUS_MODE_KEY, true));
  const [voiceCues, setVoiceCues] = useState(() => readBooleanPreference(VOICE_CUES_KEY, false));
  const [readinessOpen, setReadinessOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingOverview, setEditingOverview] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const { catalog, reload: reloadEquipment } = useEquipment();
  const bandIndex = catalog ? bandsById(catalog) : null;
  const compareBands = catalog ? bandComparer(catalog) : undefined;
  const [finishOpen, setFinishOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [savedTo, setSavedTo] = useState<{ id: string; name: string } | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [pairsOpen, setPairsOpen] = useState(false);
  // Self-regulated rest under a total goal: when the clock started, and the rest offered on demand.
  const [freeRest, setFreeRest] = useState<{ since: number; restSec: number; setId: string } | null>(null);
  const [totalFor, setTotalFor] = useState<SessionExercise | null>(null);
  const [optionsEntryId, setOptionsEntryId] = useState<string | null>(null);
  // Which sub-view of the exercise menu is open: null for the main settings sheet, or a secondary view.
  const [optionsView, setOptionsView] = useState<'replace' | 'setup' | 'history' | null>(null);
  const optionsFor = useMemo(
    () => (optionsEntryId ? workout?.exercises.find((entry) => entry.entryId === optionsEntryId) ?? null : null),
    [workout, optionsEntryId],
  );
  const setOptionsFor = (exercise: SessionExercise | null) => { setOptionsView(null); setOptionsEntryId(exercise?.entryId ?? null); };
  const closeOptions = () => setOptionsFor(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [emomSetupFor, setEmomSetupFor] = useState<SessionExercise | null>(null);
  const [timedSetupFor, setTimedSetupFor] = useState<SessionExercise | null>(null);
  const [narrationSetup, setNarrationSetup] = useState<{ entryId?: string; exerciseId?: string; subtitle: string } | null>(null);
  const [timedStage, setTimedStage] = useState(true);
  const [emomNotice, setEmomNotice] = useState<string | null>(null);
  // The running EMOM shows full screen; "Workout" closes it to a mini dock at the bottom and the EMOM keeps running.
  const [emomStage, setEmomStage] = useState(true);
  // The round just added, offered for undo: the set added with it and the toast's text.
  const [emomAdded, setEmomAdded] = useState<{ setId: string; message: string } | null>(null);
  // PRs set so far in this workout: record kinds per set, and exercises with a volume mini PR.
  const recordCount = useRef<number | null>(null);
  const [exerciseGoals, setExerciseGoals] = useState<Map<string, ExerciseGoalProgress>>(() => new Map());
  const [records, setRecords] = useState<{ sets: Map<string, RecordKind[]>; setDetails: Map<string, SetRecord[]>; volume: VolumeRecord[]; sameLoad: SameLoadRecord[] }>(() => ({ sets: new Map(), setDetails: new Map(), volume: [], sameLoad: [] }));
  const [recordExplain, setRecordExplain] = useState<{ exerciseName: string; setLabel: string; records: SetRecord[] } | null>(null);
  const [vbtSheet, setVbtSheet] = useState<{ exercise: SessionExercise; setId: string | null } | null>(null);
  const vbtJobs = useVbtBackgroundQueue();
  // A manually opened exercise takes precedence over automatic progression.
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  // Expanding a set only updates state when the exercise changes: the ref answers "same one again" without a render.
  const selectedRef = useRef<string | null>(null);
  const selectEntry = useCallback((entryId: string) => {
    if (selectedRef.current === entryId) return;
    selectedRef.current = entryId;
    setSelectedEntryId(entryId);
  }, []);
  const selectedExercise = useMemo(
    () => workout?.exercises.find((exercise) => exercise.entryId === selectedEntryId && exercise.sets.some((set) => !set.completedAt)) ?? null,
    [workout, selectedEntryId],
  );
  // The exercise of the last working set completed, and in a superset the exercise to do next (the next of the round, else the
  // first of the superset with sets left): after a set, the next one to do is shown, not the exercise that was just done.
  const lastDoneExercise = useMemo(() => {
    let latest: { exercise: SessionExercise; at: number } | null = null;
    for (const exercise of workout?.exercises ?? []) {
      for (const set of exercise.sets) {
        if (set.kind === 'working' && set.completedAt && (latest === null || set.completedAt.getTime() >= latest.at)) latest = { exercise, at: set.completedAt.getTime() };
      }
    }
    return latest?.exercise ?? null;
  }, [workout]);
  const supersetNextExercise = useMemo(() => {
    if (!workout || !lastDoneExercise?.groupId) return null;
    const next = supersetStep(workout.exercises, lastDoneExercise.entryId)?.nextEntryId;
    return workout.exercises.find((exercise) => exercise.entryId === next) ?? null;
  }, [workout, lastDoneExercise]);
  const autoHandExercise = useMemo(
    () => supersetNextExercise ?? workout?.exercises.find((exercise) => exercise.sets.some((set) => !set.completedAt)) ?? null,
    [workout, supersetNextExercise],
  );
  const handExercise = selectedExercise ?? autoHandExercise;
  // Telemetry follows the last set completed (its exercise stays analysed until its last set is done, then the next exercise with sets to do); before any set, the exercise in hand.
  const telemetryExercise = useMemo(() => {
    if (selectedExercise) return selectedExercise;
    if (supersetNextExercise) return supersetNextExercise;
    const latest = lastDoneExercise ? { exercise: lastDoneExercise } : null;
    // Once the last set of that exercise is done, the analysis moves on to the next exercise with sets still to do.
    if (latest && latest.exercise.sets.every((set) => set.completedAt)) {
      const entryId = latest.exercise.entryId;
      const exercises = workout?.exercises ?? [];
      const position = exercises.findIndex((exercise) => exercise.entryId === entryId);
      const hasOpen = (exercise: SessionExercise) => exercise.entryId !== entryId && exercise.sets.some((set) => set.kind === 'working' && !set.completedAt);
      const later = exercises.slice(position + 1).find(hasOpen) ?? exercises.find(hasOpen);
      return later ?? latest.exercise;
    }
    return latest?.exercise ?? handExercise;
  }, [workout, handExercise, selectedExercise, supersetNextExercise, lastDoneExercise]);
  const telemetry = useExerciseTelemetry(telemetryExercise, records.sets);
  const [referenceFor, setReferenceFor] = useState<SessionExercise | null>(null);
  const [removeExerciseFor, setRemoveExerciseFor] = useState<SessionExercise | null>(null);
  const [setSheet, setSetSheet] = useState<{ exercise: SessionExercise; setId: string; view?: 'bands' | 'note' | 'rest' | 'tempo' } | null>(null);
  // Set that just got completed and is waiting for an optional RPE tap.
  // RPE chips under every working set; Profile can hide them.
  const showRatings = readBooleanPreference(SET_RATINGS_KEY, true);
  const [showRpe] = useState(() => readBooleanPreference(RPE_PROMPT_KEY, true));
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  const replacement = useReplaceFromHere({ onChanged: prescribed.reload, bottomOffset: footerHeight + 8 });
  const [dockMinimized, setDockMinimized] = useState(false);


  const previousKey = useRef<string | null>(null);
  const rulesLoadedForRef = useRef<string | null>(null);
  const [dailyReps, setDailyReps] = useState<DailyRepsGroup[]>([]);
  const refresh = useCallback(async (workoutId: string) => {
    const next = await getActiveWorkout(workoutId);
    setWorkout(next);
    if (!next) return;
    // "Last time" only changes when the exercises change, so it is not re-read after every set.
    const exerciseKey = `${next.id}:${next.exercises.map((exercise) => `${exercise.exerciseId}@${exercise.apparatusId ?? ''}${exercise.compareWorkoutId ? `#${exercise.compareWorkoutId}` : ''}`).join(',')}`;
    const apparatusOf = new Map(next.exercises.map((exercise) => [exercise.exerciseId, exercise.apparatusId ?? null] as const));
    const needRules = rulesLoadedForRef.current !== next.id;
    const [previousPerformance, found, goalsNow, rules, daily] = await Promise.all([
      previousKey.current === exerciseKey ? null : getPreviousPerformance(next.exercises.map((exercise) => exercise.exerciseId), next.id, apparatusOf),
      getSessionRecords(next.id).catch(() => null),
      // Time goals on these exercises move with every set done, so they are read each time.
      getExerciseGoals(next.exercises.map((exercise) => exercise.exerciseId)).catch(() => new Map<string, ExerciseGoalProgress>()),
      needRules ? getAllExerciseRules().catch(() => new Map()) : Promise.resolve(null),
      readDailyReps(next.id).catch(() => []),
    ]);
    setDailyReps(daily);
    setExerciseGoals(goalsNow);
    if (rules) {
      rulesLoadedForRef.current = next.id;
      setExerciseRules(rules);
    }
    if (previousPerformance) { previousKey.current = exerciseKey; setPrevious(previousPerformance); }
    if (!found) return;
    const bySet = new Map<string, RecordKind[]>();
    const detailsBySet = new Map<string, SetRecord[]>();
    for (const record of found.sets) {
      bySet.set(record.setId, [...(bySet.get(record.setId) ?? []), record.kind]);
      detailsBySet.set(record.setId, [...(detailsBySet.get(record.setId) ?? []), record]);
    }
    const count = bySet.size + found.volume.length + found.sameLoad.length;
    // Celebrate a new record, but not the ones already there when the workout is reopened.
    if (recordCount.current !== null && count > recordCount.current) tapFeedback('success');
    recordCount.current = count;
    setRecords({ sets: bySet, setDetails: detailsBySet, volume: found.volume, sameLoad: found.sameLoad });
  }, []);

  useEffect(() => {
    let mounted = true;
    async function load() {
      if (id === 'new') {
        const { startWorkout } = await import('../../src/features/session/repository');
        const newId = await startWorkout();
        if (mounted) router.replace({ pathname: '/workout/[id]', params: { id: newId } });
        return;
      }
      try {
        await refresh(id);
        if (mounted) setLoadFailed(false);
      } catch {
        if (mounted) setLoadFailed(true);
      }
      if (mounted) setLoading(false);
    }
    void load();
    return () => { mounted = false; };
  }, [id, refresh, loadAttempt]);

  const emomAlerts = useMemo<EmomAlertText>(() => ({
    round: (round, rounds) => ({ title: t('emom.notifyTitle'), body: t('emom.notifyRound', { round, rounds }) }),
    done: { title: t('emom.notifyTitle'), body: t('emom.notifyDone') },
  }), [t]);
  const emom = useEmom(id && id !== 'new' ? id : undefined, {
    alerts: emomAlerts,
    onRecorded: () => { if (id) void refresh(id); },
    onFinished: (plan: EmomPlan) => {
      // The sets carry the numbers; the note keeps the format they were done in.
      const exercise = workoutRef.current?.exercises.find((item) => item.entryId === plan.entryId);
      const label = emomLabel(plan);
      if (exercise && !(exercise.notes ?? '').includes(label)) {
        void updateEntryNote(plan.entryId, exercise.notes ? `${exercise.notes}\n${label}` : label).then(() => { if (id) void refresh(id); }).catch(() => undefined);
      }
      setEmomNotice(t('emom.finished', { count: plan.rounds }));
    },
  });
  const timed = useTimedMethod(id && id !== 'new' ? id : undefined, {
    onRecorded: () => { if (id) void refresh(id); },
    onSaveError: () => Alert.alert(t('history.saveError')),
  });
  const closeTimedStage = useCallback(() => setTimedStage(false), []);
  const emomEntryId = emom.plan?.entryId ?? null;
  const closeEmomStage = useCallback(() => setEmomStage(false), []);
  // Stable: the toast restarts its timer when onHide changes, and the EMOM clock re-renders the screen four times a second.
  const hideEmomAdded = useCallback(() => setEmomAdded(null), []);
  /** One more round at the end of the running EMOM, with the set that will hold it; offered for undo. */
  const addEmomRound = async () => {
    const plan = emom.plan;
    if (!plan || !id) return;
    const setId = await addSet(plan.entryId);
    if (emom.addRound()) {
      const value = plan.field === 'durationSec' ? formatClock(plan.value) : t('emom.reps', { count: plan.value });
      setEmomAdded({ setId, message: t('emom.roundAdded', { round: plan.rounds + 1, value }) });
    } else {
      // The last round is over: the set stays as an ordinary one.
      setEmomAdded(null);
    }
    await refresh(id);
  };
  const undoEmomRound = async () => {
    const added = emomAdded;
    setEmomAdded(null);
    if (!added || !id) return;
    emom.removeRound();
    // A round may already have saved into the new set (fewer planned sets than rounds): then the set stays.
    const set = workoutRef.current?.exercises.flatMap((exercise) => exercise.sets).find((item) => item.id === added.setId);
    if (set && !set.completedAt) await removeSet(added.setId);
    await refresh(id);
  };

  // Returning from the form-check or new-exercise screens brings back clips and exercises added there.
  // The first focus is the mount, which the effect above already loads.
  const focusedOnce = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!focusedOnce.current) { focusedOnce.current = true; return; }
    if (id && id !== 'new') void refresh(id);
    // Back from the equipment screens or an exercise's settings: new bands and apparatus show at once.
    void reloadEquipment();
  }, [id, refresh, reloadEquipment]));

  /** The rest ran out: the countdown itself lives in the timer bar, so only it re-renders each second. */
  const endRest = () => {
    const running = id ? runningRests.get(id) : undefined;
    setRestEndsAt(null);
    setRestDurationSec(0);
    if (id) runningRests.delete(id);
    playBeep('done');
    if (running?.setId) {
      const elapsed = elapsedRestSeconds(running.startedAt, nowMs());
      patchSet(running.setId, { restSec: elapsed });
      void updateSet(running.setId, 'restSec', elapsed).catch(() => undefined);
    }
  };

  const toggleVoiceCues = () => {
    const enabled = !voiceCues;
    setVoiceCues(enabled);
    writePreference(VOICE_CUES_KEY, String(enabled));
    if (!enabled) void Speech.stop();
  };

  useEffect(() => {
    const updateClock = () => setClockNow(Date.now());
    updateClock();
    const timer = setInterval(updateClock, 15_000);
    return () => clearInterval(timer);
  }, []);

  const completedCount = workout?.exercises.reduce((total, exercise) => total + completedSetCount(exercise.sets), 0) ?? 0;
  // A workout of one set in under three minutes is most likely a test or a slip: finishing offers to discard it.
  const tiny = completedCount === 1 && clockNow !== null && workout !== null && clockNow - workout.startedAt.getTime() < 3 * 60_000;

  const saveReadiness = async (field: 'sleep' | 'energy' | 'soreness', value: number) => {
    if (!workout) return;
    await updateWorkoutReadiness(workout.id, field, value);
    await refresh(workout.id);
  };

  const startRestTimer = (seconds: number, setId?: string) => {
    const now = nowMs();
    const duration = Math.max(1, Math.floor(seconds));
    const existing = id ? runningRests.get(id) : undefined;
    const meta = setId
      ? { setId, startedAt: now, total: duration }
      : existing
        ? { setId: existing.setId, startedAt: existing.startedAt, total: existing.total }
        : { setId: null, startedAt: now, total: duration };
    setFreeRest(null);
    const endsAt = now + duration * 1000;
    setRestDurationSec(duration);
    setRestEndsAt(endsAt);
    if (id) runningRests.set(id, { ...meta, endsAt });
    void scheduleRestFinishedNotification(duration, {
      title: t('workout.restDoneTitle'), body: t('workout.restDoneBody'), countdown: t('workout.restCountdown'), channel: t('workout.restChannel'),
    }).catch(() => undefined);
  };

  /** Moves the end of the running rest by a step; taking off more than is left ends it. */
  const adjustRest = (deltaSec: number) => {
    if (restEndsAt === null) return;
    const remaining = adjustedRest(restEndsAt, nowMs(), deltaSec);
    const owner = id ? runningRests.get(id) : undefined;
    if (owner?.setId) {
      const total = Math.max(0, Math.min(3600, owner.total + deltaSec));
      if (id) runningRests.set(id, { ...owner, total });
      void updateSet(owner.setId, 'restSec', total).catch(() => undefined);
    }
    if (remaining === null) { skipRest(); return; }
    void cancelRestFinishedNotification().catch(() => undefined);
    startRestTimer(remaining);
  };

  /** When the next set is logged before a running rest ends, save the actual elapsed rest on the previous set (used for shorter-rest mini-PRs). */
  const recordElapsedRestIfRunning = async (nextSetId: string) => {
    const now = nowMs();
    const running = restEndsAt !== null && id ? runningRests.get(id) : undefined;
    if (running?.setId && running.setId !== nextSetId) {
      const elapsed = elapsedRestSeconds(running.startedAt, now);
      runningRests.delete(id!);
      patchSet(running.setId, { restSec: elapsed });
      await updateSet(running.setId, 'restSec', elapsed).catch(() => undefined);
      return;
    }
    if (freeRest && freeRest.setId !== nextSetId) {
      const elapsed = elapsedRestSeconds(freeRest.since, now);
      patchSet(freeRest.setId, { restSec: elapsed });
      await updateSet(freeRest.setId, 'restSec', elapsed).catch(() => undefined);
    }
  };

  const skipRest = () => {
    setFreeRest(null);
    setRestEndsAt(null);
    setRestDurationSec(0);
    if (id) runningRests.delete(id);
    void cancelRestFinishedNotification().catch(() => undefined);
  };

  /** Shows a change to a set at once; the write and the reload follow. */
  const patchSet = (setId: string, patch: Partial<SessionSet>) => setWorkout((current) => current && {
    ...current,
    exercises: current.exercises.map((exercise) => exercise.sets.some((set) => set.id === setId)
      ? { ...exercise, sets: exercise.sets.map((set) => (set.id === setId ? { ...set, ...patch } : set)) }
      : exercise),
  });

  // A held stepper repeats faster than a save and reload: each step builds on the last value shown,
  // saves in order, and the screen reloads once the steps stop.
  const stepped = useRef(new Map<string, number>());
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeSet = async (
    set: SessionSet,
    field: 'reps' | 'durationSec' | 'distanceM' | 'addedLoadKg',
    delta: number,
  ) => {
    const key = `${set.id}:${field}`;
    const stored = field === 'addedLoadKg' ? set.addedLoadKg : set[field] ?? 0;
    const next = Number(((stepped.current.get(key) ?? stored) + delta).toFixed(2));
    const value = field === 'addedLoadKg' ? next : Math.max(0, next);
    stepped.current.set(key, value);
    patchSet(set.id, { [field]: value });
    if (field === 'addedLoadKg' && value !== 0) {
      const exercise = workout?.exercises.find((item) => item.sets.some((s) => s.id === set.id));
      if (exercise && exercise.metric !== 'reps_load' && exercise.metric !== 'time_load') await allowLoad(exercise);
    }
    writes.current = writes.current.then(() => updateSet(set.id, field, value)).catch(() => undefined);
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => {
      void writes.current.then(async () => {
        stepped.current.clear();
        if (workout && set.completedAt) await fitLastDailySet(workout.id, set.id);
        if (workout) await refresh(workout.id);
      });
    }, 350);
  };

  const allowLoad = async (exercise: SessionExercise) => {
    if (await enableExerciseLoad(exercise.exerciseId)) setLoadNotice(t('logger.loadEnabled', { name: exercise.name }));
  };

  /** Switches an exercise to one of its tree (or any other): sets done stay with the old one; "Restore" undoes it. */
  const switchTo = async (exercise: SessionExercise, id: string, name: string) => {
    if (!workout) return;
    setOptionsFor(null);
    if (exercise.entryId === timed.plan?.entryId && !await timed.stop()) return;
    if (exercise.entryId === emomEntryId) await emom.stop();
    if (hold.active) hold.stop();
    try {
      const snapshot = await switchEntryExercise(exercise.entryId, id);
      setUndo({ message: t('chains.switched', { name }), switched: snapshot });
    } catch {
      setLoadNotice(t('chains.switchError'));
    }
    await refresh(workout.id);
  };

  const chooseExercise = async (exercise: ExerciseChoice) => {
    if (!workout) return;
    if (replacing) {
      if (exercise.id !== replacing.exerciseId) await switchTo(replacing, exercise.id, exercise.name);
      setReplacing(null);
    } else {
      await addExerciseToWorkout(workout.id, exercise.id);
    }
    setPickerOpen(false);
    await refresh(workout.id);
  };

  /** Rest after a set: its own, else the exercise's rest for warm-ups or working sets. */
  const restAfter = (setId: string) => {
    const exercise = workout?.exercises.find((item) => item.sets.some((set) => set.id === setId));
    const set = exercise?.sets.find((item) => item.id === setId);
    return exercise && set ? restForSet(exercise.exerciseId, set) : 90;
  };

  const toggleWarmup = async (set: SessionSet) => {
    tapFeedback();
    await setSetKind(set.id, set.kind === 'warmup' ? 'working' : 'warmup');
    if (workout) await refresh(workout.id);
  };

  const scrollRef = useRef<ScrollHandle>(null);
  const showOverview = useCallback(() => {
    setOpenExerciseId(null);
    selectedRef.current = null;
    setSelectedEntryId(null);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []);
  const openExerciseById = useCallback((entryId: string) => {
    setDrawerOpen(false);
    setOpenExerciseId(entryId);
    selectEntry(entryId);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [selectEntry]);
  const swipeToExercise = useCallback((entryId: string) => {
    tapFeedback();
    openExerciseById(entryId);
  }, [openExerciseById]);
  const openExercise = (exercise: SessionExercise) => openExerciseById(exercise.entryId);
  const exerciseOpen = workout?.exercises.some((entry) => entry.entryId === openExerciseId) ?? false;
  useFocusEffect(useCallback(() => {
    if (!exerciseOpen || (emomStage && emom.plan) || (timedStage && timed.plan)) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      showOverview();
      return true;
    });
    return () => back.remove();
  }, [emom.plan, emomStage, timed.plan, timedStage, exerciseOpen, showOverview]));
  // Opened and left as it was: the workout goes away, so it is not "in progress" for the next one.
  const untouched = workout !== null && workout.exercises.length === 0;
  const leaveWorkout = useCallback(() => {
    const go = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/today'));
    if (!untouched || !id) { go(); return; }
    void deleteWorkoutIfEmpty(id).catch(() => false).then(go);
  }, [id, untouched]);
  useFocusEffect(useCallback(() => {
    if (!untouched) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { leaveWorkout(); return true; });
    return () => back.remove();
  }, [untouched, leaveWorkout]));
  const openExerciseNote = (exercise: SessionExercise) => setNoteTarget({
    kind: 'exerciseNote', id: exercise.entryId, context: t('liveWorkout.exerciseNoteContext', { name: exercise.name }), value: exercise.notes,
  });
  const openSetOptions = (exercise: SessionExercise, set: SessionSet, view?: 'bands' | 'note' | 'rest' | 'tempo') => {
    if (view !== 'note') { setSetSheet({ exercise, setId: set.id, view }); return; }
    const sets = groupSets(exercise.sets.filter((entry) => entry.kind === set.kind));
    const index = sets.findIndex((group) => group.some((entry) => entry.id === set.id)) + 1;
    const side = set.side === 'left' ? t('logger.sideLeft') : set.side === 'right' ? t('logger.sideRight') : null;
    const name = set.kind === 'warmup' ? `${exercise.name} · ${t('ledger.warmup')}` : exercise.name;
    const context = t('liveWorkout.setNoteContext', { name, number: index });
    setNoteTarget({ kind: 'setNote', id: set.id, context: side ? `${context} · ${side}` : context, value: set.note });
  };

  /**
   * Starts the right rest after a set and opens the next exercise in a superset:
   * no rest (or the short one) between exercises, the full rest at the end of the round.
   */
  /** `alsoDone`: the other side of a pair, logged in the same tap. */
  const afterSetDone = async (setId: string, alsoDone?: string) => {
    const current = workout && alsoDone ? {
      ...workout,
      exercises: workout.exercises.map((entry) => ({ ...entry, sets: entry.sets.map((item) => (item.id === alsoDone ? { ...item, completedAt: item.completedAt ?? new Date() } : item)) })),
    } : workout;
    const exercise = current?.exercises.find((item) => item.sets.some((set) => set.id === setId));
    // While an EMOM runs its clock is the rest: no rest timer on top of it.
    // While an EMOM or a timed method runs, its clock is the rest: no rest timer on top of it.
    if (emomEntryId || timed.plan) return;
    // A total goal: self-regulated rest (a clock counting up), and the next set until the total is reached.
    if (exercise?.totalTarget != null) {
      setRestEndsAt(null);
      setRestDurationSec(0);
      void cancelRestFinishedNotification().catch(() => undefined);
      setFreeRest({ since: nowMs(), restSec: restAfter(setId), setId });
      await continueTotalGoal(exercise, setId);
      return;
    }
    const set = exercise?.sets.find((item) => item.id === setId);
    if (!current || !exercise || !set) return;
    const recovery = recoveryAfterSet(current, exercise, set);
    if (recovery.seconds > 0) startRestTimer(recovery.seconds, setId);
    else skipRest();
    if (recovery.nextEntryId && recovery.nextEntryId !== exercise.entryId) {
      setOpenExerciseId((open) => open === exercise.entryId ? recovery.nextEntryId : open);
    }
  };

  /** Under a total goal, adds the next set (the last value, at most what is left) once every set is done and the total is not reached. */
  const continueTotalGoal = async (exercise: SessionExercise, setId: string) => {
    if (exercise.totalTarget == null || !workout) return;
    const sets = exercise.sets.map((set) => (set.id === setId ? { ...set, completedAt: set.completedAt ?? new Date() } : set));
    if (sets.some((set) => !set.completedAt)) return;
    const progress = totalProgress(sets, exercise.metric, exercise.totalTarget);
    if (progress.reached) return;
    const field = exercise.metric === 'time' || exercise.metric === 'time_load' ? 'durationSec' : exercise.metric === 'distance' ? 'distanceM' : 'reps';
    const last = [...sets].reverse().find((set) => set.kind === 'working');
    try {
      const newId = await addSet(exercise.entryId);
      if (!exercise.unilateral) await updateSet(newId, field, nextSetValue(last ? last[field] : null, progress.remaining));
    } catch { /* The set can still be added by hand. */ }
  };

  // Sets whose done state is being saved, and when each last changed: a second tap while saving, or a
  // double tap, would otherwise undo the first one.
  const settling = useRef(new Set<string>());
  const lastToggle = useRef(new Map<string, number>());
  const settle = async (setId: string, work: () => Promise<void>) => {
    const now = nowMs();
    if (settling.current.has(setId) || now - (lastToggle.current.get(setId) ?? 0) < DOUBLE_TAP_MS) return;
    settling.current.add(setId);
    lastToggle.current.set(setId, now);
    try {
      await work();
    } finally {
      settling.current.delete(setId);
    }
    if (workout) await refresh(workout.id);
  };

  /** In a superset the next set to do is the one the round says, not the exercise that was expanded: the choice is released. */
  const releaseSuperset = (setId: string) => {
    if (!workout?.exercises.some((exercise) => exercise.groupId && exercise.sets.some((item) => item.id === setId))) return;
    selectedRef.current = null;
    setSelectedEntryId(null);
  };

  /** An all-out set starts empty: it is logged once the number is in, and says so instead of saving nothing. */
  const needsValue = (exercise: SessionExercise, set: SessionSet) => {
    const empty = !set.cluster && exercise.metric !== 'distance' && set[emomFieldFor(exercise.metric) ?? 'reps'] === null;
    if (empty) setLoadNotice(t(isTimedMetric(exercise.metric) ? 'cycle.enterSeconds' : 'cycle.enterReps'));
    return empty;
  };

  /** Left and right in one tap: the other side takes the value and the load of the side in hand. */
  const completeBothSides = (exercise: SessionExercise, set: SessionSet) => settle(set.id, async () => {
    if (needsValue(exercise, set)) return;
    const other = exercise.sets.find((item) => item.pairId === set.pairId && item.id !== set.id);
    if (!set.pairId || !other || other.completedAt) return;
    tapFeedback('success');
    await writes.current;
    await recordElapsedRestIfRunning(set.id);
    releaseSuperset(set.id);
    const at = new Date();
    const field = exercise.metric === 'distance' ? 'distanceM' : 'reps';
    const value = set[field] ?? 0;
    patchSet(set.id, { completedAt: at });
    patchSet(other.id, { [field]: value, addedLoadKg: set.addedLoadKg, completedAt: at });
    if (other[field] !== value) await updateSet(other.id, field, value);
    if (other.addedLoadKg !== set.addedLoadKg) await updateSet(other.id, 'addedLoadKg', set.addedLoadKg);
    await completeSet(set.id, at);
    await completeSet(other.id, at);
    if (workout) { await sizeFromTest(workout.id, set.id); await fitLastDailySet(workout.id, set.id); }
    await afterSetDone(other.id, set.id);
  });

  const completeRegularSet = (setId: string) => settle(setId, async () => {
    const owner = workout?.exercises.find((exercise) => exercise.sets.some((item) => item.id === setId));
    const target = owner?.sets.find((item) => item.id === setId);
    if (owner && target && needsValue(owner, target)) return;
    tapFeedback('success');
    await recordElapsedRestIfRunning(setId);
    releaseSuperset(setId);
    patchSet(setId, { completedAt: new Date() });
    await completeSet(setId);
    if (workout) { await sizeFromTest(workout.id, setId); await fitLastDailySet(workout.id, setId); }
    await afterSetDone(setId);
  });

  /** One more set for a muscle group that ended its sets short of the reps of the day. */
  const addForTarget = async (group: DailyRepsGroup, entryId: string) => {
    if (!workout) return;
    tapFeedback();
    await addDailySet(workout.id, group, entryId);
    await refresh(workout.id);
  };

  /** Reopens a set; when it was the last one done, the rest it started stops too. */
  const reopenSet = (set: SessionSet) => settle(set.id, async () => {
    tapFeedback();
    const latest = workout?.exercises.flatMap((exercise) => exercise.sets).reduce<SessionSet | null>(
      (last, item) => (item.completedAt && (!last?.completedAt || item.completedAt > last.completedAt) ? item : last), null);
    patchSet(set.id, { completedAt: null });
    if (latest?.id === set.id) skipRest();
    await uncompleteSet(set.id);
  });

  const saveRpe = async (set: SessionSet, rpe: number | null) => {
    patchSet(set.id, { rpe });
    await updateSetRpe(set.id, rpe);
    if (workout) await refresh(workout.id);
  };

  const saveFormRating = async (set: SessionSet, rating: number | null) => {
    tapFeedback();
    patchSet(set.id, { formRating: rating });
    await setSetFormRating(set.id, rating);
    if (workout) await refresh(workout.id);
  };

  const saveRomRating = async (set: SessionSet, rating: number | null) => {
    tapFeedback();
    patchSet(set.id, { romRating: rating });
    await setSetRomRating(set.id, rating);
    if (workout) await refresh(workout.id);
  };

  /** Saves the elapsed time and starts rest once, even if manual completion races the timer. */
  const recordHold = (setId: string, seconds: number) => settle(setId, async () => {
    tapFeedback('success');
    await updateSet(setId, 'durationSec', seconds);
    await completeSet(setId);
    if (workout) await sizeFromTest(workout.id, setId);
    await afterSetDone(setId);
  });

  // A target hold that reaches its time records itself.
  const hold = useHoldTimer((setId, seconds) => void recordHold(setId, seconds));
  const holdingSetId = hold.active?.setId;

  /** Stop pressed: during the countdown this cancels, afterwards it records the time held. */
  const finishCurrentHold = async () => {
    const active = hold.active;
    const seconds = hold.stop();
    if (!active || seconds === 0) return;
    await recordHold(active.setId, seconds);
  };

  /** Completes a set with its entered value; for holds this skips the timer (a running one is dropped). */
  const completeHoldManually = (setId: string) => {
    if (hold.active?.setId === setId) hold.stop();
    return completeRegularSet(setId);
  };

  /** Rating a set only saves the RPE: the set is completed by its own button, never by the rating. */
  const rateSet = async (set: SessionSet, rpe: number | null) => {
    await saveRpe(set, rpe);
  };

  /** From the rest bar: rates the whole set. The other side of a pair follows, unless it was given its own value. */
  const rateWholeSet = async (exercise: SessionExercise, set: SessionSet, rpe: number | null) => {
    const sides = exercise.sets.filter((item) => item.id === set.id
      || (set.pairId && item.pairId === set.pairId && item.completedAt && (item.rpe === null || item.rpe === set.rpe)));
    for (const side of sides) patchSet(side.id, { rpe });
    for (const side of sides) await updateSetRpe(side.id, rpe);
    if (workout) await refresh(workout.id);
  };

  const startHoldFor = (set: SessionSet) => {
    if (hold.active || emom.plan || timed.plan) return;
    void recordElapsedRestIfRunning(set.id);
    skipRest();
    // An all-out hold has no time to reach: it counts up until stopped.
    if (set.durationSec === null) hold.start(set.id, 'free', 0);
    else hold.start(set.id, holdModeFor(set.id), set.durationSec);
  };

  const offerUndo = (message: string, removed: RemovedRows | null) => {
    if (removed) setUndo({ message, removed });
  };

  /** Swiped away: removed at once with "Restore", except a set with clips, which asks in its sheet. */
  const removeSetFromRow = async (exercise: SessionExercise, set: SessionSet) => {
    if (!workout) return;
    // A recorded round of a running EMOM stays: removing it would let the clock record that round again.
    if (set.completedAt && exercise.entryId === emomEntryId) return;
    if (set.clipCount > 0) { setSetSheet({ exercise, setId: set.id }); return; }
    if (hold.active?.setId === set.id) hold.stop();
    offerUndo(t('logger.removedSet', { number: set.index }), await removeSetWithUndo(set.id));
    await refresh(workout.id);
  };

  const confirmFinish = async () => {
    if (!workout) return;
    setFinishOpen(false);
    // One-sided sets with a single side done block the end: say which, and take the user to them.
    if (incompletePairs(workout.exercises).length > 0) { setPairsOpen(true); return; }
    void Speech.stop();
    void cancelRestFinishedNotification().catch(() => undefined);
    if (!await timed.stop()) return;
    if (emom.plan) await emom.stop();
    try {
      await finishWorkout(workout.id);
      // All-out sets of a program become the new max; failing to note them must not keep the workout open.
      await recordMaxTests(workout.id).catch(() => []);
    }
    catch (error) {
      if (error instanceof IncompletePairError) setPairsOpen(true);
      else Alert.alert(t('history.saveError'), error instanceof Error ? error.message : String(error));
      return;
    }
    router.replace({ pathname: '/workout/summary/[id]', params: { id: workout.id } });
  };

  /** Asks before throwing away something recorded; a workout with nothing logged goes at once. */
  const askDiscard = async () => {
    if (!workout) return;
    const busy = hold.active || emom.plan || timed.plan;
    if (busy || await workoutHasContent(workout.id).catch(() => true)) { setDiscardOpen(true); return; }
    await confirmDiscard();
  };

  const confirmDiscard = async () => {
    if (!workout) return;
    setDiscardOpen(false);
    hold.stop();
    skipRest();
    void Speech.stop();
    try {
      await discardActiveWorkout(workout.id);
    } catch {
      Alert.alert(t('history.deleteError'));
      return;
    }
    router.replace('/(tabs)/today');
  };

  /** Launches narrated mode for the whole workout or for a single exercise entry. */
  const startNarration = async (entryId?: string, exerciseId?: string) => {
    if (!workout) return;
    if (!await timed.stop()) return;
    if (emom.plan) await emom.stop();
    hold.stop();
    skipRest();
    writePreference(narrationDraftKey(workout.id, { entryId }), 'null');
    const params: { id: string; entryId?: string; exerciseId?: string } = { id: workout.id };
    if (entryId) params.entryId = entryId;
    if (exerciseId) params.exerciseId = exerciseId;
    router.push({ pathname: '/workout/narrate/[id]', params });
  };

  const removeExercise = async (exercise: SessionExercise) => {
    setRemoveExerciseFor(null);
    if (!workout) return;
    if (exercise.entryId === timed.plan?.entryId && !await timed.stop()) return;
    if (exercise.entryId === emomEntryId) await emom.stop();
    await removeExerciseEntry(exercise.entryId);
    await refresh(workout.id);
  };

  /** Without clips a removal can be undone, so it happens at once with a "Restore" toast. */
  const removeExerciseOrConfirm = async (exercise: SessionExercise) => {
    setOptionsFor(null);
    if (!workout) return;
    if (exercise.sets.some((set) => set.clipCount > 0)) { setRemoveExerciseFor(exercise); return; }
    if (exercise.entryId === timed.plan?.entryId && !await timed.stop()) return;
    if (exercise.entryId === emomEntryId) await emom.stop();
    offerUndo(t('logger.removedExercise', { name: exercise.name }), await removeExerciseEntryWithUndo(exercise.entryId));
    await refresh(workout.id);
  };

  /**
   * Empties an exercise (or the whole workout) of sets and keeps the exercises; "Restore" puts them back. With
   * `openOnly` the logged sets of the exercise stay.
   */
  const clearSets = async (scope: { exercise: SessionExercise } | null, openOnly = false) => {
    setOptionsFor(null);
    setClearAllOpen(false);
    if (!workout) return;
    const targets = scope ? [scope.exercise] : workout.exercises;
    if (hold.active) hold.stop();
    if (targets.some((exercise) => exercise.entryId === timed.plan?.entryId) && !await timed.stop()) return;
    if (targets.some((exercise) => exercise.entryId === emomEntryId)) await emom.stop();
    if (scope && openOnly) {
      const removed = await removeOpenSetsWithUndo(scope.exercise.entryId);
      offerUndo(t('logger.clearedSets', { count: groupSets(removed?.sets ?? []).length }), removed);
      await refresh(workout.id);
      return;
    }
    const count = targets.reduce((sum, exercise) => sum + exercise.sets.length, 0);
    offerUndo(t('logger.clearedSets', { count }), await clearSetsWithUndo(scope ? { entryId: scope.exercise.entryId } : { workoutId: workout.id }));
    await refresh(workout.id);
  };

  const createExercise = async (name: string) => {
    if (!workout) return;
    if (replacing && replacing.entryId === timed.plan?.entryId && !await timed.stop()) return;
    setPickerOpen(false);
    router.push({ pathname: '/exercise/new', params: { addTo: workout.id, ...(replacing ? { replaceEntry: replacing.entryId, metric: replacing.metric, ...(replacing.category ? { category: replacing.category } : {}) } : {}), ...(name ? { name } : {}) } });
    setReplacing(null);
  };

  const sheetExercise = setSheet ? workout?.exercises.find((item) => item.entryId === setSheet.exercise.entryId) : undefined;
  const sheetSet = sheetExercise?.sets.find((item) => item.id === setSheet?.setId);
  const sheetPrevPerf = sheetExercise ? previous.get(sheetExercise.exerciseId) : undefined;
  const sheetClusterSuggestion = (() => {
    if (!suggestions.on || !sheetExercise || !sheetPrevPerf) return null;
    const sheetRule = exerciseRules.get(sheetExercise.exerciseId) ?? null;
    const suggestion = evaluateExerciseRule(sheetRule, {
      metric: sheetExercise.metric,
      defaultRestSec: restForSet(sheetExercise.exerciseId, { kind: 'working', restSec: null }) || undefined,
      sets: sheetPrevPerf.sets.map((s) => ({
        reps: s.reps ?? undefined,
        durationSec: s.durationSec ?? undefined,
        addedLoadKg: s.addedLoadKg ?? 0,
        formRating: s.formRating ?? null,
        rpe: s.rpe ?? null,
        restSec: s.restSec ?? null,
        assisted: (s.bands?.length ?? 0) > 0,
        cluster: s.cluster ?? null,
      })),
    });
    const plan = extractActionableClusterPlan(suggestion);
    const formatted = formatRuleSuggestion(suggestion, t);
    return plan?.cluster && formatted ? { label: formatted.text, cluster: plan.cluster } : null;
  })();

  const applyClusterSuggestion = async (exercise: SessionExercise, plan: ActionableClusterPlan) => {
    if (!workout) return;
    if (plan.addedLoadKg != null && plan.addedLoadKg !== 0) {
      await allowLoad(exercise);
    }
    const updated = await applyClusterSuggestionToEntry(exercise.entryId, plan);
    if (updated > 0) {
      await refresh(workout.id);
      const value = plan.cluster
        ? formatClusterNotation(plan.cluster, plan.mode)
        : plan.mode === 'time'
          ? `${plan.straightTarget ?? 0} s`
          : String(plan.straightTarget ?? 0);
      setLoadNotice(t('cluster.appliedSuggestion', { count: updated, value }));
    }
  };

  const applyTempo = async (exercise: SessionExercise, tempo: string) => {
    const count = await setTempo({ entryId: exercise.entryId }, tempo);
    if (workout) await refresh(workout.id);
    setLoadNotice(t('tempo.applied', { count, value: tempo }));
  };

  const setValueForExercise = async (
    exercise: SessionExercise,
    set: SessionSet,
    field: 'reps' | 'durationSec' | 'distanceM' | 'addedLoadKg',
    value: number,
  ) => {
    if (field === 'addedLoadKg' && value !== 0) await allowLoad(exercise);
    await updateSet(set.id, field, value);
    if (workout && set.completedAt) await fitLastDailySet(workout.id, set.id);
    if (workout) await refresh(workout.id);
  };
  const addSetForExercise = async (exercise: SessionExercise) => {
    if (exercise.entryId === emomEntryId) {
      await addEmomRound();
    } else {
      await addSet(exercise.entryId);
      if (workout) await refresh(workout.id);
    }
  };
  const updateClusterForExercise = async (
    exercise: SessionExercise,
    set: SessionSet,
    cluster: Parameters<typeof updateSetCluster>[1],
    completedAll: boolean,
  ) => {
    await updateSetCluster(set.id, cluster, {
      mode: exercise.metric === 'time' || exercise.metric === 'time_load' ? 'time' : 'reps',
      complete: completedAll ? true : undefined,
    });
    if (workout) await refresh(workout.id);
  };
  const addCopiesForExercise = async (exercise: SessionExercise, count: number) => {
    await addSet(exercise.entryId, undefined, count);
    if (workout) await refresh(workout.id);
  };
  const addWarmupForExercise = async (exercise: SessionExercise) => {
    await addWarmupSet(exercise.entryId);
    if (workout) await refresh(workout.id);
  };
  const copyAllLastForExercise = async (exercise: SessionExercise) => {
    const prev = previous.get(exercise.exerciseId);
    const copyable = copyableSets(exercise, prev);
    await Promise.all(copyable.map(({ set, values }) => copyValuesToSet(set.id, values)));
    await addWarmupsFromLastTime(exercise.entryId, prev?.warmups ?? []);
    await addWorkingSetsFromLastTime(exercise.entryId, prev?.sets ?? []);
    if (workout) await refresh(workout.id);
  };
  const refreshCurrentWorkout = () => (workout ? refresh(workout.id) : Promise.resolve());

  if (loading) return <Screen><SkeletonCard lines={3} /><SkeletonList rows={3} /></Screen>;
  if (loadFailed) return <Screen><LoadError onRetry={() => { setLoading(true); setLoadAttempt((count) => count + 1); }} /></Screen>;
  if (!workout) return <Screen><PageHeading title={t('workout.unavailable')} subtitle={t('workout.finished')} /><ActionButton label={t('workout.backToToday')} onPress={() => router.replace('/(tabs)/today')} /></Screen>;

  const totalSets = workout.exercises.reduce((total, exercise) => total + groupSets(exercise.sets).length, 0);
  const workoutName = displayWorkoutName(workout.name, t('log.pastName'));
  const focused = workout.exercises.find((exercise) => exercise.entryId === openExerciseId);
  const next = handExercise;
  const exercisePosition = focused ? workout.exercises.indexOf(focused) + 1 : 0;
  const previousExercise = focused ? workout.exercises[exercisePosition - 2] : undefined;
  const followingExercise = focused ? workout.exercises[exercisePosition] : undefined;
  const background = palette.workoutBackground;
  const footerColor = palette.workoutFooter;
  const nextOther = next && next.entryId !== focused?.entryId ? next
    : workout.exercises.slice(exercisePosition).find((entry) => entry.sets.some((set) => !set.completedAt));
  // The set the footer logs: the first one still to do of the exercise in hand.
  const focusedOpenSet = focused?.sets.find((set) => !set.completedAt) ?? null;
  const focusedTimedSet = Boolean(focused?.metric.startsWith('time') && !emom.plan);
  const canForceFocusedHold = focusedTimedSet && !timed.plan;
  const setLabelOf = (exercise: SessionExercise, set: SessionSet) => {
    const number = groupSets(exercise.sets.filter((item) => item.kind === set.kind && item.index <= set.index)).length;
    const name = set.kind === 'warmup' ? t('ledger.warmup') : t('simple.setNumber', { number });
    return set.side === 'left' || set.side === 'right' ? `${name} · ${sideWord(set.side, t)}` : name;
  };
  const focusedOpenLabel = focused && focusedOpenSet ? setLabelOf(focused, focusedOpenSet) : '';
  // While resting, the last working set done can be rated from the footer.
  const rateTarget = (() => {
    let best: { exercise: SessionExercise; set: SessionSet } | null = null;
    for (const exercise of workout.exercises) for (const set of exercise.sets) {
      if (set.completedAt && set.kind === 'working' && (!best || set.completedAt > best.set.completedAt!)) best = { exercise, set };
    }
    return best ? { ...best, label: setLabelOf(best.exercise, best.set).replace(/ · .*$/, '') } : null;
  })();
  const timedExercise = timed.plan ? workout.exercises.find((item) => item.entryId === timed.plan?.entryId) ?? null : null;
  // The first hold can already count before the first completed cycle reaches the database.
  const hasTimedHolds = finishOpen && timed.plan && timed.phase && timed.phase.phase !== 'countdown' &&
    (timed.phase.phase !== 'hold' || timed.phase.round > 1 || timed.phase.secondsLeft < timed.plan.holdSec);
  const timedView = timed.plan && timed.phase ? { exercise: timedExercise?.name ?? '', phase: timed.phase } : null;
  const pendingTimedNarration = timedSetupFor ? readTimedNarration(workout.id) : null;
  const canResumeTimedNarration = pendingTimedNarration && pendingTimedNarration.entryId === timedSetupFor?.entryId
    && timedSetupFor.sets.some((set) => set.pairId && !set.completedAt && pendingTimedNarration.setIds.includes(set.id));
  const emomExercise = emom.plan ? workout.exercises.find((item) => item.entryId === emom.plan?.entryId) ?? null : null;
  const emomView: EmomView | null = emom.plan && emom.phase ? {
    exercise: emomExercise?.name ?? '',
    intervalSec: emom.plan.intervalSec,
    rounds: emom.plan.rounds,
    phase: emom.phase,
    done: emomDoneValues(emomExercise, emom.plan),
    value: emom.plan.value,
    field: emom.plan.field,
    canAddRound: emom.phase.phase !== 'done' && !(emom.phase.phase === 'running' && emom.phase.round >= emom.plan.rounds),
  } : null;
  const lowReadiness = (workout.sleep !== null && workout.sleep <= 2) || (workout.energy !== null && workout.energy <= 2) || (workout.soreness !== null && workout.soreness >= 4);
  const toastOffset = footerHeight + 8;
  const resumeExercise = next?.sets.some((set) => !set.completedAt) ? next : autoHandExercise;
  function canMove(exercise: SessionExercise, offset: -1 | 1) {
    const entries = workout?.exercises ?? [];
    const candidate = entries[entries.findIndex((entry) => entry.entryId === exercise.entryId) + offset];
    return Boolean(candidate && candidate.groupId === exercise.groupId &&
      (workout?.groupLayout ? candidate.workoutGroupId === exercise.workoutGroupId : candidate.block === exercise.block));
  }
  const addExerciseAction = <OverviewButton label={t('workout.addExercise')} icon="add" accent grow onPress={() => setPickerOpen(true)} />;
  // Large text: short labels that fit side by side; the list already marks the next exercise.
  const startLabel = resumeExercise ? t(completedCount === 0 ? 'liveWorkout.startExercise' : 'liveWorkout.resumeExercise', { name: resumeExercise.name }) : '';
  const actions = (
    <View style={[styles.footerRow, largeText && styles.footerWrap]}>
      {resumeExercise ? <OverviewButton label={largeText ? t(completedCount === 0 ? 'simple.startShort' : 'simple.resumeShort') : startLabel} accessibilityLabel={startLabel} icon="play" accent grow onPress={() => openExercise(resumeExercise)} /> : addExerciseAction}
      <OverviewButton label={t('liveWorkout.finish')} grow={largeText} onPress={() => setFinishOpen(true)} />
    </View>
  );
  // On an exercise the rest bar rates the set just done with one tap; its title sits on the bar's handle line, except at large text.
  const barRates = Boolean(restEndsAt !== null && rateTarget && showRatings && showRpe && focused && !hold.active && !emomView && !timedView);
  // Without tiles (all exercises, or the RPE prompt off) the handle line is the whole rating.
  const ratingOnHandle = Boolean(restEndsAt !== null && rateTarget && showRatings && !largeText && !hold.active && !emomView && !timedView);
  // Naming the next exercise only helps when it is not the one on screen.
  const restNextName = next && next.entryId !== focused?.entryId ? next.name : undefined;

  const dailyStrip = (exercise: SessionExercise) => {
    const group = dailyReps.find((item) => item.entries.some((entry) => entry.id === exercise.entryId));
    if (!group || measureOf(exercise.metric) !== 'reps') return null;
    const progress = dailyRepsProgress(group, workout.exercises);
    return <DailyRepsStrip view={{ mark: group.mark, ...progress }} addReps={repsToAdd(group, exercise, progress.left)} onAdd={() => void addForTarget(group, exercise.entryId)} />;
  };
  const renderExercise = (exercise: SessionExercise) => {
    const prev = previous.get(exercise.exerciseId);
    const copyable = copyableSets(exercise, prev);
    const missesSets = missingWarmups(exercise, prev) > 0 || missingWorkingSets(exercise, prev) > 0;
    const canCopyAll = copyable.length > 0 || missesSets;
    // Every set still open and already as last time (none logged, none added): copying would change nothing, so the strip offers to clear them.
    const prefilled = copyable.length > 0 && copyable.length === exercise.sets.length && !missesSets && copyable.every(({ set, values }) => matchesLastTime(set, values));
    return (
      <View key={`${exercise.entryId}-${scaleKey}`} style={styles.focusExerciseStack}>
      <ExerciseCard
        focus
        liveLayout={focusMode ? 'standalone' : 'inline'}
        footerAction={!dockMinimized}
        onOpenTelemetry={
          telemetryOn && telemetry &&
          (telemetry.telemetry.bestComparable.status === 'candidate' || telemetry.telemetry.bestComparable.status === 'confirmed')
            ? () => { tapFeedback(); setTelemetrySheet(true); }
            : undefined
        }
        inolPill={
          exercise.sets.some((set) => set.completedAt && (set.reps ?? 0) > 0 && ((set.rpe ?? 0) >= 6 || set.addedLoadKg > 0)) ? (
            <ExerciseInolStrip
              pill
              workoutId={workout.id}
              exercise={exercise}
              readiness={{
                sleep: workout.sleep,
                energy: workout.energy,
                soreness: workout.soreness,
              }}
            />
          ) : undefined
        }
        wrapSetEditor={(editor) => (
          <ExerciseSwipeArea previousId={previousExercise?.entryId} nextId={followingExercise?.entryId} onNavigate={swipeToExercise}>
            {editor}
          </ExerciseSwipeArea>
        )}
        onOpenExerciseNote={() => openExerciseNote(exercise)}
        onSetExpanded={() => selectEntry(exercise.entryId)}
        exercise={exercise}
        collapsed={false}
        onToggleCollapsed={showOverview}
        previous={prev}
        hold={hold.active}
        holdModeFor={holdModeFor}
        onHoldMode={updateHoldMode}
        onChange={changeSet}
        onSetValue={(set, field, value) => void setValueForExercise(exercise, set, field, value)}
        onClusterChange={(set, cluster, completedAll) => void updateClusterForExercise(exercise, set, cluster, completedAll)}
        suggestions={suggestions.on}
        tempoByProgram={suggestions.tempoByProgram.includes(exercise.exerciseId)}
        onApplyClusterSuggestion={(plan: ActionableClusterPlan) => void applyClusterSuggestion(exercise, plan)}
        onApplyTempo={(tempo) => void applyTempo(exercise, tempo)}
        onComplete={(set) => void completeHoldManually(set.id)}
        onCompleteBoth={(set) => void completeBothSides(exercise, set)}
        ratedInBar={barRates && !dockMinimized && rateTarget ? rateTarget.set.pairId ?? rateTarget.set.id : null}
        onStartHold={startHoldFor}
        onFinishHold={() => void finishCurrentHold()}
        onAddSet={() => void addSetForExercise(exercise)}
        showRatings={showRatings}
        onAddCopies={exercise.entryId === emomEntryId ? undefined : (count) => void addCopiesForExercise(exercise, count)}
        onAddWarmup={() => void addWarmupForExercise(exercise)}
        onCopyAllLast={canCopyAll && !prefilled ? () => void copyAllLastForExercise(exercise) : undefined}
        onClearPrefilled={prefilled ? () => void clearSets({ exercise }, true) : undefined}
        onSetOptions={(set, view) => openSetOptions(exercise, set, view)}
        onToggleWarmup={(set) => void toggleWarmup(set)}
        setRecords={records.sets}
        onPressRecord={(set) => {
          const list = records.setDetails.get(set.id) ?? [];
          if (list.length === 0) return;
          setRecordExplain({
            exerciseName: exercise.name,
            setLabel: set.kind === 'warmup' ? 'W' : String(set.index),
            records: list,
          });
        }}
        onOpenVbt={(set) => setVbtSheet({ exercise, setId: set?.id ?? null })}
        vbtActive={vbtJobs.some((job) => isVbtJobActive(job) && job.exerciseId === exercise.exerciseId)}
        volumeRecords={records.volume.filter((record) => record.exerciseId === exercise.exerciseId)}
        sameLoadRecords={records.sameLoad.filter((record) => record.exerciseId === exercise.exerciseId)}
        exerciseGoals={exerciseGoals.get(exercise.exerciseId) ?? null}
        dailyReps={dailyStrip(exercise)}
        emomLabel={exercise.entryId === emomEntryId && emom.phase ? emomBadge(emom.phase, emom.plan!, t) : null}
        onUncomplete={(set) => void reopenSet(set)}
        onRemoveSet={(set) => void removeSetFromRow(exercise, set)}
        showRpe={showRpe}
        defaultRest={restForSet(exercise.exerciseId, { kind: 'working', restSec: null })}
        onFormRating={(set, rating) => void saveFormRating(set, rating)}
        onRomRating={(set, rating) => void saveRomRating(set, rating)}
        typeDone
        apparatusLabel={exercise.apparatusId && catalog ? apparatusName(catalog.apparatus.find((item) => item.id === exercise.apparatusId), t) : null}
        firstTimeLabel={exercise.apparatusAffectsDifficulty && exercise.apparatusId && catalog ? t('equipment.firstTimeOn', { name: apparatusName(catalog.apparatus.find((item) => item.id === exercise.apparatusId), t) }) : undefined}
        describeBands={(set) => (bandIndex ? describeSetBands(set, bandIndex, t) : null)}
        compareBands={compareBands}
        renderBandsEditor={(set) => <SetBandsField key={set.id} exercise={exercise} set={set} onChanged={refreshCurrentWorkout} />}
        onRpe={(set, rpe) => void rateSet(set, rpe)}
        progressionRule={exerciseRules.get(exercise.exerciseId) ?? null}
        onOptions={() => setOptionsFor(exercise)}
          />
      </View>
    );
  };

  const dockActiveTimer = Boolean(hold.active || restEndsAt !== null);
  const dockSummaryLabel = timedView && timed.plan
    ? timedView.exercise
    : emomView
      ? emomBadge(emomView.phase, emom.plan!, t)
      : hold.active
        ? hold.active.phase.phase === 'countdown'
          ? t('logger.getReady')
          : hold.active.mode === 'target'
            ? t('logger.holdingTarget', { time: formatClock(hold.active.targetSec) })
            : t('logger.holding')
        : restEndsAt !== null
          ? restNextName ? t('liveWorkout.restingNext', { name: restNextName }) : t('logger.resting')
          : freeRest
            ? t('totalGoal.freeRest')
            : focused
              ? focusedOpenSet
                ? (focusedTimedSet ? t('simple.startHold', { set: focusedOpenLabel }) : t('simple.logSet', { set: focusedOpenLabel }))
                : nextOther ? t('simple.nextExercise', { name: nextOther.name }) : t('workout.finish')
              : resumeExercise
                ? t(completedCount === 0 ? 'liveWorkout.startExercise' : 'liveWorkout.resumeExercise', { name: resumeExercise.name })
                : t('workout.finish');
  const dockSummaryValue = hold.active
    ? <Text style={[styles.minTimerValue, { color: palette.heroText }]}>{holdDisplay(hold.active)}</Text>
    : restEndsAt !== null
      ? <RestCountdown key={restEndsAt} endsAt={restEndsAt} voiceCues={voiceCues} onEnd={endRest} compact />
      : freeRest
        ? <FreeRestElapsed since={freeRest.since} />
        : null;

  const dailyViews = dailyReps.filter((group) => workout.exercises.some((exercise) => group.entries.some((entry) => entry.id === exercise.entryId))).map((group) => ({ mark: group.mark, ...dailyRepsProgress(group, workout.exercises) }));
  const overviewList = (inDrawer: boolean) => (
    <WorkoutOverview editing={editingOverview} onEditing={inDrawer ? setEditingOverview : undefined}
      addRow={workout.exercises.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); setDrawerOpen(false); setPickerOpen(true); }}
          style={({ pressed }) => [styles.addRow, { borderColor: palette.accentStrong, backgroundColor: pressed ? palette.accentSoft : palette.exerciseRow }]}>
          <Icon name="add" size={18} color={palette.accentStrong} />
          <Text style={[styles.addRowText, { color: palette.accentStrong }]}>{t('workout.addExercise')}</Text>
        </Pressable>
      ) : null}
      canMove={canMove} onMove={async (exercise, target) => {
        await changeWorkoutGroups(workout.id, { type: 'dropExercise', id: exercise.entryId, targetId: target.entryId });
        await refresh(workout.id);
      }} groups={groups} folded={foldedGroups} nextId={next?.entryId ?? null}
      onFold={(key) => setFoldedGroups((current) => {
        const updated = new Set(current);
        if (updated.has(key)) updated.delete(key); else updated.add(key);
        return updated;
      })}
      onFoldAll={(keys) => { setFoldedGroups(new Set(keys)); if (keys.length) showOverview(); }}
      onGroupSheet={setGroupSheet}
      renderExercise={(exercise, marker, wrapDrag) => (
        <View style={[styles.overviewExerciseRow, { borderBottomColor: palette.border, backgroundColor: exercise.entryId === next?.entryId ? palette.nextExercise : palette.exerciseRow }]}>
          {(wrapDrag ?? ((content) => content))(<View collapsable={false} style={styles.flex}>
            <WorkoutExerciseRow
              exercise={exercise}
              marker={marker}
              next={exercise.entryId === next?.entryId}
              onPress={() => openExercise(exercise)}
              onLongPress={editingOverview || wrapDrag ? undefined : () => setOptionsFor(exercise)}
              onOptions={editingOverview ? undefined : () => setOptionsFor(exercise)}
              footer={
                !editingOverview && exercise.sets.some((set) => set.completedAt && set.reps) ? (
                  <ExerciseInolStrip embedded workoutId={workout.id} exercise={exercise} readiness={workout} />
                ) : undefined
              }
            />
          </View>)}
          {editingOverview ? <IconButton icon="close" tone="plain" size={44} color={palette.textMuted}
            label={t('liveWorkout.removeNamedExercise', { name: exercise.name })}
            onPress={() => void removeExerciseOrConfirm(exercise)} /> : null}
        </View>
      )}
    />
  );

  const logAction = focused ? (hold.active ? null : (
              <View style={[styles.logAction, workout.exercises.length > 1 && styles.morphRow]}>
                {workout.exercises.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={previousExercise ? `${t('liveWorkout.previousMovement')}: ${previousExercise.name}` : t('liveWorkout.previousMovement')}
                    disabled={!previousExercise}
                    hitSlop={4}
                    onPress={() => { if (previousExercise) { tapFeedback(); openExercise(previousExercise); } }}
                    style={({ pressed }) => [
                      styles.morphNavBtn,
                      { opacity: !previousExercise ? 0.3 : pressed ? 0.6 : 1 },
                    ]}
                  >
                    <Icon name="chevron-back" size={22} color={palette.text} />
                  </Pressable>
                ) : null}
                <View style={styles.flex}>
                  {focusedOpenSet ? (
                    <ActionButton
                      compact
                      icon={largeText ? undefined : focusedTimedSet ? 'play' : 'checkmark'}
                      accessibilityLabel={t(focusedTimedSet ? 'simple.startHold' : 'simple.logSet', { set: focusedOpenLabel })}
                      // Large text: the set in hand is named right above, so the button stays one short line.
                      label={largeText ? t(focusedTimedSet ? 'simple.holdShort' : 'simple.logShort') : t(focusedTimedSet ? 'simple.startHold' : 'simple.logSet', { set: focusedOpenLabel })}
                      accessibilityHint={canForceFocusedHold ? t('logger.holdLongPressHint') : undefined}
                      longPressLabel={canForceFocusedHold ? t('logger.markDoneNoTimer') : undefined}
                      onLongPress={canForceFocusedHold ? () => void completeHoldManually(focusedOpenSet.id) : undefined}
                      onPress={() => {
                        tapFeedback('success');
                        if (focusedTimedSet) startHoldFor(focusedOpenSet);
                        else void completeHoldManually(focusedOpenSet.id);
                      }}
                    />
                  ) : nextOther ? (
                    <ActionButton compact icon={largeText ? undefined : 'arrow-forward'} label={largeText ? t('simple.nextShort') : t('simple.nextExercise', { name: nextOther.name })} accessibilityLabel={t('simple.nextExercise', { name: nextOther.name })} onPress={() => openExercise(nextOther)} />
                  ) : (
                    <ActionButton compact icon="flag" label={t('workout.finish')} onPress={() => setFinishOpen(true)} />
                  )}
                </View>
                {/* With every set done the main button already goes on: the arrow would only squeeze its label. */}
                {workout.exercises.length > 1 && (focusedOpenSet || !nextOther) ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={followingExercise ? `${t('liveWorkout.nextMovement')}: ${followingExercise.name}` : t('liveWorkout.nextMovement')}
                    disabled={!followingExercise}
                    hitSlop={4}
                    onPress={() => { if (followingExercise) { tapFeedback(); openExercise(followingExercise); } }}
                    style={({ pressed }) => [
                      styles.morphNavBtn,
                      { opacity: !followingExercise ? 0.3 : pressed ? 0.6 : 1 },
                    ]}
                  >
                    <Icon name="chevron-forward" size={22} color={palette.text} />
                  </Pressable>
                ) : null}
              </View>
            )) : actions;

  return (
    <View style={[styles.root, { backgroundColor: background }]}>
      <Screen
        scrollRef={scrollRef}
        backdrop={null}
        backgroundColor={background}
        footerColor={footerColor}
        columnStyle={styles.workoutColumn}
        footerAccessory={<View key={`dock-${scaleKey}`} onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}>
          <WorkoutDockFrame
            minimized={dockMinimized}
            collapsible={Boolean(dockActiveTimer || freeRest || timedView || emomView)}
            onToggle={() => setDockMinimized((current) => !current)}
            activeTimer={dockActiveTimer}
            summaryLabel={dockSummaryLabel}
            summaryValue={dockSummaryValue}
            leading={ratingOnHandle ? <RateSetLabel setLabel={rateTarget!.label} done={rateTarget!.set.rpe !== null && rateTarget!.set.formRating !== null} /> : undefined}
            trailing={ratingOnHandle ? <RateSetMore setLabel={rateTarget!.label} value={!barRates && rateTarget!.set.rpe !== null ? `${t('ledger.rpe')} ${formatRpe(rateTarget!.set.rpe)}` : null} onMore={() => openSetOptions(rateTarget!.exercise, rateTarget!.set)} /> : undefined}
          >
            {/* Large text: logging comes first, so the timer never pushes it out of the bar. */}
            {largeText ? logAction : null}
            {timedView && timed.plan ? (
              <TimedMethodMiniDock exercise={timedView.exercise} phase={timedView.phase} plan={timed.plan} onOpen={() => setTimedStage(true)} />
            ) : emomView ? (
              <EmomMiniDock view={emomView} label={emomBadge(emomView.phase, emom.plan!, t)} onOpen={() => setEmomStage(true)} />
            ) : hold.active || restEndsAt !== null ? (
              <>
                {ratingOnHandle && rateTarget ? (!barRates ? null :
                  <RpeTiles key={rateTarget.set.id} rpe={rateTarget.set.rpe} target={rateTarget.set.targetRpe} onRpe={(rpe) => void rateWholeSet(rateTarget.exercise, rateTarget.set, rpe)} />
                ) : restEndsAt !== null && rateTarget && showRatings ? (
                  <RateSetStrip
                    key={rateTarget.set.id}
                    setLabel={rateTarget.label}
                    rpe={rateTarget.set.rpe}
                    target={rateTarget.set.targetRpe}
                    onRpe={(rpe) => void rateWholeSet(rateTarget.exercise, rateTarget.set, rpe)}
                    form={rateTarget.set.formRating}
                    // On all exercises the bar stays one line high: the list needs the room.
                    showRpe={showRpe && Boolean(focused)}
                    onMore={() => openSetOptions(rateTarget.exercise, rateTarget.set)}
                  />
                ) : null}
                <TimerBar
                  hold={hold.active}
                  restEndsAt={restEndsAt}
                  restDurationSec={restDurationSec}
                  voiceCues={voiceCues}
                  onRestEnd={endRest}
                  onFinishHold={() => void finishCurrentHold()}
                  onForceHold={holdingSetId ? () => void completeHoldManually(holdingSetId) : undefined}
                  onExtend={() => adjustRest(REST_STEP_SEC)}
                  onReduce={() => adjustRest(-REST_STEP_SEC)}
                  onSkip={skipRest}
                  nextName={restNextName}
                />
              </>
            ) : freeRest ? (
              <FreeRestBar since={freeRest.since} restSec={freeRest.restSec} onStartRest={() => startRestTimer(freeRest.restSec, freeRest.setId)} onClose={() => setFreeRest(null)} />
            ) : null}
            {largeText ? null : logAction}
          </WorkoutDockFrame>
        </View>}
      >
        <Fragment key={scaleKey}>
        <WorkoutHeader
          title={workoutName}
          startedAt={workout.startedAt}
          done={completedCount}
          total={totalSets}
          onBack={focused ? showOverview : undefined}
          onLeave={leaveWorkout}
          onOpenExercises={focused ? () => setDrawerOpen(true) : undefined}
          onTitleLongPress={() => setDetailsOpen(true)}
          titleLongPressLabel={t('workoutDetails.editHint')}
          onMenu={() => setMenuOpen(true)}
          exercises={workout.exercises}
          currentId={focused?.entryId ?? next?.entryId ?? null}
          position={focused ? exercisePosition : undefined}
          editing={editingOverview}
          onEdit={!focused && workout.exercises.length > 0 ? () => setEditingOverview((current) => !current) : undefined}
        />
        {workout.notes ? <WorkoutNote kind="workoutNote" value={workout.notes} onPress={() => setNoteTarget({ kind: 'workoutNote', id: workout.id, context: workoutName, value: workout.notes })} /> : null}

        {readinessOpen ? (
          <Card style={styles.readinessCard}>
            <View style={styles.readyHeader}>
              <Text style={styles.readinessTitle}>{t('workout.readinessTitle')}</Text>
              <IconButton icon="close" tone="plain" label={t('common.close')} onPress={() => setReadinessOpen(false)} />
            </View>
            <Body>{t('workout.readinessHelp')}</Body>
            {lowReadiness ? <Text style={[styles.readinessHint, { color: palette.warning }]}>{t('workout.readinessSuggestion')}</Text> : null}
            <ReadinessRow label={t('workout.sleep')} value={workout.sleep} onChange={(value) => void saveReadiness('sleep', value)} />
            <ReadinessRow label={t('workout.energy')} value={workout.energy} onChange={(value) => void saveReadiness('energy', value)} />
            <ReadinessRow label={t('workout.soreness')} value={workout.soreness} onChange={(value) => void saveReadiness('soreness', value)} />
          </Card>
        ) : null}


        {focused ? (
          renderExercise(focused)
        ) : <>
          {totalSets > 0 && completedCount === totalSets ? <Body>{t('liveWorkout.readyToFinish')}</Body> : null}
          <DailyRepsOverview views={dailyViews} />
          {overviewList(false)}
          {workout.exercises.length === 0 ? <EmptyState icon="barbell-outline" title={t('workout.addFirst')} body={t('workout.savedDescription')} /> : null}
        </>}
        </Fragment>
      </Screen>

      {noteTarget ? <WorkoutNoteSheet key={`${noteTarget.kind}:${noteTarget.id}`} kind={noteTarget.kind} initial={noteTarget.value} context={noteTarget.context}
        onClose={() => setNoteTarget(null)}
        onSave={async (value) => {
          if (noteTarget.kind === 'setNote') await updateSetNote(noteTarget.id, value);
          else if (noteTarget.kind === 'exerciseNote') await updateEntryNote(noteTarget.id, value);
          else await updateWorkoutNote(noteTarget.id, value);
          await refresh(workout.id);
        }} /> : null}
      {groupSheet ? <WorkoutGroupSheet
        key={`${groupSheet.view}:${'group' in groupSheet ? groupSheet.group.id : groupSheet.parent?.id ?? ''}`}
        sheet={groupSheet} groups={groups} exercises={workout.exercises} onClose={() => setGroupSheet(null)} onChange={setGroupSheet}
        onSave={async (change) => {
          await changeWorkoutGroups(workout.id, change);
          await refresh(workout.id);
          if (change.type === 'deleteGroup' || change.type === 'deleteSuperset') setFoldedGroups((current) => {
            const next = new Set(current);
            next.delete(`group:${change.id}`);
            next.delete(`superset:${change.id}`);
            next.delete('group:loose');
            return next;
          });
          if (change.type === 'superset') setFoldedGroups((current) => {
            const next = new Set(current);
            next.delete(`group:${change.parentId ?? 'loose'}`);
            if (change.id) next.delete(`superset:${change.id}`);
            return next;
          });
        }} /> : null}
      <WorkoutMenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        subtitle={t('simple.menuSubtitle', { done: completedCount, total: totalSets })}
        position={focused ? t('simple.position', { current: exercisePosition, total: workout.exercises.length }) : undefined}
        hasNote={Boolean(workout.notes)}
        rated={workout.sleep !== null || workout.energy !== null || workout.soreness !== null}
        focusMode={focusMode}
        suggestions={suggestions.on}
        onSuggestions={suggestions.set}
        telemetryOn={telemetryOn}
        voiceCues={voiceCues}
        canNarrate={workout.exercises.some((exercise) => exercise.sets.some((set) => !set.completedAt))}
        canClear={workout.exercises.some((exercise) => exercise.sets.length > 0)}
        canFinish={workout.exercises.length > 0}
        onFinish={() => setFinishOpen(true)}
        onInol={() => router.push('/inol' as never)}
        onCheckIn={() => setReadinessOpen(true)}
        onFocus={() => { setFocusMode(!focusMode); writePreference(FOCUS_MODE_KEY, String(!focusMode)); }}
        onTelemetry={() => { setTelemetryOn(!telemetryOn); writePreference(TELEMETRY_ENABLED_KEY, String(!telemetryOn)); }}
        onVoice={toggleVoiceCues}
        onNarrate={() => setNarrationSetup({ subtitle: workoutName })}
        onOverview={focused ? showOverview : undefined}
        onDiscard={() => void askDiscard()}
        onDetails={() => setDetailsOpen(true)}
        onSave={() => setSaveOpen(true)}
        onClear={() => setClearAllOpen(true)}
      />
      <IncompletePairsSheet
        visible={pairsOpen}
        pairs={incompletePairs(workout.exercises)}
        onClose={() => setPairsOpen(false)}
        onGo={(pair: IncompletePair) => {
          setPairsOpen(false);
          const exercise = workout.exercises.find((entry) => entry.entryId === pair.entryId);
          if (exercise) {
            setFoldedGroups(new Set());
            openExercise(exercise);
          }
        }}
      />
      <Sheet visible={drawerOpen} onClose={() => setDrawerOpen(false)} title={workoutName}>
        {overviewList(true)}
        <View style={[styles.footerRow, largeText && styles.footerWrap]}>
          {resumeExercise ? <OverviewButton label={largeText ? t(completedCount === 0 ? 'simple.startShort' : 'simple.resumeShort') : startLabel} accessibilityLabel={startLabel} icon="play" accent grow onPress={() => openExercise(resumeExercise)} /> : addExerciseAction}
          <OverviewButton label={t('liveWorkout.finish')} grow={largeText} onPress={() => { setDrawerOpen(false); setFinishOpen(true); }} />
        </View>
      </Sheet>
      <Sheet visible={telemetrySheet} onClose={() => setTelemetrySheet(false)} title={t('telemetry.title')}>
        {telemetry ? <TelemetryPanel view={telemetry} bordered={false} /> : <Body>{t('telemetry.empty')}</Body>}
      </Sheet>
      <Toast
        message={undo?.message ?? null}
        actionLabel={t('logger.restore')}
        onAction={() => {
          const removed = undo?.removed;
          if (removed) void restoreRemoved(removed).then(() => refresh(workout.id));
          if (undo?.switched) void undoSwitch(undo.switched).then(() => refresh(workout.id));
        }}
        onHide={hideUndo}
        bottomOffset={toastOffset}
      />
      {timedView && timed.plan && timedStage ? (
        <TimedMethodStage
          exercise={timedView.exercise}
          plan={timed.plan}
          phase={timedView.phase}
          onConfirmRound={timed.confirmRound}
          onSkipRecovery={timed.skipRecovery}
          onStartTest={timed.startTest}
          onFinishTest={() => void timed.finishTest()}
          onStop={() => void timed.stop()}
          onClose={closeTimedStage}
          onRoundReps={timed.setRoundReps}
          onMaxReps={timed.setMaxReps}
          onUpdateCues={timed.updateCues}
        />
      ) : null}
      {emomView && emomStage && !timedView ? (
        <EmomStage
          view={emomView}
          onChange={(delta) => emom.setValue((emom.plan?.value ?? 0) + delta * (emom.plan?.field === 'durationSec' ? 5 : 1))}
          onAddRound={() => void addEmomRound()}
          onStop={() => void emom.stop()}
          onClose={closeEmomStage}
        />
      ) : null}
      {/* Above the EMOM screen (which sits on its own layer), touches pass through around the toast. */}
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.overStage]}>
        <Toast
          message={emomAdded?.message ?? null}
          actionLabel={t('emom.undo')}
          onAction={() => void undoEmomRound()}
          onHide={hideEmomAdded}
          bottomOffset={emomView && emomStage ? 160 : toastOffset}
        />
      </View>
      <Toast bottomOffset={toastOffset} message={emomNotice} onHide={() => setEmomNotice(null)} />
      <Toast bottomOffset={toastOffset} message={loadNotice} onHide={() => setLoadNotice(null)} />
      {replacement.toast}
      {replacement.sheet}

      <TimedMethodSetupSheet
        exercise={timedSetupFor}
        onClose={() => setTimedSetupFor(null)}
        onResumeNarration={canResumeTimedNarration ? async () => {
          if (!await timed.stop()) return;
          if (emom.plan) await emom.stop();
          hold.stop();
          skipRest();
          setTimedSetupFor(null);
          router.push({ pathname: '/workout/narrate/[id]', params: { id: workout.id, timed: '1' } });
        } : undefined}
        onStart={async (config) => {
          if (!await timed.stop()) return;
          if (emom.plan) await emom.stop();
          try {
            const current = await getActiveWorkout(workout.id);
            const exercise = current?.exercises.find((item) => item.entryId === config.entryId);
            if (!exercise) return;
            setTimedSetupFor(null);
            setFoldedGroups(new Set());
            setOpenExerciseId(config.entryId);
            hold.stop();
            skipRest();
            setTimedStage(true);
            timed.start(config, timedSidesFor(exercise.sets, exercise.unilateral, exercise.unilateralRestMode));
          } catch (error) {
            Alert.alert(t('history.saveError'), error instanceof Error ? error.message : String(error));
          }
        }}
        onNarrate={async (config) => {
          if (!await timed.stop()) return;
          if (emom.plan) await emom.stop();
          hold.stop();
          skipRest();
          try {
            const { entryId, exerciseId, lastMaxReps, ...settings } = config;
            const setIds = await planTimedRepsSets(workout.id, entryId, { ...settings, maxReps: lastMaxReps ?? settings.repsPerRound ?? 1 });
            writeTimedConfig(exerciseId, { ...settings, lastMaxReps });
            writeTimedNarration(workout.id, { entryId, setIds, prepSec: settings.countdownSec });
            writePreference(`narration.draft.${workout.id}.timed`, 'null');
            setTimedSetupFor(null);
            await refresh(workout.id);
            router.push({ pathname: '/workout/narrate/[id]', params: { id: workout.id, timed: '1' } });
          } catch (error) {
            Alert.alert(t('history.saveError'), error instanceof Error ? error.message : String(error));
          }
        }}
      />
      <EmomSetupSheet
        exercise={emomSetupFor}
        onClose={() => setEmomSetupFor(null)}
        onStart={async (config) => {
          if (!await timed.stop()) return;
          setEmomSetupFor(null);
          // The rounds fill this exercise's sets: show them.
          setFoldedGroups(new Set());
          setOpenExerciseId(config.entryId);
          hold.stop();
          skipRest();
          setEmomStage(true);
          if (emom.plan) void emom.stop().then(() => emom.start(config));
          else emom.start(config);
        }}
      />
      <NarrationSetupSheet
        visible={narrationSetup !== null}
        subtitle={narrationSetup?.subtitle}
        exerciseId={narrationSetup?.exerciseId}
        onClose={() => setNarrationSetup(null)}
        onStart={() => {
          const targetEntryId = narrationSetup?.entryId;
          const targetExerciseId = narrationSetup?.exerciseId;
          setNarrationSetup(null);
          void startNarration(targetEntryId, targetExerciseId);
        }}
      />
      <SaveToProgramSheet
        visible={saveOpen}
        defaultName={workout.name}
        workoutId={workout.id}
        exercises={workout.exercises}
        onClose={() => setSaveOpen(false)}
        onSaved={(program) => { setSaveOpen(false); setSavedTo({ id: program.id, name: program.name }); }}
      />
      <Toast
        message={savedTo ? t('saveToProgram.saved', { name: savedTo.name }) : null}
        actionLabel={t('saveToProgram.open')}
        onAction={() => { if (savedTo) router.push({ pathname: '/program/user/[id]', params: { id: savedTo.id } }); }}
        onHide={() => setSavedTo(null)}
        bottomOffset={toastOffset}
      />

      <Sheet
        visible={finishOpen}
        onClose={() => setFinishOpen(false)}
        title={t('logger.finishTitle')}
        body={hasTimedHolds ? t(timed.plan?.kind === 'reps' ? 'timedMethod.finishWorkoutReps' : 'timedMethod.finishWorkout') : completedCount > 0 ? `${t('logger.finishBody', { count: completedCount })}${tiny ? `\n\n${t('logger.tinyWorkout')}` : ''}` : t('logger.noCompleted')}
      >
        {hasTimedHolds || workout.exercises.some((e) => e.sets.some((s) => s.completedAt)) ? <ActionButton icon="flag" label={t('workout.finish')} onPress={() => void confirmFinish()} /> : null}
        <ActionButton label={t('logger.keepGoing')} secondary onPress={() => setFinishOpen(false)} />
        {!hasTimedHolds && (completedCount === 0 || tiny) ? (
          <ActionButton icon="close-circle-outline" label={t('workout.discard')} variant="danger" onPress={() => { setFinishOpen(false); setDiscardOpen(true); }} />
        ) : null}
      </Sheet>

      <Sheet
        visible={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title={t('workout.discardTitle')}
        body={completedCount > 0 ? t('workout.discardBody', { count: completedCount }) : t('workout.discardBodyEmpty')}
      >
        <ActionButton icon="trash-outline" label={t('workout.discardConfirm')} variant="danger" onPress={() => void confirmDiscard()} />
        <ActionButton label={t('logger.keepGoing')} secondary onPress={() => setDiscardOpen(false)} />
      </Sheet>

      <WorkoutDetailsSheet
        key={`${workout.id}:${detailsOpen}`}
        visible={detailsOpen}
        kind="performed"
        name={workout.name}
        notes={workout.notes}
        onClose={() => setDetailsOpen(false)}
        onSave={async (details) => { await updateWorkoutDetails(workout.id, details); await refresh(workout.id); setDetailsOpen(false); }}
      />

      <Sheet visible={optionsFor !== null} onClose={closeOptions} title={optionsFor?.name ?? t('logger.options')}
        subtitle={optionsFor ? t('simple.exercisePosition', { current: workout.exercises.indexOf(optionsFor) + 1, total: workout.exercises.length }) : undefined}>
        {optionsFor ? (
          <View key={`${optionsFor.entryId}-${optionsView ?? 'main'}-${scaleKey}`} style={styles.dockStack}>
            {optionsView === null ? <>
              {/* Frequently tweaked mid-workout settings stay directly editable in one tap (rest, apparatus, hold timer mode). */}
              <ExerciseRestFields key={`rest-${optionsFor.entryId}`} exercise={optionsFor} onSaved={() => void refresh(workout.id)} />
              {catalog && (optionsFor.apparatusIds?.length ?? 0) > 0 ? (
                <MenuGroup title={t('equipment.apparatusInWorkout')}>
                  <View style={styles.choiceRow}>
                    {optionsFor.apparatusIds!.map((apparatusId) => (
                      <Chip
                        key={apparatusId}
                        label={apparatusName(catalog.apparatus.find((item) => item.id === apparatusId), t)}
                        selected={optionsFor.apparatusId === apparatusId}
                        onPress={() => { void setEntryApparatus(optionsFor.entryId, apparatusId).then(() => refresh(workout.id)); }}
                      />
                    ))}
                  </View>
                  {optionsFor.apparatusAffectsDifficulty ? <Label>{t('equipment.apparatusCompareHint')}</Label> : null}
                </MenuGroup>
              ) : null}
              {optionsFor.metric === 'time' || optionsFor.metric === 'time_load' ? (
                <MenuGroup title={t('logger.holdMode')}>
                  <SegmentedControl<HoldMode>
                    value={optionsFor.sets[0] ? holdModeFor(optionsFor.sets[0].id) : sessionHoldMode}
                    onChange={(mode) => updateExerciseHoldMode(optionsFor, mode)}
                    options={[{ value: 'free', label: t('logger.holdFree') }, { value: 'target', label: t('logger.holdTarget') }]}
                  />
                  <Body>
                    {(optionsFor.sets[0] ? holdModeFor(optionsFor.sets[0].id) : sessionHoldMode) === 'target'
                      ? t('logger.holdTargetHint', { time: formatClock(optionsFor.sets.find((s) => !s.completedAt)?.durationSec ?? optionsFor.sets[0]?.durationSec ?? 30) })
                      : t('logger.holdFreeHint')}
                  </Body>
                </MenuGroup>
              ) : null}
              <MenuGrid>
                <MenuTile icon="swap-horizontal" label={t('simple.replace')} onPress={() => setOptionsView('replace')} />
                {/* With sets logged this workout keeps the exercise: another one takes its place from the next. */}
                {inProgram(prescribed.match, optionsFor.exerciseId) && optionsFor.sets.some((set) => set.completedAt && set.kind !== 'warmup') ? (
                  <MenuTile icon="git-compare-outline" label={t('replaceAhead.action')} onPress={() => {
                    const { program, session } = prescribed.match!;
                    const { exerciseId, name } = optionsFor;
                    setOptionsFor(null);
                    replacement.open({ programId: program.id, sessionId: session.id, exerciseId, workout: { id: workout.id, startedAt: workout.startedAt } }, name);
                  }} />
                ) : null}
                {emomFieldFor(optionsFor.metric) ? (
                  <MenuTile
                    icon="timer-outline"
                    label={optionsFor.entryId === emomEntryId ? t('emom.stop') : t('emom.open')}
                    onPress={() => {
                      const exercise = optionsFor;
                      setOptionsFor(null);
                      if (exercise.entryId === emomEntryId) void emom.stop();
                      else setEmomSetupFor(exercise);
                    }}
                  />
                ) : null}
                {timedMethodFits(optionsFor.metric) ? <MenuTile icon="hourglass-outline" label={t('timedMethod.menu')} onPress={() => { const exercise = optionsFor; setOptionsFor(null); setTimedSetupFor(exercise); }} /> : null}
                {optionsFor.sets.some((set) => !set.completedAt) ? (
                  <MenuTile
                    icon="volume-high-outline"
                    label={t('narration.start')}
                    onPress={() => {
                      const target = optionsFor;
                      setOptionsFor(null);
                      setNarrationSetup({ entryId: target.entryId, exerciseId: target.exerciseId, subtitle: target.name });
                    }}
                  />
                ) : null}
                <MenuTile icon="flag-outline" label={optionsFor.totalTarget != null ? t('totalGoal.edit') : t('totalGoal.set')} onPress={() => { setTotalFor(optionsFor); setOptionsFor(null); }} />
                <MenuTile icon="flame-outline" label={t('simple.addWarmups')} onPress={() => {
                  const exercise = optionsFor;
                  const warmups = previous.get(exercise.exerciseId)?.warmups ?? [];
                  setOptionsFor(null);
                  void (warmups.length > 0 ? addWarmupsFromLastTime(exercise.entryId, warmups) : addWarmupSet(exercise.entryId)).then(() => refresh(workout.id));
                }} />
              </MenuGrid>
              <MenuList>
                <MenuRow icon="construct-outline" label={t('logger.editExercise')} chevron onPress={() => {
                  const exerciseId = optionsFor.exerciseId;
                  setOptionsFor(null);
                  router.push({ pathname: '/exercise/new', params: { edit: exerciseId } });
                }} />
                <MenuRow icon="document-text-outline" label={t('logger.noteLabel')} value={optionsFor.notes ? optionsFor.notes : t('simple.add')} chevron onPress={() => { setOptionsFor(null); openExerciseNote(optionsFor); }} />
                <MenuRow icon="trending-up-outline" label={t('progRules.rowTitle')} value={ruleSummary(exerciseRules.get(optionsFor.exerciseId), optionsFor.metric, t)} chevron onPress={() => { const target = optionsFor; setOptionsFor(null); setRuleFor(target); }} />
                <MenuRow icon={optionsFor.demoUrl ? 'play-circle-outline' : 'link'} label={optionsFor.demoUrl ? t('logger.reference') : t('exercise.addReference')} chevron onPress={() => { setReferenceFor(optionsFor); setOptionsFor(null); }} />
                <MenuRow icon="open-outline" label={t('logger.openExercise')} chevron onPress={() => { const exerciseId = optionsFor.exerciseId; setOptionsFor(null); openExercisePage(exerciseId); }} />
                <MenuRow icon="layers-outline" label={t('simple.moveGroup')} value={groups.find((group) => group.exercises.some((entry) => entry.entryId === optionsFor.entryId))?.name} chevron onPress={() => setOptionsView('setup')} />
                <MenuRow icon="analytics-outline" label={t('simple.historyCompare')} chevron onPress={() => setOptionsView('history')} />
                {telemetryOn && telemetry ? (
                  <MenuRow icon="pulse-outline" label={t('telemetry.title')} chevron onPress={() => { setOptionsFor(null); setTelemetrySheet(true); }} />
                ) : null}
              </MenuList>
              <MenuList>
                {openSetCount(optionsFor) > 0 ? <MenuRow icon="remove-outline" label={t('logger.clearOpenSets')} value={String(openSetCount(optionsFor))} onPress={() => void clearSets({ exercise: optionsFor }, true)} /> : null}
                {optionsFor.sets.length > 0 ? <MenuRow tone="danger" icon="remove-circle-outline" label={t('logger.clearSets')} onPress={() => void clearSets({ exercise: optionsFor })} /> : null}
                <MenuRow tone="danger" icon="trash-outline" label={t('logger.removeExercise')} onPress={() => void removeExerciseOrConfirm(optionsFor)} />
              </MenuList>
            </> : <>
              {optionsView === 'replace' ? (
                <SwitchSection key={`switch-${optionsFor.entryId}-${optionsFor.exerciseId}`} exercise={optionsFor} suggestions={suggestions.on} onSwitch={(id, name) => void switchTo(optionsFor, id, name)} onOther={() => { setReplacing(optionsFor); setOptionsFor(null); setPickerOpen(true); }} />
              ) : null}
              {optionsView === 'setup' ? <>
                {!workout.groupLayout ? <ExerciseBlockField key={`block-${optionsFor.entryId}-${optionsFor.block}`} entryId={optionsFor.entryId} value={optionsFor.block} onChanged={() => { void refresh(workout.id); }} /> : null}
                <SupersetSettings key={`superset-${optionsFor.entryId}-${optionsFor.groupId ?? ''}`} exercise={optionsFor} />
                <MenuGrid>
                  <SupersetActions
                    key={`superset-actions-${optionsFor.entryId}-${optionsFor.groupId ?? ''}`}
                    exercise={optionsFor}
                    hasNext={(() => {
                      const candidate = workout.exercises[workout.exercises.findIndex((item) => item.entryId === optionsFor.entryId) + 1];
                      return Boolean(candidate && (workout.groupLayout ? candidate.workoutGroupId === optionsFor.workoutGroupId : candidate.block === optionsFor.block));
                    })()}
                    onChanged={() => { void refresh(workout.id); }}
                  />
                  {([-1, 1] as const).map((offset) => {
                    if (!canMove(optionsFor, offset)) return null;
                    return <MenuTile key={offset} icon={offset < 0 ? 'arrow-up' : 'arrow-down'} label={t(offset < 0 ? 'liveWorkout.moveUp' : 'liveWorkout.moveDown')}
                      onPress={() => { void changeWorkoutGroups(workout.id, { type: 'moveExercise', id: optionsFor.entryId, offset }).then(() => refresh(workout.id)); }} />;
                  })}
                </MenuGrid>
              </> : null}
              {optionsView === 'history' ? <>
                <ExerciseCompareField key={`compare-${optionsFor.entryId}`} exercise={optionsFor} workoutId={workout.id} workoutName={workout.name} onChanged={() => void refresh(workout.id)} />
                <ExerciseAveragesField key={`averages-${optionsFor.entryId}`} exercise={optionsFor} onChanged={() => void refresh(workout.id)} />
              </> : null}
              <ActionButton icon="arrow-back" secondary label={t('common.back')} onPress={() => setOptionsView(null)} />
            </>}
          </View>
        ) : null}
      </Sheet>

      <TotalGoalSheet
        exercise={totalFor}
        onClose={() => setTotalFor(null)}
        onSave={(value) => {
          const target = totalFor;
          setTotalFor(null);
          if (target) void setEntryTotalTarget(target.entryId, value).then(() => refresh(workout.id));
        }}
      />

      {ruleFor ? (
        <ProgressionRuleSheet
          key={`workout-rule-${ruleFor.exerciseId}-${exerciseRules.get(ruleFor.exerciseId)?.method ?? 'auto'}`}
          visible
          exerciseName={ruleFor.name}
          metric={ruleFor.metric}
          initialRule={exerciseRules.get(ruleFor.exerciseId) ?? DEFAULT_EXERCISE_RULE}
          onSave={async (next) => {
            const target = ruleFor;
            await saveExerciseRule(target.exerciseId, next);
            setExerciseRules(await getAllExerciseRules());
            setLoadNotice(t('progRules.saved'));
          }}
          onClose={() => setRuleFor(null)}
        />
      ) : null}

      <Sheet
        visible={clearAllOpen}
        onClose={() => setClearAllOpen(false)}
        title={t('logger.clearAllTitle')}
        body={t('logger.clearAllBody', { count: workout.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0) })}
      >
        <ActionButton icon="remove-circle-outline" label={t('logger.clearAllConfirm')} variant="danger" onPress={() => void clearSets(null)} />
        <ActionButton label={t('common.cancel')} secondary onPress={() => setClearAllOpen(false)} />
      </Sheet>

      <Sheet
        visible={removeExerciseFor !== null}
        onClose={() => setRemoveExerciseFor(null)}
        title={t('logger.removeExerciseTitle', { name: removeExerciseFor?.name ?? '' })}
        body={t('logger.removeExerciseBody', { count: removeExerciseFor?.sets.length ?? 0 })}
      >
        <ActionButton icon="trash-outline" label={t('logger.confirmRemove')} variant="danger" onPress={() => { if (removeExerciseFor) void removeExercise(removeExerciseFor); }} />
        <ActionButton label={t('common.cancel')} secondary onPress={() => setRemoveExerciseFor(null)} />
      </Sheet>

      {referenceFor ? (
        <ReferenceLinkSheet
          key={referenceFor.entryId}
          visible
          exerciseId={referenceFor.exerciseId}
          exerciseName={referenceFor.name}
          currentUrl={referenceFor.demoUrl}
          onClose={() => setReferenceFor(null)}
          onSaved={() => { setReferenceFor(null); void refresh(workout.id); }}
        />
      ) : null}

      {sheetExercise && sheetSet ? (
        <SetSheet
          key={`${sheetSet.id}:${setSheet?.view ?? ''}`}
          initialView={setSheet?.view}
          onOpenNote={() => { setSetSheet(null); openSetOptions(sheetExercise, sheetSet, 'note'); }}
          onToggleWarmup={sheetExercise.entryId === emomEntryId ? undefined : () => { setSetSheet(null); void toggleWarmup(sheetSet); }}
          exercise={sheetExercise}
          set={sheetSet}
          holdMode={holdModeFor(sheetSet.id)}
          onHoldMode={(mode) => updateHoldMode(sheetSet.id, mode)}
          onClose={() => setSetSheet(null)}
          onChanged={() => refresh(workout.id)}
          onRemoved={(removed) => offerUndo(t('logger.removedSet', { number: sheetSet.index }), removed)}
          onCompleteManually={() => void completeHoldManually(sheetSet.id)}
          lastTime={lastTimeFor(sheetExercise, sheetSet, sheetPrevPerf)}
          onCopyLast={(values) => { tapFeedback(); setSetSheet(null); void copyValuesToSet(sheetSet.id, values).then(() => refresh(workout.id)); }}
          clusterSuggestion={sheetClusterSuggestion}
        />
      ) : null}

      <RecordExplainSheet
        visible={recordExplain !== null}
        exerciseName={recordExplain?.exerciseName ?? ''}
        setLabel={recordExplain?.setLabel ?? ''}
        records={recordExplain?.records ?? []}
        onClose={() => setRecordExplain(null)}
      />

      <WorkoutVbtSheet
        visible={vbtSheet !== null}
        workoutId={workout.id}
        exercise={vbtSheet?.exercise ?? null}
        set={vbtSheet?.setId ? vbtSheet.exercise.sets.find((item) => item.id === vbtSheet.setId) ?? null : null}
        onClose={() => setVbtSheet(null)}
      />

      <ExercisePicker
        visible={pickerOpen}
        title={replacing ? t('logger.replaceExercise') : t('workout.addExercise')}
        subtitle={replacing ? t('logger.replaceSubtitle', { name: replacing.name }) : t('workout.pickerSubtitle')}
        initialCategory={replacing?.category ?? null}
        onChoose={(choice) => void chooseExercise(choice)}
        onCreate={createExercise}
        onClose={() => { setPickerOpen(false); setReplacing(null); }}
      />
    </View>
  );
}

/** Sets of an exercise not logged yet; a left / right pair counts once, and not at all with one side logged. */
const openSetCount = (exercise: SessionExercise) => groupSets(exercise.sets).filter((group) => group.every((set) => !set.completedAt)).length;

/** The current time, read inside event handlers only. */
const nowMs = () => Date.now();

/** The exercise's first working set, both sides of it. */
const isFirstRound = (exercise: SessionExercise, set: SessionSet) => set.index === exercise.sets.find((row) => row.kind === 'working')?.index;

/** Used by the rest preview and the timer that actually runs after recording the set. */
function recoveryAfterSet(workout: ActiveWorkout, exercise: SessionExercise, set: SessionSet) {
  const normal = restForSet(exercise.exerciseId, set);
  const otherSidePending = set.pairId && exercise.sets.some((row) => row.pairId === set.pairId && row.id !== set.id && !row.completedAt);
  if (otherSidePending) return { seconds: exercise.unilateralRestMode === 'side' ? normal : 0, nextEntryId: exercise.entryId };
  if (!exercise.groupId) return { seconds: normal, nextEntryId: null };
  const marked = workout.exercises.map((entry) => entry.entryId === exercise.entryId
    ? { ...entry, sets: entry.sets.map((row) => row.id === set.id ? { ...row, completedAt: workout.startedAt } : row) }
    : entry);
  const step = supersetStep(marked, exercise.entryId);
  const seconds = !step || step.endOfRound ? normal : step.mode === 'between' ? (isFirstRound(exercise, set) ? step.firstSec : undefined) ?? step.betweenSec : 0;
  return { seconds, nextEntryId: step?.nextEntryId ?? null };
}

/** Last time's working set at the same position as `set` (same side for L/R pairs), or null. */
function lastTimeFor(exercise: SessionExercise, set: SessionSet, previous: PreviousPerformance | undefined): PreviousSetValues | null {
  if (!previous) return null;
  // Warm-ups match warm-ups, working sets match working sets, by position within their kind.
  const number = groupSets(exercise.sets.filter((item) => item.kind === set.kind && item.index <= set.index)).length;
  const group = groupSets(set.kind === 'warmup' ? previous.warmups : previous.sets)[number - 1];
  return group?.find((s) => !set.pairId || s.side === set.side || !s.side || s.side === 'both') ?? null;
}

/** How many warm-ups of last time this exercise does not have yet (they come with "copy last time"). */
function missingWarmups(exercise: SessionExercise, previous: PreviousPerformance | undefined): number {
  if (!previous) return 0;
  return Math.max(0, groupSets(previous.warmups).length - groupSets(exercise.sets.filter((set) => set.kind === 'warmup')).length);
}

/** How many working sets of last time this exercise does not have yet (they come with "copy last time"). */
function missingWorkingSets(exercise: SessionExercise, previous: PreviousPerformance | undefined): number {
  if (!previous) return 0;
  return Math.max(0, groupSets(previous.sets).length - groupSets(exercise.sets.filter((set) => set.kind === 'working')).length);
}

/** The open sets of an exercise that have a matching set last time, with its values. */
function copyableSets(exercise: SessionExercise, previous: PreviousPerformance | undefined): { set: SessionSet; values: PreviousSetValues }[] {
  return exercise.sets.filter((set) => !set.completedAt).flatMap((set) => {
    const values = lastTimeFor(exercise, set, previous);
    return values ? [{ set, values }] : [];
  });
}

/** What each round of the running EMOM saved, in order: its exercise's working sets completed since round 1 began. */
function emomDoneValues(exercise: SessionExercise | null, plan: EmomPlan): number[] {
  if (!exercise) return [];
  const since = firstRoundStart(plan);
  return groupSets(exercise.sets)
    .filter((group) => group[0].kind === 'working' && group[0].completedAt && new Date(group[0].completedAt).getTime() >= since)
    .sort((a, b) => new Date(a[0].completedAt!).getTime() - new Date(b[0].completedAt!).getTime())
    .map((group) => (plan.field === 'durationSec' ? group[0].durationSec : group[0].reps) ?? 0);
}

/** "Round 3 / 10" on the card while an EMOM runs. */
function emomBadge(phase: EmomPhase, plan: EmomPlan, t: (key: string, options?: Record<string, unknown>) => string): string {
  if (phase.phase === 'running') return t('emom.badge', { round: phase.round, rounds: plan.rounds });
  return t('emom.badgeReady', { rounds: plan.rounds });
}

function TimerBar({ hold, restEndsAt, restDurationSec, voiceCues, onRestEnd, onFinishHold, onForceHold, onExtend, onReduce, onSkip, nextName }: {
  hold: ActiveHold | null;
  /** When the running rest ends; the bar counts it down and calls onRestEnd at zero. */
  restEndsAt: number | null;
  /** Planned duration (seconds) for the current rest window, used for the draining progress bar. */
  restDurationSec: number;
  voiceCues: boolean;
  onRestEnd: () => void;
  onFinishHold: () => void;
  onForceHold?: () => void;
  onExtend: () => void;
  onReduce: () => void;
  onSkip: () => void;
  nextName?: string;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  if (hold === null && restEndsAt === null) return null;
  const holding = hold !== null;
  const countingDown = hold?.phase.phase === 'countdown';
  const label = !hold
    ? nextName ? t('liveWorkout.restingNext', { name: nextName }) : t('logger.resting')
    : countingDown
      ? t('logger.getReady')
      : hold.mode === 'target'
        ? t('logger.holdingTarget', { time: formatClock(hold.targetSec) })
        : t('logger.holding');
  // Resting before another set of the same exercise: the clock and its buttons say it all, on one row.
  const oneRow = !holding && !nextName && !largeText;
  const isCollapsed = !holding && !oneRow && collapsed;
  // Large text: the clock and Skip on one row; the buttons that change the time open below on demand.
  if (!holding && largeText && restEndsAt !== null) {
    return (
      <View style={[styles.timerBar, { backgroundColor: palette.hero, borderColor: palette.accent }]}>
        <View style={styles.timerBody}>
          <View style={styles.timerControlRow}>
            <RestCountdown key={restEndsAt} endsAt={restEndsAt} voiceCues={voiceCues} onEnd={onRestEnd} />
            <View style={styles.timerActions}>
              <TimerAction label={t('logger.skip')} filled onPress={onSkip} />
              <Pressable accessibilityRole="button" accessibilityLabel={t('simple.adjustRest')} accessibilityState={{ expanded: adjusting }}
                onPress={() => { tapFeedback(); setAdjusting((current) => !current); }} style={({ pressed }) => [styles.timerAdjust, pressed && { opacity: 0.7 }]}>
                <Chevron open={adjusting} size={20} color={palette.heroText} />
              </Pressable>
            </View>
          </View>
          {adjusting ? (
            <View style={[styles.timerActions, styles.timerActionsWrap]}>
              <TimerAction label={t('logger.subtractTime')} onPress={onReduce} />
              <TimerAction label={t('logger.addTime')} onPress={onExtend} />
            </View>
          ) : null}
        </View>
        {restDurationSec > 0 ? <RestProgressStrip endsAt={restEndsAt} durationSec={restDurationSec} /> : null}
      </View>
    );
  }
  return (
    <View style={[styles.timerBar, { backgroundColor: palette.hero, borderColor: palette.accent }]}>
      <View style={styles.timerBody}>
        {holding ? (
          <View style={styles.timerHeaderRow}>
            <View style={styles.timerHeaderLeft}>
              <HeroLivePulse color={palette.heroText} />
              <Text numberOfLines={1} style={[styles.timerLabel, { color: palette.heroText }]}>{label}</Text>
            </View>
          </View>
        ) : oneRow ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: !isCollapsed }}
            hitSlop={{ top: 8, bottom: 8 }}
            onPress={() => { tapFeedback(); setCollapsed((current) => !current); }}
            style={({ pressed }) => [styles.timerHeaderRow, pressed && { opacity: 0.8 }]}
          >
            <View style={styles.timerHeaderLeft}>
              <HeroLivePulse color={palette.heroText} />
              <Text numberOfLines={1} style={[styles.timerLabel, { color: palette.heroText }]}>{label}</Text>
            </View>
            <View style={styles.timerValueRow}>
              {isCollapsed && restEndsAt !== null ? (
                <RestCountdown key={restEndsAt} endsAt={restEndsAt} voiceCues={voiceCues} onEnd={onRestEnd} compact />
              ) : null}
              <Chevron open={!isCollapsed} size={15} color={palette.heroText} />
            </View>
          </Pressable>
        )}
        {holding || !isCollapsed ? (
          <View style={[styles.timerControlRow, largeText && styles.timerInnerStacked]}>
            {holding ? (
              <Text style={[styles.timerValue, { color: palette.heroText }]}>{holdDisplay(hold)}</Text>
            ) : restEndsAt !== null ? (
              <RestCountdown key={restEndsAt} endsAt={restEndsAt} voiceCues={voiceCues} onEnd={onRestEnd} />
            ) : <View />}
            {holding ? (
              <TimerAction label={countingDown ? t('common.cancel') : t('logger.doneHold')} filled onPress={onFinishHold} onLongPress={onForceHold} />
            ) : (
              <View style={[styles.timerActions, largeText && styles.timerActionsWrap]}>
                <TimerAction label={t('logger.subtractTime')} onPress={onReduce} />
                <TimerAction label={t('logger.addTime')} onPress={onExtend} />
                <TimerAction label={t('logger.skip')} filled onPress={onSkip} />
              </View>
            )}
          </View>
        ) : null}
      </View>
      {!holding && restEndsAt !== null && restDurationSec > 0 ? (
        <RestProgressStrip endsAt={restEndsAt} durationSec={restDurationSec} />
      ) : null}
    </View>
  );
}

function RestProgressStrip({ endsAt, durationSec }: { endsAt: number; durationSec: number }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { calm } = useMotion();
  const progress = useSharedValue(1);

  useEffect(() => {
    const remainingMs = Math.max(0, endsAt - Date.now());
    const totalMs = Math.max(1000, durationSec * 1000);
    const initial = Math.max(0, Math.min(1, remainingMs / totalMs));
    progress.value = initial;
    if (calm || remainingMs <= 0) return;
    progress.value = withTiming(0, { duration: remainingMs, easing: Easing.linear });
  }, [endsAt, durationSec, calm, progress]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${progress.value * 100}%`,
  }));

  return (
    <View pointerEvents="none" style={[styles.timerProgressTrack, { backgroundColor: palette.heroOverlay }]}>
      <Animated.View style={[styles.timerProgressFill, { backgroundColor: palette.heroText }, fillStyle]} />
    </View>
  );
}

function RestCountdown({ endsAt, voiceCues, onEnd, compact = false }: { endsAt: number; voiceCues: boolean; onEnd: () => void; compact?: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
  const latest = useRef({ onEnd, voiceCues });
  useEffect(() => { latest.current = { onEnd, voiceCues }; });
  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      if (remaining === 0) {
        clearInterval(timer);
        AccessibilityInfo.announceForAccessibility(t('workout.restDoneTitle'));
        latest.current.onEnd();
        return;
      }
      if (remaining === 10) AccessibilityInfo.announceForAccessibility(t('workout.restTenLeft'));
      if (latest.current.voiceCues && (remaining === 10 || remaining === 3 || remaining === 2 || remaining === 1)) {
        const language = i18n.resolvedLanguage === 'it' ? 'it-IT' : 'en-US';
        Speech.speak(remaining === 1 ? t('workout.restLastSecond') : String(remaining), { language, rate: 0.95 });
      }
      setSeconds(remaining);
    }, 1000);
    return () => clearInterval(timer);
  }, [endsAt, i18n.resolvedLanguage, t]);
  const finalTen = seconds > 0 && seconds <= 10;
  return <Text accessibilityLabel={`${t('logger.resting')} ${formatClock(seconds)}`} style={[compact ? styles.minTimerValue : styles.timerValue, { color: finalTen ? palette.heroAlert : palette.heroText }]}>{formatClock(seconds)}</Text>;
}

function FreeRestElapsed({ since }: { since: number }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <Text style={[styles.minTimerValue, { color: palette.text }]}>{formatClock(Math.max(0, Math.floor((now - since) / 1000)))}</Text>;
}

function TimerAction({ label, filled = false, onPress, onLongPress }: { label: string; filled?: boolean; onPress: () => void; onLongPress?: () => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { t } = useTranslation();
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.94);
  return (
    <Animated.View style={[styles.timerActionWrap, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={onLongPress ? t('logger.holdForceActiveHint') : undefined}
        accessibilityActions={onLongPress ? [{ name: 'longpress', label: t('logger.markDoneNoTimer') }] : undefined}
        onAccessibilityAction={onLongPress ? ({ nativeEvent }) => { if (nativeEvent.actionName === 'longpress') onLongPress(); } : undefined}
        hitSlop={4}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onPress={() => { tapFeedback(); onPress(); }}
        onLongPress={onLongPress}
        delayLongPress={400}
        style={({ pressed }) => [styles.timerAction, { backgroundColor: filled ? palette.heroText : palette.heroOverlay, borderColor: filled ? palette.heroText : palette.heroTextMuted, opacity: pressed ? 0.8 : 1 }]}
      >
        <Text style={[styles.timerActionText, { color: filled ? palette.hero : palette.heroText }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}


function ReadinessRow({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { t } = useTranslation();
  return <View style={styles.readinessRow}>
    <Text style={styles.readinessLabel}>{label}</Text>
    <View style={styles.readinessOptions}>
      {[1, 2, 3, 4, 5].map((rating) => {
        const selected = value === rating;
        return <Pressable
          key={rating}
          accessibilityRole="button"
          accessibilityLabel={t('workout.readinessRating', { label, rating })}
          accessibilityState={{ selected }}
          onPress={() => { tapFeedback(); onChange(rating); }}
          hitSlop={{ left: 2, right: 2 }}
          style={pressable([styles.readinessOption, { backgroundColor: selected ? palette.accent : palette.surfaceMuted }])}
        ><Text style={[styles.readinessValue, { color: selected ? palette.accentText : palette.text }]}>{rating}</Text></Pressable>;
      })}
    </View>
  </View>;
}


const baseStyles = StyleSheet.create({
  logAction: { paddingTop: 0 },
  morphRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  morphNavBtn: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  addRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderWidth: 1, borderStyle: 'dashed', borderRadius: radii.control },
  addRowText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  // The blocks of the lower dock (panel, main action, rails, timer) never touch: one step of the spacing scale between them.
  overStage: { zIndex: 30, elevation: 30 },
  dockStack: { gap: spacing.sm },
  workoutColumn: { gap: spacing.sm },
  footerWrap: { flexWrap: 'wrap' },
  plannedRest: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, minHeight: 64, borderWidth: 1, borderRadius: 4 },
  plannedLabel: { fontSize: 12 },
  plannedValue: { fontFamily: fonts.monoBold, fontSize: 27, lineHeight: 31 },
  exerciseNavigation: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm },
  overviewExerciseRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  focusExerciseStack: { gap: spacing.xs },
  optionSection: { borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  optionHeading: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 48 },
  optionBody: { gap: spacing.md, padding: spacing.md, paddingTop: spacing.xs },
  optionHidden: { display: 'none' },
  railsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  rail: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
  railLabel: { fontFamily: fonts.semibold, fontSize: 13, flexShrink: 1 },
  readyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  root: { flex: 1 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  readinessTitle: { fontFamily: fonts.medium, fontSize: 15 },
  readinessHint: { fontFamily: fonts.body, fontSize: 13, marginTop: 2 },
  readinessCard: { gap: spacing.md, paddingVertical: spacing.md },
  readinessRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  readinessLabel: { flexGrow: 1, flexBasis: 64, fontFamily: fonts.medium, fontSize: 14 },
  readinessOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, maxWidth: '100%' },
  readinessOption: { width: 44, height: MIN_TOUCH_TARGET, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  readinessValue: { fontFamily: fonts.display, fontSize: 18 },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  // The edge is the accent: the same blue in light, a brighter line around the bar in the dark.
  timerBar: { borderRadius: instrument.radius, borderWidth: 1, overflow: 'hidden' },
  timerBody: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, gap: 6 },
  timerHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 22 },
  timerHeaderLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  timerControlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  timerProgressTrack: { width: '100%', height: 3 },
  timerProgressFill: { height: '100%' },
  timerLabel: { flex: 1, minWidth: 0, fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  timerValue: { fontFamily: fonts.monoBold, fontSize: 26, lineHeight: 30, fontVariant: ['tabular-nums'], flexShrink: 0 },
  timerValueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
  minTimerValue: { fontFamily: fonts.monoBold, fontSize: 18, lineHeight: 22, fontVariant: ['tabular-nums'] },
  timerInnerStacked: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch' },
  timerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  timerActionsWrap: { flexWrap: 'wrap', flexShrink: 1, maxWidth: '100%' },
  timerActionWrap: {},
  timerAdjust: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  timerAction: { minWidth: 48, minHeight: 36, borderWidth: 1, borderRadius: instrument.radius, paddingHorizontal: 10, paddingVertical: 6, alignItems: 'center', justifyContent: 'center' },
  timerActionText: { fontFamily: fonts.semibold, fontSize: 13 },
});
