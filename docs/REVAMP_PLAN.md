# TrackItBetter — System-Wide Interaction & Craft Revamp Plan

A multi-session blueprint to elevate every screen of TrackItBetter with the best interaction and usability qualities (clarity, minimalism, progressive disclosure, consistency, responsiveness, forgiving UX, accessibility, and craft) **without** turning the app into an iOS lookalike.

---

## 1. Brand Guardrails (Non-Negotiable)

- **Preserve visual identity**: Keep TrackItBetter's *"Chalk, steel, birch"* palette ([`src/shared/theme/palette.ts`](../src/shared/theme/palette.ts)), `4px` squared `radii`, crisp 1px ink borders, `DotGrid` / `RegistrationMarks`, IBM Plex typography, and semantic color roles.
- **No iOS mimicry**: Do not add glassmorphism, rounded bubbles, or platform mimicry. The goal is *interaction quality*, not skinning.
- **Offline-first & bilingual**: Every screen remains 100% local/offline and bilingual EN & IT in [`src/shared/i18n/resources.ts`](../src/shared/i18n/resources.ts) (enforced by `resources.test.ts`).

---

## 2. Per-Screen Quality Rubric (Apply to Every Screen)

When revamping any screen in Phases 3–6, verify all **8 checks**:

1. **Low cognitive load & clear hierarchy**: One obvious primary action; related controls grouped cleanly; generous breathing room.
2. **Progressive disclosure**: Keep the default path simple; tuck secondary/advanced options behind clean disclosures, segments, or sheets.
3. **Immediate feedback**: Use `tapFeedback(...)`, `useSpringPress`, pressed opacity, animated switches/indicators, and single-fire press latches (`ActionButton`, `PrimaryActionBar`) where double-taps could hurt.
4. **Perceived performance**: Replace blank flashes or bare `ActivityIndicator`s with `Skeleton` / `SkeletonCard` / `SkeletonList` (`src/shared/components/Skeleton.tsx`).
5. **Forgiving interactions**: Destructive actions (delete, remove, discard) always offer an **Undo Toast** or a clear confirmation `Sheet`. Creation/edit screens guard unsaved changes with `beforeRemove`.
6. **Edge cases**: Handle loading, empty (`EmptyState` with next-step CTA), offline/permission-denied (`alertPermissionDenied`), and load-failure (`LoadError` with Retry) cleanly.
7. **Accessibility**: `MIN_TOUCH_TARGET = 48`, proper `accessibilityRole`/`Label`/`State`, `largeText` stacking/wrapping, and `useReducedMotion` / `useAnimationSettings` support.
8. **Thoughtful microcopy**: Short, verb-led EN & IT labels; zero raw IDs or clipped words.

---

## 3. Multi-Session Phase Roadmap (72 Screens Total)

### Phase 1 — System-Wide Foundation *(DONE)*
Shared primitives and navigation shell affecting all 72 screens:
- `src/shared/components/Skeleton.tsx`: Reduced-motion-aware `Skeleton`, `SkeletonCard`, `SkeletonList`.
- `src/shared/components/AppErrorBoundary.tsx`: Global render error boundary with 1-tap Reload.
- `src/shared/components/ui.tsx`:
  - `Sheet`: Decoupled backdrop fade (`180ms`) + spring panel rise (`animationType="none"` + Reanimated) with pan-down dismiss.
  - `StepperButton`: `useSpringPress(0.92)` + pressed opacity.
  - `MenuSwitchRow`: Smooth Reanimated spring knob transition.
  - `ActionButton`: Per-touch press-latch preventing rapid-fire repeats while held.
- `app/_layout.tsx`: Wrapped in `AppErrorBoundary`; all 72 routes registered for consistent stack transitions.
- `app/(tabs)/_layout.tsx`: Immediate `tapFeedback('selection')` on tab switch.

### Phase 2 — Core Daily Loop: The 5 Tabs *(DONE)*
- `app/(tabs)/today.tsx`: `SkeletonCard`/`SkeletonList` loading; primary 2×2 tools grid + `More tools` progressive disclosure.
- `app/(tabs)/log.tsx`: Compact side-by-side Start/Past action bar; `SkeletonCard`/`SkeletonList` loading; tactile calendar day cells.
- `app/(tabs)/programs.tsx`: `SkeletonList` loading replacing bare spinner.
- `app/(tabs)/progress.tsx`: 3-tab `SegmentedControl` (`Overview | Analytics | Records`), `SkeletonCard` loading, `LoadError` retry.
- `app/(tabs)/profile.tsx`: Clean 3-group settings/body/backup index.

### Phase 3 — Active Workout & History (8 Screens · ~1 Session)
Screens:
- `app/workout/[id].tsx`
- `app/workout/history/[id].tsx`
- `app/workout/summary/[id].tsx`
- `app/workout/recap/[id].tsx`
- `app/workout/share/[id].tsx`
- `app/workout/narrate/[id].tsx`
- `app/workout/entry/[entryId].tsx`
- `app/micro-session.tsx`

