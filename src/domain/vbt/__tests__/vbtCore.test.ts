import {
  analyzeVbtTrack,
  defaultConfigForExercise,
  exportVbtAnalysisCsv,
  exportVbtAnalysisJson,
  fitLoadVelocityProfile,
  MP,
  resolveCalibration,
  type VbtRawTrack,
} from '../index';
import { generateSyntheticTrack } from '../eval/syntheticGenerator';

describe('VBT calibration', () => {
  it('computes pixelsPerMeter from two-point and weight-plate references', () => {
    const twoPt = resolveCalibration({
      mode: 'two_point',
      frameWidth: 1080,
      frameHeight: 1920,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.4 },
      knownLengthMm: 1000,
    });
    expect(twoPt.validity).toBe('valid_metric');
    expect(twoPt.pixelsPerMeter).toBeCloseTo(384, 1);

    const plate = resolveCalibration({
      mode: 'weight_plate',
      frameWidth: 1080,
      frameHeight: 1920,
      plateDiameterPx: 180,
      plateDiameterMm: 450,
    });
    expect(plate.validity).toBe('valid_metric');
    expect(plate.pixelsPerMeter).toBeCloseTo(400, 1);
  });

  it('rejects short spans and excessive camera tilt, and marks anatomical fallback low confidence', () => {
    const shortSpan = resolveCalibration({
      mode: 'reference_object',
      frameWidth: 720,
      frameHeight: 1280,
      p1: { xNorm: 0.5, yNorm: 0.5 },
      p2: { xNorm: 0.5, yNorm: 0.51 },
      knownLengthMm: 500,
    });
    expect(shortSpan.validity).toBe('invalid');
    expect(shortSpan.pixelsPerMeter).toBeNull();
    expect(shortSpan.warnings).toContain('short_calibration_span');

    const tilted = resolveCalibration({
      mode: 'two_point',
      frameWidth: 720,
      frameHeight: 1280,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.5 },
      knownLengthMm: 1000,
      cameraTiltDeg: 24,
    });
    expect(tilted.validity).toBe('invalid');
    expect(tilted.pixelsPerMeter).toBeNull();

    const anat = resolveCalibration({
      mode: 'anatomical_fallback',
      frameWidth: 720,
      frameHeight: 1280,
      athleteHeightCm: 175,
      anatomicalSpanPx: 200,
      anatomicalSegment: 'torso',
    });
    expect(anat.validity).toBe('low_confidence_anatomical');
    expect(anat.warnings).toContain('anatomical_fallback_low_confidence');
    expect(anat.pixelsPerMeter).toBeCloseTo(200 / (1.75 * 0.288), 1);
  });
});

