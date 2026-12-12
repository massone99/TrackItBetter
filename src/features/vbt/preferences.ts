import { readBooleanPreference, writePreference } from '../../shared/settings/preferences';

export const VBT_FAST_MODE_KEY = 'vbt.fastMode30Fps';

export function readVbtFastMode(): boolean {
  return readBooleanPreference(VBT_FAST_MODE_KEY, false);
}

export function writeVbtFastMode(enabled: boolean): void {
  writePreference(VBT_FAST_MODE_KEY, enabled ? 'true' : 'false');
}
