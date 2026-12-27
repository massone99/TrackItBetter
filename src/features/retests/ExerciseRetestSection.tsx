import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { canRetest } from '../../domain/retest';
import { Body, ListGroup, ListRow, SectionTitle } from '../../shared/components/ui';
import { spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import type { useRetestSheet } from './RetestSheet';
import { ruleLine } from './text';
import { useRetests } from './useRetests';

/** On an exercise's page: when its max is tested again, and one tap to set or change it. `version` reloads it after a change. */
export function ExerciseRetestSection({ exerciseId, name, metric, version, onOpen }: { exerciseId: string; name: string; metric: string; version: number; onOpen: ReturnType<typeof useRetestSheet>['open'] }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { items, failed } = useRetests(version);
  const retest = items?.find((item) => item.rule.exerciseId === exerciseId);
  if (!canRetest(metric)) return null;
  return (
    <View style={styles.section}>
      <SectionTitle title={t('retests.title')} />
      {failed ? <Body>{t('common.loadError')}</Body> : null}
      <ListGroup>
        <ListRow
          icon={retest ? 'alarm' : 'alarm-outline'}
          title={retest ? ruleLine(retest, new Date(), t) : t('retests.set')}
          subtitle={retest ? retest.program ? t('retests.linkedTo', { program: retest.program.name }) : undefined : t('retests.setBody')}
          onPress={() => onOpen({ exerciseId, name, metric })}
        />
      </ListGroup>
    </View>
  );
}

const baseStyles = StyleSheet.create({ section: { gap: spacing.md } });
