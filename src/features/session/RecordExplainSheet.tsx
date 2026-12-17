import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { RecordKind, SetRecord } from '../analytics/records';
import { ActionButton, Body, Icon, Sheet, Tag, Text } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { formatClock, formatNumber } from '../../shared/utils/format';

function formatRecordMetric(kind: RecordKind, value: number, t: (k: string, o?: Record<string, unknown>) => string): string {
  switch (kind) {
    case 'repsAtLoad':
      return t('records.reps', { count: Math.round(value) });
    case 'holdAtLoad':
    case 'shorterRest':
      return formatClock(Math.round(value));
    case 'loadAtReps':
    case 'e1rm':
    case 'lessAssist':
      return `${formatNumber(Math.round(value * 10) / 10)} kg`;
  }
}

function formatRecordDelta(kind: RecordKind, value: number, previous: number, t: (k: string, o?: Record<string, unknown>) => string): string {
  const diff = value - previous;
  switch (kind) {
    case 'repsAtLoad':
      return `+${t('records.reps', { count: Math.max(1, Math.round(diff)) })}`;
    case 'holdAtLoad':
      return `+${formatClock(Math.max(1, Math.round(diff)))}`;
    case 'shorterRest':
      return `−${formatClock(Math.max(1, Math.round(previous - value)))}`;
    case 'lessAssist':
      return `−${formatNumber(Math.max(0.1, Math.round((previous - value) * 10) / 10))} kg`;
    case 'loadAtReps':
    case 'e1rm':
      return `+${formatNumber(Math.max(0.1, Math.round(diff * 10) / 10))} kg`;
  }
}

export function RecordExplainSheet({
  visible,
  exerciseName,
  setLabel,
  records,
  onClose,
}: {
  visible: boolean;
  exerciseName: string;
  setLabel: string;
  records: readonly SetRecord[];
  onClose: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('records.prExplainTitle')}
      subtitle={t('records.prExplainSubtitle', { exercise: exerciseName, set: setLabel })}
    >
      <View style={styles.list}>
        {records.map((rec, index) => (
          <View
            key={`${rec.kind}-${rec.scope ?? 'all'}-${index}`}
            style={[styles.card, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}
          >
            <View style={styles.headerRow}>
              <View style={[styles.badge, { backgroundColor: palette.recordSoft }]}>
                <Icon name="trophy" size={16} color={palette.record} />
              </View>
              <Text style={[styles.kindTitle, { color: palette.text }]}>{t(`records.kinds.${rec.kind}`)}</Text>
              <Tag color={palette.record}>{formatRecordDelta(rec.kind, rec.value, rec.previous, t)}</Tag>
            </View>
            <View style={styles.compareRow}>
              <View style={styles.compareCell}>
                <Text style={[styles.compareLabel, { color: palette.textMuted }]}>{t('records.prNewBest')}</Text>
                <Text style={[styles.compareValue, { color: palette.text }]}>
                  {formatRecordMetric(rec.kind, rec.value, t)}
                </Text>
              </View>
              <View style={styles.compareCell}>
                <Text style={[styles.compareLabel, { color: palette.textMuted }]}>{t('records.prPreviousBest')}</Text>
                <Text style={[styles.compareValue, { color: palette.textMuted }]}>
                  {formatRecordMetric(rec.kind, rec.previous, t)}
                </Text>
              </View>
            </View>
            {rec.withBands || rec.scope ? (
              <View style={styles.tagsRow}>
                {rec.withBands ? <Tag color={palette.accent}>{t('records.withBands')}</Tag> : null}
                {rec.scope === 'left' ? <Tag>{t('pose.sideLeft')}</Tag> : null}
                {rec.scope === 'right' ? <Tag>{t('pose.sideRight')}</Tag> : null}
              </View>
            ) : null}
          </View>
        ))}
        {records.length === 0 ? <Body>{t('records.pr')}</Body> : null}
      </View>
      <ActionButton label={t('logger.done')} onPress={onClose} />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  list: { gap: spacing.sm },
  card: {
    borderRadius: radii.control,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  badge: {
    width: 28,
    height: 28,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kindTitle: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 140,
    fontFamily: fonts.semibold,
    fontSize: 15,
  },
  compareRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  compareCell: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 110,
    gap: 2,
  },
  compareLabel: {
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  compareValue: {
    fontFamily: fonts.mono,
    fontSize: 16,
    fontWeight: '700',
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
