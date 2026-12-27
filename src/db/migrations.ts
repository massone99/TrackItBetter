import type { SQLiteDatabase } from 'expo-sqlite';

const initialSchema = `
CREATE TABLE IF NOT EXISTS exercise (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  metric TEXT NOT NULL CHECK (metric IN ('reps', 'time', 'reps_load', 'time_load', 'distance')),
  category TEXT NOT NULL,
  movement_pattern TEXT,
  primary_muscles TEXT NOT NULL DEFAULT '[]',
  secondary_muscles TEXT NOT NULL DEFAULT '[]',
  equipment TEXT NOT NULL DEFAULT '[]',
  unilateral INTEGER NOT NULL DEFAULT 0,
  chain_id TEXT,
  level INTEGER,
  leverage_factor REAL,
  cues TEXT NOT NULL DEFAULT '[]',
  demo_url TEXT,
  is_custom INTEGER NOT NULL DEFAULT 0,
  favourite INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS exercise_category_idx ON exercise(category);
CREATE TABLE IF NOT EXISTS progression_chain (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  family TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS level_criteria (
  id TEXT PRIMARY KEY NOT NULL,
  chain_id TEXT NOT NULL REFERENCES progression_chain(id),
  level INTEGER NOT NULL,
  target TEXT NOT NULL,
  required_sessions INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS workout (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  notes TEXT,
  sleep INTEGER,
  energy INTEGER,
  soreness INTEGER,
  session_rpe INTEGER,
  bodyweight_kg REAL
);
CREATE INDEX IF NOT EXISTS workout_started_at_idx ON workout(started_at);
CREATE TABLE IF NOT EXISTS exercise_entry (
  id TEXT PRIMARY KEY NOT NULL,
  workout_id TEXT NOT NULL REFERENCES workout(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercise(id),
  "order" INTEGER NOT NULL,
  group_id TEXT,
  group_type TEXT,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS entry_workout_order_idx ON exercise_entry(workout_id, "order");
CREATE TABLE IF NOT EXISTS training_set (
  id TEXT PRIMARY KEY NOT NULL,
  entry_id TEXT NOT NULL REFERENCES exercise_entry(id) ON DELETE CASCADE,
  set_index INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'working',
  reps INTEGER,
  duration_sec INTEGER,
  distance_m REAL,
  added_load_kg REAL NOT NULL DEFAULT 0,
  band TEXT,
  rpe REAL,
  rir REAL,
  side TEXT NOT NULL DEFAULT 'both',
  tempo TEXT,
  rest_sec INTEGER,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS set_entry_index_idx ON training_set(entry_id, set_index);
CREATE TABLE IF NOT EXISTS body_measurement (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  value REAL NOT NULL,
  unit TEXT NOT NULL,
  measured_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS measurement_date_idx ON body_measurement(measured_at);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
PRAGMA user_version = 1;
`;

const progressPhotosSchema = `
CREATE TABLE IF NOT EXISTS progress_photo (
  id TEXT PRIMARY KEY NOT NULL,
  file_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  taken_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS progress_photo_taken_at_idx ON progress_photo(taken_at);
PRAGMA user_version = 2;
`;

const formCheckVideosSchema = `
CREATE TABLE IF NOT EXISTS form_check_video (
  id TEXT PRIMARY KEY NOT NULL,
  file_name TEXT NOT NULL UNIQUE,
  workout_id TEXT NOT NULL REFERENCES workout(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercise(id),
  set_id TEXT NOT NULL REFERENCES training_set(id) ON DELETE CASCADE,
  duration_ms INTEGER NOT NULL,
  file_size INTEGER,
  recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS form_check_video_exercise_recorded_idx ON form_check_video(exercise_id, recorded_at);
PRAGMA user_version = 3;
`;

const setNotesSchema = `
ALTER TABLE training_set ADD COLUMN note TEXT;
PRAGMA user_version = 4;
`;

