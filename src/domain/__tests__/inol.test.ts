import {
  classifyHristovScale,
  classifySessionPml,
  computeSetInol,
  describeAccessoryResidual,
  describeWeeklySplitAdvice,
  estimateDailyCondition1Rm,
  estimateInolSetRm,
  estimateIntensityPctFromRpe,
  evaluateSetDualInol,
  evaluateWeeklyCrossingBudget,
  getWeeklyPhaseCap,
  previewNextSetInol,
  summarizeSessionInol,
} from '../inol';

describe('INOL domain engine', () => {
  it('computes exact core formulas for fixed and variable sets', () => {
    // 3 reps @ 80% = 3 / 20 = 0.15
    const s1 = computeSetInol(3, 80, 'load', 70);
    expect(s1.counted).toBe(true);
    expect(s1.inol).toBeCloseTo(0.15, 3);

    // 5x3 @ 80% = 0.75
    const session = summarizeSessionInol([s1, s1, s1, s1, s1], 'standard');
    expect(session.totalInol).toBeCloseTo(0.75, 2);
    expect(session.countedSets).toBe(5);
    expect(session.pmlBand).toBe('medium');
    expect(session.hristovBand).toBe('optimal');

    // Variable load/reps: 3x3 @ 80% (0.45) + 2x2 @ 90% (0.40) = 0.85
    const s90 = computeSetInol(2, 90, 'load', 70);
    expect(s90.inol).toBeCloseTo(0.2, 3);
    const variableSession = summarizeSessionInol([s1, s1, s1, s90, s90], 'evo2026');
    expect(variableSession.totalInol).toBeCloseTo(0.85, 2);
  });

  it('enforces 70% vs 72% warm-up counting cutoff and excludes 100% safely', () => {
    const below70 = computeSetInol(5, 65, 'load', 70);
    expect(below70.counted).toBe(false);
    expect(below70.excludedBelowCutoff).toBe(true);
    expect(below70.inol).toBe(0);

    const at71Evo = computeSetInol(5, 71, 'load', 70);
    expect(at71Evo.counted).toBe(true);

    const at71Strict = computeSetInol(5, 71, 'load', 72);
    expect(at71Strict.counted).toBe(false);
    expect(at71Strict.excludedBelowCutoff).toBe(true);

    const single100 = computeSetInol(1, 100, 'load', 70);
    expect(single100.counted).toBe(false);
    expect(single100.cappedAt1Rm).toBe(true);
    expect(Number.isFinite(single100.inol)).toBe(true);
  });

  it('tracks dual daily-condition maxRM vs historical global 1RM and RPE fallback', () => {
    // Low readiness lowers daily condition 1RM, raising daily INOL vs global INOL
    const dailyEst = estimateDailyCondition1Rm(100, {
      readiness: { sleep: 1, energy: 2, soreness: 5 },
    });
    expect(dailyEst.source).toBe('readiness_adjusted');
    expect(dailyEst.oneRmKg).toBeLessThan(100);

    const dual = evaluateSetDualInol({
      reps: 3,
      addedLoadKg: 80,
      daily1RmKg: dailyEst.oneRmKg,
      global1RmKg: 100,
      cutoffPct: 70,
    });
    expect(dual.global.inol).toBeCloseTo(0.15, 3);
    expect(dual.daily.inol).toBeGreaterThan(dual.global.inol);
    expect(dual.deltaInol).toBeGreaterThan(0);

    // Pure bodyweight skill falls back to RPE-estimated %1RM
    const rpeEst = estimateIntensityPctFromRpe(3, 8.5);
    expect(rpeEst).toBeGreaterThan(80);
    const bwSet = evaluateSetDualInol({
      reps: 3,
      addedLoadKg: 0,
      rpe: 8.5,
      daily1RmKg: null,
      global1RmKg: null,
    });
    expect(bwSet.daily.intensitySource).toBe('rpe_estimated');
    expect(bwSet.daily.counted).toBe(true);
  });

  it('classifies PML session bands, Hristov scale, phase caps, and crossing rules', () => {
    expect(classifySessionPml(0.45, 75, 'standard')).toBe('light');
    expect(classifySessionPml(0.45, 75, 'evo2026')).toBe('light_medium');
    expect(classifyHristovScale(0.35)).toBe('too_light');
    expect(classifyHristovScale(2.1)).toBe('failure_cliff');

    expect(getWeeklyPhaseCap('accumulation', 'evo2026').recommended).toBe(2.4);
    expect(getWeeklyPhaseCap('intensification', 'evo2026').recommended).toBe(2.0);

    // Same plane shares one budget; > 3.5 flags tendinopathy risk
    const risk = evaluateWeeklyCrossingBudget({
      groupId: 'push-horiz',
      label: 'Horizontal Push',
      usedInol: 3.7,
      phase: 'intensification',
      crossingMode: 'same_plane',
    });
    expect(risk.status).toBe('tendinopathy_risk');

    // Partial ROM triad bumps tolerance up to ~2.2
    const triad = evaluateWeeklyCrossingBudget({
      groupId: 'planche-triad',
      label: 'Planche Triad',
      usedInol: 1.8,
      phase: 'intensification',
      crossingMode: 'partial_rom_triad',
    });
    expect(triad.effectiveCap).toBe(2.2);
    expect(triad.accessoryResidual).toBeCloseTo(0.4, 2);

    // Different planes +15% bonus disabled when unfavorableLevers is true
    const diffNormal = evaluateWeeklyCrossingBudget({
      groupId: 'pull-all',
      label: 'Vertical + Horizontal Pull',
      usedInol: 2.1,
      phase: 'intensification',
      crossingMode: 'different_planes',
      unfavorableLevers: false,
    });
    expect(diffNormal.effectiveCap).toBeCloseTo(2.3, 2);
    expect(diffNormal.status).toBe('under_cap');

    const diffLongLevers = evaluateWeeklyCrossingBudget({
      groupId: 'pull-all',
      label: 'Vertical + Horizontal Pull',
      usedInol: 2.1,
      phase: 'intensification',
      crossingMode: 'different_planes',
      unfavorableLevers: true,
    });
    expect(diffLongLevers.effectiveCap).toBe(2.0);
    expect(diffLongLevers.status).toBe('over_cap');
  });

  it('produces accessory residual advice, weekly split coaching, and next-set projection', () => {
    expect(describeAccessoryResidual(0.02)).toBe('micro_work_only');
    expect(describeAccessoryResidual(0.2)).toBe('one_accessory');
    expect(describeAccessoryResidual(0.35)).toBe('one_accessory');
    expect(describeAccessoryResidual(0.6)).toBe('two_to_three_accessories');

    expect(describeWeeklySplitAdvice([{ inolDaily: 0.5 }], 2.0)).toBe('build_heavy_first');
    expect(describeWeeklySplitAdvice([{ inolDaily: 0.95 }], 2.0)).toBe('add_medium_or_light');
    expect(describeWeeklySplitAdvice([{ inolDaily: 0.95 }, { inolDaily: 0.65 }], 2.0)).toBe('add_light_filler');
    expect(describeWeeklySplitAdvice([{ inolDaily: 1.0 }, { inolDaily: 0.95 }], 2.0)).toBe('budget_complete');

    const s80 = computeSetInol(3, 80, 'load', 70);
    const preview = previewNextSetInol([s80, s80, s80, s80, s80], s80, 'evo2026');
    expect(preview.addedInol).toBeCloseTo(0.15, 3);
    expect(preview.projectedTotalInol).toBeCloseTo(0.9, 2);
    expect(preview.projectedPmlBand).toBe('heavy');
  });
});

