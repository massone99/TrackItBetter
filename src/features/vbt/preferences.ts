import {
  DEFAULT_VBT_GESTURE_CONFIG,
  sanitizeVbtGestureConfig,
  type VbtHandGestureConfig,
} from '../../domain/vbt/handGestures';
import { readBooleanPreference, readPreference, writePreference } from '../../shared/settings/preferences';

export const VBT_FAST_MODE_KEY = 'vbt.fastMode30Fps';
export const VBT_HAND_GESTURES_KEY = 'vbt.handGestures';

export function readVbtFastMode(): boolean {
  return readBooleanPreference(VBT_FAST_MODE_KEY, false);
}

export function writeVbtFastMode(enabled: boolean): void {
  writePreference(VBT_FAST_MODE_KEY, enabled ? 'true' : 'false');
}

export function readVbtGestureConfig(): VbtHandGestureConfig {
  const raw = readPreference(VBT_HAND_GESTURES_KEY);
  if (!raw) return { ...DEFAULT_VBT_GESTURE_CONFIG };
  try {
    return sanitizeVbtGestureConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_VBT_GESTURE_CONFIG };
  }
}

export function writeVbtGestureConfig(config: VbtHandGestureConfig): void {
  const clean = sanitizeVbtGestureConfig(config);
  writePreference(VBT_HAND_GESTURES_KEY, JSON.stringify(clean));
}
