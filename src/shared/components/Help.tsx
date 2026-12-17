import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ActionButton, Body, IconButton, Label, Sheet } from './ui';
import { spacing } from '../theme/tokens';
import { useScaledStyles } from '../theme/useScaledStyles';

/** One labelled block inside a help sheet: a short heading and the explanation under it. */
export interface HelpSectionContent {
  label?: string;
  body: string;
}

/** The "?" button beside a section title; its label names the section it explains. */
export function HelpButton({ section, onPress }: { section: string; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon="help-circle-outline"
      tone="plain"
      label={t('common.helpFor', { section })}
      onPress={onPress}
    />
  );
}

/**
 * Bottom sheet holding one section's explanation (what it is, how it works, how to use it).
 * The on-demand counterpart of the inline paragraphs it replaces: content lives here,
 * the screen keeps only the title, the values and the controls.
 */
export function HelpSheet({
  visible,
  title,
  subtitle,
  sections,
  onClose,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  sections: readonly HelpSectionContent[];
  onClose: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle}>
      {sections.map((section, index) => (
        <View key={`${section.label ?? 'help'}-${index}`} style={styles.section}>
          {section.label ? <Label>{section.label}</Label> : null}
          <Body>{section.body}</Body>
        </View>
      ))}
      <ActionButton label={t('common.close')} onPress={onClose} />
    </Sheet>
  );
}

/**
 * Self-contained "?" + sheet pair for one section: drop it beside the section title
 * (SectionTitle's action, a heading row, or PageHeading's action) and the explanation
 * is one tap away instead of taking screen space. Multiple pages of help never
 * persist: the sheet closes back to the untouched screen.
 */
export function HelpTopicButton({
  section,
  title,
  subtitle,
  sections,
}: {
  /** Name used in the button's accessibility label; defaults to the sheet title. */
  section?: string;
  title: string;
  subtitle?: string;
  sections: readonly HelpSectionContent[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <HelpButton section={section ?? title} onPress={() => setOpen(true)} />
      <HelpSheet
        visible={open}
        title={title}
        subtitle={subtitle}
        sections={sections}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const baseStyles = StyleSheet.create({
  section: { gap: spacing.xs },
});
