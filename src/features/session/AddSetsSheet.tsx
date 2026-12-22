import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, MenuList, MenuRow, Sheet, Stepper } from '../../shared/components/ui';
import { spacing } from '../../shared/theme/tokens';

/**
 * The other ways to add sets to an exercise: a warm-up, or several copies of its last set. A sheet, because the
 * button sits at the end of the card: a menu unfolding there opened behind the workout's bottom bar.
 */
export function AddSetsSheet({ visible, exerciseName, onClose, onAddWarmup, onAddCopies }: {
  visible: boolean;
  exerciseName: string;
  onClose: () => void;
  onAddWarmup?: () => void;
  /** Absent when there is no set to copy. */
  onAddCopies?: (count: number) => void;
}) {
  const { t } = useTranslation();
  const [copies, setCopies] = useState(3);
  return (
    <Sheet visible={visible} onClose={onClose} title={t('logger.addMore')} subtitle={exerciseName}>
      {onAddWarmup ? (
        <MenuList>
          <MenuRow icon="flame-outline" label={t('logger.addWarmup')} onPress={() => { onClose(); onAddWarmup(); }} />
        </MenuList>
      ) : null}
      {onAddCopies ? (
        <View style={styles.copies}>
          <Stepper layout="row" label={t('logger.copiesOfLast')} value={copies} min={1} max={99} presets={[1, 2, 3, 5]} onChange={setCopies} />
          <ActionButton icon="copy-outline" label={t('logger.addCopiesCount', { count: copies })} onPress={() => { onClose(); onAddCopies(copies); }} />
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({ copies: { gap: spacing.md } });
