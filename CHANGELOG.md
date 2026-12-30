# Changelog

Release notes for TrackItBetter, newest first.

## 0.104.0 - 2026-12-30

- **Daily & weekly goal trends**: in Goal History, switch to **Trends** to see consistency over time (`14d`, `30d`, `90d` or `6m` for daily goals; `4w`, `12w` or `6m` for weekly goals), with completion bars, period-over-period change, and per-goal hit rates, averages vs target, sparklines and 1-tap focus filtering.

## 0.103.0 - 2026-12-30

- **Hard Sets Analysis**: tap "Details" or the hard sets breakdown on Progress → Overview (or open it from Progress → Analytics) to see a dedicated view over 7 days, 4 weeks or 12 weeks, with an inline RPE threshold control, a proportional Reps / Hold / Mobility split, and weekly trend bars with week-over-week change.
- **Pinned Trackers**: pin any movement pattern, movement tag or exercise (across reps, holds and mobility) to keep it at the top as its own card with hard-set count, modality split, week-over-week delta and sparkline, plus quick-pin suggestions and a searchable picker.
- **Breakdown explorer**: slice hard sets by pattern, tag or exercise and filter by All, Reps, Hold or Mobility, with 1-tap pinning on every row.

## 0.102.0 - 2026-12-30

- **Daily rep target** for K Boges blocks: push, pull or legs reach the same number of reps in every workout, in as many sets as it takes, and the last set is what is left. The number comes from your maxes, RFEM and weekly sets, or you choose it, and the app says when it is time to raise it.
- **Also on a block in progress**: open the program, "Daily rep target", and switch it on. You see the sets of every workout before saving, workouts you changed by hand keep your changes, and Undo puts everything back. Test and easy weeks stay as they are.
- In the workout each exercise shows how far its group is. The last set takes the reps still missing, and one tap adds a set when you fall short.

## 0.101.0 - 2026-12-27

- **Replace from here on**: an exercise turned out too easy? Put another in its place for the rest of the program, or in one workout only. The first time the new one comes up you test its max, and the next sets are sized from it. Open it from "Edit exercises and order", the workout you are doing, a finished workout or "Your maxes". What you logged stays, and Undo puts everything back.
- At large text sizes, "Undo" in the message at the bottom is no longer squeezed against the edge.

## 0.100.0 - 2026-12-27

- **Execution tempo**: say how each rep is done, such as 30X0 (lower in 3 s, lift as fast as you can), on a program exercise, on your sets or as an exercise's usual tempo. The editor has ready-made tempos, draws one rep to scale and plays it at its real speed.
- **Progress by tempo**: the "Tempo change" rule slows the part of the rep you choose, up to a limit, and its next step goes on your sets with one tap. The weekly progression can lengthen the lowering week by week. Slower reps for the same work count as better than last time.
- **Progression suggestions on or off**: for a whole program, for one of its workouts, or for the workout you are doing.

## 0.99.0 - 2026-12-27

- Max test reminders for any exercise in reps or seconds: every 1–12 weeks or on one date, from the exercise, a program, a workout or Reminders. When the day comes there is a notification and a "To do" task on Today: test now, enter the result, put it off or skip it. New K Boges blocks plan the hang every 3 weeks.
- Change the layout of a program already made: "Edit exercises and order" on a workout, "Exchange places with…" for two exercises in this workout and those after it, and the same order for the same day of the next weeks. Tuning the program keeps both.
- Progress: hard sets of the last 7 days by group.

## 0.98.0 - 2026-12-27

- **Goals in hard sets**: daily and weekly goals can count hard sets, holds and rep sets together, for a category, a movement group, a tag or an exercise. A set counts from the RPE you chose for hard sets; sets without an RPE do not count, and a left/right pair counts once both sides are rated.
- **Goals on all exercises**: a new choice counts every hard set of the day or the week.
- **Goals on exercises measured in distance**: they can now have one, in hard sets.

## 0.97.0 - 2026-12-27

- **Core is a movement group**: choose it for daily and weekly goals, in the exercise form and in statistics by group. The catalog's core exercises (planks, hollow body, leg raises, dragon flags, floor L-sit) get it by themselves; for your own exercises, set it in the exercise form.
- **Trim a VBT video in full screen**: set start and end from the video, preview, apply or reset, with a warning when a new trim clears edited or excluded reps.
- **Messages in the full-screen player**: they now appear over the video, with Undo after excluding a rep.
- **Failed saves are reported**: when a VBT trim or exclusion cannot be saved, the app says so and changes nothing.

## 0.96.0 - 2026-12-27

- **Goals for today only**: a daily goal can now count every day or only today ("When" in the goal sheet), for a category, a movement pattern, a tag or an exercise. For that day it takes the place of the every-day goal on the same thing, which is back the next day.
- **Goal history by day**: one-day goals count in the history and in streaks only on their own day.
- **VBT player in full screen**: a dark, larger player with a strip to jump between reps, single tap to play, double tap to zoom, hold to step frame by frame, and reps to exclude or restore on the spot.
- **More to read on the VBT video**: bar path coloured by speed, a vertical reference line, live joint angles, and the movement drawn on the timeline.

## 0.95.0 - 2026-12-25

- **Goals grouped by category**: daily and weekly goals are now divided into collapsible sections (By category, By movement pattern, By movement tag, By exercise) with per-section progress counters, collapsed progress bars, remembered fold state, Collapse all / Expand all, and within-section reordering.
- **VBT sequence trimming**: non-destructively trim the start and end of a VBT recording right from the session player (with live playhead capture, ±0.5s nudges, timeline masks, preview playback, and full-recording reset) so walk-in/walk-out noise is excluded before rep detection and charts.
- **1-tap false-rep exclusion in VBT**: exclude or restore falsely counted reps directly from the Reps list (with undo) and recalculate rep counts, velocity loss, fastest/slowest rep, ROM% reference, clusters, charts, workout badges, and exports counting only non-excluded reps.

## 0.94.0 - 2026-12-25

- **Replace an exercise for the rest of the block**: change an exercise in a workout of a K Boges block (or any program in weeks) and, when you finish, the app offers to replace it in all the workouts still to do. Muscle group, sets, reps from max and rest stay the same; workouts already done are not touched.
- **Finished workouts too**: "Replace exercise" is now in the exercise menu of a finished workout, with the same offer when you leave the page.
- **The max follows the exercise**: replace an exercise before its max test and the new one gets the test; correct a finished test and the max moves to the right exercise.
- **Goals on any exercise**: daily and weekly goals can now count one exercise in reps, such as 50 push-ups a day, not only timed holds. Set them from the goals pages or from the exercise's page.

## 0.93.0 - 2026-12-24

- **K Boges block, step by step**: the generator is now five short steps with good values already in, open in any order. What you type stays when you go back or look at the preview.
- **Tune it at three levels**: the whole block, a muscle group or a single exercise, each with its own sets, rest and rotation of reps in reserve. From 3 to 6 workouts a week and from 2 to 12 training weeks, with a length suggested for your level.
- **Skip the test week**: type the maxes you already know. An exercise left empty starts with an all-out set.
- **Sets after a max test**: choose how many sets follow and how hard they are, for the block, a group or an exercise. The last tests can be spread over up to three workouts.
- **Fixed**: in a workout, reps and load stay in line from set to set, also in rows with a trophy, a note or RPE.

## 0.92.0 - 2026-12-22

- **Build your own K Boges block**: seven weeks from a few settings: workouts a week, weekly sets, effort, exercises and their order, with every week shown before you save. "Tune the program" changes it later and keeps your place and the workouts you added.
- **Max test inside a workout**: log the all-out set and the sets after it are worked out at once. A max from the last 14 days is not tested again.
- **Supersets in programs**: a program can pair exercises, and the workout alternates them.
- **Fixed**: cards on Today no longer go blank after they fade in.
- **Fixed**: editing a program, or updating it after a workout, no longer removes its weekly progression or groups.

## 0.91.0 - 2026-12-22

- **Weekly progression**: give a program up to 16 training, easy or test weeks, from a preset or built by hand. Each week can add reps, sets or load, or cut rest. The program page and Today show the week you are in.
- **Sets sized from your max**: stop some reps short of it, take a share of it, climb a ladder, or go all-out. An exercise without a max starts with an all-out set, and the workout saves it. EMOM can be planned in the program too.
- **K Boges programs**: 14 ready programs from his method, to add and edit as you like, with the method in short in Training principles.
- **Import format**: Profile → Import format for programs has a guide for an AI assistant, an example and the full schema. JSON can be pasted straight into the import page.
- **Bodyweight**: a daily protein range from the weight you aim for.
- **Rest timer**: readable to the last second in the dark theme, with clearer time buttons.

## 0.90.0 - 2026-12-22

- **Workout page, rebuilt around the set in hand**: one row for a left/right pair, a shorter header and rest bar, and Edit beside the set count. The exercises are one clean list without grey fills; INOL Hub moved to the workout menu.
- **Compared with last time**: shows once a set is done, and opens by itself when the exercise is finished.
- **Hard sets**: counts the working sets at RPE 6 or more; the threshold is yours to change in Settings.
- **Faster logging**: RPE in one tap, both sides logged together, and the set in hand always in view.
- **Log, trends, exercise page and Status**: the answer comes first, with dates, compact trends and plainer words. INOL Hub, goals, micro-sessions and VBT read more plainly too.
- **Largest text**: short labels and a one-row timer in the workout bar, long names fit, and cut-off controls are fixed on several screens.

## 0.89.0 - 2026-12-22

- **Workout**: "More ways to add" opens a sheet (warm-up, copies of the last set) instead of unfolding behind the bottom bar; "Remove unlogged sets" in the exercise menu, with Restore; "Clear" in the "Last" strip when every set is already as last time.
- **Coming back to a workout**: if the app closed during a workout, the next start reopens it when the last activity is under 3 hours old, and a running rest keeps counting. Empty workouts are removed on Back; discarding one with nothing logged asks once.
- **Live VBT**: the camera is a Rear / Front choice and is remembered.
- **Motion, everywhere**: sheets and toasts animate out, opened sections settle in and their arrows turn, every tappable element answers the finger. Follows reduced motion and the app's animation speed.
- **Fixes**: workout header at the largest text size, small touch targets, cut-off tab names and a raw code in Performance Lab.
- **Interaction log** (export schema 3): screen time counts only with the app in front, errors and unexpected exits are recorded, item ids are folded. Older screen times start over.

## 0.88.10 - 2026-12-18

- **APK size reduction (−25.3 MB, 77.0 MB → 51.7 MB) & startup optimizations**:
  - Unified static Pose Check (`detectImagePose` in `VbtVisionModule.kt` / `detectPose.ts`) onto the already-bundled MediaPipe `PoseLandmarker` (`pose_landmarker_full.task`), removing `movenet_thunder.tflite` and `react-native-fast-tflite`.
  - Enabled Android R8 code shrinking and resource shrinking via `plugins/withAndroidOptimization.js` (with Protobuf Lite, MediaPipe, CameraX, Media3, Skia, Nitro, SQLite, and Kotlin Metadata keep rules).
  - Disabled unused SQLite `enableChangeListener` in `src/db/client.ts`, switched `app/_layout.tsx` to load only the active `fontSelection` weights at startup (`fontsForSelection`), and cached `getAllExerciseRules()` per workout in `app/workout/[id].tsx`.

## 0.88.9 - 2026-12-18

- **Distilled workout UI & simplified rest dock**: Decluttered `LiveSetEditor` to show only contextual chips (`+ Load`, `Rest`, `More`, plus `Bands`/`Note`/`Video` when active), collapsed the `ExerciseCard` utility strip to 1 line (hiding empty `INOL` pills and moving `Telemetry` to Exercise Options unless a PR signal is active), removed duplicate `First time` / `Planned total` / bottom `Next exercise` scaffolding, made secondary icon buttons borderless with tighter EN/IT microcopy, unified the `history/[id]` editor to hairline-divided rows, and replaced inline rest-dock RPE/Form bars in `RateSetStrip` with a single-line `SetSheet` shortcut.

## 0.88.8 - 2026-12-18

- **2-band unbreakable Rest Timer & FreeRestBar UI**: Redesigned `TimerBar` into a clean 2-band instrument (Band 1: `HeroLivePulse` + single-line `Rest · then …` context header; Band 2: `26sp` tabular countdown paired with non-wrapping `−15 s`, `+15 s`, and `Skip` pills) with a flush bottom `RestProgressStrip`, preventing long exercise names from pushing or clipping timer controls; aligned `FreeRestBar` to the same 2-band geometry.

## 0.88.7 - 2026-12-18

- **Stage & Rail ongoing workout redesign**: Single-row `WorkoutHeader` progress ribbon + slide-up Exercise Drawer (`Sheet`), borderless `ExerciseCard` with inline `INOL · Add note · VBT · Telemetry` utility strip (`ExerciseInolStrip` pill mode), transparent hairline set rows, crisp white `LiveSetEditor` focus box with 1-row chips, and flush morphing bottom bar (`[ ‹ ] [ primary CTA ] [ › ]`, collapsible when timers/ratings are active).
- **Summary / Recap — The Podium & Expandable Ledger** (`WorkoutRecap`): Clean chalk canvas, PR podium strip leading above the fold, 4-column ink-bordered verdict strip with session-vs-last deltas, inline per-exercise PR badges & mini-PRs, and 1-tap in-place per-set expansion with history link.
- **Cohesive workout family**: Aligned `history/[id]`, `entry/[entryId]`, `share/[id]`, and `NarrationPlayer` to the same borderless hairline Stage & Rail grammar.

## 0.88.6 - 2026-12-18

