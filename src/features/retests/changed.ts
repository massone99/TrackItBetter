/**
 * Says that something the retest notifications depend on changed: a rule, a max, a program or an exercise. It imports
 * nothing, so the code that stores maxes and programs can call it without knowing about retests.
 */
let listener: (() => void) | null = null;

export function onRetestInputsChange(next: () => void): () => void {
  listener = next;
  return () => { if (listener === next) listener = null; };
}

export function retestInputsChanged(): void {
  listener?.();
}
