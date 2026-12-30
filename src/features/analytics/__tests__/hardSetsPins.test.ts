import {
  HARD_SET_PINS_MAX,
  isHardSetPinned,
  moveHardSetPin,
  readHardSetPins,
  sanitizeHardSetPins,
  toggleHardSetPin,
  writeHardSetPins,
  type HardSetPin,
} from '../hardSetsPins';

const mockStore = new Map<string, string>();
jest.mock('../../../shared/settings/preferences', () => ({
  readPreference: (key: string) => mockStore.get(key) ?? null,
  writePreference: (key: string, value: string) => { mockStore.set(key, value); },
}));

beforeEach(() => {
  mockStore.clear();
});

describe('hardSetsPins', () => {
  it('reads an empty list when missing or malformed', () => {
    expect(readHardSetPins()).toEqual([]);
    mockStore.set('progress.hardSetsPins', '{not json');
    expect(readHardSetPins()).toEqual([]);
  });

  it('sanitizes invalid entries, deduplicates, and enforces max count', () => {
    const raw = [
      { kind: 'pattern', key: 'vertical-pull' },
      { kind: 'pattern', key: 'vertical-pull' },
      { kind: 'invalid', key: 'foo' },
      { kind: 'tag', key: '  ' },
      { kind: 'exercise', key: 'pull-up' },
    ];
    expect(sanitizeHardSetPins(raw)).toEqual([
      { kind: 'pattern', key: 'vertical-pull' },
      { kind: 'exercise', key: 'pull-up' },
    ]);

    const many = Array.from({ length: HARD_SET_PINS_MAX + 5 }, (_, i) => ({ kind: 'exercise', key: `ex-${i}` }));
    expect(sanitizeHardSetPins(many)).toHaveLength(HARD_SET_PINS_MAX);
  });

  it('persists, toggles, and reorders pins', () => {
    const a: HardSetPin = { kind: 'pattern', key: 'vertical-pull' };
    const b: HardSetPin = { kind: 'tag', key: 'Hip flexion' };
    const c: HardSetPin = { kind: 'exercise', key: 'pull-up' };

    let pins = toggleHardSetPin([], a);
    pins = toggleHardSetPin(pins, b);
    pins = toggleHardSetPin(pins, c);
    writeHardSetPins(pins);
    expect(readHardSetPins()).toEqual([a, b, c]);
    expect(isHardSetPinned(pins, b)).toBe(true);

    const moved = moveHardSetPin(pins, 2, -1);
    expect(moved).toEqual([a, c, b]);

    const removed = toggleHardSetPin(moved, a);
    expect(removed).toEqual([c, b]);
    expect(isHardSetPinned(removed, a)).toBe(false);
  });
});
