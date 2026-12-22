import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Card, Chip, ListGroup, ListRow, PageHeading, Screen, SectionTitle, Text } from '../src/shared/components/ui';
import { HelpTopicButton } from '../src/shared/components/Help';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { radii, spacing } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

const SECTIONS = ['method', 'continuum', 'fatigue', 'balance', 'periodization'] as const;
type SectionId = (typeof SECTIONS)[number];

function initialSection(raw: string | string[] | undefined): SectionId | 'all' {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (SECTIONS as readonly string[]).includes(value ?? '') ? (value as SectionId) : 'all';
}

const CONTINUUM_ROWS = [
  { key: 'max', reps: '1–3', hold: '2–6 s', rest: '3–5 min' },
  { key: 'strength', reps: '3–5', hold: '6–10 s', rest: '3–4 min' },
  { key: 'hypertrophy', reps: '6–12', hold: '12–24 s', rest: '1.5–3 min' },
  { key: 'upperHyp', reps: '12–15', hold: '24–30 s', rest: '1–2 min' },
  { key: 'endurance', reps: '15+', hold: '30 s+', rest: '30–90 s' },
] as const;

const METHOD_ROWS = ['volume', 'frequency', 'proximity', 'reps', 'retest', 'easy', 'rest'] as const;
const METHOD_TOOLS = ['ladder', 'practice', 'capacity', 'emom', 'total', 'cardio'] as const;

const LEVEL_ROWS = ['untrained', 'trained', 'intermediate', 'advanced'] as const;

/**
 * Calm, offline reference of the core Overcoming Gravity training frameworks embedded across the app.
 * Reached from Profile or contextually from Estimator, Progress, and Program Builder—never forced.
 */
