import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { UserProgram } from '../../../domain/userProgram';
import { tapFeedback, Toast } from '../../../shared/components/ui';
import { ExercisePicker } from '../../exercises/ExercisePicker';
import { getExerciseProgressions } from '../../progressions/chains';
import { takePendingExercise } from '../pendingExercise';
import { workoutLabel } from './labels';
import { loadReplacement, planReplacement, replaceFromHere, type ReplaceChoice, type ReplaceTarget } from './replaceFromHere';
import { ReplaceSheet, type Loaded } from './ReplaceSheet';

/** Marks an exercise created on the way as meant for this sheet. */
const WAITING = 'replace-from-here';

type Opening = { target: ReplaceTarget; name: string };

/**
 * "Replace from here on", wherever it is opened: its sheet, the search and the page for a new exercise on the way, and
 * the message with Undo. `onChanged` gets the program as it is now, after replacing or after undoing.
 */
export function useReplaceFromHere({ onChanged, bottomOffset }: { onChanged: (program: UserProgram | null) => void; bottomOffset?: number }): {
  open: (target: ReplaceTarget, name: string) => void;
  sheet: ReactNode;
  toast: ReactNode;
  /** The exercise that just took a place, to light it up once. */
  arrived: string | null;
} {
  const { t } = useTranslation();
  const [opening, setOpening] = useState<Opening | null>(null);
  const [stage, setStage] = useState<'closed' | 'sheet' | 'search' | 'away'>('closed');
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<{ message: string; undo?: () => Promise<UserProgram | null>; from?: string } | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  /** The last load asked for: an older one that ends later says nothing. */
  const latest = useRef(0);
  /** Set while the person is on the page of a new exercise. */
  const away = useRef<ReplaceTarget | null>(null);

  const load = useCallback(async (target: ReplaceTarget) => {
    const ticket = latest.current + 1;
    latest.current = ticket;
    setFailed(false);
    try {
      // Without its progressions the search still works.
      const [context, tree] = await Promise.all([loadReplacement(target), getExerciseProgressions(target.exerciseId).then((found) => found.tree, () => null)]);
      if (latest.current === ticket) setLoaded({ context, tree });
    } catch {
      if (latest.current === ticket) setFailed(true);
    }
  }, []);

  const open = (target: ReplaceTarget, name: string) => {
    setOpening({ target, name });
    setLoaded(null);
    setTo(null);
    setError(false);
    setRound((value) => value + 1);
    setStage('sheet');
    void load(target);
  };
  const close = () => setStage('closed');

  // Back from the page of a new exercise: with it, or as it was. Read on focus only, so leaving does not count as coming back.
  useFocusEffect(useCallback(() => {
    const target = away.current;
    if (!target) return;
    away.current = null;
    const created = takePendingExercise(WAITING);
    void load(target).then(() => {
      if (created) setTo(created.exerciseId);
      setStage('sheet');
    });
  }, [load]));

  const create = (typed?: string) => {
    if (!opening) return;
    away.current = opening.target;
    setStage('away');
    router.push({ pathname: '/exercise/new', params: { addToProgram: WAITING, ...(typed ? { name: typed } : {}) } });
  };

  const confirm = async (choice: ReplaceChoice) => {
    const context = loaded?.context;
    if (!context || busy) return;
    setBusy(true);
    setError(false);
    try {
      const now = new Date();
      const plan = planReplacement(context, choice, now);
      const done = await replaceFromHere(context, choice, now);
      const names = { from: opening?.name ?? '', to: context.library.find((exercise) => exercise.id === choice.to)?.name ?? '' };
      const message = t('replaceAhead.done', { count: done.workouts, ...names });
      tapFeedback('success');
      setStage('closed');
      setArrived(choice.to);
      setNotice({ message: choice.test && plan.first ? t('replaceAhead.doneTest', { done: message, name: workoutLabel(done.program, plan.first.session) }) : message, undo: done.undo, from: names.from });
      onChanged(done.program);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    const { undo: back, from } = notice ?? {};
    if (!back) return;
    setArrived(null);
    try {
      onChanged(await back());
      setNotice({ message: t('replaceAhead.undone', { from }) });
    } catch {
      setNotice({ message: t('replaceAhead.undoError'), undo: back, from });
    }
  };

  return {
    open,
    arrived,
    toast: <Toast message={notice?.message ?? null} actionLabel={notice?.undo ? t('userProgram.undo') : undefined} onAction={notice?.undo ? () => void undo() : undefined} onHide={() => { setNotice(null); setArrived(null); }} bottomOffset={bottomOffset} />,
    // Gone at once when leaving for another page: a sheet still closing would stay over it.
    sheet: opening && stage !== 'away' ? (
      <>
        <ReplaceSheet
          key={round}
          visible={stage === 'sheet'}
          name={opening.name}
          loaded={loaded}
          failed={failed}
          to={to}
          busy={busy}
          error={error}
          onChoose={(id) => { setTo(id); setError(false); }}
          onSearch={() => setStage('search')}
          onCreate={() => create()}
          onConfirm={(choice) => void confirm(choice)}
          onRetry={() => void load(opening.target)}
          onClose={close}
        />
        <ExercisePicker
          visible={stage === 'search'}
          title={t('replaceAhead.chooseTitle')}
          subtitle={opening.name}
          include={(choice) => choice.id !== opening.target.exerciseId}
          onChoose={(choice) => { setTo(choice.id); setStage('sheet'); }}
          onCreate={create}
          onClose={() => setStage('sheet')}
        />
      </>
    ) : null,
  };
}
