import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ComponentProps } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { analyzeVbtTrack, defaultConfigForExercise, LiveVbtTracker, MP } from '../../../domain/vbt';
import { generateSyntheticTrack } from '../../../domain/vbt/eval/syntheticGenerator';
import i18n from '../../../shared/i18n';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { VbtVideoOverlay } from '../components/VbtVideoOverlay';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  const makePath = () => ({
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    addCircle: jest.fn(),
  });
  return {
    Canvas: ({ children, ...props }: { children?: React.ReactNode }) => React.createElement(View, { testID: 'skia-canvas', ...props }, children),
    Path: (props: Record<string, unknown>) => React.createElement(View, { testID: 'skia-path', ...props }),
    Skia: { Path: { Make: makePath } },
  };
});

type PlayerListener = (payload: Record<string, unknown>) => void;

const mockVideoState = {
  lastSource: '' as string,
  lastSurfaceType: undefined as string | undefined,
  currentTime: 0,
  playbackRate: 1,
  muted: true,
  isPlaying: false,
  listeners: {} as Record<string, Set<PlayerListener>>,
  emit(event: string, payload: Record<string, unknown>) {
    const set = this.listeners[event];
    if (!set) return;
    for (const fn of set) fn(payload);
  },
  reset() {
    this.lastSource = '';
    this.lastSurfaceType = undefined;
    this.currentTime = 0;
    this.playbackRate = 1;
    this.muted = true;
    this.isPlaying = false;
    this.listeners = {};
  },
};

jest.mock('expo-video', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  return {
    useVideoPlayer: (source: string, setup?: (p: Record<string, unknown>) => void) => {
      mockVideoState.lastSource = source;
      const [player] = React.useState(() => {
        const instance = {
          loop: false,
          get muted() {
            return mockVideoState.muted;
          },
          set muted(v: boolean) {
            mockVideoState.muted = v;
          },
          timeUpdateEventInterval: 0.04,
          get currentTime() {
            return mockVideoState.currentTime;
          },
          set currentTime(sec: number) {
            mockVideoState.currentTime = sec;
          },
          get playbackRate() {
            return mockVideoState.playbackRate;
          },
          set playbackRate(r: number) {
            mockVideoState.playbackRate = r;
          },
          play: jest.fn(() => {
            mockVideoState.isPlaying = true;
            mockVideoState.emit('playingChange', { isPlaying: true });
          }),
          pause: jest.fn(() => {
            mockVideoState.isPlaying = false;
            mockVideoState.emit('playingChange', { isPlaying: false });
          }),
          addListener: jest.fn((event: string, cb: PlayerListener) => {
            if (!mockVideoState.listeners[event]) mockVideoState.listeners[event] = new Set();
            mockVideoState.listeners[event].add(cb);
            return {
              remove: () => {
                mockVideoState.listeners[event]?.delete(cb);
              },
            };
          }),
        };
        setup?.(instance);
        return instance;
      });
      return player;
    },
    VideoView: (props: { surfaceType?: string }) => {
      mockVideoState.lastSurfaceType = props.surfaceType;
      return React.createElement(View, { testID: 'expo-video-view' });
    },
  };
});

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);

function buildLiveSideViewSession(uptimeOffsetMs = 54_000_000) {
  const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
    {
      id: 'live_side_replay',
      archetype: 'pull_up',
      fps: 30,
      initialPauseSec: 0.8,
      reps: [
        { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 0.8, topPauseSec: 0.2, eccentricSec: 1.0, bottomPauseSec: 0.8, profile: 'sinusoid' },
        { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 1.0, topPauseSec: 0.2, eccentricSec: 1.1, bottomPauseSec: 0.6, profile: 'sinusoid' },
      ],
    },
    303,
  );
  const calib = {
    mode: 'two_point' as const,
    frameWidth: rawTrack.width,
    frameHeight: rawTrack.height,
    p1: { xNorm: 0.2, yNorm: 0.2 },
    p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
    knownLengthMm: 1000,
  };
  const cfg = defaultConfigForExercise('pull-up');
  const tracker = new LiveVbtTracker(calib, cfg);

  for (const frame of rawTrack.frames) {
    const sideLandmarks = frame.landmarks.map((lm, idx) =>
      idx === MP.rightShoulder || idx === MP.rightElbow || idx === MP.rightWrist || idx === MP.rightHip
        ? { ...lm, visibility: 0.15, presence: 0.15 }
        : lm,
    );
    tracker.pushFrame({
      ...frame,
      timestampMs: uptimeOffsetMs + frame.timestampMs,
      landmarks: sideLandmarks,
    });
  }

  const savedTrack = tracker.toRawTrack({ originMs: uptimeOffsetMs, videoDurationMs: rawTrack.durationMs });
  const analysis = analyzeVbtTrack(savedTrack, calib, cfg);
  return { savedTrack, analysis, rawTrackWithUptime: { ...rawTrack, frames: rawTrack.frames.map((f) => ({ ...f, timestampMs: f.timestampMs + uptimeOffsetMs })) } };
}

