# TrackItBetter: notes for Claude

Expo SDK 57 / React Native, Android-first, offline (SQLite + drizzle). The owner writes in Italian and
wants short answers. Product context: `PRODUCT.md`, `DESIGN.md`. Canonical feature reference (keep
updated as features change): `docs/FEATURES.md` (also indexed in `AGENTS.md`). Vocabulary
(prescribed workout vs workout, versioned): `docs/LANGUAGE.md`; use it in UI strings, code and answers.

## Release flow (release only when the owner says so)

- Never bump the version, push to `main` or release unless the owner asks explicitly, for that change. Work stays on the
  branch, with the screenshots and checks, until they say "release" (or "porta in main"). One "ok" covers one release.

- `npm run version:bump -- patch|minor` edits app.json, package.json and the lock file.
- APKs are always built locally (`npm run build:apk`, output `build/TrackItBetter-X.Y.Z.apk`) and sent to the owner; GitHub builds
  and publishes nothing (owner's decision, 2026-12-22). The three Android workflows are manual only: never start them or restore their
  triggers unless asked. A push to `main` only runs the CI checks.
- Every version has a `CHANGELOG.md` entry (`## x.y.z - date`), added before pushing.
- Other sessions also push to `main` (the owner runs several). Before every push:
  `git fetch origin main`, merge it, and expect conflicts in app.json, package.json and
  package-lock.json (take main's version, then bump again). Never assume local `main` is current.
- Checks that CI runs: `npm run typecheck`, `npm run lint`, `npm test -- --ci`. Run them first.

## Android picker bug (fixed in 0.10.3)

- Symptom: "Attempting to launch an unregistered ActivityResultLauncher" from expo-image-picker
  (also expo-document-picker). Android destroys and recreates the activity while the app process
  stays alive; expo-modules-core unregisters the launcher and never registers it again.
- Fix: `patches/expo-modules-core+57.0.19.patch` (applied by `postinstall: patch-package`) makes
  `launch()` re-create the request code. Never install with `--ignore-scripts`. When
  expo-modules-core changes version, check whether the bug is fixed upstream, else regenerate the
  patch (`npx patch-package expo-modules-core`).
- The prebuilt manifest already lists every `configChanges` value, so the config plugin
  `plugins/withMainActivityConfigChanges.js` changes nothing; it is harmless and can be removed.
- `src/shared/media/pickerErrors.ts` turns the raw error into a "close and reopen the app" message.

## Blank cards on Android (fixed after 0.91.0)

- Symptom: cards that fade in (`StaggerReveal`, `Arrive`) keep their space but are not drawn, after the app was opened
  under load or left within about 2 s of opening. Reanimated 4.5.1 dropped a finished animation's value before React had
  it whenever JS stalled for a second or more, so the next render went back to the first style (opacity 0).
- Fix: `react-native-reanimated` 4.5.5 or later (it drops a value only after the hand-over). Never go below it, also when
  `expo install --fix` suggests 4.5.1. It cannot be seen on web: check on the phone.

## Verifying UI

- No emulator here. Use Expo web: `CI=1 npx expo start --web --port 8081 --clear` (restart with
  `--clear` after adding files) and Playwright driven with Chromium `--no-sandbox`. Each run has an
  empty database, so create the data in the same script. `metro.config.js` adds the cross-origin
  isolation headers (COEP `credentialless`, COOP `same-origin`) to every dev server response, HTML page
  included, so SQLite works in any browser; without them it fails with "SharedArrayBuffer is not defined".
  `patches/expo-sqlite+57.0.3.patch` gives web sync queries a 30 s time limit (upstream counted 1e6
  `Atomics.pause()` spins, under a second, so first-start seeding or a new workout failed at random with
  "Sync operation timeout"); regenerate it when expo-sqlite changes version. The shell's Node is 20: run
  jest and eslint with `npx -y node@22 node_modules/.bin/...` (CI uses 22; `node:sqlite` needs it). In a window wider than 576 px the page only hosts the app in a
  Galaxy S26-sized iframe (360 x 780, `src/shared/web/PhoneFrame.tsx`); Playwright scripts that drive the app
  directly use a phone viewport or `?frame=0`. In dev builds on web, `globalThis.__seed(count, active)`
  (`src/dev/webSeed.ts`) creates two programs and `count` finished workouts; call it in chunks of
  about 8 (big batches hit "Sync operation timeout"). `__time(__loads.today)` times a data load.
- Fast loop on the owner's S26 (USB, `adb devices`): a separate dev app, "TrackItBetter Dev"
  (`com.trackitbetter.app.dev`, from `app.config.js` with `APP_VARIANT=dev`), installs next to the released app and
  loads JS from Metro. Build it once only when native code changes: `APP_VARIANT=dev CI=1 npx expo prebuild -p android
  --clean`, then `cd android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a -x lint`, then
  `adb install --streaming android/app/build/outputs/apk/debug/app-debug.apk`. Each session: `adb reverse tcp:8081
  tcp:8081` and `APP_VARIANT=dev npx expo start --port 8081 < /dev/null` WITHOUT `CI=1`: `CI=1` turns off watch mode
  ("reloads are disabled"), so every change then needs a Metro restart, a relaunch and a long wait. With watch mode on,
  a saved file reaches the phone by Fast Refresh in a few seconds, state kept; check it with `adb exec-out screencap -p`
  (and `adb shell input tap/swipe`). The same applies to Expo web: drop `CI=1` there too, or restart with `--clear`.
  Never build release APKs just to look at a change.
- Pose analysis (`app/pose/new.tsx`) does not run on web (`poseDetectionAvailable` is false), so it
  can only be checked with unit tests and on a phone.
- Native-only behaviour (pickers, gestures, timers in the background) can only be confirmed by the owner.

## Conventions

- Portrait only (`orientation: portrait` is a product decision; do not unlock it).
- Colours from `src/shared/theme/palette.ts` only; touch targets at least 48 dp (hitSlop counts);
  text at least 12 sp; no fixed heights on text containers (users scale fonts).
- Every screen, sheet and design mock-up must work at every zoom level and font size (up to 200 %,
  small and large screens): nothing clipped or off screen, content scrolls, rows wrap
  (`flexWrap`, `minWidth`/`flexBasis` instead of fixed widths), `minHeight` never `height`, main action
  in the footer. Check it before calling a screen done.
- Long lists render in pages ("Show more"), not all at once: `usePaged`, `usePagedSections` or `<Paged>`
  (`src/shared/components/paging.tsx`). The Log pages in the database (`listWorkoutsPage`, a cursor).
- Open improvements and their status are in `AUDIT.md`.
- Progressions (schema v23): chains are user-made ordered steps in `chain_step` (an exercise can be in several) plus
  single relations in `exercise_link` (progression | prerequisite | variation); loops are refused before saving
  (`src/domain/progressionGraph.ts`, `src/features/progressions/chains.ts`). `exercise.chain_id/level` and
  `level_criteria` are legacy, kept only to rebuild steps from old backups (`chainStepBackfill`).
- Weekly progression and maxes: a program stores only the rule (`cycle`, `fromMax`, `perSet`); numbers are worked out at start by
  `resolveSession` (`src/domain/programCycle.ts`). Read what is due through `dueNow.ts` (pure) and `loadDue.ts` (database), never
  `session.exercises` directly. An all-out set has `reps`/`durationSec` null until done: show "max", never 0.
- Generated programs (`src/features/programs/methods/`): a method turns settings into an import file with one program; page, preview, saving
  and tuning again are shared. New author = one `ProgramMethod` in `index.ts` plus its steps, panel and summary in `panels.tsx`. Workout names never depend
  on the settings (the rotation goes by name). `sheetCases.json` holds the author's spreadsheet recalculated with ten settings: keep it passing.
- Apparatus and band sets are global, stored as one JSON setting (`src/features/equipment`); a set's bands
  and assistance kg live on `training_set` (schema v17). Comparisons by apparatus go through
  `getPreviousPerformance(..., apparatusOf)` and the records' `compareKey`.
- Main actions of long screens go in `Screen`'s `footer` (`FooterAction`, at most two, never a
  destructive one), so they are reachable without scrolling to the end.
- Toasts are always swipeable: a sideways swipe or a flick dismisses every toast, everywhere. Use only the shared
  `Toast` (`src/shared/components/ui.tsx`), never a custom one. It must keep working on screens that re-render all the
  time (EMOM clock, rest and hold timers): the Toast never depends on `onHide`'s identity (it keeps "dismissed" in
  state and calls `onHide` from one effect), and its swipe claims sideways moves before buttons and scrolling parents.
  A toast shown over a raised layer (the EMOM screen) needs a wrapper with a higher `zIndex`/`elevation`.
