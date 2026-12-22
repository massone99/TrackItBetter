import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, Body, Sheet, Stepper } from '../../shared/components/ui';
import { spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import {
  NarrationAudioEditor,
  NarrationSectionToggle,
  NarrationVoiceEditor,
  summarizeAudioSettings,
  summarizeVoiceSettings,
} from './NarrationConfigEditor';
import {
  MAX_NARRATION_FIRST_PREP_SEC,
  MAX_NARRATION_PREP_SEC,
  readExerciseNarrationSettings,
  readNarrationSettings,
  writeExerciseNarrationSettings,
  writeNarrationSettings,
  type NarrationSettings,
} from './settings';
import { Unfold } from '../../shared/components/Unfold';

const FIRST_PREP_PRESETS = [0, 5, 10, 15, 20];
const PREP_PRESETS = [0, 3, 5, 10];

/**
 * Pre-launch sheet for narrated mode (whole workout or single exercise): puts first-set and
 * between-set preparation upfront, folds voice & audio customization cleanly underneath, and
 * persists every edit immediately (globally and per exercise when `exerciseId` is given).
 */
export function NarrationSetupSheet({ visible, subtitle, exerciseId, onClose, onStart }: {
  visible: boolean;
  subtitle?: string;
  /** When set, remembers and restores tailored narration settings for this exercise. */
  exerciseId?: string;
  onClose: () => void;
  onStart: (settings: NarrationSettings) => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('narration.title')} subtitle={subtitle} body={t('narration.startHint')}>
      {visible ? <NarrationSetupBody key={exerciseId ?? 'workout'} exerciseId={exerciseId} onStart={onStart} /> : null}
    </Sheet>
  );
}

function NarrationSetupBody({ exerciseId, onStart }: { exerciseId?: string; onStart: (settings: NarrationSettings) => void }) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const [settings, setSettings] = useState<NarrationSettings>(() => (
    exerciseId ? readExerciseNarrationSettings(exerciseId) : readNarrationSettings()
  ));
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);

  const patch = (next: Partial<NarrationSettings>) => {
    setSettings((current) => ({ ...current, ...next }));
    writeNarrationSettings(next);
    if (exerciseId) writeExerciseNarrationSettings(exerciseId, next);
  };
  const formatSeconds = (seconds: number) => (seconds === 0 ? t('narration.prepOff') : t('userProgram.secondsValue', { value: seconds }));

  return (
    <View style={styles.body}>
      <ActionButton
        icon="volume-high-outline"
        label={t('narration.startAction')}
        onPress={() => {
          writeNarrationSettings(settings);
          if (exerciseId) writeExerciseNarrationSettings(exerciseId, settings);
          onStart(settings);
        }}
      />

      <Stepper
        layout="row"
        editable
        label={t('narration.firstSetPrep')}
        value={settings.firstPrepSec}
        min={0}
        max={MAX_NARRATION_FIRST_PREP_SEC}
        step={1}
        presets={FIRST_PREP_PRESETS}
        display={formatSeconds(settings.firstPrepSec)}
        presetLabel={formatSeconds}
        onChange={(value) => patch({ firstPrepSec: value })}
      />
      <Body>{t('narration.firstSetPrepHint')}</Body>

      <Stepper
        layout="row"
        editable
        label={t('narration.prep')}
        value={settings.prepSec}
        min={0}
        max={MAX_NARRATION_PREP_SEC}
        step={1}
        presets={PREP_PRESETS}
        display={formatSeconds(settings.prepSec)}
        presetLabel={formatSeconds}
        onChange={(value) => patch({ prepSec: value })}
      />
      <Body>{t('narration.prepHint')}</Body>

      <NarrationSectionToggle
        icon={settings.voiceEnabled ? 'volume-high-outline' : 'volume-mute-outline'}
        title={t('narration.voiceSection')}
        summary={summarizeVoiceSettings(settings, t)}
        expanded={voiceOpen}
        onToggle={() => setVoiceOpen((open) => !open)}
      />
      {voiceOpen ? <Unfold><NarrationVoiceEditor settings={settings} onChange={patch} /></Unfold> : null}

      <NarrationSectionToggle
        icon="options-outline"
        title={t('narration.audioSection')}
        summary={summarizeAudioSettings(settings, t)}
        expanded={audioOpen}
        onToggle={() => setAudioOpen((open) => !open)}
      />
      {audioOpen ? <Unfold><NarrationAudioEditor settings={settings} onChange={patch} /></Unfold> : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  body: { gap: spacing.md },
});
