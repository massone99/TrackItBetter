import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import type { VbtRawTrack } from '../../domain/vbt';
import {
  VbtVision,
  type VbtLiveStartRecordingResult,
  type VbtLiveStopRecordingResult,
  type VbtNativeAnalyzeOptions,
  type VbtPreviewResult,
} from '../../../modules/vbt-vision/src';

export const vbtVisionAvailable = Boolean(VbtVision);

let modelUriPromise: Promise<string> | null = null;

export async function getVbtModelUri(): Promise<string> {
  modelUriPromise ??= (async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const [asset] = await Asset.loadAsync(require('../../../assets/models/pose_landmarker_full.task'));
    if (!asset.localUri) throw new Error('Could not load MediaPipe pose_landmarker_full.task');
    return /^[a-z][a-z0-9+.-]*:/i.test(asset.localUri) ? asset.localUri : `file://${asset.localUri}`;
  })().catch((err: unknown) => {
    modelUriPromise = null;
    throw err;
  });
  return modelUriPromise;
}

export async function extractVbtPreviewFrame(videoUri: string, timeMs = 500): Promise<VbtPreviewResult> {
  if (!VbtVision) {
    throw new Error('VBT video frame extraction requires the Android native module.');
  }
  return VbtVision.extractPreviewFrame(videoUri, timeMs);
}

export async function runVbtVideoInference(
  videoUri: string,
  options: VbtNativeAnalyzeOptions,
  onProgress?: (progress: { stage: string; doneFrames: number; estimatedTotalFrames: number }) => void,
): Promise<VbtRawTrack> {
  if (!VbtVision) {
    throw new Error('VBT video inference requires the Android native module.');
  }
  const modelUri = await getVbtModelUri();
  const sub = onProgress && VbtVision.addListener ? VbtVision.addListener('onVbtProgress', onProgress) : null;
  try {
    const res = await VbtVision.analyzeVideo(videoUri, modelUri, options);
    const trackFile = new File(res.trackUri);
    const rawText = await trackFile.text();
    try {
      if (trackFile.exists) trackFile.delete();
    } catch {
      // Ignore cache cleanup failure.
    }
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as VbtRawTrack).frames)) {
      throw new Error('Invalid raw pose track returned by VbtVision');
    }
    return parsed as VbtRawTrack;
  } finally {
    sub?.remove();
  }
}

export function cancelVbtVideoInference(): void {
  VbtVision?.cancelAnalysis();
}

export async function startLiveVbtVideoRecording(outputUri: string): Promise<VbtLiveStartRecordingResult> {
  if (!VbtVision?.startLiveRecording) {
    return { started: false, uri: null, recordingStartMs: 0, reason: 'native_unavailable' };
  }
  try {
    return await VbtVision.startLiveRecording(outputUri);
  } catch (err) {
    return {
      started: false,
      uri: null,
      recordingStartMs: 0,
      reason: err instanceof Error ? err.message : 'start_recording_error',
    };
  }
}

export async function stopLiveVbtVideoRecording(): Promise<VbtLiveStopRecordingResult> {
  if (!VbtVision?.stopLiveRecording) {
    return { uri: null, sizeBytes: 0, durationMs: 0, recordingStartMs: -1, error: null };
  }
  try {
    return await VbtVision.stopLiveRecording();
  } catch (err) {
    return {
      uri: null,
      sizeBytes: 0,
      durationMs: 0,
      recordingStartMs: -1,
      error: err instanceof Error ? err.message : 'stop_recording_error',
    };
  }
}
