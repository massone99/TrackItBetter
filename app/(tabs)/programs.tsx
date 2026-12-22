import { LoadError } from '../../src/shared/components/LoadError';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { getActiveWorkout, listRecentWorkoutNames } from '../../src/features/session/repository';
import { useStartGuard } from '../../src/features/session/useStartGuard';
import { ProgramsView as MyPrograms } from '../../src/features/programs/list/ProgramsView';
import { startUserProgramSession } from '../../src/features/programs/startUserSession';
import { LibraryView } from '../../src/features/exercises/LibraryView';
import { programTemplates } from '../../src/features/programs/catalog';
import { type DueContext } from '../../src/features/programs/dueNow';
import { loadDueContext } from '../../src/features/programs/loadDue';
import { guidedPrograms } from '../../src/features/programs/guided';
import { programMethods } from '../../src/features/programs/methods';
import { listHiddenTemplates, setHiddenTemplates } from '../../src/features/programs/hiddenTemplates';
import { listProgramClusters, listUserPrograms, type UserProgram } from '../../src/features/programs/userPrograms';
import { ActionButton, EmptyState, IconButton, Label, ListGroup, ListRow, PageHeading, Screen, SegmentedControl, Sheet, SkeletonList, Text, Toast, tapFeedback } from '../../src/shared/components/ui';
import { Icon } from '../../src/shared/components/Icon';
import { SpringPress } from '../../src/shared/components/Motion';
import { useInk } from '../../src/shared/theme/ink';
import { radii, spacing } from '../../src/shared/theme/tokens';
import i18n from '../../src/shared/i18n';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';
import { pressable } from '../../src/shared/components/pressable';
import { Unfold } from '../../src/shared/components/Unfold';

type ProgramsView = 'programs' | 'exercises';

/** Distinct workouts of a template (a 3-day plan that repeats Workout A counts it once). */
function uniqueSessions(template: (typeof programTemplates)[number]): number {
  return new Set(template.sessions.map((session) => session.name.en)).size;
}

