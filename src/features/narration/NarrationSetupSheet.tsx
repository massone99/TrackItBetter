import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, Body, MenuList, MenuSwitchRow, Sheet, Stepper } from '../../shared/components/ui';
import { readBooleanPreference, writePreference } from '../../shared/settings/preferences';
import { spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { EXERCISE_NAME_VOICE_KEY, MAX_NARRATION_FIRST_PREP_SEC, readFirstSetPrepSec, writeFirstSetPrepSec } from './settings';

const FIRST_PREP_PRESETS = [0, 5, 10, 15, 20];

export interface NarrationStartOptions {
  firstPrepSec: number;
  announceExercise: boolean;
}

/**
 * Compact pre-launch sheet for narrated mode (whole workout or single exercise): lets the user
 * configure how many seconds of preparation precede the first set and whether the exercise name
 * is spoken aloud, remembering both choices.
 */
export function NarrationSetupSheet({ visible, subtitle, onClose, onStart }: {
  visible: boolean;
  subtitle?: string;
  onClose: () => void;
  onStart: (options: NarrationStartOptions) => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('narration.title')} subtitle={subtitle} body={t('narration.startHint')}>
      {visible ? <NarrationSetupBody onStart={onStart} /> : null}
    </Sheet>
  );
}

function NarrationSetupBody({ onStart }: { onStart: (options: NarrationStartOptions) => void }) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const [firstPrepSec, setFirstPrepSec] = useState(readFirstSetPrepSec);
  const [announceExercise, setAnnounceExercise] = useState(() => readBooleanPreference(EXERCISE_NAME_VOICE_KEY, true));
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
      <MenuList>
        <MenuSwitchRow label={t('narration.announceExercise')} value={announceExercise} onChange={setAnnounceExercise} />
      </MenuList>
      <ActionButton
        icon="volume-high-outline"
        label={t('narration.startAction')}
        onPress={() => {
          writeFirstSetPrepSec(firstPrepSec);
          writePreference(EXERCISE_NAME_VOICE_KEY, String(announceExercise));
          onStart({ firstPrepSec, announceExercise });
        }}
      />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  body: { gap: spacing.md },
});
