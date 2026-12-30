import { useCallback, useMemo, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../src/shared/components/Text';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  EmptyState,
  Heading,
  Icon,
  IconButton,
  Label,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  Stepper,
  Tag,
  TextField,
  tapFeedback,
} from '../src/shared/components/ui';
import { LoadError } from '../src/shared/components/LoadError';
import { HelpTopicButton } from '../src/shared/components/Help';
import { AnimatedProgressFill, StaggerReveal } from '../src/shared/components/Motion';
import { Sparkline } from '../src/shared/components/Sparkline';
import { Paged } from '../src/shared/components/paging';
import { pressable } from '../src/shared/components/pressable';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';
import { fonts } from '../src/shared/theme/typography';
import { radii } from '../src/shared/theme/tokens';
import { formatNumber } from '../src/shared/utils/format';
import { MAX_HARD_RPE, MIN_HARD_RPE } from '../src/domain/hardSets';
import { readHardRpe, writeHardRpe } from '../src/shared/settings/preferences';
import { getHardSetsRows } from '../src/features/analytics/repository';
import type { CompletedSetRow } from '../src/features/analytics/summary';
import {
  buildHardSetsAnalysis,
  UNCLASSIFIED_KEY,
  type HardSetModalityFilter,
  type HardSetModalitySplit,
  type HardSetsBreakdownItem,
  type HardSetsDimension,
  type HardSetsWeeklyBucket,
  type HardSetsWindow,
  type PinnedHardSetSummary,
} from '../src/features/analytics/hardSetsAnalysis';
import {
  isHardSetPinned,
  moveHardSetPin,
  pinId,
  readHardSetPins,
  toggleHardSetPin,
  writeHardSetPins,
  type HardSetPin,
} from '../src/features/analytics/hardSetsPins';
import { listExercises } from '../src/features/exercises/repository';
import { MOVEMENT_GROUPS, MOVEMENT_TAGS } from '../src/features/exercises/movementCatalog';
import { movementTagLabel } from '../src/features/exercises/ClassificationChoices';

const WINDOWS: HardSetsWindow[] = ['7d', '28d', '12w'];
const DIMENSIONS: HardSetsDimension[] = ['pattern', 'tag', 'exercise'];
const MODALITIES: HardSetModalityFilter[] = ['all', 'reps', 'hold', 'mobility'];

function formatLabelForItem(kind: HardSetsDimension, key: string, rawLabel: string, t: TFunction): string {
  if (kind === 'exercise') return rawLabel;
  if (key === UNCLASSIFIED_KEY) {
    return kind === 'tag' ? t('hardSetsAnalysis.untagged') : t('hardSetsAnalysis.otherPattern');
  }
  if (kind === 'tag') return movementTagLabel(key, t);
  return t(`movementPattern.${key}`, {
    defaultValue: t(`movement.groups.${key}`, { defaultValue: key }),
  });
}

function formatModalitySummary(split: HardSetModalitySplit, t: TFunction): string {
  const parts: string[] = [];
  if (split.reps > 0) parts.push(`${t('hardSetsAnalysis.modality.reps')} ${split.reps}`);
  if (split.hold > 0) parts.push(`${t('hardSetsAnalysis.modality.hold')} ${split.hold}`);
  if (split.mobility > 0) parts.push(`${t('hardSetsAnalysis.modality.mobility')} ${split.mobility}`);
  return parts.join(' · ');
}

function formatWeekShort(date: Date, locale: string): string {
  try {
    return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  } catch {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }
}

