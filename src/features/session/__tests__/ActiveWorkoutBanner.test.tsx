import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { ActiveWorkoutBanner } from '../ActiveWorkoutBanner';

let mockPathname = '/programs';
const mockPush = jest.fn();

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  usePathname: () => mockPathname,
}));
jest.mock('../repository', () => ({
  getActiveWorkout: jest.fn(),
}));

const { getActiveWorkout } = jest.requireMock('../repository') as { getActiveWorkout: jest.Mock };
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

const sampleActive = {
  id: 'w1',
  name: 'Upper A',
  startedAt: new Date(Date.now() - 12 * 60_000),
  exercises: [
    {
      entryId: 'e1',
      sets: [
        { id: 's1', pairId: null, completedAt: new Date() },
        { id: 's2', pairId: null, completedAt: null },
      ],
    },
    {
      entryId: 'e2',
      sets: [
        { id: 's3', pairId: null, completedAt: null },
      ],
    },
  ],
};

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPathname = '/programs';
});

it('stays hidden when there is no active workout', async () => {
  getActiveWorkout.mockResolvedValue(null);
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <ActiveWorkoutBanner bottomOffset={72} leftOffset={12} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );

  await waitFor(() => expect(getActiveWorkout).toHaveBeenCalled());
  expect(screen.queryByRole('button')).toBeNull();
});

it('stays hidden on the Today tab even when a workout is active', async () => {
  mockPathname = '/today';
  getActiveWorkout.mockResolvedValue(sampleActive);
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <ActiveWorkoutBanner bottomOffset={72} leftOffset={12} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );

  await waitFor(() => expect(getActiveWorkout).toHaveBeenCalled());
  expect(screen.queryByRole('button')).toBeNull();
});

it('shows the active workout on other tabs and navigates back on tap', async () => {
  mockPathname = '/programs';
  getActiveWorkout.mockResolvedValue(sampleActive);
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <ActiveWorkoutBanner bottomOffset={72} leftOffset={12} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );

  expect(await screen.findByText('Upper A')).toBeTruthy();
  expect(screen.getByText(/Resume workout · \d+ min · 1\/3/)).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Resume workout: Upper A' }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/workout/[id]', params: { id: 'w1' } });
});
