import { Canvas, Circle, Group, Image as SkiaImage, Line, Rect, useImage, vec } from '@shopify/react-native-skia';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { CalibrationPoint } from '../../../domain/vbt';
import { Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { radii } from '../../../shared/theme/tokens';

const HANDLE_TOUCH_RADIUS = 44;
const LOUPE_RADIUS = 44;
const LOUPE_ZOOM = 2.2;

/**
 * Interactive Skia canvas over a video preview frame for dragging two calibration endpoints
 * (known reference distance or weight-plate diameter) or tapping an equipment tracking seed.
 * Includes a magnified loupe while dragging and live pixel-span / alignment feedback.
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
  onChangePoints?: (p1: CalibrationPoint, p2: CalibrationPoint) => void;
  onChangeSeed?: (seed: CalibrationPoint) => void;
}) {
  const { palette } = useTheme();
  const image = useImage(uri);
  const scale = Math.min(maxWidth / Math.max(1, imageWidth), maxHeight / Math.max(1, imageHeight));
  const width = Math.max(120, Math.round(imageWidth * scale));
  const height = Math.max(120, Math.round(imageHeight * scale));
  const [dragging, setDragging] = useState<'p1' | 'p2' | 'seed' | null>(null);

  const clampNorm = (x: number, y: number): CalibrationPoint => ({
    xNorm: Math.max(0.02, Math.min(0.98, x / width)),
    yNorm: Math.max(0.02, Math.min(0.98, y / height)),
  });

  const pan = Gesture.Pan()
    .runOnJS(true)
    .onStart((event) => {
      if (mode === 'seed') {
        setDragging('seed');
        onChangeSeed?.(clampNorm(event.x, event.y));
        return;
      }
      const d1 = Math.hypot(p1.xNorm * width - event.x, p1.yNorm * height - event.y);
      const d2 = Math.hypot(p2.xNorm * width - event.x, p2.yNorm * height - event.y);
      if (d1 <= HANDLE_TOUCH_RADIUS || d1 <= d2) setDragging(d1 <= HANDLE_TOUCH_RADIUS || d2 > HANDLE_TOUCH_RADIUS ? 'p1' : 'p2');
      else setDragging('p2');
    })
    .onUpdate((event) => {
      const pt = clampNorm(event.x, event.y);
      if (dragging === 'seed') {
        onChangeSeed?.(pt);
      } else if (dragging === 'p1') {
        onChangePoints?.(pt, p2);
      } else if (dragging === 'p2') {
        onChangePoints?.(p1, pt);
      }
    })
    .onFinalize(() => {
      setDragging(null);
    });

  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((event) => {
      if (mode === 'seed') {
        onChangeSeed?.(clampNorm(event.x, event.y));
      }
    });

  const gesture = Gesture.Race(pan, tap);
  const x1 = p1.xNorm * width;
  const y1 = p1.yNorm * height;
  const x2 = p2.xNorm * width;
  const y2 = p2.yNorm * height;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const radius = Math.max(8, Math.hypot(x2 - x1, y2 - y1) / 2);

  // Compute pixel span in original frame resolution and angle from horizontal/vertical.
  const dxFrame = (p2.xNorm - p1.xNorm) * imageWidth;
  const dyFrame = (p2.yNorm - p1.yNorm) * imageHeight;
  const spanPx = Math.round(Math.hypot(dxFrame, dyFrame));
  const rawAngleDeg = Math.abs((Math.atan2(dyFrame, dxFrame) * 180) / Math.PI);
  const offHoriz = Math.min(rawAngleDeg, Math.abs(180 - rawAngleDeg));
  const offVert = Math.abs(90 - rawAngleDeg);
  const alignedLabel = offHoriz <= 2.5 ? 'H' : offVert <= 2.5 ? 'V' : null;

  const activePt = dragging === 'p1' ? { x: x1, y: y1 } : dragging === 'p2' ? { x: x2, y: y2 } : dragging === 'seed' && seed ? { x: seed.xNorm * width, y: seed.yNorm * height } : null;
  const loupeCx = activePt ? Math.max(LOUPE_RADIUS + 8, Math.min(width - LOUPE_RADIUS - 8, activePt.x)) : 0;
  const loupeCy = activePt
    ? activePt.y > LOUPE_RADIUS * 2 + 24
      ? activePt.y - LOUPE_RADIUS - 28
      : activePt.y + LOUPE_RADIUS + 28
    : 0;

  return (
    <View style={[styles.wrap, { width, height, borderColor: palette.border }]}>
      <GestureDetector gesture={gesture}>
        <Canvas style={{ width, height }}>
          {image ? <SkiaImage image={image} x={0} y={0} width={width} height={height} fit="fill" /> : null}
          {mode === 'plate' ? (
            <Circle cx={cx} cy={cy} r={radius} color={palette.record} style="stroke" strokeWidth={2.5} />
          ) : null}
          {mode !== 'seed' ? (
            <>
              <Line
                p1={vec(x1, y1)}
                p2={vec(x2, y2)}
                color={alignedLabel ? palette.success : palette.accent}
                strokeWidth={3}
              />
              <Circle cx={x1} cy={y1} r={dragging === 'p1' ? 14 : 10} color={palette.accentStrong} />
              <Circle cx={x1} cy={y1} r={4} color={palette.accentText} />
              <Circle cx={x2} cy={y2} r={dragging === 'p2' ? 14 : 10} color={palette.record} />
              <Circle cx={x2} cy={y2} r={4} color={palette.accentText} />
            </>
          ) : null}
          {mode === 'seed' && seed ? (
            <>
              <Circle cx={seed.xNorm * width} cy={seed.yNorm * height} r={16} color={palette.success} style="stroke" strokeWidth={3} />
              <Circle cx={seed.xNorm * width} cy={seed.yNorm * height} r={4} color={palette.success} />
            </>
          ) : null}

          {activePt && image ? (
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
                  x={loupeCx - activePt.x * LOUPE_ZOOM}
                  y={loupeCy - activePt.y * LOUPE_ZOOM}
                  width={width * LOUPE_ZOOM}
                  height={height * LOUPE_ZOOM}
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
              <Line p1={vec(loupeCx - 10, loupeCy)} p2={vec(loupeCx + 10, loupeCy)} color={palette.record} strokeWidth={1.5} />
              <Line p1={vec(loupeCx, loupeCy - 10)} p2={vec(loupeCx, loupeCy + 10)} color={palette.record} strokeWidth={1.5} />
            </Group>
          ) : null}
        </Canvas>
      </GestureDetector>

      {mode !== 'seed' ? (
        <View style={[styles.readout, { backgroundColor: palette.surface, borderColor: palette.border }]} pointerEvents="none">
          <Text style={[styles.readoutText, { color: palette.text }]}>
            {`${spanPx} px${alignedLabel ? ` · ${alignedLabel}` : ''}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
    paddingVertical: 3,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  readoutText: {
    fontFamily: fonts.mono,
    fontSize: 11,
    fontWeight: '700',
  },
});