describe('VBT manual boundary override, equipment fallback, load-velocity & export', () => {
  it('recomputes rep metrics deterministically when rep boundaries are edited manually', () => {
    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
      {
        id: 'manual_edit',
        archetype: 'pull_up',
        fps: 60,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 1.0, topPauseSec: 0.2, eccentricSec: 1.2, bottomPauseSec: 0.8, profile: 'sinusoid' },
          { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 1.3, topPauseSec: 0.2, eccentricSec: 1.3, bottomPauseSec: 0.8, profile: 'sinusoid' },
        ],
      },
      7,
    );
    const config = defaultConfigForExercise('pull-up');
    const calib = {
      mode: 'two_point' as const,
      frameWidth: rawTrack.width,
      frameHeight: rawTrack.height,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
      knownLengthMm: 1000,
    };
    const auto = analyzeVbtTrack(rawTrack, calib, config);
    expect(auto.reps.length).toBe(2);

    const edited = analyzeVbtTrack(rawTrack, calib, config, [
      {
        repIndex: 1,
        concentricStartMs: auto.reps[0].concentricStartMs,
        concentricEndMs: auto.reps[0].concentricEndMs,
        eccentricStartMs: auto.reps[0].eccentricStartMs,
        eccentricEndMs: auto.reps[0].eccentricEndMs,
      },
    ]);
    expect(edited.reps).toHaveLength(1);
    expect(edited.reps[0].manualEdited).toBe(true);
    expect(edited.reps[0].qualityFlags).toContain('manual_boundary_edited');

    const csv = exportVbtAnalysisCsv(edited, { exerciseName: 'Pull-up', netLoadKg: 80 });
    expect(csv).toContain('Pull-up');
    expect(csv.split('\n')).toHaveLength(2);
    const parsed = JSON.parse(exportVbtAnalysisJson(edited));
    expect(parsed.isCenterOfMass).toBe(false);
    expect(parsed.trackedPoint).toBe('shoulder_midpoint');
  });

  it('prefers direct equipment tracking when enabled and flags anatomical fallback when missing', () => {
    const emptyLandmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9, presence: 0.9 }));
    const frames = Array.from({ length: 90 }, (_, i) => {
      const tMs = i * (1000 / 60);
      const phase = Math.sin((i / 89) * Math.PI);
      const lms = emptyLandmarks.map((l) => ({ ...l }));
      lms[MP.leftWrist] = { x: 0.45, y: 0.6 - phase * 0.15, z: 0, visibility: 0.95, presence: 0.95 };
      lms[MP.rightWrist] = { x: 0.55, y: 0.6 - phase * 0.15, z: 0, visibility: 0.95, presence: 0.95 };
      return {
        frameIndex: i,
        timestampMs: tMs,
        width: 720,
        height: 1280,
        landmarks: lms,
        equipment: { x: 0.5, y: 0.62 - phase * 0.2, confidence: 0.92, source: 'equipment' as const },
      };
    });
    const track: VbtRawTrack = { version: 1, width: 720, height: 1280, durationMs: 1500, frames };
    const benchConfig = defaultConfigForExercise('custom-bench', 'bench_press');
    const withEq = analyzeVbtTrack(track, { mode: 'none', frameWidth: 720, frameHeight: 1280 }, benchConfig);
    expect(withEq.trackedPoint).toBe('barbell_plate');

    const noEqTrack: VbtRawTrack = { ...track, frames: frames.map((f) => ({ ...f, equipment: null })) };
    const fallback = analyzeVbtTrack(noEqTrack, { mode: 'none', frameWidth: 720, frameHeight: 1280 }, benchConfig);
    expect(fallback.trackedPoint).toBe('wrist_midpoint');
    expect(fallback.quality.flags).toContain('equipment_fallback_to_anatomical');
  });

  it('fits linear load-velocity profile across distinct loads', () => {
    const fit = fitLoadVelocityProfile([
      { sessionId: 's1', recordedAtMs: 1, netLoadKg: 70, fastestMeanVelocityMs: 0.82, meanVelocityMs: 0.78 },
      { sessionId: 's2', recordedAtMs: 2, netLoadKg: 85, fastestMeanVelocityMs: 0.64, meanVelocityMs: 0.61 },
      { sessionId: 's3', recordedAtMs: 3, netLoadKg: 100, fastestMeanVelocityMs: 0.46, meanVelocityMs: 0.43 },
    ]);
    expect(fit.slope).toBeCloseTo(-0.012, 3);
    expect(fit.rSquared).toBeCloseTo(1, 3);
  });

  it('trims a VBT sequence non-destructively and excludes false reps while recalculating velocity loss & ROM%', () => {
    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
      {
        id: 'trim_and_exclude',
        archetype: 'pull_up',
        fps: 60,
        reps: [
          // Rep 1: very fast outlier (acts like a false rep at start)
          { classification: 'strict_full_rom', displacementM: 0.56, concentricSec: 0.55, topPauseSec: 0.15, eccentricSec: 0.9, bottomPauseSec: 0.7, profile: 'sinusoid' },
          // Rep 2: true rep 1
          { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 0.9, topPauseSec: 0.15, eccentricSec: 1.1, bottomPauseSec: 0.7, profile: 'sinusoid' },
          // Rep 3: true rep 2 (slightly slower)
          { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 1.05, topPauseSec: 0.15, eccentricSec: 1.1, bottomPauseSec: 0.7, profile: 'sinusoid' },
          // Rep 4: trailing slow false rep
          { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 1.6, topPauseSec: 0.15, eccentricSec: 1.2, bottomPauseSec: 0.7, profile: 'sinusoid' },
        ],
      },
      19,
    );
    const config = defaultConfigForExercise('pull-up');
    const calib = {
      mode: 'two_point' as const,
      frameWidth: rawTrack.width,
      frameHeight: rawTrack.height,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
      knownLengthMm: 1000,
    };

    const full = analyzeVbtTrack(rawTrack, calib, config);
    expect(full.reps.length).toBe(4);
    expect(full.strictRepCount).toBe(4);
    expect(full.excludedRepCount).toBe(0);
    expect(full.setVelocityLossPct!).toBeGreaterThan(50);

    // Exclude Rep 1 (fastest false outlier) and Rep 4 (slowest trailing false rep) -> velocity loss drops dramatically.
    const withExclusions = analyzeVbtTrack(
      rawTrack,
      calib,
      config,
      full.reps.map((r) => ({
        repIndex: r.repIndex,
        concentricStartMs: r.concentricStartMs,
        concentricEndMs: r.concentricEndMs,
        eccentricStartMs: r.eccentricStartMs,
        eccentricEndMs: r.eccentricEndMs,
        manualEdited: false,
        excluded: r.repIndex === 1 || r.repIndex === 4,
      })),
    );
    expect(withExclusions.strictRepCount).toBe(2);
    expect(withExclusions.excludedRepCount).toBe(2);
    expect(withExclusions.fastestRepIndex).toBe(2);
    expect(withExclusions.slowestRepIndex).toBe(3);
    expect(withExclusions.reps[0].excluded).toBe(true);
    expect(withExclusions.reps[0].velocityLossPct).toBe(0);
    expect(withExclusions.setVelocityLossPct!).toBeLessThan(20);
    expect(withExclusions.setVelocityLossPct!).toBeLessThan(full.setVelocityLossPct!);
    expect(withExclusions.reps[1].romPctOfReference).toBeGreaterThanOrEqual(95);

    const csv = exportVbtAnalysisCsv(withExclusions);
    expect(csv.split('\n')[0]).toContain('excluded');
    const exportedJson = JSON.parse(exportVbtAnalysisJson(withExclusions));
    expect(exportedJson.summary.excludedRepCount).toBe(2);

    // Trim sequence to keep only reps 2 & 3 (dropping frames before rep 2 and after rep 3).
    const trimStartMs = Math.max(0, full.reps[1].startMs - 200);
    const trimEndMs = full.reps[2].endMs + 200;
    const trimmed = analyzeVbtTrack(rawTrack, calib, config, undefined, { trimStartMs, trimEndMs });
    expect(trimmed.trimStartMs).toBe(Math.round(trimStartMs));
    expect(trimmed.trimEndMs).toBe(Math.round(trimEndMs));
    expect(trimmed.reps.length).toBe(2);
    expect(trimmed.series[0].timestampMs).toBeGreaterThanOrEqual(trimmed.trimStartMs!);
    expect(trimmed.series.at(-1)!.timestampMs).toBeLessThanOrEqual(trimmed.trimEndMs!);

    // Excluding an inflated-ROM false rep restores true reps from partial_rom back to strict_full_rom.
    const { rawTrack: inflatedTrack, pixelsPerMeter: inflatedPpm } = generateSyntheticTrack(
      {
        id: 'inflated_rom_false_rep',
        archetype: 'pull_up',
        fps: 60,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.72, concentricSec: 0.7, topPauseSec: 0.15, eccentricSec: 0.9, bottomPauseSec: 0.7, profile: 'sinusoid' },
          { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 0.95, topPauseSec: 0.15, eccentricSec: 1.1, bottomPauseSec: 0.7, profile: 'sinusoid' },
          { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 1.1, topPauseSec: 0.15, eccentricSec: 1.1, bottomPauseSec: 0.7, profile: 'sinusoid' },
        ],
      },
      23,
    );
    const inflatedCalib = {
      mode: 'two_point' as const,
      frameWidth: inflatedTrack.width,
      frameHeight: inflatedTrack.height,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.2 + inflatedPpm / inflatedTrack.height },
      knownLengthMm: 1000,
    };
    const inflatedFull = analyzeVbtTrack(inflatedTrack, inflatedCalib, config);
    expect(inflatedFull.strictRepCount).toBe(1);
    const inflatedCleaned = analyzeVbtTrack(
      inflatedTrack,
      inflatedCalib,
      config,
      inflatedFull.reps.map((r) => ({
        repIndex: r.repIndex,
        concentricStartMs: r.concentricStartMs,
        concentricEndMs: r.concentricEndMs,
        eccentricStartMs: r.eccentricStartMs,
        eccentricEndMs: r.eccentricEndMs,
        manualEdited: false,
        excluded: r.repIndex === 1,
      })),
    );
    expect(inflatedCleaned.strictRepCount).toBe(2);
    expect(inflatedCleaned.excludedRepCount).toBe(1);
    expect(inflatedCleaned.reps[1].romPctOfReference).toBeGreaterThanOrEqual(95);

    // Trimming a legacy track with non-zero monotonic uptime timestamps still works cleanly.
    const offsetMs = 4_500_000;
    const legacyTrack: VbtRawTrack = {
      ...rawTrack,
      frames: rawTrack.frames.map((f) => ({ ...f, timestampMs: f.timestampMs + offsetMs })),
    };
    const legacyTrimmed = analyzeVbtTrack(legacyTrack, calib, config, undefined, { trimStartMs, trimEndMs });
    expect(legacyTrimmed.reps.length).toBe(2);
    expect(legacyTrimmed.series[0].timestampMs).toBeGreaterThanOrEqual(legacyTrimmed.trimStartMs!);

    // Preserves failed classification when another rep is excluded.
    const withFailed = analyzeVbtTrack(
      rawTrack,
      calib,
      config,
      full.reps.map((r) => ({
        repIndex: r.repIndex,
        concentricStartMs: r.concentricStartMs,
        concentricEndMs: r.concentricEndMs,
        eccentricStartMs: r.eccentricStartMs,
        eccentricEndMs: r.eccentricEndMs,
        classification: r.repIndex === 4 ? 'failed' : undefined,
        manualEdited: false,
        excluded: r.repIndex === 1,
      })),
    );
    expect(withFailed.reps[3].classification).toBe('failed');
    expect(withFailed.failedRepCount).toBe(1);
    expect(withFailed.excludedRepCount).toBe(1);
  });
});
