import type { ImportFileInput } from '../data/importJson';

type Text2 = { en: string; it: string };
type Lang = 'en' | 'it';
type ProgramInput = NonNullable<ImportFileInput['programs']>[number];
type SessionInput = ProgramInput['sessions'][number];
type ExerciseInput = SessionInput['exercises'][number];

/**
 * Ready-made programs that size their sets from the person's max and change week by week, after the
 * calisthenics method of Kyle Boggeman (K Boges). The structures are his; the words are ours. Each one is
 * an import file, added through the same importer as a file the user writes.
 */
export interface GuidedProgram {
  id: string;
  name: Text2;
  /** Who it is for. */
  level: Text2;
  /** Days a week and how long it runs. */
  rhythm: Text2;
  summary: Text2;
  how: Text2[];
  workouts: number;
  file: (lang: Lang) => ImportFileInput;
}

export const METHOD_AUTHOR = 'K Boges';

const pick = (text: Text2, lang: Lang) => text[lang];
const short = (exercise: string, by: number, sets = 2, restSeconds = 150, more: Partial<ExerciseInput> = {}): ExerciseInput => ({ exercise, sets, fromMax: { short: by }, restSeconds, ...more });
const percent = (exercise: string, value: number, sets: number, restSeconds: number, more: Partial<ExerciseInput> = {}): ExerciseInput => ({ exercise, sets, fromMax: { percent: value }, restSeconds, ...more });
const allOut = (exercise: string, sets = 1, restSeconds = 300, more: Partial<ExerciseInput> = {}): ExerciseInput => ({ exercise, sets, fromMax: 'max', restSeconds, ...more });
const ladder = (exercise: string, sets: number, more: Partial<ExerciseInput> = {}): ExerciseInput => ({ exercise, sets, cluster: { ladder: 'max', intraRestSec: 30 }, restSeconds: 30, ...more });

const file = (program: ProgramInput, exercises: ImportFileInput['exercises'] = []): ImportFileInput => ({
  format: 'trackitbetter-import', version: 1, exercises, programs: [{ author: METHOD_AUTHOR, category: 'Calisthenics', discipline: 'strength', ...program }],
});

const custom = {
  squat: { key: 'back-squat', name: 'Barbell Back Squat', metric: 'reps_load', category: 'legs', equipment: ['barbell'] },
  press: { key: 'overhead-press', name: 'Barbell Overhead Press', metric: 'reps_load', category: 'push', equipment: ['barbell'] },
  deadlift: { key: 'deadlift', name: 'Barbell Deadlift', metric: 'reps_load', category: 'legs', extraCategories: ['pull'], equipment: ['barbell'] },
  weightedChin: { key: 'weighted-chin-up', name: 'Weighted Chin-up', metric: 'reps_load', category: 'pull', equipment: ['pull-up-bar', 'weight-belt'] },
  horse: { key: 'horse-stance', name: 'Horse Stance', metric: 'time', category: 'legs', extraCategories: ['mobility'], cues: ['Feet about twice shoulder width, knees over the feet, chest up.'] },
  towel: { key: 'towel-hang', name: 'Towel Hang', metric: 'time', category: 'pull', cues: ['Hang from two towels over the bar and squeeze.'] },
  fat: { key: 'fat-grip-hang', name: 'Fat-grip Hang', metric: 'time', category: 'pull', cues: ['Thicken the bar so the hand stays open.'] },
  tension: { key: 'constant-tension-squat', name: 'Constant-tension Squat', metric: 'reps', category: 'legs', cues: ['Stop just short of standing up straight, so the thighs never rest.'] },
} satisfies Record<string, NonNullable<ImportFileInput['exercises']>[number]>;

const FOUNDATION: [sets: number, shortBy: number, squats: number][] = [
  [2, 4, 30], [2, 3, 35], [2, 2, 30], [2, 4, 40], [2, 3, 45], [1, 2, 50], [2, 3, 45], [2, 2, 55], [2, 1, 60], [2, 3, 65], [2, 2, 60], [1, 1, 70], [1, 4, 75],
];

