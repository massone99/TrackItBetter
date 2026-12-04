import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useTheme } from '../theme/ThemeProvider';
import { useAnimationSettings } from '../settings/AnimationProvider';
import { tapFeedback, useScrollControl } from './ui';
import { radii } from '../theme/tokens';

/** Distance from the screen's top and bottom edge inside which a drag scrolls the page, and its top speed (px per frame). */
const EDGE_TOP = 150;
const EDGE_BOTTOM = 170;
const MAX_SPEED = 18;

/** Long-press delays: brief on the grip, comfortable on the whole row so taps and page scrolls stay clean. */
const GRIP_LONG_PRESS_MS = 110;
const ROW_LONG_PRESS_MS = 260;

/** Critically damped spring configs: crisp slot swaps and pickup lift with no sloppy bounce. */
const SHIFT_SPRING = { damping: 24, stiffness: 320, mass: 0.75 };
const LIFT_SPRING = { damping: 22, stiffness: 340, mass: 0.6 };

/** Safety cap for keeping an optimistic order if an async `onMove` fails without updating `items`. */
const SETTLED_TIMEOUT_MS = 2000;

function reorderArray<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

function writeShared<V>(shared: SharedValue<V>, value: V): void {
  shared.value = value;
}

/** What a row gets to place in its header or wrap around itself to drag. */
export interface ReorderRow { handle: ReactNode; dragging: boolean; wrapDrag: (content: ReactElement) => ReactElement }

/**
 * A vertical list whose rows are reordered by dragging their grip or by long-pressing a wrapped
 * row. The lifted row scales up on the UI thread with an accent outline while neighbours spring
 * out of the way; landing commits optimistically so async saves never flicker or snap back.
 * Screen readers get move up / move down actions on the grip instead.
 */
