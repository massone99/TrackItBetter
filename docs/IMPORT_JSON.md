# Import from JSON

Programs tab → "Import programs from JSON", Mobility hub → Create → "From a JSON file", or Data → "Import from JSON". The JSON can
also be pasted. Profile → "Import format for programs" gives this format as a guide for an AI assistant, with an example and the schema. The app shows what the file
holds before adding anything. Movements that already exist (same name) are reused; routines and programs
are always added as new ones. Examples: `tom-merrick-full-body-mobility.json` (mobility routine), `tom-merrick-full-body-mobility-program.json` (the same workout as a program) and `example-program.json` and `daily-practice-routine-program.json` (a program with one mobility session), all in `docs/import-examples/`.

```jsonc
{
  "format": "trackitbetter-import",
  "version": 1,
  "exercises": [            // custom movements to create; optional
    { "key": "cossack", "name": "Cossack Squats", "metric": "reps" /* reps|time|reps_load|time_load|distance */,
      "category": "mobility" /* push|pull|biceps|triceps|legs|core|skill|mobility|cardio */,
      "unilateral": true, "mobilityMode": "active", "cues": ["..."],
      "images": [ { "data": "<base64 or data: URL>", "mimeType": "image/jpeg", "width": 520, "height": 320 } ] }
  ],
  "mobilityRoutines": [     // optional
    { "name": "Routine", "transitionSec": 5, "prepSec": 5,
      "steps": [ { "exercise": "cossack", "mode": "reps" /* or hold */, "reps": 5, "seconds": 30,
                   "rounds": 1, "perSide": true, "restSec": 0 } ] }
  ],
  "programs": [             // optional, not only mobility
    { "name": "Pull", "sessions": [ { "name": "A", "notes": null,
        "exercises": [ { "exercise": "pull-up", "sets": 3, "target": 6, "restSeconds": 120,
                         "loadKg": null, "rpe": 8, "rpePerSet": null, "note": null, "totalTarget": null,
                         "cluster": { "miniSets": [2, 2, 2], "intraRestSec": 10 } } ] } ] }
  ]
}
```

`exercise` in a step or program is a `key` of this file, the id of an exercise in the app, or its name.

`images` are shown on the exercise page. They are added to a movement that already exists too (matched by name), after its own
images; an image already added by an earlier import (same data) is skipped. So a file with only `exercises` and their `images`
works as an addendum: importing it adds just the missing pictures and creates nothing else.

## Sets from the max and weekly progression

```jsonc
  { "name": "Pull", "author": "Me",
    "cycle": {                              // optional: the weekly progression
      "weeks": [ { "repeat": 4, "short": [3, 4] },   // four training weeks, 3 or 4 reps short of the max
                 { "kind": "easy" }, { "kind": "test", "retest": true } ],  // 16 weeks at most, then again
      "steps": { "reps": 1, "sets": 0, "loadKg": 0, "restSec": 0, "total": 0, "dripReps": 0 },  // each training week
      "sizing": "planned" /* or max: every main exercise */, "pace": "date" /* or workouts */, "perWeek": 3,
      "roundLoadKg": 2.5, "roundLoadLegsKg": 5 },    // each time the weeks start again
    "sessions": [ { "name": "A", "exercises": [
      { "exercise": "dead-hang", "block": "warmup" /* warmup|main|mobility */, "sets": 2, "target": 20 },
      { "exercise": "pull-up", "sets": 4, "fromMax": { "short": 3 } },   // or { "percent": 70 }, or "max"
      { "exercise": "weighted-dip", "loadKg": 20, "perSet": [ { "value": 10, "loadPct": 50 }, { "value": 5, "loadPct": 100 } ] },
      { "exercise": "chin-up", "sets": 5, "cluster": { "ladder": "max", "intraRestSec": 30 } },   // 1, 2, 3… to half the max
      { "exercise": "push-up", "sets": 10, "target": 8, "everySec": 60 } ] } ] }                  // EMOM
```

`perSet` with `fromMax` can open with an all-out set, `[{ "test": true }, { "value": 4 }, { "value": 4 }]`: the sets after it
follow from what was done. A max less than two weeks old skips the all-out set, unless it also has `"always": true`. `restSec` on
a set of `perSet` is the rest after it, when it differs from `restSeconds`. Neighbours with the same `superset` mark (`"a"`) take turns, set by set, with their `restSeconds` in between.

`dailyReps` is a daily rep target: `{ "mark": "pull", "target": 40 }` does as many sets as it takes to reach 40 reps in the workout, the last
one with what is left. Exercises of the workout with the same `mark` share it (`together` says how many they are: with fewer, the planned
sets are done). `{ "mark": "pull", "sets": 3, "short": 4 }` works the target out: average max of the exercises with that mark in the same
week, minus `short`, times `sets`, to the nearest five. Reps only, together with `fromMax` or `target`.

A week can set, for itself only: `sets`, `target`, `total`, `restSec`, `weeklySets` (per movement), `short` and `retest`.
An easy week halves the sets; a test week is one all-out set per exercise. Without a max, the first workout finds it.

## Progression chains and relations

```jsonc
  "chains": [               // optional: chains of exercises, easier first
    { "key": "my-planche", "name": "My planche path", "description": "...", "skill": "Planche",
      "steps": [ { "exercise": "frog-stand", "criteria": { "sets": 3, "seconds": 30, "requiredSessions": 2 } },
                 { "exercise": "tuck-planche", "criteria": null } ] }
  ],
  "links": [                // optional: single relations between two exercises
    { "from": "push-up", "to": "planche-lean", "kind": "prerequisite" /* progression|prerequisite|variation */,
      "criteria": { "sets": 3, "reps": 15 }, "note": "..." }
  ]
```

`criteria` is what to reach before moving on: `sets` of `reps` or of `seconds` (one of the two), over
`requiredSessions` sessions in a row (default 1); `null` for none. A `progression` goes from the easier
exercise (`from`) to the harder one (`to`); a `prerequisite` is needed before `to`; a `variation` has no direction.

Importing is additive and can be repeated: a chain whose name is already in the app gets only the steps it
lacks (at the end), a relation already there is skipped, and the preview lists what will be added. A file
that would make a loop (A → B → A) is refused, naming the exercises. In the app, Progressions → Export
writes the same format (with each exercise's `id`, so it is matched exactly when imported on the same
device); examples: `docs/import-examples/example-chains.json`, and `program-with-chains.json` (a program with the chains and relations of its exercises in one file).

A formal JSON Schema (draft 2020-12) of the whole file is in `docs/trackitbetter-import.schema.json`; the app's checks are in `src/features/data/importJson.ts`.
