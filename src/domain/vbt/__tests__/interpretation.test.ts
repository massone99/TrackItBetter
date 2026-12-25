import { classifyEffortZone, interpretVbtSet } from '../interpretation';
import type { VbtRep } from '../types';

function makeRep(overrides: Partial<VbtRep> & { repIndex: number }): VbtRep {
  return {
    classification: 'strict_full_rom',
    startMs: (overrides.repIndex - 1) * 2000,
    concentricStartMs: (overrides.repIndex - 1) * 2000,
    concentricEndMs: (overrides.repIndex - 1) * 2000 + 800,
    isometricPauseStartMs: null,
    isometricPauseEndMs: null,
    eccentricStartMs: (overrides.repIndex - 1) * 2000 + 800,
    eccentricEndMs: (overrides.repIndex - 1) * 2000 + 1800,
    endMs: (overrides.repIndex - 1) * 2000 + 1800,
    concentricDurationSec: 0.8,
    eccentricDurationSec: 1.0,
    isometricPauseSec: 0,
    totalDurationSec: 1.8,
    verticalDisplacementM: 0.55,
    romM: 0.55,
    romNormalized: 1,
    romPctOfReference: 100,
    partialReasons: [],
    clusterIndex: 1,
    meanConcentricVelocityMs: 0.7,
    peakConcentricVelocityMs: 1.0,
    meanEccentricVelocityMs: 0.55,
    meanConcentricVelocityNorm: 1.4,
    peakConcentricVelocityNorm: 2.0,
    meanEccentricVelocityNorm: 1.1,
    velocityLossPct: 0,
    horizontalSwingM: 0.02,
    horizontalSwingNorm: 0.04,
    jointMetrics: {},
    qualityFlags: [],
    manualEdited: false,
    excluded: false,
    ...overrides,
  };
}

describe('interpretVbtSet', () => {
  it('classifies effort zones accurately from velocity loss', () => {
    expect(classifyEffortZone(5)).toBe('speed_power');
    expect(classifyEffortZone(15)).toBe('strength_explosive');
    expect(classifyEffortZone(25)).toBe('strength_hypertrophy');
    expect(classifyEffortZone(35)).toBe('high_fatigue');
  });

  it('excludes partial reps by default and includes them when toggled', () => {
    const reps: VbtRep[] = [
      makeRep({ repIndex: 1, meanConcentricVelocityMs: 0.8, romPctOfReference: 100 }),
      makeRep({ repIndex: 2, meanConcentricVelocityMs: 0.72, romPctOfReference: 96 }),
      makeRep({
        repIndex: 3,
        classification: 'partial_rom',
        meanConcentricVelocityMs: 0.4,
        romPctOfReference: 68,
        partialReasons: ['rom_below_target'],
      }),
    ];

    const strictOnly = interpretVbtSet(reps, { velocityLossThresholdPct: 20, minRomRatio: 0.85 }, { includePartials: false });
    expect(strictOnly.countedRepCount).toBe(2);
    expect(strictOnly.velocityLossPct).toBeCloseTo(10, 1);
    expect(strictOnly.effortZone).toBe('strength_explosive');
    expect(strictOnly.romDropDetected).toBe(true);
    expect(strictOnly.insightKeys).toContain('partials_present');

    const withPartials = interpretVbtSet(reps, { velocityLossThresholdPct: 20, minRomRatio: 0.85 }, { includePartials: true });
    expect(withPartials.countedRepCount).toBe(3);
    expect(withPartials.velocityLossPct).toBeCloseTo(50, 1);
    expect(withPartials.effortZone).toBe('high_fatigue');
  });

  it('groups cluster reps and computes rest duration between clusters', () => {
    const reps: VbtRep[] = [
      makeRep({ repIndex: 1, startMs: 0, endMs: 2000, meanConcentricVelocityMs: 0.8, clusterIndex: 1 }),
      makeRep({ repIndex: 2, startMs: 2200, endMs: 4200, meanConcentricVelocityMs: 0.76, clusterIndex: 1 }),
      makeRep({ repIndex: 3, startMs: 14200, endMs: 16200, meanConcentricVelocityMs: 0.78, clusterIndex: 2 }),
      makeRep({ repIndex: 4, startMs: 16400, endMs: 18400, meanConcentricVelocityMs: 0.74, clusterIndex: 2 }),
    ];

    const res = interpretVbtSet(reps, { velocityLossThresholdPct: 20, minRomRatio: 0.8 });
    expect(res.clusters).toHaveLength(2);
    expect(res.clusters[0].repIndices).toEqual([1, 2]);
    expect(res.clusters[0].restBeforeSec).toBeNull();
    expect(res.clusters[1].repIndices).toEqual([3, 4]);
    expect(res.clusters[1].restBeforeSec).toBeCloseTo(10, 1);
    expect(res.insightKeys).toContain('cluster_recovery_good');
  });

  it('ignores excluded false reps when computing counts, velocity loss, fastest/slowest rep, and clusters', () => {
    const reps: VbtRep[] = [
      // False fast spike at start (e.g. jumping up to the bar)
      makeRep({ repIndex: 1, meanConcentricVelocityMs: 1.5, romPctOfReference: 140, excluded: true }),
      makeRep({ repIndex: 2, meanConcentricVelocityMs: 0.8, romPctOfReference: 100, excluded: false }),
      makeRep({ repIndex: 3, meanConcentricVelocityMs: 0.72, romPctOfReference: 98, excluded: false }),
      // False slow drift at end (e.g. stepping down)
      makeRep({ repIndex: 4, meanConcentricVelocityMs: 0.2, romPctOfReference: 50, excluded: true }),
    ];

    const res = interpretVbtSet(reps, { velocityLossThresholdPct: 20, minRomRatio: 0.85 });
    expect(res.countedRepCount).toBe(2);
    expect(res.strictRepCount).toBe(2);
    expect(res.excludedRepCount).toBe(2);
    expect(res.fastestRepIndex).toBe(2);
    expect(res.slowestRepIndex).toBe(3);
    expect(res.meanVelocityMs).toBeCloseTo(0.76, 2);
    expect(res.velocityLossPct).toBeCloseTo(10, 1);
    expect(res.effortZone).toBe('strength_explosive');
    expect(res.romDropDetected).toBe(false);
  });

  it('returns null velocityLossPct, null effortZone, and no insights when all reps are excluded', () => {
    const reps: VbtRep[] = [
      makeRep({ repIndex: 1, meanConcentricVelocityMs: 0.8, excluded: true }),
      makeRep({ repIndex: 2, meanConcentricVelocityMs: 0.6, excluded: true }),
    ];

    const res = interpretVbtSet(reps, { velocityLossThresholdPct: 20, minRomRatio: 0.85 });
    expect(res.countedRepCount).toBe(0);
    expect(res.excludedRepCount).toBe(2);
    expect(res.meanVelocityMs).toBeNull();
    expect(res.velocityLossPct).toBeNull();
    expect(res.effortZone).toBeNull();
    expect(res.exceededLossThreshold).toBe(false);
    expect(res.insightKeys).toEqual([]);
  });
});
