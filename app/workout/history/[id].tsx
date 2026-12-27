import { displayWorkoutName } from "../../../src/features/session/workoutName";
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import {
  ExercisePicker,
  type ExerciseChoice,
} from "../../../src/features/exercises/ExercisePicker";
import {
  addExerciseToCompletedWorkout,
  addSetToCompletedWorkout,
  canHoldSets,
  setSetFormRating,
  setSetRomRating,
  updateEntryNote,
  updateSetNote,
  setSetKind,
  deleteWorkout,
  getCompletedWorkout,
  moveExerciseEntry,
  removeExerciseEntry,
  removeExerciseEntryWithUndo,
  removeSetWithUndo,
  replaceCompletedExercise,
  discardRemoved,
  restoreRemoved,
  setCompletedWorkoutSetDone,
  updateCompletedWorkoutDetails,
  updateCompletedWorkoutSet,
  repeatWorkoutIfIdle,
  undoSwitch,
  updateSetRpe,
  WORKOUT_NAME_MAX,
} from "../../../src/features/session/repository";
import { PrescriptionSyncSheet } from "../../../src/features/programs/PrescriptionSyncSheet";
import { listUserPrograms } from "../../../src/features/programs/userPrograms";
import { inProgram } from "../../../src/features/programs/replace/usePrescribed";
import { useReplaceFromHere } from "../../../src/features/programs/replace/useReplaceFromHere";
import { comparableExercises, findPrescribedWorkout, hasStructureChange, prescriptionChanges, type PrescribedMatch } from "../../../src/domain/prescriptionSync";
import { SaveToProgramSheet } from "../../../src/features/programs/SaveToProgramSheet";
import { useStartGuard } from "../../../src/features/session/useStartGuard";
import type {
  CompletedWorkout,
  RemovedRows,
  SwitchSnapshot,
  SessionExercise,
  SessionSet,
} from "../../../src/features/session/repository";
import { ExerciseNoteField } from "../../../src/features/session/ExerciseNoteField";
import { ExerciseAveragesField } from "../../../src/features/session/ExerciseAveragesField";
import { PairEditor } from "../../../src/features/session/PairEditor";
import { SetSheet } from "../../../src/features/session/SetSheet";
import { ExerciseInolStrip } from "../../../src/features/session/ExerciseInolStrip";
import { ExerciseCard } from "../../../src/features/session/ExerciseCard";
import { readBooleanPreference, RPE_PROMPT_KEY } from "../../../src/shared/settings/preferences";
import { getWorkoutMobilitySeconds } from "../../../src/features/analytics/repository";
import { formatMinutes } from "../../../src/shared/utils/format";
import {
  ActionButton,
  Body,
  FooterAction,
  Icon,
  IconButton,
  ListRow,
  MenuList,
  MenuRow,
  PageHeading,
  Screen,
  Sheet,
  SkeletonCard,
  SkeletonList,
  Stepper,
  tapFeedback,
  Text,
  TextField,
  Title,
  Toast,
} from "../../../src/shared/components/ui";
import { useTheme } from "../../../src/shared/theme/ThemeProvider";
import { fonts } from "../../../src/shared/theme/typography";
import { useScaledStyles } from "../../../src/shared/theme/useScaledStyles";
import {
  DateField,
  TimeField,
} from "../../../src/shared/components/DateTimePickers";
import { ReorderableList } from "../../../src/shared/components/ReorderableList";
import { goBack } from "../../../src/shared/navigation/goBack";
import { radii, spacing } from '../../../src/shared/theme/tokens';
import { pressable } from "../../../src/shared/components/pressable";

type SetTarget = { exercise: SessionExercise; set: SessionSet };

