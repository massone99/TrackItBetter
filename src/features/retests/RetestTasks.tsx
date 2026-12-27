import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ShowMore, usePaged } from '../../shared/components/paging';
import { ActionButton, Card, Icon, IconButton, Label, MenuGroup, MenuRow, Sheet, Text, useScrollControl } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { MaxFields } from '../programs/cycle/Maxes';
import { postponeRetest, putRetestRule, skipRetest, type Retest } from './repository';
import type { useRetestSheet } from './RetestSheet';
import { lastMaxText } from './text';

const SHOWN = 3;
/** Days a test can be put off by. */
const DELAYS = [1, 3, 7] as const;

/** A max test to do today. */
export interface RetestTask extends Retest {
  /** The next workout of a program already tests it: its name, and what starts it. */
  inWorkout: { name: string; start: () => void } | null;
}

/** "To do" on Today: the max tests whose day has come. Shown only when there is one. */
export function RetestTasks({ tasks, focus, busy, retests, onTest, onChange }: {
  tasks: readonly RetestTask[];
  /** The exercise of the notification just tapped, and which tap it was: its task is brought into view and marked. */
  focus: { exerciseId: string; tap: string } | null;
  busy: boolean;
  retests: ReturnType<typeof useRetestSheet>;
  onTest: (task: RetestTask) => void;
  onChange: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const scroll = useScrollControl();
  const focused = useRef<View>(null);
  const [menu, setMenu] = useState<RetestTask | null>(null);
  const [entering, setEntering] = useState<RetestTask | null>(null);
  // The task a notification asked for comes first, so it is never behind "Show more".
  const ordered = [...tasks].sort((a, b) => Number(b.rule.exerciseId === focus?.exerciseId) - Number(a.rule.exerciseId === focus?.exerciseId));
  const { shown, remaining, more } = usePaged(ordered, SHOWN);
  const here = tasks.some((task) => task.rule.exerciseId === focus?.exerciseId);
  const tap = focus?.tap;
  useEffect(() => { if (here && tap) scroll?.keepInView(focused.current, true); }, [here, tap, scroll]);
  const now = new Date();

  const apply = async (action: () => Promise<Awaited<ReturnType<typeof skipRetest>>>, message: string) => {
    setMenu(null);
    try {
      const before = await action();
      retests.say(message, before ? () => putRetestRule(before) : undefined);
      onChange();
    } catch {
      retests.say(t('retests.saveError'));
    }
  };

  return (
    <>
      {tasks.length > 0 ? (
        <Card style={styles.card}>
          <View style={styles.header}>
            <Icon name="alarm-outline" size={18} color={palette.accentStrong} />
            <Label style={[styles.headerText, { color: palette.accentStrong }]}>{t('retests.todo')}</Label>
          </View>
          {shown.map((task, index) => {
            const { exerciseId } = task.rule;
            const marked = focus?.exerciseId === exerciseId;
            const { lateDays } = task.state;
            return (
              <View key={exerciseId} ref={marked ? focused : undefined} collapsable={false} style={[styles.task, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border }]}>
                <View style={styles.top}>
                  <View style={[styles.copy, marked && { borderLeftWidth: 3, borderLeftColor: palette.accentStrong, paddingLeft: spacing.sm }]}>
                    <Text style={[styles.name, { color: palette.text }]}>{t(task.max ? 'retests.task' : 'retests.taskFirst', { name: task.name })}</Text>
                    <Text style={[styles.detail, { color: palette.textMuted }]}>{lastMaxText(task.max, task.metric, now, t)}</Text>
                    {lateDays > 0 && task.max ? <Text style={[styles.detail, { color: palette.warning }]}>{t('retests.late', { count: lateDays })}</Text> : null}
                    {task.inWorkout ? <Text style={[styles.detail, { color: palette.text }]}>{t('retests.inWorkout', { name: task.inWorkout.name })}</Text> : null}
                  </View>
                  <IconButton icon="ellipsis-horizontal" tone="plain" label={t('retests.options', { name: task.name })} onPress={() => setMenu(task)} />
                </View>
                <ActionButton
                  secondary
                  icon="play"
                  label={t(task.inWorkout ? 'retests.startWorkout' : 'retests.testNow')}
                  accessibilityLabel={`${t(task.inWorkout ? 'retests.startWorkout' : 'retests.testNow')}, ${task.name}`}
                  disabled={busy}
                  onPress={() => (task.inWorkout ? task.inWorkout.start() : onTest(task))}
                />
              </View>
            );
          })}
          <ShowMore remaining={remaining} onPress={more} />
        </Card>
      ) : null}

      <Sheet visible={menu !== null} onClose={() => setMenu(null)} title={menu?.name ?? ''} subtitle={t('retests.title')}>
        {menu ? (
          <>
            <MenuGroup>
              <MenuRow icon="create-outline" label={t('retests.enter')} onPress={() => { setEntering(menu); setMenu(null); }} />
              {menu.inWorkout ? <MenuRow icon="play" label={t('retests.testAlone')} onPress={() => { setMenu(null); onTest(menu); }} /> : null}
              <MenuRow icon="alarm-outline" label={t('retests.change')} onPress={() => { setMenu(null); retests.open({ exerciseId: menu.rule.exerciseId, name: menu.name, metric: menu.metric }); }} />
            </MenuGroup>
            <MenuGroup title={t('retests.postpone')}>
              {DELAYS.map((days) => (
                <MenuRow key={days} icon="calendar-outline" label={t(`retests.delay.${days}`)} onPress={() => void apply(() => postponeRetest(menu.rule.exerciseId, days), t('retests.postponed', { name: menu.name }))} />
              ))}
              <MenuRow icon="close" label={t('retests.skip')} onPress={() => void apply(() => skipRetest(menu.rule.exerciseId), t('retests.skipped', { name: menu.name }))} />
            </MenuGroup>
          </>
        ) : null}
      </Sheet>

      <Sheet visible={entering !== null} onClose={() => setEntering(null)} title={entering?.name ?? ''} subtitle={t('retests.enter')}>
        {entering ? (
          <MaxFields
            key={entering.rule.exerciseId}
            result
            item={{ exerciseId: entering.rule.exerciseId, name: entering.name, metric: entering.metric, max: entering.max, recent: null }}
            onDone={() => { retests.say(t('retests.entered', { name: entering.name })); setEntering(null); onChange(); }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

const baseStyles = StyleSheet.create({
  card: { gap: spacing.md, borderRadius: radii.surface },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headerText: { flexShrink: 1 },
  task: { gap: spacing.sm, paddingTop: spacing.xs },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 },
  detail: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
});
