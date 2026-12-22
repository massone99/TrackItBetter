import { forgetRunningRestForTest, runningRests } from '../runningRest';

const mockStore = new Map<string, string>();
jest.mock('../../../shared/settings/preferences', () => ({
  readPreference: (key: string) => mockStore.get(key) ?? null,
  writePreference: (key: string, value: string) => { mockStore.set(key, value); },
}));

const rest = { endsAt: 2000, setId: 's1', startedAt: 1000, total: 90 };
beforeEach(() => { mockStore.clear(); forgetRunningRestForTest(); });

describe('runningRests', () => {
  it('survives a restart of the app', () => {
    runningRests.set('w1', rest);
    forgetRunningRestForTest();
    expect(runningRests.get('w1')).toEqual(rest);
    expect(runningRests.get('w2')).toBeUndefined();
  });

  it('stays gone after it is skipped, also after a restart', () => {
    runningRests.set('w1', rest);
    runningRests.delete('w2');
    expect(runningRests.get('w1')).toEqual(rest);
    runningRests.delete('w1');
    forgetRunningRestForTest();
    expect(runningRests.get('w1')).toBeUndefined();
  });

  it('ignores a damaged value', () => {
    mockStore.set('workout.runningRest', '{"workoutId":"w1","rest":{"endsAt":"soon"}}');
    expect(runningRests.get('w1')).toBeUndefined();
    forgetRunningRestForTest();
    mockStore.set('workout.runningRest', 'not json');
    expect(runningRests.get('w1')).toBeUndefined();
  });
});