- Editing screens save on the way out with `useSaveOnLeave` (`src/shared/forms`); invalid edits ask
  or are dropped. `NumberEdit` saves after a short pause in typing, and at once on blur or unmount.
- Hard sets: always `countHardSets(rows, readHardRpe())` (`src/domain/hardSets.ts`), never a new threshold. The threshold is one
  user setting for the whole app (`training.hardRpe`, default 6); "effective sets" in the performance lab (RPE 7 or unrated) is a
  different measure and is never called "hard".
- Two buttons side by side: `ActionRow` + `ActionCell` (or `FooterAction`). Three figures in a row: `Metric compact`. A view that must
  stay above the footer: `useScrollControl().keepInView(view, animated)`.
- Sets carry `target_rpe` (from programs: `rpe` or `rpePerSet`, see `targetRpeFor`) and a
  `form_rating` 1–5 (schema v15; `exercise_entry.form_rating` from v14 is legacy and unused). An
  exercise folds only when every set is done and every working set is rated (`exerciseFinished`).
  "Vs last time" (total, average rest, average form) is `compareWithLast` in `src/domain/lastTime.ts`,
  shown by `LastTimeStrip` in the workout and in the summary; only a lower form shows red ↓.
- Analytics read the finished history through `cachedUntilHistoryChange` (`src/db/cache.ts`), which
  reloads only after `bumpFinishedVersion()`. Any new write that can change a finished workout, its
  sets or an exercise's name/measure/categories must call it after committing (session repository
  helpers do it via `bumpIfFinished`); live-workout writes must not. The React Compiler is on
  (`experiments.reactCompiler`).