it('shows the same fractional RIR-adjusted estimate used for daily INOL', () => {
  const set = estimateInolSetRm(90, 4, 8.5);
  expect(set).toEqual({ loadKg: 90, rir: 1.5, effectiveReps: 5.5, kg: 9000 / 86.25 });
  expect(estimateDailyCondition1Rm(null, {
    topSetLoadKg: 90, topSetReps: 4, topSetRpe: 8.5,
  }).oneRmKg).toBe(104.3);
  expect(estimateInolSetRm(90, 4)?.effectiveReps).toBe(4);
  expect(estimateInolSetRm(0, 4, 8)).toBeNull();
});

it('applies the raw cutoff and adds unrounded contributions up to the singularity', () => {
  expect(computeSetInol(1, 99).inol).toBe(1);
  expect(computeSetInol(1, 101).counted).toBe(false);
  expect(computeSetInol(3, 72, 'load', 72).counted).toBe(true);
  const borderline = evaluateSetDualInol({ reps: 3, addedLoadKg: 69.99, daily1RmKg: 100, global1RmKg: 100 });
  expect(borderline.daily.counted).toBe(false);
  expect(summarizeSessionInol(Array(7).fill(computeSetInol(3, 72))).totalInol).toBe(0.75);
});

it('distinguishes intensity tiers, transitions and phase-specific residuals', () => {
  expect(classifySessionPml(1.5, 65)).toBe('heavy');
  expect(classifySessionPml(0.75, 80)).toBe('medium_heavy');
  expect(classifySessionPml(0.75, 90, 'standard')).toBe('medium_heavy');
  expect(classifySessionPml(0.9, 90)).toBe('heavy');
  expect(describeAccessoryResidual(0.2, 'peaking')).toBe('micro_work_only');
  const budget = evaluateWeeklyCrossingBudget({
    groupId: 'pull', label: 'Pull', crossingMode: 'different_planes',
    phase: 'intensification', baseCap: 1.8, planeBonusPct: 20, usedInol: 0.75 + 0.60 + 0.50,
  });
  expect(budget.effectiveCap).toBe(2.16);
  expect(budget.accessoryResidual).toBe(0.31);
});

