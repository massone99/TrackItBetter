import { Canvas, Circle, Line, Path, Skia, vec } from '@shopify/react-native-skia';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import {
  MP,
  resolveTrackedPointOnFrame,
  type TimeSeriesSample,
  type TrackedPointSource,
  type TrackingTarget,
  type VbtArchetype,
  type VbtRawFrame,
  type VbtRawTrack,
  type VbtRep,
} from '../../../domain/vbt';
import { ActionButton, Chip, Icon, IconButton, Tag, Text } from '../../../shared/components/ui';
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
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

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

function findSeriesIndexAtTime(series: readonly TimeSeriesSample[], timeMs: number): number {
  if (series.length === 0) return -1;
  let lo = 0;
  let hi = series.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].timestampMs < timeMs) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(series[lo - 1].timestampMs - timeMs) < Math.abs(series[lo].timestampMs - timeMs)) {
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

function setPlayerTimeSec(p: { currentTime: number }, sec: number): void {
  p.currentTime = Math.max(0, sec);
}

function setPlayerPlaybackRate(p: { playbackRate: number }, rate: number): void {
  p.playbackRate = rate;
}

function setPlayerMuted(p: { muted: boolean }, muted: boolean): void {
  p.muted = muted;
}

function setSharedNumber(sv: { value: number }, next: number): void {
  sv.value = next;
}

export interface VbtVideoOverlayProps {
  videoUri: string | null;
  videoMissing?: boolean;
  rawTrack: VbtRawTrack | null;
  reps: readonly VbtRep[];
  series?: readonly TimeSeriesSample[];
  trackedPoint?: TrackedPointSource;
  trackingTarget?: TrackingTarget;
  archetype?: VbtArchetype;
  currentTimeMs: number;
  onTimeChange: (timeMs: number) => void;
  maxWidth: number;
}

/**
 * Synchronized video + Skia skeleton/trajectory replayer with drift-free seeking,
 * variable speeds (0.25x..1x), ±1 frame stepping, 48dp drag scrubber, rep jump & loop,
 * per-layer overlay toggles, live velocity HUD, skeleton-only playback, pinch-zoom, and expand modal.
 */
export function VbtVideoOverlay({
  videoUri,
  videoMissing = false,
  rawTrack,
  reps,
  series,
  trackedPoint = 'shoulder_midpoint',
  trackingTarget = 'anatomical',
  archetype = 'pull_up',
  currentTimeMs,
  onTimeChange,
  maxWidth,
}: VbtVideoOverlayProps) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const { width: screenW, height: screenH } = useWindowDimensions();

  const effectiveVideoUri = videoMissing ? null : videoUri;
  const [playing, setPlaying] = useState(false);
  const [playTimeMs, setPlayTimeMs] = useState(currentTimeMs);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [loopRep, setLoopRep] = useState(false);
  const [muted, setMuted] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const [showSkeleton, setShowSkeleton] = useState(true);
  const [showPath, setShowPath] = useState(true);
  const [showTarget, setShowTarget] = useState(true);
  const [showHud, setShowHud] = useState(true);

  const [containerW, setContainerW] = useState(Math.min(maxWidth, 320));
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const zoomStartSv = useSharedValue(1);
  const panStartXSv = useSharedValue(0);
  const panStartYSv = useSharedValue(0);

  // Track last time pushed to parent so external seeks (rep/chart taps) are distinguished cleanly.
  const lastReportedMsSv = useSharedValue(currentTimeMs);
  const lastParentPushWallRef = useRef(0);
  const loopRepRef = useRef(loopRep);
  const activeRepRef = useRef<VbtRep | null>(null);
  const speedRef = useRef<PlaybackSpeed>(speed);

  const displayTimeMs = playing ? playTimeMs : currentTimeMs;
  const frames = useMemo(() => rawTrack?.frames ?? [], [rawTrack]);
  const durationMs = rawTrack?.durationMs ?? (frames.at(-1)?.timestampMs ?? 1);
  const frameIndex = useMemo(() => findFrameIndexAtTime(frames, displayTimeMs), [frames, displayTimeMs]);
  const frame = frames[frameIndex] ?? null;
  const activeRep = useMemo(() => findActiveRep(reps, displayTimeMs) ?? reps[0] ?? null, [reps, displayTimeMs]);

  useEffect(() => {
    loopRepRef.current = loopRep;
  }, [loopRep]);

  useEffect(() => {
    activeRepRef.current = activeRep;
  }, [activeRep]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  const player = useVideoPlayer(effectiveVideoUri ?? '', (instance) => {
    instance.loop = false;
    instance.muted = true;
    instance.timeUpdateEventInterval = 0.03;
  });

  // Sync external seeks (rep list / chart clicks) directly into the native video player.
  useEffect(() => {
    if (!effectiveVideoUri) return;
    if (Math.abs(currentTimeMs - lastReportedMsSv.value) > 40) {
      setSharedNumber(lastReportedMsSv, currentTimeMs);
      setPlayerTimeSec(player, currentTimeMs / 1000);
    }
  }, [currentTimeMs, effectiveVideoUri, player, lastReportedMsSv]);

  // Native video playback listener with active-rep looping & throttled parent sync (prevents 33 Hz full-screen re-renders).
  useEffect(() => {
    if (!effectiveVideoUri) return;
    const subTime = player.addListener('timeUpdate', (payload) => {
      let nextMs = payload.currentTime * 1000;
      const rep = activeRepRef.current;
      if (loopRepRef.current && rep && nextMs >= rep.endMs) {
        nextMs = rep.startMs;
        setPlayerTimeSec(player, rep.startMs / 1000);
      }
      setPlayTimeMs(nextMs);
      const now = Date.now();
      if (now - lastParentPushWallRef.current >= 220) {
        lastParentPushWallRef.current = now;
        setSharedNumber(lastReportedMsSv, nextMs);
        onTimeChange(nextMs);
      }
    });
    const subPlay = player.addListener('playingChange', (payload) => {
      setPlaying(payload.isPlaying);
      if (!payload.isPlaying) {
        const finalMs = player.currentTime * 1000;
        setSharedNumber(lastReportedMsSv, finalMs);
        setPlayTimeMs(finalMs);
        onTimeChange(finalMs);
      }
    });
    return () => {
      subTime.remove();
      subPlay.remove();
    };
  }, [player, effectiveVideoUri, onTimeChange, lastReportedMsSv]);

  // Skeleton-only animation loop when playing without a video file (live/imported/video-stripped sessions).
  useEffect(() => {
    if (effectiveVideoUri || !playing || frames.length < 2) return;
    let rafId = 0;
    let lastWall = performance.now();
    let cursorMs = lastReportedMsSv.value;

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastWall)) * speedRef.current;
      lastWall = now;
      cursorMs += dt;
      const rep = activeRepRef.current;
      if (loopRepRef.current && rep) {
        if (cursorMs >= rep.endMs || cursorMs < rep.startMs) {
          cursorMs = rep.startMs;
        }
      } else if (cursorMs >= durationMs) {
        cursorMs = durationMs;
        setSharedNumber(lastReportedMsSv, cursorMs);
        setPlayTimeMs(cursorMs);
        setPlaying(false);
        onTimeChange(cursorMs);
        return;
      }
      setPlayTimeMs(cursorMs);
      if (now - lastParentPushWallRef.current >= 220) {
        lastParentPushWallRef.current = now;
        setSharedNumber(lastReportedMsSv, cursorMs);
        onTimeChange(cursorMs);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [effectiveVideoUri, playing, frames.length, durationMs, onTimeChange, lastReportedMsSv]);

  // Exact aspect-ratio fit so VideoView (contentFit="fill") and Skia Canvas match pixel-for-pixel.
  const aspect = rawTrack && rawTrack.width > 0 && rawTrack.height > 0 ? rawTrack.width / rawTrack.height : 9 / 16;
  const maxStageW = expanded ? Math.max(200, screenW - 32) : Math.max(120, Math.min(containerW, 360));
  const maxStageH = expanded ? Math.max(240, Math.round(screenH * 0.56)) : 440;
  let viewWidth = maxStageW;
  let viewHeight = Math.round(viewWidth / aspect);
  if (viewHeight > maxStageH) {
    viewHeight = maxStageH;
    viewWidth = Math.max(120, Math.round(viewHeight * aspect));
  }

  const clampPan = (nx: number, ny: number, z: number) => {
    const maxX = ((z - 1) * viewWidth) / 2;
    const maxY = ((z - 1) * viewHeight) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
  };

  const applyZoom = (nextZoom: number) => {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 2) / 2));
    setZoom(clamped);
    if (clamped <= 1) setPanOffset({ x: 0, y: 0 });
    else setPanOffset((p) => clampPan(p.x, p.y, clamped));
  };

  const seekToMs = (targetMs: number, pauseIfPlaying = true) => {
    const clampedMs = Math.max(0, Math.min(durationMs, targetMs));
    if (pauseIfPlaying) {
      if (effectiveVideoUri) player.pause();
      setPlaying(false);
    }
    if (effectiveVideoUri) {
      setPlayerTimeSec(player, clampedMs / 1000);
    }
    setSharedNumber(lastReportedMsSv, clampedMs);
    setPlayTimeMs(clampedMs);
    onTimeChange(clampedMs);
  };

  const seekToFrame = (nextIdx: number) => {
    if (frames.length === 0) return;
    const clamped = Math.max(0, Math.min(frames.length - 1, nextIdx));
    seekToMs(frames[clamped].timestampMs, true);
  };

  const jumpToRep = (delta: -1 | 1) => {
    if (reps.length === 0) return;
    let targetIdx = 0;
    if (delta > 0) {
      const next = reps.findIndex((r) => r.startMs > displayTimeMs + 60);
      targetIdx = next >= 0 ? next : 0;
    } else {
      let prev = -1;
      for (let i = reps.length - 1; i >= 0; i -= 1) {
        if (reps[i].startMs < displayTimeMs - 120) {
          prev = i;
          break;
        }
      }
      targetIdx = prev >= 0 ? prev : reps.length - 1;
    }
    seekToMs(reps[targetIdx].startMs, true);
  };

  const togglePlay = () => {
    if (frames.length < 2 && !effectiveVideoUri) return;
    if (playing) {
      if (effectiveVideoUri) player.pause();
      setPlaying(false);
      setSharedNumber(lastReportedMsSv, playTimeMs);
      onTimeChange(playTimeMs);
      return;
    }
    let startMs = displayTimeMs;
    if (loopRep && activeRep) {
      if (startMs < activeRep.startMs || startMs >= activeRep.endMs - 40) {
        startMs = activeRep.startMs;
      }
    } else if (startMs >= durationMs - 40) {
      startMs = 0;
    }
    setSharedNumber(lastReportedMsSv, startMs);
    setPlayTimeMs(startMs);
    if (effectiveVideoUri) {
      setPlayerTimeSec(player, startMs / 1000);
      setPlayerPlaybackRate(player, speed);
      player.play();
    }
    setPlaying(true);
  };

  const selectSpeed = (next: PlaybackSpeed) => {
    setSpeed(next);
    if (effectiveVideoUri) {
      setPlayerPlaybackRate(player, next);
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (effectiveVideoUri) {
      setPlayerMuted(player, next);
    }
  };

  // Trail path & live tracked target resolved through single domain source of truth.
  const trailPath = useMemo(() => {
    if (!showPath || frames.length < 2) return null;
    const p = Skia.Path.Make();
    const startIdx = Math.max(0, frameIndex - 60);
    let started = false;
    for (let i = startIdx; i <= frameIndex; i += 1) {
      const res = resolveTrackedPointOnFrame(frames[i], trackedPoint, trackingTarget, archetype);
      if (!res.point) continue;
      if (!started) {
        p.moveTo(res.point.x * viewWidth, res.point.y * viewHeight);
        started = true;
      } else {
        p.lineTo(res.point.x * viewWidth, res.point.y * viewHeight);
      }
    }
    return started ? p : null;
  }, [showPath, frames, frameIndex, trackedPoint, trackingTarget, archetype, viewWidth, viewHeight]);

  const currentTargetPoint = useMemo(() => {
    if (!frame) return null;
    return resolveTrackedPointOnFrame(frame, trackedPoint, trackingTarget, archetype).point;
  }, [frame, trackedPoint, trackingTarget, archetype]);

  const liveSample = useMemo(() => {
    if (!series || series.length === 0) return null;
    const idx = findSeriesIndexAtTime(series, displayTimeMs);
    return idx >= 0 ? series[idx] : null;
  }, [series, displayTimeMs]);

  const currentPhaseLabel = useMemo(() => {
    if (!activeRep) return null;
    if (displayTimeMs >= activeRep.concentricStartMs && displayTimeMs <= activeRep.concentricEndMs) {
      return t('vbt.phases.concentric');
    }
    if (displayTimeMs >= activeRep.eccentricStartMs && displayTimeMs <= activeRep.eccentricEndMs) {
      return t('vbt.phases.eccentric');
    }
    if (displayTimeMs >= activeRep.startMs && displayTimeMs <= activeRep.endMs) {
      return t('vbt.phases.pause');
    }
    return null;
  }, [activeRep, displayTimeMs, t]);

  // Stage pinch-zoom & pan gesture.
  const stagePan = Gesture.Pan()
    .minDistance(4)
    .runOnJS(true)
    .onStart(() => {
      panStartXSv.value = panOffset.x;
      panStartYSv.value = panOffset.y;
    })
    .onUpdate((e) => {
      if (zoom <= 1) return;
      setPanOffset(clampPan(panStartXSv.value + e.translationX, panStartYSv.value + e.translationY, zoom));
    });

  const stagePinch = Gesture.Pinch
    ? Gesture.Pinch()
        .runOnJS(true)
        .onStart(() => {
          zoomStartSv.value = zoom;
        })
        .onUpdate((e) => {
          const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomStartSv.value * e.scale));
          setZoom(next);
          if (next <= 1) setPanOffset({ x: 0, y: 0 });
          else setPanOffset((p) => clampPan(p.x, p.y, next));
        })
    : null;

  const stageGesture = stagePinch ? Gesture.Simultaneous(stagePinch, stagePan) : stagePan;

  // 48dp Pan + Tap precision scrubber.
  const scrubAtX = (x: number) => {
    if (durationMs <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / Math.max(1, viewWidth)));
    const targetMs = ratio * durationMs;
    if (frames.length > 0) {
      seekToFrame(findFrameIndexAtTime(frames, targetMs));
    } else {
      seekToMs(targetMs, true);
    }
  };

  const scrubPan = Gesture.Pan()
    .minDistance(0)
    .runOnJS(true)
    .onStart((e) => scrubAtX(e.x))
    .onUpdate((e) => scrubAtX(e.x));

  const scrubTap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => scrubAtX(e.x));

  const scrubGesture = Gesture.Race(scrubPan, scrubTap);

  const hudVelText = liveSample
    ? liveSample.velocityMs !== null
      ? `${liveSample.velocityMs >= 0 ? '+' : ''}${liveSample.velocityMs.toFixed(2)} m/s`
      : `${liveSample.velocityNorm >= 0 ? '+' : ''}${liveSample.velocityNorm.toFixed(2)} /s`
    : null;

  const renderPlayerBody = (isModal: boolean) => (
    <View style={styles.container}>
      {videoMissing ? (
        <View style={styles.bannerRow}>
          <Tag color={palette.warning}>{t('vbt.videoMissingSkeletonOnly')}</Tag>
        </View>
      ) : null}

      <View
        style={[
          styles.stage,
          { width: viewWidth, height: viewHeight, backgroundColor: palette.mediaBackdrop, borderColor: palette.border },
        ]}
      >
        <GestureDetector gesture={stageGesture}>
          <View
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ translateX: panOffset.x }, { translateY: panOffset.y }, { scale: zoom }] },
            ]}
          >
            {effectiveVideoUri ? (
              <VideoView player={player} nativeControls={false} contentFit="fill" style={StyleSheet.absoluteFill} />
            ) : null}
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
                ? KEY_JOINTS.map((idx) => {
                    const lm = frame.landmarks[idx];
                    if (!lm || lm.visibility < 0.25) return null;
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
                  })
                : null}
              {showTarget && currentTargetPoint ? (
                <>
                  <Circle
                    cx={currentTargetPoint.x * viewWidth}
                    cy={currentTargetPoint.y * viewHeight}
                    r={11}
                    color={palette.success}
                    style="stroke"
                    strokeWidth={2.5}
                  />
                  <Line
                    p1={vec(currentTargetPoint.x * viewWidth - 8, currentTargetPoint.y * viewHeight)}
                    p2={vec(currentTargetPoint.x * viewWidth + 8, currentTargetPoint.y * viewHeight)}
                    color={palette.success}
                    strokeWidth={2}
                  />
                  <Line
                    p1={vec(currentTargetPoint.x * viewWidth, currentTargetPoint.y * viewHeight - 8)}
                    p2={vec(currentTargetPoint.x * viewWidth, currentTargetPoint.y * viewHeight + 8)}
                    color={palette.success}
                    strokeWidth={2}
                  />
                </>
              ) : null}
            </Canvas>
          </View>
        </GestureDetector>

        {showHud && (hudVelText || activeRep) ? (
          <View
            pointerEvents="none"
            style={[styles.hudPill, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[styles.hudText, { color: palette.text }]}>
              {[
                activeRep ? `#${activeRep.repIndex}` : null,
                currentPhaseLabel,
                hudVelText,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        ) : null}

        {zoom > 1 ? (
          <View
            pointerEvents="none"
            style={[styles.zoomBadge, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[styles.hudText, { color: palette.accentStrong }]}>{`${zoom.toFixed(1)}×`}</Text>
          </View>
        ) : null}
      </View>

      {/* 48dp Pan + Tap precision timeline with full rep spans & concentric highlights */}
      <GestureDetector gesture={scrubGesture}>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel={t('vbt.playbackTitle')}
          style={[styles.timelineHitBox, { width: viewWidth }]}
        >
          <View style={[styles.timelineTrack, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
            {reps.map((rep) => {
              const repLeft = Math.max(0, Math.min(100, (rep.startMs / Math.max(1, durationMs)) * 100));
              const repWidth = Math.max(1.5, ((rep.endMs - rep.startMs) / Math.max(1, durationMs)) * 100);
              const conLeft = Math.max(0, Math.min(100, (rep.concentricStartMs / Math.max(1, durationMs)) * 100));
              const conWidth = Math.max(1, ((rep.concentricEndMs - rep.concentricStartMs) / Math.max(1, durationMs)) * 100);
              const isLooped = loopRep && activeRep?.repIndex === rep.repIndex;
              return (
                <View key={rep.repIndex} style={StyleSheet.absoluteFill} pointerEvents="none">
                  <View
                    style={[
                      styles.repSpan,
                      {
                        left: `${repLeft}%`,
                        width: `${repWidth}%`,
                        backgroundColor: palette.accent,
                        borderColor: isLooped ? palette.accentStrong : 'transparent',
                        borderWidth: isLooped ? 1.5 : 0,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.repBand,
                      {
                        left: `${conLeft}%`,
                        width: `${conWidth}%`,
                        backgroundColor: rep.classification === 'strict_full_rom' ? palette.success : palette.record,
                      },
                    ]}
                  />
                </View>
              );
            })}
            <View
              pointerEvents="none"
              style={[
                styles.cursor,
                {
                  left: `${Math.max(0, Math.min(99, (displayTimeMs / Math.max(1, durationMs)) * 100))}%`,
                  backgroundColor: palette.accentStrong,
                },
              ]}
            />
          </View>
        </View>
      </GestureDetector>

      {/* Primary transport controls */}
      <View style={styles.controlsRow}>
        {reps.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('vbt.prevRep')}
            onPress={() => jumpToRep(-1)}
            style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}
          >
            <Icon name="chevron-back" size={20} color={palette.text} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('vbt.prevFrame')}
          onPress={() => seekToFrame(frameIndex - 1)}
          style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}
        >
          <Icon name="play-skip-back" size={18} color={palette.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? t('vbt.pause') : t('vbt.play')}
          onPress={togglePlay}
          style={[styles.ctrlBtn, { backgroundColor: palette.accent }]}
        >
          <Icon name={playing ? 'pause' : 'play'} size={20} color={palette.accentText} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('vbt.nextFrame')}
          onPress={() => seekToFrame(frameIndex + 1)}
          style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}
        >
          <Icon name="play-skip-forward" size={18} color={palette.text} />
        </Pressable>
        {reps.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('vbt.nextRep')}
            onPress={() => jumpToRep(1)}
            style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}
          >
            <Icon name="chevron-forward" size={20} color={palette.text} />
          </Pressable>
        ) : null}
        {reps.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('vbt.loopActiveRep')}
            accessibilityState={{ selected: loopRep }}
            onPress={() => setLoopRep((v) => !v)}
            style={[
              styles.ctrlBtn,
              {
                backgroundColor: loopRep ? palette.accentSoft : palette.surfaceMuted,
                borderColor: loopRep ? palette.accent : 'transparent',
                borderWidth: loopRep ? 1 : 0,
              },
            ]}
          >
            <Icon name="repeat" size={18} color={loopRep ? palette.accentStrong : palette.text} />
          </Pressable>
        ) : null}
        {effectiveVideoUri ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={muted ? t('vbt.unmute') : t('vbt.mute')}
            onPress={toggleMute}
            style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}
          >
            <Icon name={muted ? 'volume-mute-outline' : 'volume-high-outline'} size={18} color={palette.text} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isModal ? t('vbt.collapsePlayer') : t('vbt.expandPlayer')}
          onPress={() => setExpanded((v) => !v)}
          style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}
        >
          <Icon name={isModal ? 'contract-outline' : 'expand-outline'} size={18} color={palette.text} />
        </Pressable>
      </View>

      {/* Speed presets + time / frame counter + zoom controls */}
      <View style={styles.metaRow}>
        <View style={styles.speedRow}>
          {PLAYBACK_SPEEDS.map((s) => (
            <Pressable
              key={s}
              accessibilityRole="button"
              accessibilityLabel={`${s}×`}
              accessibilityState={{ selected: speed === s }}
              onPress={() => selectSpeed(s)}
              style={[
                styles.speedBtn,
                {
                  backgroundColor: speed === s ? palette.accentSoft : palette.surfaceMuted,
                  borderColor: speed === s ? palette.accent : palette.border,
                },
              ]}
            >
              <Text style={[styles.mono, { color: speed === s ? palette.accentStrong : palette.text }]}>{`${s}×`}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={[styles.mono, { color: palette.textMuted }]}>
          {`${(displayTimeMs / 1000).toFixed(2)}s${frames.length > 0 ? ` · ${frameIndex + 1}/${frames.length}` : ''}`}
        </Text>
      </View>

      {/* Overlay layers + zoom quick buttons */}
      <View style={styles.chipsRow}>
        <Chip label={t('vbt.showSkeleton')} selected={showSkeleton} onPress={() => setShowSkeleton((v) => !v)} />
        <Chip label={t('vbt.showPath')} selected={showPath} onPress={() => setShowPath((v) => !v)} />
        <Chip label={t('vbt.showTarget')} selected={showTarget} onPress={() => setShowTarget((v) => !v)} />
        <Chip label={t('vbt.showHud')} selected={showHud} onPress={() => setShowHud((v) => !v)} />
        <IconButton icon="remove" label={t('vbt.zoomOut')} onPress={() => applyZoom(zoom - 0.5)} />
        <IconButton icon="add" label={t('vbt.zoomIn')} onPress={() => applyZoom(zoom + 0.5)} />
        {zoom > 1 ? <ActionButton compact secondary label={t('vbt.resetZoom')} onPress={() => applyZoom(1)} /> : null}
      </View>
    </View>
  );

  return (
    <View
      style={styles.root}
      onLayout={(e) => setContainerW(Math.max(120, Math.floor(e.nativeEvent.layout.width)))}
    >
      {!expanded ? renderPlayerBody(false) : null}

      <Modal visible={expanded} animationType="fade" onRequestClose={() => setExpanded(false)}>
        <GestureHandlerRootView style={[styles.modalRoot, { backgroundColor: palette.background }]}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: palette.text }]}>{t('vbt.playbackTitle')}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('vbt.collapsePlayer')}
              onPress={() => setExpanded(false)}
              style={[styles.ctrlBtn, { backgroundColor: palette.surfaceMuted }]}
            >
              <Icon name="close" size={20} color={palette.text} />
            </Pressable>
          </View>
          {renderPlayerBody(true)}
        </GestureHandlerRootView>
      </Modal>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  root: { width: '100%' },
  container: { width: '100%', gap: 12, alignItems: 'center' },
  bannerRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap' },
  stage: { borderRadius: radii.control, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  hudPill: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.control,
    borderWidth: 1,
    opacity: 0.92,
  },
  zoomBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  hudText: { fontFamily: fonts.mono, fontSize: 12, fontWeight: '700' },
  timelineHitBox: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  timelineTrack: {
    height: 18,
    borderRadius: radii.small,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  repSpan: { position: 'absolute', top: 0, bottom: 0, opacity: 0.2 },
  repBand: { position: 'absolute', top: 0, bottom: 0, opacity: 0.65 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ctrlBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  speedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  speedBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 10,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  mono: { fontFamily: fonts.mono, fontSize: 13 },
  modalRoot: { flex: 1, padding: 16, justifyContent: 'center', gap: 12 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  modalTitle: { fontFamily: fonts.semibold, fontSize: 17, fontWeight: '600' },
});
