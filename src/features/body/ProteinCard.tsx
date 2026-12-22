import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { HelpTopicButton } from '../../shared/components/Help';
import { Card, Label, Numeral, SectionTitle, Stepper } from '../../shared/components/ui';
import { readPreference, writePreference } from '../../shared/settings/preferences';
import { spacing } from '../../shared/theme/tokens';

const GOAL_KEY = 'body.goalWeightKg';
const KG_PER_LB = 0.45359237;
/** Grams of protein for each kg of the weight aimed for. */
const PER_KG = { min: 1.6, max: 2.2 } as const;

export function proteinRange(goalKg: number): { min: number; max: number } {
  const round = (grams: number) => Math.round(grams / 5) * 5;
  return { min: round(goalKg * PER_KG.min), max: round(goalKg * PER_KG.max) };
}

/** A daily protein range for the weight the person aims for, starting from their latest weight. */
export function ProteinCard({ weight, unit }: { weight: number; unit: 'kg' | 'lb' }) {
  const { t } = useTranslation();
  const toKg = unit === 'lb' ? KG_PER_LB : 1;
  const [goalKg, setGoalKg] = useState(() => { const saved = Number(readPreference(GOAL_KEY)); return saved > 0 ? saved : weight * toKg; });
  if (!Number.isFinite(goalKg) || goalKg <= 0) return null;
  return (
    <Card style={styles.card}>
      <SectionTitle title={t('protein.title')} action={<HelpTopicButton title={t('protein.title')} sections={[{ body: t('protein.detail') }, { body: t('protein.help') }]} />} />
      <View><Numeral>{t('protein.body', proteinRange(goalKg))}</Numeral></View>
      <Stepper layout="row" label={t('protein.goal', { unit })} value={Math.round(goalKg / toKg)} min={30} max={500} editable onChange={(next) => { setGoalKg(next * toKg); writePreference(GOAL_KEY, String(next * toKg)); }} />
      <Label>{t('protein.detail')}</Label>
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: spacing.sm } });
