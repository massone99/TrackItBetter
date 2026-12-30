import { readPreference, writePreference } from '../../shared/settings/preferences';

export type HardSetPinKind = 'pattern' | 'tag' | 'exercise';

export interface HardSetPin {
  kind: HardSetPinKind;
  key: string;
}

const KEY = 'progress.hardSetsPins';
export const HARD_SET_PINS_MAX = 16;

function isValidKind(value: unknown): value is HardSetPinKind {
  return value === 'pattern' || value === 'tag' || value === 'exercise';
}

export function pinId(pin: HardSetPin): string {
  return `${pin.kind}:${pin.key}`;
}

export function sanitizeHardSetPins(raw: unknown): HardSetPin[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: HardSetPin[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { kind, key } = item as { kind?: unknown; key?: unknown };
    if (!isValidKind(kind) || typeof key !== 'string') continue;
    const trimmed = key.trim();
    if (!trimmed) continue;
    const pin: HardSetPin = { kind, key: trimmed };
    const id = pinId(pin);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(pin);
    if (result.length >= HARD_SET_PINS_MAX) break;
  }
  return result;
}

export function readHardSetPins(): HardSetPin[] {
  try {
    const parsed: unknown = JSON.parse(readPreference(KEY) ?? '[]');
    return sanitizeHardSetPins(parsed);
  } catch {
    return [];
  }
}

export function writeHardSetPins(pins: readonly HardSetPin[]): void {
  writePreference(KEY, JSON.stringify(sanitizeHardSetPins(pins)));
}

export function isHardSetPinned(pins: readonly HardSetPin[], target: HardSetPin): boolean {
  const id = pinId(target);
  return pins.some((pin) => pinId(pin) === id);
}

export function toggleHardSetPin(pins: readonly HardSetPin[], target: HardSetPin): HardSetPin[] {
  const id = pinId(target);
  if (pins.some((pin) => pinId(pin) === id)) {
    return pins.filter((pin) => pinId(pin) !== id);
  }
  return sanitizeHardSetPins([...pins, target]);
}

export function moveHardSetPin(pins: readonly HardSetPin[], index: number, delta: -1 | 1): HardSetPin[] {
  const nextIndex = index + delta;
  if (index < 0 || index >= pins.length || nextIndex < 0 || nextIndex >= pins.length) return [...pins];
  const copy = [...pins];
  const [moved] = copy.splice(index, 1);
  copy.splice(nextIndex, 0, moved);
  return copy;
}