Key work:
- Audit every destructive action (delete set, remove exercise, discard workout) for consistent Undo Toast / confirmation `Sheet`.
- Replace any bare loading spinners/blanks in history, summary, recap, narrate, and entry views with `SkeletonCard` / `SkeletonList` and `LoadError` retry.
- Verify `ActionButton` / `PrimaryActionBar` press-latching across hold/regular set logging and one-handed ergonomics in `micro-session.tsx`.

### Phase 4 — Programs, Library, Progressions & Goals (18 Screens · 2 Sub-Sessions)
Split into **Phase 4A** and **Phase 4B** so each fits comfortably in one session:

- **Phase 4A — Programs & Exercise Library (9 screens)**:
  - `app/program-builder.tsx`, `app/program-workout.tsx`, `app/program/[id].tsx`, `app/program/user/[id].tsx`, `app/programs/strength.tsx`, `app/programs/mobility.tsx`
  - `app/exercise/[id].tsx`, `app/exercise/new.tsx`, `app/exercise/history/[id].tsx`
  - Focus: progressive disclosure in builders/editors (essential fields first, advanced options collapsible), `beforeRemove` unsaved-changes confirmation, `SkeletonCard`/`SkeletonList`, `LoadError`, Undo/confirm on delete.

- **Phase 4B — Goals & Progressions (9 screens)**:
  - `app/goals.tsx`, `app/daily-goals.tsx`, `app/daily-goal/[id].tsx`, `app/weekly-goals.tsx`, `app/weekly-goal/[id].tsx`, `app/goals-history.tsx`
  - `app/progressions.tsx`, `app/chain/[id].tsx`, `app/skill/[chainId].tsx`
  - Focus: clear goal hierarchy, `SkeletonList` loading, actionable `EmptyState`s, Undo/confirm on goal/chain item removal.

### Phase 5 — VBT, Mobility, Pose, Analytics & Body Tracking (26 Screens · 2 Sub-Sessions)
Split into **Phase 5A** and **Phase 5B**:

- **Phase 5A — VBT, Mobility & Pose (16 screens)**:
  - `app/vbt/index.tsx`, `app/vbt/live.tsx`, `app/vbt/analyze.tsx`, `app/vbt/session/[id].tsx`, `app/vbt/exercise/[exerciseId].tsx`, `app/vbt/settings.tsx`, `app/vbt/videos.tsx`
  - `app/mobility/index.tsx`, `app/mobility/tests.tsx`, `app/mobility/import.tsx`, `app/mobility/routine/[id].tsx`, `app/mobility/play/[id].tsx`
  - `app/pose/index.tsx`, `app/pose/new.tsx`, `app/pose/[positionId].tsx`, `app/form-check/[setId].tsx`
  - Focus: keep primary camera/player/media canvas dominant; disclose secondary controls cleanly; crisp tactile feedback on player transport controls; consistent `Skeleton` + `LoadError` + `EmptyState` + Undo/confirm on media delete.

- **Phase 5B — Analytics & Body Tracking (10 screens)**:
  - `app/inol/index.tsx`, `app/stats.tsx`, `app/training-stats.tsx`, `app/estimator.tsx`, `app/performance-lab.tsx`
  - `app/bodyweight.tsx`, `app/measurements.tsx`, `app/photos.tsx`, `app/status.tsx`, `app/index.tsx`
  - Focus: tabular numerals, progressive disclosure on dense lab/stats sections, quick-entry sheets with Undo on entry delete, clear empty/insufficient-data guidance.

### Phase 6 — Settings, Equipment, Backup & Utilities (13 Screens · ~1 Session)
Screens:
- `app/settings/appearance.tsx`, `app/settings/font.tsx`, `app/settings/sets.tsx`, `app/settings/storage.tsx`, `app/settings/training.tsx`
- `app/equipment.tsx`, `app/band-order.tsx`, `app/band-set/[id].tsx`
- `app/data.tsx`, `app/import-json.tsx`, `app/reminders.tsx`, `app/reset.tsx`, `app/principles.tsx`

Key work:
- Consistent `ListGroup` + `SwitchRow` + `ListRow` layout across every settings page.
- Transparent, plain-language permission & privacy microcopy (`reminders.tsx`, `data.tsx`, `settings/storage.tsx`, `reset.tsx`).
- Final audit of EN & IT parity in `src/shared/i18n/resources.ts` and `docs/FEATURES.md`.

---

## 4. How to Resume in Any Future Session

1. Read [`docs/REVAMP_PROGRESS.md`](./REVAMP_PROGRESS.md) and pick the next `pending` phase (e.g., **Phase 3** or **Phase 4A**).
2. Review every screen in that batch against the **8-point rubric** in Section 2.
3. Update `docs/REVAMP_PROGRESS.md` (check off each finished screen + add a short session log entry) and update `docs/FEATURES.md` if user-facing behavior changed.
4. Before finishing the session, run all verification checks:
   ```bash
   npm run typecheck
   npx -y node@22 node_modules/.bin/eslint <modified-files>
   npx -y node@22 node_modules/.bin/jest --ci
   ```
5. Do **not** bump version or build an APK unless the user explicitly asks.
