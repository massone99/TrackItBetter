import type { FilterMethod } from './types';

export interface GapCleanResult {
  values: number[];
  validMask: boolean[];
  interpolatedMask: boolean[];
  occludedMask: boolean[];
}

export const DEFAULT_MAX_INTERPOLATION_GAP_MS = 160;
export const DEFAULT_OUTLIER_JUMP_MULTIPLIER = 6;

/** Median of a numeric array; returns 0 if empty. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Median Absolute Deviation (MAD) around the median. */
export function mad(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const med = median(values);
  return median(values.map((v) => Math.abs(v - med)));
}

/**
 * Rejects single-frame/short spike outliers using physical speed bounds and local chord
 * reversal gating, so stationary pauses (dead hangs) never collapse the threshold to zero
 * and smooth explosive lifts are never treated as spikes.
 */
export function rejectJumpOutliers(
  values: readonly number[],
  timestampsMs: readonly number[],
  confidenceValid: readonly boolean[],
  normScalePx = 200,
): boolean[] {
  const n = values.length;
  const valid = values.map((v, i) => Number.isFinite(v) && (confidenceValid[i] ?? true));
  if (n < 3) return valid;

  // Physical maximum velocity for strength movements (~8 torso-lengths/sec ≈ 4.0 m/s).
  // Use the larger of this physical floor and 4× the 95th-percentile frame speed.
  const speeds: number[] = [];
  for (let i = 1; i < n; i += 1) {
    if (!valid[i] || !valid[i - 1]) continue;
    const dtSec = (timestampsMs[i] - timestampsMs[i - 1]) / 1000;
    if (dtSec > 0.0005) speeds.push(Math.abs(values[i] - values[i - 1]) / dtSec);
  }
  const sortedSpeeds = [...speeds].sort((a, b) => a - b);
  const p95Speed = sortedSpeeds.length > 0 ? sortedSpeeds[Math.floor(sortedSpeeds.length * 0.95)] : 0;
  const physicalFloor = Math.max(120, normScalePx * 8.0);
  const limit = Math.max(physicalFloor, p95Speed * 3.5);

  for (let i = 1; i < n - 1; i += 1) {
    if (!valid[i]) continue;
    let prev = i - 1;
    while (prev >= 0 && !valid[prev]) prev -= 1;
    let next = i + 1;
    while (next < n && !valid[next]) next += 1;
    if (prev < 0 || next >= n) continue;

    const dtPrev = Math.max(0.001, (timestampsMs[i] - timestampsMs[prev]) / 1000);
    const dtNext = Math.max(0.001, (timestampsMs[next] - timestampsMs[i]) / 1000);
    const vPrev = (values[i] - values[prev]) / dtPrev;
    const vNext = (values[next] - values[i]) / dtNext;
    const expected = values[prev] + ((values[next] - values[prev]) * dtPrev) / (dtPrev + dtNext);
    const chordDeviation = Math.abs(values[i] - expected);

    const isReversalSpike =
      Math.abs(vPrev) > limit &&
      Math.abs(vNext) > limit &&
      Math.sign(vPrev) !== Math.sign(vNext);
    const isImpossibleJump = chordDeviation > limit * Math.min(dtPrev, dtNext) * 1.25;

    if (isReversalSpike || isImpossibleJump) valid[i] = false;
  }

  return valid;
}

/**
 * Linearly interpolates ONLY short gaps (`<= maxGapMs`) between valid samples.
 * Gaps longer than `maxGapMs` stay marked `occludedMask = true` and carry forward
 * edge values solely so downstream arrays remain finite while quality scoring flags them.
 */
