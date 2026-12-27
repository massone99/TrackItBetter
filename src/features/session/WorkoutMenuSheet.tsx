import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, Label, MenuList, MenuRow, MenuSwitchRow, Sheet } from '../../shared/components/ui';
import { spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

/**
 * The workout's one menu: Finish first, then actions on this workout, then display and sound switches with their
 * state, and the destructive actions apart at the end.
 */
export function WorkoutMenuSheet({ visible, onClose, subtitle, position, hasNote, rated, focusMode, suggestions, telemetryOn, voiceCues, canNarrate, canClear, canFinish, onFinish, onInol, onCheckIn, onFocus, onSuggestions, onTelemetry, onVoice, onNarrate, onDetails, onSave, onClear, onOverview, onDiscard }: {
  visible: boolean;
  onClose: () => void;
  /** Program, elapsed time and sets, under the title. */
  subtitle?: string;
  /** "1 of 7", shown on the All exercises row. */
  position?: string;
  hasNote: boolean;
  rated: boolean;
  focusMode: boolean;
  /** Progression suggestions in this workout. */
  suggestions: boolean;
  telemetryOn: boolean;
  voiceCues: boolean;
  canNarrate: boolean;
  canClear: boolean;
  canFinish: boolean;
  onFinish: () => void;
  onInol: () => void;
  onCheckIn: () => void;
  onFocus: () => void;
  onSuggestions: (on: boolean) => void;
  onTelemetry: () => void;
  onVoice: () => void;
  onNarrate: () => void;
  onDetails: () => void;
  onSave: () => void;
  onClear: () => void;
  onOverview?: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  // Each row closes the menu first, so the sheet it opens is not stacked on this one.
  const row = (action: () => void) => () => { onClose(); action(); };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('simple.workoutMenuTitle')} subtitle={subtitle}>
      {canFinish ? <ActionButton icon="flag" label={t('workout.finish')} onPress={row(onFinish)} /> : null}
      <View style={styles.group}>
        <Label>{t('simple.thisWorkout')}</Label>
        <MenuList>
          {onOverview ? <MenuRow icon="list-outline" label={t('simple.allExercises')} value={position} chevron onPress={row(onOverview)} /> : null}
          <MenuRow icon="create-outline" label={t('workoutDetails.editAction')} value={hasNote ? undefined : t('simple.noNote')} chevron onPress={row(onDetails)} />
          <MenuRow icon="heart-outline" label={t('workout.readinessTitle')} value={rated ? undefined : t('simple.notRated')} chevron onPress={row(onCheckIn)} />
          <MenuRow icon="stats-chart-outline" label={t('inol.hubTitle')} chevron onPress={row(onInol)} />
          {canNarrate ? <MenuRow icon="volume-high-outline" label={t('narration.start')} chevron onPress={row(onNarrate)} /> : null}
          <MenuRow icon="bookmark-outline" label={t('saveToProgram.action')} chevron onPress={row(onSave)} />
        </MenuList>
      </View>
      <View style={styles.group}>
        <Label>{t('simple.displaySound')}</Label>
        <MenuList>
          <MenuSwitchRow label={t('simple.oneAtATime')} value={focusMode} onChange={onFocus} />
          <MenuSwitchRow label={t('suggestions.title')} value={suggestions} onChange={onSuggestions} />
          <MenuSwitchRow label={t('telemetry.title')} value={telemetryOn} onChange={onTelemetry} />
          <MenuSwitchRow label={t('logger.voiceChip')} value={voiceCues} onChange={onVoice} />
        </MenuList>
      </View>
      <MenuList>
        <MenuRow icon="close-circle-outline" label={t('workout.discard')} tone="danger" onPress={row(onDiscard)} />
        {canClear ? <MenuRow icon="remove-circle-outline" label={t('logger.clearAllSets')} tone="danger" onPress={row(onClear)} /> : null}
      </MenuList>
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  group: { gap: spacing.sm },
});
