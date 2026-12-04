import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { exportUsageJson } from './tracker';

/**
 * Writes the local interaction log JSON to the cache and opens the share sheet.
 * Resolves to 'unavailable' when the device cannot share files.
 */
export async function shareUsageFile(dialogTitle: string): Promise<'shared' | 'unavailable'> {
  const contents = exportUsageJson();
  const day = new Date().toISOString().slice(0, 10);
  const file = new File(Paths.cache, `trackitbetter-usage-${day}.json`);
  file.create({ overwrite: true });
  file.write(contents);
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle, UTI: 'public.json' });
  return 'shared';
}
