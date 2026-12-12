import { Canvas, Circle, Line, Path, Skia, vec } from '@shopify/react-native-skia';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { MP, type VbtRawFrame, type VbtRawTrack, type VbtRep } from '../../../domain/vbt';
import { Chip, Icon, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

const SKELETON_EDGES: [number, number][] = [
  [MP.leftShoulder, MP.rightShoulder],
  [MP.leftHip, MP.rightHip],
  [MP.leftShoulder, MP.leftHip],
  [MP.rightShoulder, MP.rightHip],
  [MP.leftShoulder, MP.leftElbow],
  [MP.leftElbow, MP.leftWrist],
  [MP.rightShoulder, MP.rightElbow],
  [MP.rightElbow, MP.rightWrist],
  [MP.leftHip, MP.leftKnee],
  [MP.leftKnee, MP.leftAnkle],
  [MP.rightHip, MP.rightKnee],
  [MP.rightKnee, MP.rightAnkle],
];

function findFrameIndexAtTime(frames: readonly VbtRawFrame[], timeMs: number): number {
  if (frames.length === 0) return 0;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].timestampMs < timeMs) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(frames[lo - 1].timestampMs - timeMs) < Math.abs(frames[lo].timestampMs - timeMs)) {
    return lo - 1;
  }
  return lo;
}

/**
 * Synchronized video player + Skia skeleton & bar/body-path overlay with frame-by-frame
 * navigation, slow-motion speeds, and rep-boundary timeline markers.
 */
