import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { ExerciseCard } from '../ExerciseCard';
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
  id: `s${index}`, index, kind: 'working', reps: 8, durationSec: null, distanceM: null, addedLoadKg: 60, rpe: null, rir: null,
  side: 'both', pairId: null, tempo: null, restSec: null, targetRpe: null, formRating: null, romRating: null, note: null,
  bands: [], assistKg: null, completedAt: null, clipCount: 0, poseCount: 0, ...patch,
}) as unknown as SessionSet;

const exercise = (sets: SessionSet[]) => ({
  entryId: 'e1', exerciseId: 'bench', name: 'Bench', metric: 'reps_load', sets, notes: null, groupId: null, block: null, mobility: false,
}) as unknown as SessionExercise;

function show(sets: SessionSet[], props: Partial<Parameters<typeof ExerciseCard>[0]> = {}) {
  const onComplete = jest.fn();
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ThemeProvider>
        <ExerciseCard
          exercise={exercise(sets)}
          collapsed={false}
          onToggleCollapsed={jest.fn()}
          onChange={jest.fn(async () => undefined)}
          onSetValue={jest.fn()}
          onComplete={onComplete}
          onAddSet={jest.fn()}
          onSetOptions={jest.fn()}
          onUncomplete={jest.fn()}
          onRemoveSet={jest.fn()}
          showRpe
          onRpe={jest.fn()}
          onOptions={jest.fn()}
          onToggleWarmup={jest.fn()}
          onFormRating={jest.fn()}
          {...props}
        />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  return { onComplete };
}

describe('ExerciseCard table rows', () => {
  beforeAll(async () => { await i18n.changeLanguage('en'); });
  // The theme reads the font scale from this simulation hook, so every test states it.
  const fontScale = (value: number) => { (globalThis as { __fontScale?: number }).__fontScale = value; };
  beforeEach(() => fontScale(1));
  afterAll(() => { delete (globalThis as { __fontScale?: number }).__fontScale; });

  it('opens only the set to do next, with one row per set', () => {
    show([set(1, { completedAt: new Date(), rpe: 8, formRating: 4 }), set(2), set(3)]);
    // Closed rows are buttons; the set to do next (2) is open, so its value is the editable field of its one row.
    expect(screen.getAllByRole('button', { name: /^Set [13] ·/ })).toHaveLength(2);
    expect(screen.getAllByLabelText('Set 2 options')).toHaveLength(1);
    // Each closed row has its own check box: a done one and a not-done one, plus the open set's complete button.
    expect(screen.getAllByLabelText('Set completed')).toHaveLength(1);
    expect(screen.getAllByLabelText('Complete set')).toHaveLength(2);
  });

  it('projects open and completed working sets even without a total goal', () => {
    show([set(1, { completedAt: new Date() }), set(2, { reps: 7 }), set(3, { kind: 'warmup' })]);
    expect(screen.getByText(/Planned total · 15/)).toBeTruthy();
  });

  it('omits the recorded rating from the folded set when ratings are hidden', () => {
    show([set(1, { completedAt: new Date(), rpe: 8, formRating: 4 }), set(2)], { showRatings: false });
    expect(screen.getByRole('button', { name: /^Set 1 ·/ }).props.accessibilityLabel).not.toMatch(/RPE|form/i);
  });

  it('passes the entered number of copies in one action', () => {
    const addCopies = jest.fn();
    show([set(1)], { onAddWarmup: jest.fn(), onAddCopies: addCopies });
    fireEvent.press(screen.getByLabelText(i18n.t('logger.addMore')));
    // A sheet, not a menu under the card (which opened behind the bottom bar), and no keyboard for the number.
    fireEvent.press(screen.getByRole('button', { name: '5' }));
    fireEvent.press(screen.getByText(i18n.t('logger.addCopiesCount', { count: 5 })));
    expect(addCopies).toHaveBeenCalledWith(5);
    expect(screen.queryByText(i18n.t('logger.addWarmup'))).toBeNull();
  });

  it('adds a warm-up from the same sheet, without copies when there is no set to copy', () => {
    const addWarmup = jest.fn();
    show([], { onAddWarmup: addWarmup, onAddCopies: jest.fn() });
    fireEvent.press(screen.getByLabelText(i18n.t('logger.addMore')));
    expect(screen.queryByText(i18n.t('logger.copiesOfLast'))).toBeNull();
    fireEvent.press(screen.getByText(i18n.t('logger.addWarmup')));
    expect(addWarmup).toHaveBeenCalledTimes(1);
  });

  it('opens and closes a row on tap', () => {
    show([set(1, { completedAt: new Date(), rpe: 8, formRating: 4 }), set(2), set(3)]);
    fireEvent.press(screen.getByRole('button', { name: /^Set 3 ·/ }));
    expect(screen.getAllByLabelText('Set 3 options')).toHaveLength(1);
    fireEvent.press(screen.getAllByRole('button', { name: /Fold or open this set$/ }).at(-1)!);
    expect(screen.queryAllByLabelText('Set 3 options')).toHaveLength(0);
  });

  it('keeps a done set open until its form is rated', () => {
    show([set(1, { completedAt: new Date(), rpe: 8 }), set(2, { completedAt: new Date(), rpe: 8, formRating: 4 }), set(3)]);
    // Set 2 is the last one done and rated: closed. Set 1 is not the last done: closed. Set 3 is next: open.
    expect(screen.queryAllByLabelText('Set 1 options')).toHaveLength(0);
    expect(screen.queryAllByLabelText('Set 2 options')).toHaveLength(0);
    expect(screen.getAllByLabelText('Set 3 options')).toHaveLength(1);
  });

  it('opens the last done set while its form is missing', () => {
    show([set(1, { completedAt: new Date(), rpe: 8 }), set(2)]);
    expect(screen.getAllByLabelText('Set 1 options')).toHaveLength(1);
    // Both open sets carry a gauge.
    expect(screen.getAllByTestId('set-gauge', { includeHiddenElements: true })).toHaveLength(2);
  });

  it('shows the set in the row values', () => {
    show([set(1, { completedAt: new Date(), rpe: 7.5, formRating: 4, reps: 9, addedLoadKg: 62.5 })]);
    expect(screen.getByRole('button', { name: /^Set 1 · 9 reps · \+62\.5 kg · RPE 7\.5/ })).toBeTruthy();
    expect(screen.getByText('RPE 7.5 · F 4')).toBeTruthy();
  });

  it('completes a not-done row from its check box', () => {
    const { onComplete } = show([set(1, { completedAt: new Date(), rpe: 8, formRating: 4 }), set(2), set(3)]);
    fireEvent.press(screen.getAllByLabelText('Complete set')[1]);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete.mock.calls[0][0].id).toBe('s3');
  });

  it('keeps the large-text layout at very large font sizes', () => {
    fontScale(2);
    show([set(1, { completedAt: new Date(), rpe: 8, formRating: 4 }), set(2), set(3)]);
    expect(screen.queryAllByRole('button', { name: /^Set [123]/ }).filter((node) => node.props.accessibilityState?.expanded !== undefined)).toHaveLength(0);
  });

  it('switches a set between working and warm-up from its numbered circle', () => {
    const onToggleWarmup = jest.fn();
    show([set(1, { completedAt: new Date(), rpe: 8, formRating: 4 }), set(2), set(3)], { onToggleWarmup });
    fireEvent.press(screen.getByLabelText('Set 3, tap to mark as warm-up'));
    expect(onToggleWarmup).toHaveBeenCalledTimes(1);
    expect(onToggleWarmup.mock.calls[0][0].id).toBe('s3');
  });

  it('opens one completed set at a time for editing reps and load', () => {
    show([
      set(1, { completedAt: new Date(), reps: 20, addedLoadKg: 12.5 }),
      set(2, { completedAt: new Date() }),
    ], { editDone: true });
    expect(screen.queryByLabelText('Reps +, set 1')).toBeNull();
    expect(screen.getByText('20 reps · +12.5 kg')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: /^Set 1 ·/ }));
    expect(screen.getByLabelText('Reps +, set 1')).toBeTruthy();
    expect(screen.getByLabelText('Added load in kilograms +, set 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy();
    expect(screen.queryByLabelText('Reps +, set 2')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: /^Set 2 ·/ }));
    expect(screen.queryByLabelText('Reps +, set 1')).toBeNull();
    expect(screen.getByLabelText('Reps +, set 2')).toBeTruthy();
  });
});

