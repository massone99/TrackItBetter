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
