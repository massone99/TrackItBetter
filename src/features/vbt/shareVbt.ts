import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { exportVbtAnalysisCsv, exportVbtAnalysisJson, type VbtSessionAnalysis } from '../../domain/vbt';

export async function shareVbtExport(
  format: 'csv' | 'json',
  analysis: VbtSessionAnalysis,
  meta: { exerciseName: string; recordedAt: Date; netLoadKg: number | null },
): Promise<'shared' | 'unavailable'> {
  const contents =
    format === 'csv'
      ? exportVbtAnalysisCsv(analysis, {
          exerciseName: meta.exerciseName,
          recordedAtIso: meta.recordedAt.toISOString(),
          netLoadKg: meta.netLoadKg,
        })
      : exportVbtAnalysisJson(analysis, {
          exerciseName: meta.exerciseName,
          recordedAtIso: meta.recordedAt.toISOString(),
          netLoadKg: meta.netLoadKg,
        });

  const slug = meta.exerciseName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'vbt';
  const day = meta.recordedAt.toISOString().slice(0, 10);
  const file = new File(Paths.cache, `vbt-${slug}-${day}.${format}`);
  file.create({ overwrite: true });
  file.write(contents);

  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  await Sharing.shareAsync(file.uri, {
    mimeType: format === 'csv' ? 'text/csv' : 'application/json',
    dialogTitle: `${meta.exerciseName} VBT (${format.toUpperCase()})`,
    UTI: format === 'csv' ? 'public.comma-separated-values-text' : 'public.json',
  });
  return 'shared';
}

export async function shareVbtVideo(
  videoUri: string,
  exerciseName: string,
): Promise<'shared' | 'unavailable'> {
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  await Sharing.shareAsync(videoUri, {
    mimeType: 'video/mp4',
    dialogTitle: `${exerciseName} VBT`,
    UTI: 'public.mpeg-4',
  });
  return 'shared';
}
