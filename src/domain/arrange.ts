/** Each exercise with the number of times it came up before, so one done twice matches in order. */
function keys(list: readonly { exerciseId: string }[]): string[] {
  const seen = new Map<string, number>();
  return list.map(({ exerciseId }) => {
    const count = (seen.get(exerciseId) ?? 0) + 1;
    seen.set(exerciseId, count);
    return `${exerciseId}#${count}`;
  });
}

/** The exercises both lists have, in the order of `order`; the others keep their place. */
export function sameOrder<T extends { exerciseId: string }>(list: readonly T[], order: readonly { exerciseId: string }[]): T[] {
  const own = keys(list);
  const byKey = new Map(list.map((item, index) => [own[index], item]));
  const wanted = keys(order).filter((key) => byKey.has(key));
  const shared = new Set(wanted);
  let next = 0;
  return own.map((key, index) => (shared.has(key) ? byKey.get(wanted[next++])! : list[index]));
}

/** Where each exercise of `now` sits in `written`; null when they are not the same exercises. */
export function orderOf(written: readonly { exerciseId: string }[], now: readonly { exerciseId: string }[]): number[] | null {
  const from = keys(written);
  const order = keys(now).map((key) => from.indexOf(key));
  return order.length === from.length && !order.includes(-1) ? order : null;
}

export const isPlainOrder = (order: readonly number[]) => order.every((value, index) => value === index);

/** The list in a stored order; as it is when the order was made for a list of another length. */
export const inOrder = <T,>(list: readonly T[], order: readonly number[] | undefined): T[] => (order && order.length === list.length ? order.map((index) => list[index]) : [...list]);

/** Stored orders by workout name, without the damaged ones. */
export function parseOrders(value: unknown): Record<string, number[]> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const valid = Object.entries(value).filter((entry): entry is [string, number[]] => Array.isArray(entry[1]) && [...entry[1]].sort((a, b) => a - b).every((item, index) => item === index));
  return valid.length > 0 ? Object.fromEntries(valid) : undefined;
}
