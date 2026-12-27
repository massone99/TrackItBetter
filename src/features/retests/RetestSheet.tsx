import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import type { EstablishedMax } from '../../domain/maxSizing';
import { DEFAULT_RETEST, editedRule, RETEST_WEEK_PRESETS, RETEST_WEEKS, retestState, type RetestRule, type RetestWhen } from '../../domain/retest';
import { DateField, TimeField } from '../../shared/components/DateTimePickers';
import { ActionButton, Body, Label, ListGroup, SegmentedControl, Sheet, SkeletonCard, Stepper, SwitchRow, Text } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { dateFromKey, dateKey } from '../../shared/utils/date';
import { listMaxes } from '../programs/maxes';
import { getUserProgram } from '../programs/userPrograms';
import { getReminderPermission } from '../reminders/notifications';
import { requestRetestPermission } from './notifications';
import { listRetestRules, putRetestRule, removeRetestRule } from './repository';
import { dayText, lastMaxText, timeText, whenText } from './text';

/** The exercise to plan; `program` when it is opened from one. */
export interface RetestTarget {
  exerciseId: string;
  name: string;
  metric: string;
  program?: { id: string; name: string } | null;
}

type Loaded = { rule: RetestRule | null; max: EstablishedMax | null; program: { id: string; name: string } | null; blocked: boolean };

const isBlocked = async () => Platform.OS !== 'web' && (await getReminderPermission().catch(() => 'undetermined')) === 'denied';

async function load(target: RetestTarget): Promise<Loaded> {
  const [rules, maxes, blocked] = await Promise.all([listRetestRules(), listMaxes(), isBlocked()]);
  const max = maxes.get(target.exerciseId) ?? null;
  const stored = rules.find((rule) => rule.exerciseId === target.exerciseId) ?? null;
  // A one-time test already done leaves nothing to change.
  const rule = stored && retestState(stored, max?.at ?? null, new Date()) ? stored : null;
  const linked = rule?.programId && !target.program ? await getUserProgram(rule.programId) : null;
  return { rule, max, blocked, program: target.program ?? (linked && { id: linked.id, name: linked.name }) };
}

/** When to test the max of an exercise again. The same sheet from the library, a program, Today and the reminders. */
export function RetestSheet({ target, onClose, onChanged }: {
  /** Null keeps it closed. */
  target: RetestTarget | null;
  onClose: () => void;
  /** Something was saved or removed; `undo` puts it back. */
  onChanged: (message: string, undo?: () => Promise<void>) => void;
}) {
  // What it shows while it closes.
  const [last, setLast] = useState(target);
  if (target && target !== last) setLast(target);
  return last ? <TargetSheet key={last.exerciseId} target={last} visible={target !== null} onClose={onClose} onChanged={onChanged} /> : null;
}