export default function PastWorkoutScreen() {
  const styles = useScaledStyles(baseStyles);
  const { id, edit: openDetails, entry } = useLocalSearchParams<{ id: string; edit?: string; entry?: string }>();
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [workout, setWorkout] = useState<CompletedWorkout | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobilitySeconds, setMobilitySeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { block, sheet } = useStartGuard();
  const [loadError, setLoadError] = useState(false);
  const [setFor, setSetFor] = useState<(SetTarget & { view?: 'bands' | 'note' | 'rest' | 'tempo' }) | null>(null);
  const [pairFor, setPairFor] = useState<(SetTarget & { pairedSet: SessionSet | null }) | null>(
    null,
  );
  const [newPairFor, setNewPairFor] = useState<SessionExercise | null>(null);
  const [exerciseFor, setExerciseFor] = useState<SessionExercise | null>(null);
  // A just-created past workout opens on its details, so its day and time are set first.
  const [detailsOpen, setDetailsOpen] = useState(openDetails === "1");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // The exercise another one takes the place of; null when the picker adds one instead.
  const [replacing, setReplacing] = useState<SessionExercise | null>(null);
  // The exercises this visit began with: others in the list are an edit, also when made on the page that creates them.
  const exercisesBefore = useRef<string[] | null>(null);
  const [syncBefore, setSyncBefore] = useState<string[] | null>(null);
  // Exercises folded to a one-line summary, to skim a long workout.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const loadedOnce = useRef(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [prescribed, setPrescribed] = useState<PrescribedMatch | null>(null);
  const [updatedProgram, setUpdatedProgram] = useState<{ name: string; ahead: boolean } | null>(null);
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);
  const navigation = useNavigation();
  const editedRef = useRef(false);
  const leavingRef = useRef(false);
  const pendingLeaveRef = useRef<Parameters<typeof navigation.dispatch>[0] | null>(null);
  // The last removal or replacement, offered for a few seconds as "Restore".
  const [undo, setUndo] = useState<{ message: string; removed?: RemovedRows; switched?: SwitchSnapshot } | null>(null);
  const [showRpe] = useState(() => readBooleanPreference(RPE_PROMPT_KEY, true));
  // Once the Restore offer is gone, clip files kept for it are deleted (files restored meanwhile stay).
  const hideUndo = useCallback(() => setUndo((current) => {
    if (current?.removed) void discardRemoved(current.removed).catch(() => undefined);
    return null;
  }), []);

  const refresh = useCallback(async () => {
    try {
      const [completed, mobility, programs] = await Promise.all([
        getCompletedWorkout(id),
        getWorkoutMobilitySeconds(id),
        listUserPrograms().catch(() => null),
      ]);
      setWorkout(completed);
      setPrescribed(completed && programs ? findPrescribedWorkout(programs, completed.name) : null);
      if (completed && !loadedOnce.current && completed.exercises.length > 1) {
        setCollapsed(new Set(completed.exercises.filter((item) => item.entryId !== entry).map((item) => item.entryId)));
      }
      if (completed) loadedOnce.current = true;
      if (completed) {
        const now = completed.exercises.map((exercise) => exercise.exerciseId);
        exercisesBefore.current ??= now;
        if (now.join() !== exercisesBefore.current.join()) editedRef.current = true;
      }
      setMobilitySeconds(mobility);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [id, entry]);
  const replacement = useReplaceFromHere({ onChanged: () => void refresh() });

  // Reloads on focus so clips added on the form-check screen show up when returning.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  // Prompt to sync the referenced prescribed workout when leaving after edits.
  useEffect(() => {
    const unsubscribe = navigation.addListener("beforeRemove", (event) => {
      if (leavingRef.current || !editedRef.current || !prescribed || !workout) return;
      const changes = prescriptionChanges(prescribed.session, comparableExercises(prescribed.session, workout.exercises), Boolean(prescribed.program.cycle));
      if (!hasStructureChange(changes) && changes.valuesChanged.length === 0) return;
      event.preventDefault();
      pendingLeaveRef.current = event.data.action;
      setSyncBefore(exercisesBefore.current);
      setSyncOpen(true);
    });
    return unsubscribe;
  }, [navigation, prescribed, workout]);

  /** Runs an edit, then reloads; a failure shows one message instead of losing the screen. */
  const edit = async (action: () => Promise<unknown>) => {
    try {
      await action();
      editedRef.current = true;
      setError(null);
    } catch {
      setError(t("history.saveError"));
    }
    await refresh();
  };

  const adjust = (
    setId: string,
    field: "reps" | "durationSec" | "distanceM" | "addedLoadKg",
    value: number,
  ) => edit(() => updateCompletedWorkoutSet(id, setId, field, value));

  // A held stepper repeats faster than a save and reload: each step builds on the last value shown,
  // saves in order, and the screen reloads once the steps stop.
  const stepped = useRef(new Map<string, number>());
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const step = (set: SessionSet, field: "reps" | "durationSec" | "distanceM" | "addedLoadKg", delta: number) => {
    const key = `${set.id}:${field}`;
    const stored = field === "addedLoadKg" ? set.addedLoadKg : (set[field] ?? 0);
    const next = Math.round(((stepped.current.get(key) ?? stored) + delta) * 100) / 100;
    const value = field === "addedLoadKg" ? next : Math.max(0, next);
    stepped.current.set(key, value);
    setWorkout((current) => current && {
      ...current,
      exercises: current.exercises.map((exercise) => ({
        ...exercise,
        sets: exercise.sets.map((item) => (item.id === set.id ? { ...item, [field]: value } : item)),
      })),
    });
    writes.current = writes.current.then(() => {
      editedRef.current = true;
      return updateCompletedWorkoutSet(id, set.id, field, value);
    }).catch(() => setError(t("history.saveError")));
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => {
      void writes.current.then(async () => {
        stepped.current.clear();
        await refresh();
      });
    }, 350);
  };

  const closePicker = () => { setPickerOpen(false); setReplacing(null); };

  const chooseExercise = (choice: ExerciseChoice) => {
    const target = replacing;
    closePicker();
    if (!target) { void edit(() => addExerciseToCompletedWorkout(id, choice.id)); return; }
    if (choice.id === target.exerciseId) return;
    void edit(async () => {
      const switched = await replaceCompletedExercise(target.entryId, choice.id);
      setUndo({ message: t("chains.switched", { name: choice.name }), switched });
    });
  };

  const confirmDelete = async () => {
    setDeleteOpen(false);
    try {
      leavingRef.current = true;
      await deleteWorkout(id);
      // Screens below (e.g. the workout summary) still show the deleted workout, so leave them all.
      if (router.canDismiss()) router.dismissAll();
      router.navigate("/(tabs)/log");
    } catch {
      leavingRef.current = false;
      setError(t("history.deleteError"));
    }
  };

  const repeat = () =>
    void repeatWorkoutIfIdle(id)
      .then((result) => {
        if ("workoutId" in result) router.push({ pathname: "/workout/[id]", params: { id: result.workoutId } });
        else block(result.active, repeat);
      })
      .catch(() => setError(t("history.repeatError")));

  /** Removes a set at once with a "Restore" toast; a set with clips asks first (from its menu). */
  const removeSet = async (set: SessionSet) => {
    if (set.clipCount > 0) {
      setSetFor(workout ? { exercise: workout.exercises.find((item) => item.sets.some((candidate) => candidate.id === set.id))!, set } : null);
      return;
    }
    await edit(async () => {
      const removed = await removeSetWithUndo(set.id);
      if (removed) setUndo({ message: t("logger.removedSet", { number: set.index }), removed });
    });
  };

  if (loading)
    return (
      <Screen backdrop={null}>
        <PageHeading title={t("history.title")} subtitle={t("history.loading")} />
        <SkeletonCard lines={3} />
        <SkeletonList rows={3} />
      </Screen>
    );
  if (loadError)
    return (
      <Screen backdrop={null}>
        <PageHeading title={t("history.title")} subtitle={t("history.loadError")} />
        <ActionButton
          label={t("history.retry")}
          onPress={() => {
            setLoading(true);
            void refresh();
          }}
        />
        <ActionButton label={t("history.back")} secondary onPress={() => goBack("/(tabs)/log")} />
      </Screen>
    );
  if (!workout)
    return (
      <Screen backdrop={null}>
        <PageHeading title={t("history.unavailable")} subtitle={t("history.unavailableBody")} />
        <ActionButton label={t("history.back")} onPress={() => goBack("/(tabs)/log")} />
      </Screen>
    );

  const duration = Math.max(
    0,
    Math.round((workout.endedAt.getTime() - workout.startedAt.getTime()) / 60_000),
  );
  const locale = i18n.language.startsWith("it") ? "it-IT" : "en-US";
  const completedSets = workout.exercises.reduce(
    (total, exercise) => total + exercise.sets.filter((set) => set.completedAt).length,
    0,
  );
  const allCollapsed = workout.exercises.every((exercise) => collapsed.has(exercise.entryId));
  const liveSet = setFor
    ? workout.exercises
        .find((item) => item.entryId === setFor.exercise.entryId)
        ?.sets.find((item) => item.id === setFor.set.id)
    : undefined;

  return (
    <Screen
      backdrop={null}
      footer={
        <>
          <FooterAction icon={largeText ? undefined : "add"} label={t("workout.addExercise")} onPress={() => setPickerOpen(true)} />
          <FooterAction icon={largeText ? undefined : "repeat"} label={t("history.repeat")} secondary onPress={repeat} />
        </>
      }
      overlay={
        <>
          <Toast
            message={undo?.message ?? (updatedProgram ? t(updatedProgram.ahead ? "prescriptionSync.doneAhead" : "prescriptionSync.done", { name: updatedProgram.name }) : null)}
            actionLabel={undo ? t("logger.restore") : undefined}
            onAction={() => {
              const { removed, switched } = undo ?? {};
              if (removed) void edit(() => restoreRemoved(removed));
              else if (switched) void edit(() => undoSwitch(switched));
            }}
            onHide={() => { if (undo) hideUndo(); else setUpdatedProgram(null); }}
          />
          {replacement.toast}
        </>
      }
    >
      <View style={styles.header}>
        <View style={[styles.topBar, { borderBottomColor: palette.border }]}>
          <IconButton icon="arrow-back" tone="plain" label={t("common.back")} onPress={() => goBack("/(tabs)/log")} />
          <Text numberOfLines={1} style={[styles.ribbonTitle, { color: palette.textMuted }]}>
            {t("history.title")}
          </Text>
          <IconButton
            icon="ellipsis-vertical"
            tone="plain"
            label={t("history.options")}
            onPress={() => setOptionsOpen(true)}
          />
        </View>
        <Title numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.75}>
          {displayWorkoutName(workout.name, t("log.pastName"))}
        </Title>
        <Body>
          {t("history.subtitle", {
            date: workout.startedAt.toLocaleString(locale, {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            }),
            duration,
            unit: t("history.minutes"),
            status: t("history.completed"),
          })}
        </Body>
      </View>
      {workout.notes ? (
        <ListRow icon="document-text-outline" title={t("workoutDetails.notes")} subtitle={workout.notes} onPress={() => setDetailsOpen(true)} />
      ) : null}
      {mobilitySeconds > 0 ? (
        <View style={[styles.mobility, { backgroundColor: palette.accentSoft }]}>
          <Icon name="body-outline" size={16} color={palette.accentStrong} />
          <Text style={[styles.mobilityText, { color: palette.accentStrong }]}>
            {t("mobilityStats.workoutLine", { time: formatMinutes(mobilitySeconds) })}
          </Text>
        </View>
      ) : null}
      {sheet}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.error, { color: palette.warning }]}>
          {error}
        </Text>
      ) : null}

      {workout.exercises.length > 1 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={allCollapsed ? t("common.expandAll") : t("common.collapseAll")}
          hitSlop={8}
          onPress={() => {
            tapFeedback();
            setCollapsed(
              allCollapsed
                ? new Set()
                : new Set(workout.exercises.map((item) => item.entryId)),
            );
          }}
          style={pressable(styles.foldAll)}
        >
          <Text style={[styles.foldAllText, { color: palette.accentStrong }]}>
            {allCollapsed
              ? t("common.expandAll")
              : t("common.collapseAll")}
          </Text>
        </Pressable>
      ) : null}

      {/* The same sections and set rows as the workout in progress; done sets stay editable in place. */}
      <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border }}>
      <ReorderableList
        items={workout.exercises}
        keyOf={(item) => item.entryId}
        nameOf={(item) => item.name}
        gap={0}
        onMove={(from, to) =>
          void edit(() => moveExerciseEntry(id, workout.exercises[from].entryId, to))
        }
        renderRow={(exercise, _index, row) => (
          <View style={row.dragging ? { backgroundColor: palette.surface } : undefined}>
          <ExerciseCard
            handle={workout.exercises.length > 1 ? row.handle : undefined}
            wrapDrag={workout.exercises.length > 1 ? row.wrapDrag : undefined}
            exercise={exercise}
            collapsed={collapsed.has(exercise.entryId)}
            onToggleCollapsed={() => {
              tapFeedback();
              setCollapsed((current) => {
                const next = new Set(current);
                if (!next.delete(exercise.entryId)) next.add(exercise.entryId);
                return next;
              });
            }}
            editDone
            compare={false}
            onEntryNote={(note) => void edit(() => updateEntryNote(exercise.entryId, note))}
            showRpe={showRpe}
            onChange={async (set, field, delta) => step(set, field, delta)}
            onSetValue={(set, field, value) => void adjust(set.id, field, value)}
            onComplete={(set) => {
              tapFeedback("success");
              void edit(() => setCompletedWorkoutSetDone(id, set.id, true));
            }}
            onUncomplete={(set) => {
              tapFeedback();
              void edit(() => setCompletedWorkoutSetDone(id, set.id, false));
            }}
            onToggleWarmup={(set) => {
              tapFeedback();
              void edit(() => setSetKind(set.id, set.kind === "warmup" ? "working" : "warmup"));
            }}
            onRpe={(set, rpe) => void edit(() => updateSetRpe(set.id, rpe))}
            onFormRating={(set, rating) => {
              tapFeedback();
              void edit(() => setSetFormRating(set.id, rating));
            }}
            onRomRating={(set, rating) => {
              tapFeedback();
              void edit(() => setSetRomRating(set.id, rating));
            }}
            onNote={(set, note) => void edit(() => updateSetNote(set.id, note))}
            onSetOptions={(set, view) => setSetFor({ exercise, set, view })}
            onRemoveSet={(set) => void removeSet(set)}
            onAddSet={() => {
              if (exercise.unilateral) setNewPairFor(exercise);
              else void edit(() => addSetToCompletedWorkout(id, exercise.entryId));
            }}
            onOptions={() => setExerciseFor(exercise)}
          />
          {exercise.sets.some((set) => set.completedAt && (set.reps ?? 0) > 0) ? (
            <ExerciseInolStrip historical embedded workoutId={workout.id} exercise={exercise} readiness={workout} />
          ) : null}
          </View>
        )}
      />
      </View>

      <Sheet visible={optionsOpen} onClose={() => setOptionsOpen(false)} title={t("history.options")}>
        <MenuList>
          <MenuRow icon="create-outline" label={t("history.editDetails")} onPress={() => { setOptionsOpen(false); setDetailsOpen(true); }} />
          {prescribed ? (
            <MenuRow icon="refresh" label={t("prescriptionSync.action")} onPress={() => { setOptionsOpen(false); setSyncBefore(null); setSyncOpen(true); }} />
          ) : null}
          <MenuRow icon="bookmark-outline" label={t("saveToProgram.action")} onPress={() => { setOptionsOpen(false); setSaveOpen(true); }} />
          <MenuRow icon="share-social-outline" label={t("shareCard.action")} onPress={() => {
            setOptionsOpen(false);
            router.push({ pathname: "/workout/share/[id]", params: { id } });
          }} />
          <MenuRow icon="trash-outline" label={t("history.delete")} tone="danger" onPress={() => { setOptionsOpen(false); setDeleteOpen(true); }} />
        </MenuList>
      </Sheet>

      {setFor && liveSet ? (
        <SetSheet
          key={`${liveSet.id}:${setFor.view ?? ''}`}
          initialView={setFor.view}
          exercise={setFor.exercise}
          set={liveSet}
          finished
          onClose={() => setSetFor(null)}
          onChanged={async () => { editedRef.current = true; await refresh(); }}
          onRemoved={(removed) => { if (removed) setUndo({ message: t("logger.removedSet", { number: liveSet.index }), removed }); }}
          onPair={() => {
            const pairedSet = liveSet.pairId
              ? (setFor.exercise.sets.find((candidate) => candidate.pairId === liveSet.pairId && candidate.id !== liveSet.id) ?? null)
              : null;
            setSetFor(null);
            setPairFor({ exercise: setFor.exercise, set: liveSet, pairedSet });
          }}
        />
      ) : null}

      {newPairFor ? (
        <PairEditor key={`new-${newPairFor.entryId}`} visible workoutId={id} exercise={newPairFor}
          newPair entryId={newPairFor.entryId} onClose={() => setNewPairFor(null)}
          onSaved={() => { editedRef.current = true; setNewPairFor(null); void refresh(); }} />
      ) : null}
      {pairFor ? (
        <PairEditor
          key={`${pairFor.set.id}-${pairFor.pairedSet?.id ?? "legacy"}`}
          visible
          workoutId={id}
          exercise={pairFor.exercise}
          set={pairFor.set}
          pairedSet={pairFor.pairedSet}
          onClose={() => setPairFor(null)}
          onSaved={() => {
            editedRef.current = true;
            setPairFor(null);
            void refresh();
          }}
        />
      ) : null}

      <ExerciseSheet
        exercise={exerciseFor}
        onClose={() => setExerciseFor(null)}
        onChanged={() => { editedRef.current = true; void refresh(); }}
        onReplace={(exercise) => { setExerciseFor(null); setReplacing(exercise); setPickerOpen(true); }}
        onReplaceAhead={exerciseFor && inProgram(prescribed, exerciseFor.exerciseId) ? () => {
          const { exerciseId, name } = exerciseFor;
          setExerciseFor(null);
          replacement.open({ programId: prescribed.program.id, sessionId: prescribed.session.id, exerciseId, workout: { id: workout.id, startedAt: workout.startedAt } }, name);
        } : undefined}
        onRemove={(exercise) => {
          setExerciseFor(null);
          if (exercise.sets.some((set) => set.clipCount > 0)) {
            void edit(() => removeExerciseEntry(exercise.entryId));
            return;
          }
          void edit(async () => {
            const removed = await removeExerciseEntryWithUndo(exercise.entryId);
            if (removed)
              setUndo({ message: t("logger.removedExercise", { name: exercise.name }), removed });
          });
        }}
      />

      {detailsOpen ? (
        <DetailsSheet
          workout={workout}
          locale={locale}
          onClose={() => setDetailsOpen(false)}
          onSave={async (details) => {
            await updateCompletedWorkoutDetails(id, details);
            editedRef.current = true;
            setDetailsOpen(false);
            await refresh();
          }}
        />
      ) : null}

      <Sheet
        visible={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t("history.deleteTitle", { name: workout.name })}
        body={t("history.deleteBody", { count: completedSets })}
      >
        <ActionButton
          icon="trash-outline"
          label={t("history.deleteConfirm")}
          variant="danger"
          onPress={() => void confirmDelete()}
        />
        <ActionButton label={t("common.cancel")} secondary onPress={() => setDeleteOpen(false)} />
      </Sheet>

      <PrescriptionSyncSheet
        visible={syncOpen}
        match={prescribed}
        workout={workout}
        exercises={prescribed ? comparableExercises(prescribed.session, workout.exercises) : []}
        mode="values"
        before={syncBefore}
        onClose={(applied) => {
          setSyncOpen(false);
          if (applied) {
            editedRef.current = false;
            exercisesBefore.current = null;
            hideUndo();
            if (prescribed) setUpdatedProgram({ name: prescribed.program.name, ahead: applied === "ahead" });
            void refresh();
          }
          const pending = pendingLeaveRef.current;
          if (pending) {
            pendingLeaveRef.current = null;
            leavingRef.current = true;
            navigation.dispatch(pending);
          }
        }}
      />
      <SaveToProgramSheet
        visible={saveOpen}
        defaultName={workout.name}
        exercises={workout.exercises.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.filter((set) => set.completedAt),
        }))}
        onClose={() => setSaveOpen(false)}
        onSaved={(program) => {
          setSaveOpen(false);
          setSaved({ id: program.id, name: program.name });
        }}
      />
      <Toast
        message={saved ? t("saveToProgram.saved", { name: saved.name }) : null}
        actionLabel={t("saveToProgram.open")}
        onAction={() => {
          if (saved) router.push({ pathname: "/program/user/[id]", params: { id: saved.id } });
        }}
        onHide={() => setSaved(null)}
        bottomOffset={0}
      />

      {replacement.sheet}

      <ExercisePicker
        visible={pickerOpen}
        title={t(replacing ? "logger.replaceExercise" : "workout.addExercise")}
        subtitle={replacing ? t(canHoldSets("reps", "reps_load", replacing.sets) ? "logger.replaceSubtitle" : "logger.replaceLoaded", { name: replacing.name }) : t("history.pickerSubtitle")}
        initialCategory={replacing?.category ?? null}
        // What was done stays as logged, so only an exercise that can hold it can take its place.
        include={replacing ? (choice) => canHoldSets(choice.metric, replacing.metric, replacing.sets) : undefined}
        onChoose={chooseExercise}
        onCreate={(name) => {
          closePicker();
          router.push({
            pathname: "/exercise/new",
            params: { addToPast: id, ...(replacing ? { replaceEntry: replacing.entryId, metric: replacing.metric, ...(replacing.category ? { category: replacing.category } : {}) } : {}), ...(name ? { name } : {}) },
          });
        }}
        onClose={closePicker}
      />
    </Screen>
  );
}

