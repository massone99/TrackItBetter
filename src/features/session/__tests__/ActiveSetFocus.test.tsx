import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { describePrevious, ExerciseCard } from '../ExerciseCard';
import type { SessionExercise, SessionSet } from '../repository';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('../SwipeableSetRow', () => ({
  SwipeableSetRow: ({ children }: { children: unknown }) => children,
  DoneTint: () => null,
  PopOnActivate: ({ children }: { children: unknown }) => children,
}));
jest.mock('../../exercises/ReferenceLinkSheet', () => ({ openReferenceVideo: jest.fn() }));
jest.mock('../../exercises/openExercise', () => ({ openExercisePage: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useSegments: () => ['workout'],
}));

const set = (index: number, patch: Partial<SessionSet> = {}) => ({
  id: `s${index}`, index, kind: 'working', reps: 8, durationSec: null, distanceM: null, addedLoadKg: 0, rpe: null, rir: null,
  side: 'both', pairId: null, tempo: null, restSec: null, targetRpe: 8, formRating: null, romRating: null, note: null,
  bands: [], assistKg: null, completedAt: null, clipCount: 0, poseCount: 0, ...patch,
}) as unknown as SessionSet;

function show(sets: SessionSet[], props: Partial<Parameters<typeof ExerciseCard>[0]> = {}) {
  const exercise = { entryId: 'e1', exerciseId: 'pull-up', name: 'Pull-up', metric: 'reps', sets, notes: null, groupId: null, block: null, mobility: false } as unknown as SessionExercise;
  const onSetOptions = jest.fn();
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ThemeProvider>
        <ExerciseCard
          exercise={exercise} collapsed={false} focus onToggleCollapsed={jest.fn()} onChange={jest.fn(async () => undefined)} onSetValue={jest.fn()}
          onComplete={jest.fn()} onAddSet={jest.fn()} onSetOptions={onSetOptions} onUncomplete={jest.fn()} onRemoveSet={jest.fn()} showRpe onRpe={jest.fn()}
          onOptions={jest.fn()} onToggleWarmup={jest.fn()} onFormRating={jest.fn()} onRomRating={jest.fn()} {...props}
        />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  return { onSetOptions };
}

/** The chips sit behind the "Details" fold, folded by default. */
const openDetails = () => fireEvent.press(screen.getAllByLabelText(/^DETAILS/)[0]);

describe('active set in focus mode', () => {
  beforeAll(async () => { await i18n.changeLanguage('en'); });

  it('draws the set in hand with its optional chips, pickers closed', () => {
    show([set(1), set(2)]);
    // Jest runs at large text, where the column header is hidden; no picker opens by itself.
    expect(screen.queryByText('Effort (RPE)')).toBeNull();
    expect(screen.queryByLabelText('+ BANDS')).toBeNull();
    openDetails();
    expect(screen.getAllByLabelText(/^RPE/).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/^FORM/)).toBeTruthy();
    expect(screen.getByLabelText(/^ROM/)).toBeTruthy();
    expect(screen.getByLabelText('+ BANDS')).toBeTruthy();
  });

  it('a rating chip opens only its own picker', () => {
    show([set(1, { rpe: 8.5, formRating: 4 })]);
    openDetails();
    const chip = (pattern: RegExp) => screen.getAllByLabelText(pattern).find((node) => node.props.accessibilityState?.expanded !== undefined)!;
    fireEvent.press(chip(/^FORM/));
    expect(chip(/^FORM/).props.accessibilityState).toMatchObject({ expanded: true });
    expect(chip(/^RPE/).props.accessibilityState).toMatchObject({ expanded: false });
  });

  it('the bands and rest chips open their own settings, not the generic set menu', () => {
    const { onSetOptions } = show([set(1)], { defaultRest: 90 });
    openDetails();
    fireEvent.press(screen.getByLabelText('+ BANDS'));
    expect(onSetOptions).toHaveBeenLastCalledWith(expect.objectContaining({ id: 's1' }), 'bands');
    fireEvent.press(screen.getByLabelText(/^REST/));
    expect(onSetOptions).toHaveBeenLastCalledWith(expect.objectContaining({ id: 's1' }), 'rest');
  });

  it('done and upcoming sets are single rows; a tap opens the one tapped', () => {
    show([set(1, { completedAt: new Date() as unknown as SessionSet['completedAt'] }), set(2), set(3)]);
    // Set 2 is in hand: one complete button.
    expect(screen.getAllByLabelText(/^Complete/i)).toHaveLength(1);
    const rows = screen.getAllByRole('button').filter((node) => /set 3/i.test(String(node.props.accessibilityLabel ?? '')));
    expect(rows.length).toBeGreaterThan(0);
    fireEvent.press(rows[0]);
    expect(screen.getAllByLabelText(/^Complete/i)).toHaveLength(1);
  });

  it.each(['inline', 'standalone'] as const)('shows the progression on the changed working set in the %s layout', (liveLayout) => {
    show([set(1, { kind: 'warmup' }), set(2), set(3, { reps: 6 }), set(4)], {
      liveLayout,
      previous: { sets: [set(1), set(2, { reps: 6 }), set(3)], warmups: [], workoutStartedAt: new Date() },
      progressionRule: { method: 'rep_addition' },
    });

    const cue = 'Progression · 6 → 7 reps';
    const row = screen.getByLabelText(/Set 2: .*Progression · 6 → 7 reps/);
    expect(screen.getByText(cue)).toBeTruthy();
    fireEvent.press(row);
    expect(screen.getByText(cue)).toBeTruthy();
    expect(screen.queryByText(/Progression · 8/)).toBeNull();
  });

  it.each(['inline', 'standalone'] as const)('collapses and re-expands the current set while keeping its blue highlight in %s layout', (liveLayout) => {
    show([set(1), set(2)], { liveLayout });
    // Initially Set 1 is open (expanded).
    expect(screen.getByLabelText('Fold set 1')).toBeTruthy();
    if (liveLayout === 'inline') {
      // Pressing the current set row collapses the editor.
      fireEvent.press(screen.getByLabelText('Set 1: 8 reps, to do'));
    } else {
      // Pressing the fold button on the active editor collapses it to a row.
      fireEvent.press(screen.getByLabelText('Fold set 1'));
    }
    expect(screen.queryByLabelText('Fold set 1')).toBeNull();
    // Collapsed Set 1 row keeps the current-set blue tint and reports expanded: false.
    const collapsedRow = screen.getByLabelText('Set 1: 8 reps, to do');
    expect(collapsedRow.props.accessibilityState).toMatchObject({ expanded: false });
    const flatStyle = Object.assign({}, ...(Array.isArray(collapsedRow.props.style) ? collapsedRow.props.style.flat().filter(Boolean) : [collapsedRow.props.style]));
    const upcomingRow = screen.getByLabelText('Set 2: 8 reps, to do');
    const upcomingStyle = Object.assign({}, ...(Array.isArray(upcomingRow.props.style) ? upcomingRow.props.style.flat().filter(Boolean) : [upcomingRow.props.style]));
    expect(flatStyle.backgroundColor).not.toBe(upcomingStyle.backgroundColor);
    // Pressing the collapsed current set re-expands it.
    fireEvent.press(collapsedRow);
    expect(screen.getByLabelText('Fold set 1')).toBeTruthy();
  });

  it('long pressing a running hold completes the set manually', () => {
    const timedSet = set(1, { durationSec: 30, reps: null });
    const onComplete = jest.fn();
    const onFinishHold = jest.fn();
    show([timedSet], {
      exercise: { entryId: 'e1', exerciseId: 'plank', name: 'Plank', metric: 'time', sets: [timedSet] } as SessionExercise,
      liveLayout: 'inline',
      hold: { setId: timedSet.id, mode: 'target', targetSec: 30, phase: { phase: 'countdown', secondsLeft: 4 } },
      onStartHold: jest.fn(),
      onFinishHold,
      onComplete,
    });
    fireEvent(screen.getByRole('button', { name: i18n.t('logger.doneHold') }), 'longPress');
    expect(onComplete).toHaveBeenCalledWith(timedSet);
    expect(onFinishHold).not.toHaveBeenCalled();
  });
});

