import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { UserProgram, WorkoutExerciseLike } from '../../../domain/userProgram';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { PrescriptionSyncSheet } from '../PrescriptionSyncSheet';
import { findSwapsAhead, replaceAhead } from '../swapAhead';
import { saveUserProgram } from '../userPrograms';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'new' }));
jest.mock('../swapAhead', () => ({ findSwapsAhead: jest.fn(), replaceAhead: jest.fn(async () => undefined) }));
jest.mock('../../exercises/repository', () => ({ listExercises: jest.fn(async () => [
  { id: 'dip', name: 'Dip', metric: 'reps_load', category: 'push' }, { id: 'press', name: 'Press', metric: 'reps_load', category: 'push' },
  { id: 'row', name: 'Row', metric: 'reps', category: 'pull' }, { id: 'curl', name: 'Curl', metric: 'reps', category: 'pull' },
]) }));
let mockProgram: UserProgram;
jest.mock('../userPrograms', () => ({ getUserProgram: jest.fn(async () => mockProgram), saveUserProgram: jest.fn(async () => undefined) }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const done = (exerciseId: string, switchedFrom: string | null = null): WorkoutExerciseLike => ({ exerciseId, switchedFrom, metric: 'reps_load', notes: null, sets: Array.from({ length: 3 }, () => ({ reps: 8, durationSec: null, distanceM: null, addedLoadKg: 40, restSec: 90, kind: 'working' })) as unknown as WorkoutExerciseLike['sets'] });
const ahead = (from: string, to: string, over = {}) => ({ from, to, workouts: 5, needsMax: false, twice: false, ...over });

async function show(exercises: WorkoutExerciseLike[], before: string[] | null = null) {
  const onClose = jest.fn();
  mockProgram = { id: 'p', name: 'Block', updatedAt: '', sessions: [{ id: 's', name: 'Day 1', exercises: [
    { id: '1', exerciseId: 'dip', sets: 3, target: 5, loadKg: 20, restSeconds: 200, note: 'Elbows in' }, { id: '2', exerciseId: 'row', sets: 3, target: 8, loadKg: null, restSeconds: 90 },
  ] }] } as unknown as UserProgram;
  render(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>
    <PrescriptionSyncSheet visible match={{ program: mockProgram, session: mockProgram.sessions[0] }} workout={{ id: 'w', startedAt: new Date() }} exercises={exercises} mode="values" before={before} onClose={onClose} />
  </ThemeProvider></SafeAreaProvider>);
  await act(async () => { await Promise.resolve(); });
  return onClose;
}
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

beforeAll(async () => { await i18n.changeLanguage('en'); });
beforeEach(() => { jest.clearAllMocks(); jest.mocked(findSwapsAhead).mockImplementation(async (_match, swaps) => swaps.map((swap) => ahead(swap.from, swap.to))); });

describe('PrescriptionSyncSheet', () => {
  it('offers the replacement for the workouts still to do', async () => {
    const onClose = await show([done('press', 'dip'), done('row')]);
    expect(await screen.findByText('Dip → Press')).toBeTruthy();
    expect(screen.getByText('Also in 5 workouts still to do.')).toBeTruthy();
    press('Replace in the next weeks');
    await waitFor(() => expect(onClose).toHaveBeenCalledWith('ahead'));
    expect(jest.mocked(replaceAhead).mock.calls[0][1]).toEqual([expect.objectContaining({ from: 'dip', to: 'press' })]);
    expect(saveUserProgram).not.toHaveBeenCalled();
  });

  it('with several, replaces only the ones left on', async () => {
    await show([done('press', 'dip'), done('curl', 'row')]);
    fireEvent(await screen.findByRole('switch', { name: /Dip → Press/ }), 'press');
    press('Replace in the next weeks');
    await waitFor(() => expect(replaceAhead).toHaveBeenCalled());
    expect(jest.mocked(replaceAhead).mock.calls[0][1].map((swap) => swap.to)).toEqual(['curl']);
  });

  it('only this workout: plain numbers come from what was done, not from the old exercise', async () => {
    const onClose = await show([done('press', 'dip'), done('row')]);
    await screen.findByText('Dip → Press');
    press('Only this workout');
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
    const [first] = jest.mocked(saveUserProgram).mock.calls[0][0].sessions![0].exercises;
    expect(first).toMatchObject({ exerciseId: 'press', target: 8, loadKg: 40, restSeconds: 90 });
    expect(first.note ?? null).toBeNull();
  });

  it('after an edit, offers an exercise the workout already had once', async () => {
    await show([done('row', 'dip'), done('row')], ['dip', 'row']);
    expect(await screen.findByText('Dip → Row')).toBeTruthy();
  });

  it('after an edit that replaced nothing, does not bring up an older difference', async () => {
    await show([done('press'), done('row')], ['press', 'row']);
    expect(await screen.findByRole('button', { name: 'Update prescribed workout' })).toBeTruthy();
    expect(jest.mocked(findSwapsAhead).mock.calls[0][1]).toEqual([]);
    expect(screen.queryByText(/next weeks/)).toBeNull();
  });
});
