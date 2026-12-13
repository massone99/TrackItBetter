import { Canvas, Circle, Group, Image as SkiaImage, Line, Rect, useImage, vec } from '@shopify/react-native-skia';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import type { CalibrationPoint } from '../../../domain/vbt';
import { ActionButton, IconButton, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

const HANDLE_TOUCH_RADIUS = 48;
const LOUPE_RADIUS = 52;
const LOUPE_ZOOM = 3.0;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/**
 * Interactive Skia canvas over a video preview frame for dragging two calibration endpoints
 * (known reference distance or weight-plate diameter) or placing an equipment/marker tracking ROI.
 * Supports pinch-to-zoom (1x..4x), 3x magnified crosshair loupe, adjustable ROI radius, and live span/alignment readout.
 */
export function CalibrationCanvas({
  uri,
  imageWidth,
  imageHeight,
  maxWidth,
  maxHeight = 380,
  mode,
  p1,
  p2,
  seed,
  seedRadiusNorm = 0.045,
  onChangePoints,
  onChangeSeed,
}: {
  uri: string;
  imageWidth: number;
  imageHeight: number;
  maxWidth: number;
  maxHeight?: number;
  mode: 'line' | 'plate' | 'seed';
  p1: CalibrationPoint;
  p2: CalibrationPoint;
  seed?: CalibrationPoint | null;
  seedRadiusNorm?: number;
  onChangePoints?: (p1: CalibrationPoint, p2: CalibrationPoint) => void;
  onChangeSeed?: (seed: CalibrationPoint) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const image = useImage(uri);
  const scale = Math.min(maxWidth / Math.max(1, imageWidth), maxHeight / Math.max(1, imageHeight));
  const width = Math.max(120, Math.round(imageWidth * scale));
  const height = Math.max(120, Math.round(imageHeight * scale));

  const [dragging, setDragging] = useState<'p1' | 'p2' | 'seed' | null>(null);
  const draggingSv = useSharedValue<'p1' | 'p2' | 'seed' | null>(null);

  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const zoomStartSv = useSharedValue(1);
  const panStartXSv = useSharedValue(0);
  const panStartYSv = useSharedValue(0);

  const clampPan = (nx: number, ny: number, z: number) => {
    const minX = width - width * z;
    const minY = height - height * z;
    return {
      x: Math.max(minX, Math.min(0, nx)),
      y: Math.max(minY, Math.min(0, ny)),
    };
  };

  const viewToNorm = (vx: number, vy: number): CalibrationPoint => {
    const imgX = (vx - panOffset.x) / zoom;
    const imgY = (vy - panOffset.y) / zoom;
    return {
      xNorm: Math.max(0.01, Math.min(0.99, imgX / width)),
      yNorm: Math.max(0.01, Math.min(0.99, imgY / height)),
    };
  };

  const normToView = (pt: CalibrationPoint) => ({
    x: pt.xNorm * width * zoom + panOffset.x,
    y: pt.yNorm * height * zoom + panOffset.y,
  });

  const applyZoomStep = (nextZoom: number) => {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 2) / 2));
    if (clamped <= 1) {
      setZoom(1);
      setPanOffset({ x: 0, y: 0 });
      return;
    }
    // Zoom around viewport center.
    const cx = width / 2;
    const cy = height / 2;
    const ratio = clamped / zoom;
    const nx = cx - (cx - panOffset.x) * ratio;
    const ny = cy - (cy - panOffset.y) * ratio;
    setZoom(clamped);
    setPanOffset(clampPan(nx, ny, clamped));
  };

  const pan = Gesture.Pan()
    .maxPointers(1)
    .minDistance(0)
    .runOnJS(true)
    .onStart((event) => {
      if (mode === 'seed') {
        draggingSv.value = 'seed';
        setDragging('seed');
        onChangeSeed?.(viewToNorm(event.x, event.y));
        return;
      }
      const v1 = normToView(p1);
      const v2 = normToView(p2);
      const d1 = Math.hypot(v1.x - event.x, v1.y - event.y);
      const d2 = Math.hypot(v2.x - event.x, v2.y - event.y);
      const chosen: 'p1' | 'p2' = d1 <= d2 ? 'p1' : 'p2';
      if (Math.min(d1, d2) <= HANDLE_TOUCH_RADIUS * 1.5 || zoom === 1) {
        draggingSv.value = chosen;
        setDragging(chosen);
      } else {
        draggingSv.value = chosen;
        setDragging(chosen);
      }
    })
    .onUpdate((event) => {
      const target = draggingSv.value;
      if (!target) return;
      const pt = viewToNorm(event.x, event.y);
      if (target === 'seed') {
        onChangeSeed?.(pt);
      } else if (target === 'p1') {
        onChangePoints?.(pt, p2);
      } else {
        onChangePoints?.(p1, pt);
      }
    })
    .onFinalize(() => {
      draggingSv.value = null;
      setDragging(null);
    });

  const twoFingerPan = Gesture.Pan()
    .minPointers(2)
    .runOnJS(true)
    .onStart(() => {
      panStartXSv.value = panOffset.x;
      panStartYSv.value = panOffset.y;
    })
    .onUpdate((event) => {
      if (zoom <= 1) return;
      setPanOffset(clampPan(panStartXSv.value + event.translationX, panStartYSv.value + event.translationY, zoom));
    });

  const pinchGesture = Gesture.Pinch
    ? Gesture.Pinch()
        .runOnJS(true)
        .onStart(() => {
          zoomStartSv.value = zoom;
          panStartXSv.value = panOffset.x;
          panStartYSv.value = panOffset.y;
        })
        .onUpdate((event) => {
          const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomStartSv.value * event.scale));
          const ratio = nextZoom / zoomStartSv.value;
          const nx = event.focalX - (event.focalX - panStartXSv.value) * ratio;
          const ny = event.focalY - (event.focalY - panStartYSv.value) * ratio;
          setZoom(nextZoom);
          setPanOffset(clampPan(nx, ny, nextZoom));
        })
    : null;

  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((event) => {
      if (mode === 'seed') {
        onChangeSeed?.(viewToNorm(event.x, event.y));
      }
    });

  const multiTouch = pinchGesture ? Gesture.Simultaneous(pinchGesture, twoFingerPan) : twoFingerPan;
  const gesture = Gesture.Race(multiTouch, pan, tap);

  const v1 = normToView(p1);
  const v2 = normToView(p2);
  const cx = (v1.x + v2.x) / 2;
  const cy = (v1.y + v2.y) / 2;
  const plateRadius = Math.max(8, Math.hypot(v2.x - v1.x, v2.y - v1.y) / 2);

  const vSeed = seed ? normToView(seed) : null;
  const roiRadiusView = Math.max(10, seedRadiusNorm * Math.min(width, height) * zoom);

  // Pixel span in original frame resolution and angle from horizontal/vertical.
  const dxFrame = (p2.xNorm - p1.xNorm) * imageWidth;
  const dyFrame = (p2.yNorm - p1.yNorm) * imageHeight;
  const spanPx = Math.round(Math.hypot(dxFrame, dyFrame));
  const rawAngleDeg = Math.abs((Math.atan2(dyFrame, dxFrame) * 180) / Math.PI);
  const offHoriz = Math.min(rawAngleDeg, Math.abs(180 - rawAngleDeg));
  const offVert = Math.abs(90 - rawAngleDeg);
  const alignedLabel = offHoriz <= 2.5 ? 'H' : offVert <= 2.5 ? 'V' : null;

  const activeNorm =
    dragging === 'p1' ? p1 : dragging === 'p2' ? p2 : dragging === 'seed' && seed ? seed : null;
  const activeView = activeNorm ? normToView(activeNorm) : null;
  const loupeCx = activeView ? Math.max(LOUPE_RADIUS + 8, Math.min(width - LOUPE_RADIUS - 8, activeView.x)) : 0;
  const loupeCy = activeView
    ? activeView.y > LOUPE_RADIUS * 2 + 24
      ? activeView.y - LOUPE_RADIUS - 28
      : activeView.y + LOUPE_RADIUS + 28
    : 0;
  const effectiveLoupeZoom = Math.max(LOUPE_ZOOM, zoom * 2);

  return (
    <View style={styles.outer}>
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

            {mode === 'plate' ? (
              <Circle cx={cx} cy={cy} r={plateRadius} color={palette.record} style="stroke" strokeWidth={2.5} />
            ) : null}

            {mode !== 'seed' ? (
              <>
                <Line
                  p1={vec(v1.x, v1.y)}
                  p2={vec(v2.x, v2.y)}
                  color={alignedLabel ? palette.success : palette.accent}
                  strokeWidth={3}
                />
                <Circle cx={v1.x} cy={v1.y} r={dragging === 'p1' ? 14 : 10} color={palette.accentStrong} />
                <Circle cx={v1.x} cy={v1.y} r={4} color={palette.accentText} />
                <Circle cx={v2.x} cy={v2.y} r={dragging === 'p2' ? 14 : 10} color={palette.record} />
                <Circle cx={v2.x} cy={v2.y} r={4} color={palette.accentText} />
              </>
            ) : null}

            {mode === 'seed' && vSeed ? (
              <>
                <Circle cx={vSeed.x} cy={vSeed.y} r={roiRadiusView} color={palette.success} style="stroke" strokeWidth={2.5} />
                <Line p1={vec(vSeed.x - 10, vSeed.y)} p2={vec(vSeed.x + 10, vSeed.y)} color={palette.success} strokeWidth={2} />
                <Line p1={vec(vSeed.x, vSeed.y - 10)} p2={vec(vSeed.x, vSeed.y + 10)} color={palette.success} strokeWidth={2} />
              </>
            ) : null}

            {activeNorm && image ? (
              <Group>
                <Rect
                  x={loupeCx - LOUPE_RADIUS}
                  y={loupeCy - LOUPE_RADIUS}
                  width={LOUPE_RADIUS * 2}
                  height={LOUPE_RADIUS * 2}
                  color={palette.mediaBackdrop}
                />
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
                    x={loupeCx - activeNorm.xNorm * width * effectiveLoupeZoom}
                    y={loupeCy - activeNorm.yNorm * height * effectiveLoupeZoom}
                    width={width * effectiveLoupeZoom}
                    height={height * effectiveLoupeZoom}
                    fit="fill"
                  />
                </Group>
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

        <View style={[styles.readout, { backgroundColor: palette.surface, borderColor: palette.border }]} pointerEvents="none">
          <Text style={[styles.readoutText, { color: palette.text }]}>
            {mode !== 'seed'
              ? `${spanPx} px${alignedLabel ? ` · ${alignedLabel}` : ''}`
              : seed
                ? `${Math.round(seed.xNorm * 100)}%, ${Math.round(seed.yNorm * 100)}%`
                : t('vbt.tapToPlaceTarget')}
          </Text>
        </View>
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  outer: { gap: 8, alignItems: 'center' },
  zoomBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  zoomReadout: {
    fontFamily: fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    minWidth: 38,
    textAlign: 'center',
  },
  wrap: {
    alignSelf: 'center',
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
  },
  readout: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  readoutText: {
    fontFamily: fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
});