export function ReorderableList<T>({ items: currentItems, keyOf, nameOf, gap = 12, onMove, onRowLayout, renderRow }: {
  items: readonly T[];
  keyOf: (item: T) => string;
  nameOf: (item: T) => string;
  gap?: number;
  onMove: (from: number, to: number) => void;
  /** Reports each row's top inside the list, e.g. to scroll to it. */
  onRowLayout?: (key: string, top: number) => void;
  renderRow: (item: T, index: number, row: ReorderRow) => ReactNode;
}) {
  // Row heights live in a ref: they are only read while dragging, so a layout never re-renders the list.
  const heights = useRef(new Map<string, number>());
  const heightOf = (key: string) => heights.current.get(key) ?? 0;
  // Only which row is lifted is React state; the finger's travel and the neighbours' shifts are
  // shared values, so a drag frame moves views on the UI thread instead of re-rendering every row.
  const [lifted, setLifted] = useState<number | null>(null);
  const [landingItems, setLandingItems] = useState<readonly T[] | null>(null);
  // Holds the optimistic post-drop order until `currentItems` catches up (async DB saves),
  // avoiding any snap-back between animation end and state refresh.
  const [settled, setSettled] = useState<{ source: readonly T[]; items: readonly T[] } | null>(null);
  const activeSettled = settled && settled.source === currentItems ? settled.items : null;
  const items = landingItems ?? activeSettled ?? currentItems;

  const currentItemsRef = useRef(currentItems);
  const keyOfRef = useRef(keyOf);
  useEffect(() => {
    currentItemsRef.current = currentItems;
    keyOfRef.current = keyOf;
  });

  const motion: Motion = {
    from: useSharedValue(-1),
    over: useSharedValue(-1),
    offset: useSharedValue(0),
    travel: useSharedValue(0),
    lift: useSharedValue(0),
  };
  const motionRef = useRef(motion);
  useEffect(() => { motionRef.current = motion; });

  const scroll = useScrollControl();
  // Follows rotation and window resizing (split screen, foldables) instead of reading the screen once.
  const { height: windowHeight } = useWindowDimensions();
  const { duration, speed, reducedMotion } = useAnimationSettings();
  const animated = !reducedMotion && speed !== 'off';
  const useSpringMotion = animated && speed === 'normal';
  const shiftMs = animated ? duration(140) : 0;
  const landMs = animated ? duration(180) : 0;

  // What the finger is doing and where the page was when the grab began; the row follows both.
  const pointer = useRef({ translation: 0, absoluteY: 0, startScroll: 0, from: -1, over: -1 });
  const landing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settledTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const needsResetRef = useRef(false);

  const stop = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  useEffect(() => () => {
    stop();
    if (landing.current) clearTimeout(landing.current);
    if (settledTimer.current) clearTimeout(settledTimer.current);
  }, []);

  // Reset shared transform values synchronously after React commits the reordered rows,
  // so there is never a 1-frame flash between the landing animation and the new layout.
  useLayoutEffect(() => {
    if (!needsResetRef.current) return;
    needsResetRef.current = false;
    const shared = motionRef.current;
    writeShared(shared.from, -1);
    writeShared(shared.over, -1);
    writeShared(shared.offset, 0);
    writeShared(shared.lift, 0);
  }, [lifted, landingItems, settled]);

  // Keep native web scrolling until the hold activates. After pickup, the browser
  // must leave the pointer stream with the pan handler until the finger lifts.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const trackMove = (event: TouchEvent) => {
      if (pointer.current.from >= 0 && event.cancelable) event.preventDefault();
    };
    document.addEventListener('touchmove', trackMove, { passive: false });
    return () => document.removeEventListener('touchmove', trackMove);
  }, []);

  /** The position the dragged row's centre has reached. */
  const overFor = (from: number, offset: number) => {
    let top = 0;
    const positions = items.map((item) => { const at = top; top += heightOf(keyOf(item)) + gap; return at; });
    const centre = positions[from] + offset + heightOf(keyOf(items[from])) / 2;
    let over = from;
    items.forEach((item, index) => {
      if (centre >= positions[index] && centre <= positions[index] + heightOf(keyOf(item)) + gap) over = index;
    });
    if (centre < 0) over = 0;
    if (centre >= top) over = items.length - 1;
    return over;
  };

  /** The row's offset from its slot: the finger's travel plus how far the page has scrolled since the grab. */
  const follow = () => {
    const { translation, startScroll, from } = pointer.current;
    const offset = translation + (scroll ? scroll.getOffset() - startScroll : 0);
    const over = overFor(from, offset);
    if (pointer.current.over !== over) {
      pointer.current.over = over;
      writeShared(motionRef.current.over, over);
      tapFeedback('light');
    }
    writeShared(motionRef.current.offset, offset);
  };

  const start = (index: number, absoluteY: number) => {
    if (items.length < 2 || landing.current !== null) return;
    tapFeedback('medium');
    pointer.current = { translation: 0, absoluteY, startScroll: scroll?.getOffset() ?? 0, from: index, over: index };
    const shared = motionRef.current;
    writeShared(shared.travel, heightOf(keyOf(items[index])) + gap);
    writeShared(shared.offset, 0);
    writeShared(shared.over, index);
    writeShared(shared.from, index);
    writeShared(shared.lift, !animated ? 1
      : useSpringMotion ? withSpring(1, LIFT_SPRING)
        : withTiming(1, { duration: duration(110) }));
    setLifted(index);
    stop();
    // Near the top or bottom edge of the screen the page scrolls smoothly with a quadratic ramp.
    timer.current = setInterval(() => {
      if (!scroll) return;
      const { absoluteY: fingerY } = pointer.current;
      let speedPx = 0;
      if (fingerY < EDGE_TOP) {
        const ratio = Math.min(1, (EDGE_TOP - fingerY) / EDGE_TOP);
        speedPx = -MAX_SPEED * ratio * ratio;
      } else if (fingerY > windowHeight - EDGE_BOTTOM) {
        const ratio = Math.min(1, (fingerY - (windowHeight - EDGE_BOTTOM)) / EDGE_BOTTOM);
        speedPx = MAX_SPEED * ratio * ratio;
      }
      if (Math.abs(speedPx) < 0.25) return;
      scroll.scrollTo(Math.max(0, scroll.getOffset() + speedPx));
      follow();
    }, 16);
  };

  const finish = (commit: boolean) => {
    stop();
    const { from, over } = pointer.current;
    if (from < 0) return;
    pointer.current.from = -1;
    const destination = commit ? over : from;
    writeShared(motionRef.current.over, destination);
    const crossedRows = destination > from ? items.slice(from + 1, destination + 1) : items.slice(destination, from);
    const distance = crossedRows.reduce((sum, item) => sum + heightOf(keyOf(item)) + gap, 0);
    const snapshot = items;
    const reordered = destination !== from ? reorderArray(snapshot, from, destination) : null;

    const land = () => {
      landing.current = null;
      needsResetRef.current = true;
      if (reordered) {
        const latest = currentItemsRef.current;
        const getKey = keyOfRef.current;
        const latestKeys = latest.map(getKey).join('\0');
        const targetKeys = reordered.map(getKey).join('\0');
        if (latestKeys !== targetKeys) {
          setSettled({ source: latest, items: reordered });
          if (settledTimer.current) clearTimeout(settledTimer.current);
          settledTimer.current = setTimeout(() => {
            settledTimer.current = null;
            setSettled(null);
          }, SETTLED_TIMEOUT_MS);
        }
      }
      setLandingItems(null);
      setLifted(null);
    };

    if (destination !== from) {
      // Commit on release; retain the previous layout until the lifted row reaches its new slot.
      if (landMs > 0) setLandingItems(snapshot);
      tapFeedback('success');
      onMove(from, destination);
    }
    if (landMs === 0) { land(); return; }
    const targetOffset = Math.sign(destination - from) * distance;
    writeShared(motionRef.current.offset, withTiming(targetOffset, { duration: landMs, easing: Easing.out(Easing.cubic) }));
    writeShared(motionRef.current.lift, withTiming(0, { duration: landMs, easing: Easing.out(Easing.cubic) }));
    landing.current = setTimeout(land, landMs);
  };

  return (
    <View style={{ gap }}>
      {/* Gesture callbacks read the pointer ref only after a touch event. */}
      {/* eslint-disable-next-line react-hooks/refs */}
      {items.map((item, index) => {
        const key = keyOf(item);
        const dragged = lifted === index;
        const canDrag = items.length > 1;
        const pan = (delay: number) => createDragGesture(delay, (y) => start(index, y),
          (translation, y) => {
            if (pointer.current.from !== index) return;
            pointer.current.translation = translation;
            pointer.current.absoluteY = y;
            follow();
          },
          (success) => { if (pointer.current.from === index) finish(success); });
        return (
          <Row
            key={key}
            index={index}
            motion={motion}
            animated={animated}
            useSpringMotion={useSpringMotion}
            shiftMs={shiftMs}
            active={lifted !== null}
            dragged={dragged}
            onLayout={(event) => {
              const { height, y } = event.nativeEvent.layout;
              heights.current.set(key, height);
              if (pointer.current.from === index) writeShared(motionRef.current.travel, height + gap);
              onRowLayout?.(key, y);
            }}
          >
            {renderRow(item, index, {
              dragging: dragged,
              wrapDrag: (content) => (canDrag
                ? <GestureDetector gesture={pan(ROW_LONG_PRESS_MS)} touchAction="pan-y">{content}</GestureDetector>
                : content),
              handle: (
                <Grip
                  name={nameOf(item)}
                  active={dragged}
                  canUp={index > 0}
                  canDown={index < items.length - 1}
                  pan={pan(GRIP_LONG_PRESS_MS)}
                  onNudge={(delta) => onMove(index, index + delta)}
                />
              ),
            })}
          </Row>
        );
      })}
    </View>
  );
}