export function interpolateShortGaps(
  values: readonly number[],
  timestampsMs: readonly number[],
  validMask: readonly boolean[],
  maxGapMs = DEFAULT_MAX_INTERPOLATION_GAP_MS,
): GapCleanResult {
  const n = values.length;
  const out = [...values];
  const valid = [...validMask];
  const interpolated = new Array<boolean>(n).fill(false);
  const occluded = new Array<boolean>(n).fill(false);

  if (n === 0) return { values: out, validMask: valid, interpolatedMask: interpolated, occludedMask: occluded };

  const firstValid = valid.findIndex(Boolean);
  if (firstValid === -1) {
    return {
      values: new Array<number>(n).fill(0),
      validMask: valid,
      interpolatedMask: interpolated,
      occludedMask: new Array<boolean>(n).fill(true),
    };
  }

  for (let i = 0; i < firstValid; i += 1) {
    out[i] = values[firstValid];
    occluded[i] = true;
  }

  let lastValid = firstValid;
  let i = firstValid + 1;
  while (i < n) {
    if (valid[i]) {
      lastValid = i;
      i += 1;
      continue;
    }
    let nextValid = i + 1;
    while (nextValid < n && !valid[nextValid]) nextValid += 1;

    if (nextValid >= n) {
      for (let k = i; k < n; k += 1) {
        out[k] = values[lastValid];
        occluded[k] = true;
      }
      break;
    }

    const gapMs = timestampsMs[nextValid] - timestampsMs[lastValid];
    const spanMs = Math.max(1, gapMs);
    if (gapMs <= maxGapMs) {
      for (let k = i; k < nextValid; k += 1) {
        const alpha = (timestampsMs[k] - timestampsMs[lastValid]) / spanMs;
        out[k] = values[lastValid] + (values[nextValid] - values[lastValid]) * alpha;
        interpolated[k] = true;
        valid[k] = true;
      }
    } else {
      for (let k = i; k < nextValid; k += 1) {
        const alpha = (timestampsMs[k] - timestampsMs[lastValid]) / spanMs;
        out[k] = values[lastValid] + (values[nextValid] - values[lastValid]) * alpha;
        occluded[k] = true;
      }
    }
    lastValid = nextValid;
    i = nextValid + 1;
  }

  return { values: out, validMask: valid, interpolatedMask: interpolated, occludedMask: occluded };
}

/**
 * Resamples an irregularly-timestamped signal onto a uniform grid via linear interpolation,
 * and allows mapping back to the original timestamps after uniform-grid filtering.
 */
export function resampleToUniformGrid(
  values: readonly number[],
  timestampsMs: readonly number[],
): { uniformValues: number[]; uniformTimestampsMs: number[]; dtSec: number } {
  const n = values.length;
  if (n < 2) {
    return { uniformValues: [...values], uniformTimestampsMs: [...timestampsMs], dtSec: 1 / 30 };
  }
  const dts: number[] = [];
  for (let i = 1; i < n; i += 1) {
    const dt = timestampsMs[i] - timestampsMs[i - 1];
    if (dt > 0.5) dts.push(dt);
  }
  const medDtMs = Math.max(4, Math.min(100, median(dts) || 33.333));
  const tStart = timestampsMs[0];
  const tEnd = timestampsMs[n - 1];
  const count = Math.max(2, Math.round((tEnd - tStart) / medDtMs) + 1);
  const stepMs = (tEnd - tStart) / (count - 1);
  const uniformTimestampsMs = new Array<number>(count);
  const uniformValues = new Array<number>(count);

  let src = 0;
  for (let k = 0; k < count; k += 1) {
    const t = tStart + k * stepMs;
    uniformTimestampsMs[k] = t;
    while (src < n - 2 && timestampsMs[src + 1] < t) src += 1;
    const t0 = timestampsMs[src];
    const t1 = timestampsMs[Math.min(n - 1, src + 1)];
    if (t1 <= t0) {
      uniformValues[k] = values[src];
    } else {
      const alpha = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
      uniformValues[k] = values[src] + (values[Math.min(n - 1, src + 1)] - values[src]) * alpha;
    }
  }
  return { uniformValues, uniformTimestampsMs, dtSec: stepMs / 1000 };
}

/** Evaluates a uniformly-sampled signal back at the original irregular timestamps. */
export function sampleAtTimestamps(
  uniformValues: readonly number[],
  uniformTimestampsMs: readonly number[],
  targetTimestampsMs: readonly number[],
): number[] {
  const m = uniformValues.length;
  if (m === 0) return targetTimestampsMs.map(() => 0);
  if (m === 1) return targetTimestampsMs.map(() => uniformValues[0]);
  const out = new Array<number>(targetTimestampsMs.length);
  let idx = 0;
  for (let i = 0; i < targetTimestampsMs.length; i += 1) {
    const t = targetTimestampsMs[i];
    while (idx < m - 2 && uniformTimestampsMs[idx + 1] < t) idx += 1;
    const t0 = uniformTimestampsMs[idx];
    const t1 = uniformTimestampsMs[idx + 1];
    if (t1 <= t0) {
      out[i] = uniformValues[idx];
    } else {
      const alpha = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
      out[i] = uniformValues[idx] + (uniformValues[idx + 1] - uniformValues[idx]) * alpha;
    }
  }
  return out;
}

/** Second-order Butterworth low-pass biquad coefficients via bilinear transform. */
function butterworth2ndCoeffs(sampleRateHz: number, cutoffHz: number) {
  const safeCutoff = Math.min(cutoffHz, sampleRateHz * 0.45);
  const k = Math.tan((Math.PI * safeCutoff) / sampleRateHz);
  const k2 = k * k;
  const sqrt2 = Math.SQRT2;
  const norm = 1 / (1 + sqrt2 * k + k2);
  return {
    b0: k2 * norm,
    b1: 2 * k2 * norm,
    b2: k2 * norm,
    a1: 2 * (k2 - 1) * norm,
    a2: (1 - sqrt2 * k + k2) * norm,
  };
}