// Skill holds that are also a push or a pull start with that extra category.
const extraCategoriesSchema = `
ALTER TABLE exercise ADD COLUMN extra_categories TEXT NOT NULL DEFAULT '[]';
UPDATE exercise SET extra_categories = '["push"]' WHERE category = 'skill' AND movement_pattern IN ('horizontal-push', 'vertical-push');
UPDATE exercise SET extra_categories = '["pull"]' WHERE category = 'skill' AND movement_pattern IN ('horizontal-pull', 'vertical-pull');
PRAGMA user_version = 7;
`;

// Catalog holds named after a position (handstand, support hold, back lever) count as the push or
// pull they train. Rows already classified or edited by the user are left alone.
const holdGroupsSchema = `
UPDATE exercise SET movement_group = 'vertical-push', extra_categories = '["push"]'
  WHERE is_custom = 0 AND category = 'skill' AND movement_group IS NULL AND extra_categories = '[]'
    AND movement_pattern IN ('inversion', 'support-hold');
UPDATE exercise SET movement_group = 'horizontal-pull', extra_categories = '["pull"]'
  WHERE is_custom = 0 AND category = 'skill' AND movement_group IS NULL AND extra_categories = '[]'
    AND movement_pattern = 'shoulder-extension';
PRAGMA user_version = 8;
`;

// Core became a movement group: catalog core exercises without a group get it (same list as `seededMovementGroup`).
// The user's own exercises and any group already chosen are left alone.
const coreGroupSchema = `
UPDATE exercise SET movement_group = 'core'
  WHERE is_custom = 0 AND movement_group IS NULL AND category = 'core'
    AND (movement_pattern IN ('trunk-flexion', 'anti-extension') OR id IN ('side-plank', 'reverse-plank', 'l-sit-floor'));
PRAGMA user_version = 29;
`;

const poseCapturesSchema = `
CREATE TABLE IF NOT EXISTS pose_capture (
  id TEXT PRIMARY KEY NOT NULL,
  position_id TEXT NOT NULL,
  side TEXT,
  value REAL NOT NULL,
  level INTEGER NOT NULL,
  keypoints TEXT NOT NULL,
  file_name TEXT NOT NULL UNIQUE,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  media_kind TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  captured_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pose_capture_position_idx ON pose_capture(position_id, captured_at);
PRAGMA user_version = 5;
`;

const movementClassificationSchema = `
ALTER TABLE exercise ADD COLUMN movement_tag TEXT;
ALTER TABLE exercise ADD COLUMN movement_group TEXT;
UPDATE exercise SET movement_group = CASE
  WHEN movement_pattern IN ('horizontal-push', 'vertical-push', 'horizontal-pull', 'vertical-pull', 'squat') THEN movement_pattern
  WHEN movement_pattern = 'single-leg-squat' THEN 'squat'
  WHEN id IN ('glute-bridge', 'single-leg-glute-bridge', 'glute-bridge-progression') THEN 'hinge'
  ELSE NULL
END;
PRAGMA user_version = 6;
`;

const multipleMovementTagsSchema = `
ALTER TABLE exercise ADD COLUMN movement_tags TEXT NOT NULL DEFAULT '[]';
UPDATE exercise SET movement_tags = json_array(trim(movement_tag))
  WHERE movement_tag IS NOT NULL AND trim(movement_tag) <> '';
PRAGMA user_version = 9;
`;

const mobilityModeSchema = `
ALTER TABLE exercise ADD COLUMN mobility_mode TEXT CHECK (mobility_mode IN ('active', 'passive'));
PRAGMA user_version = 11;
`;

const workoutBlocksSchema = `
ALTER TABLE exercise_entry ADD COLUMN block TEXT CHECK (block IN ('warmup', 'main', 'mobility'));
PRAGMA user_version = 12;
`;

/** Lookups by exercise (history, last time) and by finished state (every analytics query). */
const lookupIndexesSchema = `
CREATE INDEX IF NOT EXISTS entry_exercise_idx ON exercise_entry(exercise_id);
CREATE INDEX IF NOT EXISTS workout_ended_started_idx ON workout(ended_at, started_at);
PRAGMA user_version = 13;
`;

