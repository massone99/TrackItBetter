# VBT Architecture, Assumptions & Scientific Validation

## 1. Architecture & Separation of Concerns

TrackItBetter separates on-device vision inference from deterministic biomechanical calculations:

- **Native Vision Adapter (`modules/vbt-vision/`):**
  - Decodes video frames using Android `MediaExtractor` + `MediaCodec` (`VideoFrameDecoder.kt`), preserving exact `presentationTimeUs` timestamps (`timestampMs`) without assuming a constant frame rate.
  - Runs MediaPipe `PoseLandmarker` (`assets/models/pose_landmarker_full.task`, `RunningMode.VIDEO` for offline clips and `RunningMode.LIVE_STREAM` via CameraX for live beta) on-device.
  - Tracks a consistent primary athlete across frames via torso centroid proximity, estimates global background camera shift (`CameraMotionEstimator.kt`), and optionally tracks a user-seeded equipment/plate/marker ROI (`EquipmentTracker.kt`).
- **Deterministic Biomechanics Engine (`src/domain/vbt/`):**
  - Pure TypeScript modules runnable in Node/Jest without native dependencies.
  - **Cleaning & Resampling (`signal.ts`):** Physical-bound + chord-reversal outlier rejection; linear interpolation strictly for short gaps (`<= 160 ms`); irregular-`dt` resampling for uniform zero-phase filtering while preserving exact timestamps for derivatives.
  - **Filtering:** Zero-phase 4th-order Butterworth (`filtfilt` with reflected edge padding), Savitzky–Golay polynomial smoothing + analytical differentiation, and causal One Euro Filter (live mode).
  - **Calibration (`calibration.ts`):** Two-point / reference-object, weight-plate diameter, lower-confidence anatomical height fallback, and uncalibrated mode. Enforces minimum pixel span (`>= 30 px`) and camera tilt/obliqueness limits (`<= 20°` tilt, `<= 25°` oblique). Withholds absolute `m/s` whenever calibration is uncalibrated or invalid.
  - **Segmentation & Kinematics (`segmentation/fsm.ts`, `kinematics.ts`):** Adaptive noise-floor hysteresis FSM without max-duration caps (preserving slow grinding reps and multi-second pauses). Explicitly identifies the tracked anatomical point or equipment target and distinguishes it from whole-body center of mass.

## 2. Known Limitations & Non-Claims

1. **2D Image-Plane Projection:** Monocular smartphone video measures 2D image-plane displacement. Oblique camera angles (`> 25°` off perpendicular) or excessive out-of-plane movement introduce cosine foreshortening error; MediaPipe `worldLandmarks` are body-relative and are **not** assumed to represent room-space translation.
2. **Tracked Point vs. Center of Mass:** Pull-ups, dips, and push-ups report upper-body (`shoulder_midpoint` / `torso_centroid`) kinematics; squats report `hip_midpoint` (or barbell/plate when equipment tracking is enabled). This is explicitly labeled in the UI and exports and is not presented as true body COM velocity.
3. **Anatomical Scaling Fallback:** Estimating scale from athlete height and anthropometric ratios carries lower confidence than a physical reference object in the movement plane and is tagged `low_confidence_anatomical`.
4. **No Generic 1RM / RIR Predictions:** Individual load-velocity regressions (`loadVelocity.ts`) are computed only when `>= 3` calibrated sessions span `>= 2` distinct loads on the same apparatus. Generic velocity-to-1RM/RIR formulas are intentionally omitted.
5. **Live Camera Latency:** Causal One Euro filtering during live streaming introduces ~40–80 ms of phase lag at high velocities; critical sets should be verified via the saved raw track with offline zero-phase filtering.

## 3. Observed Synthetic & Real-Video Evaluation Results

### Synthetic Ground-Truth Comparison (60 fps nominal, 400 px/m calibration)

