import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import {
  MP,
  createPinpointAnatomicalTarget,
  formatTrackedPointLabel,
  resolveTrackedPointOnFrame,
  type TrackedPointSource,
  type VbtArchetype,
  type VbtRawFrame,
} from '../../../domain/vbt';
import { Body, Chip, Tag } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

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

/** Web fallback pinpoint anatomical picker over a pose frame without Skia native runtime. */
export function PinpointTargetCanvas({
  frameImageUri,
  frame,
  archetype,
  value,
  onChange,
  maxWidth,
  maxHeight = 340,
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
  const [snapToJoint, setSnapToJoint] = useState(false);

  const scale = Math.min(maxWidth / Math.max(1, frame.width), maxHeight / Math.max(1, frame.height));
  const width = Math.max(140, Math.round(frame.width * scale));
  const height = Math.max(140, Math.round(frame.height * scale));
  const resolved = resolveTrackedPointOnFrame(frame, value, 'anatomical', archetype);

  return (
    <View style={styles.root}>
      <View style={styles.topRow}>
        <Chip label={t('vbt.pinpointExactMode')} selected={!snapToJoint} onPress={() => setSnapToJoint(false)} />
        <Chip label={t('vbt.pinpointJointMode')} selected={snapToJoint} onPress={() => setSnapToJoint(true)} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('vbt.tapToPlaceTarget')}
        onPress={(e) => {
          const { locationX, locationY } = e.nativeEvent;
          const xNorm = Math.max(0.01, Math.min(0.99, locationX / width));
          const yNorm = Math.max(0.01, Math.min(0.99, locationY / height));
          const picked = createPinpointAnatomicalTarget(
            xNorm,
            yNorm,
            frame.landmarks,
            frame.width,
            frame.height,
            { snapToJoint },
          );
          if (picked) onChange(picked);
        }}
        style={[styles.wrap, { width, height, borderColor: palette.border, backgroundColor: palette.mediaBackdrop }]}
      >
        {frameImageUri ? <Image source={{ uri: frameImageUri }} style={{ width, height }} resizeMode="contain" /> : null}
        {frame.landmarks.length >= 29
          ? KEY_JOINTS.map((idx) => {
              const lm = frame.landmarks[idx];
              if (!lm || lm.visibility < 0.3) return null;
              return (
                <View
                  key={idx}
                  pointerEvents="none"
                  style={[
                    styles.jointDot,
                    {
                      left: lm.x * width - 4,
                      top: lm.y * height - 4,
                      backgroundColor: palette.accent,
                    },
                  ]}
                />
              );
            })
          : null}
        {resolved.point ? (
          <View
            pointerEvents="none"
            style={[
              styles.targetRing,
              {
                left: resolved.point.x * width - 12,
                top: resolved.point.y * height - 12,
                borderColor: palette.success,
              },
            ]}
          />
        ) : null}
      </Pressable>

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
  wrap: {
    alignSelf: 'center',
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
  },
  jointDot: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
  targetRing: { position: 'absolute', width: 24, height: 24, borderRadius: 12, borderWidth: 2.5 },
  footerInfo: { width: '100%', gap: 6 },
});