/** Planned RPE per set (from programs) and a 1–5 form rating per exercise of a workout. */
const targetsAndFormSchema = `
ALTER TABLE training_set ADD COLUMN target_rpe REAL;
ALTER TABLE exercise_entry ADD COLUMN form_rating INTEGER CHECK (form_rating BETWEEN 1 AND 5);
PRAGMA user_version = 14;
`;

/** Form is rated set by set; ratings given per exercise in 0.13.0 move onto its completed working sets. */
const setFormSchema = `
ALTER TABLE training_set ADD COLUMN form_rating INTEGER CHECK (form_rating BETWEEN 1 AND 5);
UPDATE training_set SET form_rating = (SELECT form_rating FROM exercise_entry WHERE exercise_entry.id = training_set.entry_id)
  WHERE form_rating IS NULL AND kind = 'working' AND completed_at IS NOT NULL;
PRAGMA user_version = 15;
`;

/** A pose analysis can belong to an exercise and to one of its logged sets. */
const poseLinkSchema = `
ALTER TABLE pose_capture ADD COLUMN exercise_id TEXT REFERENCES exercise(id) ON DELETE SET NULL;
ALTER TABLE pose_capture ADD COLUMN set_id TEXT REFERENCES training_set(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS pose_capture_exercise_idx ON pose_capture(exercise_id);
CREATE INDEX IF NOT EXISTS pose_capture_set_idx ON pose_capture(set_id);
PRAGMA user_version = 16;
`;

/**
 * Apparatus (bar, rings…) per exercise and per workout exercise, and resistance bands per set
 * (JSON list of band and tension, with the assistance in kg worked out when it was logged).
 * The old free-text band moves into the set note.
 */
const equipmentSchema = `
ALTER TABLE exercise ADD COLUMN apparatus_ids TEXT NOT NULL DEFAULT '[]';
ALTER TABLE exercise ADD COLUMN default_apparatus_id TEXT;
ALTER TABLE exercise ADD COLUMN apparatus_affects_difficulty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exercise_entry ADD COLUMN apparatus_id TEXT;
ALTER TABLE training_set ADD COLUMN bands TEXT;
ALTER TABLE training_set ADD COLUMN assist_kg REAL;
UPDATE training_set SET note = CASE WHEN note IS NULL OR trim(note) = '' THEN band ELSE note || ' · ' || band END, band = NULL
  WHERE band IS NOT NULL AND trim(band) <> '';
PRAGMA user_version = 17;
`;

/** A total goal per exercise in a workout (reps, seconds or meters), reached in as many sets as it takes. */
export const totalGoalSchema = `
ALTER TABLE exercise_entry ADD COLUMN total_target REAL;
PRAGMA user_version = 18;
`;

/** Range of motion of a set, rated like its form: 1 to 5 in half steps. */
export const romSchema = `
ALTER TABLE training_set ADD COLUMN rom_rating REAL CHECK (rom_rating BETWEEN 1 AND 5);
PRAGMA user_version = 19;
`;

/** The finished workout an exercise is compared with, when chosen by hand (null: the default comparison). */
export const compareSchema = `
ALTER TABLE exercise_entry ADD COLUMN compare_workout_id TEXT;
PRAGMA user_version = 20;
`;

/** Pictures of how an exercise looks, shown on its page; they go with the exercise when it is deleted. */
export const exerciseImageSchema = `
CREATE TABLE IF NOT EXISTS exercise_image (
  id TEXT PRIMARY KEY NOT NULL,
  exercise_id TEXT NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS exercise_image_exercise_idx ON exercise_image(exercise_id, position);
PRAGMA user_version = 21;
`;

/** Where an imported picture came from, so importing the same file again skips it. */
export const exerciseImageSourceSchema = `
ALTER TABLE exercise_image ADD COLUMN source_key TEXT;
PRAGMA user_version = 22;
`;

