import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HoldDurationField } from '../../../shared/components/DateTimePickers';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { RecordExplainSheet } from '../RecordExplainSheet';
import { WorkoutVbtSheet } from '../WorkoutVbtSheet';
import type { SessionExercise, SessionSet } from '../repository';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
}));

jest.mock('../../vbt/repository', () => ({
  getVbtBadgesForSetIds: jest.fn(async () => new Map()),
}));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);

function wrap(node: React.ReactNode) {
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>{node}</ThemeProvider>
    </SafeAreaProvider>
  );
}

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Workout enhancements (trophy explanation, in-workout VBT, fast duration picker)', () => {
  it('explains why a set earned a trophy with previous vs new values and deltas', () => {
    render(
      wrap(
        <RecordExplainSheet
          visible
          exerciseName="Pull-up"
          setLabel="2"
          records={[
            { setId: 's2', exerciseId: 'pull-up', kind: 'repsAtLoad', value: 8, previous: 6 },
            { setId: 's2', exerciseId: 'pull-up', kind: 'shorterRest', value: 90, previous: 120, withBands: true },
          ]}
          onClose={jest.fn()}
        />,
      ),
    );

    expect(screen.getByText(t('records.prExplainTitle'))).toBeTruthy();
    expect(screen.getByText(t('records.kinds.repsAtLoad'))).toBeTruthy();
    expect(screen.getByText('+2 reps')).toBeTruthy();
    expect(screen.getByText('8 reps')).toBeTruthy();
    expect(screen.getByText('6 reps')).toBeTruthy();
    expect(screen.getByText(t('records.kinds.shorterRest'))).toBeTruthy();
    expect(screen.getByText('−0:30')).toBeTruthy();
    expect(screen.getByText(t('records.withBands'))).toBeTruthy();
  });

  it('launches background video analysis or live camera VBT directly from inside a workout', () => {
    const set = {
      id: 'set-3',
      entryId: 'entry-1',
      index: 3,
      kind: 'working',
      reps: 6,
      durationSec: null,
      distanceM: null,
      addedLoadKg: 0,
      restSec: null,
      bands: [],
      assistKg: null,
      rpe: null,
      targetRpe: null,
      formRating: null,
      romRating: null,
      note: null,
      completedAt: null,
      clipCount: 0,
      poseCount: 0,
      pairId: null,
      side: null,
      cluster: null,
    } as unknown as SessionSet;
    const exercise = {
      entryId: 'entry-1',
      exerciseId: 'pull-up',
      name: 'Pull-up',
      metric: 'reps_load',
      sets: [set],
    } as unknown as SessionExercise;

    const onClose = jest.fn();
    render(wrap(<WorkoutVbtSheet visible workoutId="w-1" exercise={exercise} set={set} onClose={onClose} />));

    fireEvent.press(screen.getByRole('button', { name: t('vbt.analyzeVideo') }));
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/vbt/analyze',
      params: { exerciseId: 'pull-up', setId: 'set-3', workoutId: 'w-1' },
    });

    fireEvent.press(screen.getByRole('button', { name: t('vbt.liveTitle') }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/vbt/live',
      params: { exerciseId: 'pull-up', setId: 'set-3', workoutId: 'w-1' },
    });
  });

  it('adjusts hold durations quickly with tactile delta buttons and 1-tap presets', () => {
    const onChange = jest.fn();
    render(wrap(<HoldDurationField label="Hold" value={30} onChange={onChange} />));

    // Inline 1-tap preset works immediately without even opening the sheet.
    fireEvent.press(screen.getByRole('button', { name: '0:45' }));
    expect(onChange).toHaveBeenCalledWith(45);

    // Opening the sheet exposes fast +10s / +1s deltas and commits on Save.
    fireEvent.press(screen.getByRole('button', { name: 'Hold: 0:30' }));
    fireEvent.press(screen.getByRole('button', { name: '+10s' }));
    fireEvent.press(screen.getByRole('button', { name: '+1s' }));
    fireEvent.press(screen.getByRole('button', { name: t('common.save') }));
    expect(onChange).toHaveBeenCalledWith(41);
  });
});
