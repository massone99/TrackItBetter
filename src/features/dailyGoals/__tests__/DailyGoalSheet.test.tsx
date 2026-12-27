import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { DailyGoal } from '../../../domain/dailyGoals';
import i18n from '../../../shared/i18n';
import { dateKey } from '../../../shared/utils/date';
import { ThemeProvider } from '../../../shared/theme/ThemeProvider';
import { DailyGoalSheet, type GoalDraft } from '../DailyGoalSheet';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
// The picker is a full-screen search of its own: here it offers one exercise in time and one in reps.
jest.mock('../../exercises/ExercisePicker', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    ExercisePicker: ({ visible, include, onChoose }: { visible: boolean; include?: (choice: { metric: string }) => boolean; onChoose: (choice: unknown) => void }) => (visible
      ? <>
        {[['plank', 'Plank', 'time'], ['push-up', 'Push-up', 'reps'], ['carry', 'Carry', 'distance']].map(([id, name, metric]) => (
          <Pressable key={id} accessibilityRole="button" accessibilityLabel={`pick-${id}`} onPress={() => onChoose({ id, name, metric, category: 'core', extraCategories: '[]', level: null })} />
        ))}
        <Text>{`offers: ${['time', 'time_load', 'reps', 'reps_load', 'distance'].filter((metric) => !include || include({ metric })).join()}`}</Text>
      </>
      : null),
  };
});

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const t = (key: string, options?: Record<string, string>) => String(i18n.t(key, options as never));