describe('progression suggestions and tempo', () => {
  const last = { workoutStartedAt: new Date(2026, 11, 20), warmups: [], sets: [{ ...set(1), tempo: '30X0' }, { ...set(2), tempo: '30X0' }] };
  const props = { liveLayout: 'standalone' as const, previous: last, progressionRule: { method: 'tempo' as const } };
  const t = i18n.t.bind(i18n);

  it('offers the next tempo in one tap until the sets have it', () => {
    const onApplyTempo = jest.fn();
    show([set(1, { tempo: '30X0' }), set(2, { tempo: '30X0' })], { ...props, onApplyTempo });
    fireEvent.press(screen.getByRole('button', { name: t('tempo.use', { value: '40X0' }) }));
    expect(onApplyTempo).toHaveBeenCalledWith('40X0');
    screen.unmount();
    show([set(1, { tempo: '40X0' }), set(2, { tempo: '40X0' })], { ...props, onApplyTempo });
    expect(screen.queryByRole('button', { name: t('tempo.use', { value: '40X0' }) })).toBeNull();
  });

  it('says nothing about the next step when suggestions are off, but keeps last time and the tempo', () => {
    show([set(1, { tempo: '30X0' }), set(2, { tempo: '30X0' })], { ...props, suggestions: false, onApplyTempo: jest.fn() });
    expect(screen.queryByText(t('progRules.cues.slowTempoNext', { tempo: '40X0' }))).toBeNull();
    expect(screen.queryByRole('button', { name: t('tempo.use', { value: '40X0' }) })).toBeNull();
    expect(screen.getByText(/2×8 \(30X0\)/)).toBeTruthy();
    expect(screen.getAllByText(new RegExp(t('tempo.value', { value: '30X0' }))).length).toBeGreaterThan(0);
  });
});
