import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { startOfWeek, type DailyGoal, type DailyGoalScope, type GoalPeriod } from '../../domain/dailyGoals';
import { addWeeklyGoalsFromDaily, goalsOf, listDailyGoals, type DailyGoalsSnapshot } from './repository';
import { DeriveWeeklySheet } from './DeriveWeeklySheet';
import { GOAL_SCOPE_ORDER, groupGoalsByScope, moveGoalIdsInScope, type GoalChange } from '../../domain/tagGoals';
import { DailyGoalSheet, type GoalDraft } from './DailyGoalSheet';
import { GoalGroupHeader, GoalRow, GoalScopeSectionCard, GoalSegments, GoalsPeriodSwitch, useGoalText } from './DailyGoalViews';
import { goalKeyLabel } from './labels';
import { useGoalT } from './period';
import { ActionButton, Body, EmptyState, FooterAction, IconButton, PageHeading, Screen, Text, Toast } from '../../shared/components/ui';
import { readPreference, writePreference } from '../../shared/settings/preferences';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { fonts } from '../../shared/theme/typography';
import { spacing } from '../../shared/theme/tokens';
import { formatMinutes } from '../../shared/utils/format';

type Removed = { goal: DailyGoal; index: number; name: string };

function collapsedPreferenceKey(period: GoalPeriod): string {
  return `goals.collapsedScopes.${period}`;
}

function readCollapsedScopes(period: GoalPeriod): Set<DailyGoalScope> {
  try {
    const parsed: unknown = JSON.parse(readPreference(collapsedPreferenceKey(period)) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is DailyGoalScope => GOAL_SCOPE_ORDER.includes(item as DailyGoalScope)));
  } catch {
    return new Set();
  }
}

function writeCollapsedScopes(period: GoalPeriod, scopes: ReadonlySet<DailyGoalScope>): void {
  writePreference(collapsedPreferenceKey(period), JSON.stringify([...scopes]));
}

/**
 * Totals to reach today (or this week) grouped by category (category, movement pattern, movement
 * tag, single exercise), each section collapsible and expandable. The goals stay the same every
 * day (or week) until changed, except the daily ones set for today only; a tap on one opens its actions in place.
 */
