import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import schema from '../../../docs/trackitbetter-import.schema.json';
import type { ImportFileInput } from './importJson';

/** A small program that shows most of what the format can say; a test keeps it importable. */
export const importExample: ImportFileInput = {
  format: 'trackitbetter-import',
  version: 1,
  exercises: [
    { key: 'ring-face-pull', name: 'Ring Face Pull', metric: 'reps', category: 'pull', equipment: ['rings'], cues: ['Pull towards the forehead, elbows high.'] },
  ],
  programs: [
    {
      name: 'Upper and lower, 6 weeks',
      author: 'Example',
      category: 'Strength',
      cycle: {
        pace: 'date',
        perWeek: 4,
        steps: { reps: 1 },
        weeks: [{ repeat: 4 }, { kind: 'easy' }, { kind: 'test' }],
      },
      sessions: [
        {
          name: 'Upper',
          notes: 'Slow on the way down.',
          exercises: [
            { exercise: 'dead-hang', block: 'warmup', sets: 2, target: 20, restSeconds: 45 },
            { exercise: 'pull-up', sets: 4, fromMax: { short: 3 }, restSeconds: 150 },
            { exercise: 'weighted-dip', sets: 3, target: 6, loadKg: 10, rpe: 8, restSeconds: 180 },
            { exercise: 'ring-face-pull', sets: 3, target: 12, restSeconds: 60 },
          ],
        },
        {
          name: 'Lower',
          exercises: [
            { exercise: 'split-squat', sets: 3, target: 10, restSeconds: 90 },
            { exercise: 'bodyweight-squat', totalTarget: 60, restSeconds: 45 },
          ],
        },
      ],
    },
  ],
};

export const exampleText = () => JSON.stringify(importExample, null, 2);
export const schemaText = () => JSON.stringify(schema, null, 2);

/** The format explained for a person or an AI assistant, with the names of the user's exercises when given. */
export function importGuide(exercises: readonly { id: string; name: string; metric: string }[] = []): string {
  const lines = [
    '# TrackItBetter program import format',
    '',
    'Write one JSON object and nothing else: no comments, no trailing commas. TrackItBetter (a strength and calisthenics log) imports it and shows a preview before adding anything.',
    '',
    '## File',
    '- `format`: always "trackitbetter-import". `version`: always 1.',
    '- `programs`: list of programs. `exercises`: only movements the app does not have yet.',
    '',
    '## Program',
    '- `name` (needed), `author`, `category`, `discipline` ("strength" or "mobility").',
    '- `sessions` (needed): the workouts, in the order they rotate. Each has a `name`, optional `notes`, and `exercises`.',
    '- `layout` ("sequence", "weeks" or "groups") and `groups`: [{ "name": "Week 1" }]; a workout joins one with `group`: "Week 1". Leave them out for a simple rotation.',
    '- `cycle`: the weekly progression, see below. Leave it out when every week is the same. Do not copy the workouts for each week: use `cycle`.',
    '',
    '## Exercise of a workout',
    '- `exercise` (needed): the id or the exact name of an exercise of the app, or a `key` from `exercises`.',
    '- `sets`: 1 to 30. `target`: reps, seconds or meters of each set, by how the exercise is measured; null leaves it open.',
    '- `restSeconds`, `loadKg` (added load, only for "reps_load" and "time_load"), `rpe` (5 to 10, in halves) or `rpePerSet`, `note`.',
    '- `tempo`: how each rep is done, four parts in seconds: lowering, pause at the bottom, lifting, pause at the top. "30X0" lowers in 3 s and lifts as fast as possible (X). Only for exercises measured in reps.',
    '- `block`: "warmup", "main" (default) or "mobility".',
    '- `totalTarget`: a total to reach in as many sets as it takes, instead of sets and reps.',
    '- `fromMax`: sizes the sets from the person’s own max. { "short": 3 } stops 3 reps before it (10 % each on a hold), { "percent": 70 } takes a share of it, "max" is an all-out set. The first workout finds the max by itself.',
    '- `perSet`: set by set, [{ "value": 10, "loadPct": 50 }, { "value": 5, "loadPct": 100 }]. `value` is the reps, or the distance from the max with `fromMax`; `loadPct` is a share of `loadKg`. With `fromMax`, { "test": true } makes that set all-out: the sets after it follow from what was done. It is skipped when the max is less than two weeks old, unless it also has "always": true. `restSec` is the rest after that set, when it differs from `restSeconds`.',
    '- `cluster`: mini-sets inside one set, { "miniSets": [1, 2, 3], "intraRestSec": 30 }. { "ladder": "max", "intraRestSec": 30 } climbs 1, 2, 3… to about half the max.',
    '- `everySec`: 60 makes it an EMOM, a new set every 60 seconds.',
    '- `dailyReps`: { "mark": "pull", "target": 40 } does as many sets as it takes to reach 40 reps in the workout, the last one with what is left; exercises with the same `mark` share them. Instead of `target`, { "sets": 3, "short": 4 } works it out: average max of the exercises with that mark in the week, minus `short`, times `sets`. Use it with `fromMax` or a `target`, only for reps. `together`: how many exercises of the workout share it.',
    '- `superset`: neighbours with the same mark ("a") take turns, set by set, with their `restSeconds` in between.',
    '',
    '## Weekly progression (`cycle`)',
    '- `weeks` (needed, 16 at most): they run in order, then start again. Each has `kind`: "train" (default), "easy" (half the sets) or "test" (one all-out set per exercise, which becomes the new max). `repeat`: 3 stands for three weeks alike.',
    '- A week can set, for itself only: `sets`, `target`, `total`, `restSec`, `weeklySets` (sets per movement over the week), `short` (reps short of the max; [3, 4] alternates between workouts), `retest` (true starts the week with a new max).',
    '- `steps`: added every training week on top of the one before: `reps`, `sets`, `loadKg`, `restSec` (seconds taken off), `tempoSec` (seconds added to the lowering of exercises with a `tempo`), `total`, and `dripReps` (reps added per workout, one set at a time).',
    '- `sizing`: "planned" (default) or "max", which sizes every main exercise from the max.',
    '- `pace`: "date" (a new week every 7 days) or "workouts" (after `perWeek` workouts). `perWeek`: workouts a week.',
    '- `roundLoadKg`, `roundLoadLegsKg`: load added each time the weeks start again.',
    '',
    '## New exercise',
    '- `key`, `name`, `metric` ("reps", "time", "reps_load", "time_load" or "distance"), `category` ("push", "pull", "biceps", "triceps", "legs", "core", "skill", "mobility" or "cardio"), and if useful `unilateral`, `equipment`, `cues`.',
    '',
    '## Example',
    '```json',
    exampleText(),
    '```',
  ];
  if (exercises.length > 0) {
    lines.push('', '## Exercises already in the app', 'Use these ids; add to `exercises` only what is missing.', ...exercises.map((exercise) => `- ${exercise.id}: ${exercise.name} (${exercise.metric})`));
  }
  return `${lines.join('\n')}\n`;
}

/** Opens the share sheet with a text file. Resolves to 'unavailable' when the device cannot share. */
export async function shareTextFile(filename: string, contents: string, mimeType: string, dialogTitle: string): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const file = new File(Paths.cache, filename);
  file.create({ overwrite: true });
  file.write(contents);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle });
  return 'shared';
}

/** The JSON inside a pasted answer: an assistant often wraps it in a code block or a sentence. */
export function extractJson(text: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  return start >= 0 && end > start ? body.slice(start, end + 1) : body;
}