- **Ongoing workout live polish**: Added `RestProgressStrip` (draining Reanimated hairline along `TimerBar`), final-10-second countdown highlight, spring-press feedback on `TimerAction` buttons, 550 ms smart auto-collapse on `RateSetStrip` once RPE + Form are rated, `HeroLivePulse` in minimized `WorkoutDockFrame`, `AnimatedProgressFill` in `ExerciseSegments` and `WorkoutOverview`, and consistent leading icons in `WorkoutMenuSheet`.
- **Compact ongoing workout UI**: Tightened header, switcher bar, telemetry row, single-line empty `ExerciseInolStrip`, exercise card, live set editor (`LedgerSet`), `WorkoutDockFrame`, `RateSetStrip` (single-row header with non-wrapping `MORE`), `RpeVernierRuler` (`40 dp` compact height), and `TimerBar`, while unifying `INOL Hub` and `EDIT` onto one top bar in All-Exercises Overview (`WorkoutOverview`).

## 0.88.5 - 2026-12-17

- **Log Set hold-latch fix**: Holding down the Log Set / primary action button now fires at most once per physical touch and will not approve subsequent sets until you lift your finger (`ActionButton`, `PrimaryActionBar`).
- **System-wide interaction & craft revamp (all 72 screens)**: Added reduced-motion-aware `Skeleton`/`SkeletonCard`/`SkeletonList` loading placeholders across all screens, global `AppErrorBoundary` with 1-tap reload, decoupled `Sheet` backdrop fade + spring rise, spring `StepperButton` & animated `MenuSwitchRow`, tab-switch selection haptics, full stack route registration, progressive `More tools` disclosure on `Today`, compact Start/Past bar on `Log`, and 3-tab `Overview | Analytics | Records` disclosure on `Progress` while preserving the "Chalk, steel, birch" identity.

## 0.88.4 - 2026-12-17

- **Live VBT hand-gesture crash fix**: Fixed native Android crashes when starting or stopping live VBT via hand gestures (`VbtLiveCameraView.kt` no longer recycles bitmaps passed to async MediaPipe `detectAsync()`, serializes `PoseLandmarker.close()` on the analyzer executor during view teardown, dispatches live events safely on the main thread, and guards CameraX `Promise` settlement; `app/vbt/live.tsx` guards `startLive` re-entrancy and frame processing during save).
- **Open-hand-to-camera gesture trigger**: Added `open_hand_camera` as the default hands-free VBT start/stop gesture — simply point one open hand toward the camera (works in front & side views while staying immune to pull-up hangs, dips, and bilateral lifts).
- **1-tap side-view setup**: Added a `Side view` quick chip on Live VBT that configures torso anatomical calibration in one tap, renders a subtle vertical framing guide, and displays live profile-lock status (`Turn sideways (90°)` → `Side view · Locked`).

## 0.88.3 - 2026-12-17

- Added UI-thread Reanimated drag scrubbing to the Vernier RPE ruler (`RpeVernierRuler`): spring-gliding accent wash + needle, floating magnified `RPE · RIR` callout badge above the thumb while dragging, per-step haptics, and `useReducedMotion` support.
- Embedded each exercise's INOL strip flush inside its exercise card (`WorkoutExerciseRow`) in the All Exercises overview with a subtle top hairline divider and zero indent.

## 0.88.2 - 2026-12-17

- Integrated the **Tactile Vernier RPE Ruler** (`RpeVernierRuler`: single `<6` cell + `6–10` `0.5`-step precision ticks with thumb scrubbing, direct tap, target notch, and RIR readout) seamlessly across `RateSetStrip` and `SetSheet`, paired with a matching hairline-tiled 5-cell Form bar.
- Replaced extra header icon boxes with a minimal, quiet inline `Note · VBT` utility line directly under each exercise's target line.
- Updated INOL rules so only `RPE 6–10` counts toward INOL (`<6` sets are excluded) and each exercise's top working set directly defines the athlete's daily condition 1RM (`100%` unblended).
- Improved vertical spacing on the single-exercise workout view and indented each exercise's INOL strip in the All Exercises overview.

## 0.88.1 - 2026-12-17

- Added a 1-tap note icon (`document-text-outline`, accent-tinted when a note exists) directly in every live exercise card header, opening `WorkoutNoteSheet` with instant keyboard autofocus.
- Allowed logging RPE below 6 (full `1–10` range in half steps) across `SetSheet`, `RpePicker`, and `RateSetStrip` (with a 1-tap `1–5` / `6–10` toggle on the rest dock strip).

## 0.88.0 - 2026-12-17

- **Save-first Live VBT video recording & playable sync**: Live VBT sessions now record the original 16:9 MP4 directly into app-private storage via CameraX `VideoCapture<Recorder>` (with clean finalization on stop/unmount and save-first leave confirmation), rebase frame timestamps to `0`-based video time (automatically repairing legacy live sessions too), and render Android playback on `TextureView` under Skia overlays.
- **Side-view VBT & gestures**: Improved near-side dominant landmark tracking, ear fallback for chin clearance, `FILL_CENTER` live skeleton alignment, and side-view hands-free one-hand/wave gestures immune to pull-up dead hangs.
- **1-tap VBT inside workouts & seamless background processing**: Launch background video analysis or live VBT directly from any exercise card or active set (`WorkoutVbtSheet`); analysis continues uninterrupted across screens via the global queue and floating banner.
- **Tappable Trophy (`🏆`) PR explanations**: Tap any trophy icon or PR chip in a workout to see exactly why it was earned (`RecordExplainSheet`: PR kind, new vs. previous best, delta, and band/side scope).
- **Faster Rest Timer & Hold duration pickers**: Upgraded `DurationField`, `HoldDurationField`, and `ExerciseRestFields` with a framed hero clock card, quick delta pills (`−10s/−1s/+1s/+10s` for holds, `−30s/−15s/+15s/+30s` for rest), 1-tap presets, direct typing, and `min:sec` wheels.
- **Storage & fragmented export + Help menus**: Dedicated storage manager (`app/settings/storage.tsx`), fragmented v3 export builder, and contextual `?` help sheets across settings and analytics.

## 0.87.0 - 2026-12-13

- Added hands-free **hand gestures for Live VBT** (`app/vbt/live.tsx`, `app/vbt/settings.tsx`, `src/domain/vbt/handGestures.ts`): start and stop live VBT recording from across the room using one-hand raise (`one_hand_toggle`), raise-to-start + crossed-arms "X"-to-stop (`raise_and_cross`), or overhead wave (`wave_toggle`), with configurable hold time, get-ready countdown with audio cues, live camera progress HUD, bilateral pull-up false-trigger immunity, and automatic trimming of trailing stop-gesture frames on save.
- Added **cluster set progression strategies and auto-progression** (`src/domain/clusterProgression.ts`, `ProgressionRuleSheet`, `ClusterSetupSheet`, `ExerciseCard`): four dedicated cluster strategies (`cluster_reps`, `cluster_density`, `cluster_mini_sets`, `cluster_load`), smart automatic cluster progression when `method === 'auto'`, 1-tap apply to open working sets (and inside `ClusterSetupSheet`), cluster display in previous-set summaries, and automatic mini-set reset when repeating or copying cluster sets.

## 0.86.5 - 2026-12-12

- View daily and global INOL and per-set calculations in past workout recaps and exercise analysis.
- Choose a higher or lower muscular endurance table for RM estimates. Daily INOL uses logged RPE with or without added load.

## 0.86.4 - 2026-12-05

- Upgraded Exercise Trends (`app/(tabs)/progress.tsx`): added linear regression trendline and direction tag (`Rising` / `Steady` / `Dipping`), 3-session moving average, Y-axis scale with gridlines, peak/latest markers, `Best`/`Avg`/`Sessions` stats, and chart legend.

## 0.86.3 - 2026-12-04

- Collapsed all 10 Performance Lab list sections by default with item counts, an Expand/Collapse all chip, and 6-item paging (`<Paged>`).
- Excluded mobility exercises from Isometric Prilepin Targets (`computeIsometricPrilepinTargets`).

## 0.86.2 - 2026-12-04

- Applied the app-wide compressed-list preference (`LIST_COMPRESSED_KEY`, default `true`) and added `?` explanatory sheets to all 12 sections of Performance Lab (`app/performance-lab.tsx`).
- Added a 4-step calibration guide, 3 quick presets (Balanced, Fast recoverer, Joint-safe), and per-control personalization hints to `StatusTuningSheet`.

## 0.86.1 - 2026-12-04

- Removed all user-facing OG2 / Overcoming Gravity mentions from Performance Lab EN/IT strings.
- Made all main lists compressable (Programs, Program Workouts, Program Builder, Log, Exercise Library, Progressions, Mobility Routines, Templates), compressed by default, and synced app-wide via one shared remembered preference (`LIST_COMPRESSED_KEY`).

## 0.86.0 - 2026-12-04

- Excluded mobility work (`mobility` category or block) from physical status recovery score, fatigue window, movement-group recovery, and strength ACWR; added a dedicated **Mobility training** card (`app/status.tsx`) comparing recent mobility sets and sessions strictly against prior mobility training.
- Updated "Copy last time to all sets" (`app/workout/[id].tsx`, `addWorkingSetsFromLastTime`) to also append any missing working sets (preserving L/R unilateral pairs and values) so the copied exercise matches the previous workout's full set structure.
- Added `?` help buttons and `StatusHelpSheet` across every physical status section, factor, and the daily check-in sheet, plus `StatusTuningSheet` to customize verdict thresholds, sleep target, recovery window, ACWR thresholds, regional soreness cap, and individual factor weights.

## 0.85.0 - 2026-12-04

- Added **Physical Status & Recovery** (`app/status.tsx`, `TodayStatusCard`, `StatusCheckInSheet`, linked from Today and Progress): daily subjective check-in (sleep hours/quality, energy, soreness, stress), objective biometrics (resting HR, HRV, configurable performance test), and regional joint/muscle soreness (`shoulders`, `elbows`, `wrists`, `back`, `legs`).
- Added deterministic recovery analysis (`src/domain/physicalStatus.ts`) with 7–28 day personal rolling baselines, normalized factor scoring and transparent breakdown, post-workout recovery window, movement-group recovery (`Push`, `Pull`, `Legs`, `Core`), and ACWR training load balance, persisted in SQLite (`physical_status`, schema v25) with backup/restore support.

## 0.84.9 - 2026-12-04

- Fixed first-character blur and keyboard dismissal in clearable `TextField` inputs (programs, library, and log search).
- Fixed a 1-frame flash when dragging and dropping exercises in `ReorderableList`.
- Added **Performance Lab** (`app/performance-lab.tsx`, linked from `Progress`) with 12 OG2 & evidence-based analytics: isometric Prilepin targets, straight-arm vs. bent-arm tendon guardrails, 4-quadrant structural balance, progression coach, effective hard sets, ACWR, RPE-normalized strength & form-gated bests, relative strength, plateau & bottleneck detector, skill drop-off curve, unilateral L/R asymmetry, and pre-workout sleep/energy/soreness ↔ performance correlations.
- Added pervasive, memory-efficient local interaction tracking (1,000-event ring buffer + persistent lifetime aggregate rollup + `AppState` session tracking) with JSON export in **Backup & restore**.

## 0.84.8 - 2026-12-04

- Replaced bouncy PR animations with a restrained kinetic reveal (`RecordReveal`) featuring a single-pass sheen sweep on finish, and refined `Arrive` to a critically damped spring entrance.
- Migrated `Motion.tsx` primitives, `Sheet`, `Toast`, `ProgressMeter`, and `SegmentedControl` to Reanimated 4 + Gesture Handler 2 on the UI thread (with a sliding spring indicator on `SegmentedControl` and `GestureHandlerRootView` inside `Sheet` modals).
- Upgraded system-wide touch and feel with `useSpringPress` and semantic haptics (`selection`, `light`, `medium`, `heavy`, `success`, `warning`) across buttons, chips, rows, switches, and checkboxes.

## 0.84.7 - 2026-12-04

- Fixed broken set-row stepper alignment and wrapping captions in the completed-workout editor (`ExerciseCard` `editDone` mode) when large buttons are enabled and added load is 0 kg.
- Updated `StepButton` to use `palette.surface` with `palette.border` so `−` and `+` buttons remain clearly visible on completed set rows.

## 0.84.6 - 2026-12-04

- Added `clearable` inline clear button support to `TextField` and enabled clear buttons across `ProgramsView`, `LibraryView`, and `ExercisePicker` search inputs.
- Added a Favourites filter chip and 1-tap empty-state filter reset to `ExercisePicker`.
- Added clearable workout search, a 1-tap Jump to Today button when viewing other weeks/months, and inline past-workout logging on empty dates in the `Log` tab.
- Upgraded `Progress` with staggered card entrances, a proportional weekly stimulus-zones bar, animated push/pull balance split bars, and a Start workout CTA in empty Personal Bests.
- Added a 1-tap Light/Dark theme toggle in `Profile` and staggered group entrances, plus per-exercise completion progress strips in `WorkoutOverview`.

## 0.84.5 - 2026-12-04

- Added reusable choreographed motion primitives (`StaggerReveal`, `AnimatedProgressFill`, `HeroLivePulse`, `AnimatedDayBadge`, `SpringPress`) in `Motion.tsx`, respecting animation speed and reduced motion.
- Redesigned Home (`Today`) with staggered card entrances, live active-workout pulse badge, horizontal tonal hero quick-start pills, animated weekly rhythm progress bar and day badges, prominent repeat-last-workout row, and a 2-column tactile quick-action grid.
- Upgraded Programs (`ProgramsView`, `ProgramHero`, `ProgramRow`, `ProgramsTab`) with cycle progress bar, 1-tap row actions button, active-filter count badge and inline dismissible filter chips, empty-state filter reset, and accented template shelf cards.
- Added hardware-back protection with auto-pause on end confirmation, upcoming set target/round preview during rest/prep, and countdown pulse cues in `NarrationPlayer`; moved Start CTA to the top of `NarrationSetupSheet`.
- Added swipe-to-minimize/expand on `WorkoutDockFrame` and inline completion checkmark feedback on `RateSetStrip`.

