import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { CYCLE_PRESETS, cycleState, exercisesFromMax, goToWeek, keepPlace, MAX_CYCLE_WEEKS, newCycle, resolveSession, stateAtWeek, type CycleWeek, type ProgramCycle } from '../src/domain/programCycle';
import { isLoadMetric, type UserProgram } from '../src/domain/userProgram';
import { listExercises } from '../src/features/exercises/repository';
import { CycleCard } from '../src/features/programs/cycle/CycleCard';
import { MaxRows, type MaxItem } from '../src/features/programs/cycle/Maxes';
import { WeekSheet } from '../src/features/programs/cycle/WeekSheet';
import { weekText } from '../src/features/programs/cycle/weekText';
import { describePrescription } from '../src/features/programs/describe';
import { type DueContext } from '../src/features/programs/dueNow';
import { loadDueContext } from '../src/features/programs/loadDue';
import { recentBests } from '../src/features/programs/maxes';
import { getUserProgram, updateUserProgram } from '../src/features/programs/userPrograms';
import { HelpTopicButton } from '../src/shared/components/Help';
import { ActionButton, Body, Card, FooterAction, Label, ListGroup, ListRow, PageHeading, Screen, SectionTitle, SegmentedControl, Sheet, SkeletonCard, SkeletonList, Stepper, Text } from '../src/shared/components/ui';
import { useSaveOnLeave } from '../src/shared/forms/useSaveOnLeave';
import { goBack } from '../src/shared/navigation/goBack';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { spacing } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';

type Loaded = { program: UserProgram; context: DueContext; names: Map<string, string>; recent: Map<string, number> };

