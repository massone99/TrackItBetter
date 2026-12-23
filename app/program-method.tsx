import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { resolveSession } from '../src/domain/programCycle';
import { sessionsInGroup } from '../src/domain/programStructure';
import type { EstablishedMax } from '../src/domain/maxSizing';
import { programSessionWorkoutName, type UserProgram } from '../src/domain/userProgram';
import { listExercises } from '../src/features/exercises/repository';
import { describePrescription } from '../src/features/programs/describe';
import { listMaxes, saveMaxes } from '../src/features/programs/maxes';
import { findMethod, programMethods } from '../src/features/programs/methods';
import { methodPanels } from '../src/features/programs/methods/panels';
import { createFromMethod, draftProgram, editedByHand, newMovements, openSettings, tuneProgram } from '../src/features/programs/methods/save';
import { getUserProgram } from '../src/features/programs/userPrograms';
import { listRecentWorkoutNames } from '../src/features/session/repository';
import type { MaxChanges } from '../src/features/programs/methods/CalibrateSheet';
import { HelpTopicButton } from '../src/shared/components/Help';
import { ActionButton, Card, FooterAction, Label, PageHeading, Screen, SectionTitle, SegmentedControl, Sheet, SkeletonCard, SkeletonList, Text } from '../src/shared/components/ui';
import { useSaveOnLeave } from '../src/shared/forms/useSaveOnLeave';
import { goBack } from '../src/shared/navigation/goBack';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { spacing, typeScale } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

type Known = { id: string; name: string; metric: string };
type Loaded = { library: Known[]; maxes: Map<string, EstablishedMax>; program: UserProgram | null; started: boolean };

/**
 * A program made from an author's method: a few settings with good defaults, and what they give week by week.
 * With `programId` it tunes a program made this way; without, it creates one.
 */
export default function ProgramMethodScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const params = useLocalSearchParams<{ method?: string; programId?: string }>();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [settings, setSettings] = useState<unknown>(undefined);
  const [snapshot, setSnapshot] = useState('');
  const [week, setWeek] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Saving would write over workouts changed by hand: asks first, and remembers where the person was going.
  const [asking, setAsking] = useState<{ resume: (() => void) | null } | null>(null);

  const program = loaded?.program ?? null;
  const method = params.programId ? findMethod(program?.recipe?.method) : findMethod(params.method) ?? programMethods[0];
  const lang = program?.recipe?.lang ?? (i18n.language.startsWith('it') ? 'it' : 'en');

  useFocusEffect(useCallback(() => {
    let mounted = true;
    void Promise.all([listExercises(), listMaxes(), params.programId ? getUserProgram(params.programId) : null, params.programId ? listRecentWorkoutNames() : []]).then(([library, maxes, found, done]) => {
      if (!mounted) return;
      const names = new Set(done);
      setLoaded({ library, maxes, program: found, started: Boolean(found?.sessions.some((session) => names.has(programSessionWorkoutName(found, session)))) });
      const using = params.programId ? findMethod(found?.recipe?.method) : findMethod(params.method) ?? programMethods[0];
      if (!using) return;
      const first = openSettings(using, found?.recipe?.settings ?? null, found?.recipe?.lang ?? 'en', library);
      setSettings((current: unknown) => current ?? first);
      setSnapshot((current) => current || JSON.stringify(first));
    }).catch(() => { if (mounted) setError(t('generator.saveError')); });
    return () => { mounted = false; };
  }, [params.programId, params.method, t]));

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

  const dirty = settings !== undefined && JSON.stringify(settings) !== snapshot;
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
      const made = await createFromMethod(method, settings, lang);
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
    const ok = !dirty || await write();
    setSaving(false);
    if (ok) leave();
  };

  const enterMaxes = (changes: MaxChanges) => {
    void saveMaxes(changes).then(listMaxes).then((maxes) => setLoaded((current) => current && { ...current, maxes })).catch(() => setError(t('generator.maxesError')));
  };
  const Panel = methodPanels[method.id];
  const { minutes, perWeek, weeks } = method.size(settings);
  const made = draft?.made ?? null;
  const groups = made?.groups ?? [];
  const shown = groups[Math.min(week, groups.length - 1)];
  const nameOf = (id: string) => names.get(id)?.name ?? draft?.brings?.get(id)?.name ?? t('userProgram.exerciseMissing');
  const metricOf = (id: string) => names.get(id)?.metric ?? draft?.brings?.get(id)?.metric;
  const context = { maxes: loaded.maxes, metricOf };
  const problem = draft?.problem ?? null;

  return (
    <Screen
      footer={params.programId
        ? <FooterAction icon="checkmark" label={t(dirty ? 'generator.save' : 'generator.saved')} disabled={saving || problem !== null} onPress={() => void finish()} />
        : <FooterAction icon="add" label={t(saving ? 'generator.creating' : 'generator.create')} disabled={saving || problem !== null} onPress={() => void create()} />}
    >
      <PageHeading
        title={program?.name ?? method.name[lang]}
        subtitle={method.summary[lang]}
        action={<HelpTopicButton title={method.name[lang]} sections={method.help.map((item) => ({ label: item.label[lang], body: item.body[lang] }))} />}
      />
      <Text style={[styles.facts, { color: palette.accentStrong }]}>{t('generator.facts', { weeks, perWeek, minutes })}</Text>
      {error || problem ? <Text accessibilityRole="alert" style={[styles.error, { color: palette.warning }]}>{error ?? t(`generator.${problem!}`)}</Text> : null}

      <Panel settings={settings} onChange={setSettings} lang={lang} library={names} maxes={loaded.maxes} onMaxes={enterMaxes} started={loaded.started} />

      {made && shown ? (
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
                const line = loaded.maxes.has(exercise.exerciseId) ? exercise : planned;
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
      <Label>{t('guided.credit')}</Label>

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
  facts: { fontFamily: fonts.monoSemibold, fontSize: 13, lineHeight: 18 },
  error: { fontFamily: fonts.medium, ...typeScale.label },
  workout: { gap: spacing.sm },
  workoutName: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, textTransform: 'uppercase' },
  line: { gap: 2 },
  exercise: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  detail: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
});
