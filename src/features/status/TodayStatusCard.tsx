import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { PhysicalStatusAnalysis, RecoveryVerdict } from '../../domain/physicalStatus';
import { ActionButton, Body, Card, SectionTitle, Tag, Text } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

function verdictColor(
  verdict: RecoveryVerdict,
  palette: ReturnType<typeof useTheme>['palette'],
): string {
  if (verdict === 'ready') return palette.success;
  if (verdict === 'caution') return palette.record;
  if (verdict === 'fatigued') return palette.warning;
  return palette.textMuted;
}

export function TodayStatusCard({
  analysis,
  onCheckIn,
  onDetails,
}: {
  analysis: PhysicalStatusAnalysis;
  onCheckIn: () => void;
  onDetails: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const color = verdictColor(analysis.verdict, palette);

  const topFactor = [...analysis.factors].sort((a, b) => a.score - b.score)[0] ?? null;

  return (
    <Card testID="today-status-card">
      <SectionTitle
        title={t('status.cardTitle')}
        action={
          <Tag color={color}>
            {analysis.score !== null
              ? `${t(`status.verdict_${analysis.verdict}`)} · ${analysis.score}`
              : t(`status.verdict_${analysis.verdict}`)}
          </Tag>
        }
      />

      {analysis.todayEntry ? (
        <Body>
          {topFactor
            ? `${t(topFactor.labelKey)}: ${t(topFactor.reasonKey, topFactor.reasonParams)}`
            : t('status.checkedInToday')}
        </Body>
      ) : analysis.score === null ? (
        // With a score from training alone the card already answers; the Check in button says the rest.
        <Body>{t('status.promptCheckIn')}</Body>
      ) : null}

      <View style={styles.groupRow}>
        {analysis.groupRecovery.map((item) => {
          const pillColor =
            item.status === 'fatigued'
              ? palette.warning
              : item.status === 'recovering'
                ? palette.record
                : item.status === 'recovered'
                  ? palette.success
                  : palette.textMuted;
          return (
            <View
              key={item.group}
              accessible
              accessibilityLabel={`${t(`status.group_${item.group}`)}: ${item.status === 'untrained' ? t('status.groupStatus_untrained') : `${item.percent}%`}`}
              style={[styles.groupPill, largeText && styles.groupPillLarge]}
            >
              <Text style={[styles.groupPct, { color: pillColor }]}>
                {item.status === 'untrained' ? '—' : `${item.percent}%`}
              </Text>
              <Text style={[styles.groupText, { color: palette.textMuted }]}>
                {t(`status.group_${item.group}`)}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={styles.actions}>
        <View style={styles.actionItem}>
          <ActionButton
            label={analysis.todayEntry ? t('status.editCheckIn') : t('status.checkIn')}
            icon={analysis.todayEntry ? 'create-outline' : 'pulse-outline'}
            compact
            onPress={onCheckIn}
          />
        </View>
        <View style={styles.actionItem}>
          <ActionButton
            label={t('status.details')}
            icon="analytics-outline"
            secondary
            compact
            onPress={onDetails}
          />
        </View>
      </View>
    </Card>
  );
}

const baseStyles = StyleSheet.create({
  groupRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  // Four groups on one line, the number first: the one that lags is found at a glance.
  groupPill: { flexGrow: 1, flexShrink: 1, flexBasis: 56, gap: 2, paddingVertical: spacing.xs },
  groupPillLarge: { flexBasis: 120 },
  groupPct: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums'] },
  groupText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  actionItem: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 130,
  },
});
