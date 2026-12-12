export interface LoadVelocityPoint {
  sessionId: string;
  recordedAtMs: number;
  netLoadKg: number;
  fastestMeanVelocityMs: number;
  meanVelocityMs: number;
}

export interface LoadVelocityRegression {
  points: LoadVelocityPoint[];
  /** Slope m (negative: heavier load -> slower velocity), in (m/s)/kg. */
  slope: number | null;
  intercept: number | null;
  rSquared: number | null;
  distinctLoads: number;
}

/**
 * Fits an individual load-velocity regression (MCV vs netLoadKg) from historical sessions
 * of the same exercise and apparatus. Never fabricates generic 1RM or RIR predictions.
 */
export function fitLoadVelocityProfile(points: readonly LoadVelocityPoint[]): LoadVelocityRegression {
  const valid = points.filter((p) => Number.isFinite(p.netLoadKg) && Number.isFinite(p.fastestMeanVelocityMs) && p.fastestMeanVelocityMs > 0);
  const distinctLoads = new Set(valid.map((p) => Math.round(p.netLoadKg * 10) / 10)).size;
  if (valid.length < 3 || distinctLoads < 2) {
    return { points: valid, slope: null, intercept: null, rSquared: null, distinctLoads };
  }

  const n = valid.length;
  const meanX = valid.reduce((s, p) => s + p.netLoadKg, 0) / n;
  const meanY = valid.reduce((s, p) => s + p.fastestMeanVelocityMs, 0) / n;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of valid) {
    const dx = p.netLoadKg - meanX;
    const dy = p.fastestMeanVelocityMs - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  if (sxx < 1e-6) {
    return { points: valid, slope: null, intercept: null, rSquared: null, distinctLoads };
  }

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const rSquared = syy > 1e-9 ? Math.max(0, Math.min(1, (sxy * sxy) / (sxx * syy))) : null;

  return { points: valid, slope, intercept, rSquared, distinctLoads };
}
