import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { UserProgram } from '../../../../domain/userProgram';
import i18n from '../../../../shared/i18n';
import { ThemeProvider } from '../../../../shared/theme/ThemeProvider';
import { DailyRepsStrip } from '../../../session/DailyRepsStrip';
import { DailyRepsSheet } from '../DailyRepsSheet';
import { GROUPS, kbogesMethod, type KBogesSettings } from '../kboges';
import { tuneProgram } from '../save';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('../save', () => ({ editedByHand: () => false, tuneProgram: jest.fn() }));
jest.mock('../../../retests/methodRetest', () => ({ withStoredRetest: async (_: unknown, settings: unknown) => settings }));

const tune = tuneProgram as jest.Mock;
const wrap = (view: React.ReactElement) => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><ThemeProvider>{view}</ThemeProvider></SafeAreaProvider>);
const settings = kbogesMethod.parse(null) as KBogesSettings;
const program = { id: 'p', name: 'Block', sessions: [], groups: [], recipe: { method: 'kboges-block', lang: 'en', settings } } as unknown as UserProgram;
const maxes = new Map(GROUPS.flatMap((group) => settings.exercises[group].map((slot, index) => [slot.exercise, { value: [10, 16, 25][index], loadKg: null, at: '2026-12-01T10:00:00Z' }] as const)));
const show = (known = maxes) => {
  const calls = { onSaved: jest.fn(), onFailed: jest.fn(), onClose: jest.fn() };
  wrap(<DailyRepsSheet program={program} nextGroupId={null} library={new Map()} maxes={known} {...calls} />);
  return calls;
};
const press = async (view: Parameters<typeof fireEvent.press>[0]) => { await act(async () => { fireEvent.press(view); }); };

beforeAll(async () => { await i18n.changeLanguage('en'); });
beforeEach(() => { tune.mockReset().mockResolvedValue(program); });

it('works the number out when switched on, keeps it, and saves it on the way out', async () => {
  const calls = show();
  await press(screen.getByRole('switch', { name: /^Pull/ }));
  await press(screen.getAllByLabelText(i18n.t('common.close'))[0]);
  const { dailyReps } = tune.mock.calls[0][2] as KBogesSettings;
  expect(dailyReps.pull).toEqual({ on: true, target: expect.any(Number) });
  expect(dailyReps.push.on).toBe(false);
  expect(calls.onSaved).toHaveBeenCalled();
});

it('waits for the maxes when some are missing, and says which', async () => {
  show(new Map());
  await press(screen.getByRole('switch', { name: /^Pull/ }));
  expect(screen.getByText(/Until these maxes are known/)).toBeTruthy();
  await press(screen.getByRole('button', { name: 'Save changes' }));
  expect((tune.mock.calls[0][2] as KBogesSettings).dailyReps.pull).toEqual({ on: true, target: null });
});

it('closes without writing when nothing changed, and says when saving failed', async () => {
  const first = show();
  await press(screen.getByRole('button', { name: 'Save changes' }));
  expect(tune).not.toHaveBeenCalled();
  expect(first.onClose).toHaveBeenCalled();
  screen.unmount();
  tune.mockRejectedValue(new Error('no'));
  const second = show();
  await press(screen.getByRole('switch', { name: /^Legs/ }));
  await press(screen.getByRole('button', { name: 'Save changes' }));
  expect(second.onFailed).toHaveBeenCalled();
});

it('offers one more set only when every set is done and reps are missing', async () => {
  const onAdd = jest.fn();
  const view = { mark: 'pull', done: 35, target: 40, left: 5, reached: false };
  wrap(<DailyRepsStrip view={{ ...view, open: 1 }} addReps={5} onAdd={onAdd} />);
  expect(screen.queryByRole('button')).toBeNull();
  screen.unmount();
  wrap(<DailyRepsStrip view={{ ...view, open: 0 }} addReps={5} onAdd={onAdd} />);
  await press(screen.getByRole('button', { name: 'Add a set of 5 reps' }));
  expect(onAdd).toHaveBeenCalled();
});
