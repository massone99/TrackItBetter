import { Directory, File, Paths } from 'expo-file-system';
import type { VbtRawTrack } from '../../domain/vbt';

function vbtTrackDirectory(): Directory {
  return new Directory(Paths.document, 'vbt-tracks');
}

function vbtVideoDirectory(): Directory {
  return new Directory(Paths.document, 'vbt-videos');
}

export function prepareVbtStorage(): void {
  const tracks = vbtTrackDirectory();
  if (!tracks.exists) tracks.create({ idempotent: true, intermediates: true });
  const videos = vbtVideoDirectory();
  if (!videos.exists) videos.create({ idempotent: true, intermediates: true });
}

export function getVbtTrackFile(fileName: string): File {
  return new File(vbtTrackDirectory(), fileName);
}

export function getVbtVideoFile(fileName: string): File {
  return new File(vbtVideoDirectory(), fileName);
}

export async function writeVbtTrackJson(fileName: string, track: VbtRawTrack): Promise<void> {
  prepareVbtStorage();
  const file = getVbtTrackFile(fileName);
  file.create({ overwrite: true, intermediates: true });
  file.write(JSON.stringify(track));
}

export async function readVbtTrackJson(fileName: string): Promise<VbtRawTrack | null> {
  const file = getVbtTrackFile(fileName);
  if (!file.exists) return null;
  try {
    const raw = await file.text();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as VbtRawTrack).frames)) return null;
    return parsed as VbtRawTrack;
  } catch {
    return null;
  }
}

export async function copyVbtVideo(sourceUri: string, fileName: string): Promise<void> {
  prepareVbtStorage();
  const dest = getVbtVideoFile(fileName);
  const src = new File(sourceUri);
  await src.copy(dest);
}

export function deleteVbtFiles(trackFileName?: string | null, videoFileName?: string | null): void {
  if (trackFileName) {
    try {
      const f = getVbtTrackFile(trackFileName);
      if (f.exists) f.delete();
    } catch {
      // Ignore missing files during cleanup.
    }
  }
  if (videoFileName) {
    try {
      const f = getVbtVideoFile(videoFileName);
      if (f.exists) f.delete();
    } catch {
      // Ignore missing files during cleanup.
    }
  }
}
