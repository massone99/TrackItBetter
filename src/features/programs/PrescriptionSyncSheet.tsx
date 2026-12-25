import * as Crypto from 'expo-crypto';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyWorkoutToPrescription, exerciseSwaps, movesByItself, prescriptionChanges, withSwaps, type ExerciseSwap, type PrescribedMatch } from '../../domain/prescriptionSync';
import type { WorkoutExerciseLike } from '../../domain/userProgram';
import { ActionButton, Body, Label, ListGroup, Sheet, SwitchRow } from '../../shared/components/ui';
import { listExercises } from '../exercises/repository';
import { findSwapsAhead, replaceAhead, type DoneWorkout, type SwapAhead } from './swapAhead';
import { getUserProgram, saveUserProgram } from './userPrograms';

type Known = { id: string; name: string; metric: string; category: string };
type Loaded = { library: Map<string, Known>; swaps: ExerciseSwap[]; ahead: SwapAhead[] };

/**
 * Offers to take a workout done back into the prescribed workout it came from. `structure` (offered when
 * a workout ends) follows the exercises, their order and set counts; `values` (from a past workout) also
 * takes the targets, loads and rest done. When an exercise took the place of another and the program goes on for
 * more weeks, it offers first to replace it in the workouts still to do.
 */
export function PrescriptionSyncSheet({ visible, match, workout, exercises, mode, before, onClose }: {
  visible: boolean;
  match: PrescribedMatch | null;
  workout: DoneWorkout;
  /** What was done, as `comparableExercises` gives it. */
  exercises: readonly WorkoutExerciseLike[];
  mode: 'structure' | 'values';
  /** After an edit: the exercises the workout had before it. Only those that came in with the edit are offered for the next weeks. */
  before?: readonly string[] | null;
  /** `applied` is true when the prescribed workout was updated, 'ahead' when those still to do were too. */
  onClose: (applied: boolean | 'ahead') => void;
}) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  /** Exercises left out of the next weeks, when several were replaced. */
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) { setLoaded(null); setOff(new Set()); setError(null); }
  }

  useEffect(() => {
    if (!visible || !match) return;
    let mounted = true;
    void listExercises().then(async (list) => {
      const library = new Map(list.map((item) => [item.id, item]));
      const swaps = exerciseSwaps(match.session, exercises, (id) => library.get(id));
      const times = (ids: readonly string[], id: string) => ids.filter((item) => item === id).length;
      const cameIn = (id: string) => !before || times(exercises.map((exercise) => exercise.exerciseId), id) > times(before, id);
      const ahead = await findSwapsAhead(match, swaps.filter((swap) => cameIn(swap.to)), workout);
      if (mounted) setLoaded({ library, swaps, ahead });
    }).catch(() => { if (mounted) setLoaded({ library: new Map(), swaps: [], ahead: [] }); });
    return () => { mounted = false; };
    // Read once each time it opens: the page behind makes a new list at every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, match?.session.id]);

  if (!match) return null;
  const { library, swaps, ahead } = loaded ?? { library: new Map<string, Known>(), swaps: [], ahead: [] };
  const progressing = Boolean(match.program.cycle);
  const metricOf = (id: string) => library.get(id)?.metric;
  // The swaps have lines of their own: what is left is compared with them already in.
  const changes = prescriptionChanges(withSwaps(match.session, swaps, metricOf), exercises, progressing);
  const name = (id: string) => library.get(id)?.name ?? id;
  const join = (ids: string[]) => ids.map(name).join(', ');
  const swapLine = (swap: ExerciseSwap) => t('prescriptionSync.replaced', { from: name(swap.from), to: name(swap.to) });
  const lines = [
    ...swaps.filter((swap) => !ahead.some((item) => item.from === swap.from)).map(swapLine),
    changes.added.length ? t('prescriptionSync.added', { list: join(changes.added) }) : null,
    changes.removed.length ? t('prescriptionSync.removed', { list: join(changes.removed) }) : null,
    changes.reordered ? t('prescriptionSync.reordered') : null,
    changes.setsChanged.length ? t('prescriptionSync.sets', { list: join(changes.setsChanged) }) : null,
    mode === 'values' && changes.valuesChanged.length ? t('prescriptionSync.values', { list: join(changes.valuesChanged) }) : null,
  ].filter((line): line is string => line !== null);
  const chosen = ahead.filter((swap) => !off.has(swap.from));

  const run = async (action: () => Promise<unknown>, applied: true | 'ahead') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      onClose(applied);
    } catch {
      setError(t('prescriptionSync.error'));
    } finally {
      setBusy(false);
    }
  };
  const updateThis = () => run(async () => {
    const program = await getUserProgram(match.program.id);
    const current = program?.sessions.find((session) => session.id === match.session.id);
    if (!program || !current) throw new Error('Prescribed workout not found');
    // Numbers the program works out go on with the new exercise; plain ones are taken from what was done.
    const sized = swaps.filter(({ from }) => current.exercises.some((exercise) => exercise.exerciseId === from && movesByItself(exercise, progressing)));
    const updated = applyWorkoutToPrescription(withSwaps(current, sized, metricOf), exercises, mode, () => Crypto.randomUUID(), progressing);
    await saveUserProgram({ id: program.id, name: program.name, sessions: program.sessions.map((session) => (session.id === updated.id ? updated : session)) });
  }, true);

  const list = lines.map((line) => <Body key={line}>{`• ${line}`}</Body>);
  const cancel = t(mode === 'values' ? 'common.cancel' : 'prescriptionSync.notNow');

  // Opens once it knows what to offer, so its title does not change under the finger.
  const open = visible && loaded !== null;
  if (ahead.length > 0) {
    const several = ahead.length > 1;
    return (
      <Sheet
        visible={open}
        onClose={() => onClose(false)}
        title={t(several ? 'prescriptionSync.titleAheadMany' : 'prescriptionSync.titleAhead')}
        body={t('prescriptionSync.bodyAhead', { program: match.program.name })}
      >
        {several ? (
          <ListGroup>
            {ahead.map((swap) => (
              <SwitchRow key={swap.from} title={swapLine(swap)} subtitle={t('prescriptionSync.aheadCount', { count: swap.workouts })} value={!off.has(swap.from)}
                onChange={(on) => setOff((current) => { const next = new Set(current); if (on) next.delete(swap.from); else next.add(swap.from); return next; })} />
            ))}
          </ListGroup>
        ) : (
          <>
            <Body>{swapLine(ahead[0])}</Body>
            <Label>{t('prescriptionSync.aheadCount', { count: ahead[0].workouts })}</Label>
          </>
        )}
        {chosen.filter((swap) => swap.needsMax).map((swap) => <Label key={`max-${swap.from}`}>{t('prescriptionSync.aheadNeedsMax', { name: name(swap.to) })}</Label>)}
        {chosen.filter((swap) => swap.twice).map((swap) => <Label key={`twice-${swap.from}`}>{t('prescriptionSync.aheadTwice', { name: name(swap.to) })}</Label>)}
        {list.length > 0 ? <><Label>{t('prescriptionSync.others')}</Label>{list}</> : null}
        {error ? <Body accessibilityLiveRegion="polite">{error}</Body> : null}
        <ActionButton icon="swap-horizontal" label={t('prescriptionSync.ahead')} disabled={busy || chosen.length === 0} onPress={() => void run(() => replaceAhead(match, chosen, workout), 'ahead')} />
        <ActionButton label={t('prescriptionSync.onlyThis')} secondary disabled={busy} onPress={() => void updateThis()} />
        <ActionButton label={t('prescriptionSync.notNow')} variant="ghost" onPress={() => onClose(false)} />
      </Sheet>
    );
  }

  return (
    <Sheet
      visible={open}
      onClose={() => onClose(false)}
      title={t('prescriptionSync.title', { name: match.session.name })}
      body={t(mode === 'values' ? 'prescriptionSync.bodyValues' : 'prescriptionSync.bodyStructure', { program: match.program.name, workout: match.session.name })}
    >
      {list.length === 0 ? <Body>{t('prescriptionSync.noChanges')}</Body> : list}
      {error ? <Body>{error}</Body> : null}
      <ActionButton icon="checkmark" label={busy ? t('programBuilder.starting') : t('prescriptionSync.update')} disabled={busy || (lines.length === 0 && mode === 'structure')} onPress={() => void updateThis()} />
      <ActionButton label={cancel} secondary onPress={() => onClose(false)} />
    </Sheet>
  );
}
