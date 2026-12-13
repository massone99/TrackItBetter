# TrackItBetter — Canonical Feature Reference

> Living specification of all current features, behavioral invariants, and primary source files.
> Update this document whenever a feature is added, changed, or removed.
> Vocabulary follows [`docs/LANGUAGE.md`](./LANGUAGE.md).

---

## 1. Navigation & App Shell

- **5-tab bottom navigation** (`app/(tabs)/_layout.tsx`) with a persistent floating **ActiveWorkoutBanner** (`src/features/session/ActiveWorkoutBanner.tsx`) above the tab bar (or beside the rail on wide screens) whenever a workout is in progress and the user is on another tab:
  1. **Today** (`app/(tabs)/today.tsx`) — choreographed `StaggerReveal` entrance (`src/shared/components/Motion.tsx`), active workout hero with live concentric pulse (`HeroLivePulse`) or next prescribed workout in rotation, tonal quick-start pills, daily/weekly goals summary, weekly rhythm card with animated progress bar (`AnimatedProgressFill`) and staggered day badges (`AnimatedDayBadge`), dedicated repeat-last-workout row, and 2-column `SpringPress` quick-action grid (micro-session, bodyweight, mobility, 1RM estimator, pose).
  2. **Programs** (`app/(tabs)/programs.tsx`, `src/features/programs/list/ProgramsView.tsx`) — `ProgramHero` with cycle progress bar, search (`SEARCH_FROM = 6`), discipline chips, View sheet (status, category/author/cluster filters, sort, barebone mode, cluster grouping) with active-filter count badge and 1-tap dismissible active-filter chips, 1-tap row actions button (`ProgramRow.tsx`), and horizontal `SpringPress` template shelf (`app/programs/strength.tsx`, `app/programs/mobility.tsx`).
  3. **Log** (`app/(tabs)/log.tsx`) — cursor-paged workout history (`listWorkoutsPage`), clearable workout name search, 1-tap "Today" jump when viewing other weeks/months, inline empty-date past-workout logging, and past-workout creation (`PastWorkoutFlow.tsx`).
  4. **Progress** (`app/(tabs)/progress.tsx`) — analytics hub with staggered entrances, proportional weekly stimulus-zone bar, animated push/pull balance split bars, multi-layer exercise trends (linear regression trendline, 3-session moving average, Y-axis scale, peak highlight, Best/Avg/Sessions stats, and direction tag), records (with empty-state start CTA), strength estimates, training stats, progressions, body & photos, pose analysis.
  5. **Profile** (`app/(tabs)/profile.tsx`) — staggered groups with 1-tap Light/Dark theme toggle in the header, appearance, font, set layout, training defaults, equipment, reminders, backup/restore/import/reset.
- **Portrait-only** (`orientation: portrait` in `app.json`).
- **Offline-first SQLite + Drizzle** (`src/db/schema.ts`, `src/db/migrations.ts`, `src/db/client.ts`).
- **Bilingual UI (EN & IT)** (`src/shared/i18n/resources.ts`, enforced by `resources.test.ts`).
- **Accessibility & scaling**: works at 70%–130% layout scale and up to 200% font scale (`ThemeProvider`, `useScaledStyles`, `MIN_TOUCH_TARGET = 48dp`), light & dark "Chalk, steel, birch" themes (`src/shared/theme/palette.ts`).
- **Compressable lists**: main lists (Programs, Program Workouts, Program Builder, Log, Exercise Library, Progressions, Mobility Routines, Templates, Performance Lab) support Names-only compression, default to compressed, and share one app-wide remembered preference (`LIST_COMPRESSED_KEY`). Performance Lab also includes `?` explanatory sheets for every section.

---

## 2. Live Workout Session (`app/workout/[id].tsx`)

