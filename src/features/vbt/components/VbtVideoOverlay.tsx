import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { VideoView, useVideoPlayer } from 'expo-video';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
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
import { ActionButton, Chip, Icon, IconButton, Tag, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';

const SKELETON_EDGES: readonly [number, number][] = [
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
] as const;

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
  'worklet';
  sv.value = next;
}

/**
 * Batched Skia overlay: compiles all skeleton bones, joints, trajectory trail, and target crosshair
 * into at most 5 Skia Path nodes (instead of ~28 individual React/Skia elements per frame).
 */
const SkiaStageOverlay = memo(function SkiaStageOverlay({
  frame,
  frameIndex,
  precomputedTargets,
  viewWidth,
  viewHeight,
  showSkeleton,
  showPath,
  showTarget,
  accentStrong,
  accentText,
  warning,
  record,
  success,
}: {
  frame: VbtRawFrame | null;
  frameIndex: number;
  precomputedTargets: readonly ({ x: number; y: number } | null)[];
  viewWidth: number;
  viewHeight: number;
  showSkeleton: boolean;
  showPath: boolean;
  showTarget: boolean;
  accentStrong: string;
  accentText: string;
  warning: string;
  record: string;
  success: string;
}) {
  const { trailPath, bonesPath, jointsPath, lowJointsPath, targetPath } = useMemo(() => {
    let trail: ReturnType<typeof Skia.Path.Make> | null = null;
    if (showPath && precomputedTargets.length >= 2) {
      const p = Skia.Path.Make();
      const startIdx = Math.max(0, frameIndex - 60);
      let started = false;
      for (let i = startIdx; i <= frameIndex; i += 1) {
        const pt = precomputedTargets[i];
        if (!pt) continue;
        if (!started) {
          p.moveTo(pt.x * viewWidth, pt.y * viewHeight);
          started = true;
        } else {
          p.lineTo(pt.x * viewWidth, pt.y * viewHeight);
        }
      }
      if (started) trail = p;
    }

    let bones: ReturnType<typeof Skia.Path.Make> | null = null;
    let joints: ReturnType<typeof Skia.Path.Make> | null = null;
    let lowJoints: ReturnType<typeof Skia.Path.Make> | null = null;
    if (showSkeleton && frame && frame.landmarks.length >= 29) {
      const bp = Skia.Path.Make();
      let hasBone = false;
      for (let i = 0; i < SKELETON_EDGES.length; i += 1) {
        const [a, b] = SKELETON_EDGES[i];
        const pa = frame.landmarks[a];
        const pb = frame.landmarks[b];
        if (!pa || !pb || pa.visibility < 0.3 || pb.visibility < 0.3) continue;
        bp.moveTo(pa.x * viewWidth, pa.y * viewHeight);
        bp.lineTo(pb.x * viewWidth, pb.y * viewHeight);
        hasBone = true;
      }
      if (hasBone) bones = bp;

      const jp = Skia.Path.Make();
      const ljp = Skia.Path.Make();
      let hasJ = false;
      let hasLj = false;
      for (let i = 0; i < KEY_JOINTS.length; i += 1) {
        const lm = frame.landmarks[KEY_JOINTS[i]];
        if (!lm || lm.visibility < 0.25) continue;
        const cx = lm.x * viewWidth;
        const cy = lm.y * viewHeight;
        if (lm.visibility < 0.45) {
          ljp.addCircle(cx, cy, 3.8);
          hasLj = true;
        } else {
          jp.addCircle(cx, cy, 3.8);
          hasJ = true;
        }
      }
      if (hasJ) joints = jp;
      if (hasLj) lowJoints = ljp;
    }

    let target: ReturnType<typeof Skia.Path.Make> | null = null;
    const curTarget = precomputedTargets[frameIndex] ?? null;
    if (showTarget && curTarget) {
      const tp = Skia.Path.Make();
      const tx = curTarget.x * viewWidth;
      const ty = curTarget.y * viewHeight;
      tp.addCircle(tx, ty, 11);
      tp.moveTo(tx - 8, ty);
      tp.lineTo(tx + 8, ty);
      tp.moveTo(tx, ty - 8);
      tp.lineTo(tx, ty + 8);
      target = tp;
    }

    return {
      trailPath: trail,
      bonesPath: bones,
      jointsPath: joints,
      lowJointsPath: lowJoints,
      targetPath: target,
    };
  }, [frame, frameIndex, precomputedTargets, viewWidth, viewHeight, showSkeleton, showPath, showTarget]);

  if (!trailPath && !bonesPath && !jointsPath && !lowJointsPath && !targetPath) return null;

  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      {trailPath ? <Path path={trailPath} color={record} style="stroke" strokeWidth={2.5} /> : null}
      {bonesPath ? <Path path={bonesPath} color={accentStrong} style="stroke" strokeWidth={2} /> : null}
      {jointsPath ? <Path path={jointsPath} color={accentText} style="fill" /> : null}
      {lowJointsPath ? <Path path={lowJointsPath} color={warning} style="stroke" strokeWidth={1.5} /> : null}
      {targetPath ? <Path path={targetPath} color={success} style="stroke" strokeWidth={2.2} /> : null}
    </Canvas>
  );
});

