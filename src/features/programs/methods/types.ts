import type { ImportFileInput } from '../../data/importJson';

export type Lang = 'en' | 'it';
export type Text2 = Record<Lang, string>;

/** What the method needs to know about the exercises it is given, by id or by key of a movement it brings. */
export type MetricOf = (reference: string) => string | undefined;

/**
 * An author's way of building a program from a few settings. A method only turns settings into an import file with
 * one program, so everything around it (page, preview, saving, tuning again) is shared: a new author is a new
 * method in `index.ts` plus its settings in `panels.tsx`.
 *
 * Workout names must stay the same whatever the settings: the rotation, and so the person's place in it, goes by them.
 * A setting that has to change them (K Boges: without the test week the weeks count from the first training one) is
 * offered only until the program is `started`.
 */
export interface ProgramMethod<Settings> {
  id: string;
  author: string;
  name: Text2;
  summary: Text2;
  /** Advice on what to change and when, for the help sheet. */
  help: { label: Text2; body: Text2 }[];
  /** Settings read from storage; whatever is missing or damaged takes its default, so `parse(null)` gives the defaults. */
  parse: (value: unknown) => Settings;
  /** The program, or null when the settings leave nothing to train. */
  file: (settings: Settings, lang: Lang, metricOf: MetricOf) => ImportFileInput | null;
  /** The same settings with every exercise reference replaced, once new movements have an id. */
  withExercises: (settings: Settings, idOf: (reference: string) => string) => Settings;
  /**
   * The settings once some exercises (old id to new id) take the place of others: each goes where the workout `done`
   * has the old one, so its muscle group, sets and reserve stay. Of `all` the workouts, by name, only those in
   * `changing` change; one added by a later setting gets the new exercise.
   * The same object when there is nothing to change.
   */
  replaceExercises: (settings: Settings, swaps: ReadonlyMap<string, string>, workouts: { done: string; changing: ReadonlySet<string>; all: ReadonlySet<string>; /** Only in those: whatever is added later keeps the old one. */ once?: boolean }, lang: Lang) => Settings;
  /** The sets of an exercise the first time after it took the place of another, when its max has to be found: the all-out one, then those after it. */
  firstSets?: (settings: Settings, exercise: string) => Pick<NonNullable<ImportFileInput['programs']>[number]['sessions'][number]['exercises'][number], 'sets' | 'fromMax' | 'perSet' | 'restSeconds'> | null;
  /** The settings for a program nobody has trained yet, without what a copy brings from the one it was made from. */
  untrained: (settings: Settings) => Settings;
  /**
   * The test between those of the program: which exercise, and every how many weeks (0 none, null never asked). Saving
   * the program sets the retest rule from it; `write` brings back the rule as the person has it now.
   */
  retest?: { read: (settings: Settings) => { exercise: string; weeks: number | null }; write: (settings: Settings, weeks: number) => Settings };
  /** Length of a normal workout in minutes, workouts a week, and weeks. */
  size: (settings: Settings) => { minutes: number; perWeek: number; weeks: number };
}
