import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../src/shared/components/Text';
import { PastWorkoutFlow } from '../../src/features/session/PastWorkoutFlow';
import { getActiveWorkout, listWorkoutsBetween, listWorkoutsPage, listWorkoutStarts } from '../../src/features/session/repository';
import type { WorkoutHistoryItem } from '../../src/features/session/repository';
import { WorkoutLogRow } from '../../src/features/session/WorkoutLogRow';
import { displayWorkoutName } from '../../src/features/session/workoutName';
import { ActionButton, ActionCell, ActionRow, Body, Card, Chip, EmptyState, Heading, IconButton, Label, PageHeading, Screen, SkeletonCard, SkeletonList, TextField, tapFeedback } from '../../src/shared/components/ui';
import { LOG_BAREBONE_KEY } from '../../src/shared/settings/preferences';
import { useBooleanPreference } from '../../src/shared/settings/useBooleanPreference';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';
import { fonts } from '../../src/shared/theme/typography';
import { dateKey } from '../../src/shared/utils/date';
import { radii } from '../../src/shared/theme/tokens';
import { pressable } from '../../src/shared/components/pressable';

/** Workouts read from the database per page, so years of training load as fast as a week. */
const PAGE_SIZE = 30;

export default function LogScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [workouts, setWorkouts] = useState<WorkoutHistoryItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [activeWorkoutId, setActiveWorkoutId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // The calendar shows one week until opened to the whole month; `anchor` is a day in the shown range.
  const [anchor, setAnchor] = useState(() => new Date());
  const [monthOpen, setMonthOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [dayWorkouts, setDayWorkouts] = useState<WorkoutHistoryItem[] | null>(null);
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(new Map());
  const [pastOpen, setPastOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [barebone, toggleBarebone] = useBooleanPreference(LOG_BAREBONE_KEY, true);
  const [todayKey] = useState(() => dateKey(new Date()));
  // Date keys are YYYY-MM-DD, so they compare as strings.
  const selectedIsFuture = selectedDate !== null && selectedDate > todayKey;

  const rangeStart = dateKey(monthOpen ? monthGrid(anchor)[0] : weekOf(anchor)[0]);
  const rangeLength = monthOpen ? 42 : 7;
  // How many workouts are loaded, so a reload on focus keeps the pages already opened.
  const loaded = useRef(0);

  /** Reloads what is on screen: the loaded workouts, the calendar's dots and the picked day. */
  const refresh = useCallback(async (start: string, length: number, day: string | null) => {
    const size = Math.max(PAGE_SIZE, loaded.current);
    const [page, active, starts, onDay] = await Promise.all([
      listWorkoutsPage(size),
      getActiveWorkout(),
      listWorkoutStarts(dayStart(start), dayStart(start, length)),
      day ? listWorkoutsBetween(dayStart(day), dayStart(day, 1)) : Promise.resolve(null),
    ]);
    loaded.current = page.length;
    setWorkouts(page);
    setHasMore(page.length === size);
    setActiveWorkoutId(active?.id ?? null);
    const next = new Map<string, number>();
    for (const started of starts) next.set(dateKey(started), (next.get(dateKey(started)) ?? 0) + 1);
    setCounts(next);
    setDayWorkouts(onDay);
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { void refresh(rangeStart, rangeLength, selectedDate); }, [refresh, rangeStart, rangeLength, selectedDate]));

  const loadMore = async () => {
    const last = workouts[workouts.length - 1];
    if (!last) return;
    const page = await listWorkoutsPage(PAGE_SIZE, { startedAt: last.startedAt, id: last.id });
    loaded.current += page.length;
    setWorkouts((current) => [...current, ...page]);
    setHasMore(page.length === PAGE_SIZE);
  };

  const calendarDays = monthOpen ? monthGrid(anchor) : weekOf(anchor);
  const todayVisible = calendarDays.some((date) => dateKey(date) === todayKey);
  const locale = i18n.language.startsWith('it') ? 'it-IT' : 'en-US';
  const monthLabel = anchor.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const weekdayLabels = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const step = (direction: 1 | -1) => setAnchor((current) => monthOpen
    ? new Date(current.getFullYear(), current.getMonth() + direction, 1)
    : new Date(current.getFullYear(), current.getMonth(), current.getDate() + 7 * direction));
  const needle = query.trim().toLocaleLowerCase();
  const shown = selectedDate
    ? dayWorkouts ?? []
    : needle
      ? workouts.filter((workout) => displayWorkoutName(workout.name, t('log.pastName')).toLocaleLowerCase().includes(needle))
      : workouts;
  // Month headers over the rows, like the exercise history.
  const months = groupByMonth(shown, locale);

  return (
    <Screen>
      <PageHeading title={t('log.title')} subtitle={t('log.subtitle')} />
      <ActionRow>
        <ActionCell icon={activeWorkoutId ? 'play' : 'add'} label={t(activeWorkoutId ? 'common.resumeWorkout' : 'common.startWorkout')} onPress={() => router.push({ pathname: '/workout/[id]', params: { id: activeWorkoutId ?? 'new' } })} />
        <ActionCell
          label={selectedDate && !selectedIsFuture ? t('log.addPastOnShort', { date: new Date(`${selectedDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) }) : t('log.addPastShort')}
          secondary
          onPress={() => setPastOpen(true)}
        />
      </ActionRow>
      {workouts.length === 0 && loading ? (
        <>
          <SkeletonCard lines={3} />
          <SkeletonList rows={4} />
        </>
      ) : workouts.length === 0 && !loading ? (
        <EmptyState icon="calendar-clear-outline" title={t('log.empty')} body={t('log.emptyBody')} />
      ) : workouts.length > 0 ? (
        <>
          <Card style={styles.calendar}>
            <View style={styles.calendarHeader}>
              <IconButton icon="chevron-back" label={monthOpen ? t('log.previousMonth') : t('log.previousWeek')} onPress={() => step(-1)} />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: monthOpen }}
                accessibilityLabel={`${monthLabel}, ${monthOpen ? t('log.hideMonth') : t('log.showMonth')}`}
                onPress={() => { tapFeedback('selection'); setMonthOpen((open) => !open); }}
                style={({ pressed }) => [styles.monthToggle, pressed && { opacity: 0.7 }]}
              >
                <Heading style={styles.monthTitle}>{monthLabel}</Heading>
                <Text style={[styles.monthHint, { color: palette.accentStrong }]}>{monthOpen ? t('log.hideMonth') : t('log.showMonth')}</Text>
              </Pressable>
              <IconButton icon="chevron-forward" label={monthOpen ? t('log.nextMonth') : t('log.nextWeek')} onPress={() => step(1)} />
            </View>
            <View style={styles.calendarGrid}>
              {weekdayLabels.map((day) => <Text key={day} numberOfLines={1} adjustsFontSizeToFit style={[styles.weekday, { color: palette.textMuted }]}>{largeText ? t(`log.weekdays.${day}`).charAt(0) : t(`log.weekdays.${day}`)}</Text>)}
              {calendarDays.map((date) => {
                const key = dateKey(date);
                const count = counts.get(key) ?? 0;
                const selected = selectedDate === key;
                const inMonth = !monthOpen || date.getMonth() === anchor.getMonth();
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={t('log.calendarDayLabel', { date: date.toLocaleDateString(locale), count })}
                    accessibilityState={{ selected }}
                    onPress={() => { tapFeedback('selection'); setSelectedDate(selected ? null : key); }}
                    hitSlop={DAY_HIT_SLOP}
                    style={({ pressed }) => [styles.day, selected && { backgroundColor: palette.accent }, key === todayKey && !selected && { borderWidth: 1, borderColor: palette.border }, pressed && { opacity: 0.7 }]}
                  >
                    <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.dayNumber, { color: selected ? palette.accentText : inMonth ? palette.text : palette.textMuted }]}>{date.getDate()}</Text>
                    <View style={[styles.dayDot, { backgroundColor: count > 0 ? (selected ? palette.accentText : palette.accentStrong) : 'transparent' }]} />
                  </Pressable>
                );
              })}
            </View>
            {selectedDate || !todayVisible ? (
              <View style={styles.calendarFooter}>
                {selectedDate ? (
                  <Body>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</Body>
                ) : <View />}
                <View style={styles.calendarFooterActions}>
                  {!todayVisible ? (
                    <Pressable accessibilityRole="button" hitSlop={12} onPress={() => { setAnchor(new Date()); setSelectedDate(null); }} style={pressable()}>
                      <Text style={[styles.clear, { color: palette.accentStrong }]}>{t('log.jumpToday')}</Text>
                    </Pressable>
                  ) : null}
                  {selectedDate ? (
                    <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setSelectedDate(null)} style={pressable()}>
                      <Text style={[styles.clear, { color: palette.accentStrong }]}>{t('log.clearDate')}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </Card>
          {!selectedDate ? (
            <TextField
              clearable
              value={query}
              onChangeText={setQuery}
              placeholder={t('log.search')}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
          ) : null}
          {selectedDate && dayWorkouts && dayWorkouts.length === 0 ? (
            <View style={styles.emptyDay}>
              <Body style={styles.center}>{t('log.noWorkoutsOnDate')}</Body>
              {!selectedIsFuture ? (
                <ActionButton
                  icon="time-outline"
                  secondary
                  label={t('log.addPastOnDate', { date: new Date(`${selectedDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) })}
                  onPress={() => setPastOpen(true)}
                />
              ) : null}
            </View>
          ) : null}
          {!selectedDate && needle && shown.length === 0 ? (
            <EmptyState
              icon="search-outline"
              title={t('programsList.noMatches')}
              body={t('programsList.noMatchesBody')}
              action={<ActionButton secondary label={t('compare.clearFilters')} onPress={() => setQuery('')} />}
            />
          ) : null}
          {months.map((month, position) => (
            <View key={month.label} style={styles.month}>
              <View style={styles.monthHead}>
                <Label style={styles.monthLabel}>{month.label}</Label>
                {position === 0 ? <Chip icon="list-outline" label={t('programsList.barebone')} selected={barebone} onPress={() => toggleBarebone()} /> : null}
              </View>
              <View style={[styles.rows, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                {month.items.map((workout, index) => (
                  <WorkoutLogRow
                    key={workout.id}
                    workout={workout}
                    locale={locale}
                    first={index === 0}
                    sameDay={index > 0 && dateKey(month.items[index - 1].startedAt) === dateKey(workout.startedAt)}
                    barebone={barebone}
                  />
                ))}
              </View>
            </View>
          ))}
          {selectedDate || !hasMore ? null : <ActionButton variant="ghost" icon="chevron-down" label={t('common.showMore')} onPress={() => void loadMore()} />}
        </>
      ) : null}
      <PastWorkoutFlow visible={pastOpen} dateKey={selectedIsFuture ? null : selectedDate} onClose={() => setPastOpen(false)} />
    </Screen>
  );
}