/** Training plans and the exercise library: everything used to prepare a session. */
export default function ProgramsTab() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const ink = useInk();
  const params = useLocalSearchParams<{ view?: string }>();
  // The view lives in the URL, so a link (e.g. back from an exercise) can open either one.
  const view: ProgramsView = params.view === 'exercises' ? 'exercises' : 'programs';
  const [mine, setMine] = useState<UserProgram[] | null>(null);
  const [due, setDue] = useState<DueContext | null>(null);
  const [savedClusters, setSavedClusters] = useState<string[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [recentNames, setRecentNames] = useState<string[]>([]);
  const [undo, setUndo] = useState<{ message: string; previous: string[] | null } | null>(null);
  const [active, setActive] = useState<{ id: string; name: string } | null>(null);
  const { block, sheet } = useStartGuard();
  const [starting, setStarting] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const go = (action: () => void) => { setCreateOpen(false); action(); };
  const hideUndo = useCallback(() => setUndo(null), []);
  const language = i18n.language.startsWith('it') ? 'it' : 'en';

  const load = useCallback(async () => {
    try {
      const [programs, clusters, hiddenIds, names, activeWorkout] = await Promise.all([
        listUserPrograms(),
        typeof listProgramClusters === 'function' ? listProgramClusters() : Promise.resolve([]),
        listHiddenTemplates(),
        listRecentWorkoutNames(),
        getActiveWorkout(),
      ]);
      setMine(programs);
      setSavedClusters(clusters);
      setActive(activeWorkout ? { id: activeWorkout.id, name: activeWorkout.name } : null);
      setRecentNames(names);
      setHidden(hiddenIds);
      setLoadFailed(false);
      void loadDueContext(programs).then(setDue).catch(() => undefined);
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const updateHidden = (next: string[], message?: string) => {
    if (message) setUndo({ message, previous: hidden });
    setHidden(next);
    void setHiddenTemplates(next);
  };

  // `force` skips the check of the open workout once the user has discarded it (`active` is only reloaded later).
  const startHero = async (program: UserProgram, sessionId: string, force = false) => {
    if (starting) return;
    if (active && !force) { block(active, () => void startHero(program, sessionId, true)); return; }
    const session = program.sessions.find((item) => item.id === sessionId);
    if (!session) return;
    setStarting(true);
    try {
      const workoutId = await startUserProgramSession(program, session);
      router.push({ pathname: '/workout/[id]', params: { id: workoutId } });
    } catch (reason) {
      setUndo({ message: `${t('programBuilder.startError')} (${reason instanceof Error ? reason.message : String(reason)})`, previous: null });
    } finally {
      setStarting(false);
    }
  };

  const templates = programTemplates.filter((template) => !hidden.includes(template.id));
  const hiddenCount = programTemplates.length - templates.length;

  return (
    <Screen
      overlay={(
        <Toast
          message={undo?.message ?? null}
          actionLabel={undo?.previous ? t('userProgram.undo') : undefined}
          onAction={() => { if (undo?.previous) updateHidden(undo.previous); }}
          onHide={hideUndo}
        />
      )}
    >
      <PageHeading
        title={t('programsTab.title')}
        subtitle={view === 'programs' ? undefined : t('library.subtitle')}
        action={<IconButton icon="add" tone="accent" label={t('simple.createTitle')} onPress={() => setCreateOpen(true)} />}
      />
      <SegmentedControl<ProgramsView>
        value={view}
        onChange={(next) => router.setParams({ view: next })}
        options={[{ value: 'programs', label: t('programsTab.programs') }, { value: 'exercises', label: t('programsTab.exercises') }]}
      />

      {view === 'exercises' ? (
        <Unfold key="exercises" style={styles.unfold}>
          <ListGroup>
            <ListRow icon="git-network-outline" title={t('chains.allTitle')} subtitle={t('chains.allSubtitle')} onPress={() => router.push('/progressions')} />
          </ListGroup>
          <LibraryView />
        </Unfold>
      ) : (
        <Unfold key="programs" style={styles.unfold}>
          {loadFailed ? <LoadError onRetry={() => void load()} /> : null}
          {mine === null && !loadFailed ? <SkeletonList rows={3} /> : null}
          {mine && mine.length === 0 ? (
            <EmptyState
              icon="calendar-outline"
              title={t('userProgram.create')}
              body={t('userProgram.myProgramsEmpty')}
              action={<View style={styles.emptyAction}><ActionButton icon="add" label={t('userProgram.create')} onPress={() => router.push('/program-builder')} /></View>}
            />
          ) : null}
          {mine && mine.length > 0 ? (
            <>
              <MyPrograms
                programs={mine}
                savedClusters={savedClusters}
                recentNames={recentNames}
                due={due}
                starting={starting}
                onStartHero={(program, sessionId) => void startHero(program, sessionId)}
                onChanged={() => void load()}
                onNotice={(message) => setUndo({ message, previous: null })}
              />
            </>
          ) : null}

          <View style={styles.guided}>
            <View style={styles.guidedHead}>
              <Label style={{ color: palette.text }}>{t('guided.shelf')}</Label>
              <Text style={[styles.templateFreq, { color: palette.textMuted }]}>{t('guided.shelfBody')}</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
              <SpringPress
                onPress={() => router.push({ pathname: '/program-method', params: { method: 'kboges-block' } })}
                accessibilityLabel={`${t('generator.build')}, ${t('generator.buildBody')}`}
                style={[styles.templateCard, { borderColor: palette.accentStrong, backgroundColor: palette.surface }]}
              >
                <View style={[styles.templateAccent, { backgroundColor: palette.accentStrong }]} />
                <View style={styles.templateBody}>
                  <View style={styles.templateCopy}>
                    <Text numberOfLines={3} style={[styles.templateName, { color: palette.text }]}>{t('generator.build')}</Text>
                    <Text numberOfLines={3} style={[styles.templateFreq, { color: palette.textMuted }]}>{t('generator.buildBody')}</Text>
                  </View>
                  <Icon name="options-outline" size={18} color={palette.accentStrong} />
                </View>
              </SpringPress>
              {guidedPrograms.map((guide) => (
                <SpringPress
                  key={guide.id}
                  onPress={() => router.push({ pathname: '/program/guided/[id]', params: { id: guide.id } })}
                  accessibilityLabel={`${guide.name[language]}, ${guide.level[language]}, ${guide.rhythm[language]}`}
                  style={[styles.templateCard, { borderColor: ink, backgroundColor: palette.surface }]}
                >
                  <View style={[styles.templateAccent, { backgroundColor: palette.accentStrong }]} />
                  <View style={styles.templateBody}>
                    <View style={styles.templateCopy}>
                      <Text numberOfLines={3} style={[styles.templateName, { color: palette.text }]}>{guide.name[language]}</Text>
                      <Text numberOfLines={2} style={[styles.templateFreq, { color: palette.textMuted }]}>{guide.level[language]}</Text>
                    </View>
                    <Label>{t('programsList.workouts', { count: guide.workouts })}</Label>
                  </View>
                </SpringPress>
              ))}
            </ScrollView>
          </View>

          <View style={styles.shelfHeader}>
            <Label style={[styles.flex, { color: palette.text }]}>{t('simple.templates')}</Label>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showTemplates }} onPress={() => { tapFeedback(); setShowTemplates(!showTemplates); }} style={pressable(styles.shelfLink)}>
              <Text style={[styles.shelfLinkText, { color: palette.accentStrong }]}>{showTemplates ? t('simple.hideTemplates') : t('simple.allTemplates', { count: programTemplates.length })}</Text>
            </Pressable>
          </View>
          {!showTemplates && templates.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
              {templates.map((template) => (
                <SpringPress
                  key={template.id}
                  onPress={() => router.push({ pathname: '/program/[id]', params: { id: template.id } })}
                  accessibilityLabel={`${template.name[language]}, ${template.frequency[language]}`}
                  style={[styles.templateCard, { borderColor: ink, backgroundColor: palette.surface }]}
                >
                  <View style={[styles.templateAccent, { backgroundColor: palette.accentSoft }]} />
                  <View style={styles.templateBody}>
                    <View style={styles.templateCopy}>
                      <Text numberOfLines={2} style={[styles.templateName, { color: palette.text }]}>{template.name[language]}</Text>
                      <Text numberOfLines={1} style={[styles.templateFreq, { color: palette.textMuted }]}>{template.frequency[language]}</Text>
                    </View>
                    <Label>{t('programsList.workouts', { count: uniqueSessions(template) })}</Label>
                  </View>
                </SpringPress>
              ))}
            </ScrollView>
          ) : null}
          {showTemplates && templates.length > 0 ? (
            <ListGroup>
              {templates.map((template) => (
                <ListRow
                  key={template.id}
                  icon="copy-outline"
                  tint={palette.textMuted}
                  title={template.name[language]}
                  subtitle={template.frequency[language]}
                  onPress={() => router.push({ pathname: '/program/[id]', params: { id: template.id } })}
                  trailing={(
                    <IconButton
                      icon="trash-outline"
                      tone="plain"
                      size={36}
                      label={t('programsTab.hideTemplate', { name: template.name[language] })}
                      onPress={() => updateHidden([...hidden, template.id], t('programsTab.templateHidden', { name: template.name[language] }))}
                    />
                  )}
                />
              ))}
            </ListGroup>
          ) : showTemplates ? (
            <Text style={[styles.muted, { color: palette.textMuted }]}>{t('programsTab.noTemplates')}</Text>
          ) : null}
          {showTemplates && hiddenCount > 0 ? (
            <ActionButton
              icon="refresh"
              variant="ghost"
              label={t('programsTab.restoreTemplates', { count: hiddenCount })}
              onPress={() => updateHidden([])}
            />
          ) : null}
        </Unfold>
      )}
      <Sheet visible={createOpen} onClose={() => setCreateOpen(false)} title={t('simple.createTitle')}>
        <Label>{t('simple.programGroup')}</Label>
        <ListGroup>
          <ListRow icon="add" title={t('simple.buildProgram')} subtitle={t('simple.buildProgramBody')} onPress={() => go(() => router.push('/program-builder'))} />
          <ListRow icon="options-outline" title={t('generator.fromMethod')} subtitle={programMethods.map((method) => method.author).join(', ')} onPress={() => go(() => router.push('/program-method'))} />
          <ListRow icon="copy-outline" title={t('simple.fromTemplate')} subtitle={t('simple.fromTemplateBody', { count: programTemplates.length })} onPress={() => go(() => { router.setParams({ view: 'programs' }); setShowTemplates(true); })} />
          <ListRow icon="document-outline" title={t('simple.importJson')} subtitle={t('simple.importJsonBody')} onPress={() => go(() => router.push('/import-json'))} />
        </ListGroup>
        <Label>{t('simple.libraryGroup')}</Label>
        <ListGroup>
          <ListRow icon="barbell-outline" title={t('simple.newExercise')} subtitle={t('simple.newExerciseBody')} onPress={() => go(() => router.push('/exercise/new'))} />
          <ListRow icon="git-network-outline" title={t('simple.newChain')} subtitle={t('simple.newChainBody')} onPress={() => go(() => router.push('/progressions'))} />
        </ListGroup>
      </Sheet>
      {sheet}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  unfold: { gap: spacing.md },
  emptyAction: { alignSelf: 'stretch', marginTop: 6 },
  flex: { flex: 1 },
  guided: { gap: spacing.sm },
  guidedHead: { gap: 2 },
  shelfHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: -6 },
  shelfLink: { minHeight: 48, justifyContent: 'center', paddingLeft: spacing.sm },
  shelfLinkText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  shelf: { gap: spacing.sm, paddingRight: spacing.lg },
  templateCard: { width: 164, minHeight: 112, borderWidth: 1, borderRadius: radii.surface, overflow: 'hidden' },
  templateAccent: { height: 3, width: '100%' },
  templateBody: { flex: 1, padding: spacing.md, justifyContent: 'space-between', gap: spacing.sm },
  templateCopy: { gap: 2 },
  templateName: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  templateFreq: { fontFamily: fonts.body, fontSize: 12, lineHeight: 16 },
  muted: { fontFamily: fonts.body, fontSize: 14 },
});