function Harness({
  videoUri,
  rawTrack,
  analysis,
  ...player
}: Omit<Partial<ComponentProps<typeof VbtVideoOverlay>>, 'rawTrack'> & {
  videoUri: string | null;
  rawTrack: ReturnType<typeof buildLiveSideViewSession>['savedTrack'];
  analysis: ReturnType<typeof buildLiveSideViewSession>['analysis'];
}) {
  const [timeMs, setTimeMs] = useState(0);
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <VbtVideoOverlay
          videoUri={videoUri}
          rawTrack={rawTrack}
          reps={analysis.reps}
          series={analysis.series}
          trackedPoint={analysis.trackedPoint}
          trackingTarget="anatomical"
          archetype="pull_up"
          currentTimeMs={timeMs}
          onTimeChange={setTimeMs}
          maxWidth={340}
          {...player}
        />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

beforeAll(async () => {
  // The shared mock makes a new value on every render; the real one lasts, and the trim bar reads the playhead from it.
  jest.requireMock('react-native-reanimated').useSharedValue = function useSharedValue(initial: unknown) {
    return useState(() => ({ value: initial }))[0];
  };
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  jest.clearAllMocks();
  mockVideoState.reset();
});

describe('VbtVideoOverlay realistic live-session playback', () => {
  it('renders saved original live video with TextureView, plays, advances frames, steps, and jumps reps', () => {
    const { savedTrack, analysis } = buildLiveSideViewSession();
    const videoUri = 'file:///app/vbt-videos/live-side-pullup.mp4';

    render(<Harness videoUri={videoUri} rawTrack={savedTrack} analysis={analysis} />);

    // Original video is mounted with TextureView so Skia skeleton & Reanimated zoom composite cleanly.
    expect(screen.getByTestId('expo-video-view')).toBeTruthy();
    expect(mockVideoState.lastSource).toBe(videoUri);
    expect(mockVideoState.lastSurfaceType).toBe('textureView');
    expect(screen.getByText(new RegExp(`^1/${savedTrack.frames.length}`))).toBeTruthy();

    // Press Play -> native video starts, timeUpdate advances frame well past 1/N.
    fireEvent.press(screen.getByRole('button', { name: t('vbt.play') }));
    expect(mockVideoState.isPlaying).toBe(true);

    act(() => {
      mockVideoState.currentTime = 2.0;
      mockVideoState.emit('timeUpdate', { currentTime: 2.0 });
    });
    expect(screen.getByText('2.00s')).toBeTruthy();
    expect(screen.queryByText(new RegExp(`^1/${savedTrack.frames.length}`))).toBeNull();

    // Change speed to 0.5x and verify native playbackRate updates.
    fireEvent.press(screen.getByRole('button', { name: '0.5×' }));
    expect(mockVideoState.playbackRate).toBe(0.5);

    // Toggle audio mute/unmute.
    fireEvent.press(screen.getByRole('button', { name: t('vbt.unmute') }));
    expect(mockVideoState.muted).toBe(false);

    // Pause, step +1 frame, then jump to next rep.
    fireEvent.press(screen.getByRole('button', { name: t('vbt.pause') }));
    expect(mockVideoState.isPlaying).toBe(false);

    const beforeStepSec = mockVideoState.currentTime;
    fireEvent.press(screen.getByRole('button', { name: t('vbt.nextFrame') }));
    expect(mockVideoState.currentTime).toBeGreaterThan(beforeStepSec);

    fireEvent.press(screen.getByRole('button', { name: t('vbt.nextRep') }));
    expect(analysis.reps.length).toBe(2);
    expect(mockVideoState.currentTime).toBeCloseTo(analysis.reps[1].startMs / 1000, 1);
  });

  it('repairs and plays legacy live tracks that stored raw elapsedRealtime() timestamps', () => {
    const { rawTrackWithUptime, analysis } = buildLiveSideViewSession(48_500_000);
    render(<Harness videoUri={null} rawTrack={rawTrackWithUptime} analysis={analysis} />);

    // Step forward multiple frames -> must advance past frame 1/N instead of staying frozen!
    fireEvent.press(screen.getByRole('button', { name: t('vbt.nextFrame') }));
    fireEvent.press(screen.getByRole('button', { name: t('vbt.nextFrame') }));
    expect(screen.getByText(new RegExp(`^3/${rawTrackWithUptime.frames.length}`))).toBeTruthy();
  });

  it('falls back cleanly to skeleton-only playback when a video file reports a playback error', () => {
    const { savedTrack, analysis } = buildLiveSideViewSession();
    render(<Harness videoUri="file:///app/vbt-videos/corrupt.mp4" rawTrack={savedTrack} analysis={analysis} />);

    expect(screen.getByTestId('expo-video-view')).toBeTruthy();

    act(() => {
      mockVideoState.emit('statusChange', { status: 'error' });
    });

    expect(screen.queryByTestId('expo-video-view')).toBeNull();
    expect(screen.getByText(t('vbt.videoMissingSkeletonOnly'))).toBeTruthy();
  });
});

describe('VbtVideoOverlay in full screen', () => {
  const press = (key: string, options?: Record<string, unknown>) => fireEvent.press(screen.getByRole('button', { name: String(t(key, options)) }));

  /** The player in full screen, with the playhead at `atSec`. */
  function openFullscreen(props: Omit<Partial<ComponentProps<typeof VbtVideoOverlay>>, 'rawTrack'>) {
    const { savedTrack, analysis } = buildLiveSideViewSession();
    const element = (extra: typeof props = {}) => <Harness videoUri="file:///app/vbt-videos/set.mp4" rawTrack={savedTrack} analysis={analysis} {...props} {...extra} />;
    const view = render(element());
    press('vbt.expandPlayer');
    return { analysis, savedTrack, update: (extra: typeof props) => view.rerender(element(extra)) };
  }
  const playTo = (sec: number) => act(() => {
    mockVideoState.currentTime = sec;
    mockVideoState.emit('timeUpdate', { currentTime: sec });
  });

  it('trims from the playhead and closes the bar once the trim is saved', async () => {
    const onApplyTrim = jest.fn(async () => true);
    openFullscreen({ onApplyTrim });
    press('vbt.trimButton');
    expect(screen.queryByText(t('vbt.trimResetsEditsNote'))).toBeNull();
    playTo(1);
    press('vbt.trimSetIn');
    playTo(3);
    press('vbt.trimSetOut');
    press('vbt.trimApply');
    expect(onApplyTrim).toHaveBeenCalledWith(1000, 3000);
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: t('vbt.trimApply') })).toBeNull();
  });

  it('keeps the bar and the chosen start when the trim is not saved', async () => {
    const onApplyTrim = jest.fn(async () => false);
    openFullscreen({ onApplyTrim, trimResetsEdits: true });
    press('vbt.trimButton');
    expect(screen.getByText(t('vbt.trimResetsEditsNote'))).toBeTruthy();
    playTo(1);
    press('vbt.trimSetIn');
    press('vbt.trimApply');
    await act(async () => undefined);
    expect(screen.getByRole('button', { name: t('vbt.trimApply') })).toBeTruthy();
    expect(screen.getByText(/^1\.00s – /)).toBeTruthy();
  });

  it('resets a saved trim through the page, and an unsaved one in place', async () => {
    const onApplyTrim = jest.fn(async () => true);
    const { update } = openFullscreen({ onApplyTrim });
    press('vbt.trimButton');
    playTo(1);
    press('vbt.trimSetIn');
    press('vbt.trimReset');
    expect(onApplyTrim).not.toHaveBeenCalled();
    expect(screen.getByText(/^0\.00s – /)).toBeTruthy();
    update({ trimStartMs: 1000, trimEndMs: 3000 });
    press('vbt.trimReset');
    expect(onApplyTrim).toHaveBeenCalledWith(null, null);
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: t('vbt.trimApply') })).toBeNull();
  });

  it('does not answer taps on the trim bar while a change is being saved', () => {
    const onApplyTrim = jest.fn(async () => true);
    openFullscreen({ onApplyTrim, recomputing: true });
    press('vbt.trimButton');
    expect(screen.getByRole('button', { name: t('vbt.trimApply') })).toBeDisabled();
    press('vbt.trimApply');
    expect(onApplyTrim).not.toHaveBeenCalled();
  });

  it('shows the message with Undo', () => {
    const onToastAction = jest.fn();
    const onToastHide = jest.fn();
    openFullscreen({ toastMessage: 'Rep #1 excluded', toastActionLabel: 'Undo', onToastAction, onToastHide });
    expect(screen.getByText('Rep #1 excluded')).toBeTruthy();
    fireEvent.press(screen.getByText('Undo'));
    expect(onToastAction).toHaveBeenCalledTimes(1);
    expect(onToastHide).toHaveBeenCalled();
  });
});
