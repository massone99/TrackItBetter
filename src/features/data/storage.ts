import { count, inArray } from 'drizzle-orm';
import { Directory, File, Paths } from 'expo-file-system';
import { db, initializeDatabase } from '../../db/client';
import { bumpFinishedVersion } from '../../db/cache';
import {
  bodyMeasurements,
  exerciseEntries,
  exerciseImages,
  exercises,
  formCheckVideos,
  physicalStatusLogs,
  poseCaptures,
  progressPhotos,
  settings,
  trainingSets,
  vbtReps,
  vbtSessions,
  workouts,
} from '../../db/schema';
import { cleanOrphanVbtFiles, getVbtStorageSummary, getVbtTrackFile, getVbtVideoFile, listFilesInDirectory } from '../vbt/storage';
import { getFormCheckVideoFile, sweepOrphanClipFiles } from '../media/formVideos';
import { getProgressPhotoFile } from '../photos/repository';
import { getPoseCaptureFile } from '../pose/repository';
import { getUsageEventCount } from '../usage/tracker';
import type { BackupSelection } from './backup';

/**
 * What occupies this device, domain by domain: database row counts (the SQLite file's own size is
 * not readable through expo-file-system, so it is never guessed) and the real bytes of the files
 * each domain stores under Paths.document / Paths.cache. Orphans are files no row references.
 * Directory names must stay in sync with the repositories that own them.
 */
const DIRECTORIES = {
  photos: () => new Directory(Paths.document, 'progress-photos'),
  poses: () => new Directory(Paths.document, 'pose-captures'),
  images: () => new Directory(Paths.document, 'exercise-images'),
  formVideos: () => new Directory(Paths.document, 'form-check-videos'),
} as const;

export interface FileDomainSummary {
  /** Rows in the database for this domain. */
  count: number;
  /** Bytes of the files those rows point at (0 when the file is missing). */
  bytes: number;
  orphanCount: number;
  orphanBytes: number;
}

export interface StorageSummary {
  workouts: number;
  sets: number;
  measurements: number;
  statusLogs: number;
  photos: FileDomainSummary;
  poses: FileDomainSummary;
  images: FileDomainSummary;
  formVideos: FileDomainSummary;
  vbtSessions: number;
  vbtVideoBytes: number;
  vbtTrackBytes: number;
  vbtOrphanCount: number;
  vbtOrphanBytes: number;
  cacheFiles: number;
  cacheBytes: number;
  settings: number;
  usageEvents: number;
  /** Every file byte whose size could be read (database bytes excluded — see above). */
  mediaBytes: number;
}

interface ListedFile { name: string; size: number }

/** The files no row references — the only ones a cleanup may ever delete. */
export function orphanFilesOf(files: readonly ListedFile[], referenced: ReadonlySet<string>): ListedFile[] {
  return files.filter((file) => !referenced.has(file.name));
}

function summarizeFiles(makeDir: () => Directory, referenced: ReadonlySet<string>): { bytes: number; orphanCount: number; orphanBytes: number; orphans: { name: string; size: number; file: File }[] } {
  // expo-file-system is unsupported on web: a directory that cannot be read contributes no bytes
  // rather than failing the whole summary (the database counts still stand).
  try {
    const files = listFilesInDirectory(makeDir());
    const orphans = files.filter((file) => !referenced.has(file.name));
    return {
      bytes: files.filter((file) => referenced.has(file.name)).reduce((sum, file) => sum + file.size, 0),
      orphanCount: orphans.length,
      orphanBytes: orphans.reduce((sum, file) => sum + file.size, 0),
      orphans,
    };
  } catch {
    return { bytes: 0, orphanCount: 0, orphanBytes: 0, orphans: [] };
  }
}

const domainSummary = (countRows: number, summary: ReturnType<typeof summarizeFiles>): FileDomainSummary => ({
  count: countRows,
  bytes: summary.bytes,
  orphanCount: summary.orphanCount,
  orphanBytes: summary.orphanBytes,
});

async function countOf(table: typeof workouts | typeof trainingSets | typeof bodyMeasurements | typeof physicalStatusLogs | typeof settings | typeof exercises): Promise<number> {
  const [row] = await db.select({ value: count() }).from(table);
  return row?.value ?? 0;
}