/** Reps on top of the training max (the max less three), set by set, over fourteen workouts. */
const WEIGHTED_STEPS = ['00000', '10000', '11000', '11100', '11110', '21110', '22110', '11111', '21111', '22111', '22211', '22221', '32221', '33221'];

const SQUAT_REPS = [35, 40, 45, 50, 50, 60, 65, 75, 75, 85, 90, 100];
const SQUAT_TOTAL = [100, 110, 115, 125, 125, 135, 140, 150, 150, 160, 165, 175];

export const guidedPrograms: readonly GuidedProgram[] = [
  {
    id: 'foundation',
    name: { en: 'Calisthenics foundation', it: 'Fondamenta calisthenics' },
    level: { en: 'Beginner', it: 'Principiante' },
    rhythm: { en: '5–7 short workouts a week · 14 in a block', it: '5–7 allenamenti brevi a settimana · blocco da 14' },
    summary: { en: 'Push-ups, rows and squats almost every day, never to failure.', it: 'Piegamenti, rematori e squat quasi ogni giorno, mai a cedimento.' },
    how: [
      { en: 'Workout 1 finds your max. Pick a height where it falls between 10 and 15 reps.', it: 'L’allenamento 1 trova il tuo massimo. Scegli un’altezza che lo tenga tra 10 e 15 ripetizioni.' },
      { en: 'First time through: one set per exercise and half the squats.', it: 'Al primo giro: una serie per esercizio e metà degli squat.' },
      { en: 'After 14 workouts lower hands, rings and squat depth by 2–5 cm and start again.', it: 'Dopo 14 allenamenti abbassa mani, anelli e profondità dello squat di 2–5 cm e ricomincia.' },
    ],
    workouts: 14,
    file: (lang) => file({
      name: pick({ en: 'Calisthenics foundation', it: 'Fondamenta calisthenics' }, lang),
      sessions: [
        { name: pick({ en: '1 · Max test', it: '1 · Test massimale' }, lang), exercises: [allOut('incline-push-up'), allOut('ring-row'), { exercise: 'bodyweight-squat', totalTarget: 25, restSeconds: 60 }] },
        ...FOUNDATION.map(([sets, by, squats], index) => ({ name: `${index + 2}`, exercises: [short('incline-push-up', by, sets), short('ring-row', by, sets), { exercise: 'bodyweight-squat', totalTarget: squats, restSeconds: 60 }] })),
      ],
    }),
  },
  {
    id: 'daily-two',
    name: { en: 'Daily push, pull, legs · A/B', it: 'Spinta, trazione, gambe ogni giorno · A/B' },
    level: { en: 'Beginner, or slow to recover', it: 'Principiante, o recupero lento' },
    rhythm: { en: '5 days a week · 3-week cycle', it: '5 giorni a settimana · ciclo di 3 settimane' },
    summary: { en: 'Two sets of each movement a day, 10 a week, with a new max every third week.', it: 'Due serie per movimento al giorno, 10 a settimana, con un nuovo massimale ogni terza settimana.' },
    how: [
      { en: 'Stop 3, 4 or 5 reps short of your max in week 1, then 2, 3 or 4.', it: 'Fermati a 3, 4 o 5 ripetizioni dal massimo nella settimana 1, poi a 2, 3 o 4.' },
      { en: 'Week 3 tests every exercise again and the numbers follow.', it: 'La settimana 3 ritesta ogni esercizio e i numeri si aggiornano.' },
    ],
    workouts: 2,
    file: (lang) => file({
      name: pick({ en: 'Daily A/B', it: 'Ogni giorno A/B' }, lang),
      cycle: { sizing: 'max', pace: 'workouts', perWeek: 5, weeks: [{ short: [3, 4, 5], weeklySets: 10 }, { short: [2, 3, 4], weeklySets: 10 }, { kind: 'test' }] },
      sessions: [
        { name: 'A', exercises: [short('push-up', 3), short('ring-row', 3), short('bodyweight-squat', 3)] },
        { name: 'B', exercises: [short('wide-push-up', 3), short('band-assisted-pull-up', 3), short('reverse-lunge', 3)] },
      ],
    }),
  },
  {
    id: 'daily-three',
    name: { en: 'Daily push, pull, legs · A/B/C', it: 'Spinta, trazione, gambe ogni giorno · A/B/C' },
    level: { en: 'Intermediate', it: 'Intermedio' },
    rhythm: { en: '6 days a week · 6-week cycle', it: '6 giorni a settimana · ciclo di 6 settimane' },
    summary: { en: 'Nine variations, 15 sets a week for each of push, pull and legs.', it: 'Nove varianti, 15 serie a settimana per spinta, trazione e gambe.' },
    how: [
      { en: 'Hard and easier days take turns, and the weeks move closer to your max.', it: 'Giorni duri e più facili si alternano, e le settimane si avvicinano al massimo.' },
      { en: 'If you recovered well, add one weekly set in the next cycle.', it: 'Se hai recuperato bene, aggiungi una serie a settimana nel ciclo dopo.' },
    ],
    workouts: 3,
    file: (lang) => file({
      name: pick({ en: 'Daily A/B/C', it: 'Ogni giorno A/B/C' }, lang),
      cycle: { sizing: 'max', pace: 'workouts', perWeek: 6, weeks: [...[[3, 4], [2, 4], [2, 3], [1, 4], [1, 3]].map((turns) => ({ short: turns, weeklySets: 15 })), { kind: 'test' as const }] },
      sessions: [
        { name: 'A', exercises: [short('push-up', 3), short('pull-up', 3), short('bodyweight-squat', 3)] },
        { name: 'B', exercises: [short('decline-push-up', 3), short('ring-row', 3), short('split-squat', 3)] },
        { name: 'C', exercises: [short('parallel-bar-dip', 3), short('neutral-grip-pull-up', 3), short('single-leg-glute-bridge', 3)] },
      ],
    }),
  },
  {
    id: 'first-pull-up',
    name: { en: 'First pull-up', it: 'Prima trazione' },
    level: { en: 'No pull-ups yet', it: 'Ancora nessuna trazione' },
    rhythm: { en: '3 days a week, not in a row', it: '3 giorni a settimana, non di fila' },
    summary: { en: 'Builds the muscle for a pull-up with rows, not with negatives.', it: 'Costruisce i muscoli per la trazione con i rematori, non con le negative.' },
    how: [
      { en: 'Set the rings so your max is 8–15. Past 15, lower them 20–30 cm.', it: 'Regola gli anelli perché il massimo sia 8–15. Oltre 15, abbassali di 20–30 cm.' },
      { en: 'Once your back is near the floor, try a pull-up once a week.', it: 'Quando la schiena è vicina a terra, prova una trazione una volta a settimana.' },
      { en: 'With 5 clean pull-ups you are ready for Pull-up mastery.', it: 'Con 5 trazioni pulite sei pronto per Padronanza delle trazioni.' },
    ],
    workouts: 3,
    file: (lang) => file({
      name: pick({ en: 'First pull-up', it: 'Prima trazione' }, lang),
      sessions: [
        { name: pick({ en: 'Max day', it: 'Giorno massimale' }, lang), exercises: [allOut('ring-row', 3)] },
        { name: pick({ en: 'Muscle day', it: 'Giorno muscolo' }, lang), exercises: [percent('ring-row', 70, 5, 180)] },
        { name: pick({ en: 'Ladders', it: 'Scale' }, lang), exercises: [ladder('ring-row', 3)] },
      ],
    }),
  },
  {
    id: 'pull-up-mastery',
    name: { en: 'Pull-up mastery', it: 'Padronanza delle trazioni' },
    level: { en: '5–12 pull-ups', it: '5–12 trazioni' },
    rhythm: { en: '3 days a week, not in a row · 9 weeks', it: '3 giorni a settimana, non di fila · 9 settimane' },
    summary: { en: 'Max sets, easy volume on a strict minute, and ladders.', it: 'Serie massimali, volume facile con un minuto esatto di recupero, e scale.' },
    how: [
      { en: 'On volume day, missing reps in the last sets is normal: fill them in over the weeks.', it: 'Nel giorno di volume è normale perdere ripetizioni nelle ultime serie: completale nelle settimane.' },
      { en: 'Week 9 halves the work, so you arrive fresh at a test.', it: 'La settimana 9 dimezza il lavoro, per arrivare freschi a un test.' },
      { en: 'Leave out other pulling work while you run it.', it: 'Lascia fuori altro lavoro di trazione mentre lo segui.' },
    ],
    workouts: 3,
    file: (lang) => file({
      name: pick({ en: 'Pull-up mastery', it: 'Padronanza trazioni' }, lang),
      cycle: { pace: 'date', perWeek: 3, weeks: [{ repeat: 8 }, { kind: 'easy' }] },
      sessions: [
        { name: pick({ en: 'Max day', it: 'Giorno massimale' }, lang), exercises: [allOut('pull-up', 3)] },
        { name: pick({ en: 'Easy volume', it: 'Volume facile' }, lang), exercises: [percent('pull-up', 50, 10, 60)] },
        { name: pick({ en: 'Ladders', it: 'Scale' }, lang), exercises: [ladder('pull-up', 5)] },
      ],
    }),
  },
  {
    id: 'weighted-pull-up',
    name: { en: 'Weighted pull-up mastery', it: 'Trazioni zavorrate' },
    level: { en: '8+ pull-ups with 5 kg', it: '8+ trazioni con 5 kg' },
    rhythm: { en: '3 days a week · 5 weeks', it: '3 giorni a settimana · 5 settimane' },
    summary: { en: 'The load never changes: reps are added one set at a time.', it: 'Il carico non cambia mai: le ripetizioni si aggiungono una serie alla volta.' },
    how: [
      { en: 'Test with a load you can lift 8–12 times with perfect form.', it: 'Fai il test con un carico che sollevi 8–12 volte con tecnica perfetta.' },
      { en: 'Missed a rep? Do the same workout again next time.', it: 'Hai saltato una ripetizione? Rifai lo stesso allenamento la volta dopo.' },
      { en: 'Keep the same grip for the whole cycle.', it: 'Mantieni la stessa presa per tutto il ciclo.' },
    ],
    workouts: 15,
    file: (lang) => file({
      name: pick({ en: 'Weighted pull-up mastery', it: 'Trazioni zavorrate' }, lang),
      sessions: [
        { name: pick({ en: 'Max test', it: 'Test massimale' }, lang), notes: pick({ en: 'After 48–72 hours of rest.', it: 'Dopo 48–72 ore di riposo.' }, lang), exercises: [allOut('weighted-pull-up')] },
        ...WEIGHTED_STEPS.map((steps, index) => ({
          name: `${pick({ en: 'Day', it: 'Giorno' }, lang)} ${index + 1}`,
          exercises: [short('weighted-pull-up', 3, 5, 240, { perSet: [...steps].map((extra) => ({ value: 3 - Number(extra) })) })],
        })),
      ],
    }),
  },
  {
    id: 'paused-pull-up',
    name: { en: 'Paused pull-ups', it: 'Trazioni con fermo' },
    level: { en: '10+ paused pull-ups', it: '10+ trazioni con fermo' },
    rhythm: { en: '5 days a week · 12 weeks and a test', it: '5 giorni a settimana · 12 settimane e un test' },
    summary: { en: 'Reps stay the same for 12 weeks; every week adds one set, from 10 to 21.', it: 'Le ripetizioni restano uguali per 12 settimane; ogni settimana aggiunge una serie, da 10 a 21.' },
    how: [
      { en: 'One second hanging still, one second at the top, every rep.', it: 'Un secondo fermo in basso, uno in alto, a ogni ripetizione.' },
      { en: 'It will feel easy at first. Do not add reps: get more out of each one.', it: 'All’inizio sembrerà facile. Non aggiungere ripetizioni: fanne rendere di più ognuna.' },
    ],
    workouts: 3,
    file: (lang) => {
      const note = pick({ en: '1 s still at the bottom, 1 s at the top.', it: '1 s fermo in basso, 1 s in alto.' }, lang);
      return file({
        name: pick({ en: 'Paused pull-ups', it: 'Trazioni con fermo' }, lang),
        cycle: { sizing: 'max', pace: 'workouts', perWeek: 5, weeks: [...Array.from({ length: 12 }, (_, week) => ({ weeklySets: 10 + week })), { kind: 'test' as const }] },
        sessions: [['Pull-up', 'pull-up'], ['Chin-up', 'chin-up'], ['Neutral grip', 'neutral-grip-pull-up']].map(([name, id]) => ({ name, exercises: [short(id, 4, 2, 180, { note })] })),
      });
    },
  },
  {
    id: 'strength-ladders',
    name: { en: 'Pull strength with ladders', it: 'Forza in trazione con le scale' },
    level: { en: 'Intermediate', it: 'Intermedio' },
    rhythm: { en: '6 days a week · 5-week cycle', it: '6 giorni a settimana · ciclo di 5 settimane' },
    summary: { en: 'Heavy 1-2-3 ladders between days sized from your max.', it: 'Scale 1-2-3 pesanti tra giorni basati sul massimale.' },
    how: [
      { en: 'For the ladders pick a load you could lift 4–6 times.', it: 'Per le scale scegli un carico che potresti sollevare 4–6 volte.' },
      { en: 'Do 1 rep, rest, 2, rest, 3, rest. Keep load and rungs the same for the cycle.', it: 'Fai 1 ripetizione, pausa, 2, pausa, 3, pausa. Carico e gradini restano uguali per il ciclo.' },
    ],
    workouts: 3,
    file: (lang) => file({
      name: pick({ en: 'Pull strength ladders', it: 'Forza con le scale' }, lang),
      cycle: { sizing: 'max', pace: 'workouts', perWeek: 6, weeks: [{ repeat: 4, short: [3, 3, 2, 1, 1, 3] }, { kind: 'test' }] },
      sessions: [
        { name: 'Pull-up', exercises: [short('pull-up', 3)] },
        { name: pick({ en: 'Heavy ladders', it: 'Scale pesanti' }, lang), exercises: [{ exercise: custom.weightedChin.key, sets: 2, restSeconds: 60, cluster: { miniSets: [1, 2, 3], intraRestSec: 30 } }] },
        { name: 'Row', exercises: [short('ring-row', 2)] },
      ],
    }, [custom.weightedChin]),
  },
  {
    id: 'rep-boost',
    name: { en: 'Pull-up rep boost', it: 'Più trazioni in 3 settimane' },
    level: { en: 'A solid base, before a test', it: 'Buona base, prima di un test' },
    rhythm: { en: '5 days a week · 3 weeks', it: '5 giorni a settimana · 3 settimane' },
    summary: { en: 'Many easy sets at half your max. A short peak, not a way to build muscle.', it: 'Tante serie facili a metà del massimale. Un picco breve, non un modo per costruire muscolo.' },
    how: [
      { en: 'Practice day: spread the sets over the whole day, always fresh.', it: 'Giorno di pratica: distribuisci le serie in tutta la giornata, sempre fresco.' },
      { en: 'Short-rest day: strictly one minute between sets.', it: 'Giorno a recupero breve: esattamente un minuto tra le serie.' },
    ],
    workouts: 2,
    file: (lang) => file({
      name: pick({ en: 'Pull-up rep boost', it: 'Più trazioni' }, lang),
      cycle: { pace: 'date', perWeek: 5, weeks: [{ repeat: 2 }, { kind: 'test' }] },
      sessions: [
        { name: pick({ en: 'All-day practice', it: 'Pratica in giornata' }, lang), exercises: [percent('pull-up', 50, 10, 900)] },
        { name: pick({ en: 'Short rests', it: 'Recuperi brevi' }, lang), exercises: [percent('pull-up', 50, 10, 60)] },
      ],
    }),
  },
  {
    id: 'emom-ten',
    name: { en: '10-minute EMOM', it: 'EMOM da 10 minuti' },
    level: { en: 'Anyone short on time', it: 'Per chi ha poco tempo' },
    rhythm: { en: '3 days a week · 10 minutes each', it: '3 giorni a settimana · 10 minuti l’uno' },
    summary: { en: '30 % of your max at the top of every minute, one more rep each time.', it: 'Il 30 % del massimale all’inizio di ogni minuto, una ripetizione in più ogni volta.' },
    how: [
      { en: 'Start the EMOM timer from the exercise menu: it is already set.', it: 'Avvia il timer EMOM dal menu dell’esercizio: è già impostato.' },
      { en: 'Rest is what is left of the minute.', it: 'Il recupero è ciò che resta del minuto.' },
    ],
    workouts: 3,
    file: (lang) => file({
      name: pick({ en: '10-minute EMOM', it: 'EMOM 10 minuti' }, lang),
      cycle: { pace: 'date', perWeek: 3, steps: { dripReps: 1 }, weeks: [{ repeat: 5 }, { kind: 'test' }] },
      sessions: [['Push-up', 'push-up'], ['Pull-up', 'pull-up'], ['Squat', 'bodyweight-squat']].map(([name, id]) => ({ name, exercises: [percent(id, 30, 10, 45, { everySec: 60 })] })),
    }),
  },
  {
    id: 'squat-conditioning',
    name: { en: 'Squat conditioning', it: 'Condizionamento con lo squat' },
    level: { en: 'You can do about 3 × 35 full squats', it: 'Fai già circa 3 × 35 squat completi' },
    rhythm: { en: '2 days a week · 12 weeks', it: '2 giorni a settimana · 12 settimane' },
    summary: { en: 'From 3 × 35 to 3 × 100, and from 100 to 175 in one go.', it: 'Da 3 × 35 a 3 × 100, e da 100 a 175 in una volta.' },
    how: [
      { en: 'Constant tension: never stand up straight, then rest fully.', it: 'Tensione continua: non raddrizzarti mai, poi recupera del tutto.' },
      { en: 'Total day: lock out every rep and keep a steady pace.', it: 'Giorno totale: chiudi ogni ripetizione e tieni un ritmo costante.' },
      { en: 'Heels up, a vest or shorter rests: one at a time, with less volume at first.', it: 'Talloni rialzati, gilet o recuperi più corti: uno alla volta, all’inizio con meno volume.' },
    ],
    workouts: 2,
    file: (lang) => file({
      name: pick({ en: 'Squat conditioning', it: 'Condizionamento squat' }, lang),
      cycle: { pace: 'date', perWeek: 2, weeks: SQUAT_REPS.map((target, week) => ({ target, total: SQUAT_TOTAL[week] })) },
      sessions: [
        { name: pick({ en: 'Constant tension', it: 'Tensione continua' }, lang), exercises: [{ exercise: custom.tension.key, sets: 3, target: 35, restSeconds: 180 }] },
        { name: pick({ en: 'Total reps', it: 'Ripetizioni totali' }, lang), exercises: [{ exercise: 'bodyweight-squat', totalTarget: 100, restSeconds: 30 }] },
      ],
    }, [custom.tension]),
  },
  {
    id: 'horse-stance',
    name: { en: 'Horse stance', it: 'Posizione del cavaliere' },
    level: { en: 'Any level', it: 'Ogni livello' },
    rhythm: { en: '3 days a week · 12 weeks', it: '3 giorni a settimana · 12 settimane' },
    summary: { en: 'Five minutes in total, in fewer and longer holds.', it: 'Cinque minuti in totale, in tenute sempre meno numerose e più lunghe.' },
    how: [
      { en: 'Find the width first, then go lower over the weeks. Parallel is enough.', it: 'Trova prima la larghezza, poi scendi con le settimane. Il parallelo basta.' },
      { en: 'Keep breathing. With high blood pressure, ask your doctor before long holds.', it: 'Continua a respirare. Con la pressione alta, chiedi al medico prima delle tenute lunghe.' },
    ],
    workouts: 1,
    file: (lang) => file({
      name: pick({ en: 'Horse stance', it: 'Posizione del cavaliere' }, lang),
      cycle: { pace: 'date', perWeek: 3, weeks: [{ repeat: 3, sets: 10, target: 30, restSec: 60 }, { repeat: 3, sets: 6, target: 50, restSec: 40 }, { repeat: 3, sets: 3, target: 100, restSec: 20 }, { repeat: 3, sets: 1, target: 300, restSec: 0 }] },
      sessions: [{ name: pick({ en: 'Five minutes', it: 'Cinque minuti' }, lang), exercises: [{ exercise: custom.horse.key, sets: 10, target: 30, restSeconds: 60 }] }],
    }, [custom.horse]),
  },
  {
    id: 'grip',
    name: { en: 'Grip strength', it: 'Forza della presa' },
    level: { en: 'Any level', it: 'Ogni livello' },
    rhythm: { en: '3 days a week, after training · 5 weeks', it: '3 giorni a settimana, dopo l’allenamento · 5 settimane' },
    summary: { en: 'Three hangs at 75 % of your longest, with three different grips.', it: 'Tre sospensioni al 75 % della più lunga, con tre prese diverse.' },
    how: [
      { en: 'Rest 3–4 days from hangs before the test week.', it: 'Riposa 3–4 giorni dalle sospensioni prima della settimana di test.' },
      { en: 'Once your grip is strong, normal pulling keeps most of it.', it: 'Una volta forte, la presa si mantiene quasi tutta con le normali trazioni.' },
    ],
    workouts: 3,
    file: (lang) => file({
      name: pick({ en: 'Grip strength', it: 'Forza della presa' }, lang),
      cycle: { pace: 'date', perWeek: 3, weeks: [{ repeat: 4 }, { kind: 'test' }] },
      sessions: [['Dead hang', 'dead-hang'], ['Towel hang', custom.towel.key], ['Fat grip', custom.fat.key]].map(([name, id]) => ({ name, exercises: [percent(id, 75, 3, 120)] })),
    }, [custom.towel, custom.fat]),
  },
  {
    id: 'barbell-calisthenics',
    name: { en: 'Barbell and calisthenics', it: 'Bilanciere e calisthenics' },
    level: { en: 'Intermediate lifter', it: 'Intermedio con i pesi' },
    rhythm: { en: '3 days a week, not in a row · 6-week cycle', it: '3 giorni a settimana, non di fila · ciclo di 6 settimane' },
    summary: { en: 'One barbell lift a day, then push-ups and pull-ups below your max.', it: 'Un’alzata al giorno, poi piegamenti e trazioni sotto il massimale.' },
    how: [
      { en: 'Set each lift’s load to what you can do 10 times.', it: 'Imposta il carico di ogni alzata su quello che sollevi 10 volte.' },
      { en: 'The top set goes from 5 to 10 reps; then add 2.5 kg to the press and 5 kg to squat and deadlift.', it: 'La serie pesante va da 5 a 10 ripetizioni; poi +2,5 kg alla pressa e +5 kg a squat e stacco.' },
      { en: 'Optional: 1–3 lighter sets of 10 at 75 %.', it: 'Facoltativo: 1–3 serie più leggere da 10 al 75 %.' },
    ],
    workouts: 3,
    file: (lang) => {
      const ramp = (exercise: string): ExerciseInput => ({ exercise, sets: 3, restSeconds: 180, perSet: [{ value: 10, loadPct: 50 }, { value: 10, loadPct: 75 }, { value: 5, loadPct: 100 }] });
      return file({
        name: pick({ en: 'Barbell and calisthenics', it: 'Bilanciere e calisthenics' }, lang),
        cycle: { pace: 'date', perWeek: 3, steps: { reps: 1 }, roundLoadKg: 2.5, roundLoadLegsKg: 5, weeks: [{ retest: true }, { repeat: 5 }] },
        sessions: [
          { name: 'Squat', exercises: [ramp(custom.squat.key), percent('push-up', 90, 3, 180), percent('pull-up', 90, 3, 180)] },
          { name: 'Press', exercises: [ramp(custom.press.key), percent('push-up', 70, 5, 120), percent('pull-up', 70, 5, 120)] },
          { name: 'Deadlift', exercises: [ramp(custom.deadlift.key), percent('push-up', 80, 4, 150), percent('pull-up', 80, 4, 150)] },
        ],
      }, [custom.squat, custom.press, custom.deadlift]);
    },
  },
];

export function findGuidedProgram(id: string | string[] | undefined): GuidedProgram | undefined {
  const wanted = Array.isArray(id) ? id[0] : id;
  return guidedPrograms.find((program) => program.id === wanted);
}
