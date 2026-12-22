import { ShowMore, usePagedSections } from '../../shared/components/paging';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { TextInput } from '../../shared/components/AppTextInput';
import { useAppInsets } from '../../shared/layout/useAppInsets';
import { ActionButton, Body, Chip, EmptyState, Heading, Icon, IconButton, Label, ListRow, tapFeedback } from '../../shared/components/ui';
import { KeyboardScroll } from '../../shared/components/keyboard';
import { iconForCategory } from '../../shared/components/categoryIcons';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { EXERCISE_CATEGORIES } from './categories';
import { listExercises } from './repository';
import { openExercisePage } from './openExercise';
import { exerciseMovementTags } from './movementCatalog';
import { movementTagLabel } from './ClassificationChoices';
import { groupExercises } from './groupExercises';
import { ExerciseGroupingControls, ExerciseGroupingHeader, useExerciseGrouping } from './ExerciseGrouping';
import { useAnimationSettings } from '../../shared/settings/AnimationProvider';
import { MAX_FONT_SCALE } from '../../shared/theme/scale';
import { radii } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';

export type ExerciseChoice = {
  id: string; name: string; metric: string; category: string; extraCategories: string; level: number | null;
  movementGroup?: string | null; movementTag?: string | null; movementTags?: string | null;
};

const CATEGORIES = EXERCISE_CATEGORIES;

