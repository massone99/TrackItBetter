import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { MP, type VbtRawFrame, type VbtRawTrack, type VbtRep } from '../../../domain/vbt';
import { Chip, Icon, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

function findFrameIndexAtTime(frames: readonly VbtRawFrame[], timeMs: number): number {
  if (frames.length === 0) return 0;
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < frames.length; i += 1) {
    const d = Math.abs(frames[i].timestampMs - timeMs);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

/** Web-compatible synchronized skeleton/trajectory scrub preview without native Skia Canvas. */
export function VbtVideoOverlay({
  rawTrack,
  reps,
  currentTimeMs,
  onTimeChange,
  maxWidth,
}: {
  videoUri: string | null;
  rawTrack: VbtRawTrack | null;
  reps: readonly VbtRep[];
  currentTimeMs: number;
  onTimeChange: (timeMs: number) => void;
  maxWidth: number;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [containerW, setContainerW] = useState(Math.min(maxWidth, 260));

  const viewWidth = Math.max(120, Math.min(containerW, 320));
  const viewHeight = 200;
  const frames = useMemo(() => rawTrack?.frames ?? [], [rawTrack]);
  const frameIndex = useMemo(() => findFrameIndexAtTime(frames, currentTimeMs), [frames, currentTimeMs]);
  const frame = frames[frameIndex] ?? null;
  const durationMs = rawTrack?.durationMs ?? (frames.at(-1)?.timestampMs ?? 1);

  const seekToFrame = (nextIdx: number) => {
    if (frames.length === 0) return;
    const clamped = Math.max(0, Math.min(frames.length - 1, nextIdx));
    onTimeChange(frames[clamped].timestampMs);
  };

  return (
    <View style={styles.container} onLayout={(e) => setContainerW(Math.max(120, Math.floor(e.nativeEvent.layout.width)))}>
      <View style={[styles.stage, { width: viewWidth, height: viewHeight, backgroundColor: palette.mediaBackdrop, borderColor: palette.border }]}>
        {showSkeleton && frame && frame.landmarks.length >= 29
          ? [MP.leftShoulder, MP.rightShoulder, MP.leftElbow, MP.rightElbow, MP.leftWrist, MP.rightWrist, MP.leftHip, MP.rightHip].map((idx) => {
              const lm = frame.landmarks[idx];
              if (!lm) return null;
              return (
                <View
                  key={idx}
                  style={[
                    styles.dot,
                    { left: lm.x * viewWidth - 4, top: lm.y * viewHeight - 4, backgroundColor: palette.accentStrong },
                  ]}
                />
              );
            })
          : null}
      </View>

      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={t('vbt.playbackTitle')}
        onPress={(e) => {
          if (durationMs <= 0) return;
          const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / Math.max(1, viewWidth)));
          seekToFrame(findFrameIndexAtTime(frames, ratio * durationMs));
        }}
        style={[styles.timeline, { width: viewWidth, backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}
      >
        {reps.map((rep) => {
          const leftPct = Math.max(0, Math.min(100, (rep.concentricStartMs / Math.max(1, durationMs)) * 100));
          const widthPct = Math.max(2, ((rep.concentricEndMs - rep.concentricStartMs) / Math.max(1, durationMs)) * 100);
          return (
            <View
              key={rep.repIndex}
              style={[
                styles.repBand,
                { left: `${leftPct}%`, width: `${widthPct}%`, backgroundColor: rep.classification === 'strict_full_rom' ? palette.success : palette.record },
              ]}
            />
          );
        })}
        <View style={[styles.cursor, { left: `${Math.max(0, Math.min(98, (currentTimeMs / Math.max(1, durationMs)) * 100))}%`, backgroundColor: palette.accentStrong }]} />
      </Pressable>

      <View style={styles.controlsRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.prevFrame')} onPress={() => seekToFrame(frameIndex - 1)} style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}>
          <Icon name="play-skip-back" size={18} color={palette.text} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.nextFrame')} onPress={() => seekToFrame(frameIndex + 1)} style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}>
          <Icon name="play-skip-forward" size={18} color={palette.text} />
        </Pressable>
        <Text style={[styles.mono, { color: palette.textMuted }]}>{`${(currentTimeMs / 1000).toFixed(2)}s`}</Text>
      </View>

      <Chip label={t('vbt.showSkeleton')} selected={showSkeleton} onPress={() => setShowSkeleton((v) => !v)} />
    </View>
  );
}

const baseStyles = StyleSheet.create({
  container: { width: '100%', gap: 12, alignItems: 'center' },
  stage: { borderRadius: radii.control, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  dot: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
  timeline: { height: 24, borderRadius: radii.small, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  repBand: { position: 'absolute', top: 0, bottom: 0, opacity: 0.45 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctrlBtn: { minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  mono: { fontFamily: fonts.mono, fontSize: 13 },
});
