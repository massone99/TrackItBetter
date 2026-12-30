# Ubiquitous language

Version 10 · 2026-12-30. Bump the version and add a line to "History" whenever a term changes. UI
strings, code, tests and conversations use these words with these meanings.

| Term (en) | Termine (it) | Meaning | Code today |
| --- | --- | --- | --- |
| Program | Programma | A named plan made of prescribed workouts that rotate in order. | `UserProgram` |
| Prescribed workout | Allenamento prescritto | One workout of a program, as planned: name, notes, exercises with their prescriptions. Lives in the program and is never changed by training. | `UserProgramSession` (a "day" in the UI) |
| Prescription | Prescrizione | What is planned for one exercise in a prescribed workout: sets, target, rest, load, RPE, note. | `UserProgramExercise` |
| Workout | Allenamento | What is actually done: started at a time, in progress or finished. Made by starting a prescribed workout, or empty. | `workout` row, `ActiveWorkout` |
| Workout in progress | Allenamento in corso | A workout not yet finished; at most one exists. | `endedAt` is null |
| Exercise entry / set | Esercizio / serie eseguita | What was done inside a workout. | `exercise_entry`, `training_set` |
| Apparatus | Apparato | Where an exercise is done (bar, rings, parallettes…). One global list; each exercise picks which apparatus it can use and a default. | `Apparatus`, `exercise.apparatus_ids` |
| Apparatus changes the difficulty | L'apparato cambia la difficoltà | Exercise setting: comparisons, "last time" and records only use sessions on the same apparatus. | `exercise.apparatus_affects_difficulty` |
| Band set | Set di elastici | A brand's or collection's bands (e.g. "Decathlon"), ordered from the lightest to the strongest. | `BandSet` |
| Band | Elastico | One band of a set: name or colour, swatch, and optionally kg at minimum and maximum stretch. | `Band` |
| Tension | Tensione | How far a band is stretched on a set: 1 (little, the minimum kg), 2 (halfway), 3 (a lot, the maximum kg). | `SetBand.tension` |
| Strength order | Ordine di resistenza | All bands, across band sets, from the lightest to the strongest; compares assistance when kg are unknown. | `EquipmentCatalog.bandOrder`, `compareBandHelp` |
| Net load | Carico netto | Load added minus help from bands (negative: still helped). Estimated max reps/hold compare only sets at the same net load. | `netLoadKg` |
| Estimated 1RM | 1RM stimato | One-rep max of the effective load moved (bodyweight share + load − help), with reps in reserve from RPE as reps done; up to 18 reps using the selected RM table. | `oneRepMaxEstimate` |
| Assistance | Assistenza | Kg of help from a set's bands, worked out when logged and saved with the set; unknown when a band has no kg. Less assistance is progress. | `training_set.assist_kg` |
| Max | Massimale | The most clean reps, or the longest hold, in one set of an exercise. Set by hand or by an all-out set. Not the estimated 1RM. | `EstablishedMax`, setting `established_maxes_v1` |
| All-out set | Serie massimale | One set to the max; starts empty and becomes the max when the workout is finished. | `fromMax: 'max'`, `ResolvedExercise.test` |
| Sets after the test | Serie dopo il test | Easier sets done right after an all-out set and sized from what it gave. | `AfterTest`, `SetPlan.test` |
| Short of the max | Ripetizioni dal massimo | How many reps before the max a set stops (10 % each on a hold). | `MaxSize.short` |
| Weekly progression | Progressione settimanale | A program's weeks, in order, each with what changes in it; then it starts again. | `ProgramCycle` |
| Training / easy / test week | Settimana di lavoro / facile / test | Moves the progression on / half the sets / one all-out set per exercise. | `CycleWeek.kind` |
| Ladder | Scala | Mini-sets that climb 1, 2, 3… with a short rest; one climb is one set. | `ClusterPlan` |
| Method | Metodo | An author's way of building a program from a few settings. | `ProgramMethod` |
| Program settings | Impostazioni del programma | What a generated program was made from; tuning it changes these and writes its workouts again. | `ProgramRecipe`, `UserProgram.recipe` |
| Reserve | Riserva | Reps left before the max in a set. Same number as "short of the max", said as effort. | `reserveOf`, `MaxSize.short` |
| RFEM rotation | Rotazione RFEM | Reps From your Established Max, week by week: the same number as the reserve, with the method's own name. More than one value in a week take turns. Set for the whole block, a muscle group or an exercise. | `Effort`, `reserveWeeks` |
| Daily rep target | Ripetizioni del giorno | Reps a muscle group reaches in one workout, in as many sets as they take. Volume is still the hard sets of the week. Not a daily goal (`dailyGoals`), which counts everything done in a day. | `DailyReps`, `ResolvedPrescription.daily` |
| Remainder set | Serie che resta | The last, shorter set that completes a daily rep target. It counts as volume only within the largest RFEM of the rotation. | `splitDaily`, `hardOf` |
| Execution tempo | Tempo di esecuzione | How long each part of a rep takes, always lowering, pause at the bottom, lifting, pause at the top: `30X0`, X as fast as possible. Reps only; never the length of a hold. | `Tempo`, `training_set.tempo`, `UserProgramExercise.tempo` |
| Notes | Note | Free text. Prescribed-workout notes are planned; workout notes are about this performance. | `UserProgramSession.notes`, `workout.notes` |

## Rules

- Starting a prescribed workout **copies** its name and notes into a new workout. After that the two are
  independent: editing the workout in progress never changes the program, and editing the program
  never changes workouts already started.
- Editing a prescribed workout is done from the program (long press on its name, or the builder).
  Editing the workout in progress is done by long pressing its name on the workout screen.
- The next workout in the rotation is found by the workout's name (`programSessionWorkoutName`), so
  renaming a workout in progress takes it out of the rotation.

- A workout exercise uses the apparatus chosen in the workout, else the exercise default; past workouts
  without one count as done on the default.
- Assistance is compared in kg when every band has kg; otherwise through the strength order (band first,
  then tension), set by set. It is "not comparable" only when the order cannot tell.

## History

- 1 · 2026-10-07: prescribed workout vs workout split; notes on both.
- 2 · 2026-10-07: apparatus, band set, band, tension, assistance.
- 3 · 2026-10-07: strength order; assistance compared by order without kg.
- 4 · 2026-10-08: net load, estimated 1RM with assistance.
- 5 · 2026-12-22: max, all-out set, short of the max, weekly progression and its weeks, ladder.
- 6 · 2026-12-22: method, program settings, reserve.
- 7 · 2026-12-23: RFEM rotation.
- 8 · 2026-12-23: sets after the test.
- 9 · 2026-12-27: execution tempo.
- 10 · 2026-12-30: daily rep target, remainder set.
