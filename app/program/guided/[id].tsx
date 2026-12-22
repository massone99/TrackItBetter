import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { UserProgram } from '../../../src/domain/userProgram';
import { applyImport, planImport, toProgram } from '../../../src/features/data/importJson';
import { listExercises } from '../../../src/features/exercises/repository';
import { weekText } from '../../../src/features/programs/cycle/weekText';
import { describePrescription } from '../../../src/features/programs/describe';
import { findGuidedProgram, METHOD_AUTHOR } from '../../../src/features/programs/guided';
import { listUserPrograms } from '../../../src/features/programs/userPrograms';
import { Paged } from '../../../src/shared/components/paging';
import { ActionButton, Body, Card, FooterAction, Label, PageHeading, Screen, SectionTitle, Text } from '../../../src/shared/components/ui';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { radii, spacing, typeScale } from '../../../src/shared/theme/tokens';
import { fonts } from '../../../src/shared/theme/typography';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';

type Known = { id: string; name: string; metric: string };

/** A ready-made program that works from the person's max: who it is for, how it runs, its weeks and workouts. */
export default function GuidedProgramScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const lang = i18n.language.startsWith('it') ? 'it' : 'en';
  const guide = findGuidedProgram(id);
  const [library, setLibrary] = useState<Known[]>([]);
  const [mine, setMine] = useState<UserProgram | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const file = useMemo(() => guide?.file(lang), [guide, lang]);
  const name = file?.programs?.[0].name;
  useFocusEffect(useCallback(() => {
    let mounted = true;
    void Promise.all([listExercises(), listUserPrograms()]).then(([exercises, programs]) => {
      if (!mounted) return;
      setLibrary(exercises);
      setMine(programs.find((program) => program.name === name && program.author === METHOD_AUTHOR) ?? null);
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [name]));

  // The program as it will be saved, with the file's own names standing in for exercises not in the library yet.
  const preview = useMemo(() => {
    if (!file || library.length === 0) return null;
    const plan = planImport(JSON.stringify(file), library);
    const names = new Map<string, Known>([...library, ...(plan.file.exercises ?? []).map((item) => ({ id: item.key, name: item.name, metric: item.metric }))].map((item) => [item.id, item]));
    return { program: toProgram(plan.file.programs[0], (reference) => reference), names };
  }, [file, library]);

  if (!guide || !file) {
    return (
      <Screen>
        <PageHeading title={t('guided.notFound')} />
        <ActionButton label={t('guided.allPrograms')} onPress={() => router.replace('/programs')} />
      </Screen>
    );
  }

  const open = (programId: string) => router.replace({ pathname: '/program/user/[id]', params: { id: programId } });
  const add = async () => {
    if (adding) return;
    setAdding(true);
    setError(null);
    try {
      const result = await applyImport(planImport(JSON.stringify(file), await listExercises()));
      open(result.programIds![0]);
    } catch {
      setError(t('guided.addError'));
      setAdding(false);
    }
  };

  const cycle = preview?.program.cycle ?? null;
  return (
    <Screen
      footer={mine ? (
        <>
          <FooterAction icon="arrow-forward" label={t('guided.open')} onPress={() => open(mine.id)} />
          <FooterAction secondary icon="add" label={t('guided.addAgain')} disabled={adding} onPress={() => void add()} />
        </>
      ) : <FooterAction icon="add" label={adding ? t('guided.adding') : t('guided.add')} disabled={adding} onPress={() => void add()} />}
    >
      <PageHeading title={guide.name[lang]} subtitle={guide.summary[lang]} />
      {error ? <Text style={[styles.error, { color: palette.warning }]}>{error}</Text> : null}
      <Card style={styles.card}>
        <View style={styles.fact}><Label>{t('guided.forWhom')}</Label><Text style={[styles.factText, { color: palette.text }]}>{guide.level[lang]}</Text></View>
        <View style={styles.fact}><Label>{t('guided.rhythm')}</Label><Text style={[styles.factText, { color: palette.text }]}>{guide.rhythm[lang]}</Text></View>
      </Card>

      <SectionTitle title={t('guided.how')} />
      <View style={styles.steps}>
        {guide.how.map((step, index) => (
          <View key={index} style={styles.step}>
            <Text style={[styles.stepNumber, { color: palette.accentStrong }]}>{index + 1}</Text>
            <Body style={styles.stepText}>{step[lang]}</Body>
          </View>
        ))}
      </View>

      {cycle ? (
        <>
          <SectionTitle title={t('guided.weeks')} />
          <Card style={styles.rows}>
            {cycle.weeks.map((week, index) => (
              <View key={index} style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border }]}>
                <Text style={[styles.rowTitle, { color: palette.text }]}>{[t('cycle.weekNumber', { week: index + 1 }), week.kind === 'train' ? null : t(`cycle.kind.${week.kind}`)].filter(Boolean).join(' · ')}</Text>
                <Text style={[styles.rowLine, { color: palette.textMuted }]}>{weekText(cycle, index, t, true)}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle title={t('guided.workouts')} />
      {preview ? (
        <Paged items={preview.program.sessions} pageSize={5} resetKey={guide.id}>
          {(shown) => shown.map((session) => (
            <Card key={session.id} style={[styles.workout, { borderRadius: radii.surface }]}>
              <Text style={[styles.workoutName, { color: palette.text }]}>{session.name}</Text>
              {session.exercises.map((exercise) => {
                const known = preview.names.get(exercise.exerciseId);
                return (
                  <View key={exercise.id} style={styles.line}>
                    <Text style={[styles.rowTitle, { color: palette.text }]}>{known?.name ?? exercise.exerciseId}</Text>
                    <Text style={[styles.rowLine, { color: palette.textMuted }]}>{describePrescription(exercise, known?.metric, t)}</Text>
                  </View>
                );
              })}
            </Card>
          ))}
        </Paged>
      ) : null}
      <Label>{t('guided.credit')}</Label>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  card: { gap: spacing.md },
  fact: { gap: 2 },
  factText: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  steps: { gap: spacing.md },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  stepNumber: { fontFamily: fonts.display, fontSize: 22, lineHeight: 24, minWidth: 16 },
  stepText: { flex: 1 },
  rows: { gap: 0, paddingVertical: spacing.xs },
  row: { gap: 2, paddingVertical: spacing.sm },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  rowLine: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
  workout: { gap: spacing.sm },
  workoutName: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, textTransform: 'uppercase' },
  line: { gap: 2 },
  error: { fontFamily: fonts.medium, ...typeScale.label },
});
