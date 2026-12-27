import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import VbtSessionDetailScreen from '../vbt/session/[id]';
import { analyzeVbtTrack, defaultConfigForExercise } from '../../src/domain/vbt';
import { generateSyntheticTrack } from '../../src/domain/vbt/eval/syntheticGenerator';
import type { VbtVideoOverlay } from '../../src/features/vbt/components/VbtVideoOverlay';
import i18n from '../../src/shared/i18n';
import { ThemeProvider } from '../../src/shared/theme/ThemeProvider';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useLocalSearchParams: () => ({ id: 'v1' }),
    useSegments: () => ['vbt', 'session', 'v1'],
    useFocusEffect: (callback: () => void) => React.useEffect(callback, [callback]),
  };
});
// The player has its own tests: here only what the page gives it and how the page answers.
const mockPlayer: { props: ComponentProps<typeof VbtVideoOverlay> | null } = { props: null };
jest.mock('../../src/features/vbt/components/VbtVideoOverlay', () => ({
  VbtVideoOverlay: (props: ComponentProps<typeof VbtVideoOverlay>) => { mockPlayer.props = props; return null; },
}));
jest.mock('../../src/features/vbt/components/VbtCharts', () => ({ PositionVelocityCurve: () => null, RepVelocityAndLossCharts: () => null, RomAndDurationChart: () => null }));
jest.mock('../../src/features/vbt/components/PinpointTargetCanvas', () => ({ PinpointTargetCanvas: () => null }));
jest.mock('../../src/features/vbt/components/BodyPartSelector', () => ({ BodyPartSelector: () => null }));
jest.mock('../../src/features/vbt/videoRunner', () => ({ vbtVisionAvailable: false, extractVbtPreviewFrame: jest.fn() }));
jest.mock('../../src/features/vbt/shareVbt', () => ({ shareVbtExport: jest.fn(), shareVbtVideo: jest.fn() }));
jest.mock('../../src/features/vbt/storage', () => ({
  cleanVbtPreviewCache: jest.fn(), formatStorageBytes: () => '0 B', getVbtFileSizeBytes: () => 0, readVbtTrackJson: jest.fn(), vbtVideoExists: () => false,
}));
jest.mock('../../src/features/vbt/repository', () => ({
  applyVbtResultToSet: jest.fn(), deleteVbtSession: jest.fn(), deleteVbtSessionVideoOnly: jest.fn(), saveVbtExerciseConfig: jest.fn(),
  getVbtExerciseConfig: jest.fn(), getVbtSession: jest.fn(), recomputeStoredVbtSession: jest.fn(),
}));
const repository = jest.requireMock('../../src/features/vbt/repository') as Record<'getVbtExerciseConfig' | 'getVbtSession' | 'recomputeStoredVbtSession', jest.Mock>;
const storage = jest.requireMock('../../src/features/vbt/storage') as { readVbtTrackJson: jest.Mock };

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const t = (key: string, options?: Record<string, unknown>) => String(i18n.t(key, options));
const player = () => mockPlayer.props!;

const rep = { classification: 'strict_full_rom', displacementM: 0.54, concentricSec: 0.8, topPauseSec: 0.2, eccentricSec: 1, bottomPauseSec: 0.8, profile: 'sinusoid' } as const;
const { rawTrack } = generateSyntheticTrack({ id: 'page', archetype: 'pull_up', fps: 30, initialPauseSec: 0.8, reps: [rep, rep] }, 7);
const config = defaultConfigForExercise('pull-up');
const calibration = { mode: 'none' as const, frameWidth: rawTrack.width, frameHeight: rawTrack.height };

/** The page over a stored session whose saves work like the real ones. */
async function openPage() {
  const first = analyzeVbtTrack(rawTrack, calibration, config);
  let stored = {
    id: 'v1', exerciseId: 'pull-up', exerciseName: 'Pull-up', archetype: first.archetype, trackedPoint: first.trackedPoint, filterMethod: first.filterMethod,
    calibrationMode: 'none', calibrationValidity: 'uncalibrated', pixelsPerMeter: null, recordedAt: new Date(2026, 11, 27), durationMs: rawTrack.durationMs,
    trimStartMs: null as number | null, trimEndMs: null as number | null, reps: first.reps, strictRepCount: first.strictRepCount, partialRepCount: 0,
    velocityLossPct: first.setVelocityLossPct, qualityScore: 90, qualityFlags: [], fpsMeasured: 30, isVariableFrameRate: false, videoUri: null, videoFileName: null, trackFileName: 't.json', setId: null,
  };
  repository.getVbtSession.mockImplementation(async () => stored);
  repository.getVbtExerciseConfig.mockResolvedValue(config);
  storage.readVbtTrackJson.mockResolvedValue(rawTrack);
  repository.recomputeStoredVbtSession.mockImplementation(async (_id, calib, cfg, manual, options) => {
    const analysis = analyzeVbtTrack(rawTrack, calib, cfg, manual, options);
    stored = { ...stored, reps: analysis.reps, trimStartMs: options.trimStartMs, trimEndMs: options.trimEndMs };
    return analysis;
  });
  render(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider><VbtSessionDetailScreen /></ThemeProvider></SafeAreaProvider>);
  await screen.findByRole('button', { name: t('vbt.trimButton') });
}
const expand = (open: boolean) => act(async () => player().onExpandedChange!(open));