/**
 * Fills the steps of every chain that has none from the old one-chain-per-exercise columns
 * (exercise.chain_id + level, level_criteria): the catalog chains, an old backup.
 */
export const chainStepBackfill = `
INSERT OR IGNORE INTO chain_step (id, chain_id, exercise_id, position, target, required_sessions)
SELECT e.chain_id || ':' || e.id, e.chain_id, e.id, e.level, lc.target, COALESCE(lc.required_sessions, 1)
FROM exercise e
JOIN progression_chain c ON c.id = e.chain_id
LEFT JOIN level_criteria lc ON lc.chain_id = e.chain_id AND lc.level = e.level
WHERE e.level IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM chain_step s WHERE s.chain_id = e.chain_id);
`;

/**
 * Progressions as a graph: a chain is an ordered list of steps the user makes or imports (an exercise
 * can be in several), and single relations link two exercises (progression, prerequisite, variation).
 */
export const progressionGraphSchema = `
CREATE TABLE IF NOT EXISTS chain_step (
  id TEXT PRIMARY KEY NOT NULL,
  chain_id TEXT NOT NULL REFERENCES progression_chain(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  target TEXT,
  required_sessions INTEGER NOT NULL DEFAULT 1,
  reached_at INTEGER,
  UNIQUE (chain_id, exercise_id)
);
CREATE INDEX IF NOT EXISTS chain_step_chain_idx ON chain_step(chain_id, position);
CREATE INDEX IF NOT EXISTS chain_step_exercise_idx ON chain_step(exercise_id);
CREATE TABLE IF NOT EXISTS exercise_link (
  id TEXT PRIMARY KEY NOT NULL,
  from_id TEXT NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('progression', 'prerequisite', 'variation')),
  target TEXT,
  required_sessions INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  UNIQUE (from_id, to_id, kind)
);
CREATE INDEX IF NOT EXISTS exercise_link_to_idx ON exercise_link(to_id);
${chainStepBackfill}
PRAGMA user_version = 23;
`;

/** Applies numbered, local-first SQLite schema migrations once per database. */
export async function migrateDatabase(database: SQLiteDatabase): Promise<void> {
  await database.execAsync('PRAGMA foreign_keys = ON;');
  const { user_version: version } = await database.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version',
  ) ?? { user_version: 0 };

  if (version < 1) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(initialSchema);
    });
  }

  if (version < 2) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(progressPhotosSchema);
    });
  }

  if (version < 3) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(formCheckVideosSchema);
    });
  }

  if (version < 4) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(setNotesSchema);
    });
  }

  if (version < 5) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(poseCapturesSchema);
    });
  }

  if (version < 6) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(movementClassificationSchema);
    });
  }

  if (version < 7) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(extraCategoriesSchema);
    });
  }

  if (version < 8) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(holdGroupsSchema);
    });
  }

  if (version < 9) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(multipleMovementTagsSchema);
    });
  }
  if (version < 10) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(`
        ALTER TABLE exercise ADD COLUMN unilateral_rest_mode TEXT NOT NULL DEFAULT 'pair' CHECK (unilateral_rest_mode IN ('side', 'pair'));
        ALTER TABLE exercise_entry ADD COLUMN unilateral_rest_mode TEXT CHECK (unilateral_rest_mode IN ('side', 'pair'));
        ALTER TABLE training_set ADD COLUMN pair_id TEXT;
        CREATE UNIQUE INDEX set_pair_side_idx ON training_set(pair_id, side) WHERE pair_id IS NOT NULL;
        CREATE TRIGGER set_pair_insert BEFORE INSERT ON training_set WHEN NEW.pair_id IS NOT NULL BEGIN
          SELECT RAISE(ABORT, 'Invalid unilateral pair') WHERE NEW.side NOT IN ('left', 'right') OR EXISTS (
            SELECT 1 FROM training_set WHERE pair_id = NEW.pair_id AND (entry_id <> NEW.entry_id OR kind <> NEW.kind)
          );
        END;
        PRAGMA user_version = 10;
      `);
    });
  }

  if (version < 11) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(mobilityModeSchema);
    });
  }

  if (version < 12) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(workoutBlocksSchema);
    });
  }

  if (version < 13) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(lookupIndexesSchema);
    });
  }

  if (version < 14) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(targetsAndFormSchema);
    });
  }

  if (version < 15) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(setFormSchema);
    });
  }

  if (version < 16) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(poseLinkSchema);
    });
  }

  if (version < 17) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(equipmentSchema);
    });
  }

  if (version < 18) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(totalGoalSchema);
    });
  }

  if (version < 19) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(romSchema);
    });
  }

  if (version < 20) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(compareSchema);
    });
  }

  if (version < 21) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(exerciseImageSchema);
    });
  }

  if (version < 22) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(exerciseImageSourceSchema);
    });
  }

  if (version < 23) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(progressionGraphSchema);
    });
  }

  if (version < 24) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(`
        ALTER TABLE workout ADD COLUMN group_layout TEXT;
        ALTER TABLE exercise_entry ADD COLUMN workout_group_id TEXT;
        PRAGMA user_version = 24;
      `);
    });
  }

  if (version < 25) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(physicalStatusSchema);
    });
  }

  if (version < 26) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(vbtSchema);
    });
  }

  if (version < 27) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(clusterSetSchema);
    });
  }

  if (version < 28) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(vbtTrimExcludeSchema);
    });
  }

  if (version < 29) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(coreGroupSchema);
    });
  }
}