/** The weekly progression of a program: its weeks, what each training week adds, and the maxes it works from. */
export default function ProgramCycleScreen() {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const { programId } = useLocalSearchParams<{ programId: string }>();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [missing, setMissing] = useState(false);
  // Undefined until loaded; null means no progression.
  const [draft, setDraft] = useState<ProgramCycle | null | undefined>(undefined);
  const [snapshot, setSnapshot] = useState('');
  const [week, setWeek] = useState<number | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [program, exercises] = await Promise.all([getUserProgram(programId), listExercises()]);
    if (!program) { setMissing(true); return; }
    const metrics = new Map(exercises.map((exercise) => [exercise.id, exercise.metric]));
    // Every main exercise may end up sized from the max once a progression is chosen, so look all of them up.
    const ids = exercisesFromMax({ sessions: program.sessions, cycle: { ...newCycle('linear', 3) } }, (id) => metrics.get(id));
    const [context, recent] = await Promise.all([loadDueContext([program], exercises), recentBests(ids)]);
    setLoaded({ program, context, names: new Map(exercises.map((exercise) => [exercise.id, exercise.name])), recent });
    setDraft((current) => (current === undefined ? program.cycle ?? null : current));
    setSnapshot((current) => current || JSON.stringify(program.cycle ?? null));
  }, [programId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const dirty = draft !== undefined && JSON.stringify(draft) !== snapshot;
  const persist = async (): Promise<boolean> => {
    if (draft === undefined) return false;
    try {
      const saved = await updateUserProgram(programId, () => ({ cycle: draft }));
      if (!saved) throw new Error('Program not found');
      setSnapshot(JSON.stringify(draft));
      return true;
    } catch {
      setError(t('cycle.saveError'));
      return false;
    }
  };
  const { allowLeave } = useSaveOnLeave({ dirty, save: persist });
  const finish = async () => {
    if (saving) return;
    setSaving(true);
    const ok = !dirty || await persist();
    setSaving(false);
    if (!ok) return;
    allowLeave();
    goBack({ pathname: '/program/user/[id]', params: { id: programId } });
  };

  if (missing) {
    return (
      <Screen>
        <PageHeading title={t('userProgram.notFound')} />
        <ActionButton label={t('userProgram.allPrograms')} onPress={() => router.replace('/programs')} />
      </Screen>
    );
  }
  if (!loaded || draft === undefined) return <Screen><SkeletonCard lines={3} /><SkeletonList rows={4} /></Screen>;

  const { program, context, names } = loaded;
  const heading = (
    <PageHeading
      title={t('cycle.title')}
      subtitle={program.name}
      action={<HelpTopicButton title={t('cycle.title')} sections={[{ label: t('cycle.help1Title'), body: t('cycle.help1') }, { label: t('cycle.help2Title'), body: t('cycle.help2') }, { label: t('cycle.help3Title'), body: t('cycle.help3') }]} />}
    />
  );
  const choose = (id: (typeof CYCLE_PRESETS)[number]['id']) => {
    const next = newCycle(id, draft?.perWeek ?? Math.min(6, Math.max(1, program.sessions.length)));
    // A running program starts the new weeks today, a new one with its first workout.
    setDraft(draft?.anchor ? { ...next, pace: draft.pace, anchor: { at: context.now.toISOString(), week: 0, round: 0 } } : next);
    setChoosing(false);
  };
  const presetList = (
    <ListGroup>
      {CYCLE_PRESETS.map(({ id }) => <ListRow key={id} title={t(`cycle.presets.${id}.title`)} subtitle={t(`cycle.presets.${id}.body`)} onPress={() => choose(id)} />)}
    </ListGroup>
  );

  if (draft === null) {
    return (
      <Screen footer={dirty ? <FooterAction icon="checkmark" label={t('cycle.save')} disabled={saving} onPress={() => void finish()} /> : undefined}>
        {heading}
        <SectionTitle title={t('cycle.choose')} />
        <Body>{t('cycle.chooseBody')}</Body>
        {presetList}
        {error ? <Text style={[styles.error, { color: palette.warning }]}>{error}</Text> : null}
      </Screen>
    );
  }

  const cycle = draft;
  const state = cycleState(cycle, context.doneOf(program), context.now);
  const metrics = program.sessions.flatMap((session) => session.exercises.map((exercise) => context.metricOf(exercise.exerciseId)));
  const hasLoads = metrics.some(isLoadMetric);
  const hasTotals = program.sessions.some((session) => session.exercises.some((exercise) => exercise.totalTarget != null));
  const hasTempos = cycle.steps.tempoSec > 0 || program.sessions.some((session) => session.exercises.some((exercise) => exercise.tempo));
  const maxIds = exercisesFromMax({ sessions: program.sessions, cycle }, context.metricOf);
  const maxItems: MaxItem[] = maxIds.map((id) => ({ exerciseId: id, name: names.get(id) ?? t('userProgram.exerciseMissing'), metric: context.metricOf(id) ?? 'reps', max: context.maxes.get(id) ?? null, recent: loaded.recent.get(id) ?? null }));

  /** Changes the weeks or the pace while staying in the week the program is in. */
  const reshape = (patch: Partial<ProgramCycle>, at = state.week) => setDraft(keepPlace({ ...cycle, ...patch }, state, at));
  const patchWeek = (index: number, patch: Partial<CycleWeek>) => setDraft({ ...cycle, weeks: cycle.weeks.map((item, position) => (position === index ? { ...item, ...patch } : item)) });
  const insertWeek = (index: number, item: CycleWeek) => reshape({ weeks: [...cycle.weeks.slice(0, index), item, ...cycle.weeks.slice(index)] }, index <= state.week ? state.week + 1 : state.week);
  const setStep = (key: keyof ProgramCycle['steps']) => (value: number) => setDraft({ ...cycle, steps: { ...cycle.steps, [key]: value } });
  const first = program.sessions[0];
  const preview = week === null || !first ? null : {
    title: first.name,
    lines: resolveSession({ cycle, sessions: program.sessions }, first, context, stateAtWeek(cycle, week, state.round)).exercises
      .map((exercise) => ({ key: exercise.id, name: names.get(exercise.exerciseId) ?? t('userProgram.exerciseMissing'), line: describePrescription(exercise, context.metricOf(exercise.exerciseId), t) })),
  };

  return (
    <Screen footer={<FooterAction icon="checkmark" label={t(dirty ? 'cycle.save' : 'cycle.saved')} disabled={saving} onPress={() => void finish()} />}>
      {heading}
      <CycleCard cycle={cycle} state={state} onPress={() => setWeek(state.week)} />
      {error ? <Text style={[styles.error, { color: palette.warning }]}>{error}</Text> : null}

      <SectionTitle title={t('cycle.weeks')} />
      <ListGroup>
        {cycle.weeks.map((item, index) => (
          <ListRow
            key={index}
            title={[t('cycle.weekNumber', { week: index + 1 }), item.kind === 'train' ? null : t(`cycle.kind.${item.kind}`)].filter(Boolean).join(' · ')}
            subtitle={weekText(cycle, index, t, true)}
            value={index === state.week && state.weekStart ? t('cycle.current') : undefined}
            onPress={() => setWeek(index)}
          />
        ))}
      </ListGroup>
      {cycle.weeks.length < MAX_CYCLE_WEEKS ? <ActionButton icon="add" secondary label={t('cycle.addWeek')} onPress={() => insertWeek(cycle.weeks.length, { kind: 'train' })} /> : null}

      <SectionTitle title={t('cycle.sizing')} />
      <SegmentedControl<ProgramCycle['sizing']> value={cycle.sizing} onChange={(sizing) => setDraft({ ...cycle, sizing })} options={[{ value: 'planned', label: t('cycle.sizingPlanned') }, { value: 'max', label: t('cycle.sizingMax') }]} />
      {cycle.sizing === 'max' ? <Label>{t('cycle.sizingMaxBody')}</Label> : null}
      {maxItems.length > 0 ? (
        <>
          <SectionTitle title={t('cycle.maxes')} />
          <MaxRows items={maxItems} onChanged={() => void load()} />
        </>
      ) : null}

      <SectionTitle title={t('cycle.steps')} />
      <Card style={styles.card}>
        <Stepper layout="row" label={t('cycle.stepRepsLabel')} value={cycle.steps.reps} max={20} onChange={setStep('reps')} />
        <Stepper layout="row" label={t('cycle.stepSetsLabel')} value={cycle.steps.sets} max={5} onChange={setStep('sets')} />
        {hasLoads ? <Stepper layout="row" label={t('cycle.stepLoadLabel')} value={cycle.steps.loadKg} step={0.5} max={20} editable onChange={setStep('loadKg')} /> : null}
        {hasTotals ? <Stepper layout="row" label={t('cycle.stepTotalLabel')} value={cycle.steps.total} step={5} max={100} editable onChange={setStep('total')} /> : null}
        <Stepper layout="row" label={t('cycle.stepRestLabel')} value={cycle.steps.restSec} step={5} max={60} onChange={setStep('restSec')} />
        {hasTempos ? <Stepper layout="row" label={t('cycle.stepTempoLabel')} value={cycle.steps.tempoSec} max={5} onChange={setStep('tempoSec')} /> : null}
        <Stepper layout="row" label={t('cycle.stepDripLabel')} value={cycle.steps.dripReps} max={10} onChange={setStep('dripReps')} />
      </Card>

      <SectionTitle title={t('cycle.pace')} />
      <SegmentedControl<ProgramCycle['pace']> value={cycle.pace} onChange={(pace) => reshape({ pace })} options={[{ value: 'date', label: t('cycle.paceDate') }, { value: 'workouts', label: t('cycle.paceWorkouts') }]} />
      <Card style={styles.card}>
        <Stepper layout="row" label={t('cycle.perWeek')} value={cycle.perWeek} min={1} max={14} onChange={(perWeek) => reshape({ perWeek })} />
      </Card>

      {hasLoads ? (
        <>
          <SectionTitle title={t('cycle.restart')} />
          <Card style={styles.card}>
            <Stepper layout="row" label={t('cycle.restartUpper')} value={cycle.roundLoadKg} step={0.5} max={20} editable onChange={(roundLoadKg) => setDraft({ ...cycle, roundLoadKg })} />
            <Stepper layout="row" label={t('cycle.restartLegs')} value={cycle.roundLoadLegsKg} step={0.5} max={20} editable onChange={(roundLoadLegsKg) => setDraft({ ...cycle, roundLoadLegsKg })} />
          </Card>
        </>
      ) : null}

      <View style={styles.quiet}>
        <ActionButton icon="swap-horizontal" variant="ghost" label={t('cycle.changePreset')} onPress={() => setChoosing(true)} />
        <ActionButton icon="close" variant="ghost" label={t('cycle.turnOff')} onPress={() => setConfirmOff(true)} />
      </View>

      <WeekSheet
        cycle={cycle}
        index={week}
        isCurrent={week === state.week && state.weekStart !== null}
        usesMax={maxIds.length > 0}
        preview={preview}
        onChange={(patch) => week !== null && patchWeek(week, patch)}
        onGoTo={() => { if (week !== null) setDraft(goToWeek(cycle, week, state.round, new Date())); setWeek(null); }}
        onDuplicate={cycle.weeks.length < MAX_CYCLE_WEEKS ? () => { if (week !== null) insertWeek(week + 1, { ...cycle.weeks[week] }); setWeek(null); } : null}
        onRemove={cycle.weeks.length > 1 ? () => { if (week !== null) reshape({ weeks: cycle.weeks.filter((_, index) => index !== week) }, week < state.week ? state.week - 1 : state.week); setWeek(null); } : null}
        onClose={() => setWeek(null)}
      />
      <Sheet visible={choosing} onClose={() => setChoosing(false)} title={t('cycle.choose')} body={t('cycle.chooseBody')}>{presetList}</Sheet>
      <Sheet visible={confirmOff} onClose={() => setConfirmOff(false)} title={t('cycle.turnOffTitle')} body={t('cycle.turnOffBody')}>
        <ActionButton icon="close" variant="danger" label={t('cycle.turnOff')} onPress={() => { setConfirmOff(false); setDraft(null); }} />
        <ActionButton secondary label={t('common.cancel')} onPress={() => setConfirmOff(false)} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  quiet: { gap: spacing.xs },
  error: { fontFamily: fonts.medium, fontSize: 14 },
});
