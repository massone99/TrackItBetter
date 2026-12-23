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
  /** Length of a normal workout in minutes, workouts a week, and weeks. */
  size: (settings: Settings) => { minutes: number; perWeek: number; weeks: number };
}