/** Per-domain counts and file sizes as they are right now; call again after any cleanup. */
export async function getStorageSummary(): Promise<StorageSummary> {
  await initializeDatabase();
  const [workoutCount, setCount, measurementCount, statusCount, settingCount, photoRows, poseRows, imageRows, formRows, vbtRows] = await Promise.all([
    countOf(workouts),
    countOf(trainingSets),
    countOf(bodyMeasurements),
    countOf(physicalStatusLogs),
    countOf(settings),
    db.select({ fileName: progressPhotos.fileName }).from(progressPhotos),
    db.select({ fileName: poseCaptures.fileName }).from(poseCaptures),
    db.select({ fileName: exerciseImages.fileName }).from(exerciseImages),
    db.select({ fileName: formCheckVideos.fileName }).from(formCheckVideos),
    db.select({ trackFileName: vbtSessions.trackFileName, videoFileName: vbtSessions.videoFileName }).from(vbtSessions),
  ]);

  const photos = domainSummary(photoRows.length, summarizeFiles(DIRECTORIES.photos, new Set(photoRows.map((row) => row.fileName))));
  const poses = domainSummary(poseRows.length, summarizeFiles(DIRECTORIES.poses, new Set(poseRows.map((row) => row.fileName))));
  const images = domainSummary(imageRows.length, summarizeFiles(DIRECTORIES.images, new Set(imageRows.map((row) => row.fileName))));
  const formVideos = domainSummary(formRows.length, summarizeFiles(DIRECTORIES.formVideos, new Set(formRows.map((row) => row.fileName))));

  let vbt: ReturnType<typeof getVbtStorageSummary>;
  try {
    vbt = getVbtStorageSummary(
      new Set(vbtRows.map((row) => row.trackFileName)),
      new Set(vbtRows.flatMap((row) => (row.videoFileName ? [row.videoFileName] : []))),
    );
  } catch {
    vbt = { videoCount: 0, videoBytes: 0, trackCount: 0, trackBytes: 0, orphanVideoFiles: [], orphanTrackFiles: [], orphanBytes: 0 };
  }
  let cacheFiles: ReturnType<typeof listFilesInDirectory> = [];
  try {
    cacheFiles = listFilesInDirectory(new Directory(Paths.cache));
  } catch {
    cacheFiles = [];
  }

  const mediaBytes = photos.bytes + poses.bytes + images.bytes + formVideos.bytes
    + vbt.videoBytes + vbt.trackBytes + vbt.orphanBytes;
  return {
    workouts: workoutCount,
    sets: setCount,
    measurements: measurementCount,
    statusLogs: statusCount,
    photos,
    poses,
    images,
    formVideos,
    vbtSessions: vbtRows.length,
    vbtVideoBytes: vbt.videoBytes,
    vbtTrackBytes: vbt.trackBytes,
    vbtOrphanCount: vbt.orphanVideoFiles.length + vbt.orphanTrackFiles.length,
    vbtOrphanBytes: vbt.orphanBytes,
    cacheFiles: cacheFiles.length,
    cacheBytes: cacheFiles.reduce((sum, file) => sum + file.size, 0),
    settings: settingCount,
    usageEvents: (() => { try { return getUsageEventCount(); } catch { return 0; } })(),
    mediaBytes,
  };
}

export type OrphanDomain = 'photos' | 'pose' | 'images' | 'formVideos' | 'vbt';

export interface CleanupResult {
  removedCount: number;
  freedBytes: number;
}

function deleteListedFiles(files: readonly { size: number; file: File }[]): CleanupResult {
  let removedCount = 0;
  let freedBytes = 0;
  for (const { size, file } of files) {
    try {
      if (file.exists) {
        file.delete();
        removedCount += 1;
        freedBytes += size;
      }
    } catch {
      // A locked file stays; the next cleanup can retry.
    }
  }
  return { removedCount, freedBytes };
}