function createDragGesture(delay: number, start: (y: number) => void, update: (translation: number, y: number) => void, finish: (success: boolean) => void) {
  return Gesture.Pan().runOnJS(true).activateAfterLongPress(delay)
    .onStart((event) => start(event.absoluteY))
    .onUpdate((event) => update(event.translationY, event.absoluteY))
    .onFinalize((_event, success) => finish(success));
}

interface Motion {
  from: SharedValue<number>;
  over: SharedValue<number>;
  offset: SharedValue<number>;
  travel: SharedValue<number>;
  lift: SharedValue<number>;
}

/** One row: scales up smoothly when lifted, follows the finger, and neighbours spring out of the way. */
function Row({ index, motion, animated, useSpringMotion, shiftMs, active, dragged, onLayout, children }: {
  index: number;
  motion: Motion;
  animated: boolean;
  useSpringMotion: boolean;
  shiftMs: number;
  active: boolean;
  dragged: boolean;
  onLayout: (event: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  const rowStyle = useAnimatedStyle(() => {
    if (!active) return { transform: [{ translateY: 0 }, { scale: 1 }] };
    const from = motion.from.value;
    if (from < 0) return { transform: [{ translateY: 0 }, { scale: 1 }] };
    if (index === from) {
      const scale = animated ? 1 + motion.lift.value * 0.025 : 1;
      return { transform: [{ translateY: motion.offset.value }, { scale }] };
    }
    const over = motion.over.value;
    const shift = over > from && index > from && index <= over ? -motion.travel.value
      : over < from && index < from && index >= over ? motion.travel.value : 0;
    const translateY = !animated ? shift
      : useSpringMotion ? withSpring(shift, SHIFT_SPRING)
        : withTiming(shift, { duration: shiftMs });
    return { transform: [{ translateY }, { scale: 1 }] };
  });
  const dimStyle = useAnimatedStyle(() => {
    if (!active || !animated) return { opacity: 1 };
    const from = motion.from.value;
    if (from < 0 || index === from) return { opacity: 1 };
    return { opacity: 1 - motion.lift.value * 0.14 };
  });
  const outlineStyle = useAnimatedStyle(() => ({
    opacity: active && motion.from.value === index ? motion.lift.value : 0,
  }));
  const { palette } = useTheme();
  // The outline is overlaid absolutely so lifting never alters inner dimensions or causes text reflow.
  return (
    <Animated.View
      onLayout={onLayout}
      style={[dragged && styles.lifted, rowStyle, dimStyle]}
    >
      {children}
      {dragged ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.liftedOutline, { borderColor: palette.accentStrong }, outlineStyle]}
        />
      ) : null}
    </Animated.View>
  );
}

