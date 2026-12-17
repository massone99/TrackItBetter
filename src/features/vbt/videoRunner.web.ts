import type { VbtRawTrack } from '../../domain/vbt';

export const vbtVisionAvailable = false;

export async function getVbtModelUri(): Promise<string> {
  throw new Error('VBT model runtime is available in the Android app.');
}

export async function extractVbtPreviewFrame(): Promise<{ uri: string; width: number; height: number; durationMs: number }> {
  throw new Error('VBT video decoding is available in the Android app.');
}

export async function runVbtVideoInference(): Promise<VbtRawTrack> {
  throw new Error('VBT video inference is available in the Android app.');
}

export function cancelVbtVideoInference(): void {
  // No-op on web.
}

export async function startLiveVbtVideoRecording(): Promise<{
  started: boolean;
  uri: string | null;
  recordingStartMs: number;
  reason?: string | null;
}> {
  return { started: false, uri: null, recordingStartMs: 0, reason: 'web_unavailable' };
}

export async function stopLiveVbtVideoRecording(): Promise<{
  uri: string | null;
  sizeBytes: number;
  durationMs: number;
  recordingStartMs: number;
  error?: string | null;
}> {
  return { uri: null, sizeBytes: 0, durationMs: 0, recordingStartMs: -1, error: null };
}