## 0.84.4 - 2026-12-03

- Added swipe-down to dismiss on the handle and header of bottom sheets (`Sheet`), keeping inner scrolling and wheel pickers untouched.
- Added staggered PR celebration micro-moments (`Arrive`) and left accent highlights on PR cards in the post-workout recap.
- Added direct next actions to empty states in the exercise library (Clear filters) and equipment band sets (Add band set).
- Added per-exercise completion progress bars to `ExerciseSwitcherBar` chips during live workouts.
- Added a persistent cross-tab `ActiveWorkoutBanner` above the tab bar (or beside the navigation rail on wide screens) to jump back into an active workout in one tap.

## 0.84.3 - 2026-12-03

- Fixed narrated mode first-set preparation countdown not repeating when leaving or restarting before completing the first open set (including when earlier sets are already completed).
- Pressing Previous on the first narrated work segment now restarts the initial preparation countdown.

## 0.84.2 - 2026-12-02

- Fixed number-wheel scrolling inside set duration and time pickers on Android (`nestedScrollEnabled`, removed dynamic `contentOffset` snap-back, and native drag/momentum settling).
- Improved exercise drag-to-reorder animation with spring lift/outline feedback, smooth spring neighbour shifts, slot-crossing haptics, and zero-flicker optimistic landing.
- Enabled direct long-press drag reordering across all exercise lists (live workout overview without entering Edit mode, past workout editor, program workout editor, mobility routines, and progression chains).

## 0.84.1 - 2026-12-01

- Narrated mode settings now persist immediately on every change (even if the setup sheet is closed without starting) and are remembered both globally and per exercise, including mid-session changes inside the player.
- EMOM setup remembers your rounds, interval, and target per exercise.
- Training Settings refreshes on focus so changes made during a workout stay in sync.

## 0.84.0 - 2026-12-01

- Expanded narrated mode configuration across the pre-launch setup sheet, Training Settings, and a live mid-session settings button inside the narration player.
- Voice & announcements: master voice toggle, separate switches for exercise name, preparation, set start, rest, and spoken countdown, speech speed (`0.85×`–`1.3×`), and max speech wait.
- Beeps, holds & countdown: configurable countdown warning (`0–10 s`), halfway cue during holds, periodic hold pace beeps (`5 / 10 / 15 / 30 s`), beep volume, vibration toggle, and selectable start/countdown/finish tones with preview.
- Between-set preparation (`0–30 s`) is now directly editable alongside first-set preparation (`0–60 s`) before starting narrated mode.

## 0.83.0 - 2026-12-01

- Single-exercise narrated mode: launch narrated mode directly from any exercise's options menu to guide only that exercise's open sets (detached from any superset, with its own saved draft).
- Configurable prepare countdown before the first set (0–60 s, independent from between-set preparation), editable right before starting narrated mode and in Training Settings.
- Toggle to enable or disable announcing the exercise name during narrated prep and work cues, configurable in the narrated setup sheet and in Training Settings.

## 0.82.2 - 2026-11-25

- The workout shows the next-step recommendation directly below the previous workout summary, above the sets.
- Since 0.82.0, narrated workouts let you edit each set’s reps or hold duration. Timed rep blocks start each rest after you tap Done.
- The previous workout summary groups consecutive rep sets in a compact sets × reps format.

## 0.82.1 - 2026-11-25

- Edit the reps or hold duration of a set during narrated workouts. Timed rep blocks start each rest after you tap Done.
- The previous workout summary groups consecutive sets as sets × reps and shows the active progression suggestion directly below.

## 0.82.0 - 2026-11-25

- Timed method on rep exercises: work intervals (by default 1 rep every 10 s, reps per interval adjustable), a − / + counter on the timer to correct the running interval, and an optional recovery plus max-reps set. Each interval is saved as a set with its reps.
- Narrated timed method: the intervals are laid out as sets and narrated one by one; tap Done after the reps and the interval's rest starts, announced with the reps only.

## 0.81.1 - 2026-11-25

- Text never gets smaller than 12 dp, even at the smallest interface size.
- Icons now use the Material set, the Android standard.
- When Android will no longer ask for camera or gallery access, the message offers a button to open the system settings.
- Workout screen colours come from the theme in both light and dark; long names in Statistics wrap instead of being cut off.

## 0.81.0 - 2026-11-25

- Long-press the hold control to complete a timed set immediately with the entered duration, even during the countdown or an active hold.
- The workout highlights sets affected by a progression and shows the previous value alongside the suggested target.

## 0.80.0 - 2026-11-23

- Per-exercise progression rules: configure how any individual exercise progresses across 21 methods (intra-exercise: linear load, linear reps/holds, repetition addition, last set to failure, additional set, rest-pause, density, tempo change, frequency/GTG; inter-exercise: weight bridge, band assistance step-down, eccentric clusters, momentum/extra ROM, exercise modification, extra sets + density, hybrid sets, simple hybrid sets; periodization: accumulation/intensification, Light/Heavy, DUP, concurrent/conjugate) or leave on Automatic.
- Each rule exposes only its relevant parameters (load step, rep/second step, last-set margin, max sets, rest cut and minimum rest, rest-pause interval, eccentric duration, hybrid opening reps), plus optional minimum form, maximum RPE gates, and a personal cue—saved in local settings and included in JSON backups.
- Accessible from the exercise page and from the exercise menu during a workout, driving the "Next step" cue inside the foldable "Vs last time" strip.

## 0.79.0 - 2026-11-23

- Estimator: shows the active Repetition & Isometric Continuum adaptation zone, ATP rest range, rep↔hold equivalence (1 rep ≈ 2 s), and—in hold mode—the isometric Prilepin (60–75% max) and 60-second (50% max) prescriptions.
- Progress: added a compact weekly stimulus split (Strength, Hypertrophy, Endurance) and a Fitness–Fatigue mesocycle & deload status card once 3+ active training weeks are logged.
- Program and workout builders: added horizontal and vertical push–pull plane totals with quiet, non-blocking structural balance notices.
- Training principles: added a calm, offline reference guide covering the continuum, fitness–fatigue and deloading, structural balance and tissue adaptation speeds, and level-matched periodization—linked from Profile and contextually from Estimator, Progress, and Program Builder.

## 0.78.0 - 2026-11-23

- Program week generator: added Overcoming Gravity-inspired mesocycle presets (6-week mesocycle, double progression, set addition, Light / Heavy, and DUP), set-addition progression with an optional set cap, and undulating Heavy / Medium / Light modes with matching rest defaults and live previews.
- Progression chains: added optional minimum form and maximum RPE gates on step criteria so progression advances only on clean, controlled sets (supported in JSON export and import).
- Next-step coaching: added micro-progression cues (repetition addition, linear bumps, band assistance step-down, form/RPE consolidation, and hybrid-set bridging when ready to advance) in skill progression views and inside the foldable "Vs last time" strip during workouts.

## 0.77.0 - 2026-11-21

- Every screen works at every size, from 70 % interface to 130 % interface with 200 % system text: nothing runs off screen, rows wrap instead of squeezing text, and long words are never cut.
- Text grows at most to twice its size overall; past that the interface size enlarges spacing and controls, not the words. Titles and big numbers grow only a little.
- Every control is at least 48 dp to touch, also at the 70 % interface size: calendars, weekday buttons, presets, chips, switches (the whole row now toggles) and chart bars.
- Charts with many weeks scroll sideways and start at the latest one; axis labels stay inside the chart.
- Buttons and numbers shrink to fit rather than breaking a word; a footer button with a long word takes the whole row.
- Fixes: Today's week row at large sizes, the mobility routine editor (actions on their own row), the hour wheel at large text, the share card keeping its size, and many rows on goals, reminders, recap, programs and settings.
- New for development: `npm run ui:audit`, a layout check of every screen at three sizes.

## 0.76.0 - 2026-11-20

- Configure preparation, countdown warnings, and phase beeps for the timed method.
- Save each hold as a separate set, including the measured portion of a hold when stopped early.

## 0.75.1 - 2026-11-20

- Separate countdown settings from voice switches in Narrated mode and give duration shortcuts more room at larger text sizes.
- Space out set controls, the copy form, ratings and timers in active workouts. Controls wrap on narrow screens and the workout title has room to stay legible.

## 0.75.0 - 2026-11-20

- Hide set ratings from workout defaults. Saved effort, form and range-of-motion ratings are kept.
- Drag exercises to reorder them. The lifted row slides into its destination on release.
- See how much the planned working sets add up to and compare that total with the exercise goal.
- Add multiple copies of the last set at once, preserving left and right values for unilateral exercises.
- Configure the preparation countdown and maximum wait for speech. Choose spoken cues or beeps separately for preparation and the start of each set.

## 0.74.0 - 2026-11-20

- Timed method for exercises measured in time: a block of repeated holds and rests (for example 3 minutes of 10 s hold, 10 s rest), a recovery, then one long hold. Each part is saved as a set with its format in the note.
- The recovery and final hold are optional: switch them off in the setup, or finish without them during the recovery.

## 0.73.0 - 2026-11-20

- Log a set from one big button at the bottom of the exercise. The set in hand opens inside the list, with chips for load, bands, rest, note and video; load appears only when used.
- Rate effort and form with one tap while the rest timer runs.
- The progress bar at the top opens all exercises; the workout menu groups actions, display switches and destructive actions, with Finish first.
- Exercise menu: four quick actions, then one row per setting with its current value.
- Workout overview: tap Edit to reorder, group or remove exercises; hold an exercise for its menu.
- Programs: next workout on top, templates in view, sorting and filters behind View, and one + for programs, templates, import, exercises and chains. Program details, view mode and delete move to the program menu.
- You: a short index with four groups; appearance and text have their own page with a live preview.

## 0.72.6 - 2026-11-20

- Keep notes, rest, EMOM and session goals within reach in the exercise options panel. Expand individual sections for replacement, equipment and grouping, history, library settings, and removal.

## 0.72.5 - 2026-11-19

- Hold an exercise row and drag it to reorder within its group or superset. Neighbouring rows slide into place as you move.
- Remove an exercise using the compact × beside its name.

## 0.72.4 - 2026-11-19

- Remove exercises directly from the ongoing workout overview. Tap Restore to undo, or confirm removal when an exercise contains video clips.

## 0.72.3 - 2026-11-19

- Reorder neighbouring exercises from the ongoing workout overview, including exercises within a superset.
- Start or continue the suggested exercise from the overview, return with the workout button, and see when all sets are logged.

## 0.72.2 - 2026-11-19

- Improve touch recognition when swiping between exercises during a workout.
- Android Back now returns from the exercise view to the ongoing workout overview.

## 0.72.1 - 2026-11-19

- Swipe the exercise card or use the arrows to move between exercises in an ongoing workout. Rest keeps counting while you switch, and set rows keep their own swipe actions.

## 0.72.0 - 2026-11-19

- Workout in progress: see session progress, the next exercise and a fixed rest timer from the overview.
- Create, rename and remove groups and supersets. Collapse or expand them individually or all at once. Removing a group keeps its exercises, sets and notes.
- Choose a focused set editor or a compact log. Repetitions, added load and band assistance are clearly labelled, including at large text sizes.
- Edit workout, exercise and set notes from their own sheets and see previews as you train.

## 0.71.0 - 2026-11-19

- Workout: copied prescriptions stay separate, finishing opens the summary, and workout notes can be edited from the workout menu or history.
- Bands: reorder resistance within a band set, archive and restore individual bands, and see separate assisted and unassisted records.
- Workout and goals: keep load and repetitions labelled and give goal totals and workout actions more space at large text sizes.
- JSON import: preview additions, reused items and partial updates by name. An interrupted import reports what was saved.

## 0.70.0 - 2026-11-18

- Workout in progress: starting another workout while one is open now offers "Discard and start new" (after a confirmation) next to Resume, from every start point. Today's repeat and planned start also check for an open workout.
- Exercise note: always visible on the exercise card, one tap to edit in place, saved by itself; an "Add note" row when empty and a one-line preview on folded cards.
- Save as program workout: it never overwrites its original unless asked. When the name matches an existing workout it offers "Save as new" (the default, under a free name) or "Replace the original"; after saving, finishing the workout no longer offers to update the original.
- Time goals on one exercise, daily and weekly: set from the exercise page or the goal sheet (new "Exercise" scope, timed exercises only); they show in Today, the goal lists and history, and on the exercise card in the workout. Deleting an exercise removes its goals, moving its history moves them. Older app versions ignore them.

## 0.69.2 - 2026-11-16

- Records: a set with bands of unknown kg never beats the same work without bands (e.g. a 20 s banded advanced tuck front lever is no longer a record over 10 s without a band). Such sets are compared only with sets done with the same bands ("same bands" in mini-PRs and session volume), give no 1RM estimate and stay out of the best hold and best session; without bands always counts as less help.
- Progressions: for now, sets helped by bands do not count towards a step.
- Storage: the app no longer keeps temporary copies forever. Picked photos and videos are removed from the cache once stored (form-check clips are moved, not copied), and old exports, share cards and analysis frames are cleared at startup.

## 0.69.0 - 2026-11-12

- Switch to: an exercise in a chain shows the whole chain as a ladder, so any step is one tap away (not only the nearest two). It marks where you are, the steps reached and the one your sets suggest; with several chains, a chip picks which one.
- Compact layout: tighter page margins and spacing, smaller titles, a lower tab bar, and the back arrow sits on the title row.
- Very large text: the footer actions stack one per line (no more "Repeat workout" running off screen), the recap "better than last time" badge wraps, and tab labels keep their base size.

