import { Canvas, Circle, Group, Image as SkiaImage, Line, Rect, useImage, vec } from '@shopify/react-native-skia';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import {
  MP,
  createPinpointAnatomicalTarget,
  formatTrackedPointLabel,
  parseSegmentAnchor,
  resolveTrackedPointOnFrame,
  type TrackedPointSource,
  type VbtArchetype,
  type VbtRawFrame,
} from '../../../domain/vbt';
import { ActionButton, Body, Chip, IconButton, Tag, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { radii } from '../../../shared/theme/tokens';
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

const LOUPE_RADIUS = 52;
const LOUPE_ZOOM = 3.0;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/**
 * High-precision pinch-zoom + 3x loupe canvas for selecting an exact anatomical target
 * (either snapping to a joint or locking a custom segment-anchored point anywhere on the body)
 * over a decoded video frame + detected MediaPipe landmarks.
 */
export function PinpointTargetCanvas({
  frameImageUri,
  frame,
  archetype,
  value,
  onChange,
  maxWidth,
  maxHeight = 380,
}: {
  frameImageUri: string | null;
  frame: VbtRawFrame;
  archetype: VbtArchetype;
  value: TrackedPointSource;
  onChange: (next: TrackedPointSource) => void;
  maxWidth: number;
  maxHeight?: number;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const image = useImage(frameImageUri ?? undefined);

  const scale = Math.min(maxWidth / Math.max(1, frame.width), maxHeight / Math.max(1, frame.height));
  const width = Math.max(140, Math.round(frame.width * scale));
  const height = Math.max(140, Math.round(frame.height * scale));

  const [snapToJoint, setSnapToJoint] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [activeTouch, setActiveTouch] = useState<{ xNorm: number; yNorm: number } | null>(null);
  const zoomStartSv = useSharedValue(1);
  const panStartXSv = useSharedValue(0);
  const panStartYSv = useSharedValue(0);

  const clampPan = (nx: number, ny: number, z: number) => {
    const minX = width - width * z;
    const minY = height - height * z;
    return { x: Math.max(minX, Math.min(0, nx)), y: Math.max(minY, Math.min(0, ny)) };
  };

  const viewToNorm = (vx: number, vy: number) => ({
    xNorm: Math.max(0.01, Math.min(0.99, (vx - panOffset.x) / (width * zoom))),
    yNorm: Math.max(0.01, Math.min(0.99, (vy - panOffset.y) / (height * zoom))),
  });

  const normToView = (xNorm: number, yNorm: number) => ({
    x: xNorm * width * zoom + panOffset.x,
    y: yNorm * height * zoom + panOffset.y,
  });

  const applyZoomStep = (nextZoom: number) => {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 2) / 2));
    if (clamped <= 1) {
      setZoom(1);
      setPanOffset({ x: 0, y: 0 });
      return;
    }
    const cx = width / 2;
    const cy = height / 2;
    const ratio = clamped / zoom;
    setZoom(clamped);
    setPanOffset(clampPan(cx - (cx - panOffset.x) * ratio, cy - (cy - panOffset.y) * ratio, clamped));
  };

  const commitPoint = (xNorm: number, yNorm: number) => {
    const picked = createPinpointAnatomicalTarget(
      xNorm,
      yNorm,
      frame.landmarks,
      frame.width,
      frame.height,
      { snapToJoint },
    );
    if (picked) onChange(picked);
  };

  const pan = Gesture.Pan()
    .maxPointers(1)
    .minDistance(0)
    .runOnJS(true)
    .onStart((e) => {
      const pt = viewToNorm(e.x, e.y);
      setActiveTouch(pt);
      commitPoint(pt.xNorm, pt.yNorm);
    })
    .onUpdate((e) => {
      const pt = viewToNorm(e.x, e.y);
      setActiveTouch(pt);
      commitPoint(pt.xNorm, pt.yNorm);
    })
    .onFinalize(() => {
      setActiveTouch(null);
    });

  const twoFingerPan = Gesture.Pan()
    .minPointers(2)
    .runOnJS(true)
    .onStart(() => {
      panStartXSv.value = panOffset.x;
      panStartYSv.value = panOffset.y;
    })
    .onUpdate((e) => {
      if (zoom <= 1) return;
      setPanOffset(clampPan(panStartXSv.value + e.translationX, panStartYSv.value + e.translationY, zoom));
    });

  const pinchGesture = Gesture.Pinch
    ? Gesture.Pinch()
        .runOnJS(true)
        .onStart(() => {
          zoomStartSv.value = zoom;
          panStartXSv.value = panOffset.x;
          panStartYSv.value = panOffset.y;
        })
        .onUpdate((e) => {
          const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomStartSv.value * e.scale));
          const ratio = nextZoom / zoomStartSv.value;
          setZoom(nextZoom);
          setPanOffset(
            clampPan(
              e.focalX - (e.focalX - panStartXSv.value) * ratio,
              e.focalY - (e.focalY - panStartYSv.value) * ratio,
              nextZoom,
            ),
          );
        })
    : null;

  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => {
      const pt = viewToNorm(e.x, e.y);
      commitPoint(pt.xNorm, pt.yNorm);
    });

  const multiTouch = pinchGesture ? Gesture.Simultaneous(pinchGesture, twoFingerPan) : twoFingerPan;
  const gesture = Gesture.Race(multiTouch, pan, tap);

  const resolved = resolveTrackedPointOnFrame(frame, value, 'anatomical', archetype);
  const seg = parseSegmentAnchor(value);
  const targetView = resolved.point ? normToView(resolved.point.x, resolved.point.y) : null;

  const loupeNorm = activeTouch;
  const loupeView = loupeNorm ? normToView(loupeNorm.xNorm, loupeNorm.yNorm) : null;
  const loupeCx = loupeView ? Math.max(LOUPE_RADIUS + 8, Math.min(width - LOUPE_RADIUS - 8, loupeView.x)) : 0;
  const loupeCy = loupeView
    ? loupeView.y > LOUPE_RADIUS * 2 + 24
      ? loupeView.y - LOUPE_RADIUS - 28
      : loupeView.y + LOUPE_RADIUS + 28
    : 0;
  const effectiveLoupeZoom = Math.max(LOUPE_ZOOM, zoom * 2);

  return (
    <View style={styles.root}>
      <View style={styles.topRow}>
        <Chip
          label={t('vbt.pinpointExactMode')}
          selected={!snapToJoint}
          onPress={() => setSnapToJoint(false)}
        />
        <Chip
          label={t('vbt.pinpointJointMode')}
          selected={snapToJoint}
          onPress={() => setSnapToJoint(true)}
        />
      </View>

      <View style={styles.zoomBar}>
        <IconButton icon="remove" label={t('vbt.zoomOut')} onPress={() => applyZoomStep(zoom - 0.5)} />
        <Text style={[styles.zoomReadout, { color: palette.textMuted }]}>{`${zoom.toFixed(1)}×`}</Text>
        <IconButton icon="add" label={t('vbt.zoomIn')} onPress={() => applyZoomStep(zoom + 0.5)} />
        {zoom > 1 ? (
          <ActionButton compact secondary label={t('vbt.resetZoom')} onPress={() => applyZoomStep(1)} />
        ) : null}
      </View>

      <View style={[styles.wrap, { width, height, borderColor: palette.border, backgroundColor: palette.mediaBackdrop }]}>
        <GestureDetector gesture={gesture}>
          <Canvas style={{ width, height }}>
            {image ? (
              <SkiaImage
                image={image}
                x={panOffset.x}
                y={panOffset.y}
                width={width * zoom}
                height={height * zoom}
                fit="fill"
              />
            ) : null}

            {/* Skeleton edges */}
            {frame.landmarks.length >= 29
              ? SKELETON_EDGES.map(([aIdx, bIdx]) => {
                  const a = frame.landmarks[aIdx];
                  const b = frame.landmarks[bIdx];
                  if (!a || !b || a.visibility < 0.3 || b.visibility < 0.3) return null;
                  const pa = normToView(a.x, a.y);
                  const pb = normToView(b.x, b.y);
                  const isAnchorSeg =
                    seg !== null &&
                    ((seg.anchorA === aIdx && seg.anchorB === bIdx) || (seg.anchorA === bIdx && seg.anchorB === aIdx));
                  return (
                    <Line
                      key={`${aIdx}-${bIdx}`}
                      p1={vec(pa.x, pa.y)}
                      p2={vec(pb.x, pb.y)}
                      color={isAnchorSeg ? palette.success : palette.accent}
                      strokeWidth={isAnchorSeg ? 3.5 : 2}
                    />
                  );
                })
              : null}

            {/* Visible joints */}
            {frame.landmarks.length >= 29
              ? [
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
                ].map((idx) => {
                  const lm = frame.landmarks[idx];
                  if (!lm || lm.visibility < 0.3) return null;
                  const pt = normToView(lm.x, lm.y);
                  return (
                    <Circle
                      key={idx}
                      cx={pt.x}
                      cy={pt.y}
                      r={4.5}
                      color={lm.visibility >= 0.45 ? palette.accentText : palette.warning}
                    />
                  );
                })
              : null}

            {/* Resolved pinpoint target crosshair */}
            {targetView ? (
              <>
                <Circle cx={targetView.x} cy={targetView.y} r={14} color={palette.success} style="stroke" strokeWidth={2.5} />
                <Line p1={vec(targetView.x - 10, targetView.y)} p2={vec(targetView.x + 10, targetView.y)} color={palette.success} strokeWidth={2} />
                <Line p1={vec(targetView.x, targetView.y - 10)} p2={vec(targetView.x, targetView.y + 10)} color={palette.success} strokeWidth={2} />
              </>
            ) : null}

            {/* Magnified 3x loupe while dragging */}
            {loupeNorm ? (
              <Group>
                <Rect
                  x={loupeCx - LOUPE_RADIUS}
                  y={loupeCy - LOUPE_RADIUS}
                  width={LOUPE_RADIUS * 2}
                  height={LOUPE_RADIUS * 2}
                  color={palette.mediaBackdrop}
                />
                {image ? (
                  <Group
                    clip={{
                      x: loupeCx - LOUPE_RADIUS,
                      y: loupeCy - LOUPE_RADIUS,
                      width: LOUPE_RADIUS * 2,
                      height: LOUPE_RADIUS * 2,
                    }}
                  >
                    <SkiaImage
                      image={image}
                      x={loupeCx - loupeNorm.xNorm * width * effectiveLoupeZoom}
                      y={loupeCy - loupeNorm.yNorm * height * effectiveLoupeZoom}
                      width={width * effectiveLoupeZoom}
                      height={height * effectiveLoupeZoom}
                      fit="fill"
                    />
                  </Group>
                ) : null}
                <Rect
                  x={loupeCx - LOUPE_RADIUS}
                  y={loupeCy - LOUPE_RADIUS}
                  width={LOUPE_RADIUS * 2}
                  height={LOUPE_RADIUS * 2}
                  color={palette.accent}
                  style="stroke"
                  strokeWidth={2}
                />
                <Line p1={vec(loupeCx - 12, loupeCy)} p2={vec(loupeCx + 12, loupeCy)} color={palette.record} strokeWidth={1.5} />
                <Line p1={vec(loupeCx, loupeCy - 12)} p2={vec(loupeCx, loupeCy + 12)} color={palette.record} strokeWidth={1.5} />
              </Group>
            ) : null}
          </Canvas>
        </GestureDetector>
      </View>

      <View style={styles.footerInfo}>
        <Tag color={palette.success}>{formatTrackedPointLabel(value, t)}</Tag>
        <Body>{t('vbt.pinpointInstructions')}</Body>
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  root: { gap: 10, alignItems: 'center' },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  zoomBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  zoomReadout: { fontFamily: fonts.mono, fontSize: 12, fontWeight: '700', minWidth: 38, textAlign: 'center' },
  wrap: {
    alignSelf: 'center',
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
  },
  footerInfo: { width: '100%', gap: 6 },
});
