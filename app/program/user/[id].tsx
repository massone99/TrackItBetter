import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { duplicateGroup, type GroupKind, type ProgramLayout } from '../../../src/domain/programStructure';
import { disciplineOf, moveItem, nextSessionInRotation, type UserProgram, type UserProgramSession } from '../../../src/domain/userProgram';
import { canRetest } from '../../../src/domain/retest';
import { suggestionsOn } from '../../../src/domain/suggestions';
import { exercisesFromMax } from '../../../src/domain/programCycle';
import { listExercises } from '../../../src/features/exercises/repository';
import { CycleCard } from '../../../src/features/programs/cycle/CycleCard';
import { MaxesSheet } from '../../../src/features/programs/cycle/Maxes';
import { useReplaceFromHere } from '../../../src/features/programs/replace/useReplaceFromHere';
import { withFirstTestsOnly } from '../../../src/domain/newTest';
import { dueSession, dueState, type DueContext } from '../../../src/features/programs/dueNow';
import { loadDueContext } from '../../../src/features/programs/loadDue';
import { recentBests } from '../../../src/features/programs/maxes';
import { findMethod } from '../../../src/features/programs/methods';
import { dailyTargets } from '../../../src/features/programs/methods/dailyTargets';
import { addGroup, buildSections, doneSessionIds, editGroup, moveSessionToGroup, removeGroups, setGroupParent, withFirstGroup, type SectionNode } from '../../../src/features/programs/detail/groupEdits';
import { GroupSheets, RemoveGroupsSheet, type DetailSheet } from '../../../src/features/programs/detail/GroupSheets';
import { GroupsView } from '../../../src/features/programs/detail/GroupsView';
import { BareboneSessionRow, CompactSession, SessionCard, type ExerciseInfo, type SessionViewProps } from '../../../src/features/programs/detail/SessionCard';
import { defaultPastStart } from '../../../src/features/session/pastStart';
import { logPastUserProgramSession, startUserProgramSession } from '../../../src/features/programs/startUserSession';
import { ProgramRetestsSheet } from '../../../src/features/retests/ProgramRetestsSheet';
import { loadRetests, type Retest } from '../../../src/features/retests/repository';
import { useRetestSheet } from '../../../src/features/retests/RetestSheet';
import { RetestToast } from '../../../src/features/retests/RetestToast';
import { ProgramClustersSheet } from '../../../src/features/programs/ProgramClustersSheet';
import { type ProgramMetaKind } from '../../../src/features/programs/ProgramMetaField';
import { ProgramMetaSheet } from '../../../src/features/programs/ProgramMetaSheet';
import { programAuthors, programCategories, programClusters } from '../../../src/features/programs/list/derive';
import { createProgramCluster, deleteUserProgram, duplicateUserProgram, getUserProgram, listProgramClusters, listUserPrograms, saveUserProgram, updateUserProgram } from '../../../src/features/programs/userPrograms';
import { WorkoutDetailsSheet } from '../../../src/features/session/WorkoutDetailsSheet';
import { useStartGuard } from '../../../src/features/session/useStartGuard';
import { getActiveWorkout, listRecentWorkoutNames } from '../../../src/features/session/repository';
import { ReorderableList } from '../../../src/shared/components/ReorderableList';
import { ActionButton, Body, FooterAction, EmptyState, Icon, IconButton, Label, ListGroup, ListRow, MenuList, MenuRow, MenuSwitchRow, PageHeading, Screen, SectionTitle, SegmentedControl, Sheet, SkeletonCard, SkeletonList, tapFeedback, Text, Toast } from '../../../src/shared/components/ui';
import { radii } from '../../../src/shared/theme/tokens';
import { PROGRAM_WORKOUTS_BAREBONE_KEY } from '../../../src/shared/settings/preferences';
import { useBooleanPreference } from '../../../src/shared/settings/useBooleanPreference';
import { goBack } from '../../../src/shared/navigation/goBack';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { fonts } from '../../../src/shared/theme/typography';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';
import { pressable } from '../../../src/shared/components/pressable';

