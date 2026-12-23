import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, BackHandler, StyleSheet, View } from 'react-native';
import { resolveSession } from '../src/domain/programCycle';
import { sessionsInGroup } from '../src/domain/programStructure';
import type { EstablishedMax } from '../src/domain/maxSizing';
import { programSessionWorkoutName, type UserProgram } from '../src/domain/userProgram';
import { listExercises } from '../src/features/exercises/repository';
import { describePrescription } from '../src/features/programs/describe';
import { listMaxes, saveMaxes } from '../src/features/programs/maxes';
import { findMethod, programMethods } from '../src/features/programs/methods';
import { readDraft, writeDraft, type MethodDraft } from '../src/features/programs/methods/drafts';
import { StepBar } from '../src/features/programs/methods/StepBar';
import { methodPanels } from '../src/features/programs/methods/panels';
import { createFromMethod, draftProgram, editedByHand, newMovements, openSettings, tuneProgram } from '../src/features/programs/methods/save';
import { getUserProgram } from '../src/features/programs/userPrograms';
import { listRecentWorkoutNames } from '../src/features/session/repository';
import type { MaxEntry } from '../src/features/programs/methods/MaxList';
import { HelpTopicButton } from '../src/shared/components/Help';
import { ActionButton, Card, FooterAction, Label, PageHeading, Screen, SectionTitle, SegmentedControl, Sheet, SkeletonCard, SkeletonList, Text, Toast } from '../src/shared/components/ui';
import { useSaveOnLeave } from '../src/shared/forms/useSaveOnLeave';
import { goBack } from '../src/shared/navigation/goBack';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { spacing, typeScale } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

type Known = { id: string; name: string; metric: string };
type Loaded = { library: Known[]; maxes: Map<string, EstablishedMax>; program: UserProgram | null; started: boolean };

/**
 * A program made from an author's method, step by step: each step has good defaults and any of them can be opened at
 * once; the last one shows the choices and what they give week by week. With `programId` it tunes a program made this
 * way; without, it creates one, and what was chosen is kept until it is created.
 */