/** The six-dot drag grip (two columns of three), drawn so it reads as "drag me" rather than as a menu. */
function GripDots({ color }: { color: string }) {
  return (
    <View style={styles.dots}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.dotRow}>
          <View style={[styles.dot, { backgroundColor: color }]} />
          <View style={[styles.dot, { backgroundColor: color }]} />
        </View>
      ))}
    </View>
  );
}

function Grip({ name, active, canUp, canDown, pan, onNudge }: {
  name: string;
  active: boolean;
  canUp: boolean;
  canDown: boolean;
  pan: ReturnType<typeof Gesture.Pan>;
  onNudge: (delta: -1 | 1) => void;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('reorder.handle', { name })}
        accessibilityHint={t('reorder.hint')}
        accessibilityActions={[
          ...(canUp ? [{ name: 'decrement', label: t('reorder.up') }] : []),
          ...(canDown ? [{ name: 'increment', label: t('reorder.down') }] : []),
        ]}
        onAccessibilityAction={(event) => onNudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 10 }}
        style={styles.grip}
      >
        <GripDots color={active ? palette.accentStrong : palette.textMuted} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  grip: { width: 32, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dots: { gap: 4 },
  dotRow: { flexDirection: 'row', gap: 4 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  lifted: {
    zIndex: 10,
    borderRadius: radii.control,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  liftedOutline: {
    borderWidth: 1.5,
    borderRadius: radii.control,
  },
});
