/**
 * The steps the system's back button goes through, after moving `from` one step `to` another. Going back never adds a
 * step, so it cannot lead forward again; a `detour` (a step opened from the summary) comes back to where it started.
 */
export function trailAfter(trail: readonly number[], from: number, to: number, detour = false): number[] {
  if (trail.includes(to)) return trail.slice(0, trail.indexOf(to));
  if (to > from || detour) return [...trail, from];
  let end = trail.length;
  while (end > 0 && trail[end - 1] > to) end -= 1;
  return trail.slice(0, end);
}