async function referencedNames(domain: OrphanDomain): Promise<Set<string>> {
  const rows = domain === 'photos'
    ? await db.select({ fileName: progressPhotos.fileName }).from(progressPhotos)
    : domain === 'pose'
      ? await db.select({ fileName: poseCaptures.fileName }).from(poseCaptures)
      : domain === 'images'
        ? await db.select({ fileName: exerciseImages.fileName }).from(exerciseImages)
        : await db.select({ fileName: formCheckVideos.fileName }).from(formCheckVideos);
  return new Set(rows.map((row) => row.fileName));
}

/** Deletes only the files of one domain that no database row references. Referenced files are never touched. */
export async function cleanOrphanFiles(domain: OrphanDomain): Promise<CleanupResult> {
  await initializeDatabase();
  if (domain === 'vbt') {
    const rows = await db.select({ trackFileName: vbtSessions.trackFileName, videoFileName: vbtSessions.videoFileName }).from(vbtSessions);
    return cleanOrphanVbtFiles(
      new Set(rows.map((row) => row.trackFileName)),
      new Set(rows.flatMap((row) => (row.videoFileName ? [row.videoFileName] : []))),
    );
  }
  if (domain === 'formVideos') {
    // The sweep keeps undo-retained and very recent clips; measure orphan bytes before/after so
    // the reported freed space is what actually went away.
    const referenced = await referencedNames(domain);
    const before = summarizeFiles(DIRECTORIES.formVideos, referenced);
    const removedCount = await sweepOrphanClipFiles();
    const after = summarizeFiles(DIRECTORIES.formVideos, referenced);
    return { removedCount, freedBytes: Math.max(0, before.orphanBytes - after.orphanBytes) };
  }
  const makeDir = domain === 'photos' ? DIRECTORIES.photos : domain === 'pose' ? DIRECTORIES.poses : DIRECTORIES.images;
  const { orphans } = summarizeFiles(makeDir, await referencedNames(domain));
  return deleteListedFiles(orphans);
}

/** Prefixes of disposable files the app itself writes to the cache: previews, shares and restore staging. */
const CACHE_PREFIXES = ['vbt-preview-', 'vbt-', 'trackitbetter-backup', 'trackitbetter-usage', 'trackitbetter-chains', 'tib-photo-restore-'];