function runBiquad(x: readonly number[], c: ReturnType<typeof butterworth2ndCoeffs>): number[] {
  const y = new Array<number>(x.length);
  let x1 = x[0] ?? 0;
  let x2 = x1;
  let y1 = x1;
  let y2 = x1;
  for (let i = 0; i < x.length; i += 1) {
    const x0 = x[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    y[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return y;
}

/**
 * Zero-phase 4th-order Butterworth low-pass filter (2nd-order forward + 2nd-order backward
 * with reflected edge padding to suppress boundary transients).
 */
export function butterworthZeroPhase(
  values: readonly number[],
  sampleRateHz: number,
  cutoffHz = 6,
): number[] {
  const n = values.length;
  if (n < 4 || sampleRateHz <= 0 || cutoffHz <= 0) return [...values];
  // Winter/Scipy factor for 2 passes of 2nd-order Butterworth to hit -3 dB at cutoffHz.
  const correctedCutoff = cutoffHz / Math.pow(Math.SQRT2 - 1, 0.25);
  const coeffs = butterworth2ndCoeffs(sampleRateHz, correctedCutoff);
  const pad = Math.min(n - 1, Math.max(6, Math.round(sampleRateHz * 0.25)));

  const padded: number[] = [];
  for (let i = pad; i >= 1; i -= 1) padded.push(2 * values[0] - values[i]);
  for (let i = 0; i < n; i += 1) padded.push(values[i]);
  for (let i = 1; i <= pad; i += 1) padded.push(2 * values[n - 1] - values[n - 1 - i]);

  const fwd = runBiquad(padded, coeffs);
  const rev = runBiquad([...fwd].reverse(), coeffs).reverse();
  return rev.slice(pad, pad + n);
}

/** Solves small dense linear system A x = b via Gaussian elimination with partial pivoting. */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    [M[col], M[pivot]] = [M[pivot], M[col]];
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) continue;
    for (let j = col; j <= n; j += 1) M[col][j] /= diag;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j += 1) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

/** Computes Savitzky-Golay FIR kernel for center point smoothing or first derivative. */
export function savitzkyGolayKernel(windowSize: number, polyOrder: number, derivOrder: 0 | 1): number[] {
  const half = Math.floor(windowSize / 2);
  const w = half * 2 + 1;
  const p = Math.min(polyOrder, w - 1);
  // Build normal equations (J^T J) c = J^T y for polynomial basis [-half .. +half].
  const size = p + 1;
  const XtX: number[][] = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  for (let k = -half; k <= half; k += 1) {
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        XtX[r][c] += Math.pow(k, r + c);
      }
    }
  }
  // Invert XtX column by column to read out row `derivOrder` of (J^T J)^-1 J^T.
  const targetBasis = new Array<number>(size).fill(0);
  targetBasis[derivOrder] = 1;
  const weightsPoly = solveLinearSystem(XtX, targetBasis);
  const kernel = new Array<number>(w);
  for (let i = 0; i < w; i += 1) {
    const k = i - half;
    let sum = 0;
    for (let r = 0; r < size; r += 1) sum += weightsPoly[r] * Math.pow(k, r);
    kernel[i] = sum;
  }
  return kernel;
}

/**
 * Savitzky-Golay polynomial smoother and analytical differentiator on uniform samples.
 * Uses mirrored boundary padding so signal edges remain well-behaved.
 */
export function savitzkyGolay(
  values: readonly number[],
  dtSec: number,
  windowSize = 9,
  polyOrder = 2,
  derivOrder: 0 | 1 = 0,
): number[] {
  const n = values.length;
  if (n < 3) return derivOrder === 0 ? [...values] : new Array<number>(n).fill(0);
  const safeWindow = Math.max(3, Math.min(n % 2 === 0 ? n - 1 : n, windowSize % 2 === 0 ? windowSize + 1 : windowSize));
  const half = Math.floor(safeWindow / 2);
  const kernel = savitzkyGolayKernel(safeWindow, polyOrder, derivOrder);
  const scale = derivOrder === 1 ? 1 / Math.max(1e-6, dtSec) : 1;

  const out = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    let acc = 0;
    for (let k = -half; k <= half; k += 1) {
      let idx = i + k;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = 2 * (n - 1) - idx;
      idx = Math.max(0, Math.min(n - 1, idx));
      acc += kernel[k + half] * values[idx];
    }
    out[i] = acc * scale;
  }
  return out;
}