- i18n: en and it in `src/shared/i18n/resources.ts`. A string with `{{count}}` needs `_one` and
  `_other` keys (a test enforces it); do not put `{{count}}` in a non-plural key.
- Lint uses the React Compiler rules: no ref reads or writes during render, no setState in effects,
  declare functions before use.
- Drag to reorder (`ReorderableList`) moves rows with Reanimated shared values; keep per-frame work
  out of React state. Tests mock `react-native-reanimated` and `react-native-gesture-handler`
  (see `app/__tests__/programBuilder.test.tsx`).
- Tests that render components need `jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest'))`.

## Layout audit (headless, ported from RatatouilleRevamp)

- `npm run ui:audit` (`tools/ui-audit/run`) renders every route in `app/` (53, listed in `src/audit/uiAuditRegistry.tsx`)
  with Jest on a real in-memory database, solves the Flexbox layout and lints it: overlap, clipping, off-screen,
  touch targets under 48 dp, words that do not fit their line, spacing off the 4 dp grid. Profiles: `smallest`
  (interface 70 %), `standard`, `largest` (130 % and text 200 %), all at 360 x 780; states `empty`, `default`,
  `long_text` (Italian; screens that open one item get their ids from the seeded data and have no `empty`).
  About 1 min for everything, JSON on stdout, exit 1 on errors. A screen that throws is listed in `renderErrors`
  and the others still run. Native modules (video, audio, speech, Skia, view-shot) are mocked in
  `src/audit/extractSnapshots.audit.tsx`; add a mock there when a new one breaks the import.
- Checked against Expo web (Playwright, Nov 2026): box sizes match to the pixel at standard size, and the text
  problems it reports at 200 % were real on web. Text width is estimated per character class, so a word overflow
  at the edge of the limit can still be wrong. Ellipses from `numberOfLines` are warnings (`text_truncated`), a
  word wider than its line is an error. `UI_AUDIT_DUMP=1` also writes the rendered tree (`.tree`, props and
  styles) next to each snapshot, to see why a node got its size.
- Fast loop: `npm run ui:audit -- --screen today --profile largest` (`--state`, `--strict`, `--lint-only`).
  Violations name nodes by `testID`, else `n_12"accessibility label"`. Snapshots go to `.ui-audit/` (ignored).
- Run it first for geometry, then look at the screen (Expo web / phone) for what it cannot see: colours,
  contrast, real fonts (text width is estimated), animations, keyboard. Its solver is approximate, so a
  surprising violation can be a solver limit: check before "fixing" it.
