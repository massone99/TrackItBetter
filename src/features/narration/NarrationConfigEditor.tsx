import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BEEP_TONES, playBeep, type BeepTone } from '../../shared/audio/beeps';
import { Icon, IconButton, Label, MenuList, MenuSwitchRow, SegmentedControl, Stepper, Text, tapFeedback } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { toneLabelKey } from '../session/TimedCuesEditor';
import {
  HOLD_PACE_OPTIONS,
  MAX_ANNOUNCEMENT_WAIT_SEC,
  MAX_COUNTDOWN_SEC,
  SPEECH_RATES,
  type NarrationSettings,
  type SpeechRate,
} from './settings';
import { Chevron } from '../../shared/components/Unfold';

type VolumeKey = '0' | '0.5' | '0.75' | '1';

function closestVolumeKey(volume: number): VolumeKey {
  if (volume <= 0.05) return '0';
  if (volume <= 0.62) return '0.5';
  if (volume <= 0.87) return '0.75';
  return '1';
}

export function formatSpeechRate(rate: SpeechRate): string {
  return `${rate}×`;
}

export function summarizeVoiceSettings(settings: NarrationSettings, t: (key: string, opts?: Record<string, unknown>) => string): string {
  if (!settings.voiceEnabled) return t('narration.voiceOffSummary');
  return [
    t('narration.voiceOnSummary'),
    !settings.announceExercise ? t('narration.noNameSummary') : null,
    settings.speechRate !== 1 ? formatSpeechRate(settings.speechRate) : null,
  ].filter(Boolean).join(' · ');
}

export function summarizeAudioSettings(settings: NarrationSettings, t: (key: string, opts?: Record<string, unknown>) => string): string {
  const volumePct = Math.round(settings.beepVolume * 100);
  return [
    volumePct === 0 ? t('timedMethod.volumeMute') : `${volumePct}%`,
    settings.countdownSec > 0 ? t('narration.countdownSummary', { seconds: settings.countdownSec }) : null,
    settings.halfwayCue ? t('narration.halfwayShort') : null,
    settings.holdPaceSec > 0 ? t('userProgram.secondsValue', { value: settings.holdPaceSec }) : null,
  ].filter(Boolean).join(' · ');
}

export function NarrationSectionToggle({ icon, title, summary, expanded, onToggle }: {
  icon: 'volume-high-outline' | 'volume-mute-outline' | 'options-outline' | 'notifications-outline';
  title: string;
  summary: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={`${title}, ${summary}`}
      onPress={() => { tapFeedback(); onToggle(); }}
      style={({ pressed }) => [
        styles.sectionToggle,
        {
          borderColor: expanded ? palette.accentStrong : palette.border,
          backgroundColor: expanded ? palette.accentSoft : palette.surface,
          opacity: pressed ? 0.75 : 1,
        },
      ]}
    >
      <Icon name={icon} size={20} color={palette.accentStrong} />
      <View style={styles.sectionToggleCopy}>
        <Text style={[styles.sectionToggleTitle, { color: palette.text }]}>{title}</Text>
        <Text style={[styles.sectionToggleValue, { color: palette.textMuted }]}>{summary}</Text>
      </View>
      <Chevron open={expanded} size={18} color={palette.textMuted} />
    </Pressable>
  );
}

