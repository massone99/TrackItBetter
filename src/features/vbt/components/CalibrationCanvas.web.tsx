import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { CalibrationPoint } from '../../../domain/vbt';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { radii } from '../../../shared/theme/tokens';

/** Web fallback calibration canvas without Skia native runtime. */
export function CalibrationCanvas({
  uri,
  imageWidth,
  imageHeight,
  maxWidth,
  maxHeight = 320,
  mode,
  p1,
  p2,
  seed,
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
  const scale = Math.min(maxWidth / Math.max(1, imageWidth), maxHeight / Math.max(1, imageHeight));
  const width = Math.max(140, Math.round(imageWidth * scale));
  const height = Math.max(120, Math.round(imageHeight * scale));

  return (
    <Pressable
      accessibilityRole="button"
      onPress={(e) => {
        if (mode !== 'seed' || !onChangeSeed) return;
        const { locationX, locationY } = e.nativeEvent;
        onChangeSeed({
          xNorm: Math.max(0.02, Math.min(0.98, locationX / width)),
          yNorm: Math.max(0.02, Math.min(0.98, locationY / height)),
        });
      }}
      style={[styles.wrap, { width, height, borderColor: palette.border, backgroundColor: palette.mediaBackdrop }]}
    >
      {uri ? <Image source={{ uri }} style={{ width, height }} resizeMode="contain" /> : null}
      {mode !== 'seed' ? (
        <>
          <View style={[styles.dot, { left: p1.xNorm * width - 7, top: p1.yNorm * height - 7, backgroundColor: palette.accentStrong }]} />
          <View style={[styles.dot, { left: p2.xNorm * width - 7, top: p2.yNorm * height - 7, backgroundColor: palette.record }]} />
        </>
      ) : seed ? (
        <View style={[styles.dot, { left: seed.xNorm * width - 8, top: seed.yNorm * height - 8, backgroundColor: palette.success }]} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'center',
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dot: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
  },
});