describe('live workout, one exercise at a time', () => {
  beforeAll(async () => { await i18n.changeLanguage('en'); });
  const done = new Date(2026, 11, 20);
  const pair = (index: number, patch: Partial<SessionSet> = {}) => [
    set(index * 2 - 1, { id: `l${index}`, pairId: `p${index}`, side: 'left', ...patch }),
    set(index * 2, { id: `r${index}`, pairId: `p${index}`, side: 'right', ...patch }),
  ];

  it('logs both sides of a pair in one tap, only while neither is done', () => {
    const onCompleteBoth = jest.fn();
    show(pair(1), { liveLayout: 'standalone', onCompleteBoth });
    fireEvent.press(screen.getByRole('button', { name: 'Log both sides' }));
    expect(onCompleteBoth).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1', side: 'left' }));
    screen.unmount();

    const [left, right] = pair(1);
    show([{ ...left, completedAt: done }, right], { liveLayout: 'standalone', onCompleteBoth });
    expect(screen.queryByRole('button', { name: 'Log both sides' })).toBeNull();
    screen.unmount();

    show([set(1)], { liveLayout: 'standalone', onCompleteBoth });
    expect(screen.queryByRole('button', { name: 'Log both sides' })).toBeNull();
  });

  it('does not offer both sides when their bands differ', () => {
    const [left, right] = pair(1);
    show([{ ...left, bands: [{ bandId: 'red', count: 1 }] } as unknown as SessionSet, right], { liveLayout: 'standalone', onCompleteBoth: jest.fn() });
    expect(screen.queryByRole('button', { name: 'Log both sides' })).toBeNull();
  });

  it('counts the hard sets of the exercise once one is rated', () => {
    show([set(1, { completedAt: done }), set(2)], { liveLayout: 'standalone' });
    expect(screen.queryByText(/hard$/)).toBeNull();
    screen.unmount();
    show([set(1, { completedAt: done, rpe: 6 }), set(2, { completedAt: done, rpe: 5 }), set(3)], { liveLayout: 'standalone' });
    expect(screen.getByText('1 of 2 hard')).toBeTruthy();
  });

  it('writes last time once when both sides did the same', () => {
    const last = (side: string, ...reps: number[]) => reps.map((value) => ({ side, reps: value, durationSec: null, distanceM: null, addedLoadKg: 0, rpe: null, cluster: null }));
    const text = (...rows: object[]) => describePrevious(rows as Parameters<typeof describePrevious>[0], 'reps', true);
    expect(text(...last('left', 11, 12), ...last('right', 11, 12))).toBe('L/R 11, 12');
    expect(text(...last('left', 11, 11), ...last('right', 10, 10))).toBe('L 2×11  |  R 2×10');
    expect(text(...last('both', 8, 8, 7))).toBe('2×8, 1×7');
  });
});
