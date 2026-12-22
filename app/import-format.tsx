import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { exampleText, importGuide, schemaText, shareTextFile } from '../src/features/data/importFormat';
import { listExercises } from '../src/features/exercises/repository';
import { Icon } from '../src/shared/components/Icon';
import { ActionButton, ActionCell, ActionRow, Body, Card, FooterAction, Heading, PageHeading, Screen, SwitchRow, Text, Toast } from '../src/shared/components/ui';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { radii, spacing, typeScale } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

const POINTS = [0, 1, 2, 3, 4] as const;

/** How to write a program outside the app: the guide to give an assistant, an example and the JSON Schema. */
export default function ImportFormatScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [withExercises, setWithExercises] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (action: () => Promise<string | null>) => {
    try { setNotice(await action()); }
    catch { setNotice(t('importFormat.error')); }
  };
  const copy = (text: () => Promise<string> | string) => void run(async () => {
    await Clipboard.setStringAsync(await text());
    return t('importFormat.copied');
  });
  const share = (filename: string, text: () => Promise<string> | string, mimeType: string, title: string) => void run(async () => (
    await shareTextFile(filename, await text(), mimeType, title) === 'shared' ? null : t('importFormat.shareUnavailable')
  ));
  const guide = async () => importGuide(withExercises ? await listExercises() : []);

  return (
    <Screen
      overlay={<Toast message={notice} onHide={() => setNotice(null)} />}
      footer={<FooterAction icon="download-outline" label={t('importFormat.importNow')} onPress={() => router.push('/import-json')} />}
    >
      <PageHeading title={t('importFormat.title')} subtitle={t('importFormat.subtitle')} />

      <Card style={styles.card}>
        <Heading>{t('importFormat.assistantTitle')}</Heading>
        <Body>{t('importFormat.assistantBody')}</Body>
        <SwitchRow title={t('importFormat.withExercises')} subtitle={t('importFormat.withExercisesBody')} value={withExercises} onChange={setWithExercises} />
        <ActionButton icon="copy-outline" label={t('importFormat.copyGuide')} onPress={() => copy(guide)} />
        <ActionButton icon="share-outline" secondary label={t('importFormat.shareGuide')} onPress={() => share('trackitbetter-import-guide.md', guide, 'text/markdown', t('importFormat.shareGuide'))} />
      </Card>

      <Card style={styles.card}>
        <Heading>{t('importFormat.sizesTitle')}</Heading>
        {POINTS.map((index) => (
          <View key={index} style={styles.point}>
            <Icon name="checkmark" size={18} color={palette.accentStrong} />
            <Body style={styles.pointText}>{t(`importFormat.points.${index}`)}</Body>
          </View>
        ))}
      </Card>

      <Card style={styles.card}>
        <Heading>{t('importFormat.exampleTitle')}</Heading>
        <Body>{t('importFormat.exampleBody')}</Body>
        <View style={[styles.code, { borderColor: palette.border }]}>
          <Text selectable style={[styles.codeText, { color: palette.text }]}>{exampleText()}</Text>
        </View>
        <ActionRow>
          <ActionCell icon="copy-outline" secondary label={t('importFormat.copyExample')} onPress={() => copy(exampleText)} />
          <ActionCell icon="share-outline" secondary label={t('importFormat.shareExample')} onPress={() => share('trackitbetter-example.json', exampleText, 'application/json', t('importFormat.shareExample'))} />
        </ActionRow>
      </Card>

      <Card style={styles.card}>
        <Heading>{t('importFormat.schemaTitle')}</Heading>
        <Body>{t('importFormat.schemaBody')}</Body>
        <ActionButton icon="share-outline" secondary label={t('importFormat.shareSchema')} onPress={() => share('trackitbetter-import.schema.json', schemaText, 'application/json', t('importFormat.shareSchema'))} />
      </Card>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  card: { gap: spacing.md },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  pointText: { flex: 1 },
  code: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, padding: spacing.md },
  codeText: { fontFamily: fonts.mono, fontSize: 12, lineHeight: typeScale.label.lineHeight },
});
