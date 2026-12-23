import { Keyboard, TextInput } from 'react-native';
import { settleTyping } from '../settleTyping';

jest.mock('../../components/ui', () => ({ AUTOSAVE_DELAY_MS: 400 }));

const state = TextInput.State as unknown as { currentlyFocusedInput: () => unknown };

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it('does not wait when nothing is being typed', async () => {
  jest.spyOn(state, 'currentlyFocusedInput').mockReturnValue(null);
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
  await settleTyping();
  expect(dismiss).not.toHaveBeenCalled();
});

it('closes the field and waits longer than a typed number takes to be saved', async () => {
  jest.useFakeTimers();
  jest.spyOn(state, 'currentlyFocusedInput').mockReturnValue({});
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
  const done = jest.fn();
  void settleTyping().then(done);
  await jest.advanceTimersByTimeAsync(400);
  expect([dismiss.mock.calls.length, done.mock.calls.length]).toEqual([1, 0]);
  await jest.advanceTimersByTimeAsync(100);
  expect(done).toHaveBeenCalled();
});
