import { ShowMore, usePagedSections } from '../../shared/components/paging';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TextInput } from '../../shared/components/AppTextInput';
import type { Exercise } from '../../db/schema';
import { ActionButton, Chip, EmptyState, Icon, IconButton, Label, ListGroup, ListRow } from '../../shared/components/ui';
import { iconForCategory } from '../../shared/components/categoryIcons';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { fonts } from '../../shared/theme/typography';
import { EXERCISE_CATEGORIES } from './categories';
import { LIST_COMPRESSED_KEY } from '../../shared/settings/preferences';
import { useBooleanPreference } from '../../shared/settings/useBooleanPreference';
import { listExercises, setExerciseFavourite } from './repository';
import { exerciseMovementTags } from './movementCatalog';
import { movementTagLabel } from './ClassificationChoices';
import { groupExercises } from './groupExercises';
import { ExerciseGroupingControls, ExerciseGroupingHeader, useExerciseGrouping } from './ExerciseGrouping';
import { MAX_FONT_SCALE } from '../../shared/theme/scale';
import { radii, spacing } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';

const categories = ['all', ...EXERCISE_CATEGORIES] as const;
type CategoryFilter = (typeof categories)[number];

/** Searchable exercise library with category and favourite filters. */
export function LibraryView() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);
  const [items, setItems] = useState<Exercise[]>([]);
  const { grouping } = useExerciseGrouping();
  const sections = useMemo(() => groupExercises(items, grouping), [items, grouping]);
  const [loadedFilter, setLoadedFilter] = useState<string | null>(null);
  // Typing stays responsive: the list follows the query once React has time, not on every keystroke.
  const search = useDeferredValue(query);
  const filterKey = JSON.stringify([search, category, favouritesOnly]);
  const filtered = query.trim().length > 0 || category !== 'all' || favouritesOnly;
  // A big library renders 40 exercises at a time; a new search or filter starts from the top.
  const page = usePagedSections(sections, 40, `${filterKey}:${JSON.stringify(grouping)}`);

  useFocusEffect(useCallback(() => {
    let current = true;
    void listExercises({ query: search, category: category === 'all' ? undefined : category, favouritesOnly })
      .then((results) => {
        if (current) {
          setItems(results);
          setLoadedFilter(filterKey);
        }
    });
    return () => { current = false; };
  }, [search, category, favouritesOnly, filterKey]));

  const toggleFavourite = async (exercise: Exercise) => {
    await setExerciseFavourite(exercise.id, !exercise.favourite);
    const results = await listExercises({ query, category: category === 'all' ? undefined : category, favouritesOnly });
    setItems(results);
  };

  // The library holds a few movements twice (on their own and as a step of a progression): the kind tells them apart.
  const repeated = repeatedNames(items);
  const kindOf = (exercise: Exercise) => (exercise.level ? t('progression.level', { number: exercise.level }) : t(exercise.isCustom ? 'exercise.custom' : 'exercise.foundation'));
  const exerciseRow = (exercise: Exercise) => (
    <ListRow
      key={exercise.id}
      icon={barebone ? undefined : iconForCategory(exercise.category)}
      title={exercise.name}
      subtitle={barebone ? (repeated.has(exercise.name) ? kindOf(exercise) : undefined) : [t(`library.category.${exercise.category}`), t(`metric.${exercise.metric}`), exercise.level ? t('progression.level', { number: exercise.level }) : null, exerciseMovementTags(exercise).map((tag) => movementTagLabel(tag, t)).join(', ')].filter(Boolean).join(' · ')}
      onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: exercise.id } })}
      trailing={barebone ? undefined : (
        <Pressable accessibilityRole="button" accessibilityLabel={exercise.favourite ? t('library.removeFavourite') : t('library.addFavourite')} onPress={() => void toggleFavourite(exercise)} hitSlop={12} style={pressable(styles.star)}>
          <Icon name={exercise.favourite ? 'star' : 'star-outline'} size={20} color={exercise.favourite ? palette.record : palette.textMuted} />
        </Pressable>
      )}
    />
  );

  return (
    <>
      <View style={[styles.searchBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Icon name="search" size={18} color={palette.textMuted} />
        <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityLabel={t('library.search')}
          value={query}
          onChangeText={setQuery}
          placeholder={t('library.search')}
          placeholderTextColor={palette.textMuted}
          style={[styles.search, { color: palette.text }]}
        />
        {query.length > 0 ? <IconButton icon="close-circle" tone="plain" size={36} label={t('common.clear')} onPress={() => setQuery('')} /> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categories} style={styles.chipRow}>
        <Chip icon="list-outline" label={t('programsList.barebone')} selected={barebone} onPress={() => toggleBarebone()} />
        <Chip icon={favouritesOnly ? 'star' : 'star-outline'} label={t('library.favourites')} selected={favouritesOnly} onPress={() => setFavouritesOnly(!favouritesOnly)} />
        {categories.map((value) => (
          <Chip key={value} label={t(`library.category.${value}`)} selected={value === category} onPress={() => setCategory(value)} />
        ))}
      </ScrollView>
      <ExerciseGroupingControls />
      <Label>{t('library.results', { count: items.length })} · {t('library.offline')}</Label>
      {loadedFilter === null ? <ActivityIndicator color={palette.accentStrong} /> : items.length === 0 ? (
        <EmptyState
          icon="search-outline"
          title={t('library.empty')}
          body={t('library.emptyBody')}
          action={filtered ? <ActionButton secondary label={t('compare.clearFilters')} onPress={() => { setQuery(''); setCategory('all'); setFavouritesOnly(false); }} /> : undefined}
        />
      ) : (
        <>
          {page.shown.map((section) => (
            <View key={section.id} style={styles.group}>
              <ExerciseGroupingHeader path={section.path} count={section.total} />
              <ListGroup>{section.items.map(exerciseRow)}</ListGroup>
            </View>
          ))}
          <ShowMore remaining={page.remaining} onPress={page.more} />
        </>
      )}
    </>
  );
}

/** Names carried by more than one exercise of the list. */
function repeatedNames(items: readonly Exercise[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { name } of items) (seen.has(name) ? twice : seen).add(name);
  return twice;
}

const baseStyles = StyleSheet.create({
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: spacing.md, borderWidth: 1, borderRadius: radii.control, minHeight: 52 },
  search: { flex: 1, minHeight: 48, fontFamily: fonts.body, fontSize: 16, outlineWidth: 0 },
  chipRow: { marginHorizontal: -spacing.page },
  categories: { gap: 8, paddingHorizontal: spacing.page },
  star: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  group: { gap: 12 },
});