export default function ProgramMethodScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const params = useLocalSearchParams<{ method?: string; programId?: string; step?: string }>();
  const [step, setStep] = useState(() => Math.max(0, Number(params.step) || 0));
  /** Another set of values took the place of the ones on screen: the settings start afresh. */
  const [round, setRound] = useState(0);
  const [resumed, setResumed] = useState(false);
  const [undo, setUndo] = useState<{ settings: unknown; step: number } | null>(null);
  const scroll = useRef<{ scrollTo: (options: { y: number; animated?: boolean }) => void } | null>(null);
  /** Maxes typed here and not stored yet; null removes one. */
  const [entered, setEntered] = useState<ReadonlyMap<string, MaxEntry | null>>(new Map());
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [settings, setSettings] = useState<unknown>(undefined);
  const [snapshot, setSnapshot] = useState('');
  const [week, setWeek] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Saving would write over workouts changed by hand: asks first, and remembers where the person was going.
  const [asking, setAsking] = useState<{ resume: (() => void) | null } | null>(null);

  const opened = useRef(false);
  const created = useRef(false);

  const program = loaded?.program ?? null;
  const method = params.programId ? findMethod(program?.recipe?.method) : findMethod(params.method) ?? programMethods[0];
  const lang = program?.recipe?.lang ?? (i18n.language.startsWith('it') ? 'it' : 'en');

  useFocusEffect(useCallback(() => {
    let mounted = true;
    void Promise.all([listExercises(), listMaxes(), params.programId ? getUserProgram(params.programId) : null, params.programId ? listRecentWorkoutNames() : [], params.programId ? null : readDraft((findMethod(params.method) ?? programMethods[0]).id)]).then(([library, maxes, found, done, kept]) => {
      if (!mounted) return;
      const names = new Set(done);
      setLoaded({ library, maxes, program: found, started: Boolean(found?.sessions.some((session) => names.has(programSessionWorkoutName(found, session)))) });
      const using = params.programId ? findMethod(found?.recipe?.method) : findMethod(params.method) ?? programMethods[0];
      if (!using) return;
      const first = openSettings(using, found?.recipe?.settings ?? kept?.settings ?? null, found?.recipe?.lang ?? 'en', library);
      if (kept && !opened.current) { setResumed(true); if (params.step === undefined) setStep(kept.step); }
      opened.current = true;
      setSettings((current: unknown) => current ?? first);
      setSnapshot((current) => current || JSON.stringify(first));
    }).catch(() => { if (mounted) setError(t('generator.saveError')); });
    return () => { mounted = false; };
  }, [params.programId, params.method, params.step, t]));

  // A program not created yet: what was chosen is stored a moment after the last change, and at once on the way out.
  const keep = useRef<MethodDraft | null | undefined>(undefined);
  const flushDraft = useCallback(() => {
    if (keep.current === undefined) return;
    const draft = keep.current;
    keep.current = undefined;
    void writeDraft(draft).catch(() => undefined);
  }, []);
  const unsaved = settings !== undefined && JSON.stringify(settings) !== snapshot;
  useEffect(() => {
    if (params.programId || !method || created.current || (!unsaved && !resumed)) return;
    keep.current = { method: method.id, settings, step };
    const timer = setTimeout(flushDraft, 500);
    return () => clearTimeout(timer);
  }, [params.programId, method, settings, step, unsaved, resumed, flushDraft]);

  // Typed maxes are stored together, not at every tap: leaving the step, the page or the app.
  const pending = useRef(entered);
  useEffect(() => { pending.current = entered; }, [entered]);
  const flushMaxes = useCallback(async () => {
    const changes = pending.current;
    if (changes.size === 0) return;
    pending.current = new Map();
    try {
      const before = await listMaxes();
      await saveMaxes(new Map([...changes].filter(([reference, next]) => {
        const old = before.get(reference);
        return next ? next.value !== old?.value || next.loadKg !== (old.loadKg ?? null) : old !== undefined;
      })));
      const maxes = await listMaxes();
      setLoaded((current) => current && { ...current, maxes });
      setEntered((current) => new Map([...current].filter(([reference, next]) => changes.get(reference) !== next)));
    } catch {
      setError(t('generator.maxesError'));
    }
  }, [t]);
  useFocusEffect(useCallback(() => () => { flushDraft(); void flushMaxes(); }, [flushDraft, flushMaxes]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') { flushDraft(); void flushMaxes(); } });
    return () => subscription.remove();
  }, [flushDraft, flushMaxes]);
  const maxes = useMemo(() => {
    const all = new Map<string, EstablishedMax>(loaded?.maxes);
    for (const [reference, next] of entered) if (next) all.set(reference, { ...next, at: new Date().toISOString() }); else all.delete(reference);
    return all;
  }, [loaded, entered]);

  const steps = method ? methodPanels[method.id].steps : [];
  const at = Math.min(step, steps.length);
  const goTo = useCallback((next: number) => {
    setStep(next);
    void flushMaxes();
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [flushMaxes]);
  // While creating, back goes to the step before, as the arrow does.
  const canStepBack = !params.programId && at > 0;
  useFocusEffect(useCallback(() => {
    if (!canStepBack) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goTo(at - 1); return true; });
    return () => subscription.remove();
  }, [canStepBack, at, goTo]));

  const names = useMemo(() => new Map(loaded?.library.map((exercise) => [exercise.id, exercise])), [loaded]);
  // Typing in a note must not wait for the whole program to be worked out again.
  const shownSettings = useDeferredValue(settings);
  const draft = useMemo(() => {
    if (!loaded || !method || shownSettings === undefined) return null;
    try {
      const made = draftProgram(method, shownSettings, lang, loaded.library);
      return made ? { made, brings: newMovements(method, shownSettings, lang, loaded.library), problem: null } : { made: null, brings: null, problem: 'empty' as const };
    } catch {
      return { made: null, brings: null, problem: 'missing' as const };
    }
  }, [loaded, method, shownSettings, lang]);

  const dirty = unsaved;
  const write = async (): Promise<boolean> => {
    if (!method || !params.programId || draft?.problem) return false;
    try {
      if (!(await tuneProgram(params.programId, method, settings))) throw new Error('Program not found');
      setSnapshot(JSON.stringify(settings));
      return true;
    } catch {
      setError(t('generator.saveError'));
      return false;
    }
  };
  const byHand = Boolean(program && method && loaded && editedByHand(program, method, loaded.library));
  const { allowLeave } = useSaveOnLeave({
    dirty: dirty && Boolean(params.programId),
    save: async () => (byHand ? false : write()),
    onInvalid: (resume) => { if (draft?.problem) resume(); else setAsking({ resume }); },
  });

  if (loaded && !method) {
    return (
      <Screen>
        <PageHeading title={t('generator.notFound')} />
        <ActionButton label={t('userProgram.allPrograms')} onPress={() => router.replace('/programs')} />
      </Screen>
    );
  }
  if (!loaded || !method || settings === undefined) return <Screen>{error ? <PageHeading title={error} /> : <><SkeletonCard lines={3} /><SkeletonList rows={4} /></>}</Screen>;

  const create = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await flushMaxes();
      const made = await createFromMethod(method, settings, lang);
      created.current = true;
      keep.current = null;
      flushDraft();
      router.replace({ pathname: '/program/user/[id]', params: { id: made.id } });
    } catch {
      setError(t('generator.saveError'));
      setSaving(false);
    }
  };
  const leave = () => { allowLeave(); goBack({ pathname: '/program/user/[id]', params: { id: params.programId! } }); };
  const finish = async (confirmed = false) => {
    if (saving) return;
    if (dirty && byHand && !confirmed) { setAsking({ resume: null }); return; }
    setSaving(true);
    await flushMaxes();
    const ok = !dirty || await write();
    setSaving(false);
    if (ok) leave();
  };

  const { Panel, Summary } = methodPanels[method.id];
  const { minutes, perWeek, weeks } = method.size(settings);
  const made = draft?.made ?? null;
  const groups = made?.groups ?? [];
  const shown = groups[Math.min(week, groups.length - 1)];
  const nameOf = (id: string) => names.get(id)?.name ?? draft?.brings?.get(id)?.name ?? t('userProgram.exerciseMissing');
  const metricOf = (id: string) => names.get(id)?.metric ?? draft?.brings?.get(id)?.metric;
  const context = { maxes, metricOf };
  const problem = draft?.problem ?? null;
  const onPreview = at === steps.length;
  const stepNames = [...steps, 'preview'].map((id) => t(`generator.steps.${id}.name`));
  const stepId = onPreview ? 'preview' : steps[at];
  const startOver = () => {
    setUndo({ settings, step: at });
    setRound((value) => value + 1);
    setSettings(method.parse(null));
    setSnapshot(JSON.stringify(method.parse(null)));
    setResumed(false);
    keep.current = null;
    flushDraft();
    goTo(0);
  };
  const next = <FooterAction key="next" secondary={Boolean(params.programId)} label={t('generator.next')} onPress={() => goTo(at + 1)} />;
  const previous = <FooterAction key="previous" secondary label={t('generator.previous')} onPress={() => goTo(at - 1)} />;

  return (
    <Screen
      scrollRef={scroll}
      footer={params.programId
        ? <>{onPreview ? previous : next}<FooterAction icon="checkmark" label={t(dirty ? 'generator.save' : 'generator.saved')} disabled={saving || problem !== null} onPress={() => void finish()} /></>
        : <>{at > 0 ? previous : null}{onPreview ? <FooterAction icon="add" label={t(saving ? 'generator.creating' : 'generator.create')} disabled={saving || problem !== null} onPress={() => void create()} /> : next}</>}
      overlay={<Toast message={undo ? t('generator.startedOver') : null} actionLabel={t('userProgram.undo')} onAction={() => { if (undo) { setSettings(undo.settings); setRound((value) => value + 1); setResumed(true); goTo(undo.step); } setUndo(null); }} onHide={() => setUndo(null)} bottomOffset={72} />}
    >
      <PageHeading
        title={t(`generator.steps.${stepId}.title`)}
        subtitle={t('generator.stepOf', { number: at + 1, total: stepNames.length, name: program?.name ?? method.name[lang] })}
        onBack={canStepBack ? () => goTo(at - 1) : undefined}
        action={<HelpTopicButton title={method.name[lang]} sections={method.help.map((item) => ({ label: item.label[lang], body: item.body[lang] }))} />}
      />
      <StepBar steps={stepNames} current={at} onSelect={goTo} />
      <Text style={[styles.facts, { color: palette.accentStrong }]}>{t('generator.facts', { weeks, perWeek, minutes })}</Text>
      {error || problem ? <Text accessibilityRole="alert" style={[styles.error, { color: palette.warning }]}>{error ?? t(`generator.${problem!}`)}</Text> : null}
      {resumed && !params.programId ? (
        <View style={styles.resumed}><Label style={styles.resumedText}>{t('generator.resumed')}</Label><ActionButton compact variant="ghost" label={t('generator.startOver')} onPress={startOver} /></View>
      ) : at === 0 && !params.programId ? <Label>{t('generator.intro')}</Label> : null}

      {onPreview ? null : <Panel key={round} step={steps[at]} settings={settings} onChange={setSettings} lang={lang} library={names} maxes={maxes} onMax={(reference: string, entry: MaxEntry | null) => setEntered((current) => new Map(current).set(reference, entry))} started={loaded.started} />}

      {onPreview ? <Summary settings={settings} maxes={maxes} onOpen={goTo} /> : null}
      {onPreview && made && shown ? (
        <>
          <SectionTitle title={t('generator.preview')} />
          <SegmentedControl value={shown.id} onChange={(id) => setWeek(groups.findIndex((group) => group.id === id))} options={groups.map((group, index) => ({ value: group.id, label: t('generator.week', { number: index + 1 }) }))} />
          <Label>{shown.name}</Label>
          {sessionsInGroup(made, shown.id).map((session) => (
            <Card key={session.name} style={styles.workout}>
              <Text style={[styles.workoutName, { color: palette.text }]}>{session.name}</Text>
              {(resolveSession(made, session, context, null)).exercises.map((exercise, index) => {
                const planned = session.exercises[index];
                // Without a max yet, how the sets are sized says more than "max test".
                const line = maxes.has(exercise.exerciseId) ? exercise : planned;
                return (
                  <View key={exercise.id} style={styles.line}>
                    <Text style={[styles.exercise, { color: palette.text }]}>{nameOf(exercise.exerciseId)}</Text>
                    <Text style={[styles.detail, { color: palette.textMuted }]}>{describePrescription(line, metricOf(exercise.exerciseId), t)}</Text>
                  </View>
                );
              })}
            </Card>
          ))}
        </>
      ) : null}
      {onPreview ? <Label>{t('guided.credit')}</Label> : null}

      <Sheet visible={asking !== null} onClose={() => setAsking(null)} title={t('generator.editedTitle')} body={t('generator.editedBody')}>
        <ActionButton label={t('generator.overwrite')} onPress={() => {
          const resume = asking?.resume ?? null;
          setAsking(null);
          if (resume) void write().then((ok) => { if (ok) { allowLeave(); resume(); } });
          else void finish(true);
        }} />
        {asking?.resume ? <ActionButton secondary label={t('generator.leave')} onPress={() => { const { resume } = asking; setAsking(null); allowLeave(); resume?.(); }} /> : null}
        <ActionButton variant="ghost" label={t('common.cancel')} onPress={() => setAsking(null)} />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  resumed: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  resumedText: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  facts: { fontFamily: fonts.monoSemibold, fontSize: 13, lineHeight: 18 },
  error: { fontFamily: fonts.medium, ...typeScale.label },
  workout: { gap: spacing.sm },
  workoutName: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, textTransform: 'uppercase' },
  line: { gap: 2 },
  exercise: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  detail: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
});