/** Voice & spoken cue controls shared between the setup sheet, live player settings, and Training Settings. */
export function NarrationVoiceEditor({ settings, onChange, showWait = true }: {
  settings: NarrationSettings;
  onChange: (patch: Partial<NarrationSettings>) => void;
  showWait?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const seconds = (value: number) => t('userProgram.secondsValue', { value });
  return (
    <View style={styles.root}>
      <MenuList>
        <MenuSwitchRow label={t('narration.voice')} value={settings.voiceEnabled} onChange={(value) => onChange({ voiceEnabled: value })} />
        {settings.voiceEnabled ? (
          <>
            <MenuSwitchRow label={t('narration.announceExercise')} value={settings.announceExercise} onChange={(value) => onChange({ announceExercise: value })} />
            <MenuSwitchRow label={t('narration.prepVoice')} value={settings.prepVoice} onChange={(value) => onChange({ prepVoice: value })} />
            <MenuSwitchRow label={t('narration.workVoice')} value={settings.workVoice} onChange={(value) => onChange({ workVoice: value })} />
            <MenuSwitchRow label={t('narration.restVoice')} value={settings.restVoice} onChange={(value) => onChange({ restVoice: value })} />
            <MenuSwitchRow label={t('narration.spokenCountdown')} value={settings.spokenCountdown} onChange={(value) => onChange({ spokenCountdown: value })} />
          </>
        ) : null}
      </MenuList>
      {settings.voiceEnabled ? (
        <>
          <View style={styles.section}>
            <Label>{t('narration.speechRate')}</Label>
            <SegmentedControl
              value={String(settings.speechRate)}
              onChange={(next) => onChange({ speechRate: Number(next) as SpeechRate })}
              options={SPEECH_RATES.map((rate) => ({ value: String(rate), label: formatSpeechRate(rate) }))}
            />
          </View>
          {showWait ? (
            <Stepper
              layout="row"
              editable
              label={t('narration.announcementWait')}
              value={settings.announcementWaitSec}
              display={seconds(settings.announcementWaitSec)}
              step={1}
              min={1}
              max={MAX_ANNOUNCEMENT_WAIT_SEC}
              presets={[1, 3, 5, 8]}
              presetLabel={seconds}
              onChange={(value) => onChange({ announcementWaitSec: value })}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/** Countdown, hold cue, beep volume, vibration, and tone pickers for narrated mode. */
export function NarrationAudioEditor({ settings, onChange }: {
  settings: NarrationSettings;
  onChange: (patch: Partial<NarrationSettings>) => void;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const seconds = (value: number) => t('userProgram.secondsValue', { value });
  const preview = (tone: BeepTone, vol = settings.beepVolume, vib = settings.vibrate) => {
    playBeep(tone, { volume: vol > 0 ? vol : 0.75, vibrate: vib });
  };

  const toneRow = (label: string, current: BeepTone, onSelect: (tone: BeepTone) => void) => (
    <View style={[styles.eventCard, { borderColor: palette.border, backgroundColor: palette.surface }]}>
      <View style={styles.eventHead}>
        <Text style={[styles.eventTitle, { color: palette.text }]}>{label}</Text>
        <IconButton
          icon={current === 'none' ? 'volume-mute-outline' : 'volume-high-outline'}
          tone="plain"
          size={44}
          color={current === 'none' ? palette.textMuted : palette.accentStrong}
          label={t('timedMethod.previewTone', { event: label })}
          disabled={current === 'none'}
          onPress={() => preview(current)}
        />
      </View>
      <View style={styles.toneChips}>
        {BEEP_TONES.map((tone) => {
          const selected = current === tone;
          return (
            <Pressable
              key={tone}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${t(toneLabelKey(tone))}`}
              accessibilityState={{ selected }}
              onPress={() => {
                tapFeedback();
                onSelect(tone);
                if (tone !== 'none') preview(tone);
              }}
              style={({ pressed }) => [
                styles.toneChip,
                {
                  borderColor: selected ? palette.accentStrong : palette.border,
                  backgroundColor: selected ? palette.accentSoft : palette.background,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              {selected && tone !== 'none' ? <Icon name="volume-high-outline" size={14} color={palette.accentStrong} /> : null}
              <Text style={[styles.toneText, { color: selected ? palette.accentStrong : palette.text }]}>
                {t(toneLabelKey(tone))}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <Stepper
        layout="row"
        editable
        label={t('narration.countdownSec')}
        value={settings.countdownSec}
        display={settings.countdownSec === 0 ? t('narration.prepOff') : seconds(settings.countdownSec)}
        step={1}
        min={0}
        max={MAX_COUNTDOWN_SEC}
        presets={[0, 3, 5, 10]}
        presetLabel={(value) => (value === 0 ? t('narration.prepOff') : seconds(value))}
        onChange={(value) => onChange({ countdownSec: value })}
      />

      <MenuList>
        <MenuSwitchRow label={t('narration.halfwayCue')} value={settings.halfwayCue} onChange={(value) => onChange({ halfwayCue: value })} />
        <MenuSwitchRow label={t('timedMethod.vibrateWithBeeps')} value={settings.vibrate} onChange={(value) => onChange({ vibrate: value })} />
      </MenuList>

      <View style={[styles.eventCard, { borderColor: palette.border, backgroundColor: palette.surface }]}>
        <Text style={[styles.eventTitle, { color: palette.text }]}>{t('narration.holdPaceSec')}</Text>
        <View style={styles.toneChips}>
          {HOLD_PACE_OPTIONS.map((step) => {
            const selected = settings.holdPaceSec === step;
            const text = step === 0 ? t('timedMethod.paceTickOff') : seconds(step);
            return (
              <Pressable
                key={step}
                accessibilityRole="button"
                accessibilityLabel={`${t('narration.holdPaceSec')}: ${text}`}
                accessibilityState={{ selected }}
                onPress={() => { tapFeedback(); onChange({ holdPaceSec: step }); }}
                style={({ pressed }) => [
                  styles.toneChip,
                  {
                    borderColor: selected ? palette.accentStrong : palette.border,
                    backgroundColor: selected ? palette.accentSoft : palette.background,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <Text style={[styles.toneText, { color: selected ? palette.accentStrong : palette.text }]}>{text}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Label>{t('timedMethod.beepVolume')}</Label>
        <SegmentedControl
          value={closestVolumeKey(settings.beepVolume)}
          onChange={(next) => {
            const parsed = Number(next);
            onChange({ beepVolume: parsed });
            if (parsed > 0) preview(settings.workStartTone, parsed, settings.vibrate);
          }}
          options={[
            { value: '0', label: t('timedMethod.volumeMute') },
            { value: '0.5', label: '50%' },
            { value: '0.75', label: '75%' },
            { value: '1', label: '100%' },
          ]}
        />
      </View>

      {toneRow(t('narration.workStartTone'), settings.workStartTone, (tone) => onChange({ workStartTone: tone }))}
      {toneRow(t('narration.countdownTone'), settings.countdownTone, (tone) => onChange({ countdownTone: tone }))}
      {toneRow(t('narration.finishTone'), settings.finishTone, (tone) => onChange({ finishTone: tone }))}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  root: { gap: spacing.md },
  section: { gap: spacing.xs },
  sectionToggle: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: radii.control,
  },
  sectionToggleCopy: { flex: 1, minWidth: 0, gap: 2 },
  sectionToggleTitle: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  sectionToggleValue: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16 },
  eventCard: { borderWidth: 1, borderRadius: radii.control, padding: spacing.sm, gap: spacing.xs },
  eventHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  eventTitle: { flex: 1, minWidth: 0, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  toneChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  toneChip: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderRadius: radii.control,
  },
  toneText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase' },
});