## 0.68.0 - 2026-11-12

- Workout: more compact everywhere. The open set is shorter (36 dp fields, same 48 dp touch areas), the rest bar fits on one line, "Copy last time" is a small link, and the card, last-time strip and dock take less room.
- Workout: set states are clear at a glance. A done set being edited is green, the next set to fill is blue (rail, number tag, NEXT); done rows are neutral grey.
- Workout: the set's chips (RPE, form, ROM, bands, rest, note, video) sit under a "Details" fold, closed by default, with a one-line summary.
- Workout: when an exercise uses bands, the open set shows its bands and assistance on one line, one tap to change them (colours only when the kg are unknown).
- Workout: "Add set" is a compact split button; the chevron holds "Add warm-up".
- Set details sheet: RPE, form and ROM are one-tap segmented rows (with a +½ toggle), then note and chips for bands, rest and video; rare actions and Remove set move to the ⋮ menu.
- Bands: one list of your bands; a tap picks or drops a band, its tension 1·2·3 sits on the same row, a held press renames it; the assistance shows on top.

## 0.67.1 - 2026-11-10

- Workout: after "Remove all sets" (or when no exercise has sets left) the dock keeps all its options: Telemetry and Workout with Add exercise, Finish and Discard. Telemetry without sets says to add one.

## 0.67.0 - 2026-11-08

- Programs: many programs stay manageable. The program in progress sits on top with its next workout and a Start button; search (from 6 programs), Active / Paused / Archived filters, sort by last use or name, dense rows with progress, and a menu to pause, archive, duplicate or delete. Ready-made templates move to the end.
- Programs: workouts can be organised as a sequence, by weeks or phases, or in groups. A "pick 1 of N" group holds alternatives (the least recent is suggested), extras stay outside the rotation, groups nest one level. Several groups can be selected and removed at once, keeping or deleting their workouts, with undo.
- Builder: generate the next weeks with a progression (reps per week, load, cap and reset, deload week), duplicate a week or group, edit several exercises together, add exercises by typing "curl 3x10 @7 r90", and see sets per category with low ones flagged.
- Workouts of a program have their own builder screen: name, notes, group, live summary, exercises by block, quick add, Start now.
- Narrated mode works in every workout, not only mobility ones.
- Workout: tapping empty space in an exercise's header folds or opens it. Every foldable list opens folded each time.

## 0.66.0 - 2026-11-08

- Workout: a new compact "ledger" layout. Every set is one row (number, reps or time, kg, done); the set in hand edits in place with − and + and completes from its own row, with its optional data as small chips under it (RPE, form, ROM, bands with their assistance, rest, note, video). Tapping a chip opens exactly that setting. Complete set is no longer in the footer.
- Workout: every set can be folded, the one in hand too (tap its number or any empty space in it); a folded set opens with a tap. Swipe right completes or reopens a set, swipe left removes it.
- Workout: the header is one line (name, time, sets, volume); exercises start folded except the one in hand; long names wrap by word.
- Workout: the set telemetry folds from its header and starts folded.
- Foldable sections start folded: program days, builder days with exercises, pose groups.
- Denser UI everywhere: buttons and inputs 48, list rows 56, tighter cards and spacing, smaller titles and tab bar; touch targets stay 48 dp.

## 0.65.0 - 2026-11-07

- EMOM: a running EMOM takes the whole screen, readable from the floor: huge round and clock, one cell per round with the reps it saved, this round's reps, +1 round and hold to stop. Workout (or back) returns to the workout and the EMOM keeps running in a one-line mini dock at the bottom; tap it to open the full screen again. Complete set is hidden for the EMOM's exercise.
- EMOM: +1 round (or Add round on the card) adds a round at the end with the same reps, with Undo while that round has not started.
- Workout: a more compact logger: the workout name shares the top row, Complete set has a details button beside it, the set in hand is slimmer; the set title no longer overlaps its state and no word breaks in the middle at large text.
- Toasts can always be swiped away sideways, also on screens with a running clock, and hide on time there.

## 0.64.0 - 2026-11-06

- Exercises: an exercise's link can be a StretchStrong exercise (`stretchstrong://exercise/<id>`, or just its id). Tapping the reference opens it in the StretchStrong app: first the link, then, on Android, the OPEN_EXERCISE action with the id.
- Import: a movement whose id is a StretchStrong id opens in StretchStrong when it has no link of its own (new movements, and existing ones without a link).

## 0.63.1 - 2026-11-06

- Workout: trying to finish with a left / right set that has only one side done now opens a sheet listing every such set (exercise, set, missing side, L / R badges) with a button that takes you to it, instead of a system alert about the first one.

## 0.63.0 - 2026-11-05

- Workout: an exercise is selected (blue "Now" card, telemetry, Complete set, rails) when you expand one of its sets, not on every touch; the selected card keeps the room of its own Complete button, so nothing moves.
- Workout: the "Vs last time" metrics fold away and are closed by default; "Show sets" is always there and opens the sets inside the folding part.
- Workout: the Workout rail opens a vertical list of options (Add exercise, Finish workout, and Cancel workout set apart); Cancel workout moved out of the top menu.

## 0.62.1 - 2026-11-05

- Workout: selecting an exercise by touch no longer moves anything: every card leaves its own Complete button out while the fixed one exists, the telemetry tiles keep their height and the Telemetry rail always reads "Live".
- Workout: an exercise with only warm-ups left can be selected too.

## 0.62.0 - 2026-11-04

- Workout: the exercise you touch last is the selected one: blue "Now" card, telemetry, Complete set and rails follow it until it has no working set left to do.
- Workout: once the last set of the analysed exercise is done, the "Now" card and the telemetry move to the next exercise with sets to do.
- Workout: the bands section of the active set folds to one line (bands and assistance) and keeps its edit button; the choice is remembered.
- Docs: JSON Schema of the import file (`docs/trackitbetter-import.schema.json`).

## 0.61.3 - 2026-11-03

- Workout: the blue "Now" card is the exercise the telemetry analyses (the one of the last completed set).

## 0.61.2 - 2026-11-02

- Workout: "Copy last time to all sets" also brings the warm-ups of last time that the exercise does not have yet, in front of the working sets.

## 0.61.1 - 2026-11-02

- Workout: choosing the RPE no longer completes the set; the set is completed by Complete set, its check or a swipe.
- Workout: after the first set, the telemetry analyses the exercise of the last completed set.

## 0.61.0 - 2026-11-02

- Workout: new Mini PR when the total reps (or seconds) at the same load beat every earlier session with the same number of sets, e.g. 3 sets at 20 kg adding up to 16 reps where the best 3 sets at 20 kg added up to 15.

## 0.60.2 - 2026-11-01

- Workout: the timer can be minimised again with the dock rails; a new rest shows its full timer.
- Workout: the blocks of the lower dock (panel, Complete set, rails, timer) have one step of spacing between them.

## 0.60.1 - 2026-11-01

- Workout: focus mode, which carries the new active set (RPE / form / ROM cells, bands, work output) and the Telemetry and Workout rails, is now on by default. It can still be turned off from the workout menu.

## 0.60.0 - 2026-10-31

- Workout (focus mode): the active set follows the new design: previous matching set, reps and load side by side, work output bar, band assistance, RPE / form / ROM cells, additional metadata, next set and rest.
- Workout (focus mode): "Complete set" is fixed above the footer; Add exercise and Finish workout moved into a Workout rail, next to a Telemetry rail.
- Workout: exercise telemetry compares the exercise in hand with its last five comparable sessions (RPE, form, ROM, band help, total work, best reps at this load) and can be turned off from the workout menu.
- History now keeps which apparatus each session used, so baselines never mix apparatus.

## 0.59.7 - 2026-10-31

- Workout: with a total goal, completing a set adds the next one before the list redraws, so it changes once.
- Workout: folded set rows no longer render blank after a set is completed.

## 0.59.6 - 2026-10-31

- Workout: copying last time's values no longer copies the RPE.
- Workout: the open set stands apart from the folded rows (accent bar and ink lines).
- Workout: while an EMOM runs, its planned sets are one quiet line.
- Releases now include a zip of the source code.

## 0.59.5 - 2026-10-29

- Narrated workout: each set is marked done as soon as its timer ends or you confirm the reps, and opens again when you step back onto it.

## 0.59.4 - 2026-10-27

- Workout: the fold chevron of a set always sits at the right edge of its row, folded or open, at every text size; the set menu moved next to the chips (normal text) or beside the chevron in the strip (large text).

## 0.59.3 - 2026-10-27

- Workout: more space between the reps and kg row and its fill bar, in the open set and in the compact row.

## 0.59.2 - 2026-10-27

- Workout: the button that closes a set keeps the 48 dp touch target at small interface sizes (it used to shrink to about 31 dp at 70 %).
- Profile: changing the interface or text size rebuilds the settings from scratch, so no row keeps the layout of the previous size.

## 0.59.1 - 2026-10-26

- Exercise in a finished workout: under each set, the exact bands used (colour, name, tension and kg of help).
- Workout, large text: a folded set is always a single row (number, values, form to give, check box), like the compact list; no chips or scale under it.

## 0.59.0 - 2026-10-26

- Workout, large text: the open set is a sheet with a dark strip (number, name, fold, menu) and a 2 dp border, wider than the rows; the other sets are quiet one-line rows (number, values, check box) with a dashed rule, with their chips and scale hidden until you open them. A rating still to give stays under its row.

## 0.58.6 - 2026-10-26

- Workout: the exercise card is an opaque card at every text size, and the open set sits inside it on its own background, so the dot grid shows only outside the cards.

## 0.58.5 - 2026-10-26

- Workout, large text: a completed set has a green background and border, so it stands out from the sets still to do.

## 0.58.4 - 2026-10-26

- Exercise history: under each set that used bands, the band names and tension are written next to their colour swatches.

## 0.58.3 - 2026-10-26

- Fix: the fold controls of the workout bar and the set title meet the 48 dp touch target; the large-text set layout test passes again.

## 0.58.2 - 2026-10-26

- Workout: the bottom bar (rest countdown and Finish) folds to a strip and opens again; the rest bar has its own fold control.
- Workout, large text: tapping the set title ("Set N") folds the set to its one-line summary; tapping the summary opens it again.

## 0.58.1 - 2026-10-26

- Exercise history: the bands of each set show as colour swatches (one per band, a gap between sets), so the elastici used are readable at a glance; the text keeps the loads.

## 0.58.0 - 2026-10-26

- Program editor: each prescribed exercise can be set as warm-up, main work or mobility. The choice is kept when the workout starts, and when a workout is saved into a program.

## 0.57.4 - 2026-10-26

- Program editor, exercise prescription: the sheet is grouped into Work (position, mode, sets, reps), Rest, RPE target, Load and Note, each in its own block with even spacing; rest presets fill their rows evenly; the load stepper no longer squeezes its label.

## 0.57.3 - 2026-10-26

- Maximum zoom: the open set now shows its Rest chip too, and a set you complete is rebuilt cleanly so it no longer vanishes.

## 0.57.2 - 2026-10-26

- Large text and zoom: the set you open from the list now shows all its chips (RPE, form, ROM, bands, rest, video, note), not only the ones already filled.

## 0.57.1 - 2026-10-26

- Profile: two smaller interface sizes (70 and 78 %), eight steps in all.

## 0.57.0 - 2026-10-26

- Compare with: the picker is now a full sheet over the exercise's whole history. One-tap shortcuts (last time, same workout, most work, best set, heaviest, first time), search, filters (period, workout name, RPE 8+, with note), sorting, a monthly list that loads in pages, a bar chart of every workout and a calendar.
- Large text: rows stack one field per line as soon as text size times interface size reaches 125 %, so steppers no longer overlap.
- Set chips: Rest opens the rest settings and Video opens the technique check directly, instead of the set menu.

## 0.56.2 - 2026-10-26

- Profile: interface size now has six steps (85, 92, 100, 110, 120 and 130 %), shown as percentages.

## 0.56.1 - 2026-10-26

- Workout: one set open at a time (opening a set folds the others), completing a set folds it and opens the next, and an "Open all / Close all" button on each exercise.

## 0.56.0 - 2026-10-26

- Technical look across the whole app: IBM Plex, dot-grid ground, registration marks, squared 4 dp corners, ink-lined surfaces, ruled mono tags, graduated bars.
- Profile, Font: per-role font choice (text, titles and buttons, figures and tags) and presets, with a live preview.
- Profile, Sets: choose the exercise card layout (table or open rows), standard or large set buttons, and the done button on the right or left, with a live preview.

## 0.55.3 - 2026-10-26

- Profile, new Font section: choose the app font per role (text, titles and buttons, figures and tags) or a preset (technical, classic, system), with a live preview built from the real components.

## 0.55.2 - 2026-10-26

- Whole app, technical look: IBM Plex everywhere (Sans for text, Sans Condensed in capitals for titles and buttons, Mono for figures, tags and units), a dot-grid ground on every screen, registration marks at the corners of cards and lists, section titles as ruled mono tags, ink-lined buttons, icon tiles, segments, chips and fields, graduated progress bars, and mono capitals in the tab bar.

## 0.55.1 - 2026-10-26

- Whole app, squared look: every corner is now 4 dp (cards, lists, buttons, chips, fields, sheets, pills and icon buttons), surfaces have no shadow and are drawn with thin ink lines, and the corner sizes come from one token (`radii`).

## 0.55.0 - 2026-10-26

