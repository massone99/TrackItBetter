import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export const exercises = sqliteTable(
  'exercise',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    aliases: text('aliases').notNull().default('[]'),
    metric: text('metric', {
      enum: ['reps', 'time', 'reps_load', 'time_load', 'distance'],
    }).notNull(),
    category: text('category').notNull(),
    /** JSON list of additional categories, e.g. planche is skill and also push. */
    extraCategories: text('extra_categories').notNull().default('[]'),
    movementPattern: text('movement_pattern'),
    movementTag: text('movement_tag'),
    /** JSON list of movement tags; movementTag keeps the first tag for legacy readers. */
    movementTags: text('movement_tags').notNull().default('[]'),
    movementGroup: text('movement_group'),
    /** Mobility work done by your own strength (active) or moved into position by gravity, load or a partner (passive); null when unspecified. */
    mobilityMode: text('mobility_mode', { enum: ['active', 'passive'] }),
    primaryMuscles: text('primary_muscles').notNull().default('[]'),
    secondaryMuscles: text('secondary_muscles').notNull().default('[]'),
    equipment: text('equipment').notNull().default('[]'),
    unilateral: integer('unilateral', { mode: 'boolean' }).notNull().default(false),
    unilateralRestMode: text('unilateral_rest_mode', { enum: ['side', 'pair'] }).notNull().default('pair'),
    chainId: text('chain_id'),
    level: integer('level'),
    leverageFactor: real('leverage_factor'),
    cues: text('cues').notNull().default('[]'),
    demoUrl: text('demo_url'),
    isCustom: integer('is_custom', { mode: 'boolean' }).notNull().default(false),
    favourite: integer('favourite', { mode: 'boolean' }).notNull().default(false),
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    /** JSON list of apparatus ids (see features/equipment) this exercise can be done on; empty for none. */
    apparatusIds: text('apparatus_ids').notNull().default('[]'),
    defaultApparatusId: text('default_apparatus_id'),
    /** When true, comparisons and records only use sessions on the same apparatus. */
    apparatusAffectsDifficulty: integer('apparatus_affects_difficulty', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [index('exercise_category_idx').on(table.category)],
);

export const progressionChains = sqliteTable('progression_chain', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  family: text('family').notNull(),
});

export const levelCriteria = sqliteTable('level_criteria', {
  id: text('id').primaryKey(),
  chainId: text('chain_id')
    .notNull()
    .references(() => progressionChains.id),
  level: integer('level').notNull(),
  target: text('target').notNull(),
  requiredSessions: integer('required_sessions').notNull().default(1),
});

/** One step of a progression chain: the exercise at that place and what to reach before the next one. */
export const chainSteps = sqliteTable(
  'chain_step',
  {
    id: text('id').primaryKey(),
    chainId: text('chain_id').notNull().references(() => progressionChains.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id').notNull().references(() => exercises.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    /** JSON criteria (sets, reps or durationSec), as in level_criteria; null when not set. */
    target: text('target'),
    requiredSessions: integer('required_sessions').notNull().default(1),
    /** Set when the user marks the step as reached by hand. */
    reachedAt: integer('reached_at', { mode: 'timestamp_ms' }),
  },
  (table) => [index('chain_step_chain_idx').on(table.chainId, table.position), index('chain_step_exercise_idx').on(table.exerciseId)],
);

/** A single relation between two exercises: `from` leads to `to` (progression, prerequisite) or sits beside it (variation). */
export const exerciseLinks = sqliteTable(
  'exercise_link',
  {
    id: text('id').primaryKey(),
    fromId: text('from_id').notNull().references(() => exercises.id, { onDelete: 'cascade' }),
    toId: text('to_id').notNull().references(() => exercises.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    target: text('target'),
    requiredSessions: integer('required_sessions').notNull().default(1),
    note: text('note').notNull().default(''),
  },
  (table) => [index('exercise_link_to_idx').on(table.toId)],
);

export const workouts = sqliteTable(
  'workout',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
    endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
    notes: text('notes'),
    groupLayout: text('group_layout'),
    sleep: integer('sleep'),
    energy: integer('energy'),
    soreness: integer('soreness'),
    sessionRpe: integer('session_rpe'),
    bodyweightKg: real('bodyweight_kg'),
  },
  (table) => [index('workout_started_at_idx').on(table.startedAt)],
);

export const exerciseEntries = sqliteTable(
  'exercise_entry',
  {
    id: text('id').primaryKey(),
    workoutId: text('workout_id')
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id),
    order: integer('order').notNull(),
    groupId: text('group_id'),
    groupType: text('group_type'),
    workoutGroupId: text('workout_group_id'),
    unilateralRestMode: text('unilateral_rest_mode', { enum: ['side', 'pair'] }),
    /** Part of the workout (warm-up, main work, mobility); null is the main work. */
    block: text('block', { enum: ['warmup', 'main', 'mobility'] }),
    notes: text('notes'),
    /** Apparatus used for this exercise in this workout; null means the exercise's default. */
    apparatusId: text('apparatus_id'),
    /** Per-exercise form rating from 0.13.0; ratings now live on the sets (see trainingSets.formRating). */
    formRating: integer('form_rating'),
    /** A total to reach in as many sets as it takes (reps, seconds or meters); null for ordinary sets. */
    totalTarget: real('total_target'),
    /** Finished workout this exercise is compared with, chosen by hand; null for the default comparison. */
    compareWorkoutId: text('compare_workout_id'),
  },
  (table) => [index('entry_workout_order_idx').on(table.workoutId, table.order)],
);

export const trainingSets = sqliteTable(
  'training_set',
  {
    id: text('id').primaryKey(),
    entryId: text('entry_id')
      .notNull()
      .references(() => exerciseEntries.id, { onDelete: 'cascade' }),
    index: integer('set_index').notNull(),
    kind: text('kind').notNull().default('working'),
    reps: integer('reps'),
    durationSec: integer('duration_sec'),
    distanceM: real('distance_m'),
    addedLoadKg: real('added_load_kg').notNull().default(0),
    band: text('band'),
    rpe: real('rpe'),
    rir: real('rir'),
    side: text('side').notNull().default('both'),
    pairId: text('pair_id'),
    tempo: text('tempo'),
    restSec: integer('rest_sec'),
    /** RPE the program planned for this set; null without a target. */
    targetRpe: real('target_rpe'),
    /** How clean the form of this set was, 1–5; null when not rated. */
    formRating: integer('form_rating'),
    /** Range of motion of this set, 1–5 in half steps; null when not rated. */
    romRating: real('rom_rating'),
    note: text('note'),
    /** JSON list of { bandId, tension } for resistance bands that helped this set; null when none. */
    bands: text('bands'),
    /** Assistance of those bands in kg when the set was logged; null without bands or when a band's kg are unknown. */
    assistKg: real('assist_kg'),
    completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
  },
  (table) => [index('set_entry_index_idx').on(table.entryId, table.index)],
);

export const bodyMeasurements = sqliteTable(
  'body_measurement',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    value: real('value').notNull(),
    unit: text('unit').notNull(),
    measuredAt: integer('measured_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('measurement_date_idx').on(table.measuredAt)],
);

export const progressPhotos = sqliteTable(
  'progress_photo',
  {
    id: text('id').primaryKey(),
    fileName: text('file_name').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    note: text('note').notNull().default(''),
    takenAt: integer('taken_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('progress_photo_taken_at_idx').on(table.takenAt)],
);

export const formCheckVideos = sqliteTable(
  'form_check_video',
  {
    id: text('id').primaryKey(),
    fileName: text('file_name').notNull().unique(),
    workoutId: text('workout_id').notNull().references(() => workouts.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id').notNull().references(() => exercises.id),
    setId: text('set_id').notNull().references(() => trainingSets.id, { onDelete: 'cascade' }),
    durationMs: integer('duration_ms').notNull(),
    fileSize: integer('file_size'),
    recordedAt: integer('recorded_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('form_check_video_exercise_recorded_idx').on(table.exerciseId, table.recordedAt)],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export type Exercise = typeof exercises.$inferSelect;
export type NewExercise = typeof exercises.$inferInsert;

export const exerciseImages = sqliteTable(
  'exercise_image',
  {
    id: text('id').primaryKey(),
    exerciseId: text('exercise_id').notNull().references(() => exercises.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    /** Fingerprint of an imported picture's data; null for pictures taken or picked on the device. */
    sourceKey: text('source_key'),
  },
  (table) => [index('exercise_image_exercise_idx').on(table.exerciseId, table.position)],
);

export const poseCaptures = sqliteTable(
  'pose_capture',
  {
    id: text('id').primaryKey(),
    positionId: text('position_id').notNull(),
    side: text('side'),
    value: real('value').notNull(),
    level: integer('level').notNull(),
    /** JSON array of 17 {x, y, score} keypoints in image pixels. */
    keypoints: text('keypoints').notNull(),
    fileName: text('file_name').notNull().unique(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    mediaKind: text('media_kind').notNull(),
    note: text('note').notNull().default(''),
    capturedAt: integer('captured_at', { mode: 'timestamp_ms' }).notNull(),
    /** The exercise (and logged set) the analysis belongs to, if any. */
    exerciseId: text('exercise_id').references(() => exercises.id, { onDelete: 'set null' }),
    setId: text('set_id').references(() => trainingSets.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('pose_capture_position_idx').on(table.positionId, table.capturedAt),
    index('pose_capture_exercise_idx').on(table.exerciseId),
    index('pose_capture_set_idx').on(table.setId),
  ],
);

export const physicalStatusLogs = sqliteTable(
  'physical_status',
  {
    id: text('id').primaryKey(),
    dateKey: text('date_key').notNull().unique(),
    recordedAt: integer('recorded_at', { mode: 'timestamp_ms' }).notNull(),
    sleepHours: real('sleep_hours'),
    sleepQuality: integer('sleep_quality'),
    energy: integer('energy'),
    stress: integer('stress'),
    soreness: integer('soreness'),
    restingHr: real('resting_hr'),
    hrvMs: real('hrv_ms'),
    perfValue: real('perf_value'),
    regionalSoreness: text('regional_soreness').notNull().default('{}'),
    note: text('note'),
  },
  (table) => [index('physical_status_recorded_at_idx').on(table.recordedAt)],
);
