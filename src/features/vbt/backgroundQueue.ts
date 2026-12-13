import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import {
  analyzeVbtTrack,
  type CalibrationInput,
  type VbtRawTrack,
} from '../../domain/vbt';
import type { VbtNativeAnalyzeOptions } from '../../../modules/vbt-vision/src';
import {
  replaceVbtSessionTrackAndRecompute,
  saveVbtExerciseConfig,
  saveVbtSession,
  type StoredVbtExerciseConfig,
} from './repository';
import { cleanVbtPreviewCache, copyVbtVideo, deleteVbtFiles, getVbtVideoFile } from './storage';
import { cancelVbtVideoInference, runVbtVideoInference } from './videoRunner';

export type VbtJobStatus =
  | 'queued'
  | 'decoding'
  | 'analyzing'
  | 'saving'
  | 'done'
  | 'error'
  | 'cancelled';

export interface VbtBackgroundJob {
  id: string;
  exerciseId: string;
  exerciseName: string;
  reanalyzeSessionId: string | null;
  setId: string | null;
  workoutId: string | null;
  apparatusId: string | null;
  sourceVideoUri: string | null;
  stagedVideoFileName: string | null;
  importedTrack: VbtRawTrack | null;
  calibrationInput: CalibrationInput;
  config: StoredVbtExerciseConfig;
  inferenceOptions: VbtNativeAnalyzeOptions;
  externalLoadKg: number;
  bodyweightKg: number | null;
  netLoadKg: number | null;
  saveTargetAsDefault: boolean;
  status: VbtJobStatus;
  doneFrames: number;
  estimatedTotalFrames: number;
  sessionId: string | null;
  errorMessage: string | null;
  createdAtMs: number;
  finishedAtMs: number | null;
}

export interface EnqueueVbtJobInput {
  exerciseId: string;
  exerciseName: string;
  reanalyzeSessionId?: string | null;
  setId?: string | null;
  workoutId?: string | null;
  apparatusId?: string | null;
  sourceVideoUri: string | null;
  importedTrack: VbtRawTrack | null;
  calibrationInput: CalibrationInput;
  config: StoredVbtExerciseConfig;
  inferenceOptions: VbtNativeAnalyzeOptions;
  externalLoadKg: number;
  bodyweightKg: number | null;
  netLoadKg: number | null;
  saveTargetAsDefault?: boolean;
}

type Listener = () => void;

let jobs: VbtBackgroundJob[] = [];
let runningJobId: string | null = null;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

function updateJob(id: string, patch: Partial<VbtBackgroundJob>): void {
  let changed = false;
  jobs = jobs.map((job) => {
    if (job.id !== id) return job;
    changed = true;
    return { ...job, ...patch };
  });
  if (changed) emit();
}

async function notifyJobComplete(exerciseName: string, success: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const perms = await Notifications.getPermissionsAsync();
    if (!perms.granted) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: success ? 'VBT analysis ready' : 'VBT analysis failed',
        body: exerciseName,
        sound: false,
      },
      trigger: null,
    });
  } catch {
    // Notifications are best-effort; never fail a completed VBT job.
  }
}

async function runNextInQueue(): Promise<void> {
  if (runningJobId !== null) return;
  const next = jobs.find((j) => j.status === 'queued');
  if (!next) return;

  runningJobId = next.id;
  updateJob(next.id, { status: 'decoding', doneFrames: 0, estimatedTotalFrames: 0, errorMessage: null });

  let stagedFileName = next.stagedVideoFileName;
  let ownsStagedFile = false;

  try {
    let track = next.importedTrack;

    if (!track) {
      if (!next.sourceVideoUri) {
        throw new Error('No video file available for VBT processing.');
      }

      // Copy new videos into app-private storage BEFORE inference so temporary Android picker URIs never expire.
      let inferenceUri = next.sourceVideoUri;
      if (!next.reanalyzeSessionId) {
        if (!stagedFileName) {
          const candidate = `${Crypto.randomUUID()}.mp4`;
          try {
            await copyVbtVideo(next.sourceVideoUri, candidate);
            stagedFileName = candidate;
            ownsStagedFile = true;
            inferenceUri = getVbtVideoFile(candidate).uri;
            updateJob(next.id, { stagedVideoFileName: candidate });
          } catch {
            // Fall back to analyzing directly from source URI if copy fails.
            stagedFileName = null;
          }
        } else {
          inferenceUri = getVbtVideoFile(stagedFileName).uri;
        }
      }

      track = await runVbtVideoInference(
        inferenceUri,
        next.inferenceOptions,
        (progress) => {
          updateJob(next.id, {
            status: progress.stage === 'decoding' ? 'decoding' : 'analyzing',
            doneFrames: progress.doneFrames,
            estimatedTotalFrames: progress.estimatedTotalFrames,
          });
        },
      );
    }

    // Re-check if cancelled while awaiting inference.
    const latest = jobs.find((j) => j.id === next.id);
    if (!latest || latest.status === 'cancelled') {
      if (ownsStagedFile && stagedFileName) deleteVbtFiles(null, stagedFileName);
      return;
    }

    updateJob(next.id, { status: 'saving' });

    if (next.saveTargetAsDefault) {
      await saveVbtExerciseConfig(next.exerciseId, next.config);
    }

    let savedSessionId: string;
    if (next.reanalyzeSessionId) {
      await replaceVbtSessionTrackAndRecompute(
        next.reanalyzeSessionId,
        track,
        next.calibrationInput,
        next.config,
      );
      savedSessionId = next.reanalyzeSessionId;
    } else {
      const analysis = analyzeVbtTrack(track, next.calibrationInput, next.config);
      savedSessionId = await saveVbtSession({
        exerciseId: next.exerciseId,
        setId: next.setId,
        workoutId: next.workoutId,
        apparatusId: next.apparatusId,
        externalLoadKg: next.externalLoadKg,
        bodyweightKg: next.bodyweightKg,
        netLoadKg: next.netLoadKg,
        videoFileName: stagedFileName,
        rawTrack: track,
        analysis,
      });
    }

    cleanVbtPreviewCache();
    updateJob(next.id, {
      status: 'done',
      sessionId: savedSessionId,
      finishedAtMs: Date.now(),
    });
    void notifyJobComplete(next.exerciseName, true);
  } catch (err) {
    const current = jobs.find((j) => j.id === next.id);
    const msg = err instanceof Error ? err.message : String(err);
    const isCancelled = current?.status === 'cancelled' || /cancel/i.test(msg);
    if (isCancelled) {
      if (ownsStagedFile && stagedFileName) deleteVbtFiles(null, stagedFileName);
      updateJob(next.id, { status: 'cancelled', finishedAtMs: Date.now() });
    } else {
      updateJob(next.id, {
        status: 'error',
        errorMessage: msg,
        finishedAtMs: Date.now(),
      });
      void notifyJobComplete(next.exerciseName, false);
    }
  } finally {
    runningJobId = null;
    if (jobs.some((j) => j.status === 'queued')) {
      void runNextInQueue();
    }
  }
}