- Workout, "instrument" look (preview branch): the workout page is redrawn like a technical sheet. A dot-grid ground, square 4 dp sheets with thin ink lines and registration marks, "Fig. 01 · Now" tags, a header with three readings (time, sets, volume) in a mono face (Martian Mono), flat segments for progress and mono tags for the blocks.
- Workout: every set is a row with its value, a graduated bar (the fill is the set, the brown marker is last time's value), its RPE, form and ROM, and a check box that completes it or reopens it. The open set keeps its steppers, chips and pickers; chips are square and invert when open.

## 0.54.8 - 2026-10-26

- Workout: tapping the empty part of an open set's row closes it again.

## 0.54.7 - 2026-10-25

- Workout: more space between a set's row and its chips.

## 0.54.6 - 2026-10-25

- Workout: the exercise card has a clear header: name, collapse chevron, video and menu buttons share one row. The set number in a row turns a set into warm-up and back (W, dashed). A set opened in the table is one row whose value is the editable field (reps or hold time), with − and + around it and the close arrow after its chips. The timed value no longer has its own box and caption.
- Workout: L and R in the set number; spacing follows the spacing scale.

## 0.54.5 - 2026-10-25

- Workout: the exercise header lines up its name, chevron, video and menu buttons on one centre line; "Now" sits above the name.

## 0.54.4 - 2026-10-25

- Workout: a tap on the set number in the row switches the set between working and warm-up (shown as a dashed circle with W); the small badge inside the open set is gone.

## 0.54.3 - 2026-10-25

- Workout: spacing of the set rows and card follows the spacing scale (4, 8, 12, 16, 24) and the 48 dp rows grow with the text; the L/R letter sits cleanly in the set number.

## 0.54.2 - 2026-10-25

- Workout: left and right sets show L or R in their numbered circle instead of before the reps; a little more room between the set badge and the steppers.

## 0.54.1 - 2026-10-25

- Workout: the exercise is now a card like the design: name in capitals with "Now · 2 of 5" above it, column labels in capitals, hairlines between the set rows, a numbered circle per set (green when done, blue for the one in hand), the open set on a grey band with its fields on white tiles, flat chips, and "Add set" closing the card. Opening a set also shows rest, side and video chips that open the set's sheet; the other chips and all fields are unchanged.

## 0.54.0 - 2026-10-25

- Workout: the sets of an exercise are now a table (set, kg, reps, RPE, form) with one row each. The set to do next opens by itself with its steppers and the RPE, form, ROM, bands and note chips; a tap on any row opens or closes it, and a set that is done stays open until its form is rated. Swipe and long press work on the rows as before. Very large text, narrow screens, a running EMOM and finished workouts keep the previous layout.

## 0.53.0 - 2026-10-25

- Workout: a lighter top. The title shows "x/y sets" and the volume, a bar with one segment per exercise replaces the set meter (green when finished), and the exercise in hand is marked "Now · 2 of 5". The check-in shows only before the first set.
- Workout: a new menu (the three dots next to the clock) holds check-in, focus, voice, narration, collapse all, save as program workout, remove all sets and discard; the last two no longer sit at the bottom of the list.
- Workout: tapping an RPE value on the set in hand completes it, so a set with RPE takes one tap less (not for timed sets or EMOM rounds).

## 0.52.1 - 2026-10-25

- Progressions: tapping an exercise in the list opens it without the slide animation.

## 0.52.0 - 2026-10-25

- Workout: switch an exercise to one of its progression tree in two taps. The exercise's options open with "Switch to": the nearest easier and harder exercises, variations and prerequisites, one tap each; the one your sets point to comes first (easier after a working set at RPE 9.5 or more, or 1.5 above its target; harder once the target of its chain step is reached). Sets already done stay with the exercise they were done on, so its history and records do not change; the sets still to do go on with the new exercise (adapted when the measure changes, or started from its last time). "Restore" undoes the switch. "Choose another exercise" opens the classic search; changing the exercise there now keeps done sets the same way.
- Fix: the exercise page had two sections with the same key, which could duplicate or hide a section.

## 0.51.1 - 2026-10-24

- Progressions: a "Compared with your history" list shows where what you did differs from the chain targets: a step started before reaching the target of the one before it, or a target reached with the next step not started yet. A tap opens the chain.

## 0.51.0 - 2026-10-24

- Progressions: chains are yours. Create a chain (name, skill, description), add exercises in order, insert a step between two, reorder, set what to reach before moving on (sets × reps or seconds, sessions in a row), mark a step reached, remove a step with Restore; split, merge, duplicate, export or delete a chain. An exercise can be in several chains. The 15 catalog chains became editable chains with the same steps and targets (schema v23).
- Relations between single exercises: harder, easier, needed first, variation, each with an optional target and note; added, edited or deleted (with Restore) from the exercise page. A loop (A → B → A), a duplicate or a relation to itself is shown before saving.
- Exercise page: a Progressions section with the easier exercises below and the harder ones above (all chains or one chain), your best result and a check on reached steps, "also after …" when an exercise follows two others, and actions to add a relation, add it to a chain or start a chain from it.
- Progressions screen (Programs → Exercises): every chain with steps and level reached, exercises without relations, new chain, import from JSON, export some or all chains.
- JSON import/export: `chains` and `links` (see docs/IMPORT_JSON.md, example in docs/import-examples/example-chains.json). Importing adds only what is missing (a chain with the same name gets only its new steps), the preview says what will be added, and a file that would make a loop is refused. Chains and relations are also in full and library backups.

## 0.50.0 - 2026-10-22

- JSON import: a movement can carry `images` (base64). They are added to the movement's page, also when the movement already exists, after its own images; an image already added by an earlier import is skipped. A file with only movements and images works as an addendum: it adds just the missing pictures (schema v22).

## 0.49.1 - 2026-10-22

- Exercise images: no limit on how many images an exercise carries; the library picker takes any number at once.

## 0.49.0 - 2026-10-22

- Exercises: images of how an exercise looks, shown only on its page. Add up to 12 (camera or several at once from the library); a row of previews opens each one full size, with previous/next, earlier/later to reorder, and delete. Images follow the history when it moves to another exercise, go away with the exercise, and are part of full backups (schema v21).
- Import example: `docs/import-examples/daily-practice-routine-program.json`, the Daily Practice Routine as a program with one session of ten mobility movements.

## 0.48.1 - 2026-10-21

- Goals: in the goals list, the active and passive goals of a movement tag sit under its total (indented, with a connector), also when only the active or only the passive one exists (then a heading with the tag name sits above). Up and Down move a child among its siblings and a total with its whole group.

## 0.48.0 - 2026-10-20

- Goals: the sheet of a movement tag sets up to three goals at once: Total (everything under the tag), Active and Passive mobility, each with its own switch, measure (minutes or reps) and target. Reopening a goal of the tag shows and edits all of them; the tag's detail page counts the right exercises for active and passive goals.

## 0.47.0 - 2026-10-20

- Goals: a daily or weekly goal by movement tag can count only active or only passive mobility (All / Active / Passive). Two goals on the same tag with different types are counted apart. Exercises with no mobility type count in All only.

## 0.46.1 - 2026-10-19

- Comparison: "Pick one" lists the exercise's history rows (date, workout, every set, averages, trend), as in its Storico, and a tap chooses the workout to compare with.

## 0.46.0 - 2026-10-19

- Workout: "Remove all sets" in an exercise's options and at the end of the workout empties the sets and keeps the exercises, with a Restore toast.
- Comparison: besides "Same workout" and "Any workout", a third "Pick one" shows a short list of past workouts of the exercise to compare with.

## 0.45.8 - 2026-10-19

- Workout: a long set note shows on up to three lines in its chip instead of one, and the in-place note editor stops growing at a fixed height and scrolls.

## 0.45.7 - 2026-10-19

- Workout: the Note chip of a set opens the note right under the set with the keyboard already up (saved on leaving the field); the set sheet stays on the long press and the three dots.

## 0.45.6 - 2026-10-19

- Workout: turning focus mode off with a set open no longer makes that set vanish and leave a blank gap.

## 0.45.5 - 2026-10-19

- Workout: a set's chips and its RPE, form and ROM scales line up under the values with even margins; the scales show every value on two rows instead of a strip cut at the edge.

## 0.45.4 - 2026-10-19

- Focus mode: the set card uses one even spacing between header, fields, chips, scale and button; folded sets sit closer together; chips and scales of a done set line up with its text.

## 0.45.3 - 2026-10-19

- Focus mode: the set's value chips and scales sit inside the set card, above "Complete set"; collapsed sets no longer open RPE scales; a done set opens the form scale instead of the RPE one, so the next set stays in place.

## 0.45.2 - 2026-10-19

- Workout toolbar: check-in and "Collapse all" share the first row; Focus, Voice and narration chips sit side by side on their own row, left-aligned, instead of stacking in the middle.

## 0.45.1 - 2026-10-19

- Set values work like tabs: the chips RPE · Form · ROM · Bands · Note pick what to edit, and only the chosen scale shows below them, in its own panel. By default the first value still to fill opens (RPE, then form once the set is done, then ROM).

## 0.45.0 - 2026-10-19

- Workout: every value of a set is one tap away. Under the set in hand, the done sets and (in a finished workout) every set, a strip of chips shows RPE, Form, ROM, Bands and Note: filled with the value, or dashed when empty. RPE, Form and ROM open their picker right there (tap again to close); Bands and Note open the set's sheet straight on the bands or on the note. Record, clip and pose chips stay.

## 0.44.0 - 2026-10-19

- Workout: once a set is rated and a later set is done, its RPE, form and ROM pickers fold into value chips (RPE 8 · Form 4 · ROM 4,5, with bands, record, clip and note chips); tap a chip to reopen its picker. The set just done keeps its pickers open. In a finished workout every set shows its values as chips. The chips are now 32 dp tall with a larger touch area and wrap onto more lines.
- New Focus chip on the workout screen: the set in hand opens as a large one-column block (big fields, one set at a time), the others fold to one line. The choice is remembered.
- Nothing was removed: every field, action and menu of a set is still there.

## 0.43.0 - 2026-10-19

- When a workout started from a program ends with a different structure (exercises added or removed, other order or number of sets), the app offers to update the prescribed workout in the program too.
- From a past workout that belongs to a prescribed workout, a new "Update prescribed workout" button takes what was done (exercises, order, sets, targets, loads, rest) back into the program.

## 0.42.0 - 2026-10-19

- Goal history: a calendar icon on the goals screens opens a month calendar of the days where all goals were reached (green with a check) or some (2/3), with the goals of the day you tap; the Weekly tab lists the weeks with an expandable detail. Current and best streak of days or weeks.

## 0.41.3 - 2026-10-18

- Narrated workout: finishing no longer checks that both sides of an L/R set were done in the narration, so narrating only the side left to do (the other already done in the workout) saves it and returns to the workout.

## 0.41.2 - 2026-10-18

- Toasts (such as "Set removed") can be swiped away sideways.

## 0.41.1 - 2026-10-18

- Exercise options: "Compare with" is now a choice between "Last time in this workout" and "Last time of this exercise", instead of a list of past workouts.

## 0.41.0 - 2026-10-18

- Weekly goals can be derived from the daily ones: "From the daily goals" on the weekly goals page turns each daily goal into a weekly one (daily total times the days per week you choose, up to 7). It shows what will be added first, leaves weekly goals that already count the same thing as they are, and every goal can be edited afterwards.

## 0.40.1 - 2026-10-17

- Goals: a one-sided exercise counts once, not once per side: 10 reps (or 30 s) on each side count 10 (30), unequal sides count their mean. Same as the statistics. Daily and weekly goals.
- Programs can be imported from a JSON file also from the Programs tab ("Import programs from JSON"); the format now takes a RPE per set. Example in docs/import-examples/example-program.json.

## 0.40.0 - 2026-10-17

- Weekly goals: the same goals as the daily ones (category, movement group or tag, in minutes or reps, tap a goal to open it in place, details, mini session), counted over the week from Monday to Sunday. Two separate pages, Daily and Weekly, with a switch at the top of each, under one "Goals" area on the Today screen that shows a card for each.

## 0.39.0 - 2026-10-17

- Import from JSON: a file can bring in custom movements, mobility routines and programs (not only mobility). You see what it holds before anything is added; movements already in the app are reused. Open it from Mobility → Create → "From a JSON file" or Data → "Import from JSON". Format and an example (Tom Merrick, 15 Minute Full Body Mobility) in docs/IMPORT_JSON.md.

## 0.38.2 - 2026-10-16

- ROM counts for mini PRs like form: a higher average ROM than last time is a mini PR ("better ROM" in the workout summary, green ↑ on the folded exercise), and a lower one blocks the "same work at a lower RPE" mini PR.

## 0.38.1 - 2026-10-16

- Workout: the ROM chips (1 to 5) sit right under each working set, like the RPE row, so you rate it without opening the set sheet (also in the finished workout's editor).

## 0.38.0 - 2026-10-16

- "Vs last time" now compares an exercise with its latest time in the same session (a workout with the same name, e.g. the same program day), set 3 with set 3; with none, it falls back to the latest time anywhere.
- Per exercise, pick another past workout to compare with from the exercise options ("Compare with"), or go back to Automatic.
- Profile: choose the default comparison, Same session or Any workout.
- Backups now keep an exercise's total goal and chosen comparison (the total goal was missing from the restore format).

## 0.37.1 - 2026-10-16

- ROM now counts everywhere form does: "vs last time" (average ROM, red ↓ when lower), the workout recap, the exercise history and the entry page, and Statistics (new metric: Average ROM).

## 0.37.0 - 2026-10-16

- ROM: every working set can be rated for range of motion with the same 1 to 5 chips as form (set sheet, under Form).
- Average RPE, form and ROM of an exercise can now be set during the workout too, from the exercise's options (they go to its done working sets).

## 0.36.4 - 2026-10-16

- Workout: a "Copy last time to all sets" button under each exercise fills every open set from the matching set of last time (warm-ups with warm-ups, working sets with working sets) in one tap.

## 0.36.3 - 2026-10-16

- A new exercise in a workout starts from last time: same warm-ups and working sets, loads, rest and bands (RPE and notes start empty).
- Starting a program day also brings last time's warm-ups and bands.

## 0.36.2 - 2026-10-16

- Copy last time: warm-up sets now match last time's warm-ups, and working sets match working sets, by position.

## 0.36.1 - 2026-10-15

- Micro-session: the exercise picker stays open and lets you tick several exercises at once (tap again to untick), then Done adds them all.

## 0.36.0 - 2026-10-15

- Today's goals, more compact: a segment bar with one segment per goal replaces the big header, and every goal is one row (name, what it counts, today's amount, what is left or how far past it).
- Tap a goal to open it in place: change its daily total with − and +, open its details, edit, duplicate, move it up or down, or delete it (with Undo). Goals stay the same every day until you change them.
- The Today card is one compact block (reached count, segment bar, what is still missing); the goal details show the total next to the title.

## 0.35.0 - 2026-10-15

- Today's goals: set totals to reach today by main category (push, pull…), movement group (vertical pull…) or movement tag (hip flexion…), in minutes (timed sets) or reps. Every working set done today counts, mini sessions included.
- A card on Today shows how many goals are reached and the open ones; the goals screen lists what is left and what is reached, and each goal shows where today's total came from and the exercises that count, ready to start a mini session.

## 0.34.1 - 2026-10-15

- Rest: the +15 s / −15 s buttons now change the rest saved on the set, so the recorded rest (and the comparison with last time) is the one you actually took.

## 0.34.0 - 2026-10-15

- Exercise page: a History row near the top (number of sessions and the last date) opens every session of that exercise, newest first, grouped by month.
- Each history row shows the sets, average RPE and form, and how the total compares with the previous session (↑ / = / ↓). Tapping it opens that exercise in that workout, where ◀ ▶ step to the older or newer session (3 of 24), with Whole workout and Edit one tap away.

## 0.33.5 - 2026-10-14

- Workout: the RPE and form rows are one line each that scrolls sideways to reveal every value (half points included); they open on the chosen value, or on 7–8 and 3,5. With very large text they still wrap.

## 0.33.4 - 2026-10-14

- Workout: RPE half points (6,5 · 7,5 · …) are back on the set row itself; all nine values show, wrapping onto a second line.

## 0.33.3 - 2026-10-14

- Reps and kg fields always open the numeric keypad (never the full keyboard with symbols). A negative load (band assistance) is set with the − button.

## 0.33.2 - 2026-10-14

- Form ratings go from 1 to 5 in half steps (1,5 · 2,5 · …), in the workout, the exercise averages and backups.

## 0.33.1 - 2026-10-14

- Very large text: completing a set always moves on to the next one, the set in hand can no longer be swiped by accident, and set rows no longer fade in (rows could stay invisible on some phones). The set menu is no longer nested inside the row button.

## 0.33.0 - 2026-10-14

- Total goal per exercise: reach a total of reps, time or metres in as many sets as it takes. Set it in a program (Fixed sets | Total goal in the exercise sheet, with an optional per-set start) or during a workout from the exercise menu.
- In the workout the card shows "32 / 50 reps · 18 to go", turning green when reached (with any extra). Each completed set adds the next one, filled with the last value but never more than what is left.
- Self-regulated rest: after a set under a total goal a clock counts the rest up, with the usual rest timer one tap away.
- The exercise detail in the recap shows whether the goal was reached.

## 0.32.0 - 2026-10-14

- Program builder: each exercise is now one compact row (grip, name, chips for sets, load, rest, RPE) and opens in a sheet to edit sets, target, rest, RPE, load and note, with move up/down, replace and remove. Dragging no longer fights an open editor.

## 0.31.2 - 2026-10-14

- Program builder: the dragged exercise is opaque with an edge (no more overlapping text), its editor folds while you drag, quick values (hold, rest) sit in an even grid, and the rest value no longer wraps onto two lines.

## 0.31.1 - 2026-10-13

- Equipment: renaming a band set and going straight back (keyboard still open) now keeps the new name; it is saved on the way out.

## 0.31.0 - 2026-10-13

- Workout recap: opening a workout from the Log (or Stats, or an exercise's history) shows its recap first: duration, sets, exercises, reps, kg lifted, average RPE and form, the records, what beat last time and every exercise with its trend. Edit opens the editable workout as before; Repeat starts it again; Share is at the top. The screen after finishing uses the same recap.
- Exercise in a workout: tap an exercise in the recap for all its numbers in that workout: totals and averages, every set (RPE, form, rest, notes, record sets highlighted), a today-vs-last-time table and the records it set.

## 0.30.6 - 2026-10-13

- Workout: Discard workout, Save as program workout, How are you feeling? and the Voice chip are visible again (no hidden menu).
- RPE is back before you complete a set (the set in hand and the done ones), as five whole values in one row aligned with Form; halves stay in the set menu. An exercise still folds only after its form is rated.
- No more flicker or vanishing sets: set rows and exercise cards no longer run layout and exit animations.

## 0.30.5 - 2026-10-12

- Tidier workout screen: the title stays on one line with the stopwatch beside it; voice and a ⋮ menu (How are you feeling?, Save as program workout, Discard) sit in one quiet row; the bottom bar is a compact + and a wide Finish.
- Set rows lose the column headers (the first row labels its value), a set with no load shows a single "+ kg" until tapped, and RPE (whole values; halves in the set menu) appears once the set is done.

## 0.30.4 - 2026-10-12

- Very large text: the workout shows one set at a time as a clean one-column card (labelled fields with big − and +, RPE in rows, one wide Complete / Start hold button); the other sets fold to a single line you tap to open. Add set and Add warm-up become full-width buttons.

## 0.30.3 - 2026-10-12

- With very large text, each set in a workout stacks vertically: reps on one line, kg on the next (both labelled), done and menu below.

## 0.30.2 - 2026-10-12

- Very large text: the bottom bar of a screen (e.g. Add exercise and Finish workout with the rest timer) no longer pushes its buttons off the screen. The buttons stay side by side and wrap their labels, come before the rest timer, and the bar never takes more than half the screen (it scrolls inside if needed).

## 0.30.1 - 2026-10-12

- Number fields accept numbers only, whatever the keyboard or a paste offers: reps and sets (and other whole-number fields) open the plain number pad without a decimal separator; kg fields (set load, bodyweight, band kg) take digits with one decimal separator, and a minus only where a negative load is allowed.

## 0.30.0 - 2026-10-12

- Starting a program workout prefills each set with what you did the last time you did that same workout: reps, time or distance and load, set by set (and side by side for unilateral exercises). Extra sets the plan now has repeat the last one done. A workout never done before still starts from the plan's targets and loads. The same applies to mobility routines started as a regular workout.

## 0.29.3 - 2026-10-12

- Duration fields (holds, rests, timed sets, the estimator) open the plain number pad and accept digits only. They read like a kitchen timer: up to two digits are seconds (45 is 0:45, 90 is 1:30), longer entries end with the seconds (130 is 1:30, 1000 is 10:00). Editing starts from the current value in the same form.

## 0.29.2 - 2026-10-12

- Bands can be renamed where they are used: a pencil next to each band in the workout's band picker and in the band order opens "Rename band". In a band set the rows show a pencil too (tap opens the band's name, colour and kg). The band keeps its id, so sets already logged with it show the new name.

## 0.29.1 - 2026-10-12

- Rest countdown notification: the time left is now shown large in the body of the notification and ticks every second with the app in the background or closed (the system draws it). Before, only the small header clock counted down, which some phones hide.

## 0.29.0 - 2026-10-12

- Text follows the phone's font size up to 200% (was 140%). You → Appearance → "System text size" can keep the old limit (up to 140%). Body text grows fully; headings grow less and large numbers (timers, titles) least, so they stay on screen.
- Layouts adapt from 150% text: footer actions stack, a heading's action moves under the title, stepper labels go above their controls, segmented choices wrap two per row, menu tiles go two per row. Tab labels grow up to 130% so the bar keeps five tabs. The RPE and "last time" chips widen with their text.

## 0.28.4 - 2026-10-12

- Rest timer outside the app: the end-of-rest alert now rings on the alarm channel, so it is heard with the app closed and the phone on silent, and it is scheduled before (and independently of) the live countdown, so a failing countdown can no longer cost the sound.
- The live rest countdown in the notification shade uses its own white stopwatch icon and a default-importance silent channel, so it is listed with the active notifications and shown on the lock screen instead of being folded away.

## 0.28.3 - 2026-10-12

- Narrated mode always starts with the voice on (routines and workouts); the speaker button in the player turns it off for that session only. The voice switch in You is gone.
- Narrated workout: finishing now marks the sets done, each with the time it was done (before, no set was saved). A unilateral pair with one side already done narrates only the other side.
- Narrated player: a pending repeat of an announcement is dropped after Skip, Back or leaving, and is not repeated while speech is under way; an interrupted session resumes only if the plan is unchanged.
- "Regular workout" from a routine uses the routine's saved name and fills the target in the exercise's own measure (left open when they disagree).
- Home "Choose a workout" offers to resume the open workout instead of starting a second one. Deleting a routine while it is saving no longer brings it back.

## 0.28.2 - 2026-10-12

- Mobility: the play button of a routine (in the list, the suggested card and the builder) now always starts the narrated player with the voice on; the silent start is gone (the voice can still be turned off inside the player). The second button opens the routine as a regular workout.
- Narrated player: when the phone's text-to-speech reports an error, the player says so on screen instead of staying silent.

## 0.28.1 - 2026-10-12

- Narrated player: an announcement that does not start within 1.5 s is spoken once more, so the voice is not lost when the speech engine drops the first request (in 0.27.0 only the beeps of the last three seconds were audible).

## 0.28.0 - 2026-10-12

- A mobility routine can now be done as a regular workout too: its menu has "Start as a regular workout", which opens the usual workout screen with the sets prefilled (rounds as sets, hold seconds or reps as target, rests carried over), next to the guided player and the narrated mode. It asks to resume first if a workout is already open.

## 0.27.1 - 2026-10-12

- Narrated player: the announcement of the exercise before the preparation countdown is no longer lost. The player now waits for the previous speech to be stopped before speaking, so a late stop cannot flush the new announcement and start the countdown in silence.

## 0.27.0 - 2026-10-12

- Mobility home: routines are grouped by program, in sections you can collapse (the choice is remembered). A routine made from a program workout is filed under that program; older ones are matched by the name of the workout, otherwise they sit under "No program". The menu has "Move to a program".
- Compact routine rows: Narrated, Start and a menu in 48 dp buttons, with a "Create" button at the bottom right (new routine, from a workout, convert a program). The exercise cycles are folded by default under the routines.
- Routine builder: saves by itself after a pause; a routine without a name takes the name of its first drill instead of being lost; Start and autosave can no longer create it twice; duplicate a drill; star as favourite; 40-drill limit explained; the "added" message fades; save errors show Try again.

## 0.26.0 - 2026-10-12

- Home: "Choose a workout" under the main card opens a list of all programs (yours first, then the built-in ones) and, one tap further, their workouts, so you can start any of them without going through the suggested one or an empty workout. "Empty workout" stays next to it.

## 0.25.0 - 2026-10-12

- Mobility home: a "Suggested today" card at the top proposes the routine never run, or run longest ago (favourites first), with its length and when it was last run, and a play button. The last run is remembered from now on; routines run before this version show as not run yet.
- Weekly mobility goal: tap the week summary to set 30 to 150 minutes (or none); a bar shows the progress, counted on hold time over the last 7 days.

## 0.24.0 - 2026-10-12

- Mobility home redesigned: a Create row (new routine, from a workout, convert a program), All/Favourites filter, and one card per routine with Start (silent) and Narrated buttons plus a menu to edit, duplicate, favourite or delete.
- New "From a program" screen: pick one of your programs or a built-in one and turn a single workout, or every compatible workout, into mobility routines. Each workout is rated Compatible, Partial or Not compatible; only the mobility exercises are copied (sets become rounds, targets become holds or reps, rests carry over). The program does not change.
- Routine builder: drills used in other routines appear as one-tap chips (with the settings last used) and an Undo toast; drill cards fold to a one-line summary; the routine saves itself when you leave, and Start / Narrated sit in the footer.

## 0.23.4 - 2026-10-12

- Narrated player: the spoken countdown numbers (3, 2, 1) no longer cut an announcement that is still being spoken.

## 0.23.3 - 2026-10-12

- Narrated player: the countdown of a set, preparation, switch or rest now starts when its announcement has finished, so the voice no longer eats into the time (at most 8 s of waiting). Without voice it starts at once; pausing during the announcement skips the rest of it.

## 0.23.2 - 2026-10-11

- The stopwatch also runs in the narrated player (workouts and mobility routines), under the top bar.

## 0.23.1 - 2026-10-11

- The workout screen now shows a stopwatch under the title, ticking every second from the start of the workout until you finish it.

## 0.23.0 - 2026-10-11

- Narrated mode for mobility workouts: a mic chip on a workout made only of mobility exercises starts a hands-free session. It announces each exercise and set, counts down a preparation before every set and every change of exercise, runs holds on their own and waits for Done on rep sets, follows supersets round by round and announces the rest, which is separate from the preparation. Sets are marked done when you finish. New Narration section in You: spoken cues on/off and the preparation length (default 5 s). The guided mobility routines share the same player; a rest is no longer stretched into the preparation, which follows it.

## 0.22.0 - 2026-10-09

- Estimate your max: new screen on Home (above the pose analysis), independent of any exercise. From one set (reps or hold, RPE, bodyweight or external load only, added load, bands or manual help) it shows max reps or longest hold, estimated 1RM and the load for 1, 3, 5, 8, 10 and 12 reps. It reuses the exercise page's stat tiles, RPE picker and bands picker.

## 0.21.12 - 2026-10-08

- Estimated max (reps or hold) can be read at any trained net load: chips under the estimate (from the most help to the most load added, "−25 kg", "Body", "+10") choose the condition, so you see the estimate with a given help, without help, or at a given load. It opens on the most recent one, and the chosen chip stays in view.

## 0.21.11 - 2026-10-08

- Reps by load or help: the chips of the 5 most recently trained loads are now in scale order, lowest to highest (like the ‹ › step), instead of most recent first.

## 0.21.10 - 2026-10-08

- Reps by load or help with many trained loads: the selector keeps one height however many loads there are. A step ‹ › moves to the next lower or higher load (to compare close ones), chips jump to the 5 most recently trained loads, and "All (N)" opens the full ladder in a sheet, from the most help to the most load. Before, "Show all" opened a wall of rows and pushed the chart out of sight.

## 0.21.9 - 2026-10-08

- Reps by load or help (exercise page and statistics): every load at a glance as a ladder, the most load first down to the most help. Each row shows the last session, the best and the change since the one before, and one tap charts its sessions (before: a weight picker in a sheet). The selected load stays in view; "Show all" opens the rest.
- The comparison now uses the net load: weight added minus the kg of help from bands, so helped sets no longer mix with plain bodyweight sets (bands of unknown kg are left out).

## 0.21.8 - 2026-10-08

- Estimated max (reps or hold) now works for every exercise but distance, loaded and band-assisted ones included: it compares only sets at the same net load (load added minus help from bands) and says which ("At +10 kg", "With 20 kg of help from bands"). Sets with bands of unknown kg are left out.
- New "Estimated 1RM" on the exercise page for rep exercises: from the effective load (bodyweight share + load added − help from bands) and the reps plus the reps in reserve given by RPE, up to 12 reps. It shows the latest and best estimate and what it means against your body: about +N kg that could be added, or N kg of help still needed for a single rep.
- Effective load, estimated 1RM records and trends now subtract the help from bands.

## 0.21.7 - 2026-10-08

- Statistics by period: the sets done with bands are counted, with the average kg of help over those whose kg are known ("6 sets with bands · average help 18 kg"), per period, group, tag and exercise.
- Set menu → Bands: "Use for all sets of this exercise" gives every set of the exercise in that workout the same bands, in a workout in progress and in a finished one alike.

## 0.21.6 - 2026-10-08

- Band assistance is a record: "Least help from bands for this work" when a set does at least the reps (or seconds) of an earlier set with less help (kg when known, else the strength order, also across band sets; no band at all counts as the least help). It shows as a PR in the workout and in the summary.
- Summary: "better than last time" counts less assistance ("2 kg less help", "lighter bands"), compares with the same apparatus and uses the strength order.
- Exercise history shows the help of each set, e.g. "6 (−15 kg band)".

## 0.21.5 - 2026-10-07

- Micro-session is now an ordinary workout: you choose the N exercises first (recent ones, or "Add exercise"), then "Start" opens the same workout screen with sets, rest timers, notifications, notes, bands and everything else. It is named "Mini-session N" and finishes like any workout. If a workout is already in progress, it says so instead of starting.

## 0.21.4 - 2026-10-07

- More band colours: 18 to pick from (reds, pinks, purples, blues, greens, browns, white, greys, black) and any other colour typed as #rrggbb.

## 0.21.3 - 2026-10-07

- Workout screen, more room for the sets: once an exercise has a done set, "vs last time" folds into one line (tap it for the cells); the swipe hint closes with × and goes away after the first done set.
- Set menu shorter: bands are one row ("Bands: Blue T2") that opens their own view.
- A done set is marked by its tint and green check only; the set number no longer turns solid too.
- Bands on an L/R pair go on both sides.
- Without kg, an "average assistance" cell no longer shows next to the strength-order line.

## 0.21.2 - 2026-10-07

- Finished workout: an exercise's menu sets its average RPE and average form by hand. The value goes to every completed working set (warm-ups and open sets are left alone), so statistics and "vs last time" use it.

## 0.21.1 - 2026-10-07

- Replacing an exercise in the workout no longer carries its note (from the program's prescription) or apparatus over to the new exercise.
- Done sets are tinted consistently: before, some done sets kept no tint after rows moved.
- EMOM bar: round and exercise on top, the time large beside Stop, a bar of rounds done, then the value of this round. The time no longer disappears.
- Strength order of bands (Equipment → Strength order): every band of every band set from the lightest to the strongest. Without kg, "vs last time" compares the help through this order, also across band sets ("lighter / same / stronger bands than last time"); it gives up only when the order cannot tell (e.g. one strong band against two lighter ones). Reordering a band set keeps the global order in step.
- Band chip on a set reads "Blue T2" (tension 2).

## 0.21.0 - 2026-10-07

- Equipment (Profile → Equipment): apparatus (bar, rings, parallel bars, parallettes, floor, wall bars, plus your own) shared by every exercise, and band sets (e.g. "Decathlon") with each band's colour and, when known, kg at minimum and maximum stretch, ordered lightest to strongest.
- Exercise settings: the apparatus it can be done on, the default, and "the apparatus changes the difficulty". When on, "last time", the comparison and records only use sessions on the same apparatus, and a first session there says so. Choose the apparatus per exercise in the workout from its menu.
- Bands per set (set menu): one or more bands, each with tension 1–3; the assistance in kg is saved with the set, shown under it, copied to new sets and "use for the remaining sets". "Vs last time" compares average assistance (less is progress); with a band without kg it says the assistance cannot be compared. Records count band assistance as negative load.
- Old free-text band values move into the set note.
- Running EMOM and long workouts are tidier: done sets drop their − and + (tap the value to edit it), and the EMOM bar no longer squeezes its labels into an empty block.

## 0.20.5 - 2026-10-07

- Completed sets can be edited in the workout in progress (and in a micro-session): the − and + buttons and the typed value stay available after the check. Saved values update at once; the set stays done and the rest timer keeps running.

## 0.20.4 - 2026-10-07

- Rest countdown always in the notification shade and on the lock screen, ticking in real time by the system (the native module was missing from the repository, so the countdown never appeared).
- Rest notifications no longer pile up: a new rest replaces the previous countdown and the previous end alert.

## 0.20.3 - 2026-10-07

- Exercise menu, more ergonomic: it fits one screen without scrolling. Rest after working sets and warm-ups are one line each with − and + (15 s steps, tap the number to type it); part of the workout is a segmented control; the note folds into one row until you open it; actions are tiles in a grid; Remove stays apart at the bottom.

## 0.20.2 - 2026-10-07

- Exercise menu in the workout, reorganised: note and part of the workout first, then rest (and superset) settings in their own blocks, then the actions (superset link, EMOM, replace, edit, reference video) as one compact list, and remove apart at the bottom. Same functions as before.

## 0.20.1 - 2026-10-07

- − and + step the number you are typing (reps, time, distance, load) instead of the saved one, and the field stays open.
- In a superset the screen no longer jumps to the next exercise until the set's form is rated; rating it moves on.

## 0.20.0 - 2026-10-07

- Notes on a prescribed workout (program) and on the workout in progress; starting a workout copies the notes.
- Long press the workout name (in the workout, or a day in a program) to edit its name and notes. Editing the workout in progress never changes the program.
- `docs/LANGUAGE.md`: versioned vocabulary (prescribed workout vs workout).

## 0.19.1 - 2026-10-06

- Micro-session: no exercise is chosen for you any more; the picker opens on arrival so you pick the exercises yourself.

## 0.19.0 - 2026-10-06

- Micro-session: the same exercise card as a workout (set numbers, steppers, ✓, RPE, form, add set or warm-up, swipe, set menu). Exercises come from the picker or the recent chips; "Log N sets" saves only the checked sets; leaving with checked sets logs them.
- One set menu for the workout in progress and a finished workout.
- Workout: the rest countdown no longer re-renders the whole screen every second; screen readers hear "10 seconds left" and the end instead of every tick; a one-set workout under three minutes offers "Discard" when finishing; a failed load or discard shows a message with retry.
- Faster: live set edits no longer re-read the whole history for records and statistics; starting a program writes all sets in one go; "last time" reads only the latest session; the exercise page loads only what it shows.
- Safer: repeating a workout and starting a template program never leave a half-built workout; clip files of removed sets are deleted once undo is no longer possible, and leftovers are swept at start.
- Error states with retry on programs, workout summary and pose history; errors shown for exercise hide/delete/transfer, "Add to workout", "Repeat last" and program starts.
- Goals, progress, training statistics, measurements and template programs are fully translated (correct singular/plural); hard-coded colours moved to palette tokens; swipe labels readable in dark mode; progress photos are stored at up to 1600 px.

## 0.18.0 - 2026-10-06

- Profile → About shows the installed version and build.
- Log: compact rows (name, then day · minutes · sets) under month headers instead of cards; the calendar shows one week until "Show month"; workouts are read from the database page by page, so older workouts (beyond the latest 365) appear again in the list and on the calendar.
- Micro-session: add several exercises, each with its own set and RPE, and log them together in one micro-session.
- Long lists render in pages with "Show more": exercise library and picker, pose analyses, progress photos, statistics drill-down and training statistics.
- Workout fixes: holding + or − no longer loses steps; "Repeat workout" no longer copies last time's RPE and form; an unfinished L/R pair and one-sided rest options are translated; stepper buttons say what they change; readiness and fold controls reach 48 dp.
- Other fixes: progress photos keep the day they were taken; a failed save at the end of a mobility session can be retried; default workout names follow the app language; "Delete workout" is red again.
- `AUDIT.md` lists the remaining improvements by impact.

## 0.17.1 - 2026-10-05

- Free pose analyses: the page shows one exercise's analyses at a time, with a row to switch exercise (unlinked analyses form their own group). The confusing "Only … / Show all" filter is gone, so the analysis on show, the comparison and the list always belong to the same exercise.

## 0.17.0 - 2026-10-05

- A finished workout's page now looks and works like the workout in progress: the same flat exercise sections and set rows (steppers for reps and kg, RPE and form chips, ✓ to mark done, ⋮ or a held press for the set menu, swipe to complete or remove, tap the number to make it a warm-up). Exercises open folded to their results. Done sets stay editable in place.
- "Repeat workout" sits in the footer next to "Add exercise"; saving to a program, exporting the image and deleting are at the end of the page. Converting a set to L/R moved to the set menu.
- Under the hood: the exercise section is one shared component (`ExerciseCard`) for both screens.

## 0.16.2 - 2026-10-05

- Pose analyses are compared only with analyses of the same exercise (unlinked ones with each other); while comparing, the list shows only those.

## 0.16.1 - 2026-10-05

- New mini PR: the same work as last time (same sets, reps or time and load, rest no longer, form no worse) at a lower average RPE. "Vs last time" shows an "Average RPE" cell when last time had an RPE on every set, and the summary lists it under "Better than last time".

## 0.16.0 - 2026-10-05

- Statistics: "Average RPE" counts an exercise in a workout only when every one of its sets there has an RPE.
- Pose analyses: compare any two analyses side by side, with each picked joint angle and its change; tap an analysis in the list to set it against the one on show.
- Exercise page: a "Pose analyses" section opens the exercise's analyses (compare, relink, delete) and starts a new one already linked to the exercise.

## 0.15.1 - 2026-10-05

- Today: "New pose analysis" opens a free analysis directly, ready to link to an exercise.
- A pose analysis has a date (today by default, or the day of the linked set's workout), so older photos and videos land on the right day.

## 0.15.0 - 2026-10-05

- Free pose analyses can be linked to an exercise and to one of its sets (from the current or recent workouts), when saving or later from the analysis history.
- From a set's menu: "Analyse pose" starts a free analysis already linked to that set; a set with analyses shows their count and opens them. A clip's "analyse pose" links to its set too.
- The exercise page lists its linked analyses; the history can be filtered to an exercise or a set, and any analysis in it can be opened.
- Fixed: backups failed to export when they held a free analysis.

## 0.14.3 - 2026-10-05

- Set rows: the ✓ and ⋮ buttons no longer share touch area (⋮ used to catch taps meant for ✓); the row is slightly tighter so the steppers fit on narrow phones.

## 0.14.2 - 2026-10-05

- Workout tracker touch fixes: completing, reopening, RPE and form ratings respond at once; a double tap on ✓ no longer undoes the set; reopening the last set also stops its rest; a finished exercise folds after a short pause instead of under your finger; swipes need a clearer sideways drag, so taps on steppers are not taken as swipes; ✓ buttons show press feedback.

## 0.14.1 - 2026-10-05

- Average form is now a metric in Statistics (by workout, day, week or month, per exercise); the separate chart on the exercise page is removed.

## 0.14.0 - 2026-10-05

- Each exercise's page has a "Form over time" chart: the average form of the rated sets, session by session. Tap a bar to see that session's ratings and the change from the session before (green ↑ better, red ↓ worse), and open the workout.

## 0.13.2 - 2026-10-05

- A folded exercise shows its average form with the trend on one line: "Average form 4 ↑" in green when better, "↓" in red when lower.

## 0.13.1 - 2026-10-05

- Form is rated set by set: a "Form 1–5" row appears under each set once it is done (also in the set menu and in past workouts). Ratings given per exercise in 0.13.0 are moved onto its sets.
- An exercise folds only after the form of its last set is rated.
- The comparison with last time is explicit: "Vs last time · date" with a "Show sets" button, and cells that read "8 today / last time 26" for total, average rest and average form. Better is green with ↑; a lower average form is red with ↓.
- Today's blue card no longer animates in.

## 0.13.0 - 2026-10-05

- Programs can set a target RPE for each movement: the same for every set, or set by set. The program shows it as "4 × 8 @ RPE 8".
- In the workout the target is the dashed value in each set's RPE row; choosing a harder RPE than planned gets an amber edge.
- Each exercise compares this session with the last one: total reps (or seconds), average rest set on the sets, and form. A beaten value turns green with an arrow; tap the strip to see last time's sets.
- Rate the form of each exercise from 1 to 5 once you have done a set (also in past workouts).
- The workout summary lists what went better than last time, and folded exercises show their mini PRs.

## 0.12.1 - 2026-10-05

- Micro-sessions use the same set row as workouts: value with − and +, added load in kg, and the RPE strip; the ✓ logs it. Load and RPE are saved with the set.

## 0.12.0 - 2026-10-05

- Workout screen redesigned: exercises are flat sections instead of cards, and every set has two rows: reps (or time) and kg, then RPE.
- Every set can carry added load or assistance (kg with − and +). Adding load to a bodyweight exercise makes it track load from then on; its reps and hold records stay.
- RPE is always one tap away: a row of values 6–10 under each working set, scrolling sideways and opening around 7–8. Profile can hide it.
- The next set of each exercise has the filled ✓ button, so it is easy to spot.
- The rest timer sits above Add exercise and Finish instead of covering them.
- Clearer details: "Last time" and folded results show left and right sides separately, results carry units, and the voice cues button has a label.
- "Copy last time" moved to the set menu (⋮).

## 0.11.0 - 2026-10-05

- Today is simpler: one main card with the next workout of the program you trained last (or the one in progress), your week at a glance, a personal best only when it is from this week, and quick actions. The numbers and the list of records stay in Progress.
- Main actions stay pinned at the bottom: Add exercise and Finish in a workout, Save in the program and movement editors, Add exercise in a past workout, Add to workout on a movement, and Start next on a program.
- Leaving the program editor saves valid changes on its own; it only asks when something needs fixing. A bodyweight or measurement typed but not saved is recorded when you go back.
- Set values save shortly after you stop typing instead of on every key.
- Faster everywhere: statistics are read once and reused until something changes, new database indexes, fewer queries when a workout opens, and automatic memoization of screens.

## 0.10.10 - 2026-10-05

- Drag the grip on a workout in a program to reorder its workouts.

## 0.10.9 - 2026-10-04

- Editing a movement now saves automatically when you go back; invalid changes are discarded.

## 0.10.8 - 2026-10-04

- Long press an exercise name to open the exercise from stats, training totals, progress, today, workout summary and quick session.

## 0.10.7 - 2026-10-04

### Depth, touch feedback and a proper finish

- Cards, grouped lists and empty states lift off the page with a soft shadow in the light theme; the
  dark theme keeps its border and tone, where shadows would not show.
- Buttons, chips and icon buttons shrink slightly under the finger. With reduced motion (system or
  app setting) the shrink is skipped.
- The finished-workout badge grows into place with a soft spring (still, with reduced motion), and
  a session with a personal best is titled "New personal best" instead of the generic title.

## 0.10.6 - 2026-10-04

### Hold a set to open its menu

- A held press on a set (active workout and completed workout) opens the same menu as its three dots:
  on the number, the value, the check, or the empty parts of the row. The stepper buttons keep
  hold-to-repeat and the timed-set play button keeps hold-to-mark-done.
- The project notes now carry the owner's UX and UI principles (48 dp targets, contrast, font
  scaling, spacing scale, reduced motion, screen states).

## 0.10.5 - 2026-10-03

### Pose analysis: more of the frame, less around it

- With a photo or video loaded, the position and side fold into one line ("Front split · Left");
  "Change" opens them again. The how-to text is gone once there is a frame to look at, so the frame
  starts higher on the screen.
- Video frames: step to the previous or next frame with the arrows, see "Frame at 7.9 s, 4 of 9",
  and use the "Best frame" chip to let the app pick the frame with the best reading.
- "Save check" stays pinned at the bottom of the screen, however long the page gets.
- Warnings about uncertain joints or no body found are now a clear warning line with an icon; the
  undo and reset actions are small chips instead of full-width buttons.
- Display options (skeleton, whole body, main measure, all angles) fold behind "Display" so the
  angle chips are the only controls next to the frame.
- The result card no longer repeats the angles already shown on the chips.

## 0.10.4 - 2026-10-03

### A calmer pose analysis screen

- The joint angles you measure now sit right under the frame being evaluated, each chip showing its
  live angle in degrees and its colour. Tap to add an angle (it shows on the photo), tap again to
  show it, once more to remove it.
- With a video, the frame strip comes first with the selected time, "Find my best position" is a
  chip beside it, and the strip scrolls to the frame that was picked for you.
- Once a photo or video is loaded, the camera, photo and video buttons shrink to one slim row so
  the frame and its result take the screen.
- Before anything is loaded, the joint choice stays above the source buttons as before.

## 0.10.3 - 2026-10-03

### Pickers recover after Android recreates the screen

- Photo, video and camera pickers no longer stay broken after Android destroys and recreates the
  app screen while the app keeps running (for example after it was in the background): the picker
  now registers itself again when opened, instead of failing with "unregistered
  ActivityResultLauncher". The previous restart message stays as a fallback.

## 0.10.2 - 2026-10-03

### Pickers that keep working

- The app now handles every system configuration change itself (font size, display size, language,
  fold), so Android no longer recreates the screen behind the photo and video pickers.
- If a picker still cannot open ("unregistered ActivityResultLauncher"), pose analysis, progress
  photos and form checks say so and ask to close and reopen the app, instead of showing the raw
  native error.

## 0.10.1 - 2026-10-03

### Only what is relevant

- The L/R, L, R and "without side" view and the L/R comparison link on an exercise page appear only
  for exercises done one side at a time (or logged that way before); other exercises no longer show
  them.
- Record names carry their side only for those exercises, with a proper separator instead of a
  stray question mark ("Squat Jump" stays "Squat Jump"; "Split squat · L").

## 0.10.0 - 2026-10-02

### Free pose analysis

- A new "Free analysis" (group "Any exercise") for movements outside the catalogue: no position
  formula and no levels, only the joint angles you pick (shoulder, hip, elbow, knee, lean), each
  0-180 degrees on the side you choose.
- The angle in focus, else the first picked one, is drawn on the photo; the result card, history
  and overview list the picked angles instead of a value and a level. Misplaced points can still be
  dragged into place.

## 0.9.1 - 2026-10-02

### Warm-up sets

- Every exercise has an "Add warm-up" button next to "Add set". The warm-up goes after the warm-ups
  already there and before the first working set (a left/right pair for unilateral exercises), and
  stays out of statistics and records, as before. Tapping a set number still switches it between
  warm-up and working.

## 0.9.0 - 2026-10-02

### Workout blocks and a calmer workout screen

- Put each exercise of a workout in a block: warm-up, main work or mobility. Blocks stay in that
  order, get a header with their progress once any exercise leaves the main work, and a dragged
  exercise joins the block it is dropped in. A mobility exercise added to a workout of other
  exercises goes to the mobility block by itself.
- Every workout opens with its exercises folded; one added later opens so it can be logged, and
  starting an EMOM unfolds its exercise.
- The summary and readiness rows lose their cards, collapse all shares the readiness row, and
  the footer links wrap instead of squeezing their labels.
- Each set reads as one block on three aligned columns: copy last time, load and set menu under
  the set number, the reps and the check. The left or right side sits in the set badge.
- Layouts hold on narrow phones and large system fonts: font size is capped, the tab bar grows
  with its labels (they were clipped), and fixed sizes around text became flexible.

### Timers and durations

- Take 15 s off a running rest with the new −15 s button.
- The duration sheet used for holds and rests shows a large time with − and + steps, one-tap quick
  durations, minute and second wheels, and lets you type seconds or m:ss.
- EMOM rounds prefill with the value of the last completed round instead of the target.

### Mobility and totals

- Mark mobility exercises as active or passive. Training totals can be filtered to strength,
  mobility, or active/passive mobility, and in mobility each movement tag leads with the time held.

### Pose analysis

- The source buttons (photo, gallery, video) no longer fail silently, the gallery path does not ask
  for a library permission it does not need, and every failure ends in a message naming the step
  and the cause.

### Data

- Additive migrations v11 (mobility type) and v12 (workout blocks). Backups carry both; older
  backups remain importable. To return to an older app version, restore a backup made before
  migration.

## 0.8.0 - 2026-10-02

### EMOM inside a workout

- Start an EMOM from an exercise's options: rounds, interval (15 s to 5 min, 1 minute by
  default) and reps or hold per round, prefilled from the planned sets still to do.
- A 5-second countdown, beeps for the last 3 seconds and at each new round, and a bar with the
  round, the time to the next one, − / + for this round's reps and Stop. The screen stays on.
- Each round is saved as a completed set when it ends, at its real time, filling the planned
  sets first (left/right pairs for unilateral exercises). Recorded rounds keep − / + for quick
  corrections while the EMOM runs. No rest timer or RPE prompt interrupts it.
- Leaving the screen, locking the phone or closing the app loses or doubles no round: missed
  rounds are recorded on return. Alerts mark every round with the phone in standby.
- At the end the exercise note gets "EMOM 10 × 1′". Stop keeps the finished rounds.

## 0.7.0 - 2026-10-02

### Active and passive mobility, totals by type

- Mark mobility exercises as active (you move into the range with your own strength)
  or passive (gravity, load or a partner takes you there). The choice is optional and
  appears in the exercise form only while mobility is one of the categories.
- Training totals have a Strength / Mobility filter, with Active / Passive for
  mobility. In the mobility view each movement tag shows the time held first, so you
  can see the weekly minutes spent on, for example, shoulder flexion.
- Additive database migration v11 stores the mobility type. Backups carry it; older
  backups remain importable. To return to an older app version, restore a backup made
  before migration.

## 0.6.15 - 2026-10-02

### Unilateral L/R sets

- Edit the unilateral flag on built-in and custom exercises. New sets are linked
  left/right pairs with independent reps, holds, distance, load, RPE, notes and videos.
- A completed pair counts as one set. Finish is blocked when only one side is done;
  the saved draft identifies the missing exercise, set and side. Fully skipped pairs
  are excluded. Warm-up changes, removal and undo act on the whole pair.
- Choose rest after each side or after the pair (default), with an exercise preference
  and a current-workout override. Supersets advance after both sides; hold timers
  keep each side's actual time.
- Programs, repeat workouts, micro-sessions and guided mobility use the same pairs.
  Three prescribed sets create three pairs; saving as a program keeps that count.
- Statistics average real side contributions: 10×20 kg and 8×15 kg count as
  160 kg·rep. Derived estimates are calculated per side before averaging. Pair RPE
  is unknown unless both sides have RPE. Best sets use one actual pair.
- Exercise analysis offers L/R average, L, R and a shared-scale L/R comparison.
  Same-load comparisons require equal loads in the averaged pair; side views retain
  signed load, including assistance. Records compare within the same scope.
- Convert history explicitly using an atomic pair editor, assigning the original
  row to a side while preserving its notes and videos. Legacy rows and unlinked L/R
  sets retain their previous counts until explicitly converted.
- Additive database migration v10 stores pair identity and rest preferences without
  rewriting historical performances. Backup v3 carries them; v1/v2 remain importable.
  To return to an older app version, restore a backup made before migration.

## 0.6.14 - 2026-10-01

### Organize the exercise library your way

- Independently enable or disable grouping by **main category**, **movement group**,
  and **movement tag**. Combine the groupings, or turn them all off for an
  alphabetical list.
- Group mobility exercises by movement tag, just like the rest of the library.
- Remember grouping choices on the device and share them between the library and
  exercise pickers.
- Browse the full set of matching exercises in the picker, removing its previous
  80-result limit. Search, category filters, favourites, and exercise actions
  remain available.

### Assign multiple movement tags

- Associate several movement tags with any exercise, including built-in and
  custom movements.
- Add tags through search or the existing joint and region sections; remove
  individual selections by tapping their selected chips.
- See all associated tags on the exercise page and in exercise lists. When tag
  grouping is enabled, an exercise appears under each of its tags; the result
  count still counts each exercise once.
- Include every associated tag in training statistics. A set contributes to each
  relevant tag, while the overall total counts the set once.

### Keep your existing data

- Automatically carry existing single movement tags into the new tag lists.
- Keep workout history, records, and the existing tracking options available.
- Continue importing older JSON backups; new backups preserve all movement tags.
- Exercises without tags remain visible in a dedicated group.

**Android APK:** `TrackItBetter-0.6.14.apk` · ARM64 (`arm64-v8a`) · version code **37**.
The APK uses the same signing certificate as `0.6.13` and can be installed as an
update to that version.

## 0.6.13 - 2026-10-01

### A more consistent interface

- Refine typography, spacing, navigation, forms, and shared controls across the
  app, with consistent styling in light and dark themes.
- Improve the presentation of training, progress, programs, mobility, and body
  tracking screens while retaining their existing information and actions.

### Track reps at the same weight

- Add a reps-at-weight analysis to exercise details and the single-exercise view
  in Statistics, alongside the existing analysis options.
- Select a weight and follow the best set or total reps across completed sessions.
  Added load, zero load, and assistance remain separate.
- View six-session chart pages, contributing sets, changes from the previous
  session at that weight, and links to the corresponding workouts.

### Faster workout controls and duration editing

- Add **Collapse all / Expand all** to workouts in progress. Completing an
  exercise still folds it; adding or reopening a set unfolds it. Folding keeps
  running timers active.
- Use a shared minute-and-second editor for precise duration entry, with presets,
  adjustment buttons, and explicit Save and Cancel actions.
- Make duration editing consistent across active and past workouts,
  micro-sessions, program targets, mobility routines, and rest settings.

**Android APK:** `TrackItBetter-0.6.13.apk` · ARM64 (`arm64-v8a`) · version code **36**.