- New screen: add it to the registry. Intentional overlaps carry a `testID` prefix with an allowlist entry and a
  reason in `tools/ui-audit/audit.config.json` (`decor-*` marks and dot grid, `fab-*` floating button, `bleed-*`
  top bars reaching into the margin; an entry covers the node's children). Never allowlist a real bug.
- The harness replays `onLayout` with the solved boxes and solves again, so charts that measure themselves are
  checked at their real width. `adjustsFontSizeToFit` is honoured (Android shrinks until the text fits).
- Layout rules that keep it green (Nov 2026): text grows at most 200 % overall (`cappedTextGrowth`: interface
  size times system text; titles and numbers of 28 dp and up barely grow); a row with a text column and something
  beside it wraps (`flexWrap: 'wrap'` on the row, `flexGrow: 1, flexShrink: 1, flexBasis: 140–180` on the text);
  sizes of 48 dp or more never scale below 48 (`scaleStyle`); `Numeral` and button labels shrink to fit instead
  of breaking a word; dense charts scroll sideways with 48 dp columns; 7-column calendars reach into the card
  padding with a small `hitSlop`; `SwitchRow` is one row-sized switch.
- Faster: one process per profile, in parallel, each with its own `--snapshots-dir`. The solver remembers measured sizes
  (`measureNode`); without that its time triples with every nested view and deep screens never finish.
- Linter self-tests: `npm run ui:audit:test`. The audit file (`*.audit.tsx`) is not part of `npm test`.

## UI checks on every change (recurring problems)

Every UI change is checked at three sizes before release: smallest (interface size 70 %, text 100 %), middle
(100 %) and largest (interface size 130 % and system text 200 %, `globalThis.__fontScale = 2`; set it with
Playwright `addInitScript` before the page loads, setting it later does not re-render). Check light and dark.
Problems that keep coming back, look for each of them:

- **Overlap / squeezed rows**: steppers, − and + and value fields overlap when text size times interface size is
  about 1.25 or more. `largeText` in `ThemeProvider` is true from `STACK_TEXT_SCALE` (1.25, text times interface
  size) or from 150 % text; shared layouts must stack one field per line when it is true. Use `flexWrap`,
  `minWidth`/`flexBasis`, `minHeight`, never fixed widths or heights on text.
- **Missing chips / controls at the largest size**: a layout branch for large text (the open set, `editing`) must
  show everything the normal branch shows (RPE, form, ROM, bands, rest, video, note). Do not hide an empty chip
  behind a condition that only the "next set" satisfies (`strip` includes `editing`). When a chip is added to one
  branch, add it to the others.
- **Wrong destination from a chip or button**: a chip opens what its label says (Rest opens the rest settings,
  Video opens the technique check), never the generic set menu. `onSetOptions(set, view)` takes a view
  (`bands`, `note`, `rest`).
- **Vanishing or blank block after a state change**: a block that changes layout (open to completed, table to
  stacked, with or without `SwipeableSetRow`) must remount cleanly: put the mode in its `key`
  (`${set.id}-e` / `-f`). Check the block right after the change, not only the first render. Reanimated
  `entering` animations, shared values and gestures only misbehave on the phone: say so when it cannot be checked
  on web, and name what to try.
- **Redraw checks**: after every action that changes state (complete a set, open or close, change a filter,
  switch size or theme) look at the screen again: nothing disappeared, nothing moved off screen, scroll position
  and open sections are kept, the main action is still in the footer.
- **Content cut off at the bottom**: sheets and long screens scroll to the last control; the footer never hides
  one.
- **Settings that change sizes** (`UI_SCALES` 70 to 130 %, `appearance.sets.*`, fonts): test each end of the range
  and the middle, and a long Italian label.
- **Seeding web data**: `__seed(4, false, n * 4, 16)` after waiting about 15 s; "Sync operation timeout" means
  wait longer, fewer workouts per call. Native-only behaviour is confirmed by the owner: list it in the answer.

## UX and UI principles (owner's standing brief)

Apply these to every screen you touch; the measurable targets are in `src/shared/theme/tokens.ts`.

| Property | Target |
| --- | --- |
| Android touch targets | at least 48 x 48 dp (`MIN_TOUCH_TARGET`; `hitSlop` counts) |
| Normal / large text contrast | at least 4.5:1 / 3:1 (check both light and dark palettes) |
| Font scaling | layouts survive up to 200 % (wrap, `minHeight`, never fixed heights on text); `MAX_FONT_SCALE` is 1.4 today |
| Primary navigation | 3 to 5 destinations |
| Spacing | the `spacing` scale in tokens.ts (4 / 8 / 12 / 16 / 20 / 24), never ad hoc values |
| Animation | short and purposeful; honour reduced motion (`useAnimationSettings`, `useReducedMotion`) |

- Treat every screen as a state machine: loading, empty (with a first step), error (with retry),
  saving, saved, offline, validation error, permission denied. Every action needs an observable
  outcome and a recovery path when it fails.
- Build on shared tokens and components (`src/shared/components/ui.tsx`, `src/shared/theme`), not
  per-screen styling. Shared patterns for loading, empty and error states.
- Optimise the core journey first (logging a set in a couple of taps) before animation or custom
  components. Rich detail stays one tap away, never competing with the primary action.
- A held press on a set row opens the same menu as its three dots (active and completed workouts).
  Controls that own a long press keep it: the stepper buttons (hold to repeat) and the timed-set
  play button (hold to mark done without the timer).
- `src/shared/components/__tests__/uiStandards.test.ts` enforces accessibility roles and translated
  labels; a container `Pressable` that only forwards a long press uses `accessible={false}` and
  `accessibilityRole="none"`.
- References worth consulting: Material Design 3, Apple HIG, Nielsen's 10 heuristics, WCAG 2.2.
  Validate with real users when possible: about five per iteration, realistic tasks, track
  completion, time, errors and confusion.
- Visual language (the owner's 12 concepts, applied at design-system level): hierarchy, type scale,
  whitespace and rhythm come from `tokens.ts`; surfaces are flat with thin ink lines (`useInk()`), no shadows; every corner comes
  from `radii` (4 dp, squared look), never a hard-coded number; press feedback is `usePressScale()`, a
  spring press or `pressable(style)` on every tappable `Pressable` (`uiStandards.test.ts` fails without one); moments of
  arrival use `Arrive`, content the user opens is wrapped in `Unfold` and its arrow is `Chevron`. Durations and springs come
  from `motion` in `tokens.ts` through `useMotion()` (never recompute reduced motion); move opacity and transform, never sizes.
  Set rows get no fade: a stuck opacity once blanked them. Prefer these shared pieces over per-screen shadows or animations. Skip
  glassmorphism, heavy shadows and decorative loops; typography, composition, spacing and colour
  matter most.

## Frontend aesthetics (design prompt)

Use this when designing or restyling screens. It was written for web frontends: in this React Native app the
project constraints above still win (palette in `palette.ts`, tokens in `tokens.ts`, 48 dp targets, font scaling,
reduced motion); apply the spirit inside them: distinctive type, committed colour, purposeful motion, depth.

```
<frontend_aesthetics>
You tend to converge toward generic, "on distribution" outputs. In frontend design, this creates what users call the "AI slop" aesthetic. Avoid this: make creative, distinctive frontends that surprise and delight. Focus on:

Typography: Choose fonts that are beautiful, unique, and interesting. Avoid generic fonts like Arial and Inter; opt instead for distinctive choices that elevate the frontend's aesthetics.

Color & Theme: Commit to a cohesive aesthetic. Use CSS variables for consistency. Dominant colors with sharp accents outperform timid, evenly-distributed palettes. Draw from IDE themes and cultural aesthetics for inspiration.

Motion: Use animations for effects and micro-interactions. Prioritize CSS-only solutions for HTML. Use Motion library for React when available. Focus on high-impact moments: one well-orchestrated page load with staggered reveals (animation-delay) creates more delight than scattered micro-interactions.

Backgrounds: Create atmosphere and depth rather than defaulting to solid colors. Layer CSS gradients, use geometric patterns, or add contextual effects that match the overall aesthetic.

Avoid generic AI-generated aesthetics:
- Overused font families (Inter, Roboto, Arial, system fonts)
- Clichéd color schemes (particularly purple gradients on white backgrounds)
- Predictable layouts and component patterns
- Cookie-cutter design that lacks context-specific character

Interpret creatively and make unexpected choices that feel genuinely designed for the context. Vary between light and dark themes, different fonts, different aesthetics. You still tend to converge on common choices (Space Grotesk, for example) across generations. Avoid this: it is critical that you think outside the box!
</frontend_aesthetics>
```
