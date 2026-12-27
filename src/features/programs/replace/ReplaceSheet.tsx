import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { measureOf } from '../../../domain/userProgram';
import { ActionButton, Body, Label, ListGroup, ListRow, MenuGroup, Sheet, SkeletonCard, SwitchRow, Text } from '../../../shared/components/ui';
import { Unfold } from '../../../shared/components/Unfold';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import type { ExerciseTree } from '../../../domain/progressionGraph';
import { lastMaxText } from '../../retests/text';
import { describePrescription } from '../describe';
import { canTest, planReplacement, testIsOptional, type ReplaceChoice, type ReplaceContext } from './replaceFromHere';
import { workoutLabel } from './labels';
import { suggestReplacements, type Suggestion } from './suggest';
import { SwapNames } from './SwapNames';

const ICON = { harder: 'arrow-up', easier: 'arrow-down', variation: 'swap-horizontal', prerequisite: 'lock-open-outline', group: 'body-outline' } as const;

export type Loaded = { context: ReplaceContext | null; tree: ExerciseTree | null };

/** "Replace from here on": which exercise, where, whether to find its max, and what that gives before saying yes. */
export function ReplaceSheet({ visible, name, loaded, failed, to, busy, error, onChoose, onSearch, onCreate, onConfirm, onRetry, onClose }: {
  visible: boolean;
  /** The exercise that goes away. */
  name: string;
  /** Null while it loads. */
  loaded: Loaded | null;
  failed: boolean;
  /** The one that takes its place; null while it is being chosen. */
  to: string | null;
  busy: boolean;
  error: boolean;
  onChoose: (id: string | null) => void;
  onSearch: () => void;
  onCreate: () => void;
  onConfirm: (choice: ReplaceChoice) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const context = loaded?.context ?? null;
  const [once, setOnce] = useState(false);
  const [wantsTest, setWantsTest] = useState(true);
  const testable = context !== null && to !== null && canTest(context, to);
  const test = testable && (wantsTest || !testIsOptional(context, to));
  const plan = useMemo(() => (context && to && context.holding.length > 0 ? planReplacement(context, { to, once, test }) : null), [context, to, once, test]);

  if (!context || context.holding.length === 0) {
    const missing = loaded !== null || failed;
    return (
      <Sheet visible={visible} onClose={onClose} title={name} subtitle={t('replaceAhead.action')}>
        {!missing ? <SkeletonCard lines={4} /> : failed ? (
          <><Body>{t('common.loadError')}</Body><ActionButton icon="refresh" label={t('home.retry')} onPress={onRetry} /></>
        ) : <><Label>{t('replaceAhead.emptyTitle')}</Label><Body>{t('replaceAhead.emptyBody', { name })}</Body></>}
      </Sheet>
    );
  }
  if (!to || !plan) {
    return (
      <Sheet visible={visible} onClose={onClose} title={name} subtitle={t('replaceAhead.action')} contentKey="choose">
        <Suggestions loaded={loaded!} context={context} onChoose={onChoose} onSearch={onSearch} onCreate={onCreate} />
      </Sheet>
    );
  }
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('replaceAhead.action')}
      contentKey="confirm"
      footer={<ActionButton icon="swap-horizontal" label={busy ? t('replaceAhead.saving') : t('replaceAhead.confirm', { count: plan.workouts })} disabled={busy || plan.workouts === 0} onPress={() => onConfirm({ to, once, test })} />}
    >
      <Confirm context={context} from={name} to={to} once={once} test={test} testable={testable} plan={plan} error={error} onOnce={setOnce} onTest={setWantsTest} onChange={() => onChoose(null)} />
    </Sheet>
  );
}

function Suggestions({ loaded, context, onChoose, onSearch, onCreate }: { loaded: Loaded; context: ReplaceContext; onChoose: (id: string) => void; onSearch: () => void; onCreate: () => void }) {
  const { t } = useTranslation();
  const [now] = useState(() => new Date());
  const { library, maxes, holding, target } = context;
  const byId = new Map(library.map((exercise) => [exercise.id, exercise]));
  const old = byId.get(target.exerciseId);
  const suggestions = old ? suggestReplacements(old, library, loaded.tree, new Set(holding.flatMap((session) => session.exercises.map((exercise) => exercise.exerciseId)))) : [];
  const subtitle = ({ id, relation }: Suggestion) => [
    relation === 'group' ? t('replaceAhead.sameGroup') : t(`chains.relation.${relation}`),
    maxes.has(id) ? lastMaxText(maxes.get(id)!, byId.get(id)!.metric, now, t) : null,
  ].filter(Boolean).join(' · ');
  return (
    <Unfold>
      <MenuGroup title={t('replaceAhead.chooseTitle')}>
        {suggestions.length === 0 ? <Body>{t('replaceAhead.none')}</Body> : (
          <ListGroup>
            {suggestions.map((item) => <ListRow key={item.id} icon={ICON[item.relation]} title={byId.get(item.id)!.name} subtitle={subtitle(item)} onPress={() => onChoose(item.id)} />)}
          </ListGroup>
        )}
        <ListGroup>
          <ListRow icon="search-outline" title={t('replaceAhead.search')} onPress={onSearch} />
          <ListRow icon="add" title={t('replaceAhead.create')} onPress={onCreate} />
        </ListGroup>
      </MenuGroup>
    </Unfold>
  );
}

