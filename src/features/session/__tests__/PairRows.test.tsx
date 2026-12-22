import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { ExerciseCard } from '../ExerciseCard';
import type { SessionExercise, SessionSet } from '../repository';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
// The swipe itself is native: a button per row stands for the swipe to the right.
jest.mock('../SwipeableSetRow', () => {
  const { Pressable } = jest.requireActual('react-native');
  return {
    SwipeableSetRow: ({ children, onSwipeRight }: { children: React.ReactNode; onSwipeRight: () => void }) => <><Pressable testID="swipe" onPress={onSwipeRight} />{children}</>,
    DoneTint: () => null,
    PopOnActivate: ({ children }: { children: unknown }) => children,
  };
});
jest.mock('../../exercises/ReferenceLinkSheet', () => ({ openReferenceVideo: jest.fn() }));
jest.mock('../../exercises/openExercise', () => ({ openExercisePage: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useSegments: () => ['workout'],
}));

const side = (pair: number, which: 'left' | 'right', patch: Partial<SessionSet> = {}) => ({
  id: `${which[0]}${pair}`, index: pair, kind: 'working', reps: 8, durationSec: null, distanceM: null, addedLoadKg: 0, rpe: null, rir: null,
  side: which, pairId: `p${pair}`, tempo: null, restSec: null, targetRpe: 8, formRating: null, romRating: null, note: null,
  bands: [], assistKg: null, completedAt: null, clipCount: 0, poseCount: 0, ...patch,
}) as unknown as SessionSet;
const pair = (index: number, left: Partial<SessionSet> = {}, right: Partial<SessionSet> = left) => [side(index, 'left', left), side(index, 'right', right)];
const done = { completedAt: new Date('2026-12-01T10:00:00Z') };

function show(sets: SessionSet[], props: Partial<Parameters<typeof ExerciseCard>[0]> = {}, metric = 'reps') {
  const exercise = { entryId: 'e1', exerciseId: 'pull-up', name: 'Pull-up', metric, sets, notes: null, groupId: null, block: null, mobility: false } as unknown as SessionExercise;
  const calls = { onCompleteBoth: jest.fn(), onComplete: jest.fn(), onUncomplete: jest.fn(), onRpe: jest.fn() };
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ThemeProvider>
        <ExerciseCard
          exercise={exercise} collapsed={false} focus liveLayout="standalone" onToggleCollapsed={jest.fn()} onChange={jest.fn(async () => undefined)} onSetValue={jest.fn()}
          onAddSet={jest.fn()} onSetOptions={jest.fn()} onRemoveSet={jest.fn()} showRpe
          onOptions={jest.fn()} onToggleWarmup={jest.fn()} onFormRating={jest.fn()} onRomRating={jest.fn()} {...calls} {...props}
        />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  return calls;
}
const rows = () => screen.getAllByText(/^\d(L|R|L\/R)$/).map((node) => String(node.props.children));

describe('a left and right set on one row', () => {
  beforeAll(async () => { await i18n.changeLanguage('en'); });

  it('joins finished and planned pairs, and keeps the pair in hand apart', () => {
    show([...pair(1, done), ...pair(2), ...pair(3)]);
    expect(rows()).toEqual(expect.arrayContaining(['1L/R', '2R', '3L/R']));
    expect(rows()).not.toContain('3L');
  });

  it('writes both results when the sides differ', () => {
    show([...pair(1, { ...done, reps: 11 }, { ...done, reps: 12 }), ...pair(2)]);
    expect(screen.getByText(/11\/12/)).toBeTruthy();
  });

  it('keeps planned sides apart when they differ, when one is done, and for holds', () => {
    show([...pair(1), ...pair(2, { reps: 8 }, { reps: 9 })]);
    expect(rows()).toEqual(expect.arrayContaining(['2L', '2R']));
    screen.unmount();
    show([...pair(1), ...pair(2, done, {})]);
    expect(rows()).toEqual(expect.arrayContaining(['2L', '2R']));
    screen.unmount();
    show([...pair(1, { durationSec: 20 }), ...pair(2, { durationSec: 20 })], {}, 'time');
    expect(rows()).toEqual(expect.arrayContaining(['2L', '2R']));
  });

  it('a swipe logs or reopens both sides', () => {
    const calls = show([...pair(1, done), ...pair(2), ...pair(3)]);
    const swipes = screen.getAllByTestId('swipe');
    fireEvent.press(swipes[0]);
    expect(calls.onUncomplete.mock.calls.map(([set]) => set.id)).toEqual(['l1', 'r1']);
    fireEvent.press(swipes.at(-1)!);
    expect(calls.onCompleteBoth).toHaveBeenCalledWith(expect.objectContaining({ id: 'l3' }));
    expect(calls.onComplete).not.toHaveBeenCalled();
  });

  it('a done set opened again asks its RPE, unless the rest bar already does', () => {
    const calls = show([...pair(1, done), ...pair(2)]);
    fireEvent.press(screen.getAllByLabelText(/1L\/R/)[0]);
    fireEvent.press(screen.getByLabelText('RPE 9'));
    expect(calls.onRpe).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1' }), 9);
    screen.unmount();
    show([...pair(1, done), ...pair(2)], { ratedInBar: 'p1' });
    fireEvent.press(screen.getAllByLabelText(/1L\/R/)[0]);
    expect(screen.queryByLabelText('RPE 9')).toBeNull();
  });

  it('a record on either side marks the row, and screen readers can open it', () => {
    const onPressRecord = jest.fn();
    show([...pair(1, done), ...pair(2)], { onPressRecord, setRecords: new Map([['r1', ['reps']]]) as never });
    fireEvent(screen.getAllByLabelText(/1L\/R/)[0], 'accessibilityAction', { nativeEvent: { actionName: 'record' } });
    expect(onPressRecord).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('compares with last time once a set is done, and opens by itself at the end', () => {
    const previous = { workoutStartedAt: new Date('2026-11-24T10:00:00Z'), warmups: [], sets: [...pair(1, { ...done, reps: 7 }), ...pair(2, { ...done, reps: 7 })] } as never;
    const title = 'Compared with last time';
    show([...pair(1), ...pair(2)], { previous });
    expect(screen.queryByLabelText(title)).toBeNull();
    screen.unmount();
    show([...pair(1, done), ...pair(2)], { previous });
    expect(screen.getByLabelText(title).props.accessibilityState).toMatchObject({ expanded: false });
    screen.unmount();
    show([...pair(1, done), ...pair(2, done)], { previous });
    expect(screen.getByLabelText(title).props.accessibilityState).toMatchObject({ expanded: true });
    // The day and the sets of last time are already at the top of the exercise.
    expect(screen.queryByText('Show sets')).toBeNull();
    fireEvent.press(screen.getByLabelText(title));
    expect(screen.getByLabelText(title).props.accessibilityState).toMatchObject({ expanded: false });
  });
});
