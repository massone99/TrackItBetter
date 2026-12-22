import { setRmTable, type RmTable } from "../../domain/rmTable";
import { parseHardRpe } from "../../domain/hardSets";
import { Platform } from "react-native";
import Storage from "expo-sqlite/kv-store";

// Synchronous SQLite storage is unavailable at startup on web, so the browser's localStorage is used there.
const webStorage = Platform.OS === "web" && typeof localStorage !== "undefined" ? localStorage : null;

/** Small synchronous key-value preferences (theme, language) that must be known before first render. */
export function readPreference(key: string): string | null {
  try {
    return webStorage ? webStorage.getItem(key) : Storage.getItemSync(key);
  } catch {
    return null;
  }
}

export function writePreference(key: string, value: string): void {
  try {
    if (webStorage) webStorage.setItem(key, value);
    else Storage.setItemSync(key, value);
  } catch {
    // Preferences are a convenience; the app keeps working with defaults.
  }
}

export function readBooleanPreference(key: string, fallback: boolean): boolean {
  const value = readPreference(key);
  return value === null ? fallback : value === "true";
}

export const SET_RATINGS_KEY = "set.ratings";

/** Asks for RPE right after a set is completed (on by default). */
export const RPE_PROMPT_KEY = "workout.rpePrompt";

/** RPE from which a set counts as hard: one value for the workout, the Log, Progress and the statistics. */
export const HARD_RPE_KEY = "training.hardRpe";

export function readHardRpe(): number {
  return parseHardRpe(readPreference(HARD_RPE_KEY));
}

export function writeHardRpe(value: number): void {
  writePreference(HARD_RPE_KEY, String(value));
}

/** What an exercise is compared with by default: its latest time in the same session (same workout name, e.g. a program day), or its latest time anywhere. */
export const COMPARE_MODE_KEY = "workout.compareMode";
export type CompareMode = "session" | "any";

export function readCompareMode(): CompareMode {
  return readPreference(COMPARE_MODE_KEY) === "any" ? "any" : "session";
}

export const ANIMATION_PREFERENCE_KEY = "ui.animationSpeed";
export type AnimationSpeed = "normal" | "fast" | "off";

export function readAnimationPreference(): AnimationSpeed {
  const value = readPreference(ANIMATION_PREFERENCE_KEY);
  return value === "fast" || value === "off" ? value : "normal";
}

export const PROGRAMS_SORT_KEY = "programs.sort";
export const LIST_COMPRESSED_KEY = "lists.compressed";
export const PROGRAMS_BAREBONE_KEY = LIST_COMPRESSED_KEY;
export const PROGRAM_WORKOUTS_BAREBONE_KEY = LIST_COMPRESSED_KEY;
export const PROGRAM_BUILDER_BAREBONE_KEY = LIST_COMPRESSED_KEY;
export const LOG_BAREBONE_KEY = LIST_COMPRESSED_KEY;
export const USAGE_TRACKING_KEY = "usage.tracking";
export const USAGE_EVENTS_KEY = "usage.events";
export const USAGE_ROLLUP_KEY = "usage.rollup";

const RM_TABLE_KEY = "training.rmTable";

export function initializeRmTable() {
  setRmTable(readPreference(RM_TABLE_KEY) === "B" ? "B" : "A");
}

export function saveRmTable(table: RmTable) {
  setRmTable(table);
  writePreference(RM_TABLE_KEY, table);
}