### 2.1 Overview & Exercise Focus
- Always opens in **Workout Overview** (`WorkoutOverview.tsx`) showing exercises grouped by blocks/custom groups/supersets with per-exercise completion progress strips, readiness check-in (sleep, energy, soreness 1–5), workout note, and resume/finish actions.
- **Direct long-press drag reordering** (`ReorderableList.tsx`): a simple long press on any movable exercise lifts it with spring scale/outline feedback, smooth spring neighbour shifts, slot-crossing haptics, and zero-flicker optimistic landing—directly from Workout Overview (no Edit toggle required), Past Workout Editor (`app/workout/history/[id].tsx`), Program Workout Editor (`app/program-workout.tsx`), Mobility Routine Editor (`app/mobility/routine/[id].tsx`), Progression Chain Detail (`app/chain/[id].tsx`), Program Builder (`app/program-builder.tsx`), and Band lists.
- Tapping an exercise opens **Exercise Focus** with `ExerciseSwitcherBar` (showing per-exercise `done/total` progress bars on each chip) and horizontal swipe navigation (`ExerciseSwipeArea.tsx`).
- Two live set-editor layouts (`FOCUS_MODE_KEY`):
  - **Standalone** (`liveLayout="standalone"`, default): one card with exercise header, last-time comparison + progression suggestion, and the set in hand expanded in place (`LiveSetEditor`).
  - **Inline** (`liveLayout="inline"`): compact ledger table with the active set's editor expanded directly under its row.
- **Collapsible current (blue) set** (`LedgerSet.tsx`, `ExerciseCard.tsx`):
  - Pressing the current blue set (its blue row in `inline` mode, or the blue editor / `chevron-up` fold button in `standalone` mode) collapses it to a single row while preserving the blue current-set highlight (`accentSoft` background, `accentStrong` number and chevron).
  - Tapping the collapsed blue row expands it back. Completing a set resets manual fold state so the next set opens automatically.
