import { analyzeVbtTrack, defaultConfigForExercise, type VbtRawTrack } from '../../index';

const pullupsTrack = require('../fixtures/pullups_real.json') as VbtRawTrack;
const squatTrack = require('../fixtures/squat_real.json') as VbtRawTrack;

describe('Real-video MediaPipe PoseLandmarker validation (Wikimedia Commons CC fixtures)', () => {
  it('segments pull-up reps on real video, distinguishing mid-clip partial start from full-ROM rep', () => {
    const analysis = analyzeVbtTrack(
      pullupsTrack,
      { mode: 'none', frameWidth: pullupsTrack.width, frameHeight: pullupsTrack.height },
      defaultConfigForExercise('pull-up'),
    );

    expect(analysis.trackedPoint).toBe('shoulder_midpoint');
    expect(analysis.calibration.validity).toBe('uncalibrated');
    expect(analysis.fastestMeanVelocityMs).toBeNull();
    expect(analysis.reps).toHaveLength(2);
    expect(analysis.reps[0].classification).toBe('partial_rom');
    expect(analysis.reps[0].qualityFlags).toContain('incomplete_lockout');
    expect(analysis.reps[1].classification).toBe('strict_full_rom');
    expect(analysis.reps[1].concentricStartMs).toBeGreaterThan(3200);
    expect(analysis.reps[1].concentricStartMs).toBeLessThan(3700);
    expect(analysis.reps[1].concentricEndMs).toBeGreaterThan(4550);
    expect(analysis.reps[1].concentricEndMs).toBeLessThan(4950);
  });

  it('segments both squat reps cleanly on real video without false flags', () => {
    const analysis = analyzeVbtTrack(
      squatTrack,
      { mode: 'none', frameWidth: squatTrack.width, frameHeight: squatTrack.height },
      { ...defaultConfigForExercise('bodyweight-squat'), trackingTarget: 'anatomical' },
    );

    expect(analysis.trackedPoint).toBe('hip_midpoint');
    expect(analysis.reps).toHaveLength(2);
    expect(analysis.strictRepCount).toBe(2);
    expect(analysis.reps[0].concentricStartMs).toBeGreaterThan(2200);
    expect(analysis.reps[0].concentricEndMs).toBeLessThan(3700);
    expect(analysis.reps[1].concentricStartMs).toBeGreaterThan(5200);
    expect(analysis.reps[1].concentricEndMs).toBeLessThan(6850);
  });
});