beforeAll(async () => { await i18n.changeLanguage('en'); });
beforeEach(() => { jest.clearAllMocks(); mockPlayer.props = null; });

describe('VBT session page with the player in full screen', () => {
  it('sends messages to the player only, with an Undo that brings the rep back', async () => {
    await openPage();
    await expand(true);
    await act(async () => player().onToggleExcludeRep!(1, true));
    const message = t('vbt.repExcludedToast', { index: 1 });
    expect(player().toastMessage).toBe(message);
    expect(player().toastActionLabel).toBe(t('dailyGoals.undo'));
    expect(player().trimResetsEdits).toBe(true);
    expect(screen.queryByText(message)).toBeNull();
    await act(async () => { player().onToastAction!(); player().onToastHide!(); });
    expect(player().reps.some((item) => item.excluded)).toBe(false);
    expect(player().toastMessage).toBe(t('vbt.repRestoredToast', { index: 1 }));
    expect(player().toastActionLabel).toBeUndefined();
  });

  it('closes the message when full screen closes, and shows messages on the page again', async () => {
    await openPage();
    await expand(true);
    await act(async () => player().onToggleExcludeRep!(1, true));
    await expand(false);
    expect(player().toastMessage).toBeNull();
    expect(player().onToastAction).toBeUndefined();
    await act(async () => player().onToggleExcludeRep!(1, false));
    expect(screen.getByText(t('vbt.repRestoredToast', { index: 1 }))).toBeTruthy();
  });

  it('saves a trim, and refuses one that is too short', async () => {
    await openPage();
    await expand(true);
    let saved: boolean | undefined;
    await act(async () => { saved = await player().onApplyTrim!(1000, 1100); });
    expect(saved).toBe(false);
    expect(player().toastMessage).toBe(t('vbt.trimTooShort'));
    expect(repository.recomputeStoredVbtSession).not.toHaveBeenCalled();
    await act(async () => { saved = await player().onApplyTrim!(500, 3000); });
    expect(saved).toBe(true);
    expect([player().trimStartMs, player().trimEndMs]).toEqual([500, 3000]);
    expect(player().toastMessage).toBe(t('vbt.trimApplied'));
  });

  it.each([['an error', () => Promise.reject(new Error('disk full'))], ['a missing recording', () => Promise.resolve(null)]])('says so and changes nothing when saving fails with %s', async (_name, fail) => {
    await openPage();
    await expand(true);
    repository.recomputeStoredVbtSession.mockImplementation(fail);
    const before = player().reps;
    await act(async () => player().onToggleExcludeRep!(1, true));
    expect(player().toastMessage).toBe(t('vbt.changeNotSaved'));
    expect(player().toastActionLabel).toBeUndefined();
    let saved: boolean | undefined;
    await act(async () => { saved = await player().onApplyTrim!(500, 3000); });
    expect(saved).toBe(false);
    expect(player().reps).toBe(before);
    expect(player().trimStartMs).toBeNull();
    expect(player().recomputing).toBe(false);
    // The same on the page itself.
    await expand(false);
    await act(async () => player().onToggleExcludeRep!(1, true));
    expect(screen.getByText(t('vbt.changeNotSaved'))).toBeTruthy();
  });

  it('never takes the unsaved start and end of the page for a saved trim', async () => {
    await openPage();
    fireEvent.press(screen.getByRole('button', { name: t('vbt.trimButton') }));
    expect(player()).toMatchObject({ trimEditing: true, trimStartMs: 0 });
    await expand(true);
    expect(player()).toMatchObject({ trimEditing: false, trimStartMs: null, trimEndMs: null });
    await expand(false);
    expect(player()).toMatchObject({ trimEditing: true, trimStartMs: 0 });
  });
});