/** Full-screen exercise search with category filters and an optional "create" entry. */
export function ExercisePicker({ visible, title, subtitle, initialCategory = null, initialQuery = '', include, selected, onChoose, onCreate, onClose }: {
  visible: boolean;
  title: string;
  subtitle?: string;
  initialCategory?: string | null;
  /** What the search starts with each time the picker opens, e.g. a quick-add name that matched nothing. */
  initialQuery?: string;
  /** Limits the list, e.g. to exercises measured like another one. */
  include?: (choice: ExerciseChoice) => boolean;
  /** Pick several: a tap toggles an exercise (marked when in this set) and the picker stays open until Done. */
  selected?: ReadonlySet<string>;
  onChoose: (choice: ExerciseChoice) => void;
  /** Called with what was typed in the search, so the new exercise can start with that name. */
  onCreate?: (typed: string) => void;
  onClose: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const insets = useAppInsets();
  const { speed, reducedMotion } = useAnimationSettings();
  const [query, setQuery] = useState(visible ? initialQuery : '');
  const [category, setCategory] = useState<string | null>(initialCategory);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [choices, setChoices] = useState<ExerciseChoice[]>([]);
  const { grouping } = useExerciseGrouping();
  // Each opening starts from `initialQuery`, even when the last one was closed by another way.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setQuery(initialQuery); setCategory(initialCategory); setFavouritesOnly(false); }
  }

  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    void listExercises({ query, favouritesOnly }).then((items) => {
      if (mounted) setChoices(items.map(({ id, name, metric, category: itemCategory, extraCategories, level, movementGroup, movementTag, movementTags }) => ({ id, name, metric, category: itemCategory, extraCategories, level, movementGroup, movementTag, movementTags })));
    });
    return () => { mounted = false; };
  }, [visible, query, favouritesOnly]);

  // Every opening starts from a clean search: leaving the picker clears what was typed.
  const leave = (action: () => void) => () => { setQuery(''); setCategory(initialCategory); setFavouritesOnly(false); action(); };
  const filtered = useMemo(() => choices.filter((choice) => !include || include(choice)).filter((choice) => !category || choice.category === category || choice.extraCategories.includes(`"${category}"`)), [choices, include, category]);
  const sections = useMemo(() => groupExercises(filtered, grouping), [filtered, grouping]);
  // 40 exercises at a time; a new search or category starts from the top.
  const describe = (exercise: ExerciseChoice) => [t(`library.category.${exercise.category}`), t(`metric.${exercise.metric}`), exercise.level ? t('progression.level', { number: exercise.level }) : null, exerciseMovementTags(exercise).map((tag) => movementTagLabel(tag, t)).join(', ')].filter(Boolean).join(' · ');
  const page = usePagedSections(sections, 40, `${query}:${category}:${favouritesOnly}:${JSON.stringify(grouping)}:${visible}`);

  const filters = (
    <>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Heading style={styles.title}>{title}</Heading>
          {subtitle ? <Body>{subtitle}</Body> : null}
        </View>
        <IconButton icon="close" label={t('workout.close')} onPress={leave(onClose)} />
      </View>
      <View style={[styles.searchBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Icon name="search" size={18} color={palette.textMuted} />
        <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityLabel={t('workout.search')}
          placeholder={t('workout.search')}
          placeholderTextColor={palette.textMuted}
          value={query}
          onChangeText={setQuery}
          style={[styles.searchInput, { color: palette.text }]}
        />
        {query.length > 0 ? <IconButton icon="close-circle" tone="plain" size={36} label={t('common.clear')} onPress={() => setQuery('')} /> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chips}>
        <Chip label={t('logger.filterAll')} selected={category === null} onPress={() => setCategory(null)} />
        <Chip icon={favouritesOnly ? 'star' : 'star-outline'} label={t('library.favourites')} selected={favouritesOnly} onPress={() => setFavouritesOnly((current) => !current)} />
        {CATEGORIES.map((item) => <Chip key={item} label={t(`library.category.${item}`)} selected={category === item} onPress={() => setCategory(item)} />)}
      </ScrollView>
    </>
  );

  return (
    <Modal visible={visible} animationType={reducedMotion || speed === 'off' ? 'none' : speed === 'fast' ? 'fade' : 'slide'} onRequestClose={leave(onClose)} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.root, { backgroundColor: palette.background, paddingTop: Math.max(insets.top, 14) + 10 }]}>
        {largeText ? null : filters}
        <KeyboardScroll style={styles.flex} contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}>
          {largeText ? filters : null}
          {onCreate ? <ListRow icon="create-outline" title={query.trim() ? t('logger.createNamed', { name: query.trim() }) : t('logger.createExercise')} subtitle={query.trim() ? t('logger.createNamedHint') : undefined} onPress={() => { const typed = query.trim(); leave(() => onCreate(typed))(); }} /> : null}
          <View style={styles.controls}>
            <ExerciseGroupingControls />
            <Label>{t('library.results', { count: filtered.length })}</Label>
          </View>
          {page.shown.map((section) => <View key={section.id} style={styles.group}>
            {section.path.length ? <View style={styles.groupHeader}><ExerciseGroupingHeader path={section.path} count={section.total} /></View> : null}
            {section.items.map((exercise) => selected ? (
            <ListRow
              key={exercise.id}
              icon={iconForCategory(exercise.category)}
              title={exercise.name}
              subtitle={describe(exercise)}
              selected={selected.has(exercise.id)}
              onPress={() => onChoose(exercise)}
            />
            ) : (
            <ListRow
              key={exercise.id}
              icon={iconForCategory(exercise.category)}
              title={exercise.name}
              subtitle={describe(exercise)}
              onPress={leave(() => onChoose(exercise))}
              // Long press opens the exercise page; the picker closes so the page is not hidden behind it.
              onLongPress={leave(() => { onClose(); openExercisePage(exercise.id); })}
              longPressLabel={t('logger.openExercise')}
              // The add icon sits beside the row's touch area, so it needs its own press handler.
              trailing={(
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('logger.addNamed', { name: exercise.name })}
                  hitSlop={10}
                  onPress={leave(() => { tapFeedback(); onChoose(exercise); })} style={pressable()}
                >
                  <Icon name="add-circle" size={28} color={palette.accentStrong} />
                </Pressable>
              )}
            />
            ))}
          </View>)}
          {filtered.length === 0 && (query.trim().length > 0 || category !== null || favouritesOnly) ? (
            <EmptyState
              icon="search-outline"
              title={t('library.empty')}
              body={t('library.emptyBody')}
              action={<ActionButton secondary label={t('compare.clearFilters')} onPress={() => { setQuery(''); setCategory(null); setFavouritesOnly(false); }} />}
            />
          ) : null}
          <ShowMore remaining={page.remaining} onPress={page.more} />
        </KeyboardScroll>
        {selected ? (
          <View style={[styles.done, { borderColor: palette.border, backgroundColor: palette.background, paddingBottom: insets.bottom + 12 }]}>
            <ActionButton icon="checkmark" label={t('logger.doneCount', { count: selected.size })} onPress={leave(onClose)} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const baseStyles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 20 },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginTop: 16, paddingHorizontal: 14, borderWidth: 1, borderRadius: radii.control, minHeight: 50 },
  searchInput: { flex: 1, fontFamily: fonts.body, fontSize: 16, minHeight: 48, outlineWidth: 0 },
  chipScroll: { flexGrow: 0, flexShrink: 0, marginTop: 12 },
  chips: { gap: 8, paddingHorizontal: 20, paddingVertical: 4, alignItems: 'center' },
  list: { paddingHorizontal: 8, paddingTop: 8 },
  controls: { paddingHorizontal: 12, paddingVertical: 12, gap: 12 },
  group: { marginBottom: 12 },
  done: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12 },
  groupHeader: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4 },
});
