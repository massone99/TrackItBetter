import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator } from 'react-native';
import { buildNarrationPlan, buildTimedSideNarration, scopeNarrationToEntry, type NarrationExercise } from '../../../src/domain/narration';
import { groupSets } from '../../../src/domain/setPairs';
import { firstCue } from '../../../src/features/exercises/cues';
import { getExerciseById } from '../../../src/features/exercises/repository';
import { NarrationPlayer, type NarrationDrill, type NarrationRecord } from '../../../src/features/narration/NarrationPlayer';
import { EXERCISE_NAME_VOICE_KEY, MAX_NARRATION_FIRST_PREP_SEC, PREP_VOICE_KEY, WORK_VOICE_KEY, readAnnouncementWaitSec, readFirstSetPrepSec, readNarrationPrepSec } from '../../../src/features/narration/settings';
import { restForSet } from '../../../src/features/session/restDefaults';
import { completeSet, getActiveWorkout, uncompleteSet, type ActiveWorkout } from '../../../src/features/session/repository';
import { readTimedNarration, rememberMaxReps, writeTimedNarration } from '../../../src/features/session/timedMethodPlan';
import { PageHeading, Screen } from '../../../src/shared/components/ui';
import { goBack } from '../../../src/shared/navigation/goBack';
import { readBooleanPreference } from '../../../src/shared/settings/preferences';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';

/**
 * Hands-free session over a workout's open sets: announces, counts down, rests, and marks each set done. With
 * `entryId` it narrates only that single exercise's open sets (detached from any superset). With `timed=1` it
 * narrates only the intervals a reps timed method laid out: the user says when the reps are done and the rest
 * of the interval starts.
 */