| Filter | Scenario | P / R | MCV MAE (m/s) | MCV RMSE (m/s) | Bias (m/s) | Start / End Err |
| --- | --- | --- | --- | --- | --- | --- |
| Butterworth 0-phase (6 Hz) | Constant-vel Pull-ups | 1.00 / 1.00 | 0.0139 | 0.0141 | -0.0139 | 17 ms / 17 ms |
| Butterworth 0-phase (6 Hz) | Explosive + 3.6s Grind + Dead-hang | 1.00 / 1.00 | 0.0040 | 0.0043 | +0.0040 | 25 ms / 58 ms |
| Butterworth 0-phase (6 Hz) | Weighted Dips | 1.00 / 1.00 | 0.0095 | 0.0135 | -0.0095 | 8 ms / 8 ms |
| Butterworth 0-phase (6 Hz) | Fast Push-ups (1.5 px jitter) | 1.00 / 1.00 | 0.0684 | 0.0704 | -0.0684 | 101 ms / 54 ms |
| Butterworth 0-phase (6 Hz) | Squats (VFR) | 1.00 / 1.00 | 0.0086 | 0.0106 | -0.0086 | 10 ms / 9 ms |
| Butterworth 0-phase (6 Hz) | Deadlift | 1.00 / 1.00 | 0.0000 | 0.0000 | 0.0000 | 0 ms / 0 ms |
| Savitzky–Golay (poly=2) | Constant-vel Pull-ups | 1.00 / 1.00 | 0.0277 | 0.0282 | -0.0277 | 50 ms / 17 ms |
| Savitzky–Golay (poly=2) | Fast Push-ups (1.5 px jitter) | 1.00 / 1.00 | 0.0622 | 0.0681 | -0.0622 | 84 ms / 49 ms |
| One Euro (causal) | Constant-vel Pull-ups | 1.00 / 1.00 | 0.0003 | 0.0003 | -0.0003 | 17 ms / 17 ms |
| One Euro (causal) | Fast Push-ups (1.5 px jitter) | 1.00 / 1.00 | 0.0987 | 0.1063 | -0.0987 | 190 ms / 23 ms |

### Real-Video MediaPipe Validation (Wikimedia Commons CC Demonstrations, 1280×720 @ 30 fps)

Extracted with `assets/models/pose_landmarker_full.task` (`RunningMode.VIDEO`):
- **Pull-ups (`pullups_real.json`, 180 frames, 5.97 s, 179/180 detected):** Rep #1 (starts mid-pull after title wipe) classified `partial_rom` with `incomplete_lockout` flag; Rep #2 (full dead-hang start at ~3.43 s to peak ~4.73 s) classified `strict_full_rom`.
- **Squats (`squat_real.json`, 213 frames, 7.07 s, 213/213 detected):** Both reps segmented (`2.37 s -> 3.50 s` and `5.43 s -> 6.63 s`), `strict_full_rom`, quality `100/100`.
- **Deadlift (`Deadlift-exercise_demonstration_video.webm`, 222 frames, 221/222 detected) & Bench Press (`Bench_press-exercise_demonstration_video.webm`, 213 frames, 213/213 detected):** Both reps segmented accurately against visual frame timestamps.

## 4. Reproducing the Evaluation Suite

Run the deterministic benchmark suite (synthetic ground-truth trajectories covering constant velocity, explosive + slow grinding reps, dead-hang pauses, variable frame rates, Gaussian landmark jitter, missing frames/occlusions, camera shake, hanging plate swing, partial reps, and multi-exercise archetypes) and live tracker tests with:

```bash
npx -y node@22 node_modules/.bin/jest src/domain/vbt/ --ci
```

To add manually annotated real exercise videos to the evaluation suite, save timestamped landmark + ground-truth rep JSON fixtures under `src/domain/vbt/__tests__/fixtures/` and evaluate them with `evaluateBenchmark()` (`src/domain/vbt/__tests__/eval/metrics.ts`), reporting rep precision/recall, phase-boundary timing error, velocity MAE, RMSE, systematic bias, and 95% Bland–Altman limits of agreement.
