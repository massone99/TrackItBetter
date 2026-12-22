/** Shared native UI measurements. Layout values follow the user's interface scale. */
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, section: 24, page: 16 } as const;

/**
 * Depth: a soft, low shadow that lifts surfaces off the page in the light theme. In the dark theme
 * shadows disappear against the background, so surfaces keep their border and tonal step instead.
 */
export const elevation = {
  surface: { shadowColor: '#1C2330', shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
} as const;

/** Squared look: every corner is 4 dp (pill and sheet included), small details 2 dp. */
export const radii = { small: 2, control: 4, surface: 4, sheet: 4, pill: 4 } as const;

export const typeScale = {
  title: { fontSize: 28, lineHeight: 32, letterSpacing: -0.3 },
  section: { fontSize: 21, lineHeight: 26 },
  heading: { fontSize: 17, lineHeight: 24 },
  body: { fontSize: 15, lineHeight: 22 },
  label: { fontSize: 13, lineHeight: 19 },
  metric: { fontSize: 40, lineHeight: 44 },
} as const;

/** Touch targets stay usable even at the smallest interface setting. */
export const MIN_TOUCH_TARGET = 48;

/** Instrument look (workout): square-cornered sheets drawn with thin ink lines. */
export const instrument = { radius: radii.control, line: 1, mark: 8, gauge: 14 } as const;

/**
 * Movement, one set for the whole app: durations in ms (scaled by `useMotion`), springs that do not bounce, and how far
 * things travel (dp). Only opacity and transform move, never sizes: a size relayouts the screen on every frame.
 */
export const motion = {
  enter: 180,
  exit: 140,
  reveal: 240,
  fill: 400,
  shift: 8,
  fastFactor: 0.55,
  press: { damping: 22, stiffness: 420, mass: 0.55 },
  settle: { damping: 26, stiffness: 300, mass: 0.85 },
  slide: { damping: 24, stiffness: 340, mass: 0.75 },
} as const;

/** Opacity of a control under the finger. */
export const PRESSED_OPACITY = 0.65;