export function VbtVideoOverlay({
  videoUri,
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
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 0.5 | 0.25>(1);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [showPath, setShowPath] = useState(true);
  const [containerW, setContainerW] = useState(Math.min(maxWidth, 260));

  const player = useVideoPlayer(videoUri ?? '', (instance) => {
    instance.loop = false;
    instance.timeUpdateEventInterval = 0.03;
  });

  useEffect(() => {
    if (!videoUri) return;
    const subTime = player.addListener('timeUpdate', (payload) => {
      onTimeChange(payload.currentTime * 1000);
    });
    const subPlay = player.addListener('playingChange', (payload) => {
      setPlaying(payload.isPlaying);
    });
    return () => {
      subTime.remove();
      subPlay.remove();
    };
  }, [player, videoUri, onTimeChange]);

  const aspect = rawTrack && rawTrack.width > 0 && rawTrack.height > 0 ? rawTrack.width / rawTrack.height : 9 / 16;
  const viewWidth = Math.max(120, Math.min(containerW, 340));
  const viewHeight = Math.round(viewWidth / Math.max(0.4, Math.min(1.8, aspect)));

  const frames = useMemo(() => rawTrack?.frames ?? [], [rawTrack]);
  const frameIndex = useMemo(() => findFrameIndexAtTime(frames, currentTimeMs), [frames, currentTimeMs]);
  const frame = frames[frameIndex] ?? null;
  const durationMs = rawTrack?.durationMs ?? (frames.at(-1)?.timestampMs ?? 1);

  const trailPath = useMemo(() => {
    if (!showPath || frames.length < 2) return null;
    const p = Skia.Path.Make();
    const startIdx = Math.max(0, frameIndex - 45);
    let started = false;
    for (let i = startIdx; i <= frameIndex; i += 1) {
      const f = frames[i];
      let nx: number | null = null;
      let ny: number | null = null;
      if (f.equipment && f.equipment.confidence >= 0.45) {
        nx = f.equipment.x;
        ny = f.equipment.y;
      } else if (f.landmarks.length > MP.rightShoulder) {
        nx = (f.landmarks[MP.leftShoulder].x + f.landmarks[MP.rightShoulder].x) / 2;
        ny = (f.landmarks[MP.leftShoulder].y + f.landmarks[MP.rightShoulder].y) / 2;
      }
      if (nx === null || ny === null) continue;
      if (!started) {
        p.moveTo(nx * viewWidth, ny * viewHeight);
        started = true;
      } else {
        p.lineTo(nx * viewWidth, ny * viewHeight);
      }
    }
    return started ? p : null;
  }, [showPath, frames, frameIndex, viewWidth, viewHeight]);

  const seekToFrame = (nextIdx: number) => {
    if (frames.length === 0) return;
    const clamped = Math.max(0, Math.min(frames.length - 1, nextIdx));
    const tsMs = frames[clamped].timestampMs;
    if (videoUri) {
      player.pause();
      // eslint-disable-next-line react-hooks/immutability
      player.currentTime = tsMs / 1000;
    }
    onTimeChange(tsMs);
  };

  const togglePlay = () => {
    if (!videoUri) return;
    if (playing) player.pause();
    else player.play();
  };

  const cycleSpeed = () => {
    const next: 1 | 0.5 | 0.25 = speed === 1 ? 0.5 : speed === 0.5 ? 0.25 : 1;
    setSpeed(next);
    if (videoUri) {
      // eslint-disable-next-line react-hooks/immutability
      player.playbackRate = next;
    }
  };

  return (
    <View style={styles.container} onLayout={(e) => setContainerW(Math.max(120, Math.floor(e.nativeEvent.layout.width)))}>
      <View style={[styles.stage, { width: viewWidth, height: viewHeight, backgroundColor: palette.mediaBackdrop, borderColor: palette.border }]}>
        {videoUri ? <VideoView player={player} nativeControls={false} contentFit="contain" style={StyleSheet.absoluteFill} /> : null}
        <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
          {trailPath ? <Path path={trailPath} color={palette.record} style="stroke" strokeWidth={2.5} /> : null}
          {showSkeleton && frame && frame.landmarks.length >= 29
            ? SKELETON_EDGES.map(([a, b]) => {
                const pa = frame.landmarks[a];
                const pb = frame.landmarks[b];
                if (!pa || !pb || pa.visibility < 0.3 || pb.visibility < 0.3) return null;
                return (
                  <Line
                    key={`${a}-${b}`}
                    p1={vec(pa.x * viewWidth, pa.y * viewHeight)}
                    p2={vec(pb.x * viewWidth, pb.y * viewHeight)}
                    color={palette.accentStrong}
                    strokeWidth={2}
                  />
                );
              })
            : null}
          {showSkeleton && frame && frame.landmarks.length >= 29
            ? [MP.nose, MP.leftShoulder, MP.rightShoulder, MP.leftElbow, MP.rightElbow, MP.leftWrist, MP.rightWrist, MP.leftHip, MP.rightHip, MP.leftKnee, MP.rightKnee, MP.leftAnkle, MP.rightAnkle].map(
                (idx) => {
                  const lm = frame.landmarks[idx];
                  if (!lm) return null;
                  const low = lm.visibility < 0.45;
                  return (
                    <Circle
                      key={idx}
                      cx={lm.x * viewWidth}
                      cy={lm.y * viewHeight}
                      r={4}
                      color={low ? palette.warning : palette.accentText}
                      style={low ? 'stroke' : 'fill'}
                      strokeWidth={1.5}
                    />
                  );
                },
              )
            : null}
          {frame?.equipment && frame.equipment.confidence >= 0.45 ? (
            <Circle
              cx={frame.equipment.x * viewWidth}
              cy={frame.equipment.y * viewHeight}
              r={10}
              color={palette.success}
              style="stroke"
              strokeWidth={2.5}
            />
          ) : null}
        </Canvas>
      </View>

      {/* Interactive phase timeline showing rep concentric/eccentric bands */}
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={t('vbt.playbackTitle')}
        onPress={(e) => {
          if (durationMs <= 0) return;
          const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / Math.max(1, viewWidth)));
          const targetMs = ratio * durationMs;
          seekToFrame(findFrameIndexAtTime(frames, targetMs));
        }}
        style={[styles.timeline, { width: viewWidth, backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}
      >
        {reps.map((rep) => {
          const leftPct = Math.max(0, Math.min(100, (rep.concentricStartMs / Math.max(1, durationMs)) * 100));
          const widthPct = Math.max(1, ((rep.concentricEndMs - rep.concentricStartMs) / Math.max(1, durationMs)) * 100);
          return (
            <View
              key={rep.repIndex}
              style={[
                styles.repBand,
                {
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  backgroundColor: rep.classification === 'strict_full_rom' ? palette.success : palette.record,
                },
              ]}
            />
          );
        })}
        <View
          style={[
            styles.cursor,
            { left: `${Math.max(0, Math.min(99, (currentTimeMs / Math.max(1, durationMs)) * 100))}%`, backgroundColor: palette.accentStrong },
          ]}
        />
      </Pressable>

      <View style={styles.controlsRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.prevFrame')} onPress={() => seekToFrame(frameIndex - 1)} style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}>
          <Icon name="play-skip-back" size={18} color={palette.text} />
        </Pressable>
        {videoUri ? (
          <Pressable accessibilityRole="button" accessibilityLabel={playing ? t('vbt.pause') : t('vbt.play')} onPress={togglePlay} style={[styles.ctrlBtn, { backgroundColor: palette.accent }]}>
            <Icon name={playing ? 'pause' : 'play'} size={18} color={palette.accentText} />
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.nextFrame')} onPress={() => seekToFrame(frameIndex + 1)} style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}>
          <Icon name="play-skip-forward" size={18} color={palette.text} />
        </Pressable>
        <Pressable accessibilityRole="button" onPress={cycleSpeed} style={[styles.speedBtn, { backgroundColor: palette.surfaceMuted }]}>
          <Text style={[styles.mono, { color: palette.accentStrong }]}>{`${speed}×`}</Text>
        </Pressable>
        <Text style={[styles.mono, { color: palette.textMuted }]}>{`${(currentTimeMs / 1000).toFixed(2)}s`}</Text>
      </View>

      <View style={styles.chipsRow}>
        <Chip label={t('vbt.showSkeleton')} selected={showSkeleton} onPress={() => setShowSkeleton((v) => !v)} />
        <Chip label={t('vbt.showPath')} selected={showPath} onPress={() => setShowPath((v) => !v)} />
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  container: { width: '100%', gap: 12, alignItems: 'center' },
  stage: { borderRadius: radii.control, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  timeline: { height: 24, borderRadius: radii.small, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  repBand: { position: 'absolute', top: 0, bottom: 0, opacity: 0.45 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctrlBtn: { minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  speedBtn: { minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: 10, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  mono: { fontFamily: fonts.mono, fontSize: 13 },
});
