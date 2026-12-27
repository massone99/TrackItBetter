import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { canRetest } from '../../domain/retest';
import { ShowMore, usePaged } from '../../shared/components/paging';
import { ActionButton, Body, ListGroup, ListRow, SectionTitle, SkeletonCard } from '../../shared/components/ui';
import { spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { ExercisePicker } from '../exercises/ExercisePicker';
import type { useRetestSheet } from './RetestSheet';
import { ruleLine } from './text';
import { useRetests } from './useRetests';

const PAGE = 20;

/** Every max test planned, whatever its program, to add, change or remove. `version` reloads it after a change. */
export function RetestList({ version, retests }: { version: number; retests: ReturnType<typeof useRetestSheet> }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { items, failed, retry } = useRetests(version);
  const [picking, setPicking] = useState(false);
  const { shown, remaining, more } = usePaged(items ?? [], PAGE);
  const now = new Date();
  return (
    <View style={styles.section}>
      <SectionTitle title={t('retests.many')} />
      <Body>{t('retests.listBody')}</Body>
      {failed ? (
        <><Body>{t('common.loadError')}</Body><ActionButton secondary icon="refresh" label={t('home.retry')} onPress={retry} /></>
      ) : items === null ? <SkeletonCard lines={2} /> : items.length === 0 ? <Body>{t('retests.empty')}</Body> : (
        <ListGroup>
          {shown.map((item) => (
            <ListRow
              key={item.rule.exerciseId}
              icon={item.paused ? 'alarm-outline' : 'alarm'}
              title={item.name || t('userProgram.exerciseMissing')}
              subtitle={[ruleLine(item, now, t), item.program ? t('retests.linkedTo', { program: item.program.name }) : null].filter(Boolean).join('\n')}
              onPress={() => retests.open({ exerciseId: item.rule.exerciseId, name: item.name || t('userProgram.exerciseMissing'), metric: item.metric })}
            />
          ))}
        </ListGroup>
      )}
      <ShowMore remaining={remaining} onPress={more} />
      <ActionButton secondary icon="add" label={t('retests.add')} onPress={() => setPicking(true)} />
      <ExercisePicker
        visible={picking}
        title={t('retests.pick')}
        include={(choice) => canRetest(choice.metric)}
        onChoose={(choice) => { setPicking(false); retests.open({ exerciseId: choice.id, name: choice.name, metric: choice.metric }); }}
        onClose={() => setPicking(false)}
      />
      {retests.sheet}
    </View>
  );
}

const baseStyles = StyleSheet.create({ section: { gap: spacing.md } });
