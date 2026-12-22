import { readLiveCamera, writeLiveCamera } from '../preferences';

const mockStore = new Map<string, string>();
jest.mock('../../../shared/settings/preferences', () => ({
  readPreference: (key: string) => mockStore.get(key) ?? null,
  readBooleanPreference: () => false,
  writePreference: (key: string, value: string) => { mockStore.set(key, value); },
}));

it('remembers the camera of Live VBT, the rear one at first', () => {
  expect(readLiveCamera()).toBe('rear');
  writeLiveCamera('front');
  expect(readLiveCamera()).toBe('front');
  mockStore.set('vbt.liveCamera', 'sideways');
  expect(readLiveCamera()).toBe('rear');
});
