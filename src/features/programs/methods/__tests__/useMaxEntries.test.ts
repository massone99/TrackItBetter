import { act, renderHook } from '@testing-library/react-native';
import { listMaxes, saveMaxes } from '../../maxes';
import { useMaxEntries } from '../useMaxEntries';

jest.mock('../../maxes', () => ({ listMaxes: jest.fn(), saveMaxes: jest.fn() }));
const store = new Map<string, { value: number; loadKg: number | null; at: string }>();
const save = saveMaxes as jest.Mock;

beforeEach(() => {
  store.clear();
  (listMaxes as jest.Mock).mockImplementation(async () => new Map(store));
  save.mockReset().mockImplementation(async (changes: Map<string, { value: number; loadKg: number | null } | null>) => {
    for (const [id, next] of changes) if (next) store.set(id, { ...next, at: '2026-12-01T00:00:00Z' }); else store.delete(id);
  });
});

it('shows a max at once and stores it when asked', async () => {
  const onStored = jest.fn();
  const { result } = await renderHook(() => useMaxEntries(undefined, onStored));
  await act(async () => { result.current.enter('dip', { value: 12, loadKg: null }); });
  expect([result.current.maxes.get('dip')?.value, result.current.waiting, store.size]).toEqual([12, true, 0]);
  await act(async () => { expect(await result.current.flush()).toBe(true); });
  expect([store.get('dip')?.value, result.current.waiting, onStored.mock.calls.length]).toEqual([12, false, 1]);
});

it('stores what is entered just before asking, without waiting to be drawn again', async () => {
  const { result } = await renderHook(() => useMaxEntries(undefined, jest.fn()));
  await act(async () => { result.current.enter('dip', { value: 17, loadKg: null }); await result.current.flush(); });
  expect(store.get('dip')?.value).toBe(17);
});

it('keeps what could not be stored and tries again, the newer number winning', async () => {
  const { result } = await renderHook(() => useMaxEntries(undefined, jest.fn()));
  save.mockRejectedValueOnce(new Error('disk'));
  await act(async () => { result.current.enter('dip', { value: 12, loadKg: null }); result.current.enter('row', { value: 8, loadKg: null }); expect(await result.current.flush()).toBe(false); });
  expect([result.current.failed, result.current.waiting, result.current.maxes.get('dip')?.value]).toEqual([true, true, 12]);
  await act(async () => { result.current.enter('dip', { value: 13, loadKg: null }); expect(await result.current.flush()).toBe(true); });
  expect([result.current.failed, store.get('dip')?.value, store.get('row')?.value]).toEqual([false, 13, 8]);
});

it('stores a number handed over after the page is gone', async () => {
  const { result, unmount } = await renderHook(() => useMaxEntries(undefined, jest.fn()));
  const { enter } = result.current;
  await act(async () => { await unmount(); });
  await act(async () => { enter('dip', { value: 9, loadKg: null }); });
  expect(store.get('dip')?.value).toBe(9);
});