function ExerciseSheet({
  exercise,
  onClose,
  onChanged,
  onReplace,
  onReplaceAhead,
  onRemove,
}: {
  exercise: SessionExercise | null;
  onClose: () => void;
  onChanged: () => void;
  onReplace: (exercise: SessionExercise) => void;
  /** Another exercise in the workouts of the program still to do. */
  onReplaceAhead?: () => void;
  onRemove: (exercise: SessionExercise) => void;
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const close = () => {
    setConfirming(false);
    onClose();
  };
  return (
    <Sheet
      visible={exercise !== null}
      onClose={close}
      title={
        confirming
          ? t("logger.removeExerciseTitle", { name: exercise?.name ?? "" })
          : (exercise?.name ?? t("logger.options"))
      }
      body={
        confirming
          ? t("logger.removeExerciseBody", { count: exercise?.sets.length ?? 0 })
          : undefined
      }
    >
      {confirming ? (
        <>
          <ActionButton
            icon="trash-outline"
            label={t("logger.confirmRemove")}
            variant="danger"
            onPress={() => {
              setConfirming(false);
              if (exercise) onRemove(exercise);
            }}
          />
          <ActionButton label={t("common.cancel")} secondary onPress={() => setConfirming(false)} />
        </>
      ) : (
        <>
          {exercise ? (
            <ExerciseNoteField
              key={exercise.entryId}
              entryId={exercise.entryId}
              initial={exercise.notes}
              onSaved={onChanged}
            />
          ) : null}
          {exercise ? <ExerciseAveragesField key={`averages-${exercise.entryId}`} exercise={exercise} onChanged={onChanged} /> : null}
          <ActionButton icon="swap-horizontal" label={t("logger.replaceExercise")} secondary onPress={() => { if (exercise) onReplace(exercise); }} />
          {onReplaceAhead ? <ActionButton icon="git-compare-outline" label={t("replaceAhead.action")} secondary onPress={onReplaceAhead} /> : null}
          <ActionButton
            icon="construct-outline"
            label={t("logger.editExercise")}
            secondary
            onPress={() => {
              if (!exercise) return;
              const exerciseId = exercise.exerciseId;
              close();
              router.push({ pathname: "/exercise/new", params: { edit: exerciseId } });
            }}
          />
          <ActionButton
            icon="trash-outline"
            label={t("logger.removeExercise")}
            variant="danger"
            onPress={() => {
              if (exercise?.sets.some((set) => set.clipCount > 0)) setConfirming(true);
              else if (exercise) onRemove(exercise);
            }}
          />
          <ActionButton label={t("common.cancel")} secondary onPress={close} />
        </>
      )}
    </Sheet>
  );
}

/** Name, notes and timing of a finished workout. */
function DetailsSheet({
  workout,
  locale,
  onClose,
  onSave,
}: {
  workout: CompletedWorkout;
  locale: string;
  onClose: () => void;
  onSave: (details: { name: string; notes: string; startedAt: Date; endedAt: Date }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(workout.name);
  const [notes, setNotes] = useState(workout.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [start, setStart] = useState(workout.startedAt.getTime());
  const originalDuration = workout.endedAt.getTime() - workout.startedAt.getTime();
  const originalMinutes = Math.max(1, Math.round(originalDuration / 60_000));
  const [minutes, setMinutes] = useState(originalMinutes);
  const [error, setError] = useState<string | null>(null);
  const startDate = new Date(start);

  const save = async () => {
    if (saving) return;
    if (!name.trim()) {
      setError(t("history.nameRequired"));
      return;
    }
    const startedAt = new Date(start);
    if (startedAt.getTime() > Date.now()) {
      setError(t("history.futureStart"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const duration = minutes === originalMinutes ? originalDuration : minutes * 60_000;
      await onSave({ name, notes, startedAt, endedAt: new Date(start + duration) });
    } catch {
      setError(t("history.saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet visible onClose={onClose} title={t("history.editDetails")}>
      <TextField
        label={t("history.name")}
        value={name}
        onChangeText={(value) => {
          setName(value);
          setError(null);
        }}
        maxLength={WORKOUT_NAME_MAX}
      />
      <TextField label={t("workoutDetails.notes")} value={notes} onChangeText={setNotes} multiline maxLength={1000} />
      <DateField
        label={t("history.day")}
        value={startDate}
        locale={locale}
        maxDate={new Date()}
        onChange={(next) => {
          setStart(next.getTime());
          setError(null);
        }}
      />
      <TimeField
        label={t("history.startTime")}
        hour={startDate.getHours()}
        minute={startDate.getMinutes()}
        locale={locale}
        onChange={(hour, minute) => {
          const next = new Date(start);
          next.setHours(hour, minute, 0, 0);
          setStart(next.getTime());
          setError(null);
        }}
      />
      <Stepper
        layout="row"
        label={t("history.duration")}
        value={minutes}
        display={t("history.durationValue", { count: minutes })}
        step={5}
        min={1}
        max={600}
        editable
        presets={[30, 45, 60, 75, 90]}
        presetLabel={(value) => t("history.durationValue", { count: value })}
        onChange={setMinutes}
      />
      {error ? <Body accessibilityLiveRegion="polite">{error}</Body> : null}
      <ActionButton icon="checkmark" label={t("common.save")} disabled={saving} onPress={() => void save()} />
      <ActionButton label={t("common.cancel")} secondary onPress={onClose} />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  header: { gap: spacing.xs },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.xs,
    marginLeft: -8,
    marginRight: -8,
  },
  ribbonTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: fonts.monoSemibold,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: "uppercase",
  },
  mobility: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: -8,
  },
  mobilityText: { fontFamily: fonts.semibold, fontSize: 14 },
  error: { fontFamily: fonts.medium, fontSize: 14 },
  foldAll: { alignSelf: "flex-end", minHeight: 48, justifyContent: "center" },
  foldAllText: { fontFamily: fonts.semibold, fontSize: 14 },
});
