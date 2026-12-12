export type RmTable = 'A' | 'B';

// Slide 114, maximum reps row. Approximate A's ">2" at 95% with 3.
const anchors = {
  A: [[1, 100], [3, 95], [4, 90], [6, 85], [8, 80], [10, 75], [12, 70], [14, 65], [16, 60], [18, 55]],
  B: [[1, 95], [3, 90], [5, 85], [6, 80], [8, 75], [10, 70], [14, 65], [16, 60], [18, 55]],
} as const;

let current: RmTable = 'A';

export function setRmTable(table: RmTable) {
  current = table;
}

export function getRmTable(): RmTable {
  return current;
}

/** Interpolate fractional RIR. Continue the last slope below 55% down to the INOL floor. */
export function rmIntensityPct(reps: number, table = current): number {
  const points = anchors[table];
  if (reps <= 1) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [end, pct] = points[i];
    if (reps <= end || i === points.length - 1) {
      const [start, previous] = points[i - 1];
      return Math.max(40, previous + (pct - previous) * (reps - start) / (end - start));
    }
  }
  throw new RangeError('Missing RM anchors');
}
