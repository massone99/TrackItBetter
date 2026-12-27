import * as Haptics from "expo-haptics";
import { router, useSegments } from "expo-router";
import { Children, Component, PropsWithChildren, ReactNode, Ref, createContext, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Image, Modal, Platform, Pressable, ScrollView, StyleProp, StyleSheet, Switch, TextInputProps, TextProps, TextStyle, useWindowDimensions, View, ViewProps } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { KeyboardLift, KeyboardScroll, useKeyboardVisible, type ScrollHandle } from "./keyboard";
import { useAppInsets } from "../layout/useAppInsets";
import { useTranslation } from "react-i18next";
import { useTheme } from "../theme/ThemeProvider";
import { trackUsage } from "../../features/usage/tracker";
import { useSpringPress } from "./Motion";
import { settleEasing, useMotion } from "./useMotion";
import { fonts } from "../theme/typography";
import { TextInput } from "./AppTextInput";
import { useInk } from "../theme/ink";
import { instrument, MIN_TOUCH_TARGET, motion, radii, spacing, typeScale } from "../theme/tokens";
import { Icon, IconName } from "./Icon";
import { Text } from "./Text";
import { useScaledStyles } from "../theme/useScaledStyles";
import { parseNumberInput, sanitizeNumberInput } from "../utils/format";
import { MAX_FONT_SCALE } from '../theme/scale';
import { Chevron } from "./Unfold";
import { pressable } from "./pressable";

export { Text } from "./Text";
export { Icon } from "./Icon";
export type { IconName } from "./Icon";
export { Skeleton, SkeletonCard, SkeletonList } from "./Skeleton";

function setShared<V>(shared: SharedValue<V>, value: V): void {
  "worklet";
  shared.value = value;
}

export type FeedbackKind = "selection" | "light" | "medium" | "heavy" | "success" | "warning";

export function tapFeedback(kind: FeedbackKind = "light") {
  if (Platform.OS === "web") return;
  if (kind === "selection") void Haptics.selectionAsync().catch(() => undefined);
  else if (kind === "success") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  else if (kind === "warning") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
  else if (kind === "heavy") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => undefined);
  else if (kind === "medium") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
  else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** Lets something inside a screen (a drag in progress) read and move the page's scroll position. */
export interface ScrollControl {
  getOffset: () => number;
  scrollTo: (y: number) => void;
  /** Scrolls just enough to show the whole view, now and whenever the footer grows, until the user scrolls by hand. */
  keepInView: (view: View | null, animated: boolean) => void;
}
const ScrollControlContext = createContext<ScrollControl | null>(null);
export const useScrollControl = () => useContext(ScrollControlContext);

/**
 * Scrolling page. `overlay` is drawn above the scroll view (e.g. a toast), not inside it. `footer`
 * pins the page's main actions to the bottom, so they never need a scroll to the end; it steps
 * aside while the keyboard is open so it never covers the field being typed in.
 */
export function Screen({ children, contentContainerStyle, overlay, footer, footerAccessory, scrollRef, backdrop, backgroundColor, footerColor, columnStyle }: PropsWithChildren<{
  /** Drawn behind the scrolling content; the dot grid by default, `null` for a plain page. */
  backdrop?: ReactNode;
  backgroundColor?: string;
  footerColor?: string;
  columnStyle?: ViewProps["style"];
  contentContainerStyle?: ViewProps["style"];
  overlay?: ReactNode;
  footer?: ReactNode;
  /** Live status stacked above the footer actions (e.g. a rest timer), so it never covers them. */
  footerAccessory?: ReactNode;
  scrollRef?: Ref<ScrollHandle>;
}>) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const background = backgroundColor ?? palette.background;
  const insets = useAppInsets();
  const keyboardVisible = useKeyboardVisible();
  const showFooter = Boolean(footer || footerAccessory) && !keyboardVisible;
  const inner = useRef<ScrollHandle | null>(null);
  const offset = useRef(0);
  const footerRef = useRef<View>(null);
  const kept = useRef<{ view: View; animated: boolean } | null>(null);
  const topInset = useRef(insets.top);
  useEffect(() => { topInset.current = insets.top; }, [insets.top]);
  const [showKept] = useState(() => () => {
    const target = kept.current;
    const bar = footerRef.current;
    if (!target || !bar) return;
    target.view.measureInWindow((_x, top, _width, height) => bar.measureInWindow((_barX, barTop) => {
      if (kept.current !== target || !height || !barTop) return;
      const ceiling = topInset.current + spacing.sm;
      const below = top + height + spacing.sm - barTop;
      // A view taller than the room shows its top.
      const by = top < ceiling ? top - ceiling : Math.min(below, top - ceiling);
      if (top < ceiling || below > 0) inner.current?.scrollTo({ y: Math.max(0, offset.current + by), animated: target.animated });
    }));
  });
  const [control] = useState<ScrollControl>(() => ({
    getOffset: () => offset.current,
    scrollTo: (y) => inner.current?.scrollTo({ y, animated: false }),
    keepInView: (view, animated) => { kept.current = view ? { view, animated } : null; showKept(); },
  }));
  // The page's own handle (scroll to the next superset exercise) and the drag auto-scroll share one scroll view.
  useImperativeHandle(scrollRef, () => ({ scrollTo: (options) => inner.current?.scrollTo(options) }), []);
  return (
    <View style={[styles.flexFill, { backgroundColor: background }]}>
      {backdrop === null ? null : <View pointerEvents="none" style={StyleSheet.absoluteFill}>{backdrop ?? <DotGrid />}</View>}
      <KeyboardScroll
        scrollRef={inner}
        scrollEventThrottle={16}
        onScroll={(event) => { offset.current = event.nativeEvent.contentOffset.y; }}
        onScrollBeginDrag={() => { kept.current = null; }}
        onContentSizeChange={showKept}
        style={{ backgroundColor: backdrop === null ? background : 'transparent' }}
        contentContainerStyle={[styles.screen, { paddingTop: Math.max(insets.top, 14) + 6, paddingBottom: footer ? spacing.xl : insets.bottom + 32 }, contentContainerStyle]}
        showsVerticalScrollIndicator={false}
      >
        <ScrollControlContext.Provider value={control}><View style={[styles.column, columnStyle]}>{children}</View></ScrollControlContext.Provider>
      </KeyboardScroll>
      {showFooter ? (
        <View ref={footerRef} onLayout={showKept} style={[styles.footer, { backgroundColor: footerColor ?? background, borderTopColor: palette.border, paddingBottom: insets.bottom + spacing.md, maxHeight: Math.round(windowHeight * FOOTER_MAX_SHARE) }]}>
          {/* With very large text the footer could outgrow the screen: it never takes more than about
              half of it, and scrolls inside, so every action (e.g. Finish) stays reachable. */}
          <ScrollView style={styles.footerScroll} contentContainerStyle={styles.footerContent} showsVerticalScrollIndicator={largeText} bounces={false}>
            {/* Large text: the actions come first, so Finish shows even when a rest timer fills the rest. */}
            {/* Large text: one action per line, a long label ("Repeat workout") no longer runs past the screen edge. */}
            {largeText && footer ? <View style={[styles.footerColumn, styles.footerColumnStacked, footerAccessory ? styles.footerColumnFirst : null]}>{footer}</View> : null}
            {footerAccessory ? <View style={[styles.footerAccessory, !footer || largeText ? styles.footerAccessoryLast : null]}>{footerAccessory}</View> : null}
            {!largeText && footer ? <View style={styles.footerColumn}>{footer}</View> : null}
          </ScrollView>
        </View>
      ) : null}
      {/* The status bar is transparent: this strip keeps scrolled content from showing under its icons. */}
      <View pointerEvents="none" style={[styles.statusScrim, { height: insets.top, backgroundColor: background }]} />
      {overlay}
    </View>
  );
}

/** Largest share of the screen height the footer (actions and live status) may take. */
const FOOTER_MAX_SHARE = 0.5;

/** Longest word of a footer label that still fits a half-width button in capitals on a 360 dp phone. */
const HALF_WIDTH_WORD = 9;

/**
 * One of two buttons side by side: each gets room for its own label ("Edit" is narrow, "Repeat workout" wide), so
 * both stay on one line. A label with a long word ("allenamento") takes the whole row instead, and the row wraps,
 * so the word is never cut.
 */
