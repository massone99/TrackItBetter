import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../src/shared/i18n';
import { ThemeProvider } from '../../src/shared/theme/ThemeProvider';
import { readPreference, writeHardRpe, writePreference } from '../../src/shared/settings/preferences';
import type { CompletedSetRow } from '../../src/features/analytics/summary';
import HardSetsScreen from '../hard-sets';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useSegments: () => ['hard-sets'],
    useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]),
  };
});

jest.mock('../../src/shared/settings/preferences', () => {
  const store = new Map<string, string>();
  let hardRpe = 6;
  return {
    ...jest.requireActual('../../src/shared/settings/preferences'),
    readHardRpe: () => hardRpe,
    writeHardRpe: (value: number) => { hardRpe = value; },
    readPreference: (key: string) => store.get(key) ?? null,
    writePreference: (key: string, value: string) => { store.set(key, value); },
  };
});

jest.mock('../../src/features/analytics/repository', () => ({
  getHardSetsRows: jest.fn(),
}));
jest.mock('../../src/features/exercises/repository', () => ({
  listExercises: jest.fn(),
}));

const { getHardSetsRows } = jest.requireMock('../../src/features/analytics/repository');
const { listExercises } = jest.requireMock('../../src/features/exercises/repository');

const now = new Date();
const rows: CompletedSetRow[] = [
  {
    workoutId: 'w1',
    workoutStartedAt: now,
    bodyweightKg: 75,
    exerciseId: 'pull-up',
    exerciseName: 'Pull-up',
    category: 'pull',
    extraCategories: '[]',
    movementPattern: 'vertical-pull',
    movementGroup: null,
    movementTag: 'Shoulder extension',
    movementTags: null,
    metric: 'reps',
    leverageFactor: null,
    setId: 's1',
    reps: 8,
    durationSec: null,
    distanceM: null,
    addedLoadKg: 0,
    completedAt: now,
    rpe: 8,
  },
  {
    workoutId: 'w1',
    workoutStartedAt: now,
    bodyweightKg: 75,
    exerciseId: 'tuck-planche',
    exerciseName: 'Tuck Planche',
    category: 'skill',
    extraCategories: '["push"]',
    movementPattern: 'horizontal-push',
    movementGroup: null,
    movementTag: 'Shoulder flexion',
    movementTags: null,
    metric: 'time',
    leverageFactor: null,
    setId: 's2',
    reps: null,
    durationSec: 12,
    distanceM: null,
    addedLoadKg: 0,
    completedAt: now,
    rpe: 8.5,
  },
  {
    workoutId: 'w1',
    workoutStartedAt: now,
    bodyweightKg: 75,
    exerciseId: 'front-split',
    exerciseName: 'Front Split',
    category: 'mobility',
    extraCategories: '[]',
    movementPattern: null,
    movementGroup: null,
    movementTag: 'Hip flexion',
    movementTags: null,
    metric: 'time',
    leverageFactor: null,
    setId: 's3',
    reps: null,
    durationSec: 45,
    distanceM: null,
    addedLoadKg: 0,
    completedAt: now,
    rpe: 7,
  },
];

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const renderScreen = () => render(
  <SafeAreaProvider initialMetrics={metrics}>
    <ThemeProvider>
      <HardSetsScreen />
    </ThemeProvider>
  </SafeAreaProvider>,
);

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  writePreference('progress.hardSetsPins', '[]');
  writeHardRpe(6);
  getHardSetsRows.mockResolvedValue(rows);
  listExercises.mockResolvedValue([
    { id: 'pull-up', name: 'Pull-up' },
    { id: 'tuck-planche', name: 'Tuck Planche' },
    { id: 'front-split', name: 'Front Split' },
  ]);
});

describe('HardSetsScreen', () => {
  it('renders modality split and lets users pin a pattern from the breakdown', async () => {
    renderScreen();
    await screen.findByText('Modality split');

    expect(screen.getByText('Reps 1 (33%)')).toBeTruthy();
    expect(screen.getByText('Hold 1 (33%)')).toBeTruthy();
    expect(screen.getByText('Mobility 1 (33%)')).toBeTruthy();

    // Pin Vertical pull directly from the breakdown row
    const pinButton = screen.getByRole('button', { name: 'Pin Vertical pull' });
    fireEvent.press(pinButton);

    expect(screen.getAllByRole('button', { name: 'Unpin Vertical pull' })).toHaveLength(2);
    expect(JSON.parse(readPreference('progress.hardSetsPins') ?? '[]')).toEqual([
      { kind: 'pattern', key: 'vertical-pull' },
    ]);
  });

  it('filters breakdown by modality and switches to exercises', async () => {
    renderScreen();
    await screen.findByText('Breakdown');

    fireEvent.press(screen.getByText('Exercises'));
    expect(screen.getByText('Pull-up')).toBeTruthy();
    expect(screen.getByText('Tuck Planche')).toBeTruthy();
    expect(screen.getByText('Front Split')).toBeTruthy();

    fireEvent.press(screen.getByText('Mobility'));
    expect(screen.getByText('Front Split')).toBeTruthy();
    expect(screen.queryByText('Pull-up')).toBeNull();
  });
});