it('uses RPE for daily intensity regardless of load and keeps global load-based', () => {
  for (const addedLoadKg of [0, 60]) {
    const result = evaluateSetDualInol({
      reps: 8, rpe: 10, addedLoadKg, daily1RmKg: 90, global1RmKg: 100,
    });
    expect(result.daily.intensityPct).toBe(80);
    expect(result.daily.inol).toBeCloseTo(8 / 20);
    expect(result.global.intensityPct).toBe(addedLoadKg ? 60 : 80);
  }
  expect(estimateInolSetRm(60, 8, 10)?.kg).toBeCloseTo(75);
});

test('INOL counts RPE 6+ only and uses the session top set directly as daily condition 1RM', () => {
  expect(estimateIntensityPctFromRpe(5, 5)).toBeNull();
  expect(estimateIntensityPctFromRpe(5, 6)).not.toBeNull();

  // Set rated <6 (stored as 5) is excluded from INOL counting even when load is high.
  const subSix = evaluateSetDualInol({
    reps: 5,
    addedLoadKg: 80,
    rpe: 5,
    daily1RmKg: 100,
    global1RmKg: 100,
  });
  expect(subSix.daily.counted).toBe(false);
  expect(subSix.global.counted).toBe(false);
  expect(subSix.daily.inol).toBe(0);

  // Set rated RPE 6 counts normally.
  const atSix = evaluateSetDualInol({
    reps: 5,
    addedLoadKg: 80,
    rpe: 6,
    daily1RmKg: 100,
    global1RmKg: 100,
  });
  expect(atSix.daily.counted).toBe(true);
  expect(atSix.daily.inol).toBeGreaterThan(0);

  // Top set directly defines daily condition 1RM (not diluted by global 1RM).
  const topRm = estimateInolSetRm(90, 4, 8.5)!;
  const dailyFromTop = estimateDailyCondition1Rm(130, {
    topSetLoadKg: 90,
    topSetReps: 4,
    topSetRpe: 8.5,
  });
  expect(dailyFromTop.source).toBe('top_set_rpe');
  expect(dailyFromTop.oneRmKg).toBe(Number(topRm.kg.toFixed(1)));
});
