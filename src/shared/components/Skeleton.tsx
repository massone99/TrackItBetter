import { useEffect } from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useAnimationSettings } from "../settings/AnimationProvider";
import { useTheme } from "../theme/ThemeProvider";
import { useInk } from "../theme/ink";
import { radii, spacing } from "../theme/tokens";

/**
 * Calm, reduced-motion-aware loading placeholder matching TrackItBetter's squared geometry.
 */
export function Skeleton({
  width = "100%",
  height = 16,
  style,
}: {
  width?: number | `${number}%`;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette } = useTheme();
  const systemReduce = useReducedMotion();
  const { reducedMotion, speed } = useAnimationSettings();
  const calm = systemReduce || reducedMotion || speed === "off";
  const opacity = useSharedValue(calm ? 0.65 : 0.45);

  useEffect(() => {
    if (calm) {
      opacity.value = 0.65;
      return;
    }
    opacity.value = withRepeat(
      withTiming(0.85, {
        duration: speed === "fast" ? 650 : 900,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      true,
    );
  }, [calm, speed, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      accessible={false}
      importantForAccessibility="no"
      style={[
        {
          width,
          height,
          borderRadius: radii.control,
          backgroundColor: palette.surfaceMuted,
        },
        animatedStyle,
        style,
      ]}
    />
  );
}

/** Card-shaped skeleton placeholder with configurable body lines. */
export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  const { palette } = useTheme();
  const ink = useInk();
  return (
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: ink }]}>
      <Skeleton width="42%" height={18} />
      {Array.from({ length: Math.max(1, lines) }, (_, idx) => (
        <Skeleton
          key={idx}
          width={idx === lines - 1 ? "68%" : "100%"}
          height={14}
        />
      ))}
    </View>
  );
}

/** Grouped list skeleton matching `ListGroup` + `ListRow` proportions. */
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  const { palette } = useTheme();
  const ink = useInk();
  return (
    <View style={[styles.listGroup, { backgroundColor: palette.surface, borderColor: ink }]}>
      {Array.from({ length: Math.max(1, rows) }, (_, idx) => (
        <View
          key={idx}
          style={[
            styles.listRow,
            idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
          ]}
        >
          <Skeleton width={36} height={36} />
          <View style={styles.listCopy}>
            <Skeleton width="55%" height={15} />
            <Skeleton width="35%" height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radii.surface,
    padding: spacing.lg,
    gap: spacing.md,
  },
  listGroup: {
    borderWidth: 1,
    borderRadius: radii.surface,
    overflow: "hidden",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
  },
  listCopy: {
    flex: 1,
    gap: spacing.xs,
  },
});
