import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

const WIDTH = 64;
const HEIGHT = 28;
const INSET = 4;
const DOT = 6;

/**
 * The shape of a series beside its latest value: a line with a dot on the newest point. It says nothing to a
 * screen reader (the row carries the numbers) and has no axis, so it never replaces a chart the user can open.
 */
export function Sparkline({ values, color }: { values: readonly number[]; color: string }) {
  const { palette } = useTheme();
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  // A flat series runs through the middle instead of along the floor.
  const points = values.map((value, index) => ({
    x: INSET + (index * (WIDTH - INSET * 2)) / (values.length - 1),
    y: span === 0 ? HEIGHT / 2 : HEIGHT - INSET - ((value - min) * (HEIGHT - INSET * 2)) / span,
  }));
  const last = points[points.length - 1];
  return (
    <View testID="decor-sparkline" accessible={false} importantForAccessibility="no-hide-descendants" style={styles.box}>
      <View style={[styles.base, { backgroundColor: palette.border }]} />
      {points.slice(1).map((point, index) => {
        const from = points[index];
        const length = Math.hypot(point.x - from.x, point.y - from.y);
        return (
          <View
            key={index}
            style={[styles.line, {
              width: length,
              left: (from.x + point.x - length) / 2,
              top: (from.y + point.y) / 2 - 1,
              backgroundColor: color,
              transform: [{ rotate: `${(Math.atan2(point.y - from.y, point.x - from.x) * 180) / Math.PI}deg` }],
            }]}
          />
        );
      })}
      <View style={[styles.dot, { left: last.x - DOT / 2, top: last.y - DOT / 2, backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: WIDTH, height: HEIGHT },
  base: { position: 'absolute', left: 0, right: 0, top: HEIGHT - 1, height: StyleSheet.hairlineWidth },
  line: { position: 'absolute', height: 2 },
  dot: { position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2 },
});
