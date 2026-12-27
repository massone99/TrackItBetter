import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { EstablishedMax } from '../../../domain/maxSizing';
import { isLoadMetric, isTimedMetric } from '../../../domain/userProgram';
import { HoldDurationField } from '../../../shared/components/DateTimePickers';
import { ActionButton, Body, Chip, Label, ListGroup, ListRow, Sheet, Stepper } from '../../../shared/components/ui';
import { formatNumber } from '../../../shared/utils/format';
import { saveMaxes } from '../maxes';
import { formatDay } from './CycleCard';

export interface MaxItem {
  exerciseId: string;
  name: string;
  metric: string;
  max: EstablishedMax | null;
  /** Best completed set of the last months, offered as a starting value. */
  recent: number | null;
}

/** The person's max for each exercise of a program; a tap opens the editor for one. */
export function MaxRows({ items, onChanged, onReplace }: { items: readonly MaxItem[]; onChanged: () => void; /** Offers another exercise in its place. */ onReplace?: (item: MaxItem) => void }) {
  const { t } = useTranslation();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((item) => item.exerciseId === openId) ?? null;
  const valueOf = (item: MaxItem) => {
    if (!item.max) return t('cycle.maxNone');
    const value = isTimedMetric(item.metric) ? t('userProgram.secondsValue', { value: item.max.value }) : String(item.max.value);
    return item.max.loadKg ? `${value} · ${t('userProgram.kgValue', { value: formatNumber(item.max.loadKg) })}` : value;
  };
  return (
    <>
      <ListGroup>
        {items.map((item) => (
          <ListRow
            key={item.exerciseId}
            title={item.name}
            subtitle={item.max ? [t('cycle.maxSince', { date: formatDay(new Date(item.max.at)) }), item.max.previous ? t('cycle.maxChange', { value: item.max.previous }) : null].filter(Boolean).join(' · ') : undefined}
            value={valueOf(item)}
            onPress={() => setOpenId(item.exerciseId)}
          />
        ))}
      </ListGroup>
      <Sheet visible={open !== null} onClose={() => setOpenId(null)} title={open?.name ?? ''}>
        {open ? <MaxFields key={open.exerciseId} item={open} onDone={() => { setOpenId(null); onChanged(); }} /> : null}
        {open && onReplace ? <ActionButton icon="git-compare-outline" secondary label={t('replaceAhead.action')} onPress={() => { setOpenId(null); onReplace(open); }} /> : null}
      </Sheet>
    </>
  );
}

/** The fields to enter a max by hand. `result`: it is the outcome of a test just done, so there is nothing to clear. */
export function MaxFields({ item, result = false, onDone }: { item: MaxItem; result?: boolean; onDone: () => void }) {
  const { t } = useTranslation();
  const timed = isTimedMetric(item.metric);
  const [value, setValue] = useState(item.max?.value ?? item.recent ?? (timed ? 30 : 10));
  const [loadKg, setLoadKg] = useState(item.max?.loadKg ?? 0);
  const store = async (next: { value: number; loadKg: number | null } | null) => {
    await saveMaxes(new Map([[item.exerciseId, next]]));
    onDone();
  };
  return (
    <>
      <Body>{t('cycle.maxesBody')}</Body>
      {timed
        ? <HoldDurationField label={t('cycle.maxSeconds')} value={value} min={1} max={3600} onChange={setValue} />
        : <Stepper layout="row" label={t('cycle.maxReps')} value={value} min={1} max={500} editable onChange={setValue} />}
      {isLoadMetric(item.metric) ? <Stepper layout="row" label={t('cycle.maxLoad')} value={loadKg} display={t('userProgram.kgValue', { value: formatNumber(loadKg) })} step={2.5} min={0} max={400} editable onChange={setLoadKg} /> : null}
      {item.recent && item.recent !== value ? (
        <View style={styles.chips}><Chip icon="time-outline" label={t('cycle.maxUseRecent', { value: item.recent })} onPress={() => setValue(item.recent!)} /></View>
      ) : null}
      <ActionButton icon="checkmark" label={t('cycle.maxSave')} onPress={() => void store({ value, loadKg: isLoadMetric(item.metric) ? loadKg : null })} />
      {item.max && !result ? <ActionButton icon="trash-outline" variant="ghost" label={t('cycle.maxClear')} onPress={() => void store(null)} /> : null}
    </>
  );
}

/** The same rows in a sheet, for the program page. */
export function MaxesSheet({ visible, items, onChanged, onReplace, onClose }: { visible: boolean; items: readonly MaxItem[]; onChanged: () => void; onReplace?: (item: MaxItem) => void; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('cycle.maxes')}>
      <Label>{t('cycle.maxesBody')}</Label>
      <MaxRows items={items} onChanged={onChanged} onReplace={onReplace} />
    </Sheet>
  );
}

const styles = StyleSheet.create({ chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });
