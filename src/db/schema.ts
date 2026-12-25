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
    /** JSON ClusterSetData for cluster sets modeled as a single set (mini-sets + intra-set rest); null for straight sets. */
    cluster: text('cluster'),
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

export const vbtExerciseConfigs = sqliteTable('vbt_exercise_config', {
  id: text('id').primaryKey(),
  exerciseId: text('exercise_id')
    .notNull()
    .unique()
    .references(() => exercises.id, { onDelete: 'cascade' }),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  archetype: text('archetype').notNull(),
  trackingTarget: text('tracking_target').notNull().default('anatomical'),
  preferredTrackedPoint: text('preferred_tracked_point').notNull().default('shoulder_midpoint'),
  startDirection: text('start_direction').notNull().default('concentric_first'),
  minRomRatio: real('min_rom_ratio').notNull().default(0.72),
  minPhaseDurationMs: integer('min_phase_duration_ms').notNull().default(180),
  extensionAngleDeg: real('extension_angle_deg').notNull().default(155),
  flexionAngleDeg: real('flexion_angle_deg').notNull().default(95),
  velocityLossThresholdPct: real('velocity_loss_threshold_pct').notNull().default(20),
  filterMethod: text('filter_method').notNull().default('butterworth'),
  cutoffHz: real('cutoff_hz').notNull().default(6),
  swingThresholdRatio: real('swing_threshold_ratio').notNull().default(0.35),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const vbtCalibrationPresets = sqliteTable('vbt_calibration_preset', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  exerciseId: text('exercise_id').references(() => exercises.id, { onDelete: 'set null' }),
  apparatusId: text('apparatus_id'),
  mode: text('mode').notNull(),
  pixelsPerMeter: real('pixels_per_meter'),
  referenceLengthMm: real('reference_length_mm'),
  p1X: real('p1_x'),
  p1Y: real('p1_y'),
  p2X: real('p2_x'),
  p2Y: real('p2_y'),
  plateDiameterMm: real('plate_diameter_mm'),
  athleteHeightCm: real('athlete_height_cm'),
  cameraTiltDeg: real('camera_tilt_deg'),
  validity: text('validity').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

export const vbtSessions = sqliteTable(
  'vbt_session',
  {
    id: text('id').primaryKey(),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    setId: text('set_id').references(() => trainingSets.id, { onDelete: 'set null' }),
    workoutId: text('workout_id').references(() => workouts.id, { onDelete: 'cascade' }),
    apparatusId: text('apparatus_id'),
    archetype: text('archetype').notNull(),
    trackedPoint: text('tracked_point').notNull(),
    externalLoadKg: real('external_load_kg').notNull().default(0),
    bodyweightKg: real('bodyweight_kg'),
    netLoadKg: real('net_load_kg'),
    calibrationMode: text('calibration_mode').notNull(),
    pixelsPerMeter: real('pixels_per_meter'),
    calibrationValidity: text('calibration_validity').notNull(),
    filterMethod: text('filter_method').notNull(),
    fpsMeasured: real('fps_measured').notNull(),
    isVariableFrameRate: integer('is_variable_frame_rate', { mode: 'boolean' }).notNull().default(false),
    qualityScore: integer('quality_score').notNull(),
    qualityFlagsJson: text('quality_flags_json').notNull().default('[]'),
    strictRepCount: integer('strict_rep_count').notNull().default(0),
    partialRepCount: integer('partial_rep_count').notNull().default(0),
    failedRepCount: integer('failed_rep_count').notNull().default(0),
    uncertainRepCount: integer('uncertain_rep_count').notNull().default(0),
    excludedRepCount: integer('excluded_rep_count').notNull().default(0),
    trimStartMs: integer('trim_start_ms'),
    trimEndMs: integer('trim_end_ms'),
    fastestMeanVelocityMs: real('fastest_mean_velocity_ms'),
    fastestMeanVelocityNorm: real('fastest_mean_velocity_norm'),
    velocityLossPct: real('velocity_loss_pct'),
    videoFileName: text('video_file_name'),
    trackFileName: text('track_file_name').notNull(),
    durationMs: integer('duration_ms').notNull(),
    note: text('note').notNull().default(''),
    recordedAt: integer('recorded_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('vbt_session_exercise_idx').on(table.exerciseId, table.recordedAt),
    index('vbt_session_set_idx').on(table.setId),
  ],
);

export const vbtReps = sqliteTable(
  'vbt_rep',
  {
    id: text('id').primaryKey(),
    vbtSessionId: text('vbt_session_id')
      .notNull()
      .references(() => vbtSessions.id, { onDelete: 'cascade' }),
    repIndex: integer('rep_index').notNull(),
    classification: text('classification').notNull(),
    startMs: integer('start_ms').notNull(),
    concentricStartMs: integer('concentric_start_ms').notNull(),
    concentricEndMs: integer('concentric_end_ms').notNull(),
    eccentricStartMs: integer('eccentric_start_ms').notNull(),
    eccentricEndMs: integer('eccentric_end_ms').notNull(),
    endMs: integer('end_ms').notNull(),
    concentricDurationSec: real('concentric_duration_sec').notNull(),
    eccentricDurationSec: real('eccentric_duration_sec').notNull(),
    isometricPauseSec: real('isometric_pause_sec').notNull().default(0),
    totalDurationSec: real('total_duration_sec').notNull(),
    verticalDisplacementM: real('vertical_displacement_m'),
    romM: real('rom_m'),
    romNormalized: real('rom_normalized').notNull(),
    meanConcentricVelocityMs: real('mean_concentric_velocity_ms'),
    peakConcentricVelocityMs: real('peak_concentric_velocity_ms'),
    meanEccentricVelocityMs: real('mean_eccentric_velocity_ms'),
    meanConcentricVelocityNorm: real('mean_concentric_velocity_norm').notNull(),
    peakConcentricVelocityNorm: real('peak_concentric_velocity_norm').notNull(),
    meanEccentricVelocityNorm: real('mean_eccentric_velocity_norm').notNull(),
    velocityLossPct: real('velocity_loss_pct').notNull().default(0),
    horizontalSwingM: real('horizontal_swing_m'),
    horizontalSwingNorm: real('horizontal_swing_norm').notNull().default(0),
    jointMetricsJson: text('joint_metrics_json').notNull().default('{}'),
    qualityFlagsJson: text('quality_flags_json').notNull().default('[]'),
    manualEdited: integer('manual_edited', { mode: 'boolean' }).notNull().default(false),
    excluded: integer('excluded', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [index('vbt_rep_session_idx').on(table.vbtSessionId, table.repIndex)],
);
