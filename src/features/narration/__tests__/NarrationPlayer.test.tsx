import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import * as Speech from 'expo-speech';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { playBeep } from '../../../shared/audio/beeps';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { NarrationPlayer } from '../NarrationPlayer';

jest.mock('../../exercises/ReferenceLinkSheet', () => ({ openReferenceVideo: jest.fn() }));
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('expo-speech', () => ({ stop: jest.fn(async () => {}), speak: jest.fn(), isSpeakingAsync: jest.fn(async () => false) }));
jest.mock('../../../shared/audio/beeps', () => ({
  BEEP_TONES: ['none', 'soft', 'tick', 'sharp', 'double', 'go', 'bell', 'done'],
  isBeepTone: (v: unknown) => typeof v === 'string' && ['none', 'soft', 'tick', 'sharp', 'double', 'go', 'bell', 'done'].includes(v),
  playBeep: jest.fn(),
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

function show(workVoice: boolean) {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <NarrationPlayer title="Session" draftKey="test.narration" exitHref="/" onSave={jest.fn()}
          drills={[{ name: 'Plank', cue: null, demoUrl: null, rounds: 1 }]}
          prepVoice={false} workVoice={workVoice}
          segments={[{ kind: 'prep', stepIndex: 0, durationSec: 2 },
            { kind: 'work', stepIndex: 0, durationSec: 8, mode: 'hold', round: 1, side: null, reps: null }]} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
}

beforeAll(() => { void i18n.changeLanguage('en'); });
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); });
afterEach(() => { jest.useRealTimers(); });

it.each([true, false])('starts after the beep-only preparation, with work speech %s', async (workVoice) => {
  show(workVoice);
  expect(playBeep).toHaveBeenCalledWith('tick');
  expect(Speech.speak).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(screen.getByText('Hold')).toBeTruthy();
  expect(playBeep).toHaveBeenCalledWith('go');
  if (workVoice) expect(Speech.speak).toHaveBeenCalledWith('Plank', expect.anything());
  else expect(Speech.speak).not.toHaveBeenCalled();
});

it('waits for confirmation before resting and records the edited reps', async () => {
  const onSegmentDone = jest.fn();
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <NarrationPlayer title="Session" draftKey="test.timed.reps" exitHref="/" onSave={jest.fn()}
          drills={[{ name: 'Pull-up', cue: null, demoUrl: null, rounds: 2 }]}
          initialVoice={false} editablePrescription alternatingSides checkPairs={false} onSegmentDone={onSegmentDone}
          segments={[
            { kind: 'work', stepIndex: 0, mode: 'reps', durationSec: null, round: 1, side: 'left', reps: 3, setIds: ['left'] },
            { kind: 'rest', stepIndex: 0, durationSec: 10, brief: true },
            { kind: 'work', stepIndex: 0, mode: 'reps', durationSec: null, round: 2, side: 'right', reps: 3, setIds: ['right'] },
          ]} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );

  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(screen.getByText('3 reps')).toBeTruthy();
  expect(screen.getByText('Left side')).toBeTruthy();
  expect(screen.queryByLabelText('Skip')).toBeNull();
  expect(onSegmentDone).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText('Edit prescription'));
  fireEvent.press(screen.getByLabelText('Reps +'));
  fireEvent.press(screen.getAllByLabelText('Close')[0]);
  expect(screen.getByText('4 reps')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Done'));
  expect(onSegmentDone).toHaveBeenCalledWith(expect.objectContaining({ reps: 4, side: 'left', setIds: ['left'] }));
  expect(screen.getByText('Rest')).toBeTruthy();
  expect(screen.getByText('Next up: Right side')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(10_000); });
  expect(screen.getByText('3 reps')).toBeTruthy();
  expect(screen.getByText('Right side')).toBeTruthy();
});

it('omits the exercise name from prep and work speech when announceExercise is false', async () => {
  (Speech.speak as jest.Mock).mockImplementation((_text: string, opts?: { onDone?: () => void }) => { opts?.onDone?.(); });
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <NarrationPlayer title="Session" draftKey="test.no.name" exitHref="/" onSave={jest.fn()}
          drills={[{ name: 'Pull-up', cue: null, demoUrl: null, rounds: 3 }]}
          announceExercise={false}
          segments={[
            { kind: 'prep', stepIndex: 0, durationSec: 2 },
            { kind: 'work', stepIndex: 0, mode: 'reps', durationSec: null, round: 2, side: 'left', reps: 8, setIds: ['s1'] },
          ]} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );

  await act(async () => { await Promise.resolve(); });
  expect(Speech.speak).toHaveBeenCalledWith('Get ready: set 2 of 3', expect.anything());
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(Speech.speak).toHaveBeenCalledWith('Left side. 8 repetitions', expect.anything());
});

