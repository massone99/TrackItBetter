import { kbogesMethod } from './kboges';
import type { ProgramMethod } from './types';

/** Settings are private to each method: the shared code only carries them from `parse` to `file`. */
export type AnyMethod = ProgramMethod<any>;

/** Every method a program can be generated from. */
export const programMethods: readonly AnyMethod[] = [kbogesMethod];

export function findMethod(id: string | string[] | undefined | null): AnyMethod | undefined {
  const wanted = Array.isArray(id) ? id[0] : id;
  return programMethods.find((method) => method.id === wanted);
}
