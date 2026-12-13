import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { CalibrationPoint } from '../../../domain/vbt';
import { ActionButton, Chip, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

/** Web fallback calibration & ROI canvas without Skia native runtime. */
export function CalibrationCanvas({
  uri,
  imageWidth,
  imageHeight,
  maxWidth,
  maxHeight = 340,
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
  const [activeEndpoint, setActiveEndpoint] = useState<'p1' | 'p2'>('p1');
  const [zoom, setZoom] = useState(1);

  const scale = Math.min(maxWidth / Math.max(1, imageWidth), maxHeight / Math.max(1, imageHeight));
  const width = Math.max(140, Math.round(imageWidth * scale));
  const height = Math.max(120, Math.round(imageHeight * scale));

  const x1 = p1.xNorm * width;
  const y1 = p1.yNorm * height;
  const x2 = p2.xNorm * width;
  const y2 = p2.yNorm * height;
  const lineLen = Math.hypot(x2 - x1, y2 - y1);
  const lineDeg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const spanPx = Math.round(Math.hypot((p2.xNorm - p1.xNorm) * imageWidth, (p2.yNorm - p1.yNorm) * imageHeight));
  const roiDiameter = Math.max(18, Math.round(seedRadiusNorm * Math.min(width, height) * 2));

  return (
    <View style={styles.outer}>
      <View style={styles.toolbar}>
        {mode !== 'seed' ? (
          <>
            <Chip label="P1" selected={activeEndpoint === 'p1'} onPress={() => setActiveEndpoint('p1')} />
            <Chip label="P2" selected={activeEndpoint === 'p2'} onPress={() => setActiveEndpoint('p2')} />
          </>
        ) : null}
        <ActionButton
          compact
          secondary
          label={zoom > 1 ? `${zoom}×` : '1×'}
          onPress={() => setZoom((z) => (z >= 3 ? 1 : z + 1))}
        />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={mode === 'seed' ? t('vbt.tapToPlaceTarget') : t('vbt.calibStep1')}
        onPress={(e) => {
          const { locationX, locationY } = e.nativeEvent;
          const pt: CalibrationPoint = {
            xNorm: Math.max(0.01, Math.min(0.99, locationX / width)),
            yNorm: Math.max(0.01, Math.min(0.99, locationY / height)),
          };
          if (mode === 'seed') {
            onChangeSeed?.(pt);
          } else if (activeEndpoint === 'p1') {
            onChangePoints?.(pt, p2);
            setActiveEndpoint('p2');
          } else {
            onChangePoints?.(p1, pt);
            setActiveEndpoint('p1');
          }
        }}
        style={[styles.wrap, { width, height, borderColor: palette.border, backgroundColor: palette.mediaBackdrop }]}
      >
        {uri ? (
          <Image
            source={{ uri }}
            style={{ width, height, transform: [{ scale: zoom }] }}
            resizeMode="contain"
          />
        ) : null}
        {mode === 'plate' ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: (x1 + x2) / 2 - lineLen / 2,
              top: (y1 + y2) / 2 - lineLen / 2,
              width: lineLen,
              height: lineLen,
              borderRadius: lineLen / 2,
              borderWidth: 2,
              borderColor: palette.record,
            }}
          />
        ) : null}
        {mode !== 'seed' ? (
          <>
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: (x1 + x2) / 2 - lineLen / 2,
                top: (y1 + y2) / 2 - 1.5,
                width: lineLen,
                height: 3,
                backgroundColor: palette.accent,
                transform: [{ rotate: `${lineDeg}deg` }],
              }}
            />
            <View style={[styles.dot, { left: x1 - 8, top: y1 - 8, backgroundColor: palette.accentStrong }]} />
            <View style={[styles.dot, { left: x2 - 8, top: y2 - 8, backgroundColor: palette.record }]} />
          </>
        ) : seed ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: seed.xNorm * width - roiDiameter / 2,
              top: seed.yNorm * height - roiDiameter / 2,
              width: roiDiameter,
              height: roiDiameter,
              borderRadius: roiDiameter / 2,
              borderWidth: 2,
              borderColor: palette.success,
            }}
          />
        ) : null}

        <View style={[styles.readout, { backgroundColor: palette.surface, borderColor: palette.border }]} pointerEvents="none">
          <Text style={[styles.readoutText, { color: palette.text }]}>
            {mode !== 'seed'
              ? `${spanPx} px`
              : seed
                ? `${Math.round(seed.xNorm * 100)}%, ${Math.round(seed.yNorm * 100)}%`
                : t('vbt.tapToPlaceTarget')}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  outer: { gap: 8, alignItems: 'center' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
  wrap: {
    alignSelf: 'center',
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dot: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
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