export function ActionCell(props: Parameters<typeof ActionButton>[0]) {
  const styles = useScaledStyles(baseStyles);
  const { largeText } = useTheme();
  const longWord = Math.max(...props.label.split(/\s+/).map((word) => word.length)) > HALF_WIDTH_WORD;
  // Stacked (large text) cells take their own height; flex: 1 would size them from zero in a column.
  return <View style={largeText ? null : longWord ? styles.footerCellFull : [styles.footerCell, !props.icon && styles.footerCellPlain, { flexGrow: props.label.length }]}><ActionButton {...props} /></View>;
}

/** One action in a `Screen` footer. */
export const FooterAction = ActionCell;

/** A row of `ActionCell`s inside a page; with large text they stack. */
export function ActionRow({ children }: PropsWithChildren) {
  const styles = useScaledStyles(baseStyles);
  const { largeText } = useTheme();
  return <View style={[styles.actionRow, largeText && styles.footerColumnStacked]}>{children}</View>;
}

/** Small supporting label in sentence case. */
export function Label({ children, style, ...props }: TextProps) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return <Text {...props} style={[styles.label, { color: palette.textMuted }, style]}>{children}</Text>;
}

/** A small technical label: mono, capitals, letter-spaced ("FIG. 02 · LOG"). */
export function Tag({ children, color, style }: { children: string; color?: string; style?: StyleProp<TextStyle> }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return <Text style={[styles.tag, { color: color ?? palette.textMuted }, style]}>{children}</Text>;
}

/** Two "+" registration marks at the top-left and bottom-right corners, outside the border. */
export function RegistrationMarks() {
  const styles = useScaledStyles(baseStyles);
  const ink = useInk();
  return (
    <>
      <Text testID="decor-mark" accessible={false} importantForAccessibility="no" style={[styles.mark, styles.markStart, { color: ink }]}>+</Text>
      <Text testID="decor-mark" accessible={false} importantForAccessibility="no" style={[styles.mark, styles.markEnd, { color: ink }]}>+</Text>
    </>
  );
}

/** The dot-grid ground of the pages: one small translucent dot tiled and tinted with the muted text colour. */
export function DotGrid() {
  const { palette } = useTheme();
  return (
    <Image
      testID="decor-dotgrid"
      accessible={false}
      importantForAccessibility="no"
      source={require("../../../assets/images/dot-grid.png")}
      resizeMode="repeat"
      style={[{ width: "100%", height: "100%" }, { tintColor: palette.textMuted }]}
    />
  );
}

export function Title({ children, style, ...props }: TextProps) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return <Text accessibilityRole="header" {...props} style={[styles.title, { color: palette.text }, style]}>{children}</Text>;
}

export function Heading({ children, style, ...props }: TextProps) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return <Text accessibilityRole="header" {...props} style={[styles.heading, { color: palette.text }, style]}>{children}</Text>;
}

export function Body({ children, style, ...props }: TextProps) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return <Text {...props} style={[styles.body, { color: palette.textMuted }, style]}>{children}</Text>;
}

/** Scoreboard numeral: the one loud typographic element of the app. */
export function Numeral({ children, style, ...props }: TextProps) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  // A number never wraps or breaks: in a narrow tile it shrinks to fit its one line instead.
  return <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} {...props} style={[styles.numeral, { color: palette.text }, style]}>{children}</Text>;
}

/** Surfaces are flat in both themes: thin ink lines, no shadow. Kept so call sites need no change. */
export function useSurfaceDepth() {
  return undefined;
}

/**
 * Press feedback for small controls: a quick shrink under the finger. Skipped when the system or the
 * app asks for reduced motion, where only the colour/opacity change remains.
 */
export function usePressScale(amount = 0.94) {
  const { calm } = useMotion();
  return (pressed: boolean) => (calm || !pressed ? undefined : { transform: [{ scale: amount }] });
}

export function Card({ children, style, ...props }: PropsWithChildren<ViewProps>) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const depth = useSurfaceDepth();
  const ink = useInk();
  return <View {...props} style={[styles.card, { backgroundColor: palette.surface, borderColor: ink }, depth, style]}><RegistrationMarks />{children}</View>;
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const ink = useInk();
  return <View style={[styles.sectionTitle, { borderBottomColor: ink }]}><Text accessibilityRole="header" style={[styles.sectionHeading, { color: palette.text }]}>{title}</Text>{action}</View>;
}

