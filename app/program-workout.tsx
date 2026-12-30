import * as Crypto from 'expo-crypto';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { BLOCKS, blockOf, usesBlocks, type Block } from '../src/domain/blocks';
import {
  newPrescription,
  replaceExercise,
  validateUserProgram,
  type ProgramError,
  type UserProgram,
  type UserProgramExercise,
  type UserProgramSession,
} from '../src/domain/userProgram';
import { ExercisePicker } from '../src/features/exercises/ExercisePicker';
import { openExercisePage } from '../src/features/exercises/openExercise';
import { listExercises } from '../src/features/exercises/repository';
import type { MovementGroupId } from '../src/features/exercises/movementCatalog';
import { applyBulk, categoriesOfRow, volumeOf, type BuilderExercise, type BulkChange } from '../src/features/programs/builder/helpers';
import { BulkEditSheet } from '../src/features/programs/builder/BulkEditSheet';
import { QuickAddLine } from '../src/features/programs/builder/QuickAddLine';
import { listMaxes } from '../src/features/programs/maxes';
import { takePendingExercise } from '../src/features/programs/pendingExercise';
import { startUserProgramSession } from '../src/features/programs/startUserSession';
import { exchangeChoices, exchangeExercises, loadAhead, reorderedBy, saveProgramWorkout, undoExchange, type Ahead } from '../src/features/programs/arrangeAhead';
import { getUserProgram } from '../src/features/programs/userPrograms';
import { ExchangeSheet } from '../src/features/programs/workout/ExchangeSheet';
import { ExerciseEditSheet } from '../src/features/programs/workout/ExerciseEditSheet';
import { ExerciseRow } from '../src/features/programs/workout/ExerciseRow';
import { WorkoutSummary } from '../src/features/programs/workout/WorkoutSummary';
import { awaitsTest } from '../src/domain/newTest';
import { useReplaceFromHere } from '../src/features/programs/replace/useReplaceFromHere';
import { duplicateExercise, moveInBlock, normalizeBlocks, prescriptionLine, setBlock, workingSetCount } from '../src/features/programs/workout/workoutOps';
import { getActiveWorkout } from '../src/features/session/repository';
import { getAllExerciseRules } from '../src/features/progressions/exerciseRules';
import { readDefaultRest } from '../src/features/session/restDefaults';
import { useStartGuard } from '../src/features/session/useStartGuard';
import { TextInput } from '../src/shared/components/AppTextInput';
import { ReorderableList } from '../src/shared/components/ReorderableList';
import { ShowMore, usePaged } from '../src/shared/components/paging';
import {
  ActionButton,
  Chip,
  EmptyState,
  FooterAction,
  Label,
  ListGroup,
  MenuGroup,
  MenuRow,
  PageHeading,
  Screen,
  SectionTitle,
  Sheet,
  SkeletonCard,
  SkeletonList,
  SwitchRow,
  Tag,
  Text,
  TextField,
  Toast,
} from '../src/shared/components/ui';
import { useSaveOnLeave } from '../src/shared/forms/useSaveOnLeave';
import { suggestionsChoice, suggestionsOn } from '../src/domain/suggestions';
import { canRetest } from '../src/domain/retest';
import { passProgramRetests, replacedIn } from '../src/features/retests/repository';
import { useRetestSheet } from '../src/features/retests/RetestSheet';
import { RetestToast } from '../src/features/retests/RetestToast';
import { goBack } from '../src/shared/navigation/goBack';
import { useInk } from '../src/shared/theme/ink';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

/** Exercises shown at a time; a longer workout gets "Show more". */
const PAGE = 30;

type Menu = { exerciseId: string } | null;

const nothing = () => undefined;