function TargetSheet({ target, visible, onClose, onChanged }: { target: RetestTarget; visible: boolean; onClose: () => void; onChanged: (message: string, undo?: () => Promise<void>) => void }) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    // Opened again: what was stored may have changed.
    if (visible) { setLoaded(null); setRound((value) => value + 1); }
  }
  useEffect(() => {
    let mounted = true;
    load(target).then((next) => { if (mounted) { setLoaded(next); setFailed(false); } }, () => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, [target, round]);
  if (loaded) return <RetestForm key={round} target={target} loaded={loaded} visible={visible} onClose={onClose} onChanged={onChanged} />;
  return (
    <Sheet visible={visible} onClose={onClose} title={target.name} subtitle={t('retests.title')}>
      {failed ? <><Body>{t('common.loadError')}</Body><ActionButton icon="refresh" label={t('home.retry')} onPress={() => { setFailed(false); setRound((value) => value + 1); }} /></> : <SkeletonCard lines={4} />}
    </Sheet>
  );
}

function RetestForm({ target, loaded, visible, onClose, onChanged }: { target: RetestTarget; loaded: Loaded; visible: boolean; onClose: () => void; onChanged: (message: string, undo?: () => Promise<void>) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const { rule, max, program } = loaded;
  const [now] = useState(() => new Date());
  const [when, setWhen] = useState<RetestWhen>(rule?.when ?? DEFAULT_RETEST.when);
  // The other way of choosing keeps its value while this one is on screen.
  const [weeks, setWeeks] = useState(rule?.when.kind === 'every' ? rule.when.weeks : DEFAULT_RETEST.when.kind === 'every' ? DEFAULT_RETEST.when.weeks : 3);
  const [date, setDate] = useState(() => {
    const today = dateKey(now);
    const inTwoWeeks = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14));
    return rule?.when.kind === 'once' && rule.when.date >= today ? rule.when.date : inTwoWeeks;
  });
  const [time, setTime] = useState({ hour: rule?.hour ?? DEFAULT_RETEST.hour, minute: rule?.minute ?? DEFAULT_RETEST.minute });
  const [notify, setNotify] = useState(rule?.notify ?? DEFAULT_RETEST.notify);
  const [linked, setLinked] = useState(program !== null && (rule ? rule.programId === program.id : true));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [blocked, setBlocked] = useState(loaded.blocked);
  /** Saved, but the notification cannot arrive: says so before closing. */
  const [warned, setWarned] = useState(false);

  const draft = editedRule(rule, { exerciseId: target.exerciseId, when, ...time, notify, programId: linked && program ? program.id : null }, now);
  const state = retestState(draft, max?.at ?? null, now);
  const day = state === null ? '' : state.isDue ? t(max ? 'retests.today' : 'retests.firstToday') : dayText(state.day, now);

  const run = async (action: () => Promise<void>) => {
    if (saving) return;
    setSaving(true);
    setError(false);
    try { await action(); } catch { setError(true); } finally { setSaving(false); }
  };
  const save = () => run(async () => {
    await putRetestRule(draft);
    onChanged(t('retests.saved', { name: target.name }));
    if (notify && Platform.OS !== 'web') {
      const denied = await requestRetestPermission().catch(() => 'denied') !== 'granted';
      // Said once: with the permission already refused the sheet showed it from the start.
      if (denied && !blocked) { setBlocked(true); setWarned(true); return; }
    }
    onClose();
  });
  const remove = () => run(async () => {
    const before = await removeRetestRule(target.exerciseId);
    onChanged(t('retests.removed', { name: target.name }), before ? () => putRetestRule(before) : undefined);
    onClose();
  });

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={target.name}
      subtitle={t('retests.title')}
      footer={<ActionButton icon="checkmark" label={t(warned ? 'retests.done' : saving ? 'retests.saving' : 'retests.save')} disabled={saving} onPress={warned ? onClose : () => void save()} />}
    >
      <View accessible accessibilityLiveRegion="polite" style={[styles.summary, { backgroundColor: palette.accentSoft }]}>
        <Label style={{ color: palette.accentStrong }}>{t('retests.nextTest')}</Label>
        <Text style={[styles.day, { color: palette.text }]}>{day}</Text>
        <Text style={[styles.detail, { color: palette.text }]}>{[whenText(when, t), notify ? t('retests.at', { time: timeText(time.hour, time.minute) }) : null].filter(Boolean).join(' · ')}</Text>
        <Text style={[styles.detail, { color: palette.textMuted }]}>{lastMaxText(max, target.metric, now, t)}</Text>
      </View>
      {error ? <Text accessibilityRole="alert" style={[styles.detail, { color: palette.warning }]}>{t('retests.saveError')}</Text> : null}
      {blocked && notify ? (
        <View style={styles.blocked}>
          <Body>{t(warned ? 'retests.savedBlocked' : 'retests.blocked')}</Body>
          <ActionButton secondary compact icon="settings-outline" label={t('common.openSettings')} onPress={() => { void Linking.openSettings(); }} />
        </View>
      ) : null}
      {warned ? null : (
        <>
          <SegmentedControl<RetestWhen['kind']>
            value={when.kind}
            onChange={(kind) => setWhen(kind === 'every' ? { kind, weeks } : { kind, date })}
            options={[{ value: 'every', label: t('retests.modeEvery') }, { value: 'once', label: t('retests.modeOnce') }]}
          />
          {when.kind === 'every' ? (
            <Stepper
              layout="row"
              label={t('retests.weeks')}
              value={when.weeks}
              min={RETEST_WEEKS.min}
              max={RETEST_WEEKS.max}
              presets={[...RETEST_WEEK_PRESETS]}
              onChange={(next) => { setWeeks(next); setWhen({ kind: 'every', weeks: next }); }}
            />
          ) : (
            <DateField
              label={t('retests.date')}
              value={dateFromKey(when.date)}
              locale={i18n.language}
              minDate={now}
              onChange={(next) => { const key = dateKey(next); setDate(key); setWhen({ kind: 'once', date: key }); }}
            />
          )}
          <ListGroup>
            <SwitchRow icon="notifications-outline" title={t('retests.notify')} subtitle={t('retests.notifyBody')} value={notify} onChange={setNotify} />
            {program ? <SwitchRow icon="albums-outline" title={t('retests.link', { program: program.name })} subtitle={t('retests.linkBody')} value={linked} onChange={setLinked} /> : null}
          </ListGroup>
          {notify ? <TimeField label={t('reminders.time')} hour={time.hour} minute={time.minute} locale={i18n.language} onChange={(hour, minute) => setTime({ hour, minute })} /> : null}
          {rule ? <ActionButton variant="ghost" icon="trash-outline" label={t('retests.remove')} disabled={saving} onPress={() => void remove()} /> : null}
        </>
      )}
    </Sheet>
  );
}

/** The sheet with its messages, for a page: `open` it on an exercise, and put `toast` in the page's overlay. */
export function useRetestSheet(onChange: () => void) {
  const [target, setTarget] = useState<RetestTarget | null>(null);
  const [notice, setNotice] = useState<{ message: string; undo?: () => Promise<void> } | null>(null);
  const close = useCallback(() => setTarget(null), []);
  return {
    open: setTarget,
    say: (message: string, undo?: () => Promise<void>) => setNotice({ message, undo }),
    notice,
    clear: () => setNotice(null),
    sheet: <RetestSheet target={target} onClose={close} onChanged={(message, undo) => { setNotice({ message, undo }); onChange(); }} />,
  };
}

const baseStyles = StyleSheet.create({
  summary: { borderRadius: radii.control, padding: spacing.lg, gap: spacing.xs },
  day: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32 },
  detail: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  blocked: { gap: spacing.sm },
});
