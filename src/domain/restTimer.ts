/** How much one tap adds to or takes off a running rest. */
export const REST_STEP_SEC = 15;

/**
 * Seconds left on a rest whose end moves by `deltaSec`, or null when that leaves nothing, i.e. the rest is over.
 */
export function adjustedRest(endsAt: number, now: number, deltaSec: number): number | null {
  const remaining = Math.ceil((endsAt + deltaSec * 1000 - now) / 1000);
  return remaining > 0 ? remaining : null;
}

/** Elapsed rest in whole seconds (clamped to 1..3600) between rest start and recording the next set. */
export function elapsedRestSeconds(startedAtMs: number, nowMs: number): number {
  return Math.max(1, Math.min(3600, Math.round((nowMs - startedAtMs) / 1000)));
}
