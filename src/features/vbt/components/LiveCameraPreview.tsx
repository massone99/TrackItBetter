import { Canvas, Circle, Line, vec } from '@shopify/react-native-skia';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { VbtLiveCameraNativeView, type VbtLiveFrameEvent } from '../../../../modules/vbt-vision/src';
import { MP, type CalibrationPoint, type NormalizedLandmark } from '../../../domain/vbt';
import { Body, Text } from '../../../shared/components/ui';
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

export interface LiveCameraPreviewProps {
  active: boolean;
  modelUri: string | null;
  facingFront?: boolean;
  frameWidth?: number;
  frameHeight?: number;
  onFrame: (frame: VbtLiveFrameEvent) => void;
  onError?: (message: string) => void;
  unavailableLabel: string;
  landmarks?: readonly NormalizedLandmark[];
  trackedPointNorm?: { x: number; y: number } | null;
  referenceTopNormY?: number | null;
  statusLabel?: string | null;
  statusReady?: boolean;
  phaseLabel?: string | null;
  gestureHint?: string | null;
  gestureActiveLabel?: string | null;
  gestureProgress?: number;
  countdownSec?: number | null;
  showSideGuide?: boolean;
  calibOverlayMode?: 'none' | 'line' | 'plate';
  p1?: CalibrationPoint;
  p2?: CalibrationPoint;
  onChangePoints?: (p1: CalibrationPoint, p2: CalibrationPoint) => void;
}

