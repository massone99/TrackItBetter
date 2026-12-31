import { act, renderHook } from '@testing-library/react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useHoldTimer } from '../useHoldTimer';

jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn(async () => undefined) }));
jest.mock('../../../shared/audio/beeps', () => ({ playBeep: jest.fn() }));
jest.mock('../../../shared/settings/preferences', () => ({ readPreference: jest.fn(() => null), writePreference: jest.fn() }));

describe('useHoldTimer keeps the screen on', () => {
  beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); });
  afterEach(() => jest.useRealTimers());

  it('from the countdown until the hold is stopped', async () => {
    const { result } = await renderHook(() => useHoldTimer(jest.fn()));
    expect(activateKeepAwakeAsync).not.toHaveBeenCalled();
    await act(async () => { result.current.start('set', 'free', 0); });
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
    expect(deactivateKeepAwake).not.toHaveBeenCalled();
    await act(async () => { result.current.stop(); });
    expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  });

  it('until a target hold ends by itself', async () => {
    const onFinished = jest.fn();
    const { result } = await renderHook(() => useHoldTimer(onFinished));
    await act(async () => { result.current.start('set', 'target', 30); });
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  });

  it('and lets it sleep again when the screen is left', async () => {
    const { result, unmount } = await renderHook(() => useHoldTimer(jest.fn()));
    await act(async () => { result.current.start('set', 'free', 0); });
    await unmount();
    expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  });
});
