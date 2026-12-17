import { Directory, File, Paths } from 'expo-file-system';
import { normalizeVbtRawTrackTimestamps, type VbtRawTrack } from '../../domain/vbt';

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

export function vbtVideoExists(fileName: string | null | undefined): boolean {
  if (!fileName) return false;
  try {
    return getVbtVideoFile(fileName).exists;
  } catch {
    return false;
  }
}

export function getVbtFileSizeBytes(kind: 'track' | 'video', fileName: string | null | undefined): number {
  if (!fileName) return 0;
  try {
    const file = kind === 'video' ? getVbtVideoFile(fileName) : getVbtTrackFile(fileName);
    if (!file.exists) return 0;
    const rawSize = (file as { size?: number }).size;
    return typeof rawSize === 'number' && Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 0;
  } catch {
    return 0;
  }
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export interface VbtStorageSummary {
  videoCount: number;
  videoBytes: number;
  trackCount: number;
  trackBytes: number;
  orphanVideoFiles: string[];
  orphanTrackFiles: string[];
  orphanBytes: number;
}

/** Every file directly inside a directory with its size; empty when the directory is unavailable (e.g. web). Shared with the storage settings. */
export function listFilesInDirectory(dir: Directory): { name: string; size: number; file: File }[] {
  try {
    if (!dir.exists) return [];
    const entries = typeof (dir as { list?: () => unknown[] }).list === 'function' ? dir.list() : [];
    const results: { name: string; size: number; file: File }[] = [];
    for (const entry of entries) {
      if (entry instanceof File || (entry && typeof entry === 'object' && 'name' in entry && 'delete' in entry)) {
        const f = entry as File & { size?: number };
        const name = f.name ?? '';
        if (!name) continue;
        const size = typeof f.size === 'number' && Number.isFinite(f.size) && f.size > 0 ? f.size : 0;
        results.push({ name, size, file: f });
      }
    }
    return results;
  } catch {
    return [];
  }
}

export function getVbtStorageSummary(
  referencedTrackFiles: ReadonlySet<string>,
  referencedVideoFiles: ReadonlySet<string>,
): VbtStorageSummary {
  const videos = listFilesInDirectory(vbtVideoDirectory());
  const tracks = listFilesInDirectory(vbtTrackDirectory());

  let videoBytes = 0;
  let trackBytes = 0;
  let orphanBytes = 0;
  const orphanVideoFiles: string[] = [];
  const orphanTrackFiles: string[] = [];

  for (const item of videos) {
    videoBytes += item.size;
    if (!referencedVideoFiles.has(item.name)) {
      orphanVideoFiles.push(item.name);
      orphanBytes += item.size;
    }
  }
  for (const item of tracks) {
    trackBytes += item.size;
    if (!referencedTrackFiles.has(item.name)) {
      orphanTrackFiles.push(item.name);
      orphanBytes += item.size;
    }
  }

  return {
    videoCount: videos.length,
    videoBytes,
    trackCount: tracks.length,
    trackBytes,
    orphanVideoFiles,
    orphanTrackFiles,
    orphanBytes,
  };
}

export function cleanOrphanVbtFiles(
  referencedTrackFiles: ReadonlySet<string>,
  referencedVideoFiles: ReadonlySet<string>,
): { removedCount: number; freedBytes: number } {
  const summary = getVbtStorageSummary(referencedTrackFiles, referencedVideoFiles);
  let removedCount = 0;
  let freedBytes = 0;

  for (const name of summary.orphanVideoFiles) {
    try {
      const f = getVbtVideoFile(name);
      const sz = getVbtFileSizeBytes('video', name);
      if (f.exists) {
        f.delete();
        removedCount += 1;
        freedBytes += sz;
      }
    } catch {
      // Ignore deletion errors on transient files.
    }
  }
  for (const name of summary.orphanTrackFiles) {
    try {
      const f = getVbtTrackFile(name);
      const sz = getVbtFileSizeBytes('track', name);
      if (f.exists) {
        f.delete();
        removedCount += 1;
        freedBytes += sz;
      }
    } catch {
      // Ignore deletion errors on transient files.
    }
  }

  return { removedCount, freedBytes };
}

/** Removes stale native preview-frame JPEGs (`vbt-preview-*.jpg`) from app cache. */
export function cleanVbtPreviewCache(keepUri?: string | null): number {
  try {
    const cacheDir = new Directory(Paths.cache);
    const items = listFilesInDirectory(cacheDir);
    let removed = 0;
    for (const item of items) {
      if (!item.name.startsWith('vbt-preview-') || !item.name.endsWith('.jpg')) continue;
      if (keepUri && keepUri.endsWith(item.name)) continue;
      try {
        item.file.delete();
        removed += 1;
      } catch {
        // Ignore locked cache file.
      }
    }
    return removed;
  } catch {
    return 0;
  }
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
    return normalizeVbtRawTrackTimestamps(parsed as VbtRawTrack);
  } catch {
    return null;
  }
}

/** Prepares a persistent app-private MP4 destination for save-first live video recording. */
export function prepareLiveVbtVideoTarget(fileName: string): { fileName: string; uri: string } {
  prepareVbtStorage();
  const dest = getVbtVideoFile(fileName);
  return { fileName, uri: dest.uri };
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