/** Static rep-band layer inside the scrub bar — memoized so only the playhead moves during playback. */
const TimelineRepBands = memo(function TimelineRepBands({
  reps,
  durationMs,
  loopRep,
  activeRepIndex,
  accent,
  accentStrong,
  success,
  record,
}: {
  reps: readonly VbtRep[];
  durationMs: number;
  loopRep: boolean;
  activeRepIndex: number | null;
  accent: string;
  accentStrong: string;
  success: string;
  record: string;
}) {
  const safeDur = Math.max(1, durationMs);
  return (
    <>
      {reps.map((rep) => {
        const repLeft = Math.max(0, Math.min(100, (rep.startMs / safeDur) * 100));
        const repWidth = Math.max(1.5, ((rep.endMs - rep.startMs) / safeDur) * 100);
        const conLeft = Math.max(0, Math.min(100, (rep.concentricStartMs / safeDur) * 100));
        const conWidth = Math.max(1, ((rep.concentricEndMs - rep.concentricStartMs) / safeDur) * 100);
        const isLooped = loopRep && activeRepIndex === rep.repIndex;
        return (
          <View key={rep.repIndex} style={StyleSheet.absoluteFill} pointerEvents="none">
            <View
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${repLeft}%`,
                width: `${repWidth}%`,
                backgroundColor: accent,
                opacity: isLooped ? 0.34 : 0.18,
                borderColor: isLooped ? accentStrong : 'transparent',
                borderWidth: isLooped ? 1.5 : 0,
              }}
            />
            <View
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${conLeft}%`,
                width: `${conWidth}%`,
                backgroundColor: rep.classification === 'strict_full_rom' ? success : record,
                opacity: 0.72,
              }}
            />
          </View>
        );
      })}
    </>
  );
});

export interface VbtVideoOverlayController {
  getTimeMs: () => number;
  seekAndPause: (ms: number) => void;
  playRange: (startMs: number, endMs: number) => void;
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
  trimStartMs?: number | null;
  trimEndMs?: number | null;
  trimEditing?: boolean;
  controllerRef?: { current: VbtVideoOverlayController | null };
  currentTimeMs: number;
  onTimeChange: (timeMs: number) => void;
  maxWidth: number;
}

