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
});
