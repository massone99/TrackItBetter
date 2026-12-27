import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  MP,
  normalizeVbtRawTrackTimestamps,
  resolveTrackedPointOnFrame,
  type TimeSeriesSample,
  type TrackedPointSource,
  type TrackingTarget,
  type VbtArchetype,
  type VbtRawFrame,
  type VbtRawTrack,
  type VbtRep,
} from '../../../domain/vbt';
import { Chip, Icon, Tag, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';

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

const KEY_JOINTS = [
  MP.nose,
  MP.leftShoulder,
  MP.rightShoulder,
  MP.leftElbow,
  MP.rightElbow,
  MP.leftWrist,
  MP.rightWrist,
  MP.leftHip,
  MP.rightHip,
  MP.leftKnee,
  MP.rightKnee,
  MP.leftAnkle,
  MP.rightAnkle,
];

const PLAYBACK_SPEEDS = [0.25, 0.5, 0.75, 1] as const;
type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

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

function findActiveRep(reps: readonly VbtRep[], timeMs: number): VbtRep | null {
  for (const rep of reps) {
    if (timeMs >= rep.startMs - 50 && timeMs <= rep.endMs + 50) return rep;
  }
  return null;
}

export interface VbtVideoOverlayController {
  getTimeMs: () => number;
  seekAndPause: (ms: number) => void;
  playRange: (startMs: number, endMs: number) => void;
}

/** Web-compatible synchronized skeleton/trajectory replayer with playback, speeds, rep jump/loop, and 48dp timeline. */
export function VbtVideoOverlay({
  title: _title,
  videoMissing = false,
  rawTrack,
  reps,
  series,
  trackedPoint = 'shoulder_midpoint',
  trackingTarget = 'anatomical',
  archetype = 'pull_up',
  trimStartMs = null,
  trimEndMs = null,
  trimEditing = false,
  onToggleExcludeRep: _onToggleExcludeRep,
  recomputing: _recomputing = false,
  controllerRef,
  currentTimeMs,
  onTimeChange,
  maxWidth,
}: {
  title?: string;
  videoUri: string | null;
  videoMissing?: boolean;
  rawTrack: VbtRawTrack | null;
  reps: readonly VbtRep[];
  series?: readonly TimeSeriesSample[];
  trackedPoint?: TrackedPointSource;
  trackingTarget?: TrackingTarget;
  archetype?: VbtArchetype;
  trimStartMs?: number | null;
  trimEndMs?: number | null;
  trimEditing?: boolean;
  onToggleExcludeRep?: (repIndex: number, nextExcluded: boolean) => void;
  recomputing?: boolean;
  /** Full screen only, which the web player does not have. */
  onApplyTrim?: (startMs: number | null, endMs: number | null) => Promise<boolean>;
  trimResetsEdits?: boolean;
  toastMessage?: string | null;
  toastActionLabel?: string;
  onToastAction?: () => void;
  onToastHide?: () => void;
  onExpandedChange?: (expanded: boolean) => void;
  controllerRef?: { current: VbtVideoOverlayController | null };
  currentTimeMs: number;
  onTimeChange: (timeMs: number) => void;
  maxWidth: number;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [playing, setPlaying] = useState(false);
  const [playTimeMs, setPlayTimeMs] = useState(currentTimeMs);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [loopRep, setLoopRep] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [showPath, setShowPath] = useState(true);
  const [showTarget, setShowTarget] = useState(true);
  const [containerW, setContainerW] = useState(Math.min(maxWidth, 320));

  const normalizedTrack = useMemo(
    () => (rawTrack ? normalizeVbtRawTrackTimestamps(rawTrack) : null),
    [rawTrack],
  );
  const displayTimeMs = playing ? playTimeMs : currentTimeMs;
  const frames = useMemo(() => normalizedTrack?.frames ?? [], [normalizedTrack]);
  const durationMs = normalizedTrack?.durationMs ?? (frames.at(-1)?.timestampMs ?? 1);
  const activeReps = useMemo(() => reps.filter((r) => !r.excluded), [reps]);
  const effectiveLoopRep = loopRep && activeReps.length > 0;
  const hasTrim = trimStartMs !== null || trimEndMs !== null;
  const effectiveTrimStartMs = trimStartMs !== null ? Math.max(0, Math.min(durationMs, trimStartMs)) : 0;
  const effectiveTrimEndMs = trimEndMs !== null ? Math.max(effectiveTrimStartMs, Math.min(durationMs, trimEndMs)) : durationMs;
  const frameIndex = useMemo(() => findFrameIndexAtTime(frames, displayTimeMs), [frames, displayTimeMs]);
  const frame = frames[frameIndex] ?? null;
  const activeRep = useMemo(() => findActiveRep(activeReps, displayTimeMs) ?? activeReps[0] ?? null, [activeReps, displayTimeMs]);

  const speedRef = useRef<PlaybackSpeed>(speed);
  const loopRepRef = useRef(effectiveLoopRep);
  const activeRepRef = useRef<VbtRep | null>(activeRep);
  const previewRangeRef = useRef<{ startMs: number; endMs: number } | null>(null);
  const trimBoundsRef = useRef({ active: false, startMs: 0, endMs: durationMs });
  const cursorRef = useRef(currentTimeMs);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    loopRepRef.current = effectiveLoopRep;
  }, [effectiveLoopRep]);
  useEffect(() => {
    activeRepRef.current = activeRep;
  }, [activeRep]);
  useEffect(() => {
    trimBoundsRef.current = {
      active: hasTrim && !trimEditing,
      startMs: effectiveTrimStartMs,
      endMs: effectiveTrimEndMs,
    };
  }, [hasTrim, trimEditing, effectiveTrimStartMs, effectiveTrimEndMs]);
  useEffect(() => {
    if (!playing) cursorRef.current = currentTimeMs;
  }, [currentTimeMs, playing]);

  useEffect(() => {
    if (!playing || frames.length < 2) return;
    let rafId = 0;
    let lastWall = performance.now();
    let lastPush = lastWall;

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastWall)) * speedRef.current;
      lastWall = now;
      let nextMs = cursorRef.current + dt;
      const rep = activeRepRef.current;
      const previewRange = previewRangeRef.current;
      const tb = trimBoundsRef.current;
      const stopAtMs = previewRange ? previewRange.endMs : tb.active ? tb.endMs : durationMs;
      if (!previewRange && loopRepRef.current && rep) {
        if (nextMs >= rep.endMs || nextMs < rep.startMs) nextMs = rep.startMs;
      } else if (nextMs >= stopAtMs) {
        previewRangeRef.current = null;
        cursorRef.current = stopAtMs;
        setPlayTimeMs(stopAtMs);
        setPlaying(false);
        onTimeChange(stopAtMs);
        return;
      }
      cursorRef.current = nextMs;
      setPlayTimeMs(nextMs);
      if (now - lastPush >= 220) {
        lastPush = now;
        onTimeChange(nextMs);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, frames.length, durationMs, onTimeChange]);

  const aspect = rawTrack && rawTrack.width > 0 && rawTrack.height > 0 ? rawTrack.width / rawTrack.height : 9 / 16;
  let viewWidth = Math.max(120, Math.min(containerW, 340));
  let viewHeight = Math.round(viewWidth / aspect);
  if (viewHeight > 360) {
    viewHeight = 360;
    viewWidth = Math.max(120, Math.round(viewHeight * aspect));
  }

  const seekToMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(durationMs, ms));
      previewRangeRef.current = null;
      setPlaying(false);
      cursorRef.current = clamped;
      setPlayTimeMs(clamped);
      onTimeChange(clamped);
    },
    [durationMs, onTimeChange],
  );

  const playRange = useCallback(
    (startMs: number, endMs: number) => {
      if (frames.length < 2) return;
      const s = Math.max(0, Math.min(durationMs, startMs));
      const e = Math.max(s, Math.min(durationMs, endMs));
      if (e <= s) return;
      previewRangeRef.current = { startMs: s, endMs: e };
      cursorRef.current = s;
      setPlayTimeMs(s);
      setPlaying(true);
    },
    [frames.length, durationMs],
  );

  useEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = {
      getTimeMs: () => cursorRef.current,
      seekAndPause: seekToMs,
      playRange,
    };
    return () => {
      controllerRef.current = null;
    };
  }, [controllerRef, seekToMs, playRange]);

  const seekToFrame = (nextIdx: number) => {
    if (frames.length === 0) return;
    const clamped = Math.max(0, Math.min(frames.length - 1, nextIdx));
    seekToMs(frames[clamped].timestampMs);
  };

  const jumpToRep = (delta: -1 | 1) => {
    if (activeReps.length === 0) return;
    if (delta > 0) {
      const next = activeReps.find((r) => r.startMs > displayTimeMs + 60) ?? activeReps[0];
      seekToMs(next.startMs);
    } else {
      const prev = [...activeReps].reverse().find((r) => r.startMs < displayTimeMs - 120) ?? activeReps[activeReps.length - 1];
      seekToMs(prev.startMs);
    }
  };

  const togglePlay = () => {
    if (frames.length < 2) return;
    previewRangeRef.current = null;
    if (playing) {
      setPlaying(false);
      onTimeChange(cursorRef.current);
      return;
    }
    let startMs = displayTimeMs;
    if (effectiveLoopRep && activeRep && (startMs < activeRep.startMs || startMs >= activeRep.endMs - 40)) {
      startMs = activeRep.startMs;
    } else if (hasTrim && !trimEditing) {
      if (startMs < effectiveTrimStartMs || startMs >= effectiveTrimEndMs - 40) {
        startMs = effectiveTrimStartMs;
      }
    } else if (startMs >= durationMs - 40) {
      startMs = 0;
    }
    cursorRef.current = startMs;
    setPlayTimeMs(startMs);
    setPlaying(true);
  };

  const trailPoints = useMemo(() => {
    if (!showPath || frames.length < 2) return [];
    const startIdx = Math.max(0, frameIndex - 45);
    const pts: { x: number; y: number }[] = [];
    for (let i = startIdx; i <= frameIndex; i += 2) {
      const res = resolveTrackedPointOnFrame(frames[i], trackedPoint, trackingTarget, archetype);
      if (res.point) pts.push({ x: res.point.x * viewWidth, y: res.point.y * viewHeight });
    }
    return pts;
  }, [showPath, frames, frameIndex, trackedPoint, trackingTarget, archetype, viewWidth, viewHeight]);

  const targetPoint = useMemo(() => {
    if (!frame) return null;
    return resolveTrackedPointOnFrame(frame, trackedPoint, trackingTarget, archetype).point;
  }, [frame, trackedPoint, trackingTarget, archetype]);

  const liveSample = useMemo(() => {
    if (!series || series.length === 0) return null;
    let best = series[0];
    let bestDiff = Math.abs(best.timestampMs - displayTimeMs);
    for (let i = 1; i < series.length; i += 1) {
      const d = Math.abs(series[i].timestampMs - displayTimeMs);
      if (d < bestDiff) {
        best = series[i];
        bestDiff = d;
      }
    }
    return best;
  }, [series, displayTimeMs]);

  return (
    <View style={styles.container} onLayout={(e) => setContainerW(Math.max(120, Math.floor(e.nativeEvent.layout.width)))}>
      {videoMissing ? <Tag color={palette.warning}>{t('vbt.videoMissingSkeletonOnly')}</Tag> : null}

      <View style={[styles.stage, { width: viewWidth, height: viewHeight, backgroundColor: palette.mediaBackdrop, borderColor: palette.border }]}>
        {trailPoints.map((pt, idx) => (
          <View
            key={idx}
            pointerEvents="none"
            style={[styles.trailDot, { left: pt.x - 2, top: pt.y - 2, backgroundColor: palette.record }]}
          />
        ))}
        {showSkeleton && frame && frame.landmarks.length >= 29
          ? SKELETON_EDGES.map(([a, b]) => {
              const pa = frame.landmarks[a];
              const pb = frame.landmarks[b];
              if (!pa || !pb || pa.visibility < 0.3 || pb.visibility < 0.3) return null;
              const x1 = pa.x * viewWidth;
              const y1 = pa.y * viewHeight;
              const x2 = pb.x * viewWidth;
              const y2 = pb.y * viewHeight;
              const len = Math.hypot(x2 - x1, y2 - y1);
              const deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
              return (
                <View
                  key={`${a}-${b}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: (x1 + x2) / 2 - len / 2,
                    top: (y1 + y2) / 2 - 1,
                    width: len,
                    height: 2,
                    backgroundColor: palette.accentStrong,
                    transform: [{ rotate: `${deg}deg` }],
                  }}
                />
              );
            })
          : null}
        {showSkeleton && frame && frame.landmarks.length >= 29
          ? KEY_JOINTS.map((idx) => {
              const lm = frame.landmarks[idx];
              if (!lm || lm.visibility < 0.25) return null;
              return (
                <View
                  key={idx}
                  pointerEvents="none"
                  style={[
                    styles.dot,
                    {
                      left: lm.x * viewWidth - 3.5,
                      top: lm.y * viewHeight - 3.5,
                      backgroundColor: lm.visibility < 0.45 ? palette.warning : palette.accentText,
                    },
                  ]}
                />
              );
            })
          : null}
        {showTarget && targetPoint ? (
          <View
            pointerEvents="none"
            style={[
              styles.targetRing,
              { left: targetPoint.x * viewWidth - 10, top: targetPoint.y * viewHeight - 10, borderColor: palette.success },
            ]}
          />
        ) : null}
        {liveSample ? (
          <View pointerEvents="none" style={[styles.hudPill, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={[styles.hudText, { color: palette.text }]}>
              {liveSample.velocityMs !== null ? `${liveSample.velocityMs.toFixed(2)} m/s` : `${liveSample.velocityNorm.toFixed(2)} /s`}
            </Text>
          </View>
        ) : null}
      </View>

      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={t('vbt.playbackTitle')}
        onPress={(e) => {
          if (durationMs <= 0) return;
          const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / Math.max(1, viewWidth)));
          seekToFrame(findFrameIndexAtTime(frames, ratio * durationMs));
        }}
        style={[styles.timelineHitBox, { width: viewWidth }]}
      >
        <View style={[styles.timelineTrack, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
          {activeReps.map((rep) => {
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
          {hasTrim ? (
            <>
              {effectiveTrimStartMs > 0 ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.trimMask,
                    { left: 0, width: `${Math.max(0, Math.min(100, (effectiveTrimStartMs / Math.max(1, durationMs)) * 100))}%`, backgroundColor: palette.mediaScrim },
                  ]}
                />
              ) : null}
              {effectiveTrimEndMs < durationMs ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.trimMask,
                    { left: `${Math.max(0, Math.min(100, (effectiveTrimEndMs / Math.max(1, durationMs)) * 100))}%`, right: 0, backgroundColor: palette.mediaScrim },
                  ]}
                />
              ) : null}
              <View
                pointerEvents="none"
                style={[styles.trimBracket, { left: `${Math.max(0, Math.min(99, (effectiveTrimStartMs / Math.max(1, durationMs)) * 100))}%`, backgroundColor: palette.warning }]}
              />
              <View
                pointerEvents="none"
                style={[styles.trimBracket, { left: `${Math.max(0, Math.min(99, (effectiveTrimEndMs / Math.max(1, durationMs)) * 100))}%`, backgroundColor: palette.warning }]}
              />
            </>
          ) : null}
          <View
            style={[
              styles.cursor,
              { left: `${Math.max(0, Math.min(98, (displayTimeMs / Math.max(1, durationMs)) * 100))}%`, backgroundColor: palette.accentStrong },
            ]}
          />
        </View>
      </Pressable>

      <View style={styles.controlsRow}>
        {activeReps.length > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.prevRep')} onPress={() => jumpToRep(-1)} style={pressable([styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }])}>
            <Icon name="chevron-back" size={18} color={palette.text} />
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.prevFrame')} onPress={() => seekToFrame(frameIndex - 1)} style={pressable([styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }])}>
          <Icon name="play-skip-back" size={18} color={palette.text} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={playing ? t('vbt.pause') : t('vbt.play')} onPress={togglePlay} style={pressable([styles.ctrlBtn, { backgroundColor: palette.accent }])}>
          <Icon name={playing ? 'pause' : 'play'} size={18} color={palette.accentText} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.nextFrame')} onPress={() => seekToFrame(frameIndex + 1)} style={pressable([styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }])}>
          <Icon name="play-skip-forward" size={18} color={palette.text} />
        </Pressable>
        {activeReps.length > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('vbt.nextRep')} onPress={() => jumpToRep(1)} style={pressable([styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }])}>
            <Icon name="chevron-forward" size={18} color={palette.text} />
          </Pressable>
        ) : null}
        {activeReps.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('vbt.loopActiveRep')}
            onPress={() => setLoopRep((v) => !v)}
            style={pressable([styles.ctrlBtn, { backgroundColor: loopRep ? palette.accentSoft : palette.surfaceMuted }])}
          >
            <Icon name="repeat" size={18} color={loopRep ? palette.accentStrong : palette.text} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.metaRow}>
        <View style={styles.speedRow}>
          {PLAYBACK_SPEEDS.map((s) => (
            <Chip key={s} label={`${s}×`} selected={speed === s} onPress={() => setSpeed(s)} />
          ))}
        </View>
        <Text style={[styles.mono, { color: palette.textMuted }]}>
          {`${(displayTimeMs / 1000).toFixed(2)}s${frames.length > 0 ? ` · ${frameIndex + 1}/${frames.length}` : ''}`}
        </Text>
      </View>

      <View style={styles.chipsRow}>
        <Chip label={t('vbt.showSkeleton')} selected={showSkeleton} onPress={() => setShowSkeleton((v) => !v)} />
        <Chip label={t('vbt.showPath')} selected={showPath} onPress={() => setShowPath((v) => !v)} />
        <Chip label={t('vbt.showTarget')} selected={showTarget} onPress={() => setShowTarget((v) => !v)} />
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  container: { width: '100%', gap: 10, alignItems: 'center' },
  stage: { borderRadius: radii.control, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  dot: { position: 'absolute', width: 7, height: 7, borderRadius: 4 },
  trailDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, opacity: 0.7 },
  targetRing: { position: 'absolute', width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
  hudPill: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  hudText: { fontFamily: fonts.mono, fontSize: 12, fontWeight: '700' },
  timelineHitBox: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  timelineTrack: { height: 18, borderRadius: radii.small, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  repBand: { position: 'absolute', top: 0, bottom: 0, opacity: 0.6 },
  trimMask: { position: 'absolute', top: 0, bottom: 0, opacity: 0.72 },
  trimBracket: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctrlBtn: { minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  metaRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  speedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  mono: { fontFamily: fonts.mono, fontSize: 13 },
});
