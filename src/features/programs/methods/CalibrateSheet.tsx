import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { EstablishedMax } from '../../../domain/maxSizing';
import { isLoadMetric, isTimedMetric } from '../../../domain/userProgram';
import { ActionButton, Body, Chip, Label, SectionTitle, Sheet, Stepper } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { formatNumber } from '../../../shared/utils/format';
import { recentBests } from '../maxes';

/** Maxes entered by hand, by exercise reference; null removes one. */
export type MaxChanges = ReadonlyMap<string, { value: number; loadKg: number | null } | null>;

export interface CalibrateItem {
  /** Id of an exercise, or key of a movement not in the library yet. */
  reference: string;
  name: string;
  metric: string | undefined;
  /** Heading it goes under. */
  section: string;
  /** The load the program sets, when it sets one: the max is done with the same. */
  loadKg: number | null;
  /** Something to say about a max: too low or too high to train from. */
  warn?: (value: number) => string | null;
}

interface Props {
  items: readonly CalibrateItem[];
  maxes: ReadonlyMap<string, EstablishedMax>;
  /** Closing keeps what was entered: only what really changed. */
  onClose: (changes: MaxChanges) => void;
}

/** All the maxes of a program in one list, to start training without a test week. */
export function CalibrateSheet({ visible, items, maxes, onClose }: Props & { visible: boolean }) {
  const { t } = useTranslation();
  const [entered, setEntered] = useState<MaxChanges>(new Map());
  const [recent, setRecent] = useState<ReadonlyMap<string, number>>(new Map());
  const references = items.map((item) => item.reference).join('|');
  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    void recentBests(references.split('|')).then((found) => { if (mounted) setRecent(found); }).catch(() => undefined);
    return () => { mounted = false; };
  }, [visible, references]);

  const close = () => {
    const changes = new Map([...entered].filter(([reference, next]) => {
      const before = maxes.get(reference);
      return next ? next.value !== before?.value || next.loadKg !== (before.loadKg ?? null) : before !== undefined;
    }));
    setEntered(new Map());
    onClose(changes);
  };

  return (
    <Sheet visible={visible} onClose={close} title={t('generator.maxes')}>
      <Body>{t('generator.calibrateBody')}</Body>
      {items.map((item, index) => (
        <View key={item.reference} style={styles.item}>
          {item.section !== items[index - 1]?.section ? <SectionTitle title={item.section} /> : null}
          <MaxField
            item={item}
            max={entered.has(item.reference) ? entered.get(item.reference)! : maxes.get(item.reference) ?? null}
            recent={recent.get(item.reference) ?? null}
            onChange={(next) => setEntered((current) => new Map(current).set(item.reference, next))}
          />
        </View>
      ))}
      <ActionButton icon="checkmark" label={t('generator.maxesDoneAction')} onPress={close} />
    </Sheet>
  );
}

function MaxField({ item, max, recent, onChange }: { item: CalibrateItem; max: { value: number; loadKg: number | null } | null; recent: number | null; onChange: (next: { value: number; loadKg: number | null } | null) => void }) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const timed = isTimedMetric(item.metric);
  const loaded = isLoadMetric(item.metric);
  const load = item.loadKg ?? (loaded ? max?.loadKg ?? null : null);
  const set = (value: number, loadKg = load) => onChange(value > 0 ? { value, loadKg: loaded ? loadKg || null : null } : null);
  const warning = max ? item.warn?.(max.value) ?? null : null;
  return (
    <>
      <Stepper layout="row" label={item.name} value={max?.value ?? 0} display={max ? (timed ? t('generator.seconds', { value: max.value }) : String(max.value)) : '–'} min={0} max={timed ? 3600 : 500} editable onChange={(value) => set(value)} />
      {item.loadKg ? <Label>{t('userProgram.kgValue', { value: `+${formatNumber(item.loadKg)}` })}</Label> : null}
      {loaded && !item.loadKg && max ? <Stepper layout="row" label={t('cycle.maxLoad')} value={load ?? 0} display={formatNumber(load ?? 0)} step={2.5} min={0} max={400} editable onChange={(loadKg) => set(max.value, loadKg)} /> : null}
      {warning ? <Label style={{ color: palette.warning }}>{warning}</Label> : null}
      {recent && recent !== max?.value ? <View style={styles.chips}><Chip icon="time-outline" label={t('cycle.maxUseRecent', { value: recent })} onPress={() => set(recent)} /></View> : null}
    </>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
});
