# Usage-driven polish + system-wide motion

Date: 2026-12-22 · Branch: `feat/usage-polish` · No version bump, push or release until the owner asks.

## Why

The owner exported 18 days of interaction log and asked to polish the app with it, "not as an absolute truth".
One person, many test workouts, several restarts on release days: only patterns the code explains are acted on.
They then asked for two more things: remove an exercise's unlogged sets, and better UX and animations system wide.

## What changes

1. **More ways to add** opens a sheet (warm-up first, then copies with a stepper, no keyboard). Today it unfolds
   under the dock: 9 taps, 0 uses, reproduced on web.
2. **Live VBT camera** is remembered, as a Rear / Front choice (8 of 10 visits switched to front).
3. **Restart during a workout** reopens it when its last activity is under 3 hours old, with Today underneath for Back.
   A running rest survives the restart (it lived only in memory).
4. **Empty workouts**: leaving one with no exercises, notes or check-in removes it. Discarding one with nothing logged
   (no done set, note, check-in or clip) skips the second confirmation, also from "already in progress".
5. **Clear** in the "Last time" strip while no set is logged; **Copy** once the exercise is empty or under way.
6. **Usage log**: active time only, errors and unexpected exits recorded, app version per session, ids folded to `[id]`.
   The old screen times are dropped (they counted background time and cannot be repaired).
7. **Remove unlogged sets** in the exercise menu, with Restore. A left/right pair with one side logged stays whole.
8. **Motion and feedback, system wide**, in shared pieces only:
   - one set of motion tokens and one hook (`useMotion`) instead of timings and "calm" checks repeated per file;
   - every tappable element answers a press (137 of 271 did not), enforced by a test;
   - `Unfold` (content settles in) and `Chevron` (turns) for the ~30 places that snap open;
   - sheets and toasts leave as they arrive, instead of vanishing;
   - switching a segment settles the new content in.

## Not doing

Workout redesign; changes for Progress/Stats bouncing or the timed method (the code or dates explain them); decorative
loops; height animations (they relayout every frame and are how blocks went blank before).

## Limits

Reduced motion and speed "off" make every change instant. Opacity and transform only. Touch targets, `largeText` layouts,
light and dark, en and it as in CLAUDE.md. Camera, restart and gestures can only be confirmed on the owner's phone.

## Approaches considered

- **Targeted fixes + shared motion pieces (picked)**: small diffs, each traceable to a finding.
- Another workout redesign: not supported by this data.
- Per-screen animation: more visible at first, but 70 screens would drift apart again.