function smoothingAlpha(cutoffHz: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(1e-4, cutoffHz));
  return 1 / (1 + tau / Math.max(1e-5, dtSec));
}

/**
 * Causal One Euro Filter (Casiez et al., 2012) using actual elapsed `dt` per sample.
 * Suitable for live streaming; introduces causal latency during rapid acceleration.
 */
export function oneEuroFilter(
  values: readonly number[],
  timestampsMs: readonly number[],
  minCutoff = 1.2,
  beta = 0.08,
  dCutoff = 1.0,
): number[] {
  const n = values.length;
  if (n === 0) return [];
  const out = new Array<number>(n);
  out[0] = values[0];
  let xPrev = values[0];
  let dxPrev = 0;

  for (let i = 1; i < n; i += 1) {
    const dtSec = Math.max(0.001, (timestampsMs[i] - timestampsMs[i - 1]) / 1000);
    const dx = (values[i] - xPrev) / dtSec;
    const alphaD = smoothingAlpha(dCutoff, dtSec);
    const dxHat = alphaD * dx + (1 - alphaD) * dxPrev;
    const cutoff = minCutoff + beta * Math.abs(dxHat);
    const alpha = smoothingAlpha(cutoff, dtSec);
    const xHat = alpha * values[i] + (1 - alpha) * xPrev;
    out[i] = xHat;
    xPrev = xHat;
    dxPrev = dxHat;
  }
  return out;
}

/** Differentiates `values` using exact elapsed timestamps (central difference interior, 1-sided edges). */
export function differentiateDt(values: readonly number[], timestampsMs: readonly number[]): number[] {
  const n = values.length;
  if (n === 0) return [];
  if (n === 1) return [0];
  const vel = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    if (i === 0) {
      const dt = Math.max(0.001, (timestampsMs[1] - timestampsMs[0]) / 1000);
      vel[i] = (values[1] - values[0]) / dt;
    } else if (i === n - 1) {
      const dt = Math.max(0.001, (timestampsMs[n - 1] - timestampsMs[n - 2]) / 1000);
      vel[i] = (values[n - 1] - values[n - 2]) / dt;
    } else {
      const dt = Math.max(0.001, (timestampsMs[i + 1] - timestampsMs[i - 1]) / 1000);
      vel[i] = (values[i + 1] - values[i - 1]) / dt;
    }
  }
  return vel;
}

/**
 * Applies the selected smoothing and derivative pipeline while respecting irregular frame timestamps.
 * Offline filters (`butterworth`, `savitzky_golay`) run on a uniform resampled grid for zero-phase
 * stability and evaluate back onto original timestamps; `one_euro` runs causally on native `dt`.
 */
export function smoothAndDifferentiate(
  values: readonly number[],
  timestampsMs: readonly number[],
  method: FilterMethod,
  cutoffHz = 6,
): { position: number[]; velocity: number[] } {
  const n = values.length;
  if (n < 2) return { position: [...values], velocity: new Array<number>(n).fill(0) };

  if (method === 'one_euro') {
    const position = oneEuroFilter(values, timestampsMs, Math.max(0.5, cutoffHz * 0.25), 0.08, 1.0);
    const velocity = differentiateDt(position, timestampsMs);
    return { position, velocity };
  }

  const { uniformValues, uniformTimestampsMs, dtSec } = resampleToUniformGrid(values, timestampsMs);
  const sampleRateHz = 1 / Math.max(1e-4, dtSec);

  if (method === 'savitzky_golay') {
    // Window ~ 150-200 ms, scaled inversely with cutoffHz so higher cutoff -> tighter window.
    const targetWindowSec = Math.max(0.11, Math.min(0.28, 1.0 / Math.max(2.5, cutoffHz)));
    let windowSamples = Math.round(targetWindowSec / dtSec);
    if (windowSamples % 2 === 0) windowSamples += 1;
    windowSamples = Math.max(5, Math.min(uniformValues.length % 2 === 0 ? uniformValues.length - 1 : uniformValues.length, windowSamples));

    const smoothUniform = savitzkyGolay(uniformValues, dtSec, windowSamples, 2, 0);
    const velUniform = savitzkyGolay(uniformValues, dtSec, windowSamples, 2, 1);
    return {
      position: sampleAtTimestamps(smoothUniform, uniformTimestampsMs, timestampsMs),
      velocity: sampleAtTimestamps(velUniform, uniformTimestampsMs, timestampsMs),
    };
  }

  const filteredUniform = butterworthZeroPhase(uniformValues, sampleRateHz, cutoffHz);
  const position = sampleAtTimestamps(filteredUniform, uniformTimestampsMs, timestampsMs);
  const velocity = differentiateDt(position, timestampsMs);
  return { position, velocity };
}
