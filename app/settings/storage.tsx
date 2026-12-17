import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, Body, Card, Chip, Heading, Icon, Label, ListGroup, ListRow, PageHeading, Screen, Sheet, Skeleton, SkeletonCard, SkeletonList, SwitchRow, Text } from '../../src/shared/components/ui';
import type { IconName } from '../../src/shared/components/ui';
import { HelpTopicButton } from '../../src/shared/components/Help';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';
import { radii, spacing } from '../../src/shared/theme/tokens';
import { fonts } from '../../src/shared/theme/typography';
import type { BackupDomain, BackupSelection } from '../../src/features/data/backup';
import { shareBackupFile } from '../../src/features/data/shareBackup';
import {
  cleanAppCache, cleanOrphanFiles, deleteExportedData, getCacheCleanupCandidate, getExportPreview, getStorageSummary,
  type CleanupResult, type ExportPreview, type OrphanDomain, type StorageSummary,
} from '../../src/features/data/storage';
import { formatStorageBytes } from '../../src/features/vbt/storage';

type CleanKind = OrphanDomain | 'cache';

const DOMAIN_ROWS: { key: BackupDomain; labelKey: string; icon: IconName }[] = [
  { key: 'workouts', labelKey: 'storage.domWorkouts', icon: 'barbell-outline' },
  { key: 'library', labelKey: 'storage.domLibrary', icon: 'book-outline' },
  { key: 'body', labelKey: 'storage.domBody', icon: 'body-outline' },
  { key: 'photos', labelKey: 'storage.domPhotos', icon: 'images-outline' },
  { key: 'pose', labelKey: 'storage.domPose', icon: 'scan-outline' },
  { key: 'images', labelKey: 'storage.domImages', icon: 'image-outline' },
  { key: 'vbt', labelKey: 'storage.domVbt', icon: 'speedometer-outline' },
  { key: 'settings', labelKey: 'storage.domSettings', icon: 'options-outline' },
];
const REMOVABLE: readonly BackupDomain[] = ['workouts', 'body', 'photos', 'pose'];
const MEDIA_DOMAINS: readonly BackupDomain[] = ['photos', 'pose', 'images'];

const dayAt = (daysAgo: number, end: boolean) => {
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  day.setHours(end ? 23 : 0, end ? 59 : 0, end ? 59 : 0, end ? 999 : 0);
  return day;
};

/**
 * Storage & export: what takes space on this device (database rows + real media bytes),
 * safe cleanup of files no row references, and a precise export fragment — tick the kinds,
 * see exactly what the file will hold, and only then share it.
 */