export function GoalsPage({ period }: { period: GoalPeriod }) {
  const store = goalsOf(period);
  const tg = useGoalT(period);
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const goalText = useGoalText();
  const [snapshot, setSnapshot] = useState<DailyGoalsSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [collapsedState, setCollapsedState] = useState<{ period: GoalPeriod; scopes: Set<DailyGoalScope> }>(() => ({
    period,
    scopes: readCollapsedScopes(period),
  }));
  const collapsedScopes = useMemo(
    () => (collapsedState.period === period ? collapsedState.scopes : readCollapsedScopes(period)),
    [collapsedState, period],
  );
  const [editing, setEditing] = useState<GoalDraft | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [deriveOpen, setDeriveOpen] = useState(false);
  const [dailyGoals, setDailyGoals] = useState<DailyGoal[]>([]);
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setCollapsedState({ period, scopes: readCollapsedScopes(period) });
    void store.snapshot().then((next) => { setSnapshot(next); setFailed(false); }, () => setFailed(true));
    if (period === 'week') void listDailyGoals().then((goals) => setDailyGoals(goals.filter((goal) => !goal.onDate)), () => undefined);
  }, [store, period]);
  useFocusEffect(load);
  const hideToast = useCallback(() => setRemoved(null), []);

  const updateCollapsedScopes = useCallback((updater: (current: Set<DailyGoalScope>) => Set<DailyGoalScope>) => {
    setCollapsedState((current) => {
      const base = current.period === period ? current.scopes : readCollapsedScopes(period);
      const next = updater(base);
      writeCollapsedScopes(period, next);
      return { period, scopes: next };
    });
  }, [period]);

  const progress = useMemo(() => snapshot?.progress ?? [], [snapshot]);
  const sections = useMemo(() => groupGoalsByScope(progress), [progress]);
  const orderedProgress = useMemo(() => sections.flatMap((section) => section.items), [sections]);

  const toggleScopeSection = useCallback((scope: DailyGoalScope) => {
    const isCurrentlyCollapsed = collapsedScopes.has(scope);
    if (!isCurrentlyCollapsed && expanded !== null) {
      const expandedItem = progress.find((item) => item.goal.id === expanded);
      if (expandedItem?.goal.scope === scope) setExpanded(null);
    }
    updateCollapsedScopes((current) => {
      const next = new Set(current);
      if (next.has(scope)) next.delete(scope);
      else next.add(scope);
      return next;
    });
  }, [collapsedScopes, expanded, progress, updateCollapsedScopes]);

  const expandScopes = useCallback((scopes: readonly DailyGoalScope[]) => {
    if (scopes.length === 0) return;
    updateCollapsedScopes((current) => {
      let changed = false;
      const next = new Set(current);
      for (const scope of scopes) {
        if (next.delete(scope)) changed = true;
      }
      return changed ? next : current;
    });
  }, [updateCollapsedScopes]);

  /** Runs a change, shows an error if it fails, then reloads. */
  const change = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setError(null);
    } catch {
      setError(t('dailyGoals.saveError'));
    }
    load();
  };

  const derive = (days: number) => {
    setDeriveOpen(false);
    void change(async () => {
      const result = await addWeeklyGoalsFromDaily(days);
      expandScopes(result.add.map((goal) => goal.scope));
    });
  };
  const openSheet = (draft: GoalDraft | null) => { setEditing(draft); setSheetOpen(true); };
  const save = (goalChange: GoalChange) => {
    setSheetOpen(false);
    expandScopes(goalChange.drafts.map((draft) => draft.scope));
    void change(() => store.apply(goalChange));
  };
  const remove = (goal: DailyGoal, name: string) => void change(async () => {
    const result = await store.remove(goal.id);
    if (result) setRemoved({ ...result, name });
    setExpanded(null);
  });
  const undo = () => {
    if (removed) {
      expandScopes([removed.goal.scope]);
      void change(() => store.restore(removed.goal, removed.index));
    }
  };
  const duplicate = (id: string) => void change(async () => {
    const copy = await store.duplicate(id);
    if (copy) {
      expandScopes([copy.scope]);
      setExpanded(copy.id);
    }
  });

  const dayFormat = { weekday: 'short', day: 'numeric', month: 'short' } as const;
  const now = new Date();
  const monday = startOfWeek(now);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const dateText = period === 'week'
    ? `${monday.toLocaleDateString(i18n.language, dayFormat)} – ${sunday.toLocaleDateString(i18n.language, dayFormat)}`
    : now.toLocaleDateString(i18n.language, dayFormat);
  const allCollapsed = sections.length > 0 && sections.every((section) => collapsedScopes.has(section.scope));
  const toggleAllSections = () => {
    if (!allCollapsed) setExpanded(null);
    updateCollapsedScopes(() => (allCollapsed ? new Set() : new Set(sections.map((section) => section.scope))));
  };
  const reached = progress.filter((item) => item.reached).length;
  const onlyToday = progress.filter((item) => item.goal.onDate).length;
  const stats = snapshot
    ? [dateText, tg('sessionsToday', { count: snapshot.sessions }), ...(snapshot.seconds > 0 ? [t('dailyGoals.timed', { time: formatMinutes(snapshot.seconds) })] : []), onlyToday > 0 ? t('dailyGoals.onlyTodayCount', { count: onlyToday }) : tg('sameEveryDay')].join(' · ')
    : dateText;

  return (
    <Screen
      overlay={<Toast message={removed ? t('dailyGoals.deleted', { name: removed.name }) : null} actionLabel={t('dailyGoals.undo')} onAction={undo} onHide={hideToast} bottomOffset={88} />}
      footer={
        <>
          {/* With no goals yet, the empty card holds the same action. */}
          {progress.length > 0 ? <FooterAction icon="add" label={t('dailyGoals.goal')} secondary onPress={() => openSheet(null)} /> : null}
          <FooterAction icon="flash-outline" label={t('dailyGoals.miniSession')} onPress={() => router.push('/micro-session')} />
        </>
      }
    >
      <GoalsPeriodSwitch period={period} />
      <PageHeading
        title={tg('title')}
        action={(
          <View style={styles.headActions}>
            {progress.length > 0 ? <Text style={[styles.count, { color: reached === progress.length ? palette.success : palette.accentStrong }]}>{`${reached}/${progress.length}`}</Text> : null}
            <IconButton icon="calendar-outline" label={t('dailyGoals.history')} onPress={() => router.push({ pathname: '/goals-history', params: { period } })} />
          </View>
        )}
      />
      {orderedProgress.length > 0 ? <GoalSegments progress={orderedProgress} /> : null}
      <View style={styles.statsRow}>
        <Body style={styles.stats}>{stats}</Body>
        {sections.length > 1 ? (
          <ActionButton
            compact
            variant="ghost"
            icon={allCollapsed ? 'expand-outline' : 'contract-outline'}
            label={t(allCollapsed ? 'dailyGoals.expandAll' : 'dailyGoals.collapseAll')}
            onPress={toggleAllSections}
          />
        ) : null}
      </View>
      {error ? <Body style={{ color: palette.warning }}>{error}</Body> : null}
      {failed ? (
        <EmptyState icon="alert-circle-outline" title={t('common.loadError')} body={t('common.loadErrorBody')} action={<ActionButton icon="refresh" label={t('common.tryAgain')} onPress={load} />} />
      ) : !snapshot ? (
        <ActivityIndicator color={palette.accent} />
      ) : progress.length === 0 ? (
        <EmptyState icon="flag-outline" title={tg('emptyTitle')} body={tg('emptyBody')} action={<><ActionButton icon="add" label={t('dailyGoals.add')} onPress={() => openSheet(null)} />{period === 'week' ? <ActionButton icon="copy-outline" label={t('weeklyGoals.deriveOpen')} secondary onPress={() => setDeriveOpen(true)} /> : null}</>} />
      ) : (
        <View style={styles.sectionsList}>
          {sections.map((section) => (
            <GoalScopeSectionCard
              key={section.scope}
              scope={section.scope}
              progress={section.items}
              collapsed={collapsedScopes.has(section.scope)}
              onToggle={() => toggleScopeSection(section.scope)}
            >
              {section.entries.map((entry, index, entries) => {
                const divider = index < entries.length - 1;
                if (entry.kind === 'header') return <GoalGroupHeader key={`header-${entry.key}`} name={goalKeyLabel({ scope: 'tag', key: entry.key }, t)} divider={false} />;
                const { item, child } = entry;
                return (
                  <GoalRow
                    key={item.goal.id}
                    period={period}
                    progress={item}
                    child={child}
                    hideScope
                    expanded={expanded === item.goal.id}
                    divider={divider}
                    canMoveUp={moveGoalIdsInScope(progress, item.goal.id, -1) !== null}
                    canMoveDown={moveGoalIdsInScope(progress, item.goal.id, 1) !== null}
                    onToggle={() => setExpanded((current) => (current === item.goal.id ? null : item.goal.id))}
                    onTarget={(target) => void change(() => store.put({ ...item.goal, target }))}
                    onDetails={() => router.push({ pathname: period === 'week' ? '/weekly-goal/[id]' : '/daily-goal/[id]', params: { id: item.goal.id } })}
                    onEdit={() => openSheet(item.goal)}
                    onDuplicate={() => duplicate(item.goal.id)}
                    onMove={(delta) => { const ids = moveGoalIdsInScope(progress, item.goal.id, delta); if (ids) void change(() => store.reorder(ids)); }}
                    onDelete={() => remove(item.goal, goalText(item).name)}
                  />
                );
              })}
            </GoalScopeSectionCard>
          ))}
        </View>
      )}
      {period === 'week' && progress.length > 0 ? <ActionButton icon="copy-outline" variant="ghost" label={t('weeklyGoals.deriveOpen')} onPress={() => setDeriveOpen(true)} /> : null}
      <DeriveWeeklySheet visible={deriveOpen} daily={dailyGoals} weekly={progress.map((item) => item.goal)} onDerive={derive} onClose={() => setDeriveOpen(false)} />
      <DailyGoalSheet
        period={period}
        key={sheetOpen ? `open-${editing?.id ?? 'new'}` : 'closed'}
        visible={sheetOpen}
        initial={editing}
        goals={snapshot?.goals ?? []}
        onSave={save}
        onClose={() => setSheetOpen(false)}
      />
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  headActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  count: { fontFamily: fonts.display, fontSize: 28 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  stats: { fontSize: 14, flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  sectionsList: { gap: spacing.md },
});
