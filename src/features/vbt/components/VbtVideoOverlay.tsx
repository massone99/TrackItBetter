import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { StatusBar } from 'expo-status-bar';
import { VideoView, useVideoPlayer } from 'expo-video';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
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
import { Icon, Tag, Text, Toast } from '../../../shared/components/ui';
import { useAppInsets } from '../../../shared/layout/useAppInsets';
import { palettes, type Palette } from '../../../shared/theme/palette';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';
import { Unfold } from '../../../shared/components/Unfold';
import { useMotion } from '../../../shared/components/useMotion';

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
const DOUBLE_TAP_ZOOM = 2.5;
const MIN_TRIM_SPAN_MS = 300;
/** The five transport buttons share one row: their minimum does not grow with the interface size, or the last ones leave the screen. */
const DECK_MIN_WIDTH = { minWidth: MIN_TOUCH_TARGET } as const;
const HOLD_DELAY_MS = 260;
const HOLD_INTERVAL_MS = 85;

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

function findPeakVelocityTimeInRep(series: readonly TimeSeriesSample[] | undefined, rep: VbtRep): number {
  if (!series || series.length === 0) {
    return Math.round((rep.concentricStartMs + rep.concentricEndMs) / 2);
  }
  let bestTime = Math.round((rep.concentricStartMs + rep.concentricEndMs) / 2);
  let bestVel = -Infinity;
  for (let i = 0; i < series.length; i += 1) {
    const s = series[i];
    if (s.timestampMs < rep.concentricStartMs || s.timestampMs > rep.concentricEndMs) continue;
    const v = s.velocityMs ?? s.velocityNorm;
    if (v > bestVel) {
      bestVel = v;
      bestTime = s.timestampMs;
    }
  }
  return bestTime;
}

function isLowerBodyArchetype(archetype: VbtArchetype): boolean {
  return archetype === 'squat' || archetype === 'deadlift';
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
 * Batched Skia overlay:
 * - Velocity-coded 3-band trajectory trail (fast concentric green, grind amber, eccentric blue)
 * - Optional vertical plumb reference line at the active rep's starting X to expose horizontal swing
 * - Skeleton bones + joints + optional live joint-angle arc at the primary joint vertex
 * - Tracked target crosshair
 */
const SkiaStageOverlay = memo(function SkiaStageOverlay({
  frame,
  frameIndex,
  precomputedTargets,
  precomputedVelocities,
  peakConcentricVelocity,
  plumbXNorm,
  archetype,
  viewWidth,
  viewHeight,
  showSkeleton,
  showPath,
  showTarget,
  showAngles,
  accentStrong,
  onMedia,
  warning,
  record,
  success,
}: {
  frame: VbtRawFrame | null;
  frameIndex: number;
  precomputedTargets: readonly ({ x: number; y: number } | null)[];
  precomputedVelocities: readonly number[];
  peakConcentricVelocity: number;
  plumbXNorm: number | null;
  archetype: VbtArchetype;
  viewWidth: number;
  viewHeight: number;
  showSkeleton: boolean;
  showPath: boolean;
  showTarget: boolean;
  showAngles: boolean;
  accentStrong: string;
  onMedia: string;
  warning: string;
  record: string;
  success: string;
}) {
  const {
    fastTrailPath,
    grindTrailPath,
    eccTrailPath,
    plumbPath,
    bonesPath,
    jointsPath,
    lowJointsPath,
    angleArcPath,
    targetPath,
  } = useMemo(() => {
    let fastTrail: ReturnType<typeof Skia.Path.Make> | null = null;
    let grindTrail: ReturnType<typeof Skia.Path.Make> | null = null;
    let eccTrail: ReturnType<typeof Skia.Path.Make> | null = null;

    if (showPath && precomputedTargets.length >= 2) {
      const fp = Skia.Path.Make();
      const gp = Skia.Path.Make();
      const ep = Skia.Path.Make();
      let hasF = false;
      let hasG = false;
      let hasE = false;
      const startIdx = Math.max(0, frameIndex - 65);
      const fastCutoff = Math.max(0.05, peakConcentricVelocity * 0.78);
      let prevPt: { x: number; y: number } | null = null;
      for (let i = startIdx; i <= frameIndex; i += 1) {
        const pt = precomputedTargets[i];
        if (!pt) {
          prevPt = null;
          continue;
        }
        if (prevPt) {
          const vel = precomputedVelocities[i] ?? 0;
          const x1 = prevPt.x * viewWidth;
          const y1 = prevPt.y * viewHeight;
          const x2 = pt.x * viewWidth;
          const y2 = pt.y * viewHeight;
          if (vel >= fastCutoff) {
            fp.moveTo(x1, y1);
            fp.lineTo(x2, y2);
            hasF = true;
          } else if (vel > 0.02) {
            gp.moveTo(x1, y1);
            gp.lineTo(x2, y2);
            hasG = true;
          } else {
            ep.moveTo(x1, y1);
            ep.lineTo(x2, y2);
            hasE = true;
          }
        }
        prevPt = pt;
      }
      if (hasF) fastTrail = fp;
      if (hasG) grindTrail = gp;
      if (hasE) eccTrail = ep;
    }

    let plumb: ReturnType<typeof Skia.Path.Make> | null = null;
    if (showPath && plumbXNorm !== null) {
      const pp = Skia.Path.Make();
      const px = plumbXNorm * viewWidth;
      // Short vertical dashes to keep the plumb line quiet and readable.
      for (let y = 16; y < viewHeight - 16; y += 16) {
        pp.moveTo(px, y);
        pp.lineTo(px, Math.min(viewHeight - 16, y + 6));
      }
      plumb = pp;
    }

    let bones: ReturnType<typeof Skia.Path.Make> | null = null;
    let joints: ReturnType<typeof Skia.Path.Make> | null = null;
    let lowJoints: ReturnType<typeof Skia.Path.Make> | null = null;
    let angleArc: ReturnType<typeof Skia.Path.Make> | null = null;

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

      // Primary joint angle arc at the clearer side's elbow (upper body) or knee (lower body).
      if (showAngles) {
        const pairs: readonly [number, number, number][] = isLowerBodyArchetype(archetype)
          ? [
              [MP.leftHip, MP.leftKnee, MP.leftAnkle],
              [MP.rightHip, MP.rightKnee, MP.rightAnkle],
            ]
          : [
              [MP.leftShoulder, MP.leftElbow, MP.leftWrist],
              [MP.rightShoulder, MP.rightElbow, MP.rightWrist],
            ];
        let bestTriplet: [number, number, number] | null = null;
        let bestVis = 0.35;
        for (const triplet of pairs) {
          const vis = Math.min(
            frame.landmarks[triplet[0]]?.visibility ?? 0,
            frame.landmarks[triplet[1]]?.visibility ?? 0,
            frame.landmarks[triplet[2]]?.visibility ?? 0,
          );
          if (vis > bestVis) {
            bestVis = vis;
            bestTriplet = triplet;
          }
        }
        if (bestTriplet) {
          const a = frame.landmarks[bestTriplet[0]];
          const v = frame.landmarks[bestTriplet[1]];
          const b = frame.landmarks[bestTriplet[2]];
          const vx = v.x * viewWidth;
          const vy = v.y * viewHeight;
          const ang1 = Math.atan2(a.y * viewHeight - vy, a.x * viewWidth - vx);
          const ang2 = Math.atan2(b.y * viewHeight - vy, b.x * viewWidth - vx);
          let delta = ang2 - ang1;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          const radius = 16;
          const steps = 10;
          const ap = Skia.Path.Make();
          for (let s = 0; s <= steps; s += 1) {
            const theta = ang1 + (delta * s) / steps;
            const px = vx + Math.cos(theta) * radius;
            const py = vy + Math.sin(theta) * radius;
            if (s === 0) ap.moveTo(px, py);
            else ap.lineTo(px, py);
          }
          angleArc = ap;
        }
      }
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
      fastTrailPath: fastTrail,
      grindTrailPath: grindTrail,
      eccTrailPath: eccTrail,
      plumbPath: plumb,
      bonesPath: bones,
      jointsPath: joints,
      lowJointsPath: lowJoints,
      angleArcPath: angleArc,
      targetPath: target,
    };
  }, [
    frame,
    frameIndex,
    precomputedTargets,
    precomputedVelocities,
    peakConcentricVelocity,
    plumbXNorm,
    archetype,
    viewWidth,
    viewHeight,
    showSkeleton,
    showPath,
    showTarget,
    showAngles,
  ]);

  if (
    !fastTrailPath &&
    !grindTrailPath &&
    !eccTrailPath &&
    !plumbPath &&
    !bonesPath &&
    !jointsPath &&
    !lowJointsPath &&
    !angleArcPath &&
    !targetPath
  ) {
    return null;
  }

  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      {plumbPath ? <Path path={plumbPath} color={onMedia} style="stroke" strokeWidth={1} opacity={0.35} /> : null}
      {eccTrailPath ? <Path path={eccTrailPath} color={accentStrong} style="stroke" strokeWidth={2} opacity={0.78} /> : null}
      {grindTrailPath ? <Path path={grindTrailPath} color={record} style="stroke" strokeWidth={2.5} opacity={0.92} /> : null}
      {fastTrailPath ? <Path path={fastTrailPath} color={success} style="stroke" strokeWidth={2.8} opacity={0.95} /> : null}
      {bonesPath ? <Path path={bonesPath} color={accentStrong} style="stroke" strokeWidth={2} /> : null}
      {jointsPath ? <Path path={jointsPath} color={onMedia} style="fill" /> : null}
      {lowJointsPath ? <Path path={lowJointsPath} color={warning} style="stroke" strokeWidth={1.5} /> : null}
      {angleArcPath ? <Path path={angleArcPath} color={record} style="stroke" strokeWidth={2} /> : null}
      {targetPath ? <Path path={targetPath} color={success} style="stroke" strokeWidth={2.2} /> : null}
    </Canvas>
  );
});