function renderSheet(props: { initial: GoalDraft | null; goals?: readonly DailyGoal[]; period?: 'day' | 'week' }) {
  const onSave = jest.fn();
  render(<SafeAreaProvider initialMetrics={metrics}><ThemeProvider>
    <DailyGoalSheet visible period={props.period ?? 'day'} initial={props.initial} goals={props.goals} onSave={onSave} onClose={jest.fn()} />
  </ThemeProvider></SafeAreaProvider>);
  return onSave;
}
const newDraft: GoalDraft = { scope: 'exercise', key: 'plank', measure: 'minutes', target: 180, label: 'Plank' };
const addButton = (amount = '3:00') => screen.getByRole('button', { name: new RegExp(`^${t('dailyGoals.addSummary', { name: 'Plank', amount }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });

beforeAll(async () => { await i18n.changeLanguage('en'); });

describe('DailyGoalSheet, goals on one exercise', () => {
  it('saves a time goal on the exercise it was opened on, offering its own measure and hard sets', () => {
    const onSave = renderSheet({ initial: newDraft });
    expect(screen.getByRole('button', { name: t('dailyGoals.measure.hardSets') })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('dailyGoals.measure.reps') })).toBeNull();
    fireEvent.press(addButton());
    expect(onSave).toHaveBeenCalledWith({ drafts: [{ id: undefined, scope: 'exercise', key: 'plank', measure: 'minutes', target: 180 }], removeIds: [] });
  });

  it('edits the goal the exercise already has instead of adding a second one', () => {
    const existing: DailyGoal = { id: 'g1', scope: 'exercise', key: 'plank', measure: 'minutes', target: 60 };
    const onSave = renderSheet({ initial: newDraft, goals: [existing] });
    fireEvent.press(addButton());
    expect(onSave).toHaveBeenCalledWith({ drafts: [expect.objectContaining({ id: 'g1', key: 'plank', target: 180 })], removeIds: [] });
  });

  it('picks an exercise measured in time or in reps, from the scope chip', () => {
    const onSave = renderSheet({ initial: null });
    fireEvent.press(screen.getByRole('button', { name: t('dailyGoals.scopeShort.exercise') }));
    fireEvent.press(screen.getByRole('button', { name: t('dailyGoals.pickExercise') }));
    expect(screen.getByText('offers: time,time_load,reps,reps_load,distance')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'pick-plank' }));
    // A new goal starts from the sheet's own default (one minute a day).
    fireEvent.press(addButton('1:00'));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ drafts: [expect.objectContaining({ scope: 'exercise', key: 'plank', measure: 'minutes' })] }));
  });

  it('counts reps for an exercise measured in reps, and goes back to time for a hold', () => {
    const onSave = renderSheet({ initial: null, period: 'week' });
    fireEvent.press(screen.getByRole('button', { name: t('dailyGoals.scopeShort.exercise') }));
    // Nothing to set before knowing what is counted.
    expect(screen.queryByText(t('weeklyGoals.totalTitle'))).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('dailyGoals.pickExercise') }));
    fireEvent.press(screen.getByRole('button', { name: 'pick-push-up' }));
    fireEvent.press(screen.getByRole('button', { name: `Add · Push-up 150 ${t('dailyGoals.repsUnit')}` }));
    expect(onSave).toHaveBeenLastCalledWith({ drafts: [{ id: undefined, scope: 'exercise', key: 'push-up', measure: 'reps', target: 150 }], removeIds: [] });
    fireEvent.press(screen.getByRole('button', { name: t('dailyGoals.changeExercise') }));
    fireEvent.press(screen.getByRole('button', { name: 'pick-plank' }));
    fireEvent.press(addButton('30:00'));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ drafts: [expect.objectContaining({ key: 'plank', measure: 'minutes' })] }));
  });
});

describe('DailyGoalSheet, every day or only today', () => {
  const every: DailyGoal = { id: 'g1', scope: 'exercise', key: 'plank', measure: 'minutes', target: 180, label: 'Plank' };
  const onlyToday = () => screen.getByRole('button', { name: t('dailyGoals.onlyToday') });

  it('saves a new goal for today only', () => {
    const onSave = renderSheet({ initial: newDraft });
    fireEvent.press(onlyToday());
    expect(screen.getByText(t('dailyGoals.onlyTodayHint'))).toBeTruthy();
    fireEvent.press(addButton());
    expect(onSave).toHaveBeenCalledWith({ drafts: [{ id: undefined, scope: 'exercise', key: 'plank', measure: 'minutes', target: 180, onDate: dateKey(new Date()) }], removeIds: [] });
  });

  it('leaves the every-day goal alone when it is changed for today only', () => {
    const onSave = renderSheet({ initial: every, goals: [every] });
    fireEvent.press(onlyToday());
    fireEvent.press(screen.getByRole('button', { name: t('dailyGoals.saveSummary', { name: 'Plank', amount: '3:00' }) }));
    expect(onSave).toHaveBeenCalledWith({ drafts: [expect.objectContaining({ id: undefined, onDate: dateKey(new Date()) })], removeIds: [] });
  });

  it('does the same for the goals of a movement tag', () => {
    const tag: DailyGoal = { id: 't1', scope: 'tag', key: 'Hip flexion', measure: 'minutes', target: 60 };
    const onSave = renderSheet({ initial: tag, goals: [tag] });
    fireEvent.press(onlyToday());
    fireEvent.press(screen.getByRole('button', { name: /^Save · / }));
    expect(onSave).toHaveBeenCalledWith({ drafts: [{ scope: 'tag', key: 'Hip flexion', measure: 'minutes', target: 60, onDate: dateKey(new Date()) }], removeIds: [] });
  });

  it('is not offered for weekly goals', () => {
    renderSheet({ initial: newDraft, period: 'week' });
    expect(screen.queryByText(t('dailyGoals.repeatTitle'))).toBeNull();
  });
});

describe('DailyGoalSheet, hard sets', () => {
  const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
  const hint = () => t('dailyGoals.hardSetsHint', { rpe: '6' });

  it('sets a goal in hard sets on an exercise, and goes back to its own measure', () => {
    const onSave = renderSheet({ initial: newDraft });
    press(t('dailyGoals.measure.hardSets'));
    expect(screen.getByText(hint())).toBeTruthy();
    press('Add · Plank 5 hard sets');
    expect(onSave).toHaveBeenLastCalledWith({ drafts: [{ id: undefined, scope: 'exercise', key: 'plank', measure: 'hardSets', target: 5 }], removeIds: [] });
    press(t('dailyGoals.measure.minutes'));
    fireEvent.press(addButton('1:00'));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ drafts: [expect.objectContaining({ measure: 'minutes' })] }));
  });

  it('edits a hard-set goal, still offering the measure of its exercise', () => {
    const goal: DailyGoal = { id: 'h', scope: 'exercise', key: 'push-up', measure: 'hardSets', target: 1, label: 'Push-up', exerciseMeasure: 'reps' };
    const onSave = renderSheet({ initial: goal, goals: [goal] });
    expect(screen.getByRole('button', { name: t('dailyGoals.measure.reps') })).toBeTruthy();
    press('Save · Push-up 1 hard set');
    expect(onSave).toHaveBeenCalledWith({ drafts: [{ id: 'h', scope: 'exercise', key: 'push-up', measure: 'hardSets', target: 1 }], removeIds: [] });
  });

  it('counts only hard sets on an exercise measured in distance', () => {
    const onSave = renderSheet({ initial: null });
    press(t('dailyGoals.scopeShort.exercise'));
    press(t('dailyGoals.pickExercise'));
    press('pick-carry');
    expect(screen.queryByRole('button', { name: t('dailyGoals.measure.minutes') })).toBeNull();
    press('Add · Carry 5 hard sets');
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ drafts: [expect.objectContaining({ key: 'carry', measure: 'hardSets' })] }));
  });

  it('counts every exercise, over the week', () => {
    const onSave = renderSheet({ initial: null, period: 'week' });
    press(t('dailyGoals.scopeShort.all'));
    expect(screen.queryByText(t('dailyGoals.measureTitle'))).toBeNull();
    press('40');
    press('Add · All exercises 40 hard sets');
    expect(onSave).toHaveBeenCalledWith({ drafts: [{ id: undefined, scope: 'all', key: 'all', measure: 'hardSets', target: 40 }], removeIds: [] });
  });

  it('is a choice of its own for each row of a tag', () => {
    const tag: DailyGoal = { id: 't1', scope: 'tag', key: 'Hip flexion', measure: 'minutes', target: 60 };
    const onSave = renderSheet({ initial: tag, goals: [tag] });
    press(t('dailyGoals.measure.hardSets'));
    fireEvent.press(screen.getByRole('button', { name: /^Save · / }));
    expect(onSave).toHaveBeenCalledWith({ drafts: [{ id: 't1', scope: 'tag', key: 'Hip flexion', measure: 'hardSets', target: 5 }], removeIds: [] });
  });
});