/** What the cache cleanup would remove right now: the app's own disposable files and their exact bytes. */
export function getCacheCleanupCandidate(): { count: number; bytes: number } {
  try {
    const files = listFilesInDirectory(new Directory(Paths.cache)).filter((file) => CACHE_PREFIXES.some((prefix) => file.name.startsWith(prefix)));
    return { count: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0) };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

/** Clears the app's own disposable cache files (preview frames, exported shares, restore staging). Nothing referenced lives there. */
export function cleanAppCache(): CleanupResult {
  let cache: Directory;
  try {
    cache = new Directory(Paths.cache);
  } catch {
    return { removedCount: 0, freedBytes: 0 };
  }
  let files: ReturnType<typeof listFilesInDirectory> = [];
  try {
    files = listFilesInDirectory(cache).filter((file) => CACHE_PREFIXES.some((prefix) => file.name.startsWith(prefix)));
  } catch {
    files = [];
  }
  const result = deleteListedFiles(files);
  try {
    const entries = typeof (cache as { list?: () => unknown[] }).list === 'function' ? (cache as { list: () => unknown[] }).list() : [];
    for (const entry of entries) {
      const name = (entry as { name?: string })?.name ?? '';
      if (!CACHE_PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
      const deletable = entry as { delete?: () => void };
      if (typeof deletable.delete === 'function' && !(entry instanceof File)) {
        try { deletable.delete(); result.removedCount += 1; } catch { /* locked directory stays */ }
      }
    }
  } catch {
    // Listing the cache is best-effort.
  }
  return result;
}

export interface ExportPreview {
  workouts: number;
  sets: number;
  measurements: number;
  statusLogs: number;
  photos: number;
  photoBytes: number;
  poses: number;
  poseBytes: number;
  images: number;
  imageBytes: number;
  vbtSessions: number;
  settings: number;
  exercises: number;
}

/** Exact row counts (and media bytes) a fragment would carry, before anything is written. Media counts are 0 when media is off. */
export async function getExportPreview(selection: BackupSelection): Promise<ExportPreview> {
  await initializeDatabase();
  const domains = new Set(selection.domains);
  const includeMedia = selection.includeMedia;

  let workoutRows: { id: string }[] = [];
  let setRows: { id: string; entryId: string }[] = [];
  if (domains.has('workouts')) {
    const all = await db.select({ id: workouts.id, startedAt: workouts.startedAt, endedAt: workouts.endedAt }).from(workouts);
    const from = selection.from?.getTime();
    const to = selection.to?.getTime();
    workoutRows = all.filter((row) => row.endedAt !== null
      && (from === undefined || row.startedAt.getTime() >= from)
      && (to === undefined || row.startedAt.getTime() <= to));
    const workoutIds = new Set(workoutRows.map((row) => row.id));
    const entries = (await db.select({ id: exerciseEntries.id, workoutId: exerciseEntries.workoutId }).from(exerciseEntries))
      .filter((row) => workoutIds.has(row.workoutId));
    const entryIds = new Set(entries.map((row) => row.id));
    setRows = (await db.select({ id: trainingSets.id, entryId: trainingSets.entryId }).from(trainingSets))
      .filter((row) => entryIds.has(row.entryId));
  }

  const mediaDomain = async (domain: 'photos' | 'poses' | 'images') => {
    if (!domains.has(domain === 'poses' ? 'pose' : domain)) return { count: 0, bytes: 0 };
    const rows = domain === 'photos'
      ? await db.select({ fileName: progressPhotos.fileName }).from(progressPhotos)
      : domain === 'poses'
        ? await db.select({ fileName: poseCaptures.fileName }).from(poseCaptures)
        : await db.select({ fileName: exerciseImages.fileName }).from(exerciseImages);
    if (!includeMedia) return { count: rows.length, bytes: 0 };
    const { bytes } = summarizeFiles(DIRECTORIES[domain], new Set(rows.map((row) => row.fileName)));
    return { count: rows.length, bytes };
  };
  const [photos, poses, images] = [await mediaDomain('photos'), await mediaDomain('poses'), await mediaDomain('images')];

  const [measurementCount, statusCount, settingCount, exerciseCount, vbtCount] = await Promise.all([
    domains.has('body') ? countOf(bodyMeasurements) : 0,
    domains.has('body') ? countOf(physicalStatusLogs) : 0,
    domains.has('settings') ? countOf(settings) : 0,
    domains.has('library') ? countOf(exercises) : 0,
    domains.has('vbt') ? db.select({ id: vbtSessions.id }).from(vbtSessions).then((rows) => rows.length) : 0,
  ]);

  return {
    workouts: workoutRows.length,
    sets: setRows.length,
    measurements: measurementCount,
    statusLogs: statusCount,
    photos: photos.count,
    photoBytes: photos.bytes,
    poses: poses.count,
    poseBytes: poses.bytes,
    images: images.count,
    imageBytes: images.bytes,
    vbtSessions: vbtCount,
    settings: settingCount,
    exercises: exerciseCount,
  };
}

export interface DeletedExportedData {
  workouts: number;
  measurements: number;
  photos: number;
  poses: number;
}

function chunks(ids: readonly string[], size = 400): string[][] {
  const out: string[][] = [];
  for (let index = 0; index < ids.length; index += size) out.push(ids.slice(index, index + size));
  return out;
}

/**
 * Removes local copies of data the caller has just exported: the chosen finished workouts (with
 * their sets, form-check clips and attached VBT sessions), all body/status rows, and/or all
 * progress photos / pose captures. Rows go in one transaction; files are deleted only after it
 * commits, mirroring resetData. Anything not named in the selection is untouched.
 */
export async function deleteExportedData(selection: BackupSelection): Promise<DeletedExportedData> {
  await initializeDatabase();
  const domains = new Set(selection.domains);
  const files: File[] = [];
  const result: DeletedExportedData = { workouts: 0, measurements: 0, photos: 0, poses: 0 };

  let entryIds: string[] = [];
  let setIds: string[] = [];
  let workoutIds: string[] = [];
  let vbtSessionIds: string[] = [];
  if (domains.has('workouts')) {
    const all = await db.select({ id: workouts.id, startedAt: workouts.startedAt, endedAt: workouts.endedAt }).from(workouts);
    const from = selection.from?.getTime();
    const to = selection.to?.getTime();
    workoutIds = all.filter((row) => row.endedAt !== null
      && (from === undefined || row.startedAt.getTime() >= from)
      && (to === undefined || row.startedAt.getTime() <= to)).map((row) => row.id);
    const entries = workoutIds.length
      ? (await db.select({ id: exerciseEntries.id, workoutId: exerciseEntries.workoutId }).from(exerciseEntries)).filter((row) => workoutIds.includes(row.workoutId))
      : [];
    entryIds = entries.map((row) => row.id);
    setIds = entryIds.length
      ? (await db.select({ id: trainingSets.id, entryId: trainingSets.entryId }).from(trainingSets)).filter((row) => entryIds.includes(row.entryId)).map((row) => row.id)
      : [];

    for (const chunk of chunks(setIds)) {
      const clips = await db.select({ fileName: formCheckVideos.fileName }).from(formCheckVideos).where(inArray(formCheckVideos.setId, chunk));
      clips.forEach(({ fileName }) => files.push(getFormCheckVideoFile(fileName)));
    }
    const sessionRows = workoutIds.length
      ? (await db.select({ id: vbtSessions.id, trackFileName: vbtSessions.trackFileName, videoFileName: vbtSessions.videoFileName, workoutId: vbtSessions.workoutId, setId: vbtSessions.setId }).from(vbtSessions))
        .filter((row) => (row.workoutId !== null && workoutIds.includes(row.workoutId)) || (row.setId !== null && setIds.includes(row.setId)))
      : [];
    vbtSessionIds = sessionRows.map((row) => row.id);
    sessionRows.forEach((row) => {
      files.push(getVbtTrackFile(row.trackFileName));
      if (row.videoFileName) files.push(getVbtVideoFile(row.videoFileName));
    });
    result.workouts = workoutIds.length;
  }

  let photoRows: { fileName: string }[] = [];
  let poseRows: { fileName: string }[] = [];
  if (domains.has('photos')) {
    photoRows = await db.select({ fileName: progressPhotos.fileName }).from(progressPhotos);
    photoRows.forEach(({ fileName }) => files.push(getProgressPhotoFile(fileName)));
    result.photos = photoRows.length;
  }
  if (domains.has('pose')) {
    poseRows = await db.select({ fileName: poseCaptures.fileName }).from(poseCaptures);
    poseRows.forEach(({ fileName }) => files.push(getPoseCaptureFile(fileName)));
    result.poses = poseRows.length;
  }
  if (domains.has('body')) {
    result.measurements = await countOf(bodyMeasurements);
  }
  // Exercise images are exportable but never auto-deleted here: they belong to the library.

  await db.transaction(async (tx) => {
    for (const chunk of chunks(setIds)) await tx.delete(formCheckVideos).where(inArray(formCheckVideos.setId, chunk));
    for (const chunk of chunks(vbtSessionIds)) {
      await tx.delete(vbtReps).where(inArray(vbtReps.vbtSessionId, chunk));
      await tx.delete(vbtSessions).where(inArray(vbtSessions.id, chunk));
    }
    for (const chunk of chunks(entryIds)) await tx.delete(trainingSets).where(inArray(trainingSets.entryId, chunk));
    for (const chunk of chunks(workoutIds)) {
      await tx.delete(exerciseEntries).where(inArray(exerciseEntries.workoutId, chunk));
      await tx.delete(workouts).where(inArray(workouts.id, chunk));
    }
    if (domains.has('body')) {
      await tx.delete(bodyMeasurements);
      await tx.delete(physicalStatusLogs);
    }
    if (domains.has('photos')) await tx.delete(progressPhotos);
    if (domains.has('pose')) await tx.delete(poseCaptures);
  });
  bumpFinishedVersion();

  for (const file of files) {
    try {
      if (file.exists) file.delete();
    } catch {
      // A leftover file is harmless: nothing refers to it any more.
    }
  }
  return result;
}