export default function UserProgramScreen() {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [program, setProgram] = useState<UserProgram | null>(null);
  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState<Map<string, ExerciseInfo>>(new Map());
  const [starting, setStarting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [active, setActive] = useState<{ id: string; name: string } | null>(null);
  const { block, sheet: inProgressSheet } = useStartGuard();
  const [recentNames, setRecentNames] = useState<string[]>([]);
  const [editing, setEditing] = useState<UserProgramSession | null>(null);
  const [opened, setOpened] = useState<Set<string>>(() => new Set());  // every workout starts folded each time the program is entered, not persisted
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});  // sections opened or folded by hand, per visit
  const [sheet, setSheet] = useState<DetailSheet | null>(null);
  // Select-groups mode, the groups waiting for the removal confirmation, and the program before the last removal.
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [removal, setRemoval] = useState<string[] | null>(null);
  const [undo, setUndo] = useState<{ message: string; previous: UserProgram } | null>(null);
  const [existingCategories, setExistingCategories] = useState<string[]>([]);
  const [existingAuthors, setExistingAuthors] = useState<string[]>([]);
  const [existingClusters, setExistingClusters] = useState<string[]>([]);
  const [metaSheet, setMetaSheet] = useState<ProgramMetaKind | null>(null);
  const [clustersOpen, setClustersOpen] = useState(false);
  const [barebone, toggleBarebone] = useBooleanPreference(PROGRAM_WORKOUTS_BAREBONE_KEY, true);
  const [menuOpen, setMenuOpen] = useState(false);
  // This week's numbers and the maxes they come from; the page shows the workouts as written until it is there.
  const [due, setDue] = useState<DueContext | null>(null);
  const [recent, setRecent] = useState<Map<string, number>>(new Map());
  const [maxesOpen, setMaxesOpen] = useState(false);
  const [retests, setRetests] = useState<Retest[] | null>(null);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [retestsOpen, setRetestsOpen] = useState(false);
  // Without them the page still works; the row shows only once they are there.
  const reloadRetests = useCallback(() => { void loadRetests().then(setRetests, () => undefined); }, []);
  const retestSheet = useRetestSheet(reloadRetests);

  const loadDue = useCallback(async (found: UserProgram | null, exercises?: Parameters<typeof loadDueContext>[1]) => {
    if (!found) return;
    const context = await loadDueContext([found], exercises);
    setDue(context);
    setRecent(await recentBests(exercisesFromMax(found, context.metricOf)));
  }, []);

  useFocusEffect(reloadRetests);
  const replacement = useReplaceFromHere({ bottomOffset: 72, onChanged: (next) => { if (next) { setProgram(next); void loadDue(next); } reloadRetests(); } });
  useFocusEffect(useCallback(() => {
    let mounted = true;
    void Promise.all([
      getUserProgram(id),
      listExercises(),
      getActiveWorkout(),
      listRecentWorkoutNames(),
      typeof listUserPrograms === 'function' ? listUserPrograms() : Promise.resolve([]),
      typeof listProgramClusters === 'function' ? listProgramClusters() : Promise.resolve([]),
    ]).then(([found, exercises, activeWorkout, names, allPrograms, savedClusters]) => {
      if (!mounted) return;
      setRecentNames(names);
      setProgram(found);
      setExistingCategories(programCategories(allPrograms));
      setExistingAuthors(programAuthors(allPrograms));
      setExistingClusters(programClusters(allPrograms, savedClusters));
      setInfo(new Map(exercises.map((exercise) => [exercise.id, { name: exercise.name, metric: exercise.metric }])));
      setActive(activeWorkout ? { id: activeWorkout.id, name: activeWorkout.name } : null);
      setLoading(false);
      // Without it the page still works, showing the workouts as written.
      void loadDue(found, exercises).catch(() => undefined);
    });
    return () => { mounted = false; };
  }, [id, loadDue]));

  if (loading) return <Screen><SkeletonCard lines={3} /><SkeletonList rows={3} /></Screen>;
  if (!program) {
    return (
      <Screen>
        <PageHeading title={t('userProgram.notFound')} />
        <ActionButton label={t('userProgram.allPrograms')} onPress={() => router.replace('/programs')} />
      </Screen>
    );
  }

  const metricById = new Map([...info].map(([exerciseId, item]) => [exerciseId, item.metric]));
  const nextSession = nextSessionInRotation(program, recentNames);
  const nextId = nextSession?.id ?? null;
  // A max test that waits reads as such only where it comes first.
  const shown = withFirstTestsOnly(program, nextId);
  const layout: ProgramLayout = program.layout ?? 'sequence';

  // `force` skips the check of the open workout once the user has discarded it (`active` is only reloaded later).
  const start = async (session: UserProgramSession, force = false) => {
    if (starting) return;
    if (active && !force) { block(active, () => void start(session, true)); return; }
    setStarting(session.id);
    setError(null);
    try {
      const workoutId = await startUserProgramSession(program, session);
      router.replace({ pathname: '/workout/[id]', params: { id: workoutId } });
    } catch (reason) {
      setError(`${t('programBuilder.startError')} (${reason instanceof Error ? reason.message : String(reason)})`);
    } finally {
      setStarting(null);
    }
  };

  /** Logs this day as a finished session (yesterday evening by default) and opens it to set the day and time. */
  const logPast = async (session: UserProgramSession) => {
    if (starting) return;
    setStarting(session.id);
    setError(null);
    try {
      const workoutId = await logPastUserProgramSession(program, session, defaultPastStart(null), 60);
      router.push({ pathname: '/workout/history/[id]', params: { id: workoutId, edit: '1' } });
    } catch (reason) {
      setError(`${t('programBuilder.startError')} (${reason instanceof Error ? reason.message : String(reason)})`);
    } finally {
      setStarting(null);
    }
  };

  const saveOpened = (next: Set<string>) => {
    tapFeedback();
    setOpened(next);
  };
  const toggle = (sessionId: string) => {
    const next = new Set(opened);
    if (!next.delete(sessionId)) next.add(sessionId);
    saveOpened(next);
  };
  const allCollapsed = program.sessions.length > 0 && program.sessions.every((session) => !opened.has(session.id));

  const fail = (reason: unknown) => setError(`${t('programBuilder.startError')} (${reason instanceof Error ? reason.message : String(reason)})`);

  const reorder = async (from: number, to: number) => {
    const previous = program;
    const next = { ...program, sessions: moveItem(program.sessions, from, to - from) };
    setProgram(next);
    try {
      setProgram(await saveUserProgram(next));
    } catch (reason) {
      setProgram(previous);
      fail(reason);
    }
  };

  const duplicate = async () => {
    const copy = await duplicateUserProgram(program.id, t('userProgram.copyName', { name: program.name }));
    if (copy) router.replace({ pathname: '/program/user/[id]', params: { id: copy.id } });
  };

  /** Applies a structural change on the stored program (fresh read), then shows the result. */
  const change = async (fn: (current: UserProgram) => Partial<UserProgram>) => {
    setError(null);
    try {
      const saved = await updateUserProgram(program.id, fn);
      if (saved) setProgram(saved);
    } catch (reason) {
      fail(reason);
    }
  };

  const setLayout = (next: ProgramLayout) => {
    if (next === layout) return;
    // Weeks and Groups need a group: a program without any gets one holding every workout, so nothing disappears.
    void change((current) => ({
      layout: next,
      ...(next === 'sequence' ? {} : withFirstGroup(current, t(next === 'weeks' ? 'programDetail.weekName' : 'programDetail.groupName', { number: 1 }), Crypto.randomUUID)),
    }));
  };

  const editWorkout = (session: UserProgramSession) => router.push({ pathname: '/program-workout', params: { programId: program.id, sessionId: session.id } });

  const openMenu = (session: UserProgramSession) => {
    if (layout === 'sequence') editWorkout(session);
    else setSheet({ type: 'session', sessionId: session.id });
  };

  const viewProps = (session: UserProgramSession, number: number): SessionViewProps => ({
    // Only what is shown: starting works out the numbers again from the workout as written.
    session: due ? dueSession(program, shown.sessions.find((item) => item.id === session.id) ?? session, due) : session,
    number,
    isNext: session.id === nextId,
    open: opened.has(session.id),
    starting,
    info,
    metricById,
    onToggle: () => toggle(session.id),
    onMenu: () => openMenu(session),
    onEdit: () => editWorkout(session),
    onStart: () => void start(session),
    onLogPast: () => void logPast(session),
  });

  const sections = layout === 'sequence' ? [] : buildSections(program, doneSessionIds(program, recentNames), nextId);
  const renderSession = (section: SectionNode, index: number, mode: 'card' | 'compact') => {
    const session = section.sessions[index];
    const props = viewProps(session, index + 1);
    if (barebone && !props.open) return <BareboneSessionRow {...props} />;
    return mode === 'compact' && !props.open ? <CompactSession {...props} /> : <SessionCard {...props} />;
  };

  const state = due ? dueState(program, due) : null;
  const maxIds = due ? exercisesFromMax(program, due.metricOf) : [];
  const maxItems = maxIds.map((exerciseId) => ({ exerciseId, name: info.get(exerciseId)?.name ?? t('userProgram.exerciseMissing'), metric: due?.metricOf(exerciseId) ?? 'reps', max: due?.maxes.get(exerciseId) ?? null, recent: recent.get(exerciseId) ?? null }));
  const method = findMethod(program.recipe?.method);
  const daily = method ? dailyTargets[method.id] : undefined;
  const retestTargets = [...new Set(program.sessions.flatMap((session) => session.exercises.map((exercise) => exercise.exerciseId)))]
    .flatMap((exerciseId) => { const item = info.get(exerciseId); return item && canRetest(item.metric) ? [{ exerciseId, name: item.name, metric: item.metric, program: { id: program.id, name: program.name } }] : []; });
  const planned = (retests ?? []).filter(({ rule }) => retestTargets.some((item) => item.exerciseId === rule.exerciseId));
  // A program made before its method planned a test: it is offered, never switched on.
  const advised = method?.retest?.read(method.parse(program.recipe?.settings));
  const suggested = retests && advised && advised.weeks === null ? retestTargets.find((item) => item.exerciseId === advised.exercise && !planned.some(({ rule }) => rule.exerciseId === item.exerciseId)) : undefined;
  const openCycle = () => router.push({ pathname: '/program-cycle', params: { programId: program.id } });

  const layoutLabels: Record<ProgramLayout, string> = { sequence: t('programDetail.layoutSequence'), weeks: t('programDetail.layoutWeeks'), groups: t('programDetail.layoutGroups') };

  return (
    <Screen
      // The next workout in the rotation starts from the bottom of the screen, wherever the list is scrolled.
      overlay={<><Toast message={undo?.message ?? null} actionLabel={t('userProgram.undo')} onAction={() => { if (undo) { const { previous } = undo; void change(() => ({ groups: previous.groups ?? [], sessions: previous.sessions, recipe: previous.recipe })); } }} onHide={() => setUndo(null)} bottomOffset={72} /><RetestToast retests={retestSheet} onChange={reloadRetests} bottomOffset={72} />{replacement.toast}</>}
      footer={selection !== null ? (
        <>
          <FooterAction icon="trash-outline" label={t('programDetail.removeGroupsAction', { count: selection.size })} disabled={selection.size === 0} onPress={() => setRemoval([...selection])} />
          <FooterAction secondary label={t('programDetail.selectCancel')} onPress={() => setSelection(null)} />
        </>
      ) : nextSession ? (
        <FooterAction
          icon="play"
          label={starting === nextSession.id ? t('programBuilder.starting') : `${t('userProgram.start')} · ${nextSession.name}`}
          disabled={starting !== null}
          onPress={() => void start(nextSession)}
        />
      ) : undefined}
    >
      <PageHeading
        title={program.name}
        action={
          <View style={styles.actions}>
            <IconButton icon="create-outline" tone="plain" label={t('programBuilder.edit')} onPress={() => router.push({ pathname: '/program-builder', params: { id: program.id } })} />
            <IconButton icon="ellipsis-horizontal" label={t('simple.programMenu')} onPress={() => setMenuOpen(true)} />
          </View>
        }
      />
      <View style={styles.meta}>
        <Label style={{ color: palette.accentStrong }}>{[t(`programDiscipline.${disciplineOf(program)}`), program.category, program.author, t('programsList.workouts', { count: program.sessions.length })].filter(Boolean).join(' · ')}</Label>
        {layout === 'sequence' && program.sessions.length > 0 ? <Body>{t('userProgram.rotationHelp')}</Body> : null}
      </View>
      {error ? <Text style={[styles.error, { color: palette.warning }]}>{error}</Text> : null}

      {program.sessions.length > 0 ? (
        <>
          {program.cycle && state ? <CycleCard cycle={program.cycle} state={state} onPress={openCycle} /> : null}
          {!program.cycle || maxItems.length > 0 || retestTargets.length > 0 ? (
            <ListGroup>
              {method ? <ListRow icon="options-outline" title={t('generator.tune')} subtitle={t('generator.tuneBody')} onPress={() => router.push({ pathname: '/program-method', params: { programId: program.id } })} /> : null}
              {method && daily && due ? <ListRow icon="flag-outline" title={t('dailyReps.title')} subtitle={daily.summary(method.parse(program.recipe?.settings), info, due.maxes, t) ?? t('dailyReps.rowOff')} onPress={() => setDailyOpen(true)} /> : null}
              {/* The weeks of a generated program are already in its workouts. */}
              {program.cycle || method ? null : <ListRow icon="trending-up-outline" title={t('cycle.title')} subtitle={t('cycle.rowAdd')} onPress={openCycle} />}
              {maxItems.length > 0 ? <ListRow icon="speedometer-outline" title={t('cycle.maxes')} subtitle={t('cycle.maxesValue', { done: maxItems.filter((item) => item.max).length, total: maxItems.length })} onPress={() => setMaxesOpen(true)} /> : null}
              {retests && retestTargets.length > 0 ? <ListRow icon="alarm-outline" title={t('retests.many')} subtitle={suggested ? t('retests.suggestedFor', { name: suggested.name }) : t('retests.programValue', { done: planned.length, total: retestTargets.length })} onPress={() => setRetestsOpen(true)} /> : null}
            </ListGroup>
          ) : null}
        </>
      ) : null}

      {layout === 'sequence' ? (
        <SectionTitle
          title={t('simple.rotation')}
          action={program.sessions.length > 1 ? (
            <Pressable accessibilityRole="button" hitSlop={8} style={pressable(styles.toggleAllTarget)} onPress={() => { tapFeedback(); setOpened(allCollapsed ? new Set(program.sessions.map((session) => session.id)) : new Set()); }}>
              <Text style={[styles.toggleAll, { color: palette.accentStrong }]}>{allCollapsed ? t('userProgram.expandAll') : t('userProgram.collapseAll')}</Text>
            </Pressable>
          ) : undefined}
        />
      ) : null}
      {program.sessions.length === 0 ? (
        <EmptyState
          icon="albums-outline"
          title={t('userProgram.noWorkoutsYet')}
          body={t('userProgram.noWorkoutsBody')}
          action={<View style={styles.emptyAction}><ActionButton icon="add" label={t('programBuilder.addDay')} onPress={() => router.push({ pathname: '/program-workout', params: { programId: program.id, sessionId: 'new' } })} /></View>}
        />
      ) : null}
      {layout === 'sequence' ? (
        barebone ? (
          program.sessions.length > 0 ? (
            <ListGroup>
              {program.sessions.map((session, index) => {
                const props = viewProps(session, index + 1);
                return props.open
                  ? <SessionCard key={session.id} {...props} />
                  : <BareboneSessionRow key={session.id} {...props} bordered={false} />;
              })}
            </ListGroup>
          ) : null
        ) : (
          <ReorderableList
            items={program.sessions}
            keyOf={(session) => session.id}
            nameOf={(session) => session.name}
            onMove={(from, to) => void reorder(from, to)}
            renderRow={(session, index, row) => <SessionCard {...viewProps(session, index + 1)} handle={program.sessions.length > 1 ? row.handle : null} />}
          />
        )
      ) : (
        <GroupsView
          layout={layout}
          sections={sections}
          barebone={barebone}
          openMap={groupOpen}
          onSetOpen={(sectionId, open) => setGroupOpen((current) => ({ ...current, [sectionId]: open }))}
          onMenu={(section) => section.group && setSheet({ type: 'group', groupId: section.group.id })}
          onNewGroup={() => setSheet({ type: 'new' })}
          selection={selection}
          onToggle={(groupId) => setSelection((current) => { const next = new Set(current ?? []); if (!next.delete(groupId)) next.add(groupId); return next; })}
          onSelectAll={() => setSelection((current) => {
            const all = sections.flatMap((section) => (section.group ? [section.group.id, ...section.children.map((child) => child.id)] : []));
            return current && all.every((groupId) => current.has(groupId)) ? new Set() : new Set(all);
          })}
          onStartSelect={() => setSelection(new Set())}
          renderSession={renderSession}
        />
      )}

      {program.sessions.length > 0 ? (
        <>
          <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); router.push({ pathname: '/program-workout', params: { programId: program.id, sessionId: 'new' } }); }}
            style={({ pressed }) => [styles.addWorkout, { borderColor: palette.accentStrong, backgroundColor: pressed ? palette.accentSoft : 'transparent' }]}>
            <Icon name="add" size={18} color={palette.accentStrong} />
            <Text style={[styles.addWorkoutText, { color: palette.accentStrong }]}>{t('simple.addWorkout')}</Text>
          </Pressable>
          <Text style={[styles.hint, { color: palette.textMuted }]}>{t('simple.workoutHint')}</Text>
        </>
      ) : null}

      <GroupSheets
        program={program}
        sheet={sheet}
        busy={starting !== null}
        onSheet={setSheet}
        onCreate={(name, kind: GroupKind) => { setSheet(null); void change((current) => addGroup(current, name, kind, Crypto.randomUUID)); }}
        onEdit={(groupId, edit) => { setSheet(null); void change((current) => editGroup(current, groupId, edit)); }}
        onParent={(groupId, parentId) => { setSheet(null); void change((current) => setGroupParent(current, groupId, parentId)); }}
        onDuplicate={(groupId) => { setSheet(null); void change((current) => duplicateGroup(current, groupId, Crypto.randomUUID, t('programDetail.groupCopy', { name: current.groups?.find((group) => group.id === groupId)?.name ?? '' }))); }}
        onRemove={(groupId) => { setSheet(null); setRemoval([groupId]); }}
        onSelect={(groupId) => { setSheet(null); setSelection(new Set([groupId])); }}
        onMove={(sessionId, groupId) => { setSheet(null); void change((current) => moveSessionToGroup(current, sessionId, groupId)); }}
        onEditSession={(session) => { setSheet(null); editWorkout(session); }}
        onStart={(session) => { setSheet(null); void start(session); }}
        onLogPast={(session) => { setSheet(null); void logPast(session); }}
      />

      <WorkoutDetailsSheet
        key={editing?.id ?? 'none'}
        visible={editing !== null}
        kind="prescribed"
        name={editing?.name ?? ''}
        notes={editing?.notes ?? null}
        onClose={() => setEditing(null)}
        onSave={async (details) => {
          const target = editing;
          if (!target) return;
          const saved = await saveUserProgram({ ...program, sessions: program.sessions.map((session) => (session.id === target.id ? { ...session, ...details } : session)) });
          setProgram(saved);
          setEditing(null);
        }}
      />

      <RemoveGroupsSheet
        program={program}
        ids={removal}
        onClose={() => setRemoval(null)}
        onConfirm={(deleteWorkouts) => {
          const ids = new Set(removal ?? []);
          const previous = program;
          setRemoval(null);
          setSelection(null);
          setUndo({ message: t('programDetail.groupsRemoved', { count: ids.size }), previous });
          void change((current) => removeGroups(current, ids, deleteWorkouts));
        }}
      />

      {inProgressSheet}
      <MaxesSheet visible={maxesOpen} items={maxItems} onChanged={() => void loadDue(program)} onReplace={(item) => { setMaxesOpen(false); replacement.open({ programId: program.id, sessionId: null, exerciseId: item.exerciseId }, item.name); }} onClose={() => setMaxesOpen(false)} />
      {replacement.sheet}
      {daily && due && dailyOpen ? (
        <daily.Sheet
          program={program}
          nextGroupId={nextSession?.groupId ?? null}
          library={info}
          maxes={due.maxes}
          onSaved={(saved, before) => { setDailyOpen(false); setProgram(saved); void loadDue(saved); setUndo({ message: t('dailyReps.saved'), previous: before }); }}
          onFailed={() => { setDailyOpen(false); setError(t('generator.saveError')); }}
          onClose={() => setDailyOpen(false)}
        />
      ) : null}
      <ProgramRetestsSheet
        visible={retestsOpen}
        exercises={retestTargets}
        fromMax={new Set(maxIds)}
        retests={planned}
        suggested={new Set(suggested ? [suggested.exerciseId] : [])}
        onOpen={(target) => { setRetestsOpen(false); retestSheet.open(target); }}
        onClose={() => setRetestsOpen(false)}
      />
      {retestSheet.sheet}

      {/* Everything about the program that is not training it: copy, labels, how the list is shown, delete. */}
      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={program.name}>
        <MenuList>
          <MenuRow label={t('userProgram.duplicate')} onPress={() => { setMenuOpen(false); void duplicate(); }} />
          <MenuRow label={t('programDiscipline.label')} value={t(`programDiscipline.${disciplineOf(program)}`)} onPress={() => {
            const next = disciplineOf(program) === 'mobility' ? 'strength' : 'mobility';
            void change(() => ({ discipline: next }));
          }} />
          <MenuRow label={t('programCategory.label')} value={program.category ?? t('programCategory.add')} chevron onPress={() => { setMenuOpen(false); setMetaSheet('category'); }} />
          <MenuRow label={t('programAuthor.label')} value={program.author ?? t('programAuthor.add')} chevron onPress={() => { setMenuOpen(false); setMetaSheet('author'); }} />
          <MenuRow label={t('programCluster.label')} value={(program.clusters ?? []).join(', ') || t('programCluster.add')} chevron onPress={() => { setMenuOpen(false); setClustersOpen(true); }} />
        </MenuList>
        <Label>{t('simple.viewAs')}</Label>
        <SegmentedControl value={layout} options={(['sequence', 'weeks', 'groups'] as const).map((value) => ({ value, label: layoutLabels[value] }))} onChange={setLayout} />
        <MenuList>
          <MenuSwitchRow label={t('programsList.barebone')} value={barebone} onChange={() => toggleBarebone()} />
        </MenuList>
        <MenuList>
          <MenuSwitchRow label={t('suggestions.title')} value={suggestionsOn(program)} onChange={(on) => void change(() => ({ suggestions: on ? undefined : false }))} />
        </MenuList>
        <Label>{t('suggestions.programHint')}</Label>
        <MenuList>
          <MenuRow icon="trash-outline" tone="danger" label={t('programBuilder.delete')} onPress={() => { setMenuOpen(false); setConfirmDelete(true); }} />
        </MenuList>
      </Sheet>

      <Sheet visible={confirmDelete} onClose={() => setConfirmDelete(false)} title={t('programBuilder.deleteTitle')} body={t('programBuilder.deleteBody', { name: program.name })}>
        <ActionButton icon="trash-outline" label={t('programBuilder.delete')} variant="danger" onPress={() => {
          setConfirmDelete(false);
          void deleteUserProgram(program.id).then(() => goBack('/programs'));
        }} />
        <ActionButton label={t('common.cancel')} secondary onPress={() => setConfirmDelete(false)} />
      </Sheet>
      {metaSheet ? (
        <ProgramMetaSheet
          key={`${program.id}-${metaSheet}-${(metaSheet === 'category' ? program.category : program.author) ?? ''}`}
          kind={metaSheet}
          visible
          programName={program.name}
          initialValue={metaSheet === 'category' ? program.category : program.author}
          existing={metaSheet === 'category' ? existingCategories : existingAuthors}
          onClose={() => setMetaSheet(null)}
          onSave={(nextValue) => {
            const kind = metaSheet;
            setMetaSheet(null);
            void change(() => (kind === 'category' ? { category: nextValue } : { author: nextValue }));
            if (nextValue) {
              const updater = (current: string[]) => (current.includes(nextValue) ? current : [...current, nextValue].sort((a, b) => a.localeCompare(b)));
              if (kind === 'category') setExistingCategories(updater);
              else setExistingAuthors(updater);
            }
          }}
        />
      ) : null}
      {clustersOpen ? (
        <ProgramClustersSheet
          key={`${program.id}-clusters-${(program.clusters ?? []).join(',')}`}
          visible
          programName={program.name}
          selectedClusters={program.clusters ?? []}
          allClusters={existingClusters}
          onClose={() => setClustersOpen(false)}
          onCreateCluster={(clusterName) => {
            void createProgramCluster(clusterName).then((updated) => setExistingClusters(updated));
          }}
          onSave={(nextClusters) => {
            setClustersOpen(false);
            void change(() => ({ clusters: nextClusters.length > 0 ? nextClusters : undefined }));
            setExistingClusters((current) => programClusters([program], [...current, ...nextClusters]));
          }}
        />
      ) : null}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  meta: { gap: 4, marginTop: -8 },
  addWorkout: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: radii.control },
  addWorkoutText: { flexShrink: 1, textAlign: 'center', fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  hint: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, marginTop: -8 },
  emptyAction: { alignSelf: 'stretch', marginTop: 6 },
  toggleAllTarget: { minHeight: 48, justifyContent: 'center' },
  toggleAll: { fontFamily: fonts.semibold, fontSize: 14, paddingVertical: 12 },
  error: { fontFamily: fonts.medium, fontSize: 14 },
});
