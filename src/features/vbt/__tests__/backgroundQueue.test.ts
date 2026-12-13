import { defaultConfigForExercise } from '../../../domain/vbt';
import { generateSyntheticTrack } from '../../../domain/vbt/eval/syntheticGenerator';
import {
  cancelVbtJob,
  clearFinishedVbtJobs,
  enqueueVbtJob,
  getVbtBackgroundJobs,
  resetVbtBackgroundQueueForTests,
  retryVbtJob,
} from '../backgroundQueue';
import * as repository from '../repository';
import * as videoRunner from '../videoRunner';

jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(async () => ({ granted: false })),
  scheduleNotificationAsync: jest.fn(async () => 'notif-id'),
}));
jest.mock('../storage', () => ({
  copyVbtVideo: jest.fn(async () => undefined),
  getVbtVideoFile: jest.fn((name: string) => ({ uri: `file:///vbt-videos/${name}` })),
  deleteVbtFiles: jest.fn(),
  cleanVbtPreviewCache: jest.fn(() => 0),
}));
jest.mock('../repository', () => ({
  saveVbtSession: jest.fn(async () => 'session-saved-1'),
  saveVbtExerciseConfig: jest.fn(async () => undefined),
  replaceVbtSessionTrackAndRecompute: jest.fn(async () => null),
}));
jest.mock('../videoRunner', () => ({
  runVbtVideoInference: jest.fn(),
  cancelVbtVideoInference: jest.fn(),
}));

const sampleTrack = generateSyntheticTrack(
  {
    id: 'bg_test',
    archetype: 'pull_up',
    fps: 60,
    reps: [
      {
        classification: 'strict_full_rom',
        displacementM: 0.55,
        concentricSec: 0.9,
        topPauseSec: 0.15,
        eccentricSec: 1.2,
        bottomPauseSec: 0.8,
        profile: 'sinusoid',
      },
    ],
  },
  42,
).rawTrack;

function baseJobInput(name = 'Weighted Pull-up') {
  return {
    exerciseId: 'weighted-pull-up',
    exerciseName: name,
    sourceVideoUri: 'file:///picked/clip.mp4',
    importedTrack: null,
    calibrationInput: { mode: 'none' as const, frameWidth: 720, frameHeight: 1280 },
    config: {
      ...defaultConfigForExercise('weighted-pull-up'),
      id: 'cfg-1',
      exerciseId: 'weighted-pull-up',
      enabled: true,
      isDefaultSeeded: false,
    },
    inferenceOptions: { maxFps: 30, trackEquipment: false },
    externalLoadKg: 15,
    bodyweightKg: 75,
    netLoadKg: 90,
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  resetVbtBackgroundQueueForTests();
  jest.clearAllMocks();
});

describe('VBT background processing queue', () => {
  it('processes queued videos sequentially, updates progress, and saves sessions', async () => {
    let resolveFirst!: (track: typeof sampleTrack) => void;
    let firstProgress: ((p: { stage: string; doneFrames: number; estimatedTotalFrames: number }) => void) | undefined;

    (videoRunner.runVbtVideoInference as jest.Mock)
      .mockImplementationOnce((_uri, _opts, onProgress) => {
        firstProgress = onProgress;
        return new Promise((res) => {
          resolveFirst = res;
        });
      })
      .mockImplementationOnce(async () => sampleTrack);

    const id1 = enqueueVbtJob(baseJobInput('Pull-up #1'));
    const id2 = enqueueVbtJob(baseJobInput('Pull-up #2'));

    await flushMicrotasks();
    expect(getVbtBackgroundJobs().find((j) => j.id === id1)?.status).toBe('decoding');
    expect(getVbtBackgroundJobs().find((j) => j.id === id2)?.status).toBe('queued');

    firstProgress?.({ stage: 'analyzing', doneFrames: 25, estimatedTotalFrames: 100 });
    expect(getVbtBackgroundJobs().find((j) => j.id === id1)?.doneFrames).toBe(25);
    expect(getVbtBackgroundJobs().find((j) => j.id === id1)?.status).toBe('analyzing');

    resolveFirst(sampleTrack);
    await flushMicrotasks();

    const final1 = getVbtBackgroundJobs().find((j) => j.id === id1);
    const final2 = getVbtBackgroundJobs().find((j) => j.id === id2);
    expect(final1?.status).toBe('done');
    expect(final1?.sessionId).toBe('session-saved-1');
    expect(final2?.status).toBe('done');
    expect(repository.saveVbtSession).toHaveBeenCalledTimes(2);

    clearFinishedVbtJobs();
    expect(getVbtBackgroundJobs()).toHaveLength(0);
  });

  it('supports retrying failed jobs and cancelling queued jobs', async () => {
    (videoRunner.runVbtVideoInference as jest.Mock)
      .mockRejectedValueOnce(new Error('Decoder busy'))
      .mockResolvedValueOnce(sampleTrack);

    const id = enqueueVbtJob(baseJobInput('Dip'));
    await flushMicrotasks();

    expect(getVbtBackgroundJobs().find((j) => j.id === id)?.status).toBe('error');
    expect(getVbtBackgroundJobs().find((j) => j.id === id)?.errorMessage).toBe('Decoder busy');

    retryVbtJob(id);
    await flushMicrotasks();
    expect(getVbtBackgroundJobs().find((j) => j.id === id)?.status).toBe('done');

    // Queued job cancellation removes it cleanly.
    (videoRunner.runVbtVideoInference as jest.Mock).mockImplementationOnce(
      () => new Promise<typeof sampleTrack>(() => undefined),
    );
    const activeId = enqueueVbtJob(baseJobInput('Active'));
    const queuedId = enqueueVbtJob(baseJobInput('Queued'));
    await flushMicrotasks();
    cancelVbtJob(queuedId);
    expect(getVbtBackgroundJobs().some((j) => j.id === queuedId)).toBe(false);
    cancelVbtJob(activeId);
    expect(videoRunner.cancelVbtVideoInference).toHaveBeenCalled();
  });
});