export function enqueueVbtJob(input: EnqueueVbtJobInput): string {
  const id = Crypto.randomUUID();
  const job: VbtBackgroundJob = {
    id,
    exerciseId: input.exerciseId,
    exerciseName: input.exerciseName,
    reanalyzeSessionId: input.reanalyzeSessionId ?? null,
    setId: input.setId ?? null,
    workoutId: input.workoutId ?? null,
    apparatusId: input.apparatusId ?? null,
    sourceVideoUri: input.sourceVideoUri,
    stagedVideoFileName: null,
    importedTrack: input.importedTrack,
    calibrationInput: input.calibrationInput,
    config: input.config,
    inferenceOptions: input.inferenceOptions,
    externalLoadKg: input.externalLoadKg,
    bodyweightKg: input.bodyweightKg,
    netLoadKg: input.netLoadKg,
    saveTargetAsDefault: Boolean(input.saveTargetAsDefault),
    status: 'queued',
    doneFrames: 0,
    estimatedTotalFrames: 0,
    sessionId: null,
    errorMessage: null,
    createdAtMs: Date.now(),
    finishedAtMs: null,
  };
  jobs = [...jobs, job];
  emit();
  void runNextInQueue();
  return id;
}

export function cancelVbtJob(id: string): void {
  const target = jobs.find((j) => j.id === id);
  if (!target) return;
  if (target.status === 'queued') {
    jobs = jobs.filter((j) => j.id !== id);
    emit();
    return;
  }
  if (runningJobId === id) {
    updateJob(id, { status: 'cancelled', finishedAtMs: Date.now() });
    cancelVbtVideoInference();
  }
}

export function retryVbtJob(id: string): void {
  const target = jobs.find((j) => j.id === id);
  if (!target || (target.status !== 'error' && target.status !== 'cancelled')) return;
  updateJob(id, {
    status: 'queued',
    doneFrames: 0,
    estimatedTotalFrames: 0,
    errorMessage: null,
    finishedAtMs: null,
  });
  void runNextInQueue();
}

export function dismissVbtJob(id: string): void {
  const next = jobs.filter((j) => j.id !== id);
  if (next.length !== jobs.length) {
    jobs = next;
    emit();
  }
}

export function clearFinishedVbtJobs(): void {
  const next = jobs.filter(
    (j) => j.status === 'queued' || j.status === 'decoding' || j.status === 'analyzing' || j.status === 'saving',
  );
  if (next.length !== jobs.length) {
    jobs = next;
    emit();
  }
}

export function getVbtBackgroundJobs(): readonly VbtBackgroundJob[] {
  return jobs;
}

/** Test-only reset helper. */
export function resetVbtBackgroundQueueForTests(): void {
  jobs = [];
  runningJobId = null;
  emit();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVbtBackgroundQueue(): readonly VbtBackgroundJob[] {
  return useSyncExternalStore(subscribe, getVbtBackgroundJobs, getVbtBackgroundJobs);
}

export function isVbtJobActive(job: VbtBackgroundJob): boolean {
  return job.status === 'queued' || job.status === 'decoding' || job.status === 'analyzing' || job.status === 'saving';
}
