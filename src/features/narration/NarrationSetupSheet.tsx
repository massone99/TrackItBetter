import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, Body, Sheet, Stepper } from '../../shared/components/ui';
import { spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { MAX_NARRATION_FIRST_PREP_SEC, readFirstSetPrepSec, writeFirstSetPrepSec } from './settings';

const FIRST_PREP_PRESETS = [0, 5, 10, 15, 20];

/**
 * Compact pre-launch sheet for narrated mode (whole workout or single exercise): lets the user
 * configure how many seconds of preparation precede the first set and remembers the choice.
 */
export function NarrationSetupSheet({ visible, subtitle, onClose, onStart }: {
  visible: boolean;
  subtitle?: string;
  onClose: () => void;
  onStart: (firstPrepSec: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('narration.title')} subtitle={subtitle} body={t('narration.startHint')}>
      {visible ? <NarrationSetupBody onStart={onStart} /> : null}
    </Sheet>
  );
}

function NarrationSetupBody({ onStart }: { onStart: (firstPrepSec: number) => void }) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const [firstPrepSec, setFirstPrepSec] = useState(readFirstSetPrepSec);
  const formatSeconds = (seconds: number) => (seconds === 0 ? t('narration.prepOff') : t('userProgram.secondsValue', { value: seconds }));
  return (
    <View style={styles.body}>
      <Stepper
        layout="row"
        editable
        label={t('narration.firstSetPrep')}
        value={firstPrepSec}
        min={0}
        max={MAX_NARRATION_FIRST_PREP_SEC}
        step={1}
        presets={FIRST_PREP_PRESETS}
        display={formatSeconds(firstPrepSec)}
        presetLabel={formatSeconds}
        onChange={setFirstPrepSec}
      />
      <Body>{t('narration.firstSetPrepHint')}</Body>
      <ActionButton
        icon="volume-high-outline"
        label={t('narration.startAction')}
        onPress={() => {
          writeFirstSetPrepSec(firstPrepSec);
          onStart(firstPrepSec);
        }}
      />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  body: { gap: spacing.md },
});
