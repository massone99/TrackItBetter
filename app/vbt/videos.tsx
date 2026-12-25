import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, View } from 'react-native';
import {
  cleanOrphanVbtStorage,
  deleteVbtSession,
  deleteVbtSessionVideoOnly,
  deleteVbtVideosOlderThan,
  getVbtStorageOverview,
  listVbtMediaSessions,
  type VbtSessionMediaItem,
} from '../../src/features/vbt/repository';
import { shareVbtVideo } from '../../src/features/vbt/shareVbt';
import { formatStorageBytes, type VbtStorageSummary } from '../../src/features/vbt/storage';
import { ShowMore, usePaged } from '../../src/shared/components/paging';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  EmptyState,
  FooterAction,
  Heading,
  IconButton,
  Label,
  ListGroup,
  ListRow,
  MenuList,
  MenuRow,
  SkeletonList,
  PageHeading,
  Screen,
  Sheet,
  Tag,
  TextField,
  Toast,
} from '../../src/shared/components/ui';
import { LIST_COMPRESSED_KEY } from '../../src/shared/settings/preferences';
import { useBooleanPreference } from '../../src/shared/settings/useBooleanPreference';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { radii } from '../../src/shared/theme/tokens';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

type MediaFilter = 'all' | 'with_video' | 'skeleton_only' | 'missing' | 'workout' | 'calibrated';

/**
 * Recorded VBT Video & Session Manager:
 * browse, search, filter, inspect storage footprint, clean orphan files,
 * re-analyze saved videos, share videos, strip videos while keeping metrics, or delete full sessions.
 */
