import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { DailyGoalProgress } from '../../../domain/dailyGoals';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { GoalsPage } from '../GoalsPage';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('../../exercises/ExercisePicker', () => ({ ExercisePicker: () => null }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true), back: jest.fn() },
    useSegments: () => ['daily-goals'],
    useFocusEffect: (cb: () => void) => {
      React.useEffect(() => {
        cb();
      }, [cb]);
    },
  };
});

jest.mock('../../../shared/settings/preferences', () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    readPreference: (key: string) => store.get(key) ?? null,
    writePreference: (key: string, value: string) => {
      store.set(key, value);
    },
    readBooleanPreference: (_key: string, fallback: boolean) => fallback,
    readAnimationPreference: () => 'off',
    readHardRpe: () => 6,
  };
});

const { __store: mockPrefStore } = jest.requireMock('../../../shared/settings/preferences') as {
  __store: Map<string, string>;
};

const sampleProgress: DailyGoalProgress[] = [
  {
    goal: { id: 'g-grp', scope: 'group', key: 'vertical_pull', measure: 'reps', target: 30 },
    done: 30,
    reached: true,
    remaining: 0,
    contributions: [],
  },
  {
    goal: { id: 'g-ex', scope: 'exercise', key: 'pull-up', label: 'Pull-up', measure: 'reps', target: 25 },
    done: 10,
    reached: false,
    remaining: 15,
    contributions: [],
  },
];

const mockSnapshot = jest.fn(async () => ({ goals: sampleProgress.map((item) => item.goal), progress: sampleProgress, sessions: 1, seconds: 0 }));
const mockDerive = jest.fn(async () => ({
  add: [{ id: 'g-ex-w', scope: 'exercise' as const, key: 'pull-up', measure: 'reps' as const, target: 100 }],
  existing: 0,
  dropped: 0,
}));

jest.mock('../repository', () => {
  const store = {
    snapshot: () => mockSnapshot(),
    apply: jest.fn(async () => undefined),
    put: jest.fn(async () => undefined),
    remove: jest.fn(async () => null),
    restore: jest.fn(async () => undefined),
    duplicate: jest.fn(async () => null),
    reorder: jest.fn(async () => undefined),
  };
  return {
    goalsOf: () => store,
    listDailyGoals: jest.fn(async () => [{ id: 'd1', scope: 'exercise', key: 'pull-up', measure: 'reps', target: 20 }]),
    addWeeklyGoalsFromDaily: () => mockDerive(),
  };
});

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  mockPrefStore.clear();
  mockSnapshot.mockReset();
  mockSnapshot.mockResolvedValue({ goals: sampleProgress.map((item) => item.goal), progress: sampleProgress, sessions: 1, seconds: 0 });
  mockDerive.mockClear();
});

describe('GoalsPage categorized collapsible sections', () => {
  it('groups goals by category, collapses/expands individually and globally, and closes open goal rows on collapse', async () => {
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <GoalsPage period="day" />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('By movement pattern')).toBeTruthy();
      expect(screen.getByText('By exercise')).toBeTruthy();
      expect(screen.getByText('Pull-up')).toBeTruthy();
    });

    // Open a goal row inside "By exercise", then collapse the section and expand it again: row starts closed.
    fireEvent.press(screen.getByText('Pull-up'));
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();

    const exerciseHeader = screen.getByRole('button', { name: /By exercise/ });
    fireEvent.press(exerciseHeader);
    expect(screen.queryByText('Pull-up')).toBeNull();
    expect(mockPrefStore.get('goals.collapsedScopes.day')).toBe('["exercise"]');

    fireEvent.press(exerciseHeader);
    expect(screen.getByText('Pull-up')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();

    // Collapse all sections at once, then expand all.
    fireEvent.press(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByText('Pull-up')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText('Pull-up')).toBeTruthy();
  });

  it('restores remembered collapsed sections independently for day and week periods', async () => {
    mockPrefStore.set('goals.collapsedScopes.day', '["exercise"]');
    mockPrefStore.set('goals.collapsedScopes.week', '["group"]');

    const { rerender } = render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <GoalsPage period="day" />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('By exercise')).toBeTruthy();
    });
    expect(screen.queryByText('Pull-up')).toBeNull();

    // Switching period without remounting reads the week preference independently.
    rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <GoalsPage period="week" />
        </ThemeProvider>
      </SafeAreaProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText('Pull-up')).toBeTruthy();
    });
  });

  it('hides Collapse all when only one category section exists, while keeping that section collapsible', async () => {
    mockSnapshot.mockResolvedValue({ goals: [sampleProgress[1].goal], progress: [sampleProgress[1]], sessions: 1, seconds: 0 });
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <GoalsPage period="day" />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('By exercise')).toBeTruthy();
      expect(screen.getByText('Pull-up')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: 'Collapse all' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: /By exercise/ }));
    expect(screen.queryByText('Pull-up')).toBeNull();
  });

  it('names the goals for today only, and no longer says the goals are the same every day', async () => {
    const once = { ...sampleProgress[1], goal: { ...sampleProgress[1].goal, onDate: '2026-10-14' } };
    mockSnapshot.mockResolvedValue({ goals: [once.goal], progress: [once], sessions: 1, seconds: 0 });
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <GoalsPage period="day" />
        </ThemeProvider>
      </SafeAreaProvider>,
    );
    expect(await screen.findByText('Only today · Reps')).toBeTruthy();
    expect(screen.getByText(/1 only today/)).toBeTruthy();
    expect(screen.queryByText(/same goals every day/)).toBeNull();
  });
});