function Confirm({ context, from, to, once, test, testable, plan, error, onOnce, onTest, onChange }: {
  context: ReplaceContext; from: string; to: string; once: boolean; test: boolean; testable: boolean;
  plan: ReturnType<typeof planReplacement>; error: boolean;
  onOnce: (once: boolean) => void; onTest: (test: boolean) => void; onChange: () => void;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const [now] = useState(() => new Date());
  const { library, maxes, holding, startsHere, program, target } = context;
  const next = library.find((exercise) => exercise.id === to);
  const metric = next?.metric ?? 'reps';
  const max = maxes.get(to) ?? null;
  const maxText = lastMaxText(max, metric, now, t);
  const first = workoutLabel(program, holding[0]);
  const optional = testIsOptional(context, to);
  const otherMeasure = measureOf(library.find((exercise) => exercise.id === target.exerciseId)?.metric) !== measureOf(metric);
  const row = (item: NonNullable<typeof plan.first>, title: string, strong: boolean) => (
    <View style={styles.line}>
      <Text style={[styles.lineTitle, { color: strong ? palette.accentStrong : palette.textMuted }]}>{title}</Text>
      <Text style={[styles.lineSets, { color: palette.text }]}>{describePrescription(item.exercise, metric, t)}</Text>
    </View>
  );
  return (
    <>
      <SwapNames from={from} to={next?.name ?? to} detail={testable ? maxText : ''} />
      <ActionButton compact secondary icon="swap-vertical-outline" label={t('replaceAhead.change')} onPress={onChange} />
      {holding.length > 1 ? (
        <MenuGroup title={t('replaceAhead.where')}>
          <ListGroup>
            <ListRow title={startsHere ? t('replaceAhead.here', { count: holding.length - 1 }) : t('replaceAhead.from', { count: holding.length, name: first })} selected={!once} onPress={() => onOnce(false)} />
            <ListRow title={startsHere ? t('replaceAhead.onlyHere') : t('replaceAhead.onlyFirst', { name: first })} selected={once} onPress={() => onOnce(true)} />
          </ListGroup>
        </MenuGroup>
      ) : null}
      {testable && optional ? (
        <ListGroup>
          <SwitchRow icon="trophy-outline" title={t('replaceAhead.test')} subtitle={test ? (max ? t('replaceAhead.testOver', { max: maxText }) : maxText) : max ? t('replaceAhead.testOff', { max: maxText }) : t('replaceAhead.testOffPlain')} value={test} onChange={onTest} />
        </ListGroup>
      ) : null}
      {/* Says again what is about to happen each time a choice changes it. */}
      <View accessible accessibilityLiveRegion="polite" style={[styles.preview, { backgroundColor: palette.accentSoft }]}>
        <Unfold key={`${to}-${once}-${test}`} style={styles.lines}>
          {plan.first ? row(plan.first, t('replaceAhead.first', { name: workoutLabel(program, plan.first.session) }), true) : null}
          {plan.then ? row(plan.then, t('replaceAhead.then', { name: workoutLabel(program, plan.then.session) }), false) : null}
        </Unfold>
      </View>
      {testable && !optional ? <Label>{t('replaceAhead.testNeeded')}</Label> : null}
      {plan.twice ? <Label>{t('replaceAhead.twice')}</Label> : null}
      {otherMeasure ? <Label>{t('replaceAhead.otherMeasure')}</Label> : null}
      <Label>{t('replaceAhead.logStays')}</Label>
      {error ? <Text accessibilityRole="alert" style={[styles.lineSets, { color: palette.warning }]}>{t('replaceAhead.error')}</Text> : null}
    </>
  );
}

const baseStyles = StyleSheet.create({
  preview: { borderRadius: radii.surface, padding: spacing.lg },
  lines: { gap: spacing.md },
  line: { gap: 2 },
  lineTitle: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  lineSets: { fontFamily: fonts.mono, fontSize: 14, lineHeight: 20 },
});