/**
 * High-performance synchronized video + batched-Skia skeleton/trajectory replayer:
 * - UI-thread pinch-zoom & pan via Reanimated SharedValues (zero JS lag)
 * - O(1) precomputed tracked-point path + 5-node batched Skia overlay
 * - Zero parent-screen re-renders during continuous playback
 * - Variable speeds (0.25x..1x), ±1 frame stepping, 48dp drag scrubber, rep jump & loop,
 *   collapsible overlay layers, live velocity HUD, skeleton-only playback, and fullscreen modal.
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
  trimStartMs = null,
  trimEndMs = null,
  trimEditing = false,
  controllerRef,
  currentTimeMs,
  onTimeChange,
  maxWidth,
}: VbtVideoOverlayProps) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const { width: screenW, height: screenH } = useWindowDimensions();

  const [videoPlaybackError, setVideoPlaybackError] = useState(false);
  const effectiveVideoUri = videoMissing || videoPlaybackError ? null : videoUri;
  const [playing, setPlaying] = useState(false);
  const [playTimeMs, setPlayTimeMs] = useState(currentTimeMs);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [loopRep, setLoopRep] = useState(false);
  const [muted, setMuted] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);

  const [showSkeleton, setShowSkeleton] = useState(true);
  const [showPath, setShowPath] = useState(true);
  const [showTarget, setShowTarget] = useState(true);
  const [showHud, setShowHud] = useState(true);

  const [containerW, setContainerW] = useState(Math.max(200, maxWidth));
  const [zoomDisplay, setZoomDisplay] = useState(1);

  // Reanimated shared values for 60-120fps UI-thread zoom & pan.
  const zoomSv = useSharedValue(1);
  const panXSv = useSharedValue(0);
  const panYSv = useSharedValue(0);
  const zoomStartSv = useSharedValue(1);
  const panStartXSv = useSharedValue(0);
  const panStartYSv = useSharedValue(0);

  const lastReportedMsSv = useSharedValue(currentTimeMs);
  const liveTimeMsSv = useSharedValue(currentTimeMs);
  const previewEndMsSv = useSharedValue(-1);
  const loopRepRef = useRef(loopRep);
  const activeRepRef = useRef<VbtRep | null>(null);
  const speedRef = useRef<PlaybackSpeed>(speed);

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
  const trimBoundsRef = useRef({ active: false, startMs: 0, endMs: durationMs });
  const frameIndex = useMemo(() => findFrameIndexAtTime(frames, displayTimeMs), [frames, displayTimeMs]);
  const frame = frames[frameIndex] ?? null;
  const activeRep = useMemo(() => findActiveRep(activeReps, displayTimeMs) ?? activeReps[0] ?? null, [activeReps, displayTimeMs]);

  // Precompute all tracked target positions ONCE per track/target so playback never runs landmark math.
  const precomputedTargets = useMemo(
    () => frames.map((f) => resolveTrackedPointOnFrame(f, trackedPoint, trackingTarget, archetype).point),
    [frames, trackedPoint, trackingTarget, archetype],
  );

  useEffect(() => {
    loopRepRef.current = effectiveLoopRep;
  }, [effectiveLoopRep]);
  useEffect(() => {
    activeRepRef.current = activeRep;
  }, [activeRep]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    if (!playing) setSharedNumber(liveTimeMsSv, currentTimeMs);
  }, [currentTimeMs, playing, liveTimeMsSv]);
  useEffect(() => {
    trimBoundsRef.current = {
      active: hasTrim && !trimEditing,
      startMs: effectiveTrimStartMs,
      endMs: effectiveTrimEndMs,
    };
  }, [hasTrim, trimEditing, effectiveTrimStartMs, effectiveTrimEndMs]);

  const player = useVideoPlayer(effectiveVideoUri ?? '', (instance) => {
    instance.loop = false;
    instance.muted = true;
    instance.timeUpdateEventInterval = 0.04;
  });

  // Sync external seeks (rep list / chart taps) directly into native video player.
  useEffect(() => {
    if (!effectiveVideoUri) return;
    if (Math.abs(currentTimeMs - lastReportedMsSv.value) > 40) {
      setSharedNumber(lastReportedMsSv, currentTimeMs);
      setPlayerTimeSec(player, currentTimeMs / 1000);
    }
  }, [currentTimeMs, effectiveVideoUri, player, lastReportedMsSv]);

  // Native playback listener: updates ONLY local playTimeMs during playback (zero parent re-renders!).
  useEffect(() => {
    if (!effectiveVideoUri) return;
    const subTime = player.addListener('timeUpdate', (payload) => {
      let nextMs = payload.currentTime * 1000;
      const rep = activeRepRef.current;
      const previewEndMs = previewEndMsSv.value;
      const tb = trimBoundsRef.current;
      if (previewEndMs >= 0 && nextMs >= previewEndMs) {
        nextMs = previewEndMs;
        setSharedNumber(previewEndMsSv, -1);
        player.pause();
        setPlayerTimeSec(player, previewEndMs / 1000);
      } else if (previewEndMs < 0 && loopRepRef.current && rep && nextMs >= rep.endMs) {
        nextMs = rep.startMs;
        setPlayerTimeSec(player, rep.startMs / 1000);
      } else if (previewEndMs < 0 && tb.active && nextMs >= tb.endMs) {
        nextMs = tb.endMs;
        player.pause();
        setPlayerTimeSec(player, tb.endMs / 1000);
      }
      setSharedNumber(liveTimeMsSv, nextMs);
      setPlayTimeMs(nextMs);
    });
    const subPlay = player.addListener('playingChange', (payload) => {
      setPlaying(payload.isPlaying);
      if (!payload.isPlaying) {
        setSharedNumber(previewEndMsSv, -1);
        const finalMs = player.currentTime * 1000;
        setSharedNumber(liveTimeMsSv, finalMs);
        setSharedNumber(lastReportedMsSv, finalMs);
        setPlayTimeMs(finalMs);
        onTimeChange(finalMs);
      }
    });
    const subStatus = player.addListener('statusChange', (payload) => {
      if (payload.status === 'error') {
        setPlaying(false);
        setVideoPlaybackError(true);
      }
    });
    return () => {
      subTime.remove();
      subPlay.remove();
      subStatus.remove();
    };
  }, [player, effectiveVideoUri, onTimeChange, lastReportedMsSv, liveTimeMsSv, previewEndMsSv]);

  // Skeleton-only animation loop when playing without a video file (live/imported/video-stripped).
  useEffect(() => {
    if (effectiveVideoUri || !playing || frames.length < 2) return;
    let rafId = 0;
    let lastWall = performance.now();
    let lastPaint = lastWall;
    let cursorMs = lastReportedMsSv.value;

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastWall)) * speedRef.current;
      lastWall = now;
      cursorMs += dt;
      const rep = activeRepRef.current;
      const previewEndMs = previewEndMsSv.value;
      const tb = trimBoundsRef.current;
      const stopAtMs = previewEndMs >= 0 ? previewEndMs : tb.active ? tb.endMs : durationMs;
      if (previewEndMs < 0 && loopRepRef.current && rep) {
        if (cursorMs >= rep.endMs || cursorMs < rep.startMs) cursorMs = rep.startMs;
      } else if (cursorMs >= stopAtMs) {
        cursorMs = stopAtMs;
        setSharedNumber(previewEndMsSv, -1);
        setSharedNumber(liveTimeMsSv, cursorMs);
        setSharedNumber(lastReportedMsSv, cursorMs);
        setPlayTimeMs(cursorMs);
        setPlaying(false);
        onTimeChange(cursorMs);
        return;
      }
      setSharedNumber(liveTimeMsSv, cursorMs);
      if (now - lastPaint >= 33) {
        lastPaint = now;
        setPlayTimeMs(cursorMs);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [effectiveVideoUri, playing, frames.length, durationMs, onTimeChange, lastReportedMsSv, liveTimeMsSv, previewEndMsSv]);

  // Exact aspect-ratio fit using full card width so video & Skia align 1:1.
  const aspect =
    normalizedTrack && normalizedTrack.width > 0 && normalizedTrack.height > 0
      ? normalizedTrack.width / normalizedTrack.height
      : 9 / 16;
  const maxStageW = expanded ? Math.max(200, screenW - 24) : Math.max(160, containerW);
  const maxStageH = expanded ? Math.max(260, Math.round(screenH * 0.6)) : 460;
  let viewWidth = maxStageW;
  let viewHeight = Math.round(viewWidth / aspect);
  if (viewHeight > maxStageH) {
    viewHeight = maxStageH;
    viewWidth = Math.max(140, Math.round(viewHeight * aspect));
  }

  const applyZoom = useCallback(
    (nextZoom: number) => {
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 2) / 2));
      setSharedNumber(zoomSv, clamped);
      if (clamped <= 1) {
        setSharedNumber(panXSv, 0);
        setSharedNumber(panYSv, 0);
      } else {
        const maxX = ((clamped - 1) * viewWidth) / 2;
        const maxY = ((clamped - 1) * viewHeight) / 2;
        setSharedNumber(panXSv, Math.max(-maxX, Math.min(maxX, panXSv.value)));
        setSharedNumber(panYSv, Math.max(-maxY, Math.min(maxY, panYSv.value)));
      }
      setZoomDisplay(clamped);
    },
    [zoomSv, panXSv, panYSv, viewWidth, viewHeight],
  );

  const seekToMs = useCallback(
    (targetMs: number, pauseIfPlaying = true) => {
      const clampedMs = Math.max(0, Math.min(durationMs, targetMs));
      setSharedNumber(previewEndMsSv, -1);
      if (pauseIfPlaying) {
        if (effectiveVideoUri) player.pause();
        setPlaying(false);
      }
      if (effectiveVideoUri) {
        setPlayerTimeSec(player, clampedMs / 1000);
      }
      setSharedNumber(liveTimeMsSv, clampedMs);
      setSharedNumber(lastReportedMsSv, clampedMs);
      setPlayTimeMs(clampedMs);
      onTimeChange(clampedMs);
    },
    [durationMs, effectiveVideoUri, player, lastReportedMsSv, liveTimeMsSv, previewEndMsSv, onTimeChange],
  );

  const playRange = useCallback(
    (startMs: number, endMs: number) => {
      if (frames.length < 2 && !effectiveVideoUri) return;
      const s = Math.max(0, Math.min(durationMs, startMs));
      const e = Math.max(s, Math.min(durationMs, endMs));
      if (e <= s) return;
      setSharedNumber(previewEndMsSv, e);
      setSharedNumber(liveTimeMsSv, s);
      setSharedNumber(lastReportedMsSv, s);
      setPlayTimeMs(s);
      if (effectiveVideoUri) {
        setPlayerTimeSec(player, s / 1000);
        setPlayerPlaybackRate(player, speed);
        player.play();
      }
      setPlaying(true);
    },
    [frames.length, effectiveVideoUri, durationMs, lastReportedMsSv, liveTimeMsSv, previewEndMsSv, player, speed],
  );

  useEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = {
      getTimeMs: () => liveTimeMsSv.value,
      seekAndPause: (ms: number) => seekToMs(ms, true),
      playRange,
    };
    return () => {
      controllerRef.current = null;
    };
  }, [controllerRef, liveTimeMsSv, seekToMs, playRange]);

  const seekToFrame = useCallback(
    (nextIdx: number) => {
      if (frames.length === 0) return;
      const clamped = Math.max(0, Math.min(frames.length - 1, nextIdx));
      seekToMs(frames[clamped].timestampMs, true);
    },
    [frames, seekToMs],
  );

  const jumpToRep = useCallback(
    (delta: -1 | 1) => {
      if (activeReps.length === 0) return;
      let targetIdx = 0;
      if (delta > 0) {
        const next = activeReps.findIndex((r) => r.startMs > displayTimeMs + 60);
        targetIdx = next >= 0 ? next : 0;
      } else {
        let prev = -1;
        for (let i = activeReps.length - 1; i >= 0; i -= 1) {
          if (activeReps[i].startMs < displayTimeMs - 120) {
            prev = i;
            break;
          }
        }
        targetIdx = prev >= 0 ? prev : activeReps.length - 1;
      }
      seekToMs(activeReps[targetIdx].startMs, true);
    },
    [activeReps, displayTimeMs, seekToMs],
  );

  const togglePlay = useCallback(() => {
    if (frames.length < 2 && !effectiveVideoUri) return;
    setSharedNumber(previewEndMsSv, -1);
    if (playing) {
      if (effectiveVideoUri) player.pause();
      setPlaying(false);
      setSharedNumber(liveTimeMsSv, playTimeMs);
      setSharedNumber(lastReportedMsSv, playTimeMs);
      onTimeChange(playTimeMs);
      return;
    }
    let startMs = displayTimeMs;
    if (effectiveLoopRep && activeRep) {
      if (startMs < activeRep.startMs || startMs >= activeRep.endMs - 40) {
        startMs = activeRep.startMs;
      }
    } else if (hasTrim && !trimEditing) {
      if (startMs < effectiveTrimStartMs || startMs >= effectiveTrimEndMs - 40) {
        startMs = effectiveTrimStartMs;
      }
    } else if (startMs >= durationMs - 40) {
      startMs = 0;
    }
    setSharedNumber(liveTimeMsSv, startMs);
    setSharedNumber(lastReportedMsSv, startMs);
    setPlayTimeMs(startMs);
    if (effectiveVideoUri) {
      setPlayerTimeSec(player, startMs / 1000);
      setPlayerPlaybackRate(player, speed);
      player.play();
    }
    setPlaying(true);
  }, [frames.length, effectiveVideoUri, playing, player, lastReportedMsSv, liveTimeMsSv, previewEndMsSv, playTimeMs, onTimeChange, displayTimeMs, effectiveLoopRep, activeRep, hasTrim, trimEditing, effectiveTrimStartMs, effectiveTrimEndMs, durationMs, speed]);

  const selectSpeed = useCallback(
    (next: PlaybackSpeed) => {
      setSpeed(next);
      if (effectiveVideoUri) setPlayerPlaybackRate(player, next);
    },
    [effectiveVideoUri, player],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (effectiveVideoUri) setPlayerMuted(player, next);
      return next;
    });
  }, [effectiveVideoUri, player]);

  const liveSample = useMemo(() => {
    if (!series || series.length === 0) return null;
    const idx = findSeriesIndexAtTime(series, displayTimeMs);
    return idx >= 0 ? series[idx] : null;
  }, [series, displayTimeMs]);

  const phaseInfo = useMemo(() => {
    if (!activeRep) return null;
    if (displayTimeMs >= activeRep.concentricStartMs && displayTimeMs <= activeRep.concentricEndMs) {
      return { label: t('vbt.phases.concentric'), color: palette.success };
    }
    if (displayTimeMs >= activeRep.eccentricStartMs && displayTimeMs <= activeRep.eccentricEndMs) {
      return { label: t('vbt.phases.eccentric'), color: palette.record };
    }
    if (displayTimeMs >= activeRep.startMs && displayTimeMs <= activeRep.endMs) {
      return { label: t('vbt.phases.pause'), color: palette.textMuted };
    }
    return null;
  }, [activeRep, displayTimeMs, t, palette.success, palette.record, palette.textMuted]);

  const animatedStageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: panXSv.value },
      { translateY: panYSv.value },
      { scale: zoomSv.value },
    ],
  }));

  // Memoized UI-thread pinch & pan gestures — never recreated during playback!
  const stageGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(4)
      .onStart(() => {
        'worklet';
        setSharedNumber(panStartXSv, panXSv.value);
        setSharedNumber(panStartYSv, panYSv.value);
      })
      .onUpdate((e) => {
        'worklet';
        if (zoomSv.value <= 1) return;
        const maxX = ((zoomSv.value - 1) * viewWidth) / 2;
        const maxY = ((zoomSv.value - 1) * viewHeight) / 2;
        setSharedNumber(panXSv, Math.max(-maxX, Math.min(maxX, panStartXSv.value + e.translationX)));
        setSharedNumber(panYSv, Math.max(-maxY, Math.min(maxY, panStartYSv.value + e.translationY)));
      });

    if (!Gesture.Pinch) return pan;

    const pinch = Gesture.Pinch()
      .onStart(() => {
        'worklet';
        setSharedNumber(zoomStartSv, zoomSv.value);
      })
      .onUpdate((e) => {
        'worklet';
        const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomStartSv.value * e.scale));
        setSharedNumber(zoomSv, next);
        if (next <= 1) {
          setSharedNumber(panXSv, 0);
          setSharedNumber(panYSv, 0);
        } else {
          const maxX = ((next - 1) * viewWidth) / 2;
          const maxY = ((next - 1) * viewHeight) / 2;
          setSharedNumber(panXSv, Math.max(-maxX, Math.min(maxX, panXSv.value)));
          setSharedNumber(panYSv, Math.max(-maxY, Math.min(maxY, panYSv.value)));
        }
      })
      .onEnd(() => {
        'worklet';
        runOnJS(setZoomDisplay)(Math.round(zoomSv.value * 10) / 10);
      });

    return Gesture.Simultaneous(pinch, pan);
  }, [zoomSv, panXSv, panYSv, zoomStartSv, panStartXSv, panStartYSv, viewWidth, viewHeight]);

  // Memoized 48dp drag/tap precision scrubber — never recreated during playback!
  const scrubAtX = useCallback(
    (x: number) => {
      if (durationMs <= 0) return;
      const ratio = Math.max(0, Math.min(1, x / Math.max(1, viewWidth)));
      const targetMs = ratio * durationMs;
      if (frames.length > 0) {
        seekToFrame(findFrameIndexAtTime(frames, targetMs));
      } else {
        seekToMs(targetMs, true);
      }
    },
    [durationMs, viewWidth, frames, seekToFrame, seekToMs],
  );

  const scrubGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(0)
      .runOnJS(true)
      .onStart((e) => scrubAtX(e.x))
      .onUpdate((e) => scrubAtX(e.x));
    const tap = Gesture.Tap()
      .runOnJS(true)
      .onEnd((e) => scrubAtX(e.x));
    return Gesture.Race(pan, tap);
  }, [scrubAtX]);

  const hudVelText = liveSample
    ? liveSample.velocityMs !== null
      ? `${liveSample.velocityMs >= 0 ? '+' : ''}${liveSample.velocityMs.toFixed(2)} m/s`
      : `${liveSample.velocityNorm >= 0 ? '+' : ''}${liveSample.velocityNorm.toFixed(2)} /s`
    : null;

  const progressPct = Math.max(0, Math.min(100, (displayTimeMs / Math.max(1, durationMs)) * 100));

  const renderPlayerBody = (isModal: boolean) => (
    <View style={styles.container}>
      {videoMissing || videoPlaybackError ? (
        <View style={styles.bannerRow}>
          <Tag color={palette.warning}>{t('vbt.videoMissingSkeletonOnly')}</Tag>
        </View>
      ) : null}

      {/* Full-width precision stage */}
      <View
        style={[
          styles.stage,
          { width: viewWidth, height: viewHeight, backgroundColor: palette.mediaBackdrop, borderColor: palette.border },
        ]}
      >
        <GestureDetector gesture={stageGesture}>
          <Animated.View style={[StyleSheet.absoluteFill, animatedStageStyle]}>
            {effectiveVideoUri ? (
              <VideoView
                player={player}
                nativeControls={false}
                contentFit="fill"
                surfaceType="textureView"
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            <SkiaStageOverlay
              frame={frame}
              frameIndex={frameIndex}
              precomputedTargets={precomputedTargets}
              viewWidth={viewWidth}
              viewHeight={viewHeight}
              showSkeleton={showSkeleton}
              showPath={showPath}
              showTarget={showTarget}
              accentStrong={palette.accentStrong}
              accentText={palette.accentText}
              warning={palette.warning}
              record={palette.record}
              success={palette.success}
            />
          </Animated.View>
        </GestureDetector>

        {showHud && (hudVelText || activeRep) ? (
          <View
            pointerEvents="none"
            style={[styles.hudPill, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            {phaseInfo ? <View style={[styles.phaseDot, { backgroundColor: phaseInfo.color }]} /> : null}
            <Text style={[styles.hudText, { color: palette.text }]}>
              {[activeRep ? `#${activeRep.repIndex}` : null, phaseInfo?.label ?? null, hudVelText]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        ) : null}

        {zoomDisplay > 1.05 ? (
          <View
            pointerEvents="none"
            style={[styles.zoomBadge, { backgroundColor: palette.surface, borderColor: palette.border }]}
          >
            <Text style={[styles.hudText, { color: palette.accentStrong }]}>{`${zoomDisplay.toFixed(1)}×`}</Text>
          </View>
        ) : null}
      </View>

      {/* Flanking time / frame readout + 48dp precision drag scrubber */}
      <View style={[styles.timelineSection, { width: viewWidth }]}>
        <View style={styles.timeReadoutRow}>
          <Text style={[styles.monoStrong, { color: palette.text }]}>{`${(displayTimeMs / 1000).toFixed(2)}s`}</Text>
          <Text style={[styles.monoMuted, { color: palette.textMuted }]}>
            {`${frames.length > 0 ? `${frameIndex + 1}/${frames.length} · ` : ''}${(durationMs / 1000).toFixed(2)}s`}
          </Text>
        </View>
        <GestureDetector gesture={scrubGesture}>
          <View
            accessibilityRole="adjustable"
            accessibilityLabel={t('vbt.playbackTitle')}
            style={styles.timelineHitBox}
          >
            <View style={[styles.timelineTrack, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
              <TimelineRepBands
                reps={activeReps}
                durationMs={durationMs}
                loopRep={effectiveLoopRep}
                activeRepIndex={activeRep?.repIndex ?? null}
                accent={palette.accent}
                accentStrong={palette.accentStrong}
                success={palette.success}
                record={palette.record}
              />
              {hasTrim ? (
                <>
                  {effectiveTrimStartMs > 0 ? (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.trimMask,
                        {
                          left: 0,
                          width: `${Math.max(0, Math.min(100, (effectiveTrimStartMs / Math.max(1, durationMs)) * 100))}%`,
                          backgroundColor: palette.mediaScrim,
                        },
                      ]}
                    />
                  ) : null}
                  {effectiveTrimEndMs < durationMs ? (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.trimMask,
                        {
                          left: `${Math.max(0, Math.min(100, (effectiveTrimEndMs / Math.max(1, durationMs)) * 100))}%`,
                          right: 0,
                          backgroundColor: palette.mediaScrim,
                        },
                      ]}
                    />
                  ) : null}
                  <View
                    pointerEvents="none"
                    style={[
                      styles.trimBracket,
                      {
                        left: `${Math.max(0, Math.min(99, (effectiveTrimStartMs / Math.max(1, durationMs)) * 100))}%`,
                        backgroundColor: palette.warning,
                      },
                    ]}
                  />
                  <View
                    pointerEvents="none"
                    style={[
                      styles.trimBracket,
                      {
                        left: `${Math.max(0, Math.min(99, (effectiveTrimEndMs / Math.max(1, durationMs)) * 100))}%`,
                        backgroundColor: palette.warning,
                      },
                    ]}
                  />
                </>
              ) : null}
              <View
                pointerEvents="none"
                style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: palette.accentStrong }]}
              />
              <View
                pointerEvents="none"
                style={[
                  styles.cursor,
                  { left: `${Math.max(0, Math.min(98, progressPct))}%`, backgroundColor: palette.accentStrong },
                ]}
              />
            </View>
          </View>
        </GestureDetector>
      </View>

      {/* Tier 1: Framed Primary Transport Deck */}
      <View style={[styles.transportDeck, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
        {activeReps.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('vbt.prevRep')}
            onPress={() => jumpToRep(-1)}
            style={pressable(styles.deckBtn)}
          >
            <Icon name="chevron-back" size={20} color={palette.text} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('vbt.prevFrame')}
          onPress={() => seekToFrame(frameIndex - 1)}
          style={pressable(styles.deckBtn)}
        >
          <Icon name="play-skip-back" size={18} color={palette.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? t('vbt.pause') : t('vbt.play')}
          onPress={togglePlay}
          style={pressable([styles.playBtn, { backgroundColor: palette.accent }])}
        >
          <Icon name={playing ? 'pause' : 'play'} size={22} color={palette.accentText} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('vbt.nextFrame')}
          onPress={() => seekToFrame(frameIndex + 1)}
          style={pressable(styles.deckBtn)}
        >
          <Icon name="play-skip-forward" size={18} color={palette.text} />
        </Pressable>
        {activeReps.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('vbt.nextRep')}
            onPress={() => jumpToRep(1)}
            style={pressable(styles.deckBtn)}
          >
            <Icon name="chevron-forward" size={20} color={palette.text} />
          </Pressable>
        ) : null}
      </View>

      {/* Tier 2: Speed pills + Quick action buttons */}
      <View style={styles.secondaryRow}>
        <View style={styles.speedRow}>
          {PLAYBACK_SPEEDS.map((s) => (
            <Pressable
              key={s}
              accessibilityRole="button"
              accessibilityLabel={`${s}×`}
              accessibilityState={{ selected: speed === s }}
              onPress={() => selectSpeed(s)}
              style={pressable([
                styles.speedBtn,
                {
                  backgroundColor: speed === s ? palette.accentSoft : palette.surfaceMuted,
                  borderColor: speed === s ? palette.accent : palette.border,
                },
              ])}
            >
              <Text style={[styles.mono, { color: speed === s ? palette.accentStrong : palette.text }]}>{`${s}×`}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.utilityRow}>
          {activeReps.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('vbt.loopActiveRep')}
              accessibilityState={{ selected: loopRep }}
              onPress={() => setLoopRep((v) => !v)}
              style={pressable([
                styles.ctrlBtn,
                {
                  backgroundColor: loopRep ? palette.accentSoft : palette.surfaceMuted,
                  borderColor: loopRep ? palette.accent : palette.border,
                },
              ])}
            >
              <Icon name="repeat" size={18} color={loopRep ? palette.accentStrong : palette.text} />
            </Pressable>
          ) : null}
          {effectiveVideoUri ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={muted ? t('vbt.unmute') : t('vbt.mute')}
              onPress={toggleMute}
              style={pressable([styles.ctrlBtn, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }])}
            >
              <Icon name={muted ? 'volume-mute-outline' : 'volume-high-outline'} size={18} color={palette.text} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('vbt.showAdvanced')}
            accessibilityState={{ selected: layersOpen }}
            onPress={() => setLayersOpen((v) => !v)}
            style={pressable([
              styles.ctrlBtn,
              {
                backgroundColor: layersOpen ? palette.accentSoft : palette.surfaceMuted,
                borderColor: layersOpen ? palette.accent : palette.border,
              },
            ])}
          >
            <Icon name="layers-outline" size={18} color={layersOpen ? palette.accentStrong : palette.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isModal ? t('vbt.collapsePlayer') : t('vbt.expandPlayer')}
            onPress={() => setExpanded((v) => !v)}
            style={pressable([styles.ctrlBtn, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }])}
          >
            <Icon name={isModal ? 'contract-outline' : 'expand-outline'} size={18} color={palette.text} />
          </Pressable>
        </View>
      </View>

      {/* Collapsible Overlay Layers & Zoom Tray */}
      {layersOpen ? (
        <View style={[styles.layersTray, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
          <Chip label={t('vbt.showSkeleton')} selected={showSkeleton} onPress={() => setShowSkeleton((v) => !v)} />
          <Chip label={t('vbt.showPath')} selected={showPath} onPress={() => setShowPath((v) => !v)} />
          <Chip label={t('vbt.showTarget')} selected={showTarget} onPress={() => setShowTarget((v) => !v)} />
          <Chip label={t('vbt.showHud')} selected={showHud} onPress={() => setShowHud((v) => !v)} />
          <IconButton icon="remove" label={t('vbt.zoomOut')} onPress={() => applyZoom(zoomDisplay - 0.5)} />
          <IconButton icon="add" label={t('vbt.zoomIn')} onPress={() => applyZoom(zoomDisplay + 0.5)} />
          {zoomDisplay > 1.05 ? (
            <ActionButton compact secondary label={t('vbt.resetZoom')} onPress={() => applyZoom(1)} />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <View
      style={styles.root}
      onLayout={(e) => setContainerW(Math.max(160, Math.floor(e.nativeEvent.layout.width)))}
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
              style={pressable([styles.ctrlBtn, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }])}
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.control,
    borderWidth: 1,
    opacity: 0.94,
  },
  phaseDot: { width: 8, height: 8, borderRadius: 4 },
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
  timelineSection: { gap: 4 },
  timeReadoutRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timelineHitBox: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  timelineTrack: {
    height: 16,
    borderRadius: radii.small,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  progressFill: { position: 'absolute', left: 0, top: 0, bottom: 0, opacity: 0.16 },
  trimMask: { position: 'absolute', top: 0, bottom: 0, opacity: 0.72 },
  trimBracket: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  transportDeck: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 4,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  deckBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    minWidth: 56,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  speedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  utilityRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  ctrlBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 8,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  layersTray: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 12,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  mono: { fontFamily: fonts.mono, fontSize: 13 },
  monoStrong: { fontFamily: fonts.mono, fontSize: 12, fontWeight: '700' },
  monoMuted: { fontFamily: fonts.mono, fontSize: 12 },
  modalRoot: { flex: 1, padding: 16, justifyContent: 'center', gap: 12 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  modalTitle: { fontFamily: fonts.semibold, fontSize: 17, fontWeight: '600' },
});