/** A real count or measurement, with its label kept beside the value in the reading order. */
export function Metric({ value, label, detail, compact = false }: { value: string | number; label: string; detail?: string; /** Three in a row on a phone. */ compact?: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { largeText } = useTheme();
  const small = compact && !largeText;
  return <View style={[styles.metric, small && styles.metricCompact]}>
    <Numeral style={[styles.metricValue, small && styles.metricValueCompact]}>{value}</Numeral>
    <Label>{label}</Label>
    {detail ? <Body>{detail}</Body> : null}
  </View>;
}

/** Shared progress feedback; counts and the accessible value always agree with the fill. */
export function ProgressMeter({ value, total, label, tone = "accent" }: { value: number; total: number; label: string; tone?: "accent" | "success" }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { calm, ms } = useMotion();
  const max = Number.isFinite(total) ? Math.max(0, total) : 0;
  const now = Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0;
  const pct = max > 0 ? (now / max) * 100 : 0;
  const fillMs = ms(motion.fill);
  const fill = useSharedValue(calm ? pct : 0);
  useEffect(() => {
    if (calm) { fill.value = pct; return; }
    fill.value = withTiming(pct, { duration: fillMs, easing: settleEasing() });
  }, [calm, pct, fillMs, fill]);
  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value}%` }));
  return <View
    accessibilityRole="progressbar"
    accessibilityLabel={label}
    accessibilityValue={{ min: 0, max, now }}
    style={[styles.progressTrack, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}
  >
    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((tick) => <View key={tick} style={[styles.progressTick, { left: `${tick * 10}%`, backgroundColor: palette.border }]} />)}
    <Animated.View style={[styles.progressFill, { backgroundColor: tone === "success" ? palette.success : palette.accentStrong }, fillStyle]} />
  </View>;
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "inverse";

export function ActionButton({ label, accessibilityLabel, onPress, onLongPress, longPressLabel, accessibilityHint, secondary = false, variant, icon, disabled = false, compact = false }: {
  label: string;
  /** Spoken instead of a label shortened for large text. */
  accessibilityLabel?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  longPressLabel?: string;
  accessibilityHint?: string;
  secondary?: boolean;
  variant?: ButtonVariant;
  compact?: boolean;
  icon?: IconName;
  disabled?: boolean;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const kind: ButtonVariant = variant ?? (secondary ? "secondary" : "primary");
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.975);
  const ink = useInk();
  // Latch a single press/long-press per physical touch so holding a button never rapid-fires across state transitions.
  const sawPressInRef = useRef(false);
  const consumedTouchRef = useRef(false);
  const background = kind === "primary" ? palette.accent : kind === "secondary" ? palette.surfaceMuted : kind === "inverse" ? palette.heroText : "transparent";
  const color = kind === "primary" ? palette.accentText : kind === "danger" ? palette.warning : kind === "ghost" ? palette.accentStrong : kind === "inverse" ? palette.hero : palette.text;
  const feedback: FeedbackKind = kind === "primary" ? "medium" : kind === "danger" ? "heavy" : "light";
  const handlePressIn = () => {
    sawPressInRef.current = true;
    consumedTouchRef.current = false;
    onPressIn();
  };
  const handlePressOut = () => {
    onPressOut();
  };
  const handlePress = () => {
    if (sawPressInRef.current && consumedTouchRef.current) return;
    if (sawPressInRef.current) consumedTouchRef.current = true;
    tapFeedback(feedback);
    trackUsage("press", label, { variant: kind });
    onPress?.();
  };
  const handleLongPress = onLongPress
    ? () => {
        if (sawPressInRef.current && consumedTouchRef.current) return;
        if (sawPressInRef.current) consumedTouchRef.current = true;
        onLongPress();
      }
    : undefined;
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        accessibilityHint={accessibilityHint}
        accessibilityActions={onLongPress && longPressLabel ? [{ name: 'longpress', label: longPressLabel }] : undefined}
        onAccessibilityAction={onLongPress ? ({ nativeEvent }) => {
          if (!disabled && nativeEvent.actionName === 'longpress') onLongPress();
        } : undefined}
        disabled={disabled}
        onPressIn={disabled ? undefined : handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
        onLongPress={handleLongPress}
        delayLongPress={400}
        style={({ pressed }) => [
          styles.button,
          largeText && styles.buttonStacked,
          compact && styles.compactButton,
          { minHeight: Math.max(MIN_TOUCH_TARGET, styles.button.minHeight) },
          { backgroundColor: compact && kind === "secondary" ? palette.surface : background, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 },
          kind !== "ghost" && { borderWidth: 1, borderColor: kind === "danger" ? palette.warning : compact ? (kind === "primary" ? palette.accent : palette.border) : ink },
        ]}
      >
        {icon ? <Icon name={icon} size={19} color={color} /> : null}
        {/* Large text: the icon goes above the label, which drops capitals and tracking (about a quarter
            narrower), so long Italian words still fit the button. */}
        {/* A long word ("all'allenamento") in a half-width footer button: the label shrinks until each
            word fits its line rather than being cut. */}
        <Text numberOfLines={largeText ? 4 : 2} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.buttonText, compact && styles.compactButtonText, largeText && styles.buttonTextLarge, { color }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function IconButton({ icon, onPress, label, tone = "muted", size = 40, color: colorOverride, disabled }: {
  icon: IconName;
  onPress: () => void;
  label: string;
  tone?: "muted" | "accent" | "plain";
  size?: number;
  /** Icon colour for plain buttons drawn on a coloured surface. */
  color?: string;
  disabled?: boolean;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette, layoutScale: scale } = useTheme();
  const box = Math.max(MIN_TOUCH_TARGET, Math.round(size * scale));
  const background = tone === "accent" ? palette.accent : tone === "muted" ? palette.surfaceMuted : "transparent";
  const color = colorOverride ?? (tone === "accent" ? palette.accentText : palette.text);
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.92);
  const ink = useInk();
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={disabled !== undefined ? { disabled } : undefined}
        disabled={disabled}
        hitSlop={6}
        onPressIn={disabled ? undefined : onPressIn}
        onPressOut={onPressOut}
        onPress={() => { tapFeedback("light"); trackUsage("press", label); onPress(); }}
        style={({ pressed }) => [styles.iconButton, { width: box, height: box, borderRadius: radii.control, backgroundColor: background, borderWidth: tone === "plain" ? 0 : 1, borderColor: ink, opacity: disabled ? 0.3 : pressed ? 0.75 : 1 }]}
      >
        <Icon name={icon} size={Math.round(size * 0.5)} color={color} />
      </Pressable>
    </Animated.View>
  );
}

/** Page title with an automatic back button on every non-tab screen. */
export function PageHeading({ title, subtitle, action, onTitleLongPress, titleLongPressLabel }: { title: string; subtitle?: string; action?: ReactNode; onTitleLongPress?: () => void; titleLongPressLabel?: string }) {
  const styles = useScaledStyles(baseStyles);
  const { largeText } = useTheme();
  const segments = useSegments();
  const { t } = useTranslation();
  const showBack = segments[0] !== "(tabs)";
  // Screens opened from a link or notification have no history, so back falls through to Today.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/today"));
  return (
    <View style={styles.pageHeading}>
      <View style={[styles.pageTitleRow, largeText && action ? styles.pageTitleStacked : null]}>
        {showBack ? (
          <View style={styles.pageBack}>
            <IconButton icon="arrow-back" tone="plain" label={t("common.back")} onPress={goBack} />
          </View>
        ) : null}
        {onTitleLongPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityHint={titleLongPressLabel}
            onLongPress={onTitleLongPress}
            accessibilityActions={[{ name: "longpress", label: titleLongPressLabel }]}
            onAccessibilityAction={(event) => { if (event.nativeEvent.actionName === "longpress") onTitleLongPress(); }}
            style={styles.pageTitlePress}
          >
            <Title numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.72} style={styles.pageTitle}>{title}</Title>
          </Pressable>
        ) : <Title numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.72} style={styles.pageTitle}>{title}</Title>}
        {action}
      </View>
      {subtitle ? <Body style={styles.pageSubtitle}>{subtitle}</Body> : null}
    </View>
  );
}

export function ListRow({ icon, title, subtitle, value, onPress, onLongPress, longPressLabel, trailing, tint, selected, expanded }: {
  icon?: IconName;
  /** Current value, muted on the right inside the row (before the chevron). */
  value?: string;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Screen-reader name of the long-press action. */
  longPressLabel?: string;
  trailing?: ReactNode;
  tint?: string;
  /** For a list of choices: true marks the current one with a check; false leaves room for it. Leave undefined for a normal row. */
  selected?: boolean;
  /** For a row that opens something under it: whether it is open. */
  expanded?: boolean;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const ink = useInk();
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.985);
  // Large text: the decorative icon gives its width to the title (the title says the same thing).
  const content = (
    <>
      {icon && !largeText ? (
        <View style={[styles.listIcon, { backgroundColor: tint ? `${tint}22` : palette.accentSoft, borderColor: ink }]}>
          <Icon name={icon} size={18} color={tint ?? palette.accentStrong} />
        </View>
      ) : null}
      <View style={styles.listCopy}>
        <Text style={[styles.listTitle, { color: selected ? palette.accentStrong : palette.text }, selected ? styles.listTitleSelected : null]}>{title}</Text>
        {subtitle ? <Text style={[styles.listSubtitle, { color: palette.textMuted }]}>{subtitle}</Text> : null}
        {/* Large text: the value goes under the title, so the title keeps the row's width. */}
        {value && largeText ? <Text style={[styles.listSubtitle, { color: palette.textMuted }]}>{value}</Text> : null}
      </View>
      {value && !largeText ? <Text style={[styles.listValue, { color: palette.textMuted }]}>{value}</Text> : null}
      {selected !== undefined ? (
        <View style={styles.listCheck}>{selected ? <Icon name="checkmark-circle" size={22} color={palette.accentStrong} /> : null}</View>
      ) : expanded !== undefined ? <Chevron open={expanded} color={palette.textMuted} /> : !trailing && onPress ? <Icon name="chevron-forward" size={18} color={palette.textMuted} /> : null}
    </>
  );
  // A custom trailing control (e.g. a favourite toggle) sits beside the pressable area, never inside it.
  return (
    <View style={styles.listRowOuter}>
      {onPress ? (
        <Animated.View style={[styles.flexFill, animatedStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[title, subtitle, value].filter(Boolean).join(", ")}
            accessibilityState={selected !== undefined ? { selected } : expanded !== undefined ? { expanded } : undefined}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            onPress={() => { tapFeedback("light"); trackUsage("press", title); onPress(); }}
            onLongPress={onLongPress}
            accessibilityActions={onLongPress ? [{ name: "longpress", label: longPressLabel }] : undefined}
            onAccessibilityAction={onLongPress ? (event) => { if (event.nativeEvent.actionName === "longpress") onLongPress(); } : undefined}
            style={({ pressed }) => [styles.listRow, { minHeight: Math.max(MIN_TOUCH_TARGET, styles.listRow.minHeight), backgroundColor: pressed ? palette.surfaceMuted : "transparent" }]}
          >
            {content}
          </Pressable>
        </Animated.View>
      ) : <View style={styles.listRow}>{content}</View>}
      {trailing ? <View style={styles.listTrailing}>{trailing}</View> : null}
    </View>
  );
}

/** Compact − value + control for small bounded numbers. */
/**
 * Press handlers for a +/- button: a tap acts once, holding repeats the action and speeds up,
 * so a long range (a 3-minute rest, a 45 s hold) needs one press instead of dozens of taps.
 */
export function useRepeatPress(action: (multiplier: number) => void) {
  const latest = useRef(action);
  useEffect(() => { latest.current = action; });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  useEffect(() => stop, []);
  return {
    onPress: () => { tapFeedback(); latest.current(1); },
    onLongPress: () => {
      stop();
      let ticks = 0;
      timer.current = setInterval(() => { ticks += 1; latest.current(ticks > 8 ? 5 : 1); }, 110);
    },
    onPressOut: stop,
    delayLongPress: 350,
  };
}

function StepperButton({ icon, label, disabled, onStep }: { icon: IconName; label: string; disabled: boolean; onStep: (multiplier: number) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.92);
  const handlers = useRepeatPress(onStep);
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        hitSlop={4}
        disabled={disabled}
        onPressIn={disabled ? undefined : onPressIn}
        onPress={handlers.onPress}
        onLongPress={handlers.onLongPress}
        onPressOut={() => { handlers.onPressOut(); onPressOut(); }}
        delayLongPress={handlers.delayLongPress}
        style={({ pressed }) => [styles.stepperButton, { minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, backgroundColor: palette.surfaceMuted, opacity: disabled ? 0.4 : pressed ? 0.72 : 1 }]}
      >
        <Icon name={icon} size={18} color={palette.text} />
      </Pressable>
    </Animated.View>
  );
}

/**
 * Value with - and + buttons (hold to repeat). With `editable` the value is tappable and typed
 * ("1:30" works when `clock`); `presets` adds one-tap chips for the usual values.
 */
export function Stepper({ label, spokenLabel = label, blank = false, value, display, step = 1, min = 0, max = 999, layout = "column", editable = false, clock = false, presets, presetLabel, onChange }: {
  label: string;
  /** What a screen reader says, when the label alone is not clear (the same one comes up several times). */
  spokenLabel?: string;
  /** Nothing chosen yet: typing starts from an empty field. */
  blank?: boolean;
  /** "row" puts the label on the left and the controls on the right, for stacked settings. */
  layout?: "column" | "row";
  value: number;
  display?: string;
  step?: number;
  min?: number;
  max?: number;
  editable?: boolean;
  /** Typed values are read as m:ss too. */
  clock?: boolean;
  /** Quick values shown as chips under the row. */
  presets?: number[];
  presetLabel?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const clamp = (next: number) => Math.min(max, Math.max(min, Math.round(next * 100) / 100));
  const editor = useRef<NumberEditControl | null>(null);
  // While the number is being typed, buttons step what is typed, and the field shows the result.
  const change = (delta: number) => {
    const typed = editable ? editor.current?.read() ?? null : null;
    const next = clamp((typed ?? value) + delta);
    if (typed !== null && !clock) editor.current?.set(String(next));
    else if (typed !== null) editor.current?.set(null);
    onChange(next);
  };
  const shown = display ?? String(value);
  return (
    <View>
      <View style={layout === "row" ? [styles.stepperRow, largeText && styles.stepperRowStacked] : styles.stepper}>
        <Text style={[layout === "row" ? styles.stepperRowLabel : styles.stepperLabel, { color: layout === "row" ? palette.text : palette.textMuted }]}>{label}</Text>
        <View style={styles.stepperControls}>
          <StepperButton icon="remove" label={`${spokenLabel} −`} disabled={value <= min} onStep={(multiplier) => change(-step * multiplier)} />
          {editable ? (
            <NumberEdit value={value} display={shown} initialDraft={value < 0 || blank ? "" : undefined} clock={clock} integer={!clock && Number.isInteger(step) && Number.isInteger(min)} allowNegative={min < 0} label={spokenLabel} onControl={(control) => { editor.current = control; }} onCommit={(next) => onChange(clamp(next))} style={[styles.stepperValue, styles.stepperInput]} />
          ) : (
            <Text style={styles.stepperValue}>{shown}</Text>
          )}
          <StepperButton icon="add" label={`${spokenLabel} +`} disabled={value >= max} onStep={(multiplier) => change(step * multiplier)} />
        </View>
      </View>
      {presets && presets.length > 0 ? (
        <View style={styles.presetRow}>
          {presets.map((preset) => (
            <Chip key={preset} label={presetLabel ? presetLabel(preset) : String(preset)} selected={value === preset} onPress={() => onChange(clamp(preset))} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * List row with an on/off switch. The whole row is the touch target (the native switch alone is
 * shorter than 48 dp) and one control for screen readers: the row has the switch role and state.
 */
export function SwitchRow({ icon, title, subtitle, value, onChange }: { icon?: IconName; title: string; subtitle?: string; value: boolean; onChange: (value: boolean) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const ink = useInk();
  const toggle = (next: boolean) => { tapFeedback("selection"); trackUsage("toggle", title, { value: next }); onChange(next); };
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityState={{ checked: value }}
      onPress={() => toggle(!value)}
      style={({ pressed }) => [styles.listRow, { minHeight: Math.max(MIN_TOUCH_TARGET, styles.listRow.minHeight), backgroundColor: pressed ? palette.surfaceMuted : "transparent" }]}
    >
      {icon && !largeText ? (
        <View style={[styles.listIcon, { backgroundColor: palette.accentSoft, borderColor: ink }]}>
          <Icon name={icon} size={18} color={palette.accentStrong} />
        </View>
      ) : null}
      <View style={styles.listCopy}>
        <Text style={[styles.listTitle, { color: palette.text }]}>{title}</Text>
        {subtitle ? <Text style={[styles.listSubtitle, { color: palette.textMuted }]}>{subtitle}</Text> : null}
      </View>
      <Switch
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        value={value}
        onValueChange={toggle}
        trackColor={{ false: palette.surfaceMuted, true: palette.accent }}
        thumbColor="#FFFFFF"
        ios_backgroundColor={palette.surfaceMuted}
      />
    </Pressable>
  );
}

/** List row that toggles a checkbox; the whole row is the touch target. */
export function CheckRow({ icon, title, subtitle, checked, onChange, tint }: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  tint?: string;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const accent = tint ?? palette.accent;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      onPress={() => { tapFeedback("selection"); trackUsage("toggle", title, { value: !checked }); onChange(!checked); }}
      style={({ pressed }) => [styles.listRow, { minHeight: Math.max(MIN_TOUCH_TARGET, styles.listRow.minHeight), backgroundColor: pressed ? palette.surfaceMuted : "transparent" }]}
    >
      {icon && !largeText ? (
        <View style={[styles.listIcon, { backgroundColor: tint ? `${tint}22` : palette.accentSoft }]}>
          <Icon name={icon} size={18} color={tint ?? palette.accentStrong} />
        </View>
      ) : null}
      <View style={styles.listCopy}>
        <Text style={[styles.listTitle, { color: palette.text }]}>{title}</Text>
        {subtitle ? <Text style={[styles.listSubtitle, { color: palette.textMuted }]}>{subtitle}</Text> : null}
      </View>
      <View style={[styles.checkbox, { backgroundColor: checked ? accent : "transparent", borderColor: checked ? accent : palette.border }]}>
        {checked ? <Icon name="checkmark" size={16} color={palette.accentText} /> : null}
      </View>
    </Pressable>
  );
}

/** Groups rows into one surface separated by hairlines. */
export function ListGroup({ children }: PropsWithChildren) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const depth = useSurfaceDepth();
  // toArray flattens nested arrays (a mapped list beside fixed rows) and drops false/null.
  const items = Children.toArray(children);
  const ink = useInk();
  return (
    <View style={[styles.listGroup, { backgroundColor: palette.surface, borderColor: ink }, depth]}>
      <RegistrationMarks />
      {items.map((child, index) => (
        <View key={index} style={index > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border } : undefined}>{child}</View>
      ))}
    </View>
  );
}

export function Chip({ label, selected = false, onPress, icon, accessibilityLabel }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName; accessibilityLabel?: string }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const color = selected ? palette.accentStrong : palette.textMuted;
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.96);
  const ink = useInk();
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected }}
        hitSlop={4}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onPress={() => { tapFeedback("selection"); trackUsage("press", label, { selected: !selected }); onPress?.(); }}
        style={({ pressed }) => [styles.chip, { minHeight: MIN_TOUCH_TARGET, backgroundColor: selected ? palette.accentSoft : palette.surface, borderColor: selected ? palette.accentStrong : ink, opacity: pressed ? 0.8 : 1 }]}
      >
        {icon ? <Icon name={icon} size={14} color={color} /> : null}
        <Text style={[styles.chipText, { color }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const depth = useSurfaceDepth();
  const ink = useInk();
  return (
    <View style={[styles.empty, { backgroundColor: palette.surface, borderColor: ink }, depth]}>
      <RegistrationMarks />
      <View style={[styles.emptyIcon, { backgroundColor: palette.accentSoft, borderColor: ink }]}><Icon name={icon} size={24} color={palette.accentStrong} /></View>
      <Heading style={styles.center}>{title}</Heading>
      <Body style={styles.center}>{body}</Body>
      {action}
    </View>
  );
}

export function SegmentedControl<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const { calm } = useMotion();
  // Large text: options wrap two per row (or one per row when only two) and their labels may wrap too.
  // More than five options never fit one row at 48 dp each: they wrap four per row at any size.
  const many = options.length > 5;
  const stacked = (largeText && options.length > 1) || many;
  // A long word ("Panoramica") does not fit half a row at large sizes: one option per row instead.
  const longWord = options.some((option) => option.label.split(/\s+/).some((word) => word.length > HALF_WIDTH_WORD));
  const ink = useInk();
  const [width, setWidth] = useState(0);
  const activeIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const innerWidth = Math.max(0, width - 10);
  const gap = 4;
  const optionWidth = options.length > 0 ? Math.max(0, (innerWidth - gap * (options.length - 1)) / options.length) : 0;
  const indicatorX = useSharedValue(0);
  const useSlidingPill = !stacked && optionWidth > 0;
  useEffect(() => {
    if (!useSlidingPill) return;
    const target = activeIndex * (optionWidth + gap);
    indicatorX.value = calm ? target : withSpring(target, motion.slide);
  }, [useSlidingPill, activeIndex, optionWidth, calm, indicatorX]);
  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
  }));
  return (
    <View
      onLayout={!stacked ? (event) => setWidth(event.nativeEvent.layout.width) : undefined}
      style={[styles.segment, stacked && styles.segmentWrap, { backgroundColor: palette.surfaceMuted, borderColor: ink }]}
    >
      {useSlidingPill ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.segmentIndicator,
            { width: optionWidth, backgroundColor: ink },
            indicatorStyle,
          ]}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => { tapFeedback("selection"); trackUsage("press", option.label, { value: option.value }); onChange(option.value); }}
            style={({ pressed }) => [styles.segmentOption, stacked && (options.length === 2 || (longWord && !many) ? styles.segmentFull : many && !largeText ? styles.segmentQuarter : styles.segmentHalf), { minHeight: MIN_TOUCH_TARGET, opacity: pressed ? 0.8 : 1 }, selected && !useSlidingPill && { backgroundColor: ink }]}
          >
            <Text numberOfLines={stacked ? 2 : 1} adjustsFontSizeToFit={!stacked} minimumFontScale={0.7} style={[styles.segmentText, { color: selected ? palette.surface : palette.textMuted }]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A tinted block that keeps related settings together inside a sheet; `title` names the group. */
export function MenuGroup({ title, children }: PropsWithChildren<{ title?: string }>) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <View style={[styles.menuGroup, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
      {title ? <Text accessibilityRole="header" style={[styles.menuGroupTitle, { color: palette.text }]}>{title}</Text> : null}
      {children}
    </View>
  );
}

/** A list of actions as one block of rows (icon, label), instead of a stack of full-width buttons. */
export function MenuList({ children }: PropsWithChildren) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return <View style={[styles.menuList, { borderColor: palette.border, backgroundColor: palette.border }]}>{children}</View>;
}

export function MenuRow({ icon, label, onPress, tone = "default", value, chevron = false }: { icon?: IconName; label: string; onPress: () => void; tone?: "default" | "danger"; /** Current value, shown muted on the right. */ value?: string; /** A trailing chevron: the row opens another view. */ chevron?: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.985);
  const color = tone === "danger" ? palette.warning : palette.text;
  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value ? `${label}, ${value}` : label}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onPress={() => { tapFeedback("light"); trackUsage("press", label, { tone }); onPress(); }}
        style={({ pressed }) => [styles.menuRow, { minHeight: Math.max(MIN_TOUCH_TARGET, styles.menuRow.minHeight), backgroundColor: pressed ? palette.surfaceMuted : palette.surface }]}
      >
        {icon ? <Icon name={icon} size={20} color={tone === "danger" ? palette.warning : palette.accentStrong} /> : null}
        {value && largeText ? (
          <View style={styles.menuRowLabel}>
            <Text style={[styles.menuRowLabelText, { color }]}>{label}</Text>
            <Text style={[styles.menuRowValueStacked, { color: palette.textMuted }]}>{value}</Text>
          </View>
        ) : <Text style={[styles.menuRowLabel, { color }]}>{label}</Text>}
        {value && !largeText ? <Text style={[styles.menuRowValue, { color: palette.textMuted }]}>{value}</Text> : null}
        {chevron ? <Icon name="chevron-forward" size={18} color={palette.textMuted} /> : null}
      </Pressable>
    </Animated.View>
  );
}

/** A menu row with an on/off switch; the whole row toggles it. */
export function MenuSwitchRow({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { calm } = useMotion();
  const progress = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    progress.value = calm ? (value ? 1 : 0) : withSpring(value ? 1 : 0, motion.slide);
  }, [value, calm, progress]);
  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * 16 }],
  }));
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => { tapFeedback("selection"); trackUsage("toggle", label, { value: !value }); onChange(!value); }}
      style={({ pressed }) => [styles.menuRow, { minHeight: Math.max(MIN_TOUCH_TARGET, styles.menuRow.minHeight), backgroundColor: pressed ? palette.surfaceMuted : palette.surface }]}
    >
      <Text style={[styles.menuRowLabel, { color: palette.text }]}>{label}</Text>
      <View style={[styles.menuSwitch, { backgroundColor: value ? palette.accent : palette.textMuted }]}>
        <Animated.View style={[styles.menuSwitchKnob, { backgroundColor: palette.surface }, knobStyle]} />
      </View>
    </Pressable>
  );
}

/** Actions as a grid of tiles (icon over label): one tap each, all in view at once. */
export function MenuGrid({ children }: PropsWithChildren) {
  const styles = useScaledStyles(baseStyles);
  return <View style={styles.menuGrid}>{children}</View>;
}

export function MenuTile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.96);
  return (
    <Animated.View style={[styles.menuTile, largeText && styles.menuTileLarge, { backgroundColor: palette.surfaceMuted }, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onPress={() => { tapFeedback("light"); trackUsage("press", label); onPress(); }}
        style={({ pressed }) => [styles.menuTileInner, { opacity: pressed ? 0.8 : 1 }]}
      >
        <Icon name={icon} size={22} color={palette.accentStrong} />
        <Text style={[styles.menuTileLabel, { color: palette.text }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Keeps what it showed last once `open` is off. Screens clear a sheet's data to close it, so without this the sheet
 * would empty itself while it leaves.
 */
class WhileOpen extends Component<PropsWithChildren<{ open: boolean }>> {
  shouldComponentUpdate(next: { open: boolean }) { return next.open; }
  render() { return this.props.children; }
}

/** Bottom sheet for confirmations and short choices; works the same on web and native. */
export function Sheet({ visible, onClose, title, subtitle, headerAction, body, children, footer, compact = false, contentKey }: PropsWithChildren<{ /** The main action, below the part that scrolls: always on screen. */ footer?: ReactNode; compact?: boolean; /** A sheet with several pages: another key starts the next one from its top. */ contentKey?: string; visible: boolean; onClose: () => void; title: string; /** A quiet line under the title (mono, muted). */ subtitle?: string; /** One control beside the close button (e.g. a "more" menu). */ headerAction?: ReactNode; body?: string }>) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const ink = useInk();
  const insets = useAppInsets();
  const { calm, fast, ms } = useMotion();
  const dragY = useSharedValue(0);
  const enterY = useSharedValue(calm ? 0 : 120);
  const backdropOpacity = useSharedValue(calm ? 1 : 0);
  const [wasVisible, setWasVisible] = useState(visible);
  const [dismissed, setDismissed] = useState(false);
  // Closed but still on its way out. Dragged off, it is already gone; calm, it just disappears.
  const [leaving, setLeaving] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    setLeaving(!visible && !calm && !dismissed);
    if (visible) {
      setDismissed(false);
      trackUsage("sheet", title);
    }
  }
  const enterMs = ms(motion.enter);
  const exitMs = ms(motion.exit);
  useEffect(() => {
    if (!visible) return;
    dragY.value = 0;
    if (calm) {
      enterY.value = 0;
      backdropOpacity.value = 1;
      return;
    }
    backdropOpacity.value = 0;
    backdropOpacity.value = withTiming(1, { duration: enterMs, easing: settleEasing() });
    enterY.value = 120;
    enterY.value = fast ? withTiming(0, { duration: enterMs, easing: settleEasing() }) : withSpring(0, motion.settle);
  }, [visible, calm, fast, enterMs, dragY, enterY, backdropOpacity]);
  useEffect(() => {
    if (!leaving) return;
    const done = () => setLeaving(false);
    setShared(enterY, withTiming(80, { duration: exitMs, easing: Easing.in(Easing.cubic) }));
    setShared(backdropOpacity, withTiming(0, { duration: exitMs, easing: Easing.out(Easing.cubic) }, () => {
      "worklet";
      runOnJS(done)();
    }));
    // An invisible sheet would swallow every tap: it goes even if the animation never reports its end.
    const timer = setTimeout(done, exitMs + 200);
    return () => clearTimeout(timer);
  }, [leaving, exitMs, enterY, backdropOpacity]);
  useEffect(() => {
    if (dismissed && visible) onClose();
  }, [dismissed, visible, onClose]);
  const dismiss = useCallback(() => {
    setDismissed(true);
  }, []);
  const panGesture = useMemo(() => (
    Gesture.Pan()
      .activeOffsetY(6)
      .onUpdate((event) => {
        "worklet";
        setShared(dragY, event.translationY < 0 ? event.translationY * 0.15 : event.translationY);
      })
      .onEnd((event) => {
        "worklet";
        if (event.translationY > 80 || event.velocityY > 600) {
          if (calm) {
            runOnJS(dismiss)();
            return;
          }
          setShared(dragY, withTiming(420, { duration: exitMs, easing: Easing.out(Easing.cubic) }, (finished) => {
            if (finished) runOnJS(dismiss)();
          }));
        } else {
          setShared(dragY, calm ? 0 : withSpring(0, motion.settle));
        }
      })
  ), [calm, exitMs, dragY, dismiss]);
  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: enterY.value + dragY.value }],
  }));
  const backdropAnimatedStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value * Math.max(0, 1 - Math.max(0, dragY.value) / 360),
  }));
  return (
    // Translucent bars give the keyboard controller correct coordinates inside an edge-to-edge Modal.
    <Modal visible={visible || leaving} transparent animationType="none" onRequestClose={leaving ? undefined : onClose} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={styles.flexFill}>
        <KeyboardLift style={styles.flexFill}>
          <Animated.View pointerEvents={leaving ? "none" : "auto"} style={[styles.sheetBackdrop, compact && styles.compactSheetBackdrop, { paddingTop: insets.top + 12 }, backdropAnimatedStyle]}>
            {/* A sibling of the sheet, not its parent: content inside a button breaks screen readers and web. */}
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.close")} style={StyleSheet.absoluteFill} onPress={onClose} />
            <Animated.View style={[styles.sheet, { backgroundColor: palette.surface, borderTopColor: ink, paddingBottom: insets.bottom + 20, maxHeight: "100%" }, sheetAnimatedStyle]}>
              <GestureDetector gesture={panGesture}>
                <View collapsable={false}>
                  {compact ? null : <View style={[styles.sheetHandle, { backgroundColor: palette.border }]} />}
                  <WhileOpen open={visible}>
                    <View style={styles.sheetHeading}>
                      <View style={styles.sheetTitleBlock}>
                        <Heading style={[styles.sheetTitle, compact && styles.compactSheetTitle]}>{title}</Heading>
                        {subtitle ? <Text style={[styles.sheetSubtitle, compact && styles.compactSheetSubtitle, { color: palette.textMuted }]}>{subtitle}</Text> : null}
                      </View>
                      {headerAction}
                      {compact ? null : <IconButton icon="close" label={t("common.close")} tone="plain" onPress={onClose} />}
                    </View>
                  </WhileOpen>
                </View>
              </GestureDetector>
              <ScrollView key={contentKey} nestedScrollEnabled bounces={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetContent}>
                <WhileOpen open={visible}>
                  {body ? <Body>{body}</Body> : null}
                  <View style={styles.sheetActions}>{children}</View>
                </WhileOpen>
              </ScrollView>
              {footer ? <WhileOpen open={visible}>{footer}</WhileOpen> : null}
            </Animated.View>
          </Animated.View>
        </KeyboardLift>
      </GestureHandlerRootView>
    </Modal>
  );
}

/** Pause in typing after which a field saves on its own. */
export const AUTOSAVE_DELAY_MS = 400;

/**
 * A number shown as text that turns into a numeric field when tapped, so a value can be typed
 * instead of stepped. With `clock`, "1:30" is accepted as 90 seconds. Invalid input is discarded.
 */
/** Lets buttons next to a `NumberEdit` step the number being typed instead of the saved one. */
export type NumberEditControl = {
  /** The typed number while the field is open; null when closed or not a number yet. */
  read: () => number | null;
  /** Replaces the typed text (field stays open); with no text, closes the field. */
  set: (text: string | null) => void;
};

/** A duration as the digits typed on the number pad: 90 s is "130" (1:30), 45 s is "45". */
function clockDigits(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return total < 60 ? String(total) : `${Math.floor(total / 60)}${String(total % 60).padStart(2, "0")}`;
}

export function NumberEdit({ value, display, label, onCommit, onLongPress, initialDraft, clock = false, integer = false, allowNegative = false, disabled = false, fitDisplay = false, style, onControl }: {
  value: number;
  /** Text shown while not editing, e.g. "1:05". */
  display: string;
  /** Accessible name, e.g. "Reps, set 2". */
  label: string;
  onCommit: (value: number) => void;
  /** Held press on the value, so a parent row can offer its own menu from here too. */
  onLongPress?: () => void;
  /** What the field starts with when tapped, when that differs from the value (e.g. a placeholder value). */
  initialDraft?: string;
  clock?: boolean;
  /** Whole numbers only (reps, sets): the number pad without a decimal separator. */
  integer?: boolean;
  allowNegative?: boolean;
  disabled?: boolean;
  fitDisplay?: boolean;
  style?: TextProps["style"];
  /** Called after every render with the controls, for buttons that step the typed number. */
  onControl?: (control: NumberEditControl) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  // Typing saves after a short pause rather than on every keystroke (each save reloads the workout);
  // leaving the field, or the screen, saves at once.
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; value: number } | null>(null);
  const saved = useRef<number | null>(null);
  const commitValue = (next: number) => {
    if (next === value || next === saved.current) return;
    saved.current = next;
    onCommit(next);
  };
  const flush = () => {
    const waiting = pending.current;
    if (!waiting) return;
    clearTimeout(waiting.timer);
    pending.current = null;
    commitValue(waiting.value);
  };
  const flushRef = useRef(flush);
  useEffect(() => { flushRef.current = flush; });
  useEffect(() => () => flushRef.current(), []);
  useEffect(() => {
    draftRef.current = draft;
    onControl?.({
      read: () => (draftRef.current === null ? null : parseNumberInput(draftRef.current, clock)),
      set: (text) => {
        if (pending.current) { clearTimeout(pending.current.timer); pending.current = null; }
        saved.current = null;
        draftRef.current = text;
        setDraft(text);
      },
    });
  });
  const commit = () => {
    if (draft === null) return;
    const parsed = parseNumberInput(draft, clock);
    if (pending.current) { clearTimeout(pending.current.timer); pending.current = null; }
    setDraft(null);
    saved.current = null;
    if (parsed === null || (!allowNegative && parsed < 0)) return;
    if (parsed !== value) onCommit(parsed);
  };
  if (draft !== null) {
    return (
      <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE}
        accessibilityLabel={label}
        autoFocus
        selectTextOnFocus
        // Digits only, never the full keyboard: durations and whole numbers get the plain number pad, the rest the decimal one.
        // A negative value (band assistance) comes from the − button, as no number pad has a minus.
        keyboardType={clock || integer ? "number-pad" : "decimal-pad"}
        value={draft}
        // Saved shortly after typing stops, so a value counts even if the field is never confirmed.
        onChangeText={(input) => {
          // Only numbers get in, whatever the keyboard or a paste offers.
          const text = sanitizeNumberInput(input, { clock, integer });
          setDraft(text);
          const parsed = parseNumberInput(text, clock);
          if (pending.current) clearTimeout(pending.current.timer);
          pending.current = parsed !== null && (allowNegative || parsed >= 0)
            ? { value: parsed, timer: setTimeout(flush, AUTOSAVE_DELAY_MS) }
            : null;
        }}
        onBlur={commit}
        onSubmitEditing={commit}
        returnKeyType="done"
        style={[styles.numberInput, { color: palette.text, backgroundColor: palette.surfaceMuted, borderColor: palette.accentStrong }, style]}
      />
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={disabled ? undefined : display}
      disabled={disabled}
      hitSlop={6}
      onPress={() => { tapFeedback(); setDraft(initialDraft ?? (clock ? clockDigits(value) : String(value))); }}
      onLongPress={onLongPress}
      delayLongPress={450}
      // The value is the touch target: at least 48 dp tall whatever its text size (hitSlop adds the width).
      style={pressable(styles.numberEditTarget)}
    >
      <Text
        numberOfLines={fitDisplay ? 1 : undefined}
        adjustsFontSizeToFit={fitDisplay}
        minimumFontScale={fitDisplay ? 0.5 : undefined}
        style={style}
      >
        {display}
      </Text>
    </Pressable>
  );
}

/**
 * Short message at the bottom of the screen with an optional action (e.g. "Restore"). It stays clear
 * of the navigation bar and of any bar the screen shows above it (`bottomOffset`), hides itself
 * after a few seconds, and can always be swiped away sideways.
 */
export function Toast({ message, actionLabel, onAction, onHide, bottomOffset = 0 }: {
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
  onHide: () => void;
  bottomOffset?: number;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const insets = useAppInsets();
  const { calm, ms } = useMotion();
  // Dismissed (swiped, timed out or escaped) for the message on screen; a new message starts fresh. This is state,
  // not a call to onHide: screens pass a new onHide on every render (a running clock renders four times a second),
  // and depending on it would restart the timer and rebuild the swipe mid-drag.
  const [shown, setShown] = useState(message);
  const [gone, setGone] = useState(false);
  // What a toast on its way out still says: the screen has already cleared the message.
  const [last, setLast] = useState<{ message: string; actionLabel?: string } | null>(null);
  if (message !== shown) {
    setLast(message === null && shown !== null && !calm ? { message: shown, actionLabel } : null);
    setShown(message);
    setGone(false);
  }
  const enterMs = ms(motion.enter);
  const exitMs = ms(motion.exit);
  useEffect(() => { if (gone && message !== null) onHide(); }, [gone, message, onHide]);
  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(() => setGone(true), 8000);
    return () => clearTimeout(timer);
  }, [message]);
  // Every toast can be swiped away sideways (or flicked); a short drag springs back. It takes a sideways move
  // before the action button or a scrolling parent does, and keeps it until the finger lifts.
  const dragX = useSharedValue(0);
  const enterY = useSharedValue(calm ? 0 : 16);
  const enterOpacity = useSharedValue(calm ? 1 : 0);
  useEffect(() => {
    if (message === null) return;
    dragX.value = 0;
    if (calm) {
      enterY.value = 0;
      enterOpacity.value = 1;
      return;
    }
    enterY.value = 16;
    enterOpacity.value = 0;
    enterY.value = withSpring(0, motion.settle);
    enterOpacity.value = withTiming(1, { duration: enterMs, easing: settleEasing() });
  }, [message, calm, enterMs, dragX, enterY, enterOpacity]);
  useEffect(() => {
    if (!last) return;
    const done = () => setLast(null);
    setShared(enterY, withTiming(12, { duration: exitMs, easing: Easing.in(Easing.cubic) }));
    setShared(enterOpacity, withTiming(0, { duration: exitMs, easing: Easing.out(Easing.cubic) }, () => {
      "worklet";
      runOnJS(done)();
    }));
    const timer = setTimeout(done, exitMs + 200);
    return () => clearTimeout(timer);
  }, [last, exitMs, enterY, enterOpacity]);
  const dismiss = useCallback(() => {
    setGone(true);
  }, []);
  const panGesture = useMemo(() => (
    Gesture.Pan()
      .activeOffsetX([-8, 8])
      .failOffsetY([-12, 12])
      .onUpdate((event) => {
        "worklet";
        setShared(dragX, event.translationX);
      })
      .onEnd((event) => {
        "worklet";
        if (Math.abs(event.translationX) > 80 || Math.abs(event.velocityX) > 600) {
          if (calm) {
            runOnJS(dismiss)();
            return;
          }
          const dir = event.translationX !== 0 ? Math.sign(event.translationX) : Math.sign(event.velocityX || 1);
          setShared(dragX, withTiming(dir * 500, { duration: exitMs, easing: Easing.out(Easing.cubic) }, (finished) => {
            if (finished) runOnJS(dismiss)();
          }));
        } else {
          setShared(dragX, calm ? 0 : withSpring(0, motion.settle));
        }
      })
  ), [calm, exitMs, dragX, dismiss]);
  const toastAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dragX.value }, { translateY: enterY.value }],
    opacity: enterOpacity.value * Math.max(0.2, 1 - (Math.abs(dragX.value) / 300) * 0.8),
  }));
  const text = message ?? last?.message;
  if (text === undefined) return null;
  const action = message === null ? last?.actionLabel : actionLabel;
  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        pointerEvents={message === null ? "none" : "auto"}
        accessibilityLiveRegion="polite"
        accessibilityActions={[{ name: "escape", label: "dismiss" }]}
        onAccessibilityEscape={() => setGone(true)}
        style={[styles.toast, { bottom: insets.bottom + 16 + bottomOffset, backgroundColor: palette.text, borderColor: palette.surface }, toastAnimatedStyle]}
      >
        <Text style={[styles.toastText, { color: palette.background }]}>{text}</Text>
        {action && onAction ? (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => { tapFeedback("light"); onAction(); onHide(); }} style={pressable(styles.toastAction)}>
            <Text style={[styles.toastActionText, { color: palette.accentSoft }]}>{action}</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

/** Labelled text input with an optional hint, error message, and inline clear button. */
export function TextField({ label, hint, error, style, multiline, clearable = false, onFocus, onBlur, ...props }: TextInputProps & { label?: string; hint?: string; error?: string | null; clearable?: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, layoutScale: scale } = useTheme();
  const [focused, setFocused] = useState(false);
  const ink = useInk();
  const borderColor = error ? palette.warning : focused ? palette.accentStrong : ink;
  const wrapClearable = clearable && !multiline && typeof props.onChangeText === "function";
  const showClear = wrapClearable && typeof props.value === "string" && props.value.length > 0;
  const minHeight = Math.max(MIN_TOUCH_TARGET, multiline ? styles.inputMultiline.minHeight : styles.input.minHeight);

  const input = (
    <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE}
      accessibilityLabel={label ?? props.placeholder}
      placeholderTextColor={palette.textMuted}
      multiline={multiline}
      textAlignVertical={multiline ? "top" : "center"}
      {...props}
      onFocus={(event) => { setFocused(true); onFocus?.(event); }}
      onBlur={(event) => { setFocused(false); onBlur?.(event); }}
      style={wrapClearable ? [
        styles.inputInner,
        { minHeight: MIN_TOUCH_TARGET, color: palette.text, fontSize: 16 * scale },
        style,
      ] : [
        styles.input,
        multiline && styles.inputMultiline,
        { minHeight, backgroundColor: palette.surface, borderColor, color: palette.text, fontSize: 16 * scale },
        style,
      ]}
    />
  );

  return (
    <View style={styles.field}>
      {label ? <Label>{label}</Label> : null}
      {wrapClearable ? (
        <View style={[styles.inputWrap, { minHeight, backgroundColor: palette.surface, borderColor }]}>
          {input}
          {showClear ? <IconButton icon="close-circle" tone="plain" size={40} label={t("common.clear")} onPress={() => props.onChangeText?.("")} /> : null}
        </View>
      ) : input}
      {error ? <Text style={[styles.fieldNote, { color: palette.warning }]}>{error}</Text> : hint ? <Text style={[styles.fieldNote, { color: palette.textMuted }]}>{hint}</Text> : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  flexFill: { flex: 1 },
  toast: { userSelect: "none", position: "absolute", left: 16, right: 16, minHeight: 48, borderRadius: radii.control, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4, borderWidth: 1 },
  toastText: { flexGrow: 1, flexShrink: 1, flexBasis: 180, fontFamily: fonts.medium, fontSize: 15 },
  toastAction: { marginLeft: "auto", paddingHorizontal: 6, paddingVertical: 6 },
  toastActionText: { fontFamily: fonts.semibold, fontSize: 15 },
  numberInput: { minWidth: 64, minHeight: 40, borderRadius: radii.control, borderWidth: 2, textAlign: "center", fontFamily: fonts.display, fontSize: 22, paddingHorizontal: 6, paddingVertical: 0 },
  statusScrim: { position: "absolute", top: 0, left: 0, right: 0 },
  numberEditTarget: { minHeight: MIN_TOUCH_TARGET, justifyContent: "center" },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md, paddingHorizontal: spacing.page, alignItems: "center" },
  footerColumn: { width: "100%", maxWidth: 640, flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  footerColumnStacked: { flexDirection: "column", flexWrap: "nowrap", alignItems: "stretch" },
  // The basis is what a button needs around its label; the rest of the row is shared by label length.
  footerCell: { flexShrink: 1, flexBasis: 56 },
  footerCellPlain: { flexBasis: 28 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  footerCellFull: { flexBasis: "100%" },
  footerScroll: { width: "100%", flexGrow: 0 },
  footerColumnFirst: { marginBottom: spacing.md },
  footerAccessoryLast: { marginBottom: 0 },
  footerContent: { alignItems: "center" },
  footerAccessory: { width: "100%", maxWidth: 640, marginBottom: spacing.md },
  stepper: { gap: 4, alignItems: "center" },
  stepperLabel: { fontFamily: fonts.medium, fontSize: 12 },
  stepperRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 40 },
  // Large text: the label takes its own line above the − value + controls.
  stepperRowStacked: { flexDirection: "column", alignItems: "flex-start", gap: 6 },
  stepperRowLabel: { flex: 1, fontFamily: fonts.medium, fontSize: 15 },
  stepperControls: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  stepperButton: { width: 44, height: 44, borderRadius: radii.control, alignItems: "center", justifyContent: "center" },
  presetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 6, paddingBottom: 4 },
  // A browser would give the field its own wide default and push the buttons out of the row.
  stepperInput: Platform.OS === "web" ? { maxWidth: 110 } : {},
  stepperValue: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, minWidth: 52, textAlign: "center", fontVariant: ["tabular-nums"] },
  field: { gap: 6 },
  input: { minHeight: 48, borderRadius: radii.control, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 10, fontFamily: fonts.body, fontSize: 16, outlineWidth: 0 },
  inputWrap: { minHeight: 48, borderRadius: radii.control, borderWidth: 1.5, paddingLeft: 14, paddingRight: 4, flexDirection: "row", alignItems: "center", gap: 4 },
  inputInner: { flex: 1, paddingVertical: 10, fontFamily: fonts.body, fontSize: 16, outlineWidth: 0 },
  inputMultiline: { minHeight: 72, paddingTop: 10, paddingBottom: 10 },
  fieldNote: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  compactButton: { borderRadius: 4, paddingHorizontal: 12 },
  compactButtonText: { textTransform: "none", letterSpacing: 0, fontFamily: fonts.semibold, fontSize: 14 },
  compactSheetBackdrop: { backgroundColor: "rgba(17, 31, 43, 0.40)" },
  compactSheetTitle: { textTransform: "none", fontSize: 27, lineHeight: 31 },
  compactSheetSubtitle: { textTransform: "none", letterSpacing: 0, fontFamily: fonts.body, fontSize: 13 },
  sheetBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(10, 18, 26, 0.6)" },
  sheet: { borderTopLeftRadius: radii.sheet, borderTopRightRadius: radii.sheet, borderTopWidth: 1, paddingHorizontal: spacing.page, paddingTop: 12, gap: 10, width: "100%", maxWidth: 640, alignSelf: "center" },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginBottom: 8 },
  sheetHeading: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  sheetTitleBlock: { flex: 1, minWidth: 0, gap: 2 },
  sheetTitle: { fontFamily: fonts.display, fontSize: 24, lineHeight: 28 },
  sheetSubtitle: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16, letterSpacing: 1, textTransform: "uppercase" },
  menuGroup: { borderRadius: radii.surface, borderWidth: StyleSheet.hairlineWidth, padding: spacing.md, gap: spacing.md },
  menuGroupTitle: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  menuList: { borderRadius: radii.surface, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden", gap: StyleSheet.hairlineWidth },
  menuRow: { minHeight: MIN_TOUCH_TARGET, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  menuRowLabel: { flex: 1, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  listValue: { flexShrink: 1, maxWidth: "45%", textAlign: "right", fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  menuRowLabelText: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  menuRowValueStacked: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  menuRowValue: { flexShrink: 1, maxWidth: "45%", textAlign: "right", fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  menuSwitch: { width: 44, height: 26, borderRadius: radii.control, padding: 3, justifyContent: "center" },
  menuSwitchKnob: { width: 20, height: 20, borderRadius: radii.small },
  menuGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  menuTile: { flexGrow: 0, flexBasis: "31.5%", minHeight: 64, borderRadius: radii.surface, overflow: "hidden" },
  menuTileInner: { flex: 1, width: "100%", paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, alignItems: "center", justifyContent: "center", gap: spacing.xs },
  menuTileLarge: { flexBasis: "48%" },
  menuTileLabel: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 17, textAlign: "center" },
  sheetContent: { gap: 10 },
  sheetActions: { gap: 10, marginTop: 8 },
  screen: { paddingHorizontal: spacing.page, alignItems: "center" },
  column: { width: "100%", maxWidth: 640, gap: spacing.md },
  pageHeading: { gap: spacing.sm },
  pageBack: { marginLeft: -12, marginRight: -4 },
  pageTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  pageTitle: { flex: 1 },
  // Large text: the heading's action moves under the title instead of squeezing it.
  pageTitleStacked: { flexDirection: "column", alignItems: "flex-start" },
  pageTitlePress: { flex: 1 },
  pageSubtitle: { fontSize: 15, lineHeight: 22 },
  title: { fontFamily: fonts.display, ...typeScale.title, textTransform: "uppercase" },
  heading: { fontFamily: fonts.display, ...typeScale.heading, textTransform: "uppercase" },
  label: { flexShrink: 1, fontFamily: fonts.medium, ...typeScale.label },
  body: { fontFamily: fonts.body, ...typeScale.body },
  numeral: { fontFamily: fonts.monoBold, ...typeScale.metric, fontVariant: ["tabular-nums"] },
  // Metrics share a row and wrap one per line when their labels would not fit side by side.
  metric: { flexGrow: 1, flexShrink: 1, flexBasis: 120, gap: spacing.xs },
  metricValue: { fontSize: 32, lineHeight: 36 },
  metricCompact: { flexBasis: 72 },
  metricValueCompact: { fontSize: 26, lineHeight: 32 },
  progressTrack: { height: 12, borderRadius: radii.pill, borderWidth: 1, overflow: "hidden" },
  progressTick: { position: "absolute", top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  progressFill: { height: "100%", borderRadius: radii.pill },
  card: { borderWidth: 1, borderRadius: radii.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.sm },
  // An action that does not fit beside the heading wraps under it.
  sectionTitle: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: spacing.md, marginTop: spacing.xs, paddingBottom: spacing.xs, borderBottomWidth: 1 },
  sectionHeading: { flexGrow: 1, flexShrink: 1, flexBasis: 160, fontFamily: fonts.monoSemibold, fontSize: 13, lineHeight: 20, letterSpacing: 1.4, textTransform: "uppercase" },
  button: { minHeight: 48, borderRadius: radii.control, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 9 },
  buttonStacked: { flexDirection: "column", gap: 4 },
  buttonTextLarge: { textTransform: "none", letterSpacing: 0, alignSelf: "stretch" },
  buttonText: { flexShrink: 1, textAlign: "center", fontFamily: fonts.display, fontSize: 17, lineHeight: 20, letterSpacing: 0.6, textTransform: "uppercase" },
  iconButton: { alignItems: "center", justifyContent: "center" },
  listGroup: { borderRadius: radii.surface, borderWidth: 1 },
  listRowOuter: { flexDirection: "row", alignItems: "center" },
  listRow: { flex: 1, minHeight: 52, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: "row", alignItems: "center", gap: spacing.md },
  listTrailing: { flexShrink: 0, paddingRight: 10, paddingLeft: 4 },
  listIcon: { width: 32, height: 32, borderWidth: 1, borderRadius: radii.control, alignItems: "center", justifyContent: "center" },
  listCopy: { flex: 1, minWidth: 0, gap: 2 },
  checkbox: { width: 26, height: 26, borderRadius: radii.control, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  listTitle: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  listTitleSelected: { fontFamily: fonts.semibold },
  listCheck: { width: 22, alignItems: "center" },
  listSubtitle: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  chip: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radii.control, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  chipText: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 20, textTransform: "uppercase" },
  empty: { borderWidth: 1, borderRadius: radii.surface, padding: spacing.lg, alignItems: "center", gap: spacing.md },
  emptyIcon: { width: 44, height: 44, borderWidth: 1, borderRadius: radii.control, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  center: { textAlign: "center" },
  segment: { position: "relative", flexDirection: "row", borderRadius: radii.surface, borderWidth: 1, padding: 4, gap: 4 },
  segmentIndicator: { position: "absolute", left: 4, top: 4, bottom: 4, borderRadius: radii.control },
  segmentOption: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 6, paddingVertical: 10, alignItems: "center", justifyContent: "center", borderRadius: radii.control },
  segmentWrap: { flexWrap: "wrap" },
  segmentHalf: { flexBasis: "47%", flexGrow: 1 },
  segmentQuarter: { flexBasis: "22%", flexGrow: 1 },
  segmentFull: { flexBasis: "100%" },
  tag: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase" },
  mark: { position: "absolute", fontFamily: fonts.monoSemibold, fontSize: 14, lineHeight: 14 },
  markStart: { left: -instrument.mark, top: -instrument.mark - 1 },
  markEnd: { right: -instrument.mark, bottom: -instrument.mark - 1 },
  segmentText: { fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 20, textAlign: "center", textTransform: "uppercase" },
});