/** One workout of a program: name, notes, group, and its exercises as dense rows. */
export default function ProgramWorkoutScreen() {
  const styles = useScaledStyles(baseStyles);
  const { programId, sessionId, groupId } = useLocalSearchParams<{ programId: string; sessionId: string; groupId?: string }>();
  const { t } = useTranslation();
  const { palette } = useTheme();
  const ink = useInk();
  const isNew = sessionId === 'new';
  // A new workout gets its id up front, so an exercise created elsewhere can find its way back to it.
  const [freshId] = useState(() => Crypto.randomUUID());
  const sid = isNew ? freshId : sessionId;

  const [program, setProgram] = useState<UserProgram | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [draft, setDraft] = useState<UserProgramSession | null>(null);
  const [snapshot, setSnapshot] = useState('');
  const [info, setInfo] = useState<Map<string, BuilderExercise>>(new Map());
  const [byTempo, setByTempo] = useState<string[]>([]);
  const [errors, setErrors] = useState<ProgramError[]>([]);
  const [saving, setSaving] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ message: string; previous: UserProgramExercise[] } | null>(null);
  const [leaveAction, setLeaveAction] = useState<{ resume: () => void } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [picker, setPicker] = useState<{ query: string; replaceId?: string } | null>(null);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [groupSheet, setGroupSheet] = useState(false);
  const [ahead, setAhead] = useState<Ahead>({ sameDay: [], all: [] });
  /** A new order also goes to the same day of the next weeks. */
  const [orderAhead, setOrderAhead] = useState(true);
  /** The same for a change of the suggestions switch. */
  const [suggestionsAhead, setSuggestionsAhead] = useState(true);
  const [exchanging, setExchanging] = useState<string | null>(null);
  const [exchanged, setExchanged] = useState<{ message: string; before?: UserProgram } | null>(null);
  const [maxes, setMaxes] = useState<Awaited<ReturnType<typeof listMaxes>>>(new Map());
  const { block, sheet } = useStartGuard();
  const retests = useRetestSheet(nothing);

  const defaultRest = readDefaultRest('working');
  const dirty = status === 'ready' && draft !== null && JSON.stringify(draft) !== snapshot;

  const stored = program?.sessions.find((session) => session.id === sid);
  const moved = Boolean(draft && stored && reorderedBy({ ...program!, sessions: [stored] }, [sid], draft.exercises).length > 0);
  const reordered = moved && program && draft ? reorderedBy(program, ahead.sameDay, draft.exercises) : [];

  const suggesting = draft?.suggestions ?? null;
  const toSuggest = program && stored && suggesting !== (stored.suggestions ?? null)
    ? program.sessions.filter((session) => ahead.sameDay.includes(session.id) && (session.suggestions ?? null) !== suggesting).map((session) => session.id) : [];

  const patchDraft = (patch: Partial<UserProgramSession>) => setDraft((current) => (current ? { ...current, ...patch } : current));
  const setExercises = (change: (list: UserProgramExercise[]) => UserProgramExercise[]) => setDraft((current) => (current ? { ...current, exercises: change(current.exercises) } : current));
  const clearError = (match: (error: ProgramError) => boolean) => setErrors((current) => current.filter((error) => !match(error)));
  const patchExercise = (id: string, patch: Partial<UserProgramExercise>) => {
    setExercises((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    clearError((error) => error.exerciseId === id);
  };
  const newId = () => Crypto.randomUUID();

  const addPrescription = (prescription: UserProgramExercise, edit: boolean) => {
    setExercises((list) => normalizeBlocks([...list, prescription]));
    clearError((error) => error.code === 'sessionEmpty');
    if (edit) setEditingId(prescription.id);
  };
  const replaceIn = (prescriptionId: string, exerciseId: string, metric: string, oldMetric: string | undefined) => {
    setExercises((list) => list.map((item) => (item.id === prescriptionId ? replaceExercise(item, exerciseId, oldMetric, metric) : item)));
    clearError((error) => error.exerciseId === prescriptionId);
  };

  // Names are reloaded on focus so a movement created from the picker shows up by name and joins this workout.
  useFocusEffect(useCallback(() => {
    let mounted = true;
    void (async () => {
      const [exercises, found, rules] = await Promise.all([listExercises(), status === 'loading' ? getUserProgram(programId) : Promise.resolve(null), getAllExerciseRules()]);
      if (!mounted) return;
      const infoById = new Map(exercises.map((exercise): [string, BuilderExercise] => [
        exercise.id,
        { id: exercise.id, name: exercise.name, metric: exercise.metric, categories: categoriesOfRow(exercise), movementGroup: exercise.movementGroup as MovementGroupId | null },
      ]));
      setInfo(infoById);
      setByTempo([...rules].filter(([, rule]) => rule.method === 'tempo').map(([id]) => id));
      void listMaxes().then((found) => { if (mounted) setMaxes(found); }).catch(() => undefined);
      if (status === 'loading') {
        const existing = found?.sessions.find((session) => session.id === sid);
        if (!found || (!existing && !isNew)) { setStatus('missing'); return; }
        const initial: UserProgramSession = existing ?? {
          id: sid,
          name: t('userProgram.dayNumber', { number: found.sessions.length + 1 }),
          exercises: [],
          ...(groupId && found.groups?.some((group) => group.id === groupId) ? { groupId } : {}),
        };
        setProgram(found);
        setDraft(initial);
        setSnapshot(JSON.stringify(initial));
        setStatus('ready');
      }
      const created = takePendingExercise(sid);
      if (created) {
        if (created.replaceId) replaceIn(created.replaceId, created.exerciseId, created.metric, undefined);
        else addPrescription(newPrescription(created.exerciseId, created.metric, newId), true);
      }
    })();
    return () => { mounted = false; };
    // Runs on focus and once the program is loaded; the helpers it calls only use state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programId, sid, status]));

  // Without them the workout is still edited on its own.
  useEffect(() => {
    if (!program) return;
    let mounted = true;
    void loadAhead(program, sid).then((next) => { if (mounted) setAhead(next); }, () => undefined);
    return () => { mounted = false; };
  }, [program, sid]);

  /** Validates and stores the workout inside its program; null (errors shown) when it cannot be saved yet. */
  const persist = async (): Promise<UserProgram | null> => {
    if (!draft) return null;
    const found = validateUserProgram({ name: program?.name || '-', sessions: [draft] });
    setErrors(found);
    if (found.length > 0) {
      const bad = found.find((error) => error.exerciseId);
      if (bad?.exerciseId) setEditingId(bad.exerciseId);
      return null;
    }
    const saved = await saveProgramWorkout(programId, draft, orderAhead ? reordered : [], suggestionsAhead ? toSuggest : []);
    if (!saved) throw new Error('Program not found');
    // A max test planned for an exercise replaced here goes to the new one.
    if (program) await passProgramRetests(saved, replacedIn(program, saved)).catch(() => undefined);
    setProgram(saved);
    setSnapshot(JSON.stringify(draft));
    return saved;
  };

  const { allowLeave } = useSaveOnLeave({
    dirty,
    save: async () => (await persist()) !== null,
    onInvalid: (resume) => setLeaveAction({ resume }),
  });

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (dirty && !(await persist())) return;
      allowLeave();
      goBack({ pathname: '/program/user/[id]', params: { id: programId } });
    } catch {
      setErrors([{ code: 'invalidValue' }]);
    } finally {
      setSaving(false);
    }
  };

  /** Shows the program as it is stored now, after an exchange or its undo. */
  const showStored = (next: UserProgram) => {
    const session = next.sessions.find((item) => item.id === sid);
    if (!session) return;
    setProgram(next);
    setDraft(session);
    setSnapshot(JSON.stringify(session));
  };
  const replacement = useReplaceFromHere({ bottomOffset: 72, onChanged: (next) => { if (next) showStored(next); } });
  const exchange = async (from: string, to: string) => {
    if (saving) return;
    setSaving(true);
    setExchanging(null);
    try {
      if (dirty && !(await persist())) return;
      const done = await exchangeExercises(programId, sid, from, to, ahead);
      showStored(done.after);
      setExchanged({ message: t('arrange.exchanged', { count: done.workouts, a: info.get(from)?.name, b: info.get(to)?.name }), before: done.before });
    } catch {
      setExchanged({ message: t('arrange.error') });
    } finally {
      setSaving(false);
    }
  };
  /** The sheet works on the program as stored, so what is on screen is saved first. */
  const openReplace = async (exerciseId: string) => {
    if (saving) return;
    setSaving(true);
    try {
      if (dirty && !(await persist())) return;
      replacement.open({ programId, sessionId: sid, exerciseId }, info.get(exerciseId)?.name ?? '');
    } catch {
      setErrors([{ code: 'invalidValue' }]);
    } finally {
      setSaving(false);
    }
  };
  const undoLast = () => {
    const before = exchanged?.before;
    if (before) void undoExchange(before).then((next) => { if (next) showStored(next); }, () => setExchanged({ message: t('arrange.error') }));
  };

  const startNow = async () => {
    if (saving || !draft) return;
    setSaving(true);
    setStartError(null);
    try {
      const active = await getActiveWorkout();
      if (active) { block({ id: active.id, name: active.name }, () => void startNow()); return; }
      const saved = dirty || isNew ? await persist() : program;
      if (!saved) return;
      const workoutId = await startUserProgramSession(saved, draft);
      allowLeave();
      router.replace({ pathname: '/workout/[id]', params: { id: workoutId } });
    } catch (reason) {
      setStartError(`${t('programBuilder.startError')} (${reason instanceof Error ? reason.message : String(reason)})`);
    } finally {
      setSaving(false);
    }
  };

  if (status === 'loading') return <Screen><SkeletonCard lines={3} /><SkeletonList rows={3} /></Screen>;
  if (status === 'missing' || !draft || !program) {
    return (
      <Screen>
        <PageHeading title={t('workoutBuilder.notFound')} />
        <ActionButton label={t('userProgram.allPrograms')} onPress={() => router.replace('/programs')} />
      </Screen>
    );
  }

  const metricOf = (exerciseId: string) => info.get(exerciseId)?.metric;
  const nameOf = (exerciseId: string) => info.get(exerciseId)?.name ?? t('userProgram.exerciseMissing');
  // Only an exercise already in the stored program has a place to give.
  const canExchange = (exerciseId: string) => Boolean(stored?.exercises.some((item) => item.exerciseId === exerciseId)) && exchangeChoices(program, ahead, exerciseId).length > 0;
  const openRetest = (exerciseId: string) => retests.open({ exerciseId, name: nameOf(exerciseId), metric: metricOf(exerciseId) ?? 'reps', program: { id: program.id, name: program.name } });
  const ordered = normalizeBlocks(draft.exercises);
  const volume = volumeOf([draft], info, defaultRest);
  const showBlocks = usesBlocks(ordered.map((item) => ({ block: item.block ?? null })));
  const editing = editingId ? draft.exercises.find((item) => item.id === editingId) ?? null : null;
  const menuTarget = menu ? draft.exercises.find((item) => item.id === menu.exerciseId) ?? null : null;
  const replacing = picker?.replaceId ? draft.exercises.find((item) => item.id === picker.replaceId) : undefined;
  const group = program.groups?.find((item) => item.id === draft.groupId);
  const hasGroups = (program.groups?.length ?? 0) > 0;
  const nameMissing = errors.some((error) => error.code === 'sessionNameMissing');
  const selecting = selection !== null;

  const removeWithUndo = (id: string) => {
    const target = draft.exercises.find((item) => item.id === id);
    if (!target) return;
    setUndo({ message: t('userProgram.exerciseRemoved', { name: nameOf(target.exerciseId) }), previous: draft.exercises });
    setExercises((list) => list.filter((item) => item.id !== id));
  };
  const toggleSelected = (id: string) => setSelection((current) => {
    const next = new Set(current ?? []);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const applyBulkChange = (change: BulkChange) => {
    const ids = selection ?? new Set<string>();
    setExercises((list) => list.map((item) => (ids.has(item.id) ? applyBulk(item, change) : item)));
    setBulkOpen(false);
    setSelection(null);
  };

  return (
    <Screen
      overlay={<><Toast message={undo?.message ?? null} actionLabel={t('userProgram.undo')} onAction={() => { if (undo) setExercises(() => undo.previous); }} onHide={() => setUndo(null)} /><Toast message={exchanged?.message ?? null} actionLabel={exchanged?.before ? t('userProgram.undo') : undefined} onAction={exchanged?.before ? undoLast : undefined} onHide={() => setExchanged(null)} bottomOffset={72} />{replacement.toast}<RetestToast retests={retests} onChange={nothing} bottomOffset={72} /></>}
      footer={selecting ? (
        <>
          <FooterAction icon="options-outline" label={t('builderPlus.editTogether', { count: selection.size })} disabled={selection.size === 0} onPress={() => setBulkOpen(true)} />
          <FooterAction secondary label={t('builderPlus.selectCancel')} onPress={() => setSelection(null)} />
        </>
      ) : (
        <>
          <FooterAction icon="checkmark" label={saving ? t('workoutBuilder.saving') : t(dirty || isNew ? 'workoutBuilder.save' : 'workoutBuilder.done')} disabled={saving} onPress={() => void save()} />
          <FooterAction secondary icon="play" label={t('workoutBuilder.startNow')} disabled={saving} onPress={() => void startNow()} />
        </>
      )}
    >
      <PageHeading title={isNew ? t('workoutBuilder.newTitle') : t('workoutBuilder.title')} subtitle={program.name} />

      <View style={styles.nameBox}>
        <TextInput
          accessibilityLabel={t('programBuilder.sessionName')}
          value={draft.name}
          onChangeText={(name) => { patchDraft({ name }); clearError((error) => error.code === 'sessionNameMissing'); }}
          placeholder={t('programBuilder.sessionDefault')}
          placeholderTextColor={palette.textMuted}
          maxLength={40}
          multiline
          style={[styles.nameInput, { color: palette.text, borderBottomColor: nameMissing ? palette.warning : ink }]}
        />
        {nameMissing ? <Text style={[styles.error, { color: palette.warning }]}>{t('userProgram.errors.sessionNameMissing')}</Text> : null}
      </View>
      <TextField
        label={t('workoutDetails.notes')}
        value={draft.notes ?? ''}
        onChangeText={(notes) => patchDraft({ notes })}
        placeholder={t('workoutDetails.notesPlaceholder')}
        multiline
        maxLength={1000}
      />
      {hasGroups ? (
        <View style={styles.chips}>
          <Chip icon="layers-outline" label={group?.name ?? t('programDetail.ungrouped')} accessibilityLabel={t('workoutBuilder.groupChip', { name: group?.name ?? t('programDetail.ungrouped') })} onPress={() => setGroupSheet(true)} />
        </View>
      ) : null}

      <ListGroup>
        <SwitchRow
          icon="trending-up-outline"
          title={t('suggestions.title')}
          subtitle={t(suggesting === null ? 'suggestions.follows' : 'suggestions.own')}
          value={suggestionsOn(program, draft)}
          onChange={(on) => patchDraft({ suggestions: suggestionsChoice(program, on) })}
        />
        {toSuggest.length > 0 ? <SwitchRow icon="albums-outline" title={t('suggestions.ahead')} subtitle={t('arrange.orderAheadBody', { count: toSuggest.length })} value={suggestionsAhead} onChange={setSuggestionsAhead} /> : null}
      </ListGroup>

      <WorkoutSummary exercises={draft.exercises.length} workingSets={workingSetCount(draft)} volume={volume} />

      <SectionTitle
        title={t('workoutBuilder.exercisesTitle')}
        action={draft.exercises.length > 1 ? <Chip label={selecting ? t('builderPlus.selectCancel') : t('builderPlus.select')} icon="checkmark-circle-outline" selected={selecting} onPress={() => setSelection(selecting ? null : new Set())} /> : undefined}
      />
      {draft.exercises.length === 0 ? <EmptyState icon="barbell-outline" title={t('workoutBuilder.emptyTitle')} body={t('workoutBuilder.emptyBody')} /> : null}
      <Paged
        items={ordered}
        renderShown={(shown, more) => (
          <>
            {BLOCKS.map((block) => {
              const items = shown.filter((item) => blockOf(item.block) === block);
              if (items.length === 0) return null;
              return (
                <View key={block} style={styles.block}>
                  {showBlocks ? (
                    <View style={[styles.blockHead, { borderBottomColor: ink }]}>
                      <Tag>{t(`workout.blocks.${block}`)}</Tag>
                      <Tag>{String(ordered.filter((item) => blockOf(item.block) === block).length)}</Tag>
                    </View>
                  ) : null}
                  <ReorderableList
                    items={items}
                    keyOf={(item) => item.id}
                    nameOf={(item) => nameOf(item.exerciseId)}
                    gap={0}
                    onMove={(from, to) => setExercises((list) => moveInBlock(list, block, from, to))}
                    renderRow={(prescription, _index, row) => (
                      <ExerciseRow
                        key={prescription.id}
                        name={nameOf(prescription.exerciseId)}
                        line={[prescriptionLine(prescription, metricOf(prescription.exerciseId)), awaitsTest(prescription, maxes) ? t('replaceAhead.planned') : null].filter(Boolean).join(' · ')}
                        lit={prescription.exerciseId === replacement.arrived}
                        hasNote={Boolean(prescription.note?.trim())}
                        invalid={errors.some((error) => error.exerciseId === prescription.id)}
                        selecting={selecting}
                        picked={selection?.has(prescription.id) ?? false}
                        handle={row.handle}
                        wrapDrag={!selecting && items.length > 1 ? row.wrapDrag : undefined}
                        onPress={() => (selecting ? toggleSelected(prescription.id) : setEditingId(prescription.id))}
                        onMenu={() => setMenu({ exerciseId: prescription.id })}
                        onOpenExercise={() => openExercisePage(prescription.exerciseId)}
                      />
                    )}
                  />
                </View>
              );
            })}
            {more}
          </>
        )}
      />
      {reordered.length > 0 ? (
        <ListGroup>
          <SwitchRow icon="swap-vertical-outline" title={t('arrange.orderAhead')} subtitle={t('arrange.orderAheadBody', { count: reordered.length })} value={orderAhead} onChange={setOrderAhead} />
        </ListGroup>
      ) : null}
      {errors.some((error) => error.code === 'sessionEmpty') ? <Text style={[styles.error, { color: palette.warning }]}>{t('userProgram.errors.sessionEmpty')}</Text> : null}

      <QuickAddLine
        exercises={info}
        newId={newId}
        onAdd={(prescription) => addPrescription(prescription, false)}
        onNoMatch={(query) => setPicker({ query })}
      />
      <ActionButton icon="add" label={t('programBuilder.addExercise')} secondary onPress={() => setPicker({ query: '' })} />
      {errors.length > 0 ? <Text style={[styles.error, { color: palette.warning }]}>{t('userProgram.errors.fix')}</Text> : null}
      {startError ? <Text style={[styles.error, { color: palette.warning }]}>{startError}</Text> : null}

      <ExercisePicker
        visible={picker !== null}
        initialQuery={picker?.query ?? ''}
        title={picker?.replaceId ? t('userProgram.replaceTitle') : t('programBuilder.addExercise')}
        subtitle={picker?.replaceId ? (replacing ? nameOf(replacing.exerciseId) : undefined) : draft.name}
        onChoose={(choice) => {
          if (picker?.replaceId) replaceIn(picker.replaceId, choice.id, choice.metric, replacing ? metricOf(replacing.exerciseId) : undefined);
          else addPrescription(newPrescription(choice.id, choice.metric, newId), true);
          setPicker(null);
        }}
        onCreate={(name) => {
          const replaceId = picker?.replaceId;
          setPicker(null);
          router.push({ pathname: '/exercise/new', params: { addToProgram: sid, ...(replaceId ? { replaceProgramExercise: replaceId } : {}), ...(name ? { name } : {}) } });
        }}
        onClose={() => setPicker(null)}
      />

      <ExerciseEditSheet
        prescription={editing}
        name={editing ? nameOf(editing.exerciseId) : ''}
        metric={editing ? metricOf(editing.exerciseId) ?? 'reps' : 'reps'}
        progressesByTempo={editing ? byTempo.includes(editing.exerciseId) : false}
        max={editing ? maxes.get(editing.exerciseId)?.value ?? null : null}
        position={editing ? t('programBuilder.exerciseOf', { number: ordered.findIndex((item) => item.id === editing.id) + 1, total: ordered.length }) : ''}
        onRetest={editing && canRetest(metricOf(editing.exerciseId)) ? () => { const { exerciseId } = editing; setEditingId(null); openRetest(exerciseId); } : undefined}
        onReplaceAhead={editing && !isNew ? () => { const { exerciseId } = editing; setEditingId(null); void openReplace(exerciseId); } : undefined}
        onExchange={editing && canExchange(editing.exerciseId) ? () => { const { exerciseId } = editing; setEditingId(null); setExchanging(exerciseId); } : undefined}
        onDailyOff={() => { const mark = editing?.dailyReps?.mark; setExercises((list) => list.map((item) => (mark && item.dailyReps?.mark === mark ? { ...item, dailyReps: null } : item))); }}
        onChange={(patch) => editing && patchExercise(editing.id, patch)}
        onBlock={(block) => editing && setExercises((list) => setBlock(list, editing.id, block))}
        onReplace={() => { if (editing) { setPicker({ query: '', replaceId: editing.id }); setEditingId(null); } }}
        onRemove={() => { if (editing) { const id = editing.id; setEditingId(null); removeWithUndo(id); } }}
        onClose={() => setEditingId(null)}
      />

      <Sheet visible={menuTarget !== null} onClose={() => setMenu(null)} title={menuTarget ? nameOf(menuTarget.exerciseId) : ''}>
        {menuTarget ? (
          <MenuGroup>
            <MenuRow icon="create-outline" label={t('workoutBuilder.edit')} onPress={() => { setMenu(null); setEditingId(menuTarget.id); }} />
            <MenuRow icon="barbell-outline" label={t('logger.openExercise')} onPress={() => { setMenu(null); openExercisePage(menuTarget.exerciseId); }} />
            {canRetest(metricOf(menuTarget.exerciseId)) ? <MenuRow icon="alarm-outline" label={t('retests.title')} onPress={() => { setMenu(null); openRetest(menuTarget.exerciseId); }} /> : null}
            {isNew ? null : <MenuRow icon="git-compare-outline" label={t('replaceAhead.action')} onPress={() => { setMenu(null); void openReplace(menuTarget.exerciseId); }} />}
            {canExchange(menuTarget.exerciseId) ? <MenuRow icon="swap-horizontal" label={t('arrange.exchange')} onPress={() => { setMenu(null); setExchanging(menuTarget.exerciseId); }} /> : null}
            <MenuRow icon="copy-outline" label={t('workoutBuilder.duplicate')} onPress={() => {
              const name = nameOf(menuTarget.exerciseId);
              setMenu(null);
              setUndo({ message: t('workoutBuilder.duplicated', { name }), previous: draft.exercises });
              setExercises((list) => duplicateExercise(list, menuTarget.id, newId));
            }} />
            {BLOCKS.filter((block) => block !== blockOf(menuTarget.block)).map((block: Block) => (
              <MenuRow key={block} icon="arrow-redo-outline" label={t('workoutBuilder.moveTo', { block: t(`workout.blocks.${block}`) })} onPress={() => { setMenu(null); setExercises((list) => setBlock(list, menuTarget.id, block)); }} />
            ))}
            {draft.exercises.length > 1 ? <MenuRow icon="checkmark-circle-outline" label={t('builderPlus.select')} onPress={() => { setMenu(null); setSelection(new Set([menuTarget.id])); }} /> : null}
            <MenuRow icon="trash-outline" tone="danger" label={t('userProgram.removeExercise', { name: nameOf(menuTarget.exerciseId) })} onPress={() => { setMenu(null); removeWithUndo(menuTarget.id); }} />
          </MenuGroup>
        ) : null}
      </Sheet>

      <Sheet visible={groupSheet} onClose={() => setGroupSheet(false)} title={t('programDetail.moveToGroup')} body={draft.name}>
        <MenuGroup>
          <MenuRow icon={draft.groupId ? 'remove-outline' : 'checkmark'} label={t('programDetail.ungrouped')} onPress={() => { setGroupSheet(false); patchDraft({ groupId: undefined }); }} />
          {(program.groups ?? []).map((item) => (
            <MenuRow key={item.id} icon={draft.groupId === item.id ? 'checkmark' : 'layers-outline'} label={item.name} onPress={() => { setGroupSheet(false); patchDraft({ groupId: item.id }); }} />
          ))}
        </MenuGroup>
        <Label>{t('workoutBuilder.groupHint')}</Label>
      </Sheet>

      <ExchangeSheet
        name={exchanging ? nameOf(exchanging) : null}
        everywhere={ahead.all.length === program.sessions.length}
        choices={exchanging ? exchangeChoices(program, ahead, exchanging).map((id) => ({ id, name: nameOf(id) })) : []}
        onChoose={(id) => { if (exchanging) void exchange(exchanging, id); }}
        onClose={() => setExchanging(null)}
      />
      {retests.sheet}
      {replacement.sheet}
      <BulkEditSheet visible={bulkOpen} count={selection?.size ?? 0} onClose={() => setBulkOpen(false)} onApply={applyBulkChange} />
      {sheet}

      <Sheet visible={leaveAction !== null} onClose={() => setLeaveAction(null)} title={t('userProgram.unsavedTitle')} body={t('userProgram.unsavedInvalidBody')}>
        <ActionButton icon="trash-outline" label={t('userProgram.discard')} variant="danger" onPress={() => {
          const action = leaveAction;
          setLeaveAction(null);
          action?.resume();
        }} />
        <ActionButton label={t('userProgram.fixFields')} secondary onPress={() => setLeaveAction(null)} />
      </Sheet>
    </Screen>
  );
}

/** Pages the rows (30 at a time) and hands the "Show more" button to the caller to place after them. */
function Paged<T>({ items, renderShown }: { items: readonly T[]; renderShown: (shown: T[], more: React.ReactNode) => React.ReactNode }) {
  const page = usePaged(items, PAGE);
  return <>{renderShown(page.shown, <ShowMore remaining={page.remaining} onPress={page.more} />)}</>;
}

const baseStyles = StyleSheet.create({
  nameBox: { gap: 4 },
  nameInput: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, minHeight: 48, borderBottomWidth: 1, paddingVertical: 4, paddingHorizontal: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  block: { gap: 0 },
  blockHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, paddingVertical: 6 },
  error: { fontFamily: fonts.medium, fontSize: 14 },
});
