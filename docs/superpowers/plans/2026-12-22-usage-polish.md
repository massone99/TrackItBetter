# Usage polish implementation plan

**Goal:** the eight changes in the spec, each with a test that fails first.
**Spec:** `docs/superpowers/specs/2026-12-22-usage-polish-design.md`
**Execution:** native, in this session; commits on `feat/usage-polish`.

## Global constraints

- en and it for every string; `{{count}}` only in `_one`/`_other` keys. Colours, radii, spacing from the shared files.
- Checks: typecheck, lint, jest (Node 22), `ui:audit`; then web screenshots at 70 %, 100 %, 130 % + text 200 %, light and dark.

## Review focus

1. Pair with one side logged, "Remove unlogged sets": pair kept (Task 1).
2. Restart with a workout abandoned yesterday: Today, not the workout (Task 3).
3. Workout with a check-in or note but no exercises, then Back: kept (Task 4).
4. Sheet whose content comes from state cleared on close: keeps its content while leaving (Task 7).
5. Sheet reopened while leaving: opens normally, never stuck or blank (Task 7).

## Tasks

- [x] 1. `removeOpenSetsWithUndo(entryId): Promise<RemovedRows | null>` in `session/repository.ts`; menu row; Clear in the strip.
- [x] 2. `AddSetsSheet` replaces the inline menu in the three `ExerciseCard` layouts.
- [x] 3. `findResumableWorkout(now): Promise<string | null>`, `app/index.tsx`; `runningRest.ts` persists the rest.
- [x] 4. `workoutHasContent(id)`, `deleteWorkoutIfEmpty(id)`; back, menu discard, `WorkoutInProgressSheet`.
- [x] 5. `readLiveCamera` / `writeLiveCamera`; segmented choice in `app/vbt/live.tsx`.
- [x] 6. Tracker: `usageScreenName`, paused dwell, errors, unexpected exit, version; export schema 3.
- [x] 7. `motion` tokens, `useMotion`; `Sheet` and `Toast` exits.
- [x] 8. `pressable()` on every tappable element + standards test.
- [x] 9. `Unfold`, `Chevron` in the expand/collapse places and segment changes.
- [x] 10. `docs/FEATURES.md`, CLAUDE.md notes, all checks, screenshots.
