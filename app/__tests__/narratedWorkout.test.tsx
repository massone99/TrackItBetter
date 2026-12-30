import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Speech from 'expo-speech';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../src/shared/i18n';
import { ThemeProvider } from '../../src/shared/theme/ThemeProvider';
import type { ActiveWorkout } from '../../src/features/session/repository';
import NarratedWorkoutScreen from '../workout/narrate/[id]';

let mockParams: { id: string; timed?: string; entryId?: string; exerciseId?: string; firstPrep?: string; announceExercise?: string } = { id: 'w1' };
const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('../../src/features/session/dailyReps', () => ({ fitLastDailySet: jest.fn(async () => false) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('expo-speech', () => ({
  stop: jest.fn(async () => {}),
  speak: jest.fn((_text: string, opts?: { onDone?: () => void }) => { opts?.onDone?.(); }),
  isSpeakingAsync: jest.fn(async () => false),
}));
jest.mock('../../src/shared/audio/beeps', () => ({
  BEEP_TONES: ['none', 'soft', 'tick', 'sharp', 'double', 'go', 'bell', 'done'],
  isBeepTone: (v: unknown) => typeof v === 'string' && ['none', 'soft', 'tick', 'sharp', 'double', 'go', 'bell', 'done'].includes(v),
  playBeep: jest.fn(),
}));
jest.mock('../../src/features/exercises/ReferenceLinkSheet', () => ({ openReferenceVideo: jest.fn() }));
jest.mock('../../src/shared/settings/preferences', () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    readPreference: jest.fn((key: string) => store.get(key) ?? null),
    readBooleanPreference: jest.fn((key: string, fallback: boolean) => {
      const raw = store.get(key);
      return raw === undefined ? fallback : raw === 'true';
    }),
    writePreference: jest.fn((key: string, value: string) => { store.set(key, value); }),
  };
});
jest.mock('expo-router', () => ({
  router: {
    back: (...args: unknown[]) => mockBack(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('../../src/features/exercises/repository', () => ({
  getExerciseById: jest.fn(async () => null),
}));
jest.mock('../../src/features/session/repository', () => ({
  getActiveWorkout: jest.fn(),
  completeSet: jest.fn(async () => {}),
  uncompleteSet: jest.fn(async () => {}),
}));

const { getActiveWorkout, completeSet } = jest.requireMock('../../src/features/session/repository');
const { __store: mockPrefs } = jest.requireMock('../../src/shared/settings/preferences') as { __store: Map<string, string> };

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

const sampleWorkout: ActiveWorkout = {
  id: 'w1',
  name: 'Upper A',
  notes: null,
  startedAt: new Date('2026-12-01T10:00:00.000Z'),
  sleep: null,
  energy: null,
  soreness: null,
  exercises: [
    {
      entryId: 'e1',
      exerciseId: 'pull-up',
      name: 'Pull-up',
      metric: 'reps',
      block: 'main',
      demoUrl: null,
      notes: null,
      groupId: 'superset-1',
      groupType: 'superset',
      sets: [
        { id: 's1', index: 1, kind: 'working', reps: 8, durationSec: null, distanceM: null, addedLoadKg: 0, restSec: 60, rpe: null, targetRpe: null, formRating: null, romRating: null, note: null, bands: [], assistKg: null, clipCount: 0, completedAt: null },
      ],
    },
    {
      entryId: 'e2',
      exerciseId: 'dip',
      name: 'Dip',
      metric: 'reps',
      block: 'main',
      demoUrl: null,
      notes: null,
      groupId: 'superset-1',
      groupType: 'superset',
      sets: [
        { id: 's2', index: 1, kind: 'working', reps: 10, durationSec: null, distanceM: null, addedLoadKg: 0, restSec: 45, rpe: null, targetRpe: null, formRating: null, romRating: null, note: null, bands: [], assistKg: null, clipCount: 0, completedAt: new Date('2026-12-01T10:01:00.000Z') },
        { id: 's3', index: 2, kind: 'working', reps: 10, durationSec: null, distanceM: null, addedLoadKg: 0, restSec: 45, rpe: null, targetRpe: null, formRating: null, romRating: null, note: null, bands: [], assistKg: null, clipCount: 0, completedAt: null },
      ],
    },
  ],
};

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPrefs.clear();
  mockPrefs.set('narration.prepSec', '0');
  mockPrefs.set('cue.work', 'false');
  mockPrefs.set('cue.prep', 'false');
  getActiveWorkout.mockResolvedValue(sampleWorkout);
});

describe('NarratedWorkoutScreen single-exercise mode', () => {
  it('narrates only the selected exercise open sets, saves under an entry draft, and goes back', async () => {
    mockParams = { id: 'w1', entryId: 'e2' };
    const { unmount } = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarratedWorkoutScreen />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    expect(await screen.findByText('Dip')).toBeTruthy();
    expect(screen.getByText('10 reps')).toBeTruthy();
    expect(screen.getByText('Round 2 of 2')).toBeTruthy();
    expect(screen.queryByText('Pull-up')).toBeNull();
    expect(screen.getByText('Last drill')).toBeTruthy();
    expect(mockPrefs.has('narration.draft.w1.entry.e2')).toBe(true);
    expect(mockPrefs.has('narration.draft.w1')).toBe(false);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Done'));
    });

    expect(completeSet).toHaveBeenCalledWith('s3', expect.any(Date), { reps: 10 });
    expect(completeSet).not.toHaveBeenCalledWith('s1', expect.anything(), expect.anything());
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockPrefs.get('narration.draft.w1.entry.e2')).toBe('null');
    unmount();
  });

  it('uses the configured firstPrep countdown before the first set', async () => {
    mockParams = { id: 'w1', entryId: 'e2', firstPrep: '12' };
    const { unmount } = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarratedWorkoutScreen />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    expect(await screen.findByText('Get ready')).toBeTruthy();
    expect(screen.getByText('Dip')).toBeTruthy();
    expect(screen.getByText('0:12')).toBeTruthy();
    unmount();
  });

  it('omits the exercise name from speech when announceExercise=0', async () => {
    mockPrefs.set('cue.work', 'true');
    mockPrefs.set('cue.prep', 'true');
    mockParams = { id: 'w1', entryId: 'e2', firstPrep: '0', announceExercise: '0' };
    const { unmount } = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarratedWorkoutScreen />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    expect(await screen.findByText('Dip')).toBeTruthy();
    await act(async () => { await Promise.resolve(); });
    expect(Speech.speak).toHaveBeenCalledWith('10 repetitions', expect.anything());
    unmount();
  });

  it('restores remembered per-exercise settings when launched with exerciseId', async () => {
    mockPrefs.set('exercise.narration.dip', JSON.stringify({ firstPrepSec: 15, announceExercise: false }));
    mockParams = { id: 'w1', entryId: 'e2', exerciseId: 'dip' };
    const { unmount } = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarratedWorkoutScreen />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    expect(await screen.findByText('Get ready')).toBeTruthy();
    expect(screen.getByText('Dip')).toBeTruthy();
    expect(screen.getByText('0:15')).toBeTruthy();
    unmount();
  });

  it('repeats firstPrep before the next uncompleted set after cancelling on the work timer', async () => {
    jest.useFakeTimers();
    try {
      const holdWorkout: ActiveWorkout = {
        ...sampleWorkout,
        exercises: [
          {
            ...sampleWorkout.exercises[1],
            sets: [
              { ...sampleWorkout.exercises[1].sets[0], durationSec: 20, reps: null, completedAt: new Date('2026-12-01T10:01:00.000Z') },
              { ...sampleWorkout.exercises[1].sets[1], durationSec: 20, reps: null, completedAt: null },
            ],
          },
        ],
      };
      getActiveWorkout.mockResolvedValue(holdWorkout);
      mockParams = { id: 'w1', entryId: 'e2', firstPrep: '3' };

      const first = render(
        <SafeAreaProvider initialMetrics={metrics}>
          <ThemeProvider>
            <NarratedWorkoutScreen />
          </ThemeProvider>
        </SafeAreaProvider>,
      );

      expect(await screen.findByText('Get ready')).toBeTruthy();
      expect(screen.getByText('0:03')).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(3000); });
      expect(screen.getByText('Hold')).toBeTruthy();
      expect(screen.getByText('Round 2 of 2')).toBeTruthy();

      // Leave while on the first uncompleted set's timer (draft was saved at index 1).
      first.unmount();

      const second = render(
        <SafeAreaProvider initialMetrics={metrics}>
          <ThemeProvider>
            <NarratedWorkoutScreen />
          </ThemeProvider>
        </SafeAreaProvider>,
      );

      expect(await screen.findByText('Get ready')).toBeTruthy();
      expect(screen.getByText('0:03')).toBeTruthy();
      second.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