/** VBT sequence trim bounds and per-rep false-positive exclusion (schema v28). */
export const vbtTrimExcludeSchema = `
ALTER TABLE vbt_session ADD COLUMN excluded_rep_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vbt_session ADD COLUMN trim_start_ms INTEGER;
ALTER TABLE vbt_session ADD COLUMN trim_end_ms INTEGER;
ALTER TABLE vbt_rep ADD COLUMN excluded INTEGER NOT NULL DEFAULT 0;
PRAGMA user_version = 28;
`;

/** Cluster set structure (mini-sets + intra-set rest) stored on a single training_set row. */
export const clusterSetSchema = `
ALTER TABLE training_set ADD COLUMN cluster TEXT;
PRAGMA user_version = 27;
`;

export const vbtSchema = `
CREATE TABLE IF NOT EXISTS vbt_exercise_config (
  id TEXT PRIMARY KEY NOT NULL,
  exercise_id TEXT NOT NULL UNIQUE REFERENCES exercise(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  archetype TEXT NOT NULL,
  tracking_target TEXT NOT NULL DEFAULT 'anatomical',
  preferred_tracked_point TEXT NOT NULL DEFAULT 'shoulder_midpoint',
  start_direction TEXT NOT NULL DEFAULT 'concentric_first',
  min_rom_ratio REAL NOT NULL DEFAULT 0.72,
  min_phase_duration_ms INTEGER NOT NULL DEFAULT 180,
  extension_angle_deg REAL NOT NULL DEFAULT 155,
  flexion_angle_deg REAL NOT NULL DEFAULT 95,
  velocity_loss_threshold_pct REAL NOT NULL DEFAULT 20,
  filter_method TEXT NOT NULL DEFAULT 'butterworth',
  cutoff_hz REAL NOT NULL DEFAULT 6,
  swing_threshold_ratio REAL NOT NULL DEFAULT 0.35,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS vbt_calibration_preset (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  exercise_id TEXT REFERENCES exercise(id) ON DELETE SET NULL,
  apparatus_id TEXT,
  mode TEXT NOT NULL,
  pixels_per_meter REAL,
  reference_length_mm REAL,
  p1_x REAL,
  p1_y REAL,
  p2_x REAL,
  p2_y REAL,
  plate_diameter_mm REAL,
  athlete_height_cm REAL,
  camera_tilt_deg REAL,
  validity TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS vbt_session (
  id TEXT PRIMARY KEY NOT NULL,
  exercise_id TEXT NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
  set_id TEXT REFERENCES training_set(id) ON DELETE SET NULL,
  workout_id TEXT REFERENCES workout(id) ON DELETE CASCADE,
  apparatus_id TEXT,
  archetype TEXT NOT NULL,
  tracked_point TEXT NOT NULL,
  external_load_kg REAL NOT NULL DEFAULT 0,
  bodyweight_kg REAL,
  net_load_kg REAL,
  calibration_mode TEXT NOT NULL,
  pixels_per_meter REAL,
  calibration_validity TEXT NOT NULL,
  filter_method TEXT NOT NULL,
  fps_measured REAL NOT NULL,
  is_variable_frame_rate INTEGER NOT NULL DEFAULT 0,
  quality_score INTEGER NOT NULL,
  quality_flags_json TEXT NOT NULL DEFAULT '[]',
  strict_rep_count INTEGER NOT NULL DEFAULT 0,
  partial_rep_count INTEGER NOT NULL DEFAULT 0,
  failed_rep_count INTEGER NOT NULL DEFAULT 0,
  uncertain_rep_count INTEGER NOT NULL DEFAULT 0,
  fastest_mean_velocity_ms REAL,
  fastest_mean_velocity_norm REAL,
  velocity_loss_pct REAL,
  video_file_name TEXT,
  track_file_name TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS vbt_session_exercise_idx ON vbt_session(exercise_id, recorded_at);
CREATE INDEX IF NOT EXISTS vbt_session_set_idx ON vbt_session(set_id);
CREATE TABLE IF NOT EXISTS vbt_rep (
  id TEXT PRIMARY KEY NOT NULL,
  vbt_session_id TEXT NOT NULL REFERENCES vbt_session(id) ON DELETE CASCADE,
  rep_index INTEGER NOT NULL,
  classification TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  concentric_start_ms INTEGER NOT NULL,
  concentric_end_ms INTEGER NOT NULL,
  eccentric_start_ms INTEGER NOT NULL,
  eccentric_end_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  concentric_duration_sec REAL NOT NULL,
  eccentric_duration_sec REAL NOT NULL,
  isometric_pause_sec REAL NOT NULL DEFAULT 0,
  total_duration_sec REAL NOT NULL,
  vertical_displacement_m REAL,
  rom_m REAL,
  rom_normalized REAL NOT NULL,
  mean_concentric_velocity_ms REAL,
  peak_concentric_velocity_ms REAL,
  mean_eccentric_velocity_ms REAL,
  mean_concentric_velocity_norm REAL NOT NULL,
  peak_concentric_velocity_norm REAL NOT NULL,
  mean_eccentric_velocity_norm REAL NOT NULL,
  velocity_loss_pct REAL NOT NULL DEFAULT 0,
  horizontal_swing_m REAL,
  horizontal_swing_norm REAL NOT NULL DEFAULT 0,
  joint_metrics_json TEXT NOT NULL DEFAULT '{}',
  quality_flags_json TEXT NOT NULL DEFAULT '[]',
  manual_edited INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS vbt_rep_session_idx ON vbt_rep(vbt_session_id, rep_index);
PRAGMA user_version = 26;
`;

export const physicalStatusSchema = `
CREATE TABLE IF NOT EXISTS physical_status (
  id TEXT PRIMARY KEY NOT NULL,
  date_key TEXT NOT NULL UNIQUE,
  recorded_at INTEGER NOT NULL,
  sleep_hours REAL,
  sleep_quality INTEGER,
  energy INTEGER,
  stress INTEGER,
  soreness INTEGER,
  resting_hr REAL,
  hrv_ms REAL,
  perf_value REAL,
  regional_soreness TEXT NOT NULL DEFAULT '{}',
  note TEXT
);
CREATE INDEX IF NOT EXISTS physical_status_recorded_at_idx ON physical_status(recorded_at);
PRAGMA user_version = 25;
`;