const DAY_HIT_SLOP = { left: 3, right: 3 };

const baseStyles = StyleSheet.create({
  center: { textAlign: 'center' },
  calendar: { gap: 8, paddingVertical: 12 },
  calendarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthToggle: { flex: 1, alignItems: 'center', minHeight: 48, justifyContent: 'center' },
  monthTitle: { textAlign: 'center', textTransform: 'capitalize', fontSize: 18 },
  monthHint: { fontFamily: fonts.semibold, fontSize: 12 },
  // The grid reaches into the card's padding so each of the seven columns is as wide as possible;
  // DAY_HIT_SLOP brings every day to a 48 dp target even at the largest interface size.
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -12 },
  weekday: { width: '14.2857%', minHeight: 24, textAlign: 'center', textAlignVertical: 'center', fontSize: 12, fontFamily: fonts.semibold },
  day: { width: '14.2857%', minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.control },
  dayNumber: { fontFamily: fonts.medium, fontSize: 15 },
  dayDot: { width: 5, height: 5, borderRadius: 3, marginTop: 3 },
  calendarFooter: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 32, paddingHorizontal: 4 },
  calendarFooterActions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  emptyDay: { gap: 10 },
  clear: { fontFamily: fonts.semibold, fontSize: 14 },
  month: { gap: 6 },
  monthHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  monthLabel: { textTransform: 'capitalize', paddingHorizontal: 4 },
  // Rows sit on a surface, not on the dot grid: a list this long has to be easy to scan.
  rows: { borderWidth: 1, borderRadius: radii.surface, overflow: 'hidden' },
});

/** Consecutive workouts of the same month under one label, newest month first. */
function groupByMonth(items: readonly WorkoutHistoryItem[], locale: string): { label: string; items: WorkoutHistoryItem[] }[] {
  const groups: { label: string; items: WorkoutHistoryItem[] }[] = [];
  for (const workout of items) {
    const label = workout.startedAt.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(workout);
    else groups.push({ label, items: [workout] });
  }
  return groups;
}


/** Local midnight of a YYYY-MM-DD day, moved by `days`. */
function dayStart(key: string, days = 0): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day + days);
}

/** Monday to Sunday of the week holding `date`. */
function weekOf(date: Date): Date[] {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index));
}

/** The six weeks shown for the month holding `date`, Monday first. */
function monthGrid(date: Date): Date[] {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => new Date(first.getFullYear(), first.getMonth(), index - offset + 1));
}