export default function PrinciplesScreen() {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const [selected, setSelected] = useState<SectionId | 'all'>(() => initialSection(params.section));
  const show = (id: SectionId) => selected === 'all' || selected === id;

  return (
    <Screen>
      <PageHeading title={t('principles.title')} subtitle={t('principles.subtitle')} />

      <View style={styles.chips}>
        <Chip label={t('principles.all')} selected={selected === 'all'} onPress={() => setSelected('all')} />
        {SECTIONS.map((id) => (
          <Chip key={id} label={id === 'method' ? t('method.tab') : t(`principles.tabs.${id}`)} selected={selected === id} onPress={() => setSelected(id)} />
        ))}
      </View>

      {show('method') ? (
        <Card style={styles.method}>
          <SectionTitle title={t('method.title')} />
          <Text style={[styles.rowBody, { color: palette.textMuted }]}>{t('method.intro')}</Text>
          {METHOD_ROWS.map((key) => (
            <View key={key} style={[styles.methodRow, { borderTopColor: palette.border }]}>
              <View style={styles.methodHead}>
                <Text style={[styles.methodTitle, { color: palette.text }]}>{t(`method.rows.${key}.title`)}</Text>
                <Text style={[styles.rowBadge, { color: palette.accentStrong }]}>{t(`method.rows.${key}.value`)}</Text>
              </View>
              <Text style={[styles.rowBody, { color: palette.textMuted }]}>{t(`method.rows.${key}.body`)}</Text>
            </View>
          ))}
          <SectionTitle title={t('method.tools')} />
          {METHOD_TOOLS.map((key) => <Text key={key} style={[styles.rowBody, { color: palette.text }]}>{t(`method.toolRows.${key}`)}</Text>)}
          <ListGroup><ListRow icon="layers-outline" title={t('method.openPrograms')} subtitle={t('method.openProgramsBody')} onPress={() => router.push('/(tabs)/programs')} /></ListGroup>
        </Card>
      ) : null}

      {show('continuum') ? (
        <Card>
          <SectionTitle title={t('principles.continuum.title')} action={<HelpTopicButton title={t('principles.continuum.title')} sections={[{ body: t('principles.continuum.intro') }, { label: t('principles.continuum.isometricsTitle'), body: t('principles.continuum.isometricsBody') }, { label: t('principles.continuum.pairedTitle'), body: t('principles.continuum.pairedBody') }]} />} />
          <View style={styles.rows}>
            {CONTINUUM_ROWS.map((row) => (
              <View key={row.key} style={[styles.tableRow, { borderColor: palette.border }]}>
                <View style={styles.tableCopy}>
                  <Text style={[styles.rowTitle, { color: palette.text }]}>{t(`principles.continuum.rows.${row.key}`)}</Text>
                  <Text style={[styles.rowMeta, { color: palette.textMuted }]}>{`${row.reps} ${t('progression.reps')} · ${row.hold}`}</Text>
                </View>
                <Text style={[styles.rowBadge, { color: palette.accentStrong }]}>{row.rest}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {show('fatigue') ? (
        <Card>
          <SectionTitle title={t('principles.fatigue.title')} action={<HelpTopicButton title={t('principles.fatigue.title')} sections={[{ body: t('principles.fatigue.intro') }, { body: t('principles.fatigue.formulaBody') }, { label: t('principles.fatigue.deloadTitle'), body: t('principles.fatigue.deloadBody') }, { label: t('principles.fatigue.overreachingTitle'), body: t('principles.fatigue.overreachingBody') }]} />} />
          <View style={[styles.callout, { borderColor: palette.border }]}>
            <Text style={[styles.formula, { color: palette.accentStrong }]}>{t('principles.fatigue.formula')}</Text>
          </View>
        </Card>
      ) : null}

      {show('balance') ? (
        <Card>
          <SectionTitle title={t('principles.balance.title')} action={<HelpTopicButton title={t('principles.balance.title')} sections={[{ body: t('principles.balance.intro') }, { label: t('principles.balance.tissuesTitle'), body: t('principles.balance.tissuesBody') }, { label: t('principles.balance.hierarchyTitle'), body: t('principles.balance.hierarchyBody') }, { label: t('principles.balance.attributesTitle'), body: t('principles.balance.attributesBody') }]} />} />
        </Card>
      ) : null}

      {show('periodization') ? (
        <Card>
          <SectionTitle title={t('principles.periodization.title')} action={<HelpTopicButton title={t('principles.periodization.title')} sections={[{ body: t('principles.periodization.intro') }, ...LEVEL_ROWS.map((level) => ({ label: t(`principles.periodization.levels.${level}.title`), body: t(`principles.periodization.levels.${level}.body`) })), { label: t('principles.periodization.bridgeTitle'), body: t('principles.periodization.bridgeBody') }]} />} />
          <View style={styles.rows}>
            {LEVEL_ROWS.map((level) => (
              <View key={level} style={[styles.levelBlock, { borderColor: palette.border }]}>
                <Text style={[styles.rowTitle, { color: palette.text }]}>{t(`principles.periodization.levels.${level}.title`)}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <ListGroup>
        <ListRow icon="calculator-outline" title={t('principles.openEstimator')} subtitle={t('principles.openEstimatorBody')} onPress={() => router.push('/estimator')} />
        <ListRow icon="layers-outline" title={t('principles.openPrograms')} subtitle={t('principles.openProgramsBody')} onPress={() => router.push('/(tabs)/programs')} />
      </ListGroup>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  rows: { gap: spacing.sm },
  method: { gap: spacing.md },
  methodRow: { gap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md },
  methodHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: spacing.sm },
  methodTitle: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  rowBody: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  tableRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  tableCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  rowMeta: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
  rowBadge: { fontFamily: fonts.monoSemibold, fontSize: 13, lineHeight: 18 },
  callout: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, padding: spacing.md, gap: spacing.xs },
  formula: { fontFamily: fonts.monoSemibold, fontSize: 14, lineHeight: 20 },
  levelBlock: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, padding: spacing.md, gap: spacing.xs },
});