export function LiveCameraPreview({
  active,
  modelUri,
  facingFront = false,
  frameWidth = 720,
  frameHeight = 1280,
  onFrame,
  onError,
  unavailableLabel,
  landmarks = [],
  trackedPointNorm = null,
  referenceTopNormY = null,
  statusLabel = null,
  statusReady = false,
  phaseLabel = null,
  gestureHint = null,
  gestureActiveLabel = null,
  gestureProgress = 0,
  countdownSec = null,
  showSideGuide = false,
  calibOverlayMode = 'none',
  p1,
  p2,
  onChangePoints,
}: LiveCameraPreviewProps) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const [size, setSize] = useState({ width: 300, height: 380 });
  const [dragging, setDragging] = useState<'p1' | 'p2' | null>(null);
  const draggingSv = useSharedValue<'p1' | 'p2' | null>(null);

  if (!VbtLiveCameraNativeView) {
    return (
      <View style={[styles.box, { backgroundColor: palette.mediaBackdrop, borderColor: palette.border }]}>
        <Body>{unavailableLabel}</Body>
      </View>
    );
  }

  // Project normalized frame coordinates [0..1] through the exact FILL_CENTER crop
  // used by CameraX PreviewView so skeleton & calibration overlays align 1:1 with video.
  const srcW = Math.max(1, frameWidth);
  const srcH = Math.max(1, frameHeight);
  const fillScale = Math.max(size.width / srcW, size.height / srcH);
  const drawnW = srcW * fillScale;
  const drawnH = srcH * fillScale;
  const offsetX = (size.width - drawnW) / 2;
  const offsetY = (size.height - drawnH) / 2;
  const toViewX = (nx: number) => offsetX + nx * drawnW;
  const toViewY = (ny: number) => offsetY + ny * drawnH;

  const clampNorm = (x: number, y: number): CalibrationPoint => ({
    xNorm: Math.max(0.03, Math.min(0.97, (x - offsetX) / Math.max(1, drawnW))),
    yNorm: Math.max(0.03, Math.min(0.97, (y - offsetY) / Math.max(1, drawnH))),
  });

  const showCalib = calibOverlayMode !== 'none' && Boolean(p1 && p2);

  const pan = Gesture.Pan()
    .enabled(showCalib)
    .minDistance(0)
    .runOnJS(true)
    .onStart((event) => {
      if (!p1 || !p2) return;
      const d1 = Math.hypot(toViewX(p1.xNorm) - event.x, toViewY(p1.yNorm) - event.y);
      const d2 = Math.hypot(toViewX(p2.xNorm) - event.x, toViewY(p2.yNorm) - event.y);
      const chosen: 'p1' | 'p2' = d1 <= d2 ? 'p1' : 'p2';
      draggingSv.value = chosen;
      setDragging(chosen);
    })
    .onUpdate((event) => {
      if (!p1 || !p2) return;
      const target = draggingSv.value;
      if (!target) return;
      const pt = clampNorm(event.x, event.y);
      if (target === 'p1') onChangePoints?.(pt, p2);
      else onChangePoints?.(p1, pt);
    })
    .onFinalize(() => {
      draggingSv.value = null;
      setDragging(null);
    });

  const x1 = toViewX(p1?.xNorm ?? 0.25);
  const y1 = toViewY(p1?.yNorm ?? 0.3);
  const x2 = toViewX(p2?.xNorm ?? 0.75);
  const y2 = toViewY(p2?.yNorm ?? 0.3);
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const radius = Math.max(8, Math.hypot(x2 - x1, y2 - y1) / 2);

  return (
    <View
      style={[styles.box, { backgroundColor: palette.mediaBackdrop, borderColor: palette.border }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 40 && height > 40) setSize({ width, height });
      }}
    >
      <VbtLiveCameraNativeView
        style={StyleSheet.absoluteFill}
        active={active}
        modelUri={modelUri}
        facingFront={facingFront}
        onLiveFrame={(e) => onFrame(e.nativeEvent)}
        onLiveError={(e) => onError?.(e.nativeEvent.message)}
      />

      <GestureDetector gesture={pan}>
        <View style={StyleSheet.absoluteFill} pointerEvents={showCalib ? 'auto' : 'none'}>
          <Canvas style={[StyleSheet.absoluteFill, styles.transparentCanvas]}>
            {showSideGuide ? (
              <>
                <Line
                  p1={vec(size.width * 0.5, size.height * 0.1)}
                  p2={vec(size.width * 0.5, size.height * 0.9)}
                  color={statusReady ? palette.success : palette.accent}
                  strokeWidth={1.5}
                />
                <Line
                  p1={vec(size.width * 0.36, size.height * 0.16)}
                  p2={vec(size.width * 0.64, size.height * 0.16)}
                  color={statusReady ? palette.success : palette.textMuted}
                  strokeWidth={1.5}
                />
                <Line
                  p1={vec(size.width * 0.36, size.height * 0.84)}
                  p2={vec(size.width * 0.64, size.height * 0.84)}
                  color={statusReady ? palette.success : palette.textMuted}
                  strokeWidth={1.5}
                />
              </>
            ) : null}

            {referenceTopNormY !== null ? (
              <Line
                p1={vec(0, toViewY(referenceTopNormY))}
                p2={vec(size.width, toViewY(referenceTopNormY))}
                color={palette.success}
                strokeWidth={2}
              />
            ) : null}

            {landmarks.length >= 29
              ? SKELETON_EDGES.map(([a, b]) => {
                  const la = landmarks[a];
                  const lb = landmarks[b];
                  if (!la || !lb || la.visibility < 0.3 || lb.visibility < 0.3) return null;
                  return (
                    <Line
                      key={`${a}-${b}`}
                      p1={vec(toViewX(la.x), toViewY(la.y))}
                      p2={vec(toViewX(lb.x), toViewY(lb.y))}
                      color={palette.accent}
                      strokeWidth={2.5}
                    />
                  );
                })
              : null}

            {trackedPointNorm ? (
              <>
                <Circle
                  cx={toViewX(trackedPointNorm.x)}
                  cy={toViewY(trackedPointNorm.y)}
                  r={10}
                  color={palette.record}
                  style="stroke"
                  strokeWidth={2.5}
                />
                <Circle
                  cx={toViewX(trackedPointNorm.x)}
                  cy={toViewY(trackedPointNorm.y)}
                  r={4}
                  color={palette.record}
                />
              </>
            ) : null}

            {showCalib ? (
              <>
                {calibOverlayMode === 'plate' ? (
                  <Circle cx={cx} cy={cy} r={radius} color={palette.record} style="stroke" strokeWidth={2.5} />
                ) : null}
                <Line p1={vec(x1, y1)} p2={vec(x2, y2)} color={palette.accent} strokeWidth={3} />
                <Circle cx={x1} cy={y1} r={dragging === 'p1' ? 14 : 10} color={palette.accentStrong} />
                <Circle cx={x1} cy={y1} r={4} color={palette.accentText} />
                <Circle cx={x2} cy={y2} r={dragging === 'p2' ? 14 : 10} color={palette.record} />
                <Circle cx={x2} cy={y2} r={4} color={palette.accentText} />
              </>
            ) : null}
          </Canvas>
        </View>
      </GestureDetector>

      {statusLabel || phaseLabel ? (
        <View style={styles.hudTop} pointerEvents="none">
          {statusLabel ? (
            <View style={[styles.badge, { backgroundColor: statusReady ? palette.success : palette.surfaceMuted, borderColor: palette.border }]}>
              <Text style={[styles.badgeText, { color: statusReady ? palette.successText : palette.text }]}>
                {statusLabel}
              </Text>
            </View>
          ) : null}
          {phaseLabel ? (
            <View style={[styles.badge, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Text style={[styles.badgeText, { color: palette.text }]}>{phaseLabel}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {countdownSec !== null && countdownSec > 0 ? (
        <View style={[styles.countdownBadge, { backgroundColor: palette.mediaScrim, borderColor: palette.accent }]} pointerEvents="none">
          <Text style={[styles.countdownText, { color: palette.onMedia }]}>{countdownSec}</Text>
        </View>
      ) : null}

      {gestureActiveLabel || gestureHint ? (
        <View style={styles.hudBottom} pointerEvents="none">
          {gestureActiveLabel && gestureProgress > 0 ? (
            <View style={[styles.gestureCard, { backgroundColor: palette.surface, borderColor: palette.accent }]}>
              <Text style={[styles.badgeText, { color: palette.accentStrong }]}>{gestureActiveLabel}</Text>
              <View style={[styles.gestureTrack, { backgroundColor: palette.surfaceMuted }]}>
                <View
                  style={[
                    styles.gestureFill,
                    {
                      width: `${Math.min(100, Math.max(4, Math.round(gestureProgress * 100)))}%`,
                      backgroundColor: palette.accent,
                    },
                  ]}
                />
              </View>
            </View>
          ) : gestureHint ? (
            <View style={[styles.badge, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Text style={[styles.badgeText, { color: palette.textMuted }]}>{gestureHint}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  box: {
    width: '100%',
    minHeight: 340,
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudTop: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  badgeText: {
    fontFamily: fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
  transparentCanvas: {
    backgroundColor: 'transparent',
  },
  hudBottom: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    alignItems: 'center',
  },
  gestureCard: {
    width: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: 6,
  },
  gestureTrack: {
    width: '100%',
    height: 6,
    borderRadius: radii.control,
    overflow: 'hidden',
  },
  gestureFill: {
    height: '100%',
  },
  countdownBadge: {
    position: 'absolute',
    minWidth: 88,
    minHeight: 88,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radii.control,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownText: {
    fontFamily: fonts.display,
    fontSize: 48,
    fontVariant: ['tabular-nums'],
  },
});
