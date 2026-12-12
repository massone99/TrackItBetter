import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  describeAccessoryResidual,
  describeWeeklySplitAdvice,
  type InolPhase,
  type InolScaleStyle,
  type InolSettings,
} from '../../domain/inol';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  Label,
  Metric,
  SectionTitle,
  SegmentedControl,
  Sheet,
  SwitchRow,
  Tag,
  Text,
} from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { radii } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import {
  loadWeeklyInolDashboard,
  writeInolSettings,
  type WeeklyInolDashboardData,
} from './inolStore';

function bandShort(band: string): string {
  if (band === 'below_light') return '<L';
  if (band === 'above_heavy') return '>H';
  if (band === 'light_medium') return 'L–M';
  if (band === 'medium_heavy') return 'M–H';
  if (band === 'light') return 'L';
  if (band === 'medium') return 'M';
  return 'H';
}

/**
 * Rich Weekly INOL Budget card on the Progress tab:
 * displays Daily vs Global totals, per-muscle/plane crossing caps, concrete accessory residual
 * guidance, session split pills, weekly build coach hints, and 1-tap navigation to the INOL Hub.
 */
export function InolWeeklyCard() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const [data, setData] = useState<WeeklyInolDashboardData | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useFocusEffect(useCallback(() => {
    let alive = true;
    void loadWeeklyInolDashboard().then((res) => {
      if (alive) setData(res);
    });
    return () => { alive = false; };
  }, []));

  const updateSettings = async (patch: Partial<InolSettings>) => {
    if (!data) return;
    const next: InolSettings = { ...data.settings, ...patch };
    await writeInolSettings(next);
    const refreshed = await loadWeeklyInolDashboard();
    setData({ ...refreshed, settings: next });
  };

  if (!data) return null;

  return (
    <Card style={styles.card}>
      <View style={styles.headerRow}>
        <SectionTitle title={t('inol.weeklyTitle')} />
        <ActionButton compact secondary icon="options-outline" label={t('inol.settingsButton')} onPress={() => setSettingsOpen(true)} />
      </View>

      <View style={styles.tagRow}>
        <Tag color={palette.accent}>{t(`inol.phases.${data.settings.phase}`)}</Tag>
        <Tag>{`≥ ${data.settings.cutoffPct}% 1RM`}</Tag>
        <Tag>{data.settings.scaleStyle === 'evo2026' ? 'Evo 2026' : t('inol.scaleStandard')}</Tag>
        {data.settings.unfavorableLevers ? <Tag color={palette.warning}>{t('inol.longLeversTag')}</Tag> : null}
      </View>

      {data.groups.length > 0 ? (
        <View style={[styles.kpiRow, largeText && styles.kpiStacked]}>
          <Metric label={t('inol.modeDailyShort')} value={data.totalWeeklyDaily.toFixed(2)} />
          <Metric label={t('inol.modeGlobalShort')} value={data.totalWeeklyGlobal.toFixed(2)} />
        </View>
      ) : null}

      {data.groups.length === 0 ? (
        <Body>{t(!data.settings.trackAll && !data.settings.bigLiftIds.length ? 'inol.selectBigLifts' : 'inol.weeklyEmpty')}</Body>
      ) : (
        <View style={styles.groups}>
          {data.groups.map(({ budget, globalUsedInol, sessions }) => {
            const pct = Math.min(100, Math.round((budget.usedInol / Math.max(0.1, budget.effectiveCap)) * 100));
            const barColor =
              budget.status === 'tendinopathy_risk' || budget.status === 'over_cap'
                ? palette.warning
                : budget.status === 'at_cap'
                  ? palette.success
                  : palette.accent;
            const residualKey = describeAccessoryResidual(budget.accessoryResidual, data.settings.phase);
            const splitAdviceKey = describeWeeklySplitAdvice(sessions, budget.effectiveCap);
            const delta = Number((budget.usedInol - globalUsedInol).toFixed(2));

            return (
              <View key={budget.groupId} style={[styles.groupRow, { borderTopColor: palette.border }]}>
                <View style={styles.headerRow}>
                  <View style={styles.titleCluster}>
                    <Text style={[styles.groupTitle, { color: palette.text }]}>{budget.label}</Text>
                    <Tag>{t(`inol.crossingModes.${budget.crossingMode}`)}</Tag>
                  </View>
                  <Text style={[styles.monoVal, { color: palette.text }]}>
                    {`${budget.usedInol.toFixed(2)} / ${budget.effectiveCap.toFixed(2)}`}
                  </Text>
                </View>

                <View style={[styles.barTrack, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
                  <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: barColor }]} />
                </View>

                <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                  {`${t('inol.residualLabel', { value: budget.accessoryResidual.toFixed(2) })} · ${t('inol.globalShort', { value: globalUsedInol.toFixed(2) })}${Math.abs(delta) >= 0.02 ? ` (${delta > 0 ? '+' : ''}${delta.toFixed(2)})` : ''}${budget.bonusAppliedPct > 0 ? ` · +${budget.bonusAppliedPct}%` : ''}`}
                </Text>

                <Body>{t(`inol.residualAdvice.${residualKey}`)}</Body>
                <Body>{t(`inol.splitAdvice.${splitAdviceKey}`)}</Body>

                {budget.status === 'tendinopathy_risk' ? (
                  <Text style={[styles.warnText, { color: palette.warning }]}>{t('inol.tendinopathyAlert')}</Text>
                ) : budget.status === 'over_cap' ? (
                  <Text style={[styles.warnText, { color: palette.warning }]}>
                    {t('inol.overCapAlert', { over: budget.overCapBy.toFixed(2) })}
                  </Text>
                ) : null}

                {sessions.length > 0 ? (
                  <View style={styles.tagRow}>
                    {sessions.map((s, idx) => (
                      <Tag key={`${s.dateLabel}-${idx}`}>
                        {`${s.dateLabel} ${s.inolDaily.toFixed(2)} ${bandShort(s.band)}`}
                      </Tag>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}

      <ActionButton
        secondary
        icon="book-outline"
        label={t('inol.openHubAndGuide')}
        onPress={() => router.push('/inol' as never)}
      />

      <Sheet visible={settingsOpen} onClose={() => setSettingsOpen(false)} title={t('inol.settingsTitle')} body={t('inol.settingsBody')}>
        <Label>{t('inol.phaseLabel')}</Label>
        <View style={styles.tagRow}>
          {(['accumulation', 'intensification', 'peaking'] as InolPhase[]).map((p) => (
            <Chip
              key={p}
              label={t(`inol.phases.${p}`)}
              selected={data.settings.phase === p}
              onPress={() => void updateSettings({ phase: p })}
            />
          ))}
        </View>

        <Label>{t('inol.cutoffLabel')}</Label>
        <SegmentedControl<'70' | '72'>
          value={String(data.settings.cutoffPct) as '70' | '72'}
          onChange={(v) => void updateSettings({ cutoffPct: v === '72' ? 72 : 70 })}
          options={[
            { value: '70', label: '≥ 70% (Evo)' },
            { value: '72', label: '≥ 72% (Strict)' },
          ]}
        />

        <Label>{t('inol.scaleLabel')}</Label>
        <SegmentedControl<InolScaleStyle>
          value={data.settings.scaleStyle}
          onChange={(scaleStyle) => void updateSettings({ scaleStyle })}
          options={[
            { value: 'evo2026', label: 'Evo 2026' },
            { value: 'standard', label: t('inol.scaleStandard') },
          ]}
        />

        <SwitchRow
          title={t('inol.longLeversTitle')}
          subtitle={t('inol.longLeversBody')}
          value={data.settings.unfavorableLevers}
          onChange={(unfavorableLevers) => void updateSettings({ unfavorableLevers })}
        />

        <ActionButton label={t('logger.done')} onPress={() => setSettingsOpen(false)} />
      </Sheet>
    </Card>
  );
}

const baseStyles = StyleSheet.create({
  card: { gap: 12 },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  titleCluster: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  kpiStacked: { flexDirection: 'column', gap: 8 },
  groups: { gap: 12 },
  groupRow: { gap: 6, paddingTop: 12, borderTopWidth: 1 },
  groupTitle: { fontSize: 15, fontWeight: '700' },
  monoVal: { fontFamily: fonts.mono, fontSize: 14, fontWeight: '700' },
  monoSub: { fontFamily: fonts.mono, fontSize: 12 },
  warnText: { fontSize: 12, fontWeight: '700' },
  barTrack: { width: '100%', height: 10, borderRadius: radii.control, borderWidth: 1, overflow: 'hidden' },
  barFill: { height: '100%' },
});