/** Static rep-band layer rendered behind the waveform inside the scrub bar. */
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
                opacity: 0.45,
              }}
            />
          </View>
        );
      })}
    </>
  );
});

/** Vertical-position mini-waveform rendered ABOVE rep bands as one batched Skia Path. */
const TimelineWaveform = memo(function TimelineWaveform({
  series,
  durationMs,
  width,
  height,
  color,
}: {
  series?: readonly TimeSeriesSample[];
  durationMs: number;
  width: number;
  height: number;
  color: string;
}) {
  const wavePath = useMemo(() => {
    if (!series || series.length < 3 || durationMs <= 0 || width <= 0 || height <= 0) return null;
    const step = Math.max(1, Math.floor(series.length / 90));
    const sampled: TimeSeriesSample[] = [];
    for (let i = 0; i < series.length; i += step) sampled.push(series[i]);
    const last = series[series.length - 1];
    if (sampled[sampled.length - 1] !== last) sampled.push(last);

    let minD = Infinity;
    let maxD = -Infinity;
    for (const s of sampled) {
      if (s.displacementNorm < minD) minD = s.displacementNorm;
      if (s.displacementNorm > maxD) maxD = s.displacementNorm;
    }
    const span = Math.max(1e-4, maxD - minD);
    const p = Skia.Path.Make();
    sampled.forEach((s, idx) => {
      const x = Math.max(0, Math.min(width, (s.timestampMs / durationMs) * width));
      const y = height - 3 - ((s.displacementNorm - minD) / span) * (height - 6);
      if (idx === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    });
    return p;
  }, [series, durationMs, width, height]);

  if (!wavePath) return null;
  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Path path={wavePath} color={color} style="stroke" strokeWidth={1.75} opacity={0.9} />
    </Canvas>
  );
});

export interface VbtVideoOverlayController {
  getTimeMs: () => number;
  seekAndPause: (ms: number) => void;
  playRange: (startMs: number, endMs: number) => void;
}

export interface VbtVideoOverlayProps {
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
  /** Saves a trim (null and null: the full recording); true when it was saved. */
  onApplyTrim?: (startMs: number | null, endMs: number | null) => Promise<boolean>;
  /** Saving a trim clears rep edits and exclusions: the trim bar says so. */
  trimResetsEdits?: boolean;
  onToggleExcludeRep?: (repIndex: number, nextExcluded: boolean) => void;
  recomputing?: boolean;
  toastMessage?: string | null;
  toastActionLabel?: string;
  onToastAction?: () => void;
  onToastHide?: () => void;
  onExpandedChange?: (expanded: boolean) => void;
  controllerRef?: { current: VbtVideoOverlayController | null };
  currentTimeMs: number;
  onTimeChange: (timeMs: number) => void;
  maxWidth: number;
}

type PhaseCheckpoint = 'start' | 'peak' | 'top';

/**
 * High-performance synchronized video + batched-Skia skeleton/trajectory replayer:
 * - Dark-theater fullscreen mode with safe-area hygiene, StatusBar override, maximized stage,
 *   in-modal swipeable Toast/Undo, rep quick-jump strip with fastest ★ & checkpoint cycling,
 *   hold-to-repeat ±1f stepping, focal-point double-tap zoom, single-tap Play/Pause,
 *   velocity-coded bar path + plumb reference, live joint angles, and in-fullscreen Quick Trim.
 */