export default function HardSetsScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();

  const [rows, setRows] = useState<CompletedSetRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [exerciseList, setExerciseList] = useState<{ id: string; name: string }[]>([]);
  const [window, setWindow] = useState<HardSetsWindow>('7d');
  const [dimension, setDimension] = useState<HardSetsDimension>('pattern');
  const [modality, setModality] = useState<HardSetModalityFilter>('all');
  const [hardRpe, setHardRpe] = useState(readHardRpe);
  const [pins, setPins] = useState<HardSetPin[]>(readHardSetPins);

  const [rpeSheetOpen, setRpeSheetOpen] = useState(false);
  const [pinSheetOpen, setPinSheetOpen] = useState(false);
  const [pinSheetTab, setPinSheetTab] = useState<HardSetsDimension>('pattern');
  const [pinSearch, setPinSearch] = useState('');

  const load = useCallback(() => {
    setFailed(false);
    setHardRpe(readHardRpe());
    setPins(readHardSetPins());
    let active = true;
    void listExercises()
      .then((list) => {
        if (active) setExerciseList(list.map((ex) => ({ id: ex.id, name: ex.name })));
      })
      .catch(() => undefined);
    getHardSetsRows()
      .then((result) => {
        if (active) setRows(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => { active = false; };
  }, []);

  useFocusEffect(load);

  const exerciseNames = useMemo(
    () => new Map(exerciseList.map((item) => [item.id, item.name])),
    [exerciseList],
  );

  const analysis = useMemo(
    () => (rows ? buildHardSetsAnalysis(rows, { window, hardRpe, modality, pins, exerciseNames }) : null),
    [rows, window, hardRpe, modality, pins, exerciseNames],
  );

  const updatePins = (next: HardSetPin[]) => {
    tapFeedback('light');
    setPins(next);
    writeHardSetPins(next);
  };

  const handleTogglePin = (target: HardSetPin) => {
    updatePins(toggleHardSetPin(pins, target));
  };

  const handleMovePin = (index: number, delta: -1 | 1) => {
    updatePins(moveHardSetPin(pins, index, delta));
  };

  const handleChangeRpe = (next: number) => {
    setHardRpe(next);
    writeHardRpe(next);
  };

  // Merge history items with the full catalog so users can pin any pattern, tag, or exercise.
  const pinPickerItems = useMemo(() => {
    const query = pinSearch.trim().toLowerCase();
    const historyMap = new Map<string, number>();
    if (analysis) {
      for (const item of analysis.breakdowns[pinSheetTab]) {
        historyMap.set(item.key, item.count.hard);
      }
    }
    const entries = new Map<string, { key: string; label: string; hard: number }>();
    if (pinSheetTab === 'pattern') {
      for (const group of MOVEMENT_GROUPS) {
        entries.set(group.id, {
          key: group.id,
          label: formatLabelForItem('pattern', group.id, group.label, t),
          hard: historyMap.get(group.id) ?? 0,
        });
      }
    } else if (pinSheetTab === 'tag') {
      for (const tag of MOVEMENT_TAGS) {
        entries.set(tag, {
          key: tag,
          label: formatLabelForItem('tag', tag, tag, t),
          hard: historyMap.get(tag) ?? 0,
        });
      }
    } else {
      for (const ex of exerciseList) {
        entries.set(ex.id, {
          key: ex.id,
          label: ex.name,
          hard: historyMap.get(ex.id) ?? 0,
        });
      }
    }
    if (analysis) {
      for (const item of analysis.breakdowns[pinSheetTab]) {
        if (item.key === UNCLASSIFIED_KEY) continue;
        if (!entries.has(item.key)) {
          entries.set(item.key, {
            key: item.key,
            label: formatLabelForItem(pinSheetTab, item.key, item.label, t),
            hard: item.count.hard,
          });
        }
      }
    }
    const list = [...entries.values()].filter((item) => !query || item.label.toLowerCase().includes(query));
    return list.sort((a, b) => b.hard - a.hard || a.label.localeCompare(b.label));
  }, [analysis, exerciseList, pinSearch, pinSheetTab, t]);

  const breakdownItems = analysis ? analysis.breakdowns[dimension] : [];
  const topBreakdownHard = Math.max(1, ...breakdownItems.map((item) => item.count.hard));

  return (
    <Screen>
      <PageHeading
        title={t('hardSetsAnalysis.title')}
        subtitle={t('hardSetsAnalysis.subtitle', { rpe: formatNumber(hardRpe) })}
        action={(
          <View style={styles.headerActions}>
            <Pressable
              testID="hard-sets-threshold"
              accessibilityRole="button"
              onPress={() => setRpeSheetOpen(true)}
              style={pressable([styles.rpePill, { backgroundColor: palette.accentSoft, borderColor: palette.border }])}
            >
              <Text style={[styles.rpePillText, { color: palette.accentStrong }]}>
                {t('hardSetsAnalysis.thresholdPill', { rpe: formatNumber(hardRpe) })}
              </Text>
              <Icon name="options-outline" size={14} color={palette.accentStrong} />
            </Pressable>
            <HelpTopicButton
              title={t('hardSets.title')}
              sections={[{ body: t('hardSets.settingHint') }]}
            />
          </View>
        )}
      />

      <SegmentedControl<HardSetsWindow>
        value={window}
        onChange={setWindow}
        options={WINDOWS.map((id) => ({ value: id, label: t(`hardSetsAnalysis.window.${id}`) }))}
      />

      {!analysis ? (
        failed ? (
          <LoadError onRetry={() => { load(); }} />
        ) : (
          <>
            <SkeletonCard lines={4} />
            <SkeletonCard lines={3} />
            <SkeletonCard lines={4} />
          </>
        )
      ) : (
        <>
          <StaggerReveal delay={0}>
            <Card>
              <SectionTitle
                title={t('hardSetsAnalysis.summaryTitle')}
                action={<DeltaBadge delta={analysis.weekDelta} t={t} />}
              />
              <View style={styles.metrics}>
                <Metric
                  compact
                  label={t('hardSets.title')}
                  value={analysis.summary.rated > 0 ? analysis.summary.hard : '—'}
                />
                {largeText ? null : <View style={[styles.metricDivider, { backgroundColor: palette.border }]} />}
                <Metric
                  compact
                  label={t('progress.sets')}
                  value={analysis.summary.total}
                />
                {largeText ? null : <View style={[styles.metricDivider, { backgroundColor: palette.border }]} />}
                <Metric
                  compact
                  label={window === '7d' ? t('progress.sessions') : t('hardSetsAnalysis.avgPerWeek')}
                  value={window === '7d' ? analysis.sessions : formatNumber(analysis.avgPerWeek)}
                />
              </View>

              {analysis.summary.total > analysis.summary.rated ? (
                <Label>{t('hardSets.unrated', { count: analysis.summary.total - analysis.summary.rated })}</Label>
              ) : null}

              <View style={[styles.subSection, { borderTopColor: palette.border }]}>
                <Label>{t('hardSetsAnalysis.modalityTitle')}</Label>
                <ModalityBar split={analysis.split} />
                <ModalityLegend split={analysis.split} showPercent t={t} />
              </View>

              <View style={[styles.subSection, { borderTopColor: palette.border }]}>
                <Label>{t('hardSetsAnalysis.weeklyTrendTitle')}</Label>
                <WeeklyBars buckets={analysis.weeklyBuckets} locale={i18n.language} t={t} />
              </View>
            </Card>
          </StaggerReveal>

          <StaggerReveal delay={60}>
            <Card>
              <SectionTitle
                title={t('hardSetsAnalysis.pinnedTitle')}
                action={(
                  <Pressable
                    testID="hard-sets-open-pin-sheet"
                    accessibilityRole="button"
                    hitSlop={10}
                    onPress={() => { setPinSearch(''); setPinSheetOpen(true); }}
                    style={pressable(styles.inlineAction)}
                  >
                    <Icon name="add-circle-outline" size={18} color={palette.accentStrong} />
                    <Text style={[styles.inlineActionText, { color: palette.accentStrong }]}>
                      {t('hardSetsAnalysis.pinAction')}
                    </Text>
                  </Pressable>
                )}
              />

              {analysis.pinned.length === 0 ? (
                <View style={styles.pinnedEmpty}>
                  <Heading>{t('hardSetsAnalysis.pinnedEmptyTitle')}</Heading>
                  <Body>{t('hardSetsAnalysis.pinnedEmptyBody')}</Body>
                  {analysis.suggestedPins.length > 0 ? (
                    <View style={styles.suggestedWrap}>
                      <Label>{t('hardSetsAnalysis.suggestedTitle')}</Label>
                      <View style={styles.chipRow}>
                        {analysis.suggestedPins.map((item) => {
                          const label = formatLabelForItem(item.kind, item.key, item.label, t);
                          return (
                            <Chip
                              key={pinId({ kind: item.kind, key: item.key })}
                              icon="bookmark-outline"
                              label={`${label} (${item.count.hard})`}
                              onPress={() => handleTogglePin({ kind: item.kind, key: item.key })}
                            />
                          );
                        })}
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.pinnedList}>
                  {analysis.pinned.map((item, index) => (
                    <PinnedTrackerCard
                      key={pinId(item.pin)}
                      item={item}
                      index={index}
                      total={analysis.pinned.length}
                      t={t}
                      onOpen={() => {
                        if (item.pin.kind === 'exercise') {
                          router.push({ pathname: '/exercise/[id]', params: { id: item.pin.key } });
                        } else {
                          setDimension(item.pin.kind);
                        }
                      }}
                      onMoveUp={() => handleMovePin(index, -1)}
                      onMoveDown={() => handleMovePin(index, 1)}
                      onUnpin={() => handleTogglePin(item.pin)}
                    />
                  ))}
                </View>
              )}
            </Card>
          </StaggerReveal>

          <StaggerReveal delay={120}>
            <Card>
              <SectionTitle title={t('hardSetsAnalysis.breakdownTitle')} />
              <SegmentedControl<HardSetsDimension>
                value={dimension}
                onChange={setDimension}
                options={DIMENSIONS.map((id) => ({ value: id, label: t(`hardSetsAnalysis.dimension.${id}`) }))}
              />
              <View style={styles.chipRow}>
                {MODALITIES.map((id) => (
                  <Chip
                    key={id}
                    label={t(`hardSetsAnalysis.modality.${id}`)}
                    selected={modality === id}
                    onPress={() => setModality(id)}
                  />
                ))}
              </View>

              {analysis.summary.total === 0 ? (
                <EmptyState
                  icon="bar-chart-outline"
                  title={t('hardSetsAnalysis.emptyTitle')}
                  body={t('hardSetsAnalysis.emptyBody', { rpe: formatNumber(hardRpe) })}
                />
              ) : breakdownItems.length === 0 ? (
                <Body>{t('hardSetsAnalysis.breakdownEmpty')}</Body>
              ) : (
                <Paged items={breakdownItems} pageSize={10}>
                  {(shown) => shown.map((item, index) => (
                    <BreakdownRow
                      key={`${item.kind}:${item.key}`}
                      item={item}
                      first={index === 0}
                      maxHard={topBreakdownHard}
                      pinned={isHardSetPinned(pins, { kind: item.kind, key: item.key })}
                      t={t}
                      onOpen={() => {
                        if (item.kind === 'exercise') {
                          router.push({ pathname: '/exercise/[id]', params: { id: item.key } });
                        } else if (item.kind === 'pattern' && item.key !== UNCLASSIFIED_KEY) {
                          router.push({ pathname: '/stats', params: { metric: 'setsAtRpe' } });
                        }
                      }}
                      onTogglePin={() => handleTogglePin({ kind: item.kind, key: item.key })}
                    />
                  ))}
                </Paged>
              )}
            </Card>
          </StaggerReveal>
        </>
      )}

      <Sheet
        visible={rpeSheetOpen}
        onClose={() => setRpeSheetOpen(false)}
        title={t('hardSetsAnalysis.thresholdSheetTitle')}
        body={t('hardSets.settingHint')}
        footer={<ActionButton label={t('logger.done')} onPress={() => setRpeSheetOpen(false)} />}
      >
        <Stepper
          layout="row"
          label={t('hardSets.setting')}
          value={hardRpe}
          display={`RPE ${formatNumber(hardRpe)}+`}
          step={0.5}
          min={MIN_HARD_RPE}
          max={MAX_HARD_RPE}
          onChange={handleChangeRpe}
        />
      </Sheet>

      <Sheet
        visible={pinSheetOpen}
        onClose={() => setPinSheetOpen(false)}
        title={t('hardSetsAnalysis.pinSheetTitle')}
        body={t('hardSetsAnalysis.pinSheetBody')}
        footer={<ActionButton label={t('logger.done')} onPress={() => setPinSheetOpen(false)} />}
      >
        <SegmentedControl<HardSetsDimension>
          value={pinSheetTab}
          onChange={setPinSheetTab}
          options={DIMENSIONS.map((id) => ({ value: id, label: t(`hardSetsAnalysis.dimension.${id}`) }))}
        />
        <TextField
          value={pinSearch}
          onChangeText={setPinSearch}
          placeholder={t('hardSetsAnalysis.searchPlaceholder')}
          clearable
        />
        {pinPickerItems.length === 0 ? (
          <Body>{t('hardSetsAnalysis.searchEmpty')}</Body>
        ) : (
          <Paged items={pinPickerItems} pageSize={12}>
            {(shown) => shown.map((item, index) => {
              const target: HardSetPin = { kind: pinSheetTab, key: item.key };
              const pinned = isHardSetPinned(pins, target);
              return (
                <Pressable
                  key={pinId(target)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: pinned }}
                  onPress={() => handleTogglePin(target)}
                  style={pressable([
                    styles.pickerRow,
                    index > 0 && { borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth },
                  ])}
                >
                  <View style={styles.pickerText}>
                    <Text style={[styles.pickerName, { color: palette.text }]}>{item.label}</Text>
                    {item.hard > 0 ? (
                      <Label>{t('hardSets.short', { value: item.hard })}</Label>
                    ) : null}
                  </View>
                  <Icon
                    name={pinned ? 'bookmark' : 'bookmark-outline'}
                    size={20}
                    color={pinned ? palette.accentStrong : palette.textMuted}
                  />
                </Pressable>
              );
            })}
          </Paged>
        )}
      </Sheet>
    </Screen>
  );
}

function DeltaBadge({ delta, t }: { delta: number; t: TFunction }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const bg = delta > 0 ? palette.successSoft : delta < 0 ? palette.recordSoft : palette.surfaceMuted;
  const fg = delta > 0 ? palette.success : delta < 0 ? palette.warning : palette.textMuted;
  const text = delta > 0
    ? t('hardSetsAnalysis.deltaUp', { delta })
    : delta < 0
      ? t('hardSetsAnalysis.deltaDown', { delta: Math.abs(delta) })
      : t('hardSetsAnalysis.deltaSteady');
  return (
    <View style={[styles.deltaBadge, { backgroundColor: bg }]}>
      <Text style={[styles.deltaText, { color: fg }]}>{text}</Text>
    </View>
  );
}

function ModalityBar({ split, compact = false }: { split: HardSetModalitySplit; compact?: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const total = split.reps + split.hold + split.mobility;
  return (
    <View style={[compact ? styles.modalityBarCompact : styles.modalityBar, { backgroundColor: palette.surfaceMuted }]}>
      {total > 0 ? (
        <>
          {split.reps > 0 ? <View style={{ flex: split.reps, backgroundColor: palette.accent }} /> : null}
          {split.hold > 0 ? <View style={{ flex: split.hold, backgroundColor: palette.record }} /> : null}
          {split.mobility > 0 ? <View style={{ flex: split.mobility, backgroundColor: palette.success }} /> : null}
        </>
      ) : null}
    </View>
  );
}

function ModalityLegend({ split, showPercent = false, t }: { split: HardSetModalitySplit; showPercent?: boolean; t: TFunction }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const total = split.reps + split.hold + split.mobility;
  const pct = (value: number) => (showPercent && total > 0 ? ` (${Math.round((value / total) * 100)}%)` : '');
  const items = [
    { key: 'reps', color: palette.accent, value: split.reps },
    { key: 'hold', color: palette.record, value: split.hold },
    { key: 'mobility', color: palette.success, value: split.mobility },
  ];
  return (
    <View style={styles.legendRow}>
      {items.map((item) => (
        <View key={item.key} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: item.color }]} />
          <Text style={[styles.legendText, { color: item.value > 0 ? palette.text : palette.textMuted }]}>
            {`${t(`hardSetsAnalysis.modality.${item.key}`)} ${item.value}${pct(item.value)}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

function WeeklyBars({ buckets, locale, t }: { buckets: readonly HardSetsWeeklyBucket[]; locale: string; t: TFunction }) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const maxHard = Math.max(1, ...buckets.map((bucket) => bucket.count.hard));
  const compactLabels = buckets.length > 6 || largeText;
  return (
    <View style={styles.weeklyWrap}>
      <View style={styles.weeklyChart}>
        {buckets.map((bucket, index) => {
          const isCurrent = index === buckets.length - 1;
          const ratio = bucket.count.hard / maxHard;
          const barHeight = bucket.count.hard > 0 ? Math.max(8, Math.round(ratio * 56)) : 4;
          return (
            <View key={bucket.start.toISOString()} style={styles.weeklyCol}>
              <View style={styles.weeklyTrack}>
                {!compactLabels ? (
                  <Text style={[styles.weeklyCount, { color: isCurrent ? palette.text : palette.textMuted }]}>
                    {bucket.count.hard}
                  </Text>
                ) : null}
                <View
                  style={[
                    styles.weeklyFill,
                    {
                      height: barHeight,
                      backgroundColor: isCurrent
                        ? palette.accent
                        : bucket.count.hard > 0
                          ? palette.accentSoft
                          : palette.surfaceMuted,
                      borderColor: isCurrent ? palette.accent : palette.border,
                    },
                  ]}
                />
              </View>
              {!compactLabels ? (
                <Text numberOfLines={1} style={[styles.weeklyLabel, { color: isCurrent ? palette.text : palette.textMuted }]}>
                  {isCurrent ? t('hardSetsAnalysis.thisWeek') : formatWeekShort(bucket.start, locale)}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {compactLabels && buckets.length >= 2 ? (
        <View style={styles.denseAxis}>
          <Text style={[styles.weeklyLabel, { color: palette.textMuted }]}>
            {formatWeekShort(buckets[0].start, locale)}
          </Text>
          <Text style={[styles.weeklyLabel, { color: palette.text }]}>
            {`${t('hardSetsAnalysis.thisWeek')}: ${buckets[buckets.length - 1].count.hard}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function PinnedTrackerCard({
  item,
  index,
  total,
  t,
  onOpen,
  onMoveUp,
  onMoveDown,
  onUnpin,
}: {
  item: PinnedHardSetSummary;
  index: number;
  total: number;
  t: TFunction;
  onOpen: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onUnpin: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const title = formatLabelForItem(item.pin.kind, item.pin.key, item.label, t);
  const modalitySummary = formatModalitySummary(item.split, t);
  const sparkColor = item.delta > 0 ? palette.success : item.delta < 0 ? palette.warning : palette.accent;

  return (
    <View style={[styles.pinnedCard, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
      <View style={styles.pinnedHead}>
        <Pressable accessibilityRole="button" onPress={onOpen} style={pressable(styles.pinnedTitleArea)}>
          <Text style={[styles.pinnedTitle, { color: palette.text }]}>{title}</Text>
          <Tag color={palette.accentStrong}>{t(`hardSetsAnalysis.kind.${item.pin.kind}`)}</Tag>
        </Pressable>
        <View style={styles.pinnedActions}>
          {total > 1 ? (
            <>
              <IconButton
                icon="chevron-up"
                label={t('hardSetsAnalysis.moveUpLabel', { name: title })}
                tone="plain"
                size={40}
                disabled={index === 0}
                onPress={onMoveUp}
              />
              <IconButton
                icon="chevron-down"
                label={t('hardSetsAnalysis.moveDownLabel', { name: title })}
                tone="plain"
                size={40}
                disabled={index === total - 1}
                onPress={onMoveDown}
              />
            </>
          ) : null}
          <IconButton
            icon="bookmark"
            label={t('hardSetsAnalysis.unpinLabel', { name: title })}
            tone="plain"
            size={40}
            color={palette.accentStrong}
            onPress={onUnpin}
          />
        </View>
      </View>

      <Pressable accessibilityRole="button" onPress={onOpen} style={pressable(styles.pinnedBody)}>
        <View style={styles.pinnedMetricsRow}>
          <View style={styles.pinnedCountGroup}>
            <Text style={[styles.pinnedNumeral, { color: palette.text }]}>{item.count.hard}</Text>
            <View style={styles.pinnedMeta}>
              <Text style={[styles.pinnedSub, { color: palette.textMuted }]}>
                {t('hardSetsAnalysis.ofSets', { hard: item.count.hard, total: item.count.total })}
              </Text>
              <DeltaBadge delta={item.delta} t={t} />
            </View>
          </View>
          <Sparkline values={item.weeklySeries} color={sparkColor} />
        </View>

        <ModalityBar split={item.split} compact />
        <Text style={[styles.pinnedSplitText, { color: palette.textMuted }]}>
          {modalitySummary || t('hardSets.label', { count: 0 })}
        </Text>
      </Pressable>
    </View>
  );
}

function BreakdownRow({
  item,
  first,
  maxHard,
  pinned,
  t,
  onOpen,
  onTogglePin,
}: {
  item: HardSetsBreakdownItem;
  first: boolean;
  maxHard: number;
  pinned: boolean;
  t: TFunction;
  onOpen: () => void;
  onTogglePin: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const title = formatLabelForItem(item.kind, item.key, item.label, t);
  const modalitySummary = formatModalitySummary(item.split, t);
  const ratio = item.count.hard > 0 ? Math.min(1, item.count.hard / maxHard) : 0;

  return (
    <View style={[styles.breakdownRow, largeText && styles.breakdownRowLarge, !first && { borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={pressable(styles.breakdownMain)}>
        <View style={styles.breakdownTop}>
          <Text style={[styles.breakdownName, { color: palette.text }]}>{title}</Text>
          <Text style={[styles.breakdownCount, { color: item.count.hard > 0 ? palette.text : palette.textMuted }]}>
            {item.count.hard}
          </Text>
        </View>
        <AnimatedProgressFill progress={ratio} color={palette.accent} trackColor={palette.surfaceMuted} height={6} />
        <View style={styles.breakdownFooter}>
          <Text style={[styles.breakdownMeta, { color: palette.textMuted }]}>
            {t('hardSetsAnalysis.ofSets', { hard: item.count.hard, total: item.count.total })}
            {' · '}
            {t('hardSetsAnalysis.sessions', { count: item.sessions })}
            {modalitySummary ? ` · ${modalitySummary}` : ''}
          </Text>
        </View>
      </Pressable>
      <IconButton
        icon={pinned ? 'bookmark' : 'bookmark-outline'}
        label={pinned ? t('hardSetsAnalysis.unpinLabel', { name: title }) : t('hardSetsAnalysis.pinLabel', { name: title })}
        tone="plain"
        size={48}
        color={pinned ? palette.accentStrong : palette.textMuted}
        onPress={onTogglePin}
      />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rpePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  rpePillText: { fontFamily: fonts.semibold, fontSize: 13, fontVariant: ['tabular-nums'] },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  subSection: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  modalityBar: { flexDirection: 'row', height: 8, borderRadius: radii.small, overflow: 'hidden', gap: 2 },
  modalityBarCompact: { flexDirection: 'row', height: 6, borderRadius: radii.small, overflow: 'hidden', gap: 2 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontFamily: fonts.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  deltaBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.pill, alignSelf: 'flex-start' },
  deltaText: { fontFamily: fonts.semibold, fontSize: 12, fontVariant: ['tabular-nums'] },
  weeklyWrap: { gap: 8 },
  weeklyChart: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingTop: 4 },
  weeklyCol: { flex: 1, alignItems: 'center', gap: 4 },
  weeklyTrack: { width: '100%', minHeight: 72, justifyContent: 'flex-end', alignItems: 'center', gap: 4 },
  weeklyFill: { width: '100%', borderRadius: radii.small, borderWidth: StyleSheet.hairlineWidth },
  weeklyCount: { fontFamily: fonts.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  weeklyLabel: { fontFamily: fonts.mono, fontSize: 12 },
  denseAxis: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  inlineAction: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingHorizontal: 4 },
  inlineActionText: { fontFamily: fonts.semibold, fontSize: 14 },
  pinnedEmpty: { gap: 8 },
  suggestedWrap: { gap: 8, paddingTop: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pinnedList: { gap: 12 },
  pinnedCard: { borderRadius: radii.surface, borderWidth: 1, padding: 12, gap: 8 },
  pinnedHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pinnedTitleArea: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 48 },
  pinnedTitle: { fontFamily: fonts.semibold, fontSize: 16, flexShrink: 1 },
  pinnedActions: { flexDirection: 'row', alignItems: 'center' },
  pinnedBody: { gap: 8 },
  pinnedMetricsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  pinnedCountGroup: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  pinnedNumeral: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, fontVariant: ['tabular-nums'] },
  pinnedMeta: { gap: 4 },
  pinnedSub: { fontFamily: fonts.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  pinnedSplitText: { fontFamily: fonts.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  breakdownRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  breakdownRowLarge: { flexDirection: 'column', alignItems: 'stretch' },
  breakdownMain: { flex: 1, gap: 8, minHeight: 48, justifyContent: 'center' },
  breakdownTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  breakdownName: { flexGrow: 1, flexShrink: 1, fontFamily: fonts.semibold, fontSize: 15 },
  breakdownCount: { fontFamily: fonts.display, fontSize: 22, lineHeight: 24, fontVariant: ['tabular-nums'] },
  barTrack: { height: 6, borderRadius: radii.small, overflow: 'hidden' },
  breakdownFooter: { flexDirection: 'row', flexWrap: 'wrap' },
  breakdownMeta: { fontFamily: fonts.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, paddingVertical: 8 },
  pickerText: { flex: 1, gap: 2 },
  pickerName: { fontFamily: fonts.semibold, fontSize: 15 },
});