export default function NarratedWorkoutScreen() {
  const { id, timed: timedParam, entryId: entryParam, firstPrep: firstPrepParam, announceExercise: announceParam } = useLocalSearchParams<{ id: string; timed?: string; entryId?: string; firstPrep?: string; announceExercise?: string }>();
  // Read once: the block is fixed for the whole narration.
  const [timed] = useState(() => (timedParam === '1' && id ? readTimedNarration(id) : null));
  const singleEntryId = !timed && entryParam ? entryParam : null;
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [workout, setWorkout] = useState<ActiveWorkout | null | undefined>(undefined);
  const [drills, setDrills] = useState<NarrationDrill[]>([]);
  // Read once: changing the setting while narrating must not rebuild the plan under the player.
  const [announcementWaitSec] = useState(readAnnouncementWaitSec);
  const [workVoice] = useState(() => readBooleanPreference(WORK_VOICE_KEY, true));
  const [prepVoice] = useState(() => readBooleanPreference(PREP_VOICE_KEY, true));
  const [announceExercise] = useState(() => (
    announceParam === '0' ? false : announceParam === '1' ? true : readBooleanPreference(EXERCISE_NAME_VOICE_KEY, true)
  ));
  const [prepSec] = useState(readNarrationPrepSec);
  const [firstPrepSec] = useState(() => {
    if (firstPrepParam !== undefined && firstPrepParam !== '') {
      const parsed = Number(firstPrepParam);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_NARRATION_FIRST_PREP_SEC) return parsed;
    }
    return readFirstSetPrepSec();
  });
  const [openedAt] = useState(Date.now);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const found = await getActiveWorkout(id);
      if (!mounted) return;
      if (!found) { setWorkout(null); return; }
      const exercises = await Promise.all(found.exercises.map((exercise) => getExerciseById(exercise.exerciseId)));
      if (!mounted) return;
      setDrills(found.exercises.map((exercise, position) => ({
        name: exercise.name,
        cue: exercises[position] ? firstCue(exercises[position]!.cues) : null,
        demoUrl: exercise.demoUrl,
        // A timed block counts only its own intervals.
        rounds: timed && exercise.entryId === timed.entryId ? timed.setIds.length : groupSets(exercise.sets).length,
      })));
      setWorkout(found);
    })();
    return () => { mounted = false; };
  }, [id, timed]);

  const segments = useMemo(() => {
    if (!workout) return [];
    const chain = timed?.setIds ?? [];
    if (timed) {
      const stepIndex = workout.exercises.findIndex((exercise) => exercise.entryId === timed.entryId);
      const exercise = workout.exercises[stepIndex];
      const byId = new Map(exercise?.sets.map((set) => [set.id, set]));
      const ordered = chain.flatMap((setId) => byId.get(setId) ?? []);
      if (exercise && ordered.some((set) => set.pairId)) {
        return buildTimedSideNarration(ordered.map((set) => ({
          ...set, restSec: restForSet(exercise.exerciseId, set), done: !!set.completedAt,
          chained: chain.indexOf(set.id) > 0 && set.note !== 'Timed · max reps',
        })), stepIndex, timed.prepSec ?? prepSec, openedAt);
      }
    }
    const exercises: NarrationExercise[] = workout.exercises.map((exercise) => ({
      entryId: exercise.entryId,
      // The timed block is one exercise on its own: no superset rounds.
      groupId: timed ? null : exercise.groupId,
      groupType: timed ? null : exercise.groupType,
      unilateralRestMode: exercise.unilateralRestMode,
      sets: exercise.sets.filter((set) => !timed || (exercise.entryId === timed.entryId && chain.includes(set.id))).map((set) => ({
        id: set.id, pairId: set.pairId, side: set.side, durationSec: set.durationSec, reps: set.reps,
        restSec: restForSet(exercise.exerciseId, set), done: !!set.completedAt,
        chained: chain.indexOf(set.id) > 0 && set.note !== 'Timed · max reps',
      })),
    }));
    const scoped = singleEntryId ? scopeNarrationToEntry(exercises, singleEntryId) : exercises;
    return buildNarrationPlan(scoped, timed?.prepSec ?? prepSec, timed ? timed.prepSec ?? prepSec : firstPrepSec);
  }, [workout, prepSec, firstPrepSec, timed, singleEntryId, openedAt]);

  const writes = useRef(Promise.resolve());
  const activeTimedSides = !!timed && !!workout?.exercises.find((exercise) => exercise.entryId === timed.entryId)
    ?.sets.some((set) => set.pairId && timed.setIds.includes(set.id));
  const persistRecord = useCallback(async (record: NarrationRecord) => {
    const values = record.seconds != null ? { durationSec: record.seconds } : record.reps != null ? { reps: record.reps } : undefined;
    for (const setId of record.setIds ?? []) await completeSet(setId, record.completedAt, values);
  }, []);

  const persistRecords = useCallback(async (records: NarrationRecord[]) => {
    await writes.current;
    for (const record of records) await persistRecord(record);
  }, [persistRecord]);

  const save = useCallback(async (records: NarrationRecord[]) => {
    await persistRecords(records);
    if (timed && id) {
      const exercise = workout?.exercises.find((item) => item.entryId === timed.entryId);
      const maxSet = exercise?.sets.find((set) => timed.setIds.includes(set.id) && set.note === 'Timed · max reps');
      const max = maxSet && records.find((record) => record.setIds?.includes(maxSet.id));
      if (exercise && max?.reps != null) rememberMaxReps(exercise.exerciseId, max.reps);
      writeTimedNarration(id, null);
    }
    goBack({ pathname: '/workout/[id]', params: { id } });
  }, [id, timed, workout, persistRecords]);

  // Apply confirmations and reopens in tap order, even when the database is still writing.
  const segmentDone = useCallback((record: NarrationRecord) => {
    writes.current = writes.current.then(() => persistRecord(record)).catch(() => undefined);
  }, [persistRecord]);
  const segmentReopened = useCallback((setIds: string[]) => {
    writes.current = writes.current.then(async () => {
      for (const setId of setIds) await uncompleteSet(setId);
    }).catch(() => undefined);
  }, []);

  if (workout === undefined) return <Screen><ActivityIndicator color={palette.accentStrong} /></Screen>;
  if (workout === null) return <Screen><PageHeading title={t('workout.unavailable')} subtitle={t('workout.finished')} /></Screen>;
  const draftKey = timed
    ? `narration.draft.${id}.timed`
    : singleEntryId
      ? `narration.draft.${id}.entry.${singleEntryId}`
      : `narration.draft.${id}`;
  return <NarrationPlayer editablePrescription alternatingSides={activeTimedSides} announcementWaitSec={announcementWaitSec} workVoice={workVoice} prepVoice={prepVoice} announceExercise={announceExercise} draftKey={draftKey} title={workout.name} segments={segments} drills={drills} exitHref={{ pathname: '/workout/[id]', params: { id: workout.id } }} onSave={save} onSegmentDone={segmentDone} onSegmentReopened={segmentReopened}
    onLeave={activeTimedSides ? persistRecords : undefined}
    onDiscard={activeTimedSides && id ? () => writeTimedNarration(id, null) : undefined}
    checkPairs={false} />;
}
