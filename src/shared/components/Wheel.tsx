import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { fonts } from '../theme/typography';
import { Text } from './Text';
import { tapFeedback } from './ui';
import { MIN_TOUCH_TARGET, radii } from '../theme/tokens';
import { cappedTextGrowth } from '../theme/scale';
import { pressable } from './pressable';

const VISIBLE = 5;
/** Size of the selected value; the others are drawn at 20. */
const SELECTED_FONT = 26;
/** Ignore intermediate scroll callbacks emitted by our own animated scrollTo. */
const PROGRAMMATIC_WINDOW_MS = 320;

/**
 * Height of one row: room for the selected value at the current interface and text size (rows must all
 * be the same height for the drum to snap), never less than a 48 dp touch target.
 */
function itemHeight(layoutScale: number, fontScale: number): number {
  const font = SELECTED_FONT * layoutScale;
  return Math.max(MIN_TOUCH_TARGET, Math.ceil(font * cappedTextGrowth(font, fontScale, layoutScale) * 1.4));
}

export type WheelItem = { value: number; label: string };

/**
 * Drum-style column: scroll or tap to bring a value under the highlighted band. Uses native
 * nested scrolling so it works inside scrollable sheets and screens on Android, and commits once
 * the drag/momentum settles so it never fights the user's finger.
 */