- **Set types & gestures**:
  - Metrics: `reps`, `reps_load`, `time`, `time_load`, `distance`.
  - Warm-up (`W`) vs working sets; unilateral left/right pairs (`pairId`, `side: 'left' | 'right'`, `src/domain/setPairs.ts`); incomplete pair validation on finish (`IncompletePairsSheet.tsx`).
  - Swipe right completes/reopens a set; swipe left removes it with undo toast (`SwipeableSetRow.tsx`).
  - Per-set details sheet (`SetSheet.tsx`): RPE (with `½` increments), Form (1–5), ROM (1–5), resistance bands & assistance kg, custom rest override, note, copy-last-time ("Copy last time to all sets" also appends any missing warm-up and working sets, preserving L/R pairs, to match the previous workout's structure), video clips, pose analysis; duration/time wheel pickers (`Wheel.tsx`, `DateTimePickers.tsx`) use native nested scrolling inside `Sheet` and `Screen` and settle cleanly on drag/momentum end.
- **Exercise options**: replace exercise with undo, apparatus selection, progression rule override (`ProgressionRuleSheet.tsx`), compare-with picker (`ComparePicker.tsx`), total goal (`TotalGoalSheet.tsx`), block/group/superset assignment, exercise note, demo video link (`ReferenceLinkSheet.tsx`).

### 2.2 Minimizable Bottom Bar, Rest Timer & Ratings (`WorkoutDock.tsx`, `RateSetStrip.tsx`, `app/workout/[id].tsx`)
- **Minimizable bottom dock** (`WorkoutDockFrame`):
  - Top drag/collapse handle (tap or swipe down to minimize, tap or swipe up on the minimized bar to expand) collapses the entire bottom bar into a single compact bar showing the active timer/status and live countdown/elapsed value (hero-colored during rest/hold).
  - Timers and voice cues keep running seamlessly while minimized.
  - When minimized, `ExerciseCard` receives `footerAction={false}` so the active set editor surfaces its own inline `Log set` / `Start hold` button.
- **Independently collapsible set ratings** (`RateSetStrip.tsx`):
  - Shown above the rest timer for the last completed working set (RPE 6–10 and Form 1–5).
  - Tapping its header collapses/expands the rating rows; any already-selected values render inline (e.g. `RPE 8 · FORM 4`) with a green checkmark once the set's rating is complete.
- **Independently collapsible rest timer** (`TimerBar`):
  - Tapping the rest readout collapses/expands the `-15s`, `+15s`, and `Skip` buttons while keeping the live countdown and voice cues running.
- **Completing a set during rest**:
  - The footer's `Log set` / `Start hold` action stays available while a rest timer is running (only hidden during an active hold).
  - **Elapsed rest recording for mini-PRs**: when a set is logged (or a hold is started) before the running rest finishes—or when free rest is running, or when rest finishes naturally—the actual elapsed rest (`elapsedRestSeconds(startedAt, now)` in `src/domain/restTimer.ts`, clamped to `1..3600s`) is saved to the previous set's `restSec`. This recorded rest feeds directly into `shorterRest` mini-PRs (`src/features/analytics/records.ts`) and "Vs last time" rest averages (`src/domain/lastTime.ts`).
- **Rest notifications & audio**: Android foreground/scheduled rest notifications (`modules/rest-timer`, `restNotifications.ts`), customizable warning beeps (`src/shared/audio/beeps.ts`), optional TTS voice cues (`expo-speech`).

### 2.3 Specialized Timing Modes
- **Hold timer** (`useHoldTimer.ts`, `src/domain/holdTimer.ts`): Free count-up or Target countdown with get-ready countdown, live readout inside the active set editor, and 1-tap or long-press manual log without timer.
- **Total goal / self-regulated rest** (`TotalGoalSheet.tsx`, `FreeRestBar.tsx`, `src/domain/totalGoal.ts`): target total reps/seconds/meters with projected progress meter, auto-added follow-up sets, and count-up `FreeRestBar`.
- **EMOM** (`EmomSetupSheet.tsx`, `EmomStage.tsx`, `useEmom.ts`, `src/domain/emom.ts`): configurable interval, rounds, and value per round (remembered per exercise in `emomPlan.ts`), with full-screen stage + mini dock.
- **Timed methods** (`TimedMethodSetupSheet.tsx`, `TimedMethodStage.tsx`, `useTimedMethod.ts`, `src/domain/timedMethod.ts`): structured hold/rep blocks (e.g. density/cluster/max-set finishers), alternating sides for unilateral work, optional manual rest confirmation, narrated cues (`app/workout/narrate/[id].tsx`, `TimedCuesEditor.tsx`), and full-screen stage + mini dock.
- **Cluster sets & cluster progression strategies** (schema v27 `training_set.cluster`, `src/domain/clusterSet.ts`, `src/domain/clusterProgression.ts`, `ClusterSetInline.tsx`, `ClusterSetupSheet.tsx`, `importJson.ts`): model mini-sets with short intra-set rest (e.g., `2+2+2 · 10s`) inside a single `training_set` (with `reps`/`durationSec` storing the total across mini-sets for backwards compatibility). Supports inline mini-set logging with automatic intra-set countdown, an optional guided cluster runner, program prescriptions & JSON import (`cluster` field), VBT intra-set cluster pause grouping, four dedicated cluster progression strategies in `ProgressionRuleSheet` (`cluster_reps`, `cluster_density`, `cluster_mini_sets`, `cluster_load`), automatic cluster progression suggestions when `method === 'auto'` (consolidating incomplete mini-sets/uneven sets first, then selecting load, intra-rest density, straight-set merge, or mini-set rep/hold bumps), and 1-tap suggestion application to open working sets (plus inside `ClusterSetupSheet`). Repeating or copying a cluster set resets mini-set completion state cleanly.
- **Narrated mode** (`app/workout/narrate/[id].tsx`, `src/features/narration/NarrationPlayer.tsx`, `src/features/narration/NarrationSetupSheet.tsx`, `src/features/narration/NarrationConfigEditor.tsx`, `src/domain/narration.ts`): hands-free guided session with configurable preparation before the first set (`0–60 s`) and between sets (`0–30 s`), voice toggles (master voice, exercise name, prep, work, rest, spoken countdown, speech speed `0.85×–1.3×`, max announcement wait), audio & hold cues (countdown warning `0–10 s`, halfway cue during holds, periodic hold pace beep `5/10/15/30 s`, beep volume, vibration, customizable start/countdown/finish tones with preview), editable prescriptions, upcoming set target/round preview during rest and prep, countdown pulse cues, Android hardware-back protection with auto-pause on end confirmation, and mid-session settings sheet. All choices persist immediately both globally and per exercise (`exercise.narration.<exerciseId>`), with new exercises inheriting the last-used global settings and a top-mounted Start button for 1-tap launch. Launchable for the whole workout (from `WorkoutMenuSheet`) or for a single exercise entry (`entryId` param, from the exercise options menu in `app/workout/[id].tsx`, detached from any superset and using an entry-scoped draft), and also configurable in `app/settings/training.tsx`.
- **Supersets** (`superset.ts`, `SupersetFields.tsx`): round-robin auto-advance between paired exercises with short intra-round rest and full end-of-round rest.
- **Live exercise telemetry** (`src/features/session/telemetry/`): toggleable in-session performance dock.

---

## 3. Workout Recap, Past Workout Editing & Prescription Sync

- **Workout Recap** (`WorkoutRecap.tsx`, `app/workout/summary/[id].tsx`, `app/workout/recap/[id].tsx`):
  - Post-workout summary (`mode="finish"`) and log recap (`mode="log"`): total reps/volume/duration, average RPE/form/ROM, PRs (`set`, `volume`, `sameLoad`, `distance`) with staggered kinetic reveal (`RecordReveal`) and left accent highlights, improvements vs last time, per-exercise drill-down (`app/workout/entry/[entryId].tsx`), share card (`app/workout/share/[id].tsx`).
  - The workout and exercise recaps refresh when you return from editing. Record names and values wrap onto separate lines at large text sizes.
  - In `mode="finish"`, automatically prompts `PrescriptionSyncSheet` (`mode="structure"`) if the finished workout structurally differs from its referenced prescribed workout.
- **Past Workout Editor** (`app/workout/history/[id].tsx`):
  - Full editing of any completed workout: reorder exercises (`ReorderableList`), add/remove exercises & sets (with undo), edit reps/duration/distance/load/RPE/form/ROM/bands/rest/notes, convert/edit L/R pairs (`PairEditor.tsx`), edit workout name/date/duration/notes (`DetailsSheet`), repeat workout (`repeatWorkoutIfIdle`), save as new program workout (`SaveToProgramSheet.tsx`), delete workout.
  - Sets start as compact summaries. Tap one to edit its values in a full-width panel. Editing from an exercise recap opens that exercise. Workout details, prescription sync, save to program, share and delete are in the workout options menu.
  - **Automatic prescription sync prompt on leave**: tracks any edits made on the screen; when navigating back (`beforeRemove`), if the workout references a prescribed workout (`findPrescribedWorkout`) and differs in structure or values (`prescriptionChanges`), opens `PrescriptionSyncSheet` (`mode="values"`) before leaving.
- **Micro-sessions** (`app/micro-session.tsx`, `src/features/session/microSession.ts`): quick single-exercise / grease-the-groove logging.

---

## 4. Form-Check Video Clips & Pose Analysis

- **Form-Check Clips** (`app/form-check/[setId].tsx`, `src/features/media/formVideos.ts`):
  - Record via camera or pick from system gallery (no gallery permission prompt needed on modern Android; camera permission requested only for camera).
  - Saves into app-private storage (`Paths.document/form-check-videos`) with move-then-copy fallback and accepts clips even when Android pickers omit `duration` (`null`/`0`); 100 MB file-size limit.
  - **Direct 1-tap playback without analysis**: tapping a set's video/clip chip in `ExerciseCard` or `SetSheet` opens `/form-check/[setId]` directly to play the clip with native controls, 0.5× slow-motion toggle, and side-by-side clip comparison.
  - Collapsed live set rows display a videocam indicator when clips are attached.
  - Safe orphan-file cleanup (`sweepOrphanClipFiles`, undo-retained clip files).
- **On-device Pose Analysis** (`app/pose/index.tsx`, `app/pose/new.tsx`, `app/pose/[positionId].tsx`, `src/features/pose/`):
  - MoveNet Thunder TFLite (`assets/models/movenet_thunder.tflite`, native Android only) on photos or extracted video frames (including direct launch from any form-check clip).
  - Joint angle measurement, editable landmark overrides, position presets & level badges, linking analyses to sets/exercises.
- **Velocity-Based Training (VBT)** (`app/vbt/index.tsx`, `app/vbt/analyze.tsx`, `app/vbt/videos.tsx`, `app/vbt/session/[id].tsx`, `app/vbt/exercise/[exerciseId].tsx`, `app/vbt/settings.tsx`, `app/vbt/live.tsx`, `src/domain/vbt/`, `src/features/vbt/`, `modules/vbt-vision/`):
  - Usable inside a workout (from `SetSheet` for any VBT-enabled or custom exercise—supporting both video analysis and live camera launch, with 1-tap rep/velocity summary application respecting the partial-reps toggle) and as a standalone outside-workout Velocity Lab (from Today & Progress).
  - On-device Android MediaPipe Pose Landmarker (`assets/models/pose_landmarker_full.task`) with `MediaExtractor`/`MediaCodec` exact presentation timestamps (handling variable frame rates), primary-athlete lock, background camera-motion detection, and optional equipment/marker template tracking with adjustable ROI patch radius (`seedRadiusNorm`).
  - Pure TypeScript deterministic biomechanics engine (`src/domain/vbt/`): outlier gating, short-gap interpolation (`<= 160 ms`), zero-phase 4th-order Butterworth, Savitzky–Golay, and causal One Euro filtering; exercise-specific adaptive hysteresis FSMs (pull-up specialization with dead-hang pauses, elbow lockout, chin-over-bar check, swing detection, and hanging-plate immunity, plus dips, push-ups, squats, bench, deadlifts, and custom vertical lifts).
  - **Pinpoint body-part & target selection** (`src/domain/vbt/trackedPoint.ts`, `BodyPartSelector.tsx`, `PinpointTargetCanvas.tsx`/`.web.tsx`, `CalibrationCanvas.tsx`/`.web.tsx`): select bilateral midpoints, individual left/right joints, an exact pinch-zoom (`1×–4×`) + `3×` magnifying-loupe segment-anchored body point anywhere on the athlete's frame (recomputed instantaneously in pure TypeScript over the 33 stored pose landmarks), or a custom equipment/marker ROI point + adjustable patch radius directly during analysis, live setup, settings, or post-hoc on saved sessions.
  - Spatial calibration (2-point, reference object, weight-plate diameter, lower-confidence anatomical fallback, collapsible tilt/obliqueness validation; withholds `m/s` when uncalibrated/invalid and reports normalized speed + timing; pinch-zoom + `3×` loupe canvas with frame scrubbing).
  - **Upgraded video & skeleton replayer** (`VbtVideoOverlay.tsx`/`.web.tsx`): drift-free external seek synchronization, variable speeds (`0.25×`, `0.5×`, `0.75×`, `1×`), `±1` frame stepping, `48dp` pan/drag timeline showing full rep spans & concentric phases, Prev/Next rep jump and toggleable **Loop active rep**, per-layer overlay toggles (Skeleton, Trajectory Path following the actual tracked target, Target Crosshair, Live Velocity/Phase HUD), pinch-zoom + pan with reset, fullscreen expand modal, audio mute toggle, and animated skeleton-only playback when no video file is attached or available.
  - **Recorded video & storage manager** (`app/vbt/videos.tsx`, `src/features/vbt/storage.ts`, `src/features/vbt/repository.ts`, `src/features/vbt/shareVbt.ts`): dedicated VBT recordings library with search, status/workout/calibration filters, compressable list support (`LIST_COMPRESSED_KEY`), per-video and total storage footprint breakdown, safe orphan-file & preview-cache cleanup, bulk stripping of videos older than 30/60/90 days while keeping metrics, video sharing, full in-place re-analysis of stored videos, and **Delete video only (keep metrics)** vs. **Delete full session** confirmation flows.
  - **Background VBT video processing queue (default)** (`src/features/vbt/backgroundQueue.ts`, `src/features/vbt/components/VbtProcessingBanner.tsx`, `app/_layout.tsx`, `app/vbt/analyze.tsx`, `app/vbt/index.tsx`): tapping **Analyze video** (or **Re-analyze video**) stages the clip immediately into app-private storage, queues it in the background by default, and returns to the previous screen so the athlete can keep training or queue more videos sequentially (with an optional **Analyze & wait** action to stay inline); live frame progress is surfaced via a global floating banner and VBT Hub queue card with Cancel/Retry/Open controls plus a local completion notification.
  - Progressive-disclosure session detail (Summary | Charts | Reps & Export), position/velocity/velocity-loss/ROM/duration charts, interactive tappable Load–Velocity profiles with apparatus scoping, manual rep-boundary editing (`RepBoundarySheet.tsx`), CSV/JSON export, set interpretation (`src/domain/vbt/interpretation.ts` with effort zones, ROM consistency, partial-rep toggle, and cluster mini-set breakdown), user-configurable complete vs. partial rep rules, calibrated Android live-camera streaming (`CameraX` `LIVE_STREAM` + Skia live skeleton/target-line overlay + real-time rep HUD + exercise/target picker + load inputs + keep-awake & discard guard), and **hands-free hand gesture control** (`src/domain/vbt/handGestures.ts`, `app/vbt/live.tsx`, `app/vbt/settings.tsx`).
- **RM table** — Profile → Workout defaults saves one device-wide Slide 114 profile for INOL, e1RM, records, analytics and calculator loads. A (default, medium-high endurance) maps 8 RM to 80%, B (power) maps 6 RM to 80%. A uses 1 RM at 100% and approximates >2 at 95% as 3. B uses 1 at 95%. Interpolate fractional reps, extend past 18 at −2.5 points/rep down to 40% where supported. Strength calculator estimates stop at 18 effective reps.
- **INOL Monitoring & Weekly Budget** (`src/domain/inol.ts`, `src/features/analytics/inolStore.ts`, `InolWeeklyCard.tsx`, `ExerciseInolStrip.tsx`, `app/inol/index.tsx`): per-set (`N_reps / (100 - I%)`), per-session, and 7-day rolling weekly INOL under both **Today's Workout Condition (Daily maxRM)** (auto-estimated from top set/RPE + readiness with manual override) and **Historical Global 1RM**, with 70%/72% warm-up cutoffs, daily RPE-based and global load-based `%1RM`, visual PML/Hristov/Evolution 2026 gauges, Next-Set Preview, phase caps & concrete accessory residual (`INOL_comp`) coaching, multi-lift muscle/plane crossing rules (including unfavorable-levers override), Big Lifts filter, and a full-screen INOL Hub & Reference Guide.
  - Open the hub from Today, Progress or the workout overview. The exercise view shows a shortcut before the first rep set. Completed rep sets also expose the breakdown in the overview and workout history. Workout recaps and individual exercise analyses show a tappable, read-only INOL breakdown for the selected session with daily/global totals and per-set calculations.
  - The workout strip highlights the best completed working-set e1RM. Details show set inputs, RIR, the heaviest set used for daily 1RM, global source, cutoff and session sum. Completed ramps meeting the cutoff count but never determine the 1RM. Planned sets and intensities ≥100% are excluded. Below 100%, contributions use the full denominator before summation.
  - The mean intensity selects the PML tier. L–M and M–H mark gaps between target bands. Hristov uses the whole session score independently.
  - Weekly tracking starts with selected Big Lifts. Track all is optional. Shared budgets default to category and same plane. Custom names combine overlapping lifts. Completed holds qualify for a triad without converting seconds to reps. Three contributing lifts enable the partial-ROM option and two or more enable a selected 15% or 20% different-plane bonus unless levers are unfavorable. Phase targets support a separate 4.0 peaking shock option without bonus.
  - Daily intensity always uses reps + fractional RIR for RPE 5–10, even with load or a manual reference. Loaded set e1RM inverts that same curve. Otherwise daily uses the load-to-1RM ratio and the selected RM table. Global stays load-first with RPE fallback. Each set shows the selected intensity source and the actual INOL equation. The strip percentage averages counted sets only.

---

## 5. Programs, Exercises, Equipment & Progressions

- **Programs** (`src/features/programs/`, `app/program-builder.tsx`, `app/program/user/[id].tsx`, `app/program/[id].tsx`, `app/program-workout.tsx`):
  - Custom multi-session programs with rotation tracking, clusters/tags, prescribed sets/targets/load/RPE/rest/notes, and ready-made templates.
  - Editing a live workout never mutates the program unless the user explicitly accepts `PrescriptionSyncSheet` or `SaveToProgramSheet`.
- **Exercise Library** (`src/features/exercises/`, `app/exercise/[id].tsx`, `app/exercise/new.tsx`, `app/exercise/history/[id].tsx`):
  - Seeded calisthenics catalog + custom exercises creatable from any picker flow; clearable search and favourites filter + 1-tap empty-state reset in `LibraryView` and `ExercisePicker`; hide/delete/transfer history (`lifecycle.ts`); form cues, muscles, reference video links, exercise images.
- **Equipment** (`src/features/equipment/`, `app/equipment.tsx`, `app/band-set/[id].tsx`, `app/band-order.tsx`):
  - Global apparatus list with per-exercise `apparatusAffectsDifficulty` flag (scopes comparisons & records to same apparatus).
  - Band sets, bands with optional min/max kg, 3-level tension, and global strength order (`compareBandHelp`).
- **Progressions & Skills** (`src/features/progressions/`, `app/progressions.tsx`, `app/chain/[id].tsx`, `app/skill/[chainId].tsx`, `src/domain/progressionMethods.ts`):
  - Acyclic user-defined progression chains (`chain_step`) and exercise relations (`progression`, `prerequisite`, `variation`).
  - Per-exercise progression methods (intra-exercise, inter-exercise, cluster strategies, and periodization) surfaced as next-step cues (with 1-tap apply for cluster suggestions) in live workouts.

---

## 6. Analytics, Goals, Body & Mobility

- **Records & Mini-PRs** (`src/features/analytics/records.ts`, `src/features/analytics/repository.ts`):
  - Set records: `loadAtReps`, `repsAtLoad`, `holdAtLoad`, `e1rm`, `shorterRest` (using recorded `restSec` from previous working set), `lessAssist`.
  - Volume records (`detectVolumeRecords`) and same-load mini-PRs; cached via `cachedUntilHistoryChange` (`src/db/cache.ts`, invalidated on finished-workout mutations via `bumpFinishedVersion()`).
- **Strength Estimator & Training Stats** (`app/estimator.tsx`, `app/stats.tsx`, `app/training-stats.tsx`, `src/domain/e1rm.ts`, `src/domain/strengthEstimates.ts`): e1RM with bodyweight share & band assistance, weekly/monthly volume & balance charts.
- **Daily, Weekly & Skill Goals** (`app/goals.tsx`, `app/goals-history.tsx`, `app/daily-goals.tsx`, `app/daily-goal/[id].tsx`, `app/weekly-goals.tsx`, `app/weekly-goal/[id].tsx`, `src/features/dailyGoals/`).
- **Physical Status & Recovery** (`app/status.tsx`, `src/domain/physicalStatus.ts`, `src/features/status/`): daily subjective check-in (sleep hours/quality, energy, stress, overall soreness), biometrics (resting HR, HRV, configurable performance test), regional joint/muscle soreness (shoulders, elbows, wrists, back, legs), personal 7–28d rolling baselines, deterministic recovery verdict (`Ready` / `Caution` / `Fatigued`) with transparent factor breakdown, movement-group recovery (`Push` / `Pull` / `Legs` / `Core`), and ACWR workload balance; mobility sets (`mobility` category or block) are excluded from recovery/fatigue/ACWR and compared only against prior mobility training; interactive `?` help sheets (`StatusHelpSheet.tsx`) explain every section and factor, and `StatusTuningSheet.tsx` lets users tune verdict thresholds, sleep/recovery/ACWR parameters, and factor weights; surfaced on Today (`TodayStatusCard`) and Progress.
- **Body & Photos** (`app/bodyweight.tsx`, `app/measurements.tsx`, `app/photos.tsx`, `src/features/body/`, `src/features/photos/`).
- **Mobility** (`app/mobility/index.tsx`, `app/mobility/routine/[id].tsx`, `app/mobility/play/[id].tsx`, `app/mobility/tests.tsx`, `app/mobility/import.tsx`, `src/features/mobility/`): routines, guided player, ROM tests, recommendations.

---

## 7. Data, Backup, Import & Settings

- **Backup & Restore** (`app/data.tsx`, `src/features/data/backup.ts`, `shareBackup.ts`): full & partial JSON backup/export and restore.
- **Interaction Log & Export** (`app/data.tsx`, `src/features/usage/tracker.ts`, `shareUsage.ts`): opt-out local ring buffer (1,000 recent events) plus persistent lifetime aggregate rollup (app sessions, active time, screen visits/dwell, action/sheet/error counts), exportable as JSON (`schemaVersion: 2`) for UX review.
- **JSON Import** (`app/import-json.tsx`, `src/features/data/importJson.ts`, `docs/IMPORT_JSON.md`, `docs/trackitbetter-import.schema.json`): import exercises, mobility routines, programs, progression chains, and links with preview and deduplication.
- **Scoped Reset** (`app/reset.tsx`, `src/features/data/resetScopes.ts`).
- **Settings & Reminders** (`app/settings/appearance.tsx`, `app/settings/font.tsx`, `app/settings/sets.tsx`, `app/settings/training.tsx`, `app/reminders.tsx`, `app/principles.tsx`): theme, layout/font scale, set row layout, default rests, RPE/rating visibility, rest/hold sound cues, local reminders.