export default function StorageScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [summary, setSummary] = useState<StorageSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [cacheCandidate, setCacheCandidate] = useState({ count: 0, bytes: 0 });
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [cleanKind, setCleanKind] = useState<CleanKind | null>(null);
  const [domains, setDomains] = useState<ReadonlySet<BackupDomain>>(new Set(['workouts']));
  const [includeMedia, setIncludeMedia] = useState(true);
  const [rangeDays, setRangeDays] = useState<number | null>(null);
  const [removeAfter, setRemoveAfter] = useState(false);
  const [preview, setPreview] = useState<ExportPreview | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<BackupSelection | null>(null);

  const buildSelection = useCallback((): BackupSelection => ({
    domains: [...domains],
    includeMedia,
    ...(domains.has('workouts') && rangeDays !== null ? { from: dayAt(rangeDays - 1, false), to: dayAt(0, true) } : {}),
  }), [domains, includeMedia, rangeDays]);

  const reload = useCallback(() => {
    getStorageSummary()
      .then((next) => { setSummary(next); setCacheCandidate(getCacheCleanupCandidate()); })
      .catch(() => undefined);
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    setFailed(false);
    getStorageSummary()
      .then((next) => { if (active) { setSummary(next); setCacheCandidate(getCacheCleanupCandidate()); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []));

  useFocusEffect(useCallback(() => {
    let active = true;
    getExportPreview(buildSelection())
      .then((next) => { if (active) setPreview(next); })
      .catch(() => { if (active) setPreview(null); });
    return () => { active = false; };
  }, [buildSelection]));

  const toggleDomain = (key: BackupDomain, next: boolean) => {
    setDomains((current) => {
      const updated = new Set(current);
      if (next) updated.add(key); else updated.delete(key);
      return updated;
    });
  };

  const candidateFor = (kind: CleanKind): { count: number; bytes: number; kindKey: string } | null => {
    if (kind === 'cache') return { ...cacheCandidate, kindKey: 'storage.kindCache' };
    if (!summary) return null;
    if (kind === 'vbt') return { count: summary.vbtOrphanCount, bytes: summary.vbtOrphanBytes, kindKey: 'storage.kindVbt' };
    const domain = kind === 'formVideos' ? summary.formVideos : kind === 'photos' ? summary.photos : kind === 'pose' ? summary.poses : summary.images;
    const kindKey = kind === 'formVideos' ? 'storage.kindFormVideos' : kind === 'photos' ? 'storage.kindPhotos' : kind === 'pose' ? 'storage.kindPose' : 'storage.kindImages';
    return { count: domain.orphanCount, bytes: domain.orphanBytes, kindKey };
  };

  const vbtCandidate = summary ? { count: summary.vbtOrphanCount, bytes: summary.vbtOrphanBytes } : { count: 0, bytes: 0 };

  const runClean = async (kind: CleanKind) => {
    setCleanKind(null);
    setWorking(true);
    setMessage('');
    try {
      const result: CleanupResult = kind === 'cache' ? cleanAppCache() : kind === 'vbt' ? await cleanOrphanFiles('vbt') : await cleanOrphanFiles(kind);
      setMessage(result.freedBytes > 0 ? t('storage.cleanedMessage', { size: formatStorageBytes(result.freedBytes) }) : t('storage.nothingToClean'));
      reload();
    } catch {
      setMessage(t('storage.cleanError'));
    } finally {
      setWorking(false);
    }
  };

  const exportFragment = async () => {
    if (domains.size === 0) return;
    const selection = buildSelection();
    setWorking(true);
    setMessage('');
    try {
      const result = await shareBackupFile(t('data.exportAction'), { kind: 'custom', selection });
      if (result !== 'shared') {
        setMessage(t('data.exportUnavailable'));
        return;
      }
      setMessage(t('storage.exportDone'));
      if (removeAfter && selection.domains.some((domain) => REMOVABLE.includes(domain))) setConfirmRemove(selection);
    } catch {
      setMessage(t('data.exportError'));
    } finally {
      setWorking(false);
    }
  };

  const removeExported = async () => {
    const selection = confirmRemove;
    setConfirmRemove(null);
    if (!selection) return;
    setWorking(true);
    try {
      await deleteExportedData(selection);
      setMessage(t('storage.removedAfter'));
      reload();
      setPreview(await getExportPreview(buildSelection()));
    } catch {
      setMessage(t('data.exportError'));
    } finally {
      setWorking(false);
    }
  };

  const domainRow = (icon: IconName, label: string, detail: string, value?: string, orphan?: { count: number; bytes: number }) => (
    <View key={label} style={styles.domainRow}>
      <View style={[styles.domainIcon, { backgroundColor: palette.surfaceMuted }]}><Icon name={icon} size={18} color={palette.accentStrong} /></View>
      <View style={styles.domainCopy}>
        <Text style={[styles.domainLabel, { color: palette.text }]}>{label}</Text>
        <Body>{detail}</Body>
        {orphan && orphan.count > 0 ? <Body style={{ color: palette.warning }}>{t('storage.orphansDetail', { count: orphan.count, size: formatStorageBytes(orphan.bytes) })}</Body> : null}
      </View>
      {value ? <Text style={[styles.domainValue, { color: palette.text }]}>{value}</Text> : null}
    </View>
  );

  const previewLine = (label: string, detail: string) => (
    <View key={label} style={styles.previewRow}>
      <Label>{label}</Label>
      <Body>{detail}</Body>
    </View>
  );

  if (!summary && !failed) {
    return <Screen><SkeletonCard lines={3} /><SkeletonList rows={4} /></Screen>;
  }

  const mediaExportBytes = preview ? Math.round((preview.photoBytes + preview.poseBytes + preview.imageBytes) * 4 / 3) : 0;
  const cleanCandidate = cleanKind ? candidateFor(cleanKind) : null;
  const anyCleanable = cacheCandidate.count > 0 || vbtCandidate.count > 0
    || (summary?.photos.orphanCount ?? 0) > 0 || (summary?.poses.orphanCount ?? 0) > 0
    || (summary?.images.orphanCount ?? 0) > 0 || (summary?.formVideos.orphanCount ?? 0) > 0;

  return (
    <Screen>
      <PageHeading
        title={t('storage.title')}
        subtitle={t('storage.subtitle')}
        action={(
          <HelpTopicButton
            title={t('storage.helpTitle')}
            sections={[
              { label: t('storage.helpCounts'), body: t('storage.helpCountsBody') },
              { label: t('storage.helpCleanup'), body: t('storage.helpCleanupBody') },
              { label: t('storage.helpExport'), body: t('storage.helpExportBody') },
            ]}
          />
        )}
      />

      {failed || !summary ? (
        <Card style={styles.card}>
          <Body>{t('common.loadErrorBody')}</Body>
          <ActionButton label={t('common.tryAgain')} secondary onPress={reload} />
        </Card>
      ) : (
        <>
          <Card style={styles.card}>
            <Heading>{t('storage.onDevice')}</Heading>
            <Body>{`${t('storage.totalMedia')}: ${formatStorageBytes(summary.mediaBytes)}`}</Body>
            {domainRow('barbell-outline', t('storage.workoutsLabel'), t('storage.workoutsDetail', { count: summary.workouts, sets: summary.sets }))}
            {domainRow('body-outline', t('storage.bodyLabel'), t('storage.bodyDetail', { count: summary.measurements, status: summary.statusLogs }))}
            {domainRow('images-outline', t('storage.domPhotos'), t('storage.filesDetail', { count: summary.photos.count }), formatStorageBytes(summary.photos.bytes), summary.photos)}
            {domainRow('scan-outline', t('storage.domPose'), t('storage.filesDetail', { count: summary.poses.count }), formatStorageBytes(summary.poses.bytes), summary.poses)}
            {domainRow('image-outline', t('storage.domImages'), t('storage.filesDetail', { count: summary.images.count }), formatStorageBytes(summary.images.bytes), summary.images)}
            {domainRow('videocam-outline', t('storage.formVideosLabel'), t('storage.filesDetail', { count: summary.formVideos.count }), formatStorageBytes(summary.formVideos.bytes), summary.formVideos)}
            {domainRow('speedometer-outline', t('storage.vbtLabel'), t('storage.sessionsDetail', { count: summary.vbtSessions }), formatStorageBytes(summary.vbtVideoBytes + summary.vbtTrackBytes), vbtCandidate)}
            {domainRow('folder-outline', t('storage.cleanCache'), t('storage.filesDetail', { count: summary.cacheFiles }), formatStorageBytes(summary.cacheBytes))}
            {domainRow('options-outline', t('storage.domSettings'), t('storage.settingsDetail', { count: summary.settings }))}
            {domainRow('analytics-outline', t('data.usageTitle'), t('storage.usageDetail', { count: summary.usageEvents }))}
          </Card>

          <Card style={styles.card}>
            <Heading>{t('storage.cleanup')}</Heading>
            {anyCleanable ? (
              <>
                {summary.photos.orphanCount > 0 ? <ActionButton icon="trash-outline" label={t('storage.cleanPhotos')} secondary disabled={working} onPress={() => setCleanKind('photos')} /> : null}
                {summary.poses.orphanCount > 0 ? <ActionButton icon="trash-outline" label={t('storage.cleanPoses')} secondary disabled={working} onPress={() => setCleanKind('pose')} /> : null}
                {summary.images.orphanCount > 0 ? <ActionButton icon="trash-outline" label={t('storage.cleanImages')} secondary disabled={working} onPress={() => setCleanKind('images')} /> : null}
                {summary.formVideos.orphanCount > 0 ? <ActionButton icon="trash-outline" label={t('storage.cleanFormVideos')} secondary disabled={working} onPress={() => setCleanKind('formVideos')} /> : null}
                {vbtCandidate.count > 0 ? <ActionButton icon="trash-outline" label={t('storage.cleanVbt')} secondary disabled={working} onPress={() => setCleanKind('vbt')} /> : null}
                {cacheCandidate.count > 0 ? <ActionButton icon="trash-outline" label={t('storage.cleanCache')} secondary disabled={working} onPress={() => setCleanKind('cache')} /> : null}
              </>
            ) : <Body>{t('storage.nothingToClean')}</Body>}
          </Card>

          <Card style={styles.card}>
            <View style={styles.titleRow}>
              <Heading>{t('storage.exportFragment')}</Heading>
              <HelpTopicButton
                section={t('storage.exportFragment')}
                title={t('storage.helpExport')}
                sections={[{ body: t('storage.helpExportBody') }]}
              />
            </View>
            <ListGroup>
              {DOMAIN_ROWS.map((row) => (
                <SwitchRow key={row.key} icon={row.icon} title={t(row.labelKey)} value={domains.has(row.key)} onChange={(next) => toggleDomain(row.key, next)} />
              ))}
            </ListGroup>
            {domains.has('workouts') ? (
              <View style={styles.chips}>
                <Chip label={t('storage.rangeAll')} selected={rangeDays === null} onPress={() => setRangeDays(null)} />
                {[30, 90, 365].map((days) => (
                  <Chip key={days} label={t('storage.rangeDays', { count: days })} selected={rangeDays === days} onPress={() => setRangeDays(days)} />
                ))}
              </View>
            ) : null}
            <ListGroup>
              <SwitchRow icon="image-outline" title={t('storage.includeMedia')} subtitle={t('storage.includeMediaBody')} value={includeMedia} onChange={setIncludeMedia} />
            </ListGroup>
            <Label>{t('storage.previewTitle')}</Label>
            {domains.size === 0 ? <Body>{t('storage.previewEmpty')}</Body> : preview === null ? <Skeleton width="100%" height={40} /> : (
              <>
                {domains.has('workouts') ? previewLine(t('storage.domWorkouts'), t('storage.workoutsDetail', { count: preview.workouts, sets: preview.sets })) : null}
                {domains.has('library') ? previewLine(t('storage.domLibrary'), t('storage.previewExercises', { count: preview.exercises })) : null}
                {domains.has('body') ? previewLine(t('storage.domBody'), t('storage.bodyDetail', { count: preview.measurements, status: preview.statusLogs })) : null}
                {domains.has('photos') ? previewLine(t('storage.domPhotos'), `${t('storage.filesDetail', { count: preview.photos })} · ${formatStorageBytes(preview.photoBytes)}`) : null}
                {domains.has('pose') ? previewLine(t('storage.domPose'), `${t('storage.filesDetail', { count: preview.poses })} · ${formatStorageBytes(preview.poseBytes)}`) : null}
                {domains.has('images') ? previewLine(t('storage.domImages'), `${t('storage.filesDetail', { count: preview.images })} · ${formatStorageBytes(preview.imageBytes)}`) : null}
                {domains.has('vbt') ? previewLine(t('storage.domVbt'), t('storage.sessionsDetail', { count: preview.vbtSessions })) : null}
                {domains.has('settings') ? previewLine(t('storage.domSettings'), t('storage.previewSettings', { count: preview.settings })) : null}
                {includeMedia && MEDIA_DOMAINS.some((domain) => domains.has(domain))
                  ? <Body>{`${t('storage.mediaSize', { size: formatStorageBytes(mediaExportBytes) })} · ${formatStorageBytes(preview.photoBytes + preview.poseBytes + preview.imageBytes)}`}</Body>
                  : null}
                {!includeMedia && MEDIA_DOMAINS.some((domain) => domains.has(domain)) ? <Body style={{ color: palette.warning }}>{t('storage.mediaOff')}</Body> : null}
              </>
            )}
            <Body>{t('storage.videosExcluded')}</Body>
            {REMOVABLE.some((domain) => domains.has(domain)) ? (
              <ListGroup>
                <SwitchRow icon="trash-outline" title={t('storage.removeAfter')} value={removeAfter} onChange={setRemoveAfter} />
              </ListGroup>
            ) : null}
            {removeAfter && REMOVABLE.some((domain) => domains.has(domain)) ? <Body style={{ color: palette.warning }}>{t('storage.removeAfterBody')}</Body> : null}
            <ActionButton icon="share-outline" label={working ? t('data.working') : t('storage.exportAction')} disabled={working || domains.size === 0} onPress={() => void exportFragment()} />
          </Card>

          <Card style={styles.card}>
            <Heading>{t('storage.manageElsewhere')}</Heading>
            <ListGroup>
              <ListRow icon="speedometer-outline" title={t('storage.manageVbt')} onPress={() => router.push('/vbt/videos' as never)} />
              <ListRow icon="images-outline" title={t('storage.managePhotos')} onPress={() => router.push('/photos')} />
              <ListRow icon="cloud-download-outline" title={t('storage.manageData')} onPress={() => router.push('/data')} />
              <ListRow icon="trash-outline" title={t('storage.manageReset')} onPress={() => router.push('/reset')} />
            </ListGroup>
          </Card>
        </>
      )}

      {message ? <Body accessibilityLiveRegion="polite">{message}</Body> : null}

      <Sheet
        visible={cleanKind !== null}
        onClose={() => setCleanKind(null)}
        title={t('storage.confirmCleanTitle')}
        body={cleanCandidate ? t('storage.confirmCleanBody', { count: cleanCandidate.count, size: formatStorageBytes(cleanCandidate.bytes), kind: t(cleanCandidate.kindKey) }) : undefined}
      >
        <ActionButton icon="trash-outline" label={t('storage.cleanAction')} variant="danger" disabled={working} onPress={() => { if (cleanKind) void runClean(cleanKind); }} />
        <ActionButton label={t('common.cancel')} secondary onPress={() => setCleanKind(null)} />
      </Sheet>

      <Sheet
        visible={confirmRemove !== null}
        onClose={() => setConfirmRemove(null)}
        title={t('storage.confirmRemoveTitle')}
        body={t('storage.confirmRemoveBody')}
      >
        <ActionButton icon="trash-outline" label={t('storage.removeNow')} variant="danger" disabled={working} onPress={() => void removeExported()} />
        <ActionButton label={t('common.cancel')} secondary onPress={() => setConfirmRemove(null)} />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  card: { padding: 20, gap: 14 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  domainRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  domainIcon: { width: 42, height: 42, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  domainCopy: { flexGrow: 1, flexBasis: 160, gap: 2 },
  domainLabel: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  domainValue: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  previewRow: { gap: 2 },
});