export default function VbtVideosScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);

  const [items, setItems] = useState<VbtSessionMediaItem[] | null>(null);
  const [storage, setStorage] = useState<VbtStorageSummary | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [activeItem, setActiveItem] = useState<VbtSessionMediaItem | null>(null);
  const [confirmKind, setConfirmKind] = useState<'video_only' | 'full_session' | null>(null);
  const [cleanupSheetOpen, setCleanupSheetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(() => {
    void Promise.all([listVbtMediaSessions(500), getVbtStorageOverview()]).then(([list, summary]) => {
      setItems(list);
      setStorage(summary);
    });
  }, []);

  useFocusEffect(load);

  const filtered = useMemo(() => {
    const list = items ?? [];
    const needle = query.trim().toLowerCase();
    return list.filter((s) => {
      if (filter === 'with_video' && !s.videoExists) return false;
      if (filter === 'skeleton_only' && Boolean(s.videoFileName)) return false;
      if (filter === 'missing' && !(s.videoFileName && !s.videoExists)) return false;
      if (filter === 'workout' && !s.workoutId) return false;
      if (filter === 'calibrated' && s.calibrationValidity !== 'valid_metric') return false;
      if (needle) {
        const hay = `${s.exerciseName} ${s.note} ${s.recordedAt.toLocaleDateString(i18n.language)}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [items, filter, query, i18n.language]);

  const page = usePaged(filtered, 15);
  const orphanCount = (storage?.orphanVideoFiles.length ?? 0) + (storage?.orphanTrackFiles.length ?? 0);

  const handleCleanOrphans = async () => {
    const res = await cleanOrphanVbtStorage();
    setToast(
      res.removedCount > 0
        ? t('vbt.orphansCleaned', { count: res.removedCount, size: formatStorageBytes(res.freedBytes) })
        : t('vbt.noOrphansFound'),
    );
    load();
  };

  const handleStripOldVideos = async (days: number) => {
    setCleanupSheetOpen(false);
    const res = await deleteVbtVideosOlderThan(days);
    setToast(
      res.strippedCount > 0
        ? t('vbt.oldVideosStripped', { count: res.strippedCount, size: formatStorageBytes(res.freedBytes) })
        : t('vbt.noOldVideosFound', { days }),
    );
    load();
  };

  const handleShareVideo = async (item: VbtSessionMediaItem) => {
    setActiveItem(null);
    if (!item.videoUri || !item.videoExists) {
      Alert.alert(t('vbt.videosTitle'), t('vbt.videoMissingSkeletonOnly'));
      return;
    }
    try {
      const res = await shareVbtVideo(item.videoUri, item.exerciseName);
      if (res === 'unavailable') {
        Alert.alert(t('vbt.videosTitle'), t('vbt.exportUnavailable'));
      }
    } catch {
      Alert.alert(t('vbt.videosTitle'), t('vbt.exportUnavailable'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeItem || !confirmKind) return;
    const target = activeItem;
    const kind = confirmKind;
    setConfirmKind(null);
    setActiveItem(null);
    if (kind === 'video_only') {
      const freed = await deleteVbtSessionVideoOnly(target.id);
      setToast(t('vbt.videoDeletedMetricsKept', { size: formatStorageBytes(freed) }));
    } else {
      await deleteVbtSession(target.id);
      setToast(t('vbt.sessionDeleted'));
    }
    load();
  };

  const statusTagFor = (item: VbtSessionMediaItem) => {
    if (item.videoExists) {
      return item.videoSizeBytes > 0
        ? `${t('vbt.videoAttached')} · ${formatStorageBytes(item.videoSizeBytes)}`
        : t('vbt.videoAttached');
    }
    if (item.videoFileName) return t('vbt.videoMissingShort');
    return t('vbt.skeletonOnly');
  };

  return (
    <Screen
      overlay={<Toast message={toast} onHide={() => setToast(null)} />}
      footer={
        <>
          <FooterAction icon="videocam-outline" label={t('vbt.analyzeVideo')} onPress={() => router.push('/vbt/analyze' as never)} />
          <FooterAction icon="camera-outline" label={t('vbt.liveTitle')} secondary onPress={() => router.push('/vbt/live' as never)} />
        </>
      }
    >
      <PageHeading title={t('vbt.videosTitle')} subtitle={t('vbt.videosSubtitle')} />

      {storage ? (
        <Card style={styles.storageCard}>
          <View style={styles.storageHeader}>
            <Heading>{t('vbt.storageTitle')}</Heading>
            <Tag color={palette.accent}>
              {formatStorageBytes(storage.videoBytes + storage.trackBytes)}
            </Tag>
          </View>
          {storage.videoBytes + storage.trackBytes > 0 ? (
            <View style={[styles.storageBar, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
              {storage.videoBytes > 0 ? (
                <View style={{ flex: storage.videoBytes, backgroundColor: palette.accent, height: '100%' }} />
              ) : null}
              {storage.trackBytes > 0 ? (
                <View style={{ flex: storage.trackBytes, backgroundColor: palette.success, height: '100%' }} />
              ) : null}
              {storage.orphanBytes > 0 ? (
                <View style={{ flex: storage.orphanBytes, backgroundColor: palette.warning, height: '100%' }} />
              ) : null}
            </View>
          ) : null}
          <View style={styles.tagRow}>
            <Tag color={palette.textMuted}>
              {t('vbt.storageVideos', { count: storage.videoCount, size: formatStorageBytes(storage.videoBytes) })}
            </Tag>
            <Tag color={palette.textMuted}>
              {t('vbt.storageTracks', { count: storage.trackCount, size: formatStorageBytes(storage.trackBytes) })}
            </Tag>
            {orphanCount > 0 ? (
              <Tag color={palette.warning}>
                {t('vbt.storageOrphans', { count: orphanCount, size: formatStorageBytes(storage.orphanBytes) })}
              </Tag>
            ) : null}
          </View>
          <View style={styles.actionRow}>
            {orphanCount > 0 ? (
              <ActionButton compact secondary icon="trash-outline" label={t('vbt.cleanOrphans')} onPress={handleCleanOrphans} />
            ) : null}
            {storage.videoCount > 0 ? (
              <ActionButton
                compact
                secondary
                icon="options-outline"
                label={t('vbt.freeUpSpace')}
                onPress={() => setCleanupSheetOpen(true)}
              />
            ) : null}
          </View>
        </Card>
      ) : null}

      <TextField
        label={t('stats.search')}
        value={query}
        onChangeText={setQuery}
        placeholder={t('vbt.searchVideosPlaceholder')}
      />

      <View style={styles.chipWrap}>
        {(
          [
            ['all', t('vbt.filterAll')],
            ['with_video', t('vbt.filterWithVideo')],
            ['skeleton_only', t('vbt.filterSkeletonOnly')],
            ['missing', t('vbt.filterMissing')],
            ['workout', t('vbt.filterWorkout')],
            ['calibrated', t('vbt.filterCalibrated')],
          ] as [MediaFilter, string][]
        ).map(([key, label]) => (
          <Chip key={key} label={label} selected={filter === key} onPress={() => setFilter(key)} />
        ))}
        <Chip icon="list-outline" label={t('programsList.barebone')} selected={barebone} onPress={() => toggleBarebone()} />
      </View>

      {items === null ? (
        <SkeletonList rows={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="film-outline"
          title={t('vbt.videosEmptyTitle')}
          body={t('vbt.videosEmptyBody')}
          action={
            filter !== 'all' || query.trim().length > 0 ? (
              <ActionButton
                secondary
                label={t('vbt.resetFilters')}
                onPress={() => {
                  setFilter('all');
                  setQuery('');
                }}
              />
            ) : (
              <ActionButton icon="videocam-outline" label={t('vbt.analyzeVideo')} onPress={() => router.push('/vbt/analyze' as never)} />
            )
          }
        />
      ) : (
        <>
          <ListGroup>
            {page.shown.map((item) => {
              const velText =
                item.fastestMeanVelocityMs !== null
                  ? `${item.fastestMeanVelocityMs.toFixed(2)} m/s`
                  : item.fastestMeanVelocityNorm !== null
                    ? `${item.fastestMeanVelocityNorm.toFixed(2)} /s`
                    : '—';
              const totalReps =
                item.strictRepCount + item.partialRepCount + item.failedRepCount + item.uncertainRepCount;
              const subtitle = barebone
                ? undefined
                : [
                    item.recordedAt.toLocaleDateString(i18n.language),
                    t('vbt.repsSummaryShort', { count: totalReps }),
                    velText,
                    statusTagFor(item),
                  ].join(' · ');

              return (
                <ListRow
                  key={item.id}
                  icon={
                    barebone
                      ? undefined
                      : item.videoExists
                        ? 'videocam-outline'
                        : item.videoFileName
                          ? 'alert-circle-outline'
                          : 'pulse-outline'
                  }
                  title={item.exerciseName}
                  subtitle={subtitle}
                  onPress={() => router.push({ pathname: '/vbt/session/[id]', params: { id: item.id } } as never)}
                  trailing={
                    <IconButton
                      icon="ellipsis-vertical"
                      label={t('vbt.videoActions')}
                      onPress={() => setActiveItem(item)}
                    />
                  }
                />
              );
            })}
          </ListGroup>
          <ShowMore remaining={page.remaining} onPress={page.more} />
        </>
      )}

      {/* Per-video management sheet */}
      <Sheet visible={activeItem !== null && confirmKind === null} title={activeItem?.exerciseName ?? ''} onClose={() => setActiveItem(null)}>
        {activeItem ? (
          <View style={styles.sheetGap}>
            <View style={styles.tagRow}>
              <Tag color={activeItem.videoExists ? palette.success : activeItem.videoFileName ? palette.warning : palette.textMuted}>
                {statusTagFor(activeItem)}
              </Tag>
              {activeItem.workoutId ? <Tag color={palette.accent}>{t('vbt.filterWorkout')}</Tag> : null}
              {activeItem.calibrationValidity === 'valid_metric' ? (
                <Tag color={palette.success}>{t('vbt.filterCalibrated')}</Tag>
              ) : null}
            </View>
            <MenuList>
              <MenuRow
                icon="play-outline"
                label={t('vbt.openAndReplay')}
                onPress={() => {
                  const id = activeItem.id;
                  setActiveItem(null);
                  router.push({ pathname: '/vbt/session/[id]', params: { id } } as never);
                }}
              />
              {activeItem.videoExists ? (
                <MenuRow
                  icon="refresh-outline"
                  label={t('vbt.reanalyzeVideo')}
                  onPress={() => {
                    const id = activeItem.id;
                    const exerciseId = activeItem.exerciseId;
                    setActiveItem(null);
                    router.push({
                      pathname: '/vbt/analyze',
                      params: { reanalyzeSessionId: id, exerciseId },
                    } as never);
                  }}
                />
              ) : null}
              {activeItem.videoExists ? (
                <MenuRow
                  icon="share-outline"
                  label={t('vbt.shareVideo')}
                  onPress={() => void handleShareVideo(activeItem)}
                />
              ) : null}
              {activeItem.videoFileName ? (
                <MenuRow
                  icon="cut-outline"
                  label={t('vbt.deleteVideoOnly')}
                  onPress={() => setConfirmKind('video_only')}
                />
              ) : null}
              <MenuRow
                icon="trash-outline"
                label={t('vbt.deleteSession')}
                tone="danger"
                onPress={() => setConfirmKind('full_session')}
              />
            </MenuList>
          </View>
        ) : null}
      </Sheet>

      {/* Delete confirmation sheet */}
      <Sheet
        visible={activeItem !== null && confirmKind !== null}
        title={confirmKind === 'video_only' ? t('vbt.deleteVideoOnly') : t('vbt.deleteSession')}
        onClose={() => setConfirmKind(null)}
      >
        <View style={styles.sheetGap}>
          <Body>
            {confirmKind === 'video_only'
              ? t('vbt.deleteVideoOnlyConfirm')
              : t('vbt.deleteSessionConfirm')}
          </Body>
          <ActionButton
            variant="danger"
            label={confirmKind === 'video_only' ? t('vbt.deleteVideoOnly') : t('vbt.deleteSession')}
            onPress={() => void handleConfirmDelete()}
          />
          <ActionButton secondary label={t('common.cancel')} onPress={() => setConfirmKind(null)} />
        </View>
      </Sheet>

      {/* Free up space (strip old videos) sheet */}
      <Sheet visible={cleanupSheetOpen} title={t('vbt.freeUpSpace')} onClose={() => setCleanupSheetOpen(false)}>
        <View style={styles.sheetGap}>
          <Body>{t('vbt.freeUpSpaceDesc')}</Body>
          <Label>{t('vbt.stripOlderThan')}</Label>
          <MenuList>
            <MenuRow icon="time-outline" label={t('vbt.olderThanDays', { days: 30 })} onPress={() => void handleStripOldVideos(30)} />
            <MenuRow icon="time-outline" label={t('vbt.olderThanDays', { days: 60 })} onPress={() => void handleStripOldVideos(60)} />
            <MenuRow icon="time-outline" label={t('vbt.olderThanDays', { days: 90 })} onPress={() => void handleStripOldVideos(90)} />
          </MenuList>
        </View>
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  storageCard: { gap: 12 },
  storageBar: {
    width: '100%',
    height: 8,
    borderRadius: radii.control,
    borderWidth: 1,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  storageHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sheetGap: { gap: 12 },
});
