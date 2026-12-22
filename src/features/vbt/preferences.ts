import {
  DEFAULT_VBT_GESTURE_CONFIG,
  sanitizeVbtGestureConfig,
  type VbtHandGestureConfig,
} from '../../domain/vbt/handGestures';
import { readBooleanPreference, readPreference, writePreference } from '../../shared/settings/preferences';

export const VBT_FAST_MODE_KEY = 'vbt.fastMode30Fps';
export const VBT_HAND_GESTURES_KEY = 'vbt.handGestures';
export const VBT_LIVE_CAMERA_KEY = 'vbt.liveCamera';

export type LiveCamera = 'rear' | 'front';

/** The camera last used in Live VBT: whoever films themselves in front of the screen picks it once. */
export function readLiveCamera(): LiveCamera {
  return readPreference(VBT_LIVE_CAMERA_KEY) === 'front' ? 'front' : 'rear';
}

export function writeLiveCamera(camera: LiveCamera): void {
  writePreference(VBT_LIVE_CAMERA_KEY, camera);
}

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
