# TrackItBetter — System-Wide Revamp Progress

Tracker for [`docs/REVAMP_PLAN.md`](./REVAMP_PLAN.md). Check off screens as each phase is completed and verified.

## Phase Status

| Phase | Scope | Screens | Status |
| --- | --- | --- | --- |
| **Phase 1** | System-wide foundation (`Skeleton`, `AppErrorBoundary`, `ui.tsx`, `_layout`, tabs) | All 72 | **done** |
| **Phase 2** | Core Daily Loop (5 Tabs) | 5 | **done** |
| **Phase 3** | Active Workout & History | 8 | **done** |
| **Phase 4A** | Programs & Exercise Library | 9 | **done** |
| **Phase 4B** | Goals & Progressions | 9 | **done** |
| **Phase 5A** | VBT, Mobility & Pose | 16 | **done** |
| **Phase 5B** | Analytics & Body Tracking | 10 | **done** |
| **Phase 6** | Settings, Equipment, Backup & Utilities | 13 | **done** |

---

## Screen Inventory Checklist

### Phase 2 — Core Daily Loop (5 / 5 done)
- [x] `app/(tabs)/today.tsx`
- [x] `app/(tabs)/log.tsx`
- [x] `app/(tabs)/programs.tsx`
- [x] `app/(tabs)/progress.tsx`
- [x] `app/(tabs)/profile.tsx`

### Phase 3 — Active Workout & History (8 / 8 done)
- [x] `app/workout/[id].tsx`
- [x] `app/workout/history/[id].tsx`
- [x] `app/workout/summary/[id].tsx`
- [x] `app/workout/recap/[id].tsx`
- [x] `app/workout/share/[id].tsx`
- [x] `app/workout/narrate/[id].tsx`
- [x] `app/workout/entry/[entryId].tsx`
- [x] `app/micro-session.tsx`

### Phase 4A — Programs & Exercise Library (9 / 9 done)
- [x] `app/program-builder.tsx`
- [x] `app/program-workout.tsx`
- [x] `app/program/[id].tsx`
- [x] `app/program/user/[id].tsx`
- [x] `app/programs/strength.tsx`
- [x] `app/programs/mobility.tsx`
- [x] `app/exercise/[id].tsx`
- [x] `app/exercise/new.tsx`
- [x] `app/exercise/history/[id].tsx`

### Phase 4B — Goals & Progressions (9 / 9 done)
- [x] `app/goals.tsx`
- [x] `app/daily-goals.tsx`
- [x] `app/daily-goal/[id].tsx`
- [x] `app/weekly-goals.tsx`
- [x] `app/weekly-goal/[id].tsx`
- [x] `app/goals-history.tsx`
- [x] `app/progressions.tsx`
- [x] `app/chain/[id].tsx`
- [x] `app/skill/[chainId].tsx`

### Phase 5A — VBT, Mobility & Pose (16 / 16 done)
- [x] `app/vbt/index.tsx`
- [x] `app/vbt/live.tsx`
- [x] `app/vbt/analyze.tsx`
- [x] `app/vbt/session/[id].tsx`
- [x] `app/vbt/exercise/[exerciseId].tsx`
- [x] `app/vbt/settings.tsx`
- [x] `app/vbt/videos.tsx`
- [x] `app/mobility/index.tsx`
- [x] `app/mobility/tests.tsx`
- [x] `app/mobility/import.tsx`
- [x] `app/mobility/routine/[id].tsx`
- [x] `app/mobility/play/[id].tsx`
- [x] `app/pose/index.tsx`
- [x] `app/pose/new.tsx`
- [x] `app/pose/[positionId].tsx`
- [x] `app/form-check/[setId].tsx`

### Phase 5B — Analytics & Body Tracking (10 / 10 done)
- [x] `app/inol/index.tsx`
- [x] `app/stats.tsx`
- [x] `app/training-stats.tsx`
- [x] `app/estimator.tsx`
- [x] `app/performance-lab.tsx`
- [x] `app/bodyweight.tsx`
- [x] `app/measurements.tsx`
- [x] `app/photos.tsx`
- [x] `app/status.tsx`
- [x] `app/index.tsx`

### Phase 6 — Settings, Equipment, Backup & Utilities (13 / 13 done)
- [x] `app/settings/appearance.tsx`
- [x] `app/settings/font.tsx`
- [x] `app/settings/sets.tsx`
- [x] `app/settings/storage.tsx`
- [x] `app/settings/training.tsx`
- [x] `app/equipment.tsx`
- [x] `app/band-order.tsx`
- [x] `app/band-set/[id].tsx`
- [x] `app/data.tsx`
- [x] `app/import-json.tsx`
- [x] `app/reminders.tsx`
- [x] `app/reset.tsx`
- [x] `app/principles.tsx`

---

## Session Log

- **Session 1 (2026-12-17)** — Completed **Phase 1** (`Skeleton.tsx`, `AppErrorBoundary.tsx`, `Sheet` decoupled fade + spring animation, spring `StepperButton`, animated `MenuSwitchRow`, full `_layout.tsx` route registration, tab selection haptics) and **Phase 2** (`Today`, `Log`, `Programs`, `Progress` 3-tab progressive disclosure, `Profile`) while preserving TrackItBetter's "Chalk, steel, birch" visual identity.
- **Session 2 (2026-12-17)** — Completed **Phase 3** (all 8 Active Workout & History screens: replaced bare loading spinners/blanks with `SkeletonCard`/`SkeletonList` across `workout/[id]`, `workout/history/[id]`, `WorkoutRecap` (`summary/[id]` & `recap/[id]`), `workout/share/[id]`, `workout/narrate/[id]`, `workout/entry/[entryId]`, and `micro-session`; added `LoadError` + `SkeletonList` + alert semantics to `micro-session`, and `share-outline` + disabled state during `share/[id]` capture).
- **Session 3 (2026-12-17)** — Completed **Phase 4A** (all 9 Programs & Exercise Library screens: `SkeletonCard`/`SkeletonList` across `program-builder`, `program-workout`, `program/user/[id]`, `ProgramsDisciplineScreen` (`programs/strength` & `programs/mobility`), `exercise/[id]`, and `exercise/history/[id]`; `LoadError` retry on `exercise/history/[id]`; tactile feedback + disabled guard on `program/[id]`; `Toast` overlay pinning on `ProgramsDisciplineScreen`; and `tapFeedback` + alert semantics on `exercise/new`).
- **Session 4 (2026-12-17)** — Completed **Phase 4B** (Goals & Progressions, 9 screens), **Phase 5A** (VBT, Mobility & Pose, 16 screens), **Phase 5B** (Analytics & Body Tracking, 10 screens), and **Phase 6** (Settings, Equipment, Backup & Utilities, 13 screens) — **72 / 72 screens complete** with unified `Skeleton`/`SkeletonCard`/`SkeletonList` loading states, `LoadError` retry handling, tactile selection feedback, and saving/alert guards.