export function VbtVideoOverlay({
  title,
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
  onApplyTrim,
  trimResetsEdits = false,
  onToggleExcludeRep,
  recomputing = false,
  toastMessage = null,
  toastActionLabel,
  onToastAction,
  onToastHide,
  onExpandedChange,
  controllerRef,
  currentTimeMs,
  onTimeChange,
  maxWidth,
}: VbtVideoOverlayProps) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText, scale: layoutScale } = useTheme();
  const { calm } = useMotion();
  const insets = useAppInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();

  // Key error state by URI so changing videoUri clears prior playback error without an effect.
  const [failedVideoUri, setFailedVideoUri] = useState<string | null>(null);
  const videoPlaybackError = failedVideoUri !== null && failedVideoUri === videoUri;
  const effectiveVideoUri = videoMissing || videoPlaybackError ? null : videoUri;

  const [playing, setPlaying] = useState(false);
  const [playTimeMs, setPlayTimeMs] = useState(currentTimeMs);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [loopRep, setLoopRep] = useState(false);
  const [muted, setMuted] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [modalTrimOpen, setModalTrimOpen] = useState(false);
  const [modalTrimStartMs, setModalTrimStartMs] = useState(0);
  const [modalTrimEndMs, setModalTrimEndMs] = useState(0);
  const [phaseCheckpoint, setPhaseCheckpoint] = useState<{ repIndex: number; step: PhaseCheckpoint } | null>(null);

  const [showSkeleton, setShowSkeleton] = useState(true);
  const [showPath, setShowPath] = useState(true);
  const [showTarget, setShowTarget] = useState(true);
  const [showHud, setShowHud] = useState(true);
  const [showAngles, setShowAngles] = useState(true);

  const [containerW, setContainerW] = useState(Math.max(200, maxWidth));
  const [trackW, setTrackW] = useState(Math.max(160, maxWidth));
  const [zoomDisplay, setZoomDisplay] = useState(1);

  // Reanimated shared values for 60-120fps UI-thread zoom, pan & live playhead tracking.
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
  const loopTargetRepRef = useRef<VbtRep | null>(null);
  const speedRef = useRef<PlaybackSpeed>(speed);
  const frameIndexRef = useRef(0);
  const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const normalizedTrack = useMemo(
    () => (rawTrack ? normalizeVbtRawTrackTimestamps(rawTrack) : null),
    [rawTrack],
  );
  const displayTimeMs = playing ? playTimeMs : currentTimeMs;
  const frames = useMemo(() => normalizedTrack?.frames ?? [], [normalizedTrack]);
  const durationMs = normalizedTrack?.durationMs ?? (frames.at(-1)?.timestampMs ?? 1);
  const activeReps = useMemo(() => reps.filter((r) => !r.excluded), [reps]);
  const effectiveLoopRep = loopRep && activeReps.length > 0;
  const effectiveTrimEditing = trimEditing || (expanded && modalTrimOpen);
  const shownTrimStartMs = expanded && modalTrimOpen ? modalTrimStartMs : trimStartMs;
  const shownTrimEndMs = expanded && modalTrimOpen ? modalTrimEndMs : trimEndMs;
  const hasTrim = shownTrimStartMs !== null || shownTrimEndMs !== null;
  const effectiveTrimStartMs = shownTrimStartMs !== null ? Math.max(0, Math.min(durationMs, shownTrimStartMs)) : 0;
  const effectiveTrimEndMs =
    shownTrimEndMs !== null ? Math.max(effectiveTrimStartMs, Math.min(durationMs, shownTrimEndMs)) : durationMs;
  const trimBoundsRef = useRef({ active: false, startMs: 0, endMs: durationMs });

  const frameIndex = useMemo(() => findFrameIndexAtTime(frames, displayTimeMs), [frames, displayTimeMs]);
  const frame = frames[frameIndex] ?? null;

  // Strictly null outside any rep so HUD and quick-exclude never lie about rep #1 during walk-up/rest.
  const repAtPlayhead = useMemo(() => findActiveRep(reps, displayTimeMs), [reps, displayTimeMs]);
  const loopTargetRep = useMemo(
    () => findActiveRep(activeReps, displayTimeMs) ?? activeReps[0] ?? null,
    [activeReps, displayTimeMs],
  );

  // Fastest active rep index for ★ badge in the rep quick-jump strip.
  const fastestActiveRepIndex = useMemo(() => {
    let bestIdx: number | null = null;
    let bestVel = -Infinity;
    for (const r of activeReps) {
      if (r.classification === 'failed') continue;
      const v = r.meanConcentricVelocityMs ?? r.meanConcentricVelocityNorm;
      if (v > bestVel) {
        bestVel = v;
        bestIdx = r.repIndex;
      }
    }
    return bestIdx;
  }, [activeReps]);

  // Precompute tracked points and matched velocities ONCE per track/target/series.
  const precomputedTargets = useMemo(
    () => frames.map((f) => resolveTrackedPointOnFrame(f, trackedPoint, trackingTarget, archetype).point),
    [frames, trackedPoint, trackingTarget, archetype],
  );

  const { precomputedVelocities, peakConcentricVelocity } = useMemo(() => {
    if (!series || series.length === 0) {
      return { precomputedVelocities: frames.map(() => 0), peakConcentricVelocity: 1 };
    }
    let peak = 0.05;
    for (let i = 0; i < series.length; i += 1) {
      const v = series[i].velocityMs ?? series[i].velocityNorm;
      if (v > peak) peak = v;
    }
    const vels = frames.map((f) => {
      const idx = findSeriesIndexAtTime(series, f.timestampMs);
      if (idx < 0) return 0;
      return series[idx].velocityMs ?? series[idx].velocityNorm;
    });
    return { precomputedVelocities: vels, peakConcentricVelocity: peak };
  }, [frames, series]);

  // Starting X of the rep currently at the playhead for vertical plumb reference.
  const plumbXNorm = useMemo(() => {
    if (!repAtPlayhead || frames.length === 0) return null;
    const startIdx = findFrameIndexAtTime(frames, repAtPlayhead.concentricStartMs);
    return precomputedTargets[startIdx]?.x ?? null;
  }, [repAtPlayhead, frames, precomputedTargets]);

  useEffect(() => {
    loopRepRef.current = effectiveLoopRep;
  }, [effectiveLoopRep]);
  useEffect(() => {
    loopTargetRepRef.current = loopTargetRep;
  }, [loopTargetRep]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    frameIndexRef.current = frameIndex;
  }, [frameIndex]);
  useEffect(() => {
    if (!playing) setSharedNumber(liveTimeMsSv, currentTimeMs);
  }, [currentTimeMs, playing, liveTimeMsSv]);
  useEffect(() => {
    trimBoundsRef.current = {
      active: hasTrim && !effectiveTrimEditing,
      startMs: effectiveTrimStartMs,
      endMs: effectiveTrimEndMs,
    };
  }, [hasTrim, effectiveTrimEditing, effectiveTrimStartMs, effectiveTrimEndMs]);

  const stopHoldRepeat = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  useEffect(() => stopHoldRepeat, [stopHoldRepeat]);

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
      let nextMs = Math.max(0, Math.min(durationMs, payload.currentTime * 1000));
      const rep = loopTargetRepRef.current;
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
        const finalMs = Math.max(0, Math.min(durationMs, player.currentTime * 1000));
        setSharedNumber(liveTimeMsSv, finalMs);
        setSharedNumber(lastReportedMsSv, finalMs);
        setPlayTimeMs(finalMs);
        onTimeChange(finalMs);
      }
    });
    const subStatus = player.addListener('statusChange', (payload) => {
      if (payload.status === 'error') {
        setPlaying(false);
        setFailedVideoUri(effectiveVideoUri);
      }
    });
    return () => {
      subTime.remove();
      subPlay.remove();
      subStatus.remove();
    };
  }, [player, effectiveVideoUri, durationMs, onTimeChange, lastReportedMsSv, liveTimeMsSv, previewEndMsSv]);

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
      const rep = loopTargetRepRef.current;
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

  // Maximized fullscreen stage: full-bleed width, compact scaled chrome reserve so video fills ~65–72% of screen!
  const aspect =
    normalizedTrack && normalizedTrack.width > 0 && normalizedTrack.height > 0
      ? normalizedTrack.width / normalizedTrack.height
      : 9 / 16;
  const modalTopInset = Math.max(insets.top, spacing.md);
  const modalBottomInset = Math.max(insets.bottom, spacing.md);
  const baseChromeReserve = (reps.length > 0 ? 228 : 176) + (largeText ? 52 : 0);
  const modalChromeReserve = Math.round(baseChromeReserve * Math.max(0.8, layoutScale));
  const maxStageW = expanded ? Math.max(200, screenW) : Math.max(160, containerW);
  const maxStageH = expanded
    ? Math.max(240, Math.min(Math.round(screenH * 0.72), screenH - modalTopInset - modalBottomInset - modalChromeReserve))
    : 460;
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

  const seekToFrame = useCallback(
    (nextIdx: number) => {
      if (frames.length === 0) return;
      const clamped = Math.max(0, Math.min(frames.length - 1, nextIdx));
      setPhaseCheckpoint(null);
      seekToMs(frames[clamped].timestampMs, true);
    },
    [frames, seekToMs],
  );

  const startHoldFrameStep = useCallback(
    (delta: -1 | 1) => {
      stopHoldRepeat();
      holdTimeoutRef.current = setTimeout(() => {
        holdIntervalRef.current = setInterval(() => {
          const next = frameIndexRef.current + delta;
          if (next < 0 || next >= frames.length) {
            stopHoldRepeat();
            return;
          }
          frameIndexRef.current = next;
          seekToFrame(next);
        }, HOLD_INTERVAL_MS);
      }, HOLD_DELAY_MS);
    },
    [frames.length, seekToFrame, stopHoldRepeat],
  );

  const playRange = useCallback(
    (startMs: number, endMs: number) => {
      if (frames.length < 2 && !effectiveVideoUri) return;
      const s = Math.max(0, Math.min(durationMs, startMs));
      const e = Math.max(s, Math.min(durationMs, endMs));
      if (e <= s) return;
      setPhaseCheckpoint(null);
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

  const setFullscreen = useCallback(
    (next: boolean) => {
      stopHoldRepeat();
      const liveMs = Math.max(0, Math.min(durationMs, liveTimeMsSv.value));
      if (effectiveVideoUri) {
        player.pause();
        setPlayerTimeSec(player, liveMs / 1000);
      }
      setPlaying(false);
      setSharedNumber(previewEndMsSv, -1);
      setSharedNumber(lastReportedMsSv, liveMs);
      setPlayTimeMs(liveMs);
      onTimeChange(liveMs);
      applyZoom(1);
      setModalTrimOpen(false);
      setExpanded(next);
      onExpandedChange?.(next);
    },
    [stopHoldRepeat, durationMs, liveTimeMsSv, effectiveVideoUri, player, previewEndMsSv, lastReportedMsSv, onTimeChange, applyZoom, onExpandedChange],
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
      const targetRep = activeReps[targetIdx];
      setPhaseCheckpoint({ repIndex: targetRep.repIndex, step: 'start' });
      seekToMs(targetRep.concentricStartMs, true);
    },
    [activeReps, displayTimeMs, seekToMs],
  );

  const handleRepPillPress = useCallback(
    (rep: VbtRep) => {
      if (repAtPlayhead?.repIndex === rep.repIndex && !rep.excluded) {
        const curStep = phaseCheckpoint?.repIndex === rep.repIndex ? phaseCheckpoint.step : 'start';
        const nextStep: PhaseCheckpoint = curStep === 'start' ? 'peak' : curStep === 'peak' ? 'top' : 'start';
        const targetMs =
          nextStep === 'start'
            ? rep.concentricStartMs
            : nextStep === 'peak'
              ? findPeakVelocityTimeInRep(series, rep)
              : rep.concentricEndMs;
        setPhaseCheckpoint({ repIndex: rep.repIndex, step: nextStep });
        seekToMs(targetMs, true);
        return;
      }
      setPhaseCheckpoint({ repIndex: rep.repIndex, step: 'start' });
      seekToMs(rep.concentricStartMs, true);
    },
    [repAtPlayhead, phaseCheckpoint, series, seekToMs],
  );

  const togglePlay = useCallback(() => {
    if (frames.length < 2 && !effectiveVideoUri) return;
    setSharedNumber(previewEndMsSv, -1);
    setPhaseCheckpoint(null);
    if (playing) {
      if (effectiveVideoUri) player.pause();
      setPlaying(false);
      setSharedNumber(liveTimeMsSv, playTimeMs);
      setSharedNumber(lastReportedMsSv, playTimeMs);
      onTimeChange(playTimeMs);
      return;
    }
    let startMs = displayTimeMs;
    if (effectiveLoopRep && loopTargetRep) {
      if (startMs < loopTargetRep.startMs || startMs >= loopTargetRep.endMs - 40) {
        startMs = loopTargetRep.startMs;
      }
    } else if (hasTrim && !effectiveTrimEditing) {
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
  }, [
    frames.length,
    effectiveVideoUri,
    playing,
    player,
    lastReportedMsSv,
    liveTimeMsSv,
    previewEndMsSv,
    playTimeMs,
    onTimeChange,
    displayTimeMs,
    effectiveLoopRep,
    loopTargetRep,
    hasTrim,
    effectiveTrimEditing,
    effectiveTrimStartMs,
    effectiveTrimEndMs,
    durationMs,
    speed,
  ]);

  const selectSpeed = useCallback(
    (next: PlaybackSpeed) => {
      setSpeed(next);
      if (effectiveVideoUri) setPlayerPlaybackRate(player, next);
    },
    [effectiveVideoUri, player],
  );

  const cycleSpeed = useCallback(() => {
    const idx = PLAYBACK_SPEEDS.indexOf(speed);
    // Cycle 1x -> 0.5x -> 0.25x -> 0.75x -> 1x (most common slow-mo first)
    const order: readonly PlaybackSpeed[] = [1, 0.5, 0.25, 0.75];
    const curPos = order.indexOf(speed);
    const next = curPos >= 0 ? order[(curPos + 1) % order.length] : PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length];
    selectSpeed(next);
  }, [speed, selectSpeed]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (effectiveVideoUri) setPlayerMuted(player, next);
      return next;
    });
  }, [effectiveVideoUri, player]);

  const toggleModalTrim = useCallback(() => {
    setModalTrimOpen((open) => {
      if (!open) {
        setModalTrimStartMs(trimStartMs ?? 0);
        setModalTrimEndMs(trimEndMs ?? durationMs);
        setLayersOpen(false);
      }
      return !open;
    });
  }, [trimStartMs, trimEndMs, durationMs]);

  /** The bar closes only once the trim is saved; a refused or failed one keeps the chosen start and end. */
  const saveModalTrim = (startMs: number | null, endMs: number | null) => {
    void onApplyTrim?.(startMs, endMs).then((saved) => { if (saved) setModalTrimOpen(false); });
  };

  const liveSample = useMemo(() => {
    if (!series || series.length === 0) return null;
    const idx = findSeriesIndexAtTime(series, displayTimeMs);
    return idx >= 0 ? series[idx] : null;
  }, [series, displayTimeMs]);

  const phaseInfo = useMemo(() => {
    if (!repAtPlayhead) return null;
    const p = expanded ? palettes.dark : palette;
    if (repAtPlayhead.excluded) {
      return { label: t('vbt.excludedTag'), color: p.textMuted };
    }
    if (displayTimeMs >= repAtPlayhead.concentricStartMs && displayTimeMs <= repAtPlayhead.concentricEndMs) {
      return { label: t('vbt.phases.concentric'), color: p.success };
    }
    if (displayTimeMs >= repAtPlayhead.eccentricStartMs && displayTimeMs <= repAtPlayhead.eccentricEndMs) {
      return { label: t('vbt.phases.eccentric'), color: p.record };
    }
    return { label: t('vbt.phases.pause'), color: p.textMuted };
  }, [repAtPlayhead, expanded, palette, displayTimeMs, t]);

  const liveAngleText = useMemo(() => {
    if (!showAngles || !liveSample) return null;
    if (isLowerBodyArchetype(archetype)) {
      const parts: string[] = [];
      if (liveSample.kneeDeg !== null) parts.push(t('vbt.kneeShort', { deg: Math.round(liveSample.kneeDeg) }));
      if (liveSample.hipDeg !== null) parts.push(t('vbt.hipShort', { deg: Math.round(liveSample.hipDeg) }));
      return parts.length > 0 ? parts.join(' · ') : null;
    }
    return liveSample.elbowDeg !== null ? t('vbt.elbowShort', { deg: Math.round(liveSample.elbowDeg) }) : null;
  }, [showAngles, liveSample, archetype, t]);

  const animatedStageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: panXSv.value },
      { translateY: panYSv.value },
      { scale: zoomSv.value },
    ],
  }));

  // Scroll-safe stage gestures: pan activates only when zoomed; double-tap zooms to focal point; single-tap toggles Play/Pause.
  const stageGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(zoomDisplay > 1.05)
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

    const doubleTap = Gesture.Tap
      ? Gesture.Tap()
          .numberOfTaps(2)
          .onEnd((e) => {
            'worklet';
            if (zoomSv.value > 1.1) {
              setSharedNumber(zoomSv, 1);
              setSharedNumber(panXSv, 0);
              setSharedNumber(panYSv, 0);
              runOnJS(setZoomDisplay)(1);
              return;
            }
            const next = DOUBLE_TAP_ZOOM;
            const maxX = ((next - 1) * viewWidth) / 2;
            const maxY = ((next - 1) * viewHeight) / 2;
            const rawX = (viewWidth / 2 - e.x) * (next - 1);
            const rawY = (viewHeight / 2 - e.y) * (next - 1);
            setSharedNumber(zoomSv, next);
            setSharedNumber(panXSv, Math.max(-maxX, Math.min(maxX, rawX)));
            setSharedNumber(panYSv, Math.max(-maxY, Math.min(maxY, rawY)));
            runOnJS(setZoomDisplay)(next);
          })
      : null;

    const singleTap = Gesture.Tap
      ? Gesture.Tap()
          .numberOfTaps(1)
          .runOnJS(true)
          .onEnd(() => togglePlay())
      : null;

    const tapGroup =
      doubleTap && singleTap
        ? Gesture.Exclusive(doubleTap, singleTap)
        : doubleTap ?? singleTap;

    if (!Gesture.Pinch) {
      return tapGroup ? Gesture.Simultaneous(pan, tapGroup) : pan;
    }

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

    return tapGroup
      ? Gesture.Simultaneous(pinch, pan, tapGroup)
      : Gesture.Simultaneous(pinch, pan);
  }, [zoomDisplay, zoomSv, panXSv, panYSv, zoomStartSv, panStartXSv, panStartYSv, viewWidth, viewHeight, togglePlay]);

  // Measured inner track width drives exact 1:1 scrubbing & Skia waveform alignment.
  const scrubAtX = useCallback(
    (x: number) => {
      if (durationMs <= 0) return;
      const ratio = Math.max(0, Math.min(1, x / Math.max(1, trackW)));
      const targetMs = ratio * durationMs;
      if (frames.length > 0) {
        seekToFrame(findFrameIndexAtTime(frames, targetMs));
      } else {
        seekToMs(targetMs, true);
      }
    },
    [durationMs, trackW, frames, seekToFrame, seekToMs],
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

  const hudRepSummary = useMemo(() => {
    if (!repAtPlayhead) return null;
    if (repAtPlayhead.excluded) return t('vbt.excludedTag');
    const mcv =
      repAtPlayhead.meanConcentricVelocityMs !== null
        ? `${repAtPlayhead.meanConcentricVelocityMs.toFixed(2)} m/s`
        : `${repAtPlayhead.meanConcentricVelocityNorm.toFixed(2)} /s`;
    const romPct = repAtPlayhead.romPctOfReference ?? Math.round(repAtPlayhead.romNormalized * 100);
    const lossPart = repAtPlayhead.velocityLossPct >= 1 ? `−${Math.round(repAtPlayhead.velocityLossPct)}%` : '0%';
    const checkpointPart =
      phaseCheckpoint && phaseCheckpoint.repIndex === repAtPlayhead.repIndex
        ? t(
            phaseCheckpoint.step === 'start'
              ? 'vbt.phaseCheckpointStart'
              : phaseCheckpoint.step === 'peak'
                ? 'vbt.phaseCheckpointPeak'
                : 'vbt.phaseCheckpointTop',
          )
        : null;
    return [checkpointPart, `MCV ${mcv}`, `ROM ${romPct}%`, lossPart].filter(Boolean).join(' · ');
  }, [repAtPlayhead, phaseCheckpoint, t]);

  const progressRatio = Math.max(0, Math.min(1, displayTimeMs / Math.max(1, durationMs)));
  const progressPct = progressRatio * 100;
  const playheadLeftPx = Math.max(0, Math.min(trackW, Math.round(progressRatio * trackW)));
  const effectiveMinSpanMs = Math.min(MIN_TRIM_SPAN_MS, durationMs);

  const renderTogglePill = (
    label: string,
    selected: boolean,
    onPress: () => void,
    tp: Palette,
  ) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={pressable([
        styles.layerPill,
        {
          backgroundColor: selected ? tp.accentSoft : tp.surfaceMuted,
          borderColor: selected ? tp.accent : tp.border,
        },
      ])}
    >
      <Text style={[styles.layerPillText, { color: selected ? tp.accentStrong : tp.text }]}>{label}</Text>
    </Pressable>
  );

  const renderPlayerBody = (isModal: boolean) => {
    // Fullscreen modal always uses palettes.dark so every role maintains WCAG AA contrast in both Light and Dark app themes.
    const tp = isModal ? palettes.dark : palette;
    const trackHeight = isModal ? 26 : 20;
    const isTrimActive = trimStartMs !== null || trimEndMs !== null;

    return (
      <View style={[styles.container, isModal && styles.modalBodyContainer]}>
        {videoMissing || videoPlaybackError ? (
          <View style={[styles.bannerRow, isModal && styles.modalPadded]}>
            <Tag color={tp.warning}>{t('vbt.videoMissingSkeletonOnly')}</Tag>
          </View>
        ) : null}

        {/* Maximized video & batched-Skia stage (edge-to-edge horizontally in fullscreen) */}
        <View
          style={[
            styles.stage,
            isModal && styles.modalStage,
            {
              width: viewWidth,
              height: viewHeight,
              backgroundColor: tp.mediaBackdrop,
              borderColor: isModal ? 'transparent' : tp.border,
            },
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
                precomputedVelocities={precomputedVelocities}
                peakConcentricVelocity={peakConcentricVelocity}
                plumbXNorm={plumbXNorm}
                archetype={archetype}
                viewWidth={viewWidth}
                viewHeight={viewHeight}
                showSkeleton={showSkeleton}
                showPath={showPath}
                showTarget={showTarget}
                showAngles={showAngles}
                accentStrong={palettes.dark.accentStrong}
                onMedia={tp.onMedia}
                warning={palettes.dark.warning}
                record={palettes.dark.record}
                success={palettes.dark.success}
              />
            </Animated.View>
          </GestureDetector>

          {showHud && (hudVelText || repAtPlayhead || liveAngleText) ? (
            <View
              pointerEvents="none"
              style={[
                styles.hudPill,
                {
                  backgroundColor: tp.mediaScrim,
                  borderColor: tp.border,
                },
              ]}
            >
              <View style={styles.hudTopRow}>
                {phaseInfo ? <View style={[styles.phaseDot, { backgroundColor: phaseInfo.color }]} /> : null}
                <Text style={[styles.hudText, { color: tp.onMedia }]}>
                  {[
                    repAtPlayhead ? `#${repAtPlayhead.repIndex}` : null,
                    phaseInfo?.label ?? null,
                    hudVelText,
                    liveAngleText,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {isModal && hudRepSummary ? (
                <Text style={[styles.hudSubText, { color: palettes.dark.textMuted }]}>{hudRepSummary}</Text>
              ) : null}
            </View>
          ) : null}

          {zoomDisplay > 1.05 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('vbt.resetZoom')}
              hitSlop={16}
              onPress={() => applyZoom(1)}
              style={pressable([
                styles.zoomBadge,
                { backgroundColor: tp.mediaScrim, borderColor: tp.border },
              ])}
            >
              <Text style={[styles.hudText, { color: tp.onMedia }]}>{`${zoomDisplay.toFixed(1)}×`}</Text>
              <Icon name="close" size={14} color={tp.onMedia} />
            </Pressable>
          ) : null}
        </View>

        {/* Precision Control Console */}
        <View style={[styles.console, isModal && styles.modalConsole]}>
          {/* Tier 1: Flanking time / frame readout + 48dp waveform scrubber */}
          <View style={[styles.timelineSection, { width: isModal ? '100%' : viewWidth }]}>
            <View style={styles.timeReadoutRow}>
              <Text style={[styles.monoStrong, { color: tp.text }]}>{`${(displayTimeMs / 1000).toFixed(2)}s`}</Text>
              <Text style={[styles.monoMuted, { color: tp.textMuted }]}>
                {`${frames.length > 0 ? `${frameIndex + 1}/${frames.length} · ` : ''}${(durationMs / 1000).toFixed(2)}s`}
              </Text>
            </View>
            <GestureDetector gesture={scrubGesture}>
              <View
                accessibilityRole="adjustable"
                accessibilityLabel={t('vbt.playbackTitle')}
                style={styles.timelineHitBox}
              >
                <View
                  onLayout={(e) => {
                    const w = Math.floor(e.nativeEvent.layout.width);
                    if (w > 40) setTrackW(w);
                  }}
                  style={[
                    styles.timelineTrack,
                    { height: trackHeight, backgroundColor: tp.surface, borderColor: tp.border },
                  ]}
                >
                  <TimelineRepBands
                    reps={activeReps}
                    durationMs={durationMs}
                    loopRep={effectiveLoopRep}
                    activeRepIndex={loopTargetRep?.repIndex ?? null}
                    accent={tp.accent}
                    accentStrong={tp.accentStrong}
                    success={tp.success}
                    record={tp.record}
                  />
                  <TimelineWaveform
                    series={series}
                    durationMs={durationMs}
                    width={trackW}
                    height={trackHeight}
                    color={isModal ? tp.onMedia : tp.accentStrong}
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
                              backgroundColor: tp.mediaScrim,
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
                              backgroundColor: tp.mediaScrim,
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
                            backgroundColor: tp.warning,
                          },
                        ]}
                      />
                      <View
                        pointerEvents="none"
                        style={[
                          styles.trimBracket,
                          {
                            left: `${Math.max(0, Math.min(99, (effectiveTrimEndMs / Math.max(1, durationMs)) * 100))}%`,
                            backgroundColor: tp.warning,
                          },
                        ]}
                      />
                    </>
                  ) : null}
                  <View
                    pointerEvents="none"
                    style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: tp.accentStrong }]}
                  />
                </View>
                {/* Unified pixel-positioned squared instrument playhead */}
                <View
                  pointerEvents="none"
                  style={[
                    styles.playheadNeedle,
                    {
                      left: Math.max(0, Math.min(trackW - 2, playheadLeftPx - 1)),
                      backgroundColor: isModal ? tp.onMedia : tp.accentStrong,
                    },
                  ]}
                />
                <View
                  pointerEvents="none"
                  style={[
                    styles.playheadThumb,
                    {
                      left: Math.max(0, Math.min(trackW - 12, playheadLeftPx - 6)),
                      backgroundColor: tp.accent,
                      borderColor: tp.onMedia,
                    },
                  ]}
                />
              </View>
            </GestureDetector>
          </View>

          {/* Tier 2 (Fullscreen): Horizontal Rep Quick-Jump Strip with fastest ★ & checkpoint cycle */}
          {isModal && reps.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.repStripContent}
              style={styles.repStrip}
            >
              {reps.map((rep) => {
                const isSelected = repAtPlayhead?.repIndex === rep.repIndex;
                const isFastest = !rep.excluded && rep.repIndex === fastestActiveRepIndex;
                const dotColor = rep.excluded
                  ? tp.textMuted
                  : rep.classification === 'strict_full_rom'
                    ? tp.success
                    : rep.classification === 'partial_rom'
                      ? tp.warning
                      : tp.record;
                const speedLabel = rep.excluded
                  ? t('vbt.excludedTag')
                  : rep.meanConcentricVelocityMs !== null
                    ? `${rep.meanConcentricVelocityMs.toFixed(2)}`
                    : `${rep.meanConcentricVelocityNorm.toFixed(2)}`;
                return (
                  <Pressable
                    key={rep.repIndex}
                    accessibilityRole="button"
                    accessibilityLabel={t('vbt.repJumpLabel', { index: rep.repIndex })}
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => handleRepPillPress(rep)}
                    style={pressable([
                      styles.repPill,
                      {
                        backgroundColor: isSelected ? tp.accentSoft : tp.surface,
                        borderColor: isSelected ? tp.accent : tp.border,
                        opacity: rep.excluded ? 0.65 : 1,
                      },
                    ])}
                  >
                    {isFastest ? (
                      <Icon name="star" size={12} color={tp.record} />
                    ) : (
                      <View style={[styles.repPillDot, { backgroundColor: dotColor }]} />
                    )}
                    <Text
                      style={[
                        styles.monoStrong,
                        rep.excluded && styles.strikethrough,
                        { color: isSelected ? tp.accentStrong : tp.text },
                      ]}
                    >
                      {`#${rep.repIndex}`}
                    </Text>
                    <Text style={[styles.monoMuted, { color: isSelected ? tp.accentStrong : tp.textMuted }]}>
                      {speedLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {/* In-Fullscreen Quick Trim Drawer */}
          {isModal && modalTrimOpen && onApplyTrim ? (
            <Unfold style={[styles.quickTrimBar, { backgroundColor: tp.surface, borderColor: tp.border }]}>
              <View style={styles.quickTrimHead}>
                <Text style={[styles.monoStrong, { color: tp.text }]}>
                  {`${(modalTrimStartMs / 1000).toFixed(2)}s – ${(modalTrimEndMs / 1000).toFixed(2)}s`}
                </Text>
                <Text style={[styles.monoMuted, { color: tp.accentStrong }]}>
                  {`${(Math.max(0, modalTrimEndMs - modalTrimStartMs) / 1000).toFixed(1)}s / ${(durationMs / 1000).toFixed(1)}s`}
                </Text>
              </View>
              {trimResetsEdits ? <Text style={[styles.trimNote, { color: tp.warning }]}>{t('vbt.trimResetsEditsNote')}</Text> : null}
              <View style={[styles.quickTrimActions, recomputing && styles.busy]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.trimSetIn')}
                  disabled={recomputing}
                  onPress={() => {
                    const liveMs = Math.max(0, Math.min(durationMs, liveTimeMsSv.value));
                    seekToMs(liveMs, true);
                    setModalTrimStartMs(Math.max(0, Math.min(modalTrimEndMs - effectiveMinSpanMs, Math.round(liveMs))));
                  }}
                  style={pressable([styles.trimChipBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                >
                  <Text style={[styles.toolLabel, { color: tp.text }]}>{t('vbt.trimSetIn')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.trimSetOut')}
                  disabled={recomputing}
                  onPress={() => {
                    const liveMs = Math.max(0, Math.min(durationMs, liveTimeMsSv.value));
                    seekToMs(liveMs, true);
                    setModalTrimEndMs(Math.min(durationMs, Math.max(modalTrimStartMs + effectiveMinSpanMs, Math.round(liveMs))));
                  }}
                  style={pressable([styles.trimChipBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                >
                  <Text style={[styles.toolLabel, { color: tp.text }]}>{t('vbt.trimSetOut')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.trimPreview')}
                  disabled={recomputing || modalTrimEndMs <= modalTrimStartMs}
                  onPress={() => playRange(modalTrimStartMs, modalTrimEndMs)}
                  style={pressable([styles.trimChipBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                >
                  <Icon name="play-outline" size={16} color={tp.text} />
                  <Text style={[styles.toolLabel, { color: tp.text }]}>{t('vbt.trimPreview')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.trimApply')}
                  disabled={recomputing}
                  onPress={() => saveModalTrim(modalTrimStartMs, modalTrimEndMs)}
                  style={pressable([styles.trimChipBtn, { backgroundColor: tp.accent, borderColor: tp.accent }])}
                >
                  <Text style={[styles.toolLabel, { color: tp.accentText }]}>{t('vbt.trimApply')}</Text>
                </Pressable>
                {isTrimActive || modalTrimStartMs > 0 || modalTrimEndMs < durationMs ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('vbt.trimReset')}
                    disabled={recomputing}
                    onPress={() => {
                      if (isTrimActive) {
                        saveModalTrim(null, null);
                        return;
                      }
                      setModalTrimStartMs(0);
                      setModalTrimEndMs(durationMs);
                    }}
                    style={pressable([styles.trimChipBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                  >
                    <Text style={[styles.toolLabel, { color: tp.textMuted }]}>{t('vbt.trimReset')}</Text>
                  </Pressable>
                ) : null}
              </View>
            </Unfold>
          ) : null}

          {/* Tier 3: Symmetrical Primary Transport Deck (hold-to-repeat on ±1 frame steppers!) */}
          <View style={[styles.transportDeck, { backgroundColor: tp.surface, borderColor: tp.border }]}>
            {activeReps.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('vbt.prevRep')}
                onPress={() => jumpToRep(-1)}
                style={pressable([styles.deckBtn, DECK_MIN_WIDTH])}
              >
                <Icon name="chevron-back" size={20} color={tp.text} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('vbt.prevFrame')}
              onPress={() => seekToFrame(frameIndex - 1)}
              onPressIn={() => startHoldFrameStep(-1)}
              onPressOut={stopHoldRepeat}
              style={pressable([styles.deckBtn, DECK_MIN_WIDTH])}
            >
              <Icon name="play-skip-back" size={18} color={tp.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? t('vbt.pause') : t('vbt.play')}
              onPress={togglePlay}
              style={pressable([styles.playBtn, DECK_MIN_WIDTH, { backgroundColor: tp.accent }])}
            >
              <Icon name={playing ? 'pause' : 'play'} size={22} color={tp.accentText} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('vbt.nextFrame')}
              onPress={() => seekToFrame(frameIndex + 1)}
              onPressIn={() => startHoldFrameStep(1)}
              onPressOut={stopHoldRepeat}
              style={pressable([styles.deckBtn, DECK_MIN_WIDTH])}
            >
              <Icon name="play-skip-forward" size={18} color={tp.text} />
            </Pressable>
            {activeReps.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('vbt.nextRep')}
                onPress={() => jumpToRep(1)}
                style={pressable([styles.deckBtn, DECK_MIN_WIDTH])}
              >
                <Icon name="chevron-forward" size={20} color={tp.text} />
              </Pressable>
            ) : null}
          </View>

          {/* Inline mode: full-width 4-speed bar + balanced utility row */}
          {!isModal ? (
            <>
              <View style={[styles.speedBar, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }]}>
                {PLAYBACK_SPEEDS.map((s, idx) => {
                  const selected = speed === s;
                  return (
                    <Pressable
                      key={s}
                      accessibilityRole="button"
                      accessibilityLabel={`${s}×`}
                      accessibilityState={{ selected }}
                      onPress={() => selectSpeed(s)}
                      style={pressable([
                        styles.speedSegBtn,
                        idx > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: tp.border },
                        selected && { backgroundColor: tp.accentSoft },
                      ])}
                    >
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={[styles.monoStrong, { color: selected ? tp.accentStrong : tp.text }]}
                      >
                        {`${s}×`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.utilityBar}>
                {activeReps.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('vbt.loopActiveRep')}
                    accessibilityState={{ selected: effectiveLoopRep }}
                    onPress={() => setLoopRep((v) => !v)}
                    style={pressable([
                      styles.utilityBtn,
                      {
                        backgroundColor: effectiveLoopRep ? tp.accentSoft : tp.surfaceMuted,
                        borderColor: effectiveLoopRep ? tp.accent : tp.border,
                      },
                    ])}
                  >
                    <Icon name="repeat" size={18} color={effectiveLoopRep ? tp.accentStrong : tp.text} />
                  </Pressable>
                ) : null}
                {effectiveVideoUri ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={muted ? t('vbt.unmute') : t('vbt.mute')}
                    onPress={toggleMute}
                    style={pressable([styles.utilityBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                  >
                    <Icon name={muted ? 'volume-mute-outline' : 'volume-high-outline'} size={18} color={tp.text} />
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.showAdvanced')}
                  accessibilityState={{ selected: layersOpen }}
                  onPress={() => setLayersOpen((v) => !v)}
                  style={pressable([
                    styles.utilityBtn,
                    {
                      backgroundColor: layersOpen ? tp.accentSoft : tp.surfaceMuted,
                      borderColor: layersOpen ? tp.accent : tp.border,
                    },
                  ])}
                >
                  <Icon name="layers-outline" size={18} color={layersOpen ? tp.accentStrong : tp.text} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.expandPlayer')}
                  onPress={() => setFullscreen(true)}
                  style={pressable([styles.utilityBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                >
                  <Icon name="expand-outline" size={18} color={tp.text} />
                </Pressable>
              </View>
            </>
          ) : (
            /* Fullscreen compact single Tool Row (Speed cycle | Loop | Trim | Exclude #N), always labeled & wrapping cleanly */
            <View style={styles.toolRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('vbt.playbackSpeed', { speed })}
                onPress={cycleSpeed}
                style={pressable([
                  styles.toolBtn,
                  {
                    backgroundColor: speed !== 1 ? tp.accentSoft : tp.surface,
                    borderColor: speed !== 1 ? tp.accent : tp.border,
                  },
                ])}
              >
                <Icon name="speedometer-outline" size={16} color={speed !== 1 ? tp.accentStrong : tp.text} />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[styles.monoStrong, { color: speed !== 1 ? tp.accentStrong : tp.text }]}
                >
                  {`${speed}×`}
                </Text>
              </Pressable>

              {activeReps.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.loopActiveRep')}
                  accessibilityState={{ selected: effectiveLoopRep }}
                  onPress={() => setLoopRep((v) => !v)}
                  style={pressable([
                    styles.toolBtn,
                    {
                      backgroundColor: effectiveLoopRep ? tp.accentSoft : tp.surface,
                      borderColor: effectiveLoopRep ? tp.accent : tp.border,
                    },
                  ])}
                >
                  <Icon name="repeat" size={16} color={effectiveLoopRep ? tp.accentStrong : tp.text} />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.toolLabel, { color: effectiveLoopRep ? tp.accentStrong : tp.text }]}
                  >
                    {t('vbt.loopShort')}
                  </Text>
                </Pressable>
              ) : null}

              {onApplyTrim && frames.length >= 2 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.trimButton')}
                  accessibilityState={{ selected: modalTrimOpen }}
                  onPress={toggleModalTrim}
                  style={pressable([
                    styles.toolBtn,
                    {
                      backgroundColor: modalTrimOpen || isTrimActive ? tp.accentSoft : tp.surface,
                      borderColor: modalTrimOpen || isTrimActive ? tp.accent : tp.border,
                    },
                  ])}
                >
                  <Icon name="cut-outline" size={16} color={modalTrimOpen || isTrimActive ? tp.accentStrong : tp.text} />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.toolLabel, { color: modalTrimOpen || isTrimActive ? tp.accentStrong : tp.text }]}
                  >
                    {t('vbt.trimButton')}
                  </Text>
                </Pressable>
              ) : null}

              {onToggleExcludeRep && repAtPlayhead ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(repAtPlayhead.excluded ? 'vbt.restoreActiveRep' : 'vbt.excludeActiveRep', {
                    index: repAtPlayhead.repIndex,
                  })}
                  disabled={recomputing}
                  onPress={() => onToggleExcludeRep(repAtPlayhead.repIndex, !repAtPlayhead.excluded)}
                  style={pressable([
                    styles.toolBtn,
                    {
                      backgroundColor: repAtPlayhead.excluded ? tp.accent : tp.surface,
                      borderColor: repAtPlayhead.excluded ? tp.accent : tp.border,
                      opacity: recomputing ? 0.5 : 1,
                    },
                  ])}
                >
                  <Icon
                    name={repAtPlayhead.excluded ? 'refresh-outline' : 'eye-off-outline'}
                    size={16}
                    color={repAtPlayhead.excluded ? tp.accentText : tp.text}
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.toolLabel, { color: repAtPlayhead.excluded ? tp.accentText : tp.text }]}
                  >
                    {t(repAtPlayhead.excluded ? 'vbt.restoreActiveRep' : 'vbt.excludeActiveRep', {
                      index: repAtPlayhead.repIndex,
                    })}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )}

          {/* Collapsible Overlay Layers & Zoom Tray (strictly themed with tp so dark theater never flashes white!) */}
          {layersOpen ? (
            <Unfold style={[styles.layersTray, { backgroundColor: tp.surface, borderColor: tp.border }]}>
              {renderTogglePill(t('vbt.showSkeleton'), showSkeleton, () => setShowSkeleton((v) => !v), tp)}
              {renderTogglePill(t('vbt.showPath'), showPath, () => setShowPath((v) => !v), tp)}
              {renderTogglePill(t('vbt.showTarget'), showTarget, () => setShowTarget((v) => !v), tp)}
              {renderTogglePill(t('vbt.showAngles'), showAngles, () => setShowAngles((v) => !v), tp)}
              {renderTogglePill(t('vbt.showHud'), showHud, () => setShowHud((v) => !v), tp)}
              <View style={styles.zoomControlsRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.zoomOut')}
                  onPress={() => applyZoom(zoomDisplay - 0.5)}
                  style={pressable([styles.zoomIconBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                >
                  <Icon name="remove" size={18} color={tp.text} />
                </Pressable>
                <Text style={[styles.monoStrong, { color: tp.text }]}>{`${zoomDisplay.toFixed(1)}×`}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('vbt.zoomIn')}
                  onPress={() => applyZoom(zoomDisplay + 0.5)}
                  style={pressable([styles.zoomIconBtn, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                >
                  <Icon name="add" size={18} color={tp.text} />
                </Pressable>
                {zoomDisplay > 1.05 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('vbt.resetZoom')}
                    onPress={() => applyZoom(1)}
                    style={pressable([styles.layerPill, { backgroundColor: tp.surfaceMuted, borderColor: tp.border }])}
                  >
                    <Text style={[styles.layerPillText, { color: tp.text }]}>{t('vbt.resetZoom')}</Text>
                  </Pressable>
                ) : null}
              </View>
            </Unfold>
          ) : null}
        </View>
      </View>
    );
  };

  const dark = palettes.dark;

  return (
    <View
      style={styles.root}
      onLayout={(e) => setContainerW(Math.max(160, Math.floor(e.nativeEvent.layout.width)))}
    >
      {!expanded ? renderPlayerBody(false) : null}

      <Modal
        visible={expanded}
        statusBarTranslucent
        navigationBarTranslucent
        animationType={calm ? 'none' : 'fade'}
        onRequestClose={() => setFullscreen(false)}
      >
        {expanded ? <StatusBar style="light" /> : null}
        <GestureHandlerRootView
          style={[
            styles.modalRoot,
            {
              backgroundColor: dark.mediaBackdrop,
              paddingTop: modalTopInset,
              paddingBottom: modalBottomInset,
            },
          ]}
        >
          {/* Compact 48dp Top Utility Bar: Title + Audio + Layers + Close */}
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleCol}>
              <Text numberOfLines={1} style={[styles.modalTitle, { color: dark.onMedia }]}>
                {title || t('vbt.playbackTitle')}
              </Text>
              {activeReps.length > 0 ? (
                <Text style={[styles.monoMuted, { color: dark.textMuted }]}>
                  {t('vbt.repsSummaryShort', { count: activeReps.length })}
                </Text>
              ) : null}
            </View>
            <View style={styles.modalHeaderActions}>
              {effectiveVideoUri ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={muted ? t('vbt.unmute') : t('vbt.mute')}
                  onPress={toggleMute}
                  style={pressable([styles.headerIconBtn, { backgroundColor: dark.surface, borderColor: dark.border }])}
                >
                  <Icon name={muted ? 'volume-mute-outline' : 'volume-high-outline'} size={20} color={dark.text} />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('vbt.showAdvanced')}
                accessibilityState={{ selected: layersOpen }}
                onPress={() => {
                  setLayersOpen((v) => !v);
                  setModalTrimOpen(false);
                }}
                style={pressable([
                  styles.headerIconBtn,
                  {
                    backgroundColor: layersOpen ? dark.accentSoft : dark.surface,
                    borderColor: layersOpen ? dark.accent : dark.border,
                  },
                ])}
              >
                <Icon name="layers-outline" size={20} color={layersOpen ? dark.accentStrong : dark.text} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('vbt.collapsePlayer')}
                onPress={() => setFullscreen(false)}
                style={pressable([styles.headerIconBtn, { backgroundColor: dark.surface, borderColor: dark.border }])}
              >
                <Icon name="close" size={22} color={dark.onMedia} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.modalScrollContent}
          >
            {renderPlayerBody(true)}
          </ScrollView>

          {onToastHide ? (
            <Toast
              message={toastMessage}
              actionLabel={toastActionLabel}
              onAction={onToastAction}
              onHide={onToastHide}
            />
          ) : null}
        </GestureHandlerRootView>
      </Modal>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  root: { width: '100%' },
  container: { width: '100%', gap: spacing.md, alignItems: 'center' },
  modalBodyContainer: { flexGrow: 1, justifyContent: 'space-between', gap: spacing.sm },
  modalPadded: { paddingHorizontal: spacing.md },
  bannerRow: { width: '100%', flexDirection: 'row', flexWrap: 'wrap' },
  stage: { borderRadius: radii.control, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  modalStage: { borderRadius: 0, borderWidth: 0 },
  hudPill: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.sm,
    maxWidth: '76%',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  hudTopRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  phaseDot: { width: 8, height: 8, borderRadius: radii.small },
  zoomBadge: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  hudText: { fontFamily: fonts.mono, fontSize: 12, fontWeight: '700' },
  hudSubText: { fontFamily: fonts.mono, fontSize: 12 },
  console: { width: '100%', gap: spacing.sm, alignItems: 'center' },
  modalConsole: { paddingHorizontal: spacing.md },
  timelineSection: { gap: spacing.xs },
  timeReadoutRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timelineHitBox: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', position: 'relative' },
  timelineTrack: {
    borderRadius: radii.small,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  progressFill: { position: 'absolute', left: 0, top: 0, bottom: 0, opacity: 0.14 },
  trimMask: { position: 'absolute', top: 0, bottom: 0, opacity: 0.72 },
  trimBracket: { position: 'absolute', top: 0, bottom: 0, width: 3 },
  playheadNeedle: { position: 'absolute', top: 8, bottom: 8, width: 2 },
  playheadThumb: {
    position: 'absolute',
    width: 12,
    height: 16,
    borderRadius: radii.small,
    borderWidth: 2,
  },
  repStrip: { width: '100%' },
  repStripContent: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  repPill: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  repPillDot: { width: 8, height: 8, borderRadius: radii.small },
  strikethrough: { textDecorationLine: 'line-through' },
  quickTrimBar: {
    width: '100%',
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.sm,
  },
  quickTrimHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  quickTrimActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  trimNote: { fontFamily: fonts.medium, fontSize: 13 },
  busy: { opacity: 0.5 },
  trimChipBtn: {
    flexGrow: 1,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  transportDeck: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    padding: spacing.xs,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  deckBtn: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    flex: 1.35,
    minWidth: 56,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedBar: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
  },
  speedSegBtn: {
    flexGrow: 1,
    flexBasis: 64,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  utilityBar: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  utilityBtn: {
    flexGrow: 1,
    flexBasis: 64,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  toolBtn: {
    flexGrow: 1,
    flexBasis: 76,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  toolLabel: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 12 },
  layersTray: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  layerPill: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  layerPillText: { fontFamily: fonts.semibold, fontSize: 13 },
  zoomControlsRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  zoomIconBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monoStrong: { fontFamily: fonts.mono, fontSize: 12, fontWeight: '700' },
  monoMuted: { fontFamily: fonts.mono, fontSize: 12 },
  modalRoot: { flex: 1, gap: spacing.sm },
  modalScrollContent: { flexGrow: 1, justifyContent: 'space-between' },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  modalTitleCol: { flex: 1, minWidth: 0, gap: spacing.xs },
  modalTitle: { fontFamily: fonts.display, fontSize: 21, lineHeight: 26 },
  modalHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerIconBtn: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
