import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, AppState, BackHandler, StyleSheet, View } from 'react-native';
import { resolveSession } from '../src/domain/programCycle';
import { sessionsInGroup } from '../src/domain/programStructure';
import type { EstablishedMax } from '../src/domain/maxSizing';
import { programSessionWorkoutName, type UserProgram } from '../src/domain/userProgram';
import { listExercises } from '../src/features/exercises/repository';
import { describePrescription } from '../src/features/programs/describe';
import { listMaxes } from '../src/features/programs/maxes';
import { findMethod, programMethods } from '../src/features/programs/methods';
import { readDraft, writeDraft, type MethodDraft } from '../src/features/programs/methods/drafts';
import { trailAfter } from '../src/features/programs/methods/trail';
import { StepBar } from '../src/features/programs/methods/StepBar';
import { methodPanels } from '../src/features/programs/methods/panels';
import { createFromMethod, draftProgram, newMovements, openSettings, tuneProgram, writesOver } from '../src/features/programs/methods/save';
import { withStoredRetest } from '../src/features/retests/methodRetest';
import { requestRetestPermission } from '../src/features/retests/notifications';
import { getUserProgram } from '../src/features/programs/userPrograms';
import { listRecentWorkoutNames } from '../src/features/session/repository';
import { useMaxEntries } from '../src/features/programs/methods/useMaxEntries';
import { HelpTopicButton } from '../src/shared/components/Help';
import { ActionButton, Card, FooterAction, Label, PageHeading, Screen, SectionTitle, SegmentedControl, Sheet, SkeletonCard, SkeletonList, Text, Toast } from '../src/shared/components/ui';
import { settleTyping } from '../src/shared/forms/settleTyping';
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
  const { palette, largeText } = useTheme();
  const params = useLocalSearchParams<{ method?: string; programId?: string; step?: string }>();
  const [step, setStep] = useState(() => Math.max(0, Number(params.step) || 0));
  /** Another set of values took the place of the ones on screen: the settings start afresh. */
  const [round, setRound] = useState(0);
  /** There was a program left unfinished; `notice` says so until something is done with it. */
  const [resumed, setResumed] = useState(false);
  const [notice, setNotice] = useState(false);
  /** Steps seen before this one, for the system's back button. */
  const [trail, setTrail] = useState<readonly number[]>([]);
  const [undo, setUndo] = useState<{ settings: unknown; step: number } | null>(null);
  const scroll = useRef<{ scrollTo: (options: { y: number; animated?: boolean }) => void } | null>(null);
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
  const recipe = program?.recipe ?? undefined;
  const lang = program?.recipe?.lang ?? (i18n.language.startsWith('it') ? 'it' : 'en');

  useFocusEffect(useCallback(() => {
    let mounted = true;
    void Promise.all([listExercises(), listMaxes(), params.programId ? getUserProgram(params.programId) : null, params.programId ? listRecentWorkoutNames() : [], params.programId ? null : readDraft((findMethod(params.method) ?? programMethods[0]).id)]).then(async ([library, maxes, found, done, kept]) => {
      const own = findMethod(found?.recipe?.method);
      const current = own && found?.recipe ? await withStoredRetest(own, own.parse(found.recipe.settings)) : null;
      if (!mounted) return;
      const names = new Set(done);
      const started = Boolean(found?.sessions.some((session) => names.has(programSessionWorkoutName(found, session))));
      setLoaded({ library, maxes, program: found, started });
      const using = params.programId ? findMethod(found?.recipe?.method) : findMethod(params.method) ?? programMethods[0];
      if (!using) return;
      const stored = openSettings(using, current ?? kept?.settings ?? null, found?.recipe?.lang ?? 'en', library);
      const first: unknown = started ? stored : using.untrained(stored);
      if (kept && !opened.current) { setResumed(true); setNotice(true); if (params.step === undefined) setStep(kept.step); }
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
  const hasDraft = useRef(false);
  useEffect(() => {
    if (params.programId || !method || settings === undefined || created.current) return;
    if (!unsaved && !resumed && step === 0) {
      // Back to the values it started from: nothing to come back to.
      if (hasDraft.current) { hasDraft.current = false; keep.current = null; flushDraft(); }
      return;
    }
    hasDraft.current = true;
    keep.current = { method: method.id, settings, step };
    const timer = setTimeout(flushDraft, 500);
    return () => clearTimeout(timer);
  }, [params.programId, method, settings, step, unsaved, resumed, flushDraft]);

  const { maxes, enter: enterMax, flush: flushMaxes, failed: maxesFailed, waiting: maxesWaiting } = useMaxEntries(loaded?.maxes, (stored) => setLoaded((current) => current && { ...current, maxes: stored }));
  useFocusEffect(useCallback(() => () => { flushDraft(); void flushMaxes(); }, [flushDraft, flushMaxes]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') { flushDraft(); void flushMaxes(); } });
    return () => subscription.remove();
  }, [flushDraft, flushMaxes]);
  const steps = method ? methodPanels[method.id].steps : [];
  const at = Math.min(step, steps.length);
  const stepIds = [...steps, 'preview'];
  const show = (next: number) => {
    setStep(next);
    setError(null);
    setNotice(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
    AccessibilityInfo.announceForAccessibility(t(`generator.steps.${stepIds[next]}.title`));
  };
  const goTo = (next: number, detour = false) => {
    if (next === at) return;
    setTrail((before) => trailAfter(before, at, next, detour));
    show(next);
  };
  // After the step is gone, so a number still being typed in it counts.
  useEffect(() => { void flushMaxes(); }, [at, flushMaxes]);
  // The system's back button goes back through the steps seen; the arrow leaves, and what was chosen is kept.
  const stepBack = useRef<() => boolean>(() => false);
  useEffect(() => {
    stepBack.current = () => {
      if (trail.length === 0) return false;
      setTrail(trail.slice(0, -1));
      show(trail[trail.length - 1]);
      return true;
    };
  });
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => stepBack.current());
    return () => subscription.remove();
  }, []));

  const names = useMemo(() => new Map(loaded?.library.map((exercise) => [exercise.id, exercise])), [loaded]);
  // Typing in a note must not wait for the whole program to be worked out again.
  const shownSettings = useDeferredValue(settings);
  const draft = useMemo(() => {
    if (!loaded || !method || shownSettings === undefined) return null;
    try {
      const made = draftProgram(method, shownSettings, lang, loaded.library, recipe);
      return made ? { made, brings: newMovements(method, shownSettings, lang, loaded.library), problem: null } : { made: null, brings: null, problem: 'empty' as const };
    } catch {
      return { made: null, brings: null, problem: 'missing' as const };
    }
  }, [loaded, method, shownSettings, lang, recipe]);

  const dirty = unsaved;
  // What a button saves is what is there once a number being typed is in, not what was there when it was pressed.
  const latest = useRef({ settings, dirty });
  useEffect(() => { latest.current = { settings, dirty }; });
  const write = async (): Promise<boolean> => {
    const { settings: chosen } = latest.current;
    if (!method || !params.programId || draft?.problem) return false;
    try {
      if (!(await tuneProgram(params.programId, method, chosen))) throw new Error('Program not found');
      const weeks = method.retest?.read(chosen).weeks;
      if (weeks && weeks !== method.retest?.read(JSON.parse(snapshot)).weeks) await requestRetestPermission().catch(() => undefined);
      setSnapshot(JSON.stringify(chosen));
      return true;
    } catch {
      setError(t('generator.saveError'));
      return false;
    }
  };
  const overwrites = () => Boolean(program && method && loaded && writesOver(program, method, latest.current.settings, loaded.library));
  const { allowLeave } = useSaveOnLeave({
    dirty: dirty && Boolean(params.programId),
    save: async () => (overwrites() ? false : write()),
    onInvalid: (resume) => { if (draft?.problem) resume(); else setAsking({ resume }); },
  });

  const suggested = useMemo(() => (loaded && method ? openSettings(method, null, lang, loaded.library) : null), [loaded, method, lang]);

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
      await settleTyping();
      if (!(await flushMaxes())) { setSaving(false); return; }
      const made = await createFromMethod(method, latest.current.settings, lang);
      created.current = true;
      keep.current = null;
      flushDraft();
      // The max test it plans comes with a notification; without the permission the task on Today is enough.
      if (method.retest?.read(latest.current.settings).weeks) await requestRetestPermission().catch(() => undefined);
      router.replace({ pathname: '/program/user/[id]', params: { id: made.id } });
    } catch {
      setError(t('generator.saveError'));
      setSaving(false);
    }
  };
  const leave = () => { allowLeave(); goBack({ pathname: '/program/user/[id]', params: { id: params.programId! } }); };
  const finish = async (confirmed = false) => {
    if (saving) return;
    setSaving(true);
    await settleTyping();
    if (!(await flushMaxes())) { setSaving(false); return; }
    if (latest.current.dirty && !confirmed && overwrites()) { setSaving(false); setAsking({ resume: null }); return; }
    const ok = !latest.current.dirty || await write();
    setSaving(false);
    if (ok) leave();
  };

  const { Panel, Summary, sizing } = methodPanels[method.id];
  const { minutes, perWeek, weeks } = method.size(settings);
  const made = draft?.made ?? null;
  const groups = made?.groups ?? [];
  const shown = groups[Math.min(week, groups.length - 1)];
  const nameOf = (id: string) => names.get(id)?.name ?? draft?.brings?.get(id)?.name ?? t('userProgram.exerciseMissing');
  const metricOf = (id: string) => names.get(id)?.metric ?? draft?.brings?.get(id)?.metric;
  const context = { maxes, metricOf };
  const problem = draft?.problem ?? null;
  const onPreview = at === steps.length;
  const stepNames = stepIds.map((id) => t(`generator.steps.${id}.name`));
  const stepId = stepIds[at];
  const warning = maxesFailed ? t('generator.maxesError') : error ?? (problem ? t(`generator.${problem}`) : null);
  const startOver = () => {
    setUndo({ settings, step: at });
    setRound((value) => value + 1);
    setSettings(suggested);
    setSnapshot(JSON.stringify(suggested));
    setResumed(false);
    setTrail([]);
    keep.current = null;
    flushDraft();
    show(0);
  };
  const undoStartOver = () => {
    if (!undo) return;
    setSettings(undo.settings);
    setRound((value) => value + 1);
    setResumed(true);
    show(undo.step);
    setUndo(null);
  };
  const next = <FooterAction key="next" label={t('generator.next')} onPress={() => goTo(at + 1)} />;
  const previous = at > 0
    ? <FooterAction key="previous" secondary label={t('generator.previous')} onPress={() => goTo(at - 1)} />
    : <FooterAction key="skip" secondary label={t('generator.steps.preview.name')} onPress={() => goTo(steps.length)} />;

  return (
    <Screen
      scrollRef={scroll}
      footer={params.programId
        ? <FooterAction icon="checkmark" label={t(dirty || maxesWaiting ? 'generator.save' : 'generator.saved')} disabled={saving || problem !== null} onPress={() => void finish()} />
        : <>{previous}{onPreview ? <FooterAction label={t(saving ? 'generator.creating' : 'generator.create')} disabled={saving || problem !== null} onPress={() => void create()} /> : next}</>}
      overlay={<Toast message={undo ? t('generator.startedOver') : null} actionLabel={t('userProgram.undo')} onAction={undoStartOver} onHide={() => setUndo(null)} bottomOffset={72} />}
    >
      <PageHeading
        title={t(`generator.steps.${stepId}.title`)}
        subtitle={program?.name ?? (at === 0 ? method.summary[lang] : undefined)}
        action={<HelpTopicButton title={method.name[lang]} sections={method.help.map((item) => ({ label: item.label[lang], body: item.body[lang] }))} />}
      />
      <StepBar steps={stepNames} current={at} onSelect={(index) => goTo(index)} />
      {onPreview || (!largeText && sizing.includes(stepId)) ? <Text style={[styles.facts, { color: palette.accentStrong }]}>{t('generator.facts', { weeks, perWeek, minutes })}</Text> : null}
      {warning ? <Text accessibilityRole="alert" style={[styles.error, { color: palette.warning }]}>{warning}</Text> : null}
      {notice && !params.programId ? (
        <View style={styles.resumed}><Label style={styles.resumedText}>{t('generator.resumed')}</Label><ActionButton compact variant="ghost" label={t('generator.startOver')} onPress={startOver} /></View>
      ) : at === 0 && !params.programId ? <Label>{t('generator.intro')}</Label> : null}

      <Panel key={round} step={stepId} settings={settings} onChange={(changed: unknown) => { setSettings(changed); setNotice(false); }} lang={lang} library={names} maxes={maxes} onMax={enterMax} started={loaded.started} />

      {onPreview ? <Summary settings={settings} library={names} maxes={maxes} started={loaded.started} onOpen={(index) => goTo(index, true)} /> : null}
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
      {onPreview && !params.programId && !notice && JSON.stringify(settings) !== JSON.stringify(suggested) ? <ActionButton variant="ghost" label={t('generator.startOver')} onPress={startOver} /> : null}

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