it('supports halfway cues, hold pace ticks, speechRate, restVoice=false, and live settings', async () => {
  (Speech.speak as jest.Mock).mockImplementation((_text: string, opts?: { onDone?: () => void }) => { opts?.onDone?.(); });
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <NarrationPlayer
          title="Session"
          draftKey="test.rich.config"
          exitHref="/"
          onSave={jest.fn()}
          drills={[{ name: 'Hollow Hold', cue: null, demoUrl: null, rounds: 1 }]}
          speechRate={1.15}
          restVoice={false}
          halfwayCue
          holdPaceSec={5}
          countdownSec={3}
          showSettings
          segments={[
            { kind: 'work', stepIndex: 0, mode: 'hold', durationSec: 20, round: 1, side: null, reps: null },
            { kind: 'rest', stepIndex: 0, durationSec: 15 },
          ]}
        />
      </ThemeProvider>
    </SafeAreaProvider>,
  );

  await act(async () => { await Promise.resolve(); });
  expect(Speech.speak).toHaveBeenCalledWith('Hollow Hold', expect.objectContaining({ rate: 1.15 }));

  // Advance 5s -> first pace tick at 15s left
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(playBeep).toHaveBeenCalledWith('tick');

  // Advance another 5s -> halfway at 10s left (bell + Halfway)
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(playBeep).toHaveBeenCalledWith('bell');
  expect(Speech.speak).toHaveBeenCalledWith('Halfway', expect.objectContaining({ rate: 1.15 }));

  // Live settings button pauses and opens the narration settings sheet
  fireEvent.press(screen.getByLabelText('Narration settings'));
  expect(screen.getByText('Voice & announcements')).toBeTruthy();
  expect(screen.getByText('Beeps, holds & countdown')).toBeTruthy();
});

it('repeats the first-set prep after leaving on the first work timer, and restarts prep on back', async () => {
  const segments = [
    { kind: 'prep' as const, stepIndex: 0, durationSec: 3 },
    { kind: 'work' as const, stepIndex: 0, durationSec: 20, mode: 'hold' as const, round: 1, side: null, reps: null, setIds: ['s1'] },
  ];
  const player = () => (
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <NarrationPlayer
          title="Session"
          draftKey="test.repeat.prep"
          exitHref="/"
          onSave={jest.fn()}
          drills={[{ name: 'Plank', cue: null, demoUrl: null, rounds: 1 }]}
          initialVoice={false}
          segments={segments}
        />
      </ThemeProvider>
    </SafeAreaProvider>
  );

  const first = render(player());
  expect(screen.getByText('Get ready')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(3000); });
  expect(screen.getByText('Hold')).toBeTruthy();

  // Pressing Previous on the first work segment restarts the initial prep countdown.
  fireEvent.press(screen.getByLabelText('Previous'));
  expect(screen.getByText('Get ready')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(3000); });
  expect(screen.getByText('Hold')).toBeTruthy();

  // Unmounting directly from the first work timer (e.g. hardware back) must not skip prep on re-entry.
  first.unmount();

  const second = render(player());
  expect(screen.getByText('Get ready')).toBeTruthy();
  second.unmount();
});

it('pauses on hardware back, resumes on keep going, and previews upcoming set during rest', async () => {
  let backHandler: (() => boolean) | null = null;
  const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    backHandler = handler as () => boolean;
    return { remove: jest.fn() };
  });

  try {
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <NarrationPlayer
            title="Session"
            draftKey="test.back.and.preview"
            exitHref="/"
            onSave={jest.fn()}
            drills={[{ name: 'Pull-up', cue: null, demoUrl: null, rounds: 2 }]}
            initialVoice={false}
            segments={[
              { kind: 'work', stepIndex: 0, mode: 'hold', durationSec: 20, round: 1, side: null, reps: null, setIds: ['s1'] },
              { kind: 'rest', stepIndex: 0, durationSec: 15 },
              { kind: 'work', stepIndex: 0, mode: 'reps', durationSec: null, round: 2, side: null, reps: 10, setIds: ['s2'] },
            ]}
          />
        </ThemeProvider>
      </SafeAreaProvider>,
    );

    expect(screen.getByLabelText('Pause')).toBeTruthy();

    // Hardware back opens the End sheet and pauses the running hold timer.
    act(() => { backHandler?.(); });
    expect(screen.getByText('End this session?')).toBeTruthy();
    expect(screen.getByLabelText('Resume')).toBeTruthy();

    // Keeping going closes the End sheet and resumes the timer.
    fireEvent.press(screen.getByText('Keep going'));
    expect(screen.getByLabelText('Pause')).toBeTruthy();

    // Skipping into rest previews the upcoming set's target and round.
    fireEvent.press(screen.getByLabelText('Skip'));
    expect(screen.getByText('Rest')).toBeTruthy();
    expect(screen.getByText('10 reps')).toBeTruthy();
    expect(screen.getByText('Round 2 of 2')).toBeTruthy();
  } finally {
    spy.mockRestore();
  }
});