export function Wheel({ items, value, label, width = 84, onChange }: {
  items: WheelItem[];
  value: number;
  /** Accessible name of the column, e.g. "Minutes". */
  label: string;
  width?: number;
  onChange: (value: number) => void;
}) {
  const { palette, layoutScale, fontScale } = useTheme();
  const rowHeight = itemHeight(layoutScale, fontScale);
  const columnWidth = Math.round(width * layoutScale);
  const scroll = useRef<ScrollView>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedIndex = Math.max(0, items.findIndex((item) => item.value === value));
  const [scrollingIndex, setScrollingIndex] = useState<number | null>(null);
  // Bumped after a commit so the effect below resyncs the drum if the parent clamps the value.
  const [syncTick, setSyncTick] = useState(0);
  const live = scrollingIndex ?? selectedIndex;

  const liveRef = useRef(selectedIndex);
  const committedRef = useRef(selectedIndex);
  const rowHeightRef = useRef(rowHeight);
  const laidOutRef = useRef(false);
  const draggingRef = useRef(false);
  const momentumRef = useRef(false);
  const programmaticRef = useRef(false);
  const programmaticTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSettle = useCallback(() => {
    if (settle.current) {
      clearTimeout(settle.current);
      settle.current = null;
    }
  }, []);

  const clearProgrammatic = useCallback(() => {
    if (programmaticTimer.current) {
      clearTimeout(programmaticTimer.current);
      programmaticTimer.current = null;
    }
    programmaticRef.current = false;
  }, []);

  const markProgrammatic = useCallback((ms: number) => {
    clearProgrammatic();
    programmaticRef.current = true;
    programmaticTimer.current = setTimeout(() => {
      programmaticTimer.current = null;
      programmaticRef.current = false;
    }, ms);
  }, [clearProgrammatic]);

  useEffect(() => () => { clearSettle(); clearProgrammatic(); }, [clearSettle, clearProgrammatic]);

  // Sync the drum when mounted, when row height changes, or when the value changes from outside
  // (a preset, +/- buttons, or parent clamping). Never passes `contentOffset` as a dynamic prop,
  // which on Android Fabric resets the scroll position back to the old index mid-drag.
  useEffect(() => {
    const heightChanged = rowHeightRef.current !== rowHeight;
    rowHeightRef.current = rowHeight;
    const targetY = selectedIndex * rowHeight;

    if (!laidOutRef.current || heightChanged) {
      committedRef.current = selectedIndex;
      liveRef.current = selectedIndex;
      const start = setTimeout(() => {
        markProgrammatic(120);
        scroll.current?.scrollTo({ y: targetY, animated: false });
      }, 0);
      return () => clearTimeout(start);
    }

    if (committedRef.current !== selectedIndex && !draggingRef.current && !momentumRef.current) {
      committedRef.current = selectedIndex;
      liveRef.current = selectedIndex;
      markProgrammatic(PROGRAMMATIC_WINDOW_MS);
      scroll.current?.scrollTo({ y: targetY, animated: true });
    }
  }, [selectedIndex, rowHeight, syncTick, markProgrammatic]);

  const indexAt = (y: number) => Math.min(items.length - 1, Math.max(0, Math.round(y / rowHeight)));

  const commitIndex = (index: number, currentY?: number) => {
    clearSettle();
    const targetY = index * rowHeight;
    if (currentY === undefined || Math.abs(currentY - targetY) > 0.5) {
      markProgrammatic(PROGRAMMATIC_WINDOW_MS);
      scroll.current?.scrollTo({ y: targetY, animated: true });
    }
    liveRef.current = index;
    setScrollingIndex(null);
    if (index !== selectedIndex) {
      committedRef.current = index;
      tapFeedback();
      onChange(items[index].value);
      setSyncTick((tick) => tick + 1);
    } else {
      committedRef.current = index;
    }
  };

  const handleLayout = () => {
    if (laidOutRef.current) return;
    laidOutRef.current = true;
    markProgrammatic(120);
    scroll.current?.scrollTo({ y: selectedIndex * rowHeight, animated: false });
  };

  const handleScrollBeginDrag = () => {
    draggingRef.current = true;
    clearProgrammatic();
    clearSettle();
  };

  const handleScrollEndDrag = (y: number) => {
    draggingRef.current = false;
    clearSettle();
    // If the user lifted without velocity, no momentum event follows; settle after a short beat.
    settle.current = setTimeout(() => {
      if (!draggingRef.current && !momentumRef.current) commitIndex(indexAt(y), y);
    }, 80);
  };

  const handleMomentumBegin = () => {
    momentumRef.current = true;
    clearProgrammatic();
    clearSettle();
  };

  const handleMomentumEnd = (y: number) => {
    momentumRef.current = false;
    commitIndex(indexAt(y), y);
  };

  const handleScroll = (y: number) => {
    const active = draggingRef.current || momentumRef.current;
    if (!active && programmaticRef.current) return;
    const next = indexAt(y);
    if (next !== liveRef.current) {
      liveRef.current = next;
      setScrollingIndex(next);
    }
    // Native touch drags settle in onScrollEndDrag / onMomentumScrollEnd; web wheel/trackpad
    // scrolls only emit onScroll, so debounce their settle when no drag/momentum is active.
    if (!active) {
      clearSettle();
      settle.current = setTimeout(() => commitIndex(indexAt(y), y), 140);
    }
  };

  return (
    <View accessibilityLabel={label} style={{ width: columnWidth, height: rowHeight * VISIBLE }}>
      <View pointerEvents="none" style={[styles.band, { height: rowHeight, backgroundColor: palette.accentSoft, top: rowHeight * 2 }]} />
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        nestedScrollEnabled
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        snapToInterval={rowHeight}
        decelerationRate="fast"
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingVertical: rowHeight * 2 }}
        onLayout={handleLayout}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScrollEndDrag={(event) => handleScrollEndDrag(event.nativeEvent.contentOffset.y)}
        onMomentumScrollBegin={handleMomentumBegin}
        onMomentumScrollEnd={(event) => handleMomentumEnd(event.nativeEvent.contentOffset.y)}
        onScroll={(event) => handleScroll(event.nativeEvent.contentOffset.y)}
      >
        {items.map((item, index) => {
          const distance = Math.abs(index - live);
          return (
            <Pressable
              key={item.value}
              accessibilityRole="button"
              accessibilityLabel={`${label} ${item.label}`}
              accessibilityState={{ selected: index === selectedIndex }}
              onPress={() => commitIndex(index)}
              style={pressable([styles.item, { height: rowHeight }])}
            >
              <Text style={[styles.text, { color: distance === 0 ? palette.accentStrong : palette.text, opacity: distance === 0 ? 1 : distance === 1 ? 0.55 : 0.25, fontSize: distance === 0 ? SELECTED_FONT : 20 }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  band: { position: 'absolute', left: 0, right: 0, borderRadius: radii.control },
  item: { alignItems: 'center', justifyContent: 'center' },
  text: { fontFamily: fonts.display, fontVariant: ['tabular-nums'] },
});
