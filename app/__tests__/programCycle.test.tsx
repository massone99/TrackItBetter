import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { newCycle } from '../../src/domain/programCycle';
import i18n from '../../src/shared/i18n';
import { ThemeProvider } from '../../src/shared/theme/ThemeProvider';
import ProgramCycleScreen from '../program-cycle';
import UserProgramScreen from '../program/user/[id]';

jest.mock('../../src/features/programs/methods/dailyTargets', () => ({ dailyTargets: {} }));
jest.mock('../../src/features/programs/replace/useReplaceFromHere', () => ({ useReplaceFromHere: () => ({ open: jest.fn(), sheet: null, toast: null, arrived: null }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'id-1') }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useLocalSearchParams: () => ({ id: 'program-1', programId: 'program-1' }),
    useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
    useSegments: () => ['program-cycle'],
    useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]),
  };
});
jest.mock('../../src/features/exercises/repository', () => ({
  listExercises: jest.fn(async () => [{ id: 'push-up', name: 'Push-up', metric: 'reps', category: 'push', extraCategories: '[]', level: null }]),
}));
jest.mock('../../src/features/session/repository', () => ({ getActiveWorkout: jest.fn(async () => null), listRecentWorkoutNames: jest.fn(async () => []) }));
jest.mock('../../src/features/programs/startUserSession', () => ({ startUserProgramSession: jest.fn(async () => 'w1'), logPastUserProgramSession: jest.fn() }));
jest.mock('../../src/features/programs/maxes', () => ({ listMaxes: jest.fn(), recentBests: jest.fn(async () => new Map()), finishedWorkoutDates: jest.fn(async () => new Map()), saveMaxes: jest.fn(async () => undefined) }));
jest.mock('../../src/features/retests/repository', () => ({ loadRetests: jest.fn(async () => []), listRetestRules: jest.fn(async () => []), putRetestRule: jest.fn(async () => undefined), removeRetestRule: jest.fn(async () => null), passProgramRetests: jest.fn(async () => undefined), replacedIn: jest.fn(() => []) }));
jest.mock('../../src/features/programs/userPrograms', () => ({ getUserProgram: jest.fn(), listUserPrograms: jest.fn(async () => []), listProgramClusters: jest.fn(async () => []), updateUserProgram: jest.fn(), saveUserProgram: jest.fn(), deleteUserProgram: jest.fn(), duplicateUserProgram: jest.fn() }));

const programs = jest.requireMock('../../src/features/programs/userPrograms');
const maxes = jest.requireMock('../../src/features/programs/maxes');
const starts = jest.requireMock('../../src/features/programs/startUserSession');
const session = { id: 's1', name: 'Upper', exercises: [{ id: 'e1', exerciseId: 'push-up', sets: 3, target: 8, restSeconds: 90 }] };
const base = { id: 'program-1', name: 'Plan', updatedAt: '', sessions: [session] };
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const show = (element: React.ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>{element}</ThemeProvider></SafeAreaProvider>);
const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);

beforeAll(async () => { await i18n.changeLanguage('en'); });
beforeEach(() => {
  jest.clearAllMocks();
  maxes.listMaxes.mockResolvedValue(new Map());
  programs.getUserProgram.mockResolvedValue(base);
  programs.updateUserProgram.mockImplementation(async (_id: string, fn: (current: object) => object) => ({ ...base, ...fn(base) }));
});

describe('weekly progression', () => {
  it('starts from a preset, changes a week and saves', async () => {
    show(<ProgramCycleScreen />);
    fireEvent.press(await screen.findByText(t('cycle.presets.reps.title')));
    fireEvent.press(await screen.findByText(t('cycle.weekNumber', { week: 2 })));
    // The week shows what its first workout looks like.
    expect(await screen.findByText(/3 × 9/)).toBeTruthy();
    fireEvent.press(screen.getByText(t('cycle.kind.easy')));
    expect(await screen.findByText(/2 × 8/)).toBeTruthy();
    fireEvent.press(screen.getByText(t('programBuilder.exerciseDone')));
    await act(async () => { fireEvent.press(screen.getByText(t('cycle.save'))); });
    const [, change] = programs.updateUserProgram.mock.calls[0];
    expect(change(base).cycle).toMatchObject({ anchor: null, steps: { reps: 1 }, weeks: [{ kind: 'train' }, { kind: 'easy' }, { kind: 'train' }, { kind: 'train' }, { kind: 'train' }, { kind: 'easy' }] });
  });

  it('stays in the same week when an earlier one is removed', async () => {
    const start = new Date(Date.now() - 15 * 86_400_000).toISOString();
    programs.getUserProgram.mockResolvedValue({ ...base, cycle: { ...newCycle('reps', 3), anchor: { at: start, week: 0, round: 0 } } });
    show(<ProgramCycleScreen />);
    expect(await screen.findByText(t('cycle.weekOf', { week: 3, total: 6 }))).toBeTruthy();
    fireEvent.press(screen.getByText(t('cycle.weekNumber', { week: 1 })));
    fireEvent.press(await screen.findByText(t('cycle.removeWeek')));
    expect(await screen.findByText(t('cycle.weekOf', { week: 2, total: 5 }))).toBeTruthy();
  });

  it('shows this week’s numbers on the program page and starts from the workout as written', async () => {
    maxes.listMaxes.mockResolvedValue(new Map([['push-up', { value: 20, loadKg: null, at: '2026-01-01T00:00:00Z' }]]));
    programs.getUserProgram.mockResolvedValue({ ...base, cycle: newCycle('linear', 3) });
    show(<UserProgramScreen />);
    expect(await screen.findByText(t('cycle.weekOf', { week: 1, total: 6 }))).toBeTruthy();
    fireEvent.press(screen.getByText('Upper'));
    expect(await screen.findByText(/3 × 15/)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByText(`${t('userProgram.start')} · Upper`)); });
    await waitFor(() => expect(starts.startUserProgramSession).toHaveBeenCalled());
    // Numbers are worked out once, when the workout starts: the program itself still says 3 × 8.
    expect(starts.startUserProgramSession.mock.calls[0][1]).toEqual(session);
  });
});
